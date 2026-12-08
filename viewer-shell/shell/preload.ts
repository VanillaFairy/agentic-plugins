// window.shell for the chrome and dialog pages. Viewer views get no preload.
import { contextBridge, ipcRenderer } from 'electron'
import type { ChromeState, ShellApi } from '../common/ui-api.ts'

const api: ShellApi = {
  onView: (listener) => { ipcRenderer.on('view', (_event, state: ChromeState) => listener(state)) },
  selectTab: (id) => ipcRenderer.send('select-tab', id),
  openSettings: () => ipcRenderer.send('open-settings'),
  startHostAgain: () => ipcRenderer.send('start-host-again'),
  dismissStandalone: (id) => ipcRenderer.send('dismiss-standalone', id),
  loadSettings: () => ipcRenderer.invoke('load-settings'),
  pickFolder: (current) => ipcRenderer.invoke('pick-folder', current),
  saveSettings: (changes) => ipcRenderer.invoke('save-settings', changes),
  closeSettings: () => ipcRenderer.send('close-settings'),
  restartHost: () => ipcRenderer.send('restart-host'),
  openLog: () => ipcRenderer.send('open-log'),
}

contextBridge.exposeInMainWorld('shell', api)
