import type { Ref, ComputedRef } from 'vue'
import type { EditorOverviewResponse } from '#shared/types/editor-overview'
import type { EditorTranslationLogEntry, EditorTranslationLogResponse, EditorTranslationLogSummary } from '#shared/types/editor'
import type { AstralWebSocketMessage } from '#shared/types/websocket'
import { ALL_STATUS_VALUE } from '~/composables/change-log-display'

interface ChangeLogRealtimeOptions {
  translationData: Ref<EditorTranslationLogResponse | null>
  translationSummaryData: Ref<EditorTranslationLogSummary | null>
  overviewData: Ref<EditorOverviewResponse | null>
  translationStatus: Ref<string>
  translationQuery: ComputedRef<{ page: number, search: string | undefined, status: string | undefined }>
  translationSearch: Ref<string>
  translationStatusFilter: Ref<string>
  translationPage: Ref<number>
  activeTab?: Ref<'translations' | 'source'>
  defaultTranslationData: EditorTranslationLogResponse
  refreshTranslations: () => Promise<unknown>
}

const LOG_PAGE_SIZE = 50
const MAX_SINGLE_ENTRY_FETCHES = 5
const TRANSLATION_DEBOUNCE_MIN_MS = 600
const TRANSLATION_DEBOUNCE_JITTER_MS = 400
const RECONNECT_PAGE_JITTER_MIN_MS = 300
const RECONNECT_PAGE_JITTER_SPAN_MS = 700
const SUMMARY_THROTTLE_MIN_MS = 2500
const SUMMARY_THROTTLE_JITTER_MS = 1000
const SUMMARY_LEADING_JITTER_MIN_MS = 500
const SUMMARY_LEADING_JITTER_SPAN_MS = 1000
const VISIBILITY_FLUSH_JITTER_MIN_MS = 100
const VISIBILITY_FLUSH_JITTER_SPAN_MS = 250

function randomDelay(minMs: number, jitterMs: number): number {
  return minMs + Math.floor(Math.random() * jitterMs)
}

function isDocumentHidden(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden'
}

export function useChangeLogRealtime(options: ChangeLogRealtimeOptions) {
  const {
    translationData,
    translationSummaryData,
    overviewData,
    translationStatus,
    translationQuery,
    translationSearch,
    translationStatusFilter,
    translationPage,
    activeTab,
    defaultTranslationData,
    refreshTranslations
  } = options

  let translationRealtimeSyncTimer: ReturnType<typeof setTimeout> | undefined
  let summarySyncTimer: ReturnType<typeof setTimeout> | undefined
  let overviewSyncTimer: ReturnType<typeof setTimeout> | undefined
  const pendingNewTranslationChangeIds = new Set<string>()
  const pendingUpdatedTranslationChangeIds = new Set<string>()
  let syncing = false
  let fullRefreshRequired = false
  let summaryDirty = false
  let summarySyncInFlight = false
  let lastSummarySyncedAt = Date.now()
  let overviewDirty = false
  let overviewSyncInFlight = false
  let lastOverviewSyncedAt = Date.now()
  let disposed = false
  let summaryVersion = 0
  let overviewVersion = 0
  let syncVersion = 0

  const {
    onMessage: onWsMessage,
    onReconnect: onWsReconnect
  } = useAstralWebSocket({
    topics: ['change:translation']
  })

  function isTranslationsTabActive(): boolean {
    return !activeTab || activeTab.value === 'translations'
  }

  function hasTranslationListFilter(): boolean {
    return Boolean(translationSearch.value) || translationStatusFilter.value !== ALL_STATUS_VALUE
  }

  function clearTranslationTimer(): void {
    if (translationRealtimeSyncTimer) {
      clearTimeout(translationRealtimeSyncTimer)
      translationRealtimeSyncTimer = undefined
    }
  }

  function clearSummaryTimer(): void {
    if (summarySyncTimer) {
      clearTimeout(summarySyncTimer)
      summarySyncTimer = undefined
    }
  }

  function clearOverviewTimer(): void {
    if (overviewSyncTimer) {
      clearTimeout(overviewSyncTimer)
      overviewSyncTimer = undefined
    }
  }

  function getTranslationLogTotal(summary: EditorTranslationLogSummary): number {
    return summary.pending + summary.approved + summary.rejected + summary.superseded
  }

  function sortTranslationEntries(entries: EditorTranslationLogEntry[]): EditorTranslationLogEntry[] {
    return [...entries].sort((left, right) => {
      const timeDifference = new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime()
      return timeDifference || right.id.localeCompare(left.id)
    })
  }

  async function fetchRealtimeTranslationEntries(changeIds: string[]): Promise<EditorTranslationLogEntry[]> {
    const responses = await Promise.allSettled(changeIds.map(changeId =>
      $fetch<EditorTranslationLogEntry>(`/api/editor/log/translations/${encodeURIComponent(changeId)}`)
    ))

    return responses.flatMap(result => result.status === 'fulfilled' ? [result.value] : [])
  }

  async function flushSummarySync(): Promise<void> {
    if (disposed || summarySyncInFlight || !summaryDirty || isDocumentHidden()) {
      return
    }

    summaryDirty = false
    summarySyncInFlight = true
    const version = ++summaryVersion

    try {
      const summary = await $fetch<EditorTranslationLogSummary>('/api/editor/log/summary')

      if (disposed || version !== summaryVersion) {
        return
      }

      translationSummaryData.value = summary

      if (!hasTranslationListFilter() && translationData.value) {
        const total = getTranslationLogTotal(summary)
        const pageSize = translationData.value.pageSize || LOG_PAGE_SIZE
        translationData.value = {
          ...translationData.value,
          total,
          totalPages: Math.max(1, Math.ceil(total / pageSize))
        }
      }
    } catch {
      // Preserve current summary counts on transient background error.
    } finally {
      lastSummarySyncedAt = Date.now()
      summarySyncInFlight = false
      if (!disposed && summaryDirty && !isDocumentHidden()) {
        scheduleSummarySync()
      }
    }
  }

  function scheduleSummarySync(minDelayMs?: number): void {
    if (disposed || !summaryDirty || summarySyncInFlight || summarySyncTimer || isDocumentHidden()) {
      return
    }

    const elapsed = Date.now() - lastSummarySyncedAt
    const throttleInterval = randomDelay(SUMMARY_THROTTLE_MIN_MS, SUMMARY_THROTTLE_JITTER_MS)
    const remaining = throttleInterval - elapsed
    const baseDelay = remaining > 0
      ? remaining
      : randomDelay(SUMMARY_LEADING_JITTER_MIN_MS, SUMMARY_LEADING_JITTER_SPAN_MS)
    const delay = minDelayMs !== undefined ? Math.max(minDelayMs, baseDelay) : baseDelay

    summarySyncTimer = setTimeout(() => {
      summarySyncTimer = undefined
      void flushSummarySync()
    }, delay)
  }

  async function flushOverviewSync(): Promise<void> {
    if (disposed || overviewSyncInFlight || !overviewDirty || isDocumentHidden()) {
      return
    }

    overviewDirty = false
    overviewSyncInFlight = true
    const version = ++overviewVersion

    try {
      const nextOverview = await $fetch<EditorOverviewResponse>('/api/editor/overview')

      if (!disposed && version === overviewVersion) {
        overviewData.value = nextOverview
      }
    } catch {
      // Preserve current latestVersion overview card on transient background error.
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
    const throttleInterval = randomDelay(SUMMARY_THROTTLE_MIN_MS, SUMMARY_THROTTLE_JITTER_MS)
    const remaining = throttleInterval - elapsed
    const baseDelay = remaining > 0
      ? remaining
      : randomDelay(SUMMARY_LEADING_JITTER_MIN_MS, SUMMARY_LEADING_JITTER_SPAN_MS)
    const delay = minDelayMs !== undefined ? Math.max(minDelayMs, baseDelay) : baseDelay

    overviewSyncTimer = setTimeout(() => {
      overviewSyncTimer = undefined
      void flushOverviewSync()
    }, delay)
  }

  watch(translationQuery, () => {
    syncVersion += 1
  }, { flush: 'sync' })

  async function syncTranslationPageSilently(): Promise<void> {
    syncVersion += 1
    // useFetch owns this ref; its refresh cancels older initial/query/manual requests.
    await refreshTranslations()
  }

  async function syncRealtimeTranslationChanges(
    newChangeIds: string[],
    updatedChangeIds: string[]
  ): Promise<void> {
    if (translationStatus.value !== 'success') {
      return
    }

    const allChangeIds = [...new Set([...newChangeIds, ...updatedChangeIds])]
    const hasListFilter = hasTranslationListFilter()
    const newChangesShiftCurrentPage = newChangeIds.length > 0 && translationPage.value > 1
    const tooManySingleFetches = allChangeIds.length > MAX_SINGLE_ENTRY_FETCHES

    if (hasListFilter || newChangesShiftCurrentPage || tooManySingleFetches) {
      await syncTranslationPageSilently()
      return
    }

    const version = ++syncVersion
    const entries = await fetchRealtimeTranslationEntries(allChangeIds)

    if (disposed || version !== syncVersion) {
      return
    }

    const current = translationData.value ?? defaultTranslationData
    const entriesById = new Map(entries.map(entry => [entry.id, entry]))
    const currentIds = new Set(current.entries.map(entry => entry.id))
    const patchedEntries = current.entries.map(entry => entriesById.get(entry.id) ?? entry)
    let addedCount = 0

    if (translationPage.value === 1) {
      for (const changeId of newChangeIds) {
        const entry = entriesById.get(changeId)
        if (entry && !currentIds.has(changeId)) {
          patchedEntries.push(entry)
          addedCount += 1
        }
      }
    }

    const pageSize = current.pageSize || LOG_PAGE_SIZE
    const total = current.total + addedCount
    translationData.value = {
      ...current,
      entries: sortTranslationEntries(patchedEntries).slice(0, pageSize),
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize))
    }
  }

  function hasPendingTranslationWork(): boolean {
    return fullRefreshRequired
      || pendingNewTranslationChangeIds.size > 0
      || pendingUpdatedTranslationChangeIds.size > 0
  }

  async function drainTranslationSync(): Promise<void> {
    if (syncing || disposed || isDocumentHidden() || !isTranslationsTabActive()) {
      return
    }

    syncing = true
    try {
      while (!disposed && !isDocumentHidden() && isTranslationsTabActive() && hasPendingTranslationWork()) {
        const fullRefresh = fullRefreshRequired
        fullRefreshRequired = false
        const newChangeIds = [...pendingNewTranslationChangeIds]
        const updatedChangeIds = [...pendingUpdatedTranslationChangeIds]
        pendingNewTranslationChangeIds.clear()
        pendingUpdatedTranslationChangeIds.clear()
        if (fullRefresh) {
          await Promise.allSettled([syncTranslationPageSilently()])
        } else {
          await Promise.allSettled([syncRealtimeTranslationChanges(newChangeIds, updatedChangeIds)])
        }
      }
    } finally {
      syncing = false
    }
  }

  function scheduleTranslationDrain(delayMs: number): void {
    if (disposed || isDocumentHidden() || !isTranslationsTabActive()) {
      return
    }

    clearTranslationTimer()
    translationRealtimeSyncTimer = setTimeout(() => {
      translationRealtimeSyncTimer = undefined
      void drainTranslationSync()
    }, delayMs)
  }

  function requestFullRefresh(options: { immediate?: boolean, includeOverview?: boolean } = {}): void {
    const { immediate = false, includeOverview = true } = options
    syncVersion += 1
    fullRefreshRequired = true
    summaryDirty = true
    if (includeOverview) {
      overviewDirty = true
    }

    clearTranslationTimer()

    if (isDocumentHidden()) {
      clearSummaryTimer()
      clearOverviewTimer()
      return
    }

    if (immediate) {
      if (isTranslationsTabActive()) {
        void drainTranslationSync()
      }
      scheduleSummarySync()
      if (includeOverview) {
        scheduleOverviewSync()
      }
      return
    }

    scheduleTranslationDrain(randomDelay(RECONNECT_PAGE_JITTER_MIN_MS, RECONNECT_PAGE_JITTER_SPAN_MS))
    scheduleSummarySync(randomDelay(SUMMARY_LEADING_JITTER_MIN_MS, SUMMARY_LEADING_JITTER_SPAN_MS))
    if (includeOverview) {
      scheduleOverviewSync(randomDelay(SUMMARY_LEADING_JITTER_MIN_MS, SUMMARY_LEADING_JITTER_SPAN_MS))
    }
  }

  function scheduleTranslationRealtimeSync(message: AstralWebSocketMessage): void {
    if (disposed) {
      return
    }

    if (message.type === 'EDITOR_ITEM_CHANGED') {
      if (typeof message.changeId !== 'string') {
        return
      }
      pendingNewTranslationChangeIds.add(message.changeId)
    } else if (message.type === 'EDITOR_ITEM_REVIEWED') {
      if (typeof message.changeId !== 'string') {
        return
      }

      pendingUpdatedTranslationChangeIds.add(message.changeId)

      if (Array.isArray(message.supersededChangeIds)) {
        for (const changeId of message.supersededChangeIds) {
          if (typeof changeId === 'string') {
            pendingUpdatedTranslationChangeIds.add(changeId)
          }
        }
      }
    } else {
      return
    }

    // Only summary counts change on item edits/reviews; latestVersion from /overview does not.
    summaryDirty = true

    if (isDocumentHidden()) {
      return
    }

    scheduleSummarySync()

    if (isTranslationsTabActive()) {
      scheduleTranslationDrain(randomDelay(TRANSLATION_DEBOUNCE_MIN_MS, TRANSLATION_DEBOUNCE_JITTER_MS))
    }
  }

  function handleVisibilityChange(): void {
    if (disposed) {
      return
    }

    if (isDocumentHidden()) {
      clearTranslationTimer()
      clearSummaryTimer()
      clearOverviewTimer()
      return
    }

    const resumeDelay = randomDelay(VISIBILITY_FLUSH_JITTER_MIN_MS, VISIBILITY_FLUSH_JITTER_SPAN_MS)
    if (hasPendingTranslationWork() && isTranslationsTabActive()) {
      scheduleTranslationDrain(resumeDelay)
    }
    if (summaryDirty) {
      scheduleSummarySync(resumeDelay)
    }
    if (overviewDirty) {
      scheduleOverviewSync(resumeDelay)
    }
  }

  if (activeTab) {
    watch(activeTab, (tab) => {
      if (tab === 'translations' && hasPendingTranslationWork() && !isDocumentHidden()) {
        scheduleTranslationDrain(randomDelay(VISIBILITY_FLUSH_JITTER_MIN_MS, VISIBILITY_FLUSH_JITTER_SPAN_MS))
      } else if (tab !== 'translations') {
        clearTranslationTimer()
      }
    })
  }

  onWsMessage('EDITOR_ITEM_CHANGED', scheduleTranslationRealtimeSync)
  onWsMessage('EDITOR_ITEM_REVIEWED', scheduleTranslationRealtimeSync)
  onWsMessage('TRANSLATION_PACK_PUBLISHED', () => requestFullRefresh({ immediate: true, includeOverview: true }))
  onWsReconnect(() => requestFullRefresh({ immediate: false, includeOverview: true }))

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange)
  }

  onBeforeUnmount(() => {
    disposed = true
    syncVersion += 1
    summaryVersion += 1
    overviewVersion += 1
    clearTranslationTimer()
    clearSummaryTimer()
    clearOverviewTimer()
    pendingNewTranslationChangeIds.clear()
    pendingUpdatedTranslationChangeIds.clear()
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  })
}
