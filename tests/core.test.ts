import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { Workspace } from '../src/workspace'
import { globalRect, moved, type Monitor } from '../src/model'
import { resized, edges } from '../src/resize'
import { newer, checked } from '../src/update'

function fixture(t: import('node:test').TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'MoriTiles-test-'))
  const screens: Monitor[] = [1, 1.5].map((scale, i) => {
    const rect = { x: i ? -900 : 0, y: -20, width: 900, height: 800 }
    return {
      id: String(i),
      primary: !i,
      scale,
      rotation: 0,
      orientation: 'landscape',
      bounds: rect,
      workArea: rect,
      pixels: rect,
      workPixels: rect,
    }
  })
  let day = new Date(2026, 8, 16, 23, 59)
  const db = new Workspace(
    dir,
    () => screens,
    () => new Date(day),
  )
  const other = new Workspace(
    dir,
    () => screens,
    () => new Date(day),
  )
  t.after(() => {
    db.close()
    other.close()
    rmSync(dir, { recursive: true, force: true })
  })
  db.widget({ id: 'a', kind: 'project' })
  db.widget({
    id: 'b',
    kind: 'project',
    placement: { displayId: '1', x: 30, y: 16, width: 310, height: 286 },
  })
  return { db, other, screens, midnight: () => (day = new Date(2026, 8, 17)) }
}

test('a competing writer cannot stall desktop measurements or shutdown', (t) => {
  const { db, other, screens } = fixture(t)
  const { version, topology } = db.read()
  const timeout = () => db.db.prepare('PRAGMA busy_timeout').get()
  const initial = timeout()
  other.db.exec('BEGIN IMMEDIATE')
  try {
    const start = performance.now()
    assert.equal(db.report(version, topology, []), false)
    assert.equal(db.publishDisplays(screens), false)
    assert.equal(db.disconnect(), false)
    assert.ok(performance.now() - start < 500)
    assert.deepEqual(timeout(), initial)
  } finally {
    other.db.exec('ROLLBACK')
  }
  assert.equal(db.publishDisplays(screens), true)
  assert.equal(db.report(version, topology, []), true)
  assert.ok(other.read().live)
  assert.equal(db.disconnect(), true)
  assert.equal(other.read().live, false)
  assert.equal(other.read().version, version)
})

test('projects without cards, task status changes and undo share one revision history', (t) => {
  const { db, other } = fixture(t)
  const initial = db.read()
  const project = { id: 'notes', title: 'Notes', expectedVersion: initial.version }
  db.createProject(project)
  assert.equal(other.read().widgets.length, initial.widgets.length)
  assert.throws(() => db.createProject({ ...project, id: 'new' }), /Conflict/)
  assert.throws(() => db.createProject({ ...project, expectedVersion: undefined }), /already exists/)
  const key = { projectId: project.id, id: 'first' }
  db.task({ ...key, text: 'Record decisions', status: 'doing', planned: '2028-05-19' })
  const change = other.task({ ...key, status: 'done' })
  assert.equal(db.read().tasks[0].resumeStatus, 'doing')
  db.undo({ undoId: change.undoId, expectedVersion: change.version })
  assert.equal(other.read().tasks[0].status, 'doing')
  db.task({ ...key, status: 'todo' })
  assert.equal(other.read().tasks[0].status, 'todo')
  assert.equal(other.read().tasks[0].planned, '2028-05-19')
})

test('native move notifications never import rounded dimensions at fractional scale', (t) => {
  const { screens } = fixture(t)
  const display = screens[1]
  const start = { displayId: display.id, x: 40, y: 80, width: 317, height: 239 }
  const rounded = { ...globalRect(start, display), width: 318, height: 240 }
  assert.equal(moved(start, rounded, display), start)
  const dragged = { ...rounded, x: rounded.x + 64, y: rounded.y - 20 }
  const next = moved(start, dragged, display)
  assert.deepEqual(next, { ...start, x: 104, y: 60 })
  assert.equal(moved(next, dragged, display), next)
  const small = { ...screens[0], workArea: { x: 0, y: 0, width: 300, height: 500 } }
  assert.deepEqual(moved(next, { x: 50, y: 490 }, small), {
    displayId: small.id,
    x: 0,
    y: 261,
    width: 300,
    height: 239,
  })
})

test('resize handles anchor the opposite edges and stay in the current display work area', () => {
  const start = { displayId: 'second', x: 72, y: 50, width: 401, height: 481 }
  const area = { x: -1200, y: -50, width: 1200, height: 900 }
  assert.deepEqual(resized(start, area, 'se', 80, 120), { ...start, width: 481, height: 601 })
  assert.deepEqual(resized(start, area, 'nw', -100, -100), { ...start, x: 0, y: 0, width: 473, height: 531 })
  assert.deepEqual(resized(start, area, 'w', 999, 0), { ...start, width: 260, x: 213 })
  assert.deepEqual(resized(start, area, 'n', 0, 999), { ...start, height: 130, y: 401 })
  for (const edge of edges)
    for (const delta of [-2000, 0, 40.2, 2000]) {
      const p = resized(start, area, edge, delta, delta)
      assert.ok(p.width >= 260 && p.height >= 130 && p.x >= 0 && p.y >= 0)
      assert.ok(p.x + p.width <= area.width && p.y + p.height <= area.height)
      assert.equal(p.displayId, start.displayId)
      if (edge.includes('w')) assert.equal(p.x + p.width, 473)
      if (edge.includes('n')) assert.equal(p.y + p.height, 531)
    }
})

test('one resize is undoable and locked cards reject size changes', (t) => {
  const { db, screens } = fixture(t)
  const before = db.read()
  const target = before.widgets[0].target!
  const placement = resized(target, screens[0].workArea, 's', 0, 150)
  const result = db.widget({ id: 'a', placement, expectedVersion: before.version })
  assert.equal(db.read().widgets[0].home.height, target.height + 150)
  db.undo({ undoId: result.undoId, expectedVersion: result.version })
  assert.deepEqual(db.read().widgets[0].home, target)
  db.widget({ id: 'a', locked: true })
  assert.throws(() => db.widget({ id: 'a', placement }), /Unlock/)
})

test('display snapshots survive desktop exit without editing user state or undo', (t) => {
  const { db, screens } = fixture(t)
  const agent = new Workspace(db.directory)
  try {
    assert.deepEqual(agent.read().displays, [])
    const { version, undoId } = agent.read()
    db.publishDisplays(screens)
    const shown = agent.read()
    assert.deepEqual(shown.displays, screens)
    assert.equal(shown.version, version)
    assert.equal(shown.undoId, undoId)
    assert.equal(shown.live, false)
    const moves = [{ id: 'a', placement: { ...shown.widgets[0].home, x: 108 } }]
    const plan = agent.apply({ moves })
    db.publishDisplays(screens.slice(0, 1))
    assert.throws(
      () => agent.apply({ moves, commit: true, expectedVersion: version, topology: plan.topology }),
      /topology/,
    )
    assert.equal(agent.read().version, version)
  } finally {
    agent.close()
  }
})

test('task identity, explicit date clearing, overdue work and local midnight', (t) => {
  const { db, other, midnight } = fixture(t)
  for (const projectId of ['a', 'b'])
    db.task({ projectId, id: '1', text: 'Same', planned: '2026-09-16', due: '2026-09-18' })
  db.task({ projectId: 'a', id: '2', text: 'Overdue', due: '2026-09-15' })
  db.task({ projectId: 'a', id: '3', text: 'Tomorrow', due: '2026-09-17', dueTime: '19:30' })
  assert.equal(other.read().today.length, 3)
  const result = db.task({ projectId: 'a', id: '1', status: 'done' })
  assert.deepEqual(db.task({ projectId: 'a', id: '1', status: 'done' }), result)
  assert.equal(other.read().today.filter((t) => t.status === 'done').length, 1)
  midnight()
  assert.deepEqual(
    db.read().today.map((t) => t.text),
    ['Overdue', 'Tomorrow'],
  )
  db.task({ projectId: 'a', id: '3', due: null })
  assert.equal(db.read().tasks.at(-1)?.dueTime, null)
  db.widget({ id: 'a', remove: true })
  assert.equal(db.read().tasks.length, 4)
  assert.equal(db.read().today.length, 1)
})
test('preview and batch commit guard version, topology, bounds, collisions and locks', (t) => {
  const { db, other, screens } = fixture(t)
  const moves = db.read().widgets.map((w) => ({ id: w.id, placement: { ...w.home, y: 300 } }))
  const preview = db.apply({ moves })
  assert.equal(preview.committed, false)
  const request = { moves, commit: true, expectedVersion: preview.version, topology: preview.topology }
  screens[1].scale = 2
  assert.throws(() => other.apply(request))
  screens[1].scale = 1.5
  const invalid = [moves[0], { id: 'b', placement: moves[0].placement }]
  assert.throws(() => db.apply({ ...request, moves: invalid }))
  assert.throws(() =>
    db.apply({ ...request, moves: [moves[0], { id: 'b', placement: { ...moves[1].placement, x: -1 } }] }),
  )
  assert.equal(db.read().version, preview.version)
  const change = db.apply(request)
  assert.equal(other.read().widgets[1].home.y, 300)
  assert.throws(() => other.apply(request))
  other.undo({ undoId: change.undoId, expectedVersion: change.version })
  assert.equal(db.read().widgets[1].home.y, 16)
  db.widget({ id: 'b', locked: true })
  assert.throws(() => db.apply({ moves }))
  assert.throws(() => db.widget({ id: 'b', placement: moves[1].placement }))
  assert.throws(() => db.undo({ expectedVersion: change.version, undoId: change.undoId }))
})
test('temporary moves and task writes preserve the original monitor and position', (t) => {
  const { db, screens } = fixture(t)
  const before = db.read().widgets[1]
  const detached = screens.pop()!
  assert.ok(db.read().widgets[1].temporary)
  db.widget({ id: 'b', placement: { ...before.home, displayId: '0', x: 480 } })
  db.task({ id: '1', projectId: 'b', text: 'Deliver' })
  assert.equal(db.read().widgets[1].target?.x, 480)
  screens.push(detached)
  assert.deepEqual(db.read().widgets[1].target, before.home)
  screens.splice(0)
  assert.equal(db.read().widgets[1].target, null)
})
test('a verified SQLite backup contains committed data and rejects newer schema versions', (t) => {
  const { db } = fixture(t)
  db.task({ id: '1', projectId: 'a', text: 'Important' })
  const path = db.backup()
  const backup = new DatabaseSync(path, { readOnly: true })
  try {
    assert.equal(backup.prepare('PRAGMA user_version').get()?.user_version, 2)
    assert.match(String(backup.prepare('select state from workspace').get()?.state), /Important/)
  } finally {
    backup.close()
  }
  db.db.exec('PRAGMA user_version=3')
  assert.throws(() => new Workspace(db.directory, () => []), /newer version/)
})
test('updater rejects unsupported versions and unauthenticated releases', () => {
  assert.equal(newer('0.1.10', '0.1.9'), true)
  assert.equal(newer('0.2.1', '0.2.1'), false)
  assert.equal(newer('0.2.1', '1.0.0'), false)
  assert.throws(() =>
    checked({
      version: '0.1.1',
      file: 'MoriTiles-Setup.exe',
      platform: 'win32-x64',
      bytes: 1,
      sha256: '1'.repeat(64),
      signature: 'AA==',
    }),
  )
})
