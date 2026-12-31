import { useEffect, useRef, type PointerEvent } from 'react'
import { edges } from './resize'
import type { Gesture } from './card-geometry'

type Capture = { pointer: number; edge: Gesture['edge']; frame?: number }

export function useCardGesture(id: string, locked: boolean) {
  const active = useRef<Capture | undefined>(undefined)
  const cancel = () => {
    const drag = active.current
    if (!drag) return
    active.current = undefined
    if (drag.frame !== undefined) cancelAnimationFrame(drag.frame)
    window.mori.gesture({ id, phase: 'cancel', edge: drag.edge, x: 0, y: 0 })
  }
  useEffect(() => {
    if (locked) cancel()
    const blur = () => {
      if (!document.hasFocus()) cancel()
    }
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('blur', blur)
      cancel()
    }
  }, [locked, id])
  function send(event: PointerEvent, phase: Gesture['phase']) {
    const drag = active.current
    if (!drag || drag.pointer !== event.pointerId) return
    const resume =
      phase === 'commit' && drag.edge === 'move'
        ? {
            slide:
              event.currentTarget.ownerDocument.querySelector<HTMLElement>('[data-photo-stage]')?.dataset
                .photoStage,
            scroll: event.currentTarget.ownerDocument.querySelector('.list')?.scrollTop,
          }
        : undefined
    const message = { id, phase, edge: drag.edge, x: event.screenX, y: event.screenY, resume }
    if (drag.frame !== undefined) cancelAnimationFrame(drag.frame)
    if (phase === 'preview') {
      drag.frame = requestAnimationFrame(() => window.mori.gesture(message))
    } else {
      if (phase === 'commit') active.current = undefined
      window.mori.gesture(message)
    }
  }
  return {
    onPointerDownCapture: (event: PointerEvent<HTMLElement>) => {
      window.mori.raiseCard(id)
      if (locked || event.button !== 0 || active.current || !event.isPrimary) return
      const target = event.target as Element
      if (target.closest('button, input, select, textarea, a, dialog, [contenteditable]')) return
      const edge =
        edges.find((edge) => target.closest('.edge-' + edge)) ??
        (target.closest('.drag') ? 'move' : undefined)
      if (!edge) return
      event.preventDefault()
      if (event.isTrusted) event.currentTarget.setPointerCapture(event.pointerId)
      active.current = { pointer: event.pointerId, edge }
      send(event, 'start')
    },
    onPointerMove: (event: PointerEvent) => send(event, 'preview'),
    onPointerUp: (event: PointerEvent) => send(event, 'commit'),
    onPointerCancel: cancel,
    onLostPointerCapture: cancel,
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key === 'Escape') cancel()
    },
  }
}

export function ResizeHandles() {
  return (
    <>
      {edges.map((edge) => (
        <span key={edge} className={'resize-edge edge-' + edge} />
      ))}
    </>
  )
}
