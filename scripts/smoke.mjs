import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'
import { mkdtempSync, existsSync, writeFileSync, copyFileSync, mkdirSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { setTimeout as pause } from 'node:timers/promises'

const root = mkdtempSync(join(tmpdir(), 'MoriTiles-test-'))
const exe = process.argv[2] ? resolve(process.argv[2]) : createRequire(import.meta.url)('electron')
const base = process.argv[2] ? [] : ['.']
const env = { ...process.env, MORITILES_TEST_ROOT: root }
delete env.ELECTRON_RUN_AS_NODE
const clients = []
let desktop
const watchdog = setTimeout(() => {
  desktop?.kill()
  process.exit(2)
}, 90000)
async function connect(flag) {
  const client = new Client({ name: 'local-smoke', version: '1.0.0' })
  const pipe = new StdioClientTransport({ command: exe, args: [...base, flag], env, stderr: 'inherit' })
  clients.push(client)
  await client.connect(pipe, { timeout: 15000 })
  return client
}
async function until(predicate) {
  for (let i = 0; i < 120; i++) {
    if (await predicate()) return
    if (desktop && desktop.exitCode !== null) throw Error('Desktop exited unexpectedly: ' + desktop.exitCode)
    await pause(150)
  }
  throw Error('Timeout waiting for desktop synchronization')
}
const call = async (client, name, args = {}) => {
  const answer = await client.callTool({ name, arguments: args })
  assert.ok(!answer.isError, JSON.stringify(answer.content))
  return JSON.parse(answer.content[0].text)
}
try {
  const read = await connect('--mcp-readonly')
  assert.deepEqual(
    (await read.listTools()).tools.map((t) => t.name),
    ['layout_read'],
  )
  await assert.rejects(() => call(read, 'widget_put', { id: 'blocked', kind: 'today' }))
  const write = await connect('--mcp')
  assert.equal((await write.listTools()).tools.length, 6)
  const run = (name, args) => call(write, name, args)
  assert.equal((await run('layout_read')).widgets.length, 0)
  const { date } = await run('desktop_read')
  for (const [id, kind, displayId, x, title] of [
    ['a', 'project', 'test-0', 410, 'MoriTiles'],
    ['b', 'project', 'test-1', 40, 'Interviews'],
    ['today', 'today', 'test-0', 20, 'Today'],
    ['clock', 'clock', 'test-0', 810, 'Clock'],
  ]) {
    await run('widget_put', {
      id,
      kind,
      title,
      placement: { displayId, x, y: 36, width: 350, height: kind === 'clock' ? 144 : 392 },
    })
  }
  for (const projectId of ['a', 'b']) {
    await run('task_put', {
      projectId,
      id: 'same',
      text: 'Review the new layout',
      planned: date,
      due: '2099-11-18',
    })
    await run('task_put', { projectId, id: 'later', text: 'Follow up', planned: '2099-11-18' })
  }
  const before = await run('desktop_read')
  assert.equal(before.today.length, 2)
  assert.equal(before.live, false)
  assert.ok(!JSON.stringify(await call(read, 'layout_read')).includes('Review the new layout'))
  desktop = spawn(exe, base, { env, windowsHide: true, stdio: ['ignore', 'inherit', 'inherit'] })
  await until(() => existsSync(join(root, 'ready')))
  await until(async () => (await run('layout_read')).live)
  await run('task_put', { projectId: 'a', id: 'same', done: true })
  assert.equal((await run('desktop_read')).today.filter((t) => t.done).length, 1)
  const moves = [{ id: 'a', placement: { displayId: 'test-0', x: 430, y: 220, width: 350, height: 380 } }]
  const plan = await run('layout_apply', { moves })
  assert.equal(plan.committed, false)
  const commit = await run('layout_apply', {
    moves,
    commit: true,
    expectedVersion: plan.version,
    topology: plan.topology,
  })
  await until(
    async () => (await call(read, 'layout_read')).widgets.find((w) => w.id === 'a').measured?.x === 430,
  )
  await run('desktop_undo', { expectedVersion: commit.version, undoId: commit.undoId })
  await until(
    async () => (await call(read, 'layout_read')).widgets.find((w) => w.id === 'a').measured?.x === 410,
  )
  writeFileSync(join(root, 'capture'), 'ok')
  await new Promise((done, reject) =>
    desktop.once('exit', (code) => (code === 0 ? done() : reject(Error('Desktop failed: ' + code)))),
  )
  assert.equal((await run('layout_read')).live, false)
  assert.equal(readdirSync(root).filter((n) => n.endsWith('.png')).length, 5)
  if (process.env.MORI_CAPTURE === '1') {
    mkdirSync('artifacts/qa', { recursive: true })
    for (const f of readdirSync(root).filter((f) => f.endsWith('.png')))
      copyFileSync(join(root, f), join('artifacts/qa', f))
  }
  await write.close()
  const again = await connect('--mcp')
  assert.equal((await call(again, 'desktop_read')).tasks.length, 4)
  console.log('PASS: MCP access, tasks, isolated desktop, window measurement, undo and restart.')
} finally {
  clearTimeout(watchdog)
  for (const c of clients) await c.close().catch(() => {})
  if (desktop && desktop.exitCode === null) desktop.kill()
  rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
}
