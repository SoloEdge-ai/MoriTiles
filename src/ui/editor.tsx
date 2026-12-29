import { useState, type FormEvent } from 'react'
import { type EditorTarget, type Snapshot } from '../model'
import { stageOf, stagePatch, type Stage } from '../projects/planning'
import { CloseButton, Layer, type Translate } from './primitives'
import './editor.css'

import type { Action } from '../actions'
type Props = {
  target: EditorTarget
  s: Snapshot
  t: Translate
  act: Action
  close: () => void
  standalone?: boolean
  error: string
}
export function Editor({ target, s, t, act, close, standalone, error }: Props) {
  const [busy, setBusy] = useState(false)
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
      ? t('Edit task', '编辑任务')
      : t('New task', '添加任务')
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || conflict) return
    const data = new FormData(e.currentTarget)
    const value = (key: string) => String(data.get(key) || '').trim() || null
    const expectedVersion = s.version
    setBusy(true)
    try {
      let ok: boolean
      if (creating) {
        const project = { id: crypto.randomUUID(), title: value('text')!, expectedVersion }
        ok = await (data.has('pin')
          ? act('widget', { ...project, kind: 'project' })
          : act('project', project))
      } else {
        ok = await act('task', {
          projectId: value('project')!,
          id: item?.id ?? crypto.randomUUID(),
          text: value('text')!,
          planned: value('planned'),
          due: value('due'),
          dueTime: value('time'),
          ...stagePatch(value('stage') as Stage),
          expectedVersion,
        })
      }
      if (ok) close()
    } finally {
      setBusy(false)
    }
  }
  const form = (
    <form
      className="editor"
      onSubmit={submit}
      onKeyDown={(e) => {
        if (standalone && e.key === 'Escape') close()
      }}
    >
      <header>
        <h3>{label}</h3>
        <CloseButton t={t} onClose={close} />
      </header>
      {editing && !item ? (
        <p role="alert">{t('Task unavailable', '任务已不存在')}</p>
      ) : (
        <>
          <div className="fields">
            <input
              name="text"
              autoFocus
              data-focus
              required
              maxLength={creating ? 100 : 1000}
              aria-label={creating ? t('Project name', '项目名称') : t('Task name', '任务名称')}
              defaultValue={item?.text}
              placeholder={creating ? t('Project name', '项目名称') : t('Task name', '任务名称')}
            />
            {creating ? (
              <label className="pin">
                <input name="pin" type="checkbox" defaultChecked={target.pin} />
                {t('Show on desktop', '在桌面显示')}
              </label>
            ) : (
              <>
                <label>
                  {t('Project', '项目')}
                  <select name="project" defaultValue={target.projectId} required>
                    {s.projects
                      .filter((p) => !editing || p.id === target.projectId)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  {t('Status', '状态')}
                  <select name="stage" defaultValue={item ? stageOf(item) : 'todo'}>
                    <option value="todo">{t('To do', '待办')}</option>
                    <option value="doing">{t('In progress', '进行中')}</option>
                    <option value="done">{t('Done', '已完成')}</option>
                  </select>
                </label>
                <label>
                  {t('Planned date', '计划日期')}
                  <input name="planned" type="date" defaultValue={item ? (item.planned ?? '') : s.date} />
                </label>
                <label>
                  {t('Due date', '截止日期')}
                  <input name="due" type="date" defaultValue={item?.due ?? ''} />
                </label>
                <label>
                  {t('Due time', '截止时间')}
                  <input name="time" type="time" defaultValue={item?.dueTime ?? ''} />
                </label>
              </>
            )}
            {conflict && (
              <p role="alert" className="late">
                {t('Task changed. Reopen it before editing.', '这项任务已变更，请重新打开。')}
              </p>
            )}
            {error && (
              <p className="late" role="alert">
                {error}
              </p>
            )}
          </div>
          <button type="submit" className="primary" disabled={busy || conflict}>
            {t('Save', '保存')}
          </button>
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
