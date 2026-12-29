import { useEffect, useRef, type PointerEvent } from 'react'
import { edges, type Edge, type ResizeMessage } from './resize'

export function ResizeHandles({ label }: { label: string }) {
  const active = useRef<{ pointer: number; edge: Edge; frame?: number } | undefined>(undefined)
  const cancel = () => {
    const drag = active.current
    if (!drag) return
    if (drag.frame !== undefined) cancelAnimationFrame(drag.frame)
    active.current = undefined
    window.mori.resize({ phase: 'cancel', edge: drag.edge, x: 0, y: 0 })
  }
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') cancel()
    }
    window.addEventListener('keydown', escape)
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('keydown', escape)
      window.removeEventListener('blur', cancel)
      cancel()
    }
  }, [])
  const send = (event: PointerEvent, phase: ResizeMessage['phase']) => {
    const drag = active.current
    if (!drag || drag.pointer !== event.pointerId) return
    const message = { phase, edge: drag.edge, x: event.screenX, y: event.screenY }
    if (drag.frame !== undefined) cancelAnimationFrame(drag.frame)
    if (phase === 'preview') {
      drag.frame = requestAnimationFrame(() => window.mori.resize(message))
    } else {
      if (phase === 'commit') active.current = undefined
      window.mori.resize(message)
    }
  }
  return (
    <>
      {edges.map((edge) => (
        <span
          key={edge}
          className={'resize-edge edge-' + edge}
          title={label}
          onPointerDown={(e) => {
            if (e.button !== 0 || active.current) return
            e.preventDefault()
            e.currentTarget.setPointerCapture(e.pointerId)
            active.current = { pointer: e.pointerId, edge }
            send(e, 'start')
          }}
          onPointerMove={(e) => send(e, 'preview')}
          onPointerUp={(e) => send(e, 'commit')}
          onLostPointerCapture={cancel}
          onPointerCancel={cancel}
        />
      ))}
    </>
  )
}
