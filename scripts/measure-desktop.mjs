import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'

if (process.platform !== 'win32') throw Error('Private memory measurement requires Windows')
const root = mkdtempSync(join(tmpdir(), 'MoriTiles-test-'))
try {
  const env = { ...process.env, MORITILES_TEST_ROOT: root }
  delete env.ELECTRON_RUN_AS_NODE
  const result = spawnSync(electron, ['.', '--login', '--measure-desktop'], {
    env,
    windowsHide: true,
    stdio: 'inherit',
    timeout: 120000,
  })
  if (result.error) throw result.error
  if (result.status !== 0) throw Error('Measurement failed')
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
}
