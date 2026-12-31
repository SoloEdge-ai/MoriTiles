import { memo, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Action } from '../actions'
import { INBOX, type EditorTarget, type Resolved, type View } from '../model'
import type { Surface, Tile } from '../card-geometry'
import { Widget } from '../widget'
import { cardNames } from './card-manager'
import type { TaskContext } from './task-row'
import './display-surface.css'

const position = (tile: Tile) => ({
  left: tile.x,
  top: tile.y,
  width: tile.width,
  height: tile.height,
  zIndex: tile.layer,
})

// A blank document gives each card a local viewport, focus, media queries
// and dialogs. All cards share the parent React tree and preload bridge.
function CardFrame({
  tile,
  title,
  language,
  departing,
  children,
}: {
  tile: Tile
  title: string
  language: string
  departing: boolean
  children: ReactNode
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [body, attach] = useState<HTMLElement>()
  useLayoutEffect(() => {
    const doc = frame.current!.contentDocument!
    const styles = doc.createElement('link')
    styles.rel = 'stylesheet'
    styles.href = new URL('ui.css', location.href).href
    styles.onload = () => attach(doc.body)
    doc.head.append(styles)
    return () => styles.remove()
  }, [])
  useLayoutEffect(() => {
    frame.current!.contentDocument!.documentElement.lang = language
  }, [language])
  return (
    <>
      <iframe
        ref={frame}
        title={title}
        name={'tile-' + tile.id}
        data-card={tile.id}
        className={'card-frame' + (departing ? ' departing' : '')}
        style={position(tile)}
      />
      {body && createPortal(children, body)}
    </>
  )
}

type Props = { view: View; initial: Surface; context: TaskContext; act: Action; toast: ReactNode }
// Position updates can arrive every frame. Leave the task lists and slideshow
// components alone until their own state or workspace data changes.
const CardContent = memo(function CardContent({
  view,
  card,
  title,
  act,
  context,
  resume,
  select,
  toast,
}: Omit<Props, 'initial'> & {
  card: Resolved
  title: string
  resume: Tile['resume']
  select: (id: string) => void
}) {
  const run: Action = async (...args) => {
    select(card.id)
    return act(...args)
  }
  const edit = (target: EditorTarget) => void run('edit', { id: card.id, target })
  return (
    <>
      <Widget
        card={card}
        view={view}
        title={title}
        act={run}
        resume={resume}
        context={{
          ...context,
          edit: (item) => edit({ type: 'task', projectId: item.projectId, taskId: item.id }),
          toggle: (item) => {
            select(card.id)
            context.toggle(item)
          },
        }}
        addTask={(projectId) => edit({ type: 'task', projectId: projectId ?? INBOX, today: !projectId })}
      />
      {toast}
    </>
  )
})

export function DisplaySurface({ view, initial, context, act, toast }: Props) {
  const [surface, show] = useState(initial)
  const root = useRef<HTMLDivElement>(null)
  const [selected, select] = useState('')
  useLayoutEffect(() => show(initial), [initial])
  useLayoutEffect(() => window.mori.onSurface(show), [])
  useLayoutEffect(() => {
    if (surface.previewing) return
    const items = Array.from(
      root.current!.querySelectorAll<HTMLIFrameElement>('iframe[data-card]'),
      (frame) => {
        const { x, y, width, height } = frame.getBoundingClientRect()
        return {
          id: frame.dataset.card!,
          x: Math.round(x),
          y: Math.round(y),
          width: Math.round(width),
          height: Math.round(height),
        }
      },
    )
    window.mori.measured(items)
  }, [surface])
  const cards = new Map(view.snapshot.widgets.map((w) => [w.id, w]))
  const names = cardNames(context.t)
  const ghost = surface.preview
  const moving = ghost && cards.get(ghost.id)
  return (
    <div ref={root} className="display-surface">
      {surface.tiles.map((tile) => {
        const card = cards.get(tile.id)
        if (!card) return null
        const title = names.name(card)
        return (
          <CardFrame
            key={JSON.stringify([tile.id, tile.generation])}
            tile={tile}
            title={title}
            language={view.settings.language}
            departing={surface.departing === card.id}
          >
            <CardContent
              card={card}
              view={view}
              title={title}
              context={context}
              act={act}
              resume={tile.resume}
              select={select}
              toast={selected === card.id && toast}
            />
          </CardFrame>
        )
      })}
      {ghost && moving && (
        <div className="drop-preview" style={position(ghost)}>
          <b>{names.name(moving)}</b>
          <small>
            {ghost.width} × {ghost.height}
          </small>
        </div>
      )}
    </div>
  )
}
