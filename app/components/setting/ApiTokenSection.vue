<script setup lang="ts">
import {
  API_TOKEN_EXPIRY_PRESETS,
  API_TOKEN_MAX_ACTIVE_COUNT,
  API_TOKEN_MAX_NAME_LENGTH,
  type ApiTokenExpiryPreset,
  type ApiTokenItem,
  type ApiTokenListResponse,
  type ApiTokenScope,
  type CreateApiTokenRequest,
  type CreateApiTokenResponse
} from '#shared/types/api-token'
import { formatEditorDate } from '~/utils/editor-helpers'
import { getRequestErrorMessage } from '~/utils/request-error'

const props = defineProps<{
  isBot: boolean
  isReviewer: boolean
}>()

const { showToast } = useAppToast()

const EXPIRY_LABELS: Record<ApiTokenExpiryPreset, string> = {
  '30d': '30일',
  '90d': '90일 (권장)',
  '180d': '180일',
  '365d': '1년',
  'never': '만료 없음'
}

const SCOPE_LABELS: Record<ApiTokenScope, string> = {
  'editor:read': '읽기',
  'editor:write': '편집',
  'editor:review': '검토'
}

const expiryItems = API_TOKEN_EXPIRY_PRESETS.map(value => ({
  value,
  label: EXPIRY_LABELS[value]
}))

const tokens = ref<ApiTokenItem[]>([])
const maxActiveTokens = ref<number>(API_TOKEN_MAX_ACTIVE_COUNT)
const loading = ref(true)
const loadError = ref('')

const createModalOpen = ref(false)
const creating = ref(false)
const createError = ref('')
const nameError = ref('')
const scopeError = ref('')
const createForm = reactive({
  name: '',
  expiresIn: '90d' as ApiTokenExpiryPreset,
  read: true,
  write: true,
  review: false
})

const revealModalOpen = ref(false)
const createdToken = ref('')
const createdItem = ref<ApiTokenItem | null>(null)
const copiedTarget = ref<'token' | 'curl' | ''>('')
let copyResetTimer: ReturnType<typeof setTimeout> | null = null

const revokeTarget = ref<ApiTokenItem | null>(null)
const revoking = ref(false)
const revokeError = ref('')

const revokeModalOpen = computed({
  get: () => Boolean(revokeTarget.value),
  set: (open: boolean) => {
    if (!open && !revoking.value) {
      revokeTarget.value = null
      revokeError.value = ''
    }
  }
})

const activeTokenCount = computed(() => tokens.value.filter(item => !item.isExpired).length)
const isAtLimit = computed(() => activeTokenCount.value >= maxActiveTokens.value)
const readImplied = computed(() => createForm.write || (props.isReviewer && createForm.review))

const selectedScopes = computed<ApiTokenScope[]>(() => {
  const scopes: ApiTokenScope[] = []

  if (createForm.read || readImplied.value) {
    scopes.push('editor:read')
  }

  if (createForm.write) {
    scopes.push('editor:write')
  }

  if (props.isReviewer && createForm.review) {
    scopes.push('editor:review')
  }

  return scopes
})

const apiOrigin = computed(() => (import.meta.client && window.location?.origin
  ? window.location.origin
  : 'https://astral.maynutlab.com'))

const curlExample = computed(() => {
  const token = createdToken.value || 'astp_YOUR_TOKEN'
  const origin = apiOrigin.value
  const scopes = createdItem.value?.scopes ?? []
  const commands = [
    `# 번역 목록 조회\ncurl -H "Authorization: Bearer ${token}" \\\n  "${origin}/api/editor/items?page=1"`
  ]

  if (scopes.includes('editor:write')) {
    commands.push(
      `# 번역 저장\ncurl -X PATCH "${origin}/api/editor/items/batch" \\\n  -H "Authorization: Bearer ${token}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"items":[{"id":"<항목-UUID>","text":"번역 문구"}]}'`
    )
  }

  if (scopes.includes('editor:review')) {
    commands.push(
      `# 제안 검토(승인/반려)\ncurl -X PATCH "${origin}/api/editor/changes/batch" \\\n  -H "Authorization: Bearer ${token}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"action":"approve","ids":["<제안-UUID>"]}'`
    )
  }

  return commands.join('\n\n')
})

function clearCopyTimer(): void {
  if (copyResetTimer !== null) {
    clearTimeout(copyResetTimer)
    copyResetTimer = null
  }
}

function clearCreatedSecret(): void {
  clearCopyTimer()
  createdToken.value = ''
  createdItem.value = null
  copiedTarget.value = ''
}

function resetCreateForm(): void {
  createForm.name = ''
  createForm.expiresIn = '90d'
  createForm.read = true
  createForm.write = true
  createForm.review = false
  nameError.value = ''
  scopeError.value = ''
  createError.value = ''
}

async function loadTokens(): Promise<void> {
  if (props.isBot) {
    tokens.value = []
    loadError.value = ''
    loading.value = false
    return
  }

  loading.value = true
  loadError.value = ''

  try {
    const response = await $fetch<ApiTokenListResponse>('/api/profile/tokens')
    tokens.value = response.tokens
    maxActiveTokens.value = response.maxActiveTokens
  } catch (error: unknown) {
    loadError.value = getRequestErrorMessage(
      error,
      'API 토큰 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.'
    )
  } finally {
    loading.value = false
  }
}

function openCreateModal(): void {
  if (props.isBot || loading.value || Boolean(loadError.value) || isAtLimit.value) {
    return
  }

  resetCreateForm()
  createModalOpen.value = true
}

function validateCreateForm(): boolean {
  const trimmedName = createForm.name.trim()
  nameError.value = !trimmedName
    ? '토큰 이름을 입력해 주세요.'
    : trimmedName.length > API_TOKEN_MAX_NAME_LENGTH
      ? `토큰 이름은 최대 ${API_TOKEN_MAX_NAME_LENGTH}자까지 입력할 수 있습니다.`
      : ''

  scopeError.value = selectedScopes.value.length === 0
    ? '최소 1개 이상의 권한을 선택해 주세요.'
    : ''

  return !nameError.value && !scopeError.value
}

async function createToken(): Promise<void> {
  if (creating.value || props.isBot) {
    return
  }

  createError.value = ''

  if (!validateCreateForm()) {
    return
  }

  creating.value = true

  try {
    const payload: CreateApiTokenRequest = {
      name: createForm.name.trim(),
      scopes: selectedScopes.value,
      expiresIn: createForm.expiresIn
    }
    const response = await $fetch<CreateApiTokenResponse>('/api/profile/tokens', {
      method: 'POST',
      body: payload
    })

    tokens.value = [response.item, ...tokens.value.filter(item => item.id !== response.item.id)]
    createdToken.value = response.token
    createdItem.value = response.item
    createModalOpen.value = false
    revealModalOpen.value = true

    showToast({
      id: `setting-api-token-created-${response.item.id}`,
      title: '새 API 토큰을 발급했습니다.'
    })
  } catch (error: unknown) {
    createError.value = getRequestErrorMessage(
      error,
      'API 토큰을 발급하지 못했습니다. 잠시 후 다시 시도해 주세요.'
    )
  } finally {
    creating.value = false
  }
}

function openRevokeModal(item: ApiTokenItem): void {
  revokeError.value = ''
  revokeTarget.value = item
}

async function confirmRevoke(): Promise<void> {
  const target = revokeTarget.value

  if (!target || revoking.value) {
    return
  }

  revoking.value = true
  revokeError.value = ''

  try {
    await $fetch<{ revoked: true, id: string }>(
      `/api/profile/tokens/${encodeURIComponent(target.id)}`,
      { method: 'DELETE' }
    )
    tokens.value = tokens.value.filter(item => item.id !== target.id)
    revokeTarget.value = null

    showToast({
      id: `setting-api-token-revoked-${target.id}`,
      title: 'API 토큰을 폐기했습니다.'
    })
  } catch (error: unknown) {
    revokeError.value = getRequestErrorMessage(
      error,
      'API 토큰을 폐기하지 못했습니다. 잠시 후 다시 시도해 주세요.'
    )
  } finally {
    revoking.value = false
  }
}

async function copyText(value: string, target: 'token' | 'curl', label: string): Promise<void> {
  if (!value) {
    return
  }

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value)
    } else {
      const textarea = document.createElement('textarea')
      textarea.value = value
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.select()
      const copied = document.execCommand('copy')
      textarea.remove()

      if (!copied) {
        throw new Error('Copy command failed')
      }
    }

    copiedTarget.value = target
    clearCopyTimer()
    copyResetTimer = setTimeout(() => {
      copiedTarget.value = ''
      copyResetTimer = null
    }, 2000)

    showToast({
      id: `setting-api-token-copy-${target}`,
      title: `${label}를 복사했습니다.`
    })
  } catch {
    showToast({
      id: `setting-api-token-copy-${target}-failed`,
      title: `${label}를 복사하지 못했습니다.`,
      description: '텍스트를 직접 선택해 복사해 주세요.'
    })
  }
}

watch(() => createForm.name, () => {
  if (nameError.value) {
    nameError.value = ''
  }
})

watch(selectedScopes, (scopes) => {
  if (scopes.length > 0 && scopeError.value) {
    scopeError.value = ''
  }
})

watch(readImplied, (implied) => {
  if (implied) {
    createForm.read = true
  }
})

watch(() => props.isReviewer, (reviewer) => {
  if (!reviewer) {
    createForm.review = false
  }
})

watch(createModalOpen, (open) => {
  if (!open) {
    resetCreateForm()
  }
})

watch(revealModalOpen, (open) => {
  if (!open) {
    clearCreatedSecret()
  }
})

watch(() => props.isBot, () => {
  void loadTokens()
})

onMounted(() => {
  void loadTokens()
})

onBeforeUnmount(() => {
  clearCreatedSecret()
})
</script>

<template>
  <UCard :ui="{ header: 'px-5 py-4 sm:px-6', body: 'px-5 py-5 sm:px-6' }">
    <template #header>
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <div class="flex items-center gap-2">
            <h2 class="font-semibold text-default">
              API 토큰
            </h2>
            <UBadge
              v-if="!isBot && !loading && !loadError"
              color="neutral"
              variant="soft"
              size="sm"
            >
              {{ activeTokenCount }} / {{ maxActiveTokens }}
            </UBadge>
          </div>
          <p class="mt-0.5 text-sm text-muted">
            외부 스크립트·도구에서 에디터 API를 호출할 때 사용하는 개인 액세스 토큰입니다.
          </p>
        </div>

        <UButton
          type="button"
          icon="i-tabler-plus"
          color="neutral"
          variant="soft"
          class="shrink-0"
          :disabled="isBot || loading || Boolean(loadError) || isAtLimit"
          @click="openCreateModal"
        >
          토큰 발급
        </UButton>
      </div>
    </template>

    <UAlert
      v-if="isBot"
      color="neutral"
      variant="soft"
      icon="i-tabler-info-square-rounded"
      description="예약된 봇 계정에서는 개인 API 토큰을 발급할 수 없습니다."
    />

    <UAlert
      v-else-if="loadError"
      color="error"
      variant="soft"
      :description="loadError"
    >
      <template #actions>
        <UButton
          size="sm"
          color="error"
          variant="outline"
          @click="loadTokens"
        >
          다시 시도
        </UButton>
      </template>
    </UAlert>

    <div
      v-else-if="loading"
      class="space-y-3"
    >
      <div
        v-for="index in 2"
        :key="index"
        class="flex items-center justify-between gap-4 rounded-lg border border-default p-4"
      >
        <div class="flex-1 space-y-2">
          <div class="flex items-center gap-2">
            <USkeleton class="h-4 w-32" />
            <USkeleton class="h-5 w-24" />
          </div>
          <USkeleton class="h-3.5 w-64 max-w-full" />
        </div>
        <USkeleton class="h-8 w-16 shrink-0" />
      </div>
    </div>

    <div
      v-else-if="tokens.length === 0"
      class="flex flex-col items-center gap-2 rounded-lg border border-dashed border-default px-4 py-7 text-center"
    >
      <UIcon
        name="i-tabler-key"
        class="size-6 text-muted"
      />
      <p class="text-sm font-medium text-default">
        발급된 API 토큰이 없습니다.
      </p>
      <p class="max-w-md text-xs text-muted">
        토큰을 발급하면 쿠키 세션 없이도 Authorization Bearer 헤더로 에디터 API를 호출할 수 있습니다.
      </p>
    </div>

    <div
      v-else
      class="space-y-3"
    >
      <div class="divide-y divide-default overflow-hidden rounded-lg border border-default">
        <article
          v-for="item in tokens"
          :key="item.id"
          class="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div class="min-w-0 flex-1 space-y-1.5">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="truncate text-sm font-medium text-default">
                {{ item.name }}
              </span>
              <UBadge
                color="neutral"
                variant="outline"
                size="sm"
                class="font-mono"
              >
                {{ item.tokenPrefix }}…
              </UBadge>
              <UBadge
                v-for="scope in item.scopes"
                :key="scope"
                color="neutral"
                variant="soft"
                size="sm"
              >
                {{ SCOPE_LABELS[scope] }}
              </UBadge>
              <UBadge
                v-if="item.isExpired"
                color="warning"
                variant="soft"
                size="sm"
              >
                만료됨
              </UBadge>
            </div>

            <div class="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted">
              <span>생성: {{ formatEditorDate(item.createdAt) }}</span>
              <span>최근 사용: {{ item.lastUsedAt ? formatEditorDate(item.lastUsedAt) : '사용 기록 없음' }}</span>
              <span>만료: {{ item.expiresAt ? formatEditorDate(item.expiresAt) : '만료 없음' }}</span>
            </div>
          </div>

          <div class="flex shrink-0 items-center justify-end">
            <UButton
              type="button"
              size="sm"
              color="error"
              variant="ghost"
              icon="i-tabler-trash"
              :aria-label="`${item.name} 토큰 폐기`"
              @click="openRevokeModal(item)"
            >
              폐기
            </UButton>
          </div>
        </article>
      </div>

      <p
        v-if="isAtLimit"
        class="text-xs text-muted"
      >
        활성 API 토큰은 최대 {{ maxActiveTokens }}개까지 보유할 수 있습니다. 새 토큰을 발급하려면 기존 토큰을 폐기해 주세요.
      </p>
    </div>

    <UModal
      v-model:open="createModalOpen"
      title="새 API 토큰 발급"
      description="외부 도구에서 에디터 API를 호출할 때 사용할 토큰을 생성합니다."
      :dismissible="!creating"
      :close="!creating"
      :ui="{ footer: 'justify-end' }"
    >
      <template #body>
        <UForm
          :state="createForm"
          class="space-y-4"
          @submit="createToken"
        >
          <UFormField
            name="name"
            label="토큰 이름"
            description="어디에서 사용하는 토큰인지 알아볼 수 있는 이름을 입력해 주세요."
            required
            :error="nameError || undefined"
          >
            <UInput
              v-model="createForm.name"
              :maxlength="API_TOKEN_MAX_NAME_LENGTH"
              autocomplete="off"
              color="neutral"
              class="w-full"
              placeholder="예: 로컬 번역 스크립트"
              :disabled="creating"
              @keydown.enter.prevent="createToken"
            />
          </UFormField>

          <UFormField
            name="expiresIn"
            label="만료 기간"
            description="만료된 토큰은 자동으로 거부됩니다."
          >
            <USelect
              v-model="createForm.expiresIn"
              :items="expiryItems"
              color="neutral"
              class="w-full"
              :disabled="creating"
            />
          </UFormField>

          <UFormField
            name="scopes"
            label="권한 범위"
            :error="scopeError || undefined"
          >
            <div class="space-y-3 rounded-lg border border-default p-3.5">
              <UCheckbox
                v-model="createForm.read"
                label="에디터 읽기 (editor:read)"
                :description="readImplied
                  ? '편집 또는 검토 권한에 자동 포함됩니다.'
                  : '비공개 용어집·공통 용어집 제안 목록을 조회합니다.'"
                :disabled="creating || readImplied"
              />

              <UCheckbox
                v-model="createForm.write"
                label="에디터 편집 (editor:write)"
                description="번역 저장·유지, 댓글 작성, 개인 사전·용어집 제안, AI 번역 호출을 허용합니다."
                :disabled="creating"
              />

              <UCheckbox
                v-if="isReviewer"
                v-model="createForm.review"
                label="에디터 검토 (editor:review)"
                description="검토 대기 목록 조회, 번역 승인·반려, 공통 용어집 제안 처리를 허용합니다."
                :disabled="creating"
              />
            </div>
          </UFormField>

          <UAlert
            color="neutral"
            variant="soft"
            icon="i-tabler-shield-lock"
            description="토큰은 /api/editor/* 전용이며 계정 설정·토큰 관리·관리자 API에는 사용할 수 없습니다. 계정 역할이 변경되면 권한이 즉시 반영됩니다."
          />

          <UAlert
            v-if="createError"
            color="error"
            variant="soft"
            :description="createError"
          />
        </UForm>
      </template>

      <template #footer>
        <UButton
          type="button"
          color="neutral"
          variant="ghost"
          :disabled="creating"
          @click="createModalOpen = false"
        >
          취소
        </UButton>
        <UButton
          type="button"
          color="neutral"
          variant="soft"
          icon="i-tabler-key"
          :loading="creating"
          @click="createToken"
        >
          토큰 발급
        </UButton>
      </template>
    </UModal>

    <UModal
      v-model:open="revealModalOpen"
      title="API 토큰이 발급되었습니다"
      :description="createdItem ? `${createdItem.name} (${createdItem.tokenPrefix}…)` : undefined"
      :ui="{ content: 'sm:max-w-xl', footer: 'justify-end' }"
    >
      <template #body>
        <div class="space-y-4">
          <UAlert
            color="warning"
            variant="soft"
            icon="i-tabler-alert-triangle"
            description="이 토큰은 지금 한 번만 표시됩니다. 창을 닫으면 다시 확인할 수 없으니 안전한 곳에 보관해 주세요."
          />

          <div class="space-y-1.5">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-medium text-muted">
                발급된 토큰
              </span>
              <UButton
                type="button"
                size="xs"
                color="neutral"
                variant="soft"
                :icon="copiedTarget === 'token' ? 'i-tabler-check' : 'i-tabler-copy'"
                @click="copyText(createdToken, 'token', 'API 토큰')"
              >
                {{ copiedTarget === 'token' ? '복사됨' : '토큰 복사' }}
              </UButton>
            </div>
            <div class="rounded-md border border-default bg-muted px-3 py-2.5 font-mono text-xs break-all select-all text-default">
              {{ createdToken }}
            </div>
          </div>

          <div class="space-y-1.5">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-medium text-muted">
                사용 예시 (curl)
              </span>
              <UButton
                type="button"
                size="xs"
                color="neutral"
                variant="ghost"
                :icon="copiedTarget === 'curl' ? 'i-tabler-check' : 'i-tabler-copy'"
                @click="copyText(curlExample, 'curl', 'curl 예시')"
              >
                {{ copiedTarget === 'curl' ? '복사됨' : '예시 복사' }}
              </UButton>
            </div>
            <pre class="overflow-x-auto rounded-md border border-default bg-muted p-3 font-mono text-xs leading-relaxed text-toned">{{ curlExample }}</pre>
          </div>
        </div>
      </template>

      <template #footer>
        <UButton
          type="button"
          color="neutral"
          variant="soft"
          @click="revealModalOpen = false"
        >
          확인
        </UButton>
      </template>
    </UModal>

    <UModal
      v-model:open="revokeModalOpen"
      title="API 토큰을 폐기하시겠습니까?"
      :description="revokeTarget ? `${revokeTarget.name} (${revokeTarget.tokenPrefix}…)` : undefined"
      :dismissible="!revoking"
      :close="!revoking"
      :ui="{ footer: 'justify-end' }"
    >
      <template #body>
        <div class="space-y-3">
          <UAlert
            color="error"
            variant="soft"
            icon="i-tabler-alert-triangle"
            description="토큰을 폐기하면 이 토큰을 사용하는 모든 외부 스크립트와 도구의 에디터 API 요청이 즉시 거부됩니다. 폐기된 토큰은 복구할 수 없습니다."
          />

          <p
            v-if="revokeError"
            class="text-sm text-error"
          >
            {{ revokeError }}
          </p>
        </div>
      </template>

      <template #footer>
        <UButton
          type="button"
          color="neutral"
          variant="ghost"
          :disabled="revoking"
          @click="revokeModalOpen = false"
        >
          취소
        </UButton>
        <UButton
          type="button"
          color="error"
          variant="soft"
          icon="i-tabler-trash"
          :loading="revoking"
          @click="confirmRevoke"
        >
          토큰 폐기
        </UButton>
      </template>
    </UModal>
  </UCard>
</template>
