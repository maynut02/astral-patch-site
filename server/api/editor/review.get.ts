import { getQuery } from 'h3'
import { requireEditorAuth } from '../../utils/editor-auth'
import { assertEditorReviewPermission } from '../../utils/editor-approval'
import { getEditorTranslationLogs, parseEditorLogQuery } from '../../utils/editor-log'

export default defineEventHandler(async (event) => {
  const user = await requireEditorAuth(event, 'editor:review')
  assertEditorReviewPermission(user)

  const filters = parseEditorLogQuery({
    ...getQuery(event),
    status: 'pending'
  })

  return getEditorTranslationLogs(filters)
})
