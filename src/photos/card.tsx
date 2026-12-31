import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  FolderSync,
  ImageOff,
  ImagePlus,
  Pause,
  Play,
  SlidersHorizontal,
} from 'lucide-react'
import type { Translate } from '../ui/primitives'
import type { Album } from './model'
import { useAlbum } from './use-album'
import { PhotoSources } from './sources'
import { PhotoFrame, type Slide } from './photo-frame'

type Props = { cardId: string; initialSlide?: string; t: Translate; suspended: boolean; manage: () => void }

function useSlides(cardId: string, album: Album | undefined, suspended: boolean, initialSlide?: string) {
  const [choice, choose] = useState<{ anchor?: string; id: string; transferred?: boolean } | undefined>(
    initialSlide ? { id: initialSlide, transferred: true } : undefined,
  )
  const [missing, mark] = useState<{ album: Album; ids: Set<string> }>()
  const [frames, display] = useState<Slide[]>([])
  const ids = useMemo(
    () =>
      album?.items.map((item) => item.id).filter((id) => missing?.album !== album || !missing.ids.has(id)) ??
      [],
    [album, missing],
  )
  // A folder rescan can update the list without changing the user's selection.
  const anchorRemoved = choice?.anchor && choice.anchor !== album?.current && !ids.includes(choice.anchor)
  const keepChoice =
    choice &&
    !album?.paused &&
    (choice.transferred || choice.anchor === album?.current || anchorRemoved) &&
    ids.includes(choice.id)
  const selected = keepChoice ? choice.id : album?.current
  useEffect(() => {
    if (!album) return
    if (choice && !keepChoice) choose(undefined)
    else if (choice && (choice.transferred || anchorRemoved)) choose({ id: choice.id, anchor: album.current })
  }, [choice, keepChoice, anchorRemoved, album?.current])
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
  const skip = useEffectEvent((id: string) => {
    if (album) mark((prev) => ({ album, ids: new Set(prev?.album === album ? prev.ids : []).add(id) }))
  })
  useEffect(() => {
    if (!target) {
      display((prev) => (prev.length ? [] : prev))
      return
    }
    if (active === target) return
    let disposed = false
    async function load() {
      try {
        const src = await window.mori.photoImage(cardId, target, false)
        if (disposed) return
        if (!src) throw Error('Image unavailable')
        const image = new Image()
        image.src = src
        await image.decode()
        if (!disposed)
          display((prev) => [
            ...prev.filter((item) => item.id === active),
            { id: target, src, width: image.naturalWidth, height: image.naturalHeight },
          ])
      } catch {
        if (!disposed) skip(target)
      }
    }
    void load()
    return () => {
      disposed = true
    }
  }, [cardId, target, active])

  // Read the latest order at timeout without restarting the timer on every folder change.
  const advance = useEffectEvent(() => {
    if (!album || ids.length < 2) return
    const step = album.shuffle ? 1 + Math.floor(Math.random() * (ids.length - 1)) : 1
    choose({ anchor: album.current, id: ids[(index + step) % ids.length] })
  })
  const delay =
    !album?.paused && !suspended && ids.length > 1 && active === target ? album?.interval : undefined
  useEffect(() => {
    if (!delay) return
    const timer = setTimeout(advance, delay * 1000)
    return () => clearTimeout(timer)
  }, [delay, target])

  function step(delta: number) {
    const id = ids[(index + delta + ids.length) % ids.length]
    if (id === album?.current) choose(undefined)
    return id
  }
  function finishFade() {
    display((prev) => (prev.length > 1 ? prev.filter((item) => item.id === active) : prev))
  }
  return { frames: visible, ids, index, finishFade, target, step }
}

export function PhotoCard({ cardId, t, suspended, manage, initialSlide }: Props) {
  const source = useAlbum(cardId, t)
  const { album, busy, notice, update } = source
  const [adjusting, setAdjusting] = useState(false)
  const { frames, ids, index, finishFade, target, step } = useSlides(
    cardId,
    album,
    suspended || busy || adjusting,
    initialSlide,
  )
  const previous = t('Previous photo', '上一张')
  const next = t('Next photo', '下一张')
  const pause = album?.paused ? t('Resume slideshow', '继续播放') : t('Pause slideshow', '暂停播放')
  const settings = t('Manage photos', '管理图片')
  const unavailable = !!album?.items.length && !ids.length
  const empty = album && !ids.length
  const navigate = (delta: number) => void update({ current: step(delta) })
  async function edit() {
    // Start the gallery on the photo the person was viewing.
    if (target && target !== album?.current) await update({ current: target })
    manage()
  }
  return (
    <div className={'photo-wall' + (empty ? ' photo-empty' : '')} aria-label={t('Photo wall', '图片墙')}>
      <div className="photo-drag drag" />
      {target &&
        frames.map((image, i) => {
          const current = i === frames.length - 1
          return (
            <PhotoFrame
              key={image.id}
              image={image}
              current={current}
              interactive={current && target === image.id && !suspended}
              fit={album?.fit ?? 'cover'}
              framing={album?.items.find((item) => item.id === image.id)?.framing}
              save={source.saveFrame}
              adjusting={setAdjusting}
              finishFade={finishFade}
              t={t}
            />
          )
        })}
      {empty && (
        <div className="photo-placeholder" data-photo-empty="">
          {album.folder ? (
            <FolderSync aria-hidden />
          ) : unavailable ? (
            <ImageOff aria-hidden />
          ) : (
            <ImagePlus aria-hidden />
          )}
          {album.folder?.unavailable ? (
            <small data-photo-unavailable="">{t('Folder unavailable', '文件夹不可用')}</small>
          ) : unavailable ? (
            <small>{t('No available photos', '暂无可用图片')}</small>
          ) : (
            album.folder && <small>{t('No photos in folder', '文件夹内暂无图片')}</small>
          )}
          <PhotoSources source={source} t={t} compact />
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
