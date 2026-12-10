import { setResponseHeader, setResponseStatus } from 'h3'
import { requireCurrentSessionUser } from '../../utils/auth-user'
import { assertApiTokenManagementRateLimit, createUserApiToken } from '../../utils/api-tokens'
import { readJsonBody } from '../../utils/request-security'

export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'cache-control', 'no-store')
  const user = await requireCurrentSessionUser(event)
  const body = await readJsonBody(event)
  await assertApiTokenManagementRateLimit(user.id)

  const created = await createUserApiToken(user.id, body)
  setResponseStatus(event, 201)
  return created
})
