import { getRouterParam } from 'h3'
import { requireEditorAuth } from '../../../../../utils/editor-auth'
import { getEditorDictionaryViewer, parseEditorDictionaryId } from '../../../../../utils/editor-dictionary'
import { updateEditorDictionaryEntry } from '../../../../../utils/editor-dictionary/entries'
import { readJsonBody } from '../../../../../utils/request-security'
import { parseUuid } from '../../../../../utils/validation'

export default defineEventHandler(async (event) => {
  const user = await requireEditorAuth(event, 'editor:write')
  const dictionaryId = parseEditorDictionaryId(getRouterParam(event, 'id'))
  const entryId = parseUuid(getRouterParam(event, 'entryId'), 'Invalid entry id')
  const body = await readJsonBody(event)

  return updateEditorDictionaryEntry(getEditorDictionaryViewer(user), dictionaryId, entryId, body)
})
