import { maxZoom, type Framing } from './model'

export type Size = { width: number; height: number }
export type Point = { x: number; y: number }
export const centered: Framing = { x: 0.5, y: 0.5, zoom: 1 }
function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

// Save the focus in image coordinates, independent of display scale and wall size.
export function photoRect(box: Size, image: Size, view: Framing) {
  const factor = Math.max(box.width / image.width, box.height / image.height) * view.zoom
  const width = Math.max(box.width, Math.round(image.width * factor))
  const height = Math.max(box.height, Math.round(image.height * factor))
  return {
    width,
    height,
    left: clamp(box.width / 2 - width * view.x, box.width - width, 0),
    top: clamp(box.height / 2 - height * view.y, box.height - height, 0),
  }
}

function focus(offset: number, bound: number, size: number) {
  return (bound / 2 - clamp(offset, bound - size, 0)) / size
}

export function pan(box: Size, image: Size, view: Framing, delta: Point): Framing {
  const rect = photoRect(box, image, view)
  return {
    ...view,
    x: delta.x && rect.width > box.width ? focus(rect.left + delta.x, box.width, rect.width) : view.x,
    y: delta.y && rect.height > box.height ? focus(rect.top + delta.y, box.height, rect.height) : view.y,
  }
}

// Keep the image point beneath the cursor fixed unless an edge would be exposed.
export function magnify(box: Size, image: Size, view: Framing, factor: number, pivot: Point): Framing {
  const zoom = clamp(view.zoom * factor, 1, maxZoom)
  if (zoom === view.zoom) return view
  const before = photoRect(box, image, view)
  const after = photoRect(box, image, { ...view, zoom })
  return {
    zoom,
    x: focus(pivot.x - ((pivot.x - before.left) * after.width) / before.width, box.width, after.width),
    y: focus(pivot.y - ((pivot.y - before.top) * after.height) / before.height, box.height, after.height),
  }
}
