import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, Check, FolderSync, ImageOff, Images, Shuffle, Trash2 } from 'lucide-react'
import { CloseButton, type Translate } from '../ui/primitives'
import '../ui/editor.css'
import type { Album, PhotoPatch } from './model'
import { useAlbum } from './use-album'
import { PhotoSources } from './sources'

type Props = { cardId: string; t: Translate; close: () => void }
type Change = (patch: PhotoPatch) => Promise<void>

function Thumbnail({
  cardId,
  id,
  t,
  label,
  selected,
  select,
}: {
  cardId: string
  id: string
  t: Translate
  label: string
  selected: boolean
  select: () => void
}) {
  const node = useRef<HTMLButtonElement>(null)
  const [src, display] = useState<string | null>()
  useEffect(() => {
    if (selected) node.current?.scrollIntoView({ block: 'nearest' })
  }, [selected, label])
  useEffect(() => {
    let generation = 0
    const observer = new IntersectionObserver(
      (entries) => {
        const request = ++generation
        if (!entries.at(-1)?.isIntersecting) {
          display(undefined)
          return
        }
        void window.mori
          .photoImage(cardId, id, true)
          .catch(() => null)
          .then((result) => {
            if (request === generation) display(result)
          })
      },
      { rootMargin: '80px' },
    )
    observer.observe(node.current!)
    return () => {
      generation++
      observer.disconnect()
    }
  }, [cardId, id])
  const description = src === null ? label + t(' (unavailable)', '（不可用）') : label
  return (
    <button
      type="button"
      className="photo-thumb"
      ref={node}
      data-photo-select={id}
      aria-label={description}
      title={description}
      aria-pressed={selected}
      onClick={select}
    >
      {src ? (
        <img src={src} draggable={false} alt="" onError={() => display(null)} />
      ) : src === null ? (
        <ImageOff />
      ) : null}
      {selected && (
        <span>
          <Check />
        </span>
      )}
    </button>
  )
}

function Gallery({
  cardId,
  t,
  album,
  update,
}: {
  cardId: string
  t: Translate
  album: Album
  update: Change
}) {
  const ids = album.items.map((item) => item.id)
  const index = Math.max(0, album.current ? ids.indexOf(album.current) : 0)
  const move = (step: number) => {
    const order = ids.slice()
    const [item] = order.splice(index, 1)
    order.splice(index + step, 0, item)
    void update({ order })
  }
  const earlier = t('Move earlier', '前移')
  const later = t('Move later', '后移')
  if (!ids.length)
    return (
      <div className="photo-blank">
        <Images />
        {album.folder?.unavailable ? t('Folder unavailable', '文件夹不可用') : t('No photos', '暂无图片')}
      </div>
    )
  return (
    <section className="photo-gallery">
      <div className="photo-grid">
        {ids.map((id, i) => (
          <Thumbnail
            key={id}
            cardId={cardId}
            id={id}
            t={t}
            selected={i === index}
            label={t('Photo ', '图片 ') + (i + 1)}
            select={() => void update({ current: id })}
          />
        ))}
      </div>
      <div className="photo-gallery-controls">
        <small>
          {index + 1} / {ids.length}
        </small>
        {!album.folder && (
          <>
            <button
              type="button"
              data-photo-left=""
              title={earlier}
              aria-label={earlier}
              disabled={index === 0}
              onClick={() => move(-1)}
            >
              <ArrowLeft />
            </button>
            <button
              type="button"
              data-photo-right=""
              title={later}
              aria-label={later}
              disabled={index === ids.length - 1}
              onClick={() => move(1)}
            >
              <ArrowRight />
            </button>
            <button type="button" data-photo-remove="" onClick={() => void update({ remove: ids[index] })}>
              <Trash2 />
              {t('Remove', '移除')}
            </button>
          </>
        )}
      </div>
    </section>
  )
}

function Interval({ seconds, t }: { seconds: number; t: Translate }) {
  const [minutes, setMinutes] = useState(seconds % 60 === 0)
  return (
    <div className="photo-interval">
      <label htmlFor="photo-interval">{t('Change every', '轮播间隔')}</label>
      <div
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.closest('form')?.requestSubmit()
        }}
      >
        <input
          data-photo-interval=""
          id="photo-interval"
          name="interval"
          type="number"
          min={1}
          max={minutes ? 1440 : 86400}
          step={1}
          required
          defaultValue={seconds / (seconds % 60 === 0 ? 60 : 1)}
        />
        <select
          data-photo-unit=""
          name="unit"
          aria-label={t('Time unit', '时间单位')}
          value={minutes ? 'minutes' : 'seconds'}
          onChange={(e) => {
            const selected = e.target.value === 'minutes'
            setMinutes(selected)
            const form = e.currentTarget.form
            if (form) queueMicrotask(() => form.requestSubmit())
          }}
        >
          <option value="seconds">{t('Seconds', '秒')}</option>
          <option value="minutes">{t('Minutes', '分钟')}</option>
        </select>
      </div>
    </div>
  )
}

export function PhotoEditor({ cardId, t, close }: Props) {
  const source = useAlbum(cardId, t)
  const { album, update, busy, notice, pending } = source
  const form = useRef<HTMLFormElement>(null)
  const finish = async (discardInvalid = false) => {
    if (!discardInvalid && !form.current?.reportValidity()) return
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    if (pending.current && (await pending.current) === null) return
    close()
  }
  useEffect(() => {
    function dismiss(e: KeyboardEvent) {
      if (e.key === 'Escape' && !e.isComposing) void finish(true)
    }
    window.addEventListener('keydown', dismiss)
    return () => window.removeEventListener('keydown', dismiss)
  }, [])
  function commit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const seconds = Number(data.get('interval')) * (data.get('unit') === 'minutes' ? 60 : 1)
    if (album && seconds !== album.interval) void update({ interval: seconds })
  }
  return (
    <div className="editor-window">
      <form
        ref={form}
        data-photo-editor=""
        className="editor photo-editor"
        aria-busy={busy}
        onSubmit={commit}
      >
        <header>
          <Images />
          <h3>{t('Photo wall', '图片墙')}</h3>
          <CloseButton t={t} onClose={() => void finish()} />
        </header>
        <div className="fields">
          {album && (
            <>
              {album.folder && (
                <div className="photo-folder-name">
                  <FolderSync aria-hidden />
                  <b data-photo-folder-name="" title={album.folder.name} dir="auto">
                    {album.folder.name || t('Linked folder', '已同步文件夹')}
                  </b>
                </div>
              )}
              <Gallery cardId={cardId} album={album} update={update} t={t} />
              <Interval t={t} key={album.interval} seconds={album.interval} />
              <label className="photo-fit">
                {t('Display', '显示方式')}
                <select
                  data-photo-fit=""
                  value={album.fit}
                  onChange={(e) => void update({ fit: e.target.value === 'contain' ? 'contain' : 'cover' })}
                >
                  <option value="cover">{t('Fill frame', '填满画面')}</option>
                  <option value="contain">{t('Fit entire photo', '完整显示')}</option>
                </select>
              </label>
              <label className="photo-shuffle preference-switch">
                <Shuffle />
                {t('Shuffle', '随机播放')}
                <input
                  data-photo-shuffle=""
                  type="checkbox"
                  checked={album.shuffle}
                  onChange={(e) => void update({ shuffle: e.target.checked })}
                />
              </label>
            </>
          )}
        </div>
        <div className="editor-actions">
          {notice && (
            <p role="alert" className="late">
              {notice}
            </p>
          )}
          <PhotoSources source={source} t={t} />
        </div>
      </form>
    </div>
  )
}
