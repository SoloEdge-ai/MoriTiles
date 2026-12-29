import { basename, dirname, join, resolve } from 'node:path'
import { homedir, tmpdir } from 'node:os'

// Resolve the same profile in the desktop and Node entry points.
const mock = process.env.MORITILES_TEST_ROOT
if (
  mock &&
  (dirname(resolve(mock)) !== resolve(tmpdir()) || !/^MoriTiles-test-[a-zA-Z0-9]+$/.test(basename(mock)))
)
  throw Error('Invalid test root')

const base =
  process.platform === 'win32'
    ? process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')
    : process.platform === 'darwin'
      ? join(homedir(), 'Library', 'Application Support')
      : process.env.XDG_CONFIG_HOME || join(homedir(), '.config')

export const testing = !!mock
export const root = mock ?? join(base, 'MoriTiles')
