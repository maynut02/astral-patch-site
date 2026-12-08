import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { runInNewContext } from 'node:vm'
import postgres from 'postgres'
import ts from 'typescript'

const root = fileURLToPath(new URL('../', import.meta.url))
const require = createRequire(import.meta.url)
const nuxtRequire = createRequire(require.resolve('nuxt/package.json'))
const h3 = await import(pathToFileURL(nuxtRequire.resolve('h3')).href)
const databaseUrl = process.env.TEST_DATABASE_URL

function createModuleLoader(overrides = {}) {
  const cache = new Map()

  function load(filename) {
    const resolved = path.resolve(root, filename)
    if (Object.hasOwn(overrides, resolved)) return overrides[resolved]
    if (cache.has(resolved)) return cache.get(resolved).exports

    const module = { exports: {} }
    cache.set(resolved, module)
    const code = ts.transpileModule(readFileSync(resolved, 'utf8'), {
      fileName: resolved,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
    }).outputText

    runInNewContext(code, {
      module,
      exports: module.exports,
      Date,
      console,
      process,
      Promise,
      Set,
      Map,
      Number,
      Math,
      require(specifier) {
        if (specifier === 'h3') return h3
        if (specifier === 'postgres') return postgres
        if (specifier.startsWith('node:')) return require(specifier)
        let target = specifier.startsWith('#shared/')
          ? path.join(root, 'shared', specifier.slice(8))
          : path.resolve(path.dirname(resolved), specifier)
        if (!existsSync(target) || !statSync(target).isFile()) target += '.ts'
        return load(target)
      }
    }, { filename: resolved })

    return module.exports
  }

  return { load }
}

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

test('editor overview cache serves cached results within TTL, refetches after TTL, and coalesces concurrent callers', async () => {
  const { load } = createModuleLoader()
  const { createEditorOverviewCache } = load('server/utils/editor-overview.ts')

  let nowMs = 1_000
  let calls = 0
  let pending = deferred()

  const cache = createEditorOverviewCache(() => {
    calls += 1
    return pending.promise
  }, {
    ttlMs: 10_000,
    now: () => nowMs
  })

  const first = cache.get()
  const second = cache.get()
  assert.equal(calls, 1, 'concurrent callers must coalesce into one in-flight loader call')

  pending.resolve({ seq: 1 })
  assert.deepEqual(await Promise.all([first, second]), [{ seq: 1 }, { seq: 1 }])

  nowMs = 10_999
  assert.deepEqual(await cache.get(), { seq: 1 })
  assert.equal(calls, 1, 'cached value must be served before TTL expiration')

  nowMs = 11_000
  pending = deferred()
  const third = cache.get()
  assert.equal(calls, 2, 'expired cache must trigger a fresh load')
  pending.resolve({ seq: 2 })
  assert.deepEqual(await third, { seq: 2 })
})

test('editor overview cache never caches rejections and retries cleanly', async () => {
  const { load } = createModuleLoader()
  const { createEditorOverviewCache } = load('server/utils/editor-overview.ts')

  let calls = 0
  const cache = createEditorOverviewCache(async () => {
    calls += 1
    if (calls === 1) throw new Error('db temporary failure')
    return { ok: true, calls }
  }, { ttlMs: 10_000 })

  await assert.rejects(() => cache.get(), /db temporary failure/)
  assert.deepEqual(await cache.get(), { ok: true, calls: 2 })
  assert.equal(calls, 2)
})

test('editor overview cache invalidation prevents stale in-flight responses from poisoning cache', async () => {
  const { load } = createModuleLoader()
  const { createEditorOverviewCache } = load('server/utils/editor-overview.ts')

  const loads = []
  const cache = createEditorOverviewCache(() => {
    const next = deferred()
    loads.push(next)
    return next.promise
  }, { ttlMs: 10_000 })

  const staleRequest = cache.get()
  assert.equal(loads.length, 1)

  // Mutation occurs while first load is still in flight.
  cache.invalidate()

  const freshRequest = cache.get()
  assert.equal(loads.length, 2, 'post-invalidation caller must start a fresh load instead of joining stale in-flight')

  loads[0].resolve({ version: 'stale' })
  assert.deepEqual(await staleRequest, { version: 'stale' })

  // Even after stale request resolved, it must NOT overwrite cache for future callers.
  const joinedFresh = cache.get()
  assert.equal(loads.length, 2, 'subsequent caller joins active fresh load')

  loads[1].resolve({ version: 'fresh' })
  assert.deepEqual(await Promise.all([freshRequest, joinedFresh]), [{ version: 'fresh' }, { version: 'fresh' }])

  // Now fresh result is cached.
  assert.deepEqual(await cache.get(), { version: 'fresh' })
  assert.equal(loads.length, 2)

  // Explicit invalidation clears cached entry immediately.
  cache.invalidate()
  const afterInvalidate = cache.get()
  assert.equal(loads.length, 3)
  loads[2].resolve({ version: 'after-invalidate' })
  assert.deepEqual(await afterInvalidate, { version: 'after-invalidate' })
})

test('database client options default to 12 pool connections and 20s statement timeout with bounded env overrides', () => {
  const { load } = createModuleLoader()
  const { resolveDatabaseClientOptions } = load('server/utils/database.ts')

  const defaults = resolveDatabaseClientOptions({})
  assert.equal(defaults.max, 12)
  assert.equal(defaults.prepare, false)
  assert.equal(defaults.connection.application_name, 'astral-patch-site')
  assert.equal(defaults.connection.statement_timeout, 20_000)

  const custom = resolveDatabaseClientOptions({
    ASTRAL_DB_POOL_MAX: '20',
    ASTRAL_DB_STATEMENT_TIMEOUT_MS: '15000'
  })
  assert.equal(custom.max, 20)
  assert.equal(custom.connection.statement_timeout, 15_000)

  const clamped = resolveDatabaseClientOptions({
    ASTRAL_DB_POOL_MAX: '999',
    ASTRAL_DB_STATEMENT_TIMEOUT_MS: '999999'
  })
  assert.equal(clamped.max, 50)
  assert.equal(clamped.connection.statement_timeout, 120_000)

  const invalid = resolveDatabaseClientOptions({
    ASTRAL_DB_POOL_MAX: '0',
    ASTRAL_DB_STATEMENT_TIMEOUT_MS: '-5'
  })
  assert.equal(invalid.max, 12)
  assert.equal(invalid.connection.statement_timeout, 20_000)
})

test('save, retain, and review mutations invalidate editor overview cache before broadcasting WS events', async () => {
  const events = []
  const unitId = randomUUID()
  const sourceVersionId = randomUUID()
  const olderSourceVersionId = randomUUID()
  const changeId = randomUUID()

  const fakeTransaction = async () => [{ id: randomUUID() }]
  const createTxForSave = () => {
    let callIndex = 0
    return async () => {
      callIndex += 1
      if (callIndex === 1) {
        return [{ sourceVersionId, currentText: '이전 번역', currentStatus: null }]
      }
      return []
    }
  }
  const createTxForRetain = () => {
    let callIndex = 0
    return async () => {
      callIndex += 1
      if (callIndex === 1) {
        return [{
          sourceVersionId,
          approvedSourceVersionId: olderSourceVersionId,
          approvedText: '유지할 번역',
          matchingPendingChangeId: null
        }]
      }
      return []
    }
  }
  const createTxForReview = () => {
    let callIndex = 0
    return async () => {
      callIndex += 1
      if (callIndex === 1) return [{ unitId, locale: 'ko' }]
      if (callIndex === 2) return [{ id: unitId }]
      if (callIndex === 3) {
        return [{
          id: changeId,
          unitId,
          locale: 'ko',
          sourceVersionId,
          proposedText: '승인 번역',
          status: 'pending'
        }]
      }
      if (callIndex === 6) return []
      return fakeTransaction()
    }
  }

  const nextBegin = [createTxForSave(), createTxForRetain(), createTxForReview()]
  const fakeDb = {
    begin: async callback => callback(nextBegin.shift())
  }

  const { load } = createModuleLoader({
    [path.join(root, 'server/utils/database.ts')]: { getDatabase: () => fakeDb },
    [path.join(root, 'server/utils/editor-overview.ts')]: {
      invalidateEditorOverviewCache: () => events.push('invalidate')
    },
    [path.join(root, 'server/utils/ws-hub.ts')]: {
      broadcastWsMessage: message => events.push(`ws:${message.type}`)
    }
  })

  const { saveEditorTranslation, retainEditorTranslation } = load('server/utils/editor-changes.ts')
  const { reviewEditorChange } = load('server/utils/editor-approval.ts')

  await saveEditorTranslation(unitId, 'user-1', { text: '새 번역' })
  await retainEditorTranslation(unitId, 'user-1')
  await reviewEditorChange(changeId, 'reviewer-1', { action: 'approve' })

  assert.deepEqual(events, [
    'invalidate', 'ws:EDITOR_ITEM_CHANGED',
    'invalidate', 'ws:EDITOR_ITEM_CHANGED',
    'invalidate', 'ws:EDITOR_ITEM_REVIEWED'
  ])
})

test('0022_optimize_translation_workbench preserves exact workbench semantics, idempotency, and avoids LATERAL log-index scans', {
  skip: databaseUrl ? false : 'Set TEST_DATABASE_URL for isolated PostgreSQL coverage',
  timeout: 30_000
}, async (context) => {
  const schema = `workbench_opt_${randomUUID().replaceAll('-', '')}`
  const options = { prepare: false, connect_timeout: 5, onnotice: () => {} }
  const control = postgres(databaseUrl, { ...options, max: 1 })
  await control.unsafe(`CREATE SCHEMA "${schema}"`)
  const database = postgres(databaseUrl, { ...options, max: 2, connection: { search_path: schema } })

  context.after(async () => {
    await database.end({ timeout: 5 })
    await control.unsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)
    await control.end({ timeout: 5 })
  })

  for (const file of [
    '0001_initial.sql',
    '0010_translation_change_kind.sql',
    '0017_translation_pack_publications.sql',
    '0018_translation_change_publication.sql',
    '0022_optimize_translation_workbench.sql',
    '0022_optimize_translation_workbench.sql'
  ]) {
    await database.unsafe(readFileSync(path.join(root, 'database/migrations', file), 'utf8'))
  }

  const rev1 = randomUUID()
  const rev2 = randomUUID()
  const unitApproved = randomUUID()
  const unitPending = randomUUID()
  const unitWarning = randomUUID()
  const unitUntranslated = randomUUID()
  const svApproved = randomUUID()
  const svPendingOld = randomUUID()
  const svPendingNew = randomUUID()
  const svWarningOld = randomUUID()
  const svWarningNew = randomUUID()
  const svUntranslated = randomUUID()
  const sha = 'a'.repeat(64)
  const sha2 = 'b'.repeat(64)

  await database`
    INSERT INTO game_revisions (id, route, game_version, revision, source_url, catalog_url, catalog_sha256, detected_at)
    VALUES
      (${rev1}, 'INT_STEAM', '3.3.0', '229', 'https://example.com/1', 'https://example.com/c1', ${sha}, '2026-12-07T00:00:00Z'),
      (${rev2}, 'INT_STEAM', '3.3.0', '230', 'https://example.com/2', 'https://example.com/c2', ${sha2}, '2026-12-08T00:00:00Z')
  `
  await database`
    INSERT INTO translation_units (id, kind, namespace, unit_key)
    VALUES
      (${unitApproved}, 'lang', 'Card', 'CARD_1'),
      (${unitPending}, 'lang', 'Card', 'CARD_2'),
      (${unitWarning}, 'lang', 'UI', 'UI_1'),
      (${unitUntranslated}, 'lang', 'UI', 'UI_2')
  `
  await database`
    INSERT INTO source_versions (id, unit_id, en, source_fingerprint, first_seen_revision_id)
    VALUES
      (${svApproved}, ${unitApproved}, 'A', ${sha}, ${rev1}),
      (${svPendingOld}, ${unitPending}, 'P old', ${sha}, ${rev1}),
      (${svPendingNew}, ${unitPending}, 'P new', ${sha2}, ${rev2}),
      (${svWarningOld}, ${unitWarning}, 'W old', ${sha}, ${rev1}),
      (${svWarningNew}, ${unitWarning}, 'W new', ${sha2}, ${rev2}),
      (${svUntranslated}, ${unitUntranslated}, 'U', ${sha2}, ${rev2})
  `
  await database`
    UPDATE translation_units SET current_source_version_id = CASE id
      WHEN ${unitApproved}::uuid THEN ${svApproved}::uuid
      WHEN ${unitPending}::uuid THEN ${svPendingNew}::uuid
      WHEN ${unitWarning}::uuid THEN ${svWarningNew}::uuid
      WHEN ${unitUntranslated}::uuid THEN ${svUntranslated}::uuid
    END
  `
  await database`
    INSERT INTO source_changes (revision_id, unit_id, change_type, old_source_version_id, new_source_version_id)
    VALUES
      (${rev1}, ${unitApproved}, 'added', NULL, ${svApproved}),
      (${rev2}, ${unitPending}, 'modified', ${svPendingOld}, ${svPendingNew}),
      (${rev2}, ${unitWarning}, 'modified', ${svWarningOld}, ${svWarningNew}),
      (${rev2}, ${unitUntranslated}, 'added', NULL, ${svUntranslated})
  `

  const g1 = randomUUID()
  const g2 = randomUUID()
  const g3 = randomUUID()
  const g4 = randomUUID()
  const g5 = randomUUID()
  const chApproved = randomUUID()
  const chWarningApproved = randomUUID()
  const chPendingStale = randomUUID()
  const chPendingOlder = randomUUID()
  const chPendingLatest = randomUUID()

  await database`
    INSERT INTO translation_change_groups (id, title, created_by)
    VALUES
      (${g1}, 'g1', 'bot'),
      (${g2}, 'g2', 'bot'),
      (${g3}, 'g3', 'bot'),
      (${g4}, 'g4', 'bot'),
      (${g5}, 'g5', 'bot')
  `
  await database`
    INSERT INTO translation_changes (id, group_id, unit_id, locale, source_version_id, proposed_text, change_kind, status, created_by, created_at, reviewed_by, reviewed_at)
    VALUES
      (${chApproved}, ${g1}, ${unitApproved}, 'ko', ${svApproved}, '승인됨', 'translation_edit', 'approved', 'bot', '2026-12-08T01:00:00Z', 'bot', '2026-12-08T01:00:00Z'),
      (${chPendingOlder}, ${g2}, ${unitPending}, 'ko', ${svPendingNew}, '먼저 제안', 'translation_edit', 'pending', 'bot', '2026-12-08T02:00:00Z', NULL, NULL),
      (${chPendingLatest}, ${g3}, ${unitPending}, 'ko', ${svPendingNew}, '최신 제안', 'translation_edit', 'pending', 'bot', '2026-12-08T03:00:00Z', NULL, NULL)
  `
  // Insert stale-source pending & warning-approved rows by temporarily setting current_source_version_id as trigger expects.
  await database`UPDATE translation_units SET current_source_version_id = ${svPendingOld} WHERE id = ${unitPending}`
  await database`
    INSERT INTO translation_changes (id, group_id, unit_id, locale, source_version_id, proposed_text, change_kind, status, created_by, created_at)
    VALUES (${chPendingStale}, ${g4}, ${unitPending}, 'ko', ${svPendingOld}, '구원문 제안', 'translation_edit', 'pending', 'bot', '2026-12-08T04:00:00Z')
  `
  await database`UPDATE translation_units SET current_source_version_id = ${svPendingNew} WHERE id = ${unitPending}`

  await database`UPDATE translation_units SET current_source_version_id = ${svWarningOld} WHERE id = ${unitWarning}`
  await database`
    INSERT INTO translation_changes (id, group_id, unit_id, locale, source_version_id, proposed_text, change_kind, status, created_by, created_at, reviewed_by, reviewed_at)
    VALUES (${chWarningApproved}, ${g5}, ${unitWarning}, 'ko', ${svWarningOld}, '구원문 승인', 'translation_edit', 'approved', 'bot', '2026-12-08T01:00:00Z', 'bot', '2026-12-08T01:00:00Z')
  `
  await database`
    INSERT INTO translations (id, unit_id, locale, text, approved_source_version_id, applied_change_id, approved_by)
    VALUES
      (${randomUUID()}, ${unitApproved}, 'ko', '승인됨', ${svApproved}, ${chApproved}, 'bot'),
      (${randomUUID()}, ${unitWarning}, 'ko', '구원문 승인', ${svWarningOld}, ${chWarningApproved}, 'bot')
  `
  await database`UPDATE translation_units SET current_source_version_id = ${svWarningNew} WHERE id = ${unitWarning}`

  const workbenchRows = await database`
    SELECT unit_id, latest_change_id, latest_change_status, latest_proposed_text, approved_for_current_source
    FROM translation_workbench
    ORDER BY namespace ASC, unit_key ASC
  `
  const byId = new Map(workbenchRows.map(row => [row.unit_id, row]))
  assert.equal(byId.get(unitApproved).approved_for_current_source, true)
  assert.equal(byId.get(unitApproved).latest_change_id, null)
  assert.equal(byId.get(unitPending).latest_change_id, chPendingLatest)
  assert.equal(byId.get(unitPending).latest_proposed_text, '최신 제안')
  assert.equal(byId.get(unitWarning).approved_for_current_source, false)
  assert.equal(byId.get(unitUntranslated).latest_change_id, null)

  const planLines = (await database`EXPLAIN (COSTS OFF) SELECT * FROM translation_workbench`)
    .map(row => row['QUERY PLAN'])
    .join('\n')
  assert.doesNotMatch(planLines, /translation_changes_log_idx/, `planner must not fall into translation_changes_log_idx trap:\n${planLines}`)

  const { load } = createModuleLoader({
    [path.join(root, 'server/utils/database.ts')]: { getDatabase: () => database }
  })
  const { getEditorOverview, invalidateEditorOverviewCache } = load('server/utils/editor-overview.ts')
  invalidateEditorOverviewCache()
  // Normalize VM-realm object prototypes to host realm (matches HTTP JSON serialization).
  const overview = JSON.parse(JSON.stringify(await getEditorOverview()))

  assert.deepEqual(overview.overall, { total: 4, success: 1, info: 1, warning: 1, untranslated: 1 })
  assert.deepEqual(overview.categories, [
    { category: 'Card', total: 2, counts: { success: 1, info: 1, warning: 0, untranslated: 0 } },
    { category: 'UI', total: 2, counts: { success: 0, info: 0, warning: 1, untranslated: 1 } }
  ])
  assert.equal(overview.versions.length, 2)
  assert.equal(overview.versions[0].revision, '230')
  assert.deepEqual(overview.versions[0].counts, { success: 0, info: 1, warning: 1, untranslated: 1 })
  assert.equal(overview.versions[1].revision, '229')
  assert.deepEqual(overview.versions[1].counts, { success: 1, info: 0, warning: 0, untranslated: 0 })
})
