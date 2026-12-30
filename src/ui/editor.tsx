import { useState, type FormEvent } from 'react'
import { ExternalLink } from 'lucide-react'
import type { Action } from '../actions'
import {
  INBOX,
  referenceUrl,
  statuses,
  isClosed,
  type EditorTarget,
  type Snapshot,
  type Status,
  type Todo,
} from '../model'
import { taskPatch } from '../projects/task-draft'
import { ownerLabels, projectName, stageLabels } from '../projects/task-text'
import { CloseButton, Layer, type Translate } from './primitives'
import './editor.css'

type Props = {
  target: EditorTarget
  s: Snapshot
  t: Translate
  act: Action
  close: () => void
  standalone?: boolean
  error: string
}
type FieldsProps = Pick<Props, 's' | 't' | 'act'> & {
  target: Extract<EditorTarget, { type: 'task' }>
  item?: Todo
}

function ProgressLog({ item, t, act }: Pick<FieldsProps, 'item' | 't' | 'act'>) {
  const entries = item?.history ?? []
  const [reference, setReference] = useState('')
  const time = new Intl.DateTimeFormat(t('en', 'zh-CN'), { dateStyle: 'medium', timeStyle: 'short' })
  return (
    <details className="task-progress" open={!!entries.length}>
      <summary>
        {t('Progress', '进展记录')}
        {!!entries.length && ' · ' + entries.length}
      </summary>
      <div className="field-stack">
        <label>
          {t('New entry', '新增进展')}
          <textarea name="summary" rows={2} maxLength={2000} required={!!reference} />
        </label>
        <label>
          {t('Reference', '关联链接')}
          <input
            name="url"
            type="url"
            placeholder="https://"
            maxLength={2048}
            pattern="https://.+"
            title={t('Use an HTTPS link', '请使用 HTTPS 链接')}
            value={reference}
            onChange={(e) => setReference(e.target.value)}
          />
        </label>
        {!!entries.length && (
          <ol className="task-history">
            {entries.toReversed().map(({ eventId, at, source, summary, url }) => (
              <li key={eventId}>
                <small>
                  {source === 'me' ? t('Me', '我') : source} ·{' '}
                  <time dateTime={at}>{time.format(new Date(at))}</time>
                </small>
                <p>{summary}</p>
                {url && (
                  <button type="button" title={url} onClick={() => act('reference', { url })}>
                    <ExternalLink />
                    <span>{url}</span>
                  </button>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>
    </details>
  )
}

function ScheduleFields({ s, item, target, t }: FieldsProps) {
  const [planned, plan] = useState(item ? (item.planned ?? '') : target.today ? s.date : '')
  const [due, setDue] = useState(item?.due ?? '')
  const [estimate, setEstimate] = useState(String(item?.estimate ?? ''))
  const caption = [
    planned && t('Plan ', '计划 ') + planned,
    due && t('Due ', '截止 ') + due,
    estimate && estimate + t(' min', ' 分钟'),
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <details className="task-schedule">
      <summary>
        {t('Schedule', '时间安排')}
        {caption && <small>{caption}</small>}
      </summary>
      <div className="field-stack">
        <div className="field-pair">
          <label>
            {t('Planned date', '计划日期')}
            <input name="planned" type="date" value={planned} onChange={(e) => plan(e.target.value)} />
          </label>
          <button
            className="plan-today"
            type="button"
            aria-pressed={planned === s.date}
            onClick={() => plan(planned === s.date ? '' : s.date)}
          >
            {planned === s.date ? t('Remove from today', '移出今天') : t('Add to today', '加入今天')}
          </button>
        </div>
        <div className="field-pair">
          <label>
            {t('Due date', '截止日期')}
            <input name="due" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          </label>
          <label>
            {t('Due time', '截止时间')}
            <input name="dueTime" type="time" defaultValue={item?.dueTime ?? ''} disabled={!due} />
          </label>
        </div>
        <div className="field-pair">
          <label>
            {t('Minutes left', '剩余估时（分钟）')}
            <input
              name="estimate"
              type="number"
              min={1}
              max={1440}
              value={estimate}
              onChange={(e) => setEstimate(e.target.value)}
            />
          </label>
          <label>
            {t('Min. session (min)', '最短时段（分钟）')}
            <input name="minSession" type="number" min={1} max={1440} defaultValue={item?.minSession} />
          </label>
        </div>
      </div>
    </details>
  )
}

function TaskFields(props: FieldsProps) {
  const { s, t, target, item } = props
  const [stage, setStage] = useState<Status>(item?.status ?? 'todo')
  const [owner, setOwner] = useState(item?.owner ?? 'me')
  const labels = stageLabels(t)
  const owners = ownerLabels(t)
  const waiting = stage === 'waiting'
  const reviewable = owner === 'me' && stage === 'doing'
  return (
    <>
      <div className="field-pair">
        <label>
          {t('Project', '项目')}
          <select name="project" defaultValue={target.projectId ?? INBOX} required>
            {s.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {projectName(p, t)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('Status', '状态')}
          <select
            name="stage"
            value={stage}
            onChange={(e) => {
              const status = e.target.value as Status
              if (waiting && (status === 'doing' || status === 'todo')) setOwner('me')
              setStage(status)
            }}
          >
            {statuses.map((status) => (
              <option key={status} value={status}>
                {labels[status]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="field-stack">
        <label>
          {t('Next action', '下一步')}
          <textarea name="nextAction" rows={1} maxLength={1000} defaultValue={item?.nextAction} />
        </label>
        <div className="field-pair">
          <label>
            {t('Who acts next', '下一步归谁')}
            <select name="owner" value={owner} onChange={(e) => setOwner(e.target.value as typeof owner)}>
              {Object.entries(owners).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label hidden={!waiting}>
            {t('Follow up', '跟进日期')}
            <input name="followUp" type="date" disabled={!waiting} defaultValue={item?.followUp} />
          </label>
          <label className="pin" hidden={!reviewable}>
            <input name="review" type="checkbox" disabled={!reviewable} defaultChecked={item?.review} />
            {t('Ready for my review', '待我验收')}
          </label>
        </div>
        <label hidden={!waiting}>
          {t('Waiting for', '在等什么')}
          <textarea
            name="waitingFor"
            rows={1}
            disabled={!waiting}
            maxLength={1000}
            defaultValue={item?.waitingFor}
          />
        </label>
      </div>
      <ScheduleFields {...props} />
      <details open={!!(item?.description || item?.acceptance)}>
        <summary>{t('Description and acceptance', '描述与完成条件')}</summary>
        <div className="field-stack">
          <label>
            {t('Description', '描述')}
            <textarea name="description" rows={3} maxLength={8000} defaultValue={item?.description} />
          </label>
          <label>
            {t('Done when', '完成条件')}
            <textarea name="acceptance" rows={2} maxLength={8000} defaultValue={item?.acceptance} />
          </label>
        </div>
      </details>
      <ProgressLog {...props} />
    </>
  )
}

export function Editor({ target, s, t, act, close, standalone, error }: Props) {
  const [busy, setBusy] = useState(false)
  const [warning, warn] = useState('')
  const creating = target.type === 'project'
  const editing = !creating && !!target.taskId
  const item = editing
    ? s.tasks.find((task) => task.projectId === target.projectId && task.id === target.taskId)
    : undefined
  const [original] = useState(item)
  const conflict = editing && JSON.stringify(original) !== JSON.stringify(item)
  const label = creating
    ? t('New project', '新建项目')
    : editing
      ? t('Task details', '任务详情')
      : t('New task', '添加任务')
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || conflict) return
    const data = new FormData(e.currentTarget)
    const expectedVersion = s.version
    setBusy(true)
    try {
      let ok: boolean
      if (creating) {
        const project = { id: crypto.randomUUID(), title: String(data.get('text')).trim(), expectedVersion }
        ok = await (data.has('pin')
          ? act('widget', { ...project, kind: 'project' })
          : act('project', project))
      } else {
        const patch = taskPatch(data, original)
        if (data.get('url') && !patch.progress)
          return warn(t('Add a short entry with the link.', '请填写这条链接对应的进展。'))
        if (patch.progress?.url && !referenceUrl.safeParse(patch.progress.url).success)
          return warn(t('Use an HTTPS link without credentials.', '请使用不含账号密码的 HTTPS 链接。'))
        if (
          original &&
          isClosed(original.status) &&
          patch.status &&
          !isClosed(patch.status) &&
          patch.progress
        )
          return warn(t('Reopen the task before adding progress.', '请先重新打开任务，再添加进展。'))
        ok = await act('task', { ...patch, expectedVersion })
      }
      if (ok) close()
    } finally {
      setBusy(false)
    }
  }
  const form = (
    <form
      className={'editor' + (creating ? '' : ' task-editor')}
      onSubmit={submit}
      onChange={() => warn('')}
      onKeyDown={(e) => {
        if (standalone && e.key === 'Escape') close()
      }}
    >
      <header>
        <h3>{label}</h3>
        <CloseButton t={t} onClose={close} />
      </header>
      {editing && !original ? (
        <p role="alert">{t('Task unavailable', '任务已不存在')}</p>
      ) : (
        <>
          <div className="fields">
            <input
              name="text"
              autoFocus
              data-focus
              required
              pattern=".*\S.*"
              maxLength={creating ? 100 : 1000}
              aria-label={creating ? t('Project name', '项目名称') : t('Task name', '任务名称')}
              defaultValue={original?.text}
              placeholder={creating ? t('Project name', '项目名称') : t('Task name', '任务名称')}
            />
            {creating ? (
              <label className="pin">
                <input name="pin" type="checkbox" defaultChecked={target.pin} />
                {t('Show on desktop', '在桌面显示')}
              </label>
            ) : (
              <TaskFields item={original} s={s} t={t} target={target} act={act} />
            )}
          </div>
          <div className="editor-actions">
            {conflict ? (
              <p role="alert" className="late">
                {t(
                  'Task changed. Copy your edits before reopening.',
                  '任务已变更，请复制修改内容后重新打开。',
                )}
              </p>
            ) : (
              (warning || error) && (
                <p role="alert" className="late">
                  {warning || error}
                </p>
              )
            )}
            <button type="submit" className="primary" disabled={busy || conflict}>
              {t('Save', '保存')}
            </button>
          </div>
        </>
      )}
    </form>
  )
  return standalone ? (
    <div className="editor-window">{form}</div>
  ) : (
    <Layer label={label} onClose={close}>
      {form}
    </Layer>
  )
}
