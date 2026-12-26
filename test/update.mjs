// Serves a pretend newer release from this computer and checks that the installed program replaces itself with it.
// node test/update.mjs <path to the program> <installer or zip>
import { _electron } from 'playwright-core'; import http from 'http'; import fs from 'fs'; import path from 'path'; import os from 'os'; import crypto from 'crypto'; import assert from 'assert'; import { execSync } from 'child_process';
const [exe, asset] = process.argv.slice(2).map(p => path.resolve(p)), data = fs.readFileSync(asset), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'beatly-')), mac = process.platform === 'darwin', wait = ms => new Promise(r => setTimeout(r, ms));
const name = mac ? `BeatLy-Mac-${process.arch === 'arm64' ? 'AppleSilicon' : 'Intel'}.zip` : 'BeatLy-Setup-Windows.exe'; let sum = '0'.repeat(64), asked = 0;
const web = http.createServer((q, a) => { if (q.url === '/latest') { asked++; a.setHeader('content-type', 'application/json'); return a.end(JSON.stringify({ tag_name: 'v99.0.0', assets: [{ name, digest: 'sha256:' + sum, browser_download_url: `http://127.0.0.1:${web.address().port}/file` }] })); } a.end(data); }); await new Promise(r => web.listen(0, '127.0.0.1', r));
const start = async () => { const app = await _electron.launch({ executablePath: exe, args: [`--user-data-dir=${tmp}`, `--feed=http://127.0.0.1:${web.address().port}`, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], timeout: 90000 }), p = await app.firstWindow(); return { app, p }; };
// A download that doesn't match its fingerprint is thrown away.
let { app, p } = await start(); await wait(6000); assert.ok(asked > 0, 'it asked for the newest version'); assert.equal(await p.isVisible('#update'), false); assert.equal(await p.evaluate(() => document.getElementById('update').hidden), true); await app.close(); console.log('ok refuses a damaged download');
sum = crypto.createHash('sha256').update(data).digest('hex'); ({ app, p } = await start()); await p.waitForFunction(() => !document.getElementById('update').hidden, null, { timeout: 60000 }); console.log('ok finds the update');
if (process.platform === 'linux') { await app.close(); process.exit(0); }
// Something the new version doesn't have or does have shows whether the swap happened.
const mark = mac ? path.join(exe, '../../Resources/old.txt') : path.join(exe, '../LICENSES.chromium.html'); if (mac) fs.writeFileSync(mark, 'old'); else fs.rmSync(mark);
const gone = app.waitForEvent('close', { timeout: 60000 }); await p.evaluate(() => document.getElementById('update').onclick()).catch(() => { }); await gone;
const swapped = () => fs.existsSync(exe) && fs.existsSync(mark) !== mac; for (let i = 0; i < 240 && !swapped(); i++) await wait(500); assert.ok(swapped(), 'the program was replaced'); console.log('ok replaced');
const running = () => { try { return mac ? execSync(`pgrep -f "${exe}"`).toString().trim() : /BeatLy\.exe/.test(execSync('tasklist /FI "IMAGENAME eq BeatLy.exe"').toString()); } catch { return false; } };
for (let i = 0; i < 120 && !running(); i++) await wait(500); assert.ok(running(), 'it opened again'); await wait(3000); execSync(mac ? `pkill -f "${exe}"` : 'taskkill /F /IM BeatLy.exe'); console.log('ok opened again'); process.exit(0);
