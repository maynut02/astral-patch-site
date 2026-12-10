import { getRouterParam } from 'h3'
import { requireEditorAuth } from '../../../../../utils/editor-auth'
import { getEditorDictionaryViewer, parseEditorDictionaryId } from '../../../../../utils/editor-dictionary'
import { deleteEditorDictionaryEntry } from '../../../../../utils/editor-dictionary/entries'
import { assertMutationRequest } from '../../../../../utils/request-security'
import { parseUuid } from '../../../../../utils/validation'

export default defineEventHandler(async (event) => {
  const user = await requireEditorAuth(event, 'editor:write')
  assertMutationRequest(event)
  const dictionaryId = parseEditorDictionaryId(getRouterParam(event, 'id'))
  const entryId = parseUuid(getRouterParam(event, 'entryId'), 'Invalid entry id')
  await deleteEditorDictionaryEntry(getEditorDictionaryViewer(user), dictionaryId, entryId)

  return { id: entryId, deleted: true }
})
