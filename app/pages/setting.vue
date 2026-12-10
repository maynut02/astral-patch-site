<script setup lang="ts">
import {
  GAME_PROFILE_VALUE_MAX_LENGTH,
  HANDLE_MAX_LENGTH,
  SOCIAL_LINK_MAX_COUNT,
  type UserProfileDetails,
  type UserSocialLink
} from '#shared/types/profile'
import { isReviewerRole } from '#shared/types/user'
import {
  getHandleInitial,
  getPublicProfilePath,
  sanitizeGameInviteCode,
  sanitizeGameUid,
  validateSocialLink
} from '~/utils/profile'
import { useProfileForm } from '~/composables/use-profile-form'

definePageMeta({ middleware: 'authenticated' })

useAstralPageSeo('계정 설정')

interface SocialLinkFormRow {
  key: string
  id: string
  label: string
  url: string
}

interface SocialLinkError {
  label: string
  url: string
}

const { user, fetch: fetchSession } = useUserSession()
const { showToast } = useAppToast()

let socialLinkKey = 0

const profileForm = useProfileForm()
const { submitting, serverError } = profileForm
const state = Object.assign(profileForm.state, { socialLinks: [] as SocialLinkFormRow[] })
const errors = Object.assign(profileForm.errors, { socialLinks: [] as SocialLinkError[] })

const savedProfileSnapshot = ref('')
const profileLoading = ref(true)
const profileLoadError = ref('')
const deleteModalOpen = ref(false)
const deleteConfirmation = ref('')
const deleting = ref(false)
const deleteError = ref('')

const publicProfilePath = computed(() => getPublicProfilePath(state.handle))
const initial = computed(() => getHandleInitial(state.handle))
const isBot = computed(() => String(user.value?.role || 'user') === 'bot')
const isReviewer = computed(() => isReviewerRole(user.value?.role))
const canDeleteAccount = computed(() =>
  deleteConfirmation.value.trim() === '탈퇴' && !deleting.value && !isBot.value
)

function createSocialLinkRow(link?: Partial<UserSocialLink>): SocialLinkFormRow {
  socialLinkKey += 1
  return {
    key: `social-link-${socialLinkKey}`,
    id: link?.id ?? '',
    label: link?.label ?? '',
    url: link?.url ?? ''
  }
}

function normalizedProfileState() {
  return {
    ...profileForm.normalizedState(),
    socialLinks: state.socialLinks.map(link => ({
      label: link.label.trim(),
      url: link.url.trim()
    }))
  }
}

const isDirty = computed(() => Boolean(savedProfileSnapshot.value)
  && JSON.stringify(normalizedProfileState()) !== savedProfileSnapshot.value)

function applyProfile(profile: Pick<UserProfileDetails, 'handle' | 'gameUid' | 'gameInviteCode' | 'socialLinks'>): void {
  state.handle = profile.handle
  state.gameUid = profile.gameUid ?? ''
  state.gameInviteCode = profile.gameInviteCode ?? ''
  state.socialLinks = profile.socialLinks.map(link => createSocialLinkRow(link))
  savedProfileSnapshot.value = JSON.stringify(normalizedProfileState())
  clearValidationErrors()
}

function clearValidationErrors(): void {
  errors.handle = ''
  errors.gameUid = ''
  errors.gameInviteCode = ''
  errors.socialLinks = state.socialLinks.map(() => ({ label: '', url: '' }))
  serverError.value = ''
}

async function loadProfile(): Promise<void> {
  profileLoading.value = true
  profileLoadError.value = ''

  try {
    const profile = await $fetch<UserProfileDetails>('/api/profile')
    applyProfile(profile)
  } catch {
    profileLoadError.value = '프로필 정보를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.'
  } finally {
    profileLoading.value = false
  }
}

onMounted(() => {
  if (user.value?.handle && !state.handle) {
    state.handle = user.value.handle
  }
  void loadProfile()
})

watch(deleteModalOpen, (open) => {
  if (!open) {
    deleteConfirmation.value = ''
    deleteError.value = ''
  }
})

function validate(): boolean {
  const valid = profileForm.validate()
  errors.socialLinks = state.socialLinks.map(link => validateSocialLink(link.label, link.url))

  return valid && errors.socialLinks.every(error => !error.label && !error.url)
}

function addSocialLink(): void {
  if (state.socialLinks.length >= SOCIAL_LINK_MAX_COUNT) {
    return
  }

  state.socialLinks.push(createSocialLinkRow())
  errors.socialLinks.push({ label: '', url: '' })
}

function removeSocialLink(index: number): void {
  state.socialLinks.splice(index, 1)
  errors.socialLinks.splice(index, 1)
}

async function resetProfile(): Promise<void> {
  serverError.value = ''
  await loadProfile()
}

async function submit(): Promise<void> {
  await profileForm.submit<UserProfileDetails>({
    validate: () => !profileLoading.value && !profileLoadError.value && validate() && isDirty.value,
    body: normalizedProfileState,
    onSaved: async (profile) => {
      applyProfile(profile)
      await fetchSession()

      showToast({
        id: 'setting-profile-saved',
        title: '프로필 정보를 저장했습니다.'
      })
    },
    failureMessage: '프로필 정보를 저장하지 못했습니다. 입력 내용을 확인한 뒤 다시 시도해 주세요.'
  })
}

async function deleteAccount(): Promise<void> {
  if (!canDeleteAccount.value) {
    return
  }

  deleting.value = true
  deleteError.value = ''

  try {
    await $fetch('/api/profile', { method: 'DELETE' })
    await fetchSession()
    deleteModalOpen.value = false

    showToast({
      id: 'setting-account-deleted',
      title: '계정 탈퇴가 완료되었습니다.'
    })

    await navigateTo('/')
  } catch {
    deleteError.value = '계정을 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.'
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <div class="mx-auto flex w-full max-w-3xl flex-col gap-6 pb-15">
    <div>
      <h1 class="text-2xl font-semibold text-default">
        계정 설정
      </h1>
    </div>

    <div class="flex min-w-0 items-center gap-3">
      <div class="flex size-8 shrink-0 items-center justify-center rounded-full bg-inverted text-base font-semibold text-inverted">
        {{ initial }}
      </div>
      <AppUserIdentity
        :handle="state.handle"
        :role="user?.role"
        :to="publicProfilePath"
        fallback="@handle"
        text-class="text-lg font-semibold text-default"
        icon-class="size-5"
        class="max-w-full flex-1 gap-2"
      />
    </div>

    <UCard :ui="{ header: 'px-5 py-4 sm:px-6', body: 'px-5 py-5 sm:px-6', footer: 'px-5 py-4 sm:px-6' }">
      <template #header>
        <div>
          <h2 class="font-semibold text-default">
            사용자 설정
          </h2>
          <p class="mt-0.5 text-sm text-muted">
            공개 프로필에 표시할 사용자 정보를 관리합니다.
          </p>
        </div>
      </template>

      <UAlert
        v-if="profileLoadError"
        class="mb-5"
        color="error"
        variant="soft"
        :description="profileLoadError"
      >
        <template #actions>
          <UButton
            size="sm"
            color="error"
            variant="outline"
            @click="loadProfile"
          >
            다시 시도
          </UButton>
        </template>
      </UAlert>

      <UForm
        :state="state"
        class="space-y-5"
        @submit="submit"
      >
        <UFormField
          name="handle"
          label="핸들"
          description="영문과 숫자만 사용할 수 있는 고유 ID입니다."
          required
          :error="errors.handle || undefined"
        >
          <UInput
            v-model="state.handle"
            :maxlength="HANDLE_MAX_LENGTH"
            autocomplete="username"
            color="neutral"
            class="w-full"
            placeholder="handle"
            :disabled="profileLoading"
            :ui="{ base: 'h-8 leading-5 pl-7' }"
          >
            <template #leading>
              <span class="text-muted">@</span>
            </template>
          </UInput>
        </UFormField>

        <div class="grid gap-5 sm:grid-cols-2">
          <UFormField
            name="gameUid"
            label="게임 UID"
            description="프로필 - UID"
            :error="errors.gameUid || undefined"
          >
            <UInput
              :model-value="state.gameUid"
              :maxlength="GAME_PROFILE_VALUE_MAX_LENGTH"
              inputmode="numeric"
              pattern="[0-9]*"
              autocomplete="off"
              color="neutral"
              class="w-full"
              placeholder="UID"
              :disabled="profileLoading"
              :ui="{ base: 'h-8 leading-5' }"
              @update:model-value="state.gameUid = sanitizeGameUid($event)"
            />
          </UFormField>

          <UFormField
            name="gameInviteCode"
            label="게임 초대 코드"
            description="임무 - 초대 보상 - 나의 초대 코드"
            :error="errors.gameInviteCode || undefined"
          >
            <UInput
              :model-value="state.gameInviteCode"
              :maxlength="GAME_PROFILE_VALUE_MAX_LENGTH"
              pattern="[A-Za-z0-9]*"
              autocomplete="off"
              color="neutral"
              class="w-full"
              placeholder="초대 코드"
              :disabled="profileLoading"
              :ui="{ base: 'h-8 leading-5' }"
              @update:model-value="state.gameInviteCode = sanitizeGameInviteCode($event)"
            />
          </UFormField>
        </div>

        <SettingSocialLinkEditor
          :links="state.socialLinks"
          :errors="errors.socialLinks"
          :loading="profileLoading"
          @add="addSocialLink"
          @remove="removeSocialLink"
        />

        <UAlert
          v-if="serverError"
          color="error"
          variant="soft"
          :description="serverError"
        />

        <div class="flex justify-end gap-2 border-t border-default pt-5">
          <UButton
            type="button"
            color="neutral"
            variant="ghost"
            :disabled="profileLoading || Boolean(profileLoadError) || !isDirty || submitting"
            @click="resetProfile"
          >
            되돌리기
          </UButton>
          <UButton
            type="submit"
            color="neutral"
            variant="soft"
            :loading="submitting"
            :disabled="profileLoading || Boolean(profileLoadError) || !isDirty"
          >
            변경사항 저장
          </UButton>
        </div>
      </UForm>
    </UCard>

    <SettingApiTokenSection
      :is-bot="isBot"
      :is-reviewer="isReviewer"
    />

    <UCard :ui="{ header: 'px-5 py-4 sm:px-6', body: 'px-5 py-5 sm:px-6' }">
      <template #header>
        <div>
          <h2 class="font-semibold text-error">
            계정 탈퇴
          </h2>
          <p class="mt-0.5 text-sm text-muted">
            계정과 개인 정보를 영구적으로 삭제합니다.
          </p>
        </div>
      </template>

      <UButton
        color="error"
        variant="soft"
        icon="i-tabler-user-minus"
        class="shrink-0"
        :disabled="isBot"
        @click="deleteModalOpen = true"
      >
        계정 탈퇴
      </UButton>
    </UCard>

    <UModal
      v-model:open="deleteModalOpen"
      title="계정을 탈퇴하시겠습니까?"
      description="이 작업은 취소하거나 되돌릴 수 없습니다."
      :dismissible="!deleting"
      :close="!deleting"
      :ui="{ footer: 'justify-end' }"
    >
      <template #body>
        <div class="space-y-4">
          <UAlert
            color="error"
            variant="soft"
            icon="i-tabler-alert-triangle"
            description="프로필·개인 정보와 발급된 모든 API 토큰은 즉시 삭제·폐기되며, 번역·용어집·댓글 등 작성한 콘텐츠와 기록은 ‘탈퇴한 사용자’로 보존됩니다. 비공개 용어집은 공개되지 않으며 같은 Google 계정으로 다시 가입해도 접근할 수 없습니다."
          />

          <UFormField label="확인을 위해 ‘탈퇴’를 입력해 주세요.">
            <UInput
              v-model="deleteConfirmation"
              color="neutral"
              class="w-full"
              autocomplete="off"
              placeholder="탈퇴"
              :disabled="deleting"
              :ui="{ base: 'h-8 leading-5' }"
              @keydown.enter.prevent="deleteAccount"
            />
          </UFormField>

          <p
            v-if="deleteError"
            class="text-sm text-error"
          >
            {{ deleteError }}
          </p>
        </div>
      </template>

      <template #footer>
        <UButton
          color="neutral"
          variant="ghost"
          :disabled="deleting"
          @click="deleteModalOpen = false"
        >
          취소
        </UButton>
        <UButton
          color="error"
          variant="soft"
          :loading="deleting"
          :disabled="!canDeleteAccount"
          @click="deleteAccount"
        >
          계정 영구 삭제
        </UButton>
      </template>
    </UModal>
  </div>
</template>
