import { reactive, computed, watch } from 'vue'

export type HomeGuideRoute = 'WINDOWS' | 'ANDROID'
export type HomeGuideYesNo = 'yes' | 'no'
export type HomeGuideYesNoKey = 'plugin' | 'androidApp' | 'shizuku'

export interface HomeGuideOption<T extends string = string> {
  label: string
  value: T
  icon?: string
  disabled?: boolean
}

export interface HomeGuideAnswers {
  route: HomeGuideRoute | null
  plugin: HomeGuideYesNo | null
  androidApp: HomeGuideYesNo | null
  shizuku: HomeGuideYesNo | null
}

export function useHomeInstallGuide() {
  const routeOptions: HomeGuideOption<HomeGuideRoute>[] = [
    { label: 'Windows (Steam)', value: 'WINDOWS', icon: 'i-tabler-brand-windows' },
    { label: 'Android', value: 'ANDROID', icon: 'i-tabler-brand-android' }
  ]
  const yesNoOptions: HomeGuideOption<HomeGuideYesNo>[] = [
    { label: '예', value: 'yes' },
    { label: '아니오', value: 'no' }
  ]

  const answers = reactive<HomeGuideAnswers>({
    route: null,
    plugin: null,
    androidApp: null,
    shizuku: null
  })

  const selectedRoute = computed<HomeGuideRoute | null>(() => answers.route)
  const isWindows = computed(() => answers.route === 'WINDOWS')
  const isAndroid = computed(() => answers.route === 'ANDROID')

  function resetAnswers(...keys: HomeGuideYesNoKey[]): void {
    for (const key of keys) {
      answers[key] = null
    }
  }

  function setRoute(route: HomeGuideRoute): void {
    answers.route = route
  }

  function setAnswer(key: HomeGuideYesNoKey, value: HomeGuideYesNo): void {
    answers[key] = value
  }

  watch(() => answers.route, () => {
    resetAnswers('plugin', 'androidApp', 'shizuku')
  })
  watch(() => answers.androidApp, () => {
    resetAnswers('shizuku')
  })

  return {
    answers,
    routeOptions,
    yesNoOptions,
    selectedRoute,
    isWindows,
    isAndroid,
    setRoute,
    setAnswer
  }
}
