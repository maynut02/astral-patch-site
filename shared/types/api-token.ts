export const API_TOKEN_SCOPES = ['editor:read', 'editor:write', 'editor:review'] as const
export type ApiTokenScope = typeof API_TOKEN_SCOPES[number]

export const API_TOKEN_EXPIRY_PRESETS = ['30d', '90d', '180d', '365d', 'never'] as const
export type ApiTokenExpiryPreset = typeof API_TOKEN_EXPIRY_PRESETS[number]

export const API_TOKEN_MAX_NAME_LENGTH = 64
export const API_TOKEN_MAX_ACTIVE_COUNT = 10

export interface ApiTokenItem {
  id: string
  name: string
  tokenPrefix: string
  scopes: ApiTokenScope[]
  expiresAt: string | null
  lastUsedAt: string | null
  createdAt: string
  isExpired: boolean
}

export interface ApiTokenListResponse {
  tokens: ApiTokenItem[]
  maxActiveTokens: number
}

export interface CreateApiTokenRequest {
  name: string
  scopes: ApiTokenScope[]
  expiresIn: ApiTokenExpiryPreset
}

export interface CreateApiTokenResponse {
  token: string
  item: ApiTokenItem
}

export function isApiTokenScope(value: unknown): value is ApiTokenScope {
  return typeof value === 'string' && API_TOKEN_SCOPES.includes(value as ApiTokenScope)
}

export function isApiTokenExpiryPreset(value: unknown): value is ApiTokenExpiryPreset {
  return typeof value === 'string' && API_TOKEN_EXPIRY_PRESETS.includes(value as ApiTokenExpiryPreset)
}
