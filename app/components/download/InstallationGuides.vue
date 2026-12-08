<script setup lang="ts">
import { EXTERNAL_LINKS } from '~/utils/links'

type InstallGuideKey = 'windows-plugin' | 'android-patcher'

const props = defineProps<{
  guide?: string
}>()

const route = useRoute()
const sectionRef = ref<HTMLElement | null>(null)

const installationGuideItems = [
  {
    label: 'Windows 패치 플러그인 설치 및 사용 방법',
    icon: 'i-tabler-plug',
    value: 'windows-plugin',
    slot: 'windows-plugin'
  },
  {
    label: 'Android 패치 앱 설치 및 사용 방법',
    icon: 'i-tabler-brand-android',
    value: 'android-patcher',
    slot: 'android-patcher'
  }
]

function resolveGuideKey(value: unknown): InstallGuideKey | undefined {
  const raw = Array.isArray(value) ? value[0] : value
  return raw === 'windows-plugin' || raw === 'android-patcher' ? raw : undefined
}

const requestedGuide = computed(() => resolveGuideKey(props.guide ?? route.query.guide))
const activeGuide = ref<InstallGuideKey | undefined>(requestedGuide.value)

watch(requestedGuide, (value) => {
  if (value) {
    activeGuide.value = value
  }
})

function updateActiveGuide(value: string | string[] | undefined): void {
  activeGuide.value = resolveGuideKey(value)
}

function openGuide(guide: InstallGuideKey): void {
  activeGuide.value = guide
  void nextTick(() => {
    sectionRef.value?.scrollIntoView({ behavior: 'smooth' })
  })
}

defineExpose({ openGuide })
</script>

<template>
  <section
    id="install-guide"
    ref="sectionRef"
    class="mt-3 flex scroll-mt-20 flex-col gap-3"
  >
    <span class="font-medium">
      설치 및 사용 방법
    </span>

    <div class="border border-default bg-muted">
      <UAccordion
        :model-value="activeGuide"
        :items="installationGuideItems"
        color="neutral"
        :ui="{
          trigger: 'px-3 py-4 sm:px-5',
          body: 'px-3 pb-5 sm:px-5'
        }"
        @update:model-value="updateActiveGuide"
      >
        <template #windows-plugin-body>
          <div class="flex flex-col gap-6 pt-1">
            <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <div class="flex items-center gap-2 bg-elevated px-3 py-2.5 text-sm text-toned">
                <UIcon
                  name="i-tabler-check"
                  class="size-4 shrink-0 text-success"
                />
                BepInEx 6 포함 (간편 설치)
              </div>
              <div class="flex items-center gap-2 bg-elevated px-3 py-2.5 text-sm text-toned">
                <UIcon
                  name="i-tabler-check"
                  class="size-4 shrink-0 text-success"
                />
                번역 팩·플러그인 자동 업데이트
              </div>
              <div class="flex items-center gap-2 bg-elevated px-3 py-2.5 text-sm text-toned">
                <UIcon
                  name="i-tabler-check"
                  class="size-4 shrink-0 text-success"
                />
                게임 업데이트 후에도 유지
              </div>
              <div class="flex items-center gap-2 bg-elevated px-3 py-2.5 text-sm text-toned">
                <UIcon
                  name="i-tabler-info-circle"
                  class="size-4 shrink-0 text-info"
                />
                Steam 글로벌·중국(실험) 지원
              </div>
            </div>

            <ol class="flex flex-col gap-5">
              <li class="grid grid-cols-[2rem_minmax(0,1fr)] gap-2 md:gap-3">
                <span class="flex size-7 items-center justify-center bg-elevated text-sm font-semibold md:size-8">1</span>
                <div class="flex flex-col gap-1">
                  <h3 class="font-medium text-default">
                    게임 종료 및 압축 해제
                  </h3>
                  <p class="text-sm leading-6 text-muted">
                    실행 중인 Astral Party를 완전히 종료한 뒤, 다운로드한 <code class="text-default">AstralPartyKoreanPlugin-v*.zip</code>을 아무 폴더에 전체 압축 해제합니다. 이전에 게임 파일을 직접 덮어쓰는 수동 패치를 사용했다면 Steam의 <strong>게임 파일 무결성 확인</strong>으로 원본을 먼저 복구해 주세요.
                  </p>
                </div>
              </li>

              <li class="grid grid-cols-[2rem_minmax(0,1fr)] gap-2 md:gap-3">
                <span class="flex size-7 items-center justify-center bg-elevated text-sm font-semibold md:size-8">2</span>
                <div class="flex flex-col gap-1">
                  <h3 class="font-medium text-default">
                    <code class="text-default">install.bat</code> 실행 (간편 설치)
                  </h3>
                  <p class="text-sm leading-6 text-muted">
                    압축을 푼 폴더에서 <code class="text-default">install.bat</code>을 실행합니다. Windows 보안 경고가 표시되면 <strong>실행</strong>을 눌러 주세요.
                  </p>
                  <p class="text-sm leading-6 text-muted">
                    설치 스크립트는 인터넷에 접속하지 않고 압축파일 안의 파일만 복사합니다. Steam 라이브러리에서 게임 폴더(<code class="text-default">8vJXnINT</code> 또는 <code class="text-default">8vJXn6CN</code>)를 자동으로 찾으며, 두 버전이 모두 설치되어 있으면 번호로 선택할 수 있습니다. BepInEx 6 설치, <code class="text-default">BepInEx.cfg</code> 필수 설정, 이전 2.x 파일 정리까지 한 번에 처리됩니다.
                  </p>
                </div>
              </li>

              <li class="grid grid-cols-[2rem_minmax(0,1fr)] gap-2 md:gap-3">
                <span class="flex size-7 items-center justify-center bg-elevated text-sm font-semibold md:size-8">3</span>
                <div class="flex flex-col gap-1">
                  <h3 class="font-medium text-default">
                    게임 실행 및 언어 설정
                  </h3>
                  <p class="text-sm leading-6 text-muted">
                    설치가 끝나면 게임을 바로 실행할지 묻습니다. 최초 실행은 BepInEx 초기화 때문에 <strong>1~2분 정도</strong> 게임 창이 뜨지 않을 수 있으니, 다시 실행하거나 강제 종료하지 말고 기다려 주세요.
                  </p>
                  <p class="text-sm leading-6 text-muted">
                    처음 실행할 때는 최신 번역 팩 다운로드를 위해 인터넷 연결이 필요하며, 이후 오프라인 실행에서는 저장된 번역 팩을 사용합니다. 게임 내 언어를 글로벌 버전은 <code class="text-default">English</code>, 중국 버전은 <code class="text-default">简体中文</code>으로 설정하면 한국어가 적용됩니다.
                  </p>
                </div>
              </li>

              <li class="grid grid-cols-[2rem_minmax(0,1fr)] gap-2 md:gap-3">
                <span class="flex size-7 items-center justify-center bg-elevated text-sm font-semibold md:size-8">4</span>
                <div class="flex flex-col gap-1">
                  <h3 class="font-medium text-default">
                    상태 창 확인 및 자동 업데이트
                  </h3>
                  <p class="text-sm leading-6 text-muted">
                    게임을 실행하면 오른쪽 아래 상태 창에서 적용된 번역 팩과 플러그인 버전을 확인할 수 있으며, <code class="text-default">X</code> 버튼이나 <code class="text-default">Esc</code>로 닫을 수 있습니다. 번역 팩과 플러그인은 실행 시 자동으로 확인·설치되며, 새 플러그인 설치가 끝나면 상태 창의 <strong>지금 다시 시작</strong> 버튼을 누르거나 게임을 재실행해 적용합니다.
                  </p>
                  <p class="text-xs leading-5 text-dimmed">
                    v3.0.0 사용자는 업데이트 패키지 구조 변경으로 자동 업데이트되지 않으므로 최신 압축파일의 install.bat을 한 번 다시 실행해 주세요.
                  </p>
                </div>
              </li>

              <li class="grid grid-cols-[2rem_minmax(0,1fr)] gap-2 md:gap-3">
                <span class="flex size-7 items-center justify-center bg-elevated text-sm font-semibold md:size-8">5</span>
                <div class="flex flex-col gap-1">
                  <h3 class="font-medium text-default">
                    플러그인 제거
                  </h3>
                  <p class="text-sm leading-6 text-muted">
                    게임을 종료한 뒤 게임 폴더 안의 <code class="text-default">BepInEx/plugins/AstralPartyKoreanPlugin</code> 폴더를 삭제합니다(받아 둔 번역 팩 포함). 게임 원본 파일은 수정하지 않으므로 별도 복원은 필요 없습니다. BepInEx까지 함께 제거하려면 게임 폴더의 <code class="text-default">BepInEx</code>, <code class="text-default">dotnet</code> 폴더와 <code class="text-default">winhttp.dll</code>, <code class="text-default">doorstop_config.ini</code>, <code class="text-default">.doorstop_version</code>, <code class="text-default">changelog.txt</code>, <code class="text-default">LICENSE-BepInEx.txt</code>를 지워 주세요.
                  </p>
                </div>
              </li>
            </ol>

            <UAlert
              icon="i-tabler-info-circle"
              color="info"
              variant="soft"
              title="이미 BepInEx 6을 사용 중이거나 수동 설치가 필요한 경우"
            >
              <template #description>
                <div class="flex flex-col gap-2">
                  <p>
                    이미 <a
                      :href="EXTERNAL_LINKS.bepinexBuilds"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="text-info hover:underline"
                    >BepInEx 6 Unity IL2CPP(Windows x64)</a>를 사용 중이라면 릴리즈 노트의 <code>update-v*.zip</code> 안 <code>BepInEx</code> 폴더를 게임 폴더(<code>8vJXnINT</code> 또는 <code>8vJXn6CN</code>)에 합치고, <code>BepInEx/config/BepInEx.cfg</code>에 아래 두 항목을 적용하세요. 스크립트 실행이 제한된 환경이라면 전체 ZIP에서 <code>install.bat</code>·<code>install.ps1</code>을 제외한 나머지를 게임 폴더에 직접 풀 수도 있습니다(기존 <code>BepInEx.cfg</code> 덮어쓰기 주의).
                  </p>
                  <pre class="overflow-x-auto bg-elevated p-3 font-mono text-xs leading-5 text-default"><code>[Logging]
UnityLogListening = false

[Logging.Console]
Enabled = false</code></pre>
                </div>
              </template>
            </UAlert>
          </div>
        </template>

        <template #android-patcher-body>
          <div class="flex flex-col gap-6 pt-1">
            <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <div class="flex items-center gap-2 bg-elevated px-3 py-2.5 text-sm text-toned">
                <UIcon
                  name="i-tabler-check"
                  class="size-4 shrink-0 text-success"
                />
                Android 11 이상 · 기본 프로필
              </div>
              <div class="flex items-center gap-2 bg-elevated px-3 py-2.5 text-sm text-toned">
                <UIcon
                  name="i-tabler-check"
                  class="size-4 shrink-0 text-success"
                />
                일본·중국·빌리빌리 버전 지원
              </div>
              <div class="flex items-center gap-2 bg-elevated px-3 py-2.5 text-sm text-toned">
                <UIcon
                  name="i-tabler-x"
                  class="size-4 shrink-0 text-error"
                />
                일본 Google 계정·VPN 불필요
              </div>
              <div class="flex items-center gap-2 bg-elevated px-3 py-2.5 text-sm text-toned">
                <UIcon
                  name="i-tabler-x"
                  class="size-4 shrink-0 text-error"
                />
                PC 불필요 (Wi-Fi 필요)
              </div>
            </div>

            <ol class="flex flex-col gap-5">
              <li class="grid grid-cols-[2rem_minmax(0,1fr)] gap-2 md:gap-3">
                <span class="flex size-7 md:size-8 items-center justify-center bg-elevated text-sm font-semibold">1</span>
                <div class="flex flex-col gap-1">
                  <h3 class="font-medium text-default">
                    패치 앱과 Shizuku 설치
                  </h3>
                  <p class="text-sm leading-6 text-muted">
                    다운로드한 <code class="text-default">AstralAndroidPatcher.apk</code>를 설치해 <strong>아스트랄 파티 한글패치</strong> 앱을 실행한 뒤, <code class="text-default">Shizuku 미설치</code> 항목의 <strong>설치</strong> 버튼을 누릅니다. 알 수 없는 앱 설치 권한을 요청하면 허용해 주세요. Shizuku가 이미 연결되어 있다면 4단계로 넘어가면 됩니다.
                  </p>
                </div>
              </li>

              <li class="grid grid-cols-[2rem_minmax(0,1fr)] gap-2 md:gap-3">
                <span class="flex size-7 md:size-8 items-center justify-center bg-elevated text-sm font-semibold">2</span>
                <div class="flex flex-col gap-1">
                  <h3 class="font-medium text-default">
                    개발자 옵션과 디버깅 활성화
                  </h3>
                  <p class="text-sm leading-6 text-muted">
                    설정 → 휴대전화·태블릿 정보 → 소프트웨어 정보에서 <strong>빌드 번호</strong>를 연속으로 눌러 개발자 모드를 활성화합니다. 개발자 옵션에서 <strong>USB 디버깅</strong>과 <strong>무선 디버깅</strong>을 켜 주세요. (무선 디버깅은 Wi-Fi 연결이 필요합니다.)
                  </p>
                </div>
              </li>

              <li class="grid grid-cols-[2rem_minmax(0,1fr)] gap-2 md:gap-3">
                <span class="flex size-7 md:size-8 items-center justify-center bg-elevated text-sm font-semibold">3</span>
                <div class="flex flex-col gap-1">
                  <h3 class="font-medium text-default">
                    Shizuku 페어링 및 시작
                  </h3>
                  <p class="text-sm leading-6 text-muted">
                    패치 앱의 <code class="text-default">Shizuku 비활성화</code> 항목에서 <strong>열기</strong>를 눌러 Shizuku를 연 뒤 <strong>페어링</strong>을 누르고 알림을 허용합니다. 개발자 옵션 → 무선 디버깅의 ‘페어링 코드로 기기 페어링’을 선택한 뒤, 알림창의 Shizuku 입력란에 표시된 코드를 입력합니다. Shizuku로 돌아와 <strong>시작</strong>을 누르고 서비스가 시작될 때까지 기다려 주세요.
                  </p>
                  <p class="text-xs leading-5 text-dimmed">
                    무선 디버깅 페어링은 Android 11 이상에서 사용할 수 있으며, 기기를 재부팅하면 Shizuku 서비스만 다시 시작해 주세요.
                  </p>
                </div>
              </li>

              <li class="grid grid-cols-[2rem_minmax(0,1fr)] gap-2 md:gap-3">
                <span class="flex size-7 md:size-8 items-center justify-center bg-elevated text-sm font-semibold">4</span>
                <div class="flex flex-col gap-1">
                  <h3 class="font-medium text-default">
                    Shizuku 권한 허용
                  </h3>
                  <p class="text-sm leading-6 text-muted">
                    패치 앱으로 돌아와 <code class="text-default">Shizuku 권한 필요</code> 항목의 <strong>권한 허용</strong> 버튼을 누른 뒤 ‘항상 허용’을 선택합니다. 상태가 <code class="text-default">Shizuku 연결됨</code>(초록색)으로 바뀌면 준비가 끝난 것입니다.
                  </p>
                </div>
              </li>

              <li class="grid grid-cols-[2rem_minmax(0,1fr)] gap-2 md:gap-3">
                <span class="flex size-7 md:size-8 items-center justify-center bg-elevated text-sm font-semibold">5</span>
                <div class="flex flex-col gap-1">
                  <h3 class="font-medium text-default">
                    게임 준비 및 한글패치 설치
                  </h3>
                  <p class="text-sm leading-6 text-muted">
                    상단 <code class="text-default">게임 선택</code>에서 패치할 버전을 고릅니다. <strong>일본 버전</strong>은 Shizuku가 연결된 상태에서 앱 안의 <strong>설치</strong> 버튼으로 Google Play 원본 게임을 바로 설치할 수 있으며, <strong>중국 버전·빌리빌리 버전</strong>은 해당 배포처에서 게임을 먼저 설치해야 선택할 수 있습니다.
                  </p>
                  <p class="text-sm leading-6 text-muted">
                    게임을 한 번 실행해 게임 내 리소스 다운로드를 완료한 뒤 패치 앱으로 돌아와 하단의 <strong>한글패치 설치</strong> 버튼을 누르세요. 패치 적용 전 게임을 자동으로 종료하며, 순정으로 되돌리려면 <strong>원본 복구</strong> 버튼을 사용하면 됩니다.
                  </p>
                </div>
              </li>
            </ol>

            <UAlert
              icon="i-tabler-help-filled"
              color="info"
              variant="soft"
              title="게임·한글패치·패치 앱 업데이트 안내"
              description="한글패치만 새로 배포된 경우 앱의 ‘한글패치 업데이트’ 버튼으로 바로 갱신할 수 있습니다. 게임 자체의 버전 업데이트가 필요한 경우(‘업데이트 필요’ 표시)에는 먼저 게임을 설치한 스토어에서 업데이트하고 게임 내 리소스를 받은 뒤 한글패치를 다시 적용해 주세요. 패치 앱 새 버전은 앱 상단 안내의 ‘업데이트’ 버튼으로 바로 갱신할 수 있습니다."
            />

            <div class="flex justify-end">
              <UButton
                :href="EXTERNAL_LINKS.androidGuide"
                external
                icon="i-tabler-external-link"
                color="neutral"
                variant="soft"
                size="sm"
              >
                이미지가 포함된 가이드 보기
              </UButton>
            </div>
          </div>
        </template>
      </UAccordion>
    </div>
  </section>
</template>
