import {
  BrowserWindow,
  dialog,
  ipcMain,
  nativeImage,
  type IpcMainInvokeEvent,
  type WebContents,
} from 'electron'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { editorFor, openEditor } from '../editor-window'
import { id } from '../model'
import { root, testing } from '../storage'
import type { Workspace } from '../workspace'
import { PhotoLibrary, formats } from './library'
import { photoRequest, imageRequest, emptyAlbum, type PhotoResult } from './model'

type Translate = (en: string, zh: string) => string
type Bindings = ReturnType<Workspace['photoBindings']>

async function choose(win: BrowserWindow, tr: Translate): Promise<string[]> {
  if (testing) {
    const fixtures = JSON.parse(readFileSync(join(root, 'photo-fixtures.json'), 'utf8'))
    return z.array(z.string().refine((file) => dirname(file) === root)).parse(fixtures)
  }
  const result = await dialog.showOpenDialog(win, {
    title: tr('Add photos', '添加图片'),
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: tr('Images', '图片'), extensions: formats }],
  })
  return result.canceled ? [] : result.filePaths
}

export class PhotoController {
  private readonly library = new PhotoLibrary(root, async (file) => {
    const thumbnail = await nativeImage.createThumbnailFromPath(file, { width: 160, height: 160 })
    return thumbnail.isEmpty() ? null : thumbnail.toDataURL()
  })
  private readonly editors = new Map<string, BrowserWindow>()
  private keys = new Map<string, string>()
  private readonly readers: Array<() => void> = []
  private reading = 0

  constructor(
    private readonly cards: Map<string, BrowserWindow>,
    private readonly workspace: Workspace,
    private readonly tr: Translate,
  ) {
    ipcMain.handle('photos', (event, raw) => this.request(event, raw))
    ipcMain.handle('photo-image', (event, raw) => this.image(event, raw))
  }

  sync() {
    const { current, retained }: Bindings = this.workspace.photoBindings()
    // A recreated card may reuse the ID. It must never reuse the old renderer or album.
    for (const [cardId, key] of this.keys) {
      if (current.get(cardId) === key) continue
      this.editors.get(cardId)?.destroy()
      const win = this.cards.get(cardId)
      this.cards.delete(cardId)
      win?.destroy()
    }
    this.keys = current
    try {
      this.library.retain(retained)
    } catch {
      // Retry cleanup on the next workspace change.
    }
  }

  editing(sender: WebContents) {
    for (const cardId of this.editors.keys()) if (this.cards.get(cardId)?.webContents === sender) return true
    return false
  }

  edit(event: IpcMainInvokeEvent, value: unknown, hub?: BrowserWindow) {
    const { cardId } = z.strictObject({ cardId: id }).parse(value)
    const owner = BrowserWindow.fromWebContents(event.sender)
    if (
      !owner ||
      event.senderFrame !== event.sender.mainFrame ||
      (owner !== hub && owner !== this.cards.get(cardId)) ||
      !this.keys.has(cardId)
    )
      throw Error('Photo wall required')
    const existing = this.editors.get(cardId)
    if (existing) {
      if (!testing) existing.focus()
      return
    }
    const win = openEditor(owner, { type: 'photos', cardId })
    const target = editorFor(win.webContents)
    if (target?.type !== 'photos' || target.cardId !== cardId) return
    this.editors.set(cardId, win)
    this.cards.get(cardId)?.webContents.send('refresh')
    win.once('closed', () => {
      this.editors.delete(cardId)
      const card = this.cards.get(cardId)
      if (card && !card.isDestroyed()) card.webContents.send('refresh')
    })
  }

  private owner(event: IpcMainInvokeEvent, cardId: string) {
    if (event.sender.isDestroyed() || event.senderFrame !== event.sender.mainFrame) return
    return [this.cards.get(cardId), this.editors.get(cardId)].find(
      (win) => win && !win.isDestroyed() && win.webContents === event.sender,
    )
  }

  private async request(event: IpcMainInvokeEvent, raw: unknown): Promise<PhotoResult> {
    try {
      const request = photoRequest.parse(raw)
      const { cardId } = request
      const key = this.keys.get(cardId)
      const win = this.owner(event, cardId)
      const missing: PhotoResult = { album: emptyAlbum(), error: 'missing' }
      if (!key || !win) return missing
      const album = this.library.read(key)
      if (request.action === 'read') return { album }
      const active = () =>
        this.keys.get(cardId) === key && !win.isDestroyed() && this.owner(event, cardId) === win
      let result: PhotoResult
      if (request.action === 'add') {
        const files = await choose(win, this.tr)
        if (!active() || this.workspace.photoBindings().current.get(cardId) !== key) return missing
        result = await this.library.add(key, files, active)
      } else {
        result = this.library.update(key, request.revision, request.patch)
      }
      if (!active()) return missing
      if (!result.error && album.revision !== result.album.revision)
        for (const target of [this.cards.get(cardId), this.editors.get(cardId)])
          target?.webContents.send('photos-changed', cardId)
      return result
    } catch {
      return { album: emptyAlbum(), error: 'failed' }
    }
  }

  // Limit simultaneous file reads when the thumbnail grid scrolls quickly.
  private async image(event: IpcMainInvokeEvent, raw: unknown): Promise<string | null> {
    const parsed = imageRequest.safeParse(raw)
    if (!parsed.success) return null
    const { cardId, id, thumbnail } = parsed.data
    const key = this.keys.get(cardId)
    const active = () => this.keys.get(cardId) === key && !!this.owner(event, cardId)
    if (!key || !active()) return null
    if (this.reading >= 3) await new Promise<void>((resume) => this.readers.push(resume))
    else this.reading++
    try {
      if (!active()) return null
      const url = await this.library.image(key, id, thumbnail)
      return active() ? url : null
    } catch {
      return null
    } finally {
      const next = this.readers.shift()
      if (next) next()
      else this.reading--
    }
  }
}
