import { useState } from 'react'
import { Check, Clock, Lock, Play, Square, Unlock } from 'lucide-react'
import type { Action } from '../actions'
import type { Snapshot } from '../model'
import { Completion, type TaskContext } from '../ui/task-row'
import { projectName } from '../projects/task-text'
import { isActionable, taskKey } from './plan'
import type { DayPlan, Session } from './schema'

type CommonProps = { s: Snapshot; context: TaskContext; act: Action }
type AgendaProps = CommonProps & {
  plan: DayPlan
  now: string
  running: boolean
  toggleLock?: (session: Session) => void
}

export function currentSession(s: Snapshot) {
  for (const plan of s.plans) {
    const session = plan.sessions.find((row) => row.startedAt && !row.finishedAt)
    if (session) return { session, date: plan.date }
  }
}

export function Current({
  s,
  context,
  act,
  session,
  date,
}: CommonProps & { session: Session; date: string }) {
  const { t, edit } = context
  const item = s.tasks.find((row) => taskKey(row) === taskKey(session))
  const [closing, setClosing] = useState(false)
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const finish = async () => {
    if (saving) return
    setSaving(true)
    try {
      await act('session', {
        date,
        start: session.start,
        projectId: session.projectId,
        id: session.id,
        action: 'finish',
        expectedVersion: s.version,
        nextAction: note.trim() || undefined,
      })
    } finally {
      setSaving(false)
    }
  }
  return (
    <section className="day-current">
      <small>
        <Clock size={14} />
        {t('In progress', '进行中')} · {date !== s.date && date} {session.start}–{session.end}
      </small>
      {item && (
        <button className="edit" onClick={() => edit(item)} title={item.text}>
          <b>{item.nextAction || item.text}</b>
          {item.nextAction && <small>{item.text}</small>}
        </button>
      )}
      {closing ? (
        <div className="day-bar">
          <input
            maxLength={1000}
            value={note}
            autoFocus
            onChange={(event) => setNote(event.target.value)}
            placeholder={t('Resume from… (optional)', '下次从哪继续（可选）')}
            aria-label={t('Next action', '下一步')}
          />
          <button onClick={() => setClosing(false)}>{t('Cancel', '取消')}</button>
          <button data-session="finish" className="primary" disabled={saving} onClick={finish}>
            <Check />
            {t('Finish session', '结束本段')}
          </button>
        </div>
      ) : (
        <div className="day-buttons">
          <button data-session="pause" onClick={() => setClosing(true)}>
            <Square />
            {t('Finish session', '结束本段')}
          </button>
          {item && (
            <button className="primary" onClick={() => context.toggle(item)}>
              <Check />
              {t('Complete task', '完成任务')}
            </button>
          )}
        </div>
      )}
    </section>
  )
}

export function Agenda({ s, context, act, plan, now, running, toggleLock }: AgendaProps) {
  const { t, edit } = context
  const tasks = new Map(s.tasks.map((item) => [taskKey(item), item]))
  const projects = new Map(s.projects.map((project) => [project.id, projectName(project, t)]))
  const reason = {
    estimate: t('No estimate', '未估时'),
    availability: t('No hours set', '未设工作时段'),
    capacity: t('Out of time', '空档不足'),
    deadline: t('Past deadline', '截止前排不下'),
    continuity: t('Needs a longer slot', '连续时间不足'),
  }
  const timeline = [...plan.busy, ...plan.sessions].sort((a, b) => a.start.localeCompare(b.start))
  return (
    <>
      {!!timeline.length && (
        <section className="day-agenda">
          {timeline.map((row, index) => {
            const times = (
              <time>
                {row.start}–{row.end}
              </time>
            )
            if (!('projectId' in row))
              return (
                <div data-block="" className="day-slot fixed" key={index}>
                  {times}
                  <span>
                    <Lock size={13} />
                    {row.label || t('Busy', '忙碌')}
                  </span>
                </div>
              )
            const task = tasks.get(taskKey(row))
            if (!task) return null
            const live = row.startedAt && !row.finishedAt
            if (live && !toggleLock) return null
            const current = now >= row.start && now < row.end
            const past = row.finishedAt || (!live && now >= row.end)
            const unlock = t('Unlock session', '取消固定'),
              lock = t('Lock session', '固定时段')
            const hint = row.locked ? unlock : lock
            return (
              <div
                data-block=""
                className={'day-slot' + (live ? ' active' : past ? ' past' : '')}
                key={index}
              >
                {times}
                <div>
                  {!past && !toggleLock && <Completion item={task} {...context} />}
                  <button className="edit" title={task.text} onClick={() => edit(task)}>
                    <b>{task.text}</b>
                    <small>
                      {[
                        projects.get(task.projectId),
                        live
                          ? t('In progress', '进行中')
                          : row.finishedAt
                            ? t('Session ended', '本段已结束')
                            : past
                              ? t('Not started', '未开始')
                              : task.nextAction,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </button>
                  {row.locked && !toggleLock && <Lock size={14} aria-label={lock} />}
                  {toggleLock && !row.startedAt && row.start >= now && (
                    <button
                      aria-label={hint + ' · ' + row.start}
                      title={hint}
                      aria-pressed={!!row.locked}
                      onClick={() => toggleLock(row)}
                    >
                      {row.locked ? <Lock /> : <Unlock />}
                    </button>
                  )}
                  {!toggleLock && !running && !row.startedAt && !past && current && isActionable(task) && (
                    <button
                      data-session="start"
                      className="primary"
                      onClick={() =>
                        act('session', {
                          date: plan.date,
                          start: row.start,
                          projectId: row.projectId,
                          id: row.id,
                          action: 'start',
                          expectedVersion: s.version,
                        })
                      }
                    >
                      <Play />
                      {t('Start', '开始')}
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </section>
      )}
      {!!plan.unscheduled.length && plan.start && (
        <section className="day-left">
          <h3>{t('Unscheduled', '待安排')}</h3>
          {plan.unscheduled.map((row) => {
            const item = tasks.get(taskKey(row))
            return (
              item && (
                <div className="day-choice" key={taskKey(row)}>
                  {!toggleLock && <Completion item={item} {...context} />}
                  <button className="edit" title={item.text} onClick={() => edit(item)}>
                    <b>{item.text}</b>
                    <small>
                      {projects.get(item.projectId)} · {reason[row.reason]}
                    </small>
                  </button>
                  {row.minutes && (
                    <small>
                      {row.minutes} {t('min left', '分钟待排')}
                    </small>
                  )}
                </div>
              )
            )
          })}
        </section>
      )}
    </>
  )
}
