import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bindShortcut, shortcutFromKey, shortcutPattern, defaultShortcut } from '../src/shortcuts'

test('record physical shortcuts and reject unsupported keys', () => {
  const key = { ctrlKey: true, altKey: true, metaKey: false, shiftKey: false, code: 'KeyM' }
  assert.equal(shortcutFromKey(key, false), defaultShortcut)
  assert.equal(shortcutFromKey({ ...key, ctrlKey: false, metaKey: true }, true), defaultShortcut)
  assert.equal(
    shortcutFromKey({ ...key, shiftKey: true, code: 'Digit9' }, false),
    'CommandOrControl+Alt+Shift+9',
  )
  assert.equal(shortcutFromKey({ ...key, ctrlKey: false, altKey: false }, false), undefined)
  for (const code of ['Escape', 'Enter', 'F13', 'Space', 'AltLeft'])
    assert.equal(shortcutFromKey({ ...key, code }, false), undefined)
  assert.ok(!shortcutPattern.test('Shift+Q'))
})

test('reserve before saving, roll back on failure, restore defaults', () => {
  const active = new Set([defaultShortcut])
  const register = (key: string) => {
    active.add(key)
    return true
  }
  const remove = (key: string) => active.delete(key)
  let saved = defaultShortcut
  const custom = 'Alt+F7'
  assert.throws(
    () =>
      bindShortcut(
        saved,
        custom,
        () => false,
        remove,
        () => (saved = custom),
      ),
    /unavailable/,
  )
  assert.equal(saved, defaultShortcut)
  assert.throws(
    () =>
      bindShortcut(saved, custom, register, remove, () => {
        throw Error('disk')
      }),
    /disk/,
  )
  assert.deepEqual([...active], [defaultShortcut])
  bindShortcut(saved, custom, register, remove, () => (saved = custom))
  assert.deepEqual([...active], [custom])
  bindShortcut(saved, defaultShortcut, register, remove, () => (saved = defaultShortcut))
  assert.deepEqual([...active], [defaultShortcut])
})
