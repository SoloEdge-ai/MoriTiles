import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Workspace } from '../src/workspace'
import { INBOX } from '../src/model'
import { focusFor, reminderAt } from '../src/day/agenda'

const date = '2028-03-06'
const a = { projectId: INBOX, id: 'a' }
const b = { projectId: 'team', id: 'a' }
function fixture(t: TestContext) {
  const path = mkdtempSync(join(tmpdir(), 'MoriTiles-test-'))
  let current = new Date(2028, 2, 6, 8, 20)
  const open = () =>
    new Workspace(
      path,
      () => [],
      () => new Date(current),
    )
  const ws = open()
  t.after(() => {
    ws.close()
    rmSync(path, { recursive: true, force: true })
  })
  ws.createProject({ id: 'team', title: 'Team' })
  ws.task({ ...a, text: 'Verify export', acceptance: 'Check the names', estimate: 20 })
  ws.task({ ...b, text: 'Venue', estimate: 30, due: date, dueTime: '10:00' })
  const request = () => ({
    date,
    start: '09:00',
    end: '11:00',
    order: [a, b],
    expectedVersion: ws.read().version,
  })
  const schedule = () => {
    const r = request()
    const { previewId } = ws.plan(r)
    return ws.plan({ ...r, previewId })
  }
  return { ws, open, request, schedule, at: (h: number, m: number) => (current = new Date(2028, 2, 6, h, m)) }
}

test('the schema upgrade preserves completed work, project cards and the prior undo image', (t) => {
  const { ws, open } = fixture(t)
  const legacy = (done: boolean) =>
    JSON.stringify({
      projects: [{ id: INBOX, title: 'Existing' }],
      widgets: [
        {
          id: 'c',
          kind: 'project',
          projectId: INBOX,
          title: 'Existing',
          visible: false,
          locked: true,
          home: { displayId: 'left', x: 0, y: 0, width: 350, height: 200 },
        },
      ],
      tasks: [{ ...a, started: true, done, text: 'Proofread', planned: date, due: date, dueTime: '17:00' }],
    })
  ws.db.prepare('UPDATE workspace SET state=?, previous=?, undo=?').run(legacy(true), legacy(false), 'last')
  ws.db.exec('PRAGMA user_version=1')
  const upgraded = open()
  try {
    const s = upgraded.read()
    assert.equal(s.tasks[0].status, 'done')
    assert.equal(s.tasks[0].resumeStatus, 'doing')
    assert.equal(s.tasks[0].projectId, s.widgets[0].projectId)
    assert.notEqual(s.tasks[0].projectId, INBOX)
    upgraded.undo({ undoId: 'last', expectedVersion: s.version })
    assert.equal(upgraded.read().tasks[0].status, 'doing')
    assert.equal(upgraded.read().tasks[0].dueTime, '17:00')
    assert.deepEqual(upgraded.read().plans, [])
  } finally {
    upgraded.close()
  }
})

test('agent handoffs are versioned, idempotent and independent of task completion', (t) => {
  const { ws, schedule } = fixture(t)
  schedule()
  const first = {
    ...a,
    status: 'waiting',
    owner: 'agent',
    waitingFor: 'Build',
    followUp: date,
    expectedVersion: ws.read().version,
    progress: {
      eventId: 'pr-1',
      source: 'agent',
      summary: 'Merged the filter',
      url: 'https://example.org/changes/1',
    },
  }
  const saved = ws.task(first)
  assert.deepEqual(ws.task(first), saved)
  assert.equal(ws.read().plans[0].sessions.length, 1)
  assert.equal(ws.read().today.find((t) => t.projectId === INBOX)?.status, 'waiting')
  assert.throws(() => ws.task({ ...first, progress: { ...first.progress, summary: 'Changed' } }))
  assert.throws(() => ws.task({ ...first, progress: { ...first.progress, eventId: 'pr-2' } }), /Conflict/)
  for (const url of ['file:///demo', 'bad', 'https://user:pass@example.org', 'javascript:test']) {
    assert.throws(() =>
      ws.task({ ...a, progress: { ...first.progress, url }, expectedVersion: saved.version }),
    )
  }
  ws.task({
    ...a,
    status: 'doing',
    review: true,
    nextAction: 'Open the build',
    expectedVersion: saved.version,
    progress: { ...first.progress, eventId: 'pr-2', summary: 'Test build ready' },
  })
  const current = ws.read().tasks[0]
  assert.equal(current.history?.length, 2)
  assert.equal(current.followUp, undefined)
  assert.equal(current.owner, undefined)
  assert.equal(current.status, 'doing')
  assert.equal(current.acceptance, 'Check the names')
  ws.task({ ...a, status: 'done' })
  ws.task(first)
  assert.equal(ws.read().tasks[0].status, 'done')
  assert.throws(() =>
    ws.task({
      ...a,
      expectedVersion: ws.read().version,
      status: 'doing',
      progress: { eventId: 'late', summary: 'Old delivery' },
    }),
  )
})

test('a stale preview never writes and a confirmed plan is one undoable change', (t) => {
  const { ws, request, at } = fixture(t)
  const r = request()
  const preview = ws.plan(r)
  assert.equal(ws.read().plans.length, 0)
  assert.throws(() => ws.plan({ ...r, end: '09:10', previewId: preview.previewId }), /Conflict/)
  at(9, 10)
  assert.throws(() => ws.plan({ ...r, previewId: preview.previewId }), /Conflict/)
  const revised = ws.plan(r)
  const change = ws.plan({ ...r, preview: revised.plan })
  assert.equal(change.version, r.expectedVersion + 1)
  assert.equal(ws.read().today[0].projectId, INBOX)
  assert.throws(() => ws.plan({ ...r, preview: revised.plan }), /Conflict/)
  ws.undo({ expectedVersion: change.version, undoId: change.undoId })
  assert.deepEqual(ws.read().plans, [])
  assert.equal(ws.read().tasks[0].planned, null)
  assert.equal(ws.read().tasks[1].dueTime, '10:00')
})

test('a changed estimate or date never leaves an invalid session running', (t) => {
  const { ws, schedule, at } = fixture(t)
  schedule()
  at(9, 0)
  ws.session({ ...a, date, start: '09:00', action: 'start', expectedVersion: ws.read().version })
  at(9, 10)
  ws.task({ ...a, planned: '2028-03-07', estimate: 5 })
  ws.task({ ...b, estimate: 15 })
  const s = ws.read()
  assert.equal(s.tasks[0].estimate, 5)
  assert.equal(s.plans[0].sessions.length, 1)
  assert.ok(s.plans[0].sessions[0].finishedAt)
  assert.equal(s.plans[0].unscheduled[0].minutes, 15)
})

test('finishing early leaves unallocated effort in view', (t) => {
  const { ws, schedule, at } = fixture(t)
  schedule()
  const slot = { ...a, date, start: '09:00' }
  at(9, 0)
  ws.session({ ...slot, action: 'start', expectedVersion: ws.read().version })
  at(9, 10)
  ws.session({ ...slot, action: 'finish', expectedVersion: ws.read().version })
  assert.equal(ws.read().plans[0].unscheduled[0].minutes, 10)
})

test('desktop follows the schedule, a session may end without completing the task', (t) => {
  const { ws, schedule, at } = fixture(t)
  schedule()
  const start = () =>
    ws.session({ ...a, date, start: '09:00', action: 'start', expectedVersion: ws.read().version })
  assert.throws(start)
  assert.equal(reminderAt(ws.read(), at(9, 0))?.end, false)
  start()
  assert.equal(reminderAt(ws.read(), at(9, 20))?.end, true)
  assert.throws(() =>
    ws.session({ ...b, date, start: '09:20', action: 'start', expectedVersion: ws.read().version }),
  )
  const e = { ...a, date, start: '09:00', action: 'finish', nextAction: 'Check the header' }
  ws.session({ ...e, expectedVersion: ws.read().version })
  const s = ws.read()
  assert.equal(s.tasks[0].status, 'doing')
  assert.equal(s.tasks[0].nextAction, 'Check the header')
  assert.equal(s.tasks[0].estimate, undefined)
  assert.equal(focusFor(s.today, s.plans[0], '09:20').task?.projectId, 'team')
  assert.throws(() => ws.session({ ...e, expectedVersion: s.version }))
  assert.throws(() => ws.task({ ...a, moveTo: 'team' }))
  ws.createProject({ id: 'qa', title: 'Review' })
  ws.task({ ...a, moveTo: 'qa' })
  assert.equal(ws.read().plans[0].sessions[0].projectId, 'qa')
  ws.task({ ...b, status: 'done' })
  assert.equal(ws.read().plans[0].sessions.length, 1)
  assert.equal(ws.read().tasks[1].dueTime, '10:00')
})
