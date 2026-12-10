import { getRouterParam } from 'h3'
import { requireEditorAuth } from '../../../../utils/editor-auth'
import { getEditorDictionaryViewer, parseEditorDictionaryId } from '../../../../utils/editor-dictionary'
import { createEditorDictionaryEntry } from '../../../../utils/editor-dictionary/entries'
import { readJsonBody } from '../../../../utils/request-security'

export default defineEventHandler(async (event) => {
  const user = await requireEditorAuth(event, 'editor:write')
  const dictionaryId = parseEditorDictionaryId(getRouterParam(event, 'id'))
  const body = await readJsonBody(event)

  return createEditorDictionaryEntry(getEditorDictionaryViewer(user), dictionaryId, body)
})
