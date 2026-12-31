import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Workspace } from '../src/workspace'
import {
  begin,
  contains,
  destination,
  gestureSchema,
  shape,
  surfaces,
  type Gesture,
} from '../src/card-geometry'
import type { Monitor } from '../src/model'

const screens: Monitor[] = [1, 1.5].map((scale, i) => {
  const workArea = { x: i ? -1200 : 0, y: i ? -160 : 0, width: 1200, height: 800 }
  return {
    id: String(i),
    primary: !i,
    rotation: 0,
    orientation: 'landscape',
    scale,
    bounds: workArea,
    workArea,
    pixels: workArea,
    workPixels: workArea,
  }
})
const placement = { displayId: '0', x: 240, y: 300, width: 354, height: 237 }
const event: Gesture = { id: 'tile', edge: 'move', phase: 'start', x: 270, y: 320 }
const drag = { ...event, start: placement, version: 5, topology: 'sample' }
test('a drag follows the cursor between DPI scales using its original grab offset', () => {
  const preview = destination(drag, { ...event, phase: 'preview', x: -880, y: 170 }, screens)
  assert.deepEqual(preview, { ...placement, displayId: '1', x: 290, y: 310 })
  assert.equal(destination(drag, { ...event, x: 271 }, screens), placement)
  assert.deepEqual(destination(drag, { ...event, x: -2, y: 40 }, screens), {
    ...placement,
    displayId: '1',
    x: 846,
    y: 180,
  })
  assert.equal(destination(drag, { ...event, x: -880 }, screens.slice(0, 1), '1'), undefined)
  assert.equal(destination(drag, { ...event, id: 'someone-else' }, screens), undefined)
})
test('an edge gesture stays on its original display while moving can fit a smaller work area', () => {
  const small = { ...screens[1], workArea: { x: -1200, y: 0, width: 310, height: 160 } }
  assert.deepEqual(destination(drag, { ...event, x: -960 }, [screens[0], small]), {
    displayId: '1',
    x: 0,
    y: 0,
    width: 310,
    height: 160,
  })
  assert.deepEqual(destination({ ...drag, edge: 'w' }, { ...event, edge: 'w', x: -50 }, screens), {
    ...placement,
    x: 0,
    width: 594,
  })
  assert.equal(gestureSchema.safeParse({ ...event, x: Infinity }).success, false)
})
test('empty display regions stay outside card shapes and a crossing commits once', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'MoriTiles-test-'))
  const ws = new Workspace(dir, () => screens)
  t.after(() => {
    ws.close()
    rmSync(dir, { recursive: true, force: true })
  })
  ws.widget({ id: event.id, kind: 'project', placement })
  ws.widget({ id: 'second', kind: 'weather', placement: { ...placement, x: 750 }, locked: true })
  const s = ws.read()
  assert.ok(begin(s, '0', event))
  assert.equal(begin(s, '1', event), undefined)
  assert.equal(begin(s, '0', { ...event, id: 'second' }), undefined)
  const layout = () => surfaces(ws.read(), [event.id, 'second'], new Map())
  const regions = shape(layout().get('0')!)
  assert.equal(regions.length, 2)
  assert.ok(!regions.some((r) => contains(r, { x: 632, y: 383 })))
  assert.equal(layout().size, 1)
  const p = destination(drag, { ...event, x: -800 }, screens)!
  const preview = surfaces(s, [event.id, 'second'], new Map(), { id: event.id, placement: p })
  assert.equal(preview.get('0')?.departing, event.id)
  assert.equal(preview.get('1')?.tiles.length, 0)
  assert.equal(preview.get('1')?.preview?.id, event.id)
  assert.equal(ws.read().version, s.version)
  const saved = ws.widget({ id: event.id, placement: p, expectedVersion: s.version })
  assert.equal(saved.version, s.version + 1)
  assert.equal(layout().get('1')?.tiles[0].id, event.id)
  assert.deepEqual(ws.read().projects, s.projects)
  assert.throws(() => ws.widget({ id: event.id, placement, expectedVersion: s.version }), /Conflict/)
  ws.undo({ undoId: saved.undoId, expectedVersion: saved.version })
  assert.deepEqual(ws.read().widgets, s.widgets)
})
