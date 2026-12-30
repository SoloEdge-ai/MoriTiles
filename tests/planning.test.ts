import { test } from 'node:test'
import assert from 'node:assert/strict'
import { groupTasks, projectNext, taskKey, dayNumber, dayText, schedule } from '../src/projects/planning'
import { boardStatuses, INBOX, statuses, type Todo } from '../src/model'
import { projectName, stageLabels, taskHint } from '../src/projects/task-text'
import { taskPatch } from '../src/projects/task-draft'

const task: Todo = {
  id: 'test',
  projectId: 'one',
  text: 'Plan a visit',
  status: 'todo',
  due: null,
  planned: null,
  dueTime: null,
}
test('project scope, search, progress and card identity are independent', () => {
  const projects = [
    { id: 'one', title: 'First' },
    { id: 'two', title: 'Second' },
    { id: 'empty', title: 'Empty' },
  ]
  const other: Todo = { ...task, projectId: 'two', status: 'done' }
  const tasks: Todo[] = [task, other, { ...task, id: 'extra', text: 'Review notes', status: 'done' }]
  assert.notEqual(taskKey(task), taskKey(other))
  assert.equal(groupTasks(projects, tasks, '', '').length, 3)
  assert.equal(groupTasks(projects, tasks, '', 'SECOND')[0].project.id, 'two')
  const [group] = groupTasks(projects, tasks, 'one', 'visit')
  assert.deepEqual(group.tasks, [task])
  assert.equal(group.total, 2)
  assert.equal(group.complete, 1)
})
test('a folded project prioritizes actionable reviews, keeps waiting work visible and counts outcomes', () => {
  const waiting: Todo = {
    ...task,
    id: 'wait',
    status: 'waiting',
    waitingFor: 'Venue quote',
    owner: 'other',
    followUp: '2028-03-02',
  }
  const review: Todo = {
    ...task,
    id: 'review',
    status: 'doing',
    review: true,
    nextAction: 'Check prices',
    acceptance: 'Within budget',
    description: 'Find a room',
  }
  const assigned: Todo = { ...task, id: 'assigned', owner: 'agent', status: 'doing' }
  const done: Todo = { ...task, id: 'done', status: 'done' }
  const tasks = [waiting, assigned, done, task, review]
  assert.equal(projectNext(tasks), review)
  assert.equal(projectNext([waiting, assigned, task]), task)
  assert.equal(projectNext([done, waiting]), waiting)
  assert.equal(projectNext([done]), undefined)
  const projects = [{ id: task.projectId, title: 'Visit' }]
  for (const term of ['room', 'BUDGET', 'prices']) {
    const [group] = groupTasks(projects, tasks, '', term)
    assert.deepEqual(group.tasks, [review])
    assert.equal(group.complete, 1)
    assert.equal(group.total, 5)
  }
  assert.deepEqual(groupTasks(projects, tasks, '', 'quote')[0].tasks, [waiting])
  const english = (en: string) => en
  assert.deepEqual(boardStatuses, ['todo', 'doing', 'waiting', 'done'])
  assert.deepEqual(Object.keys(stageLabels(english)), statuses)
  assert.equal(stageLabels(english).canceled, 'Canceled')
  assert.equal(projectName({ id: INBOX, title: 'Unassigned' }, english), 'Inbox')
  assert.equal(taskHint(review, english), 'Ready for my review · Check prices')
  assert.equal(taskHint(waiting, english), 'Follow up 2028-03-02 · Venue quote')
  assert.equal(taskHint(done, english), '')
})
test('a schedule spans civil days, with single dates, unscheduled tasks and inverted dates preserved', () => {
  const day = dayNumber('2028-02-28')
  assert.equal(dayText(day + 2), '2028-03-01')
  assert.equal(schedule(task, day, 7), null)
  assert.equal(schedule({ ...task, due: '2028-02-29' }, day, 7)?.span, 1)
  assert.equal(schedule({ ...task, planned: '2028-03-07' }, day, 7)?.after, true)
  assert.equal(schedule({ ...task, due: '2028-02-27' }, day, 7)?.before, true)
  assert.equal(schedule({ ...task, planned: '2028-02-29', due: '2028-02-28' }, day, 7)?.reversed, true)
  assert.equal(schedule({ ...task, planned: '2028-02-20', due: '2028-03-12' }, day, 7)?.span, 7)
  assert.equal(schedule({ ...task, planned: '2028-02-28', due: '2028-02-28' }, day, 7)?.span, 1)
})

test('task drafts distinguish untouched fields, clears, moves and progress', () => {
  const fields = new FormData()
  fields.set('text', task.text)
  fields.set('project', INBOX)
  fields.set('stage', 'todo')
  fields.set('owner', 'me')
  fields.set('planned', '')
  fields.set('due', '')
  fields.set('estimate', '')
  const capture = taskPatch(fields)
  assert.deepEqual(capture, { projectId: INBOX, id: capture.id, text: task.text })
  const existing: Todo = {
    ...task,
    projectId: INBOX,
    planned: '2028-03-05',
    due: '2028-03-09',
    dueTime: '17:00',
    nextAction: 'Check\r\nrequirements',
    estimate: 45,
  }
  fields.set('planned', existing.planned!)
  fields.set('due', existing.due!)
  fields.set('dueTime', existing.dueTime!)
  fields.set('estimate', String(existing.estimate))
  fields.set('nextAction', 'Check\nrequirements')
  const key = { projectId: INBOX, id: task.id }
  assert.deepEqual(taskPatch(fields, existing), key)
  fields.set('project', task.projectId)
  fields.set('planned', '')
  fields.set('estimate', '')
  fields.set('stage', 'waiting')
  fields.set('owner', 'agent')
  fields.set('waitingFor', 'Check results')
  fields.set('followUp', '2028-03-07')
  fields.set('summary', 'Prepared draft')
  fields.set('url', 'https://example.org/report')
  const { progress, ...patch } = taskPatch(fields, existing)
  assert.deepEqual(patch, {
    ...key,
    moveTo: task.projectId,
    planned: null,
    estimate: null,
    status: 'waiting',
    owner: 'agent',
    waitingFor: 'Check results',
    followUp: '2028-03-07',
  })
  assert.ok(progress?.eventId)
  assert.equal(progress.summary, 'Prepared draft')
  assert.equal(progress.url, 'https://example.org/report')
})
