import { app, clipboard, dialog, shell, type BrowserWindow } from 'electron'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { root } from './storage'
import {
  connectCli,
  copyText,
  cursorLink,
  desktopBundle,
  findCli,
  requestSchema,
  serverConfig,
  type ConnectionResult,
} from './integrations'

export async function connect(
  hub: BrowserWindow,
  raw: unknown,
  tr: (en: string, cn: string) => string,
): Promise<ConnectionResult> {
  try {
    const { client, access, action } = requestSchema.parse(raw)
    const entry = join(app.isPackaged ? process.resourcesPath : __dirname, 'mcp.cjs')
    const config = serverConfig(access, process.execPath, entry)
    if (action === 'copy') {
      clipboard.writeText(copyText(client, config, process.platform === 'win32'))
      return 'copied'
    }
    if (client === 'other') return 'failed'
    const names = { codex: 'Codex', claude: 'Claude Code', desktop: 'Claude Desktop', cursor: 'Cursor' }
    const binary = client === 'codex' || client === 'claude' ? findCli(client) : undefined
    if ((client === 'codex' || client === 'claude') && !binary) return 'failed'
    const scope =
      access === 'workspace'
        ? tr(
            'This client can read and edit all projects, tasks and cards.',
            '该客户端可读取和修改所有项目、任务和桌面卡片。',
          )
        : tr(
            'This client can see display geometry, card titles and positions only.',
            '该客户端仅可查看屏幕布局、卡片标题和位置。',
          )
    const operation = binary
      ? tr(
          'Register MoriTiles for this user using the client CLI.',
          '通过客户端命令行工具为当前用户注册 MoriTiles。',
        )
      : client === 'desktop'
        ? tr(
            'Open a local extension bundle for installation in Claude Desktop.',
            '在 Claude Desktop 中打开本地扩展包，按提示进行安装。',
          )
        : tr('Open the MCP installation link in Cursor.', '在 Cursor 中打开 MCP 安装链接。')
    const decision = await dialog.showMessageBox(hub, {
      type: 'question',
      buttons: [tr('Cancel', '取消'), tr('Continue', '继续')],
      defaultId: 0,
      cancelId: 0,
      message: tr('Connect to ' + names[client] + '?', '接入 ' + names[client] + '？'),
      detail: [scope, operation, binary, config.command + ' ' + config.args.join(' ')]
        .filter(Boolean)
        .join('\n\n'),
    })
    if (decision.response !== 1) return 'cancelled'
    if (client === 'cursor') {
      await shell.openExternal(cursorLink(config))
      return 'opened'
    }
    if (client === 'desktop') {
      const dir = join(root, 'Integrations')
      mkdirSync(dir, { recursive: true })
      const file = join(dir, 'MoriTiles-' + access + '.mcpb')
      writeFileSync(file, desktopBundle(config, app.getVersion()))
      if (await shell.openPath(file)) {
        shell.showItemInFolder(file)
        return 'saved'
      }
      return 'opened'
    }
    return await connectCli(client, binary!, config)
  } catch {
    return 'failed'
  }
}
