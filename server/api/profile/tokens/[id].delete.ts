import { getRouterParam, setResponseHeader } from 'h3'
import { requireCurrentSessionUser } from '../../../utils/auth-user'
import { assertApiTokenManagementRateLimit, revokeUserApiToken } from '../../../utils/api-tokens'
import { assertMutationRequest } from '../../../utils/request-security'

export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'cache-control', 'no-store')
  const user = await requireCurrentSessionUser(event)
  assertMutationRequest(event)
  await assertApiTokenManagementRateLimit(user.id)

  return revokeUserApiToken(user.id, getRouterParam(event, 'id'))
})
