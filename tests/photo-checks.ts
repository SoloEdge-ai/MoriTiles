import type { TestPage, CardProbe } from './card-probe'
import { nativeImage, type BrowserWindow } from 'electron'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { root, testing } from '../src/storage'
import type { Workspace } from '../src/workspace'

async function waitFor(test: () => Promise<boolean> | boolean, failure: string) {
  if (!testing) throw Error('Expected a disposable workspace')
  for (let i = 0; i < 80; i++) {
    if (await test()) return
    await delay(70)
  }
  throw Error(failure)
}

const selector = (name: string) => 'document.querySelector(' + JSON.stringify(name) + ')'
async function activate(win: TestPage, name: string) {
  const element = selector(name)
  await waitFor(
    () => win.webContents.executeJavaScript(element + '?.disabled === false'),
    'Unavailable photo action ' + name,
  )
  await win.webContents.executeJavaScript(element + '.click()')
}

async function checkControls(win: TestPage, names = ['manage', 'prev', 'toggle', 'next']) {
  await waitFor(
    () =>
      win.webContents.executeJavaScript(`(() => {
    const controls = ${JSON.stringify(names)}.map(name=>document.querySelector('[data-photo-'+name+']'))
    return controls.every(control=>{
      if(!control)return false
      const box = control.getBoundingClientRect()
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
      return box.width>0 && box.height>0 && box.left>=0 && box.top>=0 &&
        box.bottom<=innerHeight && box.right<=innerWidth && control.contains(hit)
    })
  })()`),
    'Clipped compact photo controls',
  )
}

async function openEditor(win: TestPage) {
  await activate(win, '[data-photo-manage]')
  await waitFor(() => win.getChildWindows().length === 1, 'Missing photo editor')
  const editor = win.getChildWindows()[0]
  await waitFor(
    () =>
      !editor.webContents.isLoading() &&
      editor.webContents.executeJavaScript(`!!${selector('[data-photo-editor]')}`),
    'Photo editor did not load',
  )
  return editor
}

async function closeEditor(win: TestPage, editor: BrowserWindow) {
  await activate(editor, '.close-control')
  await waitFor(() => win.getChildWindows().length === 0, 'Photo editor did not close')
}

const read = "window.parent.mori.photos({cardId:'gallery',action:'read'}).then(r=>r.album)"
const stage = selector('[data-photo-stage]')
const adjustment = selector('[data-photo-adjust]')
const activeFrame = read + '.then(a=>a.items.find(item=>item.id===a.current)?.framing)'
async function setPlayback(win: TestPage, patch: Record<string, unknown>) {
  const failed = await win.webContents.executeJavaScript(`${read}.then(a=>window.parent.mori.photos({
    cardId:'gallery',action:'update',revision:a.revision,patch:${JSON.stringify(patch)}
  })).then(r=>r.error)`)
  if (failed) throw Error('Failed to set test playback')
}

async function checkFraming(win: TestPage) {
  const run = (script: string) => win.webContents.executeJavaScript(script)
  const initial = win.getBounds()
  await waitFor(() => run(`!!${adjustment}`), 'Missing framing control in fill mode')
  const point = await run(`(()=>{
    const control=${adjustment}
    const box=control.getBoundingClientRect()
    const x=box.left+28, y=box.top+7
    return document.elementFromPoint(x,y)===control && {x,y}
  })()`)
  if (!point) throw Error('Covered framing control')
  const fire = (name: string, dy = 0) =>
    run(`${adjustment}.dispatchEvent(new PointerEvent('${name}',{
    bubbles:true,pointerId:1,pointerType:'mouse',button:0,buttons:1,clientX:${point.x},clientY:${point.y + dy}
  }))`)
  await fire('pointerdown')
  await fire('pointermove', 27)
  await fire('pointerup', 27)
  if (await run(activeFrame)) throw Error('Short drag changed framing')
  await fire('pointerdown')
  await waitFor(() => run(`${adjustment}?.classList.contains('panning')`), 'Long press failed')
  await fire('pointermove', 400)
  await fire('pointerup', 400)
  await waitFor(() => run(activeFrame + '.then(f=>f?.y<0.5 && f.zoom===1)'), 'Drag did not save framing')
  await waitFor(
    () => run(`${stage}.getBoundingClientRect().top===${stage}.parentElement.getBoundingClientRect().top`),
    'Pan exposed an edge',
  )
  await run(
    `${adjustment}.dispatchEvent(new WheelEvent('wheel',{bubbles:true,deltaY:-120,clientX:${point.x},clientY:${point.y}}))`,
  )
  await waitFor(() => run(activeFrame + '.then(f=>f?.zoom>1)'), 'Wheel did not save zoom')
  const saved = await run(activeFrame)
  const before = await slide(win)
  await activate(win, '[data-photo-next]')
  const other = await slide(win, before)
  if (await run(activeFrame)) throw Error('Framing leaked into the next slide')
  await activate(win, '[data-photo-prev]')
  if (
    (await slide(win, other)) !== before ||
    JSON.stringify(await run(activeFrame)) !== JSON.stringify(saved)
  )
    throw Error('Framing was not restored')
  await waitFor(
    () => run(`${stage}.offsetWidth>${stage}.parentElement.clientWidth`),
    'Restored zoom was not applied',
  )
  await fire('pointerdown')
  await waitFor(
    () => run(`${adjustment}?.classList.contains('panning')`),
    'Long press not available after navigation',
  )
  await fire('pointermove', -30)
  await fire('pointercancel')
  if (JSON.stringify(await run(activeFrame)) !== JSON.stringify(saved))
    throw Error('Canceled edit changed the album')
  await run(`${adjustment}.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`)
  await waitFor(() => run(activeFrame + '.then(f=>!f)'), 'Reset did not clear framing')
  await setPlayback(win, { paused: false, interval: 1 })
  await waitFor(
    () => run(`${selector('[data-photo-toggle]')}.getAttribute('aria-pressed')==='false'`),
    'Slideshow did not resume',
  )
  await fire('pointerdown')
  await delay(1200)
  if ((await run(`${stage}?.dataset.photoStage`)) !== before) throw Error('Slideshow advanced during a hold')
  await fire('pointerup')
  await slide(win, before)
  await setPlayback(win, { current: before, paused: true, interval: 30 })
  await waitFor(
    () =>
      run(
        `${stage}?.dataset.photoStage==='${before}' && ${selector('[data-photo-toggle]')}.getAttribute('aria-pressed')==='true'`,
      ),
    'Could not restore paused slide',
  )
  if (JSON.stringify(initial) !== JSON.stringify(win.getBounds()))
    throw Error('Photo drag moved or resized its window')
}
async function slide(win: TestPage, previous?: string): Promise<string> {
  let current = ''
  await waitFor(async () => {
    if (win.webContents.isLoading()) return false
    current = await win.webContents.executeJavaScript(
      `(() => { const image = ${stage}; return image?.complete && image.naturalWidth ? image.dataset.photoStage : '' })()`,
    )
    return !!current && current !== previous
  }, 'Expected a decoded photo and a new slide')
  return current
}

async function checkSettings(win: TestPage) {
  await waitFor(
    () =>
      win.webContents.executeJavaScript(`${read}.then(a=>a.paused && a.items.length===2 && a.interval===1 &&
        a.current===${stage}?.dataset.photoStage && a.fit==='contain' && a.shuffle)`),
    'Photo wall settings were not saved',
  )
}

export async function checkPhotoRestore(win: TestPage) {
  await slide(win)
  await checkControls(win)
  await checkSettings(win)
  await waitFor(
    () =>
      win.webContents.executeJavaScript(
        `document.documentElement.lang==='en' && ${selector('[data-photo-toggle]')}?.getAttribute('aria-pressed')==='true'`,
      ),
    'Paused photo wall did not return in English',
  )
}

export async function checkPhotoHandoff(win: CardProbe, ws: Workspace, sync: (force: boolean) => void) {
  const origin = win.owner
  const before = win.getBounds()
  const start = await slide(win)
  await setPlayback(win, { paused: false })
  const playing = await slide(win, start)
  const fire = (phase: string, x: number, y: number) =>
    win.webContents.executeJavaScript(
      `document.querySelector('.photo-drag').dispatchEvent(new PointerEvent('pointer${phase}',{
      pointerId:4,isPrimary:true,bubbles:true,button:0,screenX:${x},screenY:${y}
    }))`,
    )
  await fire('down', before.x + 60, before.y + 20)
  await fire('up', before.x < 0 ? 460 : -560, 440)
  await waitFor(() => win.owner !== origin, 'Gallery did not move')
  if ((await slide(win)) !== playing) throw Error('Handoff restarted the slideshow')
  await setPlayback(win, { paused: true, current: start })
  await checkSettings(win)
  const { version, undoId } = ws.read()
  ws.undo({ expectedVersion: version, undoId })
  sync(true)
  if (win.owner !== origin) throw Error('Undo did not return the gallery')
  await checkPhotoRestore(win)
}

export async function checkPhotos(win: TestPage, unrelated: CardProbe, ws: Workspace) {
  if (!testing) throw Error('Expected a disposable workspace')
  const revision = ws.read().version
  // Tiny solid colors belong to the disposable test profile. No file picker or user media.
  const files = [0, 1, 2].map((channel) => {
    const pixel = Buffer.from([0, 0, 0, 255])
    pixel[channel] = 255
    const path = join(root, `sample-slide-${channel}.png`)
    writeFileSync(path, nativeImage.createFromBitmap(pixel, { width: 1, height: 1 }).toPNG())
    return path
  })
  writeFileSync(join(root, 'photo-fixtures.json'), JSON.stringify(files))
  const page = win.webContents
  await waitFor(
    () =>
      page.executeJavaScript(
        `document.documentElement.lang==='zh-CN' && !!${selector('[data-photo-empty]')}`,
      ),
    'Missing empty photo wall',
  )
  await checkControls(win, ['manage', 'add', 'folder'])
  await activate(win, '[data-photo-add]')
  const first = await slide(win)
  await checkControls(win)
  const allowed = await unrelated.webContents.executeJavaScript(`(async()=>{
    const album=await ${read}.catch(()=>null)
    const pixels=await window.parent.mori.photoImage('gallery',${JSON.stringify(first)},false).catch(()=>null)
    return !!album?.items?.length || !!pixels
  })()`)
  if (allowed) throw Error('Unrelated renderer obtained photo data')
  await activate(win, '[data-photo-toggle]')
  await waitFor(
    () => page.executeJavaScript(`${read}.then(a=>a.paused && a.items.length===3)`),
    'Pause failed',
  )
  await checkFraming(win)
  await activate(win, '[data-photo-next]')
  const second = await slide(win, first)
  await activate(win, '[data-photo-prev]')
  if ((await slide(win, second)) !== first) throw Error('Previous photo did not return to the start')
  const editor = await openEditor(win)
  const panel = editor.webContents
  await waitFor(
    () => panel.executeJavaScript("document.querySelectorAll('[data-photo-select]').length===3"),
    'Missing photo thumbnails',
  )
  await activate(editor, '[data-photo-right]')
  await waitFor(
    () =>
      panel.executeJavaScript(
        `document.querySelectorAll('[data-photo-select]')[1]?.dataset.photoSelect===${JSON.stringify(first)}`,
      ),
    'Photo order did not change',
  )
  await panel.executeJavaScript(`(() => {
    const input=${selector('[data-photo-interval]')}
    input.value='1'
    input.dispatchEvent(new Event('input',{bubbles:true}))
    input.form.requestSubmit()
  })()`)
  await waitFor(() => page.executeJavaScript(`${read}.then(a=>a.interval===1)`), 'Interval did not change')
  await panel.executeJavaScript(`(() => {
    const fit=${selector('[data-photo-fit]')}
    fit.value='contain'
    fit.dispatchEvent(new Event('change',{bubbles:true}))
  })()`)
  await waitFor(
    () => page.executeJavaScript(`${stage}?.style.objectFit==='contain' && !${adjustment}`),
    'Photo fit did not update on the card',
  )
  await activate(editor, '[data-photo-shuffle]')
  await waitFor(() => page.executeJavaScript(`${read}.then(a=>a.shuffle)`), 'Shuffle did not change')
  await activate(editor, '[data-photo-remove]')
  await checkSettings(win)
  await closeEditor(win, editor)
  await activate(win, '[data-photo-toggle]')
  await waitFor(() => page.executeJavaScript(`${read}.then(a=>!a.paused)`), 'Resume failed')
  const resumed = await slide(win)
  await slide(win, resumed)
  await activate(win, '[data-photo-toggle]')
  await checkSettings(win)
  if (!files.every((file) => existsSync(file)) || ws.read().version !== revision)
    throw Error('Photo edits affected originals or workspace undo')
}

const folderName = 'synthetic-photo-folder-with-a-long-name-for-compact-windows'
const folder = join(root, folderName)
const original = join(root, 'manual-selection.json')
const selection = `${read}.then(a=>JSON.stringify([a.items,a.current]))`

async function folderCount(win: TestPage, count: number) {
  await waitFor(
    () =>
      win.webContents.executeJavaScript(
        `${read}.then(a=>a.folder?.name===${JSON.stringify(folderName)} && !a.folder.unavailable && a.items.length===${count})`,
      ),
    'Expected ' + count + ' photos in the linked folder',
  )
}

export async function checkFolder(win: TestPage, ws: Workspace) {
  if (!testing) throw Error('Expected a disposable workspace')
  const revision = ws.read().version
  const page = win.webContents
  writeFileSync(original, await page.executeJavaScript(selection))
  mkdirSync(folder)
  writeFileSync(join(root, 'photo-folder-fixture.json'), JSON.stringify(folder))
  const editor = await openEditor(win)
  await activate(editor, '[data-photo-folder]')
  await folderCount(win, 0)
  await waitFor(
    () => page.executeJavaScript(`!!${selector('[data-photo-empty]')} && !${stage}`),
    'Linking an empty folder left the last manual slide visible',
  )
  await waitFor(
    () =>
      editor.webContents.executeJavaScript(`
      ${selector('[data-photo-folder-name]')}?.textContent.includes(${JSON.stringify(folderName)}) &&
      !${selector('[data-photo-add]')} && document.documentElement.scrollWidth<=innerWidth`),
    'Folder name or editor controls did not fit',
  )
  const first = join(folder, 'linked-slide-1.png')
  const second = join(folder, 'linked-slide-2.png')
  copyFileSync(join(root, 'sample-slide-0.png'), first)
  await waitFor(
    () =>
      editor.webContents.executeJavaScript(
        `!!${selector('[data-photo-select]')} && !${selector('[data-photo-remove]')}`,
      ),
    'Folder editor did not refresh automatically',
  )
  await closeEditor(win, editor)
  await slide(win)
  writeFileSync(first, nativeImage.createFromBitmap(Buffer.alloc(12, 255), { width: 3, height: 1 }).toPNG())
  await waitFor(
    () => page.executeJavaScript(`${stage}?.naturalWidth===3`),
    'Replacing the current file left stale pixels on the card',
  )
  copyFileSync(join(root, 'sample-slide-1.png'), second)
  await folderCount(win, 2)
  await checkControls(win)
  if (await page.executeJavaScript(`${read}.then(a=>a.paused)`)) await activate(win, '[data-photo-toggle]')
  const current = await slide(win)
  await slide(win, current)
  await activate(win, '[data-photo-toggle]')
  await checkSettings(win)
  if (await page.executeJavaScript(`${stage}?.naturalWidth!==3`)) await activate(win, '[data-photo-next]')
  await waitFor(() => page.executeJavaScript(`${stage}?.naturalWidth===3`), 'Could not select replaced file')
  unlinkSync(first)
  await folderCount(win, 1)
  await waitFor(() => page.executeJavaScript(`${stage}?.naturalWidth===1`), 'Deleted slide remained visible')
  renameSync(folder, folder + '-offline')
  await waitFor(
    () => page.executeJavaScript(`!!${selector('[data-photo-unavailable]')} && !${stage}`),
    'Folder outage was not visible',
  )
  renameSync(folder + '-offline', folder)
  await folderCount(win, 1)
  await slide(win)
  await setPlayback(win, { fit: 'cover' })
  await waitFor(() => page.executeJavaScript(`!!${adjustment}`), 'Folder framing control missing')
  await page.executeJavaScript(
    `${adjustment}.dispatchEvent(new KeyboardEvent('keydown',{key:'+',bubbles:true}))`,
  )
  await waitFor(() => page.executeJavaScript(activeFrame + '.then(f=>f?.zoom>1)'), 'Keyboard zoom failed')
  const saved = await page.executeJavaScript(`${read}.then(a=>a.revision)`)
  renameSync(second, join(folder, 'linked-slide-renamed.png'))
  await waitFor(
    () => page.executeJavaScript(`${read}.then(a=>a.revision>${saved} && a.items[0]?.framing?.zoom>1)`),
    'Live rename lost the framing',
  )
  await setPlayback(win, { fit: 'contain' })
  if (ws.read().version !== revision) throw Error('Folder sync changed the workspace revision')
}

export async function checkFolderRestart(win: TestPage) {
  if (!testing) throw Error('Expected a disposable workspace')
  await slide(win)
  await folderCount(win, 2)
  await checkPhotoRestore(win)
  if (!(await win.webContents.executeJavaScript(activeFrame + '.then(f=>f?.zoom>1)')))
    throw Error('Restart lost renamed framing')
  const extra = join(folder, 'linked-slide-offline.png')
  unlinkSync(extra)
  await folderCount(win, 1)
  const editor = await openEditor(win)
  await activate(editor, '[data-photo-detach]')
  await waitFor(
    () => win.webContents.executeJavaScript(`${read}.then(a=>!a.folder)`),
    'Could not disconnect the folder',
  )
  await closeEditor(win, editor)
  await checkPhotoRestore(win)
  if (
    (await win.webContents.executeJavaScript(selection)) !== readFileSync(original, 'utf8') ||
    !existsSync(join(folder, 'linked-slide-renamed.png'))
  )
    throw Error('Disconnecting changed the manual selection or original files')
}
