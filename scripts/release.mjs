import { createHash, sign, verify } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const dir = 'artifacts/release'
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const file = 'MoriTiles-Setup.exe'
const data = readFileSync(join(dir, file))
assert.ok(data.length > 1024 * 1024 && data.length < 300 * 1024 * 1024)
const sha256 = createHash('sha256').update(data).digest('hex')
const platform = 'win32-x64'
const message = Buffer.from([version, file, platform, data.length, sha256].join('|'))
const pkg = { version, file, platform, bytes: data.length, sha256 }
const path = join(dir, 'MoriTiles-update.yaml')
if (process.argv.includes('--sign')) {
  const key = Buffer.from(process.env.MORITILES_SIGNING_KEY, 'base64')
  const signature = sign(null, message, { key, type: 'pkcs8', format: 'der' }).toString('base64')
  // JSON is a YAML 1.2 subset. The client accepts this exact set of fields.
  writeFileSync(path, JSON.stringify({ ...pkg, signature }, null, 2))
  writeFileSync(join(dir, 'SHA256SUMS'), sha256 + '  ' + file + '\n')
}
const { signature, ...payload } = JSON.parse(readFileSync(path, 'utf8'))
const { publicKey } = JSON.parse(readFileSync('src/release-key.json', 'utf8'))
assert.deepEqual(payload, pkg)
assert.ok(
  verify(
    null,
    message,
    { key: Buffer.from(publicKey, 'base64'), type: 'spki', format: 'der' },
    Buffer.from(signature, 'base64'),
  ),
)
console.log('Verified release signature and SHA-256:', sha256)
