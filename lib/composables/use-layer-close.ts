import { ref, type Ref } from 'vue'
import type { LayerEmitter } from '@lib/core/layer-emitter'
import type { LayerCloseContext, LayerConfig } from '@lib/types/layer'

const LEAVE_ANIMATION_FALLBACK_MS = 220

type CloseLifecycleOptions = Pick<LayerConfig, 'beforeClose' | 'onClose' | 'onClosed'>

export interface LayerCloseController {
  visible: Ref<boolean>
  leaveAnim: Ref<boolean>
  isUnmounted: Ref<boolean>
  requestClose: (context: LayerCloseContext) => Promise<void>
  finalizeClose: () => void
  dispose: () => void
}

/**
 * Owns the close state machine for a layer instance.
 *
 * Keeping this out of the render component makes all close entry points
 * (header, shade, Escape, footer and service calls) follow exactly the same
 * guard, animation fallback and cleanup sequence.
 *
 * Close intents that arrive while a guard is pending are coalesced onto the
 * latest intent: if the active guard is rejected, the newest queued context is
 * evaluated next. Every queued caller settles only after that hand-off has
 * been processed, so a returned Promise keeps reflecting real close progress.
 */
export const useLayerClose = (
  options: CloseLifecycleOptions,
  emitter: LayerEmitter,
  onLeaveStart: () => void
): LayerCloseController => {
  const visible = ref(true)
  const leaveAnim = ref(false)
  const isUnmounted = ref(false)
  let closePending = false
  let pendingContext: LayerCloseContext | null = null
  let pendingResolvers: Array<() => void> = []
  let closeContext: LayerCloseContext = { reason: 'programmatic' }
  let closeFallbackTimer: ReturnType<typeof setTimeout> | null = null

  const clearFallbackTimer = (): void => {
    if (closeFallbackTimer) {
      clearTimeout(closeFallbackTimer)
      closeFallbackTimer = null
    }
  }

  const finalizeClose = (): void => {
    if (isUnmounted.value) return
    isUnmounted.value = true
    clearFallbackTimer()
    visible.value = false
    // User callbacks must never prevent the layer from being torn down. If
    // `onClosed` throws, still emit `unmount` so the isolated app unmounts and
    // layerManager drops the instance; otherwise the layer becomes a ghost.
    try {
      options.onClosed?.(closeContext)
    } catch (error) {
      console.error('[vue-lite-layer] onClosed failed', error)
    }
    try {
      emitter.emit('closed', closeContext)
    } catch (error) {
      console.error('[vue-lite-layer] closed listener failed', error)
    }
    try {
      emitter.emit('unmount')
    } catch (error) {
      console.error('[vue-lite-layer] unmount listener failed', error)
    }
  }

  const beginClose = (): void => {
    if (leaveAnim.value || isUnmounted.value) return
    leaveAnim.value = true
    onLeaveStart()
    closeFallbackTimer = setTimeout(finalizeClose, LEAVE_ANIMATION_FALLBACK_MS)
  }

  const runCloseQueue = async (
    initialContext: LayerCloseContext,
    resolveInitial: () => void
  ): Promise<void> => {
    closePending = true
    let context: LayerCloseContext = initialContext
    let settleCurrent = resolveInitial
    let carriedResolvers: Array<() => void> = []

    try {
      while (true) {
        let allowed = true
        try {
          // No guard means no asynchronous boundary: callers can immediately
          // observe the leave state and animation fallback timer.
          allowed = options.beforeClose ? (await options.beforeClose(context)) !== false : true
        } catch (error) {
          // A rejected guard cancels closing while avoiding an unhandled promise.
          console.error('[vue-lite-layer] beforeClose rejected', error)
          allowed = false
        }

        const queuedResolvers = pendingResolvers
        const nextContext = pendingContext
        pendingResolvers = []
        pendingContext = null

        if (isUnmounted.value) {
          settleCurrent()
          for (const resolve of queuedResolvers) resolve()
          return
        }

        if (allowed && !leaveAnim.value) {
          closeContext = context
          // A throwing onClose is a user bug; it must not be mistaken for a
          // rejected beforeClose guard, which would keep the layer open forever.
          try {
            options.onClose?.(context)
          } catch (error) {
            console.error('[vue-lite-layer] onClose failed', error)
          }
          beginClose()
        }

        settleCurrent()

        // Once a close has started, newer intents are coalesced into it.
        // Otherwise, if a newer intent arrived during a rejected guard, hand
        // off to it and keep its callers (plus any superseded ones) pending.
        if (allowed || leaveAnim.value || isUnmounted.value || !nextContext) {
          for (const resolve of queuedResolvers) resolve()
          return
        }

        const nextResolve = queuedResolvers.pop()
        if (!nextResolve) {
          // Defensive fallback: a pending context should always have a resolver.
          for (const resolve of queuedResolvers) resolve()
          return
        }
        carriedResolvers = carriedResolvers.concat(queuedResolvers)
        const carried = carriedResolvers
        carriedResolvers = []
        settleCurrent = () => {
          nextResolve()
          for (const resolve of carried) resolve()
        }
        context = nextContext!
      }
    } finally {
      closePending = false
      // If an unexpected error escaped above, never leave callers hanging.
      settleCurrent()
      for (const resolve of carriedResolvers) resolve()
      for (const resolve of pendingResolvers) resolve()
      pendingResolvers = []
      pendingContext = null
    }
  }

  const requestClose = (context: LayerCloseContext): Promise<void> => {
    if (isUnmounted.value || leaveAnim.value) {
      // Already unmounted or leaving: resolve so callers' await does not hang.
      return Promise.resolve()
    }

    if (closePending) {
      pendingContext = context
      return new Promise<void>((resolve) => {
        pendingResolvers.push(resolve)
      })
    }

    return new Promise<void>((resolve) => {
      void runCloseQueue(context, resolve)
    })
  }

  return {
    visible,
    leaveAnim,
    isUnmounted,
    requestClose,
    finalizeClose,
    dispose: clearFallbackTimer
  }
}
