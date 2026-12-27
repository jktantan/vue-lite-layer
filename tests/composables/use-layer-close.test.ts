import mitt from 'mitt'
import { describe, expect, test, vi } from 'vitest'
import { useLayerClose } from '@lib/composables/use-layer-close'
import type { LayerEvents } from '@lib/core/layer-events'

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void }
const deferred = <T,>(): Deferred<T> => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => { resolve = r })
  return { promise, resolve }
}

describe('useLayerClose request queue', () => {
  test('queued close waits for the latest request when the first guard rejects', async () => {
    const firstGuard = deferred<boolean>()
    const secondGuard = deferred<boolean>()
    const beforeClose = vi
      .fn()
      .mockImplementationOnce(() => firstGuard.promise)
      .mockImplementationOnce(() => secondGuard.promise)
    const onClose = vi.fn()
    const emitter = mitt<LayerEvents>()
    const close = useLayerClose({ beforeClose, onClose }, emitter, () => {})
    let firstSettled = false
    let secondSettled = false

    const first = close.requestClose({ reason: 'header' }).then(() => { firstSettled = true })
    const second = close.requestClose({ reason: 'escape' }).then(() => { secondSettled = true })

    firstGuard.resolve(false)
    await first
    await Promise.resolve()
    expect(firstSettled).toBe(true)
    expect(beforeClose).toHaveBeenCalledTimes(2)
    // The queued caller must not resolve until its own guard has finished.
    expect(secondSettled).toBe(false)
    expect(onClose).not.toHaveBeenCalled()

    secondGuard.resolve(true)
    await second
    expect(secondSettled).toBe(true)
    expect(onClose).toHaveBeenCalledWith({ reason: 'escape' })
    expect(close.leaveAnim.value).toBe(true)
    close.dispose()
  })

  test('queued close resolves once the accepted first request starts leaving', async () => {
    const firstGuard = deferred<boolean>()
    const beforeClose = vi.fn().mockImplementationOnce(() => firstGuard.promise)
    const onClose = vi.fn()
    const emitter = mitt<LayerEvents>()
    const close = useLayerClose({ beforeClose, onClose }, emitter, () => {})

    const first = close.requestClose({ reason: 'header' })
    const second = close.requestClose({ reason: 'escape' })
    firstGuard.resolve(true)
    await Promise.all([first, second])

    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledWith({ reason: 'header' })
    expect(close.leaveAnim.value).toBe(true)
    close.dispose()
  })
})
