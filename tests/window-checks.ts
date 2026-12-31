import type { DisplayHosts } from '../src/display-hosts'
import { probes } from './card-probe'
import { checkHandoff } from './drag-checks'
import { checkCardControls, checkMenu, checkProjectViews } from './layout-checks'
import { checkDay } from './day-checks'
import { checkCarry } from './carry-checks'
import {
  checkFolder,
  checkFolderRestart,
  checkPhotos,
  checkPhotoRestore,
  checkPhotoHandoff,
} from './photo-checks'
import { app, type BrowserWindow } from 'electron'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { root, testing } from '../src/storage'
import type { Workspace } from '../src/workspace'
// Runs only with a temporary test profile. No tray, visible windows or real displays.
export async function testRun(
  hub: BrowserWindow | undefined,
  hosts: DisplayHosts,
  ws: Workspace,
  sync: (force: boolean) => void,
) {
  const deadline = Date.now() + 45000
  const pause = () => new Promise((done) => setTimeout(done, 180))
  try {
    if (testing && !hub && process.argv.includes('--measure-desktop')) {
      const { measure } = await import('./measure-desktop')
      await measure(hosts, ws, sync)
      app.quit()
      return
    }
    if (process.argv.includes('--login')) {
      const cards = probes(hosts)
      const visible = ws.read().widgets.filter((w) => w.target)
      if (hub || !visible.length || visible.some((w) => !cards.has(w.id)))
        throw Error('Silent login failed to restore cards')
      await checkFolderRestart(cards.get('gallery')!)
      if (process.platform === 'win32') {
        if (!testing) throw Error('Expected a disposable workspace')
        // Deliver Electron events inside the fixture only. Never request an OS shutdown.
        for (const win of hosts.windows) {
          if (!win.isWindowMessageHooked(0x16)) throw Error('Missing session cancellation hook')
          win.emit('query-session-end', {
            preventDefault: () => {
              throw Error('Unexpected veto')
            },
          })
        }
        if (!ws.db.isOpen) throw Error('A query prematurely closed the workspace')
        for (const win of hosts.windows) win.emit('session-end')
        if (ws.db.isOpen) throw Error('Session cleanup missed the workspace')
        const log = JSON.parse(readFileSync(join(root, 'last-session.json'), 'utf8'))
        if (log.outcome !== 'confirmed' || log.queries !== hosts.windows.length || log.failures)
          throw Error('Session cleanup failed')
      }
      writeFileSync(join(root, 'login-checked'), 'ok')
      app.quit()
      return
    }
    if (!hub) throw Error('Manual launch did not open the manager')
    while (Date.now() < deadline) {
      await pause()
      if (!hub || hub.webContents.isLoading()) continue
      const ready = await hub.webContents.executeJavaScript("!!document.querySelector('main')")
      if (!ready) continue
      if (!existsSync(join(root, 'ready'))) writeFileSync(join(root, 'ready'), 'ok')
      if (!existsSync(join(root, 'run-checks'))) continue
      const cards = probes(hosts)
      const check = [hub, ...cards.values()]
      if (process.platform === 'win32' && !hub.isWindowMessageHooked(0x16))
        throw Error('Manager missing session cancellation hook')
      if (check.some((w) => w.webContents.isLoading())) continue
      await checkHandoff(hosts, ws, sync)
      const initial = ws.read()
      const projectWindow = cards.get('a')!
      const project = initial.widgets.find((c) => c.id === 'a')!
      const startHeight = project.home.height
      const resize = async (phase: 'start' | 'preview' | 'cancel' | 'commit') => {
        await projectWindow.gesture(phase, 's', 0, phase === 'start' ? 0 : 80)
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
        if (process.platform === 'win32') {
          const manager = hub!.webContents
          const checkStartup = async (enabled: boolean, show: boolean) => {
            for (let i = 0; i < 12; i++) {
              const correct = await manager.executeJavaScript(`(() => {
                const startup=document.querySelector('input[name=startAtLogin]')
                const manager=document.querySelector('input[name=showManagerAtLogin]')
                return startup?.checked===${enabled} && !startup.disabled && manager?.checked===${show} && manager.disabled===${!enabled}
              })()`)
              if (correct) return
              await pause()
            }
            throw Error('Incorrect startup controls')
          }
          await checkStartup(true, false)
          for (const [name, enabled, show] of [
            ['showManagerAtLogin', true, true],
            ['startAtLogin', false, true],
            ['startAtLogin', true, true],
            ['showManagerAtLogin', true, false],
          ] as const) {
            await manager.executeJavaScript(`document.querySelector("input[name=${name}]").click()`)
            await checkStartup(enabled, show)
          }
        }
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
      await checkCardControls(cards, ws)
      await checkPhotos(cards.get('gallery')!, cards.get('clock')!, ws)
      await checkProjectViews(hub)
      await checkDay(hub)
      await checkCarry(hub, cards.get('today')!, ws, sync, 'zh-CN')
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
        await page.executeJavaScript("document.querySelector('[data-page=cards]').click()")
        await pause()
      }
      await integrations('layout', '仅读取布局')
      await switchTo('en')
      await checkCarry(hub, cards.get('today')!, ws, sync, 'en')
      await checkPhotoRestore(cards.get('gallery')!)
      await checkPhotoHandoff(cards.get('gallery')!, ws, sync)
      await checkFolder(cards.get('gallery')!, ws)
      const originalSize = hub.getContentSize()
      hub.setContentSize(700, 510)
      await pause()
      await checkProjectViews(hub)
      hub.setContentSize(originalSize[0], originalSize[1])
      await checkMenu(cards.get('clock')!)
      await integrations('workspace', 'Read & write')
      if (JSON.stringify(ws.read().tasks) !== JSON.stringify(initial.tasks))
        throw Error('Switching languages changed tasks')
      for (let i = 0; i < check.length; i++) {
        const page = check[i].webContents
        if (!(await page.executeJavaScript('document.body.innerText.trim().length > 0')))
          throw Error('Empty window')
        if (!(await page.executeJavaScript('document.documentElement.scrollWidth <= window.innerWidth')))
          throw Error('Unexpected horizontal overflow')
      }
      const today = cards.get('today')
      if (!today) throw Error('Missing Today card')
      await today.webContents.executeJavaScript("document.querySelector('.feature .tick').click()")
      await pause()
      if (!ws.read().today.every((t) => t.status === 'done')) throw Error('Completing a task on Today failed')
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
