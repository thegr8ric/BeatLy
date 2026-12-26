// Drives the packaged program: opens songs, plays, saves a style. node test/app.mjs <path to the program>
import { _electron } from 'playwright-core'; import fs from 'fs'; import path from 'path'; import os from 'os'; import assert from 'assert'; import { fileURLToPath } from 'url';
const here = path.dirname(fileURLToPath(import.meta.url)), exe = process.argv[2], tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'beatly-')), out = path.join(tmp, 'song.sty'), args = [`--user-data-dir=${tmp}`, ...(process.platform === 'linux' ? ['--no-sandbox'] : []), ...process.argv.slice(3)];
const start = async () => { const app = await _electron.launch({ executablePath: exe, args, timeout: 90000 }), p = await app.firstWindow(); p.setDefaultTimeout(60000); return { app, p }; };
const ready = p => p.waitForFunction(() => document.body.dataset.view === 'edit' && document.getElementById('again').hidden);
const errors = []; let { app, p } = await start(); p.on('pageerror', e => errors.push(e.stack));
for (const f of ['song.flac', 'song.mp3']) { await p.setInputFiles('#file', path.join(here, f)); await p.waitForFunction(n => document.body.dataset.view === 'edit' && [...document.querySelectorAll('.song b')].length === n, f === 'song.flac' ? 1 : 2); await ready(p); assert.equal(await p.textContent('#bpm'), '128', f); console.log('ok', f); }
await app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: file }); }, out);
await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.find(i => /File/.test(i.label)).submenu.items.find(i => /Save/.test(i.label)).click());
for (let i = 0; i < 50 && !(fs.existsSync(out) && fs.statSync(out).size); i++) await new Promise(r => setTimeout(r, 100)); assert.equal(fs.readFileSync(out).subarray(0, 4).toString(), 'MThd'); console.log('ok save');
await p.keyboard.press('Digit3'); assert.equal(await p.textContent('#tabs [aria-selected=true]'), 'Main C'); await p.click('#faster'); assert.equal(await p.textContent('#bpm'), '129'); await p.waitForTimeout(800); if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT }); await app.close();
({ app, p } = await start()); await ready(p); assert.equal(await p.textContent('#bpm'), '129'); console.log('ok reopen'); await app.close(); assert.deepEqual(errors, []); console.log('all good on', process.platform, process.arch);
process.exit(0);
