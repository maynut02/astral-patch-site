import { getRequestURL } from 'h3'
import { authenticateEditorBearerIfPresent } from '../utils/editor-auth'

export default defineEventHandler(async (event) => {
  const { pathname } = getRequestURL(event)
  if (pathname !== '/api/editor' && !pathname.startsWith('/api/editor/')) {
    return
  }

  await authenticateEditorBearerIfPresent(event)
})
