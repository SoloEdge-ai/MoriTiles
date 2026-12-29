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
import { globalRect, moved } from './model'
import type { Snapshot, Settings, View, Rect } from './model'
import { Workspace } from './workspace'
import { monitors, synthetic } from './monitors'
import { Updater, newer } from './update'
import { root, testing } from './storage'
import { connect } from './connection'
import { WeatherApi, weatherRequest } from './weather'
import { WeatherService } from './weather-service'
import { edges, resized } from './resize'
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
const resizeMessage = z.object({
  phase: z.enum(['start', 'preview', 'commit', 'cancel']),
  edge: z.enum(edges),
  x: z.number().finite(),
  y: z.number().finite(),
})
let quitting = false,
  raised = false,
  applying = false
let last: Snapshot
let updater: Updater
let weather: WeatherService
let manualInstall = false
let toastShown = false
const settingsFile = join(root, 'preferences.json')
const settingsSchema = z
  .object({
    language: z.enum(['en', 'zh-CN']),
    mode: z.enum(['manual', 'notify', 'automatic']),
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
  win.webContents.on('before-input-event', (_, input) => {
    if (input.key === 'Escape' && raised) summon(false)
  })
  win.once('ready-to-show', () => {
    if (!testing && !win.isDestroyed()) id ? win.showInactive() : win.show()
  })
  if (id) {
    let moving: ReturnType<typeof setTimeout> | undefined
    let drag: (z.infer<typeof resizeMessage> & { version: number; topology: string }) | undefined
    win.webContents.ipc.on('resize-widget', (event, raw) => {
      if (quitting || event.senderFrame !== win.webContents.mainFrame || cards.get(id) !== win) return
      const message = resizeMessage.safeParse(raw)
      if (!message.success) return
      const point = message.data
      const card = last.widgets.find((w) => w.id === id)
      const start = card?.target
      const display = last.displays.find((d) => d.id === start?.displayId)
      if (!start || !display || card?.locked) {
        drag = undefined
        return
      }
      if (point.phase === 'start') {
        if (moving) clearTimeout(moving)
        drag = { ...point, version: last.version, topology: last.topology }
        return
      }
      if (!drag) return
      if (
        point.phase === 'cancel' ||
        drag.edge !== point.edge ||
        drag.version !== last.version ||
        drag.topology !== last.topology
      ) {
        drag = undefined
        sync(true)
        return
      }
      const placement = resized(start, display.workArea, drag.edge, point.x - drag.x, point.y - drag.y)
      if (point.phase === 'preview') {
        win.setBounds(globalRect(placement, display))
        return
      }
      const expectedVersion = drag.version
      drag = undefined
      try {
        if (JSON.stringify(start) !== JSON.stringify(placement)) ws.widget({ id, placement, expectedVersion })
      } catch {
        // A concurrent edit wins. Restore its current bounds below.
      }
      sync(true)
    })
    win.on('move', () => {
      if (applying || testing || quitting || drag) return
      if (moving) clearTimeout(moving)
      const version = last.version
      moving = setTimeout(() => {
        if (win.isDestroyed() || quitting) return
        const r = win.getBounds(),
          d = last.displays.find((x) => x.id === String(screen.getDisplayMatching(r).id))
        const card = last.widgets.find((c) => c.id === id)
        if (d && card?.target && !card.locked) {
          const p = moved(card.target, r, d)
          if (p !== card.target) {
            try {
              ws.widget({ id, placement: p, expectedVersion: version })
            } catch {
              /* Reapply current state after a concurrent edit. */
            }
          } else if (r.x === d.workArea.x + p.x && r.y === d.workArea.y + p.y) {
            return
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
  if (!last || s.version !== last.version) {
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
  ipcMain.handle(
    'read',
    (): View => ({
      snapshot: ws.read(),
      raised,
      shortcutActive,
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
      const projectWindow = cards.get('a')!
      const project = initial.widgets.find((c) => c.id === 'a')!
      const startHeight = project.home.height
      const resize = async (phase: 'start' | 'preview' | 'cancel' | 'commit') => {
        const message = { phase, edge: 's', x: 0, y: phase === 'start' ? 0 : 80 }
        await projectWindow.webContents.executeJavaScript(`window.mori.resize(${JSON.stringify(message)})`)
        await pause()
      }
      if (
        (await projectWindow.webContents.executeJavaScript(
          "document.querySelectorAll('.resize-edge').length",
        )) !== 8
      )
        throw Error('Missing resize handles')
      await resize('start')
      await resize('preview')
      if (projectWindow.getBounds().height !== startHeight + 80 || ws.read().version !== initial.version)
        throw Error('Resizing must preview without saving')
      await resize('cancel')
      if (projectWindow.getBounds().height !== startHeight) throw Error('Resize cancellation failed')
      await resize('start')
      await resize('commit')
      const changed = ws.read()
      if (
        changed.version !== initial.version + 1 ||
        changed.widgets.find((c) => c.id === 'a')?.home.height !== startHeight + 80
      )
        throw Error('Resize must commit once')
      ws.undo({ undoId: changed.undoId, expectedVersion: changed.version })
      sync(true)
      const switchTo = async (language: string) => {
        const label = language === 'en' ? 'Desktop widgets' : '桌面组件'
        await hub!.webContents.executeJavaScript("document.querySelector('[data-page=settings]').click()")
        await pause()
        await hub!.webContents.executeJavaScript(`(() => {
          const picker=document.querySelector('[data-language]');
          if (!document.querySelector('[data-shortcut]')) throw Error('Missing shortcut setting')
          picker.value=${JSON.stringify(language)};
          picker.dispatchEvent(new Event('change',{bubbles:true}));
        })()`)
        await pause()
        await hub!.webContents.executeJavaScript("document.querySelector('[data-page=cards]').click()")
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
      const weatherPage = cards.get('weather')!.webContents
      const clockPage = cards.get('clock')!.webContents
      if (
        !(await clockPage.executeJavaScript(
          "!!document.querySelector('.clockface .dial') && /[0-9]{2}:[0-9]{2}/.test(document.querySelector('.clockface strong').textContent)",
        ))
      )
        throw Error('Missing clock')
      await weatherPage.executeJavaScript("document.querySelector('.weather-empty button').click()")
      await pause()
      await weatherPage.executeJavaScript(`(() => {
        const input=document.querySelector('.city-picker input')
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'Test Harbor')
        input.dispatchEvent(new Event('input',{bubbles:true}))
      })()`)
      await pause()
      await weatherPage.executeJavaScript("document.querySelector('.city-picker form').requestSubmit()")
      for (let attempt = 0; attempt < 20; attempt++) {
        await pause()
        if (await weatherPage.executeJavaScript("!!document.querySelector('.place')")) break
      }
      await weatherPage.executeJavaScript("document.querySelector('.place').click()")
      for (let attempt = 0; attempt < 20; attempt++) {
        await pause()
        if (await weatherPage.executeJavaScript("document.body.innerText.includes('22°')")) break
      }
      if (
        !(await weatherPage.executeJavaScript(
          "document.body.innerText.includes('Test Harbor') && document.body.innerText.includes('22°')",
        )) ||
        !(await cards
          .get('blank')!
          .webContents.executeJavaScript("!!document.querySelector('.weather-empty')"))
      )
        throw Error('Weather search or independent selection failed')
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
