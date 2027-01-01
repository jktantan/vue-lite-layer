import { describe, expect, test, vi } from 'vitest'
import {
  getInverseLayoutMotion,
  transitionDuration,
  transitionValue,
  withTransition,
  type LayoutRect
} from '@lib/composables/use-layer-size'

const makeRect = (top: number, left: number, width: number, height: number): LayoutRect => ({
  top,
  left,
  width,
  height
})

const stubRect = (el: HTMLElement, read: () => LayoutRect): void => {
  el.getBoundingClientRect = () => {
    const rect = read()
    return {
      ...rect,
      x: rect.left,
      y: rect.top,
      right: rect.left + rect.width,
      bottom: rect.top + rect.height,
      toJSON: () => ({})
    } as DOMRect
  }
}

const spyStyleWrites = (
  el: HTMLElement,
  property: 'translate' | 'scale' | 'transition'
): string[] => {
  const writes: string[] = []
  const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el.style), property)
  if (!descriptor?.get || !descriptor.set) throw new Error('Style property is not accessible')
  Object.defineProperty(el.style, property, {
    configurable: true,
    get: () => descriptor.get!.call(el.style) as string,
    set: (value: string) => {
      writes.push(value)
      descriptor.set!.call(el.style, value)
    }
  })
  return writes
}

describe('use-layer-size transition utility', () => {
  test('exports the documented duration and compositor transition value', () => {
    expect(transitionDuration).toBe(200)
    expect(transitionValue).toBe('translate 200ms ease, scale 200ms ease')
    expect(transitionValue).not.toMatch(/\b(top|left|width|height)\b/)
  })

  test('computes the inverse translate/scale for a FLIP transition', () => {
    const from = makeRect(20, 30, 200, 100)
    const to = makeRect(80, 130, 400, 200)

    expect(getInverseLayoutMotion(from, to)).toEqual({
      translate: '-100px -60px',
      scale: '0.5 0.5'
    })
    expect(getInverseLayoutMotion(makeRect(0, 0, 0, 0), to)).toBeNull()
    expect(getInverseLayoutMotion(from, makeRect(0, 0, 100, Number.NaN))).toBeNull()
  })

  test('runs the callback with a transition style and clears it on transitionend', () => {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const cb = vi.fn()
    const onComplete = vi.fn()
    withTransition(el, cb, onComplete)

    expect(el.style.transition).toBe(transitionValue)
    expect(cb).toHaveBeenCalledTimes(1)
    expect(onComplete).not.toHaveBeenCalled()

    el.dispatchEvent(new TransitionEvent('transitionend', { bubbles: true }))
    expect(el.style.transition).toBe('')
    expect(onComplete).toHaveBeenCalledTimes(1)

    el.remove()
  })

  test('commits the final layout immediately and animates translate/scale back to identity', () => {
    const el = document.createElement('div')
    document.body.appendChild(el)
    let painted = makeRect(20, 30, 200, 100)
    stubRect(el, () => painted)
    const translateWrites = spyStyleWrites(el, 'translate')
    const scaleWrites = spyStyleWrites(el, 'scale')
    const onComplete = vi.fn()

    withTransition(
      el,
      () => {
        // FLIP commits the final layout synchronously; the old code only wrote
        // top/left/width/height progressively inside the transition callback.
        el.style.top = '80px'
        el.style.left = '130px'
        el.style.width = '400px'
        el.style.height = '200px'
        painted = makeRect(80, 130, 400, 200)
      },
      onComplete
    )

    expect(el.style.left).toBe('130px')
    expect(el.style.width).toBe('400px')
    expect(el.style.transition).toBe(transitionValue)
    expect(el.style.transformOrigin).toBe('0 0')
    expect(el.style.willChange).toBe('translate, scale')
    // Start from the inverse of the final rectangle, then transition to identity.
    expect(translateWrites).toEqual(['-100px -60px', '0px 0px'])
    expect(scaleWrites).toEqual(['0.5 0.5', '1 1'])
    expect(el.style.translate).toBe('0px 0px')
    expect(el.style.scale).toBe('1 1')
    expect(onComplete).not.toHaveBeenCalled()

    el.dispatchEvent(new TransitionEvent('transitionend', { bubbles: true }))

    expect(onComplete).toHaveBeenCalledTimes(1)
    expect(el.style.left).toBe('130px')
    expect(el.style.transition).toBe('')
    expect(el.style.translate).toBe('')
    expect(el.style.scale).toBe('')
    expect(el.style.transformOrigin).toBe('')
    expect(el.style.willChange).toBe('')
    el.remove()
  })

  test('restores previous inline transition and transform properties', () => {
    const el = document.createElement('div')
    el.style.transition = 'opacity 1s linear'
    el.style.translate = '7px 8px'
    el.style.scale = '0.8 0.9'
    el.style.transformOrigin = 'center'
    el.style.willChange = 'opacity'
    document.body.appendChild(el)
    let painted = makeRect(20, 30, 200, 100)
    stubRect(el, () => painted)
    const onComplete = vi.fn()

    withTransition(
      el,
      () => {
        painted = makeRect(80, 130, 400, 200)
      },
      onComplete
    )
    expect(el.style.transition).toBe(transitionValue)
    expect(el.style.translate).toBe('0px 0px')
    expect(el.style.scale).toBe('1 1')

    el.dispatchEvent(new TransitionEvent('transitionend', { bubbles: true }))
    expect(el.style.transition).toBe('opacity 1s linear')
    expect(el.style.translate).toBe('7px 8px')
    expect(el.style.scale).toBe('0.8 0.9')
    expect(el.style.transformOrigin).toBe('center')
    expect(el.style.willChange).toBe('opacity')
    expect(onComplete).toHaveBeenCalledTimes(1)

    el.remove()
  })

  test('skips the animation when the measured rectangle does not change', () => {
    const el = document.createElement('div')
    stubRect(el, () => makeRect(20, 30, 200, 100))
    const onComplete = vi.fn()
    const onCancel = vi.fn()

    withTransition(el, () => {}, onComplete, onCancel)

    expect(onComplete).toHaveBeenCalledTimes(1)
    expect(onCancel).not.toHaveBeenCalled()
    expect(el.style.transition).toBe('')
    expect(el.style.translate).toBe('')
  })

  test('falls back to clearing the transition via setTimeout when transitionend is absent', () => {
    vi.useFakeTimers()
    try {
      const el = document.createElement('div')
      document.body.appendChild(el)
      const onComplete = vi.fn()
      withTransition(el, () => {}, onComplete)
      expect(onComplete).not.toHaveBeenCalled()
      vi.advanceTimersByTime(transitionDuration + 50)
      expect(el.style.transition).toBe('')
      expect(onComplete).toHaveBeenCalledTimes(1)
      el.remove()
    } finally {
      vi.useRealTimers()
    }
  })

  test('cleanup cancels a pending transition, invokes onCancel and ignores late events', () => {
    vi.useFakeTimers()
    try {
      const el = document.createElement('div')
      let painted = makeRect(20, 30, 200, 100)
      stubRect(el, () => painted)
      const onComplete = vi.fn()
      const onCancel = vi.fn()
      const cleanup = withTransition(
        el,
        () => {
          painted = makeRect(80, 130, 400, 200)
        },
        onComplete,
        onCancel
      )

      expect(el.style.transition).toBe(transitionValue)
      cleanup()
      cleanup()
      expect(onCancel).toHaveBeenCalledTimes(1)
      expect(onComplete).not.toHaveBeenCalled()
      expect(el.style.transition).toBe('')
      expect(el.style.translate).toBe('')
      expect(el.style.scale).toBe('')

      el.dispatchEvent(new TransitionEvent('transitionend', { bubbles: true }))
      vi.advanceTimersByTime(transitionDuration + 50)
      expect(onComplete).not.toHaveBeenCalled()
      expect(onCancel).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  test('a new transition cancels the previous one and starts from its painted rectangle', () => {
    const el = document.createElement('div')
    let painted = makeRect(20, 30, 200, 100)
    stubRect(el, () => painted)
    const translateWrites = spyStyleWrites(el, 'translate')
    const scaleWrites = spyStyleWrites(el, 'scale')
    const firstComplete = vi.fn()
    const firstCancel = vi.fn()
    const secondComplete = vi.fn()
    const secondCancel = vi.fn()
    const cleanupSecond = { current: null as null | (() => void) }

    try {
      withTransition(
        el,
        () => {
          painted = makeRect(80, 130, 400, 200)
        },
        firstComplete,
        firstCancel
      )
      // Simulate the browser's interpolated painted rect halfway through.
      painted = makeRect(50, 80, 300, 150)
      translateWrites.length = 0
      scaleWrites.length = 0

      cleanupSecond.current = withTransition(
        el,
        () => {
          painted = makeRect(80, 130, 400, 200)
        },
        secondComplete,
        secondCancel
      )

      expect(firstCancel).toHaveBeenCalledTimes(1)
      expect(firstComplete).not.toHaveBeenCalled()
      expect(secondCancel).not.toHaveBeenCalled()
      // The leading empty write is the cancelled transition restoring its baseline.
      expect(translateWrites).toEqual(['', '-50px -30px', '0px 0px'])
      expect(scaleWrites).toEqual(['', '0.75 0.75', '1 1'])
      expect(el.style.transition).toBe(transitionValue)

      el.dispatchEvent(new TransitionEvent('transitionend', { bubbles: true }))
      expect(secondComplete).toHaveBeenCalledTimes(1)
      expect(firstComplete).not.toHaveBeenCalled()
      expect(firstCancel).toHaveBeenCalledTimes(1)
      expect(el.style.transition).toBe('')
      expect(el.style.translate).toBe('')
    } finally {
      cleanupSecond.current?.()
      el.remove()
    }
  })

  test('applies the final layout immediately when reduced motion is requested', () => {
    const el = document.createElement('div')
    el.style.transition = 'opacity 1s linear'
    document.body.appendChild(el)
    const callback = vi.fn()
    const onComplete = vi.fn()
    const matchMedia = vi.fn().mockReturnValue({ matches: true })
    vi.stubGlobal('matchMedia', matchMedia)

    try {
      const cleanup = withTransition(el, callback, onComplete)

      expect(matchMedia).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)')
      expect(callback).toHaveBeenCalledTimes(1)
      expect(onComplete).toHaveBeenCalledTimes(1)
      expect(el.style.transition).toBe('opacity 1s linear')
      expect(cleanup).toBeTypeOf('function')
    } finally {
      vi.unstubAllGlobals()
      el.remove()
    }
  })

  test('reduced motion cancels an in-flight transition before applying the next layout', () => {
    const el = document.createElement('div')
    document.body.appendChild(el)
    let painted = makeRect(20, 30, 200, 100)
    stubRect(el, () => painted)
    const order: string[] = []
    const firstComplete = vi.fn()
    const firstCancel = vi.fn(() => order.push('cancel'))
    const secondApply = vi.fn(() => {
      order.push('apply')
      painted = makeRect(80, 130, 400, 200)
    })
    const secondComplete = vi.fn(() => order.push('complete'))

    withTransition(
      el,
      () => {
        painted = makeRect(0, 0, 1000, 800)
      },
      firstComplete,
      firstCancel
    )
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }))

    try {
      withTransition(el, secondApply, secondComplete)

      expect(order).toEqual(['cancel', 'apply', 'complete'])
      expect(firstComplete).not.toHaveBeenCalled()
      expect(firstCancel).toHaveBeenCalledTimes(1)
      expect(el.style.transition).toBe('')
      expect(el.style.translate).toBe('')
      expect(el.style.scale).toBe('')
    } finally {
      vi.unstubAllGlobals()
      el.remove()
    }
  })
})
