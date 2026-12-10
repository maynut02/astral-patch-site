import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { createError } from 'h3'
import {
  API_TOKEN_MAX_ACTIVE_COUNT,
  API_TOKEN_MAX_NAME_LENGTH,
  API_TOKEN_SCOPES,
  isApiTokenExpiryPreset,
  isApiTokenScope,
  type ApiTokenExpiryPreset,
  type ApiTokenItem,
  type ApiTokenListResponse,
  type ApiTokenScope,
  type CreateApiTokenResponse
} from '#shared/types/api-token'
import { isDeletedUserId, isReservedBotAccount, isReviewerRole, type UserRole } from '#shared/types/user'
import { getDatabase, type DatabaseClient } from './database'
import { isRateLimited } from './rate-limiter'
import { logServerError } from './server-log'
import { parseText, parseUuid } from './validation'

export const API_TOKEN_PREFIX = 'astp_'
export const API_TOKEN_RAW_PATTERN = /^astp_[A-Za-z0-9_-]{43}$/
const API_TOKEN_DISPLAY_PREFIX_LENGTH = 12
const LAST_USED_THROTTLE_MS = 5 * 60_000
const DAY_MS = 24 * 60 * 60 * 1000

const EXPIRY_DAYS: Record<Exclude<ApiTokenExpiryPreset, 'never'>, number> = {
  '30d': 30,
  '90d': 90,
  '180d': 180,
  '365d': 365
}

const API_TOKEN_MANAGEMENT_RATE_LIMITS = [
  { name: 'minute', limit: 10, windowMs: 60_000 },
  { name: 'hour', limit: 30, windowMs: 3_600_000 }
] as const

const API_TOKEN_AUTH_FAILURE_RATE_LIMITS = [
  { name: 'minute', limit: 60, windowMs: 60_000 }
] as const

interface ApiTokenRow {
  id: string
  name: string
  tokenPrefix: string
  scopes: string[]
  expiresAt: Date | null
  lastUsedAt: Date | null
  createdAt: Date
}

interface VerifiedApiTokenRow {
  tokenId: string
  scopes: string[]
  lastUsedAt: Date | null
  googleSub: string
  email: string
  handle: string | null
  role: UserRole
}

export interface VerifiedApiToken {
  tokenId: string
  scopes: ApiTokenScope[]
  user: {
    id: string
    email: string
    handle: string
    role: UserRole
  }
}

export function generateRawApiToken(): string {
  return `${API_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`
}

export function hashApiToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex')
}

export function getApiTokenDisplayPrefix(rawToken: string): string {
  return rawToken.slice(0, API_TOKEN_DISPLAY_PREFIX_LENGTH)
}

export function isRawApiTokenFormat(value: string): boolean {
  return API_TOKEN_RAW_PATTERN.test(value)
}

export function resolveApiTokenExpiry(preset: ApiTokenExpiryPreset, now = Date.now()): Date | null {
  if (preset === 'never') {
    return null
  }

  return new Date(now + EXPIRY_DAYS[preset] * DAY_MS)
}

export function hasApiTokenScope(grantedScopes: readonly ApiTokenScope[], requiredScope: ApiTokenScope): boolean {
  if (requiredScope === 'editor:read') {
    return grantedScopes.includes('editor:read')
      || grantedScopes.includes('editor:write')
      || grantedScopes.includes('editor:review')
  }

  return grantedScopes.includes(requiredScope)
}

function normalizeScopes(scopes: readonly string[]): ApiTokenScope[] {
  const unique = new Set<ApiTokenScope>()
  for (const scope of scopes) {
    if (isApiTokenScope(scope)) {
      unique.add(scope)
    }
  }
  return API_TOKEN_SCOPES.filter(scope => unique.has(scope))
}

function parseTokenScopes(value: unknown): ApiTokenScope[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'At least one API token scope is required'
    })
  }

  const unique = new Set<ApiTokenScope>()
  for (const entry of value) {
    if (!isApiTokenScope(entry)) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Invalid API token scope'
      })
    }
    unique.add(entry)
  }

  return API_TOKEN_SCOPES.filter(scope => unique.has(scope))
}

function parseExpiryPreset(value: unknown): ApiTokenExpiryPreset {
  if (!isApiTokenExpiryPreset(value)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid API token expiration'
    })
  }

  return value
}

function toApiTokenItem(row: ApiTokenRow, now = Date.now()): ApiTokenItem {
  const expiresAt = row.expiresAt ? row.expiresAt.toISOString() : null
  return {
    id: row.id,
    name: row.name,
    tokenPrefix: row.tokenPrefix,
    scopes: normalizeScopes(row.scopes),
    expiresAt,
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    isExpired: row.expiresAt !== null && row.expiresAt.getTime() <= now
  }
}

export async function assertApiTokenManagementRateLimit(userId: string): Promise<void> {
  if (await isRateLimited(
    getDatabase(),
    `api-token-mgmt:${userId}`,
    API_TOKEN_MANAGEMENT_RATE_LIMITS
  )) {
    throw createError({
      statusCode: 429,
      statusMessage: 'API 토큰 관리 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.'
    })
  }
}

export async function recordApiTokenAuthFailure(ipAddress: string): Promise<boolean> {
  try {
    return await isRateLimited(
      getDatabase(),
      `api-token-auth-fail:${ipAddress}`,
      API_TOKEN_AUTH_FAILURE_RATE_LIMITS
    )
  } catch (error) {
    logServerError('api-tokens', 'failed to record auth failure rate limit', error)
    return false
  }
}

export async function listUserApiTokens(userId: string): Promise<ApiTokenListResponse> {
  const database = getDatabase()
  const rows = await database<ApiTokenRow[]>`
    SELECT
      id,
      name,
      token_prefix AS "tokenPrefix",
      scopes,
      expires_at AS "expiresAt",
      last_used_at AS "lastUsedAt",
      created_at AS "createdAt"
    FROM api_tokens
    WHERE user_id = ${userId}
      AND revoked_at IS NULL
    ORDER BY created_at DESC, id DESC
  `

  const now = Date.now()
  return {
    tokens: rows.map(row => toApiTokenItem(row, now)),
    maxActiveTokens: API_TOKEN_MAX_ACTIVE_COUNT
  }
}

export async function createUserApiToken(
  userId: string,
  input: Record<string, unknown>
): Promise<CreateApiTokenResponse> {
  const name = parseText(input.name, {
    field: 'Token name',
    required: true,
    maxLength: API_TOKEN_MAX_NAME_LENGTH,
    rejectNul: true,
    typeMessage: 'Token name must be text',
    emptyMessage: 'Token name is required',
    lengthMessage: `Token name must be at most ${API_TOKEN_MAX_NAME_LENGTH} characters`
  })
  const scopes = parseTokenScopes(input.scopes)
  const expiresIn = parseExpiryPreset(input.expiresIn)
  const database = getDatabase()

  return database.begin(async (transaction) => {
    const tx = transaction as unknown as DatabaseClient
    const [account] = await tx<{ googleSub: string, handle: string | null, role: UserRole }[]>`
      SELECT
        google_sub AS "googleSub",
        handle,
        "role" AS role
      FROM app_users
      WHERE google_sub = ${userId}
      FOR UPDATE
    `

    if (!account || isDeletedUserId(account.googleSub)) {
      throw createError({
        statusCode: 401,
        statusMessage: 'Authentication is required'
      })
    }

    if (isReservedBotAccount(account.googleSub, account.role)) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Bot accounts cannot create API tokens'
      })
    }

    if (!account.handle || !account.handle.trim()) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Complete profile setup before creating API tokens'
      })
    }

    if (scopes.includes('editor:review') && !isReviewerRole(account.role)) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Reviewer permission is required to issue review tokens'
      })
    }

    const [activeCount] = await tx<{ total: number }[]>`
      SELECT count(*)::int AS total
      FROM api_tokens
      WHERE user_id = ${userId}
        AND revoked_at IS NULL
        AND (expires_at IS NULL OR expires_at > now())
    `

    if ((activeCount?.total ?? 0) >= API_TOKEN_MAX_ACTIVE_COUNT) {
      throw createError({
        statusCode: 409,
        statusMessage: `Up to ${API_TOKEN_MAX_ACTIVE_COUNT} active API tokens are allowed`
      })
    }

    const rawToken = generateRawApiToken()
    const tokenPrefix = getApiTokenDisplayPrefix(rawToken)
    const tokenHash = hashApiToken(rawToken)
    const expiresAt = resolveApiTokenExpiry(expiresIn)

    const [created] = await tx<ApiTokenRow[]>`
      INSERT INTO api_tokens (
        id,
        user_id,
        name,
        token_prefix,
        token_hash,
        scopes,
        expires_at
      )
      VALUES (
        ${randomUUID()},
        ${userId},
        ${name},
        ${tokenPrefix},
        ${tokenHash},
        ${tx.array(scopes)}::text[],
        ${expiresAt}
      )
      RETURNING
        id,
        name,
        token_prefix AS "tokenPrefix",
        scopes,
        expires_at AS "expiresAt",
        last_used_at AS "lastUsedAt",
        created_at AS "createdAt"
    `

    if (!created) {
      throw createError({
        statusCode: 500,
        statusMessage: 'API token could not be created'
      })
    }

    return {
      token: rawToken,
      item: toApiTokenItem(created)
    }
  })
}

export async function revokeUserApiToken(userId: string, tokenIdInput: unknown): Promise<{ revoked: true, id: string }> {
  const tokenId = parseUuid(tokenIdInput, 'Invalid API token id')
  const database = getDatabase()

  const [revoked] = await database<{ id: string }[]>`
    UPDATE api_tokens
    SET revoked_at = now()
    WHERE id = ${tokenId}
      AND user_id = ${userId}
      AND revoked_at IS NULL
    RETURNING id
  `

  if (!revoked) {
    throw createError({
      statusCode: 404,
      statusMessage: 'API token could not be found'
    })
  }

  return { revoked: true, id: revoked.id }
}

function touchApiTokenLastUsed(database: DatabaseClient, tokenId: string, lastUsedAt: Date | null, now = Date.now()): void {
  if (lastUsedAt && now - lastUsedAt.getTime() < LAST_USED_THROTTLE_MS) {
    return
  }

  void database`
    UPDATE api_tokens
    SET last_used_at = now()
    WHERE id = ${tokenId}
      AND (last_used_at IS NULL OR last_used_at < now() - interval '5 minutes')
  `.catch(error => logServerError('api-tokens', 'failed to update token last_used_at', error))
}

export async function verifyApiToken(rawToken: string): Promise<VerifiedApiToken | null> {
  if (!isRawApiTokenFormat(rawToken)) {
    return null
  }

  const database = getDatabase()
  const tokenHash = hashApiToken(rawToken)
  const [row] = await database<VerifiedApiTokenRow[]>`
    SELECT
      t.id AS "tokenId",
      t.scopes,
      t.last_used_at AS "lastUsedAt",
      u.google_sub AS "googleSub",
      u.email,
      u.handle,
      u."role" AS role
    FROM api_tokens t
    JOIN app_users u ON u.google_sub = t.user_id
    WHERE t.token_hash = ${tokenHash}
      AND t.revoked_at IS NULL
      AND (t.expires_at IS NULL OR t.expires_at > now())
  `

  if (!row) {
    return null
  }

  if (
    isReservedBotAccount(row.googleSub, row.role)
    || isDeletedUserId(row.googleSub)
    || !row.handle
    || !row.handle.trim()
  ) {
    return null
  }

  const scopes = normalizeScopes(row.scopes)
  if (scopes.length === 0) {
    return null
  }

  touchApiTokenLastUsed(database, row.tokenId, row.lastUsedAt)

  return {
    tokenId: row.tokenId,
    scopes,
    user: {
      id: row.googleSub,
      email: row.email,
      handle: row.handle,
      role: row.role
    }
  }
}
