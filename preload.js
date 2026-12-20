'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  openPlaylists: () => ipcRenderer.invoke('file:openPlaylist'),
  savePlaylist: (defaultName, content) => ipcRenderer.invoke('file:savePlaylist', defaultName, content),
  openProject: () => ipcRenderer.invoke('file:openProject'),
  saveProject: (defaultName, content) => ipcRenderer.invoke('file:saveProject', defaultName, content),
  loadState: () => ipcRenderer.invoke('state:load'),
  saveState: (content) => ipcRenderer.invoke('state:save', content),
  saveStateSync: (content) => ipcRenderer.sendSync('state:saveSync', content),
  backupState: (content) => ipcRenderer.invoke('state:backup', content),
  checkStream: (url) => ipcRenderer.invoke('stream:check', url),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  setLanguage: (lang) => ipcRenderer.invoke('app:setLanguage', lang),
  detectVlc: () => ipcRenderer.invoke('vlc:detect'),
  chooseVlc: () => ipcRenderer.invoke('vlc:choose'),
  openVlc: (vlcPath, url) => ipcRenderer.invoke('vlc:open', vlcPath, url)
});
