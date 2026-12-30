import { useEffect, useRef, useState } from 'react'
import { CalendarClock, Check, ChevronLeft, ListChecks, ListOrdered, Plus, RotateCcw } from 'lucide-react'
import type { Action } from '../actions'
import type { Snapshot, Todo } from '../model'
import { projectName } from '../projects/task-text'
import type { Translate } from '../ui/primitives'
import { TaskRow, type TaskContext } from '../ui/task-row'
import { Choices } from './choices'
import { Hours } from './hours'
import { Agenda, Current, currentSession } from './timeline'
import {
  clock,
  isActionable,
  PlanError,
  previewPlan,
  taskKey,
  type DayPlan,
  type PlanInput,
  type Session,
  type TaskRef,
} from './plan'
import './today.css'

type Props = { s: Snapshot; context: TaskContext; act: Action; addTask: () => void }
type Phase = 'select' | 'schedule' | 'list'
type Draft = { input: PlanInput; version: number; phase: Phase; at: Date }
const ref = ({ projectId, id }: TaskRef) => ({ projectId, id })
const time = (now: Date) => clock(now.getHours() * 60 + now.getMinutes())

function prepare(s: Snapshot, plan: DayPlan | undefined, now: string): PlanInput {
  const tasks = new Map(s.tasks.filter(isActionable).map((item) => [taskKey(item), item]))
  const chosen = new Map<string, TaskRef>()
  for (const record of plan?.order ?? []) {
    const item = tasks.get(taskKey(record))
    if (item) chosen.set(taskKey(item), ref(item))
  }
  for (const item of tasks.values()) if (item.planned === s.date) chosen.set(taskKey(item), ref(item))
  return {
    date: s.date,
    order: [...chosen.values()],
    start: plan?.start ?? '09:00',
    end: plan?.end ?? '18:00',
    busy: plan?.busy ?? [],
    locked:
      plan?.sessions
        .filter((row) => row.locked && !row.startedAt && row.start >= now)
        .map(({ projectId, id, start, end }) => ({ projectId, id, start, end })) ?? [],
  }
}

function failure(error: unknown, t: Translate) {
  const code = error instanceof PlanError ? error.code : 'input'
  return {
    hours: t('Check the start and end of working hours.', '请检查工作时段的起止时间。'),
    busy: t('Busy time must end after it starts.', '忙碌时段的结束时间需晚于开始时间。'),
    date: t('Today has changed. Reopen Today.', '日期已变，请重新打开今天。'),
    locked: t('A locked time conflicts with this plan.', '固定时段与安排冲突。'),
    task: t('Check the selected tasks and the active session.', '请检查所选任务和进行中的时段。'),
    estimate: t('Set an estimate before locking time.', '固定时段前请填写估时。'),
    input: t(
      'Check your time ranges and estimates (1–1,440 minutes).',
      '请检查时段和估时（1 至 1440 分钟）。',
    ),
  }[code]
}

export function Today(props: Props) {
  return <Day key={props.s.date} {...props} />
}

function Day({ s, context, act, addTask }: Props) {
  const { t } = context
  const [draft, setDraft] = useState<Draft>()
  const [sending, setSending] = useState(false)
  const [now, setNow] = useState(() => time(new Date()))
  useEffect(() => {
    const timer = setInterval(() => setNow(time(new Date())), 10000)
    return () => clearInterval(timer)
  }, [])
  const top = useRef<HTMLDivElement>(null)
  const saved = s.plans.find((plan) => plan.date === s.date)
  const active = currentSession(s)
  const input = draft?.input ?? prepare(s, saved, now)
  const tasks = new Map(s.tasks.map((task) => [taskKey(task), task]))
  const projects = new Map(s.projects.map((project) => [project.id, projectName(project, t)]))
  const ordered = input.order.map((row) => tasks.get(taskKey(row))).filter((task): task is Todo => !!task)
  const total = input.order.reduce(
    (sum, row) => sum + (row.estimate ?? tasks.get(taskKey(row))?.estimate ?? 0),
    0,
  )
  const day = new Date(s.date + 'T12:00:00').toLocaleDateString(t('en-US', 'zh-CN'), {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
  const timed = draft?.phase === 'schedule'
  const previewing = !!draft && draft.phase !== 'select'
  const stale = draft && s.version !== draft.version
  const proposed: PlanInput = timed ? input : { date: s.date, order: input.order }
  let preview: DayPlan | undefined
  let error: string | undefined
  let expired = false
  if (draft && previewing && !stale) {
    try {
      preview = previewPlan(s.tasks, proposed, draft.at, saved)
      if (timed && time(draft.at) !== now) {
        expired =
          JSON.stringify(preview) !== JSON.stringify(previewPlan(s.tasks, proposed, new Date(), saved))
      }
    } catch (e) {
      error = failure(e, t)
    }
  }

  function revise(next: PlanInput, phase: Phase = draft?.phase ?? 'select') {
    setDraft({ input: next, version: draft?.version ?? s.version, phase, at: new Date() })
    if (phase !== draft?.phase) top.current?.scrollIntoView({ block: 'nearest' })
  }
  function select(order: PlanInput['order']) {
    const keys = new Set(order.map(taskKey))
    revise({ ...input, order, locked: input.locked?.filter((slot) => keys.has(taskKey(slot))) }, 'select')
  }
  function toggleLock({ id, projectId, start, end, locked }: Session) {
    const locks = input.locked ?? []
    revise({
      ...input,
      locked: locked ? locks.filter((row) => row.start !== start) : [...locks, { id, projectId, start, end }],
    })
  }
  function refresh() {
    const order = input.order.filter((row) => {
      const item = tasks.get(taskKey(row))
      return item && isActionable(item)
    })
    const keys = new Set(order.map(taskKey))
    const revised = prepare(s, saved, now)
    for (const row of revised.order) if (!keys.has(taskKey(row))) order.push(row)
    setDraft({
      phase: 'select',
      at: new Date(),
      version: s.version,
      input: { ...input, order, locked: revised.locked },
    })
  }
  async function confirm() {
    if (!draft || !preview || stale || expired || sending || error) return
    setSending(true)
    try {
      if (await act('plan', { ...proposed, expectedVersion: draft.version, preview })) setDraft(undefined)
    } finally {
      setSending(false)
    }
  }
  function list(items: Todo[]) {
    return (
      <section className="day-list">
        {items.map((item) => (
          <TaskRow key={taskKey(item)} item={item} project={projects.get(item.projectId)} {...context} />
        ))}
      </section>
    )
  }
  const inSchedule = new Set(saved?.sessions.filter((row) => !row.finishedAt && row.end > now).map(taskKey))
  if (active) inSchedule.add(taskKey(active.session))
  if (saved?.start) for (const row of saved.unscheduled) inSchedule.add(taskKey(row))
  const extras = ordered.filter((item) => !inSchedule.has(taskKey(item)))

  return (
    <div className="day-planner" data-today="" ref={top}>
      <div className="day-bar day-tools">
        <div className="day-summary">
          <h3>
            {previewing ? (timed ? t('Schedule preview', '预排') : t('List preview', '今日清单')) : day}
          </h3>
          <small>
            {ordered.length} {t('selected', '项已选')}
            {total > 0 && ' · ' + total + t(' min', ' 分钟')}
          </small>
        </div>
        <div className="day-buttons">
          {draft ? (
            <>
              {previewing && !stale ? (
                <button disabled={sending} onClick={() => revise(input, 'select')}>
                  <ChevronLeft />
                  {t('Back', '返回选择')}
                </button>
              ) : (
                <button disabled={sending} onClick={() => setDraft(undefined)}>
                  {t('Cancel', '取消')}
                </button>
              )}
              {stale ? (
                <button onClick={refresh}>
                  <RotateCcw />
                  {t('Refresh choices', '更新候选')}
                </button>
              ) : expired ? (
                <button onClick={() => revise(input)}>
                  <RotateCcw />
                  {t('Recalculate', '重新预排')}
                </button>
              ) : previewing ? (
                <button
                  className="primary"
                  data-confirm=""
                  disabled={!preview || sending || !!error}
                  onClick={confirm}
                >
                  <Check />
                  {timed ? t('Confirm schedule', '确认安排') : t('Save list', '保存清单')}
                </button>
              ) : (
                <>
                  <button data-list="" onClick={() => revise(input, 'list')}>
                    <ListChecks />
                    {t('List only', '只排顺序')}
                  </button>
                  <button className="primary" data-preview="" onClick={() => revise(input, 'schedule')}>
                    <CalendarClock />
                    {t('Preview schedule', '预排时间')}
                  </button>
                </>
              )}
            </>
          ) : (
            (!!ordered.length || !!saved?.start || !!s.carryOver.length) && (
              <button className="primary" data-plan="" onClick={() => revise(input)}>
                <ListOrdered />
                {saved ? t('Edit plan', '调整计划') : t('Plan today', '安排今天')}
              </button>
            )
          )}
        </div>
      </div>
      {stale ? (
        <p className="late" role="alert">
          {t(
            'Your workspace changed. Refresh before reviewing the plan.',
            '工作区有变化，请先更新候选再核对安排。',
          )}
        </p>
      ) : previewing ? (
        <>
          {timed && (
            <Hours
              t={t}
              input={input}
              change={revise}
              release={!!error}
              tasks={tasks}
              ready={!!preview && !error && !expired && !!ordered.length}
            />
          )}
          {error && (
            <p role="alert" className="late">
              {error}
            </p>
          )}
          {expired && (
            <p role="alert" className="late">
              {t('Availability changed. Recalculate before confirming.', '可用时间有变化，请重新预排。')}
            </p>
          )}
          {preview && timed && (
            <Agenda
              s={s}
              context={context}
              act={act}
              plan={preview}
              now={now}
              running={!!active}
              toggleLock={toggleLock}
            />
          )}
          {!timed && (
            <>
              {(saved?.start || !!saved?.busy.length) && (
                <p className="late">
                  {t(
                    'Saving the list alone will remove working hours, busy times and unstarted sessions.',
                    '只保存清单会移除工作时段、忙碌时段和还没开始的安排。',
                  )}
                </p>
              )}
              {list(ordered)}
            </>
          )}
          {!ordered.length && (
            <p className="late">{t('This clears the selection for today.', '今天的选择将清空。')}</p>
          )}
        </>
      ) : (
        <>
          {!draft && (
            <>
              {active && (
                <Current key={active.session.startedAt} s={s} context={context} act={act} {...active} />
              )}
              {saved && (
                <Agenda s={s} context={context} act={act} plan={saved} now={now} running={!!active} />
              )}
              {extras.length > 0 && list(extras)}
              {!ordered.length && !active && !saved?.sessions.length && !s.carryOver.length && (
                <div className="empty">
                  {t('No tasks selected', '今天还没有选任务')}
                  <button onClick={addTask}>
                    <Plus />
                    {t('New task', '新任务')}
                  </button>
                </div>
              )}
            </>
          )}
          <Choices
            s={s}
            act={act}
            context={context}
            order={input.order}
            pick={(item) => select([...input.order, ref(item)])}
            update={draft ? select : undefined}
            active={!draft || active?.date === s.date ? active?.session : undefined}
          />
        </>
      )}
    </div>
  )
}
