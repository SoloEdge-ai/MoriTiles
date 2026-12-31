import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { DesktopLifetime, type SessionRecord } from '../src/desktop-lifetime'
import { Updater } from '../src/update'

function windowFor(lifetime: DesktopLifetime) {
  let message!: (value: Buffer) => void
  const win = Object.assign(new EventEmitter(), {
    hookWindowMessage(id: number, listener: typeof message) {
      assert.equal(id, 0x16)
      message = listener
    },
  })
  lifetime.watch(win as unknown as BrowserWindow)
  return {
    query: () => win.emit('query-session-end', { preventDefault: () => assert.fail('Vetoed shutdown') }),
    cancel: () => message(Buffer.alloc(8)),
    confirm: () => {
      message(Buffer.from([1, 0, 0, 0]))
      win.emit('session-end')
    },
  }
}
function setup() {
  const calls: string[] = []
  const records: SessionRecord[] = []
  const lifetime = new DesktopLifetime(
    [() => calls.push('timers'), () => calls.push('database')],
    () => calls.push('installer'),
    (record) => records.push(record),
  )
  return { lifetime, calls, records }
}

test('queries are passive and cancellation resumes normal work and normal install-on-exit', () => {
  const { lifetime, calls, records } = setup()
  const first = windowFor(lifetime),
    second = windowFor(lifetime)
  first.query()
  second.query()
  assert.equal(lifetime.quitting, false)
  assert.equal(lifetime.paused, true)
  assert.deepEqual([calls, records], [[], []])
  second.cancel()
  first.cancel()
  assert.equal(lifetime.paused, false)
  assert.deepEqual(
    records.map((r) => [r.outcome, r.queries]),
    [['canceled', 2]],
  )
  assert.deepEqual(calls, [])
  lifetime.beforeQuit()
  assert.equal(lifetime.quitting, true)
  lifetime.finish('quit')
  lifetime.finish('quit')
  assert.deepEqual(calls, ['timers', 'database', 'installer'])
})
test('one confirmation from any window wins across cancellation, repeated requests and quit', () => {
  const { lifetime, calls, records } = setup()
  const windows = Array.from({ length: 12 }, () => windowFor(lifetime))
  windows[0].query()
  windows[0].cancel()
  for (const w of windows) w.query()
  for (const w of windows.reverse()) w.confirm()
  windows[0].cancel()
  lifetime.finish('quit')
  assert.ok(lifetime.quitting)
  assert.deepEqual(calls, ['timers', 'database'])
  assert.deepEqual(
    records.map((r) => [r.outcome, r.queries]),
    [
      ['canceled', 1],
      ['confirmed', 12],
    ],
  )
})
test('a pending system request suppresses installation during a concurrent user quit', () => {
  const { lifetime, calls, records } = setup()
  const win = windowFor(lifetime)
  lifetime.beforeQuit()
  win.query()
  lifetime.finish('quit')
  win.confirm()
  assert.deepEqual(calls, ['timers', 'database'])
  assert.equal(records[0].outcome, 'quit-during-query')
})
test('confirmation without a query still closes the database when another cleanup or diagnostics fails', () => {
  let closed = 0
  let report: SessionRecord | undefined
  const fail = () => {
    throw Error('unavailable')
  }
  const lifetime = new DesktopLifetime(
    [fail, () => closed++],
    () => assert.fail('unexpected installer'),
    (record) => {
      report = record
      fail()
    },
  )
  windowFor(lifetime).confirm()
  assert.equal(closed, 1)
  assert.equal(report?.failures, 1)
  assert.doesNotMatch(JSON.stringify(report), /unavailable/)
})

test('shutdown aborts an in-flight update check without refreshing closing windows', async (t) => {
  t.mock.method(
    globalThis,
    'fetch',
    (_url: string, { signal }: RequestInit) =>
      new Promise((_, reject) => {
        signal!.addEventListener('abort', () => reject(signal!.reason), { once: true })
      }),
  )
  let refreshes = 0
  const updater = new Updater(
    '',
    '1.0.0',
    { language: 'en', mode: 'automatic', shortcut: '' },
    () => refreshes++,
  )
  const check = updater.check()
  updater.close()
  await check
  assert.equal(refreshes, 1)
})
