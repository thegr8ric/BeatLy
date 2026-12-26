// Keeps BeatLy up to date: fetches the newest version from the project's GitHub releases and puts it in place when BeatLy closes.
const { app, net } = require('electron');
const { spawn, execFile } = require('child_process'), crypto = require('crypto'), fs = require('fs'), path = require('path');
const mac = process.platform === 'darwin', NAME = mac ? `BeatLy-Mac-${process.arch === 'arm64' ? 'AppleSilicon' : 'Intel'}.zip` : 'BeatLy-Setup-Windows.exe';
// The tests serve a pretend release from this computer. No other address is accepted.
const local = app.commandLine.getSwitchValue('feed'), testing = /^http:\/\/127\.0\.0\.1:\d+$/.test(local), FEED = testing ? local + '/latest' : 'https://api.github.com/repos/thegr8ric/BeatLy/releases/latest';
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
const run = (cmd, args) => new Promise((ok, no) => execFile(cmd, args, e => e ? no(e) : ok()));
let ready = null, busy = false, reopen = false;

async function check(tell) {
  if (busy || ready) return; busy = true;
  try {
    const r = await net.fetch(FEED, { headers: { Accept: 'application/vnd.github+json' } }); if (!r.ok) return; const rel = await r.json(), version = String(rel.tag_name || '').replace(/^v/, ''); if (!/^\d+\.\d+\.\d+$/.test(version) || !newer(version, app.getVersion())) return;
    const a = (rel.assets || []).find(a => a.name === NAME), sum = a && /^sha256:([0-9a-f]{64})$/.exec(a.digest || ''); if (!sum) return; const url = new URL(a.browser_download_url); if (!testing && (url.protocol !== 'https:' || url.hostname !== 'github.com')) return;
    const data = Buffer.from(await (await net.fetch(url.href)).arrayBuffer()); if (crypto.createHash('sha256').update(data).digest('hex') !== sum[1]) throw Error('the download is damaged');
    const dir = path.join(app.getPath('userData'), 'update'); await fs.promises.rm(dir, { recursive: true, force: true }); await fs.promises.mkdir(dir, { recursive: true }); const file = path.join(dir, NAME); await fs.promises.writeFile(file, data);
    if (mac) {
      // Only an app in a normal, writable place can be swapped.
      const here = path.resolve(process.execPath, '../../..'); if (!here.endsWith('.app') || here.includes('/AppTranslocation/')) return; await fs.promises.access(path.dirname(here), fs.constants.W_OK);
      await run('ditto', ['-x', '-k', file, dir]); const fresh = path.join(dir, 'BeatLy.app'); await run('codesign', ['--verify', '--deep', '--strict', fresh]); ready = { here, fresh };
    } else ready = { file };
    tell(version);
  } catch (e) { console.error('update', e.message); } finally { busy = false; }
}
exports.start = tell => { if (!app.isPackaged) return; setTimeout(() => check(tell), testing ? 0 : 4000); setInterval(() => check(tell), 6 * 3600e3); };
exports.now = () => { if (ready) { reopen = true; app.quit(); } };
exports.quitting = () => {
  if (!ready) return; const go = (cmd, args) => spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref(), r = ready; ready = null;
  if (!mac) return go(r.file, reopen ? ['/S', '/REOPEN'] : ['/S']);
  // Waits for BeatLy to close, then swaps the app. If the swap fails the old one goes back.
  go('/bin/sh', ['-c', 'while kill -0 "$1" 2>/dev/null; do sleep .2; done; rm -rf "$2.old"; mv "$2" "$2.old" && { mv "$3" "$2" && rm -rf "$2.old" || mv "$2.old" "$2"; }; [ "$4" = 1 ] && open "$2"', 'sh', String(process.pid), r.here, r.fresh, reopen ? '1' : '0']);
};
