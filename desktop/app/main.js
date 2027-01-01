const { app, BrowserWindow, Menu, dialog, ipcMain, shell, nativeTheme, session } = require('electron');
const fs = require('fs'), path = require('path'), updater = require('./updater');
const mac = process.platform === 'darwin', memo = () => path.join(app.getPath('userData'), 'window.json');
let win, saved = new Set(), prefs = {};
const remember = () => { try { fs.writeFileSync(memo(), JSON.stringify(prefs)); } catch { } };
const send = (name, arg) => () => win && win.webContents.send('command', name, arg);

// The page draws the title bar, with the menus in it. Windows puts its own three buttons on top, in the bar's colours and height.
const BAR = 36, bar = () => { const dark = nativeTheme.shouldUseDarkColors; return { color: dark ? '#2b2b2f' : '#e6e6e9', symbolColor: dark ? '#ececef' : '#1b1b1f', height: Math.round(BAR * (prefs.zoom || 1)) - 1 }; }, paint = () => { if (win && !mac) win.setTitleBarOverlay(bar()); };
const ZOOM = [.8, .9, 1, 1.1, 1.25, 1.5]; // steps that keep every control whole
function zoom(how) { if (!win) return; if (how === 'full') return win.setFullScreen(!win.isFullScreen()); const i = Math.max(0, ZOOM.indexOf(prefs.zoom || 1)); prefs.zoom = how === 'reset' ? 1 : ZOOM[Math.min(ZOOM.length - 1, Math.max(0, i + (how === 'in' ? 1 : -1)))]; win.webContents.setZoomFactor(prefs.zoom); paint(); remember(); }

function menu() {
  // The page handles these keys itself, so the menu only shows them. A Mac always handles them here.
  const item = (label, accelerator, name, arg) => ({ label, accelerator, registerAccelerator: false, click: send(name, arg) });
  const parts = [['Intro A', 'Intro A'], ['Intro B', 'Intro B'], ['Intro C', 'Intro C'], ['Main A', 'Main A', '1'], ['Main B', 'Main B', '2'], ['Main C', 'Main C', '3'], ['Main D', 'Main D', '4'], ['Fill A', 'Fill In AA', 'Shift+1'], ['Fill B', 'Fill In BB', 'Shift+2'], ['Fill C', 'Fill In CC', 'Shift+3'], ['Fill D', 'Fill In DD', 'Shift+4'], ['Break', 'Fill In BA'], ['Ending A', 'Ending A'], ['Ending B', 'Ending B'], ['Ending C', 'Ending C']];
  const key = (label, accelerator, name, arg) => mac || !accelerator ? { label, click: send(name, arg) } : item(label, accelerator, name, arg);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ role: 'appMenu' }] : []),
    { label: '&File', submenu: [item('Open…', 'CmdOrCtrl+O', 'open'), item('Save style…', 'CmdOrCtrl+S', 'save'), { type: 'separator' }, { role: mac ? 'close' : 'quit' }] },
    { label: '&Edit', submenu: [item('Undo', 'CmdOrCtrl+Z', 'undo'), item('Redo', mac ? 'Shift+Cmd+Z' : 'Ctrl+Y', 'redo'), { type: 'separator' }, item('Copy', 'CmdOrCtrl+C', 'copy'), item('Paste', 'CmdOrCtrl+V', 'paste'), key('Clear pattern', 'Delete', 'clear')] },
    { label: '&Play', submenu: [key('Play or stop', 'Space', 'play'), { type: 'separator' }, { label: 'Drums', click: send('mode', 'drums') }, { label: 'Song', click: send('mode', 'song') }, { label: 'Both', click: send('mode', 'both') }, { type: 'separator' }, key('Faster', 'Plus', 'faster'), key('Slower', '-', 'slower')] },
    { label: '&Section', submenu: [...parts.map(([l, k, a]) => key(l, a, 'tab', k)), { type: 'separator' }, key('Earlier bar', '[', 'prev'), key('Later bar', ']', 'next')] },
    { label: '&View', submenu: [{ label: 'Songs panel', click: send('panel', 'l') }, { label: 'Settings panel', click: send('panel', 'r') }, { label: 'Light or dark', click: send('theme') }, { type: 'separator' }, { label: 'Zoom in', accelerator: 'CmdOrCtrl+Plus', click: () => zoom('in') }, { label: 'Zoom in', accelerator: 'CmdOrCtrl+=', visible: false, acceleratorWorksWhenHidden: true, click: () => zoom('in') }, { label: 'Zoom out', accelerator: 'CmdOrCtrl+-', click: () => zoom('out') }, { label: 'Actual size', accelerator: 'CmdOrCtrl+0', click: () => zoom('reset') }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { label: '&Help', submenu: [{ label: 'Shortcuts', click: send('keys') }, { label: 'Check for updates…', click: send('updates') }] },
  ]));
}
function open() {
  const b = prefs.bounds || {};
  win = new BrowserWindow({ width: b.width || 1400, height: b.height || 860, minWidth: 860, minHeight: 600, show: false, title: 'BeatLy', titleBarStyle: mac ? 'hiddenInset' : 'hidden', titleBarOverlay: mac ? true : bar(), backgroundColor: nativeTheme.shouldUseDarkColors ? '#232327' : '#f1f1f3', icon: mac ? undefined : path.join(__dirname, 'icon.png'), webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false } });
  if (!mac) win.setMenuBarVisibility(false); win.webContents.on('did-finish-load', () => win.webContents.setZoomFactor(prefs.zoom || 1));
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
ipcMain.handle('saveAll', async (_, files) => {
  const r = await dialog.showOpenDialog(win, { title: 'Save all styles', defaultPath: prefs.dir && fs.existsSync(prefs.dir) ? prefs.dir : app.getPath('documents'), properties: ['openDirectory', 'createDirectory'] }); if (r.canceled || !r.filePaths[0]) return null; const dir = r.filePaths[0]; let first;
  // never write over something that is already there
  for (const [name, data] of files) { const base = path.basename(String(name), '.sty'); let p = path.join(dir, base + '.sty'), k = 2; while (fs.existsSync(p)) p = path.join(dir, `${base} (${k++}).sty`); await fs.promises.writeFile(p, Buffer.from(data)); first = first || p; }
  prefs.dir = dir; remember(); saved.add(first); return first;
});
ipcMain.on('show', (_, file) => { if (saved.has(file)) shell.showItemInFolder(file); });
ipcMain.on('theme', (_, t) => { if (['light', 'dark'].includes(t)) { nativeTheme.themeSource = prefs.theme = t; remember(); } });
ipcMain.on('view', (_, how) => { if (['in', 'out', 'reset', 'full'].includes(how)) zoom(how); }); nativeTheme.on('updated', paint);
ipcMain.on('update', () => updater.now()); ipcMain.on('check', () => updater.check()); ipcMain.on('update-state', e => e.sender.send('update-state', updater.state()));
updater.watch(s => { if (win && !win.isDestroyed()) win.webContents.send('update-state', s); });
ipcMain.on('edit', (e, what) => { if (['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'].includes(what)) e.sender[what](); });

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => { const ok = (_, what) => ['midi'].includes(what); session.defaultSession.setPermissionCheckHandler(ok); session.defaultSession.setPermissionRequestHandler((w, what, done) => done(ok(w, what))); try { prefs = JSON.parse(fs.readFileSync(memo(), 'utf8')); } catch { } if (prefs.theme) nativeTheme.themeSource = prefs.theme; menu(); open(); updater.start(v => { const tell = () => win && win.webContents.send('update', v); if (win && win.webContents.isLoading()) win.webContents.once('did-finish-load', tell); else tell(); }); });
  app.on('activate', () => { if (!win) open(); }); app.on('window-all-closed', () => { if (!mac) app.quit(); }); app.on('will-quit', () => updater.quitting());
}
