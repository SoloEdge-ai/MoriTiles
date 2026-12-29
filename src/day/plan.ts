import { localDay, type Todo } from '../model'
import { allocate, clock, exclude, interval, length, minutes, type Interval } from './intervals'
import { PlanError, planSchema, type DayPlan, type PlanInput, type TaskRef } from './schema'

export { dayPlanSchema, PlanError, planFields, planSchema, sessionSchema } from './schema'
export type { Busy, DayPlan, OrderItem, PlanInput, Session, Slot, TaskRef } from './schema'
export { clock, minutes } from './intervals'

export const taskKey = ({ projectId, id }: TaskRef) => JSON.stringify([projectId, id])
export const isActionable = (task: Todo) =>
  (task.status === 'todo' || task.status === 'doing') && (!task.owner || task.owner === 'me')

export function candidates(tasks: Todo[], date: string): Todo[] {
  const seen = new Set<string>()
  const rank = (task: Todo) => {
    if (task.planned === date) return 0
    if (task.due && task.due <= date) return 1
    if (task.status === 'doing' || task.review) return 2
    return task.planned ? 3 : 4
  }
  return tasks
    .filter((task) => {
      if (!isActionable(task)) return false
      if (task.planned && task.planned > date && (!task.due || task.due > date)) return false
      const key = taskKey(task)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .sort((a, b) => rank(a) - rank(b) || (a.due ?? '9999').localeCompare(b.due ?? '9999'))
}

type Work = { task: TaskRef; left: number | null; minimum: number; deadline: number }

function selected(tasks: Todo[], { date, order }: PlanInput) {
  const byKey = new Map(tasks.map((task) => [taskKey(task), task]))
  const selection = new Map<string, Work>()
  for (const item of order) {
    const key = taskKey(item)
    const task = byKey.get(key)
    if (!task || !isActionable(task) || selection.has(key)) throw new PlanError('task')
    const { projectId, id, due, dueTime } = task
    const left = item.estimate ?? task.estimate ?? null
    const minimum = Math.min(left ?? 1440, item.minSession ?? task.minSession ?? 10)
    let deadline = 1440
    if (due && due < date) deadline = 0
    else if (due === date && dueTime) deadline = minutes(dueTime)
    selection.set(key, { task: { projectId, id }, left, minimum, deadline })
  }
  return selection
}

function availability(plan: DayPlan, now: Date, work: Map<string, Work>) {
  const { date, start, end, busy, sessions, locked } = plan
  const today = localDay(now)
  if (date < today) throw new PlanError('date')
  if (!!start !== !!end || (start && end && start >= end)) throw new PlanError('hours')
  const earliest = date === today ? now.getHours() * 60 + now.getMinutes() : 0
  const from = Math.max(earliest, start ? minutes(start) : 0)
  const to = end ? minutes(end) : 0
  let free: Interval[] = from < to ? [{ from, to }] : []
  for (const event of busy) {
    if (event.start >= event.end) throw new PlanError('busy')
    free = exclude(free, interval(event))
  }
  for (const session of sessions) {
    // Finished sessions already reduced the remaining estimate. Keep their
    // original schedule for history and release any unused minutes.
    const occupied = interval(session)
    if (session.finishedAt) {
      const finish = new Date(session.finishedAt)
      if (localDay(finish) === date)
        occupied.to = Math.max(occupied.from + 1, finish.getHours() * 60 + finish.getMinutes())
    } else {
      const entry = work.get(taskKey(session))
      if (!entry) throw new PlanError('task')
      if (entry.left) entry.left = Math.max(0, entry.left - length(occupied))
    }
    free = exclude(free, occupied)
  }
  for (const lock of locked) {
    const entry = work.get(taskKey(lock))
    if (!entry) throw new PlanError('task')
    if (entry.left === null) throw new PlanError('estimate')
    const slot = interval(lock)
    if (
      length(slot) < entry.minimum ||
      length(slot) > entry.left ||
      slot.to > entry.deadline ||
      !free.some((open) => open.from <= slot.from && slot.to <= open.to)
    )
      throw new PlanError('locked')
    free = exclude(free, slot)
    entry.left -= length(slot)
    sessions.push({ ...lock, locked: true })
  }
  return free
}

export function previewPlan(tasks: Todo[], input: PlanInput, now: Date, previous?: DayPlan): DayPlan {
  const parsed = planSchema.safeParse(input)
  if (!parsed.success) throw new PlanError('input')
  const { busy, locked, ...request } = parsed.data
  const prior = previous?.date === request.date ? previous : undefined
  const history = prior?.sessions ?? []
  // A timed revision inherits existing commitments unless the caller explicitly
  // replaces them. A list-only proposal intentionally releases future slots.
  const earliest = request.date === localDay(now) ? clock(now.getHours() * 60 + now.getMinutes()) : '00:00'
  const pending = history
    .filter((s) => s.locked && !s.startedAt && !s.finishedAt && s.start >= earliest)
    .map(({ projectId, id, start, end }) => ({ projectId, id, start, end }))
  const plan: DayPlan = {
    ...request,
    busy: busy ?? (request.start && prior ? prior.busy.map((slot) => ({ ...slot })) : []),
    locked: locked ?? (request.start ? pending : []),
    sessions: history.filter((s) => s.startedAt || s.finishedAt).map((s) => ({ ...s })),
    unscheduled: [],
  }
  const work = selected(tasks, plan)
  let free = availability(plan, now, work)
  for (const { task, left, minimum, deadline } of work.values()) {
    if (left === 0) continue
    if (left === null || !plan.end) {
      plan.unscheduled.push({ ...task, minutes: left, reason: left === null ? 'estimate' : 'availability' })
      continue
    }
    let remaining = left
    for (const slot of allocate(free, left, minimum, deadline)) {
      plan.sessions.push({ ...task, start: clock(slot.from), end: clock(slot.to) })
      free = exclude(free, slot)
      remaining -= length(slot)
    }
    if (remaining > 0) {
      const reason = deadline < minutes(plan.end) ? 'deadline' : free.length ? 'continuity' : 'capacity'
      plan.unscheduled.push({ ...task, minutes: remaining, reason })
    }
  }
  plan.sessions.sort((a, b) => a.start.localeCompare(b.start))
  return plan
}
