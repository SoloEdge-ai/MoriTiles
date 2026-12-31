import { createHash, verify } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { z } from 'zod'
import { publicKey } from './release-key.json'
import type { Settings, Update } from './model'

const releases = 'https://github.com/SoloEdge-ai/MoriTiles/releases/'
const manifest = z
  .object({
    version: z.string().regex(/^\d+\.\d+\.\d+$/),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    bytes: z
      .number()
      .int()
      .positive()
      .max(300 * 1024 * 1024),
    file: z.literal('MoriTiles-Setup.exe'),
    platform: z.literal('win32-x64'),
    signature: z.string().max(128),
  })
  .strict()
type Package = z.infer<typeof manifest>

export function newer(a: string, b: string) {
  const x = a.split('.').map(Number),
    y = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]
  return false
}
export function checked(input: unknown) {
  const p = manifest.parse(input)
  const message = [p.version, p.file, p.platform, p.bytes, p.sha256].join('|')
  const ok = verify(
    null,
    Buffer.from(message),
    { key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' },
    Buffer.from(p.signature, 'base64'),
  )
  if (!ok) throw new Error('Invalid release signature')
  return p
}

async function download(path: string, limit: number, lifetime: AbortSignal) {
  const response = await fetch(releases + path, {
    signal: AbortSignal.any([lifetime, AbortSignal.timeout(180000)]),
  })
  if (!response.ok || !response.body) throw new Error('Unavailable')
  const reader = response.body.getReader()
  const parts: Uint8Array[] = []
  let bytes = 0
  for (;;) {
    const next = await reader.read()
    if (next.done) break
    bytes += next.value.byteLength
    if (bytes > limit) {
      await reader.cancel()
      throw new Error('Exceeded expected size')
    }
    parts.push(next.value)
  }
  return Buffer.concat(parts)
}
export class Updater {
  private lifetime = new AbortController()
  status: Update = { state: 'idle' }
  private candidate?: Package
  private staged?: string
  constructor(
    readonly root: string,
    readonly current: string,
    readonly prefs: Settings,
    readonly notify: () => void,
  ) {}
  private set(state: Update['state']) {
    if (this.lifetime.signal.aborted) return
    this.status = { state, version: this.candidate?.version }
    this.notify()
  }
  close() {
    this.lifetime.abort()
  }
  async check() {
    if (
      this.status.state === 'checking' ||
      this.status.state === 'downloading' ||
      this.status.state === 'ready'
    )
      return
    this.set('checking')
    try {
      const manifest = await download('latest/download/MoriTiles-update.yaml', 8192, this.lifetime.signal)
      if (this.lifetime.signal.aborted) return
      const p = checked(JSON.parse(manifest.toString('utf8')))
      if (!newer(p.version, this.current)) {
        this.set('latest')
        return
      }
      this.candidate = p
      this.set('available')
      if (this.prefs.mode === 'automatic') await this.stage()
    } catch {
      this.set('error')
    }
  }
  async stage() {
    const p = this.candidate
    if (!p || this.status.state !== 'available') return
    this.set('downloading')
    try {
      const bytes = await download('download/v' + p.version + '/' + p.file, p.bytes, this.lifetime.signal)
      if (this.lifetime.signal.aborted) return
      if (!this.match(bytes, p)) throw new Error('Invalid package')
      const dir = join(this.root, 'Updates')
      mkdirSync(dir, { recursive: true })
      const path = join(dir, p.file)
      writeFileSync(path + '.tmp', bytes)
      renameSync(path + '.tmp', path)
      this.staged = path
      this.set('ready')
    } catch {
      this.set('error')
    }
  }
  private match(bytes: Buffer, p: Package) {
    return bytes.length === p.bytes && createHash('sha256').update(bytes).digest('hex') === p.sha256
  }
  install() {
    const p = this.candidate,
      path = this.staged
    if (!p || !path || !existsSync(path) || !this.match(readFileSync(path), checked(p))) return false
    const child = spawn(path, ['/S'], { cwd: this.root, detached: true, stdio: 'ignore', windowsHide: true })
    child.on('error', () => {})
    child.unref()
    return true
  }
}
