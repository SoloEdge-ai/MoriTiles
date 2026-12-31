import { z } from 'zod'
import { globalRect, id, moved, type Monitor, type Placement, type Rect, type Snapshot } from './model'
import { edges, resized } from './resize'

export const gestureSchema = z.strictObject({
  id,
  resume: z
    .strictObject({ slide: z.uuid().optional(), scroll: z.number().finite().nonnegative().optional() })
    .optional(),
  phase: z.enum(['start', 'preview', 'commit', 'cancel']),
  edge: z.enum([...edges, 'move']),
  x: z.number().finite(),
  y: z.number().finite(),
})
export type Gesture = z.infer<typeof gestureSchema>
export type Drag = Gesture & { start: Placement; version: number; topology: string }
export type Tile = Rect & { id: string; layer: number; generation: number; resume?: Gesture['resume'] }
export type Surface = {
  displayId: string
  tiles: Tile[]
  previewing?: boolean
  preview?: Tile
  departing?: string
}

export function contains(r: Rect, point: { x: number; y: number }) {
  return point.x >= r.x && point.x < r.x + r.width && point.y >= r.y && point.y < r.y + r.height
}

export function begin(s: Snapshot, displayId: string, event: Gesture): Drag | undefined {
  const card = s.widgets.find((w) => w.id === event.id)
  const start = card?.target
  if (!start || start.displayId !== displayId || card.locked || event.phase !== 'start') return
  return { ...event, start, version: s.version, topology: s.topology }
}

// Use the cursor's display, not the display containing most of the card.
// Both the grab offset and the saved size stay in device-independent units.
export function destination(drag: Drag, point: Gesture, displays: Monitor[], nearest?: string) {
  const source = displays.find((d) => d.id === drag.start.displayId)
  if (!source || point.id !== drag.id || point.edge !== drag.edge) return
  const dx = Math.round(point.x - drag.x),
    dy = Math.round(point.y - drag.y)
  if (drag.edge !== 'move') return resized(drag.start, source.workArea, drag.edge, dx, dy)
  if (Math.abs(dx) + Math.abs(dy) < 3) return drag.start
  const target = nearest
    ? displays.find((d) => d.id === nearest)
    : displays.find((d) => contains(d.bounds, point))
  if (!target || target.workArea.width < 260 || target.workArea.height < 130) return
  const original = globalRect(drag.start, source)
  return moved(drag.start, { x: original.x + dx, y: original.y + dy }, target)
}

export function tileRect({ x, y, width, height }: Rect): Rect {
  return { x, y, width, height }
}

export function surfaces(
  s: Snapshot,
  order: string[],
  generation: Map<string, number>,
  preview?: { id: string; placement: Placement },
) {
  const result = new Map<string, Surface>()
  const get = (displayId: string) => {
    if (!result.has(displayId)) result.set(displayId, { displayId, tiles: [] })
    return result.get(displayId)!
  }
  for (const { id, target } of s.widgets) {
    if (!target) continue
    const host = get(target.displayId)
    const tile = {
      id,
      ...tileRect(target),
      generation: generation.get(id) ?? 0,
      layer: order.indexOf(id) + 1,
    }
    if (preview?.id === id) {
      host.previewing = true
      const p = preview.placement
      if (p.displayId === target.displayId) Object.assign(tile, tileRect(p))
      else {
        // The source frame keeps pointer capture until the drag commits.
        host.departing = id
        get(p.displayId).previewing = true
        get(p.displayId).preview = { ...tile, ...tileRect(p) }
      }
    }
    host.tiles.push(tile)
  }
  return result
}

export function shape(surface: Surface) {
  return [...surface.tiles, ...(surface.preview ? [surface.preview] : [])].map(tileRect)
}
