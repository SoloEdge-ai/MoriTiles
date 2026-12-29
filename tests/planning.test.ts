import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  groupTasks,
  stageOf,
  stagePatch,
  taskKey,
  dayNumber,
  dayText,
  schedule,
} from '../src/projects/planning'
import type { Todo } from '../src/model'

const task: Todo = {
  id: 'test',
  projectId: 'one',
  text: 'Plan a visit',
  done: false,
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
  const other = { ...task, projectId: 'two', done: true }
  const tasks = [task, other, { ...task, id: 'extra', text: 'Review notes', done: true }]
  assert.notEqual(taskKey(task), taskKey(other))
  assert.equal(groupTasks(projects, tasks, '', '').length, 3)
  assert.equal(groupTasks(projects, tasks, '', 'SECOND')[0].project.id, 'two')
  const [group] = groupTasks(projects, tasks, 'one', 'visit')
  assert.deepEqual(group.tasks, [task])
  assert.equal(group.total, 2)
  assert.equal(group.complete, 1)
  for (const stage of ['doing', 'done', 'todo'] as const)
    assert.equal(stageOf({ ...other, ...stagePatch(stage) }), stage)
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
