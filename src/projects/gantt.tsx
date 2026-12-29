import { useState } from 'react'
import { ChevronLeft, ChevronRight, ChevronDown } from 'lucide-react'
import type { Lang, Todo } from '../model'
import { Completion, type TaskContext } from '../ui/task-row'
import { dayNumber, dayText, schedule, taskKey, type Group } from './planning'
import './gantt.css'

type Props = {
  groups: Group[]
  context: TaskContext
  lang: Lang
  folded: string[]
  toggle: (id: string) => void
}
export function Gantt({ groups, context, lang, folded, toggle }: Props) {
  const { t, today } = context
  const [anchor, setAnchor] = useState<number>()
  const [count, setCount] = useState(14)
  const now = dayNumber(today)
  const first = anchor ?? now - 1
  const days = Array.from({ length: count }, (_, i) => first + i)
  const weekday = new Intl.DateTimeFormat(lang, { weekday: 'short', timeZone: 'UTC' })
  const date = (n: number) => new Date(dayText(n) + 'T00:00:00Z')
  const range = new Intl.DateTimeFormat(lang, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
  const grid = { gridTemplateColumns: 'repeat(' + count + ', minmax(0,1fr))' }
  const show = (n: number) => setAnchor(n - 1)
  function row(item: Todo) {
    const block = schedule(item, first, count)
    const label = [
      item.planned && t('Plan ', '计划 ') + item.planned,
      item.due && t('Due ', '截止 ') + item.due,
    ]
      .filter(Boolean)
      .join(' · ')
    const edit = () => context.edit(item)
    return (
      <div className={'gantt-row' + (item.status === 'done' ? ' done' : '')} key={taskKey(item)}>
        <div className="gantt-name">
          <Completion item={item} t={t} toggle={context.toggle} />
          <button title={item.text} onClick={edit}>
            <b>{item.text}</b>
          </button>
        </div>
        <div className="gantt-track" style={grid}>
          {days.map((n, i) => (
            <span key={n} className={n === now ? 'current-day' : ''} style={{ gridColumn: i + 1 }} />
          ))}
          {!block ? (
            <button className="unscheduled" onClick={edit}>
              {t('Unscheduled', '未排期')}
            </button>
          ) : block.before || block.after ? (
            <button
              title={label}
              className={'locate-date ' + (block.before ? 'earlier' : 'later')}
              onClick={() => show(block.plan ?? block.due!)}
            >
              {block.before && <ChevronLeft />}
              {item.planned ?? item.due}
              {block.after && <ChevronRight />}
            </button>
          ) : (
            <>
              {block.span > 1 && !block.reversed && (
                <button
                  className="period"
                  style={{ gridColumn: block.start + 1 + ' / span ' + block.span }}
                  title={label}
                  aria-label={label}
                  onClick={edit}
                />
              )}
              {(['plan', 'due'] as const).map((kind) => {
                const n = block[kind]
                if (n === null || n < first || n >= first + count) return null
                const both = block.plan === block.due
                if (both && kind === 'plan') return null
                return (
                  <button
                    key={kind}
                    onClick={edit}
                    className={
                      'date-mark ' +
                      kind +
                      (both ? ' both' : '') +
                      (item.status !== 'done' && kind === 'due' && n < now ? ' overdue' : '')
                    }
                    style={{ gridColumn: n - first + 1 }}
                    title={label}
                    aria-label={label}
                  />
                )
              })}
            </>
          )}
        </div>
      </div>
    )
  }
  return (
    <section className="gantt">
      <div className="time-controls">
        <button aria-label={t('Previous', '上一段')} onClick={() => setAnchor(first - count)}>
          <ChevronLeft />
        </button>
        <button onClick={() => setAnchor(undefined)}>{t('Today', '今天')}</button>
        <button aria-label={t('Next', '下一段')} onClick={() => setAnchor(first + count)}>
          <ChevronRight />
        </button>
        <strong>{range.formatRange(date(first), date(first + count - 1))}</strong>
        <select
          value={count}
          aria-label={t('Days', '天数')}
          onChange={(e) => setCount(Number(e.target.value))}
        >
          {[7, 14, 28].map((n) => (
            <option key={n} value={n}>
              {n}
              {t(' days', ' 天')}
            </option>
          ))}
        </select>
      </div>
      <div className="gantt-scroll">
        <div style={{ minWidth: 184 + count * 31 }}>
          <div className="gantt-row date-header">
            <div className="gantt-name">
              <i />
              {t('Plan', '计划')}
              <i />
              {t('Due', '截止')}
            </div>
            <div className="gantt-track" style={grid}>
              {days.map((n) => (
                <time key={n} dateTime={dayText(n)} className={n === now ? 'current-day' : ''}>
                  {weekday.format(date(n))}
                  <b>{date(n).getUTCDate()}</b>
                </time>
              ))}
            </div>
          </div>
          {groups.map(({ project, tasks, total, complete }) => {
            const collapsed = folded.includes(project.id)
            return (
              <div key={project.id}>
                <button className="gantt-group" aria-expanded={!collapsed} onClick={() => toggle(project.id)}>
                  <ChevronDown />
                  <b title={project.title}>{project.title}</b>
                  <span>
                    {complete} / {total}
                  </span>
                </button>
                {!collapsed && tasks.map(row)}
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
