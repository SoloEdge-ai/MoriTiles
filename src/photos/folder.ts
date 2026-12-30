import { randomUUID } from 'node:crypto'
import { lstat, readdir } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { z } from 'zod'
import { fileStamp, inspect, localPath, supported } from './files'
import { fileKey, identify, savedFrame } from './photo-identity'

const entry = z.strictObject({
  id: z.uuid(),
  name: z.string().refine((name) => name === basename(name) && name !== '.' && name !== '..'),
  stamp: z.string(),
  frame: savedFrame.optional(),
})
export const folderSchema = z.strictObject({
  directory: z.string().refine(localPath),
  items: z.array(entry),
  current: z.uuid().optional(),
  unavailable: z.boolean(),
})
export type Folder = z.infer<typeof folderSchema>
type Entry = Folder['items'][number]
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

export async function directoryStamp(directory: string) {
  if (!localPath(directory)) return
  const stat = await lstat(directory, { bigint: true }).catch(() => undefined)
  if (!stat?.isDirectory()) return
  return { identity: [stat.dev, stat.ino].join(':'), modified: stat.mtimeNs }
}

async function readEntry(directory: string, name: string, old?: Entry): Promise<Entry | undefined> {
  const file = join(directory, name)
  const stamp = await fileStamp(file)
  if (!stamp) return
  if (old?.stamp === stamp) return old
  if (await inspect(file, false)) return { name, stamp, id: randomUUID() }
}

// Only direct regular files are eligible. Check headers for new or modified
// files and retain the IDs of unchanged entries so active slides keep playing.
export async function scanFolder(
  directory: string,
  previous: Folder | undefined,
  active: () => boolean,
): Promise<Folder | undefined> {
  if (!active() || !(await directoryStamp(directory))) return
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => undefined)
  if (!entries) return
  const old = new Map(previous?.items.map((item) => [item.name, item]))
  const names = entries.filter((e) => e.isFile() && supported(join(directory, e.name))).map((e) => e.name)
  names.sort((a, b) => byName.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0))
  const items: Entry[] = []
  for (let i = 0; i < names.length; i += 8) {
    if (!active()) return
    const batch = await Promise.all(
      names.slice(i, i + 8).map((name) => readEntry(directory, name, old.get(name)).catch(() => undefined)),
    )
    for (const item of batch) if (item) items.push(item)
  }
  if (!active() || !(await directoryStamp(directory))) return
  if (
    previous &&
    !previous.unavailable &&
    items.length === previous.items.length &&
    items.every((item, i) => item === previous.items[i])
  )
    return previous
  if (previous) await restoreFraming(directory, previous.items, items, active)
  const index = previous?.items.findIndex((item) => item.id === previous.current) ?? -1
  const selected = previous?.items[index]
  const current =
    items.find((item) => item.id === selected?.id) ??
    items.find((item) => item.name === selected?.name) ??
    items[index] ??
    items[0]
  return { directory, items, current: current?.id, unavailable: false }
}

async function restoreFraming(directory: string, previous: Entry[], items: Entry[], active: () => boolean) {
  const retained = new Set(items.map((item) => item.id))
  const candidates = new Map<string, Entry[]>()
  for (const old of previous) {
    if (!old.frame || retained.has(old.id)) continue
    const key = fileKey(old.stamp)
    candidates.set(key, [...(candidates.get(key) ?? []), old])
  }
  if (!candidates.size) return
  const seen = new Set<string>()
  for (const [i, item] of items.entries()) {
    if (!active()) return
    if (item.frame) continue
    const matches = candidates.get(fileKey(item.stamp))
    if (!matches) continue
    const original = matches.length === 1 ? matches[0] : matches.find((entry) => entry.name === item.name)
    if (!original?.frame || seen.has(original.id)) continue
    const frame = await identify(join(directory, item.name), original.frame.view, original.frame, item.stamp)
    if (!frame) continue
    seen.add(original.id)
    items[i] = { ...item, id: original.id, frame }
  }
}

export async function folderFile(folder: Folder, id: string) {
  if (folder.unavailable) return
  const item = folder.items.find((item) => item.id === id)
  if (item && (await directoryStamp(folder.directory))) return join(folder.directory, item.name)
}
