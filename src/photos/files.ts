import { lstat, open } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import type { BigIntStats } from 'node:fs'
import { extname, isAbsolute } from 'node:path'

export const localPath = (file: string) => isAbsolute(file) && !/^[\\/]{2}/.test(file)
export const formats = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp']
const maxBytes = 40 * 1024 * 1024
export const supported = (file: string) =>
  localPath(file) && formats.includes(extname(file).slice(1).toLowerCase())

const stampOf = (info: BigIntStats) => [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':')
export async function fileStamp(file: string) {
  if (!supported(file)) return
  const info = await lstat(file, { bigint: true }).catch(() => undefined)
  if (info?.isFile() && info.size >= 12 && info.size <= maxBytes) return stampOf(info)
}

// A rename can alter ctime. Confirm candidate matches from the opened file
// and discard a digest if the file changed during the read.
export async function photoDigest(file: string, stamp: string) {
  if ((await fileStamp(file)) !== stamp) return
  const handle = await open(file, 'r')
  try {
    const info = await handle.stat({ bigint: true })
    if (stampOf(info) !== stamp) return
    const hash = createHash('sha256')
    const buffer = Buffer.allocUnsafe(128 * 1024)
    let remaining = Number(info.size)
    while (remaining > 0) {
      const { bytesRead } = await handle.read(buffer, 0, Math.min(remaining, buffer.length), null)
      if (!bytesRead) return
      hash.update(buffer.subarray(0, bytesRead))
      remaining -= bytesRead
    }
    if (stampOf(await handle.stat({ bigint: true })) === stamp) return hash.digest('hex')
  } finally {
    await handle.close()
  }
}

// Never return a local file path or trust a filename extension as a media type.
function mime(b: Buffer) {
  if (b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png'
  if (b[0] === 255 && b[1] === 216 && b[2] === 255) return 'image/jpeg'
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  if (['GIF87a', 'GIF89a'].includes(b.toString('ascii', 0, 6))) return 'image/gif'
  if (b.toString('ascii', 0, 2) === 'BM') return 'image/bmp'
}

export async function inspect(file: string, full: boolean) {
  if (!supported(file) || !(await lstat(file)).isFile()) return
  const handle = await open(file, 'r')
  try {
    const info = await handle.stat()
    if (!info.isFile() || info.size > maxBytes || info.size < 12) return
    const header = Buffer.alloc(12)
    if ((await handle.read(header, 0, 12, 0)).bytesRead !== 12) return
    const type = mime(header)
    if (!type) return
    if (!full) return { type }
    const bytes = Buffer.alloc(info.size)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset)
      if (!bytesRead) return
      offset += bytesRead
    }
    if (mime(bytes) !== type) return
    return { type, url: 'data:' + type + ';base64,' + bytes.toString('base64') }
  } finally {
    await handle.close()
  }
}
