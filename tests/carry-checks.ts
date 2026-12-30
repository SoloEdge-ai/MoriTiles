import type { BrowserWindow } from 'electron'
import { testing } from '../src/storage'
import type { Workspace } from '../src/workspace'
import type { Lang } from '../src/model'
import { dayNumber, dayText } from '../src/day/dates'
import { activate, expect, visible } from './layout-checks'

export async function checkCarry(
  hub: BrowserWindow,
  win: BrowserWindow,
  ws: Workspace,
  sync: (force: boolean) => void,
  lang: Lang,
) {
  if (!testing) throw Error('Expected a disposable workspace')
  const initial = ws.read()
  const today = dayNumber(initial.date)
  const original = win.getBounds()
  const label = lang === 'en' ? 'Earlier plans' : '之前未完成'
  const yesterday = lang === 'en' ? 'Yesterday' : '昨天'
  const a = initial.tasks.find((t) => t.projectId === 'a' && t.id === 'later')!
  const b = initial.tasks.find((t) => t.projectId === 'b' && t.id === 'later')!
  const update = (projectId: string, planned: string | null, text: string) =>
    ws.task({ projectId, id: 'later', text, planned, expectedVersion: ws.read().version })
  update('a', dayText(today - 1), 'A long errand '.repeat(15))
  update('b', dayText(today - 12), 'Older item')
  sync(true)
  const row = '[data-carry-row]'
  const ready = async () => {
    await expect(
      win,
      `document.querySelectorAll('${row}').length===1 && document.querySelector('${row}').innerText.includes('${yesterday}')`,
      'Missing recent carry-over',
    )
    await expect(
      win,
      `document.querySelector('.carry-heading').textContent.includes('${label}') &&
      document.querySelector('.carry-heading span').textContent==='2' &&
      document.querySelector('header.drag small').textContent.trim()==='1 / 2'`,
      'Carry-over changed progress',
    )
  }
  await ready()
  await activate(hub, '[data-page=today]')
  await expect(
    hub,
    "document.querySelectorAll('[data-carry-row]').length===1 && !document.querySelector('.day-options .day-choice')",
    'Carry-over duplicated in suggestions',
  )
  await activate(hub, '.carry-rest')
  await expect(hub, "document.querySelectorAll('[data-carry-row]').length===2", 'Older task not reachable')
  await activate(hub, '[data-page=cards]')
  const revision = ws.read().version
  await activate(win, '.carry-heading')
  await expect(win, "!document.querySelector('[data-carry-row]')", 'Could not collapse carry-over')
  await activate(win, '.carry-heading')
  await ready()
  win.setBounds({ ...original, width: 260, height: 130 })
  await win.webContents.executeJavaScript(
    "document.querySelector('[data-carry-options]').scrollIntoView({block:'center'})",
  )
  await visible(win, '[data-carry-options]', 1)
  const menu = async () => {
    await activate(win, '[data-carry-options]')
    await visible(win, '.carry-menu button', 5)
    await expect(
      win,
      "!document.querySelector('.option-actions') || document.querySelector('.option-actions').scrollHeight<=document.querySelector('.option-actions').clientHeight",
      'Carry-over actions require scrolling',
    )
  }
  await menu()
  await activate(win, '[data-carry-action=date]')
  await visible(win, '.carry-menu input,.carry-menu button', 3)
  await activate(win, '.carry-menu .close-control')
  win.setBounds(original)
  if (ws.read().version !== revision) throw Error('Viewing carry-over changed the workspace')
  if (lang === 'en') {
    for (const action of ['today', 'date', 'later', 'cancel', 'finish']) {
      await ready()
      if (action === 'finish') await activate(win, '[data-carry-row] .tick')
      else {
        await menu()
        await activate(win, '[data-carry-action=' + action + ']')
        if (action === 'date') await activate(win, '[data-carry-save]')
      }
      await expect(
        win,
        "document.querySelector('.carry-heading span')?.textContent==='1'",
        'Action failed ' + action,
      )
      const after = ws.read()
      const item = after.tasks.find((t) => t.projectId === 'a' && t.id === 'later')!
      if (
        (action === 'today' && item.planned !== initial.date) ||
        (action === 'date' && item.planned !== dayText(today + 1)) ||
        (action === 'later' && item.planned !== null) ||
        (action === 'cancel' && item.status !== 'canceled') ||
        (action === 'finish' && item.status !== 'done') ||
        after.carryOver[0].projectId !== 'b'
      )
        throw Error('Unexpected carry-over result ' + action)
      if (action === 'cancel') {
        await activate(hub, '[data-page=tasks]')
        await activate(hub, '.group-tasks details:has(.restore-task) summary')
        await activate(hub, '.restore-task')
        await ready()
        if (ws.read().carryOver[0].status !== a.status) throw Error('Restore lost the earlier status')
        await activate(hub, '[data-page=cards]')
        continue
      }
      ws.undo({ expectedVersion: after.version, undoId: after.undoId })
      sync(true)
    }
  }
  update('a', a.planned, a.text)
  update('b', b.planned, b.text)
  sync(true)
  await expect(win, "!document.querySelector('[data-carry]')", 'Empty carry-over should disappear')
}
