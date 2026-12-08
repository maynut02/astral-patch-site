<script setup lang="ts">
const route = useRoute()

const supportedRoutes = {
  INT_STEAM: 'Steam 글로벌 버전',
  CN_STEAM: 'Steam 중국 버전'
} as const

const supportedActions = {
  install: {
    protocol: 'install',
    title: '한글패치 설치 모드'
  },
  uninstall: {
    protocol: 'remove',
    title: '한글패치 제거 모드'
  }
} as const

type SupportedRoute = keyof typeof supportedRoutes
type SupportedAction = keyof typeof supportedActions

const routeParam = Array.isArray(route.params.route) ? route.params.route[0] : route.params.route
const actionParam = Array.isArray(route.params.action) ? route.params.action[0] : route.params.action

if (!(routeParam && routeParam in supportedRoutes) || !(actionParam && actionParam in supportedActions)) {
  throw createError({
    statusCode: 404,
    statusMessage: 'Page Not Found'
  })
}

const patchRoute = routeParam as SupportedRoute
const patchAction = actionParam as SupportedAction
const routeName = supportedRoutes[patchRoute]
const action = supportedActions[patchAction]
const protocolUrl = `astral://${action.protocol}/${patchRoute}`

useAstralPageSeo(
  `${routeName} ${action.title}`,
  `Windows 패치 프로그램 배포가 종료되어 ${routeName}용 Windows 패치 플러그인 다운로드 페이지로 안내합니다.`
)

useHead({
  meta: [
    { name: 'robots', content: 'noindex, nofollow' }
  ]
})

function launchPatcher(): void {
  if (!import.meta.client) {
    return
  }

  window.location.href = protocolUrl
}
</script>

<template>
  <div class="mx-auto flex min-h-[70vh] w-full max-w-2xl items-center justify-center">
    <section class="w-full">
      <div class="flex flex-col gap-6 p-3">
        <div class="flex flex-col gap-4">
          <UIcon
            name="i-tabler-plug"
            class="size-8"
          />

          <div class="flex flex-col gap-1">
            <span class="text-xs font-medium text-muted">{{ patchRoute }}</span>
            <h1 class="text-2xl font-semibold">
              {{ routeName }} {{ action.title }}
            </h1>
          </div>
        </div>

        <UAlert
          icon="i-tabler-info-circle"
          color="warning"
          variant="soft"
          title="Windows 패치 프로그램 배포가 종료되었습니다."
          description="신규 설치 및 업데이트는 게임 실행 시 패치를 자동으로 확인하는 Windows 패치 플러그인을 이용해 주세요."
        />

        <div class="flex flex-col gap-2">
          <UButton
            to="/download"
            icon="i-tabler-download"
            color="info"
            variant="soft"
            size="lg"
            block
            class="py-3"
          >
            Windows 패치 플러그인 다운로드
          </UButton>

          <UButton
            to="/download?guide=windows-plugin#install-guide"
            icon="i-tabler-book"
            color="neutral"
            variant="soft"
            size="lg"
            block
            class="py-3"
          >
            플러그인 설치 방법 보기
          </UButton>

          <UButton
            icon="i-tabler-external-link"
            color="neutral"
            variant="ghost"
            size="lg"
            block
            class="py-3"
            @click="launchPatcher"
          >
            이미 설치된 패치 프로그램 열기
          </UButton>
        </div>

        <div class="border-t border-default pt-4 text-sm text-dimmed">
          기존에 Windows 패치 프로그램이 설치되어 있는 경우에만 위 실행 버튼을 사용할 수 있습니다. 새로운 설치나 업데이트는 다운로드 페이지에서 Windows 패치 플러그인을 이용해 주세요.
        </div>
      </div>
    </section>
  </div>
</template>
