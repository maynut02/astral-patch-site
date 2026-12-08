<script setup lang="ts">
import type { ReleaseDistribution } from '#shared/types/releases'
import type {
  HomeGuideAnswers,
  HomeGuideOption,
  HomeGuideRoute,
  HomeGuideYesNo,
  HomeGuideYesNoKey
} from '~/composables/home-install-guide'
import { EXTERNAL_LINKS } from '~/utils/links'

const WINDOWS_PLUGIN_GUIDE_LINK = '/download?guide=windows-plugin#install-guide'
const ANDROID_PATCHER_GUIDE_LINK = '/download?guide=android-patcher#install-guide'

const props = defineProps<{
  answers: HomeGuideAnswers
  routeOptions: HomeGuideOption<HomeGuideRoute>[]
  yesNoOptions: HomeGuideOption<HomeGuideYesNo>[]
  isWindows: boolean
  isAndroid: boolean
  windowsPlugin: ReleaseDistribution['windowsPlugin']
  androidPatcher: ReleaseDistribution['androidPatcher']
  releasePending: boolean
  releaseError: boolean
}>()

const emit = defineEmits<{
  'select-route': [value: HomeGuideRoute]
  'select-answer': [key: HomeGuideYesNoKey, value: HomeGuideYesNo]
  'open-developer-mode-help': []
}>()

const windowsPluginDownloadLabel = computed(() =>
  props.windowsPlugin
    ? `Windows 패치 플러그인 다운로드 (v${props.windowsPlugin.index.version})`
    : 'Windows 패치 플러그인 다운로드'
)

const androidPatcherDownloadLabel = computed(() =>
  props.androidPatcher
    ? `Android 패치 앱 다운로드 (v${props.androidPatcher.index.version})`
    : 'Android 패치 앱 다운로드'
)

function handleRouteSelect(value: string): void {
  if (value === 'WINDOWS' || value === 'ANDROID') {
    emit('select-route', value)
  }
}

function handleYesNoSelect(key: HomeGuideYesNoKey, value: string): void {
  if (value === 'yes' || value === 'no') {
    emit('select-answer', key, value)
  }
}
</script>

<template>
  <section class="mx-auto flex w-full max-w-3xl flex-col gap-5 py-5">
    <header class="flex items-center justify-between gap-3">
      <h1 class="text-xl font-semibold">
        한글패치 설치 도우미
      </h1>

      <UButton
        to="/download"
        trailing-icon="i-tabler-arrow-right"
        color="neutral"
        variant="link"
        size="md"
        class="shrink-0"
      >
        전체 보기
      </UButton>
    </header>

    <div class="flex flex-col">
      <HomeGuideStep
        :model-value="answers.route"
        :step="1"
        title="어떤 플랫폼의 한글패치가 필요하나요?"
        description="한글패치를 설치할 플랫폼을 선택해 주세요."
        :options="routeOptions"
        @update:model-value="handleRouteSelect"
      />

      <template v-if="isWindows">
        <HomeGuideStep
          :model-value="answers.plugin"
          :step="2"
          title="Windows 패치 플러그인을 설치했나요?"
          description="압축 파일 안의 install.bat을 실행하면 게임 폴더 탐지, BepInEx 6 설치·설정, 플러그인 적용까지 자동으로 진행됩니다."
          :options="yesNoOptions"
          :status="answers.plugin === 'no' ? 'warning' : 'info'"
          @update:model-value="handleYesNoSelect('plugin', $event)"
        >
          <div
            v-if="answers.plugin === 'no'"
            class="flex flex-col gap-4 border border-default bg-muted p-4"
          >
            <div class="flex flex-col gap-1">
              <p class="text-sm font-medium text-default">
                Windows 패치 플러그인을 내려받아 <code class="text-default">install.bat</code>으로 설치해 주세요.
              </p>
              <p class="text-xs text-muted">
                설치 ZIP에 BepInEx 6가 포함되어 있어 별도로 설치할 필요가 없으며, 글로벌판과 중국판을 모두 자동 탐지합니다.
              </p>
            </div>

            <ol class="flex flex-col gap-3 text-sm leading-6 text-muted">
              <li class="flex items-start gap-2.5">
                <span class="mt-0.5 flex size-5 shrink-0 items-center justify-center bg-elevated text-xs font-semibold text-default">
                  1
                </span>
                <p class="min-w-0">
                  실행 중인 아스트랄 파티를 종료하고, 아래 버튼으로 받은 <code class="text-default">Windows 패치 플러그인</code> 압축 파일을 <span class="text-default">별도 폴더에 모두 압축 해제</span>합니다.
                </p>
              </li>

              <li class="flex items-start gap-2.5">
                <span class="mt-0.5 flex size-5 shrink-0 items-center justify-center bg-elevated text-xs font-semibold text-default">
                  2
                </span>
                <p class="min-w-0">
                  압축을 푼 폴더의 <code class="text-default">install.bat</code>을 실행합니다. 보안 경고가 뜨면 <span class="text-default">실행</span>을 눌러 주세요. Steam에서 게임을 찾아 BepInEx 6와 설정, 플러그인을 자동으로 설치하며(글로벌·중국판이 모두 있으면 번호로 선택), 2.x 구버전 파일도 자동 정리합니다.
                </p>
              </li>

              <li class="flex items-start gap-2.5">
                <span class="mt-0.5 flex size-5 shrink-0 items-center justify-center bg-elevated text-xs font-semibold text-default">
                  3
                </span>
                <p class="min-w-0">
                  설치가 끝나면 바로 실행할지 묻는 안내에 따라 게임을 시작할 수 있습니다. 최초 실행 시 BepInEx 초기화 때문에 <span class="text-default">1~2분 정도 화면이 뜨지 않을 수 있으니</span> 기다려 주세요.
                </p>
              </li>
            </ol>

            <p class="text-xs leading-5 text-dimmed">
              예전에 게임 파일을 덮어쓰는 수동 패치를 사용했다면 Steam의 <span class="text-toned">게임 파일 무결성 확인</span>으로 원본을 먼저 복구한 뒤 설치해 주세요.
            </p>

            <UAlert
              v-if="!windowsPlugin && (releaseError || !releasePending)"
              color="warning"
              variant="soft"
              icon="i-tabler-alert-triangle"
              title="최신 Windows 패치 플러그인 다운로드 링크를 불러오지 못했습니다."
              description="다운로드 페이지에서 최신 파일과 릴리즈 정보를 다시 확인해 주세요."
            />

            <div class="flex flex-wrap items-center gap-2">
              <UButton
                :href="windowsPlugin?.index.downloadUrl"
                :disabled="!windowsPlugin"
                :loading="releasePending && !windowsPlugin"
                external
                icon="i-tabler-download"
                color="info"
                variant="soft"
                size="lg"
                class="px-4 py-2.5"
              >
                {{ windowsPluginDownloadLabel }}
              </UButton>
              <UButton
                :to="WINDOWS_PLUGIN_GUIDE_LINK"
                icon="i-tabler-help"
                color="neutral"
                variant="soft"
                size="lg"
                class="px-4 py-2.5"
              >
                자세한 설치 방법
              </UButton>
              <UButton
                trailing-icon="i-tabler-arrow-right"
                color="success"
                variant="soft"
                size="lg"
                class="px-4 py-2.5"
                @click="emit('select-answer', 'plugin', 'yes')"
              >
                설치 완료 · 다음 단계
              </UButton>
            </div>
          </div>
        </HomeGuideStep>

        <HomeGuideStep
          v-if="answers.plugin === 'yes'"
          :step="3"
          title="준비가 완료되었습니다."
          description="이제 평소처럼 Steam에서 게임을 실행하면 번역 팩과 플러그인 업데이트를 자동으로 확인합니다."
          complete
        >
          <UAlert
            color="info"
            variant="soft"
            icon="i-tabler-info-circle"
            title="게임 언어를 English(중국판은 简体中文)로 설정해 주세요."
            description="글로벌판은 English, 중국판은 简体中文으로 설정해야 한국어가 표시됩니다. 최초 실행 시에는 BepInEx 초기화와 번역 팩 다운로드(인터넷 필요) 때문에 1~2분 정도 걸릴 수 있으니 게임 창이 뜰 때까지 강제 종료하지 마세요."
          />

          <p class="text-xs leading-5 text-muted">
            화면 오른쪽 아래 상태 창(X 또는 Esc로 닫기)에서 적용 상태와 자동 업데이트를 확인할 수 있습니다. 수동 설치·제거·문제 해결은
            <NuxtLink
              :to="WINDOWS_PLUGIN_GUIDE_LINK"
              class="text-info hover:underline"
            >
              자세한 설치 방법
            </NuxtLink>
            을 참고하세요.
          </p>
        </HomeGuideStep>
      </template>

      <template v-if="isAndroid">
        <HomeGuideStep
          :model-value="answers.androidApp"
          :step="2"
          title="Android 패치 앱을 설치했나요?"
          description="Android 패치 앱(아스트랄 파티 한글패치)에서 일본·중국·빌리빌리 버전의 한글패치 설치·업데이트·원본 복구를 관리합니다."
          :options="yesNoOptions"
          :status="answers.androidApp === 'no' ? 'warning' : 'info'"
          @update:model-value="handleYesNoSelect('androidApp', $event)"
        >
          <div
            v-if="answers.androidApp === 'no'"
            class="flex flex-col gap-4 border border-default bg-muted p-4"
          >
            <div class="flex flex-col gap-1.5">
              <p class="text-sm font-medium text-default">
                Android 패치 앱을 내려받아 설치해 주세요.
              </p>
              <p class="text-sm leading-6 text-muted">
                Android 11 이상(기본 사용자 프로필)에서 사용할 수 있습니다. 설치 시 <span class="text-default">출처를 알 수 없는 앱 설치</span> 권한을 요청하면 허용해 주세요.
              </p>
              <p class="text-xs leading-5 text-dimmed">
                일본 버전은 Shizuku 연결 후 앱 안에서 바로 설치할 수 있으며, 중국·빌리빌리 버전은 해당 스토어에서 게임을 먼저 설치해 두어야 앱의 게임 선택에 표시됩니다.
              </p>
            </div>

            <UAlert
              v-if="!androidPatcher && (releaseError || !releasePending)"
              color="warning"
              variant="soft"
              icon="i-tabler-alert-triangle"
              title="최신 Android 패치 앱 다운로드 링크를 불러오지 못했습니다."
              description="다운로드 페이지에서 최신 파일과 릴리즈 정보를 다시 확인해 주세요."
            />

            <div class="flex flex-wrap items-center gap-2">
              <UButton
                :href="androidPatcher?.index.downloadUrl"
                :disabled="!androidPatcher"
                :loading="releasePending && !androidPatcher"
                external
                icon="i-tabler-download"
                color="info"
                variant="soft"
                size="lg"
                class="px-4 py-2.5"
              >
                {{ androidPatcherDownloadLabel }}
              </UButton>
              <UButton
                :to="ANDROID_PATCHER_GUIDE_LINK"
                icon="i-tabler-help"
                color="neutral"
                variant="soft"
                size="lg"
                class="px-4 py-2.5"
              >
                자세한 설치 방법
              </UButton>
              <UButton
                trailing-icon="i-tabler-arrow-right"
                color="success"
                variant="soft"
                size="lg"
                class="px-4 py-2.5"
                @click="emit('select-answer', 'androidApp', 'yes')"
              >
                앱 설치 완료 · 다음 단계
              </UButton>
            </div>
          </div>
        </HomeGuideStep>

        <HomeGuideStep
          v-if="answers.androidApp === 'yes'"
          :model-value="answers.shizuku"
          :step="3"
          title="Shizuku 연결을 완료했나요?"
          description="Android 패치 앱이 게임 설치와 한글패치 적용을 진행하려면 Shizuku 권한이 필요합니다."
          :options="yesNoOptions"
          :status="answers.shizuku === 'no' ? 'warning' : 'info'"
          @update:model-value="handleYesNoSelect('shizuku', $event)"
        >
          <div
            v-if="answers.shizuku === 'no'"
            class="flex flex-col gap-4 border border-default bg-muted p-4"
          >
            <div class="flex flex-col gap-1">
              <p class="text-sm font-medium text-default">
                Android 패치 앱의 Shizuku 카드 순서대로 연결해 주세요.
              </p>
              <p class="text-xs text-muted">
                무선 디버깅 페어링은 Android 11 이상과 Wi-Fi 연결이 필요합니다.
              </p>
            </div>

            <ol class="flex flex-col gap-2.5 text-sm leading-6 text-muted">
              <li class="flex items-start gap-2.5">
                <span class="mt-0.5 flex size-5 shrink-0 items-center justify-center bg-elevated text-xs font-semibold text-default">
                  1
                </span>
                <p class="min-w-0">
                  Android 패치 앱의 Shizuku 카드에서 <span class="text-default">설치</span>를 눌러 Shizuku를 설치합니다. (<span class="text-default">출처를 알 수 없는 앱 설치</span> 권한 요청 시 허용)
                </p>
              </li>
              <li class="flex items-start gap-2.5">
                <span class="mt-0.5 flex size-5 shrink-0 items-center justify-center bg-elevated text-xs font-semibold text-default">
                  2
                </span>
                <p class="min-w-0">
                  Shizuku 카드가 <span class="text-default">Shizuku 비활성화</span>로 바뀌면 <span class="text-default">열기</span>를 눌러 Shizuku를 실행하고, <span class="text-default">페어링</span>을 눌러 알림 권한을 허용합니다.
                </p>
              </li>
              <li class="flex items-start gap-2.5">
                <span class="mt-0.5 flex size-5 shrink-0 items-center justify-center bg-elevated text-xs font-semibold text-default">
                  3
                </span>
                <p class="min-w-0">
                  설정 앱의 <span class="text-default">개발자 옵션</span>에서 <span class="text-default">USB 디버깅</span>과 <span class="text-default">무선 디버깅</span>을 켭니다.
                </p>
              </li>
              <li class="flex items-start gap-2.5">
                <span class="mt-0.5 flex size-5 shrink-0 items-center justify-center bg-elevated text-xs font-semibold text-default">
                  4
                </span>
                <p class="min-w-0">
                  <span class="text-default">무선 디버깅</span> 메뉴 안의 <span class="text-default">페어링 코드로 기기 페어링</span>을 선택한 뒤, 알림창의 Shizuku 입력란에 표시된 코드를 입력합니다.
                </p>
              </li>
              <li class="flex items-start gap-2.5">
                <span class="mt-0.5 flex size-5 shrink-0 items-center justify-center bg-elevated text-xs font-semibold text-default">
                  5
                </span>
                <p class="min-w-0">
                  Shizuku로 돌아가 <span class="text-default">시작</span>을 누르고 실행이 완료될 때까지 기다립니다.
                </p>
              </li>
              <li class="flex items-start gap-2.5">
                <span class="mt-0.5 flex size-5 shrink-0 items-center justify-center bg-elevated text-xs font-semibold text-default">
                  6
                </span>
                <p class="min-w-0">
                  Android 패치 앱으로 돌아와 Shizuku 카드의 <span class="text-default">권한 허용</span>을 누르고 <span class="text-default">항상 허용</span>을 선택해 <span class="text-default">Shizuku 연결됨</span>(초록색) 상태인지 확인합니다.
                </p>
              </li>
            </ol>

            <div class="flex flex-wrap items-center gap-2">
              <UButton
                icon="i-tabler-settings-code"
                color="neutral"
                variant="soft"
                size="lg"
                class="px-4 py-2.5"
                @click="emit('open-developer-mode-help')"
              >
                개발자 모드 활성화 방법
              </UButton>
              <UButton
                :href="EXTERNAL_LINKS.androidGuide"
                target="_blank"
                rel="noopener noreferrer"
                external
                icon="i-tabler-external-link"
                color="neutral"
                variant="soft"
                size="lg"
                class="px-4 py-2.5"
              >
                이미지가 포함된 가이드 보기
              </UButton>
              <UButton
                :to="ANDROID_PATCHER_GUIDE_LINK"
                icon="i-tabler-help"
                color="neutral"
                variant="soft"
                size="lg"
                class="px-4 py-2.5"
              >
                자세한 설치 방법
              </UButton>
              <UButton
                trailing-icon="i-tabler-arrow-right"
                color="success"
                variant="soft"
                size="lg"
                class="px-4 py-2.5"
                @click="emit('select-answer', 'shizuku', 'yes')"
              >
                Shizuku 연결 완료 · 다음 단계
              </UButton>
            </div>
          </div>
        </HomeGuideStep>

        <HomeGuideStep
          v-if="answers.androidApp === 'yes' && answers.shizuku === 'yes'"
          :step="4"
          title="준비가 완료되었습니다."
          description="Android 패치 앱을 열어 게임 준비와 한글패치 설치를 진행하세요."
          complete
        >
          <UAlert
            color="info"
            variant="soft"
            icon="i-tabler-info-circle"
            title="한글패치 설치 전 게임 리소스 다운로드가 필요합니다."
            description="일본 버전은 앱의 게임 카드에서 '설치'로 바로 설치할 수 있으며(중국·빌리빌리 버전은 스토어에서 미리 설치), 게임을 한 번 실행해 인게임 리소스를 모두 받은 뒤 패치 앱에서 '한글패치 설치'를 눌러 주세요. 게임 업데이트가 필요하면 스토어에서 게임을 먼저 업데이트한 뒤 '한글패치 업데이트'를 진행하면 됩니다."
          />

          <div class="flex flex-wrap items-center gap-2">
            <UButton
              :href="EXTERNAL_LINKS.android"
              external
              icon="i-tabler-device-mobile-down"
              color="info"
              variant="soft"
              size="lg"
              class="w-fit px-4 py-2.5"
            >
              Android 패치 앱 실행
            </UButton>
            <UButton
              :to="ANDROID_PATCHER_GUIDE_LINK"
              icon="i-tabler-help"
              color="neutral"
              variant="soft"
              size="lg"
              class="px-4 py-2.5"
            >
              자세한 설치 방법
            </UButton>
          </div>
        </HomeGuideStep>
      </template>
    </div>
  </section>
</template>
