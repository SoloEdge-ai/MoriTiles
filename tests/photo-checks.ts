import { nativeImage, type BrowserWindow } from 'electron'
import { existsSync, writeFileSync } from 'node:fs'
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
async function activate(win: BrowserWindow, name: string) {
  const element = selector(name)
  await waitFor(
    () => win.webContents.executeJavaScript(element + '?.disabled === false'),
    'Unavailable photo action ' + name,
  )
  await win.webContents.executeJavaScript(element + '.click()')
}

async function checkControls(win: BrowserWindow) {
  await waitFor(
    () =>
      win.webContents.executeJavaScript(`(() => {
    const controls = ['manage','prev','toggle','next'].map(name=>document.querySelector('[data-photo-'+name+']'))
    return controls.every(control=>{
      if(!control)return false
      const box = control.getBoundingClientRect()
      return box.width>0 && box.height>0 && box.left>=0 && box.top>=0 &&
        box.bottom<=innerHeight && box.right<=innerWidth
    })
  })()`),
    'Clipped compact photo controls',
  )
}

const read = "window.mori.photos({cardId:'gallery',action:'read'}).then(r=>r.album)"
const stage = selector('[data-photo-stage]')
async function slide(win: BrowserWindow, previous?: string): Promise<string> {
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

async function checkSettings(win: BrowserWindow) {
  await waitFor(
    () =>
      win.webContents.executeJavaScript(`${read}.then(a=>a.paused && a.items.length===2 && a.interval===1 &&
        a.current===${stage}?.dataset.photoStage && a.fit==='contain' && a.shuffle)`),
    'Photo wall settings were not saved',
  )
}

export async function checkPhotoRestore(win: BrowserWindow) {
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

export async function checkPhotos(win: BrowserWindow, unrelated: BrowserWindow, ws: Workspace) {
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
  await activate(win, '[data-photo-add]')
  const first = await slide(win)
  await checkControls(win)
  const allowed = await unrelated.webContents.executeJavaScript(`(async()=>{
    const album=await ${read}.catch(()=>null)
    const pixels=await window.mori.photoImage('gallery',${JSON.stringify(first)},false).catch(()=>null)
    return !!album?.items?.length || !!pixels
  })()`)
  if (allowed) throw Error('Unrelated renderer obtained photo data')
  await activate(win, '[data-photo-toggle]')
  await waitFor(
    () => page.executeJavaScript(`${read}.then(a=>a.paused && a.items.length===3)`),
    'Pause failed',
  )
  await activate(win, '[data-photo-next]')
  const second = await slide(win, first)
  await activate(win, '[data-photo-prev]')
  if ((await slide(win, second)) !== first) throw Error('Previous photo did not return to the start')
  await activate(win, '[data-photo-manage]')
  await waitFor(() => win.getChildWindows().length === 1, 'Missing photo editor')
  const editor = win.getChildWindows()[0]
  const panel = editor.webContents
  await waitFor(
    () =>
      !panel.isLoading() &&
      panel.executeJavaScript(
        `!!${selector('[data-photo-editor]')} && document.querySelectorAll('[data-photo-select]').length===3`,
      ),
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
    () => page.executeJavaScript(`${stage}?.style.objectFit==='contain'`),
    'Photo fit did not update on the card',
  )
  await activate(editor, '[data-photo-shuffle]')
  await waitFor(() => page.executeJavaScript(`${read}.then(a=>a.shuffle)`), 'Shuffle did not change')
  await activate(editor, '[data-photo-remove]')
  await checkSettings(win)
  await activate(editor, '.close-control')
  await waitFor(() => win.getChildWindows().length === 0, 'Photo editor did not close')
  await activate(win, '[data-photo-toggle]')
  await waitFor(() => page.executeJavaScript(`${read}.then(a=>!a.paused)`), 'Resume failed')
  const resumed = await slide(win)
  await slide(win, resumed)
  await activate(win, '[data-photo-toggle]')
  await checkSettings(win)
  if (!files.every((file) => existsSync(file)) || ws.read().version !== revision)
    throw Error('Photo edits affected originals or workspace undo')
}
