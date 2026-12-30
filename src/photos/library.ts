import { randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import { extname, isAbsolute, join } from 'node:path'
import { z } from 'zod'
import { albumSchema, emptyAlbum, type Album, type PhotoPatch, type PhotoResult } from './model'

export const formats = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp']
const maxBytes = 40 * 1024 * 1024
const supported = (file: string) =>
  isAbsolute(file) && !/^[\\/]{2}/.test(file) && formats.includes(extname(file).slice(1).toLowerCase())
const stored = albumSchema.extend({
  items: z.array(z.strictObject({ id: z.uuid(), file: z.string().refine(supported) })),
})
type Stored = z.infer<typeof stored>
function expose(album: Stored): Album {
  return { ...album, items: album.items.map(({ id }) => ({ id })) }
}

// Never return a local file path or trust a filename extension as a media type.
function mime(b: Buffer) {
  if (b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png'
  if (b[0] === 255 && b[1] === 216 && b[2] === 255) return 'image/jpeg'
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  if (['GIF87a', 'GIF89a'].includes(b.toString('ascii', 0, 6))) return 'image/gif'
  if (b.toString('ascii', 0, 2) === 'BM') return 'image/bmp'
}

async function inspect(file: string, full: boolean) {
  if (!supported(file) || !(await lstat(file)).isFile()) return
  const handle = await open(file, 'r')
  try {
    const info = await handle.stat()
    if (!info.isFile() || info.size > maxBytes || info.size < 12) return
    const header = Buffer.alloc(12)
    if ((await handle.read(header, 0, 12, 0)).bytesRead !== 12) return
    const type = mime(header)
    if (!type) return
    if (!full) return { type }
    const bytes = Buffer.alloc(info.size)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset)
      if (!bytesRead) return
      offset += bytesRead
    }
    if (mime(bytes) !== type) return
    return { type, url: 'data:' + type + ';base64,' + bytes.toString('base64') }
  } finally {
    await handle.close()
  }
}

function applyPatch(album: Stored, patch: PhotoPatch): Stored {
  const { order, remove, current, ...preferences } = patch
  let items = album.items
  let selected = current ?? album.current
  const byId = new Map(items.map((item) => [item.id, item]))
  if (order) {
    if (
      order.length !== items.length ||
      new Set(order).size !== items.length ||
      order.some((key) => !byId.has(key))
    )
      throw Error('Invalid photo order')
    items = order.map((key) => byId.get(key)!)
  }
  if (remove) {
    const index = items.findIndex((item) => item.id === remove)
    if (index < 0) throw Error('Unknown photo')
    items = items.filter((item) => item.id !== remove)
    if (selected === remove) selected = items[index]?.id ?? items[0]?.id
  }
  if (selected && !items.some((item) => item.id === selected)) throw Error('Unknown photo')
  return { ...album, ...preferences, items, current: selected ?? items[0]?.id }
}

type Thumbnail = (file: string) => Promise<string | null>

// Albums live alongside local preferences. Their opaque keys survive workspace
// undo and are never supplied by a renderer, an MCP client or a filename.
export class PhotoLibrary {
  private readonly directory: string
  private cache = new Map<string, Stored>()
  constructor(
    root: string,
    private readonly thumbnail?: Thumbnail,
  ) {
    this.directory = join(root, 'PhotoWalls')
  }
  private filename(key: string) {
    return join(this.directory, z.uuid().parse(key) + '.json')
  }
  private load(key: string): Stored {
    const cached = this.cache.get(key)
    if (cached) return cached
    const path = this.filename(key)
    const album = existsSync(path)
      ? stored.parse(JSON.parse(readFileSync(path, 'utf8')))
      : { ...emptyAlbum(), items: [] }
    this.cache.set(key, album)
    return album
  }
  private save(key: string, album: Stored): Album {
    const next = { ...album, revision: album.revision + 1 }
    const path = this.filename(key)
    mkdirSync(this.directory, { recursive: true })
    writeFileSync(path + '.tmp', JSON.stringify(next), { mode: 0o600 })
    renameSync(path + '.tmp', path)
    this.cache.set(key, next)
    return expose(next)
  }
  retain(keys: Set<string>) {
    for (const key of this.cache.keys()) if (!keys.has(key)) this.cache.delete(key)
    if (!existsSync(this.directory)) return
    for (const name of readdirSync(this.directory)) {
      const key = name.replace(/\.json(?:\.tmp)?$/, '')
      if (name !== key && z.uuid().safeParse(key).success && !keys.has(key))
        unlinkSync(join(this.directory, name))
    }
  }
  read(key: string) {
    return expose(this.load(key))
  }
  async add(key: string, files: string[], active: () => boolean): Promise<PhotoResult> {
    const before = this.load(key)
    const additions: Stored['items'] = []
    const identity = (file: string) => (process.platform === 'win32' ? file.toLowerCase() : file)
    const seen = new Set(before.items.map((item) => identity(item.file)))
    for (const file of files) {
      if (!active()) return { album: emptyAlbum(), error: 'missing' }
      const name = identity(file)
      if (seen.has(name) || !(await inspect(file, false).catch(() => undefined))) continue
      seen.add(name)
      additions.push({ id: randomUUID(), file })
    }
    if (!active()) return { album: emptyAlbum(), error: 'missing' }
    const latest = this.load(key)
    if (latest !== before) return { album: expose(latest), error: 'conflict' }
    const items = [...before.items, ...additions]
    const album = additions.length
      ? this.save(key, { ...before, items, current: before.current ?? items[0].id })
      : expose(before)
    return { album, skipped: files.length - additions.length }
  }
  update(key: string, revision: number, patch: PhotoPatch): PhotoResult {
    const album = this.load(key)
    if (album.revision !== revision) return { album: expose(album), error: 'conflict' }
    return { album: this.save(key, applyPatch(album, patch)) }
  }
  async image(key: string, id: string, small: boolean): Promise<string | null> {
    const file = this.load(key).items.find((item) => item.id === id)?.file
    if (!file) return null
    if (small && this.thumbnail) {
      if (!(await inspect(file, false).catch(() => undefined))) return null
      const thumb = await this.thumbnail(file).catch(() => null)
      if (thumb) return thumb
    }
    const photo = await inspect(file, true).catch(() => undefined)
    return photo?.url ?? null
  }
}
