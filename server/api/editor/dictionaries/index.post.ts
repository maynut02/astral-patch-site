import { requireEditorAuth } from '../../../utils/editor-auth'
import { createEditorDictionary, getEditorDictionaryViewer } from '../../../utils/editor-dictionary'
import { readJsonBody } from '../../../utils/request-security'

export default defineEventHandler(async (event) => {
  const user = await requireEditorAuth(event, 'editor:write')
  const body = await readJsonBody(event)

  return createEditorDictionary(getEditorDictionaryViewer(user), body)
})
