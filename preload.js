const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  // ── Dialog ──────────────────────────────────────────────────
  openDirectory: () => ipcRenderer.invoke('dialog:openDirectory'),

  // ── Git ─────────────────────────────────────────────────────
  scanDirectory: (rootDir) => ipcRenderer.invoke('git:scanDirectory', rootDir),
  fileDiff: (repoPath, filePath) => ipcRenderer.invoke('git:fileDiff', repoPath, filePath),
  pullRebase: (repoPath) => ipcRenderer.invoke('git:pullRebase', repoPath),
  pushMany: (tasks) => ipcRenderer.invoke('git:pushMany', tasks),

  // ── Push progress events ─────────────────────────────────────
  onPushProgress: (callback) => {
    ipcRenderer.on('push:progress', (_event, data) => callback(data));
  },
  offPushProgress: () => {
    ipcRenderer.removeAllListeners('push:progress');
  },

  // ── History ──────────────────────────────────────────────────
  loadHistory: () => ipcRenderer.invoke('history:load'),
  appendHistory: (entries) => ipcRenderer.invoke('history:append', entries),

  // ── Shell ────────────────────────────────────────────────────
  openPath: (filePath) => ipcRenderer.invoke('shell:openPath', filePath),

  // ── Window controls ──────────────────────────────────────────
  minimize: () => ipcRenderer.send('window:minimize'),
  maximize: () => ipcRenderer.send('window:maximize'),
  close: () => ipcRenderer.send('window:close'),
});
