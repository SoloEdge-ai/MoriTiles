import { join } from 'node:path'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const { Workspace } = createRequire(import.meta.url)('../src/workspace.ts')
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
assert.equal(process.env.GITHUB_ACTIONS, 'true')
const area = { x: -1200, y: 0, width: 1200, height: 840 }
const display = {
  id: 'left',
  primary: true,
  scale: 1,
  orientation: 'landscape',
  rotation: 0,
  bounds: area,
  workArea: area,
  pixels: area,
  workPixels: area,
}
const ws = new Workspace(join(process.env.LOCALAPPDATA, 'MoriTiles'), () => [display])
if (process.argv[2] === 'verify') {
  const state = ws.read()
  assert.equal(state.tasks[0].text, 'Upgrade test')
  assert.equal(state.tasks[0].planned, '2026-09-18')
  assert.equal(state.tasks[0].due, '2026-09-24')
  assert.ok(state.widgets[0].locked)
  assert.equal(state.widgets[0].home.displayId, 'left')
  assert.ok(ws.history().length > 0)
} else {
  ws.widget({ id: 'alpha', kind: 'project', locked: true })
  ws.task({ projectId: 'alpha', id: 't', text: 'Upgrade test', planned: '2026-09-18', due: '2026-09-24' })
}
ws.close()
