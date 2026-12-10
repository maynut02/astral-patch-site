import { setResponseHeader } from 'h3'
import { requireCurrentSessionUser } from '../../utils/auth-user'
import { listUserApiTokens } from '../../utils/api-tokens'

export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'cache-control', 'no-store')
  const user = await requireCurrentSessionUser(event)

  return listUserApiTokens(user.id)
})
