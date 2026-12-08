import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as releaseMarkdown from '../app/utils/release-markdown.ts'

const { parseGitHubMarkdown, resolveGitHubMarkdownUrl, slugifyGitHubHeading } = releaseMarkdown

// Use Nuxt's installed Vue packages to compile and render the real component.
const nuxtRequire = createRequire(import.meta.resolve('nuxt/package.json'))
const { compileScript, parse } = nuxtRequire('@vue/compiler-sfc')
const vue = nuxtRequire('vue')
const { createSSRApp, h } = vue
const { renderToString } = nuxtRequire('@vue/server-renderer')

async function loadComponent(filename) {
  const source = await readFile(new URL(`../app/components/${filename}`, import.meta.url), 'utf8')
  const { descriptor, errors } = parse(source, { filename })
  assert.deepEqual(errors, [])
  const compiled = compileScript(descriptor, { id: filename, inlineTemplate: true })
  const { outputText } = ts.transpileModule(compiled.content, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  })
  const componentModule = { exports: {} }
  runInNewContext(outputText, {
    module: componentModule,
    exports: componentModule.exports,
    require: (name) => {
      if (name === '~/utils/release-markdown') return releaseMarkdown
      if (name === 'vue') return vue
      return nuxtRequire(name)
    }
  })
  return componentModule.exports.default
}

const ReleaseMarkdown = await loadComponent('ReleaseMarkdown.vue')

async function renderRelease(source, props = {}) {
  const componentProps = typeof props === 'string'
    ? { source, baseUrl: props }
    : { source, ...props }
  const app = createSSRApp(ReleaseMarkdown, componentProps)
  app.component('UIcon', {
    props: ['name'],
    render() {
      return h('span', { 'data-icon': this.name })
    }
  })
  app.config.warnHandler = warning => assert.fail(warning)
  return (await renderToString(app)).replace(/<!--[\s\S]*?-->/g, '')
}

function walkElements(nodes, visitor) {
  for (const node of nodes) {
    if (node.type === 'element') {
      visitor(node)
      walkElements(node.children, visitor)
    }
  }
}

function assertNoNestedLinks(nodes, insideLink = false) {
  for (const node of nodes) {
    if (node.type === 'element') {
      assert.ok(!(insideLink && node.tagName === 'a'), 'an anchor must never contain another anchor')
      assertNoNestedLinks(node.children, insideLink || node.tagName === 'a')
    }
  }
}

const battleLogReadmeUrl = 'https://github.com/YoungHoon02/astral-party-battle-log/blob/main/README.md'
const battleLogImageBaseUrl = 'https://raw.githubusercontent.com/YoungHoon02/astral-party-battle-log/main/'
const battleLogReleasesUrl = 'https://github.com/YoungHoon02/astral-party-battle-log/releases'
const latestReleaseBadgeUrl = 'https://img.shields.io/github/v/release/YoungHoon02/astral-party-battle-log?sort=semver&style=for-the-badge&logo=github&label=download'
const releaseBaseUrl = 'https://github.com/maynut02/astral-party-korean-plugin/releases/tag/v2.0.0/'
const commitBaseUrl = 'https://github.com/maynut02/astral-party-korean-plugin/commit/'
const issueBaseUrl = 'https://github.com/maynut02/astral-party-korean-plugin/issues/'
const commitHref = `${commitBaseUrl}119a4aa46d6209031e82a46d91b113ad6cb92eb4`

async function assertLinkedImage(source, baseUrl, imageBaseUrl, { href, src, alt }) {
  const nodes = parseGitHubMarkdown(source, { baseUrl, imageBaseUrl })
  assertNoNestedLinks(nodes)
  const html = await renderRelease(source, { baseUrl, imageBaseUrl })
  assert.equal((html.match(/<a\b/g) ?? []).length, 1)
  assert.equal((html.match(/<img\b/g) ?? []).length, 1)
  assert.match(html, /<a\b[^>]*><img\b[^>]*><\/a>/)
  assert.ok(html.includes(`href="${href.replaceAll('&', '&amp;')}"`), html)
  assert.ok(html.includes(`src="${src.replaceAll('&', '&amp;')}"`), html)
  assert.ok(html.includes(`alt="${alt}"`), html)
  assert.match(html, /target="_blank" rel="noopener noreferrer"/)
}

// --- Existing regressions: badges, linked images, relative URLs, commit shorthand ---

test('battle-log README release badge parses and renders as a linked image without trailing Markdown', async () => {
  await assertLinkedImage(`[![Latest release](${latestReleaseBadgeUrl})](../../releases)`,
    battleLogReadmeUrl, battleLogImageBaseUrl, {
      href: battleLogReleasesUrl, src: latestReleaseBadgeUrl, alt: 'Latest release'
    })
})

test('release linked images preserve balanced parentheses in both destinations', async () => {
  await assertLinkedImage('[![다운로드](https://example.com/badges/v(2).svg)](../v(2))',
    releaseBaseUrl, undefined, {
      href: 'https://github.com/maynut02/astral-party-korean-plugin/releases/tag/v(2)',
      src: 'https://example.com/badges/v(2).svg', alt: '다운로드'
    })
})

test('linked relative images resolve against the image base while links use the README base', async () => {
  await assertLinkedImage('[![설치 화면](images/install(v2).png)](docs/install(v2).md)',
    battleLogReadmeUrl, battleLogImageBaseUrl, {
      href: 'https://github.com/YoungHoon02/astral-party-battle-log/blob/main/docs/install(v2).md',
      src: `${battleLogImageBaseUrl}images/install(v2).png`, alt: '설치 화면'
    })
})

test('escaped brackets and code containing brackets do not prematurely close a linked image label', async () => {
  const source = '[설치 \\[안내\\] `문자 ] [ ![가짜](images/fake.png)` ![실제 [배지]](images/badge.png)](../../releases)'
  const html = await renderRelease(source, { baseUrl: battleLogReadmeUrl, imageBaseUrl: battleLogImageBaseUrl })
  assert.equal((html.match(/<a\b/g) ?? []).length, 1)
  assert.equal((html.match(/<img\b/g) ?? []).length, 1)
  assert.match(html, /<code>문자 ] \[ !\[가짜\]\(images\/fake\.png\)<\/code>/)
  assert.ok(html.includes(`src="${battleLogImageBaseUrl}images/badge.png"`))
  assert.ok(!html.includes(`src="${battleLogImageBaseUrl}images/fake.png"`))
})

test('escaped image openers and code spans never produce an image', async () => {
  for (const source of [
    '\\![배지](images/badge.png)',
    '!\\[배지](images/badge.png)',
    '`[![배지](images/badge.png)](../../releases)`',
    '[\\![배지](images/badge.png)](../../releases)'
  ]) {
    const nodes = parseGitHubMarkdown(source, { baseUrl: battleLogReadmeUrl, imageBaseUrl: battleLogImageBaseUrl })
    assertNoNestedLinks(nodes)
    const html = await renderRelease(source, { baseUrl: battleLogReadmeUrl, imageBaseUrl: battleLogImageBaseUrl })
    assert.ok(!html.includes('<img'), source)
  }
})

test('nested Markdown links and autolinks in a link label never produce nested anchors', async () => {
  const source = '[https://example.com **[문서](https://example.com/docs)** <https://example.com/help> ![배지](images/badge.png)](../../releases)'
  const nodes = parseGitHubMarkdown(source, { baseUrl: battleLogReadmeUrl, imageBaseUrl: battleLogImageBaseUrl })
  assertNoNestedLinks(nodes)
  const html = await renderRelease(source, { baseUrl: battleLogReadmeUrl, imageBaseUrl: battleLogImageBaseUrl })
  assert.doesNotMatch(html, /<a\b[^>]*>(?:(?!<\/a>)[\s\S])*<a\b/)
  assert.equal((html.match(/<img\b/g) ?? []).length, 1)
})

test('linked images keep forbidden image and link protocols inactive', async () => {
  for (const src of ['javascript:alert(1)', 'data:image/svg+xml,unsafe', 'mailto:test@example.com']) {
    const source = `[![배지](${src})](../../releases)`
    const nodes = parseGitHubMarkdown(source, { baseUrl: battleLogReadmeUrl, imageBaseUrl: battleLogImageBaseUrl })
    assertNoNestedLinks(nodes)
    const html = await renderRelease(source, { baseUrl: battleLogReadmeUrl, imageBaseUrl: battleLogImageBaseUrl })
    assert.ok(!html.includes('<img'), src)
    assert.doesNotMatch(html, /(?:href|src)="(?:javascript|data):/i)
  }
  for (const href of ['javascript:alert(1)', 'data:text/html,unsafe', 'vbscript:msgbox(1)']) {
    const source = `[![Latest release](${latestReleaseBadgeUrl})](${href})`
    const nodes = parseGitHubMarkdown(source, { baseUrl: battleLogReadmeUrl, imageBaseUrl: battleLogImageBaseUrl })
    assertNoNestedLinks(nodes)
    const html = await renderRelease(source, { baseUrl: battleLogReadmeUrl, imageBaseUrl: battleLogImageBaseUrl })
    assert.ok(!html.includes('<a '), href)
    assert.doesNotMatch(html, /(?:href|src)="(?:javascript|data|vbscript):/i)
  }
})

test('malformed image delimiters never create images or nested anchors', async () => {
  for (const source of [
    '![배지](images/badge.png',
    '[![배지](images/badge.png](docs/install)',
    '[![배지](images/badge(v2.png)](docs/install)',
    '[[![배지](images/badge.png]](docs/install)'
  ]) {
    const nodes = parseGitHubMarkdown(source, { baseUrl: battleLogReadmeUrl, imageBaseUrl: battleLogImageBaseUrl })
    assertNoNestedLinks(nodes)
    const html = await renderRelease(source, { baseUrl: battleLogReadmeUrl, imageBaseUrl: battleLogImageBaseUrl })
    assert.ok(!html.includes('<img'), source)
    assert.doesNotMatch(html, /<a\b[^>]*>(?:(?!<\/a>)[\s\S])*<a\b/, source)
  }
})

const releaseChanges = `## 변경 사항

- feat: 한글패치 플러그인 저장소 분리 (119a4aa)
- refactor: 한글패치 플러그인 빌드 구조와 미사용 코드 정리 (8328c48)
- docs: 한글패치 플러그인 문서 구성과 안내 재작성 (f1fc042)
- fix: 로컬 SDK 준비와 버전별 릴리즈 패키징 개선 (6f03c64)`

test('explicit commit Markdown links parse and render with their surrounding parentheses', async () => {
  const source = `feat: 한글패치 플러그인 저장소 분리 ([119a4aa](${commitHref}))`
  for (const baseUrl of [undefined, releaseBaseUrl]) {
    const html = await renderRelease(source, { baseUrl })
    assert.match(html, new RegExp(`\\(<a href="${commitHref}"[^>]*>119a4aa</a>\\)`))
    assert.match(html, /target="_blank" rel="noopener noreferrer"/)
  }
})

test('actual GitHub release body renders parenthesized commit hashes as links', async () => {
  const html = await renderRelease(releaseChanges, { baseUrl: releaseBaseUrl })
  const hashes = ['119a4aa', '8328c48', 'f1fc042', '6f03c64']
  assert.equal((html.match(/<a /g) ?? []).length, hashes.length)
  for (const hash of hashes) {
    assert.ok(html.includes(`href="${commitBaseUrl}${hash}"`))
    assert.match(html, new RegExp(`\\(<a [^>]*>${hash}</a>\\)`))
  }
})

test('release PR/issue shorthand links #123 in GitHub release context without breaking code or escapes', async () => {
  const source = 'Fixes #42 and (#123), keeps \\#99, `#88`, foo#77, and [PR #12](https://github.com/o/r/pull/12).'
  const html = await renderRelease(source, { baseUrl: releaseBaseUrl })
  assert.ok(html.includes(`href="${issueBaseUrl}42"`), html)
  assert.ok(html.includes(`href="${issueBaseUrl}123"`), html)
  assert.ok(!html.includes(`href="${issueBaseUrl}99"`), html)
  assert.ok(!html.includes(`href="${issueBaseUrl}88"`), html)
  assert.ok(!html.includes(`href="${issueBaseUrl}77"`), html)
  assert.ok(html.includes('href="https://github.com/o/r/pull/12"'), html)
  assert.doesNotMatch(html, /<a\b[^>]*>(?:(?!<\/a>)[\s\S])*<a\b/)
})

test('commit and issue shorthand are limited to GitHub release contexts and unescaped valid formats', async () => {
  for (const baseUrl of [
    undefined,
    'https://github.com/maynut02/astral-party-korean-plugin/blob/main/README.md',
    'https://example.com/maynut02/astral-party-korean-plugin/releases/tag/v2.0.0/',
    'https://github.com.example.com/maynut02/astral-party-korean-plugin/releases/tag/v2.0.0/',
    'javascript:alert',
    'data:text/html,unsafe'
  ]) {
    const html = await renderRelease('(119a4aa) #42', { baseUrl })
    assert.ok(!html.includes('<a '), String(baseUrl))
  }
  for (const text of ['119a4aa', '(119a4a)', `(${'a'.repeat(41)})`, '(119a4ag)', '\\(119a4aa)', '\\#42']) {
    const html = await renderRelease(text, { baseUrl: releaseBaseUrl })
    assert.ok(!html.includes('<a '), text)
  }
})

test('commit shorthand preserves formatting without creating nested links and skips code', async () => {
  const html = await renderRelease('**feat (119a4aa)** [이동 *(119a4aa)*](https://github.com/owner/repo)', { baseUrl: releaseBaseUrl })
  assert.equal((html.match(/<a /g) ?? []).length, 2)
  assert.match(html, /<strong>feat \(<a [^>]*>119a4aa<\/a>\)<\/strong>/)
  assert.match(html, /href="https:\/\/github\.com\/owner\/repo"[^>]*>이동 <em>\(119a4aa\)<\/em><\/a>/)

  const codeHtml = await renderRelease('`(119a4aa)`\n\n```md\n(119a4aa)\n```', { baseUrl: releaseBaseUrl })
  assert.ok(!codeHtml.includes('<a '))
  assert.match(codeHtml, /<code>\(119a4aa\)<\/code>/)
})

// --- GFM Core Features ---

test('GFM tables support column alignment, empty headers, pipes in code spans, and horizontal scroll wrapper', async () => {
  const source = [
    '| | 기본값 | 설명 |',
    '| :--- | :---: | ---: |',
    '| `a \\| b` | **true** | [문서](docs/a.md) |'
  ].join('\n')
  const html = await renderRelease(source, { baseUrl: battleLogReadmeUrl })
  assert.ok(html.includes('<div class="gfm-table-wrap editor-scrollbar"><table>'))
  assert.match(html, /<th align="left"><\/th>/)
  assert.match(html, /<th align="center">기본값<\/th>/)
  assert.match(html, /<th align="right">설명<\/th>/)
  assert.match(html, /<td align="left"><code>a \| b<\/code><\/td>/)
  assert.match(html, /<td align="center"><strong>true<\/strong><\/td>/)
  assert.match(html, /<td align="right"><a href="https:\/\/github\.com\/YoungHoon02\/astral-party-battle-log\/blob\/main\/docs\/a\.md"/)
})

test('GFM task lists, nested lists, wrapped list continuations, and code blocks inside ordered lists render cleanly', async () => {
  const source = [
    '- [x] 완료된 작업',
    '- [ ] 남은 작업',
    '  - [x] 하위 작업',
    '',
    '1. 첫 번째 단계',
    '   - 하위 항목 A',
    '   - 하위 항목 B',
    '2. 설정 파일을 수정합니다.',
    '',
    '   ```ini',
    '   [Logging]',
    '   UnityLogListening = false',
    '   ```',
    '',
    '   설정 후 게임을 실행하세요.',
    '3. 마지막 단계',
    '   줄바꿈으로 이어지는 문장입니다.'
  ].join('\n')

  const html = await renderRelease(source)
  assert.ok(html.includes('class="contains-task-list"'))
  assert.ok(html.includes('class="task-list-item"'))
  assert.equal((html.match(/<input type="checkbox" disabled/g) ?? []).length, 3)
  assert.equal((html.match(/checked/g) ?? []).length, 2)
  // Ordered list stays a single <ol> with 3 top-level items (not split by nested list or code block!)
  assert.equal((html.match(/<ol>/g) ?? []).length, 1)
  assert.ok(html.includes('<div class="gfm-code-lang">ini</div>'))
  assert.ok(html.includes('UnityLogListening = false'))
  assert.ok(html.includes('설정 후 게임을 실행하세요.'))
  assert.ok(html.includes('줄바꿈으로 이어지는 문장입니다.'))
})

test('ordered list start attribute, strikethrough, Korean single-tilde ranges, and intraword underscores work accurately', async () => {
  const source = [
    '3. 세 번째부터 시작',
    '',
    '~~취소선~~ 그리고 1~3분 정도 걸리며 최대 4~5분 걸립니다.',
    '',
    'AstralParty_INT_CN.exe 와 INT_STEAM 및 CN_STEAM 은 기울임이 아닙니다.'
  ].join('\n')

  const html = await renderRelease(source)
  assert.ok(html.includes('<ol start="3">'))
  assert.ok(html.includes('<del>취소선</del>'))
  assert.ok(html.includes('1~3분 정도 걸리며 최대 4~5분 걸립니다.'))
  assert.equal((html.match(/<del>/g) ?? []).length, 1)
  assert.ok(!html.includes('<em>'), 'intraword underscores must not become emphasis')
  assert.ok(html.includes('AstralParty_INT_CN.exe'))
})

test('tilde fences, multi-backtick fences, indented code blocks, and multi-backtick inline code work cleanly', async () => {
  const source = [
    '~~~ini',
    '[Logging]',
    'UnityLogListening = false',
    '~~~',
    '',
    '````markdown',
    '```js',
    'console.log(1)',
    '```',
    '````',
    '',
    'Inline ``code with ` backtick`` and entity &copy; 2026.'
  ].join('\n')

  const html = await renderRelease(source)
  assert.ok(html.includes('<div class="gfm-code-lang">ini</div>'))
  assert.ok(html.includes('<div class="gfm-code-lang">markdown</div>'))
  assert.ok(html.includes('```js\nconsole.log(1)\n```'))
  assert.ok(html.includes('<code>code with ` backtick</code>'))
  assert.ok(html.includes('© 2026.'))
})

test('reference-style links/images, autolinks, nested blockquotes, Setext headings, and footnotes work cleanly', async () => {
  const source = [
    'Main Title',
    '===',
    '',
    'See [Guide][g] and ![Logo][l] and https://astral.maynutlab.com/download and footnote[^1].',
    '',
    '> Outer quote',
    '> > Nested quote',
    '',
    '[g]: docs/guide.md',
    '[l]: images/logo.png',
    '[^1]: 첫 번째 각주 설명입니다.'
  ].join('\n')

  const html = await renderRelease(source, { baseUrl: battleLogReadmeUrl, imageBaseUrl: battleLogImageBaseUrl })
  assert.match(html, /<h1 id="main-title">Main Title<\/h1>/)
  assert.ok(html.includes('href="https://github.com/YoungHoon02/astral-party-battle-log/blob/main/docs/guide.md"'))
  assert.ok(html.includes(`src="${battleLogImageBaseUrl}images/logo.png"`))
  assert.ok(html.includes('href="https://astral.maynutlab.com/download"'))
  assert.equal((html.match(/<blockquote>/g) ?? []).length, 2)
  assert.ok(html.includes('class="footnotes"'))
  // Footnote IDs must NOT have duplicated user-content-user-content- prefix
  assert.ok(!html.includes('user-content-user-content-'), html)
  assert.ok(html.includes('href="#user-content-fn-1"'), html)
  assert.ok(html.includes('id="user-content-fn-1"'), html)
  assert.ok(html.includes('href="#user-content-fnref-1"'), html)
  assert.ok(html.includes('id="user-content-fnref-1"'), html)
})

// --- Heading Slugs & In-Page Anchor Navigation ---

test('GitHub heading slugs match Korean/English/punctuation rules and keep #hash links in-page', async () => {
  assert.equal(slugifyGitHubHeading('한국어'), '한국어')
  assert.equal(slugifyGitHubHeading('2.x에서 업데이트하는 경우'), '2x에서-업데이트하는-경우')
  assert.equal(slugifyGitHubHeading('간편 설치 (권장)'), '간편-설치-권장')
  assert.equal(slugifyGitHubHeading('Install and Play'), 'install-and-play')

  const source = [
    '[한국어](#한국어) · [업데이트](#2x에서-업데이트하는-경우) · [간편](#간편-설치-권장)',
    '',
    '## 한국어',
    '',
    '### 2.x에서 업데이트하는 경우',
    '',
    '### 간편 설치 (권장)',
    '',
    '## 한국어'
  ].join('\n')

  const html = await renderRelease(source, { baseUrl: battleLogReadmeUrl })
  assert.ok(html.includes('<h2 id="한국어">한국어</h2>'))
  assert.ok(html.includes('<h3 id="2x에서-업데이트하는-경우">2.x에서 업데이트하는 경우</h3>'))
  assert.ok(html.includes('<h3 id="간편-설치-권장">간편 설치 (권장)</h3>'))
  assert.ok(html.includes('<h2 id="한국어-1">한국어</h2>'))
  // Internal hash links must stay #slug without target="_blank" and never point to github.com!
  assert.ok(html.includes('<a href="#한국어">한국어</a>'), html)
  assert.ok(html.includes('<a href="#2x에서-업데이트하는-경우">업데이트</a>'), html)
  assert.ok(html.includes('<a href="#간편-설치-권장">간편</a>'), html)
  assert.ok(!html.includes('README.md#'), html)

  // Scoped idPrefix prevents duplicate DOM IDs on /release while keeping internal anchors matching
  const scopedHtml = await renderRelease('[설치](#설치)\n\n## 설치', {
    baseUrl: releaseBaseUrl,
    idPrefix: 'release-patch-42-'
  })
  assert.ok(scopedHtml.includes('<a href="#release-patch-42-설치">설치</a>'), scopedHtml)
  assert.ok(scopedHtml.includes('<h2 id="release-patch-42-설치">설치</h2>'), scopedHtml)
})

// --- GitHub Extensions & Common README HTML ---

test('all five GitHub Alerts render with proper alert types, icons, and nested Markdown/HTML', async () => {
  const source = [
    '> [!NOTE]',
    '> 일반 안내입니다.',
    '',
    '> [!TIP]',
    '> 유용한 팁입니다.',
    '',
    '> [!IMPORTANT]',
    '> 중요한 변경 사항입니다.',
    '',
    '> [!WARNING]',
    '> 주의가 필요합니다.',
    '',
    '> [!CAUTION]',
    '> <code>UnityLogListening = true</code>는 충돌을 일으킬 수 있습니다.',
    '>',
    '> - 항목 1',
    '',
    '> [!NOTE] 같은 줄 텍스트는 알림이 아니라 일반 인용구입니다.'
  ].join('\n')

  const html = await renderRelease(source)
  for (const [type, label] of [
    ['note', 'Note'],
    ['tip', 'Tip'],
    ['important', 'Important'],
    ['warning', 'Warning'],
    ['caution', 'Caution']
  ]) {
    assert.ok(html.includes(`class="gfm-alert gfm-alert--${type}"`), type)
    assert.ok(html.includes(`data-github-alert="${type}"`), type)
    assert.ok(html.includes(`<span>${label}</span>`), label)
  }
  assert.ok(html.includes('<code>UnityLogListening = true</code>'))
  assert.ok(html.includes('<li>항목 1</li>'))
  // Same-line [!NOTE] stays a plain blockquote
  assert.match(html, /<blockquote>[\s\S]*\[!NOTE\] 같은 줄 텍스트는 알림이 아니라 일반 인용구입니다\.[\s\S]*<\/blockquote>/)
})

test('GitHub README HTML constructs: details/summary with Markdown, align, picture/source, img sizing, inline tags, comments', async () => {
  const source = `
<!-- 숨겨야 하는 HTML 주석 -->
<div align="center">

<img src="assets/banner.png" alt="Banner" width="100%">

# BetterAstralParty

소개 문구<br>
Subtitle

[![A](https://img.shields.io/badge/a-1-blue)](LICENSE)
[![B](https://img.shields.io/badge/b-2-green)](#설치)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="/assets/dark.png 1x, assets/dark@2x.png 2x">
  <img src="https://github.com/owner/repo/blob/feature/docs/assets/light.png?raw=true" alt="Logo" width="240" height="80">
</picture>

<p align="right">단축키 <kbd>Ctrl</kbd>+<kbd>F9</kbd>, H<sub>2</sub>O, 2<sup>10</sup>, <mark>강조</mark>, <s>취소</s>, <b>굵게</b>, <i>기울임</i></p>

## 설치

<details open>
<summary>자세히 보기</summary>

- 마크다운 **목록** 항목
- \`inline code\`

| 항목 | 값 |
| --- | ---: |
| A | 1 |

</details>
`

  const html = await renderRelease(source, {
    baseUrl: 'https://github.com/owner/repo/blob/feature/docs/docs/README.md',
    imageBaseUrl: 'https://raw.githubusercontent.com/owner/repo/feature/docs/docs/',
    repository: 'owner/repo',
    defaultBranch: 'feature/docs'
  })

  assert.ok(!html.includes('숨겨야 하는 HTML 주석'))
  assert.ok(html.includes('<div align="center">'))
  assert.ok(html.includes('src="https://raw.githubusercontent.com/owner/repo/feature/docs/docs/assets/banner.png"'))
  assert.ok(html.includes('width="100%"'))
  assert.ok(html.includes('<br>'))
  // Root-relative /assets/dark.png resolves against repo raw root (preserving feature/docs slash branch!)
  assert.ok(html.includes('<picture>'))
  assert.ok(html.includes('media="(prefers-color-scheme: dark)"'))
  assert.ok(html.includes('srcset="https://raw.githubusercontent.com/owner/repo/feature/docs/assets/dark.png 1x, https://raw.githubusercontent.com/owner/repo/feature/docs/docs/assets/dark@2x.png 2x"'), html)
  // GitHub blob image URL rewrites to raw.githubusercontent.com
  assert.ok(html.includes('src="https://raw.githubusercontent.com/owner/repo/feature/docs/assets/light.png"'), html)
  assert.ok(html.includes('width="240" height="80"'))
  assert.ok(html.includes('<p align="right">'))
  assert.ok(html.includes('<kbd>Ctrl</kbd>'))
  assert.ok(html.includes('<sub>2</sub>'))
  assert.ok(html.includes('<sup>10</sup>'))
  assert.ok(html.includes('<mark>강조</mark>'))
  assert.ok(html.includes('<s>취소</s>'))
  assert.ok(html.includes('<details open'))
  assert.ok(html.includes('<summary>자세히 보기</summary>'))
  assert.ok(html.includes('<strong>목록</strong>'))
  assert.ok(html.includes('<code>inline code</code>'))
  assert.ok(html.includes('<div class="gfm-table-wrap editor-scrollbar"><table>'))
})

test('root-relative repository links resolve to repo blob root while /owner/repo/... resolves to github.com', () => {
  const options = {
    baseUrl: 'https://github.com/owner/repo/blob/feature/docs/docs/README.md',
    imageBaseUrl: 'https://raw.githubusercontent.com/owner/repo/feature/docs/docs/',
    repository: 'owner/repo',
    defaultBranch: 'feature/docs'
  }
  assert.equal(
    resolveGitHubMarkdownUrl('/LICENSE', options, false),
    'https://github.com/owner/repo/blob/feature/docs/LICENSE'
  )
  assert.equal(
    resolveGitHubMarkdownUrl('/owner/repo/issues/10', options, false),
    'https://github.com/owner/repo/issues/10'
  )
  assert.equal(
    resolveGitHubMarkdownUrl('/images/logo.png', options, true),
    'https://raw.githubusercontent.com/owner/repo/feature/docs/images/logo.png'
  )
  assert.equal(
    resolveGitHubMarkdownUrl('https://github.com/owner/repo/blob/main/img/a.png#gh-dark-mode-only', options, true),
    'https://raw.githubusercontent.com/owner/repo/main/img/a.png#gh-dark-mode-only'
  )
})

// --- Critical Security & XSS Sanitization Tests ---

test('XSS vectors, dangerous tags, event handlers, obfuscated protocols, CSS/class hijacking, and DOM clobbering are stripped', async () => {
  const xssPayload = `
<script>alert('xss-script')</script>
<style>body { display: none !important; }</style>
<iframe src="https://evil.test/frame">frame fallback</iframe>
<object data="https://evil.test/obj.swf"></object>
<embed src="https://evil.test/embed.swf">
<svg onload="alert('svg')"><script>alert('svg2')</script></svg>
<math><mtext></mtext><script>alert('math')</script></math>
<form action="https://evil.test/steal"><input type="text" value="pw"><button>Steal</button></form>
<input type="checkbox">

<div style="position:fixed;inset:0;z-index:9999" class="fixed inset-0 z-50 bg-black" onmouseover="alert(1)">Safe text</div>
<img src="https://example.com/ok.png" onerror="alert(1)" onload="alert(2)" name="cookie">
<img src="javascript:alert(1)" alt="bad1">
<img src="data:image/svg+xml,<svg onload=alert(1)>" alt="bad2">
<img src="file:///etc/passwd" alt="bad3">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="javascript:alert(1)">
  <source media="all and (min-width: 1px)" srcset="https://example.com/sneaky.png">
  <img src="https://example.com/fallback.png" alt="ok">
</picture>

<a href="javascript:alert(1)" onclick="alert(2)">JS Link</a>
<a href="JaVaScRiPt:alert(1)">Mixed Case JS</a>
<a href="java&#x09;script:alert(1)">Tab Entity JS</a>
<a href="&#106;avascript:alert(1)">Numeric Entity JS</a>
<a href="vbscript:msgbox(1)">VB Link</a>
<a href="data:text/html,<script>alert(1)</script>">Data Link</a>
<a href="https://a.test">outer <a href="https://b.test">inner</a></a>
<a id="location" name="body" href="https://example.com/clobber">Clobber</a>
<details open ontoggle="alert(1)"><summary onclick="alert(2)">Toggle</summary>Body</details>

# \`__proto__\`
# location
`

  const nodes = parseGitHubMarkdown(xssPayload, { baseUrl: battleLogReadmeUrl, imageBaseUrl: battleLogImageBaseUrl })
  assertNoNestedLinks(nodes)

  const forbiddenTags = new Set(['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'form', 'button', 'input'])
  walkElements(nodes, (el) => {
    assert.ok(!forbiddenTags.has(el.tagName), `forbidden tag survived: ${el.tagName}`)
    for (const [key, val] of Object.entries(el.properties)) {
      assert.ok(!key.startsWith('on'), `event handler survived: ${key}`)
      assert.notEqual(key, 'style', 'style attribute must be stripped')
      assert.notEqual(key, 'name', 'name attribute must be stripped')
      assert.notEqual(key, 'srcdoc', 'srcdoc must be stripped')
      assert.notEqual(key, 'formaction', 'formaction must be stripped')
      if (key === 'href' || key === 'src' || key === 'srcset') {
        assert.doesNotMatch(String(val), /(?:javascript|vbscript|data|file):/i, `unsafe URL in ${key}: ${val}`)
      }
    }
  })

  const html = await renderRelease(xssPayload, { baseUrl: battleLogReadmeUrl, imageBaseUrl: battleLogImageBaseUrl })
  assert.ok(!html.includes('xss-script'), 'script inner text must be stripped')
  assert.ok(!html.includes('display: none'), 'style inner text must be stripped')
  assert.ok(!html.includes('frame fallback'), 'iframe inner text must be stripped')
  assert.ok(!html.includes('fixed inset-0'), 'arbitrary Tailwind class injection must be stripped')
  assert.ok(!html.includes('position:fixed'), 'inline style must be stripped')
  assert.ok(!html.includes('onerror'), html)
  assert.ok(!html.includes('onclick'), html)
  assert.ok(!html.includes('ontoggle'), html)
  assert.ok(!html.includes('onmouseover'), html)
  assert.ok(!html.includes('sneaky.png'), 'non-color-scheme source media must be dropped')
  assert.ok(html.includes('src="https://example.com/ok.png"'))
  assert.ok(html.includes('src="https://example.com/fallback.png"'))
  assert.ok(html.includes('Safe text'))
  assert.ok(html.includes('id="md-location"'), 'reserved DOM clobbering id must be prefixed')
  assert.ok(html.includes('id="md-__proto__"'), '__proto__ id must be prefixed')
  assert.doesNotMatch(html, /id="(?:location|__proto__)"/)
  assert.doesNotMatch(html, /<a\b[^>]*>(?:(?!<\/a>)[\s\S])*<a\b/)
})

test('empty or stripped-only source renders emptyText fallback cleanly', async () => {
  const emptyHtml = await renderRelease('   \n\n  ', { emptyText: 'README가 비어 있습니다.' })
  assert.ok(emptyHtml.includes('README가 비어 있습니다.'))

  const commentOnlyHtml = await renderRelease('<!-- only comment -->\n<script>alert(1)</script>', {
    emptyText: '내용 없음'
  })
  assert.ok(commentOnlyHtml.includes('내용 없음'))
  assert.ok(!commentOnlyHtml.includes('alert(1)'))
})
