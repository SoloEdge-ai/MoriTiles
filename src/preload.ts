import { contextBridge, ipcRenderer } from 'electron'
// A raised card's global Escape shortcut can consume the normal dialog cancel event.
ipcRenderer.on('dismiss', () => {
  const focused = document.activeElement
  const page = focused instanceof HTMLIFrameElement ? focused.contentDocument : document
  page?.querySelector<HTMLDialogElement>('dialog[open]')?.requestClose()
})
contextBridge.exposeInMainWorld('mori', {
  read: () => ipcRenderer.invoke('read'),
  photos: (request: unknown) => ipcRenderer.invoke('photos', request),
  photoImage: (cardId: string, id: string, thumbnail: boolean) =>
    ipcRenderer.invoke('photo-image', { cardId, id, thumbnail }),
  onPhotos: (fn: (id: string) => void) => {
    const change = (_event: Electron.IpcRendererEvent, id: string) => fn(id)
    ipcRenderer.on('photos-changed', change)
    return () => ipcRenderer.removeListener('photos-changed', change)
  },
  weather: (id: string, request: unknown) => ipcRenderer.invoke('weather', id, request),
  gesture: (request: unknown) => ipcRenderer.send('gesture', request),
  raiseCard: (id: string) => ipcRenderer.send('raise-card', id),
  measured: (items: unknown) => ipcRenderer.send('measured', items),
  onSurface: (fn: (surface: unknown) => void) => {
    const onChange = (_: Electron.IpcRendererEvent, surface: unknown) => fn(surface)
    ipcRenderer.on('surface', onChange)
    return () => ipcRenderer.removeListener('surface', onChange)
  },
  integrate: (request: unknown) => ipcRenderer.invoke('integrate', request),
  act: (name: string, input?: unknown) => ipcRenderer.invoke('act', name, input),
  onToday: (fn: () => void) => {
    const open = () => fn()
    ipcRenderer.on('today', open)
    return () => ipcRenderer.removeListener('today', open)
  },
  listen: (fn: () => void) => {
    const onChange = () => fn()
    ipcRenderer.on('refresh', onChange)
    return () => ipcRenderer.removeListener('refresh', onChange)
  },
})
