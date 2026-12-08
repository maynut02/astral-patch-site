import { getDatabase } from './database'
import { effectiveWorkbenchText, workbenchStatusCounts } from './editor/sql'
import type {
  EditorCategoryProgress,
  EditorOverviewResponse,
  EditorProgressCounts,
  EditorProgressSummary,
  EditorVersionProgress
} from '../../shared/types/editor-overview'

interface EditorProgressCountRow {
  total: number
  success: number
  info: number
  warning: number
  untranslated: number
}

interface EditorOverviewCombinedRow extends EditorProgressCountRow {
  rowKind: 'category' | 'version'
  category: string | null
  id: string | null
  version: string | null
  revision: string | null
  detectedAt: string | null
}

interface OverviewCacheEntry<T> {
  value: T
  expiresAt: number
}

interface OverviewInFlightEntry<T> {
  generation: number
  promise: Promise<T>
}

export interface EditorOverviewCacheController<T> {
  get: () => Promise<T>
  invalidate: () => void
}

const DEFAULT_EDITOR_OVERVIEW_CACHE_TTL_MS = 10_000

export function createEditorOverviewCache<T>(
  loader: () => Promise<T>,
  options: {
    ttlMs?: number
    now?: () => number
  } = {}
): EditorOverviewCacheController<T> {
  const ttlMs = options.ttlMs ?? DEFAULT_EDITOR_OVERVIEW_CACHE_TTL_MS
  const now = options.now ?? (() => Date.now())

  let cacheGeneration = 0
  let cached: OverviewCacheEntry<T> | null = null
  let inFlight: OverviewInFlightEntry<T> | null = null

  function invalidate(): void {
    cacheGeneration += 1
    cached = null
    inFlight = null
  }

  function get(): Promise<T> {
    const currentTime = now()

    if (cached && currentTime < cached.expiresAt) {
      return Promise.resolve(cached.value)
    }

    if (inFlight && inFlight.generation === cacheGeneration) {
      return inFlight.promise
    }

    const requestGeneration = cacheGeneration
    const promise = loader().then((value) => {
      if (requestGeneration === cacheGeneration) {
        cached = {
          value,
          expiresAt: now() + ttlMs
        }
      }

      return value
    }).finally(() => {
      if (inFlight?.promise === promise) {
        inFlight = null
      }
    })

    inFlight = {
      generation: requestGeneration,
      promise
    }

    return promise
  }

  return {
    get,
    invalidate
  }
}

function emptyCounts(): EditorProgressCounts {
  return {
    success: 0,
    info: 0,
    warning: 0,
    untranslated: 0
  }
}

function toCounts(row: EditorProgressCountRow): EditorProgressCounts {
  return {
    success: Number(row.success || 0),
    info: Number(row.info || 0),
    warning: Number(row.warning || 0),
    untranslated: Number(row.untranslated || 0)
  }
}

function toSummary(total: number, counts: EditorProgressCounts): EditorProgressSummary {
  return {
    total,
    ...counts
  }
}

async function fetchEditorOverviewFromDatabase(): Promise<EditorOverviewResponse> {
  const database = getDatabase()

  const combinedRows = await database<EditorOverviewCombinedRow[]>`
    WITH workbench AS MATERIALIZED (
      SELECT
        wb.unit_id,
        wb.namespace AS category,
        wb.latest_change_status AS latest_change_status,
        wb.approved_for_current_source AS approved_for_current_source,
        ${effectiveWorkbenchText(database, true)} AS effective_text
      FROM translation_workbench wb
    ),
    category_counts AS (
      SELECT
        category,
        ${workbenchStatusCounts(database)}
      FROM workbench
      WHERE NULLIF(BTRIM(category), '') IS NOT NULL
      GROUP BY category
    ),
    version_counts AS (
      SELECT
        gr.id,
        gr.game_version AS "version",
        gr.revision,
        gr.detected_at AS "detectedAt",
        ${workbenchStatusCounts(database)}
      FROM source_changes sc
      JOIN game_revisions gr
        ON gr.id = sc.revision_id
       AND gr.route = 'INT_STEAM'
      JOIN workbench wb ON wb.unit_id = sc.unit_id
      WHERE sc.change_type IN ('added', 'modified')
      GROUP BY gr.id, gr.game_version, gr.revision, gr.detected_at
    )
    SELECT
      'category'::text AS "rowKind",
      category,
      NULL::uuid AS id,
      NULL::text AS "version",
      NULL::text AS revision,
      NULL::timestamptz AS "detectedAt",
      total,
      success,
      info,
      warning,
      untranslated
    FROM category_counts

    UNION ALL

    SELECT
      'version'::text AS "rowKind",
      NULL::text AS category,
      id,
      "version",
      revision,
      "detectedAt",
      total,
      success,
      info,
      warning,
      untranslated
    FROM version_counts

    ORDER BY
      "rowKind" ASC,
      category ASC NULLS LAST,
      "detectedAt" DESC NULLS LAST,
      "version" DESC NULLS LAST,
      revision DESC NULLS LAST,
      id DESC NULLS LAST
  `

  const categories: EditorCategoryProgress[] = []
  const versions: EditorVersionProgress[] = []

  for (const row of combinedRows) {
    const counts = toCounts(row)
    const total = Number(row.total || 0)

    if (row.rowKind === 'category' && row.category !== null) {
      categories.push({
        category: row.category,
        total,
        counts
      })
      continue
    }

    if (row.rowKind === 'version' && row.id !== null && row.version !== null && row.revision !== null && row.detectedAt !== null) {
      versions.push({
        id: row.id,
        version: row.version,
        revision: row.revision,
        detectedAt: row.detectedAt,
        total,
        counts
      })
    }
  }

  const overallCounts = categories.reduce<EditorProgressCounts>((counts, category) => {
    counts.success += category.counts.success
    counts.info += category.counts.info
    counts.warning += category.counts.warning
    counts.untranslated += category.counts.untranslated
    return counts
  }, emptyCounts())

  const overallTotal = categories.reduce((total, category) => total + category.total, 0)

  return {
    overall: toSummary(overallTotal, overallCounts),
    categories,
    versions
  }
}

const editorOverviewCache = createEditorOverviewCache(fetchEditorOverviewFromDatabase)

export function invalidateEditorOverviewCache(): void {
  editorOverviewCache.invalidate()
}

export function getEditorOverview(): Promise<EditorOverviewResponse> {
  return editorOverviewCache.get()
}
