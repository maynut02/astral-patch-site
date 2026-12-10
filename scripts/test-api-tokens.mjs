import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { IncomingMessage, ServerResponse } from 'node:http'
import { createRequire } from 'node:module'
import { Socket } from 'node:net'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { runInNewContext } from 'node:vm'
import postgres from 'postgres'
import ts from 'typescript'

const root = fileURLToPath(new URL('../', import.meta.url))
const databaseUrl = process.env.TEST_DATABASE_URL
const require = createRequire(import.meta.url)
const nuxtRequire = createRequire(require.resolve('nuxt/package.json'))
const h3 = await import(pathToFileURL(nuxtRequire.resolve('h3')).href)

function createLoader(overrides = {}, globals = {}) {
  const cache = new Map()

  function load(filename) {
    const resolved = path.resolve(root, filename)
    if (resolved in overrides) return overrides[resolved]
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
      Buffer,
      Date,
      URL,
      console,
      process,
      defineEventHandler: handler => handler,
      ...globals,
      require(specifier) {
        if (specifier === 'h3') return h3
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

function makeEvent({
  url = '/api/editor/items',
  method = 'GET',
  headers = {},
  body,
  params = {},
  remoteAddress = '127.0.0.1'
} = {}) {
  const req = new IncomingMessage(new Socket())
  req.method = method
  req.url = url
  req.headers = { host: 'astral.maynutlab.com', ...headers }
  Object.defineProperty(req.socket, 'remoteAddress', { value: remoteAddress, configurable: true })
  if (body !== undefined) {
    const payload = typeof body === 'string' ? body : JSON.stringify(body)
    req.headers['content-length'] = req.headers['content-length'] ?? String(Buffer.byteLength(payload))
    req.push(payload)
  }
  req.push(null)
  const res = new ServerResponse(req)
  const event = h3.createEvent(req, res)
  event.context.params = params
  return event
}

test('api token generation, display prefix, SHA-256 hashing, and expiry presets follow contract', () => {
  const { load } = createLoader({
    [path.join(root, 'server/utils/database.ts')]: { getDatabase: () => null },
    [path.join(root, 'server/utils/rate-limiter.ts')]: { isRateLimited: async () => false }
  })
  const tokens = load('server/utils/api-tokens.ts')

  const seen = new Set()
  for (let i = 0; i < 30; i++) {
    const raw = tokens.generateRawApiToken()
    assert.equal(raw.length, 48)
    assert.match(raw, /^astp_[A-Za-z0-9_-]{43}$/)
    assert.equal(tokens.isRawApiTokenFormat(raw), true)
    assert.equal(tokens.getApiTokenDisplayPrefix(raw), raw.slice(0, 12))
    assert.equal(seen.has(raw), false)
    seen.add(raw)

    const hash = tokens.hashApiToken(raw)
    assert.match(hash, /^[0-9a-f]{64}$/)
    assert.equal(tokens.hashApiToken(raw), hash)
  }

  const sharedTypes = load('shared/types/api-token.ts')
  assert.equal(sharedTypes.API_TOKEN_MAX_ACTIVE_COUNT, 5)
  for (const preset of ['1d', '7d', '30d', '90d', 'never']) {
    assert.equal(sharedTypes.isApiTokenExpiryPreset(preset), true)
  }
  for (const removedPreset of ['180d', '365d', '730d', '']) {
    assert.equal(sharedTypes.isApiTokenExpiryPreset(removedPreset), false)
  }

  const fixedNow = Date.UTC(2026, 0, 1, 0, 0, 0)
  assert.equal(tokens.resolveApiTokenExpiry('1d', fixedNow).toISOString(), '2026-01-02T00:00:00.000Z')
  assert.equal(tokens.resolveApiTokenExpiry('7d', fixedNow).toISOString(), '2026-01-08T00:00:00.000Z')
  assert.equal(tokens.resolveApiTokenExpiry('30d', fixedNow).toISOString(), '2026-01-31T00:00:00.000Z')
  assert.equal(tokens.resolveApiTokenExpiry('90d', fixedNow).toISOString(), '2026-04-01T00:00:00.000Z')
  assert.equal(tokens.resolveApiTokenExpiry('never', fixedNow), null)
})

test('extractBearerToken and hasApiTokenScope enforce strict parsing and scope hierarchy', () => {
  const { load } = createLoader({
    [path.join(root, 'server/utils/database.ts')]: { getDatabase: () => null },
    [path.join(root, 'server/utils/rate-limiter.ts')]: { isRateLimited: async () => false },
    [path.join(root, 'server/utils/auth-user.ts')]: { getCurrentSessionUser: async () => null }
  })
  const tokens = load('server/utils/api-tokens.ts')
  const editorAuth = load('server/utils/editor-auth.ts')
  const valid = tokens.generateRawApiToken()

  assert.deepEqual(JSON.parse(JSON.stringify(editorAuth.extractBearerToken(makeEvent()))), { present: false })
  assert.deepEqual(
    JSON.parse(JSON.stringify(editorAuth.extractBearerToken(makeEvent({ headers: { authorization: `Bearer ${valid}` } })))),
    { present: true, token: valid }
  )
  assert.deepEqual(
    JSON.parse(JSON.stringify(editorAuth.extractBearerToken(makeEvent({ headers: { authorization: `bearer   ${valid}  ` } })))),
    { present: true, token: valid }
  )

  for (const invalidHeader of [
    '',
    'Bearer',
    'Bearer ',
    `Basic ${valid}`,
    'Bearer astp_too_short',
    `Bearer wrong_${'a'.repeat(43)}`,
    `Bearer ${valid} extra`,
    'Bearer ../etc/passwd'
  ]) {
    assert.deepEqual(
      JSON.parse(JSON.stringify(editorAuth.extractBearerToken(makeEvent({ headers: { authorization: invalidHeader } })))),
      { present: true, token: null },
      `must reject header: ${invalidHeader}`
    )
  }

  assert.equal(tokens.hasApiTokenScope(['editor:read'], 'editor:read'), true)
  assert.equal(tokens.hasApiTokenScope(['editor:read'], 'editor:write'), false)
  assert.equal(tokens.hasApiTokenScope(['editor:read'], 'editor:review'), false)

  assert.equal(tokens.hasApiTokenScope(['editor:write'], 'editor:read'), true)
  assert.equal(tokens.hasApiTokenScope(['editor:write'], 'editor:write'), true)
  assert.equal(tokens.hasApiTokenScope(['editor:write'], 'editor:review'), false)

  assert.equal(tokens.hasApiTokenScope(['editor:review'], 'editor:read'), true)
  assert.equal(tokens.hasApiTokenScope(['editor:review'], 'editor:write'), false)
  assert.equal(tokens.hasApiTokenScope(['editor:review'], 'editor:review'), true)
})

test('assertSameOrigin bypasses CSRF strictly for verified Bearer context while preserving body guards', async () => {
  const { load } = createLoader()
  const security = load('server/utils/request-security.ts')
  const crossHeaders = {
    'origin': 'https://evil.example',
    'sec-fetch-site': 'cross-site',
    'content-type': 'application/json'
  }

  // Unauthenticated or cookie-authenticated requests MUST be rejected on cross-origin headers,
  // even if an unverified Authorization header is present.
  assert.throws(
    () => security.assertSameOrigin(makeEvent({ method: 'POST', headers: { ...crossHeaders, authorization: 'Bearer astp_fake' } })),
    error => error.statusCode === 403
  )
  const sessionEvent = makeEvent({ method: 'POST', headers: crossHeaders })
  sessionEvent.context.editorAuthMethod = 'session'
  assert.throws(() => security.assertSameOrigin(sessionEvent), error => error.statusCode === 403)

  // Verified Bearer request skips same-origin check, but still enforces JSON content-type and size limits.
  const bearerEvent = makeEvent({ method: 'POST', headers: crossHeaders, body: { ok: true } })
  bearerEvent.context.editorAuthMethod = 'bearer'
  const parsed = await security.readJsonBody(bearerEvent)
  assert.deepEqual(JSON.parse(JSON.stringify(parsed)), { ok: true })

  const wrongTypeBearer = makeEvent({
    method: 'POST',
    headers: { 'origin': 'https://evil.example', 'content-type': 'text/plain' },
    body: 'hello'
  })
  wrongTypeBearer.context.editorAuthMethod = 'bearer'
  await assert.rejects(security.readJsonBody(wrongTypeBearer), error => error.statusCode === 415)

  const oversizedBearer = makeEvent({
    method: 'POST',
    headers: { ...crossHeaders, 'content-length': String(256 * 1024) },
    body: '{}'
  })
  oversizedBearer.context.editorAuthMethod = 'bearer'
  await assert.rejects(security.readJsonBody(oversizedBearer), error => error.statusCode === 413)
})

test('invalid Bearer header never falls back to cookie session, sends WWW-Authenticate, and enforces IP failure limit', async () => {
  let sessionCalls = 0
  let failureCalls = 0
  const { load } = createLoader({
    [path.join(root, 'server/utils/database.ts')]: { getDatabase: () => null },
    [path.join(root, 'server/utils/auth-user.ts')]: {
      getCurrentSessionUser: async () => {
        sessionCalls++
        return { id: 'cookie-user', email: 'c@example.invalid', handle: 'cookie', role: 'admin' }
      }
    },
    [path.join(root, 'server/utils/rate-limiter.ts')]: {
      isRateLimited: async () => {
        failureCalls++
        return failureCalls > 2
      }
    }
  })
  const editorAuth = load('server/utils/editor-auth.ts')

  const badEvent = makeEvent({ headers: { authorization: 'Bearer not-valid' } })
  await assert.rejects(editorAuth.getEditorAuthUser(badEvent, 'editor:read'), error => error.statusCode === 401)
  assert.equal(sessionCalls, 0)
  assert.equal(badEvent.node.res.getHeader('www-authenticate'), 'Bearer realm="editor-api"')

  const secondBad = makeEvent({ headers: { authorization: 'Basic dXNlcjpwYXNz' } })
  await assert.rejects(editorAuth.requireEditorAuth(secondBad, 'editor:write'), error => error.statusCode === 401)
  assert.equal(sessionCalls, 0)

  const throttled = makeEvent({ headers: { authorization: 'Bearer not-valid' } })
  await assert.rejects(editorAuth.requireEditorAuth(throttled, 'editor:read'), error => error.statusCode === 429)
  assert.equal(sessionCalls, 0)

  // If the failure rate-limiter DB throws, invalid Bearer must still fail closed with 401 + WWW-Authenticate.
  const failingLimiter = createLoader({
    [path.join(root, 'server/utils/database.ts')]: { getDatabase: () => null },
    [path.join(root, 'server/utils/auth-user.ts')]: { getCurrentSessionUser: async () => null },
    [path.join(root, 'server/utils/rate-limiter.ts')]: {
      isRateLimited: async () => {
        throw new Error('db unavailable')
      }
    },
    [path.join(root, 'server/utils/server-log.ts')]: { logServerError: () => {} }
  }).load('server/utils/editor-auth.ts')
  const fallbackEvent = makeEvent({ headers: { authorization: 'Bearer invalid' } })
  await assert.rejects(failingLimiter.getEditorAuthUser(fallbackEvent, 'editor:read'), error => error.statusCode === 401)
  assert.equal(fallbackEvent.node.res.getHeader('www-authenticate'), 'Bearer realm="editor-api"')
})

test('editor-api-token middleware scopes strictly to /api/editor/* and ignores non-editor endpoints', async () => {
  const checkedPaths = []
  const { load } = createLoader({
    [path.join(root, 'server/utils/editor-auth.ts')]: {
      authenticateEditorBearerIfPresent: async (event) => {
        checkedPaths.push(event.node.req.url)
        return null
      }
    }
  })
  const middleware = load('server/middleware/editor-api-token.ts').default

  for (const url of [
    '/api/profile',
    '/api/profile/tokens',
    '/api/admin/users',
    '/api/mods',
    '/api/notices',
    '/api/party/rooms',
    '/api/editor-other'
  ]) {
    await middleware(makeEvent({ url, headers: { authorization: 'Bearer astp_test' } }))
  }
  assert.deepEqual(checkedPaths, [])

  for (const url of ['/api/editor/overview', '/api/editor/items?page=1']) {
    await middleware(makeEvent({ url, headers: { authorization: 'Bearer astp_test' } }))
  }
  assert.deepEqual(checkedPaths, ['/api/editor/overview', '/api/editor/items?page=1'])
})

function integrationTest(name, operation) {
  test(name, {
    skip: databaseUrl ? false : 'Set TEST_DATABASE_URL for isolated PostgreSQL coverage',
    timeout: 30_000
  }, operation)
}

async function setupPgHarness(context) {
  const schema = `api_token_test_${randomUUID().replaceAll('-', '')}`
  const options = { prepare: false, connect_timeout: 5, onnotice: () => {} }
  const control = postgres(databaseUrl, { ...options, max: 1 })
  let database
  let created = false

  context.after(async () => {
    try {
      if (database) await database.end({ timeout: 5 })
      if (created) await control`DROP SCHEMA ${control(schema)} CASCADE`
    } finally {
      await control.end({ timeout: 5 })
    }
  })

  await control`CREATE SCHEMA ${control(schema)}`
  created = true
  database = postgres(databaseUrl, {
    ...options,
    max: 5,
    connection: { search_path: schema, statement_timeout: '10000', lock_timeout: '5000' }
  })

  for (const file of [
    '0001_initial.sql',
    '0002_user_profile_details.sql',
    '0023_api_tokens.sql',
    '0023_api_tokens.sql' // Verify migration idempotency directly
  ]) {
    await database.begin(tx => tx.unsafe(readFileSync(path.join(root, 'database/migrations', file), 'utf8')))
  }

  await database`
    INSERT INTO app_users (google_sub, email, handle, "role")
    VALUES
      ('reviewer-1', 'reviewer1@example.invalid', 'ReviewerOne', 'verified'),
      ('writer-1', 'writer1@example.invalid', 'WriterOne', 'user'),
      ('nohandle-1', 'nohandle@example.invalid', NULL, 'user')
  `

  let sessionUser = null
  const loader = createLoader({
    [path.join(root, 'server/utils/database.ts')]: {
      getDatabase: () => database,
      withDatabaseRetry: operation => operation(database)
    }
  }, {
    getUserSession: async () => (sessionUser ? { user: sessionUser } : {}),
    setUserSession: async (_event, next) => {
      sessionUser = next?.user ?? null
    }
  })

  return {
    database,
    load: loader.load,
    setSessionUser(user) {
      sessionUser = user
    }
  }
}

async function waitForLastUsed(database, tokenId, predicate, timeoutMs = 1500) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const [row] = await database`SELECT last_used_at FROM api_tokens WHERE id = ${tokenId}`
    if (predicate(row?.last_used_at ?? null)) return row.last_used_at
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  const [finalRow] = await database`SELECT last_used_at FROM api_tokens WHERE id = ${tokenId}`
  assert.ok(predicate(finalRow?.last_used_at ?? null), `last_used_at did not reach expected state within ${timeoutMs}ms`)
  return finalRow.last_used_at
}

integrationTest('0023_api_tokens.sql CRUD, guards, 5-token active cap, expiry, and last_used_at 5-min throttle', async (context) => {
  const h = await setupPgHarness(context)
  const tokens = h.load('server/utils/api-tokens.ts')
  const listRoute = h.load('server/api/profile/tokens.get.ts').default
  const createRoute = h.load('server/api/profile/tokens.post.ts').default
  const deleteRoute = h.load('server/api/profile/tokens/[id].delete.ts').default

  // Bot and no-handle accounts cannot mint tokens
  await assert.rejects(
    tokens.createUserApiToken('bot', { name: 'Bot token', scopes: ['editor:read'], expiresIn: '30d' }),
    error => error.statusCode === 403
  )
  await assert.rejects(
    tokens.createUserApiToken('nohandle-1', { name: 'No handle', scopes: ['editor:read'], expiresIn: '30d' }),
    error => error.statusCode === 403
  )
  // Regular user cannot mint editor:review token
  await assert.rejects(
    tokens.createUserApiToken('writer-1', { name: 'Escalation', scopes: ['editor:review'], expiresIn: '7d' }),
    error => error.statusCode === 403
  )
  // Removed expiry presets are rejected with 400
  for (const removedPreset of ['180d', '365d']) {
    await assert.rejects(
      tokens.createUserApiToken('writer-1', { name: 'Too long expiry', scopes: ['editor:read'], expiresIn: removedPreset }),
      error => error.statusCode === 400
    )
  }

  // Session-only CRUD via profile token routes
  h.setSessionUser({ id: 'reviewer-1', email: 'reviewer1@example.invalid', handle: 'ReviewerOne', role: 'verified' })
  const createEvent = makeEvent({
    url: '/api/profile/tokens',
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: { name: '번역 스크립트', scopes: ['editor:read', 'editor:write', 'editor:review'], expiresIn: '7d' }
  })
  const created = JSON.parse(JSON.stringify(await createRoute(createEvent)))
  assert.equal(createEvent.node.res.statusCode, 201)
  assert.equal(createEvent.node.res.getHeader('cache-control'), 'no-store')
  assert.match(created.token, /^astp_[A-Za-z0-9_-]{43}$/)
  assert.equal(created.item.name, '번역 스크립트')
  assert.equal(created.item.tokenPrefix, created.token.slice(0, 12))
  assert.deepEqual(created.item.scopes, ['editor:read', 'editor:write', 'editor:review'])
  assert.equal(created.item.isExpired, false)

  // List omits raw token and token_hash, sets no-store
  const listEvent = makeEvent({ url: '/api/profile/tokens', method: 'GET' })
  const listed = JSON.parse(JSON.stringify(await listRoute(listEvent)))
  assert.equal(listEvent.node.res.getHeader('cache-control'), 'no-store')
  assert.equal(listed.maxActiveTokens, 5)
  assert.equal(listed.tokens.length, 1)
  assert.equal(listed.tokens[0].id, created.item.id)
  assert.equal('token' in listed.tokens[0], false)
  assert.equal('tokenHash' in listed.tokens[0], false)

  // Verify sets last_used_at and throttles repeat updates within 5 minutes
  const verified1 = await tokens.verifyApiToken(created.token)
  assert.equal(verified1?.user.id, 'reviewer-1')
  const firstTouch = await waitForLastUsed(h.database, created.item.id, value => value instanceof Date)

  await tokens.verifyApiToken(created.token)
  await new Promise(resolve => setTimeout(resolve, 80))
  const [secondTouch] = await h.database`SELECT last_used_at FROM api_tokens WHERE id = ${created.item.id}`
  assert.equal(secondTouch.last_used_at.getTime(), firstTouch.getTime())

  // Age last_used_at > 5 min and confirm next verify refreshes it
  await h.database`UPDATE api_tokens SET last_used_at = now() - interval '6 minutes' WHERE id = ${created.item.id}`
  const [aged] = await h.database`SELECT last_used_at FROM api_tokens WHERE id = ${created.item.id}`
  await tokens.verifyApiToken(created.token)
  const refreshed = await waitForLastUsed(
    h.database,
    created.item.id,
    value => value instanceof Date && value.getTime() > aged.last_used_at.getTime()
  )
  assert.ok(refreshed.getTime() > aged.last_used_at.getTime())

  // Expired token returns null on verify, shows isExpired=true, and doesn't consume active cap
  const expiredCreated = await tokens.createUserApiToken('reviewer-1', {
    name: '만료 예정',
    scopes: ['editor:read'],
    expiresIn: '30d'
  })
  await h.database`UPDATE api_tokens SET expires_at = now() - interval '1 minute' WHERE id = ${expiredCreated.item.id}`
  assert.equal(await tokens.verifyApiToken(expiredCreated.token), null)
  const withExpired = await tokens.listUserApiTokens('reviewer-1')
  assert.equal(withExpired.tokens.find(item => item.id === expiredCreated.item.id)?.isExpired, true)

  // Fill up to 5 active tokens (1 already active + 4 more = 5)
  const extraIds = []
  for (let i = 0; i < 4; i++) {
    const next = await tokens.createUserApiToken('reviewer-1', {
      name: `추가 토큰 ${i + 1}`,
      scopes: ['editor:read'],
      expiresIn: 'never'
    })
    extraIds.push(next.item.id)
  }
  await assert.rejects(
    tokens.createUserApiToken('reviewer-1', { name: '6번째 토큰', scopes: ['editor:read'], expiresIn: '1d' }),
    error => error.statusCode === 409
  )

  // Another user cannot revoke reviewer-1's token
  h.setSessionUser({ id: 'writer-1', email: 'writer1@example.invalid', handle: 'WriterOne', role: 'user' })
  await assert.rejects(
    deleteRoute(makeEvent({ url: `/api/profile/tokens/${created.item.id}`, method: 'DELETE', params: { id: created.item.id } })),
    error => error.statusCode === 404
  )

  // Owner revokes token -> immediate invalidation and frees a slot
  h.setSessionUser({ id: 'reviewer-1', email: 'reviewer1@example.invalid', handle: 'ReviewerOne', role: 'verified' })
  const revokeEvent = makeEvent({
    url: `/api/profile/tokens/${created.item.id}`,
    method: 'DELETE',
    params: { id: created.item.id }
  })
  const revoked = JSON.parse(JSON.stringify(await deleteRoute(revokeEvent)))
  assert.equal(revokeEvent.node.res.getHeader('cache-control'), 'no-store')
  assert.deepEqual(revoked, { revoked: true, id: created.item.id })
  assert.equal(await tokens.verifyApiToken(created.token), null)

  const replacement = await tokens.createUserApiToken('reviewer-1', {
    name: '대체 토큰',
    scopes: ['editor:read'],
    expiresIn: '30d'
  })
  assert.ok(replacement.item.id)
})

integrationTest('Bearer auth precedence, scope/role-demotion enforcement, and non-editor route isolation', async (context) => {
  const h = await setupPgHarness(context)
  const tokens = h.load('server/utils/api-tokens.ts')
  const editorAuth = h.load('server/utils/editor-auth.ts')
  const listTokensRoute = h.load('server/api/profile/tokens.get.ts').default

  const readOnly = await tokens.createUserApiToken('reviewer-1', {
    name: 'Read only',
    scopes: ['editor:read'],
    expiresIn: '30d'
  })
  const writeOnly = await tokens.createUserApiToken('reviewer-1', {
    name: 'Write only',
    scopes: ['editor:write'],
    expiresIn: '30d'
  })
  const reviewToken = await tokens.createUserApiToken('reviewer-1', {
    name: 'Review token',
    scopes: ['editor:review'],
    expiresIn: '30d'
  })

  // Valid cookie session exists, yet revoked/invalid Bearer MUST fail 401 (never fall back to cookie)
  h.setSessionUser({ id: 'reviewer-1', email: 'reviewer1@example.invalid', handle: 'ReviewerOne', role: 'verified' })
  await tokens.revokeUserApiToken('reviewer-1', readOnly.item.id)
  const revokedReq = makeEvent({ headers: { authorization: `Bearer ${readOnly.token}` } })
  await assert.rejects(editorAuth.getEditorAuthUser(revokedReq, 'editor:read'), error => error.statusCode === 401)
  assert.equal(revokedReq.node.res.getHeader('www-authenticate'), 'Bearer realm="editor-api"')

  // Without cookie session, writeOnly satisfies read & write, fails review with 403
  h.setSessionUser(null)
  const writeEvent = makeEvent({ headers: { authorization: `Bearer ${writeOnly.token}` } })
  const writeUser = await editorAuth.requireEditorAuth(writeEvent, 'editor:write')
  assert.equal(writeUser.id, 'reviewer-1')
  assert.equal(writeEvent.context.editorAuthMethod, 'bearer')
  assert.throws(() => editorAuth.assertEditorAuthScope(writeEvent, 'editor:review'), error => error.statusCode === 403)
  editorAuth.assertEditorAuthScope(writeEvent, 'editor:read')

  // Review token works while role is verified, then immediately gets 403 when demoted to user in DB
  const reviewEventOk = makeEvent({ headers: { authorization: `Bearer ${reviewToken.token}` } })
  assert.equal((await editorAuth.requireEditorAuth(reviewEventOk, 'editor:review')).id, 'reviewer-1')

  await h.database`UPDATE app_users SET "role" = 'user' WHERE google_sub = 'reviewer-1'`
  const reviewEventDemoted = makeEvent({ headers: { authorization: `Bearer ${reviewToken.token}` } })
  await assert.rejects(
    editorAuth.requireEditorAuth(reviewEventDemoted, 'editor:review'),
    error => error.statusCode === 403
  )

  // Non-editor endpoint (/api/profile/tokens) strictly ignores Bearer token and rejects with 401
  const nonEditorEvent = makeEvent({
    url: '/api/profile/tokens',
    headers: { authorization: `Bearer ${writeOnly.token}` }
  })
  await assert.rejects(listTokensRoute(nonEditorEvent), error => error.statusCode === 401)
})
