import type { Action, WidgetPatch, TaskPatch } from './actions'
import { CardManager, cardNames } from './ui/card-manager'
import './ui.css'
import { Today } from './day/today'
import { INBOX, isClosed } from './model'
import './widget.css'
import './weather-card.css'
import './photos/photos.css'
import type { PhotoRequest, PhotoResult } from './photos/model'
import { PhotoEditor } from './photos/editor'
import './ui/task-row.css'
import './ui/controls.css'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  CalendarDays,
  PanelsTopLeft,
  ListChecks,
  Database,
  Plus,
  Undo2,
  Settings2,
  X,
  Folder,
  Power,
  Cable,
} from 'lucide-react'
import { SettingsPanel } from './settings-panel'
import type { View, EditorTarget } from './model'
import type { WeatherRequest, WeatherState } from './weather'
import type { ResizeMessage } from './resize'
import type { Integration, ConnectionResult } from './integrations'
import { Integrations } from './integrations-view'
import { Widget } from './widget'
import { Editor } from './ui/editor'
import { translator } from './ui/primitives'
import type { TaskContext } from './ui/task-row'
import { Projects } from './projects/projects'

declare global {
  interface Window {
    mori: {
      read: () => Promise<View>
      photos: (request: PhotoRequest) => Promise<PhotoResult>
      photoImage: (cardId: string, id: string, thumbnail: boolean) => Promise<string | null>
      onPhotos: (fn: (id: string) => void) => () => void
      weather: (request: WeatherRequest) => Promise<WeatherState>
      resize: (request: ResizeMessage) => void
      integrate: (request: Integration) => Promise<ConnectionResult>
      act: Action<string | undefined>
      onToday: (fn: () => void) => () => void
      listen: (fn: () => void) => () => void
    }
  }
}
const bridge = window.mori
const cardId = new URLSearchParams(location.search).get('id')
const uid = () => crypto.randomUUID()
function App() {
  const [view, set] = useState<View>()
  const [page, nav] = useState(
    new URLSearchParams(location.search).get('page') === 'agents' ? 'agents' : 'today',
  )
  const [error, fail] = useState('')
  const [modal, open] = useState<EditorTarget | null>(null)
  useEffect(() => {
    let running = true
    const load = () =>
      bridge.read().then((v) => {
        if (running) set(v)
      })
    void load()
    const off = bridge.listen(load)
    const leave = bridge.onToday(() => nav('today'))
    return () => {
      running = false
      off()
      leave()
    }
  }, [])
  if (!view) return null
  const { snapshot: s, settings, update, backups } = view
  const zh = settings.language === 'zh-CN'
  document.documentElement.lang = settings.language
  const t = translator(settings.language)
  const trError = (msg: string) =>
    !zh
      ? msg.slice(0, 180)
      : msg === 'Unable to change login startup'
        ? '无法更改开机自启，请检查 Windows 启动应用设置。'
        : msg.includes('Finish the running')
          ? '请先结束正在进行的工作时段。'
          : msg.includes('space')
            ? '屏幕空间不足，请隐藏部分卡片或调整布局。'
            : msg.includes('Conflict')
              ? '数据已变化，请重试。'
              : msg.includes('time')
                ? '设置时间时请同时选择截止日期。'
                : '无法保存，请检查输入或刷新后重试。'
  const act: Action = async (...args) => {
    fail('')
    try {
      const msg = await bridge.act(...args)
      if (msg) {
        fail(
          msg === 'Shortcut unavailable'
            ? t('Shortcut unavailable. Choose another combination.', '快捷键不可用，请换一个组合。')
            : trError(msg),
        )
        return false
      }
      return true
    } catch {
      fail(t('Operation failed. Try again.', '操作失败，请重试。'))
      return false
    }
  }
  const widget = (fields: WidgetPatch) => act('widget', { ...fields, expectedVersion: s.version })
  const task = (fields: TaskPatch) => act('task', { ...fields, expectedVersion: s.version })
  function edit(target: EditorTarget) {
    fail('')
    if (cardId) void act('edit', target)
    else open(target)
  }
  const addTask = (projectId?: string) =>
    edit({ type: 'task', projectId: projectId ?? INBOX, today: !projectId && (!!cardId || page === 'today') })
  const context: TaskContext = {
    t,
    today: s.date,
    edit: (item) => edit({ type: 'task', projectId: item.projectId, taskId: item.id }),
    toggle: (item) =>
      void task({
        id: item.id,
        projectId: item.projectId,
        status: isClosed(item.status) ? (item.resumeStatus ?? 'todo') : 'done',
      }),
  }
  const undo = (
    <button
      title={t('Undo last change', '撤销最近一次修改')}
      disabled={!s.undoId}
      onClick={() => act('undo', { undoId: s.undoId!, expectedVersion: s.version })}
    >
      <Undo2 size={16} />
      {t('Undo', '撤销')}
    </button>
  )
  const addProject = (
    <button className="primary" onClick={() => edit({ type: 'project', pin: page === 'cards' })}>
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
  if (view.editor?.type === 'photos')
    return <PhotoEditor cardId={view.editor.cardId} t={t} close={() => window.close()} />
  if (view.editor)
    return (
      <Editor
        target={view.editor}
        s={s}
        act={act}
        close={() => window.close()}
        standalone
        error={error}
        t={t}
      />
    )
  if (cardId) {
    const card = s.widgets.find((w) => w.id === cardId)
    return card ? (
      <>
        <Widget
          card={card}
          view={view}
          title={cardNames(t).name(card)}
          context={context}
          act={act}
          addTask={addTask}
        />
        {toast}
      </>
    ) : null
  }
  const pages = [
    ['today', <CalendarDays />, t('Today', '今天')],
    ['cards', <PanelsTopLeft />, t('Desktop widgets', '桌面组件')],
    ['tasks', <ListChecks />, t('Projects & tasks', '项目与任务')],
    ['agents', <Cable />, t('AI integrations', 'AI 接入')],
    ['data', <Database />, t('Data & backups', '数据与备份')],
  ] as const
  const queued = update.state === 'ready'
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
            </button>
          ))}
        </nav>
        <footer>
          <button
            data-page="settings"
            className={page === 'settings' ? 'selected' : ''}
            onClick={() => nav('settings')}
          >
            <Settings2 size={17} />
            {t('Settings', '设置')}
            {(queued || update.state === 'available') && <i />}
          </button>
          <button onClick={() => act('quit')}>
            <Power size={16} />
            {t('Quit', '退出应用')}
          </button>
        </footer>
      </aside>
      <main key={page}>
        <header>
          <h1>{page === 'settings' ? t('Settings', '设置') : pages.find((x) => x[0] === page)?.[2]}</h1>
          {page === 'today' && (
            <>
              {undo}
              <button className="primary" onClick={() => addTask()}>
                <Plus />
                {t('New task', '新建任务')}
              </button>
            </>
          )}
          {(page === 'cards' || page === 'tasks') && (
            <>
              {undo}
              {addProject}
            </>
          )}
        </header>
        {page === 'today' && <Today s={s} context={context} act={act} addTask={addTask} />}
        {page === 'agents' && <Integrations zh={zh} />}
        {page === 'cards' && <CardManager view={view} t={t} act={act} widget={widget} />}
        {page === 'tasks' && (
          <Projects
            s={s}
            lang={settings.language}
            context={context}
            addTask={addTask}
            update={task}
            pin={(projectId) => void widget({ id: uid(), kind: 'project', projectId })}
          />
        )}
        {page === 'data' && (
          <>
            <div className="line">
              <b className="wide">
                {s.projects.filter((p) => p.id !== INBOX).length} {t('projects', '个项目')}　{s.tasks.length}{' '}
                {t('tasks', '项任务')}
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
        {page === 'settings' && <SettingsPanel view={view} act={act} />}
      </main>
      {modal ? (
        <Editor
          target={modal}
          s={s}
          t={t}
          act={act}
          close={() => {
            open(null)
            fail('')
          }}
          error={error}
        />
      ) : (
        toast
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
