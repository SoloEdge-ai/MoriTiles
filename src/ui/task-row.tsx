import { Check, Flag } from 'lucide-react'
import type { Todo } from '../model'
import type { Translate } from './primitives'

export type TaskActions = {
  edit: (task: Todo) => void
  toggle: (task: Todo) => void
}
export type TaskContext = TaskActions & { t: Translate; today: string }
type RowProps = TaskContext & { item: Todo; project?: string; featured?: boolean }

export function Completion({ item, t, toggle }: { item: Todo; t: Translate; toggle: TaskActions['toggle'] }) {
  return (
    <button
      className="tick"
      aria-pressed={item.done}
      aria-label={(item.done ? t('Restore ', '恢复 ') : t('Complete ', '完成 ')) + item.text}
      onClick={() => toggle(item)}
    >
      {item.done && <Check size={13} />}
    </button>
  )
}
export function TaskRow({ item, project, featured, today, t, edit, toggle }: RowProps) {
  const short = (date: string) =>
    date === today ? t('Today', '今天') : date.slice(0, 4) === today.slice(0, 4) ? date.slice(5) : date
  return (
    <div className={'task' + (item.done ? ' done' : '') + (featured ? ' feature' : '')}>
      <Completion item={item} t={t} toggle={toggle} />
      <button className="edit" onClick={() => edit(item)}>
        <b title={item.text}>{item.text}</b>
        {(project || item.planned || (item.started && !item.done)) && (
          <small>
            {project && (
              <>
                <i />
                {project}
              </>
            )}
            {item.started && !item.done && <span className="ongoing">{t('In progress', '进行中')}</span>}
            {item.planned && (
              <span>
                {t('Plan ', '计划 ')}
                {short(item.planned)}
              </span>
            )}
          </small>
        )}
      </button>
      {item.due && (
        <small title={t('Due ', '截止 ') + item.due} className={item.due < today && !item.done ? 'late' : ''}>
          <Flag size={12} />
          {short(item.due)} {item.dueTime}
        </small>
      )}
    </div>
  )
}
