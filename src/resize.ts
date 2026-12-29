import type { Placement, Rect } from './model'

export const edges = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const
export type Edge = (typeof edges)[number]
export type ResizeMessage = {
  phase: 'start' | 'preview' | 'commit' | 'cancel'
  edge: Edge
  x: number
  y: number
}

// Keep the opposite edge fixed. Screen deltas and work areas are both in DIP.
export function resized(start: Placement, area: Rect, edge: Edge, dx: number, dy: number): Placement {
  const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(Math.round(n), max))
  const right = start.x + start.width,
    bottom = start.y + start.height
  const next = { ...start }
  if (edge.includes('e')) next.width = clamp(start.width + dx, 260, Math.min(8192, area.width - start.x))
  if (edge.includes('s')) next.height = clamp(start.height + dy, 130, Math.min(8192, area.height - start.y))
  if (edge.includes('w')) {
    next.width = clamp(start.width - dx, 260, Math.min(8192, right))
    next.x = right - next.width
  }
  if (edge.includes('n')) {
    next.height = clamp(start.height - dy, 130, Math.min(8192, bottom))
    next.y = bottom - next.height
  }
  return next
}
