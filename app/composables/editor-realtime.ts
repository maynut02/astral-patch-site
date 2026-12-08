import type { EditorItem, EditorItemsResponse } from '#shared/types/editor'
import type { EditorOverviewResponse } from '#shared/types/editor-overview'
import type { AstralWebSocketMessage } from '#shared/types/websocket'
import type { ComputedRef } from 'vue'
import type { EditorPageData } from '~/utils/editor-page-state'
import type { useEditorQuery } from '~/composables/editor-query'
import type { useEditorItems } from '~/composables/editor-items'
import type { useEditorDraftStorage } from '~/composables/editor-drafts'

export interface EditorRealtimeLocalSyncOptions {
  changeIds?: string[]
  syncedItems?: boolean
  syncedOverview?: boolean
}

export interface EditorRealtimeController {
  acknowledgeLocalSync: (options: EditorRealtimeLocalSyncOptions) => void
}

const ITEMS_DEBOUNCE_MIN_MS = 600
const ITEMS_DEBOUNCE_JITTER_MS = 400
const RECONNECT_ITEMS_JITTER_MIN_MS = 300
const RECONNECT_ITEMS_JITTER_SPAN_MS = 700
const OVERVIEW_THROTTLE_MIN_MS = 2500
const OVERVIEW_THROTTLE_JITTER_MS = 1000
const OVERVIEW_LEADING_JITTER_MIN_MS = 500
const OVERVIEW_LEADING_JITTER_SPAN_MS = 1000
const VISIBILITY_FLUSH_JITTER_MIN_MS = 100
const VISIBILITY_FLUSH_JITTER_SPAN_MS = 250
const LOCAL_ECHO_TTL_MS = 15_000

function randomDelay(minMs: number, jitterMs: number): number {
  return minMs + Math.floor(Math.random() * jitterMs)
}

function isDocumentHidden(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden'
}

export function useEditorRealtime(
  data: EditorPageData,
  query: ReturnType<typeof useEditorQuery> & { requestQuery: ComputedRef<Record<string, string | number | undefined>> },
  itemState: ReturnType<typeof useEditorItems>,
  draftStorage: ReturnType<typeof useEditorDraftStorage>
): EditorRealtimeController {
  const { itemsData, overviewData } = data
  const { requestQuery, viewFilter, search, searchType } = query
  const { items, selectedItemId, historyReloadKey, setPersistedItemState, capturePersistedStates } = itemState
  const { hasItemDraft } = draftStorage

  let disposed = false
  let itemsSyncTimer: ReturnType<typeof setTimeout> | undefined
  let itemsSyncInFlight = false
  let itemsFullRefreshPending = false
  let itemsSyncVersion = 0
  let overviewSyncTimer: ReturnType<typeof setTimeout> | undefined
  let overviewSyncInFlight = false
  let overviewDirty = false
  let lastOverviewSyncedAt = Date.now()
  let historyReloadPending = false

  const pendingRealtimeEvents = new Map<string, { itemId: string, changeId: string | null }>()
  const pendingHistoryChangeIds = new Set<string>()
  const acknowledgedChangeIds = new Map<string, number>()

  const {
    onMessage: onWsMessage,
    onReconnect: onWsReconnect
  } = useAstralWebSocket({
    topics: ['editor']
  })

  function clearItemsTimer(): void {
    if (itemsSyncTimer) {
      clearTimeout(itemsSyncTimer)
      itemsSyncTimer = undefined
    }
  }

  function clearOverviewTimer(): void {
    if (overviewSyncTimer) {
      clearTimeout(overviewSyncTimer)
      overviewSyncTimer = undefined
    }
  }

  function pruneAcknowledgedChangeIds(now: number): void {
    for (const [changeId, expiresAt] of acknowledgedChangeIds) {
      if (expiresAt <= now) {
        acknowledgedChangeIds.delete(changeId)
      }
    }
  }

  function isAcknowledgedChangeId(changeId: string | null): boolean {
    if (!changeId) {
      return false
    }

    const now = Date.now()
    const expiresAt = acknowledgedChangeIds.get(changeId)

    if (expiresAt === undefined) {
      return false
    }

    if (expiresAt <= now) {
      acknowledgedChangeIds.delete(changeId)
      return false
    }

    return true
  }

  function flushPendingHistoryReload(): void {
    if (disposed || isDocumentHidden()) {
      return
    }

    if (historyReloadPending || pendingHistoryChangeIds.size > 0) {
      historyReloadPending = false
      pendingHistoryChangeIds.clear()
      if (selectedItemId.value) {
        historyReloadKey.value += 1
      }
    }
  }

  async function fetchRealtimeEditorItems(itemIds: string[]): Promise<EditorItem[]> {
    const chunks: string[][] = []

    for (let index = 0; index < itemIds.length; index += 50) {
      chunks.push(itemIds.slice(index, index + 50))
    }

    const responses = await Promise.all(chunks.map(chunk => $fetch<EditorItemsResponse>('/api/editor/items', {
      query: {
        page: 1,
        itemIds: chunk.join(',')
      }
    })))

    return responses.flatMap(response => response.items)
  }

  function patchRealtimeEditorItem(serverItem: EditorItem): void {
    const visibleItem = items.value.find(item => item.id === serverItem.id)
    const keepDraftText = visibleItem && hasItemDraft(visibleItem)
      ? visibleItem.ko
      : null

    setPersistedItemState(serverItem.id, serverItem)

    if (!visibleItem) {
      return
    }

    Object.assign(visibleItem, serverItem)

    if (keepDraftText !== null) {
      visibleItem.ko = keepDraftText
    }
  }

  function realtimeChangeCanAffectListMembership(): boolean {
    const hasStatusFilter = viewFilter.value === 'untranslated'
      || viewFilter.value === 'pending'
      || viewFilter.value === 'warning'
    const searchesTranslation = Boolean(search.value)
      && (searchType.value === 'all'
        || searchType.value === 'content'
        || searchType.value === 'translation')

    return hasStatusFilter || searchesTranslation
  }

  async function syncEditorPageSilently(version: number): Promise<void> {
    const draftTexts = new Map(
      items.value
        .filter(item => hasItemDraft(item))
        .map(item => [item.id, item.ko] as const)
    )
    const nextData = await $fetch<EditorItemsResponse>('/api/editor/items', {
      query: requestQuery.value
    })

    if (disposed || version !== itemsSyncVersion) {
      return
    }

    capturePersistedStates(nextData.items)
    for (const item of nextData.items) {
      const draftText = draftTexts.get(item.id)
      if (draftText !== undefined) item.ko = draftText
    }

    itemsData.value = nextData
  }

  async function syncRealtimeEditorItems(itemIds: string[], version: number, forceFullRefresh: boolean): Promise<void> {
    if (forceFullRefresh || realtimeChangeCanAffectListMembership()) {
      await syncEditorPageSilently(version)
      return
    }

    const visibleIds = new Set(items.value.map(item => item.id))
    const relevantIds = itemIds.filter(itemId => visibleIds.has(itemId))

    if (!relevantIds.length) {
      return
    }

    const serverItems = await fetchRealtimeEditorItems(relevantIds)

    if (disposed || version !== itemsSyncVersion) {
      return
    }

    for (const serverItem of serverItems) {
      patchRealtimeEditorItem(serverItem)
    }
  }

  async function flushItemsSync(): Promise<void> {
    if (disposed || itemsSyncInFlight || isDocumentHidden()) {
      return
    }

    flushPendingHistoryReload()

    const forceFullRefresh = itemsFullRefreshPending
    itemsFullRefreshPending = false

    const itemIds = [...new Set([...pendingRealtimeEvents.values()].map(event => event.itemId))]
    pendingRealtimeEvents.clear()

    if (!forceFullRefresh && !itemIds.length) {
      return
    }

    const version = itemsSyncVersion
    itemsSyncInFlight = true

    try {
      await syncRealtimeEditorItems(itemIds, version, forceFullRefresh)
    } catch {
      // Background sync failure should not disrupt active editing.
    } finally {
      itemsSyncInFlight = false
      if (!disposed && !isDocumentHidden() && (itemsFullRefreshPending || pendingRealtimeEvents.size > 0 || historyReloadPending || pendingHistoryChangeIds.size > 0)) {
        scheduleItemsSync(randomDelay(ITEMS_DEBOUNCE_MIN_MS, ITEMS_DEBOUNCE_JITTER_MS))
      }
    }
  }

  function scheduleItemsSync(delayMs: number): void {
    if (disposed || isDocumentHidden()) {
      return
    }

    clearItemsTimer()
    itemsSyncTimer = setTimeout(() => {
      itemsSyncTimer = undefined
      void flushItemsSync()
    }, delayMs)
  }

  async function flushOverviewSync(): Promise<void> {
    if (disposed || overviewSyncInFlight || !overviewDirty || isDocumentHidden()) {
      return
    }

    overviewDirty = false
    overviewSyncInFlight = true

    try {
      const nextOverview = await $fetch<EditorOverviewResponse>('/api/editor/overview')
      if (!disposed) {
        overviewData.value = nextOverview
      }
    } catch {
      // Background overview sync failure should preserve existing progress display.
    } finally {
      lastOverviewSyncedAt = Date.now()
      overviewSyncInFlight = false
      if (!disposed && overviewDirty && !isDocumentHidden()) {
        scheduleOverviewSync()
      }
    }
  }

  function scheduleOverviewSync(minDelayMs?: number): void {
    if (disposed || !overviewDirty || overviewSyncInFlight || overviewSyncTimer || isDocumentHidden()) {
      return
    }

    const elapsed = Date.now() - lastOverviewSyncedAt
    const throttleInterval = randomDelay(OVERVIEW_THROTTLE_MIN_MS, OVERVIEW_THROTTLE_JITTER_MS)
    const remaining = throttleInterval - elapsed
    const baseDelay = remaining > 0
      ? remaining
      : randomDelay(OVERVIEW_LEADING_JITTER_MIN_MS, OVERVIEW_LEADING_JITTER_SPAN_MS)
    const delay = minDelayMs !== undefined ? Math.max(minDelayMs, baseDelay) : baseDelay

    overviewSyncTimer = setTimeout(() => {
      overviewSyncTimer = undefined
      void flushOverviewSync()
    }, delay)
  }

  function scheduleEditorRealtimeSync(message: AstralWebSocketMessage): void {
    if (disposed || typeof message.itemId !== 'string') {
      return
    }

    const changeId = typeof message.changeId === 'string' ? message.changeId : null

    if (isAcknowledgedChangeId(changeId)) {
      return
    }

    const eventKey = `${message.itemId}:${changeId ?? ''}`
    pendingRealtimeEvents.set(eventKey, { itemId: message.itemId, changeId })
    overviewDirty = true

    if (selectedItemId.value && selectedItemId.value === message.itemId) {
      pendingHistoryChangeIds.add(changeId ?? message.itemId)
    }

    if (isDocumentHidden()) {
      return
    }

    scheduleItemsSync(randomDelay(ITEMS_DEBOUNCE_MIN_MS, ITEMS_DEBOUNCE_JITTER_MS))
    scheduleOverviewSync()
  }

  function handleVisibilityChange(): void {
    if (disposed) {
      return
    }

    if (isDocumentHidden()) {
      clearItemsTimer()
      clearOverviewTimer()
      return
    }

    if (itemsFullRefreshPending || pendingRealtimeEvents.size > 0 || historyReloadPending || pendingHistoryChangeIds.size > 0) {
      scheduleItemsSync(randomDelay(VISIBILITY_FLUSH_JITTER_MIN_MS, VISIBILITY_FLUSH_JITTER_SPAN_MS))
    }

    if (overviewDirty) {
      scheduleOverviewSync(randomDelay(VISIBILITY_FLUSH_JITTER_MIN_MS, VISIBILITY_FLUSH_JITTER_SPAN_MS))
    }
  }

  function acknowledgeLocalSync(options: EditorRealtimeLocalSyncOptions): void {
    const now = Date.now()
    pruneAcknowledgedChangeIds(now)

    if (options.changeIds?.length) {
      const expiresAt = now + LOCAL_ECHO_TTL_MS
      for (const changeId of options.changeIds) {
        if (!changeId) {
          continue
        }
        acknowledgedChangeIds.set(changeId, expiresAt)
        pendingHistoryChangeIds.delete(changeId)
      }

      for (const [key, event] of pendingRealtimeEvents) {
        if (event.changeId && acknowledgedChangeIds.has(event.changeId)) {
          pendingRealtimeEvents.delete(key)
        }
      }
    }

    if (options.syncedItems) {
      pendingRealtimeEvents.clear()
      itemsFullRefreshPending = false
      clearItemsTimer()
    }

    if (options.syncedOverview) {
      lastOverviewSyncedAt = now
      overviewDirty = false
      clearOverviewTimer()
    }
  }

  watch(requestQuery, () => {
    itemsSyncVersion += 1
    itemsFullRefreshPending = false
    pendingRealtimeEvents.clear()
    clearItemsTimer()
  }, { flush: 'sync' })

  watch(selectedItemId, () => {
    historyReloadPending = false
    pendingHistoryChangeIds.clear()
  }, { flush: 'sync' })

  onWsMessage('EDITOR_ITEM_CHANGED', scheduleEditorRealtimeSync)
  onWsMessage('EDITOR_ITEM_REVIEWED', scheduleEditorRealtimeSync)
  onWsMessage('TRANSLATION_PACK_PUBLISHED', () => {
    if (disposed || !selectedItemId.value) {
      return
    }

    if (isDocumentHidden()) {
      historyReloadPending = true
      return
    }

    historyReloadKey.value += 1
  })
  onWsReconnect(() => {
    if (disposed) {
      return
    }

    pendingRealtimeEvents.clear()
    itemsFullRefreshPending = true
    overviewDirty = true

    if (selectedItemId.value) {
      historyReloadPending = true
    }

    if (isDocumentHidden()) {
      clearItemsTimer()
      clearOverviewTimer()
      return
    }

    scheduleItemsSync(randomDelay(RECONNECT_ITEMS_JITTER_MIN_MS, RECONNECT_ITEMS_JITTER_SPAN_MS))
    scheduleOverviewSync(randomDelay(OVERVIEW_LEADING_JITTER_MIN_MS, OVERVIEW_LEADING_JITTER_SPAN_MS))
  })

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange)
  }

  onBeforeUnmount(() => {
    disposed = true
    itemsSyncVersion += 1
    clearItemsTimer()
    clearOverviewTimer()
    pendingRealtimeEvents.clear()
    pendingHistoryChangeIds.clear()
    acknowledgedChangeIds.clear()
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  })

  return {
    acknowledgeLocalSync
  }
}
