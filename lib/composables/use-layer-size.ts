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
 * 窗口在视口中的矩形，用于计算 FLIP 动画的起点与终点。
 * Viewport rectangle used as the from/to pair of a FLIP transition.
 */
export interface LayoutRect {
  top: number
  left: number
  width: number
  height: number
}

export interface InverseLayoutMotion {
  translate: string
  scale: string
}

/**
 * 动画只过渡独立的 `translate` / `scale` 合成属性，不再逐帧过渡
 * `top/left/width/height`（后者每帧触发布局计算）。`transform` 留给
 * enter/leave keyframes，两种变换可以叠加。
 * Only the independent `translate` / `scale` compositor properties are
 * transitioned; `top/left/width/height` stay out of the transition so layout
 * is not recalculated every frame. `transform` remains free for the
 * enter/leave keyframes and both effects compose.
 */
export const transitionDuration = 200
export const transitionValue = `translate ${transitionDuration}ms ease, scale ${transitionDuration}ms ease`

const prefersReducedMotion = (): boolean => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

const measureLayoutRect = (el: HTMLElement): LayoutRect => {
  const rect = el.getBoundingClientRect()
  return { top: rect.top, left: rect.left, width: rect.width, height: rect.height }
}

const isUsableRect = (rect: LayoutRect): boolean =>
  [rect.top, rect.left, rect.width, rect.height].every(Number.isFinite) &&
  rect.width > 0 &&
  rect.height > 0

const isSameLayoutRect = (a: LayoutRect, b: LayoutRect): boolean =>
  Math.abs(a.top - b.top) < 0.01 &&
  Math.abs(a.left - b.left) < 0.01 &&
  Math.abs(a.width - b.width) < 0.01 &&
  Math.abs(a.height - b.height) < 0.01

const formatMotionValue = (value: number): string => {
  const rounded = Number(value.toFixed(4))
  return Object.is(rounded, -0) ? '0' : String(rounded)
}

/**
 * 计算把终态布局“反演”回起点外观所需的 translate/scale。配合
 * `transform-origin: 0 0`，元素先以终态布局渲染再从这个变换过渡到恒等变换。
 * Computes the translate/scale that makes the final layout look like the
 * starting rectangle. With `transform-origin: 0 0`, the element renders once
 * in its final layout, then transitions from this inverse to identity.
 * Returns null for zero-sized/unmeasurable elements (e.g. hidden or in jsdom).
 */
export const getInverseLayoutMotion = (
  from: LayoutRect,
  to: LayoutRect
): InverseLayoutMotion | null => {
  if (!isUsableRect(from) || !isUsableRect(to)) return null
  const dx = from.left - to.left
  const dy = from.top - to.top
  const sx = from.width / to.width
  const sy = from.height / to.height
  if (![dx, dy, sx, sy].every(Number.isFinite)) return null
  return {
    translate: `${formatMotionValue(dx)}px ${formatMotionValue(dy)}px`,
    scale: `${formatMotionValue(sx)} ${formatMotionValue(sy)}`
  }
}

interface ActiveTransition {
  cancel: () => void
}

/**
 * 每个元素同一时刻只保留一个动画；新动画会先取消旧动画（但不调用旧的
 * onComplete），并从旧动画当前的可视矩形起程，避免动画中途跳回布局终点。
 * Only one transition per element is kept; starting a new one cancels the
 * previous one without calling its onComplete, and starts from the element's
 * currently painted rectangle so an interrupted animation does not jump.
 */
const activeTransitions = new WeakMap<HTMLElement, ActiveTransition>()

/**
 * 用 FLIP 执行一次位置/尺寸过渡。callback 同步写入最终布局（响应式样式与
 * DOM 同时更新），随后只对 translate/scale 做 200ms 过渡；结束时（或
 * setTimeout 兜底）恢复所有被临时改写的内联样式。
 *
 * Runs a layout change as a 200ms FLIP transition. The callback commits the
 * final layout synchronously, then only translate/scale are transitioned.
 * When it ends (or the fallback timer fires) every temporary inline style is
 * restored. Returns a cleanup that cancels the transition and invokes
 * `onCancel` instead of `onComplete`.
 */
export const withTransition = (
  el: HTMLElement,
  callback: () => void,
  onComplete?: () => void,
  onCancel?: () => void
): (() => void) => {
  // Respect the OS-level reduced-motion preference: cancel any in-flight
  // motion and apply the final layout immediately.
  if (prefersReducedMotion()) {
    activeTransitions.get(el)?.cancel()
    callback()
    onComplete?.()
    return () => {}
  }

  const fromRect = measureLayoutRect(el)
  activeTransitions.get(el)?.cancel()

  const previousStyle = {
    transition: el.style.transition,
    translate: el.style.translate,
    scale: el.style.scale,
    transformOrigin: el.style.transformOrigin,
    willChange: el.style.willChange
  }
  let settled = false
  let timeout: ReturnType<typeof setTimeout> | null = null
  let active: ActiveTransition | null = null

  const restoreStyle = () => {
    el.style.transition = previousStyle.transition
    el.style.translate = previousStyle.translate
    el.style.scale = previousStyle.scale
    el.style.transformOrigin = previousStyle.transformOrigin
    el.style.willChange = previousStyle.willChange
  }

  const settle = (completed: boolean) => {
    if (settled) return
    settled = true
    restoreStyle()
    el.removeEventListener('transitionend', onTransitionEnd)
    if (timeout !== null) clearTimeout(timeout)
    if (active && activeTransitions.get(el) === active) activeTransitions.delete(el)
    if (completed) onComplete?.()
    else onCancel?.()
  }
  const cancel = () => settle(false)
  const onTransitionEnd = (event: TransitionEvent) => {
    if (event.target === el) settle(true)
  }

  active = { cancel }
  activeTransitions.set(el, active)

  try {
    callback()
    const toRect = measureLayoutRect(el)
    // Only skip the transition for two measurable, identical rectangles.
    // Unmeasurable zero rects (hidden elements, jsdom) still take the normal
    // timer path so cleanup remains predictable.
    if (isUsableRect(fromRect) && isUsableRect(toRect) && isSameLayoutRect(fromRect, toRect)) {
      settle(true)
      return cancel
    }
    const motion = getInverseLayoutMotion(fromRect, toRect)

    // Apply the inverse while transitions are off, force one style flush so
    // the browser records it as the starting value, then transition to
    // identity.
    el.style.transition = 'none'
    if (motion) {
      el.style.transformOrigin = '0 0'
      el.style.willChange = 'translate, scale'
      el.style.translate = motion.translate
      el.style.scale = motion.scale
    }
    void el.offsetWidth
    el.style.transition = transitionValue
    if (motion) {
      el.style.translate = '0px 0px'
      el.style.scale = '1 1'
    }
  } catch (error) {
    // A throwing callback must not leave an orphaned entry or half-applied
    // transition styles behind.
    settle(false)
    throw error
  }

  el.addEventListener('transitionend', onTransitionEnd)
  timeout = setTimeout(() => settle(true), transitionDuration + 50)
  return cancel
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
   * soon as the transition completes or is superseded. Long-lived layers that
   * repeatedly maximize/restore therefore keep a bounded, normally empty
   * cleanup set. `onCancel` runs when another transition replaces this one,
   * letting callers roll back state that only the completed animation should
   * leave behind.
   */
  const trackTransition = (
    windowEl: HTMLElement,
    callback: () => void,
    onComplete?: () => void,
    onCancel?: () => void
  ): (() => void) => {
    let pendingCleanup: (() => void) | null = null
    let completed = false
    const finish = (cancelled: boolean): void => {
      if (completed) return
      completed = true
      if (pendingCleanup) {
        transitionCleanups.delete(pendingCleanup)
        pendingCleanup = null
      }
      if (cancelled) onCancel?.()
      else onComplete?.()
    }
    const cleanup = withTransition(
      windowEl,
      callback,
      () => finish(false),
      () => finish(true)
    )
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
   * 在动画开始前就用已存储的 currentPosition / defaultSize 计算好合法坐标：
   * FLIP 会把最终布局同步写入 DOM，clampToContainer 若在动画期间读取窗口矩形，
   * 量到的是带缩放/位移的视觉矩形而不是布局坐标。
   * Pre-calculate valid coordinates from the stored currentPosition / defaultSize
   * before animating. FLIP commits the final layout up front, and measuring the
   * window while it is still transformed would return the painted rectangle
   * rather than the layout coordinates.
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
