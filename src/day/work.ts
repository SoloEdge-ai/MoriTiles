import { z } from 'zod'
import { id, localDay, version, type Data, type Todo } from '../model'
import { isActionable, minutes, taskKey, type DayPlan, type Session } from './plan'

export const workFields = {
  date: z.iso.date(),
  projectId: id,
  id,
  start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  action: z.enum(['start', 'finish']),
  expectedVersion: version,
  nextAction: z.string().trim().min(1).max(1000).optional(),
}
export const workSchema = z.strictObject(workFields)

export function settle(task: Todo, slot: Session, now: Date) {
  if (!slot.startedAt || slot.finishedAt) throw Error('Session is not running')
  slot.finishedAt = now.toISOString()
  // An estimate is remaining effort. Consuming the last minute never completes a task.
  const used = Math.max(0, Math.round((now.getTime() - Date.parse(slot.startedAt)) / 60000))
  if (task.estimate && used) {
    if (task.estimate > used) task.estimate -= used
    else delete task.estimate
  }
}

// Retain real work, but never advertise an invalid reservation after an edit.
export function reconcile(plan: DayPlan, task: Todo, now: Date) {
  const key = taskKey(task)
  const item = plan.order.find((t) => taskKey(t) === key)
  if (!item) return
  const time = plan.date === localDay(now) ? now.toTimeString().slice(0, 5) : '00:00'
  const min = Math.min(task.minSession ?? 10, task.estimate ?? 1440)
  let left = task.estimate ?? 0
  let conflict = false
  plan.sessions = plan.sessions.filter((slot) => {
    if (taskKey(slot) !== key || slot.finishedAt) return true
    const length = minutes(slot.end) - minutes(slot.start)
    const late =
      task.due &&
      (plan.date > task.due || (plan.date === task.due && task.dueTime && slot.end > task.dueTime))
    if (!slot.startedAt && (length > left || length < min || slot.end <= time || late)) {
      conflict = true
      return false
    }
    left = Math.max(0, left - length)
    return true
  })
  plan.locked = plan.locked.filter(
    (r) =>
      taskKey(r) !== key ||
      plan.sessions.some((s) => taskKey(s) === key && s.start === r.start && !s.startedAt),
  )
  item.estimate = task.estimate
  item.minSession = task.minSession
  plan.unscheduled = plan.unscheduled.filter((r) => taskKey(r) !== key)
  if (left || (!task.estimate && conflict)) {
    plan.unscheduled.push({
      id: task.id,
      projectId: task.projectId,
      minutes: left || null,
      reason: !left
        ? 'estimate'
        : !plan.start
          ? 'availability'
          : task.due && task.due <= plan.date
            ? 'deadline'
            : 'capacity',
    })
  }
}

export function work(data: Data, p: z.infer<typeof workSchema>, now: Date) {
  const key = taskKey(p)
  const plan = data.plans.find((a) => a.date === p.date)
  const slot = plan?.sessions.find((b) => taskKey(b) === key && b.start === p.start)
  const task = data.tasks.find((t) => taskKey(t) === key)
  if (!plan || !slot || !task || slot.finishedAt) throw Error('Unavailable session')
  if (p.action === 'start') {
    const time = now.toTimeString().slice(0, 5)
    if (p.date !== localDay(now) || time < slot.start || time >= slot.end || !isActionable(task))
      throw Error('Outside the available session')
    if (data.plans.some((a) => a.sessions.some((b) => b.startedAt && !b.finishedAt)))
      throw Error('Finish the running session first')
    slot.startedAt = now.toISOString()
    task.status = 'doing'
    return
  }
  settle(task, slot, now)
  for (const day of data.plans) if (day.date >= localDay(now)) reconcile(day, task, now)
  if (p.nextAction) {
    task.nextAction = p.nextAction
    task.history = [
      ...(task.history ?? []),
      { eventId: 'session-' + slot.startedAt, at: slot.finishedAt!, source: 'me', summary: p.nextAction },
    ]
  }
}

export function saveDay(data: Data, plan: DayPlan) {
  const index = data.plans.findIndex((a) => a.date === plan.date)
  const selected = new Map(plan.order.map((r) => [taskKey(r), r]))
  const previous = data.plans[index]
  if (previous && previous.sessions.some((s) => s.startedAt && !s.finishedAt && !selected.has(taskKey(s))))
    throw Error('Finish the running session first')
  for (const t of data.tasks) {
    const item = selected.get(taskKey(t))
    if (item) {
      if (!t.planned || t.planned < plan.date) t.planned = plan.date
      if (item.estimate !== undefined) t.estimate = item.estimate
      if (item.minSession !== undefined) t.minSession = item.minSession
    } else if (t.planned === plan.date && isActionable(t)) t.planned = null
  }
  if (index < 0) data.plans.push(plan)
  else data.plans[index] = plan
}
