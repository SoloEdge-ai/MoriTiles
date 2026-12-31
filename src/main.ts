import { editorFor, openEditor } from './editor-window'
import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  powerMonitor,
  screen,
  shell,
  Tray,
} from 'electron'
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { z } from 'zod'
import { editorSchema, globalRect, referenceUrl } from './model'
import { PhotoController } from './photos/controller'
import { reminderAt } from './day/agenda'
import type { Snapshot, Settings, View, Rect } from './model'
import { Workspace } from './workspace'
import { monitors, synthetic } from './monitors'
import { Updater, newer } from './update'
import { root, testing } from './storage'
import { showManager, windowsStartup, type Startup } from './startup'
import { connect } from './connection'
import { WeatherApi, weatherRequest } from './weather'
import { WeatherService } from './weather-service'
import { bindGeometry } from './card-geometry'
import { DesktopLifetime, recordSession } from './desktop-lifetime'
import { bindShortcut, defaultShortcut, shortcutPattern } from './shortcuts'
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
let lifetime: DesktopLifetime
let publishedTopology: string | undefined
let raised = false,
  applying = false
let last: Snapshot
let updater: Updater
let weather: WeatherService
let photos: PhotoController
let manualInstall = false
let toastShown = false
const settingsFile = join(root, 'preferences.json')
const settingsSchema = z
  .object({
    language: z.enum(['en', 'zh-CN']),
    mode: z.enum(['manual', 'notify', 'automatic']),
    reminders: z.boolean().optional(),
    showManagerAtLogin: z.boolean().optional(),
    shortcut: z.string().regex(shortcutPattern),
  })
  .strict()
let prefs: Settings
const tr = (a: string, b: string) => (prefs.language === 'zh-CN' ? b : a)
function loadPrefs(): Settings {
  try {
    return settingsSchema.parse({
      shortcut: defaultShortcut,
      ...JSON.parse(readFileSync(settingsFile, 'utf8')),
    })
  } catch {
    return {
      language: app.getLocale().startsWith('zh') ? 'zh-CN' : 'en',
      mode: 'notify',
      shortcut: defaultShortcut,
    }
  }
}
function notify() {
  if (lifetime.quitting) return
  for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send('refresh')
}
function openHub() {
  if (lifetime.quitting) return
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
function openToday() {
  openHub()
  hub?.webContents.send('today')
}
function summon(on = !raised) {
  raised = on
  for (const win of cards.values()) {
    win.setAlwaysOnTop(raised)
    if (raised) win.moveTop()
  }
  if (!testing) {
    if (raised)
      globalShortcut.register('Escape', () => {
        BrowserWindow.getFocusedWindow()?.webContents.send('dismiss')
        summon(false)
      })
    else globalShortcut.unregister('Escape')
  }
  if (!cards.size) openHub()
  menu()
  notify()
}
let shortcutActive = false
function registerShortcut(key: string) {
  try {
    return testing || globalShortcut.register(key, () => summon())
  } catch {
    return false
  }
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
  if (!id && windows) win.on('focus', () => win.webContents.send('refresh'))
  win.webContents.on('before-input-event', (_, input) => {
    if (input.key === 'Escape' && raised) summon(false)
  })
  win.once('ready-to-show', () => {
    if (!testing && !win.isDestroyed()) id ? win.showInactive() : win.show()
  })
  if (id) {
    bindGeometry(win, id, {
      active: () => !lifetime.paused && !applying && cards.get(id) === win,
      snapshot: () => last,
      reconcile: () => sync(true),
      commit: (patch) => ws.widget(patch),
    })
    win.on('close', (e) => {
      if (!lifetime.quitting && cards.has(id)) {
        e.preventDefault()
        ws.widget({ id, visible: false })
        sync(true)
      }
    })
  } else {
    win.on('close', (e) => {
      if (!lifetime.quitting && tray && process.platform === 'win32') {
        e.preventDefault()
        win.hide()
        if (!toastShown && !cards.size) {
          tray.displayBalloon({
            title: 'MoriTiles',
            content: tr('Open from the notification area.', '可从系统托盘重新打开。'),
          })
          toastShown = true
        }
      } else if (!lifetime.quitting) {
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
  if (lifetime.quitting) return
  const s = ws.read()
  if (s.topology !== publishedTopology && ws.publishDisplays(s.displays)) publishedTopology = s.topology
  if (!force && last && s.version === last.version && s.date === last.date && s.topology === last.topology)
    return
  if (!last || s.version !== last.version) {
    photos.sync()
    try {
      weather.retain(new Set(s.widgets.filter((w) => w.kind === 'weather').map((w) => w.id)))
    } catch {
      // The desktop remains usable even if the weather cache is read-only.
    }
  }
  last = s
  applying = true
  try {
    for (const [id, win] of cards)
      if (!s.widgets.some((w) => w.id === id && w.target)) {
        cards.delete(id)
        weather.cancel(id)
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
  if (lifetime.paused) return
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
function startupControl(): Startup | undefined {
  if (!windows) return
  if (testing) {
    let enabled = true
    return {
      read: () => enabled,
      set(value) {
        enabled = value
      },
    }
  }
  if (app.isPackaged) return windowsStartup(app, process.execPath)
}
function desktop() {
  prefs = loadPrefs()
  const startup = startupControl()
  function loginState() {
    try {
      return startup?.read()
    } catch {
      return undefined
    }
  }
  updater = new Updater(root, version, prefs, notify)
  photos = new PhotoController(cards, ws, tr)
  weather = new WeatherService(
    root,
    new WeatherApi(
      testing
        ? async (url) => {
            const host = new URL(String(url)).host
            const fixtures = JSON.parse(readFileSync(join(root, 'weather-fixtures.json'), 'utf8'))
            return Response.json(fixtures[host])
          }
        : fetch,
    ),
  )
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
  }
  shortcutActive = registerShortcut(prefs.shortcut)
  ipcMain.handle('weather', async (event, raw: unknown) => {
    const entry = [...cards].find(([, win]) => win.webContents === event.sender)
    if (
      !entry ||
      event.senderFrame !== event.sender.mainFrame ||
      !last.widgets.some((w) => w.id === entry[0] && w.kind === 'weather')
    )
      throw Error('Weather card required')
    const [id, win] = entry
    const request = weatherRequest.parse(raw)
    if (request.action === 'credit' && !testing) await shell.openExternal('https://open-meteo.com/')
    return weather.run(id, request, prefs.language, async () => {
      if (testing) return false
      const choice = await dialog.showMessageBox(win, {
        type: 'question',
        message: tr('Estimate your city once?', '仅本次估算所在城市？'),
        detail: tr(
          'IPWHOIS (ipwho.is) will see your public IP address to estimate a city. A VPN or mobile network may give the wrong city. Choose a result to send approximate coordinates to Open-Meteo for weather updates. No background location checks.',
          'IPWHOIS（ipwho.is）将通过你的公网 IP 估算城市。VPN、移动网络可能导致偏差。选中结果后，会把近似坐标发送给 Open-Meteo 获取天气。不会在后台重复定位。',
        ),
        buttons: [tr('Cancel', '取消'), tr('Locate once', '仅定位一次')],
        defaultId: 0,
        cancelId: 0,
      })
      return choice.response === 1
    })
  })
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
  ipcMain.handle('read', (event): View => ({
    startAtLogin: event.sender === hub?.webContents ? loginState() : undefined,
    editor: editorFor(event.sender),
    photoEditing: photos.editing(event.sender),
    snapshot: ws.read(),
    raised,
    shortcutActive,
    settings: prefs,
    release: version,
    windows,
    backups: ws.history(),
    update: updater.status,
  }))
  ipcMain.handle('act', async (event, name: string, value: unknown) => {
    try {
      switch (name) {
        case 'photoEditor':
          photos.edit(event, value, hub)
          return
        case 'edit': {
          const owner = BrowserWindow.fromWebContents(event.sender)
          if (!owner || event.senderFrame !== event.sender.mainFrame || ![...cards.values()].includes(owner))
            throw Error('Card required')
          openEditor(owner, editorSchema.parse(value))
          return
        }
        case 'project':
          ws.createProject(value)
          break
        case 'widget':
          ws.widget(value)
          break
        case 'task':
          ws.task(value)
          break
        case 'reference': {
          const { url } = z.strictObject({ url: referenceUrl }).parse(value)
          if (!testing) await shell.openExternal(url)
          return
        }
        case 'today':
          openToday()
          return
        case 'session':
          ws.session(value)
          break
        case 'plan':
          ws.plan(value)
          break
        case 'undo':
          ws.undo(value)
          break
        case 'demo':
          ws.demo(prefs.language === 'zh-CN')
          break
        case 'startup': {
          if (!startup || event.sender !== hub?.webContents || event.senderFrame !== event.sender.mainFrame)
            throw Error('Manager required')
          const enabled = z.boolean().parse(value)
          try {
            startup.set(enabled)
          } catch {
            notify()
            return 'Unable to change login startup'
          }
          notify()
          return
        }
        case 'settings': {
          const patch = settingsSchema.partial().parse(value)
          const next = settingsSchema.parse({ ...prefs, ...patch })
          const save = () => {
            writeFileSync(settingsFile + '.tmp', JSON.stringify(next))
            renameSync(settingsFile + '.tmp', settingsFile)
          }
          if (patch.shortcut && (!shortcutActive || prefs.shortcut !== next.shortcut)) {
            bindShortcut(
              shortcutActive ? prefs.shortcut : undefined,
              next.shortcut,
              registerShortcut,
              (key) => {
                if (!testing) globalShortcut.unregister(key)
              },
              save,
            )
            shortcutActive = true
          } else save()
          Object.assign(prefs, next)
          menu()
          if (!testing && patch.mode === 'automatic' && windows) {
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
  const timers: NodeJS.Timeout[] = []
  lifetime = new DesktopLifetime(
    [
      () => timers.forEach(clearInterval),
      () => photos.close(),
      () => weather.close(),
      () => updater.close(),
      () => globalShortcut.unregisterAll(),
      () => ws.disconnect(),
      () => ws.close(),
      () => tray?.destroy(),
    ],
    () => {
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
    },
    (record) => recordSession(root, record),
  )
  // This also covers owned task and photo editors, including windows opened later.
  if (windows) app.on('browser-window-created', (_, win) => lifetime.watch(win))
  app.on('before-quit', () => lifetime.beforeQuit())
  app.on('will-quit', () => lifetime.finish('quit'))
  sync(true)
  if (showManager(args, prefs.showManagerAtLogin)) openHub()
  const poll = setInterval(() => {
    if (lifetime.paused) return
    try {
      sync()
    } catch {
      /* Retry after a transient database lock. */
    }
  }, 500)
  let alerted = ''
  const reminderTimer = setInterval(() => {
    if (testing || !prefs.reminders || lifetime.paused || !Notification.isSupported()) return
    const reminder = reminderAt(last, new Date())
    if (!reminder || alerted === reminder.key) return
    alerted = reminder.key
    const n = new Notification({
      title: 'MoriTiles',
      body: reminder.end
        ? tr('Time to wrap up this session', '本段时间已到')
        : tr('Your next work session is starting', '下一段工作时间到了'),
      silent: true,
      icon,
    })
    n.on('click', openToday)
    n.show()
  }, 10000)
  const beat = setInterval(() => {
    try {
      report()
    } catch {
      /* Expire stale measurements on failure. */
    }
  }, 2200)
  timers.push(poll, beat, reminderTimer)
  powerMonitor.on('resume', () => sync(true))
  app.on('activate', openHub)
  app.on('second-instance', (_event, commandLine) => {
    if (showManager(commandLine, prefs.showManagerAtLogin)) openHub()
  })
  if (windows && tray)
    app.on('window-all-closed', () => {
      // The tray owns the lifetime of a silent login with zero visible cards.
    })
  if (!testing && windows) {
    const check = () => {
      if (!lifetime.paused && prefs.mode !== 'manual') void updater.check()
    }
    check()
    timers.push(setInterval(check, 86400000))
  }
  if (testing) {
    const manager = hub
    void import('../tests/window-checks').then(({ testRun }) => testRun(manager, cards, ws, sync))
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
