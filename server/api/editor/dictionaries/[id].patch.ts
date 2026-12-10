import { getRouterParam } from 'h3'
import { requireEditorAuth } from '../../../utils/editor-auth'
import { getEditorDictionaryViewer, parseEditorDictionaryId, updateEditorDictionary } from '../../../utils/editor-dictionary'
import { readJsonBody } from '../../../utils/request-security'

export default defineEventHandler(async (event) => {
  const user = await requireEditorAuth(event, 'editor:write')
  const dictionaryId = parseEditorDictionaryId(getRouterParam(event, 'id'))
  const body = await readJsonBody(event)

  return updateEditorDictionary(getEditorDictionaryViewer(user), dictionaryId, body)
})
