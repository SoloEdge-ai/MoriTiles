import type { TaskPatch } from '../actions'
import { useState } from 'react'
import {
  ChartNoAxesGantt,
  Columns3,
  List,
  Search,
  Plus,
  ChevronDown,
  Monitor,
  ChevronsUpDown,
  ChevronsDownUp,
} from 'lucide-react'
import { INBOX, isClosed, type Snapshot, type Lang } from '../model'
import { Progress, Switcher } from '../ui/primitives'
import { TaskRow, type TaskContext } from '../ui/task-row'
import { groupTasks, projectNext, taskKey, type Group } from './planning'
import { projectName, taskHint } from './task-text'
import { Board } from './board'
import { Gantt } from './gantt'
import './projects.css'

type Mode = 'list' | 'board' | 'gantt'
type Props = {
  s: Snapshot
  lang: Lang
  context: TaskContext
  addTask: (id?: string) => void
  pin: (projectId: string) => void
  update: (patch: TaskPatch) => Promise<boolean>
}
type FoldProps = {
  group: Group
  folded: boolean
  toggle: () => void
  pin?: () => void
  add: () => void
  context: TaskContext
}

function readFolded(): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem('projects.folded') ?? '[]')
    if (Array.isArray(ids) && ids.every((id) => typeof id === 'string')) return ids
  } catch {}
  return []
}

export function Projects({ s, lang, context, addTask, pin, update }: Props) {
  const { t } = context
  const [mode, switchMode] = useState<Mode>('list')
  const [selected, select] = useState('')
  const [query, search] = useState('')
  const [savedFolds, setFolded] = useState(readFolded)
  const [searchFolds, setSearchFolds] = useState<string[]>([])
  const folded = query.trim() ? searchFolds : savedFolds
  const scope = s.projects.some((p) => p.id === selected) ? selected : ''
  const projects = s.projects.map((p) => ({ ...p, title: projectName(p, t) }))
  const projectCount = projects.filter((p) => p.id !== INBOX).length
  const shown = mode === 'list' ? s.tasks : s.tasks.filter((item) => item.status !== 'canceled')
  const groups = groupTasks(projects, shown, scope, query).filter(
    (group) => group.project.id !== INBOX || group.total || group.tasks.length || scope || !projectCount,
  )
  const visibleIds = groups.map((g) => g.project.id)
  const collapse = visibleIds.some((id) => !folded.includes(id))
  function fold(ids: string[], hide: boolean) {
    const next = new Set(folded)
    for (const id of ids) hide ? next.add(id) : next.delete(id)
    if (query.trim()) return setSearchFolds([...next])
    setFolded([...next])
    try {
      localStorage.setItem('projects.folded', JSON.stringify([...next]))
    } catch {}
  }
  const add = (id?: string) => {
    if (id) fold([id], false)
    addTask(id)
  }
  return (
    <div className="projects">
      <div className="project-tools">
        <div className="project-bar">
          <Switcher<Mode>
            label={t('View', '视图')}
            options={[
              { value: 'list', icon: List, label: t('List', '列表') },
              { value: 'board', icon: Columns3, label: t('Board', '看板') },
              { value: 'gantt', icon: ChartNoAxesGantt, label: t('Gantt', '甘特图') },
            ]}
            value={mode}
            onChange={switchMode}
          />
          <button className="add-task" onClick={() => add(scope || INBOX)}>
            <Plus />
            {t('Add task', '添加任务')}
          </button>
        </div>
        <div className="project-filters">
          <select
            aria-label={t('Project', '项目')}
            value={scope}
            onChange={(e) => {
              select(e.target.value)
              if (e.target.value) fold([e.target.value], false)
            }}
          >
            <option value="">
              {t('All projects', '全部项目')} · {projectCount}
            </option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
          <label className="project-search">
            <Search size={16} />
            <input
              type="search"
              aria-label={t('Search', '搜索')}
              placeholder={t('Find a task or project', '搜索任务或项目')}
              value={query}
              onChange={(e) => {
                search(e.target.value)
                setSearchFolds([])
              }}
            />
          </label>
          {mode !== 'board' && groups.length > 1 && (
            <button className="fold-all" onClick={() => fold(visibleIds, collapse)}>
              {collapse ? <ChevronsDownUp /> : <ChevronsUpDown />}
              {collapse ? t('Collapse all', '全部收起') : t('Expand all', '全部展开')}
            </button>
          )}
        </div>
      </div>
      {!groups.length ? (
        <div className="empty">{t('No matches', '没有匹配结果')}</div>
      ) : mode === 'board' ? (
        <Board groups={groups} context={context} update={update} />
      ) : (
        <div className="project-groups">
          {mode === 'gantt' ? (
            <Gantt
              groups={groups}
              context={context}
              lang={lang}
              folded={folded}
              toggle={(id) => fold([id], !folded.includes(id))}
            />
          ) : (
            groups.map((group) => {
              const id = group.project.id
              const hidden = folded.includes(id)
              return (
                <ProjectList
                  key={id}
                  group={group}
                  context={context}
                  folded={hidden}
                  toggle={() => fold([id], !hidden)}
                  add={() => add(id)}
                  pin={id === INBOX || s.widgets.some((w) => w.projectId === id) ? undefined : () => pin(id)}
                  search={!!query.trim()}
                />
              )
            })
          )}
        </div>
      )}
    </div>
  )
}

function ProjectList({ group, context, folded, toggle, pin, add, search }: FoldProps & { search: boolean }) {
  const { project, tasks, complete, total } = group
  const { t } = context
  const open = tasks.filter((task) => !isClosed(task.status))
  const canceled = tasks.filter((task) => task.status === 'canceled')
  const finished = tasks.filter((task) => task.status === 'done')
  const next = folded && projectNext(open)
  const hint =
    next &&
    [
      next.status === 'waiting' && t('Waiting', '等待中'),
      taskHint(next, t),
      !(next.status === 'waiting' ? next.waitingFor : next.nextAction) && next.text,
    ]
      .filter(Boolean)
      .join(' · ')
  const rows = (items: typeof tasks) =>
    items.map((item) => <TaskRow key={taskKey(item)} item={item} {...context} />)
  return (
    <section className="project-list">
      <header className="group-heading">
        <button className="group-toggle" aria-expanded={!folded} onClick={toggle}>
          <ChevronDown />
          <span className="group-name">
            <strong title={project.title}>{project.title}</strong>
            {hint && <small title={hint}>{hint}</small>}
          </span>
          <Progress done={complete} total={total} label={t('Progress', '进度')} />
          <span>
            {complete} / {total}
          </span>
        </button>
        {pin && (
          <button
            className="pin-project"
            title={t('Add card', '添加卡片')}
            aria-label={t('Add card', '添加卡片')}
            onClick={pin}
          >
            <Monitor />
          </button>
        )}
        <button
          title={t('Add task', '添加任务')}
          aria-label={t('Add task', '添加任务') + ' · ' + project.title}
          onClick={add}
        >
          <Plus />
        </button>
      </header>
      {!folded && (
        <div className="group-tasks">
          {!tasks.length && (
            <button onClick={add}>
              <Plus />
              {t('Add first task', '添加第一项任务')}
            </button>
          )}
          {rows(open)}
          {!!finished.length && (
            <details key={String(search)} open={search || !open.length}>
              <summary>
                {t('Done', '已完成')} · {finished.length}
              </summary>
              {rows(finished)}
            </details>
          )}
          {!!canceled.length && (
            <details open={search}>
              <summary>
                {t('Canceled', '已取消')} · {canceled.length}
              </summary>
              {rows(canceled)}
            </details>
          )}
        </div>
      )}
    </section>
  )
}
