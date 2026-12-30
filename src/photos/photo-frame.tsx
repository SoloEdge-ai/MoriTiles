import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type KeyboardEvent } from 'react'
import { centered, magnify, pan, photoRect, type Point, type Size } from './framing'
import type { Framing } from './model'
import type { Translate } from '../ui/primitives'

export type Slide = Size & { id: string; src: string }
type Props = {
  image: Slide
  fit: 'cover' | 'contain'
  framing?: Framing
  current: boolean
  interactive: boolean
  finishFade: () => void
  adjusting: (active: boolean) => void
  save: (id: string, view: Framing | null) => Promise<void>
  t: Translate
}
type Drag = {
  pointer: number
  timer: ReturnType<typeof setTimeout>
  origin: Point
  start: Framing
  held: boolean
}
const point = (event: PointerEvent) => ({ x: event.clientX, y: event.clientY })

export function PhotoFrame({
  image,
  fit,
  framing,
  current,
  interactive,
  adjusting,
  finishFade,
  save,
  t,
}: Props) {
  const viewport = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState<Size>()
  const [preview, display] = useState<Framing>()
  const [dragging, setDragging] = useState(false)
  const drag = useRef<Drag | null>(null)
  const draft = useRef<Framing | null>(null)
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const view = preview ?? framing ?? centered
  const enabled = interactive && fit === 'cover' && !!box

  useLayoutEffect(() => {
    const node = viewport.current!
    const measure = () => setBox({ width: node.clientWidth, height: node.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  function clearDrag() {
    const gesture = drag.current
    if (!gesture) return
    clearTimeout(gesture.timer)
    drag.current = null
    setDragging(false)
  }
  function cancel() {
    clearDrag()
    clearTimeout(pending.current)
    draft.current = null
    display(undefined)
    adjusting(false)
  }
  useEffect(() => {
    if (!enabled) return
    function blur() {
      if (drag.current) cancel()
    }
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('blur', blur)
      cancel()
    }
  }, [enabled, adjusting])

  async function commit(value: Framing) {
    clearTimeout(pending.current)
    draft.current = value
    display(value)
    const reset = value.x === 0.5 && value.y === 0.5 && value.zoom === 1
    await save(image.id, reset ? null : value)
    if (draft.current === value && !drag.current) cancel()
  }
  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag.current || !box) return
    const node = event.currentTarget
    if (event.isTrusted) node.setPointerCapture(event.pointerId)
    adjusting(true)
    clearTimeout(pending.current)
    const gesture: Drag = {
      pointer: event.pointerId,
      origin: point(event),
      start: view,
      held: false,
      timer: setTimeout(() => {
        gesture.held = true
        setDragging(true)
      }, 300),
    }
    drag.current = gesture
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const gesture = drag.current
    if (!gesture || gesture.pointer !== event.pointerId || !box) return
    if (!gesture.held) {
      gesture.origin = point(event)
      return
    }
    const next = pan(box, image, gesture.start, {
      x: event.clientX - gesture.origin.x,
      y: event.clientY - gesture.origin.y,
    })
    draft.current = next
    display(next)
  }
  function end(event: PointerEvent<HTMLDivElement>) {
    const gesture = drag.current
    if (!gesture || gesture.pointer !== event.pointerId) return
    clearDrag()
    const next = draft.current
    if (next && (next.x !== framing?.x || next.y !== framing.y || next.zoom !== framing.zoom))
      void commit(next)
    else cancel()
  }
  function queue(value: Framing) {
    if (value === view) return
    clearTimeout(pending.current)
    adjusting(true)
    draft.current = value
    display(value)
    pending.current = setTimeout(() => void commit(value), 180)
  }
  function keyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      cancel()
      return
    }
    if (!box || drag.current) return
    const directions: Record<string, Point> = {
      ArrowUp: { x: 0, y: -16 },
      ArrowDown: { x: 0, y: 16 },
      ArrowLeft: { x: -16, y: 0 },
      ArrowRight: { x: 16, y: 0 },
    }
    if (event.key === '0' || event.key === 'Home') void commit(centered)
    else if (['+', '=', '-'].includes(event.key))
      queue(
        magnify(box, image, view, event.key === '-' ? 1 / 1.15 : 1.15, {
          x: box.width / 2,
          y: box.height / 2,
        }),
      )
    else if (directions[event.key]) queue(pan(box, image, view, directions[event.key]))
    else return
    event.preventDefault()
  }
  const rect = box && fit === 'cover' ? photoRect(box, image, view) : undefined
  return (
    <div className="photo-viewport" ref={viewport}>
      <img
        className={'photo-frame' + (current ? ' front' : '')}
        data-photo-stage={current ? image.id : undefined}
        onAnimationEnd={current ? finishFade : undefined}
        src={image.src}
        draggable={false}
        alt=""
        style={{ objectFit: fit, ...rect }}
      />
      {enabled && (
        <div
          className={'photo-adjust' + (dragging ? ' panning' : '')}
          data-photo-adjust=""
          tabIndex={0}
          role="group"
          aria-label={t('Adjust photo framing', '调整图片构图')}
          aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight + - 0"
          onKeyDown={keyDown}
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={cancel}
          onLostPointerCapture={() => {
            if (drag.current) cancel()
          }}
          onDoubleClick={() => void commit(centered)}
          onWheel={(event) => {
            if (drag.current || !event.deltaY) return
            const bounds = viewport.current!.getBoundingClientRect()
            const delta = event.deltaMode === 0 ? event.deltaY : Math.sign(event.deltaY) * 100
            const factor = Math.exp(-Math.max(-240, Math.min(240, delta)) * 0.0016)
            queue(
              magnify(box, image, draft.current ?? view, factor, {
                x: event.clientX - bounds.left,
                y: event.clientY - bounds.top,
              }),
            )
          }}
        />
      )}
      {preview && !dragging && <span className="photo-zoom">{Math.round(preview.zoom * 100)}%</span>}
    </div>
  )
}
