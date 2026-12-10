import { getQuery, getRouterParam } from 'h3'
import { getEditorAuthUser } from '../../../../utils/editor-auth'
import {
  getEditorDictionaryViewer,
  parseEditorDictionaryId
} from '../../../../utils/editor-dictionary'
import { getEditorDictionaryEntries } from '../../../../utils/editor-dictionary/entries'

export default defineEventHandler(async (event) => {
  const user = await getEditorAuthUser(event, 'editor:read')
  const dictionaryId = parseEditorDictionaryId(getRouterParam(event, 'id'))
  const query = getQuery(event)

  return getEditorDictionaryEntries(getEditorDictionaryViewer(user), dictionaryId, {
    page: query.page,
    search: query.search,
    kind: query.kind,
    archived: query.archived
  })
})
