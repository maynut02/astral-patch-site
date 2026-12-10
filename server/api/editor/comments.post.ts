import { requireEditorAuth } from '../../utils/editor-auth'
import { createEditorComment } from '../../utils/editor-comments'
import { assertEditorCommentRateLimit } from '../../utils/editor-rate-limit'
import { readJsonBody } from '../../utils/request-security'
import { parseUuid } from '../../utils/validation'

export default defineEventHandler(async (event) => {
  const user = await requireEditorAuth(event, 'editor:write')
  await assertEditorCommentRateLimit(user.id)
  const body = await readJsonBody(event)
  const unitId = parseUuid(body.unitId, 'Invalid comment item id')

  return createEditorComment(unitId, user.id, body.body)
})
