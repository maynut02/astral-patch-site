<script setup lang="ts">
import type { ConcreteComponent, PropType, VNodeChild } from 'vue'
import { computed, defineComponent, h, ref, resolveComponent } from 'vue'
import type { GitHubAlertType, MarkdownHastElement, MarkdownHastNode } from '~/utils/release-markdown'
import { parseGitHubMarkdown } from '~/utils/release-markdown'

const props = withDefaults(defineProps<{
  source: string
  baseUrl?: string
  imageBaseUrl?: string
  repository?: string
  defaultBranch?: string
  idPrefix?: string
  emptyText?: string
}>(), {
  emptyText: '등록된 릴리즈 노트가 없습니다.'
})

const containerRef = ref<HTMLElement | null>(null)

const nodes = computed(() => parseGitHubMarkdown(props.source, {
  baseUrl: props.baseUrl,
  imageBaseUrl: props.imageBaseUrl,
  repository: props.repository,
  defaultBranch: props.defaultBranch,
  idPrefix: props.idPrefix
}))

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'
])

const ALERT_META: Record<GitHubAlertType, { label: string, icon: string }> = {
  note: { label: 'Note', icon: 'i-tabler-info-circle' },
  tip: { label: 'Tip', icon: 'i-tabler-bulb' },
  important: { label: 'Important', icon: 'i-tabler-message-report' },
  warning: { label: 'Warning', icon: 'i-tabler-alert-triangle' },
  caution: { label: 'Caution', icon: 'i-tabler-alert-octagon' }
}

function isAlertType(value: unknown): value is GitHubAlertType {
  return typeof value === 'string' && value in ALERT_META
}

function extractCodeLanguage(codeNode: MarkdownHastElement): string {
  const className = typeof codeNode.properties.class === 'string' ? codeNode.properties.class : ''
  const match = className.match(/\blanguage-([a-z0-9_+#.-]+)\b/i)
  return match?.[1] ?? ''
}

function trimTrailingNewline(children: MarkdownHastNode[]): MarkdownHastNode[] {
  if (!children.length) {
    return children
  }
  const last = children[children.length - 1]
  if (last?.type !== 'text' || !last.value.endsWith('\n')) {
    return children
  }
  return [
    ...children.slice(0, -1),
    { type: 'text', value: last.value.slice(0, -1) }
  ]
}

function renderHastNode(node: MarkdownHastNode, iconComponent: ConcreteComponent | string): VNodeChild {
  if (node.type === 'text') {
    return node.value
  }

  if (node.tagName === 'blockquote') {
    const alertType = node.properties['data-github-alert']
    if (isAlertType(alertType)) {
      const meta = ALERT_META[alertType]
      return h('div', {
        'class': `gfm-alert gfm-alert--${alertType}`,
        'data-github-alert': alertType,
        'role': 'note'
      }, [
        h('p', { class: 'gfm-alert-title' }, [
          h(iconComponent, { 'name': meta.icon, 'class': 'gfm-alert-icon', 'aria-hidden': 'true' }),
          h('span', meta.label)
        ]),
        h('div', { class: 'gfm-alert-body' }, node.children.map(child => renderHastNode(child, iconComponent)))
      ])
    }
  }

  if (node.tagName === 'pre') {
    const elementChildren = node.children.filter((child): child is MarkdownHastElement => child.type === 'element')
    const codeChild = elementChildren.length === 1 && elementChildren[0]?.tagName === 'code'
      ? elementChildren[0]
      : null
    const language = codeChild ? extractCodeLanguage(codeChild) : ''
    const preChildren = codeChild
      ? [h('code', codeChild.properties, trimTrailingNewline(codeChild.children).map(child => renderHastNode(child, iconComponent)))]
      : node.children.map(child => renderHastNode(child, iconComponent))

    return h('div', { class: 'gfm-code-block' }, [
      ...(language ? [h('div', { class: 'gfm-code-lang' }, language)] : []),
      h('pre', { ...node.properties, class: 'gfm-pre editor-scrollbar' }, preChildren)
    ])
  }

  if (node.tagName === 'table') {
    return h('div', { class: 'gfm-table-wrap editor-scrollbar' }, [
      h('table', node.properties, node.children.map(child => renderHastNode(child, iconComponent)))
    ])
  }

  if (VOID_TAGS.has(node.tagName)) {
    return h(node.tagName, node.properties)
  }

  return h(
    node.tagName,
    node.properties,
    node.children.map(child => renderHastNode(child, iconComponent))
  )
}

const MarkdownTree = defineComponent({
  name: 'MarkdownTree',
  props: {
    nodes: {
      type: Array as PropType<MarkdownHastNode[]>,
      required: true
    }
  },
  setup(treeProps) {
    return () => {
      const iconComponent = resolveComponent('UIcon') as ConcreteComponent | string
      return treeProps.nodes.map(node => renderHastNode(node, iconComponent))
    }
  }
})

function findAnchorTarget(container: HTMLElement | null, fragment: string): HTMLElement | null {
  if (!fragment) {
    return null
  }
  const candidates = [fragment]
  try {
    const decoded = decodeURIComponent(fragment)
    if (decoded !== fragment) {
      candidates.push(decoded)
    }
  } catch {
    // Keep raw fragment only.
  }

  for (const id of candidates) {
    if (container && typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
      const scoped = container.querySelector<HTMLElement>(`#${CSS.escape(id)}`)
      if (scoped) {
        return scoped
      }
    }
    const globalTarget = document.getElementById(id)
    if (globalTarget) {
      return globalTarget
    }
  }

  return null
}

function handleAnchorClick(event: MouseEvent): void {
  const target = event.target instanceof Element ? event.target.closest('a[href^="#"]') : null
  if (!(target instanceof HTMLAnchorElement)) {
    return
  }
  const href = target.getAttribute('href')
  if (!href || href.length <= 1) {
    return
  }
  const destination = findAnchorTarget(containerRef.value, href.slice(1))
  if (!destination) {
    return
  }

  event.preventDefault()
  destination.scrollIntoView({ behavior: 'smooth', block: 'start' })
  if (!props.idPrefix && typeof window !== 'undefined' && window.history?.replaceState) {
    window.history.replaceState(null, '', href)
  }
}
</script>

<template>
  <div
    v-if="nodes.length"
    ref="containerRef"
    class="release-markdown"
    @click="handleAnchorClick"
  >
    <MarkdownTree :nodes="nodes" />
  </div>

  <p
    v-else
    class="text-sm text-muted"
  >
    {{ emptyText }}
  </p>
</template>
