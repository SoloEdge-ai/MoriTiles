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
import { basename, join } from 'node:path'
import { fileStamp, inspect } from './files'
import { identify, manualPhoto, publicPhoto, refreshManual, type FramedItem } from './photo-identity'
import { folderFile, folderSchema, scanFolder } from './folder'
import { z } from 'zod'
import {
  albumSchema,
  emptyAlbum,
  framingSchema,
  type Framing,
  type Album,
  type PhotoPatch,
  type PhotoResult,
} from './model'

const stored = albumSchema.omit({ folder: true }).extend({
  items: z.array(manualPhoto),
  source: folderSchema.optional(),
})
type Stored = z.infer<typeof stored>
function expose(album: Stored): Album {
  const { source, ...manual } = album
  if (!source) return { ...manual, items: manual.items.map(publicPhoto) }
  return {
    ...manual,
    folder: { name: basename(source.directory), unavailable: source.unavailable },
    current: source.unavailable ? undefined : source.current,
    items: source.unavailable ? [] : source.items.map(publicPhoto),
  }
}
const missing = (): PhotoResult => ({ error: 'missing', album: emptyAlbum() })

function applyPatch(album: Stored, patch: PhotoPatch): Stored {
  const { order, remove, current, ...preferences } = patch
  if (album.source) {
    const { source } = album
    if (order || remove) throw Error('Folder photos are read-only')
    if (current && (source.unavailable || !source.items.some((item) => item.id === current)))
      throw Error('Unknown photo')
    return { ...album, ...preferences, source: current ? { ...source, current } : source }
  }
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
  folder(key: string) {
    return this.load(key).source?.directory
  }
  hasManualFrames(key: string) {
    return this.load(key).items.some((item) => !!item.frame)
  }
  async frame(
    key: string,
    revision: number,
    id: string,
    view: Framing | null,
    active: () => boolean,
  ): Promise<PhotoResult> {
    if (!active()) return missing()
    const album = this.load(key)
    if (revision !== album.revision) return { album: expose(album), error: 'conflict' }
    const { source } = album
    const item = (source ?? album).items.find((entry) => entry.id === id)
    if (!item || source?.unavailable || album.fit !== 'cover')
      return { album: expose(album), error: 'failed' }
    const file = 'file' in item ? item.file : await folderFile(source!, id)
    if (!file) return missing()
    const frame = view
      ? await identify(file, framingSchema.parse(view), item.frame, 'stamp' in item ? item.stamp : undefined)
      : undefined
    if (!active()) return missing()
    const latest = this.load(key)
    if (latest !== album) return { album: expose(latest), error: 'conflict' }
    if (view && !frame) return { album: expose(album), error: 'failed' }
    if (!frame && !item.frame) return { album: expose(album) }
    const replace = <T extends FramedItem>(entry: T) => (entry.id === id ? { ...entry, frame } : entry)
    const updated = source
      ? { ...album, source: { ...source, items: source.items.map(replace) } }
      : { ...album, items: album.items.map(replace) }
    return { album: this.save(key, updated) }
  }
  async useFolder(
    key: string,
    revision: number,
    directory: string,
    active: () => boolean,
  ): Promise<PhotoResult> {
    if (!active()) return missing()
    const album = this.load(key)
    if (revision !== album.revision) return { album: expose(album), error: 'conflict' }
    const previous = album.source?.directory === directory ? album.source : undefined
    const source = await scanFolder(directory, previous, active)
    if (!active()) return missing()
    const latest = this.load(key)
    if (latest !== album) return { album: expose(latest), error: 'conflict' }
    if (!source) return { album: expose(album), error: 'failed' }
    return { album: source === previous ? expose(album) : this.save(key, { ...album, source }) }
  }
  detach(key: string, revision: number): PhotoResult {
    const album = this.load(key)
    if (revision !== album.revision) return { album: expose(album), error: 'conflict' }
    const { source, ...manual } = album
    return { album: source ? this.save(key, manual) : expose(album) }
  }
  async refresh(key: string, active: () => boolean): Promise<PhotoResult> {
    if (!active()) return missing()
    const album = this.load(key)
    const previous = album.source
    if (!previous) {
      const items = await refreshManual(album.items, active)
      if (!active()) return missing()
      const latest = this.load(key)
      if (latest !== album) return { album: expose(latest), error: 'conflict' }
      if (items === album.items) return { album: expose(album) }
      const index = album.items.findIndex((item) => item.id === album.current)
      return { album: this.save(key, { ...album, items, current: items[index]?.id }) }
    }
    const scanned = await scanFolder(previous.directory, previous, active)
    if (!active()) return missing()
    const latest = this.load(key)
    if (latest !== album) return { album: expose(latest), error: 'conflict' }
    const source = scanned ?? (previous.unavailable ? previous : { ...previous, unavailable: true })
    return { album: source === previous ? expose(album) : this.save(key, { ...album, source }) }
  }
  async add(key: string, files: string[], active: () => boolean): Promise<PhotoResult> {
    const before = this.load(key)
    if (before.source) throw Error('Folder photos are read-only')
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
    const album = this.load(key)
    const item = (album.source ?? album).items.find((item) => item.id === id)
    if (!item) return null
    const file = 'file' in item ? item.file : await folderFile(album.source!, id)
    if (!file) return null
    if (item.frame && (await fileStamp(file)) !== item.frame.stamp) return null
    if (small && this.thumbnail) {
      if (!(await inspect(file, false).catch(() => undefined))) return null
      const thumb = await this.thumbnail(file).catch(() => null)
      if (thumb) return thumb
    }
    const photo = await inspect(file, true).catch(() => undefined)
    return photo?.url ?? null
  }
}
