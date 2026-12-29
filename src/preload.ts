import { contextBridge, ipcRenderer } from 'electron'
contextBridge.exposeInMainWorld('mori', {
  read: () => ipcRenderer.invoke('read'),
  weather: (request: unknown) => ipcRenderer.invoke('weather', request),
  resize: (request: unknown) => ipcRenderer.send('resize-widget', request),
  integrate: (request: unknown) => ipcRenderer.invoke('integrate', request),
  act: (name: string, input?: unknown) => ipcRenderer.invoke('act', name, input),
  listen: (fn: () => void) => {
    const onChange = () => fn()
    ipcRenderer.on('refresh', onChange)
    return () => ipcRenderer.removeListener('refresh', onChange)
  },
})
