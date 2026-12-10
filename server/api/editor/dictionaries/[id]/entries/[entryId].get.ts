import { getRouterParam } from 'h3'
import { getEditorAuthUser } from '../../../../../utils/editor-auth'
import { getEditorDictionaryViewer, parseEditorDictionaryId } from '../../../../../utils/editor-dictionary'
import { getEditorDictionaryEntry } from '../../../../../utils/editor-dictionary/entries'
import { parseUuid } from '../../../../../utils/validation'

export default defineEventHandler(async (event) => {
  const user = await getEditorAuthUser(event, 'editor:read')
  return getEditorDictionaryEntry(getEditorDictionaryViewer(user), parseEditorDictionaryId(getRouterParam(event, 'id')),
    parseUuid(getRouterParam(event, 'entryId'), 'Invalid entry id'))
})
