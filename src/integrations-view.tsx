import { useState } from 'react'
import { Eye, Layers, ArrowUpRight, Unplug, Terminal, MousePointer2, AppWindow, Copy } from 'lucide-react'
import type { Integration, ConnectionResult } from './integrations'

export function Integrations({ zh }: { zh: boolean }) {
  const t = (en: string, cn: string) => (zh ? cn : en)
  const [access, setAccess] = useState<Integration['access']>('layout')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<{ client: string; result: ConnectionResult }>()
  const full = access === 'workspace'
  const clients = [
    ['codex', 'Codex', <Terminal />],
    ['claude', 'Claude Code', <Terminal />],
    ['desktop', 'Claude Desktop', <AppWindow />],
    ['cursor', 'Cursor', <MousePointer2 />],
    ['other', t('Other clients', '其他客户端'), <Unplug />],
  ] as const
  const run = async (client: Integration['client'], action: Integration['action']) => {
    setBusy(true)
    setStatus(undefined)
    try {
      const result = await window.mori.integrate({ client, access, action })
      if (result !== 'cancelled') setStatus({ client, result })
    } catch {
      setStatus({ client, result: 'failed' })
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="integrations">
      <div className="access">
        <h3>{t('New connection permissions', '新连接权限')}</h3>
        <div className="modes">
          {(['layout', 'workspace'] as const).map((mode) => (
            <button
              key={mode}
              disabled={busy}
              data-access={mode}
              aria-pressed={access === mode}
              onClick={() => {
                setAccess(mode)
                setStatus(undefined)
              }}
            >
              {mode === 'layout' ? <Eye /> : <Layers />}
              {mode === 'layout' ? t('Layout only', '仅读取布局') : t('Read & write', '工作空间读写')}
            </button>
          ))}
        </div>
        <p>
          {full
            ? t('All projects, tasks and cards', '全部项目、任务和卡片')
            : t('Displays, card titles and positions', '屏幕、卡片标题和位置')}
        </p>
      </div>
      <div className="sub">
        <h3>{t('Clients', '客户端')}</h3>
      </div>
      {clients.map(([client, name, icon]) => {
        const cli = client === 'codex' || client === 'claude'
        const copy = cli ? t('Copy command', '复制命令') : t('Copy JSON', '复制配置')
        const result = status?.client === client && status.result
        const messages: Record<ConnectionResult, string> = {
          added: t(
            'Registered. Restart the client and start a new chat.',
            '已注册。请重启客户端并新建对话。',
          ),
          copied: full
            ? t('Copied · Read & write', '已复制 · 工作空间读写')
            : t('Copied · Layout only', '已复制 · 仅读取布局'),
          opened: t(
            'Finish installation in the client, then start a new chat.',
            '请在客户端中确认安装，然后新建对话。',
          ),
          saved: t(
            'Open the selected bundle in Claude Desktop under Settings → Extensions.',
            '请在 Claude Desktop 的设置 → 扩展中安装所选文件。',
          ),
          cancelled: '',
          failed: cli
            ? t(
                'Check the CLI and existing registrations or copy the command.',
                '请检查命令行工具和已有连接，或复制命令手动接入。',
              )
            : t(
                'Could not open the installer. Copy the configuration instead.',
                '无法打开安装程序，可复制配置手动接入。',
              ),
          exists: t(
            'Already registered. Check or remove moritiles in the client before changing access.',
            '已有同名连接。更改权限前请在客户端中检查或移除 moritiles。',
          ),
        }
        return (
          <div key={client} className="client">
            <div className="line">
              <span className="seal">{icon}</span>
              <b className="wide">{name}</b>
              <button disabled={busy} aria-label={name + ' · ' + copy} onClick={() => run(client, 'copy')}>
                <Copy />
                {copy}
              </button>
              {client !== 'other' && (
                <button className="connect" disabled={busy} onClick={() => run(client, 'connect')}>
                  {t('Connect', '接入')}
                  <ArrowUpRight />
                </button>
              )}
            </div>
            {result && (
              <p role="status" className={result === 'failed' ? 'late' : ''}>
                {messages[result]}
              </p>
            )}
          </div>
        )
      })}
    </section>
  )
}
