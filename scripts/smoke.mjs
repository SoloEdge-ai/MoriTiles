import { Client } from '@modelcontextprotocol/client'
import { SkillsClient } from '@modelcontextprotocol/client/ext/skills'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { setTimeout as pause } from 'node:timers/promises'

const root = mkdtempSync(join(tmpdir(), 'MoriTiles-test-'))
const exe = process.argv[2] ? resolve(process.argv[2]) : createRequire(import.meta.url)('electron')
const base = process.argv[2] ? [] : ['.']
const env = { ...process.env, MORITILES_TEST_ROOT: root }
delete env.ELECTRON_RUN_AS_NODE
const entry = process.argv[2] ? join(dirname(exe), 'resources', 'mcp.cjs') : resolve('dist/mcp.cjs')
const nodeEnv = { ...env, ELECTRON_RUN_AS_NODE: '1' }
const version = process.argv[3] ?? JSON.parse(readFileSync('package.json', 'utf8')).version
const clients = []
let desktop
const watchdog = setTimeout(() => {
  desktop?.kill()
  process.exit(2)
}, 90000)
async function connect(flag) {
  const client = new Client(
    { name: 'local-smoke', version: '1.0.0' },
    { versionNegotiation: { mode: 'auto' } },
  )
  const pipe = new StdioClientTransport({
    command: exe,
    args: [entry, flag],
    env: nodeEnv,
    stderr: 'inherit',
  })
  clients.push(client)
  client.onerror = (e) => {
    throw e
  }
  await client.connect(pipe, { timeout: 15000 })
  return client
}
// Inspect the raw stream before the SDK has a chance to parse or ignore a line.
async function checkFirstByte() {
  const proc = spawn(exe, [entry, '--mcp-readonly'], { env: nodeEnv, windowsHide: true })
  const closed = once(proc, 'close')
  const first = once(proc.stdout, 'data')
  const _meta = {
    'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    'io.modelcontextprotocol/clientInfo': { name: 'wire-test', version: '1.0.0' },
    'io.modelcontextprotocol/clientCapabilities': {},
  }
  proc.stdin.write(
    JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'server/discover', params: { _meta } }) + '\n',
  )
  const bytes = await Promise.race([first, closed])
  proc.stdin.end()
  assert.equal(bytes[0]?.[0], 0x7b, 'MCP stdout must start with a JSON object')
  assert.equal((await closed)[0], 0)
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
async function checkSkills(client, topics) {
  const catalog = new SkillsClient(client)
  assert.ok(catalog.supported)
  const { skills } = await catalog.list()
  assert.deepEqual(skills.map((s) => s.frontmatter.name).sort(), [...topics].sort())
  for (const entry of skills) {
    const { skill } = await catalog.get(entry.uri)
    const file = await catalog.read(skill)
    assert.ok(file.verified)
    const guide = await client.callTool({ name: 'get_guide', arguments: { topic: entry.frontmatter.name } })
    assert.equal(guide.content[0].text, file.text)
  }
}
try {
  await checkFirstByte()
  const read = await connect('--mcp-readonly')
  assert.equal(read.getServerVersion().version, version)
  await checkSkills(read, ['layout-inspection'])
  assert.deepEqual(
    (await read.listTools()).tools.map((t) => t.name),
    ['get_guide', 'layout_read'],
  )
  await assert.rejects(() => call(read, 'widget_put', { id: 'blocked', kind: 'today' }))
  assert.match(read.getInstructions(), /layout-only/)
  assert.equal((await read.listResources()).resources.length, 1)
  assert.ok((await read.callTool({ name: 'get_guide', arguments: { topic: 'daily-planning' } })).isError)
  await assert.rejects(() => read.readResource({ uri: 'skill://daily-planning/SKILL.md' }))
  const write = await connect('--mcp')
  await checkSkills(write, [
    'moritiles',
    'project-management',
    'daily-planning',
    'desktop-organization',
    'workspace-review',
  ])
  assert.ok((await write.listTools()).tools.some((t) => t.name === 'project_create'))
  assert.match(write.getInstructions(), /expectedVersion/)
  assert.equal((await write.listResources()).resources.length, 5)
  assert.match((await write.callTool({ name: 'get_guide', arguments: {} })).content[0].text, /daily-planning/)
  const run = (name, args) => call(write, name, args)
  assert.equal((await run('layout_read')).widgets.length, 0)
  assert.equal((await run('desktop_read')).live, false)
  writeFileSync(
    join(root, 'weather-fixtures.json'),
    JSON.stringify({
      'geocoding-api.open-meteo.com': {
        results: [
          { name: 'Test Harbor', admin1: 'Lakeside', country: 'Test Region', latitude: 45, longitude: 121.5 },
        ],
      },
      'api.open-meteo.com': {
        current: {
          temperature_2m: 22,
          apparent_temperature: 21,
          relative_humidity_2m: 60,
          weather_code: 2,
          is_day: 1,
        },
        daily: { temperature_2m_max: [24], temperature_2m_min: [17] },
      },
    }),
  )
  desktop = spawn(exe, base, { env, windowsHide: true, stdio: ['ignore', 'inherit', 'inherit'] })
  await until(() => existsSync(join(root, 'ready')))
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
  await run('widget_put', { id: 'weather', kind: 'weather' })
  await run('widget_put', { id: 'blank', kind: 'weather' })
  await run('widget_put', {
    id: 'gallery',
    kind: 'photos',
    placement: { displayId: 'test-1', x: 500, y: 40, width: 260, height: 130 },
  })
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
  const past = new Date(Date.parse(date + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10)
  const errand = { projectId: '__inbox__', id: 'errand' }
  const early = await run('task_put', {
    ...errand,
    text: 'Return the library card',
    planned: past,
    expectedVersion: before.version,
  })
  const snapshot = await run('desktop_read')
  assert.deepEqual(
    snapshot.carryOver.map((t) => t.id),
    ['errand'],
  )
  assert.equal(snapshot.today.length, 2)
  assert.doesNotMatch(JSON.stringify(await call(read, 'layout_read')), /carryOver|Return the library card/)
  await run('desktop_undo', { expectedVersion: early.version, undoId: early.undoId })
  const key = { projectId: 'b', id: 'same' }
  const note = {
    ...key,
    expectedVersion: (await run('desktop_read')).version,
    progress: {
      eventId: 'report',
      source: 'agent',
      summary: 'Review ready',
      url: 'https://example.org/report',
    },
  }
  const report = await run('task_put', note)
  assert.deepEqual(await run('task_put', note), report)
  assert.ok(!JSON.stringify(await call(read, 'layout_read')).includes('Review ready'))
  await run('desktop_undo', { expectedVersion: report.version, undoId: report.undoId })
  const planInput = {
    date,
    order: [{ ...key, estimate: 25 }],
    expectedVersion: (await run('desktop_read')).version,
  }
  const draft = await run('day_plan', planInput)
  assert.equal(draft.committed, false)
  const applied = await run('day_plan', { ...planInput, previewId: draft.previewId })
  assert.equal(applied.committed, true)
  assert.equal((await run('desktop_read')).plans[0].order[0].estimate, 25)
  await run('desktop_undo', { expectedVersion: applied.version, undoId: applied.undoId })
  assert.deepEqual((await run('desktop_read')).plans, [])
  assert.equal(before.displays.length, 2)
  assert.ok(!JSON.stringify(await call(read, 'layout_read')).includes('Review the new layout'))
  await until(async () => (await run('layout_read')).live)
  await run('task_put', { projectId: 'a', id: 'same', status: 'done' })
  assert.equal((await run('desktop_read')).today.filter((t) => t.status === 'done').length, 1)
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
  writeFileSync(join(root, 'run-checks'), 'ok')
  await new Promise((done, reject) =>
    desktop.once('exit', (code) => (code === 0 ? done() : reject(Error('Desktop failed: ' + code)))),
  )
  assert.equal((await run('layout_read')).live, false)
  for (const view of [await call(read, 'layout_read'), await run('desktop_read')]) {
    assert.equal(view.widgets.find((w) => w.id === 'gallery')?.kind, 'photos')
    assert.doesNotMatch(
      JSON.stringify(view),
      /Test Harbor|sample-slide-|linked-slide-|synthetic-photo-folder|data:image|"(?:album|albumKey|items|interval|shuffle|paused|filePath|folder|framing|digest|stamp)"/,
    )
  }
  await write.close()
  const again = await connect('--mcp')
  const revision = (await call(again, 'desktop_read')).version
  await call(again, 'project_create', { id: 'unlinked', title: 'Unlinked', expectedVersion: revision })
  const offline = await call(again, 'desktop_read')
  assert.ok(offline.projects.some((p) => p.id === 'unlinked'))
  assert.ok(!offline.widgets.some((w) => w.projectId === 'unlinked'))
  assert.equal(offline.tasks.length, 4)
  assert.equal(offline.displays.length, 2)
  assert.equal(offline.live, false)
  // Include a new image added while the desktop was closed.
  const folder = JSON.parse(readFileSync(join(root, 'photo-folder-fixture.json'), 'utf8'))
  assert.equal(dirname(folder), root)
  copyFileSync(join(root, 'sample-slide-2.png'), join(folder, 'linked-slide-offline.png'))
  desktop = spawn(exe, [...base, '--login'], {
    env,
    windowsHide: true,
    stdio: ['ignore', 'inherit', 'inherit'],
  })
  const [loginExit] = await once(desktop, 'exit')
  assert.equal(loginExit, 0)
  assert.ok(existsSync(join(root, 'login-checked')))
  const restored = await call(again, 'desktop_read')
  assert.equal(restored.version, offline.version)
  assert.equal(restored.live, false)
  assert.deepEqual(restored.tasks, offline.tasks)
  assert.deepEqual(restored.plans, offline.plans)
  assert.deepEqual(restored.widgets, offline.widgets)
  if (process.platform === 'win32') {
    const record = JSON.parse(readFileSync(join(root, 'last-session.json'), 'utf8'))
    assert.deepEqual(Object.keys(record).sort(), [
      'at',
      'cleanupMs',
      'elapsedMs',
      'failures',
      'outcome',
      'queries',
    ])
    console.log('Windows session fixture, %d queries, %d ms cleanup', record.queries, record.cleanupMs)
  }
  console.log(
    'PASS: MCP, skills, permissions, small card controls, editors, project views, status sync, weather, photo playback and folder sync, layout, undo, restart, silent login and session cleanup.',
  )
} finally {
  clearTimeout(watchdog)
  for (const c of clients) await c.close().catch(() => {})
  if (desktop && desktop.exitCode === null) {
    const exited = once(desktop, 'exit')
    desktop.kill()
    await exited
    await pause(300)
  }
  rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
}
