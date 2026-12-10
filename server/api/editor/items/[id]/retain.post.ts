import { getRouterParam } from 'h3'
import { requireEditorAuth } from '../../../../utils/editor-auth'
import { parseEditorUnitId, retainEditorTranslation } from '../../../../utils/editor-changes'
import { assertEditorMutationRateLimit } from '../../../../utils/editor-rate-limit'
import { assertMutationRequest } from '../../../../utils/request-security'

export default defineEventHandler(async (event) => {
  const user = await requireEditorAuth(event, 'editor:write')
  assertMutationRequest(event)
  await assertEditorMutationRateLimit(user.id)
  const unitId = parseEditorUnitId(getRouterParam(event, 'id'))

  return retainEditorTranslation(unitId, user.id)
})
