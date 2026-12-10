import { getQuery, getRouterParam } from 'h3'
import { requireEditorAuth } from '../../../../utils/editor-auth'
import { getEditorDictionaryViewer, parseEditorDictionaryId } from '../../../../utils/editor-dictionary'
import { getGlossaryProposals } from '../../../../utils/editor-dictionary/glossary'

export default defineEventHandler(async (event) => {
  const user = await requireEditorAuth(event, 'editor:read')
  return getGlossaryProposals(getEditorDictionaryViewer(user), parseEditorDictionaryId(getRouterParam(event, 'id')), getQuery(event))
})
