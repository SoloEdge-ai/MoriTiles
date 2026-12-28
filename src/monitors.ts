import { screen } from 'electron'
import type { Monitor, Rect, Placement } from './model'

export function monitors(): Monitor[] {
  const primary = screen.getPrimaryDisplay().id
  return screen
    .getAllDisplays()
    .map((d) => {
      const pixel = (rect: Rect) =>
        process.platform === 'win32'
          ? screen.dipToScreenRect(null, rect)
          : {
              x: rect.x,
              y: rect.y,
              width: Math.round(rect.width * d.scaleFactor),
              height: Math.round(rect.height * d.scaleFactor),
            }
      return {
        id: String(d.id),
        primary: d.id === primary,
        scale: d.scaleFactor,
        rotation: d.rotation,
        orientation: d.bounds.width >= d.bounds.height ? 'landscape' : 'portrait',
        bounds: d.bounds,
        workArea: d.workArea,
        pixels: pixel(d.bounds),
        workPixels: pixel(d.workArea),
      }
    })
    .sort((a, b) => Number(b.primary) - Number(a.primary) || a.id.localeCompare(b.id))
}
export function synthetic(): Monitor[] {
  return [0, 1].map((i) => {
    const rect = { x: -i * 1600, y: 0, width: 1600, height: 1000 }
    return {
      id: 'test-' + i,
      primary: !i,
      scale: 1,
      rotation: 0,
      orientation: 'landscape',
      bounds: rect,
      workArea: rect,
      pixels: rect,
      workPixels: rect,
    }
  })
}
export function asPlacement(rect: Rect, d: Monitor): Placement {
  const width = Math.min(rect.width, d.workArea.width),
    height = Math.min(rect.height, d.workArea.height)
  return {
    displayId: d.id,
    width,
    height,
    x: Math.max(0, Math.min(rect.x - d.workArea.x, d.workArea.width - width)),
    y: Math.max(0, Math.min(rect.y - d.workArea.y, d.workArea.height - height)),
  }
}
