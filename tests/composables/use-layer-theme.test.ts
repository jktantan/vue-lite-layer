import { defineComponent, h, nextTick, reactive } from 'vue'
import { mount } from '@vue/test-utils'
import { describe, expect, test, vi } from 'vitest'
import useLayerTheme from '@lib/composables/use-layer-theme'
import type { LayerTheme } from '@lib/types/theme'

const createHarness = (initialTheme: LayerTheme | undefined) => {
  const state = reactive<{ theme: LayerTheme | undefined }>({ theme: initialTheme })
  let api!: ReturnType<typeof useLayerTheme>
  const Comp = defineComponent({
    setup() {
      api = useLayerTheme(() => state.theme)
      return () => h('div', api.themeMode.value ?? 'unset')
    }
  })
  const wrapper = mount(Comp)
  return { wrapper, state, api: () => api }
}

describe('useLayerTheme shared environment watchers', () => {
  test('does not subscribe for static themes and shares one watcher across auto layers', async () => {
    const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia')
    const listeners = new Set<(event: MediaQueryListEvent) => void>()
    const mediaQueryList = {
      matches: false,
      media: '(prefers-color-scheme: dark)',
      onchange: null,
      addEventListener: vi.fn((_type: string, listener: (event: MediaQueryListEvent) => void) => {
        listeners.add(listener)
      }),
      removeEventListener: vi.fn((_type: string, listener: (event: MediaQueryListEvent) => void) => {
        listeners.delete(listener)
      }),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(() => true)
    } as unknown as MediaQueryList
    const matchMedia = vi.fn(() => mediaQueryList)
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: matchMedia
    })
    const observeSpy = vi.spyOn(MutationObserver.prototype, 'observe')
    const disconnectSpy = vi.spyOn(MutationObserver.prototype, 'disconnect')
    const root = document.documentElement
    root.classList.remove('dark')

    try {
      const dark = createHarness('dark')
      const light = createHarness({ mode: 'light' })
      const plain = createHarness(undefined)
      await nextTick()
      expect(matchMedia).not.toHaveBeenCalled()
      expect(observeSpy).not.toHaveBeenCalled()
      dark.wrapper.unmount()
      light.wrapper.unmount()
      plain.wrapper.unmount()

      const first = createHarness('auto')
      const second = createHarness({ mode: 'auto' })
      await nextTick()
      expect(first.wrapper.text()).toBe('light')
      expect(second.wrapper.text()).toBe('light')
      expect(matchMedia).toHaveBeenCalledTimes(1)
      expect(observeSpy).toHaveBeenCalledTimes(1)

      root.classList.add('dark')
      await nextTick()
      await Promise.resolve()
      expect(first.wrapper.text()).toBe('dark')
      expect(second.wrapper.text()).toBe('dark')

      first.wrapper.unmount()
      expect(disconnectSpy).not.toHaveBeenCalled()
      second.wrapper.unmount()
      expect(disconnectSpy).toHaveBeenCalledTimes(1)
      expect(mediaQueryList.removeEventListener).toHaveBeenCalledTimes(1)
      expect(listeners.size).toBe(0)

      const remounted = createHarness('auto')
      await nextTick()
      expect(remounted.wrapper.text()).toBe('dark')
      expect(matchMedia).toHaveBeenCalledTimes(2)
      expect(observeSpy).toHaveBeenCalledTimes(2)
      remounted.wrapper.unmount()
      expect(disconnectSpy).toHaveBeenCalledTimes(2)
    } finally {
      root.classList.remove('dark')
      if (originalMatchMedia) {
        Object.defineProperty(window, 'matchMedia', originalMatchMedia)
      } else {
        delete (window as unknown as Record<string, unknown>).matchMedia
      }
    }
  })

  test('follows system preference changes and unsubscribes when leaving auto mode', async () => {
    const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia')
    let mediaListener: ((event: { matches: boolean }) => void) | null = null
    const mediaQueryList = {
      matches: false,
      addEventListener: vi.fn((_type: string, listener: (event: { matches: boolean }) => void) => {
        mediaListener = listener
      }),
      removeEventListener: vi.fn((_type: string, listener: (event: { matches: boolean }) => void) => {
        if (mediaListener === listener) mediaListener = null
      })
    } as unknown as MediaQueryList
    const matchMedia = vi.fn(() => mediaQueryList)
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: matchMedia
    })
    document.documentElement.classList.remove('dark')

    try {
      const harness = createHarness('auto')
      await nextTick()
      expect(harness.api().themeMode.value).toBe('light')

      ;(mediaQueryList as unknown as { matches: boolean }).matches = true
      mediaListener?.({ matches: true })
      await nextTick()
      expect(harness.api().themeMode.value).toBe('dark')

      harness.state.theme = 'light'
      await nextTick()
      expect(harness.api().themeMode.value).toBe('light')
      expect(mediaQueryList.removeEventListener).toHaveBeenCalledTimes(1)

      harness.state.theme = 'auto'
      await nextTick()
      expect(matchMedia).toHaveBeenCalledTimes(2)
      // Re-reads the live media value when re-subscribing, not the stale default.
      expect(harness.api().themeMode.value).toBe('dark')
      harness.wrapper.unmount()
    } finally {
      if (originalMatchMedia) {
        Object.defineProperty(window, 'matchMedia', originalMatchMedia)
      } else {
        delete (window as unknown as Record<string, unknown>).matchMedia
      }
    }
  })
})
