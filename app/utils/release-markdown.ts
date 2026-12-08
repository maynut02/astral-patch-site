import type { Element as HastElement, ElementContent as HastElementContent, Properties as HastProperties, Root as HastRoot } from 'hast'
import type { Blockquote, Content, Paragraph, PhrasingContent, Root as MdastRoot, Text } from 'mdast'
import { find, html as htmlPropertySchema } from 'property-information'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import type { Options as SanitizeSchema } from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import { unified } from 'unified'

export type GitHubAlertType = 'note' | 'tip' | 'important' | 'warning' | 'caution'

export interface GitHubMarkdownOptions {
  baseUrl?: string
  imageBaseUrl?: string
  idPrefix?: string
  repository?: string
  defaultBranch?: string
}

export interface MarkdownHastText {
  type: 'text'
  value: string
}

export interface MarkdownHastElement {
  type: 'element'
  tagName: string
  properties: Record<string, string | number | boolean>
  children: MarkdownHastNode[]
}

export type MarkdownHastNode = MarkdownHastText | MarkdownHastElement

const GITHUB_ALERT_TYPES = new Set<GitHubAlertType>(['note', 'tip', 'important', 'warning', 'caution'])
const ALIGN_VALUES = new Set(['left', 'center', 'right', 'justify'])
const IMG_ALIGN_VALUES = new Set(['left', 'center', 'right', 'top', 'middle', 'bottom'])
const DIR_VALUES = new Set(['ltr', 'rtl', 'auto'])
const VALIGN_VALUES = new Set(['top', 'middle', 'bottom', 'baseline'])
const TABLE_STRUCTURAL_TAGS = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr'])
const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])

const RESERVED_DOM_IDS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'tostring',
  'valueof',
  'window',
  'document',
  'location',
  'top',
  'self',
  'parent',
  'frames',
  'history',
  'navigator',
  'screen',
  'fetch',
  'eval',
  'alert',
  'confirm',
  'prompt',
  'localstorage',
  'sessionstorage',
  'indexeddb',
  'crypto',
  'performance',
  'console',
  'globalthis',
  'opener',
  'closed',
  'status',
  'length',
  'name',
  'origin',
  'event',
  'external',
  'customelements',
  'visualviewport',
  'cookiestore',
  'caches',
  'scheduler',
  'trustedtypes',
  'navigation',
  'nuxt',
  '__nuxt',
  '__nuxt__',
  'app'
])

const ALLOWED_TAGS = [
  'a', 'abbr', 'b', 'blockquote', 'br', 'code', 'dd', 'del', 'details', 'div', 'dl', 'dt',
  'em', 'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img',
  'input', 'ins', 'kbd', 'li', 'mark', 'ol', 'p', 'picture', 'pre', 'q', 'rp', 'rt',
  'ruby', 's', 'samp', 'section', 'small', 'source', 'span', 'strike', 'strong', 'sub',
  'summary', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'time', 'tr', 'tt',
  'u', 'ul', 'var', 'wbr'
] as const

const ALLOWED_TAG_SET = new Set<string>(ALLOWED_TAGS)

const STRIPPED_TAGS = [
  'script', 'style', 'iframe', 'object', 'embed', 'applet', 'svg', 'math',
  'noscript', 'template', 'form', 'textarea', 'select', 'option', 'button',
  'title', 'head', 'meta', 'link', 'base'
]

const SANITIZE_SCHEMA: SanitizeSchema = {
  ...defaultSchema,
  clobberPrefix: '',
  required: {},
  strip: STRIPPED_TAGS,
  tagNames: [...ALLOWED_TAGS],
  protocols: {
    href: ['http', 'https', 'mailto'],
    src: ['http', 'https'],
    cite: ['http', 'https']
  },
  attributes: {
    '*': ['dir', 'id', 'lang', 'title'],
    'a': [
      'href',
      'ariaDescribedBy',
      'ariaLabel',
      'ariaLabelledBy',
      'dataFootnoteRef',
      'dataFootnoteBackref',
      ['className', 'data-footnote-backref']
    ],
    'blockquote': ['cite', ['dataGithubAlert', 'note', 'tip', 'important', 'warning', 'caution']],
    'code': [['className', /^language-[a-z0-9_+#.-]+$/i]],
    'details': ['open'],
    'div': ['align'],
    'h1': ['align'],
    'h2': ['align', ['className', 'sr-only']],
    'h3': ['align'],
    'h4': ['align'],
    'h5': ['align'],
    'h6': ['align'],
    'img': ['src', 'alt', 'width', 'height', 'align', 'ariaDescribedBy', 'ariaLabel', 'ariaLabelledBy'],
    'input': [['type', 'checkbox'], ['disabled', true], 'checked'],
    'li': ['value', ['className', 'task-list-item']],
    'ol': ['start', 'reversed', 'type', ['className', 'contains-task-list']],
    'p': ['align'],
    'section': ['dataFootnotes', ['className', 'footnotes']],
    'source': ['srcSet', 'media', 'type'],
    'table': ['align'],
    'tbody': ['align', 'vAlign'],
    'td': ['align', 'colSpan', 'rowSpan', 'scope', 'vAlign'],
    'tfoot': ['align', 'vAlign'],
    'th': ['align', 'colSpan', 'rowSpan', 'scope', 'vAlign'],
    'thead': ['align', 'vAlign'],
    'time': ['dateTime'],
    'tr': ['align', 'vAlign'],
    'ul': [['className', 'contains-task-list']]
  }
}

export function encodeGitHubPath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/')
}

export function slugifyGitHubHeading(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N} _-]/gu, '')
    .replace(/ /g, '-')
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code <= 31 || code === 127) {
      return true
    }
  }
  return false
}

function normalizeIdPrefix(idPrefix?: string): string {
  if (!idPrefix) {
    return ''
  }
  return idPrefix.replace(/[^a-zA-Z0-9_-]/g, '')
}

function guardDomId(rawId: string, idPrefix: string): string {
  const cleaned = rawId.trim()
  if (!cleaned) {
    return ''
  }
  if (idPrefix) {
    return `${idPrefix}${cleaned}`
  }
  const lower = cleaned.toLowerCase()
  if (RESERVED_DOM_IDS.has(lower) || lower.startsWith('__')) {
    return `md-${cleaned}`
  }
  return cleaned
}

interface RepoContext {
  repository: string | null
  repoBlobRoot: string | null
  repoRawRoot: string | null
  releaseRepoUrl: string | null
}

function resolveRepoContext(options: GitHubMarkdownOptions): RepoContext {
  let repository: string | null = null
  let repoBlobRoot: string | null = null
  let repoRawRoot: string | null = null
  let releaseRepoUrl: string | null = null

  const normalizedRepo = options.repository?.trim()
  const normalizedBranch = options.defaultBranch?.trim()
  if (normalizedRepo && /^[a-z0-9._-]+\/[a-z0-9._-]+$/i.test(normalizedRepo)) {
    repository = normalizedRepo
    if (normalizedBranch) {
      const encodedBranch = encodeGitHubPath(normalizedBranch)
      repoBlobRoot = `https://github.com/${repository}/blob/${encodedBranch}/`
      repoRawRoot = `https://raw.githubusercontent.com/${repository}/${encodedBranch}/`
    }
  }

  if (options.baseUrl) {
    try {
      const url = new URL(options.baseUrl)
      if (url.origin === 'https://github.com' && !url.username && !url.password) {
        const releaseMatch = url.pathname.match(/^\/([^/]+\/[^/]+)\/releases(?:\/|$)/)
        if (releaseMatch?.[1]) {
          releaseRepoUrl = `${url.origin}/${releaseMatch[1]}`
          repository ??= releaseMatch[1]
        }

        const blobMatch = url.pathname.match(/^\/([^/]+\/[^/]+)\/blob\/([^/]+)(?:\/|$)/)
        if (blobMatch?.[1] && blobMatch[2]) {
          repository ??= blobMatch[1]
          repoBlobRoot ??= `${url.origin}/${blobMatch[1]}/blob/${blobMatch[2]}/`
          repoRawRoot ??= `https://raw.githubusercontent.com/${blobMatch[1]}/${blobMatch[2]}/`
        }
      }
    } catch {
      // Ignore malformed base URLs; resolution will fail closed.
    }
  }

  if (!repoRawRoot && options.imageBaseUrl) {
    try {
      const url = new URL(options.imageBaseUrl)
      if (url.origin === 'https://raw.githubusercontent.com' && !url.username && !url.password) {
        const rawMatch = url.pathname.match(/^\/([^/]+\/[^/]+)\/([^/]+)(?:\/|$)/)
        if (rawMatch?.[1] && rawMatch[2]) {
          repository ??= rawMatch[1]
          repoRawRoot = `${url.origin}/${rawMatch[1]}/${rawMatch[2]}/`
        }
      }
    } catch {
      // Ignore malformed image base URLs.
    }
  }

  return { repository, repoBlobRoot, repoRawRoot, releaseRepoUrl }
}

function rewriteGitHubBlobImageUrl(href: string): string {
  try {
    const url = new URL(href)
    if (url.origin !== 'https://github.com' || url.username || url.password) {
      return href
    }
    const match = url.pathname.match(/^\/([^/]+\/[^/]+)\/blob\/(.+)$/)
    if (!match?.[1] || !match[2]) {
      return href
    }
    const rawUrl = new URL(`https://raw.githubusercontent.com/${match[1]}/${match[2]}`)
    const params = new URLSearchParams(url.search)
    if (params.get('raw') === 'true' || params.get('raw') === '1') {
      params.delete('raw')
    }
    const search = params.toString()
    rawUrl.search = search ? `?${search}` : ''
    rawUrl.hash = url.hash
    return rawUrl.href
  } catch {
    return href
  }
}

export function resolveGitHubMarkdownUrl(
  value: string,
  options: GitHubMarkdownOptions = {},
  image = false
): string | null {
  const trimmed = value.trim()
  if (!trimmed || hasControlChars(trimmed)) {
    return null
  }

  if (trimmed.startsWith('#')) {
    return image ? null : trimmed
  }

  const context = resolveRepoContext(options)
  const effectiveBase = image ? (options.imageBaseUrl ?? options.baseUrl) : options.baseUrl
  let resolved: string

  if (trimmed.startsWith('//')) {
    try {
      resolved = new URL(`https:${trimmed}`).href
    } catch {
      return null
    }
  } else if (trimmed.startsWith('/')) {
    if (image && context.repoRawRoot) {
      try {
        resolved = new URL(trimmed.slice(1), context.repoRawRoot).href
      } catch {
        return null
      }
    } else if (!image && context.repoBlobRoot) {
      try {
        const isRepoAbsolutePath = context.repository
          && trimmed.toLowerCase().startsWith(`/${context.repository.toLowerCase()}/`)
        resolved = isRepoAbsolutePath
          ? new URL(trimmed, 'https://github.com').href
          : new URL(trimmed.slice(1), context.repoBlobRoot).href
      } catch {
        return null
      }
    } else if (effectiveBase) {
      try {
        resolved = new URL(trimmed, effectiveBase).href
      } catch {
        return null
      }
    } else {
      return trimmed
    }
  } else if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    try {
      resolved = new URL(trimmed).href
    } catch {
      return null
    }
  } else if (effectiveBase) {
    try {
      resolved = new URL(trimmed, effectiveBase).href
    } catch {
      return null
    }
  } else {
    return null
  }

  try {
    const parsed = new URL(resolved)
    if (image) {
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return null
      }
      return rewriteGitHubBlobImageUrl(parsed.href)
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:' && parsed.protocol !== 'mailto:') {
      return null
    }
    return parsed.href
  } catch {
    return null
  }
}

function resolveSrcSet(rawSrcSet: string, options: GitHubMarkdownOptions): string | null {
  const candidates: string[] = []
  let rest = rawSrcSet.trim()

  while (rest.length > 0) {
    const match = rest.match(/^(\S+?)(?:([ \t]+(?:\d+(?:\.\d+)?[wx]))?)(?:[ \t]*,[ \t]*|$)/)
    if (!match?.[1]) {
      break
    }

    const rawUrl = match[1].replace(/,+$/, '')
    const descriptor = match[2]?.trim() ?? ''
    const resolved = resolveGitHubMarkdownUrl(rawUrl, options, true)
    if (resolved) {
      candidates.push(descriptor ? `${resolved} ${descriptor}` : resolved)
    }

    if (match[0].length === 0) {
      break
    }
    rest = rest.slice(match[0].length)
  }

  return candidates.length ? candidates.join(', ') : null
}

function findEscapedPositions(raw: string, value: string): Set<number> {
  const escaped = new Set<number>()
  if (!raw.includes('\\')) {
    return escaped
  }

  let r = 0
  let v = 0
  while (r < raw.length && v < value.length) {
    const nextChar = raw[r + 1]
    if (
      raw[r] === '\\'
      && nextChar !== undefined
      && nextChar === value[v]
      && /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/.test(nextChar)
    ) {
      escaped.add(v)
      r += 2
      v += 1
      continue
    }

    if (raw[r] === value[v]) {
      r += 1
      v += 1
      continue
    }

    if (raw[r] === '\r' && raw[r + 1] === '\n' && value[v] === '\n') {
      r += 2
      v += 1
      continue
    }

    if (raw[r] === '&') {
      const semi = raw.indexOf(';', r + 1)
      if (semi !== -1 && semi - r <= 32) {
        r = semi + 1
        v += 1
        continue
      }
    }

    r += 1
    v += 1
  }

  return escaped
}

function transformGitHubAlerts(node: MdastRoot | Content, insideAlert = false): void {
  if (!('children' in node) || !Array.isArray(node.children)) {
    return
  }

  for (const child of node.children) {
    if (child.type === 'blockquote') {
      const alertType = insideAlert ? null : extractGitHubAlert(child)
      if (alertType) {
        const existingData = (child.data ?? {}) as Record<string, unknown>
        const existingProps = (existingData.hProperties ?? {}) as Record<string, unknown>
        child.data = {
          ...existingData,
          hProperties: {
            ...existingProps,
            dataGithubAlert: alertType
          }
        }
        transformGitHubAlerts(child, true)
        continue
      }
    }

    transformGitHubAlerts(child as Content, insideAlert)
  }
}

function extractGitHubAlert(blockquote: Blockquote): GitHubAlertType | null {
  const firstChild = blockquote.children[0]
  if (!firstChild || firstChild.type !== 'paragraph') {
    return null
  }

  const firstInline = firstChild.children[0]
  if (!firstInline || firstInline.type !== 'text') {
    return null
  }

  const match = firstInline.value.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(\r?\n|$)/i)
  if (!match?.[1]) {
    return null
  }

  const endedAtEndOfText = match[2] === ''
  if (endedAtEndOfText && firstChild.children.length > 1 && firstChild.children[1]?.type !== 'break') {
    return null
  }

  const alertType = match[1].toLowerCase() as GitHubAlertType
  const remainder = firstInline.value.slice(match[0].length)
  if (remainder) {
    firstInline.value = remainder
  } else {
    firstChild.children.shift()
    if (firstChild.children[0]?.type === 'break') {
      firstChild.children.shift()
    }
    if (!firstChild.children.length) {
      blockquote.children.shift()
    }
  }

  return alertType
}

const RELEASE_REFERENCE_PATTERN = /\(([0-9a-f]{7,40})\)|(^|[\s(])#([1-9]\d{0,5})(?![0-9a-zA-Z_-])/gi

function splitReleaseReferenceText(
  node: Text,
  source: string,
  repoBaseUrl: string
): PhrasingContent[] | null {
  const value = node.value
  if (!value.includes('(') && !value.includes('#')) {
    return null
  }

  const startOffset = node.position?.start?.offset
  const endOffset = node.position?.end?.offset
  const raw = typeof startOffset === 'number' && typeof endOffset === 'number'
    ? source.slice(startOffset, endOffset)
    : value
  const escaped = findEscapedPositions(raw, value)

  RELEASE_REFERENCE_PATTERN.lastIndex = 0
  const replacement: PhrasingContent[] = []
  let lastIndex = 0
  let changed = false

  for (let match = RELEASE_REFERENCE_PATTERN.exec(value); match; match = RELEASE_REFERENCE_PATTERN.exec(value)) {
    const matchStart = match.index
    const commitHash = match[1]
    const issuePrefix = match[2]
    const issueNumber = match[3]

    if (commitHash) {
      if (escaped.has(matchStart)) {
        continue
      }
      const before = value.slice(lastIndex, matchStart + 1)
      if (before) {
        replacement.push({ type: 'text', value: before })
      }
      replacement.push({
        type: 'link',
        url: `${repoBaseUrl}/commit/${commitHash}`,
        children: [{ type: 'text', value: commitHash }]
      })
      lastIndex = matchStart + 1 + commitHash.length
      changed = true
      continue
    }

    if (issueNumber) {
      const hashIndex = matchStart + (issuePrefix?.length ?? 0)
      if (escaped.has(hashIndex)) {
        continue
      }
      const before = value.slice(lastIndex, hashIndex)
      if (before) {
        replacement.push({ type: 'text', value: before })
      }
      replacement.push({
        type: 'link',
        url: `${repoBaseUrl}/issues/${issueNumber}`,
        children: [{ type: 'text', value: `#${issueNumber}` }]
      })
      lastIndex = hashIndex + 1 + issueNumber.length
      changed = true
    }
  }

  if (!changed) {
    return null
  }

  if (lastIndex < value.length) {
    replacement.push({ type: 'text', value: value.slice(lastIndex) })
  }
  return replacement
}

function transformReleaseReferences(
  node: MdastRoot | Content,
  source: string,
  repoBaseUrl: string
): void {
  if (
    node.type === 'code'
    || node.type === 'inlineCode'
    || node.type === 'html'
    || node.type === 'link'
    || node.type === 'linkReference'
    || node.type === 'definition'
    || node.type === 'image'
    || node.type === 'imageReference'
  ) {
    return
  }

  if (!('children' in node) || !Array.isArray(node.children)) {
    return
  }

  const nextChildren: Content[] = []
  let replaced = false

  for (const child of node.children) {
    if (child.type === 'text') {
      const parts = splitReleaseReferenceText(child, source, repoBaseUrl)
      if (parts) {
        nextChildren.push(...(parts as Content[]))
        replaced = true
        continue
      }
    } else {
      transformReleaseReferences(child as Content, source, repoBaseUrl)
    }
    nextChildren.push(child as Content)
  }

  if (replaced) {
    (node as Paragraph).children = nextChildren as PhrasingContent[]
  }
}

function extractHastText(node: HastElement | HastElementContent): string {
  if (node.type === 'text') {
    return node.value
  }
  if (node.type !== 'element') {
    return ''
  }
  return node.children.map(extractHastText).join('')
}

function getStringProperty(properties: HastProperties | undefined, key: string): string | null {
  const value = properties?.[key]
  if (typeof value === 'string') {
    return value
  }
  if (typeof value === 'number') {
    return String(value)
  }
  return null
}

function getClassNames(properties: HastProperties | undefined): string[] {
  const value: unknown = properties?.className
  if (Array.isArray(value)) {
    return value.map(String).filter(Boolean)
  }
  if (typeof value === 'string') {
    return value.split(/\s+/).filter(Boolean)
  }
  return []
}

function assignDocumentIds(root: HastRoot, idPrefix: string): Map<string, string> {
  const anchorMap = new Map<string, string>()
  const slugCounts = new Map<string, number>()
  const usedIds = new Set<string>()
  const footnotePrefix = idPrefix || 'user-content-'

  const registerAnchor = (rawKey: string, finalId: string) => {
    if (!anchorMap.has(rawKey)) {
      anchorMap.set(rawKey, finalId)
    }
    const lower = rawKey.toLowerCase()
    if (!anchorMap.has(lower)) {
      anchorMap.set(lower, finalId)
    }
  }

  const walk = (children: HastElementContent[], insideFootnotes: boolean) => {
    for (const child of children) {
      if (child.type !== 'element') {
        continue
      }

      const props = (child.properties ??= {})
      const classes = getClassNames(props)
      const isFootnoteSection = child.tagName === 'section' && (classes.includes('footnotes') || 'dataFootnotes' in props)
      const inFootnotes = insideFootnotes || isFootnoteSection
      const existingId = getStringProperty(props, 'id')?.trim() ?? ''

      if (existingId) {
        const isFootnoteId = inFootnotes || existingId.startsWith('fn-') || existingId.startsWith('fnref-') || existingId === 'footnote-label'
        const finalId = isFootnoteId
          ? `${footnotePrefix}${existingId}`
          : guardDomId(existingId, idPrefix)
        props.id = finalId
        usedIds.add(finalId)
        registerAnchor(existingId, finalId)
      } else if (HEADING_TAGS.has(child.tagName) && !inFootnotes) {
        const baseSlug = slugifyGitHubHeading(extractHastText(child))
        if (baseSlug) {
          let count = slugCounts.get(baseSlug) ?? 0
          let candidateSlug = count === 0 ? baseSlug : `${baseSlug}-${count}`
          let finalId = guardDomId(candidateSlug, idPrefix)
          while (usedIds.has(finalId)) {
            count += 1
            candidateSlug = `${baseSlug}-${count}`
            finalId = guardDomId(candidateSlug, idPrefix)
          }
          slugCounts.set(baseSlug, count + 1)
          props.id = finalId
          usedIds.add(finalId)
          registerAnchor(candidateSlug, finalId)
        }
      }

      walk(child.children, inFootnotes)
    }
  }

  walk(root.children as HastElementContent[], false)
  return anchorMap
}

function resolveAnchorHref(rawHref: string, anchorMap: Map<string, string>, idPrefix: string): string {
  const rawFragment = rawHref.slice(1)
  if (!rawFragment) {
    return '#'
  }

  let decoded: string
  try {
    decoded = decodeURIComponent(rawFragment)
  } catch {
    decoded = rawFragment
  }

  const matched = anchorMap.get(rawFragment)
    ?? anchorMap.get(decoded)
    ?? anchorMap.get(decoded.toLowerCase())
    ?? anchorMap.get(slugifyGitHubHeading(decoded))

  if (matched) {
    return `#${matched}`
  }

  return `#${guardDomId(decoded, idPrefix)}`
}

function toSafeDimension(value: string): string | null {
  const trimmed = value.trim()
  return /^\d+(?:px|%)?$/i.test(trimmed) ? trimmed : null
}

function toSafePositiveInt(value: string | number | boolean, max = 100): number | null {
  const num = typeof value === 'number' ? value : Number.parseInt(String(value), 10)
  if (!Number.isSafeInteger(num) || num < 1 || num > max) {
    return null
  }
  return num
}

function normalizeElementProperties(
  element: HastElement,
  options: GitHubMarkdownOptions,
  anchorMap: Map<string, string>,
  idPrefix: string,
  insideTaskListItem: boolean
): { properties: Record<string, string | number | boolean>, drop?: boolean, unwrap?: boolean } {
  const rawProps = element.properties ?? {}
  const tag = element.tagName
  const out: Record<string, string | number | boolean> = {}

  if (tag === 'input') {
    const type = getStringProperty(rawProps, 'type')?.toLowerCase()
    const disabled = rawProps.disabled === true || rawProps.disabled === '' || rawProps.disabled === 'disabled'
    if (!insideTaskListItem || type !== 'checkbox' || !disabled) {
      return { properties: {}, drop: true }
    }
    out.type = 'checkbox'
    out.disabled = true
    if (rawProps.checked === true || rawProps.checked === '' || rawProps.checked === 'checked') {
      out.checked = true
    }
    return { properties: out }
  }

  if (tag === 'img') {
    const rawSrc = getStringProperty(rawProps, 'src')
    const resolvedSrc = rawSrc ? resolveGitHubMarkdownUrl(rawSrc, options, true) : null
    if (!resolvedSrc) {
      return { properties: {}, drop: true }
    }
    out.src = resolvedSrc
    out.alt = getStringProperty(rawProps, 'alt') ?? ''
    out.loading = 'lazy'
    out.referrerpolicy = 'no-referrer'

    const title = getStringProperty(rawProps, 'title')
    if (title) out.title = title

    const width = getStringProperty(rawProps, 'width')
    const safeWidth = width ? toSafeDimension(width) : null
    if (safeWidth) out.width = safeWidth

    const height = getStringProperty(rawProps, 'height')
    const safeHeight = height ? toSafeDimension(height) : null
    if (safeHeight) out.height = safeHeight

    const align = getStringProperty(rawProps, 'align')?.trim().toLowerCase()
    if (align && IMG_ALIGN_VALUES.has(align)) {
      out.align = align
    }

    const id = getStringProperty(rawProps, 'id')?.trim()
    if (id) out.id = id

    return { properties: out }
  }

  if (tag === 'source') {
    const rawSrcSet = getStringProperty(rawProps, 'srcSet')
    const resolvedSrcSet = rawSrcSet ? resolveSrcSet(rawSrcSet, options) : null
    if (!resolvedSrcSet) {
      return { properties: {}, drop: true }
    }
    out.srcset = resolvedSrcSet

    const media = getStringProperty(rawProps, 'media')?.trim()
    if (media) {
      const mediaMatch = media.match(/^\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)$/i)
      if (!mediaMatch?.[1]) {
        return { properties: {}, drop: true }
      }
      out.media = `(prefers-color-scheme: ${mediaMatch[1].toLowerCase()})`
    }

    const mimeType = getStringProperty(rawProps, 'type')?.trim()
    if (mimeType && /^image\/[a-z0-9.+-]+$/i.test(mimeType)) {
      out.type = mimeType
    }

    return { properties: out }
  }

  let hasSafeHref = false
  if (tag === 'a') {
    const rawHref = getStringProperty(rawProps, 'href')
    if (rawHref !== null) {
      const resolvedHref = resolveGitHubMarkdownUrl(rawHref, options, false)
      if (!resolvedHref) {
        const id = getStringProperty(rawProps, 'id')?.trim()
        return { properties: {}, unwrap: !id }
      }
      hasSafeHref = true
      if (resolvedHref.startsWith('#')) {
        out.href = resolveAnchorHref(resolvedHref, anchorMap, idPrefix)
      } else {
        out.href = resolvedHref
        if (!resolvedHref.startsWith('/')) {
          out.target = '_blank'
          out.rel = 'noopener noreferrer'
        }
      }
    } else {
      const id = getStringProperty(rawProps, 'id')?.trim()
      if (!id) {
        return { properties: {}, unwrap: true }
      }
    }
  }

  for (const [propName, propValue] of Object.entries(rawProps)) {
    if (propValue === null || propValue === undefined || propValue === false) {
      continue
    }
    if (propName === 'href' || propName === 'src' || propName === 'srcSet') {
      continue
    }

    const info = find(htmlPropertySchema, propName)
    const attrName = info.attribute.toLowerCase()

    if (
      attrName.startsWith('on')
      || attrName === 'style'
      || attrName === 'srcdoc'
      || attrName === 'formaction'
      || attrName === 'name'
      || attrName === 'action'
      || attrName === 'target'
      || attrName === 'rel'
    ) {
      continue
    }

    if (attrName === 'class') {
      const classes = getClassNames(rawProps)
      if (classes.length) {
        out.class = classes.join(' ')
      }
      continue
    }

    if (attrName === 'align') {
      const lower = String(propValue).trim().toLowerCase()
      if (ALIGN_VALUES.has(lower)) {
        out.align = lower
      }
      continue
    }

    if (attrName === 'valign') {
      const lower = String(propValue).trim().toLowerCase()
      if (VALIGN_VALUES.has(lower)) {
        out.valign = lower
      }
      continue
    }

    if (attrName === 'dir') {
      const lower = String(propValue).trim().toLowerCase()
      if (DIR_VALUES.has(lower)) {
        out.dir = lower
      }
      continue
    }

    if (attrName === 'colspan' || attrName === 'rowspan') {
      const span = toSafePositiveInt(propValue as string | number | boolean, 100)
      if (span !== null && span > 1) {
        out[attrName] = span
      }
      continue
    }

    if (attrName === 'start' || attrName === 'value') {
      const num = Number.parseInt(String(propValue), 10)
      if (Number.isSafeInteger(num) && num >= -100_000 && num <= 100_000) {
        out[attrName] = num
      }
      continue
    }

    if (attrName === 'data-github-alert') {
      const alertType = String(propValue).trim().toLowerCase() as GitHubAlertType
      if (tag === 'blockquote' && GITHUB_ALERT_TYPES.has(alertType)) {
        out['data-github-alert'] = alertType
      }
      continue
    }

    if (attrName === 'cite') {
      const resolvedCite = resolveGitHubMarkdownUrl(String(propValue), options, false)
      if (resolvedCite && /^https?:\/\//i.test(resolvedCite)) {
        out.cite = resolvedCite
      }
      continue
    }

    if (attrName === 'aria-describedby' || attrName === 'aria-labelledby') {
      const ids = (Array.isArray(propValue) ? propValue : String(propValue).split(/\s+/))
        .map(item => String(item).trim())
        .filter(Boolean)
        .map(item => anchorMap.get(item) ?? anchorMap.get(item.toLowerCase()) ?? item)
      if (ids.length) {
        out[attrName] = ids.join(' ')
      }
      continue
    }

    if (propValue === true || propValue === '') {
      out[attrName] = attrName === 'open' || attrName === 'reversed' ? true : ''
      continue
    }

    if (Array.isArray(propValue)) {
      const joined = propValue.map(String).filter(Boolean).join(' ')
      if (joined) {
        out[attrName] = joined
      }
      continue
    }

    if (typeof propValue === 'string' || typeof propValue === 'number') {
      out[attrName] = propValue
    }
  }

  if (tag === 'a' && !hasSafeHref && !out.id) {
    return { properties: {}, unwrap: true }
  }

  return { properties: out }
}

function normalizeHastChildren(
  children: HastElementContent[],
  options: GitHubMarkdownOptions,
  anchorMap: Map<string, string>,
  idPrefix: string,
  insideAnchor: boolean,
  insideTaskListItem: boolean,
  parentTag: string | null
): MarkdownHastNode[] {
  const result: MarkdownHastNode[] = []

  for (const child of children) {
    if (child.type === 'text') {
      if (parentTag && TABLE_STRUCTURAL_TAGS.has(parentTag) && !child.value.trim()) {
        continue
      }
      result.push({ type: 'text', value: child.value })
      continue
    }

    if (child.type !== 'element') {
      continue
    }

    if (!ALLOWED_TAG_SET.has(child.tagName)) {
      continue
    }

    if (child.tagName === 'a' && insideAnchor) {
      result.push(...normalizeHastChildren(child.children, options, anchorMap, idPrefix, true, insideTaskListItem, parentTag))
      continue
    }

    const normalized = normalizeElementProperties(child, options, anchorMap, idPrefix, insideTaskListItem)
    if (normalized.drop) {
      continue
    }

    const nextInsideAnchor = insideAnchor || (child.tagName === 'a' && !normalized.unwrap)
    const isTaskListItem = child.tagName === 'li' && getClassNames(child.properties).includes('task-list-item')
    const nextInsideTaskListItem = isTaskListItem || (insideTaskListItem && child.tagName === 'p')
    const normalizedChildren = normalizeHastChildren(
      child.children,
      options,
      anchorMap,
      idPrefix,
      nextInsideAnchor,
      nextInsideTaskListItem,
      normalized.unwrap ? parentTag : child.tagName
    )

    if (normalized.unwrap) {
      result.push(...normalizedChildren)
      continue
    }

    result.push({
      type: 'element',
      tagName: child.tagName,
      properties: normalized.properties,
      children: normalizedChildren
    })
  }

  return result
}

function trimRootWhitespace(nodes: MarkdownHastNode[]): MarkdownHastNode[] {
  let start = 0
  let end = nodes.length

  while (start < end) {
    const node = nodes[start]
    if (node?.type === 'text' && !node.value.trim()) {
      start += 1
    } else {
      break
    }
  }

  while (end > start) {
    const node = nodes[end - 1]
    if (node?.type === 'text' && !node.value.trim()) {
      end -= 1
    } else {
      break
    }
  }

  return nodes.slice(start, end)
}

const mdastParser = unified()
  .use(remarkParse)
  .use(remarkGfm, { singleTilde: false })
  .freeze()

const mdastToSanitizedHast = unified()
  .use(remarkRehype, {
    allowDangerousHtml: true,
    clobberPrefix: '',
    footnoteLabel: '각주',
    footnoteBackLabel: '본문으로 돌아가기'
  })
  .use(rehypeRaw)
  .use(rehypeSanitize, SANITIZE_SCHEMA)
  .freeze()

export function parseGitHubMarkdown(
  source: string,
  options: GitHubMarkdownOptions = {}
): MarkdownHastNode[] {
  if (!source || !source.trim()) {
    return []
  }

  const normalizedSource = source.replace(/\r\n?/g, '\n')
  const context = resolveRepoContext(options)
  const idPrefix = normalizeIdPrefix(options.idPrefix)

  const mdast = mdastParser.parse(normalizedSource) as MdastRoot
  transformGitHubAlerts(mdast)
  if (context.releaseRepoUrl) {
    transformReleaseReferences(mdast, normalizedSource, context.releaseRepoUrl)
  }

  const hast = mdastToSanitizedHast.runSync(mdast) as HastRoot
  const anchorMap = assignDocumentIds(hast, idPrefix)
  const normalized = normalizeHastChildren(
    hast.children as HastElementContent[],
    options,
    anchorMap,
    idPrefix,
    false,
    false,
    null
  )

  return trimRootWhitespace(normalized)
}
