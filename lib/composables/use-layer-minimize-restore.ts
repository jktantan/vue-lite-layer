import { nextTick, ref, type Ref } from 'vue'
import type useLayerSize from '@lib/composables/use-layer-size'
import type { WindowStyle } from '@lib/composables/use-layer-size'
import layerManager from '@lib/core/layer-manager'

interface DockRect {
  left: number
  top: number
  width: number
  height: number
}

interface UseLayerMinimizeRestoreOptions {
  id: string
  teleportGroup: string
  windowRef: Ref<HTMLElement | null>
  layerRef: Ref<HTMLElement | null>
  layerSize: ReturnType<typeof useLayerSize>
  dockItemRect: Readonly<Ref<DockRect>>
  isUnmounted: Readonly<Ref<boolean>>
  leaveAnim: Readonly<Ref<boolean>>
  isDisposed: () => boolean
  canMinimize: () => boolean | undefined
  canMaximize: () => boolean | undefined
  readDockGeometry: () => void
  syncScrollLock: () => void
  bringToTop: () => void
  focusWindow: () => void
}

const rectToStyle = (rect: DockRect): WindowStyle => ({
  top: `${rect.top}px`,
  left: `${rect.left}px`,
  width: `${rect.width}px`,
  height: `${rect.height}px`
})

/**
 * Window state machine for maximize, minimize-to-dock and restore.
 *
 * The reactive `windowStyle` owned by useLayerSize is the single source of
 * truth for the animated rectangle. Every frame writes through
 * `layerSize.writeWindowStyle`, so a Vue re-render during an animation patches
 * the same values instead of clobbering the transition target.
 */
export const useLayerMinimizeRestore = ({
  id,
  teleportGroup,
  windowRef,
  layerRef,
  layerSize,
  dockItemRect,
  isUnmounted,
  leaveAnim,
  isDisposed,
  canMinimize,
  canMaximize,
  readDockGeometry,
  syncScrollLock,
  bringToTop,
  focusWindow
}: UseLayerMinimizeRestoreOptions) => {
  const isMaximized = ref(false)
  const isMinimized = ref(false)
  const maximizedBeforeMinimize = ref(false)
  /**
   * 最小化过渡态：用于给 dock 项打 enter 动画类。最小化进行时 `isMinimizing=true`，
   * `isMinimized` 仍是 false（动画结束后才翻）。
   * Minimize transition flag: drives the dock item's enter animation class.
   */
  const isMinimizing = ref(false)

  const releaseDock = (): void => {
    layerManager.restoreMinimized(id, teleportGroup)
    syncScrollLock()
    bringToTop()
  }

  const handleRestore = (): void => {
    if (isDisposed() || isUnmounted.value || isMinimizing.value) return

    if (isMinimized.value) {
      // 恢复路径与 handleMinimize 对称：窗口先从隐藏态钉到 dock 矩形，显示后
      // 再由 runTransition 飞回最小化前记录的原位/原尺寸。
      // Restore mirrors minimize: pin the hidden window to the dock rect, show
      // it, then fly back to the pre-minimize rect (kept in windowStyle while
      // the window was minimized).
      isMaximized.value = maximizedBeforeMinimize.value
      const windowEl = windowRef.value
      if (!windowEl) {
        isMinimized.value = false
        releaseDock()
        focusWindow()
        return
      }

      const origin: WindowStyle = { ...layerSize.windowStyle }
      // 同步写回响应式模型与 DOM：此刻元素仍隐藏，但下一帧显示时已在 dock
      // 位置，且之后任何重渲染也只会写同一个起点矩形。
      // Write to both the reactive model and DOM while hidden so showing the
      // window starts at the dock rect and re-renders keep that start rect.
      layerSize.writeWindowStyle(windowEl, rectToStyle(dockItemRect.value))
      isMinimized.value = false

      nextTick(() => {
        if (isDisposed() || isUnmounted.value) return
        const el = windowRef.value
        if (!el) return
        // 强制一次 reflow，让渲染层写好的起点矩形成为“当前样式”，否则
        // display:none → 显示与改目标可能落在同一帧，浏览器会跳过补间。
        // Force one reflow so the dock start rect is the current style before
        // the browser sees the target rect; otherwise the transition is skipped.
        void el.offsetWidth
        layerSize.runTransition(
          el,
          () => {
            layerSize.writeWindowStyle(el, origin)
          },
          () => {
            if (isDisposed() || isUnmounted.value) return
            releaseDock()
            focusWindow()
          }
        )
      })
      return
    }

    isMaximized.value = false
    // 还原会解除最大化时取得的滚动锁，可视区随之变化
    // Restoring releases the scroll lock taken while maximized.
    syncScrollLock()
    layerSize.restore(windowRef.value, layerRef.value)
  }

  const handleMaximize = (): void => {
    if (isDisposed() || isUnmounted.value || isMinimizing.value || !canMaximize()) return
    if (isMinimized.value) {
      isMinimized.value = false
      layerManager.restoreMinimized(id, teleportGroup)
      syncScrollLock()
      bringToTop()
    }
    isMaximized.value = true
    // 最大化会锁滚动并隐藏根滚动条，可视区因此变宽，可用尺寸需要重算。
    // Maximizing hides the root scrollbar; re-measure the widened viewport.
    syncScrollLock()
    layerSize.setMaximumSize(layerRef.value)
    layerSize.maximize(windowRef.value)
  }

  const handleMinimize = (): void => {
    if (
      isDisposed() ||
      isUnmounted.value ||
      leaveAnim.value ||
      !canMinimize() ||
      isMinimized.value ||
      isMinimizing.value
    ) {
      return
    }
    const windowEl = windowRef.value
    if (!windowEl) return
    readDockGeometry()
    maximizedBeforeMinimize.value = isMaximized.value
    isMinimizing.value = true

    // windowStyle 在最小化期间保存“恢复目标”（最小化前的矩形），因此先快照。
    // windowStyle keeps the restore target while minimized, so snapshot it first.
    const origin: WindowStyle = { ...layerSize.windowStyle }
    const dockStyle = rectToStyle(dockItemRect.value)
    // Capture the live rect before any reactive write can schedule a re-render.
    const liveRect = windowEl.getBoundingClientRect()
    const liveStyle: WindowStyle = {
      top: `${liveRect.top}px`,
      left: `${liveRect.left}px`,
      width: `${liveRect.width}px`,
      height: `${liveRect.height}px`
    }

    const finishMinimize = (): void => {
      if (isDisposed() || isUnmounted.value || isMinimized.value) return
      isMinimizing.value = false
      isMaximized.value = false
      isMinimized.value = true
      // The window is hidden now; put the restore target back so the dock sits
      // alone on screen and the next restore starts from the saved rect.
      layerSize.writeWindowStyle(windowRef.value, origin)
      layerManager.minimize(id, teleportGroup)
      syncScrollLock()
    }

    // Write current rect first (freeze), then transition to the dock rect.
    layerSize.writeWindowStyle(windowEl, liveStyle)
    layerSize.runTransition(
      windowEl,
      () => {
        layerSize.writeWindowStyle(windowEl, dockStyle)
      },
      finishMinimize
    )
  }

  return {
    isMaximized,
    isMinimized,
    maximizedBeforeMinimize,
    isMinimizing,
    handleRestore,
    handleMaximize,
    handleMinimize
  }
}
