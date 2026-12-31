import { screen, type BrowserWindow, type WebContents } from 'electron'
import { z } from 'zod'
import {
  begin,
  contains,
  destination,
  gestureSchema,
  shape,
  surfaces,
  tileRect,
  type Drag,
  type Surface,
} from './card-geometry'
import { id, type Placement, type Rect, type Snapshot } from './model'
import { testing } from './storage'
import type { WidgetPatch } from './actions'

type Host = {
  win: BrowserWindow
  surface: Surface
  bounds: Rect
  ignoring?: boolean
  measured: Map<string, Rect>
}
type Context = {
  create: (displayId: string, bounds: Rect) => BrowserWindow
  active: () => boolean
  commit: (patch: WidgetPatch) => void
  reconcile: () => void
  report: () => void
  removed: (id: string) => void
}
const measurement = z
  .array(
    z.strictObject({
      id,
      x: z.number().int(),
      y: z.number().int(),
      width: z.number().int().positive(),
      height: z.number().int().positive(),
    }),
  )
  .max(100)
const equal = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height

export class DisplayHosts {
  readonly cards = new Map<string, BrowserWindow>()
  private hosts = new Map<string, Host>()
  private order: string[] = []
  private generations = new Map<string, number>()
  private handoff?: { id: string; displayId: string; resume: Drag['resume'] }
  private snapshot!: Snapshot
  private drag?: Drag
  private mouse?: NodeJS.Timeout

  constructor(private context: Context) {}

  get windows() {
    return [...this.hosts.values()].map((h) => h.win)
  }

  surface(sender: WebContents) {
    return [...this.hosts.values()].find((h) => h.win.webContents === sender)?.surface
  }

  invalidate(cardId: string) {
    this.generations.set(cardId, (this.generations.get(cardId) ?? 0) + 1)
  }

  sync(snapshot: Snapshot) {
    if (this.drag && (snapshot.version !== this.drag.version || snapshot.topology !== this.drag.topology))
      this.drag = undefined
    this.snapshot = snapshot
    const visible = snapshot.widgets.filter((w) => w.target).map((w) => w.id)
    for (const id of this.cards.keys()) if (!visible.includes(id)) this.context.removed(id)
    for (const id of this.generations.keys()) if (!visible.includes(id)) this.generations.delete(id)
    this.order = [
      ...this.order.filter((id) => visible.includes(id)),
      ...visible.filter((id) => !this.order.includes(id)),
    ]
    this.render()
  }

  anchor(id: string) {
    const win = this.cards.get(id)
    const tile = win && this.surface(win.webContents)?.tiles.find((t) => t.id === id)
    if (!win || !tile) return
    const bounds = win.getContentBounds()
    return { x: bounds.x + tile.x, y: bounds.y + tile.y, width: tile.width, height: tile.height }
  }

  boxes() {
    const boxes: [string, Rect][] = []
    for (const { win, measured } of this.hosts.values()) {
      const origin = win.getContentBounds()
      for (const [id, rect] of measured) {
        const global = { ...rect, x: origin.x + rect.x, y: origin.y + rect.y }
        const box = testing
          ? global
          : process.platform === 'win32'
            ? screen.dipToScreenRect(win, global)
            : {
                ...global,
                width: Math.round(rect.width * screen.getDisplayMatching(origin).scaleFactor),
                height: Math.round(rect.height * screen.getDisplayMatching(origin).scaleFactor),
              }
        boxes.push([id, box])
      }
    }
    return boxes
  }

  private render(preview?: { id: string; placement: Placement }) {
    const current = surfaces(this.snapshot, this.order, this.generations, preview)
    if (this.handoff) {
      const { id, displayId, resume } = this.handoff
      const tile = current.get(displayId)?.tiles.find((t) => t.id === id)
      if (tile) tile.resume = resume
      this.handoff = undefined
    }
    this.cards.clear()
    for (const [displayId, surface] of current) {
      const display = this.snapshot.displays.find((d) => d.id === displayId)!
      const bounds = display.workArea
      let host = this.hosts.get(displayId)
      const fresh = !host
      if (!host) {
        const win = this.context.create(displayId, bounds)
        host = { win, surface, bounds, measured: new Map() }
        this.hosts.set(displayId, host)
        this.bind(host)
      }
      const { win } = host
      const changed =
        fresh || !equal(host.bounds, bounds) || (!preview && !equal(win.getContentBounds(), bounds))
      if (changed) win.setBounds(bounds)
      const previous = host.surface
      host.bounds = bounds
      host.surface = surface
      for (const tile of surface.tiles) this.cards.set(tile.id, win)
      if (!surface.previewing) {
        for (const [id, r] of host.measured)
          if (!surface.tiles.some((t) => t.id === id && equal(t, r))) host.measured.delete(id)
      }
      const regions = shape(surface)
      if (
        process.platform !== 'darwin' &&
        (fresh || changed || JSON.stringify(regions) !== JSON.stringify(shape(previous)))
      ) {
        // An empty region list would make the entire display hit-testable.
        win.setShape(regions)
      }
      if (!testing && surface.preview && !previous.preview) win.moveTop()
      if (!fresh && JSON.stringify(previous) !== JSON.stringify(surface))
        win.webContents.send('surface', surface)
    }
    for (const [displayId, { win }] of this.hosts) {
      if (current.has(displayId)) continue
      this.hosts.delete(displayId)
      win.destroy()
    }
    if (process.platform === 'darwin') this.trackPointer()
  }

  // macOS does not expose setShape. Keep the display transparent to input
  // between cards without interrupting an active pointer capture.
  private trackPointer() {
    if (!this.hosts.size) return this.close()
    if (this.mouse) return
    const tick = () => {
      const cursor = screen.getCursorScreenPoint()
      for (const host of this.hosts.values()) {
        const { win, bounds, surface } = host
        const local = { x: cursor.x - bounds.x, y: cursor.y - bounds.y }
        const ignore = this.drag
          ? this.drag.start.displayId !== surface.displayId
          : !surface.tiles.some((t) => contains(t, local))
        if (host.ignoring === ignore) continue
        host.ignoring = ignore
        win.setIgnoreMouseEvents(ignore, { forward: true })
      }
    }
    tick()
    this.mouse = setInterval(tick, 16)
  }

  close() {
    clearInterval(this.mouse)
    this.mouse = undefined
  }

  cancel() {
    if (!this.drag) return
    this.drag = undefined
    this.render()
  }

  private bind(host: Host) {
    const { win } = host
    const ipc = win.webContents.ipc
    const valid = (frame: Electron.WebFrameMain | null) =>
      this.context.active() &&
      !win.isDestroyed() &&
      this.hosts.get(host.surface.displayId) === host &&
      frame === win.webContents.mainFrame
    ipc.on('measured', (event, raw) => {
      if (!valid(event.senderFrame) || host.surface.previewing) return
      const result = measurement.safeParse(raw)
      if (!result.success) return
      const boxes = new Map<string, Rect>()
      for (const r of result.data) {
        if (host.surface.tiles.some((t) => t.id === r.id && equal(t, r))) boxes.set(r.id, tileRect(r))
      }
      if (boxes.size !== host.surface.tiles.length) return
      host.measured = boxes
      this.context.report()
    })
    ipc.on('raise-card', (event, cardId) => {
      if (
        !valid(event.senderFrame) ||
        this.drag ||
        this.cards.get(cardId) !== win ||
        this.order.at(-1) === cardId
      )
        return
      this.order = [...this.order.filter((id) => id !== cardId), cardId]
      this.render()
    })
    ipc.on('gesture', (event, raw) => {
      if (!valid(event.senderFrame)) return
      const parsed = gestureSchema.safeParse(raw)
      if (!parsed.success || this.cards.get(parsed.data.id) !== win) return
      const point = parsed.data
      if (point.phase === 'cancel') {
        if (this.drag?.id === point.id) this.cancel()
        return
      }
      if (!testing) Object.assign(point, screen.getCursorScreenPoint())
      if (point.phase === 'start') {
        if (!this.drag) this.drag = begin(this.snapshot, host.surface.displayId, point)
        return
      }
      const drag = this.drag
      if (!drag || drag.id !== point.id || drag.edge !== point.edge) return
      const p = destination(
        drag,
        point,
        this.snapshot.displays,
        testing ? undefined : String(screen.getDisplayNearestPoint(point).id),
      )
      if (!p) return this.cancel()
      if (point.phase === 'preview') {
        this.render({ id: drag.id, placement: p })
        return
      }
      this.drag = undefined
      try {
        if (drag.start.displayId !== p.displayId || !equal(drag.start, p)) {
          this.context.commit({ id: drag.id, placement: p, expectedVersion: drag.version })
          if (drag.start.displayId !== p.displayId)
            this.handoff = { id: drag.id, displayId: p.displayId, resume: point.resume }
        }
      } catch {
        // A concurrent workspace change wins over a stale gesture.
      }
      this.context.reconcile()
    })
    win.on('blur', () => {
      if (this.drag?.start.displayId === host.surface.displayId) this.cancel()
    })
    win.webContents.on('render-process-gone', () => {
      if (!this.context.active() || win.isDestroyed()) return
      this.cancel()
      if (win.isDestroyed()) return
      host.measured.clear()
      win.reload()
    })
  }
}
