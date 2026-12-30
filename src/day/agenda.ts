import { forDay, localDay, type Snapshot, type Todo } from '../model'
import { isActionable, taskKey, type DayPlan } from './plan'

export function agenda(tasks: Todo[], date: string, plans: DayPlan[]) {
  const plan = plans.find((p) => p.date === date)
  const byId = new Map(tasks.map((t) => [taskKey(t), t]))
  const ordered = new Map<string, Todo>()
  const listed = forDay(tasks, date)
  // Keep overdue work visible even when a separate daily order exists.
  for (const item of listed)
    if (item.due && item.due < date && item.status !== 'done') ordered.set(taskKey(item), item)
  for (const item of plan?.order ?? []) {
    const key = taskKey(item)
    const t = byId.get(key)
    if (t && isActionable(t)) ordered.set(key, t)
  }
  for (const t of listed) ordered.set(taskKey(t), t)
  for (const t of tasks)
    if (t.status === 'waiting' && t.followUp && t.followUp <= date) ordered.set(taskKey(t), t)
  return [...ordered.values()]
}

// Carry-over is a view of the original tasks, never a new work date or a reservation.
export function carryOver(tasks: Todo[], date: string, today: Todo[]) {
  const onAgenda = new Set(today.map(taskKey))
  return tasks
    .filter(
      (item) => item.planned && item.planned < date && isActionable(item) && !onAgenda.has(taskKey(item)),
    )
    .sort(
      (a, b) =>
        Number(b.status === 'doing') - Number(a.status === 'doing') ||
        b.planned!.localeCompare(a.planned!) ||
        (a.due ?? '9999').localeCompare(b.due ?? '9999'),
    )
}

// Keep an active session in front even if another one becomes due.
export function focusFor(today: Todo[], plan: DayPlan | undefined, time: string) {
  const open = today.filter(isActionable)
  const slots = plan?.sessions ?? []
  const active = slots.find((s) => s.startedAt && !s.finishedAt)
  const next = active ?? slots.find((s) => !s.finishedAt && s.end > time)
  const event = plan?.busy.filter((b) => b.end > time).sort((a, b) => a.start.localeCompare(b.start))[0]
  const scheduled = new Set(slots.map(taskKey))
  const overflow = new Set(plan?.unscheduled.map(taskKey))
  const fallback = open.find(
    (t) =>
      (!scheduled.has(taskKey(t)) || overflow.has(taskKey(t))) &&
      (!plan || plan.order.some((o) => taskKey(o) === taskKey(t)) || t.planned === plan.date),
  )
  const current = next && open.find((t) => taskKey(t) === taskKey(next))
  const busy = !!event && event.start <= time && !active
  return { task: current ?? (busy ? undefined : fallback), session: current ? next : undefined, event, busy }
}

export function reminderAt(s: Snapshot, now: Date) {
  const day = localDay(now)
  if (s.date !== day) return
  const time = now.toTimeString().slice(0, 5)
  const plan = s.plans.find((p) => p.date === day)
  const { session } = focusFor(s.today, plan, time)
  const end = !!session?.startedAt
  if (!session || time !== (end ? session.end : session.start)) return
  return { key: JSON.stringify([day, time]), end }
}
