const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('beatly', {
  save: (name, data) => ipcRenderer.invoke('save', name, data),
  show: file => ipcRenderer.send('show', file),
  edit: what => ipcRenderer.send('edit', what),
  onCommand: fn => { ipcRenderer.on('command', (_, name, arg) => fn(name, arg)); },
});
