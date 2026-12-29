import type { Project, Todo } from '../model'

export const stages = ['todo', 'doing', 'done'] as const
export type Stage = (typeof stages)[number]
export const taskKey = (item: Todo) => JSON.stringify([item.projectId, item.id])
export function stageOf(task: Todo): Stage {
  return task.done ? 'done' : task.started ? 'doing' : 'todo'
}
export function stagePatch(stage: Stage) {
  return stage === 'done' ? { done: true } : { done: false, started: stage === 'doing' }
}

export type Group = { project: Project; tasks: Todo[]; total: number; complete: number }
export function groupTasks(projects: Project[], tasks: Todo[], scope: string, query: string) {
  const groups = new Map<string, Group>()
  for (const project of projects) {
    if (!scope || scope === project.id) groups.set(project.id, { project, tasks: [], total: 0, complete: 0 })
  }
  const match = query.trim().toLowerCase()
  for (const item of tasks) {
    const group = groups.get(item.projectId)
    if (!group) continue
    group.total++
    if (item.done) group.complete++
    if (
      !match ||
      item.text.toLowerCase().includes(match) ||
      group.project.title.toLowerCase().includes(match)
    )
      group.tasks.push(item)
  }
  return Array.from(groups.values()).filter(
    (group) => !match || group.tasks.length || group.project.title.toLowerCase().includes(match),
  )
}

// Work with civil dates. A day remains one column across local daylight saving transitions.
const day = 86400000
export const dayNumber = (date: string) => Date.parse(date + 'T00:00:00Z') / day
export const dayText = (value: number) => new Date(value * day).toISOString().slice(0, 10)
export function schedule(task: Todo, first: number, count: number) {
  const plan = task.planned ? dayNumber(task.planned) : null
  const due = task.due ? dayNumber(task.due) : null
  if (plan === null && due === null) return null
  const from = plan ?? due!
  const to = due ?? plan!
  const left = Math.min(from, to),
    right = Math.max(from, to)
  const last = first + count - 1
  return {
    plan,
    due,
    reversed: from > to,
    before: right < first,
    after: left > last,
    start: Math.max(left - first, 0),
    span: Math.max(0, Math.min(last, right) - Math.max(first, left) + 1),
  }
}
