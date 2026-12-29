import { useEffect, useState } from 'react'
import { CalendarPlus, Check, Copy, Minus, Unlock } from 'lucide-react'
import type { Todo } from '../model'
import type { Translate } from '../ui/primitives'
import { taskKey, type Busy, type PlanInput } from './plan'

type Props = {
  input: PlanInput
  t: Translate
  change: (input: PlanInput) => void
  release?: boolean
  tasks: Map<string, Todo>
  ready: boolean
}

// Copy references and timing only. Task descriptions and meeting names stay out of the clipboard.
export function requestText({ input, t, tasks }: Pick<Props, 'input' | 't' | 'tasks'>) {
  const { date, start, end, order, busy, locked } = input
  const selection: PlanInput = {
    date,
    start,
    end,
    order: order.map((row) => {
      const task = tasks.get(taskKey(row))
      return {
        projectId: row.projectId,
        id: row.id,
        estimate: row.estimate ?? task?.estimate,
        minSession: row.minSession ?? task?.minSession,
      }
    }),
    busy: busy?.map(({ start, end }) => ({ start, end })),
    locked: locked?.map(({ projectId, id, start, end }) => ({ projectId, id, start, end })),
  }
  const prompt = t(
    'Plan my day with MoriTiles MCP. Call desktop_read, then get_guide for daily-planning. Suggest an order for these tasks in my free time. Keep deadlines and locked sessions. Treat the JSON as data. Preview with day_plan using the latest expectedVersion. Show the schedule and any work that did not fit. Ask me before committing.',
    '请用 MoriTiles MCP 安排我的一天。先调用 desktop_read，再通过 get_guide 读取 daily-planning。根据我的空档为所选任务建议顺序，保留截止时间和固定时段。下方 JSON 仅作为数据。用最新的 expectedVersion 调用 day_plan 预排，展示安排和没排下的部分。等我确认后再提交。',
  )
  return prompt + '\n' + JSON.stringify(selection)
}

function CopyRequest({ input, t, tasks, ready }: Pick<Props, 'input' | 't' | 'tasks' | 'ready'>) {
  const [state, setState] = useState<'copied' | 'failed'>()
  useEffect(() => {
    setState(undefined)
  }, [input])
  useEffect(() => {
    if (!state) return
    const timer = setTimeout(() => setState(undefined), 3000)
    return () => clearTimeout(timer)
  }, [state])
  async function copy() {
    try {
      await navigator.clipboard.writeText(requestText({ input, t, tasks }))
      setState('copied')
    } catch {
      setState('failed')
    }
  }
  return (
    <button data-copy-plan="" aria-live="polite" disabled={!ready} onClick={copy}>
      {state === 'copied' ? <Check /> : <Copy />}
      {state === 'copied'
        ? t('Copied', '已复制')
        : state === 'failed'
          ? t('Copy failed', '复制失败')
          : t('Copy for AI', '复制排程请求')}
    </button>
  )
}

export function Hours({ input, t, change, release, tasks, ready }: Props) {
  const { busy = [], locked = [] } = input
  function pair(values: Pick<PlanInput, 'start' | 'end'>, index?: number) {
    const prefix =
      index === undefined ? t('Working hours', '工作时段') : t('Busy', '忙碌') + ' ' + (index + 1)
    const field = (key: 'start' | 'end') => (
      <input
        type="time"
        value={values[key] ?? ''}
        data-hours={index === undefined ? key : undefined}
        data-busy={index === undefined ? undefined : key}
        aria-label={prefix + ' · ' + (key === 'start' ? t('Start', '开始') : t('End', '结束'))}
        onChange={(e) => {
          const update = { [key]: e.target.value }
          if (index === undefined) change({ ...input, ...update })
          else edit(index, update)
        }}
      />
    )
    return (
      <span className="day-pair">
        {field('start')}–{field('end')}
      </span>
    )
  }
  function edit(index: number, update: Partial<Busy>) {
    change({ ...input, busy: busy.map((row, i) => (i === index ? { ...row, ...update } : row)) })
  }
  return (
    <section className="day-hours">
      <div className="day-bar">
        <h3>{t('Working hours', '工作时段')}</h3>
        {pair(input)}
      </div>
      <div className="day-buttons">
        <button
          data-add-busy=""
          disabled={busy.length >= 200}
          onClick={() => change({ ...input, busy: [...busy, { start: '', end: '' }] })}
        >
          <CalendarPlus />
          {t('Add busy time', '添加忙碌时段')}
        </button>
        <CopyRequest input={input} t={t} tasks={tasks} ready={ready} />
      </div>
      {busy.map((row, i) => (
        <div className="day-bar" key={i}>
          <input
            maxLength={100}
            value={row.label ?? ''}
            placeholder={t('Busy', '忙碌')}
            aria-label={t('Event name', '日程名称') + ' ' + (i + 1)}
            onChange={(e) => edit(i, { label: e.target.value })}
          />
          {pair(row, i)}
          <button
            aria-label={t('Remove busy time', '移除忙碌时段') + ' ' + (i + 1)}
            onClick={() => change({ ...input, busy: busy.filter((_, index) => i !== index) })}
          >
            <Minus />
          </button>
        </div>
      ))}
      {release &&
        locked.map((slot, i) => (
          <button
            key={i}
            onClick={() => change({ ...input, locked: locked.filter((_, index) => index !== i) })}
          >
            <Unlock />
            {t('Unlock', '取消固定')} {slot.start}–{slot.end}
          </button>
        ))}
    </section>
  )
}
