import { Check, Flag, RotateCcw } from 'lucide-react'
import type { Todo } from '../model'
import { taskHint } from '../projects/task-text'
import type { Translate } from './primitives'

export type TaskActions = {
  edit: (task: Todo) => void
  toggle: (task: Todo) => void
}
export type TaskContext = TaskActions & { t: Translate; today: string }
type RowProps = TaskContext & { item: Todo; project?: string; featured?: boolean }

export function Completion({ item, t, toggle }: { item: Todo; t: Translate; toggle: TaskActions['toggle'] }) {
  const done = item.status === 'done'
  if (item.status === 'canceled')
    return (
      <button
        className="restore-task"
        title={t('Restore', '恢复')}
        aria-label={t('Restore ', '恢复 ') + item.text}
        onClick={() => toggle(item)}
      >
        <RotateCcw />
      </button>
    )
  return (
    <button
      className="tick"
      aria-pressed={done}
      aria-label={(done ? t('Restore ', '恢复 ') : t('Complete ', '完成 ')) + item.text}
      onClick={() => toggle(item)}
    >
      {done && <Check size={13} />}
    </button>
  )
}
export function TaskRow({ item, project, featured, today, t, edit, toggle }: RowProps) {
  const done = item.status === 'done'
  const action = featured && item.nextAction
  const hint = taskHint(action ? { ...item, nextAction: item.text } : item, t)
  const doing = item.status === 'doing'
  const waiting = item.status === 'waiting'
  const short = (date: string) =>
    date === today ? t('Today', '今天') : date.slice(0, 4) === today.slice(0, 4) ? date.slice(5) : date
  return (
    <div className={'task' + (done ? ' done' : '') + (featured ? ' feature' : '')}>
      <Completion item={item} t={t} toggle={toggle} />
      <button className="edit" onClick={() => edit(item)}>
        <b title={action || item.text}>{action || item.text}</b>
        {(project || item.planned || doing || waiting || hint) && (
          <small title={hint || undefined}>
            {project && (
              <>
                <i />
                {project}
              </>
            )}
            {doing && !item.review && !featured && (
              <span className="ongoing">{t('In progress', '进行中')}</span>
            )}
            {waiting && <span className="waiting">{t('Waiting', '等待中')}</span>}
            {hint && <span>{hint}</span>}
            {item.planned && !featured && (
              <span>
                {t('Plan ', '计划 ')}
                {short(item.planned)}
              </span>
            )}
          </small>
        )}
      </button>
      {item.due && item.status !== 'canceled' && (
        <small title={t('Due ', '截止 ') + item.due} className={item.due < today && !done ? 'late' : ''}>
          <Flag size={12} />
          {short(item.due)} {item.dueTime}
        </small>
      )}
    </div>
  )
}
