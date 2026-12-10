import { getEditorAuthUser } from '../../../utils/editor-auth'
import { getEditorDictionaries, getEditorDictionaryViewer } from '../../../utils/editor-dictionary'

export default defineEventHandler(async (event) => {
  const user = await getEditorAuthUser(event, 'editor:read')

  return getEditorDictionaries(getEditorDictionaryViewer(user))
})
