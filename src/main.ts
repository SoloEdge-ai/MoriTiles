import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  powerMonitor,
  screen,
  shell,
  Tray,
} from 'electron'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { z } from 'zod'
import { globalRect } from './model'
import type { Snapshot, Settings, View, Rect } from './model'
import { Workspace } from './workspace'
import { monitors, synthetic, asPlacement } from './monitors'
import { Updater, newer } from './update'
import { root, testing } from './storage'
import { connect } from './connection'
import type { ConnectionResult } from './integrations'

const args = process.argv.slice(app.isPackaged ? 1 : 2)
const preparing = args.indexOf('--prepare-update')
const version = app.getVersion()
const windows = process.platform === 'win32'
const startUI = preparing === -1
const profile = startUI
  ? join(root, 'Session')
  : mkdtempSync(join(testing ? root : tmpdir(), 'MoriTiles-session-'))
mkdirSync(profile, { recursive: true })
app.setPath('userData', profile)
if (!startUI)
  app.on('quit', () => {
    try {
      rmSync(profile, { recursive: true, force: true })
    } catch {
      /* Chromium may still hold a cache file. */
    }
  })
app.setName('MoriTiles')
app.setAppUserModelId('ai.soloedge.moritiles')
app.commandLine.appendSwitch('disable-background-networking')
if (!startUI || testing) app.disableHardwareAcceleration()
if (!startUI) app.commandLine.appendSwitch('disable-gpu')
const getScreens = testing ? synthetic : monitors
const icon = join(__dirname, 'icon.png')
let ws: Workspace
let hub: BrowserWindow | undefined, tray: Tray | undefined
const cards = new Map<string, BrowserWindow>()
let quitting = false,
  raised = false,
  applying = false
let last: Snapshot
let updater: Updater
let manualInstall = false
let toastShown = false
const settingsFile = join(root, 'preferences.json')
const settingsSchema = z
  .object({ language: z.enum(['en', 'zh-CN']), mode: z.enum(['manual', 'notify', 'automatic']) })
  .strict()
let prefs: Settings
const tr = (a: string, b: string) => (prefs.language === 'zh-CN' ? b : a)
function loadPrefs(): Settings {
  try {
    return settingsSchema.parse(JSON.parse(readFileSync(settingsFile, 'utf8')))
  } catch {
    return { language: app.getLocale().startsWith('zh') ? 'zh-CN' : 'en', mode: 'notify' }
  }
}
function notify() {
  for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send('refresh')
}
function openHub() {
  if (hub?.isDestroyed() || !hub) {
    hub = create()
    return
  }
  if (hub.isMinimized()) hub.restore()
  if (!testing) {
    hub.show()
    hub.focus()
  }
}
function summon(on = !raised) {
  raised = on
  for (const win of cards.values()) {
    win.setAlwaysOnTop(raised)
    if (raised) win.moveTop()
  }
  if (!testing) {
    if (raised) globalShortcut.register('Escape', () => summon(false))
    else globalShortcut.unregister('Escape')
  }
  if (!cards.size) openHub()
  menu()
}
function menu() {
  if (!tray) return
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: tr('Open MoriTiles', '打开 MoriTiles'), click: openHub },
      {
        label: raised ? tr('Lower cards', '收回卡片') : tr('Bring cards forward', '临时唤出'),
        click: () => summon(),
      },
      { type: 'separator' },
      { label: tr('Quit', '退出'), click: () => app.quit() },
    ]),
  )
}
function create(id?: string, bounds?: Rect) {
  const win = new BrowserWindow({
    title: 'MoriTiles',
    icon,
    show: false,
    frame: !id,
    skipTaskbar: !!id,
    transparent: !!id,
    hasShadow: !id,
    backgroundColor: id ? '#00000000' : '#fffdf6',
    autoHideMenuBar: true,
    minWidth: id ? 260 : 700,
    minHeight: id ? 130 : 510,
    width: 980,
    height: 682,
    ...bounds,
    resizable: !id,
    minimizable: !id,
    maximizable: !id,
    alwaysOnTop: !!id && raised,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.on('before-input-event', (_, input) => {
    if (input.key === 'Escape' && raised) summon(false)
  })
  win.once('ready-to-show', () => {
    if (!testing && !win.isDestroyed()) id ? win.showInactive() : win.show()
  })
  if (id) {
    let moving: ReturnType<typeof setTimeout> | undefined
    win.on('move', () => {
      if (applying || testing || quitting) return
      if (moving) clearTimeout(moving)
      const version = last.version
      moving = setTimeout(() => {
        if (win.isDestroyed() || quitting) return
        const r = win.getBounds(),
          d = last.displays.find((x) => x.id === String(screen.getDisplayMatching(r).id))
        const card = last.widgets.find((c) => c.id === id)
        if (d && card?.target && !card.locked) {
          const p = asPlacement(r, d)
          if (JSON.stringify(card.target) !== JSON.stringify(p)) {
            try {
              ws.widget({ id, placement: p, expectedVersion: version })
            } catch {
              /* Reapply current state after a concurrent edit. */
            }
          }
        }
        sync(true)
      }, 280)
    })
    win.on('close', (e) => {
      if (!quitting && cards.has(id)) {
        e.preventDefault()
        ws.widget({ id, visible: false })
        sync(true)
      }
    })
  } else {
    win.on('close', (e) => {
      if (!quitting && tray && process.platform === 'win32') {
        e.preventDefault()
        win.hide()
        if (!toastShown && !cards.size) {
          tray.displayBalloon({
            title: 'MoriTiles',
            content: tr('Open from the notification area.', '可从系统托盘重新打开。'),
          })
          toastShown = true
        }
      } else if (!quitting) {
        e.preventDefault()
        app.quit()
      }
    })
  }
  const query: Record<string, string> = id
    ? { id }
    : args.includes('--integrations')
      ? { page: 'agents' }
      : {}
  void win.loadFile(join(__dirname, 'index.html'), { query })
  return win
}
function sync(force = false) {
  if (quitting) return
  const s = ws.read()
  if (!force && last && s.version === last.version && s.date === last.date && s.topology === last.topology)
    return
  if (s.topology !== last?.topology) ws.publishDisplays(s.displays)
  last = s
  applying = true
  try {
    for (const [id, win] of cards)
      if (!s.widgets.some((w) => w.id === id && w.target)) {
        cards.delete(id)
        win.destroy()
      }
    for (const card of s.widgets) {
      const p = card.target
      if (!p) continue
      const d = s.displays.find((x) => x.id === p.displayId)!
      const rect = globalRect(p, d)
      let win = cards.get(card.id)
      if (!win) {
        win = create(card.id, rect)
        cards.set(card.id, win)
      }
      win.setMovable(!card.locked)
      const r = win.getBounds()
      if (r.x !== rect.x || r.y !== rect.y || r.width !== rect.width || r.height !== rect.height)
        win.setBounds(rect)
    }
  } finally {
    applying = false
  }
  if (raised && !cards.size) summon(false)
  report()
  notify()
}
function report() {
  const boxes: [string, Rect][] = []
  for (const [id, win] of cards) {
    const r = win.getBounds()
    const box = testing
      ? r
      : windows
        ? screen.dipToScreenRect(win, r)
        : {
            ...r,
            width: Math.round(
              r.width * win.webContents.getZoomFactor() * screen.getDisplayMatching(r).scaleFactor,
            ),
            height: Math.round(r.height * screen.getDisplayMatching(r).scaleFactor),
          }
    boxes.push([id, box])
  }
  ws.report(last.version, last.topology, boxes)
}
function desktop() {
  prefs = loadPrefs()
  updater = new Updater(root, version, prefs, notify)
  Menu.setApplicationMenu(null)
  if (!testing) {
    try {
      tray = new Tray(nativeImage.createFromPath(icon).resize({ width: 20, height: 20 }))
      tray.setToolTip('MoriTiles')
      tray.on('click', openHub)
      menu()
    } catch {
      tray = undefined
    }
    globalShortcut.register('CommandOrControl+Alt+M', () => summon())
  }
  ipcMain.handle('integrate', async (event, raw: unknown): Promise<ConnectionResult> => {
    if (
      testing ||
      !hub ||
      event.sender !== hub.webContents ||
      event.senderFrame !== hub.webContents.mainFrame
    )
      return 'failed'
    return connect(hub, raw, tr)
  })
  ipcMain.handle(
    'read',
    (): View => ({
      snapshot: ws.read(),
      settings: prefs,
      release: version,
      windows,
      backups: ws.history(),
      update: updater.status,
    }),
  )
  ipcMain.handle('act', async (_, name: string, value: unknown) => {
    try {
      switch (name) {
        case 'widget':
          ws.widget(value)
          break
        case 'task':
          ws.task(value)
          break
        case 'undo':
          ws.undo(value)
          break
        case 'demo':
          ws.demo(prefs.language === 'zh-CN')
          break
        case 'settings': {
          const next = settingsSchema.parse(value)
          writeFileSync(settingsFile + '.tmp', JSON.stringify(next))
          renameSync(settingsFile + '.tmp', settingsFile)
          Object.assign(prefs, next)
          menu()
          if (!testing && next.mode === 'automatic' && windows) {
            if (updater.status.state === 'available') void updater.stage()
            else void updater.check()
          }
          break
        }
        case 'backup':
          ws.backup()
          break
        case 'folder':
          if (!testing) await shell.openPath(root)
          break
        case 'hub':
          openHub()
          break
        case 'summon':
          summon()
          break
        case 'quit':
          app.quit()
          return
        case 'check':
          if (!testing && windows) void updater.check()
          return
        case 'stage':
          if (!testing && windows) void updater.stage()
          return
        case 'install':
          if (!testing && windows && updater.status.state === 'ready') {
            manualInstall = true
            app.quit()
          }
          return
        default:
          throw new Error('Unsupported action')
      }
      sync(true)
    } catch (e) {
      return e instanceof Error ? e.message : 'Unable to save changes'
    }
  })
  sync(true)
  openHub()
  const poll = setInterval(() => {
    try {
      sync()
    } catch {
      /* Retry after a transient database lock. */
    }
  }, 500)
  const beat = setInterval(() => {
    try {
      report()
    } catch {
      /* Expire stale measurements on failure. */
    }
  }, 2200)
  powerMonitor.on('resume', () => sync(true))
  app.on('activate', openHub)
  app.on('second-instance', openHub)
  app.on('before-quit', () => {
    quitting = true
  })
  app.on('will-quit', () => {
    clearInterval(poll)
    clearInterval(beat)
    globalShortcut.unregisterAll()
    try {
      ws.disconnect()
      ws.close()
    } catch {}
    tray?.destroy()
    if (
      !testing &&
      windows &&
      (manualInstall || prefs.mode === 'automatic') &&
      updater.status.state === 'ready'
    ) {
      try {
        updater.install()
      } catch {
        /* Retain the current install on failure. */
      }
    }
  })
  if (!testing && windows) {
    const check = () => {
      if (prefs.mode !== 'manual') void updater.check()
    }
    check()
    setInterval(check, 86400000)
  }
  if (testing) void testRun()
}
// Runs only with a temporary test profile. No tray, visible windows or real displays.
async function testRun() {
  const deadline = Date.now() + 45000
  const pause = () => new Promise((done) => setTimeout(done, 180))
  try {
    while (Date.now() < deadline) {
      await pause()
      if (!hub || hub.webContents.isLoading()) continue
      const ready = await hub.webContents.executeJavaScript("!!document.querySelector('main')")
      if (!ready) continue
      if (!existsSync(join(root, 'ready'))) writeFileSync(join(root, 'ready'), 'ok')
      if (!existsSync(join(root, 'capture'))) continue
      const check = [hub, ...cards.values()]
      if (check.some((w) => w.webContents.isLoading())) continue
      const initial = ws.read()
      const switchTo = async (language: string) => {
        const label = language === 'en' ? 'Desktop widgets' : '桌面组件'
        await hub!.webContents.executeJavaScript(`(() => {
          const picker=document.querySelector('select');
          picker.value=${JSON.stringify(language)};
          picker.dispatchEvent(new Event('change',{bubbles:true}));
        })()`)
        for (let attempt = 0; attempt < 15; attempt++) {
          await pause()
          if (
            (await hub!.webContents.executeJavaScript('document.querySelector("h1").textContent')) === label
          )
            return
        }
        throw Error('Language change was not applied')
      }
      await switchTo('zh-CN')
      const integrations = async (access: 'layout' | 'workspace', label: string) => {
        const page = hub!.webContents
        await page.executeJavaScript("document.querySelector('[data-page=agents]').click()")
        await pause()
        if (access === 'workspace') {
          await page.executeJavaScript("document.querySelector('[data-access=workspace]').click()")
          await pause()
        }
        const ok = await page.executeJavaScript(`(() => {
          const section = document.querySelector('.integrations')
          return section.querySelectorAll('.client').length === 5 &&
            section.querySelector('[aria-pressed=true]').dataset.access === '${access}' &&
            section.innerText.includes('${label}') && section.scrollWidth <= section.clientWidth
        })()`)
        if (!ok) throw Error('Invalid AI integrations view')
        await page.executeJavaScript(
          'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))',
        )
        await pause()
        writeFileSync(join(root, 'agents-' + access + '.png'), (await page.capturePage()).toPNG())
        await page.executeJavaScript("document.querySelector('[data-page=cards]').click()")
        await pause()
      }
      await integrations('layout', '仅读取布局')
      await switchTo('en')
      await integrations('workspace', 'Read & write')
      if (JSON.stringify(ws.read().tasks) !== JSON.stringify(initial.tasks))
        throw Error('Switching languages changed tasks')
      for (let i = 0; i < check.length; i++) {
        const page = check[i].webContents
        if (!(await page.executeJavaScript('document.body.innerText.trim().length > 0')))
          throw Error('Empty window')
        const image = (await page.capturePage()).toPNG()
        writeFileSync(join(root, 'window-' + i + '.png'), image)
      }
      const today = cards.get('today')
      if (!today) throw Error('Missing Today card')
      await today.webContents.executeJavaScript("document.querySelector('.feature .tick').click()")
      await pause()
      if (!ws.read().today.every((t) => t.done)) throw Error('Completing a task on Today failed')
      await pause()
      if (!(await cards.get('b')!.webContents.executeJavaScript("!!document.querySelector('.task.done')")))
        throw Error('The project did not reflect the change')
      app.quit()
      return
    }
    throw Error('UI smoke test timed out')
  } catch (e) {
    console.error(e)
    app.exit(1)
  }
}
async function boot() {
  if (startUI && !app.requestSingleInstanceLock()) {
    app.quit()
    return
  }
  await app.whenReady()
  ws = new Workspace(root, getScreens)
  if (preparing >= 0) {
    const requested = z
      .string()
      .regex(/^\d+\.\d+\.\d+$/)
      .parse(args[preparing + 1])
    if (newer(version, requested)) throw Error('Downgrade refused')
    ws.backup()
    ws.close()
    app.exit(0)
    return
  }
  desktop()
}
boot().catch((error) => {
  console.error(error)
  if (startUI && !testing) dialog.showErrorBox('MoriTiles', String(error))
  app.exit(1)
})
