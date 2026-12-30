import {
  ArrowUpRight,
  Layers,
  Plus,
  CloudSun,
  Clock3,
  CalendarDays,
  Images,
  SlidersHorizontal,
  Trees,
  LockOpen,
  Lock,
  EyeOff,
  Eye,
  Trash2,
  Monitor,
} from 'lucide-react'
import { INBOX, type Resolved, type View } from '../model'
import type { Action, WidgetPatch } from '../actions'
import type { Translate } from './primitives'
const uid = () => crypto.randomUUID()
const standalone = ['today', 'weather', 'clock', 'photos'] as const
const icons = { today: CalendarDays, weather: CloudSun, clock: Clock3, photos: Images, project: Trees }
export function cardNames(t: Translate) {
  const names = {
    today: t('Today', '今日安排'),
    clock: t('Clock', '时钟'),
    weather: t('Weather', '天气'),
    photos: t('Photo wall', '图片墙'),
    project: t('Project', '项目'),
  }
  return { name: (w: Resolved) => w.title || names[w.kind], ...names }
}
type Props = { view: View; t: Translate; act: Action; widget: (fields: WidgetPatch) => Promise<boolean> }
export function CardManager({ view, t, act, widget }: Props) {
  const { snapshot: s, settings, raised } = view
  const labels = cardNames(t)
  const empty = !s.widgets.length && !s.tasks.length && s.projects.every((p) => p.id === INBOX)
  return (
    <>
      <div className="banner">
        <h2>
          {new Date(s.date + 'T12:00:00').toLocaleDateString(settings.language, {
            month: 'long',
            day: 'numeric',
            weekday: 'long',
          })}
        </h2>
        {empty ? (
          <button className="primary" onClick={() => act('demo')}>
            {t('Sample layout', '示例布局')}
            <ArrowUpRight />
          </button>
        ) : (
          <button className="primary" onClick={() => act('summon')}>
            <Layers />
            {raised ? t('Lower cards', '收回卡片') : t('Bring cards forward', '唤出卡片')}
          </button>
        )}
      </div>
      <div className="sub add-widgets">
        <h3>{t('Cards', '卡片')}</h3>
        {standalone.map((kind) => (
          <button key={kind} data-add-card={kind} onClick={() => widget({ id: uid(), kind })}>
            <Plus />
            {labels[kind]}
          </button>
        ))}
      </div>
      {s.widgets.map((c) => {
        const Icon = icons[c.kind]
        return (
          <div className="line" key={c.id}>
            <span className="seal">
              <Icon />
            </span>
            <div className="wide">
              <b>{labels.name(c)}</b>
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
            {c.kind === 'photos' && (
              <button
                data-edit-photos=""
                title={t('Manage photos', '管理图片')}
                aria-label={t('Manage photos', '管理图片')}
                onClick={() => act('photoEditor', { cardId: c.id })}
              >
                <SlidersHorizontal />
              </button>
            )}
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
        )
      })}
      {!s.widgets.length && (
        <div className="empty">
          <Monitor />
          {t('No cards', '暂无卡片')}
        </div>
      )}
    </>
  )
}
