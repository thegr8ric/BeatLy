const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('beatly', {
  save: (name, data) => ipcRenderer.invoke('save', name, data),
  saveAll: files => ipcRenderer.invoke('saveAll', files),
  show: file => ipcRenderer.send('show', file),
  theme: t => ipcRenderer.send('theme', t), edit: what => ipcRenderer.send('edit', what),
  view: how => ipcRenderer.send('view', how),
  onUpdate: fn => { ipcRenderer.on('update', (_, v) => fn(v)); }, update: () => ipcRenderer.send('update'), check: () => ipcRenderer.send('check'), onUpdateState: fn => { ipcRenderer.on('update-state', (_, s) => fn(s)); ipcRenderer.send('update-state'); },
  onCommand: fn => { ipcRenderer.on('command', (_, name, arg) => fn(name, arg)); },
});
