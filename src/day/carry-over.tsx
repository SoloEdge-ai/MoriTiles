import { useState } from 'react'
import { CalendarDays, CalendarPlus, ChevronDown, Check, Clock3, Ellipsis, Ban } from 'lucide-react'
import type { Action, TaskPatch } from '../actions'
import { INBOX, type Snapshot, type Todo } from '../model'
import { Completion, type TaskContext } from '../ui/task-row'
import { CloseButton, Layer, type Translate } from '../ui/primitives'
import { taskKey } from './plan'
import { dayNumber, dayText } from './dates'
import './carry-over.css'

type Props = {
  s: Snapshot
  act: Action
  context: TaskContext
  compact?: boolean
  omit?: string
}

function CarryMenu({
  item,
  t,
  today,
  close,
  apply,
  compact,
}: {
  item: Todo
  t: Translate
  today: string
  close: () => void
  apply: (fields: Pick<TaskPatch, 'planned' | 'status'>) => void
  compact: boolean
}) {
  const [picking, setPicking] = useState(false)
  const tomorrow = dayText(dayNumber(today) + 1)
  const label = t('Reschedule', '改期')
  return (
    <Layer label={item.text} onClose={close} transient={!picking}>
      <div className={'popover carry-menu' + (compact ? ' on-card' : '')}>
        <header>
          <h3 title={item.text}>{item.text}</h3>
          <CloseButton t={t} onClose={close} />
        </header>
        {picking ? (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              const value = String(new FormData(event.currentTarget).get('planned'))
              if (value >= tomorrow) apply({ planned: value })
            }}
          >
            <input
              data-carry-date=""
              type="date"
              required
              min={tomorrow}
              defaultValue={tomorrow}
              name="planned"
              aria-label={label}
              autoFocus
            />
            <button type="submit" className="primary" data-carry-save="">
              <Check />
              {t('Save', '保存')}
            </button>
          </form>
        ) : (
          <div className="option-actions">
            <button data-carry-action="today" onClick={() => apply({ planned: today })}>
              <CalendarPlus />
              {t('Add to Today', '加入今天')}
            </button>
            <button data-carry-action="date" onClick={() => setPicking(true)}>
              <CalendarDays />
              {label}
            </button>
            <button data-carry-action="later" onClick={() => apply({ planned: null })}>
              <Clock3 />
              {t('Later', '稍后再说')}
            </button>
            <button
              data-carry-action="cancel"
              className="carry-cancel"
              onClick={() => apply({ status: 'canceled' })}
            >
              <Ban />
              {t('Cancel task', '取消任务')}
            </button>
          </div>
        )}
      </div>
    </Layer>
  )
}

export function CarryOver({ s, act, context, compact = false, omit }: Props) {
  const { t, edit, toggle } = context
  const [selection, select] = useState<{ key: string; version: number }>()
  const [expanded, expand] = useState<boolean>()
  const [more, showMore] = useState(false)
  const items = omit ? s.carryOver.filter((item) => taskKey(item) !== omit) : s.carryOver
  if (!items.length) return null
  const now = dayNumber(s.date)
  const age = (item: Todo) => now - dayNumber(item.planned!)
  // Start with a small set of recent decisions. Older items remain one click away.
  const recent = items.filter((item) => age(item) <= 7).slice(0, 3)
  const open = expanded ?? !!recent.length
  const shown = more || !recent.length ? items : recent
  const remaining = items.length - shown.length
  const selected = selection?.version === s.version && items.find((item) => taskKey(item) === selection.key)
  const close = () => select(undefined)
  const projects = new Map(s.projects.map((project) => [project.id, project.title]))
  const label = t('Earlier plans', '之前未完成')
  return (
    <section className="carry" data-carry="">
      <button
        className="carry-heading"
        aria-expanded={open}
        onClick={() => {
          expand(!open)
          showMore(false)
        }}
      >
        <ChevronDown />
        {label}
        <span>{items.length}</span>
      </button>
      {open &&
        shown.map((item) => {
          const days = age(item)
          const date = days === 1 ? t('Yesterday', '昨天') : t(days + ' days ago', days + ' 天前')
          const project = item.projectId === INBOX ? '' : projects.get(item.projectId)
          const meta = [date, item.status === 'doing' && t('Resume', '继续'), project]
            .filter(Boolean)
            .join(' · ')
          return (
            <div key={taskKey(item)} className="task carry-row" data-carry-row="">
              <Completion item={item} t={t} toggle={toggle} />
              <button className="edit" title={item.text + ' · ' + meta} onClick={() => edit(item)}>
                <b>{item.text}</b>
                <small title={item.planned!}>{meta}</small>
              </button>
              <button
                className="carry-more"
                data-carry-options=""
                aria-label={t('Options', '更多') + ' · ' + item.text}
                title={t('Options', '更多')}
                aria-haspopup="dialog"
                onClick={() => select({ key: taskKey(item), version: s.version })}
              >
                <Ellipsis />
              </button>
            </div>
          )
        })}
      {open && remaining > 0 && (
        <button className="carry-rest" onClick={() => showMore(true)}>
          {t('Show ' + remaining + ' more', '展开其余 ' + remaining + ' 项')}
        </button>
      )}
      {selected && (
        <CarryMenu
          item={selected}
          today={s.date}
          t={t}
          compact={compact}
          close={close}
          apply={(patch) => {
            close()
            void act('task', {
              projectId: selected.projectId,
              id: selected.id,
              expectedVersion: s.version,
              ...patch,
            })
          }}
        />
      )}
    </section>
  )
}
