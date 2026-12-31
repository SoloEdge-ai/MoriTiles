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
import type { DisplayHosts } from '../display-hosts'
import { id } from '../model'
import { root, testing } from '../storage'
import type { Workspace } from '../workspace'
import { PhotoLibrary } from './library'
import { formats } from './files'
import { FolderMonitor, ManualMonitor } from './monitor'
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

async function chooseFolder(win: BrowserWindow, tr: Translate) {
  if (testing) {
    const fixture = JSON.parse(readFileSync(join(root, 'photo-folder-fixture.json'), 'utf8'))
    return z
      .string()
      .refine((file) => dirname(file) === root)
      .parse(fixture)
  }
  const result = await dialog.showOpenDialog(win, {
    title: tr('Choose folder', '选择文件夹'),
    properties: ['openDirectory'],
  })
  return result.canceled ? undefined : result.filePaths[0]
}

export class PhotoController {
  private readonly library = new PhotoLibrary(root, async (file) => {
    const thumbnail = await nativeImage.createThumbnailFromPath(file, { width: 160, height: 160 })
    return thumbnail.isEmpty() ? null : thumbnail.toDataURL()
  })
  private readonly editors = new Map<string, BrowserWindow>()
  private readonly monitors = new Map<string, FolderMonitor | ManualMonitor>()
  private keys = new Map<string, string>()
  private readonly readers: Array<() => void> = []
  private reading = 0

  constructor(
    private readonly hosts: DisplayHosts,
    private readonly workspace: Workspace,
    private readonly tr: Translate,
  ) {
    ipcMain.handle('photos', (event, raw) => this.request(event, raw))
    ipcMain.handle('photo-image', (event, raw) => this.image(event, raw))
  }

  private get cards() {
    return this.hosts.cards
  }

  sync() {
    const { current, retained }: Bindings = this.workspace.photoBindings()
    // A recreated card may reuse the ID. It must never reuse the old renderer or album.
    for (const [cardId, key] of this.keys) {
      if (current.get(cardId) === key) continue
      this.monitors.get(cardId)?.close()
      this.monitors.delete(cardId)
      this.editors.get(cardId)?.destroy()
      this.hosts.invalidate(cardId)
    }
    const old = this.keys
    this.keys = current
    for (const [cardId, key] of current) {
      if (old.get(cardId) === key) continue
      try {
        this.monitor(cardId, key)
      } catch {
        // A damaged album must not prevent other cards from opening.
      }
    }
    try {
      this.library.retain(retained)
    } catch {
      // Retry cleanup on the next workspace change.
    }
  }

  close() {
    for (const monitor of this.monitors.values()) monitor.close()
    this.monitors.clear()
  }

  private notify(cardId: string) {
    for (const target of [this.cards.get(cardId), this.editors.get(cardId)])
      if (target && !target.isDestroyed()) target.webContents.send('photos-changed', cardId)
  }

  private monitor(cardId: string, key: string) {
    const directory = this.library.folder(key)
    const old = this.monitors.get(cardId)
    const manual = !directory && this.library.hasManualFrames(key)
    if (old && old.directory === directory && (manual || directory)) return
    old?.close()
    this.monitors.delete(cardId)
    if (!directory && !manual) return
    const active = (): boolean => this.keys.get(cardId) === key && this.monitors.get(cardId) === monitor
    const reconcile = async () => {
      const revision = this.library.read(key).revision
      const result = await this.library.refresh(key, active)
      if (!active() || result.error) return false
      if (result.album.revision !== revision) {
        this.notify(cardId)
        if (!directory) this.monitor(cardId, key)
      }
      return !result.album.folder?.unavailable
    }
    const monitor = directory ? new FolderMonitor(directory, reconcile) : new ManualMonitor(reconcile)
    this.monitors.set(cardId, monitor)
  }

  editing(sender: WebContents) {
    return [...this.editors.keys()].filter((id) => this.cards.get(id)?.webContents === sender)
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
    const win = openEditor(
      owner,
      { type: 'photos', cardId },
      owner === hub ? undefined : this.hosts.anchor(cardId),
    )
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
      if (request.action === 'frame') {
        if (win !== this.cards.get(cardId)) return missing
        result = await this.library.frame(key, request.revision, request.id, request.framing, active)
      } else if (request.action === 'folder') {
        const directory = await chooseFolder(win, this.tr)
        if (!active() || this.workspace.photoBindings().current.get(cardId) !== key) return missing
        if (!directory) return { album: this.library.read(key) }
        result = await this.library.useFolder(key, request.revision, directory, active)
      } else if (request.action === 'detach') {
        result = this.library.detach(key, request.revision)
      } else if (request.action === 'add') {
        if (album.folder) return { album, error: 'failed' }
        const files = await choose(win, this.tr)
        if (!active() || this.workspace.photoBindings().current.get(cardId) !== key) return missing
        result = await this.library.add(key, files, active)
      } else {
        result = this.library.update(key, request.revision, request.patch)
      }
      if (!active()) return missing
      if (!result.error && album.revision !== result.album.revision) {
        this.monitor(cardId, key)
        this.notify(cardId)
      }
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
