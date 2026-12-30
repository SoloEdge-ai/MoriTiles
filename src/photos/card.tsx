import { useEffect, useMemo, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  ImageOff,
  ImagePlus,
  Pause,
  Play,
  Plus,
  SlidersHorizontal,
} from 'lucide-react'
import type { Translate } from '../ui/primitives'
import type { Album } from './model'
import { useAlbum } from './use-album'

type Props = { cardId: string; t: Translate; suspended: boolean; manage: () => void }
type Frame = { id: string; src: string }

function useSlides(cardId: string, album: Album | undefined, suspended: boolean) {
  const [choice, choose] = useState<{ album: Album; id: string }>()
  const [missing, mark] = useState<{ album: Album; ids: Set<string> }>()
  const [frames, display] = useState<Frame[]>([])
  const ids = useMemo(
    () =>
      album?.items.map((item) => item.id).filter((id) => missing?.album !== album || !missing.ids.has(id)) ??
      [],
    [album, missing],
  )
  const selected = choice?.album === album ? choice?.id : album?.current
  // When a file disappears, continue with its successor in the original order.
  let index = selected ? ids.indexOf(selected) : 0
  if (index < 0 && album && ids.length) {
    const position = album.items.findIndex(({ id }) => id === selected)
    const next = album.items.find(({ id }, i) => i > position && !missing?.ids.has(id))
    index = next ? ids.indexOf(next.id) : 0
  }
  const target = ids[index]
  // Remove a deleted photo immediately, even while its replacement is decoding.
  const visible = frames.filter((frame) => ids.includes(frame.id))
  const active = visible.at(-1)?.id

  // Decode before revealing the new frame. Keep at most one prior frame for the dissolve.
  useEffect(() => {
    if (!album || !target) {
      display((prev) => (prev.length ? [] : prev))
      return
    }
    if (active === target) return
    let disposed = false
    async function load(album: Album) {
      try {
        const src = await window.mori.photoImage(cardId, target, false)
        if (disposed) return
        if (!src) throw Error('Image unavailable')
        const image = new Image()
        image.src = src
        await image.decode()
        if (!disposed) display((prev) => [...prev.filter((item) => item.id === active), { id: target, src }])
      } catch {
        if (!disposed)
          mark((prev) => ({ album, ids: new Set(prev?.album === album ? prev.ids : []).add(target) }))
      }
    }
    void load(album)
    return () => {
      disposed = true
    }
  }, [album, cardId, target, active])

  // A timer advances only local presentation state. User changes are persisted separately.
  useEffect(() => {
    if (!album || album.paused || suspended || ids.length < 2 || active !== target) return
    const timer = setTimeout(() => {
      const step = album.shuffle ? 1 + Math.floor(Math.random() * (ids.length - 1)) : 1
      choose({ album, id: ids[(index + step) % ids.length] })
    }, album.interval * 1000)
    return () => clearTimeout(timer)
  }, [album, suspended, active, target, index, ids])

  function finishFade() {
    display((prev) => (prev.length > 1 ? prev.filter((item) => item.id === active) : prev))
  }
  return { frames: visible, ids, index, finishFade, target }
}

export function PhotoCard({ cardId, t, suspended, manage }: Props) {
  const { album, busy, notice, add, update } = useAlbum(cardId, t)
  const { frames, ids, index, finishFade, target } = useSlides(cardId, album, suspended || busy)
  const previous = t('Previous photo', '上一张')
  const next = t('Next photo', '下一张')
  const pause = album?.paused ? t('Resume slideshow', '继续播放') : t('Pause slideshow', '暂停播放')
  const settings = t('Manage photos', '管理图片')
  const unavailable = !!album?.items.length && !ids.length
  const empty = album && !ids.length
  const navigate = (delta: number) => void update({ current: ids[(index + delta + ids.length) % ids.length] })
  async function edit() {
    // Start the gallery on the photo the person was viewing.
    if (target && target !== album?.current) await update({ current: target })
    manage()
  }
  return (
    <div className={'photo-wall' + (empty ? ' photo-empty' : '')} aria-label={t('Photo wall', '图片墙')}>
      <div className="photo-drag drag" />
      {target &&
        frames.map(({ id, src }, i) => {
          const current = i === frames.length - 1
          return (
            <img
              key={id}
              className={'photo-frame' + (current ? ' front' : '')}
              data-photo-stage={current ? id : undefined}
              onAnimationEnd={current ? finishFade : undefined}
              src={src}
              alt=""
              draggable={false}
              style={{ objectFit: album?.fit }}
            />
          )
        })}
      {empty && (
        <div className="photo-placeholder" data-photo-empty="">
          {unavailable ? <ImageOff aria-hidden /> : <ImagePlus aria-hidden />}
          {unavailable && <small>{t('No available photos', '暂无可用图片')}</small>}
          <button data-photo-add="" className="primary" disabled={busy} onClick={add}>
            <Plus />
            {t('Add photos', '添加图片')}
          </button>
        </div>
      )}
      <button
        data-photo-manage=""
        className="photo-manage"
        onClick={edit}
        disabled={busy}
        aria-label={settings}
        title={settings}
      >
        <SlidersHorizontal />
      </button>
      {!!ids.length && (
        <div className="photo-transport">
          <span data-photo-count="">
            {index + 1} / {ids.length}
          </span>
          {ids.length > 1 && (
            <>
              <button
                data-photo-prev=""
                aria-label={previous}
                title={previous}
                disabled={busy}
                onClick={() => navigate(-1)}
              >
                <ChevronLeft />
              </button>
              <button
                data-photo-toggle=""
                aria-label={pause}
                title={pause}
                aria-pressed={album?.paused}
                disabled={busy}
                onClick={() => void update({ current: target, paused: !album?.paused })}
              >
                {album?.paused ? <Play /> : <Pause />}
              </button>
              <button
                data-photo-next=""
                aria-label={next}
                title={next}
                disabled={busy}
                onClick={() => navigate(1)}
              >
                <ChevronRight />
              </button>
            </>
          )}
        </div>
      )}
      {notice && (
        <div className="photo-notice" role="alert">
          {notice}
        </div>
      )}
    </div>
  )
}
