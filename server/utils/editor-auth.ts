import { createError, getHeader, setResponseHeader, type H3Event } from 'h3'
import type { ApiTokenScope } from '#shared/types/api-token'
import { isReviewerRole } from '#shared/types/user'
import { getCurrentSessionUser, type CurrentSessionUser } from './auth-user'
import { hasApiTokenScope, isRawApiTokenFormat, recordApiTokenAuthFailure, verifyApiToken } from './api-tokens'
import { getTrustedClientIp } from './ws-origin'

const BEARER_HEADER_PATTERN = /^Bearer\s+(\S+)$/i

export interface EditorAuthContext {
  method: 'bearer' | 'session'
  user: CurrentSessionUser
  tokenId?: string
  scopes?: ApiTokenScope[]
}

export type ExtractedBearerHeader
  = | { present: false }
    | { present: true, token: string }
    | { present: true, token: null }

export function extractBearerToken(event: H3Event): ExtractedBearerHeader {
  const rawHeader = event?.node?.req ? getHeader(event, 'authorization') : undefined
  if (rawHeader === undefined) {
    return { present: false }
  }

  const trimmed = rawHeader.trim()
  const match = BEARER_HEADER_PATTERN.exec(trimmed)
  if (!match || !match[1] || !isRawApiTokenFormat(match[1])) {
    return { present: true, token: null }
  }

  return { present: true, token: match[1] }
}

function getClientIp(event: H3Event): string {
  const realIp = event?.node?.req ? getHeader(event, 'x-real-ip') : undefined
  const remoteAddress = event?.node?.req?.socket?.remoteAddress
  return getTrustedClientIp(realIp, remoteAddress)
}

function setBearerChallengeHeader(event: H3Event): void {
  if (!event?.node?.res) {
    return
  }

  setResponseHeader(event, 'www-authenticate', 'Bearer realm="editor-api"')
}

async function rejectInvalidBearer(event: H3Event): Promise<never> {
  const limited = await recordApiTokenAuthFailure(getClientIp(event))
  if (limited) {
    throw createError({
      statusCode: 429,
      statusMessage: 'Too many invalid API token attempts'
    })
  }

  setBearerChallengeHeader(event)
  throw createError({
    statusCode: 401,
    statusMessage: 'Invalid or expired API token'
  })
}

function getCachedEditorAuth(event: H3Event): EditorAuthContext | undefined {
  return event?.context?.editorAuth as EditorAuthContext | undefined
}

function setCachedEditorAuth(event: H3Event, auth: EditorAuthContext): void {
  if (!event?.context) {
    return
  }

  event.context.editorAuth = auth
  event.context.editorAuthMethod = auth.method
}

export function assertEditorAuthScope(event: H3Event, requiredScope: ApiTokenScope): void {
  const auth = getCachedEditorAuth(event)
  if (!auth || auth.method !== 'bearer') {
    return
  }

  const scopes = auth.scopes ?? []
  if (!hasApiTokenScope(scopes, requiredScope)) {
    throw createError({
      statusCode: 403,
      statusMessage: `API token lacks required scope: ${requiredScope}`
    })
  }

  if (requiredScope === 'editor:review' && !isReviewerRole(auth.user.role)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Verified user permission is required to review translations'
    })
  }
}

export async function authenticateEditorBearerIfPresent(event: H3Event): Promise<EditorAuthContext | null> {
  const cached = getCachedEditorAuth(event)
  if (cached?.method === 'bearer') {
    return cached
  }

  const extracted = extractBearerToken(event)
  if (!extracted.present) {
    return null
  }

  if (!extracted.token) {
    return await rejectInvalidBearer(event)
  }

  const verified = await verifyApiToken(extracted.token)
  if (!verified) {
    return await rejectInvalidBearer(event)
  }

  const auth: EditorAuthContext = {
    method: 'bearer',
    user: verified.user,
    tokenId: verified.tokenId,
    scopes: verified.scopes
  }
  setCachedEditorAuth(event, auth)
  return auth
}

export async function getEditorAuthUser(
  event: H3Event,
  requiredScope?: ApiTokenScope
): Promise<CurrentSessionUser | null> {
  const bearer = await authenticateEditorBearerIfPresent(event)
  if (bearer) {
    if (requiredScope) {
      assertEditorAuthScope(event, requiredScope)
    }
    return bearer.user
  }

  const cached = getCachedEditorAuth(event)
  if (cached?.method === 'session') {
    return cached.user
  }

  const user = await getCurrentSessionUser(event)
  if (!user) {
    return null
  }

  setCachedEditorAuth(event, { method: 'session', user })
  return user
}

export async function requireEditorAuth(
  event: H3Event,
  requiredScope: ApiTokenScope
): Promise<CurrentSessionUser> {
  const user = await getEditorAuthUser(event, requiredScope)
  if (!user) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Authentication is required'
    })
  }

  return user
}
