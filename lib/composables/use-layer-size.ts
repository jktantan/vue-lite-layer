import { reactive } from 'vue'
import {
  type Position,
  PositionPreset,
  type PositionPresetValue,
  type PixelSize,
  type WindowSize
} from '../types/layer'
import { clampPosition, getPresetPosition, type NumericPosition } from '@lib/core/layer-geometry'

/** 窗口样式（供模板绑定，避免 Vue 重渲染覆盖 maximize/restore 的 direct style） / Window style (for template binding, prevents Vue re-render from overwriting maximize/restore direct styles) */
export interface WindowStyle {
  top: string
  left: string
  width: string
  height: string
}

export type WindowStylePatch = Partial<WindowStyle>

/**
 * Controls how an updated size/location is applied.
 *
 * - Normal layer: write the window and keep `windowStyle` in sync.
 * - Maximized layer: only update the stored default size/position so the next
 *   restore lands on the new values; the maximized layout must not change.
 * - Minimized layer: update the stored restore target; the hidden window is not
 *   written directly.
 */
export interface WindowLayoutApplyOptions {
  applyToWindow: boolean
  storeStyle: boolean
  maxWidth?: string
  maxHeight?: string
}

/**
 * 容器可用于放置窗口的尺寸
 * Size of the container available for placing windows
 *
 * 使用 clientWidth/clientHeight 而非 offsetWidth/offsetHeight：
 * 前者不含滚动条与边框，才是窗口真正能落地的区域。
 * 出现滚动条时若按 offset 计算，窗口会被允许压到滚动条下方。
 * Uses clientWidth/clientHeight instead of offsetWidth/offsetHeight: the
 * former excludes scrollbars and borders, which is the area a window can
 * actually occupy. Measuring with offset* lets a window slide under the
 * scrollbar when one is present.
 */
const getContainerSize = (el: HTMLElement): PixelSize => ({
  height: el.clientHeight || el.offsetHeight,
  width: el.clientWidth || el.offsetWidth
})

const parsePixelValue = (value: string, fallback = 0): number => {
  const parsed = Number.parseFloat(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

/**
 * Single write frontier for the window rectangle. Every layout mutation —
 * imperative animations, drag frames, drag-end sync, clamped positions and
 * prop-driven updates — goes through here so the reactive `windowStyle` that
 * Vue binds is always identical to the real inline style. A later unrelated
 * re-render can then only write the same values back.
 */
const applyWindowStyle = (
  windowStyle: WindowStyle,
  windowEl: HTMLElement | undefined | null,
  nextStyle: WindowStylePatch
): void => {
  if (nextStyle.top != null) windowStyle.top = nextStyle.top
  if (nextStyle.left != null) windowStyle.left = nextStyle.left
  if (nextStyle.width != null) windowStyle.width = nextStyle.width
  if (nextStyle.height != null) windowStyle.height = nextStyle.height
  if (!windowEl) return

  if (nextStyle.top != null) windowEl.style.top = nextStyle.top
  if (nextStyle.left != null) windowEl.style.left = nextStyle.left
  if (nextStyle.width != null) windowEl.style.width = nextStyle.width
  if (nextStyle.height != null) windowEl.style.height = nextStyle.height
}

/**
 * 临时启用位置/尺寸过渡动画，动画结束后自动移除
 * Temporarily enable position/size transition animation, automatically remove after animation ends
 *
 * 使用 setTimeout 兜底：若 transitionend 因元素移除等原因未触发，
 * 仍能可靠地清除 transition 样式，防止后续操作被干扰。
 * Uses setTimeout as fallback: if transitionend doesn't fire due to element removal etc.,
 * transition style is still reliably cleared to prevent interference with subsequent operations.
 *
 * 模块顶层导出：供 minimize/restore 过渡等需要同样节奏的代码复用。
 * Module-top exports so the minimize/restore transition (and any other consumer
 * that wants the same rhythm) can reuse the same duration/value.
 */
export const transitionDuration = 200
export const transitionValue = `top ${transitionDuration}ms ease, left ${transitionDuration}ms ease, width ${transitionDuration}ms ease, height ${transitionDuration}ms ease`

const prefersReducedMotion = (): boolean => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Run a callback inside a 200ms top/left/width/height transition and clean up
 * once the transition ends (or after a `setTimeout` fallback). Returns the cleanup
 * function so the caller (typically `useLayerSize().dispose`) can cancel any
 * pending listener/timer if the owning layer unmounts mid-flight.
 */
export const withTransition = (
  el: HTMLElement,
  callback: () => void,
  onComplete?: () => void
): (() => void) => {
  // Respect the OS-level reduced-motion preference: apply the final layout
  // immediately instead of animating it.
  if (prefersReducedMotion()) {
    callback()
    onComplete?.()
    return () => {}
  }

  const previousTransition = el.style.transition
  el.style.transition = transitionValue
  callback()
  let cleaned = false
  let timeout: ReturnType<typeof setTimeout> | null = null
  const cleanup = () => {
    if (cleaned) return
    cleaned = true
    el.style.transition = previousTransition
    el.removeEventListener('transitionend', onTransitionEnd)
    if (timeout) clearTimeout(timeout)
    onComplete?.()
  }
  const onTransitionEnd = (event: TransitionEvent) => {
    if (event.target === el) cleanup()
  }
  el.addEventListener('transitionend', onTransitionEnd)
  timeout = setTimeout(cleanup, transitionDuration + 50)
  return cleanup
}

/**
 * 弹层尺寸与定位 Composable
 * Layer Size and Positioning Composable
 *
 * 管理弹层窗口的默认尺寸、最大化尺寸、初始定位、
 * 以及最大化/还原等操作。
 * Manages layer window default size, maximum size, initial positioning,
 * and operations like maximize/restore.
 */
export default (initialSize?: { width?: string; height?: string }) => {
  /** 弹层窗口的初始默认尺寸 / Initial default size of layer window */
  const defaultSize: PixelSize = { height: 0, width: 0 }
  /** 容器（最大化时）的可用尺寸 / Available size of container (when maximized) */
  const maximumSize: PixelSize = { height: 0, width: 0 }
  /** 弹层窗口的当前坐标（拖拽后更新） / Current coordinates of layer window (updated after drag) */
  const currentPosition: Position = { top: '', left: '' }

  /** 供模板绑定的响应式窗口样式，避免 Vue :style 覆盖 direct DOM 修改 / Reactive window style for template binding, prevents Vue :style from overwriting direct DOM modifications */
  const windowStyle = reactive<WindowStyle>({
    top: '',
    left: '',
    width: initialSize?.width ?? '',
    height: initialSize?.height ?? ''
  })

  /**
   * 判断传入的定位参数是否为自定义坐标对象
   * Determine if the passed positioning parameter is a custom coordinate object
   */
  const isCustomPosition = (
    item: Position | PositionPreset | PositionPresetValue
  ): item is Position => {
    return (item as Position).top != null && (item as Position).left != null
  }

  /**
   * 将窗口限制在容器边界内，返回目标样式但不直接写 DOM。
   * Constrain the window within container edges and return the target style.
   */
  const clampToContainer = (windowEl: HTMLElement, containerEl: HTMLElement): WindowStylePatch => {
    const containerSize = getContainerSize(containerEl)
    const { top, left } = clampPosition(
      { top: windowEl.offsetTop, left: windowEl.offsetLeft },
      { height: windowEl.offsetHeight, width: windowEl.offsetWidth },
      containerSize
    )
    return { top: top + 'px', left: left + 'px' }
  }

  /** Pending `withTransition` cleanups, drained by `dispose()` when the layer unmounts. */
  const transitionCleanups = new Set<() => void>()

  /**
   * Runs a tracked transition and removes its entry from the pending set as
   * soon as the transition completes. Long-lived layers that repeatedly
   * maximize/restore therefore keep a bounded, normally empty cleanup set.
   */
  const trackTransition = (
    windowEl: HTMLElement,
    callback: () => void,
    onComplete?: () => void
  ): (() => void) => {
    let pendingCleanup: (() => void) | null = null
    let completed = false
    const finish = (): void => {
      if (completed) return
      completed = true
      if (pendingCleanup) transitionCleanups.delete(pendingCleanup)
      onComplete?.()
    }
    const cleanup = withTransition(windowEl, callback, finish)
    if (!completed) {
      pendingCleanup = cleanup
      transitionCleanups.add(cleanup)
    }
    return cleanup
  }

  /**
   * 最大化：将窗口铺满容器
   * Maximize: Fill container with window
   */
  const maximize = (
    windowEl: HTMLElement | undefined | null,
    onComplete?: () => void,
    opts?: { animated?: boolean }
  ) => {
    if (!windowEl) return
    const animated = opts?.animated ?? true
    const applySize = () => {
      applyWindowStyle(windowStyle, windowEl, {
        top: '0px',
        left: '0px',
        width: maximumSize.width + 'px',
        height: maximumSize.height + 'px'
      })
    }

    if (animated) {
      trackTransition(windowEl, applySize, onComplete)
    } else {
      applySize()
      onComplete?.()
    }
  }

  /**
   * 还原：恢复到之前的尺寸和位置（带动画）
   * Restore: Restore to previous size and position (with animation)
   *
   * 注意：不能在 withTransition 之后立即调用 clampToContainer，
   * 因为此时 DOM 仍处于最大化布局（top:0, left:0），读取 offset 会得到错误值。
   * 改为使用已存储的 currentPosition / defaultSize 预先计算合法坐标。
   * Note: Cannot call clampToContainer immediately after withTransition,
   * because DOM is still in maximized layout (top:0, left:0), offset reads would be wrong.
   * Instead, pre-calculate valid coordinates from stored currentPosition / defaultSize.
   */
  const restore = (
    windowEl: HTMLElement | undefined | null,
    containerEl: HTMLElement | undefined | null,
    onComplete?: () => void
  ) => {
    if (!windowEl || !containerEl) return

    // `currentPosition` may be empty (initial state) or contain stale CSS
    // strings; non-finite values fall back to 0 so clampPosition always
    // receives finite numbers.
    const restoreTop = parsePixelValue(currentPosition.top)
    const restoreLeft = parsePixelValue(currentPosition.left)
    const { top: clampedTop, left: clampedLeft } = clampPosition(
      { top: restoreTop, left: restoreLeft },
      defaultSize,
      getContainerSize(containerEl)
    )

    trackTransition(
      windowEl,
      () => {
        applyWindowStyle(windowStyle, windowEl, {
          top: clampedTop + 'px',
          left: clampedLeft + 'px',
          width: defaultSize.width + 'px',
          height: defaultSize.height + 'px'
        })
      },
      onComplete
    )
  }

  /**
   * 初始化弹层窗口位置
   * Initialize layer window position
   *
   * @param location - 预设定位方式或自定义坐标 / Preset positioning method or custom coordinates
   * @param containerEl - 容器元素 / Container element
   * @param windowEl - 弹层窗口元素 / Layer window element
   */
  const initPosition = (
    location: Position | PositionPreset | PositionPresetValue,
    containerEl: HTMLElement | undefined | null,
    windowEl: HTMLElement | undefined | null
  ) => {
    if (!windowEl || !containerEl) return

    let target: WindowStylePatch
    if (isCustomPosition(location)) {
      target = { top: location.top, left: location.left }
    } else {
      const { top, left } = getPresetPosition(location, defaultSize, getContainerSize(containerEl))
      target = { top: top + 'px', left: left + 'px' }
    }
    applyWindowStyle(windowStyle, windowEl, target)

    // Both branches clamp against the live DOM: presets can also compute
    // negative coordinates (e.g. center when the window is larger than the
    // container), and the custom branch is not guaranteed to be in-bounds.
    // 两个分支都基于实际 DOM 做 clamp：预设同样可能算出负坐标（例如窗口
    // 大于容器时的居中），自定义坐标也不保证在边界内。
    applyWindowStyle(windowStyle, windowEl, clampToContainer(windowEl, containerEl))
    currentPosition.top = windowStyle.top
    currentPosition.left = windowStyle.left
    applyWindowStyle(windowStyle, windowEl, {
      top: currentPosition.top,
      left: currentPosition.left,
      width: windowEl.offsetWidth + 'px',
      height: windowEl.offsetHeight + 'px'
    })
  }

  /**
   * 记录窗口的默认尺寸（用于还原时恢复）
   * Record window default size (for restoration)
   */
  const setDefaultSize = (windowEl: HTMLElement | undefined | null) => {
    if (!windowEl) return
    Object.assign(defaultSize, {
      height: windowEl.offsetHeight,
      width: windowEl.offsetWidth
    })
  }

  /**
   * 记录容器的可用尺寸（用于最大化时填充）
   * Record container available size (for filling when maximizing)
   */
  const setMaximumSize = (containerEl: HTMLElement | Element | undefined | null) => {
    if (!containerEl) return
    Object.assign(maximumSize, {
      height: containerEl.clientHeight,
      width: containerEl.clientWidth
    })
  }

  /**
   * 更新窗口当前位置（拖拽结束后调用）
   * Update window current position (called after drag ends)
   */
  const setCurrentPosition = (windowEl: HTMLElement | undefined | null) => {
    if (!windowEl) return
    const newTop = windowEl.offsetTop + 'px'
    const newLeft = windowEl.offsetLeft + 'px'
    Object.assign(currentPosition, {
      top: newTop,
      left: newLeft
    })
    // 同步更新 windowStyle，确保 Vue 重渲染时不会覆盖拖拽后的位置
    // Sync windowStyle to ensure Vue re-render doesn't overwrite dragged position
    applyWindowStyle(windowStyle, windowEl, {
      top: newTop,
      left: newLeft
    })
  }

  /**
   * Writes one animation frame of a drag. Keeping the reactive style in lockstep
   * means an unrelated prop update during the drag re-renders with the dragged
   * coordinates instead of restoring the pre-drag position.
   */
  const setDraggedPosition = (windowEl: HTMLElement, left: number, top: number): void => {
    applyWindowStyle(windowStyle, windowEl, {
      top: top + 'px',
      left: left + 'px'
    })
  }

  /** Explicit style writer for animations owned by LiteLayer (minimize/restore). */
  const writeWindowStyle = (
    windowEl: HTMLElement | undefined | null,
    patch: WindowStylePatch
  ): void => {
    applyWindowStyle(windowStyle, windowEl, patch)
  }

  /** Clear pending transition timers/listeners when the owning layer unmounts. */
  const dispose = (): void => {
    for (const cleanup of transitionCleanups) cleanup()
    transitionCleanups.clear()
  }

  const createProbe = (
    containerEl: HTMLElement,
    configure: (probe: HTMLDivElement) => void
  ): HTMLDivElement | null => {
    if (typeof document === 'undefined') return null

    const probe = document.createElement('div')
    probe.setAttribute('aria-hidden', 'true')
    probe.style.position = 'absolute'
    probe.style.visibility = 'hidden'
    probe.style.pointerEvents = 'none'
    probe.style.top = '0'
    probe.style.left = '0'
    configure(probe)
    containerEl.appendChild(probe)
    return probe
  }

  /**
   * Measures a CSS width/height pair without touching the real window.
   * A hidden probe inherits the container's containing block, so `%`, `rem`,
   * `vw` and `calc()` values resolve exactly like the window would.
   */
  const measureWindowSize = (
    size: WindowStylePatch,
    containerEl: HTMLElement,
    maxWidth?: string,
    maxHeight?: string
  ): PixelSize => {
    const probe = createProbe(containerEl, (el) => {
      el.style.boxSizing = 'border-box'
      if (size.width) el.style.width = size.width
      if (size.height) el.style.height = size.height
      if (maxWidth && maxWidth !== 'none') el.style.maxWidth = maxWidth
      if (maxHeight && maxHeight !== 'none') el.style.maxHeight = maxHeight
    })
    if (!probe) return { height: 0, width: 0 }

    const measured = { height: probe.offsetHeight, width: probe.offsetWidth }
    probe.remove()
    return measured
  }

  /** Resolves custom CSS top/left values against the container. */
  const measurePosition = (position: Position, containerEl: HTMLElement): NumericPosition => {
    const probe = createProbe(containerEl, (el) => {
      el.style.width = '0'
      el.style.height = '0'
      el.style.top = position.top
      el.style.left = position.left
    })
    if (!probe) return { top: 0, left: 0 }

    const measured = { top: probe.offsetTop, left: probe.offsetLeft }
    probe.remove()
    return measured
  }

  /**
   * Applies a new `size` after the layer has been opened.
   *
   * `defaultSize` is updated from a probe even while maximized/minimized, so a
   * later restore uses the new size. `storeStyle` controls whether the reactive
   * `windowStyle` (also used as the minimize/restore target) is updated.
   */
  const applySize = (
    size: WindowSize | undefined,
    windowEl: HTMLElement | undefined | null,
    containerEl: HTMLElement | undefined | null,
    options: WindowLayoutApplyOptions
  ): void => {
    if (!size || (size.width == null && size.height == null)) return

    const fallbackWidth = defaultSize.width > 0 ? `${defaultSize.width}px` : windowStyle.width
    const fallbackHeight = defaultSize.height > 0 ? `${defaultSize.height}px` : windowStyle.height
    const nextSize: WindowStylePatch = {
      width: size.width ?? fallbackWidth,
      height: size.height ?? fallbackHeight
    }
    if (!nextSize.width && !nextSize.height) return

    if (containerEl) {
      const measured = measureWindowSize(nextSize, containerEl, options.maxWidth, options.maxHeight)
      if (measured.width > 0) defaultSize.width = measured.width
      if (measured.height > 0) defaultSize.height = measured.height
    }

    if (options.storeStyle) applyWindowStyle(windowStyle, null, nextSize)
    if (!options.applyToWindow || !windowEl) return

    applyWindowStyle(windowStyle, windowEl, nextSize)
    if (containerEl) {
      applyWindowStyle(windowStyle, windowEl, clampToContainer(windowEl, containerEl))
      setCurrentPosition(windowEl)
    }
  }

  /** Applies a new `location` after the layer has been opened. */
  const applyPosition = (
    location: Position | PositionPreset | PositionPresetValue | undefined,
    windowEl: HTMLElement | undefined | null,
    containerEl: HTMLElement | undefined | null,
    options: Pick<WindowLayoutApplyOptions, 'applyToWindow' | 'storeStyle'>
  ): void => {
    if (!location || !containerEl) return

    const containerSize = getContainerSize(containerEl)
    const target = isCustomPosition(location)
      ? measurePosition(location, containerEl)
      : (getPresetPosition(location, defaultSize, containerSize) ??
        getPresetPosition(PositionPreset.CENTER_CENTER, defaultSize, containerSize))
    const { top, left } = clampPosition(target, defaultSize, containerSize)

    currentPosition.top = `${top}px`
    currentPosition.left = `${left}px`
    const nextPosition = { top: currentPosition.top, left: currentPosition.left }
    if (options.storeStyle) applyWindowStyle(windowStyle, null, nextPosition)
    if (!options.applyToWindow || !windowEl) return
    applyWindowStyle(windowStyle, windowEl, nextPosition)
  }

  return {
    windowStyle,
    maximize,
    restore,
    setDefaultSize,
    setMaximumSize,
    initPosition,
    setCurrentPosition,
    setDraggedPosition,
    writeWindowStyle,
    runTransition: trackTransition,
    applySize,
    applyPosition,
    dispose
  }
}
