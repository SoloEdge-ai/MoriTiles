import { INBOX, isClosed, localDay, type Data, type Todo } from './model'
import type { TaskPatch } from './actions'
import { isActionable, taskKey } from './day/plan'
import { reconcile, settle } from './day/work'

// Both current state and the previous (undo) image cross this boundary once.
export function upgradeTasks(state: string): string {
  type Legacy = Omit<Todo, 'status'> & { started?: boolean; done: boolean }
  const data: Omit<Data, 'tasks' | 'plans'> & { tasks: Legacy[] } = JSON.parse(state)
  const projects = new Set(data.projects.map((p) => p.id))
  let replacement = INBOX
  for (let i = 1; projects.has(replacement); i++) replacement = 'inbox-' + i
  if (replacement !== INBOX) {
    for (const project of data.projects) if (project.id === INBOX) project.id = replacement
    for (const item of [...data.tasks, ...data.widgets])
      if (item.projectId === INBOX) item.projectId = replacement
  }
  const tasks: Todo[] = data.tasks.map(({ started, done, ...item }) => ({
    ...item,
    status: done ? 'done' : started ? 'doing' : 'todo',
    ...(done && started ? { resumeStatus: 'doing' as const } : {}),
  }))
  return JSON.stringify({ ...data, tasks, plans: [] })
}

export function duplicateReport(data: Data, p: TaskPatch) {
  if (!p.progress) return false
  const task = data.tasks.find((t) => taskKey(t) === taskKey(p))
  const entry = task?.history?.find((h) => h.eventId === p.progress?.eventId)
  if (!entry) return false
  if (
    entry.summary !== p.progress.summary ||
    entry.url !== p.progress.url ||
    entry.source !== (p.progress.source ?? 'me')
  )
    throw Error('Conflicting event ID')
  return true
}

export function editTask(data: Data, p: TaskPatch, now: Date) {
  const projectId = p.moveTo ?? p.projectId
  if (![p.projectId, projectId].every((id) => id === INBOX || data.projects.some((x) => x.id === id)))
    throw Error('Unknown project')
  const key = taskKey(p)
  const index = data.tasks.findIndex((t) => taskKey(t) === key)
  const old = data.tasks[index]
  if (p.moveTo && (!old || data.tasks.some((t) => t.id === p.id && t.projectId === p.moveTo && t !== old)))
    throw Error('Invalid move or duplicate task ID')
  const text = p.text ?? old?.text
  if (!text) throw Error('New tasks require text')
  if (p.progress && p.expectedVersion === undefined)
    throw Error('Conflict: progress requires expectedVersion')
  if (p.progress && old && isClosed(old.status) && p.status && !isClosed(p.status))
    throw Error('Reopen the task separately before reporting new work')
  const status = p.status ?? old?.status ?? 'todo'
  const task: Todo = {
    ...(old ?? { planned: null, due: null, dueTime: null }),
    projectId,
    id: p.id,
    text,
    status,
  }
  if (old && old.status !== status) {
    if (isClosed(status)) task.resumeStatus = isClosed(old.status) ? (old.resumeStatus ?? 'todo') : old.status
    else {
      delete task.resumeStatus
      if (status !== 'doing') delete task.review
      if (status !== 'waiting') {
        delete task.waitingFor
        delete task.followUp
        if (old.status === 'waiting') delete task.owner
      }
    }
  }
  if (p.due === null) task.dueTime = null
  for (const field of ['planned', 'due', 'dueTime'] as const)
    if (p[field] !== undefined) task[field] = p[field]
  if (task.dueTime && !task.due) throw Error('A due time requires a due date')
  for (const field of [
    'description',
    'acceptance',
    'nextAction',
    'waitingFor',
    'followUp',
    'owner',
    'review',
    'estimate',
    'minSession',
  ] as const) {
    const value = p[field]
    if (value === undefined) continue
    if (value === null || value === '' || value === false) delete task[field]
    else Object.assign(task, { [field]: value })
  }
  if (p.progress) {
    task.history = [
      ...(task.history ?? []),
      { ...p.progress, source: p.progress.source ?? 'me', at: now.toISOString() },
    ]
  }
  if (index < 0) data.tasks.push(task)
  else data.tasks[index] = task
  // A handoff or a move invalidates only unperformed reservations, never work history.
  const today = localDay(now)
  for (const plan of data.plans) {
    const match = (item: { projectId: string; id: string }) => taskKey(item) === key
    const movedDay = !!old && old.planned !== task.planned && old.planned === plan.date
    const stop = !isActionable(task) || (movedDay && plan.date >= today)
    const remove = plan.date >= today && stop
    for (const session of plan.sessions) {
      if (match(session) && session.startedAt && !session.finishedAt && stop) {
        settle(task, session, now)
        if (p.estimate !== undefined) task.estimate = p.estimate ?? undefined
      }
    }
    if (remove) {
      plan.order = plan.order.filter((r) => !match(r))
      plan.unscheduled = plan.unscheduled.filter((r) => !match(r))
      plan.sessions = plan.sessions.filter((r) => r.startedAt || !match(r))
      plan.locked = plan.locked.filter((r) => !match(r))
    }
    if (projectId !== p.projectId)
      for (const ref of [...plan.sessions, ...plan.order, ...plan.unscheduled, ...plan.locked])
        if (match(ref)) ref.projectId = projectId
    if (
      !remove &&
      plan.date >= today &&
      old &&
      (old.estimate !== task.estimate ||
        old.minSession !== task.minSession ||
        old.due !== task.due ||
        old.dueTime !== task.dueTime)
    )
      reconcile(plan, task, now)
  }
}
