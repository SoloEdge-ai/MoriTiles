import type { TaskPatch } from '../actions'
import { useState, type DragEvent } from 'react'
import { boardStatuses, statuses, type Status, type Todo } from '../model'
import { Completion, type TaskContext } from '../ui/task-row'
import { taskKey, type Group } from './planning'
import { stageLabels, taskHint } from './task-text'

type Props = { groups: Group[]; context: TaskContext; update: (patch: TaskPatch) => Promise<boolean> }
export function Board({ groups, context, update }: Props) {
  const { t, edit, today, toggle } = context
  const [drag, setDrag] = useState<Todo>()
  const [over, setOver] = useState<Status>()
  const labels = stageLabels(t)
  const items = groups.flatMap(({ project, tasks }) =>
    tasks.map((item) => ({ item, project, hint: taskHint(item, t) })),
  )
  function change(item: Todo, stage: Status) {
    if (stage !== item.status) void update({ projectId: item.projectId, id: item.id, status: stage })
  }
  function stop() {
    setDrag(undefined)
    setOver(undefined)
  }
  function drop(e: DragEvent, stage: Status) {
    e.preventDefault()
    if (drag) change(drag, stage)
    stop()
  }
  return (
    <div className="board">
      {boardStatuses.map((stage) => {
        const cards = items.filter((c) => c.item.status === stage)
        return (
          <section
            key={stage}
            data-stage={stage}
            className={'lane' + (over === stage ? ' over' : '')}
            onDragOver={(e) => {
              if (drag) {
                e.preventDefault()
                setOver(stage)
              }
            }}
            onDrop={(e) => drop(e, stage)}
          >
            <h3>
              <i />
              {labels[stage]}
              <span>{cards.length}</span>
            </h3>
            <div className="lane-body">
              {cards.map(({ item, project, hint }) => (
                <article
                  className={'board-card' + (item.status === 'done' ? ' done' : '')}
                  key={taskKey(item)}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'move'
                    e.dataTransfer.setData('application/x-moritiles-card', 'internal')
                    setDrag(item)
                  }}
                  onDragEnd={stop}
                >
                  <div className="board-name">
                    <Completion item={item} toggle={toggle} t={t} />
                    <button className="board-edit" onClick={() => edit(item)} title={item.text}>
                      <b>{item.text}</b>
                    </button>
                  </div>
                  {hint && (
                    <small className="board-hint" title={hint}>
                      {hint}
                    </small>
                  )}
                  {groups.length > 1 && (
                    <small className="board-project" title={project.title}>
                      {project.title}
                    </small>
                  )}
                  <div className="board-meta">
                    <select
                      aria-label={t('Status', '状态') + ' · ' + item.text}
                      value={stage}
                      onChange={(e) => change(item, e.target.value as Status)}
                    >
                      {statuses.map((k) => (
                        <option key={k} value={k}>
                          {labels[k]}
                        </option>
                      ))}
                    </select>
                    {item.due && (
                      <small
                        className={item.status !== 'done' && item.due < today ? 'late' : ''}
                        title={item.due}
                      >
                        {t('Due ', '截止 ')}
                        {item.due.slice(5)}
                      </small>
                    )}
                  </div>
                </article>
              ))}
              {!cards.length && <div className="empty-lane">—</div>}
            </div>
          </section>
        )
      })}
    </div>
  )
}
