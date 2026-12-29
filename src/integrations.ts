import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { delimiter, isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'
import { strToU8, zipSync } from 'fflate'
import { z } from 'zod'

export const requestSchema = z
  .object({
    client: z.enum(['codex', 'claude', 'desktop', 'cursor', 'other']),
    access: z.enum(['layout', 'workspace']),
    action: z.enum(['connect', 'copy']),
  })
  .strict()
export type Integration = z.infer<typeof requestSchema>
export type ConnectionResult = 'added' | 'copied' | 'opened' | 'saved' | 'cancelled' | 'failed' | 'exists'
export type ServerConfig = { command: string; args: string[]; env: Record<string, string> }

export function serverConfig(access: Integration['access'], exe: string, entry: string): ServerConfig {
  const flag = access === 'workspace' ? '--mcp' : '--mcp-readonly'
  return { command: exe, args: [entry, flag], env: { ELECTRON_RUN_AS_NODE: '1' } }
}

type Cli = 'codex' | 'claude'
export function addArgs(client: Cli, config: ServerConfig) {
  const scope = client === 'claude' ? ['--scope', 'user', '--transport', 'stdio'] : []
  const env = Object.entries(config.env).flatMap(([k, v]) => ['--env', k + '=' + v])
  return ['mcp', 'add', ...scope, 'moritiles', ...env, '--', config.command, ...config.args]
}

export function copyText(client: Integration['client'], config: ServerConfig, windows: boolean) {
  if (client !== 'codex' && client !== 'claude') {
    return JSON.stringify({ mcpServers: { moritiles: config } }, null, 2)
  }
  // Quote each path literally for PowerShell or a POSIX shell.
  const quote = (arg: string) =>
    /^[a-z-]+$/.test(arg) ? arg : "'" + arg.replaceAll("'", windows ? "''" : "'\\''") + "'"
  return [client, ...addArgs(client, config)].map(quote).join(' ')
}

export function cursorLink(config: ServerConfig) {
  const data = Buffer.from(JSON.stringify(config)).toString('base64')
  return 'cursor://anysphere.cursor-deeplink/mcp/install?name=moritiles&config=' + encodeURIComponent(data)
}

// Only the client may store its own configuration. Run a native binary with
// fixed arguments after confirmation, never a shell or a command from the UI.
export function findCli(client: Cli, path = process.env.PATH ?? '') {
  const names =
    process.platform === 'win32'
      ? client === 'claude'
        ? ['claude.exe', 'node_modules/@anthropic-ai/claude-code/bin/claude.exe']
        : ['codex.exe']
      : [client]
  for (const dir of path.split(delimiter)) {
    if (!isAbsolute(dir)) continue
    for (const name of names) {
      const file = join(dir, name)
      if (existsSync(file)) return file
    }
  }
}

export async function connectCli(client: Cli, exe: string, config: ServerConfig) {
  const run = promisify(execFile)
  const opts = { windowsHide: true, timeout: 15000, maxBuffer: 1024 * 1024 }
  // Codex add can replace a registration. Leave existing entries alone.
  if (client === 'codex') {
    const { stdout } = await run(exe, ['mcp', 'list', '--json'], opts)
    const servers = z.array(z.object({ name: z.string() })).parse(JSON.parse(stdout))
    if (servers.some(({ name }) => name === 'moritiles')) return 'exists'
  }
  await run(exe, addArgs(client, config), opts)
  return 'added'
}

// This local Claude Desktop bundle delegates stdio to the installed app so
// upgrades keep the same executable and automatically serve updated guides.
export function desktopBundle(config: ServerConfig, version: string) {
  const manifest = {
    manifest_version: '0.3',
    name: 'moritiles',
    display_name: 'MoriTiles',
    version,
    description:
      config.args.at(-1) === '--mcp'
        ? 'Read and edit the local MoriTiles workspace.'
        : 'Inspect MoriTiles card positions only.',
    author: { name: 'SoloEdge.ai' },
    server: {
      type: 'node',
      entry_point: 'server/index.js',
      mcp_config: { command: 'node', args: ['${__dirname}/server/index.js'] },
    },
    tools_generated: true,
  }
  const launcher = [
    "const { spawn } = require('node:child_process')",
    'const config = ' + JSON.stringify(config),
    'const env = { ...process.env }',
    'delete env.ELECTRON_RUN_AS_NODE',
    "const server = spawn(config.command, config.args, { env: { ...env, ...config.env }, stdio: 'inherit', windowsHide: true })",
    "server.on('error', () => process.exit(1))",
    "server.on('exit', code => process.exit(code ?? 1))",
    "process.once('SIGTERM', () => server.kill())",
  ].join('\n')
  return zipSync({
    'manifest.json': strToU8(JSON.stringify(manifest, null, 2)),
    'server/index.js': strToU8(launcher),
  })
}
