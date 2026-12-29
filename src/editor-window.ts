import { BrowserWindow, screen, type WebContents } from 'electron'
import { join } from 'node:path'
import { editorSchema, type EditorTarget, type Rect } from './model'
import { testing } from './storage'

const targets = new WeakMap<WebContents, EditorTarget>()
const children = new WeakMap<BrowserWindow, BrowserWindow>()
export const editorFor = (contents: WebContents) => targets.get(contents)

export function openEditor(owner: BrowserWindow, input: unknown) {
  const current = children.get(owner)
  if (current && !current.isDestroyed()) {
    if (!testing) current.focus()
    return
  }
  const target = editorSchema.parse(input)
  const card = owner.getBounds()
  const area = testing ? { x: 0, y: 0, width: 1280, height: 800 } : screen.getDisplayMatching(card).workArea
  const win = new BrowserWindow({
    parent: owner,
    modal: true,
    frame: false,
    show: false,
    skipTaskbar: true,
    ...editorBounds(card, area, target.type === 'task' ? 434 : 240),
    resizable: false,
    alwaysOnTop: owner.isAlwaysOnTop(),
    backgroundColor: '#fffdf6',
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  children.set(owner, win)
  targets.set(win.webContents, target)
  win.on('closed', () => children.delete(owner))
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.once('ready-to-show', () => {
    if (!testing && !win.isDestroyed()) win.show()
  })
  void win.loadFile(join(__dirname, 'index.html'))
}

function editorBounds(card: Rect, area: Rect, preferredHeight: number) {
  const width = Math.min(408, area.width)
  const height = Math.min(preferredHeight, area.height)
  const right = card.x + card.width + 8
  const left = card.x - width - 8
  const maxX = area.x + area.width - width
  return {
    width,
    height,
    x: right <= maxX ? right : left >= area.x ? left : Math.max(area.x, Math.min(card.x, maxX)),
    y: Math.max(area.y, Math.min(card.y, area.y + area.height - height)),
  }
}
