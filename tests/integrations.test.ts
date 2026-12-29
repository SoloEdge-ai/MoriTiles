import assert from 'node:assert/strict'
import test from 'node:test'
import { strFromU8, unzipSync } from 'fflate'
import {
  addArgs,
  copyText,
  cursorLink,
  desktopBundle,
  requestSchema,
  serverConfig,
} from '../src/integrations'

const exe = "C:\\Example O'Neil\\MoriTiles.exe"
const entry = 'C:\\Example\\resources\\mcp.cjs'

test('the UI may select a known client and access level but cannot supply a command', () => {
  const input = { client: 'codex', access: 'layout', action: 'connect' }
  assert.deepEqual(requestSchema.parse(input), input)
  for (const patch of [{ access: 'write' }, { client: 'shell' }, { command: 'echo' }, { action: 'run' }])
    assert.throws(() => requestSchema.parse({ ...input, ...patch }))
})

test('client commands keep paths, the entry, and permissions separate', () => {
  const config = serverConfig('layout', exe, entry)
  assert.deepEqual(addArgs('codex', config), [
    'mcp',
    'add',
    'moritiles',
    '--env',
    'ELECTRON_RUN_AS_NODE=1',
    '--',
    exe,
    entry,
    '--mcp-readonly',
  ])
  assert.deepEqual(addArgs('claude', config).slice(0, 7), [
    'mcp',
    'add',
    '--scope',
    'user',
    '--transport',
    'stdio',
    'moritiles',
  ])
  assert.match(copyText('codex', config, true), /O''Neil/)
  const linux = serverConfig('workspace', "/opt/O'Neil/MoriTiles", '/opt/mcp.cjs')
  assert.deepEqual(linux.args, ['/opt/mcp.cjs', '--mcp'])
  assert.equal(
    copyText('claude', linux, false),
    "claude mcp add --scope user --transport stdio moritiles --env 'ELECTRON_RUN_AS_NODE=1' -- '/opt/O'\\''Neil/MoriTiles' '/opt/mcp.cjs' --mcp",
  )
  assert.deepEqual(serverConfig('layout', 'electron', '/dev root').args, ['/dev root', '--mcp-readonly'])
})

test('Cursor, JSON and Claude Desktop pass the selected local connection without user content', () => {
  for (const level of ['workspace', 'layout'] as const) {
    const config = serverConfig(level, exe, entry)
    assert.equal(config.args.at(-1), level === 'layout' ? '--mcp-readonly' : '--mcp')
    const url = new URL(cursorLink(config))
    assert.equal(url.protocol, 'cursor:')
    assert.equal(url.searchParams.get('name'), 'moritiles')
    assert.deepEqual(JSON.parse(Buffer.from(url.searchParams.get('config')!, 'base64').toString()), config)
    assert.deepEqual(JSON.parse(copyText('other', config, true)), { mcpServers: { moritiles: config } })
    const files = unzipSync(desktopBundle(config, '0.2.0'))
    const manifest = JSON.parse(strFromU8(files['manifest.json']))
    assert.equal(manifest.version, '0.2.0')
    assert.equal(manifest.server.type, 'node')
    assert.ok(strFromU8(files[manifest.server.entry_point]).includes(JSON.stringify(config)))
  }
})
