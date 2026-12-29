import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Trees,
  PanelsTopLeft,
  ListChecks,
  Database,
  RefreshCw,
  Plus,
  Ellipsis,
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  Undo2,
  Settings2,
  Clock3,
  CloudSun,
  CalendarDays,
  ChevronRight,
  X,
  Check,
  Flag,
  Trash2,
  Leaf,
  ArrowUpRight,
  ShieldCheck,
  Folder,
  Globe2,
  Layers,
  Power,
  Monitor,
  Cable,
} from 'lucide-react'
import type { View, Todo, Resolved, Lang } from './model'
import type { WeatherRequest, WeatherState } from './weather'
import { WeatherCard } from './weather-card'
import { ClockCard } from './clock-card'
import { ResizeHandles } from './resize-handles'
import type { ResizeMessage } from './resize'
import type { Integration, ConnectionResult } from './integrations'
import { Integrations } from './integrations-view'
import './ui.css'

declare global {
  interface Window {
    mori: {
      read: () => Promise<View>
      weather: (request: WeatherRequest) => Promise<WeatherState>
      resize: (request: ResizeMessage) => void
      integrate: (request: Integration) => Promise<ConnectionResult>
      act: (key: string, data?: unknown) => Promise<string | undefined>
      listen: (fn: () => void) => () => void
    }
  }
}
const bridge = window.mori
const cardId = new URLSearchParams(location.search).get('id')
const uid = () => crypto.randomUUID()
type Modal = { type: 'project' } | { type: 'task'; projectId?: string; item?: Todo }
function App() {
  const [view, set] = useState<View>()
  const [page, nav] = useState(
    new URLSearchParams(location.search).get('page') === 'agents' ? 'agents' : 'cards',
  )
  const [error, fail] = useState('')
  const [modal, open] = useState<Modal | null>(null)
  const [options, menu] = useState(false)
  useEffect(() => {
    let running = true
    const load = () =>
      bridge.read().then((v) => {
        if (running) set(v)
      })
    void load()
    const off = bridge.listen(load)
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        open(null)
        menu(false)
      }
    }
    window.addEventListener('keydown', esc)
    return () => {
      running = false
      off()
      window.removeEventListener('keydown', esc)
    }
  }, [])
  if (!view) return null
  const { snapshot: s, settings, update, backups, release, windows } = view
  const zh = settings.language === 'zh-CN'
  document.documentElement.lang = settings.language
  const t = (en: string, cn: string) => (zh ? cn : en)
  const trError = (msg: string) =>
    !zh
      ? msg.slice(0, 180)
      : msg.includes('space')
        ? '屏幕空间不足，请隐藏部分卡片或调整布局。'
        : msg.includes('Conflict')
          ? '数据已变化，请重试。'
          : msg.includes('time')
            ? '设置时间时请同时选择截止日期。'
            : '无法保存，请检查输入或刷新后重试。'
  const act = async (key: string, data?: unknown) => {
    fail('')
    try {
      const msg = await bridge.act(key, data)
      if (msg) {
        fail(trError(msg))
        return false
      }
      return true
    } catch {
      fail(t('Operation failed. Try again.', '操作失败，请重试。'))
      return false
    }
  }
  const widget = (fields: object) => act('widget', { ...fields, expectedVersion: s.version })
  const task = (fields: object) => act('task', { ...fields, expectedVersion: s.version })
  const today = t('Today', '今日安排'),
    clock = t('Clock', '时钟'),
    weather = t('Weather', '天气')
  const name = (w: Resolved) =>
    w.title || (w.kind === 'today' ? today : w.kind === 'weather' ? weather : clock)
  const project = (id: string) => s.projects.find((p) => p.id === id)?.title
  const addTask = (projectId?: string) =>
    open(s.projects.length ? { type: 'task', projectId } : { type: 'project' })
  const undo = (
    <button
      title={t('Undo last change', '撤销最近一次修改')}
      disabled={!s.undoId}
      onClick={() => act('undo', { undoId: s.undoId, expectedVersion: s.version })}
    >
      <Undo2 size={16} />
      {t('Undo', '撤销')}
    </button>
  )
  const lang = (
    <label className="language">
      <Globe2 size={16} />
      <select
        aria-label="Language"
        value={settings.language}
        onChange={(e) => act('settings', { ...settings, language: e.target.value as Lang })}
      >
        <option value="en">English</option>
        <option value="zh-CN">简体中文</option>
      </select>
    </label>
  )
  const addProject = (
    <button className="primary" onClick={() => open({ type: 'project' })}>
      <Plus />
      {t('New project', '新建项目')}
    </button>
  )
  const toast = error && (
    <button className="toast" role="alert" onClick={() => fail('')}>
      {error}
      <X size={15} />
    </button>
  )
  function row(item: Todo, featured = false) {
    const due = item.due === s.date ? t('today', '今天') : item.due?.slice(5)
    return (
      <div
        key={JSON.stringify([item.projectId, item.id])}
        className={'task ' + (item.done ? 'done ' : '') + (featured ? 'feature' : '')}
      >
        <button
          className="tick"
          aria-pressed={item.done}
          aria-label={(item.done ? t('Restore ', '恢复 ') : t('Complete ', '完成 ')) + item.text}
          onClick={() => task({ id: item.id, projectId: item.projectId, done: !item.done })}
        >
          {item.done && <Check size={13} />}
        </button>
        <button className="edit" onClick={() => open({ type: 'task', item })}>
          <b title={item.text}>{item.text}</b>
          <small>
            <i />
            {project(item.projectId)}
            {item.planned && (
              <span>
                {t('Plan ', '计划 ')}
                {item.planned === s.date ? t('today', '今天') : item.planned.slice(5)}
              </span>
            )}
          </small>
        </button>
        {due && (
          <small className={item.due! < s.date && !item.done ? 'late' : ''}>
            <Flag size={12} />
            {due} {item.dueTime}
          </small>
        )}
      </div>
    )
  }
  function dialog() {
    if (!modal) return
    const creating = modal.type === 'project',
      item = !creating ? modal.item : undefined
    const submit = async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault()
      const data = new FormData(e.currentTarget)
      const value = (k: string) => String(data.get(k) || '').trim() || null
      const ok = creating
        ? await widget({ id: uid(), kind: 'project', title: value('text') })
        : await task({
            id: item?.id ?? uid(),
            projectId: value('project'),
            text: value('text'),
            planned: value('planned'),
            due: value('due'),
            dueTime: value('time'),
          })
      if (ok) open(null)
    }
    return (
      <div
        className="veil"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) open(null)
        }}
      >
        <form onSubmit={submit}>
          <header>
            <h3>
              {creating
                ? t('New project', '新建项目')
                : item
                  ? t('Edit task', '编辑任务')
                  : t('New task', '添加任务')}
            </h3>
            <button type="button" aria-label="Close" onClick={() => open(null)}>
              <X />
            </button>
          </header>
          <input
            name="text"
            autoFocus
            required
            maxLength={creating ? 100 : 1000}
            defaultValue={item?.text}
            placeholder={creating ? t('Project name', '项目名称') : t('What needs doing?', '准备做什么？')}
          />
          {!creating && (
            <>
              <label>
                {t('Project', '项目')}
                <select name="project" defaultValue={item?.projectId ?? modal.projectId} required>
                  {s.projects
                    .filter((p) => !item || p.id === item.projectId)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))}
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
          <button className="primary" type="submit">
            {t('Save', '保存')}
          </button>
        </form>
      </div>
    )
  }
  if (cardId) {
    const c = s.widgets.find((w) => w.id === cardId)
    if (!c) return null
    const list =
      c.kind === 'today'
        ? s.today
        : s.tasks.filter((x) => x.projectId === c.projectId).sort((a, b) => Number(a.done) - Number(b.done))
    const head = c.kind === 'today' && !list[0]?.done ? list[0] : undefined
    return (
      <article className={'widget ' + c.kind}>
        {c.kind === 'clock' ? (
          <ClockCard lang={settings.language} />
        ) : c.kind === 'weather' ? (
          <WeatherCard lang={settings.language} />
        ) : (
          <>
            <header className="drag">
              <Trees className="trees" />
              <h2 title={name(c)}>{name(c)}</h2>
              <small>
                {list.filter((i) => i.done).length} / {list.length}
              </small>
              {c.locked && <Lock size={14} />}
            </header>
            {c.kind === 'project' && (
              <progress max={Math.max(list.length, 1)} value={list.filter((i) => i.done).length} />
            )}
            <section className="list">
              {head && (
                <div className="next">
                  <small>
                    <Leaf size={14} />
                    {t('Up next', '接下来')}
                  </small>
                  {row(head, true)}
                </div>
              )}
              {list.filter((item) => item !== head).map((item) => row(item))}
              {!list.length && <p className="muted">{t('No tasks yet', '暂无任务')}</p>}
            </section>
            <button className="addline" onClick={() => addTask(c.projectId)}>
              <Plus />
              {t('Add task', '添加任务')}
            </button>
          </>
        )}
        <button aria-label="Options" className="ellipsis" onClick={() => menu(!options)}>
          <Ellipsis />
        </button>
        {!c.locked && !options && !modal && <ResizeHandles label={t('Drag to resize', '拖动调整大小')} />}
        {options && (
          <div
            className="veil"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) menu(false)
            }}
          >
            <div className="popover">
              <button
                onClick={() => {
                  widget({ id: c.id, locked: !c.locked })
                  menu(false)
                }}
              >
                {c.locked ? <LockOpen /> : <Lock />}
                {c.locked ? t('Unlock', '解锁') : t('Lock', '锁定位置')}
              </button>
              <button onClick={() => widget({ id: c.id, visible: false })}>
                <EyeOff />
                {t('Hide', '隐藏卡片')}
              </button>
              <button
                onClick={() => {
                  act('hub')
                  menu(false)
                }}
              >
                <Settings2 />
                {t('Manage', '管理中心')}
              </button>
              {undo}
            </div>
          </div>
        )}
        {dialog()}
        {toast}
      </article>
    )
  }
  const pages = [
    ['cards', <PanelsTopLeft />, t('Desktop widgets', '桌面组件')],
    ['tasks', <ListChecks />, t('Projects & tasks', '项目与任务')],
    ['agents', <Cable />, t('AI integrations', 'AI 接入')],
    ['data', <Database />, t('Data & backups', '数据与备份')],
    ['updates', <RefreshCw />, t('Updates', '版本更新')],
  ] as const
  const empty = !s.widgets.length && !s.projects.length
  const queued = update.state === 'ready'
  const readyText = {
    idle: t('Check for updates', '检查更新'),
    checking: t('Checking…', '正在检查…'),
    available: t('Download update', '下载更新'),
    latest: t('Check again', '重新检查'),
    error: t('Try again', '重试'),
    downloading: t('Verifying update…', '正在下载并校验…'),
    ready: t('Exit and install', '退出并安装'),
  }
  return (
    <div className="hub">
      <aside>
        <div className="brand">
          <img src="icon.png" alt="" />
          MoriTiles
        </div>
        <nav>
          {pages.map(([id, icon, text]) => (
            <button key={id} data-page={id} className={page === id ? 'selected' : ''} onClick={() => nav(id)}>
              {icon}
              {text}
              {id === 'updates' && (queued || update.state === 'available') && <i />}
            </button>
          ))}
        </nav>
        <footer>
          {lang}
          <button onClick={() => act('quit')}>
            <Power size={16} />
            {t('Quit', '退出应用')}
          </button>
        </footer>
      </aside>
      <main>
        <header>
          <h1>{pages.find((x) => x[0] === page)?.[2]}</h1>
          {page === 'agents' ? (
            <small>
              <ShieldCheck size={16} />
              {t('Local MCP', '本地 MCP')} · v{release}
            </small>
          ) : page === 'updates' ? (
            <small>GitHub Releases</small>
          ) : page === 'data' ? (
            <ShieldCheck />
          ) : (
            <>
              {undo}
              {addProject}
            </>
          )}
        </header>
        {page === 'agents' && <Integrations zh={zh} windows={windows} />}
        {page === 'cards' && (
          <>
            <div className="banner">
              <small>
                <Leaf size={16} /> {t('Forest journal', '林间手帐')}
              </small>
              <h2>{empty ? t('Make it your own', '从空白桌面开始') : t('Your workspace', '我的工作空间')}</h2>
              <p>
                {empty
                  ? t('Add a project or try a sample layout.', '创建项目，或先试试示例布局。')
                  : t('Bring cards forward · Ctrl / ⌘ + Alt + M', '临时唤出 · Ctrl / ⌘ + Alt + M')}
              </p>
              {empty ? (
                <button className="primary" onClick={() => act('demo')}>
                  {t('Try sample layout', '使用示例布局')}
                  <ArrowUpRight />
                </button>
              ) : (
                <button className="primary" onClick={() => act('summon')}>
                  <Layers />
                  {t('Toggle overlay', '唤出 / 收回')}
                </button>
              )}
            </div>
            <div className="sub add-widgets">
              <h3>{t('My widgets', '我的卡片')}</h3>
              <button onClick={() => widget({ id: uid(), kind: 'today' })}>
                <Plus />
                {today}
              </button>
              <button onClick={() => widget({ id: uid(), kind: 'weather' })}>
                <Plus />
                {weather}
              </button>
              <button onClick={() => widget({ id: uid(), kind: 'clock' })}>
                <Plus />
                {clock}
              </button>
            </div>
            {s.widgets.map((c) => (
              <div className="line" key={c.id}>
                <span className="seal">
                  {c.kind === 'weather' ? (
                    <CloudSun />
                  ) : c.kind === 'clock' ? (
                    <Clock3 />
                  ) : c.kind === 'today' ? (
                    <CalendarDays />
                  ) : (
                    <Trees />
                  )}
                </span>
                <div className="wide">
                  <b>{name(c)}</b>
                  <small>
                    {!c.visible
                      ? t('Hidden', '已隐藏')
                      : !c.target
                        ? t('No space · folded', '空间不足，已收起')
                        : c.temporary
                          ? t('Temporary position', '临时位置')
                          : t('Display ', '屏幕 ') +
                            (s.displays.findIndex((d) => d.id === c.target?.displayId) + 1)}
                  </small>
                </div>
                <button
                  title={c.locked ? t('Unlock', '解锁') : t('Lock', '锁定')}
                  onClick={() => widget({ id: c.id, locked: !c.locked })}
                >
                  {c.locked ? <Lock /> : <LockOpen />}
                </button>
                <button
                  title={c.visible ? t('Hide', '隐藏') : t('Show', '显示')}
                  onClick={() => widget({ id: c.id, visible: !c.visible })}
                >
                  {c.visible ? <Eye /> : <EyeOff />}
                </button>
                <button
                  title={t('Remove card only', '仅移除卡片')}
                  disabled={c.locked}
                  onClick={() => widget({ id: c.id, remove: true })}
                >
                  <Trash2 />
                </button>
              </div>
            ))}
            {!s.widgets.length && (
              <div className="empty">
                <Monitor />
                {t('No cards on this desktop yet.', '桌面上还没有卡片。')}
              </div>
            )}
            <p className="hint">
              {t(
                'Drag the title to move a card or an edge to resize. Removing a card keeps its project and tasks.',
                '拖动标题可移动卡片，拖动边缘或四角可调整大小。移除卡片后，项目和任务仍会保留。',
              )}
            </p>
          </>
        )}
        {page === 'tasks' && (
          <>
            {!s.projects.length && (
              <div className="empty">
                {t('Create a project to start adding tasks.', '先新建一个项目，再添加任务。')}
              </div>
            )}
            {s.projects.map((p) => (
              <section key={p.id} className="project-list">
                <div className="sub">
                  <h3>{p.title}</h3>
                  {!s.widgets.some((w) => w.projectId === p.id) && (
                    <button onClick={() => widget({ id: uid(), kind: 'project', projectId: p.id })}>
                      <Monitor />
                      {t('Add card', '添加卡片')}
                    </button>
                  )}
                  <button onClick={() => addTask(p.id)}>
                    <Plus />
                    {t('Add task', '添加任务')}
                  </button>
                </div>
                {s.tasks.filter((task) => task.projectId === p.id).map((task) => row(task))}
              </section>
            ))}
          </>
        )}
        {page === 'data' && (
          <>
            <div className="note">
              <ShieldCheck />
              <div>
                <b>{t('Stored on this computer', '本地工作空间')}</b>
                <p>
                  {t(
                    'Updates and uninstall keep your workspace. Copy backups to another drive for recovery.',
                    '更新和卸载保留本地资料。建议另存备份到其他磁盘。',
                  )}
                </p>
              </div>
            </div>
            <div className="line">
              <b className="wide">
                {s.projects.length} {t('projects', '个项目')}　{s.tasks.length} {t('tasks', '项任务')}
              </b>
              <button onClick={() => act('folder')}>
                <Folder />
                {t('Open folder', '打开数据目录')}
              </button>
            </div>
            <div className="sub">
              <h3>{t('Backups', '备份记录')}</h3>
              <button className="primary" onClick={() => act('backup')}>
                {t('Back up now', '立即备份')}
              </button>
            </div>
            {backups.slice(0, 20).map((b) => (
              <div key={b} className="line">
                <Database />
                <span>
                  {b.slice(10, 20)}　{b.slice(21, 29).replaceAll('-', ':')} UTC
                </span>
              </div>
            ))}
            {!backups.length && <p>{t('No backups yet.', '暂无备份。')}</p>}
          </>
        )}
        {page === 'updates' && (
          <>
            <div className="banner">
              <small>
                <Leaf />
                {update.state === 'latest'
                  ? t('Up to date', '已是最新版本')
                  : update.state === 'error'
                    ? t('Update unavailable', '暂时无法获取更新')
                    : update.version
                      ? t('New version', '发现新版本')
                      : t('Installed version', '当前版本')}
              </small>
              <h2>MoriTiles {update.version ?? release}</h2>
              <p>
                {t('Installed', '已安装')} {release} · {windows ? 'Windows' : 'Desktop'}
              </p>
              {windows ? (
                <button
                  disabled={['checking', 'downloading'].includes(update.state)}
                  className="primary"
                  onClick={() => act(queued ? 'install' : update.state === 'available' ? 'stage' : 'check')}
                >
                  <RefreshCw />
                  {readyText[update.state]}
                </button>
              ) : (
                <p>{t('Update from GitHub Releases.', '请从 GitHub Releases 更新。')}</p>
              )}
            </div>
            {windows && (
              <>
                <div className="sub">
                  <h3>{t('Update preferences', '更新偏好')}</h3>
                </div>
                <div className="modes">
                  {(['manual', 'notify', 'automatic'] as const).map((mode, i) => (
                    <button
                      key={mode}
                      aria-pressed={settings.mode === mode}
                      onClick={() => act('settings', { ...settings, mode })}
                    >
                      {
                        [
                          t('Manual', '手动检查'),
                          t('Notify only', '仅提醒'),
                          t('Install on exit', '退出时自动更新'),
                        ][i]
                      }
                    </button>
                  ))}
                </div>
                <p className="hint">
                  {settings.mode === 'automatic'
                    ? t(
                        'Download verified releases while running. Quit to install.',
                        '运行时自动下载并验证，正常退出时安装。',
                      )
                    : settings.mode === 'manual'
                      ? t('Check only when requested.', '仅在你主动检查时联网。')
                      : t(
                          'Check on startup and ask before downloading.',
                          '启动时检查新版本，等你确认后再下载。',
                        )}
                </p>
              </>
            )}
            <div className="line">
              <span className="seal">
                <ShieldCheck />
              </span>
              <div className="wide">
                <b>{t('Back up before updating', '更新前自动备份')}</b>
                <small>
                  {t('Projects, tasks and card positions stay local.', '项目、任务与桌面布局保存在本机。')}
                </small>
              </div>
              <button onClick={() => nav('data')}>
                {t('Backups', '查看备份')}
                <ChevronRight />
              </button>
            </div>
          </>
        )}
      </main>
      {dialog()}
      {toast}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
