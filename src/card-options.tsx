import { EyeOff, Lock, LockOpen, Settings2, Undo2 } from 'lucide-react'
import { CloseButton, Layer, type Translate } from './ui/primitives'

type Options = {
  t: Translate
  title: string
  locked: boolean
  canUndo: boolean
  onLock: () => void
  onHide: () => void
  onManage: () => void
  onUndo: () => void
  onClose: () => void
}
export function CardOptions({
  t,
  title,
  locked,
  canUndo,
  onLock,
  onHide,
  onManage,
  onUndo,
  onClose,
}: Options) {
  const run = (action: () => void) => () => {
    onClose()
    action()
  }
  return (
    <Layer transient label={t('Options', '更多')} onClose={onClose}>
      <div className="popover">
        <header>
          <h3 title={title}>{title}</h3>
          <CloseButton t={t} onClose={onClose} />
        </header>
        <div className="option-actions">
          <button onClick={run(onLock)}>
            {locked ? <LockOpen /> : <Lock />}
            {locked ? t('Unlock', '解锁') : t('Lock', '锁定位置')}
          </button>
          <button onClick={run(onHide)}>
            <EyeOff />
            {t('Hide', '隐藏卡片')}
          </button>
          <button onClick={run(onManage)}>
            <Settings2 />
            {t('Manage', '管理中心')}
          </button>
          <button onClick={run(onUndo)} disabled={!canUndo}>
            <Undo2 />
            {t('Undo', '撤销')}
          </button>
        </div>
      </div>
    </Layer>
  )
}
