import { useCallback, useEffect, useRef, useState } from 'react'
import type { Translate } from '../ui/primitives'
import type { Album, Framing, PhotoPatch, PhotoResult } from './model'

export function useAlbum(cardId: string, t: Translate) {
  const [album, setAlbum] = useState<Album>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<PhotoResult['error']>()
  const [skipped, setSkipped] = useState(0)
  const queue = useRef<Promise<number | null> | null>(null)

  const accept = useCallback((result: PhotoResult) => {
    setAlbum((current) => (current && current.revision >= result.album.revision ? current : result.album))
  }, [])

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const result = await window.mori.photos({ cardId, action: 'read' })
        if (!active) return
        accept(result)
        if (result.error) setError(result.error)
      } catch {
        if (active) setError('failed')
      }
    }
    const off = window.mori.onPhotos((id) => {
      if (id === cardId) void load()
    })
    void load()
    return () => {
      active = false
      off()
    }
  }, [cardId, accept])

  // Blurring the interval and clicking another control can commit two edits in one turn.
  async function submit(
    change: PhotoPatch | { id: string; framing: Framing | null } | 'add' | 'folder' | 'detach',
  ) {
    if (!album) return
    const previous = queue.current ?? Promise.resolve(album.revision)
    const current = previous
      .then(async (revision) => {
        if (revision === null) return null
        const result = await window.mori.photos(
          typeof change !== 'string'
            ? 'framing' in change
              ? { cardId, action: 'frame', revision, ...change }
              : { cardId, action: 'update', revision, patch: change }
            : change === 'add'
              ? { cardId, action: change }
              : { cardId, action: change, revision },
        )
        accept(result)
        setError(result.error)
        setSkipped(result.skipped ?? 0)
        return result.error ? null : result.album.revision
      })
      .catch(() => {
        setError('failed')
        return null
      })
    queue.current = current
    setBusy(true)
    await current
    if (queue.current === current) {
      queue.current = null
      setBusy(false)
    }
  }

  useEffect(() => {
    if (!skipped) return
    const timer = setTimeout(() => setSkipped(0), 4000)
    return () => clearTimeout(timer)
  }, [skipped])
  const notice =
    error === 'conflict'
      ? t('Photos changed. Try again.', '图片已变更，请重试。')
      : error === 'missing'
        ? t('Photo wall unavailable', '图片墙不可用')
        : error
          ? t('Could not load or save photos.', '无法读取或保存图片。')
          : skipped
            ? t('Skipped ' + skipped + ' files', '已跳过 ' + skipped + ' 个文件')
            : ''
  return {
    album,
    busy,
    notice,
    update: (patch: PhotoPatch) => submit(patch),
    saveFrame: (id: string, framing: Framing | null) => submit({ id, framing }),
    add: () => submit('add'),
    chooseFolder: () => submit('folder'),
    detach: () => submit('detach'),
    pending: queue,
  }
}
