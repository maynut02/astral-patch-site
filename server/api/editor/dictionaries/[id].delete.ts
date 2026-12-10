import { getRouterParam } from 'h3'
import { requireEditorAuth } from '../../../utils/editor-auth'
import { deleteEditorDictionary, getEditorDictionaryViewer, parseEditorDictionaryId } from '../../../utils/editor-dictionary'
import { assertMutationRequest } from '../../../utils/request-security'

export default defineEventHandler(async (event) => {
  const user = await requireEditorAuth(event, 'editor:write')
  assertMutationRequest(event)
  const dictionaryId = parseEditorDictionaryId(getRouterParam(event, 'id'))
  await deleteEditorDictionary(getEditorDictionaryViewer(user), dictionaryId)

  return { id: dictionaryId, deleted: true }
})
