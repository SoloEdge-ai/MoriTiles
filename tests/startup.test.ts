import { test } from 'node:test'
import assert from 'node:assert/strict'
import { showManager, windowsStartup } from '../src/startup'

test('login restores widgets silently by default and an explicit launch opens the manager', () => {
  assert.equal(showManager(['--login']), false)
  assert.equal(showManager(['--login'], true), true)
  assert.equal(showManager([], false), true)
  assert.equal(showManager(['--login', '--integrations']), true)
  assert.equal(showManager(['MoriTiles.exe', '--login', '--other-flag']), false)
})

test('the login switch reflects Windows approval and changes only its own named user entry', () => {
  let enabled = false
  let writes = 0
  const login = windowsStartup(
    {
      getLoginItemSettings(input) {
        assert.deepEqual(input, { path: 'MoriTiles.exe', args: ['--login'] })
        return {
          launchItems: [
            { scope: 'user', name: 'Other', enabled: true },
            { scope: 'machine', name: 'MoriTiles', enabled: true },
            { scope: 'user', name: 'MoriTiles', enabled },
          ],
        }
      },
      setLoginItemSettings(options) {
        assert.deepEqual(options, {
          path: 'MoriTiles.exe',
          args: ['--login'],
          name: 'MoriTiles',
          openAtLogin: !enabled,
          enabled: !enabled,
        })
        enabled = options.enabled
        writes++
      },
    },
    'MoriTiles.exe',
  )
  assert.equal(login.read(), false)
  assert.equal(writes, 0)
  login.set(true)
  assert.equal(login.read(), true)
  login.set(false)
  assert.equal(login.read(), false)
  assert.equal(writes, 2)
})

test('a rejected login change is reported instead of displaying a false success', () => {
  const login = windowsStartup(
    {
      getLoginItemSettings: () => ({ launchItems: [] }),
      setLoginItemSettings: () => {},
    },
    'MoriTiles.exe',
  )
  assert.throws(() => login.set(true), /Unable to change login startup/)
  assert.equal(login.read(), false)
})
