import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, writeFileSync, renameSync, rmSync, utimesSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { centered, magnify, pan, photoRect } from '../src/photos/framing'
import { PhotoLibrary } from '../src/photos/library'
import { albumSchema, photoRequest } from '../src/photos/model'

const active = () => true
const left = { x: 0.3, y: 0.5, zoom: 2 }
const right = { x: 0.7, y: 0.6, zoom: 3 }
const photo = Buffer.from('47494638396101000100800000000000ffffff2c00000000010001000002024401003b', 'hex')
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'MoriTiles-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const folder = join(root, 'album')
  mkdirSync(folder)
  const first = join(folder, '01.gif'),
    second = join(folder, '02.gif'),
    renamed = join(folder, '03.gif')
  for (const file of [first, second]) writeFileSync(file, photo)
  return { root, folder, first, second, renamed, library: new PhotoLibrary(root), key: randomUUID() }
}

test('cover framing clamps both axes across wide, tall and resized cards', () => {
  const box = { width: 240, height: 120 }
  const image = { width: 800, height: 800 }
  const upper = pan(box, image, centered, { x: 600, y: 600 })
  assert.deepEqual(upper, { x: 0.5, y: 0.25, zoom: 1 })
  assert.deepEqual(photoRect(box, image, upper), { width: 240, height: 240, top: 0, left: 0 })
  const lower = pan(box, image, upper, { x: -600, y: -600 })
  assert.equal(lower.y, 0.75)
  for (const size of [box, { width: 361, height: 247 }, { width: 267, height: 800 }]) {
    for (const source of [image, { width: 1920, height: 720 }, { width: 700, height: 1536 }]) {
      for (const view of [upper, lower, left, right, { x: 0, y: 1, zoom: 4 }]) {
        const rect = photoRect(size, source, view)
        assert.ok(rect.left <= 0 && rect.top <= 0)
        assert.ok(rect.left + rect.width >= size.width && rect.top + rect.height >= size.height)
      }
    }
  }
  assert.equal(photoRect({ width: 480, height: 180 }, image, upper).top, -30)
})
test('wheel zoom keeps the pointed part of a photo fixed and respects the zoom limits', () => {
  const box = { width: 400, height: 300 },
    image = { width: 1600, height: 600 },
    pivot = { x: 120, y: 64 }
  const zoomed = magnify(box, image, centered, 2, pivot)
  const before = photoRect(box, image, centered),
    after = photoRect(box, image, zoomed)
  assert.equal((pivot.x - before.left) / before.width, (pivot.x - after.left) / after.width)
  assert.equal((pivot.y - before.top) / before.height, (pivot.y - after.top) / after.height)
  assert.equal(magnify(box, image, zoomed, 20, pivot).zoom, 4)
  assert.equal(magnify(box, image, zoomed, 0.01, pivot).zoom, 1)
})

test('framing IPC accepts only bounded focus, zoom and opaque item IDs', () => {
  const request = { cardId: 'gallery', action: 'frame', revision: 1, id: randomUUID(), framing: left }
  assert.ok(photoRequest.safeParse(request).success)
  assert.ok(photoRequest.safeParse({ ...request, framing: null }).success)
  for (const invalid of [
    { x: -0.1 },
    { y: 1.1 },
    { zoom: 0 },
    { zoom: 4.1 },
    { x: NaN },
    { zoom: Infinity },
    { digest: 'x' },
  ]) {
    assert.ok(!photoRequest.safeParse({ ...request, framing: { ...left, ...invalid } }).success)
  }
  assert.ok(!photoRequest.safeParse({ ...request, file: 'unknown.gif' }).success)
})

for (const mode of ['folder', 'manual']) {
  test(mode + ' framing follows a rename across restart and distinguishes duplicate files', async (t) => {
    const { key, library, folder, first, second, renamed, root } = fixture(t)
    const { album } =
      mode === 'folder'
        ? await library.useFolder(key, 0, folder, active)
        : await library.add(key, [first, second], active)
    const [a, b] = album.items
    const one = await library.frame(key, album.revision, a.id, left, active)
    const two = await library.frame(key, one.album.revision, b.id, right, active)
    assert.deepEqual(albumSchema.parse(two.album), two.album)
    assert.doesNotMatch(JSON.stringify(two.album), /digest|stamp|\.gif|MoriTiles-test-/)
    renameSync(first, renamed)
    const reopened = new PhotoLibrary(root)
    const moved = (await reopened.refresh(key, active)).album
    assert.ok(moved.revision > two.album.revision)
    assert.equal(moved.current, a.id)
    assert.deepEqual(moved.items.find((item) => item.id === a.id)?.framing, left)
    assert.deepEqual(moved.items.find((item) => item.id === b.id)?.framing, right)
    assert.ok(await reopened.image(key, a.id, false))
    assert.deepEqual((await reopened.refresh(key, active)).album, moved)
    const bytes = Buffer.from(photo)
    bytes[13] = 43
    writeFileSync(renamed, bytes)
    utimesSync(renamed, 1700000000, 1700000000)
    const changed = (await reopened.refresh(key, active)).album
    assert.ok(!changed.items.some((item) => item.id === a.id))
    assert.equal(changed.items.find((item) => item.id !== b.id)?.framing, undefined)
    assert.deepEqual(changed.items.find((item) => item.id === b.id)?.framing, right)
    const reset = await reopened.frame(key, changed.revision, b.id, null, active)
    assert.ok(reset.album.items.every((item) => !item.framing))
    assert.deepEqual(readFileSync(second), photo)
    assert.deepEqual(readFileSync(renamed), bytes)
  })
}
test('stale, canceled and hidden edits cannot overwrite framing', async (t) => {
  const { key, library, folder } = fixture(t)
  const { album } = await library.useFolder(key, 0, folder, active)
  const id = album.items[0].id
  const set = (view = left) => library.frame(key, album.revision, id, view, active)
  assert.equal((await library.frame(key, album.revision, id, left, () => false)).error, 'missing')
  assert.equal((await library.frame(key, album.revision, randomUUID(), left, active)).error, 'failed')
  const pending = set()
  const latest = library.update(key, album.revision, { fit: 'contain' }).album
  assert.equal((await pending).error, 'conflict')
  assert.equal((await set(right)).error, 'conflict')
  assert.equal((await library.frame(key, latest.revision, id, left, active)).error, 'failed')
  assert.deepEqual(library.read(key), latest)
})
