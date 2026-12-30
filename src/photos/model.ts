import { z } from 'zod'
import { id, version } from '../model'

const itemId = z.uuid()
const timing = z.number().int().min(1).max(86400)
const fit = z.enum(['cover', 'contain'])
export const albumSchema = z.strictObject({
  items: z.array(z.strictObject({ id: itemId })),
  revision: version,
  current: itemId.optional(),
  folder: z.strictObject({ name: z.string(), unavailable: z.boolean() }).optional(),
  interval: timing,
  fit,
  shuffle: z.boolean(),
  paused: z.boolean(),
})
export type Album = z.infer<typeof albumSchema>

const update = z.strictObject({
  interval: timing.optional(),
  fit: fit.optional(),
  shuffle: z.boolean().optional(),
  paused: z.boolean().optional(),
  current: itemId.optional(),
  order: z.array(itemId).optional(),
  remove: itemId.optional(),
})
export const photoRequest = z.discriminatedUnion('action', [
  z.strictObject({ cardId: id, action: z.literal('read') }),
  z.strictObject({ cardId: id, action: z.literal('add') }),
  z.strictObject({ cardId: id, action: z.literal('folder'), revision: version }),
  z.strictObject({ cardId: id, action: z.literal('detach'), revision: version }),
  z.strictObject({ cardId: id, action: z.literal('update'), revision: version, patch: update }),
])
export const imageRequest = z.strictObject({ cardId: id, id: itemId, thumbnail: z.boolean() })
export type PhotoRequest = z.infer<typeof photoRequest>
export type PhotoPatch = z.infer<typeof update>
export type PhotoResult = { album: Album; skipped?: number; error?: 'conflict' | 'failed' | 'missing' }
export const emptyAlbum = (): Album => ({
  items: [],
  revision: 0,
  interval: 30,
  fit: 'cover',
  shuffle: false,
  paused: false,
})
