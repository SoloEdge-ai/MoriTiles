import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Workspace } from '../src/workspace'
import { INBOX } from '../src/model'
import { focusFor, reminderAt } from '../src/day/agenda'
import { candidates, taskKey } from '../src/day/plan'
import { dayNumber } from '../src/day/dates'
import { groupTasks, projectNext } from '../src/projects/planning'

const yesterday = '2028-03-11',
  today = '2028-03-12',
  tomorrow = '2028-03-13'
const one = { projectId: INBOX, id: 'shared' }
const two = { projectId: 'team', id: 'shared' }
function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'MoriTiles-test-'))
  let now = new Date(2028, 2, 11, 21, 0)
  const open = () =>
    new Workspace(
      dir,
      () => [],
      () => new Date(now),
    )
  const ws = open()
  t.after(() => {
    ws.close()
    rmSync(dir, { recursive: true, force: true })
  })
  ws.createProject({ id: 'team', title: 'Team' })
  const nextDay = () => {
    now = new Date(2028, 2, 12, 0, 5)
  }
  return { ws, open, nextDay }
}
test('midnight exposes unfinished work without writing, rescheduling or changing undo', (t) => {
  const { ws, open, nextDay } = fixture(t)
  ws.task({ ...one, text: 'Errand', planned: yesterday, estimate: 5 })
  ws.task({ ...two, text: 'Continue the draft', planned: yesterday, status: 'doing', estimate: 40 })
  const before = ws.read()
  assert.deepEqual(before.carryOver, [])
  nextDay()
  const s = ws.read()
  assert.deepEqual(s.today, [])
  assert.equal(s.version, before.version)
  assert.equal(s.undoId, before.undoId)
  assert.deepEqual(s.tasks, before.tasks)
  assert.deepEqual(s.carryOver.map(taskKey), [taskKey(two), taskKey(one)])
  assert.equal(focusFor(s.today, undefined, '09:00').task, undefined)
  assert.equal(reminderAt(s, new Date(2028, 2, 12, 9, 0)), undefined)
  const other = open()
  try {
    assert.deepEqual(other.read().carryOver, s.carryOver)
  } finally {
    other.close()
  }
  assert.equal(dayNumber(tomorrow) - dayNumber(yesterday), 2)
})

test('due items and follow-ups appear once, while waiting, canceled and delegated work stay out of carry-over', (t) => {
  const { ws, nextDay } = fixture(t)
  ws.task({ ...one, text: 'Due tomorrow', planned: yesterday, due: tomorrow })
  const add = (id: string, props: Record<string, unknown>) =>
    ws.task({ projectId: 'team', id, text: id, planned: yesterday, ...props })
  add('now', { planned: today })
  add('late', { due: yesterday })
  add('due', { due: today })
  add('unplanned', { planned: null })
  add('future', { planned: tomorrow })
  add('review', { status: 'doing', review: true })
  add('wait', { status: 'waiting' })
  add('handoff', { status: 'doing', owner: 'agent' })
  add('follow', { status: 'waiting', followUp: today })
  add('done', { status: 'done' })
  add('finished-early', { status: 'done', due: today })
  add('canceled', { status: 'canceled', due: yesterday })
  nextDay()
  const s = ws.read()
  assert.deepEqual(
    s.today.map((r) => r.id),
    ['late', 'due', 'now', 'follow'],
  )
  assert.deepEqual(
    s.carryOver.map((r) => r.id),
    ['review', one.id],
  )
  assert.ok(candidates(s.tasks, today).every((t) => t.status !== 'canceled'))
})

test('reconsideration preserves ownership, deadlines, progress, identity and other projects', (t) => {
  const { ws, nextDay } = fixture(t)
  ws.task({ ...one, text: 'Call back', planned: yesterday })
  ws.task({
    ...two,
    text: 'Check copy',
    status: 'doing',
    planned: yesterday,
    due: tomorrow,
    dueTime: '15:00',
    estimate: 22,
    expectedVersion: ws.read().version,
    progress: { eventId: 'first', summary: 'Read the brief' },
  })
  nextDay()
  const earlier = ws.read()
  const original = earlier.carryOver[0]
  const version = earlier.version
  for (const patch of [
    { planned: today },
    { planned: tomorrow },
    { planned: null },
    { status: 'done' },
    { status: 'canceled' },
  ]) {
    const result = ws.task({ ...two, ...patch, expectedVersion: ws.read().version })
    const s = ws.read()
    assert.deepEqual(s.carryOver.map(taskKey), [taskKey(one)])
    assert.deepEqual(s.plans, [])
    assert.equal(s.today.length, patch.planned === today ? 1 : 0)
    const item = s.tasks.find((t) => t.projectId === two.projectId)!
    assert.equal(item.projectId, two.projectId)
    assert.equal(item.due, original.due)
    assert.equal(item.dueTime, original.dueTime)
    assert.equal(item.estimate, original.estimate)
    assert.deepEqual(item.history, original.history)
    assert.throws(() => ws.task({ ...one, status: 'done', expectedVersion: version }), /Conflict/)
    ws.undo({ undoId: result.undoId, expectedVersion: result.version })
    assert.deepEqual(ws.read().carryOver, earlier.carryOver)
  }
})
test('canceling is reversible and contributes neither work nor completion credit', (t) => {
  const { ws, nextDay } = fixture(t)
  ws.task({ ...two, text: 'Review', status: 'doing', planned: yesterday })
  nextDay()
  ws.task({ ...two, status: 'canceled' })
  const s = ws.read()
  const group = groupTasks(s.projects, s.tasks, 'team', '')[0]
  assert.equal(group.total, 0)
  assert.equal(group.complete, 0)
  assert.equal(projectNext(group.tasks), undefined)
  assert.equal(s.tasks[0].resumeStatus, 'doing')
  assert.throws(() => ws.plan({ date: today, order: [two], expectedVersion: s.version }))
  ws.task({ ...two, status: s.tasks[0].resumeStatus })
  assert.equal(ws.read().carryOver[0].status, 'doing')
})
test('replanning an overnight session leaves its timer running until explicitly stopped', (t) => {
  const { ws, nextDay } = fixture(t)
  ws.task({ ...one, text: 'Draft', estimate: 30 })
  const plan = {
    date: yesterday,
    start: '21:00',
    end: '22:00',
    order: [one],
    expectedVersion: ws.read().version,
  }
  ws.plan({ ...plan, previewId: ws.plan(plan).previewId })
  const slot = { ...one, date: yesterday, start: '21:00' }
  ws.session({ ...slot, action: 'start', expectedVersion: ws.read().version })
  const started = ws.read().plans[0].sessions[0]
  nextDay()
  assert.equal(ws.read().carryOver[0].status, 'doing')
  ws.task({ ...one, planned: today, expectedVersion: ws.read().version })
  assert.deepEqual(ws.read().plans[0].sessions[0], started)
  ws.session({ ...slot, action: 'finish', expectedVersion: ws.read().version })
  assert.ok(ws.read().plans[0].sessions[0].finishedAt)
  assert.equal(ws.read().today[0].status, 'doing')
})

test('an earlier plan stays intact and only explicit choices enter the next day', (t) => {
  const { ws, nextDay } = fixture(t)
  ws.task({ ...one, text: 'Original', estimate: 15 })
  ws.task({ ...two, text: 'Unselected', estimate: 25 })
  const request = {
    date: yesterday,
    start: '21:00',
    end: '23:00',
    order: [one, two],
    expectedVersion: ws.read().version,
  }
  ws.plan({ ...request, previewId: ws.plan(request).previewId })
  const past = ws.read().plans[0]
  nextDay()
  const before = ws.read()
  assert.equal(before.carryOver.length, 2)
  const input = { date: today, start: '09:00', end: '11:00', order: [one], expectedVersion: before.version }
  const preview = ws.plan(input)
  assert.deepEqual(ws.read().plans, [past])
  assert.deepEqual(ws.read().carryOver, before.carryOver)
  ws.plan({ ...input, previewId: preview.previewId })
  const s = ws.read()
  assert.deepEqual(s.plans[0], past)
  assert.deepEqual(s.today.map(taskKey), [taskKey(one)])
  assert.deepEqual(s.carryOver.map(taskKey), [taskKey(two)])
  assert.deepEqual(s.plans[1].sessions.map(taskKey), [taskKey(one)])
})
