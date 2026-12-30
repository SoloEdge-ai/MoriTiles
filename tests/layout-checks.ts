import type { BrowserWindow } from 'electron'
import { setTimeout as delay } from 'node:timers/promises'
import type { Workspace } from '../src/workspace'
import { testing } from '../src/storage'

export async function expect(win: BrowserWindow, expression: string, label: string) {
  if (!testing) throw Error('Expected a disposable workspace')
  for (let i = 0; i < 25; i++) {
    if (await win.webContents.executeJavaScript(expression)) return
    await delay(80)
  }
  throw Error(label)
}
export async function activate(win: BrowserWindow, selector: string) {
  if (!testing) throw Error('Expected a disposable workspace')
  await win.webContents.executeJavaScript('document.querySelector(' + JSON.stringify(selector) + ').click()')
  await delay(65)
}
export async function visible(win: BrowserWindow, selector: string, expected: number) {
  await expect(
    win,
    `(() => {
    const nodes=[...document.querySelectorAll(${JSON.stringify(selector)})]
    return nodes.length===${expected} && nodes.every(node=>{
      const r=node.getBoundingClientRect()
      const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)
      return r.width>0 && r.height>0 && r.top>=0 && r.bottom<=innerHeight && r.left>=0 &&
        r.right<=innerWidth && node.scrollWidth<=node.clientWidth+1 && node.contains(hit)
    })
  })()`,
    'Clipped or obscured controls: ' + selector,
  )
}
export async function checkMenu(win: BrowserWindow) {
  await activate(win, '.ellipsis')
  await visible(win, '.popover button', 5)
  await expect(
    win,
    "document.querySelector('.option-actions').scrollHeight <= document.querySelector('.option-actions').clientHeight",
    'Menu requires scrolling',
  )
  await activate(win, '.close-control')
  await expect(win, "!document.querySelector('.popover')", 'Menu did not close')
}
export async function checkCardControls(cards: Map<string, BrowserWindow>, ws: Workspace) {
  const revision = ws.read().version
  for (const win of cards.values()) await checkMenu(win)
  const clock = cards.get('clock')!
  const original = clock.getBounds()
  clock.setBounds({ ...original, width: 260, height: 130 })
  await delay(150)
  await checkMenu(clock)
  clock.setBounds(original)
  const owner = cards.get('a')!
  await activate(owner, '.task .edit')
  for (let i = 0; i < 20 && !owner.getChildWindows().length; i++) await delay(60)
  const editor = owner.getChildWindows()[0]
  if (!editor) throw Error('Missing task editor')
  await visible(editor, '.editor .close-control,.editor button[type=submit]', 2)
  await visible(
    editor,
    '.fields [name=text],.fields [name=project],.fields [name=stage],.fields [name=nextAction],.fields [name=owner]',
    5,
  )
  await editor.webContents.executeJavaScript(`(() => {
    const status = document.querySelector('.fields [name=stage]')
    status.value = 'waiting'
    status.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await expect(
    editor,
    "document.querySelector('.fields [name=waitingFor]').offsetWidth > 0 && !document.querySelector('.fields [name=followUp]').disabled",
    'Waiting controls unavailable',
  )
  await activate(editor, '.task-schedule summary')
  await activate(editor, '.task-progress summary')
  await editor.webContents.executeJavaScript("document.querySelector('.fields [name=url]').scrollIntoView()")
  await visible(editor, '.fields [name=url],.editor .close-control,.editor button[type=submit]', 3)
  await expect(
    editor,
    "document.querySelector('.fields').scrollWidth <= document.querySelector('.fields').clientWidth + 1",
    'Task fields overflow',
  )
  await activate(editor, '.close-control')
  if (ws.read().version !== revision)
    throw Error('Opening menus or dismissing an editor changed the workspace')
}
export async function checkProjectViews(hub: BrowserWindow) {
  await activate(hub, '[data-page=tasks]')
  await expect(hub, "document.querySelectorAll('.group-toggle').length===2", 'Missing project groups')
  await activate(hub, '.fold-all')
  await expect(hub, "!document.querySelector('.group-tasks')", 'Projects did not collapse')
  await activate(hub, '.fold-all')
  await activate(hub, '[data-view=board]')
  await expect(
    hub,
    "document.querySelectorAll('.lane').length===4 && document.querySelectorAll('.board-card').length===4",
    'Missing board cards',
  )
  await hub.webContents.executeJavaScript(`(() => {
    const status=document.querySelector('[data-stage=todo] select')
    status.value='doing'
    status.dispatchEvent(new Event('change',{bubbles:true}))
  })()`)
  await expect(
    hub,
    "document.querySelectorAll('[data-stage=doing] .board-card').length===1",
    'Board status did not persist',
  )
  await activate(hub, '[data-view=list]')
  await expect(
    hub,
    "document.querySelectorAll('.group-tasks .ongoing').length===1",
    'List did not reflect board change',
  )
  await activate(hub, 'main>header button:not(.primary)')
  await expect(hub, "!document.querySelector('.group-tasks .ongoing')", 'Undo did not restore the task')
  await activate(hub, '[data-view=gantt]')
  await expect(
    hub,
    "document.querySelectorAll('.gantt-group').length===2 && document.querySelectorAll('.gantt-row:not(.date-header)').length===4",
    'Missing timeline rows',
  )
  await visible(hub, '.switcher button', 3)
  await expect(hub, "document.querySelectorAll('.gantt-track .period').length===2", 'Missing date ranges')
  await activate(hub, '.gantt-group')
  await expect(
    hub,
    "document.querySelectorAll('.gantt-name .tick').length===2",
    'Gantt group did not collapse',
  )
  await activate(hub, '.gantt-group')
  await activate(hub, '[data-view=list]')
  await activate(hub, '.group-heading button:last-child')
  await visible(hub, '.editor .close-control,.editor button[type=submit]', 2)
  await expect(
    hub,
    "!document.querySelector('.fields [name=planned]').value",
    'Ordinary capture should start unplanned',
  )
  await activate(hub, '.task-schedule summary')
  await activate(hub, '.plan-today')
  await expect(
    hub,
    "!!document.querySelector('.fields [name=planned]').value && !document.querySelector('.fields [name=due]').value",
    'Planning today changed a deadline',
  )
  await activate(hub, '.editor .close-control')
  await activate(hub, '[data-page=cards]')
}
