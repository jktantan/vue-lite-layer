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
 * truth for the window rectangle. Layout writes go through
 * `layerSize.writeWindowStyle`; animations only add temporary translate/scale
 * on top (FLIP), so a Vue re-render during an animation patches the same final
 * layout values and never interrupts the compositor transition.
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
      // 恢复：先保存最小化前的布局（origin），把隐藏窗口钉到 dock 矩形，
      // 显示后由 FLIP 从 dock 的视觉位置/尺寸过渡回 origin 并提交为最终布局。
      // Restore: save the pre-minimize layout (origin), pin the hidden window to
      // the dock rect, then once visible FLIP back to origin and commit it as
      // the final layout.
      isMaximized.value = maximizedBeforeMinimize.value
      const windowEl = windowRef.value
      if (!windowEl) {
        isMinimized.value = false
        releaseDock()
        focusWindow()
        return
      }

      const origin: WindowStyle = { ...layerSize.windowStyle }
      layerSize.writeWindowStyle(windowEl, rectToStyle(dockItemRect.value))
      isMinimized.value = false

      nextTick(() => {
        if (isDisposed() || isUnmounted.value) return
        const el = windowRef.value
        if (!el) return
        const finishRestore = (focus: boolean): void => {
          if (isDisposed() || isUnmounted.value) return
          releaseDock()
          if (focus) focusWindow()
        }
        // withTransition measures the visible dock rect, commits `origin` as the
        // final layout synchronously, then transitions only translate/scale.
        layerSize.runTransition(
          el,
          () => {
            layerSize.writeWindowStyle(el, origin)
          },
          () => finishRestore(true),
          // A new maximize/minimize may supersede this flight; the dock must
          // still be released even though the restore never "completed".
          () => finishRestore(false)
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

    // FLIP snapshots the painted window rect, commits the dock rect as the new
    // layout immediately, and animates only translate/scale toward the dock.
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
