<template>
  <Teleport :to="teleport">
    <div
      ref="layerRef"
      class="lite-layer"
      :data-layer-id="id"
      :data-lite-layer-theme="themeMode"
      :data-lite-layer-size="themeSize"
      :style="{
        position: isTeleportToBody ? 'fixed' : 'absolute',
        'z-index': isMinimized ? MINIMIZED_DOCK_Z_INDEX : currentZIndex,
        pointerEvents: shade && !isMinimized ? 'auto' : 'none',
        ...layerStyle,
        ...themeStyle
      }"
    >
      <div
        v-if="shade && !isMinimized"
        class="lite-layer__shade"
        role="button"
        :aria-label="t('VueLiteLayer.close')"
        tabindex="-1"
        @click="handleShadeClick"
      />
      <div
        v-if="visible"
        ref="windowRef"
        class="lite-layer__window"
        role="dialog"
        :aria-modal="shade ? 'true' : 'false'"
        :aria-labelledby="titleId"
        tabindex="-1"
        :class="{
          'lite-layer__window--initial': initialHide,
          'lite-layer__window--enter': enterAnim,
          'lite-layer__window--leave': leaveAnim,
          'lite-layer__window--minimized': isMinimized
        }"
        :style="{
          maxWidth: maxWidth,
          maxHeight: maxHeight,
          pointerEvents: 'auto',
          ...layerSize.windowStyle
        }"
        @mousedown="handleWindowMouseDown"
        @keydown="handleKeydown"
        @animationend="handleAnimationEnd"
      >
        <layer-header
          ref="headerRef"
          :title-id="titleId"
          :max="max"
          :min="min"
          :is-maximized="isMaximized"
          :is-minimized="isMinimized"
          :close="close"
          :title="title"
        />
        <layer-container
          :content="content"
          :text-content="textContent"
          :content-type="contentType"
          :props="props.props"
          :async-content="asyncContent"
        />
        <layer-footer v-if="footer && typeof footer === 'boolean'" />
        <component :is="footer" v-else-if="!!footer" />
        <layer-loading />
      </div>
      <div
        v-if="visible && isMinimized"
        ref="dockRef"
        class="lite-layer__window-header lite-layer__dock-item"
        :class="{
          'is-minimize-enter': isMinimizing
        }"
        :style="{
          position: isTeleportToBody ? 'fixed' : 'absolute',
          left: dockPosition.left || `${dockLayout.left}px`,
          top: dockPosition.top,
          bottom: dockPosition.left ? 'auto' : `${dockLayout.bottom}px`
        }"
        @mousedown="handleDockMouseDown"
      >
        <div class="lite-layer__window-header-title" :title="title">
          {{ title || t('VueLiteLayer.restore') }}
        </div>
        <div class="lite-layer__window-header-operator" @mousedown.stop>
          <button
            type="button"
            class="lite-layer__mask-button lite-layer__icon-restore"
            :title="t('VueLiteLayer.restore')"
            :aria-label="t('VueLiteLayer.restore')"
            @click="handleRestore"
          />
          <button
            v-if="close"
            type="button"
            class="lite-layer__mask-button lite-layer__icon-close"
            :title="t('VueLiteLayer.close')"
            :aria-label="t('VueLiteLayer.close')"
            @click="handleLegacyClose"
          />
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script lang="ts" setup>
import {
  reactive,
  ref,
  onMounted,
  onUnmounted,
  onBeforeUnmount,
  nextTick,
  watch,
  type ComponentPublicInstance
} from 'vue'
import { nanoid } from 'nanoid'
import useDraggable from './composables/use-draggable'

import LayerHeader from '@lib/components/LayerHeader.vue'
import LayerContainer from '@lib/components/LayerContainer.vue'
import LayerFooter from '@lib/components/LayerFooter.vue'
import './assets/style/index.scss'
import {
  type LayerArea,
  type LayerConfig,
  type Position,
  type PositionPresetValue,
  type WindowSize,
  PositionPreset
} from './types/layer'
import useLayerSize from './composables/use-layer-size'
import useLayerTheme from './composables/use-layer-theme'
import { useLayerDock } from './composables/use-layer-dock'
import { useLayerMinimizeRestore } from './composables/use-layer-minimize-restore'
import { useLayerClose } from './composables/use-layer-close'
import { useLayerFocus } from './composables/use-layer-focus'
import layerManager from './core/layer-manager'
import { lockBodyScroll, unlockBodyScroll } from './core/scroll-lock'

import { useLayerEmitter } from './core/layer-emitter'
import { useI18n } from 'vue-i18n-lite'
import type { LayerCommandPayload } from './core/layer-events'
import LayerLoading from './components/LayerLoading.vue'
import defaultConfig from './types/defaults'

type InternalLayerConfig = LayerConfig & { teleportKey?: string }

const props = withDefaults(defineProps<InternalLayerConfig>(), {
  // Keep one source of truth for global defaults. Object-valued props still
  // need factories so every layer gets its own mutable copy.
  ...defaultConfig,
  title: '',
  size: () => ({ ...(defaultConfig.size ?? {}) }),
  i18n: () => ({
    locale: defaultConfig.i18n?.locale ?? 'zh-CN',
    messages: {}
  }),
  props: null,
  onCancel: null,
  onOk: null,
  onCommand: null,
  beforeClose: null,
  onOpen: null,
  onOpened: null,
  onClose: null,
  onClosed: null
})

// ──── 主题 / Theme ────
// `auto` 会跟随 prefers-color-scheme 与宿主 html.dark；颜色/变量以内联
// 自定义属性写到根节点，只影响当前弹层。
// `auto` follows prefers-color-scheme and the host's html.dark; colors/vars
// are inlined on the root element and only affect this layer.
const { themeMode, themeSize, themeStyle } = useLayerTheme(() => props.theme)

// ──── 模板引用 / Template Refs ────
const { bindDrag, unbindDrag } = useDraggable()
// Plain refs keep the library compatible with Vue 3.3/3.4, where
// `useTemplateRef` (Vue 3.5+) is not available. The template still binds by
// name (`ref="windowRef"`), which is the pre-3.5 contract.
const windowRef = ref<HTMLElement | null>(null)
const headerRef = ref<ComponentPublicInstance<{ el: HTMLElement }> | null>(null)
const layerRef = ref<HTMLElement | null>(null)

// ──── 状态 / State ────
const initialHide = ref(true) // 初始隐藏，等定位完成后移除 / Initially hidden, removed after positioning completes
const enterAnim = ref(false)
/**
 * 组件是否已经进入卸载流程。过渡的兜底定时器可能在卸载之后才触发，
 * 必须用它阻止已卸载的实例再写回 layerManager。
 * Whether the component has entered teardown; transitions that settle after
 * unmount must not write a removed instance back into layerManager.
 */
let disposed = false
const MINIMIZED_DOCK_Z_INDEX = 2_147_483_647
const titleId = `lite-layer-title-${props.id ?? nanoid()}`
const ENTER_ANIMATION_FALLBACK_MS = 220
let enterFallbackTimer: ReturnType<typeof setTimeout> | null = null
let hasOpened = false
let hasScrollLock = false

// ──── z-index 管理 / Z-index Management ────
const isTeleportToBody =
  props.teleport === 'body' || (typeof document !== 'undefined' && props.teleport === document.body)
const teleportGroup =
  props.teleportKey ?? (typeof props.teleport === 'string' ? props.teleport : 'body')
const currentZIndex = ref(layerManager.allocateZIndex(props.id!, teleportGroup))

// ──── 弹层尺寸与定位 / Layer Size and Positioning ────
const layerStyle = reactive<LayerArea>({
  top: '0px',
  left: '0px',
  // 100% 而非 100vw/100vh：固定定位下百分比相对初始包含块，
  // 会排除滚动条，而 100vw/100vh 包含滚动条，出现滚动条时会让容器
  // 比可视区更宽，窗口限位也随之失效。
  // 100% instead of 100vw/100vh: for a fixed element the percentage resolves
  // against the initial containing block, which excludes scrollbars, whereas
  // 100vw/100vh include them and would make the container wider than the
  // visible area, breaking window clamping when a scrollbar is present.
  width: '100%',
  height: '100%'
})
const emitter = useLayerEmitter()
const i18n = useI18n()
const t = i18n?.t ?? ((key: string) => key)
const layerSize = useLayerSize(props.size)
let resizeObserver: ResizeObserver | null = null
const closeState = useLayerClose(props, emitter, () => {
  enterAnim.value = false
})
const { visible, leaveAnim, isUnmounted, requestClose, finalizeClose } = closeState
const { capturePreviousFocus, focusWindow, handleKeydown, restorePreviousFocus } = useLayerFocus({
  getWindow: () => windowRef.value,
  getLayerRoot: () => layerRef.value,
  shouldCloseOnEsc: () => props.closeOnEsc,
  shouldTrapFocus: () => props.trapFocus,
  shouldRestoreFocus: () => props.restoreFocus,
  requestClose
})


// ──── 窗口布局控制器 / Window Layout Controllers ────
const {
  dockRef,
  dockPosition,
  dockLayout,
  dockItemRect,
  readDockGeometry,
  syncDockBounds,
  handleDockMouseDown,
  disposeDock
} = useLayerDock({
  id: props.id!,
  teleportGroup,
  isTeleportToBody,
  layerRef,
  themeSize,
  themeStyle
})

const {
  isMaximized,
  isMinimized,
  maximizedBeforeMinimize,
  isMinimizing,
  handleRestore,
  handleMaximize,
  handleMinimize
} = useLayerMinimizeRestore({
  id: props.id!,
  teleportGroup,
  windowRef,
  layerRef,
  layerSize,
  dockItemRect,
  isUnmounted,
  leaveAnim,
  isDisposed: () => disposed,
  canMinimize: () => props.min,
  canMaximize: () => props.max,
  readDockGeometry,
  syncScrollLock: () => syncScrollLock(),
  bringToTop: () => handleBringToTop(),
  focusWindow
})

// ──── 事件处理 / Event Handlers ────

const finalizeOpen = (): void => {
  if (hasOpened || isUnmounted.value || leaveAnim.value) return
  hasOpened = true
  if (enterFallbackTimer) {
    clearTimeout(enterFallbackTimer)
    enterFallbackTimer = null
  }
  enterAnim.value = false
  props.onOpened?.()
}

// Keep the internal `close` emitter event working for integrations built
// against earlier versions, while routing it through the new close guard.
const handleLegacyClose = (): void => {
  void requestClose({ reason: 'programmatic' })
}

const handleAnimationEnd = (e: AnimationEvent) => {
  // 只处理窗口自身的动画事件，忽略子元素冒泡 / Only handle animation events from window itself, ignore bubbling from children
  if (e.target !== windowRef.value) return

  if (leaveAnim.value) {
    finalizeClose()
  } else if (enterAnim.value) {
    finalizeOpen()
  }
}

const handleShadeClick = () => {
  if (props.shadeClose && props.shade) {
    void requestClose({ reason: 'shade' })
  }
}

const handleBringToTop = () => {
  currentZIndex.value = layerManager.bringToTop(props.id!, teleportGroup)
}

const handleWindowMouseDown = () => {
  handleBringToTop()
}

// ──── 回调事件 / Callback Events ────

const handleAfterOk = (message?: unknown): void => {
  props.onOk?.(message)
}

const handleAfterCancel = (message?: unknown): void => {
  props.onCancel?.(message)
}

const handleAfterCommand = (eventMessage: LayerCommandPayload): void => {
  props.onCommand?.(eventMessage.command, eventMessage.message)
}

const syncScrollLock = (): void => {
  // 遮罩弹层本身就锁滚动；最大化弹层同样占满可视区，也必须锁滚动，
  // 否则根滚动条会留在最大化窗口旁边（即“最大化没有隐藏滚动条”）。
  // A shaded layer already locks scrolling; a maximized layer fills the
  // visible area too, so it must lock as well — otherwise the root scrollbar
  // stays visible beside the maximized window.
  const shouldLock = isTeleportToBody && (props.shade || isMaximized.value) && !isMinimized.value
  if (shouldLock && !hasScrollLock) {
    lockBodyScroll()
    hasScrollLock = true
  } else if (!shouldLock && hasScrollLock) {
    unlockBodyScroll()
    hasScrollLock = false
  }
}

const handleOk = (): void => {
  if (props.closeOnOk) {
    void requestClose({ reason: 'ok' })
  }
}

const handleContainerResize = (entries: ResizeObserverEntry[]) => {
  syncDockBounds()
  if (windowRef.value && entries[0]) {
    layerSize.setMaximumSize(entries[0].target as HTMLElement)
    if (isMaximized.value) {
      // 最大化状态下仅更新最大尺寸并重新铺满，不要覆盖 defaultSize
      // When maximized, only update maximum size and re-fill, DO NOT overwrite defaultSize
      layerSize.maximize(windowRef.value, undefined, { animated: false })
    }
    // 非最大化时仅更新 maximumSize，不调用 initPosition，否则会覆盖用户拖拽后的位置
    // （ResizeObserver 可能在点击/聚焦等操作时意外触发，导致窗口被重置到中心）
    // When not maximized, only update maximumSize; do NOT call initPosition to avoid
    // overwriting user-dragged position (ResizeObserver may fire spuriously on click/focus)
  }
}

// ──── 生命周期 / Lifecycle ────

onMounted(() => {
  capturePreviousFocus()
  props.onOpen?.()
  // ResizeObserver ships natively in current evergreen browsers. Keeping the
  // polyfill as a static import added ~5KB gzip to every consumer; hosts that
  // still target older engines can install a polyfill before the plugin.
  const ResizeObserverCtor = typeof ResizeObserver === 'undefined' ? null : ResizeObserver
  if (ResizeObserverCtor) {
    resizeObserver = new ResizeObserverCtor(handleContainerResize)
  }
  syncScrollLock()

  if (!isTeleportToBody) {
    const parent = layerRef.value?.parentElement
    const parentPosition = parent ? window.getComputedStyle(parent).position : 'static'
    const isPositionedParent = ['relative', 'absolute', 'fixed', 'sticky'].includes(parentPosition)

    if (parent && isPositionedParent) {
      Object.assign(layerStyle, { width: '100%', height: '100%' })
    } else if (parent) {
      Object.assign(layerStyle, {
        top: parent.offsetTop + 'px',
        left: parent.offsetLeft + 'px',
        width: '100%',
        height: '100%'
      })
    }
    if (resizeObserver && layerRef.value?.parentNode) {
      resizeObserver.observe(layerRef.value.parentNode as Element)
    }
  } else if (resizeObserver && layerRef.value) {
    resizeObserver.observe(layerRef.value)
  }

  nextTick(() => {
    layerSize.setDefaultSize(windowRef.value)
    layerSize.setMaximumSize(layerRef.value)
    readDockGeometry()
    syncDockBounds()
    layerSize.initPosition(props.location, layerRef.value, windowRef.value)
    bindDrag(headerRef.value?.el, windowRef.value, layerRef.value, layerSize)
    focusWindow()
    // 定位完成后：移除初始隐藏 → 触发入场动画 / After positioning: remove initial hide → trigger enter animation
    requestAnimationFrame(() => {
      initialHide.value = false
      enterAnim.value = true
      enterFallbackTimer = setTimeout(finalizeOpen, ENTER_ANIMATION_FALLBACK_MS)
    })
  })

  emitter.on('maximum', handleMaximize)
  emitter.on('minimize', handleMinimize)
  emitter.on('restore', handleRestore)
  emitter.on('requestClose', requestClose)
  emitter.on('close', handleLegacyClose)
  emitter.on('top', handleBringToTop)
  emitter.on('afterOk', handleAfterOk)
  emitter.on('afterCancel', handleAfterCancel)
  emitter.on('afterCommand', handleAfterCommand)
  emitter.on('ok', handleOk)
})

watch([() => props.shade, isMinimized, isMaximized], syncScrollLock)


const isSameSize = (a?: WindowSize, b?: WindowSize): boolean =>
  a?.width === b?.width && a?.height === b?.height

const isSameLocation = (
  a?: Position | PositionPreset | PositionPresetValue,
  b?: Position | PositionPreset | PositionPresetValue
): boolean => {
  if (a === b) return true
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    return a.top === b.top && a.left === b.left
  }
  return false
}

/**
 * Re-applies `size` / `location` when `instance.update()` changes them.
 *
 * The layer only writes the live window while it is in its normal state. When
 * maximized, only the stored default size/position are updated so the next
 * restore uses the new values; when minimized, the stored restore target is
 * updated (unless the layer was maximized before minimizing, in which case the
 * maximized `windowStyle` must be preserved).
 */
watch(
  [() => props.size, () => props.location],
  ([nextSize, nextLocation], [prevSize, prevLocation]) => {
    if (disposed || isUnmounted.value) return

    const maximized = isMaximized.value
    const minimized = isMinimized.value
    const storeStyle = !maximized && !(minimized && maximizedBeforeMinimize.value)
    const applyToWindow = !maximized && !minimized

    if (!isSameSize(nextSize, prevSize)) {
      layerSize.applySize(nextSize, windowRef.value, layerRef.value, {
        applyToWindow,
        storeStyle,
        maxWidth: props.maxWidth,
        maxHeight: props.maxHeight
      })
    }
    if (!isSameLocation(nextLocation, prevLocation)) {
      layerSize.applyPosition(nextLocation, windowRef.value, layerRef.value, {
        applyToWindow,
        storeStyle
      })
    }
  },
  { deep: true }
)

// Focus can only be restored while the focused element is still in the DOM.
// `onUnmounted` runs after Vue has removed the subtree, at which point the
// browser has already moved focus to <body>, so the containment check in
// `restorePreviousFocus` would always fail. Restore in `onBeforeUnmount`.
onBeforeUnmount(restorePreviousFocus)

onUnmounted(() => {
  disposed = true
  if (enterFallbackTimer) {
    clearTimeout(enterFallbackTimer)
    enterFallbackTimer = null
  }
  closeState.dispose()
  resizeObserver?.disconnect()
  resizeObserver = null
  layerSize.dispose()
  disposeDock()
  unbindDrag()
  if (hasScrollLock) {
    unlockBodyScroll()
    hasScrollLock = false
  }

  emitter.off('maximum', handleMaximize)
  emitter.off('minimize', handleMinimize)
  emitter.off('restore', handleRestore)
  emitter.off('requestClose', requestClose)
  emitter.off('close', handleLegacyClose)
  emitter.off('top', handleBringToTop)
  emitter.off('afterOk', handleAfterOk)
  emitter.off('afterCancel', handleAfterCancel)
  emitter.off('afterCommand', handleAfterCommand)
  emitter.off('ok', handleOk)
})

defineExpose({
  id: props.id,
  close: () => void requestClose({ reason: 'programmatic' }),
  bringToTop: handleBringToTop,
  maximize: handleMaximize,
  minimize: handleMinimize,
  restore: handleRestore
})
</script>