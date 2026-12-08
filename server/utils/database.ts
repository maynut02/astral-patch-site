import { createError } from 'h3'
import postgres from 'postgres'

// postgres.Sql은 쿼리 결과 제네릭과 array() 등 드라이버 API를 함께 보존한다.
export type DatabaseClient = postgres.Sql

const DEFAULT_DATABASE_POOL_MAX = 12
const MAX_DATABASE_POOL_MAX = 50
const DEFAULT_DATABASE_STATEMENT_TIMEOUT_MS = 20_000
const MAX_DATABASE_STATEMENT_TIMEOUT_MS = 120_000

const TRANSIENT_DATABASE_ERROR_CODES = new Set([
  'CONNECTION_CLOSED',
  'CONNECT_TIMEOUT',
  'ECONNRESET',
  'ETIMEDOUT'
])

let databaseClient: DatabaseClient | undefined

function readBoundedPositiveInt(
  rawValue: string | undefined,
  fallback: number,
  max: number
): number {
  const parsed = Number.parseInt(rawValue || '', 10)
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback
  }

  return Math.min(parsed, max)
}

export function resolveDatabaseClientOptions(env: NodeJS.ProcessEnv = process.env): postgres.Options<Record<string, never>> {
  const max = readBoundedPositiveInt(env.ASTRAL_DB_POOL_MAX, DEFAULT_DATABASE_POOL_MAX, MAX_DATABASE_POOL_MAX)
  const statementTimeoutMs = readBoundedPositiveInt(
    env.ASTRAL_DB_STATEMENT_TIMEOUT_MS,
    DEFAULT_DATABASE_STATEMENT_TIMEOUT_MS,
    MAX_DATABASE_STATEMENT_TIMEOUT_MS
  )

  return {
    connect_timeout: 15,
    idle_timeout: 20,
    max,
    prepare: false,
    connection: {
      application_name: 'astral-patch-site',
      statement_timeout: statementTimeoutMs
    }
  }
}

export function getDatabase(): DatabaseClient {
  const config = useRuntimeConfig()
  const databaseUrl = config.databaseUrl || process.env.DATABASE_URL

  if (!databaseUrl) {
    throw createError({
      statusCode: 500,
      statusMessage: 'Database is not configured'
    })
  }

  databaseClient ??= postgres(databaseUrl, resolveDatabaseClientOptions())

  return databaseClient
}

function getDatabaseErrorCode(error: unknown): string {
  if (!error || typeof error !== 'object') {
    return ''
  }

  const candidate = error as { code?: unknown, errno?: unknown, cause?: unknown }
  const code = typeof candidate.code === 'string'
    ? candidate.code
    : typeof candidate.errno === 'string'
      ? candidate.errno
      : ''

  if (code) {
    return code
  }

  return getDatabaseErrorCode(candidate.cause)
}

export async function withDatabaseRetry<T>(
  operation: (database: DatabaseClient) => Promise<T>,
  retries = 1
): Promise<T> {
  let attempt = 0

  while (true) {
    try {
      return await operation(getDatabase())
    } catch (error: unknown) {
      const code = getDatabaseErrorCode(error)

      if (attempt >= retries || !TRANSIENT_DATABASE_ERROR_CODES.has(code)) {
        throw error
      }

      attempt += 1
      await new Promise(resolve => setTimeout(resolve, 250 * attempt))
    }
  }
}
