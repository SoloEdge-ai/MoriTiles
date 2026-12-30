import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PhotoLibrary } from '../src/photos/library'
import { albumSchema, emptyAlbum, imageRequest, photoRequest } from '../src/photos/model'
import { Workspace } from '../src/workspace'

const active = () => true
// A single pixel, generated entirely from a GIF header, palette and image block.
const pixel = Buffer.from('47494638396101000100800000000000ffffff2c00000000010001000002024401003b', 'hex')
function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'MoriTiles-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const files = ['one.gif', 'two.GIF', 'three.gif'].map((name) => join(dir, name))
  files.forEach((path) => writeFileSync(path, pixel))
  return { dir, files, library: new PhotoLibrary(dir), key: randomUUID() }
}

test('only selected raster images become opaque photo references', async (t) => {
  const { dir, files, library, key } = fixture(t)
  const [one, two, large] = files
  const wrong = join(dir, 'wrong.jpg')
  const unsupported = join(dir, 'unknown.svg')
  writeFileSync(wrong, '<svg xmlns="http://www.w3.org/2000/svg"></svg>')
  writeFileSync(unsupported, pixel)
  truncateSync(large, 41 * 1024 * 1024)
  const inputs = [one, one, wrong, unsupported, large, 'relative.gif', join(dir, 'gone.gif'), two]
  const { album, skipped } = await library.add(key, inputs, active)
  assert.equal(skipped, inputs.length - 2)
  assert.equal(album.items.length, 2)
  assert.deepEqual(albumSchema.parse(album), album)
  assert.equal(album.current, album.items[0].id)
  assert.ok(!JSON.stringify(album).includes('one.gif'))
  const duplicate = await library.add(key, [one, two], active)
  assert.equal(duplicate.skipped, 2)
  assert.deepEqual(duplicate.album, album)
  const data = 'data:image/gif;base64,' + pixel.toString('base64')
  assert.equal(await library.image(key, album.items[0].id, false), data)
  assert.equal(await library.image(randomUUID(), album.items[0].id, false), null)
  assert.equal(await library.image(key, one, false), null)
  rmSync(one)
  assert.equal(await library.image(key, album.items[0].id, false), null)
  const restarted = new PhotoLibrary(dir, async () => 'thumbnail')
  assert.equal(await restarted.image(key, album.items[0].id, true), null)
  assert.equal(await restarted.image(key, album.items[1].id, true), 'thumbnail')
  assert.equal(await restarted.image(key, album.items[1].id, false), data)
})

test('reordering, selecting and removing photos preserves preferences and original files', async (t) => {
  const { dir, files, library, key } = fixture(t)
  const { album } = await library.add(key, files, active)
  const [a, b, c] = album.items.map((item) => item.id)
  for (const order of [
    [a, a, b],
    [a, b],
    [a, b, randomUUID()],
  ])
    assert.throws(() => library.update(key, album.revision, { order }))
  assert.throws(() => library.update(key, album.revision, { current: randomUUID() }))
  assert.deepEqual(library.read(key), album)
  const options = { fit: 'contain' as const, interval: 120, paused: true, shuffle: true }
  const changed = library.update(key, album.revision, { ...options, order: [c, a, b], current: a }).album
  assert.deepEqual(
    changed.items.map((i) => i.id),
    [c, a, b],
  )
  const restarted = new PhotoLibrary(dir)
  assert.deepEqual(restarted.read(key), { ...changed, ...options, current: a })
  const next = restarted.update(key, changed.revision, { remove: a }).album
  assert.equal(next.current, b)
  const wrapped = restarted.update(key, next.revision, { remove: b }).album
  assert.equal(wrapped.current, c)
  const cleared = restarted.update(key, wrapped.revision, { remove: c }).album
  assert.equal(cleared.current, undefined)
  assert.equal(cleared.items.length, 0)
  files.forEach((file) => assert.deepEqual(readFileSync(file), pixel))
})

test('canceled pickers and stale edits never replace newer preferences', async (t) => {
  const { files, key, library } = fixture(t)
  const pending = library.add(key, files, active)
  const edited = library.update(key, 0, { interval: 45 }).album
  assert.deepEqual(await pending, { error: 'conflict', album: edited })
  assert.deepEqual(library.update(key, 0, { paused: true }), { error: 'conflict', album: edited })
  let alive = true
  const canceled = library.add(key, [files[0]], () => alive)
  alive = false
  assert.equal((await canceled).error, 'missing')
  assert.deepEqual((await library.add(key, [], active)).album, edited)
  assert.deepEqual(library.read(key), edited)
})

test('photo requests reject caller-supplied files, invalid IDs and out-of-range intervals', () => {
  const cardId = 'gallery'
  const update = (interval: number) =>
    photoRequest.safeParse({ action: 'update', cardId, revision: 0, patch: { interval } }).success
  assert.ok(update(1) && update(86400))
  assert.ok(!update(0) && !update(1.5) && !update(86401))
  assert.ok(!photoRequest.safeParse({ cardId, action: 'add', files: ['file.gif'] }).success)
  assert.ok(!photoRequest.safeParse({ cardId, action: 'update', revision: 1, patch: { items: [] } }).success)
  assert.ok(!imageRequest.safeParse({ cardId, id: 'file.gif', thumbnail: true }).success)
  assert.ok(!imageRequest.safeParse({ cardId, id: randomUUID(), file: 'file.gif', thumbnail: false }).success)
})

test('photo bindings survive hiding and undo, but never follow a reused widget ID', async (t) => {
  const { dir, files, library } = fixture(t)
  const area = { x: 0, y: 0, width: 900, height: 600 }
  const ws = new Workspace(dir, () => [
    {
      id: 'screen',
      primary: true,
      scale: 1,
      rotation: 0,
      orientation: 'landscape',
      bounds: area,
      workArea: area,
      pixels: area,
      workPixels: area,
    },
  ])
  try {
    const card = { id: 'gallery', kind: 'photos' }
    assert.throws(() => ws.widget({ ...card, albumKey: randomUUID() }))
    const created = ws.widget(card)
    const key = ws.photoBindings().current.get(card.id)!
    const { album } = await library.add(key, files, active)
    const snapshot = ws.read()
    assert.equal(snapshot.version, created.version)
    assert.equal(snapshot.undoId, created.undoId)
    for (const privateValue of [key, 'albumKey', 'one.gif', album.items[0].id])
      assert.ok(!JSON.stringify(snapshot).includes(privateValue))
    ws.widget({ id: card.id, visible: false })
    library.retain(ws.photoBindings().retained)
    assert.equal(ws.photoBindings().current.get(card.id), key)
    const removed = ws.widget({ id: card.id, remove: true })
    assert.equal(ws.photoBindings().current.size, 0)
    library.retain(ws.photoBindings().retained)
    ws.undo({ undoId: removed.undoId, expectedVersion: removed.version })
    assert.equal(ws.photoBindings().current.get(card.id), key)
    assert.deepEqual(new PhotoLibrary(dir).read(key), album)
    ws.widget({ id: card.id, remove: true })
    ws.widget(card)
    const bindings = ws.photoBindings()
    const fresh = bindings.current.get(card.id)!
    assert.notEqual(fresh, key)
    library.retain(bindings.retained)
    assert.deepEqual(library.read(fresh), emptyAlbum())
    assert.deepEqual(new PhotoLibrary(dir).read(key), emptyAlbum())
    files.forEach((file) => assert.deepEqual(readFileSync(file), pixel))
  } finally {
    ws.close()
  }
})
