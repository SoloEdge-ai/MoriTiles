import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { X, type LucideIcon } from 'lucide-react'
import type { Lang } from '../model'

export type Translate = (en: string, zh: string) => string
export const translator =
  (lang: Lang): Translate =>
  (en, zh) =>
    lang === 'zh-CN' ? zh : en

export function CloseButton({ t, onClose }: { t: Translate; onClose: () => void }) {
  return (
    <button className="close-control" type="button" aria-label={t('Close', '关闭')} onClick={onClose}>
      <X />
    </button>
  )
}

type LayerProps = { label: string; children: ReactNode; onClose: () => void; transient?: boolean }
export function Layer({ label, children, onClose, transient }: LayerProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    dialog.querySelector<HTMLInputElement>('[data-focus]')?.focus()
    const dismiss = () => close.current()
    const page = dialog.ownerDocument.defaultView!
    if (transient) page.addEventListener('blur', dismiss)
    return () => {
      page.removeEventListener('blur', dismiss)
      dialog.close()
    }
  }, [transient])
  return (
    <dialog
      ref={ref}
      className={'veil' + (transient ? ' options-layer' : '')}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      {children}
    </dialog>
  )
}

type Option<T> = { value: T; label: string; icon: LucideIcon }
export function Switcher<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: readonly Option<T>[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div className="switcher" role="group" aria-label={label}>
      {options.map(({ value: key, label, icon: Icon }) => (
        <button
          type="button"
          key={key}
          data-view={key}
          aria-pressed={key === value}
          onClick={() => onChange(key)}
        >
          <Icon />
          {label}
        </button>
      ))}
    </div>
  )
}

export function Progress({ done, total, label }: { done: number; total: number; label: string }) {
  return <progress aria-label={label} value={done} max={Math.max(total, 1)} />
}
