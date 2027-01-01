import { computed, nextTick, reactive, ref, watch, type CSSProperties, type Ref } from 'vue'
import dockMetrics from '@lib/assets/style/metrics.module.scss'
import layerManager from '@lib/core/layer-manager'
import type { LayerComponentSize } from '@lib/types/theme'

interface UseLayerDockOptions {
  id: string
  teleportGroup: string
  isTeleportToBody: boolean
  layerRef: Ref<HTMLElement | null>
  themeSize: Readonly<Ref<LayerComponentSize>>
  themeStyle: Readonly<Ref<CSSProperties>>
}

const parseMetric = (raw: unknown, fallback: number): number => {
  // SCSS `:export` values usually come back as "220px" or numeric strings, but
  // some build pipelines strip the unit or return raw numbers. Match the first
  // numeric token so we accept all of these forms without producing NaN.
  const match = String(raw ?? '').match(/-?\d+(?:\.\d+)?/)
  const value = match ? Number.parseFloat(match[0]) : Number.NaN
  return Number.isFinite(value) ? value : fallback
}

// 停靠栏几何尺寸的唯一来源是 SCSS（metrics.module.scss 的 :export）。
const DOCK_ITEM_WIDTH = parseMetric(dockMetrics.dockItemWidth, 220)
const DOCK_ITEM_HEIGHT = parseMetric(dockMetrics.dockItemHeight, 40)
const DOCK_ITEM_GAP = parseMetric(dockMetrics.dockItemGap, 12)
const DOCK_INSET = parseMetric(dockMetrics.dockInset, 12)

/**
 * Dock geometry, wrapping layout, dragged position and the minimize/restore
 * target rect for one layer. Kept outside LiteLayer.vue so the render
 * component only consumes plain reactive refs/computeds.
 */
export const useLayerDock = ({
  id,
  teleportGroup,
  isTeleportToBody,
  layerRef,
  themeSize,
  themeStyle
}: UseLayerDockOptions) => {
  const dockRef = ref<HTMLElement | null>(null)
  const dockPosition = reactive({ left: '', top: '' })
  let stopDockDrag: (() => void) | null = null

  /**
   * 运行时停靠几何：优先读取主题/宿主 CSS 里的 `--lite-layer-dock-item-*`，
   * 读取失败（jsdom、SSR、样式尚未注入）时回退到 SCSS 导出的默认值。
   * Runtime dock geometry: prefer the themed `--lite-layer-dock-item-*` values,
   * and fall back to the SCSS-exported defaults when they can't be read.
   */
  const dockGeometry = reactive({
    width: DOCK_ITEM_WIDTH,
    height: DOCK_ITEM_HEIGHT,
    gap: DOCK_ITEM_GAP,
    inset: DOCK_INSET
  })

  const readDockGeometry = (): void => {
    if (!layerRef.value || typeof window === 'undefined') return

    const styles = window.getComputedStyle(layerRef.value)
    dockGeometry.width = parseMetric(
      styles.getPropertyValue('--lite-layer-dock-item-width'),
      DOCK_ITEM_WIDTH
    )
    dockGeometry.height = parseMetric(
      styles.getPropertyValue('--lite-layer-dock-item-height'),
      DOCK_ITEM_HEIGHT
    )
    dockGeometry.gap = parseMetric(
      styles.getPropertyValue('--lite-layer-dock-item-gap'),
      DOCK_ITEM_GAP
    )
    dockGeometry.inset = parseMetric(
      styles.getPropertyValue('--lite-layer-dock-inset'),
      DOCK_INSET
    )
  }

  const minimizedIndex = computed(() => layerManager.getMinimizedIndex(id, teleportGroup))

  /** 停靠栏可用区域的响应式尺寸（已排除滚动条）/ Reactive dock area size (scrollbars excluded). */
  const dockBounds = reactive({ width: 0, height: 0 })

  /** Re-measure the dock area (viewport or teleport container). */
  const syncDockBounds = (): void => {
    const nextWidth = isTeleportToBody
      ? document.documentElement.clientWidth
      : (layerRef.value?.clientWidth ?? 0)
    const nextHeight = isTeleportToBody
      ? document.documentElement.clientHeight
      : (layerRef.value?.clientHeight ?? 0)

    // Avoid invalidating dockLayout on every ResizeObserver tick when the
    // measured size did not actually change.
    if (nextWidth !== dockBounds.width) dockBounds.width = nextWidth
    if (nextHeight !== dockBounds.height) dockBounds.height = nextHeight
  }

  /**
   * 停靠项在可视范围内的排布：一行放不下时换行并向上堆叠，使停靠项不会
   * 沿水平方向跑出可视区。可用宽度为 0 时退化为单列。
   * Wraps to a new upward-stacked row when a row is full so dock items never
   * overflow horizontally. Falls back to a single column while unmeasured.
   */
  const dockLayout = computed(() => {
    const index = Math.max(0, minimizedIndex.value)
    const stepX = dockGeometry.width + dockGeometry.gap
    const stepY = dockGeometry.height + dockGeometry.gap
    const usableWidth = Math.max(0, dockBounds.width) - dockGeometry.inset + dockGeometry.gap
    const perRowRaw =
      Number.isFinite(usableWidth) && stepX > 0 ? Math.floor(usableWidth / stepX) : 1
    const perRow = Math.max(1, perRowRaw)
    const row = Math.floor(index / perRow)
    const col = index % perRow
    return { left: dockGeometry.inset + col * stepX, bottom: dockGeometry.inset + row * stepY }
  })

  /**
   * 停靠项当前在视口里的实际位置（视口坐标）：用户拖动过则用拖到的位置，
   * 否则由 dock 几何推算。最小化/恢复动画都以它为起止点。
   * Resolved on-screen rect of the dock item (dragged position wins over
   * computed layout); minimize/restore animations anchor to this rect.
   */
  const dockItemRect = computed(() => {
    const dockW = dockGeometry.width
    const dockH = dockGeometry.height
    const geometryTop = Math.max(0, dockBounds.height - dockLayout.value.bottom - dockH)
    const draggedLeft = Number.parseFloat(dockPosition.left)
    const draggedTop = Number.parseFloat(dockPosition.top)
    const left = Number.isFinite(draggedLeft) ? draggedLeft : dockLayout.value.left
    const top = Number.isFinite(draggedTop) ? draggedTop : geometryTop
    return { left, top, width: dockW, height: dockH }
  })

  /** Drag the minimized title bar without changing the restored window position. */
  const handleDockMouseDown = (event: MouseEvent): void => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button')) return
    const dockEl = dockRef.value
    if (!dockEl) return

    stopDockDrag?.()
    const dockRect = dockEl.getBoundingClientRect()
    // clientWidth/clientHeight exclude scrollbars, so the dock item cannot be
    // dragged underneath a scrollbar.
    let containerRect: { left: number; top: number; width: number; height: number } | null = null
    if (isTeleportToBody) {
      containerRect = {
        left: 0,
        top: 0,
        width: document.documentElement.clientWidth,
        height: document.documentElement.clientHeight
      }
    } else if (layerRef.value) {
      const layerRect = layerRef.value.getBoundingClientRect()
      containerRect = {
        left: layerRect.left,
        top: layerRect.top,
        width: layerRef.value.clientWidth,
        height: layerRef.value.clientHeight
      }
    }
    if (!containerRect) return
    const offsetX = event.clientX - dockRect.left
    const offsetY = event.clientY - dockRect.top

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const maxLeft = Math.max(0, containerRect.width - dockRect.width)
      const maxTop = Math.max(0, containerRect.height - dockRect.height)
      dockPosition.left = `${Math.min(Math.max(0, moveEvent.clientX - containerRect.left - offsetX), maxLeft)}px`
      dockPosition.top = `${Math.min(Math.max(0, moveEvent.clientY - containerRect.top - offsetY), maxTop)}px`
    }
    const handleMouseUp = () => stopDockDrag?.()
    stopDockDrag = () => {
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
      stopDockDrag = null
    }
    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)
  }

  // 主题尺寸/变量变化后重新读取停靠几何，保证 dock 布局与 CSS 同步。
  watch([themeSize, themeStyle], () => nextTick(readDockGeometry), { deep: true })

  const disposeDock = (): void => {
    stopDockDrag?.()
    stopDockDrag = null
  }

  return {
    dockRef,
    dockPosition,
    dockLayout,
    dockItemRect,
    readDockGeometry,
    syncDockBounds,
    handleDockMouseDown,
    disposeDock
  }
}
