import type { Action } from './actions'
import { translator } from './ui/primitives'
import { useState } from 'react'
import {
  Bell,
  Globe2,
  Keyboard,
  PanelsTopLeft,
  Power,
  RefreshCw,
  RotateCcw,
  type LucideIcon,
} from 'lucide-react'
import type { View, Lang, Mode } from './model'
import { defaultShortcut, shortcutFromKey } from './shortcuts'

type Props = { view: View; act: Action }

type SwitchProps = {
  icon: LucideIcon
  name: string
  label: string
  checked: boolean
  disabled?: boolean
  change: (value: boolean) => Promise<boolean>
}

function PreferenceSwitch({ icon: Icon, name, label, checked, disabled, change }: SwitchProps) {
  const [saving, setSaving] = useState(false)
  return (
    <label className="line preference-switch">
      <Icon size={19} />
      <b className="wide">{label}</b>
      <input
        type="checkbox"
        role="switch"
        name={name}
        checked={checked}
        disabled={disabled || saving}
        onChange={async (e) => {
          setSaving(true)
          try {
            await change(e.target.checked)
          } finally {
            setSaving(false)
          }
        }}
      />
    </label>
  )
}

export function SettingsPanel({ view, act }: Props) {
  const { settings, update, windows, release, shortcutActive } = view
  const t = translator(settings.language)
  const [listening, listen] = useState(false)
  const [invalid, warn] = useState(false)
  const mac = navigator.platform.startsWith('Mac')
  const reset = () => {
    listen(false)
    warn(false)
  }
  const apply = (shortcut: string) => {
    reset()
    void act('settings', { shortcut })
  }
  const updateText = {
    idle: t('Check for updates', '检查更新'),
    checking: t('Checking…', '正在检查…'),
    available: t('Download', '下载更新'),
    latest: t('Check again', '重新检查'),
    downloading: t('Verifying…', '下载并校验中…'),
    ready: t('Quit and install', '退出并安装'),
    error: t('Retry', '重试'),
  }
  return (
    <div className="preferences">
      <label className="line">
        <Globe2 size={19} />
        <b className="wide">{t('Language', '语言')}</b>
        <select
          data-language
          value={settings.language}
          onChange={(e) => void act('settings', { language: e.target.value as Lang })}
        >
          <option value="en">English</option>
          <option value="zh-CN">简体中文</option>
        </select>
      </label>
      <PreferenceSwitch
        icon={Bell}
        name="reminders"
        label={t('Session notifications', '工作时段系统提醒')}
        checked={settings.reminders ?? false}
        change={(reminders) => act('settings', { reminders })}
      />
      {windows && (
        <>
          <h3>{t('Startup', '启动')}</h3>
          <PreferenceSwitch
            icon={Power}
            name="startAtLogin"
            label={t('Start MoriTiles at sign-in', '开机自动启动')}
            checked={view.startAtLogin ?? false}
            disabled={view.startAtLogin === undefined}
            change={(enabled) => act('startup', enabled)}
          />
          <PreferenceSwitch
            icon={PanelsTopLeft}
            name="showManagerAtLogin"
            label={t('Open the manager at sign-in', '自启时打开管理中心')}
            checked={settings.showManagerAtLogin ?? false}
            disabled={!view.startAtLogin}
            change={(showManagerAtLogin) => act('settings', { showManagerAtLogin })}
          />
          {view.startAtLogin === undefined && (
            <p className="late">
              {t('Windows startup settings are unavailable.', 'Windows 启动设置不可用。')}
            </p>
          )}
        </>
      )}
      <h3>{t('Keyboard shortcuts', '快捷键')}</h3>
      <div className="line shortcut-line">
        <Keyboard size={19} />
        <b className="wide">{t('Toggle cards', '唤出 / 收回卡片')}</b>
        <button
          className="shortcut"
          aria-pressed={listening}
          data-shortcut
          aria-label={
            listening
              ? t('Press a shortcut', '按下组合键')
              : t('Change shortcut', '修改快捷键') +
                ' ' +
                settings.shortcut.replace('CommandOrControl', mac ? 'Command' : 'Ctrl')
          }
          onClick={() => {
            warn(false)
            listen(!listening)
          }}
          onBlur={reset}
          onKeyDown={(e) => {
            if (!listening || e.key === 'Tab') return
            e.preventDefault()
            e.stopPropagation()
            if (e.key === 'Escape') return reset()
            if (e.repeat || ['Shift', 'Control', 'Meta', 'Alt'].includes(e.key)) return
            const shortcut = shortcutFromKey(e, mac)
            if (shortcut) apply(shortcut)
            else warn(true)
          }}
        >
          {listening
            ? t('Press a shortcut…', '按下组合键…')
            : settings.shortcut
                .split('+')
                .map((key) => (
                  <kbd key={key}>
                    {key === 'CommandOrControl' ? (mac ? '⌘' : 'Ctrl') : key === 'Alt' && mac ? '⌥' : key}
                  </kbd>
                ))}
        </button>
        <button
          className="restore"
          disabled={settings.shortcut === defaultShortcut && shortcutActive}
          title={t('Restore default shortcut', '恢复默认快捷键')}
          onClick={() => apply(defaultShortcut)}
        >
          <RotateCcw />
          {t('Reset', '恢复默认')}
        </button>
      </div>
      {invalid ? (
        <p role="alert" className="late">
          {mac
            ? t('Use ⌘ or ⌥ with a letter, number or F1–F12.', '请用 ⌘ 或 ⌥ 搭配字母、数字或 F1–F12。')
            : t(
                'Use Ctrl or Alt with a letter, number or F1–F12.',
                '请用 Ctrl 或 Alt 搭配字母、数字或 F1–F12。',
              )}
        </p>
      ) : (
        !shortcutActive && (
          <p role="alert" className="late">
            {t('Shortcut unavailable. Choose another combination.', '快捷键不可用，请换一个组合。')}
          </p>
        )
      )}
      <h3>{t('Updates', '版本更新')}</h3>
      <div className="line">
        <RefreshCw size={19} />
        <div className="wide">
          <b>MoriTiles {release}</b>
          {update.state === 'latest' ? (
            <small>{t('Up to date', '已是最新版本')}</small>
          ) : update.state === 'error' ? (
            <small className="late">{t('Update unavailable', '更新失败')}</small>
          ) : (
            update.version && (
              <small>
                {t('New version', '新版本')} {update.version}
              </small>
            )
          )}
        </div>
        {windows ? (
          <button
            className="primary"
            disabled={['checking', 'downloading'].includes(update.state)}
            onClick={() =>
              void act(
                update.state === 'ready' ? 'install' : update.state === 'available' ? 'stage' : 'check',
              )
            }
          >
            {updateText[update.state]}
          </button>
        ) : (
          <small>GitHub Releases</small>
        )}
      </div>
      {windows && (
        <label className="line">
          <b className="wide">{t('Update preference', '更新方式')}</b>
          <select
            value={settings.mode}
            onChange={(e) => void act('settings', { mode: e.target.value as Mode })}
          >
            <option value="manual">{t('Manual', '手动检查')}</option>
            <option value="notify">{t('Notify only', '仅提醒')}</option>
            <option value="automatic">{t('Download and install on exit', '自动下载，退出时安装')}</option>
          </select>
        </label>
      )}
    </div>
  )
}
