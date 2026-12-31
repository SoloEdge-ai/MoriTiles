import { strict as assert } from 'node:assert'
import { setTimeout as delay } from 'node:timers/promises'
import type { DisplayHosts } from '../src/display-hosts'
import type { Workspace } from '../src/workspace'
import { testing } from '../src/storage'
import { probes } from './card-probe'
import { expect } from './layout-checks'

export async function checkHandoff(hosts: DisplayHosts, ws: Workspace, sync: (force: boolean) => void) {
  if (!testing) throw Error('Expected a disposable workspace')
  const cards = probes(hosts)
  const clock = cards.get('clock')!,
    sibling = cards.get('today')!,
    other = cards.get('b')!
  const original = clock.owner,
    target = other.owner
  assert.equal(hosts.windows.length, 2)
  assert.equal(original, sibling.owner)
  assert.notEqual(original, target)
  for (const win of hosts.windows) {
    const frames = win.webContents.mainFrame.frames
    assert.equal(frames.length, hosts.surface(win.webContents)!.tiles.length)
    assert.ok(frames.every((f) => f.processId === win.webContents.mainFrame.processId))
  }
  await expect(
    original,
    "!!document.querySelector('[data-card=clock]')?.contentDocument.querySelector('.clockface')",
    'Clock did not load',
  )
  const prior = ws.read(),
    before = clock.getBounds(),
    stationary = sibling.getBounds()
  const fire = async (type: string, x: number, y: number) => {
    await clock.webContents
      .executeJavaScript(`document.querySelector('.clockface').dispatchEvent(new PointerEvent('${type}',{
      pointerId:3,isPrimary:true,bubbles:true,button:0,screenX:${x},screenY:${y}
    }))`)
    await delay(140)
  }
  const down = () => fire('pointerdown', before.x + 35, before.y + 24)
  await down()
  await fire('pointermove', before.x + 90, before.y + 64)
  await expect(
    original,
    `parseInt(document.querySelector('[data-card=clock]').style.left,10)===${before.x + 55}`,
    'Clock did not follow the pointer',
  )
  assert.equal(clock.getBounds().x, before.x + 55)
  assert.deepEqual(sibling.getBounds(), stationary)
  await fire('pointermove', -720, 520)
  await expect(target, "!!document.querySelector('.drop-preview')", 'Missing target preview')
  assert.equal(ws.read().version, prior.version)
  await fire('pointercancel', -720, 520)
  await expect(target, "!document.querySelector('.drop-preview')", 'Drop preview survived cancellation')
  assert.deepEqual(clock.getBounds(), before)
  assert.equal(ws.read().version, prior.version)
  await down()
  await fire('pointermove', -720, 520)
  await fire('pointerup', -720, 520)
  assert.equal(clock.owner, target)
  await expect(
    target,
    "!!document.querySelector('[data-card=clock]')?.contentDocument.querySelector('.clockface')",
    'Missing clock after handoff',
  )
  await expect(original, "!document.querySelector('[data-card=clock]')", 'Duplicate clock after handoff')
  const moved = ws.read()
  assert.equal(moved.version, prior.version + 1)
  const result = moved.widgets.find((w) => w.id === 'clock')!
  assert.deepEqual(result.home, {
    displayId: 'test-1',
    x: 845,
    y: 496,
    width: before.width,
    height: before.height,
  })
  assert.deepEqual(sibling.getBounds(), stationary)
  assert.deepEqual(moved.tasks, prior.tasks)
  assert.deepEqual(moved.plans, prior.plans)
  ws.undo({ expectedVersion: moved.version, undoId: moved.undoId })
  sync(true)
  await expect(
    original,
    "!!document.querySelector('[data-card=clock]')?.contentDocument.querySelector('.clockface')",
    'Undo did not restore the source',
  )
  assert.deepEqual(clock.getBounds(), before)
  // Empty a display, preview the first card on it, then leave it empty again.
  const empty = [...hosts.cards].filter(([, owner]) => owner === target).map(([id]) => id)
  for (const id of empty) ws.widget({ id, visible: false })
  sync(true)
  assert.equal(hosts.windows.length, 1)
  await down()
  await fire('pointermove', -720, 520)
  await expect(
    original,
    "!!document.querySelector('[data-card=clock].departing')",
    'Drag did not enter the empty display',
  )
  assert.equal(hosts.windows.length, 2)
  const preview = hosts.windows.find((w) => w !== original)!
  await expect(preview, "!!document.querySelector('.drop-preview')", 'Missing new display preview')
  await fire('pointerup', -720, 520)
  assert.equal(clock.owner, preview)
  await expect(
    preview,
    "!!document.querySelector('[data-card=clock]')?.contentDocument.querySelector('.clockface')",
    'New display lost its first card',
  )
  await fire('pointerdown', -720, 520)
  await fire('pointermove', before.x + 35, before.y + 24)
  await fire('pointerup', before.x + 35, before.y + 24)
  assert.equal(hosts.windows.length, 1)
  assert.deepEqual(clock.getBounds(), before)
  for (const id of empty) ws.widget({ id, visible: true })
  sync(true)
  await expect(
    other.owner,
    "!!document.querySelector('[data-card=b]')?.contentDocument.querySelector('.widget')",
    'Display failed to reopen',
  )
}
