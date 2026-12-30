import { contextBridge, ipcRenderer } from 'electron'
// A raised card's global Escape shortcut can consume the normal dialog cancel event.
ipcRenderer.on('dismiss', () => document.querySelector<HTMLDialogElement>('dialog[open]')?.requestClose())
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
  weather: (request: unknown) => ipcRenderer.invoke('weather', request),
  resize: (request: unknown) => ipcRenderer.send('resize-widget', request),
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
