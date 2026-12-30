import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PhotoLibrary } from '../src/photos/library'
import { albumSchema, photoRequest } from '../src/photos/model'

const active = () => true
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'MoriTiles-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const folder = join(root, 'Slides')
  mkdirSync(folder)
  return { root, folder, library: new PhotoLibrary(root), key: randomUUID() }
}

// Single-pixel GIFs with distinct palette entries for ordering and replacement checks.
function photo(path: string, red: number) {
  const bytes = Buffer.from('47494638396101000100800000000000ffffff2c00000000010001000002024401003b', 'hex')
  bytes[13] = red
  writeFileSync(path, bytes)
  return 'data:image/gif;base64,' + bytes.toString('base64')
}

test('folder requests carry a revision and never accept a renderer-supplied path', () => {
  for (const action of ['folder', 'detach']) {
    const base = { cardId: 'wall', action }
    assert.ok(!photoRequest.safeParse(base).success)
    assert.ok(photoRequest.safeParse({ ...base, revision: 0 }).success)
    assert.ok(!photoRequest.safeParse({ ...base, revision: 0, folder: 'Slides' }).success)
    assert.ok(!photoRequest.safeParse({ ...base, revision: 0, path: 'Slides' }).success)
  }
})

test('a folder exposes only its name and naturally sorted top-level images', async (t) => {
  const { key, library, root, folder } = fixture(t)
  const ten = photo(join(folder, 'slide10.gif'), 10)
  const two = photo(join(folder, 'slide2.GIF'), 2)
  mkdirSync(join(folder, 'nested'))
  photo(join(folder, 'nested', 'slide1.gif'), 1)
  photo(join(folder, 'ignored.txt'), 3)
  writeFileSync(join(folder, 'invalid.jpg'), 'not an image')
  if (process.platform !== 'win32') {
    const outside = join(root, 'outside.gif')
    photo(outside, 9)
    symlinkSync(outside, join(folder, 'link.gif'))
  }
  const { album } = await library.useFolder(key, 0, folder, active)
  assert.deepEqual(albumSchema.parse(album), album)
  assert.deepEqual(album.folder, { name: 'Slides', unavailable: false })
  assert.doesNotMatch(JSON.stringify(album), /MoriTiles-test-|slide2|slide10|data:image/)
  assert.equal(album.items.length, 2)
  assert.equal(await library.image(key, album.items[0].id, false), two)
  assert.equal(await library.image(key, album.items[1].id, false), ten)
  assert.deepEqual((await library.refresh(key, active)).album, album)
})

test('refresh picks up new, renamed, replaced and deleted images and preserves other selections', async (t) => {
  const { key, library, folder } = fixture(t)
  const refresh = async () => (await library.refresh(key, active)).album
  const { album } = await library.useFolder(key, 0, folder, active)
  assert.deepEqual(album.items, [])
  assert.equal(album.folder?.unavailable, false)
  const a = join(folder, 'a.gif')
  const b = join(folder, 'b.gif')
  const c = join(folder, 'c.gif')
  photo(b, 21)
  const one = await refresh()
  assert.ok(one.revision > album.revision)
  const id = one.items[0].id
  assert.equal(one.current, id)
  const original = photo(a, 22)
  const two = await refresh()
  assert.equal(two.items[1].id, id)
  assert.equal(two.current, id)
  renameSync(a, c)
  const moved = await refresh()
  assert.equal(moved.items[0].id, id)
  assert.equal(await library.image(key, moved.items[1].id, false), original)
  const replacement = photo(c, 23)
  // Coarse filesystem timestamps should still change for a same-size overwrite.
  utimesSync(c, 1710000000, 1710000000)
  const changed = await refresh()
  const replaced = changed.items[1].id
  assert.notEqual(replaced, moved.items[1].id)
  assert.equal(await library.image(key, replaced, false), replacement)
  rmSync(b)
  const remaining = await refresh()
  assert.equal(remaining.current, replaced)
  assert.equal(await library.image(key, id, false), null)
  rmSync(c)
  const empty = await refresh()
  assert.deepEqual(empty.items, [])
  assert.equal(empty.current, undefined)
  assert.equal(empty.folder?.unavailable, false)
})

test('folder playback survives restart and disconnect restores the manual gallery', async (t) => {
  const { key, library, root, folder } = fixture(t)
  const manual = ['one.gif', 'two.gif'].map((name) => join(root, name))
  manual.forEach((file, i) => photo(file, i))
  const added = (await library.add(key, manual, active)).album
  const saved = library.update(key, added.revision, { current: added.items[1].id }).album
  const source = join(folder, 'scene.gif')
  photo(source, 42)
  const bytes = readFileSync(source)
  const wall = (await library.useFolder(key, saved.revision, folder, active)).album
  assert.equal(wall.items.length, 1)
  assert.equal(await library.image(key, saved.items[1].id, false), null)
  const preferences = { paused: true, interval: 42, fit: 'contain' as const, shuffle: true }
  const paused = library.update(key, wall.revision, preferences).album
  const restarted = new PhotoLibrary(root)
  assert.equal(restarted.folder(key), folder)
  photo(join(folder, 'new.gif'), 43)
  const updated = (await restarted.refresh(key, active)).album
  assert.equal(updated.items.length, 2)
  assert.equal(updated.paused, true)
  assert.equal(restarted.detach(key, paused.revision).error, 'conflict')
  const detached = restarted.detach(key, updated.revision).album
  assert.equal(detached.folder, undefined)
  assert.equal(detached.current, saved.current)
  assert.deepEqual(detached.items, saved.items)
  const { paused: stopped, interval, fit, shuffle } = detached
  assert.deepEqual({ paused: stopped, interval, fit, shuffle }, preferences)
  assert.equal(new PhotoLibrary(root).folder(key), undefined)
  assert.equal(await restarted.image(key, updated.items[0].id, false), null)
  assert.deepEqual(readFileSync(source), bytes)
})

test('manual writes cannot change a folder-backed gallery', async (t) => {
  const { key, library, root, folder } = fixture(t)
  const outside = join(root, 'manual.gif')
  photo(outside, 7)
  photo(join(folder, 'scene.gif'), 8)
  photo(join(folder, 'view.gif'), 9)
  const { album } = await library.useFolder(key, 0, folder, active)
  const [a, b] = album.items.map((item) => item.id)
  assert.throws(() => library.update(key, album.revision, { remove: a }))
  assert.throws(() => library.update(key, album.revision, { order: [b, a] }))
  await assert.rejects(library.add(key, [outside], active))
  assert.deepEqual(library.read(key), album)
})

test('unavailable folders recover and reject replacement links', async (t) => {
  const { key, library, root, folder } = fixture(t)
  photo(join(folder, 'scene.gif'), 35)
  photo(join(folder, 'view.gif'), 36)
  const { album } = await library.useFolder(key, 0, folder, active)
  const current = album.items[1].id
  library.update(key, album.revision, { current })
  const moved = join(root, 'Offline')
  renameSync(folder, moved)
  symlinkSync(moved, folder, process.platform === 'win32' ? 'junction' : 'dir')
  assert.equal(await library.image(key, current, false), null)
  const offline = (await library.refresh(key, active)).album
  assert.equal(offline.folder?.unavailable, true)
  assert.deepEqual(offline.items, [])
  assert.equal(library.folder(key), folder)
  unlinkSync(folder)
  assert.deepEqual((await library.refresh(key, active)).album, offline)
  renameSync(moved, folder)
  const available = (await library.refresh(key, active)).album
  assert.equal(available.folder?.unavailable, false)
  assert.equal(available.items.length, 2)
  assert.equal(available.current, current)
})

test('abandoned selection and stale scans cannot replace the active source', async (t) => {
  const { root, key, library, folder } = fixture(t)
  photo(join(folder, 'item.gif'), 1)
  const other = join(root, 'Other')
  mkdirSync(other)
  photo(join(other, 'second.gif'), 2)
  const album = (await library.useFolder(key, 0, folder, active)).album
  const invalid = await library.useFolder(key, album.revision, join(root, 'Missing'), active)
  assert.deepEqual(invalid, { error: 'failed', album })
  let alive = true
  const choosing = library.useFolder(key, album.revision, other, () => alive)
  alive = false
  await choosing
  assert.deepEqual(library.read(key), album)
  assert.equal((await library.useFolder(key, 0, other, active)).error, 'conflict')
  const replacement = (await library.useFolder(key, album.revision, other, active)).album
  assert.equal(replacement.folder?.name, 'Other')
  photo(join(other, 'extra.gif'), 3)
  const scanning = library.refresh(key, active)
  const manual = library.detach(key, replacement.revision).album
  await scanning
  assert.deepEqual(library.read(key), manual)
  assert.equal(library.folder(key), undefined)
})
