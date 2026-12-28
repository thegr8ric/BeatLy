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
await p.keyboard.press('Digit3'); assert.equal(await p.textContent('#tabs [aria-selected=true]'), 'Main C'); await p.click('#faster'); assert.equal(await p.textContent('#bpm'), '129'); // One drum turned into another keeps its hits, in every section.
const hits = r => p.evaluate(r => [...document.querySelectorAll(`.cell.h[data-r=${r}]`)].map(c => c.dataset.i).join(), r), snare = await hits('snare'); assert.ok(snare); await p.click('[data-to=snare]'); await p.click('[data-into=chime]'); assert.equal(await hits('chime'), snare); assert.equal(await hits('snare'), ''); await p.click('#toast button'); assert.equal(await hits('snare'), snare); assert.equal(await p.locator('.lane[data-row=chime]').count(), 0); console.log('ok change a drum');
await p.waitForTimeout(800);
// Every word fits its button, and Save is in view, in a big window and in the smallest one.
for (const [w, h] of [[1270, 700], [860, 600]]) {
  await app.evaluate(({ BrowserWindow }, [w, h]) => { const b = BrowserWindow.getAllWindows()[0]; b.unmaximize(); b.setSize(w, h); }, [w, h]); await p.waitForTimeout(600);
  if (await p.getAttribute('#sideR', 'aria-pressed') === 'false') { await p.click('#sideR'); await p.waitForTimeout(400); }
  assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('#edit button,#edit .step b,#edit h2,#menus button')].filter(e => e.checkVisibility({ visibilityProperty: true }) && !e.closest('.song,#pace') && e.scrollWidth > e.clientWidth + 1).map(e => (e.id || e.className) + ' ' + e.textContent)), [], 'words fit at ' + w);
  assert.ok(await p.evaluate(() => { const r = document.getElementById('save').getBoundingClientRect(); return r.top > 0 && r.right <= innerWidth && r.bottom < innerHeight && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('#save'); }), 'Save is in view at ' + w); console.log('ok layout', w, h);
}
if (process.env.SHOT) { await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1270, 700)); await p.waitForTimeout(600); await p.screenshot({ path: process.env.SHOT }); const png = await app.evaluate(async ({ desktopCapturer }) => { const l = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 1600, height: 1000 } }); return l.map(s => [s.name, s.thumbnail.toPNG().toString('base64')]); }).catch(() => []); png.filter(q => /BeatLy|screen/i.test(q[0])).forEach((q, i) => fs.writeFileSync(process.env.SHOT.replace('.png', `-window${i}.png`), Buffer.from(q[1], 'base64'))); }
await app.close();
({ app, p } = await start()); await ready(p); assert.equal(await p.textContent('#bpm'), '129'); console.log('ok reopen'); await app.close(); assert.deepEqual(errors, []); console.log('all good on', process.platform, process.arch);
process.exit(0);
