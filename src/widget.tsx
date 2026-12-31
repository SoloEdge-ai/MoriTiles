import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { focusFor } from './day/agenda'
import { projectName } from './projects/task-text'
import { CalendarClock, Ellipsis, Leaf, Lock, Plus, Trees } from 'lucide-react'
import type { Resolved, View } from './model'
import { ClockCard } from './clock-card'
import { WeatherCard } from './weather-card'
import { PhotoCard } from './photos/card'
import { ResizeHandles, useCardGesture } from './resize-handles'
import { CardOptions } from './card-options'
import { TaskRow, type TaskContext } from './ui/task-row'
import { Progress } from './ui/primitives'
import type { Action, WidgetPatch } from './actions'
import { taskKey } from './projects/planning'
import { CarryOver } from './day/carry-over'

type Props = {
  resume?: import('./card-geometry').Gesture['resume']
  view: View
  card: Resolved
  title: string
  context: TaskContext
  act: Action
  addTask: (id?: string) => void
}
export function Widget({ view, card, title, context, act, addTask, resume }: Props) {
  const root = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const list = root.current?.querySelector('.list')
    if (list && resume?.scroll) list.scrollTop = resume.scroll
  }, [])
  const [options, menu] = useState(false)
  const gesture = useCardGesture(card.id, card.locked || options)
  const { snapshot: s, settings } = view
  const { t } = context
  const widget = (fields: Pick<WidgetPatch, 'locked' | 'visible'>) =>
    void act('widget', { id: card.id, ...fields, expectedVersion: s.version })
  return (
    <article ref={root} className={'widget ' + card.kind + (card.locked ? ' locked' : '')} {...gesture}>
      {card.kind === 'clock' ? (
        <ClockCard lang={settings.language} />
      ) : card.kind === 'weather' ? (
        <WeatherCard cardId={card.id} lang={settings.language} />
      ) : card.kind === 'photos' ? (
        <PhotoCard
          cardId={card.id}
          initialSlide={resume?.slide}
          t={t}
          suspended={options || view.photoEditing.includes(card.id)}
          manage={() => void act('photoEditor', { cardId: card.id })}
        />
      ) : (
        <TaskCard act={act} card={card} context={context} title={title} addTask={addTask} view={view} />
      )}
      <button
        aria-label={t('Options', '更多')}
        title={t('Options', '更多')}
        className="ellipsis"
        aria-haspopup="dialog"
        aria-expanded={options}
        onClick={() => menu(true)}
      >
        <Ellipsis />
      </button>
      {!card.locked && !options && <ResizeHandles />}
      {options && (
        <CardOptions
          t={t}
          title={title}
          locked={card.locked}
          canUndo={!!s.undoId}
          onClose={() => menu(false)}
          onLock={() => widget({ locked: !card.locked })}
          onHide={() => widget({ visible: false })}
          onManage={() => void act('hub')}
          onUndo={() => void act('undo', { undoId: s.undoId!, expectedVersion: s.version })}
        />
      )}
    </article>
  )
}

function TaskCard({ view, card, title, context, addTask, act }: Props) {
  const { snapshot: s } = view
  const { t } = context
  const today = card.kind === 'today'
  const [time, setTime] = useState(() => new Date().toTimeString().slice(0, 5))
  useEffect(() => {
    if (!today) return
    const timer = setInterval(() => setTime(new Date().toTimeString().slice(0, 5)), 5000)
    return () => clearInterval(timer)
  }, [today])
  const plan = s.plans.find((p) => p.date === s.date)
  const { task, session, event, busy } = focusFor(s.today, plan, time)
  const list = today
    ? task
      ? [task, ...s.today.filter((x) => x !== task)]
      : s.today
    : s.tasks
        .filter((x) => x.projectId === card.projectId && x.status !== 'canceled')
        .sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done'))
  const done = list.filter((i) => i.status === 'done').length
  const projects = new Map(s.projects.map((p) => [p.id, projectName(p, t)]))
  const running = !!session?.startedAt
  const ready = !!session && session.start <= time && session.end > time && !busy
  const canStart =
    ready && !s.plans.some((p) => p.sessions.some((slot) => slot.startedAt && !slot.finishedAt))
  const sessionButton = session && (running || canStart) && (
    <button
      className="session-control"
      onClick={() =>
        act('session', {
          date: s.date,
          projectId: session.projectId,
          id: session.id,
          start: session.start,
          expectedVersion: s.version,
          action: running ? 'finish' : 'start',
        })
      }
    >
      {running ? t('Finish session', '结束本段') : t('Start', '开始')}
    </button>
  )
  return (
    <>
      <header className="drag">
        <Trees className="trees" />
        <h2 title={title}>{title}</h2>
        <small>
          {done} / {list.length}
        </small>
        {card.locked && <Lock size={14} />}
      </header>
      {!today && <Progress done={done} total={list.length} label={t('Progress', '进度')} />}
      <section className="list">
        {today && event && (
          <button className="fixed-event" onClick={() => act('today')}>
            <CalendarClock size={14} />
            {busy ? t('Until ', '忙至 ') + event.end : event.start}
            <span>{event.label || t('Busy', '忙碌')}</span>
          </button>
        )}
        {list.map((item) => {
          const featured = today && item === task
          const row = (
            <TaskRow
              key={taskKey(item)}
              item={item}
              featured={featured}
              project={today ? projects.get(item.projectId) : undefined}
              {...context}
            />
          )
          return featured ? (
            <div key={taskKey(item)} className="next">
              <small>
                <Leaf size={14} />
                {running ? t('In progress', '进行中') : ready ? t('Now', '现在') : t('Up next', '接下来')}
                {session && (
                  <time>
                    {session.start}–{session.end}
                  </time>
                )}
              </small>
              {row}
              {sessionButton}
            </div>
          ) : (
            row
          )
        })}
        {today && <CarryOver key={s.date} s={s} act={act} context={context} compact />}
        {!list.length && !(today && s.carryOver.length) && (
          <p className="muted">{t('No tasks', '暂无任务')}</p>
        )}
      </section>
      <div className="card-footer">
        <button className="addline" onClick={() => addTask(card.projectId)}>
          <Plus />
          {t('Add task', '添加任务')}
        </button>
        {today && (
          <button
            className="show-plan"
            onClick={() => act('today')}
            aria-label={t('Plan today', '安排今天')}
            title={t('Plan today', '安排今天')}
          >
            <CalendarClock />
          </button>
        )}
      </div>
    </>
  )
}
