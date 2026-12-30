import type { TaskPatch } from '../actions'
import { isClosed, type Status, type Todo } from '../model'

// A progress report or project move must leave untouched scheduling decisions intact.
export function taskPatch(data: FormData, item?: Todo): TaskPatch {
  const field = (key: string) => String(data.get(key) ?? '').trim() || null
  const destination = field('project')!
  const patch: TaskPatch = {
    projectId: item?.projectId ?? destination,
    id: item?.id ?? crypto.randomUUID(),
  }
  if (item && destination !== item.projectId) patch.moveTo = destination
  const text = field('text')!
  if (text !== item?.text.replace(/[\r\n]/g, '').trim()) patch.text = text
  const status = field('stage') as Status
  if (status !== (item?.status ?? 'todo')) patch.status = status
  const owner = field('owner') as Todo['owner']
  if (
    owner !== (item?.owner ?? 'me') ||
    (item?.status === 'waiting' && patch.status && !isClosed(patch.status))
  )
    patch.owner = owner
  if (!isClosed(status) && data.has('review') !== !!item?.review) patch.review = data.has('review')

  for (const key of [
    'description',
    'acceptance',
    'nextAction',
    'waitingFor',
    'followUp',
    'planned',
    'due',
    'dueTime',
  ] as const) {
    if (!data.has(key)) continue
    const value = field(key)
    if (value !== (item?.[key]?.replace(/\r\n?/g, '\n') ?? null)) patch[key] = value
  }
  for (const key of ['estimate', 'minSession'] as const) {
    if (!data.has(key)) continue
    const minutes = Number(field(key)) || null
    if (minutes !== (item?.[key] ?? null)) patch[key] = minutes
  }
  const summary = field('summary')
  if (summary) {
    patch.progress = { eventId: crypto.randomUUID(), summary, source: 'me', url: field('url') ?? undefined }
  }
  return patch
}
