import { useState } from 'react'
import {
  Eye,
  Layers,
  ArrowUpRight,
  Unplug,
  Terminal,
  MousePointer2,
  AppWindow,
  Copy,
  BookOpen,
} from 'lucide-react'
import type { Integration, ConnectionResult } from './integrations'

export function Integrations({ zh, windows }: { zh: boolean; windows: boolean }) {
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
        <h3>{t('Access for a new connection', '为新连接选择权限')}</h3>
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
            ? t(
                'A trusted client can read and edit every project, task and card.',
                '仅授权给可信客户端。它可以读取和修改所有项目、任务与卡片。',
              )
            : t(
                'Share displays, card titles and positions. Task text stays private.',
                '仅分享屏幕布局、卡片标题与位置。任务内容保持私密。',
              )}
        </p>
      </div>
      <div className="sub">
        <h3>{t('Choose a client', '选择客户端')}</h3>
        <small>{t('Manage existing connections in the client.', '已有连接请在对应客户端中管理。')}</small>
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
          copied: cli
            ? windows
              ? t('Paste into PowerShell and run.', '已复制，请在 PowerShell 中执行。')
              : t('Paste into a terminal and run.', '已复制，请在终端中执行。')
            : t(
                'Copied. Merge the moritiles entry into your client settings.',
                '已复制，请将 moritiles 条目合并到客户端设置中。',
              ),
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
      <div className="recipe">
        <BookOpen size={18} />
        <div>
          <b>
            {full
              ? t('Try “What’s left in MoriTiles today?”', '试试说「MoriTiles 里今天还有什么没做？」')
              : t('Try “Where are my MoriTiles cards?”', '试试说「我的 MoriTiles 卡片都放在哪里？」')}
          </b>
          <p>
            {full
              ? t(
                  'Five built-in skills cover projects, planning, desktop layout, reviews and general use.',
                  '内置五份指南，涵盖基础用法、项目管理、每日计划、桌面整理与工作回顾。',
                )
              : t(
                  'The built-in guide explains how to inspect your layout.',
                  '内置指南会告诉 Agent 如何查看布局。',
                )}
            {t(' Clients without Skills can call get_guide.', '不支持 Skills 的客户端也可调用 get_guide。')}
          </p>
        </div>
      </div>
    </section>
  )
}
