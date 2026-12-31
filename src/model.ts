import { z } from 'zod'
import type { DayPlan } from './day/plan'

export const INBOX = '__inbox__'
export const boardStatuses = ['todo', 'doing', 'waiting', 'done'] as const
export const statuses = [...boardStatuses, 'canceled'] as const
export type Status = (typeof statuses)[number]
export const isClosed = (status: Status): status is 'done' | 'canceled' =>
  status === 'done' || status === 'canceled'
export const referenceUrl = z
  .string()
  .max(2048)
  .url()
  .refine((value) => {
    if (!URL.canParse(value)) return false
    const u = new URL(value)
    return u.protocol === 'https:' && !u.username && !u.password
  }, 'Invalid HTTPS reference')

export const id = z.string().trim().min(1).max(100)
export const title = z.string().trim().min(1).max(100)
export const version = z.number().int().nonnegative()
export const projectSchema = z.object({ id, title, expectedVersion: version.optional() }).strict()
export const editorSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('project'), pin: z.boolean() }).strict(),
  z
    .object({
      type: z.literal('task'),
      projectId: id.optional(),
      taskId: id.optional(),
      today: z.boolean().optional(),
    })
    .strict(),
])
export type EditorTarget = z.infer<typeof editorSchema>
export const placement = z
  .object({
    displayId: id,
    x: z.number().int(),
    y: z.number().int(),
    width: z.number().int().min(260).max(8192),
    height: z.number().int().min(130).max(8192),
  })
  .strict()
export const cardKinds = ['project', 'today', 'clock', 'weather', 'photos'] as const
export const widgetFields = {
  id,
  kind: z.enum(cardKinds).optional(),
  title: title.optional(),
  projectId: id.optional(),
  placement: placement.optional(),
  visible: z.boolean().optional(),
  locked: z.boolean().optional(),
  remove: z.boolean().optional(),
  expectedVersion: version.optional(),
}
const progressSchema = z
  .object({
    eventId: id,
    summary: z.string().trim().min(1).max(2000),
    source: title.optional(),
    url: referenceUrl.optional(),
  })
  .strict()
const note = z.string().trim().max(1000).nullish()
const duration = z.number().int().min(1).max(1440).nullish()
export const taskFields = {
  projectId: id,
  id,
  text: z.string().trim().min(1).max(1000).optional(),
  planned: z.iso.date().nullish(),
  due: z.iso.date().nullish(),
  dueTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullish(),
  status: z.enum(statuses).optional(),
  description: z.string().trim().max(8000).nullish(),
  acceptance: z.string().trim().max(8000).nullish(),
  nextAction: note,
  waitingFor: note,
  owner: z.enum(['me', 'agent', 'other']).nullish(),
  review: z.boolean().nullish(),
  followUp: z.iso.date().nullish(),
  estimate: duration,
  minSession: duration,
  moveTo: id.optional(),
  progress: progressSchema.optional(),
  expectedVersion: version.optional(),
}
export const layoutFields = {
  moves: z.array(z.object({ id, placement }).strict()).min(1).max(200),
  commit: z.boolean().default(false),
  expectedVersion: version.optional(),
  topology: z.string().max(100).optional(),
}
export const undoFields = { undoId: id, expectedVersion: version }
export const widgetSchema = z.object(widgetFields).strict()
export const taskSchema = z.object(taskFields).strict()
export const layoutSchema = z.object(layoutFields).strict()
export const undoSchema = z.object(undoFields).strict()
export type Placement = z.infer<typeof placement>
export type Rect = { x: number; y: number; width: number; height: number }
export type Monitor = {
  id: string
  primary: boolean
  scale: number
  rotation: number
  orientation: string
  bounds: Rect
  workArea: Rect
  pixels: Rect
  workPixels: Rect
}
export type Todo = {
  id: string
  projectId: string
  text: string
  status: Status
  resumeStatus?: Exclude<Status, 'done' | 'canceled'>
  description?: string
  acceptance?: string
  nextAction?: string
  waitingFor?: string
  followUp?: string
  owner?: 'me' | 'agent' | 'other'
  review?: boolean
  estimate?: number
  minSession?: number
  history?: (z.output<typeof progressSchema> & { at: string; source: string })[]
  planned: string | null
  due: string | null
  dueTime: string | null
}
export type Project = { id: string; title: string }
export type Card = {
  id: string
  kind: (typeof cardKinds)[number]
  title: string
  projectId?: string
  visible: boolean
  locked: boolean
  home: Placement
  temporary?: Placement
}
// The private album key survives undo, but is never part of a shared card.
export type StoredCard = Card & { albumKey?: string }
export type Data = { projects: Project[]; tasks: Todo[]; widgets: StoredCard[]; plans: DayPlan[] }
export type Resolved = Omit<Card, 'temporary'> & {
  target: Placement | null
  temporary: boolean
  measured: Rect | null
  measuredAt: string | null
}
export type Snapshot = Omit<Data, 'widgets'> & {
  version: number
  undoId: string | null
  displays: Monitor[]
  widgets: Resolved[]
  live: boolean
  topology: string
  today: Todo[]
  carryOver: Todo[]
  date: string
}
export type Lang = 'en' | 'zh-CN'
export type Mode = 'manual' | 'notify' | 'automatic'
export type Settings = {
  language: Lang
  mode: Mode
  reminders?: boolean
  shortcut: string
  showManagerAtLogin?: boolean
}
export type Update = {
  state: 'idle' | 'checking' | 'available' | 'latest' | 'error' | 'downloading' | 'ready'
  version?: string
}
export type OwnedEditor = EditorTarget | { type: 'photos'; cardId: string }
export type View = {
  surface?: import('./card-geometry').Surface
  photoEditing: string[]
  startAtLogin?: boolean
  editor?: OwnedEditor
  shortcutActive: boolean
  raised: boolean
  snapshot: Snapshot
  settings: Settings
  update: Update
  backups: string[]
  release: string
  windows: boolean
}

export function localDay(date = new Date()) {
  const two = (n: number) => String(n).padStart(2, '0')
  return [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join('-')
}
export function forDay(tasks: Todo[], day: string) {
  return tasks
    .filter((t) => {
      if (t.status === 'canceled') return false
      if (t.planned === day) return true
      if (t.status === 'done') return t.due === day && !t.planned
      return !!t.due && t.due <= day
    })
    .sort(
      (a, b) =>
        Number(a.status === 'done') - Number(b.status === 'done') ||
        (a.due ?? '9999').localeCompare(b.due ?? '9999') ||
        (a.dueTime ?? '99').localeCompare(b.dueTime ?? '99'),
    )
}
export function globalRect(p: Placement, d: Monitor): Rect {
  return { x: d.workArea.x + p.x, y: d.workArea.y + p.y, width: p.width, height: p.height }
}
// A native move reports a rounded window rectangle. Only its origin belongs to the move.
export function moved(start: Placement, origin: Pick<Rect, 'x' | 'y'>, display: Monitor): Placement {
  const area = display.workArea
  const width = Math.min(start.width, area.width)
  const height = Math.min(start.height, area.height)
  const x = Math.max(0, Math.min(origin.x - area.x, area.width - width))
  const y = Math.max(0, Math.min(origin.y - area.y, area.height - height))
  if (
    start.displayId === display.id &&
    x === start.x &&
    y === start.y &&
    width === start.width &&
    height === start.height
  )
    return start
  return { displayId: display.id, x, y, width, height }
}
export function overlaps(a: Placement, b: Placement) {
  return (
    a.displayId === b.displayId &&
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  )
}
export function fits(p: Placement, displays: Monitor[]) {
  const d = displays.find((d) => d.id === p.displayId)
  return (
    !!d && p.x >= 0 && p.y >= 0 && p.x + p.width <= d.workArea.width && p.y + p.height <= d.workArea.height
  )
}
export function space(
  displays: Monitor[],
  used: Placement[],
  width: number,
  height: number,
): Placement | null {
  for (const d of displays) {
    const others = used.filter((a) => a.displayId === d.id)
    const xs = [24, ...others.map((p) => p.x + p.width + 16), 0, ...others.map((p) => p.x + p.width)]
    const ys = [24, ...others.map((p) => p.y + p.height + 16), 0, ...others.map((p) => p.y + p.height)]
    for (const y of new Set(ys))
      for (const x of new Set(xs)) {
        const p = { displayId: d.id, x, y, width, height }
        if (fits(p, [d]) && !others.some((a) => overlaps(a, p))) return p
      }
  }
  return null
}
// Reserve every available home before looking for temporary space.
export function resolve(cards: Card[], displays: Monitor[]): Resolved[] {
  const used = cards.filter((c) => c.visible && fits(c.home, displays)).map((c) => c.home)
  return cards.map(({ temporary: away, ...card }) => {
    const temporary = !fits(card.home, displays)
    let target: Placement | null = card.visible ? card.home : null
    if (target && temporary) {
      target =
        away && fits(away, displays) && !used.some((p) => overlaps(p, away))
          ? away
          : space(displays, used, card.home.width, card.home.height)
      if (target) used.push(target)
    }
    return { ...card, target, temporary, measured: null, measuredAt: null }
  })
}
