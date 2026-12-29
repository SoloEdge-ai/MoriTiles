import { screen, type BrowserWindow } from 'electron'
import { z } from 'zod'
import { globalRect, moved, type Snapshot } from './model'
import type { WidgetPatch } from './actions'
import { edges, resized } from './resize'
import { testing } from './storage'

const resizeMessage = z.object({
  phase: z.enum(['start', 'preview', 'commit', 'cancel']),
  edge: z.enum(edges),
  x: z.number().finite(),
  y: z.number().finite(),
})

type GeometryContext = {
  active: () => boolean
  snapshot: () => Snapshot
  reconcile: () => void
  commit: (patch: WidgetPatch) => void
}
export function bindGeometry(
  win: BrowserWindow,
  id: string,
  { active, snapshot, reconcile, commit }: GeometryContext,
) {
  let moving: ReturnType<typeof setTimeout> | undefined
  let drag: (z.infer<typeof resizeMessage> & { version: number; topology: string }) | undefined
  win.webContents.ipc.on('resize-widget', (event, raw) => {
    if (!active() || event.senderFrame !== win.webContents.mainFrame) return
    const last = snapshot()
    const message = resizeMessage.safeParse(raw)
    if (!message.success) return
    const point = message.data
    const card = last.widgets.find((w) => w.id === id)
    const start = card?.target
    const display = last.displays.find((d) => d.id === start?.displayId)
    if (!start || !display || card?.locked) {
      drag = undefined
      return
    }
    if (point.phase === 'start') {
      if (moving) clearTimeout(moving)
      drag = { ...point, version: last.version, topology: last.topology }
      return
    }
    if (!drag) return
    if (
      point.phase === 'cancel' ||
      drag.edge !== point.edge ||
      drag.version !== last.version ||
      drag.topology !== last.topology
    ) {
      drag = undefined
      reconcile()
      return
    }
    const placement = resized(start, display.workArea, drag.edge, point.x - drag.x, point.y - drag.y)
    if (point.phase === 'preview') {
      win.setBounds(globalRect(placement, display))
      return
    }
    const expectedVersion = drag.version
    drag = undefined
    try {
      if (JSON.stringify(start) !== JSON.stringify(placement)) commit({ id, placement, expectedVersion })
    } catch {
      // A concurrent edit wins. Restore its current bounds below.
    }
    reconcile()
  })
  win.on('move', () => {
    if (!active() || testing || drag) return
    if (moving) clearTimeout(moving)
    const version = snapshot().version
    moving = setTimeout(() => {
      if (win.isDestroyed() || !active()) return
      const last = snapshot()
      const r = win.getBounds(),
        d = last.displays.find((x) => x.id === String(screen.getDisplayMatching(r).id))
      const card = last.widgets.find((c) => c.id === id)
      if (d && card?.target && !card.locked) {
        const p = moved(card.target, r, d)
        if (p !== card.target) {
          try {
            commit({ id, placement: p, expectedVersion: version })
          } catch {
            /* Reapply current state after a concurrent edit. */
          }
        } else if (r.x === d.workArea.x + p.x && r.y === d.workArea.y + p.y) {
          return
        }
      }
      reconcile()
    }, 280)
  })

  win.once('closed', () => {
    if (moving) clearTimeout(moving)
  })
}
