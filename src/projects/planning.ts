import type { Project, Todo } from '../model'
import { isActionable } from '../day/plan'
export { taskKey } from '../day/plan'

// Folded projects surface an action that the person can take before a pending handoff.
export function projectNext(tasks: Todo[]) {
  const actionable = tasks.filter(isActionable)
  return (
    actionable.find((task) => task.review) ??
    actionable.find((task) => task.status === 'doing') ??
    actionable[0] ??
    tasks.find((task) => task.status !== 'done')
  )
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
    if (item.status === 'done') group.complete++
    if (
      !match ||
      [item.text, item.nextAction, item.waitingFor, item.description, item.acceptance].some((field) =>
        field?.toLowerCase().includes(match),
      ) ||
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
