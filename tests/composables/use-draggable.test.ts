import { describe, expect, test, vi } from 'vitest'
import useDraggable from '@lib/composables/use-draggable'

const setDimension = (el: HTMLElement, key: string, value: number) => {
  Object.defineProperty(el, key, { configurable: true, value })
}

describe('useDraggable', () => {
  test('syncs every throttled drag frame through the size helper', async () => {
    const handle = document.createElement('div')
    const windowEl = document.createElement('div')
    const container = document.createElement('div')
    document.body.append(container)
    container.append(windowEl)
    windowEl.append(handle)
    setDimension(windowEl, 'offsetWidth', 100)
    setDimension(windowEl, 'offsetHeight', 80)
    setDimension(windowEl, 'offsetLeft', 20)
    setDimension(windowEl, 'offsetTop', 20)
    setDimension(container, 'clientWidth', 500)
    setDimension(container, 'clientHeight', 400)

    const sizeHelper = {
      setDraggedPosition: vi.fn(),
      setCurrentPosition: vi.fn()
    }
    const { bindDrag, unbindDrag } = useDraggable()
    bindDrag(handle, windowEl, container, sizeHelper)

    try {
      handle.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 50, clientY: 40 })
      )
      document.dispatchEvent(new MouseEvent('mousemove', { clientX: 160, clientY: 110 }))
      await new Promise(requestAnimationFrame)

      expect(sizeHelper.setDraggedPosition).toHaveBeenCalledTimes(1)
      expect(sizeHelper.setDraggedPosition).toHaveBeenCalledWith(windowEl, 130, 90)
      expect(sizeHelper.setCurrentPosition).not.toHaveBeenCalled()

      document.dispatchEvent(new MouseEvent('mouseup'))
      expect(sizeHelper.setCurrentPosition).toHaveBeenCalledWith(windowEl)
    } finally {
      unbindDrag()
      container.remove()
    }
  })
})
