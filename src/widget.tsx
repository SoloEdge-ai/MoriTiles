import { useState } from 'react'
import { Ellipsis, Leaf, Lock, Plus, Trees } from 'lucide-react'
import type { Resolved, View } from './model'
import { ClockCard } from './clock-card'
import { WeatherCard } from './weather-card'
import { ResizeHandles } from './resize-handles'
import { CardOptions } from './card-options'
import { TaskRow, type TaskContext } from './ui/task-row'
import { Progress } from './ui/primitives'
import type { Action, WidgetPatch } from './actions'
import { taskKey } from './projects/planning'

type Props = {
  view: View
  card: Resolved
  title: string
  context: TaskContext
  act: Action
  addTask: (id?: string) => void
}
export function Widget({ view, card, title, context, act, addTask }: Props) {
  const [options, menu] = useState(false)
  const { snapshot: s, settings } = view
  const { t } = context
  const widget = (fields: Pick<WidgetPatch, 'locked' | 'visible'>) =>
    void act('widget', { id: card.id, ...fields, expectedVersion: s.version })
  return (
    <article className={'widget ' + card.kind}>
      {card.kind === 'clock' ? (
        <ClockCard lang={settings.language} />
      ) : card.kind === 'weather' ? (
        <WeatherCard lang={settings.language} />
      ) : (
        <TaskCard card={card} context={context} title={title} addTask={addTask} view={view} />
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

function TaskCard({ view, card, title, context, addTask }: Omit<Props, 'act'>) {
  const { snapshot: s } = view
  const { t } = context
  const today = card.kind === 'today'
  const list = today
    ? s.today
    : s.tasks.filter((x) => x.projectId === card.projectId).sort((a, b) => Number(a.done) - Number(b.done))
  const done = list.filter((i) => i.done).length
  const projects = new Map(s.projects.map((p) => [p.id, p.title]))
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
        {list.map((item, index) => {
          const featured = today && index === 0 && !item.done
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
                {t('Up next', '接下来')}
              </small>
              {row}
            </div>
          ) : (
            row
          )
        })}
        {!list.length && <p className="muted">{t('No tasks', '暂无任务')}</p>}
      </section>
      <button className="addline" onClick={() => addTask(card.projectId)}>
        <Plus />
        {t('Add task', '添加任务')}
      </button>
    </>
  )
}
