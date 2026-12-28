import { contextBridge, ipcRenderer } from 'electron'
contextBridge.exposeInMainWorld('mori', {
  read: () => ipcRenderer.invoke('read'),
  act: (name: string, input?: unknown) => ipcRenderer.invoke('act', name, input),
  listen: (fn: () => void) => {
    const onChange = () => fn()
    ipcRenderer.on('refresh', onChange)
    return () => ipcRenderer.removeListener('refresh', onChange)
  },
})
