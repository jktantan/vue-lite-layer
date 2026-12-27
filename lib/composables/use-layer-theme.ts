import { computed, onScopeDispose, ref, watch, type CSSProperties } from 'vue'
import { THEME_COLOR_TYPES, THEME_VAR_PREFIX } from '@lib/core/theme-tokens'
import type {
  LayerComponentSize,
  LayerTheme,
  LayerThemeConfig,
  LayerThemeMode
} from '@lib/types/theme'

const DEFAULT_SIZE: LayerComponentSize = 'default'

/** Per-layer callbacks notified by the single module-level DOM/theme watcher. */
interface ThemeEnvironmentSubscriber {
  onSystemChange: (isDark: boolean) => void
  onHostChange: (isDark: boolean) => void
}

const subscribers = new Set<ThemeEnvironmentSubscriber>()
let mediaQuery: MediaQueryList | null = null
let mutationObserver: MutationObserver | null = null

const readHostDark = (): boolean => {
  if (typeof document === 'undefined') return false
  const root = document.documentElement
  return (
    root.classList.contains('dark') ||
    root.getAttribute('data-theme') === 'dark' ||
    root.getAttribute('data-color-mode') === 'dark'
  )
}

const notifyHostTheme = (): void => {
  const isDark = readHostDark()
  for (const subscriber of [...subscribers]) subscriber.onHostChange(isDark)
}

const handleMediaChange = (event: MediaQueryListEvent): void => {
  for (const subscriber of [...subscribers]) subscriber.onSystemChange(event.matches)
}

const startEnvironment = (): void => {
  if (!mediaQuery && typeof window.matchMedia === 'function') {
    mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleMediaChange)
    } else {
      // 兼容旧版 Safari / Older Safari fallback
      mediaQuery.addListener(handleMediaChange)
    }
  }
  if (!mutationObserver && typeof MutationObserver !== 'undefined') {
    mutationObserver = new MutationObserver(notifyHostTheme)
    mutationObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme', 'data-color-mode']
    })
  }
}

const stopEnvironment = (): void => {
  if (mediaQuery) {
    if (typeof mediaQuery.removeEventListener === 'function') {
      mediaQuery.removeEventListener('change', handleMediaChange)
    } else {
      mediaQuery.removeListener(handleMediaChange)
    }
    mediaQuery = null
  }
  mutationObserver?.disconnect()
  mutationObserver = null
}

/**
 * Joins the shared media-query / host-attribute watcher. The underlying
 * browser resources are created for the first subscriber and released when
 * the last subscriber leaves, so any number of layers costs one watcher.
 */
const subscribeThemeEnvironment = (subscriber: ThemeEnvironmentSubscriber): (() => void) => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {}

  subscribers.add(subscriber)
  if (subscribers.size === 1) startEnvironment()
  // A late subscriber still needs the current values immediately.
  subscriber.onHostChange(readHostDark())
  if (mediaQuery) subscriber.onSystemChange(mediaQuery.matches)

  return () => {
    if (!subscribers.delete(subscriber)) return
    if (subscribers.size === 0) stopEnvironment()
  }
}

/** 把字符串/对象两种写法归一化成对象 / Normalize string/object shorthands into one config object */
const normalizeTheme = (theme?: LayerTheme): LayerThemeConfig => {
  if (typeof theme === 'string') {
    return theme ? { mode: theme } : {}
  }
  return theme && typeof theme === 'object' ? theme : {}
}

/**
 * 解析并应用弹层主题 / Resolve and apply a layer theme.
 *
 * - `light` / `dark` / 任意自定义名 → 写入 `data-lite-layer-theme`，由 CSS 选择器接管
 *   `light` / `dark` / any custom name → written to `data-lite-layer-theme`, consumed by CSS
 * - `auto` → 跟随 `prefers-color-scheme` 与宿主 `html.dark`，解析成 light/dark
 *   `auto` → follows `prefers-color-scheme` and the host's `html.dark`, resolved to light/dark
 * - 未配置 → 不写 `data-lite-layer-theme`，宿主 `html.dark` 仍可通过纯 CSS 生效
 *   unset → no `data-lite-layer-theme`, so the host's `html.dark` can still theme it via CSS
 *
 * 颜色和原始 CSS 变量会以内联自定义属性的形式写到 `.lite-layer` 根节点，
 * 因此单层覆盖不会影响其它弹层。
 * Colors and raw CSS variables are written as inline custom properties on the
 * `.lite-layer` root, so per-layer overrides don't leak into other layers.
 */
export default function useLayerTheme(getTheme: () => LayerTheme | undefined) {
  const systemDark = ref(false)
  const hostDark = ref(false)
  const themeConfig = computed<LayerThemeConfig>(() => normalizeTheme(getTheme()))
  let unsubscribeEnvironment: (() => void) | null = null

  // Static themes never need system/host watches; `auto` subscribes lazily and
  // releases its slot as soon as the layer leaves auto mode or unmounts.
  watch(
    () => themeConfig.value.mode,
    (mode) => {
      const shouldSubscribe = mode === 'auto'
      if (shouldSubscribe && !unsubscribeEnvironment) {
        unsubscribeEnvironment = subscribeThemeEnvironment({
          onSystemChange: (isDark) => {
            systemDark.value = isDark
          },
          onHostChange: (isDark) => {
            hostDark.value = isDark
          }
        })
      } else if (!shouldSubscribe && unsubscribeEnvironment) {
        unsubscribeEnvironment()
        unsubscribeEnvironment = null
      }
    },
    { immediate: true }
  )

  onScopeDispose(() => {
    unsubscribeEnvironment?.()
    unsubscribeEnvironment = null
  })

  /**
   * 实际生效的主题名 / Resolved theme name
   *
   * 没有显式配置时返回 `undefined`，让 `html.dark` 的纯 CSS 兜底继续生效。
   * Returns `undefined` when the host didn't configure a theme, leaving the
   * pure-CSS `html.dark` fallback in control.
   */
  const themeMode = computed<string | undefined>(() => {
    const mode: LayerThemeMode | undefined = themeConfig.value.mode
    if (!mode) return undefined
    if (mode !== 'auto') return mode
    return systemDark.value || hostDark.value ? 'dark' : 'light'
  })

  const themeSize = computed<LayerComponentSize>(() => themeConfig.value.size ?? DEFAULT_SIZE)

  const themeStyle = computed<CSSProperties>(() => {
    const style: Record<string, string> = {}
    const colors = themeConfig.value.colors

    if (colors) {
      for (const type of THEME_COLOR_TYPES) {
        const value = colors[type]
        if (typeof value === 'string' && value.trim()) {
          style[`${THEME_VAR_PREFIX}color-${type}`] = value
        }
      }
    }

    const vars = themeConfig.value.vars
    if (vars) {
      for (const [name, value] of Object.entries(vars)) {
        if (!name.startsWith(THEME_VAR_PREFIX)) continue
        if (typeof value !== 'string' || !value.trim()) continue
        style[name] = value
      }
    }

    return style as CSSProperties
  })

  return { themeMode, themeSize, themeStyle }
}
