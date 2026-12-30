import { randomUUID } from 'node:crypto'
import { readdir, lstat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { fileStamp, photoDigest, supported } from './files'
import { framingSchema, type Framing } from './model'

export const savedFrame = z.strictObject({
  view: framingSchema,
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  stamp: z.string(),
})
export type FramedItem = { id: string; frame?: z.infer<typeof savedFrame> }
export const manualPhoto = z.strictObject({
  id: z.uuid(),
  file: z.string().refine(supported),
  frame: savedFrame.optional(),
})
type ManualPhoto = z.infer<typeof manualPhoto>

export function publicPhoto({ id, frame }: FramedItem) {
  return frame ? { id, framing: frame.view } : { id }
}

export async function identify(
  file: string,
  view: Framing,
  previous?: FramedItem['frame'],
  expected?: string,
) {
  const stamp = await fileStamp(file)
  if (!stamp || (expected && stamp !== expected)) return
  const digest = previous?.stamp === stamp ? previous.digest : await photoDigest(file, stamp)
  if (!digest || (previous && previous.digest !== digest)) return
  return { view, digest, stamp }
}

// Device, file number and size narrow the search. Never identify a picture
// by its content alone, since distinct copies can have different framing.
export function fileKey(stamp: string) {
  return stamp.split(':', 3).join(':')
}

// Batch simultaneous renames by parent. A permanently removed selection should
// not make us enumerate a large, unchanged directory on every poll.
type DirectoryIndex = Map<string, string | null>
const missed = new WeakMap<ManualPhoto, bigint>()
async function renamedFile(item: ManualPhoto, active: () => boolean, cache: Map<string, DirectoryIndex>) {
  const directory = dirname(item.file)
  const frame = item.frame!
  const key = fileKey(frame.stamp)
  const parent = await lstat(directory, { bigint: true }).catch(() => undefined)
  if (!parent?.isDirectory() || missed.get(item) === parent.mtimeNs) return
  let index = cache.get(directory)
  if (!index) {
    index = new Map()
    const entries = await readdir(directory, { withFileTypes: true }).catch(() => undefined)
    if (!entries) return
    for (const entry of entries) {
      if (!active()) return
      if (!entry.isFile()) continue
      const file = join(directory, entry.name)
      const stamp = await fileStamp(file)
      if (!stamp) continue
      const identity = fileKey(stamp)
      index.set(identity, index.has(identity) ? null : file)
    }
    cache.set(directory, index)
  }
  const candidate = index.get(key)
  if (!candidate) missed.set(item, parent.mtimeNs)
  return candidate ?? undefined
}

// Only look for an already selected file in its original parent. A manual
// selection never gains additional images just because a directory changed.
export async function refreshManual(items: ManualPhoto[], active: () => boolean) {
  let next = items
  const cache = new Map<string, DirectoryIndex>()
  for (const [i, item] of items.entries()) {
    if (!active()) return items
    if (!item.frame) continue
    const stamp = await fileStamp(item.file)
    if (stamp === item.frame.stamp) continue
    const moved =
      (!stamp || fileKey(stamp) !== fileKey(item.frame.stamp)) && (await renamedFile(item, active, cache))
    if (!stamp && !moved) continue
    const file = moved || item.file
    const frame = await identify(file, item.frame.view, item.frame)
    if (!frame && !stamp) continue
    if (next === items) next = items.slice()
    next[i] = frame ? { ...item, file, frame } : { id: randomUUID(), file: item.file }
  }
  return next
}
