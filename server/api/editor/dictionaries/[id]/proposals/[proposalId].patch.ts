import { getRouterParam } from 'h3'
import { assertEditorAuthScope, requireEditorAuth } from '../../../../../utils/editor-auth'
import { getEditorDictionaryViewer, parseEditorDictionaryId } from '../../../../../utils/editor-dictionary'
import { decideGlossaryProposal } from '../../../../../utils/editor-dictionary/glossary'
import { parseUuid } from '../../../../../utils/validation'
import { readJsonBody } from '../../../../../utils/request-security'
import { assertEditorReviewRateLimit } from '../../../../../utils/editor-rate-limit'

export default defineEventHandler(async (event) => {
  const user = await requireEditorAuth(event, 'editor:read')
  const body = await readJsonBody(event)
  assertEditorAuthScope(event, body.action === 'withdraw' ? 'editor:write' : 'editor:review')
  await assertEditorReviewRateLimit(user.id)
  return decideGlossaryProposal(getEditorDictionaryViewer(user), parseEditorDictionaryId(getRouterParam(event, 'id')),
    parseUuid(getRouterParam(event, 'proposalId'), 'Invalid proposal id'), body)
})
