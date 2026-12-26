const { app, BrowserWindow, Menu, dialog, ipcMain, shell, nativeTheme } = require('electron');
const fs = require('fs'), path = require('path');
const mac = process.platform === 'darwin', memo = () => path.join(app.getPath('userData'), 'window.json');
let win, saved = new Set(), prefs = {};
const remember = () => { try { fs.writeFileSync(memo(), JSON.stringify(prefs)); } catch { } };
const send = (name, arg) => () => win && win.webContents.send('command', name, arg);

function menu() {
  // The page handles these keys itself, so the menu only shows them. A Mac always handles them here.
  const item = (label, accelerator, name, arg) => ({ label, accelerator, registerAccelerator: false, click: send(name, arg) });
  const parts = [['Intro', 'Intro A'], ['Main A', 'Main A', '1'], ['Main B', 'Main B', '2'], ['Main C', 'Main C', '3'], ['Main D', 'Main D', '4'], ['Fill A', 'Fill In AA', 'Shift+1'], ['Fill B', 'Fill In BB', 'Shift+2'], ['Fill C', 'Fill In CC', 'Shift+3'], ['Fill D', 'Fill In DD', 'Shift+4'], ['Break', 'Fill In BA'], ['Ending', 'Ending A']];
  const key = (label, accelerator, name, arg) => mac || !accelerator ? { label, click: send(name, arg) } : item(label, accelerator, name, arg);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ role: 'appMenu' }] : []),
    { label: '&File', submenu: [item('Open song…', 'CmdOrCtrl+O', 'open'), item('Save style…', 'CmdOrCtrl+S', 'save'), { type: 'separator' }, { role: mac ? 'close' : 'quit' }] },
    { label: '&Edit', submenu: [item('Undo', 'CmdOrCtrl+Z', 'undo'), item('Redo', mac ? 'Shift+Cmd+Z' : 'Ctrl+Y', 'redo'), { type: 'separator' }, item('Copy', 'CmdOrCtrl+C', 'copy'), item('Paste', 'CmdOrCtrl+V', 'paste'), key('Clear pattern', 'Delete', 'clear')] },
    { label: '&Play', submenu: [key('Play or stop', 'Space', 'play'), { type: 'separator' }, { label: 'Drums', click: send('mode', 'drums') }, { label: 'Song', click: send('mode', 'song') }, { label: 'Both', click: send('mode', 'both') }, { type: 'separator' }, key('Faster', 'Plus', 'faster'), key('Slower', '-', 'slower')] },
    { label: '&Section', submenu: [...parts.map(([l, k, a]) => key(l, a, 'tab', k)), { type: 'separator' }, key('Earlier bar', '[', 'prev'), key('Later bar', ']', 'next')] },
    { label: '&View', submenu: [{ role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
  ]));
}
function open() {
  const b = prefs.bounds || {};
  win = new BrowserWindow({ width: b.width || 1400, height: b.height || 860, minWidth: 1020, minHeight: 660, show: false, title: 'BeatLy', backgroundColor: nativeTheme.shouldUseDarkColors ? '#000000' : '#fafafc', icon: mac ? undefined : path.join(__dirname, 'icon.png'), webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false } });
  if (prefs.max) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.on('close', () => { prefs.max = win.isMaximized(); prefs.bounds = win.getNormalBounds(); remember(); }); win.on('closed', () => { win = null; });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); win.webContents.on('will-navigate', e => e.preventDefault());
  win.loadFile(path.join(__dirname, 'index.html'));
}
ipcMain.handle('save', async (_, name, data) => {
  const file = path.basename(String(name)), dir = prefs.dir && fs.existsSync(prefs.dir) ? prefs.dir : app.getPath('documents');
  const r = await dialog.showSaveDialog(win, { title: 'Save style', defaultPath: path.join(dir, file), filters: [{ name: 'Yamaha style', extensions: ['sty'] }] });
  if (r.canceled || !r.filePath) return null;
  await fs.promises.writeFile(r.filePath, Buffer.from(data)); prefs.dir = path.dirname(r.filePath); remember(); saved.add(r.filePath); return r.filePath;
});
ipcMain.on('show', (_, file) => { if (saved.has(file)) shell.showItemInFolder(file); });
ipcMain.on('edit', (e, what) => { if (['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'].includes(what)) e.sender[what](); });

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => { try { prefs = JSON.parse(fs.readFileSync(memo(), 'utf8')); } catch { } menu(); open(); });
  app.on('activate', () => { if (!win) open(); }); app.on('window-all-closed', () => { if (!mac) app.quit(); });
}
