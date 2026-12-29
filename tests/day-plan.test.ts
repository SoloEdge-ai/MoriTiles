import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Todo } from '../src/model'
import {
  candidates,
  clock,
  dayPlanSchema,
  minutes,
  PlanError,
  previewPlan,
  taskKey,
  type PlanInput,
  type TaskRef,
} from '../src/day/plan'

const date = '2028-03-06'
const at = (hour: number, minute = 0) => new Date(2028, 2, 6, hour, minute)
const check = { projectId: 'event', id: 'review' }
const booklet = { projectId: 'event', id: 'booklet' }
const questions = { projectId: 'interview', id: 'review' }
const task = (ref: TaskRef, patch: Partial<Todo> = {}): Todo => ({
  ...ref,
  text: 'Check results',
  status: 'todo',
  due: null,
  dueTime: null,
  planned: null,
  ...patch,
})
const tasks = [task(check, { estimate: 20 }), task(booklet, { estimate: 50 }), task(questions)]
const morning: PlanInput = {
  date,
  start: '09:00',
  end: '11:00',
  busy: [{ start: '09:40', end: '10:10' }],
  order: [check, booklet, { ...questions, estimate: 30 }],
}

test('preview splits one task across a meeting and reports the exact shortfall without mutating inputs', () => {
  const before = structuredClone({ tasks, morning })
  const plan = previewPlan(tasks, morning, at(8))
  assert.deepEqual(plan.sessions, [
    { ...check, start: '09:00', end: '09:20' },
    { ...booklet, start: '09:20', end: '09:40' },
    { ...booklet, start: '10:10', end: '10:40' },
    { ...questions, start: '10:40', end: '11:00' },
  ])
  assert.deepEqual(plan.unscheduled, [{ ...questions, minutes: 10, reason: 'capacity' }])
  assert.deepEqual(dayPlanSchema.parse(plan), plan)
  assert.deepEqual({ tasks, morning }, before)
  const order = [check, booklet, { ...questions, estimate: 30, minSession: 30 }]
  const continuous = previewPlan(tasks, { ...morning, order }, at(8))
  assert.deepEqual(continuous.unscheduled, [{ ...questions, minutes: 30, reason: 'continuity' }])
  assert.deepEqual(continuous.sessions, plan.sessions.slice(0, 3))
})

test('list-only selection needs no hours, invented estimates, or scheduled work', () => {
  const order = [booklet, questions]
  const plan = previewPlan(tasks, { date, order }, at(8))
  assert.deepEqual(plan.order, order)
  assert.deepEqual(plan.sessions, [])
  assert.deepEqual(plan.unscheduled, [
    { ...booklet, minutes: 50, reason: 'availability' },
    { ...questions, minutes: null, reason: 'estimate' },
  ])
  assert.deepEqual(previewPlan(tasks, { date, order: [] }, at(9)).sessions, [])
})

test('morning suggestions resume across weekends and exclude delegation, waits, later work, and duplicates', () => {
  const friday = task(booklet, { status: 'doing', planned: '2028-03-03' })
  const available = task(questions)
  const selected = task(check, { planned: date })
  const due = task({ ...check, id: 'due' }, { planned: '2028-03-10', due: date })
  const input = [
    available,
    task({ ...check, id: 'agent' }, { owner: 'agent' }),
    task({ ...check, id: 'later' }, { planned: '2028-03-07' }),
    task({ ...check, id: 'blocked' }, { status: 'waiting', followUp: date }),
    task({ ...check, id: 'done' }, { status: 'done' }),
    friday,
    selected,
    due,
    selected,
  ]
  assert.deepEqual(candidates(input, date), [selected, due, friday, available])
  assert.notEqual(taskKey(selected), taskKey(available))
})

test('the local clock, overlapping busy intervals, and deadlines bound each suggestion', () => {
  const busy = [
    { start: '09:35', end: '09:50' },
    { start: '09:20', end: '09:40' },
    { start: '09:50', end: '10:00' },
  ]
  const due = task(booklet, { estimate: 50, due: date, dueTime: '10:15' })
  const request = { ...morning, busy, order: [booklet] }
  const plan = previewPlan([due], request, at(9, 10))
  assert.deepEqual(plan.sessions, [
    { ...booklet, start: '09:10', end: '09:20' },
    { ...booklet, start: '10:00', end: '10:15' },
  ])
  assert.deepEqual(plan.unscheduled, [{ ...booklet, minutes: 25, reason: 'deadline' }])
  const later = previewPlan([due], { ...request, date: '2028-03-07' }, at(8))
  assert.deepEqual(later.sessions, [])
  assert.equal(later.unscheduled[0].minutes, 50)
  const tomorrow = previewPlan(tasks, { ...request, date: '2028-03-07' }, at(22))
  assert.equal(tomorrow.sessions[0].start, '09:00')
})

test('split sizes leave enough work for a final session and skip small gaps for continuous tasks', () => {
  const order = [{ ...booklet, estimate: 50, minSession: 20 }]
  const plan = previewPlan(tasks, { ...morning, order }, at(8))
  assert.deepEqual(plan.sessions, [
    { ...booklet, start: '09:00', end: '09:30' },
    { ...booklet, start: '10:10', end: '10:30' },
  ])
  const uninterrupted = [{ ...booklet, minSession: 35 }]
  assert.deepEqual(previewPlan(tasks, { ...morning, order: uninterrupted }, at(8)).sessions, [
    { ...booklet, start: '10:10', end: '11:00' },
  ])
})

test('locked slots reserve time and effort once, and collisions require a new proposal', () => {
  const lock = { ...booklet, start: '09:00', end: '09:30' }
  const plan = previewPlan(tasks, { ...morning, locked: [lock] }, at(8))
  assert.deepEqual(plan.sessions[0], { ...lock, locked: true })
  const work = plan.sessions.filter((s) => taskKey(s) === taskKey(booklet))
  assert.equal(
    work.reduce((sum, s) => sum + minutes(s.end) - minutes(s.start), 0),
    50,
  )
  assert.throws(() => previewPlan(tasks, { ...morning, locked: [lock, lock] }, at(8)), PlanError)
  assert.throws(() => previewPlan(tasks, { ...morning, locked: [lock] }, at(9, 5)), PlanError)
  assert.throws(
    () => previewPlan(tasks, { ...morning, locked: [{ ...lock, end: '09:45' }] }, at(8)),
    PlanError,
  )
  assert.throws(() => previewPlan(tasks, { ...morning, locked: [{ ...lock, ...check }] }, at(8)), PlanError)
})

test('timed revisions keep saved commitments until explicitly released, expired, or on another day', () => {
  const lock = { ...booklet, start: '09:00', end: '09:30' }
  const prior = previewPlan(tasks, { ...morning, locked: [lock] }, at(8))
  const input = { date, start: '09:00', end: '12:00', order: [check, booklet] }
  const revised = previewPlan(tasks, input, at(8), prior)
  assert.deepEqual(revised.busy, morning.busy)
  assert.deepEqual(revised.locked, [lock])
  assert.deepEqual(revised.sessions[0], { ...lock, locked: true })
  assert.throws(() => previewPlan(tasks, { ...input, order: [check] }, at(8), prior), PlanError)
  assert.deepEqual(previewPlan(tasks, input, at(10), prior).locked, [])
  for (const request of [
    { ...input, busy: [], locked: [] },
    { ...input, date: '2028-03-07' },
    { date, order: [check] },
  ]) {
    const released = previewPlan(tasks, request, at(8), prior)
    assert.deepEqual(released.locked, [])
    assert.deepEqual(released.busy, [])
  }
})

test('replanning preserves active work, releases early finishes, and never charges finished work twice', () => {
  const prior = previewPlan(tasks, morning, at(8))
  prior.sessions[0].startedAt = at(9).toISOString()
  const active = previewPlan(tasks, morning, at(9, 5), prior)
  assert.deepEqual(active.sessions, prior.sessions)
  assert.throws(() => previewPlan(tasks, { date, order: [] }, at(9, 5), prior), PlanError)
  prior.sessions[0].finishedAt = at(9, 10).toISOString()
  const revised = previewPlan(tasks, { ...morning, order: [{ ...check, estimate: 10 }] }, at(9, 10), prior)
  assert.deepEqual(revised.sessions, [prior.sessions[0], { ...check, start: '09:10', end: '09:20' }])
  const next = previewPlan(tasks, { ...morning, date: '2028-03-07', order: [] }, at(11), prior)
  assert.deepEqual(next.sessions, [])
})

test('invalid times, inaccessible tasks, duplicates, and untrusted precomputed sessions are rejected', () => {
  for (const patch of [
    { start: '9:45' },
    { end: undefined },
    { start: '12:00' },
    { date: '2028-02-30' },
    { date: '2028-03-05' },
    { order: [check, check] },
    { order: [{ ...check, id: 'unknown' }] },
    { busy: [{ start: '10:00', end: '09:00' }] },
    { order: [{ ...check, estimate: 0 }] },
    { order: [{ ...check, minSession: -1 }] },
    { sessions: [] },
  ])
    assert.throws(() => previewPlan(tasks, { ...morning, ...patch }, at(8)), PlanError)
  for (const patch of [{ owner: 'other' }, { status: 'waiting' }, { status: 'done' }] as const)
    assert.throws(() => previewPlan([task(check, patch)], { date, order: [check] }, at(8)), PlanError)
  assert.equal(clock(minutes('00:07')), '00:07')
  assert.equal(clock(minutes('23:59')), '23:59')
})
