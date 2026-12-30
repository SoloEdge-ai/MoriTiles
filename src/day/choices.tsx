import { useState } from 'react'
import { ArrowDown, ArrowUp, Flag, Minus, Plus, Search } from 'lucide-react'
import { isClosed, type Snapshot, type Todo } from '../model'
import type { Action } from '../actions'
import { CarryOver } from './carry-over'
import { projectName, taskHint } from '../projects/task-text'
import type { TaskContext } from '../ui/task-row'
import { candidates, isActionable, taskKey, type PlanInput, type TaskRef } from './plan'

type Order = PlanInput['order']
type Props = {
  act: Action
  s: Snapshot
  context: TaskContext
  order: Order
  pick: (item: Todo) => void
  update?: (order: Order) => void
  active?: TaskRef
}

export function Choices({ s, context, order, pick, update, active, act }: Props) {
  const { t, edit } = context
  const [query, search] = useState('')
  const tasks = new Map(s.tasks.map((item) => [taskKey(item), item]))
  const projects = new Map(s.projects.map((p) => [p.id, projectName(p, t)]))
  const selected = new Set(order.map(taskKey))
  const due = (item: Todo) => item.due && item.due <= s.date
  const match = query.trim().toLowerCase()
  const showCarry = !update && !match
  const carried = new Set(showCarry ? s.carryOver.map(taskKey) : [])
  const offered = candidates(s.tasks, s.date).filter(
    (item) =>
      !selected.has(taskKey(item)) &&
      !carried.has(taskKey(item)) &&
      (!match ||
        [item.text, item.nextAction, projects.get(item.projectId)].some((text) =>
          text?.toLowerCase().includes(match),
        )),
  )
  const waiting = s.tasks.filter(
    (item) =>
      !isClosed(item.status) &&
      !isActionable(item) &&
      (due(item) || (item.followUp && item.followUp <= s.date)),
  )
  const deadlines: Todo[] = [],
    resume: Todo[] = [],
    projectsNext = new Map<string, Todo[]>()
  for (const item of offered) {
    if (due(item)) deadlines.push(item)
    else if (item.review || item.status === 'doing' || (item.planned && item.planned <= s.date)) {
      resume.push(item)
    } else {
      const list = projectsNext.get(item.projectId) ?? []
      list.push(item)
      projectsNext.set(item.projectId, list)
    }
  }

  function title(item: Todo) {
    const hint =
      item.review || !isActionable(item)
        ? ''
        : item.status === 'doing'
          ? t('Resume', '继续')
          : item.planned && item.planned < s.date
            ? t('Earlier plan', '之前计划')
            : ''
    const meta = [projects.get(item.projectId), hint, taskHint(item, t)].filter(Boolean).join(' · ')
    return (
      <button className="edit" onClick={() => edit(item)} title={item.text + ' · ' + meta}>
        <b>{item.text}</b>
        <small>{meta}</small>
        {item.due && (
          <small className={due(item) ? 'late' : ''}>
            <Flag size={11} /> {t('Due ', '截止 ')}
            {item.due === s.date ? t('today', '今天') : item.due} {item.dueTime}
          </small>
        )}
      </button>
    )
  }

  function suggestion(item: Todo) {
    const available = isActionable(item)
    const label = (available ? t('Add to Today', '加入今天') : t('Follow up', '跟进')) + ' · ' + item.text
    return (
      <div className="day-choice" key={taskKey(item)}>
        {title(item)}
        {available && item.estimate && (
          <small>
            {item.estimate} {t('min', '分钟')}
          </small>
        )}
        <button
          data-pick={available || undefined}
          aria-label={label}
          title={label}
          onClick={() => (available ? pick(item) : edit(item))}
        >
          {available ? <Plus /> : t('Follow up', '跟进')}
        </button>
      </div>
    )
  }

  function move(index: number, by: number) {
    const revised = order.slice()
    const [item] = revised.splice(index, 1)
    revised.splice(index + by, 0, item)
    update?.(revised)
  }

  return (
    <>
      {update && !!order.length && (
        <section data-order="">
          {order.map((ref, index) => {
            const item = tasks.get(taskKey(ref))
            if (!item) return null
            const label = (en: string, zh: string) => t(en, zh) + ' · ' + item.text
            return (
              <div className="day-choice ordered" key={taskKey(item)}>
                <span className="muted">{index + 1}</span>
                {title(item)}
                <label>
                  <input
                    type="number"
                    min={1}
                    max={1440}
                    placeholder={String(item.estimate ?? '—')}
                    aria-label={label('Minutes', '预计分钟数')}
                    key={item.estimate}
                    defaultValue={ref.estimate ?? item.estimate ?? ''}
                    onBlur={(e) => {
                      if (!e.target.value && item.estimate) e.target.value = String(item.estimate)
                    }}
                    onChange={(event) => {
                      const estimate = event.currentTarget.valueAsNumber
                      update(
                        order.map((entry, i) =>
                          i === index
                            ? { ...entry, estimate: Number.isNaN(estimate) ? undefined : estimate }
                            : entry,
                        ),
                      )
                    }}
                  />
                  {t('min', '分钟')}
                </label>
                <div className="day-buttons">
                  <button
                    aria-label={label('Move up', '上移')}
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUp />
                  </button>
                  <button
                    aria-label={label('Move down', '下移')}
                    disabled={index === order.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown />
                  </button>
                  <button
                    aria-label={label('Remove from Today', '移出今天')}
                    disabled={!!active && taskKey(active) === taskKey(item)}
                    title={t('Remove from Today', '移出今天')}
                    onClick={() => update(order.filter((_, i) => i !== index))}
                  >
                    <Minus />
                  </button>
                </div>
              </div>
            )
          })}
        </section>
      )}
      {!!waiting.length && (
        <section className="day-follow">
          <h3>{t('Follow up', '待跟进')}</h3>
          {waiting.map(suggestion)}
        </section>
      )}
      {!!deadlines.length && (
        <section className="day-follow">
          <h3>{t('Due or overdue', '到期与逾期')}</h3>
          {deadlines.map(suggestion)}
        </section>
      )}
      {showCarry && <CarryOver s={s} context={context} act={act} omit={active && taskKey(active)} />}
      {(!!resume.length || !!projectsNext.size || !!query) && (
        <section className="day-options">
          <div className="day-bar">
            <h3>{t('Suggestions', '今日候选')}</h3>
            <label className="day-search">
              <Search size={15} />
              <input
                type="search"
                aria-label={t('Find a task or project', '搜索任务或项目')}
                placeholder={t('Tasks or projects', '任务或项目')}
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </label>
          </div>
          {!offered.length && <p>{t('No matches', '没有匹配结果')}</p>}
          {resume.map(suggestion)}
          {[...projectsNext].map(([id, items]) => (
            <div key={id} className="day-project">
              {suggestion(items[0])}
              {items.length > 1 && (
                <details key={String(!!match)} open={!!match}>
                  <summary>
                    {t('More in this project', '项目内其他任务')} · {items.length - 1}
                  </summary>
                  {items.slice(1).map(suggestion)}
                </details>
              )}
            </div>
          ))}
        </section>
      )}
    </>
  )
}
