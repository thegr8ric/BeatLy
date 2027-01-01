const test = require('node:test'), assert = require('node:assert');
require('../src/model.js'); require('../src/engine.js'); require('../src/drummer.js'); require('../src/kits.js'); require('../src/sty.js');
const { BeatEngine: E, BeatStyle: Y } = globalThis;

// Eight bars of a plain rock beat at 120, made from noise and a falling tone.
function song() {
  const sr = E.SR, x = new Float32Array(sr * 34), add = (t, len, f) => { const s = Math.round(t * sr); for (let i = 0; i < len * sr; i++) x[s + i] += f(i / sr); }; let seed = 1; const rnd = () => { seed = seed * 16807 % 2147483647; return seed / 1073741824 - 1; };
  for (let bar = 0; bar < 16; bar++) for (let e = 0; e < 8; e++) {
    const t = .5 + bar * 2 + e * .25; let last = 0; add(t, .05, u => { const n = rnd(), h = n - last; last = n; return h * .12 * Math.exp(-u * 80); });
    if (e % 4 === 0) add(t, .25, u => .8 * Math.sin(2 * Math.PI * (50 * u + 2.5 * (1 - Math.exp(-u * 40)))) * Math.exp(-u * 14));
    if (e % 4 === 2) add(t, .2, u => (rnd() * .4 + .3 * Math.sin(2 * Math.PI * 190 * u)) * Math.exp(-u * 20));
  }
  return x;
}
const { song: s } = E.listen(song(), {});

test('finds tempo and pattern', () => {
  assert.ok(Math.abs(s.bpm - 120) < 1, 'tempo ' + s.bpm); assert.equal(s.sub, 4);
  const g = s.sections['Main B'].grid, on = r => g[r].slice(0, 16).map((v, i) => v > 60 ? i : -1).filter(i => i >= 0);
  assert.deepEqual(on('snare'), [4, 12]); assert.deepEqual(on('kick'), [0, 8]);
});
test('the conga listener only ever changes the congas', () => {
  const at = E.CH.look; E.CH.look = 0; /* the second look weighs everything it knows, the congas too */ const { S, song: w } = E.listen(song(), {}), wo = E.arrange({ ...S, hands: null }, {}); E.CH.look = at; assert.ok(S.hands && S.hands.some(v => v)); assert.equal(w.bpm, wo.bpm);
  for (const k in w.sections) for (const r of E.ROWS) if (!/^conga/.test(r)) assert.deepEqual(w.sections[k].grid[r], wo.sections[k].grid[r], k + ' ' + r);
});
test('the conga player keeps going through the fills, softly, and never changes the drummer', () => {
  const { S } = E.listen(song(), {}), C = E.ROWS.filter(r => /^conga/.test(r)), at = S.hands.length / S.T, w = E.arrange(S, {}), loud = { ...S, hands: S.hands.slice() }, b = w.bars;
  // a second player, two open notes at the end of every other beat, nowhere near the kick or snare
  for (const q of b) for (const s of [6, 7, 14, 15]) { const t = Math.round((q.t0 + (q.t1 - q.t0) * s / 16) * E.FPS); for (let d = -2; d < 3; d++) loud.hands[(t + d) * at] = 14; }
  const c = E.arrange(loud, {}); for (const k in c.sections) for (const r of E.ROWS) if (!C.includes(r)) assert.deepEqual(c.sections[k].grid[r], w.sections[k].grid[r], k + ' ' + r);
  for (const k of ['Main A', 'Main D', 'Fill In AA', 'Fill In DD']) { const g = c.sections[k].grid, on = g.congah.map((v, i) => v || g.congal[i] ? i % 16 : -1).filter(i => i >= 0).slice(0, 4); assert.deepEqual(on, [6, 7, 14, 15], k); }
  assert.ok(C.every(r => E.LEVEL[r] < E.LEVEL.rim)); assert.ok(C.every(r => !w.sections['Main B'].grid[r].some(Boolean)));
});
test('follows a song that changes speed, and saves the fast one', () => {
  const a = song(), b = song(), r = 1.15, slow = new Float32Array(Math.floor(b.length * r)); for (let i = 0; i < slow.length; i++) slow[i] = b[Math.floor(i / r)]; const x = new Float32Array(a.length * 2 + slow.length); x.set(a); x.set(slow, a.length); x.set(a, a.length + slow.length);
  const fast = E.listen(a, {}).song.bpm, t = E.listen(x, {}).song; assert.ok(Math.abs(t.bpm / fast - 1) < .03, t.bpm + ' ' + fast); assert.ok(t.tempos.some(q => Math.abs(q.bpm * r / fast - 1) < .04), JSON.stringify(t.tempos));
});
test('writes a complete style file', () => {
  const d = Y.write({ name: 'Tést/1', bpm: 120, meter: 4, sub: 4, kit: 16, sections: s.sections }), txt = Buffer.from(d).toString('latin1');
  assert.equal(txt.slice(0, 4), 'MThd'); const n = Buffer.from(d).readUInt32BE(18); assert.equal(txt.slice(22 + n, 26 + n), 'CASM'); assert.equal(Buffer.from(d).readUInt32BE(26 + n), d.length - 30 - n);
  for (const k of ['SFF1', 'SInt', ...Y.ORDER]) assert.ok(txt.includes(k), k);
});
test('every section has the length its bars say', () => { for (const [k, v] of Object.entries(s.sections)) for (const r of E.ROWS) assert.equal(v.grid[r].length, v.bars * s.steps, k); });

// Reads the file back with none of the writer's code and holds it to the published format.
function read(d) {
  const b = Buffer.from(d), out = { ev: [], ctab: [] }; assert.equal(b.toString('latin1', 0, 4), 'MThd'); assert.equal(b.readUInt32BE(4), 6); assert.equal(b.readUInt16BE(8), 0); assert.equal(b.readUInt16BE(10), 1); out.ppq = b.readUInt16BE(12);
  let p = 22, t = 0; const end = 22 + b.readUInt32BE(18), num = () => { let v = 0, c; do { c = b[p++]; v = v << 7 | c & 127; } while (c & 128); return v; };
  while (p < end) { t += num(); const s = b[p++]; assert.ok(s & 128, 'every event carries its own status'); if (s === 255) { const type = b[p++], n = num(); out.ev.push({ t, type, data: b.subarray(p, p + n) }); p += n; } else if (s === 0xF0) { const n = num(); assert.equal(b[p + n - 1], 0xF7); out.ev.push({ t, sysex: [...b.subarray(p, p + n)] }); p += n; } else { const n = (s & 0xF0) === 0xC0 ? 1 : 2; for (let i = 0; i < n; i++) assert.ok(b[p + i] < 128); out.ev.push({ t, cmd: s >> 4, ch: (s & 15) + 1, a: b[p], v: b[p + 1] }); p += n; } }
  assert.equal(p, end); assert.equal(out.ev.at(-1).type, 0x2F); assert.equal(b.toString('latin1', p, p + 4), 'CASM'); let q = p + 8; assert.equal(q + b.readUInt32BE(p + 4), b.length);
  assert.equal(b.toString('latin1', q, q + 4), 'CSEG'); q += 8; while (q < b.length) { const id = b.toString('latin1', q, q + 4), n = b.readUInt32BE(q + 4), v = b.subarray(q + 8, q + 8 + n); if (id === 'Sdec') out.sdec = v.toString('latin1').split(','); else { assert.equal(id, 'Ctab'); out.ctab.push([...v]); } q += 8 + n; } assert.equal(q, b.length); return out;
}
for (const [meter, sub] of [[4, 4], [4, 3], [3, 4]]) test(`style follows the published format, ${meter} beats in ${sub}s`, () => {
  const steps = meter * sub, sections = {}; Y.ORDER.forEach((n, k) => { const bars = /Fill/.test(n) ? 1 : 2, grid = E.blank(steps * bars); E.ROWS.forEach((r, i) => grid[r].forEach((_, s) => { if ((s + i + k) % 3 === 0) grid[r][s] = E.LEVEL[r]; })); sections[n] = { bars, grid }; });
  const f = read(Y.write({ name: 'x', bpm: 97, meter, sub, kit: 8, sections })), bar = meter * f.ppq, marks = f.ev.filter(e => e.type === 6).map(e => [e.data.toString(), e.t]);
  assert.deepEqual(marks.map(m => m[0]), ['SFF1', 'SInt', ...Y.ORDER]); assert.deepEqual(f.sdec, Y.ORDER); let at = bar;
  marks.slice(2).forEach(([n, t]) => { assert.equal(t, at, n); at += sections[n].bars * bar; }); assert.equal(f.ev.at(-1).t, at, 'whole bars to the end');
  const notes = f.ev.filter(e => e.cmd === 9 || e.cmd === 8), open = {}; let on = 0; assert.ok(notes[0].t >= bar, 'bar 1 is setup only');
  for (const e of notes) { const k = e.ch + '/' + e.a; if (e.cmd === 9) { assert.ok(!open[k]); open[k] = e; on++; } else { assert.ok(open[k]); const s = marks.findLastIndex(m => m[1] <= open[k].t); assert.ok(e.t < (marks[s + 1] || [0, at])[1], 'notes end inside their section'); open[k] = null; } } assert.ok(Object.values(open).every(v => !v));
  assert.equal(on, Object.values(sections).reduce((a, s) => a + E.ROWS.reduce((c, r) => c + s.grid[r].filter(Boolean).length, 0), 0));
  assert.deepEqual([...new Set(notes.map(e => e.ch))].sort(), [10, 9].sort()); for (const e of notes) assert.equal(e.ch, e.a === 36 ? 10 : 9, 'the kick alone on Rhythm 2');
  for (const ch of [9, 10]) { const set = f.ev.filter(e => e.ch === ch && e.t < bar); assert.deepEqual(set.slice(0, 3).map(e => [e.cmd, e.a, e.v ?? 0].slice(0, 2)), [[11, 0], [11, 32], [12, 8]]); assert.equal(set[0].v, 127); }
  // one rule for each rhythm channel: same channel in and out, every note and chord allowed, no transposing
  assert.deepEqual(f.ctab.map(c => [c[0], c[9]]), [[8, 8], [9, 9]]); for (const c of f.ctab) assert.deepEqual(c.slice(10), [0, 15, 255, 7, 255, 255, 255, 255, 0, 2, 1, 0, 0, 0, 127, 1, 0]);
});
test('hits are even in time and loudness', () => { for (const [k, v] of Object.entries(s.sections)) for (const r of E.ROWS) { const l = v.grid[r].filter(v => r === 'snare' ? v > 80 : v); if (/Main/.test(k)) assert.ok(new Set(l).size <= 1, k + ' ' + r); else if (l.length) assert.ok(Math.max(...l) <= Math.min(...l) * 1.2, k + ' ' + r); } });
test('fills are rolls without holes, and Main A has a snare because the song starts on one', () => {
  for (const f of ['AA', 'BB', 'CC', 'DD']) { const g = s.sections['Fill In ' + f].grid, n = g.kick.length; for (let i = n * 3 / 4; i < n - 1; i++) assert.ok(E.ROWS.some(r => r !== 'kick' && (g[r][i] || g[r][i + 1])), f + ' ' + i); }
  const has = (m, r) => s.sections[m].grid[r].some(Boolean);
  assert.ok(has('Main A', 'snare') && !has('Main A', 'tomh') && !has('Main A', 'toml'));
  for (const m of ['Main B', 'Main C', 'Main D']) assert.ok(has(m, 'snare') || has(m, 'clap'), m);
});

require('../src/open.js');
const O = BeatOpen;
const filled = (meter, sub, unit = 1) => { const S = {}; Y.ORDER.forEach((n, k) => { const bars = /Fill/.test(n) ? 1 : 2, grid = E.blank(meter * sub * bars); E.ROWS.forEach((r, i) => grid[r].forEach((_, s) => { if ((s * 7 + i + k) % 5 === 0) grid[r][s] = E.LEVEL[r]; })); S[n] = { bars, grid }; }); return { name: 'abc', bpm: 97, meter, unit, sub, kit: 8, kit3: 58, part: { glass: 3 }, sounds: { glass: 67 }, sections: S }; };

test('opens a style, and saving it again only changes the part that was edited', () => {
  for (const [meter, sub, unit, time] of [[4, 4, 1, '4/4'], [4, 3, 1, '4/4'], [3, 4, 1, '3/4'], [5, 4, 1, '5/4'], [2, 6, 1.5, '6/8'], [7, 2, .5, '7/8']]) {
    const st = filled(meter, sub, unit), file = Y.write(st), r = O.read(file);
    assert.deepEqual([r.bpm, r.meter, r.sub, r.kit, r.unit, r.time], [97, meter, sub, 8, unit, time]);
    for (const n in st.sections) assert.deepEqual(r.sections[n].grid, st.sections[n].grid, n);
    r.sections['Main A'].grid.kick[1] = 99;
    const q = O.read(O.patch(file, r, ['Main A']));
    assert.equal(q.sections['Main A'].grid.kick[1], 99);
    for (const n in st.sections) if (n !== 'Main A') assert.deepEqual(q.sections[n].grid, st.sections[n].grid, n);
  }
});

test('the two rhythm parts can use different kits, and it survives opening the file again', () => {
  const sections = { 'Main A': { bars: 1, grid: E.blank(16) } }; for (const r of ['kick', 'snare', 'rim', 'congah', 'tamb', 'timbh']) sections['Main A'].grid[r][4] = E.LEVEL[r];
  const kits = o => read(Y.write({ name: 'x', bpm: 100, meter: 4, sub: 4, sections, ...o })).ev.filter(e => e.cmd === 12).map(e => [e.ch, e.a]);
  assert.deepEqual(kits({ kit: 91, kit2: 16 }), [[9, 91], [10, 16]]); assert.deepEqual(kits({ kit: 8 }), [[9, 8], [10, 8]]);
  const r = O.read(Y.write({ name: 'x', bpm: 100, meter: 4, sub: 4, sections, kit: 91, kit2: 16 })); assert.deepEqual([r.kit, r.kit2], [91, 16]); assert.deepEqual(r.part, { kick: 2, snare: 1, rim: 1, congah: 1, tamb: 1, timbh: 1 }); assert.deepEqual(r.sections['Main A'].grid, sections['Main A'].grid);
});
test('rolls end in a cymbal on the next one, and it survives opening the file again', () => {
  const d = Y.write({ name: 'x', bpm: 100, meter: 4, sub: 4, kit: 0, sections: s.sections }), f = read(d), marks = f.ev.filter(e => e.type === 6), r = O.read(d);
  for (const n of ['Fill In AA', 'Fill In BB', 'Fill In CC', 'Fill In DD', 'Intro A']) { const k = marks.findIndex(m => m.data.toString() === n), end = marks[k + 1].t; assert.equal(f.ev.filter(e => e.cmd === 9 && e.a === 49 && end - e.t === 5).length, 1, n); assert.ok(r.sections[n].land, n); assert.equal(r.sections[n].grid.crash.at(-1), s.sections[n].grid.crash.at(-1)); }
  for (const n of ['Main A', 'Main B', 'Main C', 'Main D']) assert.ok(!s.sections[n].land && !s.sections[n].grid.crash.some(Boolean), n);
  const back = O.read(O.patch(d, r, ['Fill In DD'])); assert.deepEqual(back.sections['Fill In DD'], r.sections['Fill In DD']);
});
test('percussion kits use their own bank and keys, and survive opening the file again', () => {
  const grid = E.blank(16), use = ['kick', 'snare', 'congah', 'congal', 'shaker']; for (const r of use) grid[r][4] = E.LEVEL[r];
  const st = { name: 'x', bpm: 100, meter: 4, sub: 4, kit: 307, kit2: 91, part: { snare: 2 }, sounds: { congah: 60, snare: 40 }, sections: { 'Main A': { bars: 1, grid } } }, d = Y.write(st), f = read(d), r = O.read(d);
  assert.deepEqual(f.ev.filter(e => e.cmd === 11 && e.a === 0).map(e => [e.ch, e.v]), [[9, 126], [10, 127]]); assert.deepEqual(f.ev.filter(e => e.cmd === 12).map(e => e.a), [51, 91]);
  assert.deepEqual(f.ev.filter(e => e.cmd === 9).map(e => e.ch + '/' + e.a).sort(), ['10/36', '10/40', '9/17', '9/22', '9/60'].sort());
  assert.deepEqual([r.kit, r.kit2], [307, 91]); assert.deepEqual(r.sections['Main A'].grid, grid);
  const back = O.read(O.patch(d, { ...r, kit: 8, rekit: true }, ['Main A'])); assert.deepEqual([back.kit, back.kit2], [8, 91]);
  for (const [, kit] of Y.KITS) for (const row of E.ROWS) { const l = Y.choices(row, kit); assert.equal(new Set(l.map(c => c[0])).size, l.length); assert.ok(!l.length || l.some(c => c[0] === Y.noteOf(row, {}, kit)), kit + ' ' + row); }
});
test('any drum can play any sound of any kit, and keeps its hits', () => {
  const grid = E.blank(16); [4, 12].forEach(i => { grid.snare[i] = 100; }); [0, 4, 6].forEach(i => { grid.rim[i] = 60; }); const w = (sounds, kit2, part) => read(Y.write({ name: 'x', bpm: 100, meter: 4, sub: 4, kit: 0, kit2, part, sounds, sections: { 'Main A': { bars: 1, grid } } })).ev.filter(e => e.cmd === 9).map(e => [e.ch, e.a, (e.t - 1920) / 120, e.v]);
  assert.deepEqual(w({ snare: 19, rim: 32 }).filter(e => e[1] === 19), [[9, 19, 4, 100], [9, 19, 12, 100]]); // finger snaps for the snare
  assert.deepEqual(w({ snare: 19, rim: 19 }), [[9, 19, 0, 60], [9, 19, 4, 100], [9, 19, 6, 60], [9, 19, 12, 100]]); // two drums on one sound: every hit is there, the louder one where they meet
  assert.deepEqual(w({ snare: 27 }, 299, { snare: 2 }).filter(e => e[0] === 10), [[10, 27, 4, 100], [10, 27, 12, 100]]); // a conga slap from the Latin kit
  for (const [, kit] of Y.ALL) assert.ok(Y.every(kit).length > 15, kit + ' has sounds');
});
test('slow songs open with one long chime sweep, and the congas stay out of the intro', () => {
  const S = E.listen(song(), {}).S, slow = E.arrange(S, { bpm: 60 }); for (const k in slow.sections) if (!/^Intro/.test(k)) assert.ok(!slow.sections[k].grid.chime.some(Boolean), k); for (const k of ['Intro A', 'Intro B', 'Intro C']) assert.ok(slow.sections[k].grid.chime.filter(Boolean).length <= 1, k);
  assert.equal(Y.ringing(100), 1); assert.ok(Y.ringing(55) > Y.ringing(65)); for (const k in s.sections) assert.ok(!s.sections[k].grid.chime.some(Boolean));
});
test('a drum from a third kit gets its own part, the kick stays on Rhythm 2, and the file opens again', () => {
  const grid = E.blank(16); grid.kick[0] = 112; [4, 12].forEach(i => { grid.snare[i] = 100; }); [0, 3, 6].forEach(i => { grid.rim[i] = 60; }); const o = { name: 'x', bpm: 100, meter: 4, sub: 4, kit: 0, kit2: 16, kit3: 370, part: { rim: 3 }, sounds: { rim: 36 }, sections: { 'Main A': { bars: 1, grid } } }, d = Y.write(o), f = read(d), r = O.read(d);
  assert.deepEqual([...new Set(f.ev.filter(e => e.cmd === 9).map(e => e.ch + '/' + e.a))].sort(), ['10/36', '16/36', '9/38']); assert.deepEqual([r.kit, r.kit2, r.kit3], [0, 16, 370]); assert.deepEqual(r.part, { kick: 2, snare: 1, rim: 3 }); assert.deepEqual(r.sections['Main A'].grid, grid);
  assert.equal(read(Y.write({ ...o, part: {}, sounds: {} })).ev.filter(e => e.ch === 16).length, 0);
});
test('a stretch counted half a beat or a whole beat away from the rest of the song is found', () => {
  const rows = { kick: 'x.....x.x.......', snare: '....x.......x..x', hat: 'x...x...x...x.x.' }, bars = 64, n = bars * 4, make = by => { const h = {}; for (const r in rows) h[r] = Float32Array.from({ length: n * 4 }, (_, i) => rows[r][(i + by(i) + 16) % 16] === 'x' ? .9 : .05); return h; }, late = z => make(i => i >= 40 * 16 ? z : 0), pos = Array.from({ length: n }, (_, k) => k % 4);
  assert.equal(E.turns(make(() => 0), n, 4, 4), null); assert.equal(E.turns(make(() => 0), n, 4, 4, pos), null);
  const half = E.turns(late(-2), n, 4, 4), beat = E.turns(late(-4), n, 4, 4, pos); assert.deepEqual([half(20), half(230)], [0, 2]); assert.deepEqual([beat(20), beat(230)], [0, 1]);
});
test('no snare is made up: the parts hold the hits they were given and nothing between them', () => {
  const soft = E.blank(16), bars = Array.from({ length: 8 }, (_, i) => ({ t0: i * 2, t1: i * 2 + 2, soft })), grid = E.blank(32); [0, 8, 16, 24, 26].forEach(i => { grid.kick[i] = 112; }); [4, 12, 20, 28].forEach(i => { grid.snare[i] = 110; }); for (let i = 0; i < 32; i += 2) grid.hat[i] = 76;
  const m = { grid, bars: 2, from: 0, used: 8, origin: 'song' }, o = E.finish({ mains: [m, m, m, m].map(q => ({ ...q })), fg: [], intro: null, ending: null, brk: null }, bars, 16, 4, 4).sections;
  for (const n of ['Main B', 'Main C', 'Main D']) for (let s = 0; s < o[n].bars * 16; s++) { assert.equal(o[n].grid.kick[s], grid.kick[s % 32]); assert.equal(o[n].grid.snare[s], grid.snare[s % 32]); }
  // no roll in the song: then four different ones are made, and they say so
  const rolls = ['BB', 'CC', 'DD'].map(c => ['snare', 'tomh', 'toml'].map(r => o['Fill In ' + c].grid[r].map(v => v ? 1 : 0).join('')).join()); assert.equal(new Set(rolls).size, 3); assert.equal(o['Fill In CC'].origin, 'made');
});
test('a fill is the roll the drummer played, hit for hit, with the kick of its part under it', () => {
  const grid = E.blank(32); [0, 8, 16, 24].forEach(i => { grid.kick[i] = 112; }); [4, 12, 20, 28].forEach(i => { grid.snare[i] = 110; });
  const m = { grid, bars: 2, from: 0, used: 8, origin: 'song' }, fill = (on, low, from) => { const g = E.blank(16); g.kick[0] = g.kick[9] = 112; for (const i of on) g.snare[i] = 110; for (const i of low) g.toml[i] = 100; return { grid: g, start: 8, hits: on.length + low.length, near: 0, worth: 3, from, used: 1, bars: 1, doubt: {}, origin: 'song' }; };
  const o = E.finish({ mains: [m, m, m, m].map(q => ({ ...q })), fg: [fill([8, 10, 11], [14], 7), fill([8, 9, 10, 11, 12], [13, 14, 15], 15)], intro: null, ending: null, brk: null }, [], 16, 4, 4).sections, on = g => g.map((v, i) => v ? i : -1).filter(i => i >= 0);
  assert.deepEqual([on(o['Fill In BB'].grid.snare), on(o['Fill In BB'].grid.toml), o['Fill In BB'].from], [[4, 8, 10, 11], [14], 7]); assert.deepEqual([on(o['Fill In DD'].grid.toml), o['Fill In DD'].from], [[13, 14, 15], 15]); assert.deepEqual(on(o['Fill In DD'].grid.kick), [0, 8]); assert.ok(o['Fill In DD'].grid.crash[15]);
});
test("the song's own intro is told from the drummer's: only the lead-in goes into the style", () => {
  const sr = E.SR, one = song(), x = new Float32Array(sr * 54); let seed = 7; const rnd = () => { seed = seed * 16807 % 2147483647; return seed / 1073741824 - 1; };
  // eight seconds of slow chords, then four bars of hats alone, then the beat
  for (let i = 0; i < sr * 8; i++) x[i] = .1 * Math.sin(2 * Math.PI * 220 * i / sr) * Math.sin(Math.PI * (i / sr % 2.7) / 2.7); for (let e = 0; e < 32; e++) { let last = 0; for (let i = 0; i < sr * .05; i++) { const n = rnd(), h = n - last; last = n; x[Math.round((8.5 + e * .25) * sr) + i] += h * .16 * Math.exp(-i / sr * 80); } } for (let i = 0; i < one.length; i++) x[sr * 16 + i] += one[i];
  const { song: q } = E.listen(x, {}), at = i => q.bars[i].t0; assert.ok(Math.abs(at(q.parts.g0) - 16.5) < 1.2, 'beat ' + at(q.parts.g0)); assert.ok(Math.abs(at(q.parts.start) - 8.5) < 2.2, 'lead-in ' + at(q.parts.start)); assert.ok(q.parts.intro && at(q.parts.intro.from) > 7);
});
test("the song's own intro and ending go into the style whole, up to eight bars", () => {
  // twelve bars of hats, the beat, four bars of something else, and one last hit
  const plan = [[12, 'hat'], [24, 'beat'], [4, 'out'], [1, 'hit']], sr = E.SR, x = new Float32Array(sr * 85), add = (t, len, f) => { const s = Math.round(t * sr); for (let i = 0; i < len * sr; i++) x[s + i] += f(i / sr); }; let seed = 1, b = 0; const rnd = () => { seed = seed * 16807 % 2147483647; return seed / 1073741824 - 1; };
  const kick = t => add(t, .25, u => .8 * Math.sin(2 * Math.PI * (50 * u + 2.5 * (1 - Math.exp(-u * 40)))) * Math.exp(-u * 14)), snare = t => add(t, .2, u => (rnd() * .4 + .3 * Math.sin(2 * Math.PI * 190 * u)) * Math.exp(-u * 20)), ON = { hat: [[], []], beat: [[0, 8], [4, 12]], out: [[0, 3, 6, 10, 14], [4, 7, 12, 15]], hit: [[0], [0]] };
  for (const [n, kind] of plan) for (let k = 0; k < n; k++, b++) { const at = s => .5 + b * 2 + s * .125; if (kind !== 'hit') for (let s = 0; s < 16; s += 2) { let last = 0; add(at(s), .05, u => { const n = rnd(), h = n - last; last = n; return h * .14 * Math.exp(-u * 80); }); } ON[kind][0].forEach(s => kick(at(s))); ON[kind][1].forEach(s => snare(at(s))); }
  const { sections: q } = E.listen(x, {}).song, { bars, origin, from } = q['Intro A']; assert.deepEqual({ bars, origin, from }, { bars: 8, origin: 'song', from: 4 }); assert.deepEqual([q['Ending A'].bars, q['Ending A'].origin, q['Ending A'].from], [5, 'song', 36]); assert.ok([0, 3, 6, 10, 14].every(i => q['Ending A'].grid.kick[i]));
});
test('Main A plays the snare when the song does, and a part without a kick borrows the right one', () => {
  const make = (o, sure) => { const g = E.blank(32), soft = E.blank(16); for (const r in o) for (const i of o[r]) { g[r][i] = E.LEVEL[r]; soft[r][i % 16] = sure; } return [g, soft]; }, A = { snare: [4, 12, 20, 28], hat: [0, 4, 8, 12, 16, 20, 24, 28] }, B = { kick: [0, 7, 8, 16, 26], snare: [4, 12, 20, 28], hat: [0, 4, 8, 12, 16, 20, 24, 28] };
  const run = sure => { const [a, x] = make(A, sure), [b, y] = make(B, .9), bars = Array.from({ length: 16 }, (_, i) => ({ t0: i * 2, t1: i * 2 + 2, soft: i < 8 ? x : y, body: new Float32Array(16).fill(1) })); return E.finish({ mains: [{ grid: a, bars: 2, from: 0, used: 8, origin: 'song' }, { grid: b, bars: 2, from: 8, used: 8, origin: 'song' }], fg: [] }, bars, 16, 4, 4).sections; };
  const on = g => g.map((v, i) => v ? i : -1).filter(i => i >= 0), clear = run(.9), dim = run(.4); assert.deepEqual(on(clear['Main A'].grid.snare), A.snare); assert.ok(!clear['Main A'].grid.rim.some(Boolean)); assert.ok(!dim['Main A'].grid.snare.some(Boolean) && dim['Main A'].grid.rim.some(Boolean));
  assert.deepEqual(on(clear['Main A'].grid.kick), B.kick); assert.deepEqual(on(clear['Main B'].grid.snare), B.snare); // the song's own part is left as it is
});
test('hats heard on their own are told from a rim by their sound', () => {
  const bars = Array.from({ length: 8 }, (_, i) => ({ t0: i * 2, t1: i * 2 + 2 })), T = 1700, list = bars.flatMap((_, i) => [0, 6, 10].map(s => [i, s])).slice(1), sound = f => { const V = new Float32Array(T * E.NB); for (const [i, s] of list) for (let q = 0; q < 4; q++) for (let k = 0; k < E.NB; k++) V[(Math.round((i * 2 + s / 8) * E.FPS) + q) * E.NB + k] = f(k) / (q + 1); return E.airy({ V, T }, bars, 16, list); };
  assert.ok(sound(k => k > 28 ? 1 : .1) > .7); assert.ok(sound(k => k > 10 && k < 28 ? 1 : .3) < .3);
});
test('a kick jumps out of its low band, and a bass note above it does not', () => {
  const x = new Float32Array(E.SR), hit = (f, at, d) => { for (let i = 0; i < E.SR * .2; i++) x[at + i] += Math.sin(2 * Math.PI * f * i / E.SR) * Math.exp(-i / E.SR * d) * Math.min(1, i / 200) * .8; }; hit(60, 8820, 18); hit(140, 26460, 6);
  const F = E.footing(x), most = (a, b) => { let v = 0; for (let t = a; t < b; t++) v = Math.max(v, F[t * (F.length / 200) + 1]); return v; }; assert.equal(F.length % 200, 0); assert.ok(most(40, 80) > 1.7 * most(120, 160));
});
test('the second look fits its lessons and leaves the congas alone', () => {
  assert.equal(globalThis.BeatModel.sight.rows, E.VIEW); const x = song(), S = E.hear(E.spectrum(x)); S.foot = E.footing(x); const n = 64, beats = Array.from({ length: n / 4 + 1 }, (_, i) => 20 + i * 50), h = { n }; for (const d of globalThis.BeatModel.drums) h[d] = Float32Array.from({ length: n }, (_, i) => i % 8 ? .1 : .9);
  const o = E.look(S, beats, 4, h, 16); assert.equal(o.congah, h.congah); assert.equal(o.kick.length, n); for (const d of ['kick', 'snare', 'hat', 'back']) for (const v of o[d]) assert.ok(v >= 0 && v <= 1, d);
});
test('a weak snare beside a sure one is one hit, and a real double stays', () => {
  const row = o => Float32Array.from({ length: 16 }, (_, i) => o[i] || .05), run = (usual, own = usual) => { const a = [0, 1].map(() => { const g = E.blank(16); for (const i in own) g.snare[i] = 1; return g; }); E.single(a, [row(usual), row(usual)], [row(own), row(own)], 16); return a.map(g => [...g.snare].map((v, i) => v >= .5 ? i : -1).filter(i => i >= 0)); };
  assert.deepEqual(run({ 3: .98, 10: .96, 13: .5, 14: .94 }), [[3, 10, 14], [3, 10, 14]]); assert.deepEqual(run({ 3: .98, 13: .8, 14: .94 }), [[3, 13, 14], [3, 13, 14]]);
  assert.deepEqual(run({ 3: .98, 12: .5, 13: .45 }, { 3: 1, 12: .52, 13: .81 }), [[3, 13], [3, 13]]); // the bars around can't tell, the copied bar can
});
test('the finer ear changes only cymbals, shaker and rim, and leaves nothing behind in the song', () => {
  const S = E.hear(E.spectrum(song())); S.foot = E.footing(song()); const run = v => { const was = E.CH.sight; E.CH.sight = v; const s = E.arrange(S, {}); E.CH.sight = was; return s; }, a = run(0), b = run(.8);
  assert.ok(b.bars.every(x => !('fine' in x))); for (const n of ['Main A', 'Main B', 'Main C', 'Main D']) { assert.equal(b.sections[n].from, a.sections[n].from); assert.deepEqual([...b.sections[n].grid.kick], [...a.sections[n].grid.kick]); assert.deepEqual([...b.sections[n].grid.snare], [...a.sections[n].grid.snare]); }
});
test('a click without a body is not a snare', () => {
  const n = 20, x = new Float32Array(E.SR * n * 2), bars = Array.from({ length: n }, (_, i) => { const soft = {}; for (const r of E.ROWS) soft[r] = new Float32Array(16); return { t0: i * 2, t1: i * 2 + 2, soft }; });
  bars.forEach((b, i) => { for (const s of [4, 12, 7]) { b.soft.snare[s] = s === 7 ? .8 : 1; const at = Math.round((i * 2 + s / 8) * E.SR), body = s === 7 ? 0 : .5; for (let k = 0; k < 4000; k++) x[at + k] += (Math.sin(2 * Math.PI * 200 * k / E.SR) * body + Math.sin(2 * Math.PI * 5000 * k / E.SR) * .4) * Math.exp(-k / 900) * Math.min(1, k / 60); } });
  E.husk({ foot: E.footing(x) }, bars, 16); for (const b of bars.slice(1)) { assert.equal(b.soft.snare[4], 1); assert.equal(b.soft.snare[12], 1); assert.ok(b.soft.snare[7] < .5); assert.ok(b.soft.hat[7] >= .5); }
});
test('the creative drummer keeps the song\'s kick, backbeat and congas, and every part full', () => {
  const D = globalThis.BeatDrummer, put = (o, v = {}) => { const g = E.blank(32); for (const r in o) for (const i of o[r]) g[r][i] = v[r] || E.LEVEL[r]; return g; }, song = put({ kick: [0, 8, 12, 16, 26], snare: [3, 6, 12, 19, 22, 28], hat: [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30], congal: [6, 7, 14, 22] });
  const roll = E.blank(16); [0, 4, 8, 12].forEach(i => { roll.kick[i] = 112; }); [8, 10, 12, 13, 14, 15].forEach(i => { roll.snare[i] = 100; }); roll.crash[15] = 100;
  const parts = {}; for (const c of 'ABCD') { parts['Main ' + c] = { grid: song, bars: 2, from: 0, used: 8, origin: 'song', doubt: {} }; parts['Fill In ' + c + c] = { grid: roll, bars: 1, from: 0, used: 1, origin: c === 'D' ? 'made' : 'song', land: 1, doubt: {} }; }
  const before = JSON.stringify(parts), out = D.play(parts, { sub: 4, meter: 4 }), soft = c => out['Main ' + c].grid.snare.filter(v => v && v < 60).length; assert.equal(JSON.stringify(parts), before); assert.deepEqual(D.play(parts, { sub: 4, meter: 4 }), out);
  for (const c of 'ABCD') {
    const g = out['Main ' + c].grid; assert.equal(out['Main ' + c].bars, 4); for (let s = 0; s < 64; s++) { assert.equal(!!g.kick[s], !!song.kick[s % 32]); assert.equal(g.congal[s], song.congal[s % 32]); if (song.snare[s % 32]) assert.ok(g.snare[s] > 60); }
    assert.ok(new Set(g.hat.filter(Boolean)).size > 3); const f = out['Fill In ' + c + c].grid; assert.ok(f.crash[15]); assert.ok(['snare', 'tomh', 'toml'].some(r => f[r].some(Boolean)));
  }
  assert.ok(soft('D') > soft('B') && soft('B') > soft('A'));
});
test('refuses a file that is not a style', () => { assert.throws(() => O.read(new Uint8Array(400))); });
test('keeps the swing in the style, and leaves a straight song straight', () => {
  assert.equal(s.swing, 0);
  const grid = E.blank(16); grid.hat[0] = grid.hat[1] = 80; const at = swing => { const d = Y.write({ name: 'a', bpm: 100, meter: 4, sub: 4, kit: 0, swing, sections: { 'Main A': { grid, bars: 1 } } }); let n = 0; for (let i = 0; i < d.length - 2; i++) if (d[i] >= 0x90 && d[i] <= 0x9F && d[i + 1] === 42) n = Buffer.from(d.slice(i - 2, i + 3)).toString('hex') + n; return n; };
  assert.notEqual(at(0), at(.3));
});
const mixedPart = () => { const grid = E.blank(32); for (let i = 0; i < 32; i += 8) { grid.kick[i] = 110; grid.snare[i + 4] = 84; } for (let i = 0; i < 32; i++) grid.hat[i] = 62; const s = { grid, bars: 2 }; for (const b of [1, 5]) E.turn(s, 'hat', b, 3, 4); return s; };
test('a drum can play single beats in the other feel, and turn back', () => {
  const s = mixedPart(), was = JSON.stringify(s); assert.deepEqual(s.odd, { hat: { 1: [62, 62, 62], 5: [62, 62, 62] } }); assert.deepEqual(s.grid.hat.slice(3, 9), [62, 0, 0, 0, 0, 62]);
  E.turn(s, 'hat', 1, 3, 4); assert.equal(JSON.stringify(s), was, 'nothing changes when the beat has that feel already');
  assert.deepEqual(E.notes(s, 'hat', 4, 0).filter(h => h.at >= 1 && h.at < 2).map(h => +h.at.toFixed(3)), [1, 1.333, 1.667]);
  E.turn(s, 'hat', 1, 4, 4); E.turn(s, 'hat', 5, 4, 4); assert.equal(s.odd, undefined); assert.ok(s.grid.hat.every(v => v === 62));
  E.turn(s, 'tomh', 0, 3, 4); assert.deepEqual(s.odd, { tomh: { 0: [0, 0, 0] } }, 'an empty beat can be set to triplets before anything is played there');
});
test('a part changes grids hit for hit', () => {
  const g = E.blank(12); g.kick[0] = g.kick[6] = 110; g.hat.fill(62); g.crash[11] = 100; const s = { grid: g, bars: 1, land: 1 }, q = E.recast(s, 3, 4); assert.equal(q.grid.kick[0], 110); assert.equal(q.grid.kick[8], 110); assert.equal(q.odd.kick, undefined); assert.deepEqual(q.odd.hat[2], [62, 62, 62]); assert.equal(q.grid.crash[15], 100);
  const back = E.recast(q, 4, 3); assert.equal(back.odd, undefined); assert.deepEqual(back.grid, g);
});
test('both feels are written to the file, and survive opening it and saving an edit', () => {
  const st = { name: 'a', bpm: 100, meter: 4, unit: 1, sub: 4, swing: 0, kit: 0, kit2: 0, sections: { 'Main A': mixedPart(), 'Main B': mixedPart() } }, d = Y.write(st), o = O.read(d); assert.equal(o.sub, 4); for (const k of ['Main A', 'Main B']) { assert.deepEqual(o.sections[k].odd, st.sections[k].odd); assert.deepEqual(o.sections[k].grid.hat, st.sections[k].grid.hat); }
  E.turn(o.sections['Main A'], 'hat', 2, 3, 4); const p = O.read(O.patch(d, o, ['Main A'])); assert.deepEqual(p.sections['Main A'].odd, o.sections['Main A'].odd); assert.deepEqual(p.sections['Main B'].odd, st.sections['Main B'].odd);
  for (const swing of [.2, .34, .5]) { const s = mixedPart(); delete s.odd; s.grid.hat.fill(62); assert.equal(O.read(Y.write({ ...st, swing, sections: { 'Main A': s } })).sections['Main A'].odd, undefined, 'swing is not a triplet'); }
});
test('the creative drummer keeps both feels', () => {
  const part = { ...mixedPart(), origin: 'song', doubt: {} }, a = BeatDrummer.play({ 'Main A': part }, { sub: 4, meter: 4 })['Main A']; assert.equal(a.bars, 4); assert.deepEqual(Object.keys(a.odd.hat), ['1', '5', '9', '13']); for (const b of [1, 5, 9, 13]) assert.ok(!a.grid.hat.slice(b * 4, b * 4 + 4).some(Boolean));
  const g = E.blank(12); g.kick[0] = g.kick[6] = 110; g.snare[3] = g.snare[9] = 84; g.hat.fill(62); const t = E.recast({ grid: g, bars: 1, origin: 'song' }, 3, 4), b = BeatDrummer.play({ 'Main B': t }, { sub: 4, meter: 4 })['Main B']; assert.equal(b.grid.kick.filter(Boolean).length, 8); assert.equal(E.recast(b, 4, 3).odd, undefined, 'a triplet part stays one');
});
// A made song: clicks and noise on a steady beat.
function madeSong(bars, bpm) {
  const SR = E.SR, beat = 60 / bpm, x = new Float32Array(Math.round(SR * beat * 4 * bars + SR)), noise = (() => { let s = 7; return () => { s = s * 16807 % 2147483647; return s / 1073741823 - 1; }; })();
  const hit = (r, at) => { const o = Math.round(at * SR); for (let i = 0; i < SR * (r === 'hat' ? .03 : .16); i++) { const t = i / SR; x[o + i] += r === 'kick' ? .8 * Math.sin(2 * Math.PI * (50 * t + 4 * (1 - Math.exp(-t * 30)))) * Math.exp(-t * 18) : r === 'snare' ? .5 * (noise() * Math.exp(-t * 26) + .7 * Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t * 30)) : .28 * (noise() - noise()) * Math.exp(-t * 110); } };
  return { x, beat, hit };
}
test('hears a song whose parts are in triplets first and straight later, and gives buttons to both', () => {
  // Made of clicks and noise: sixteen bars of a shuffled beat, then as many of a straight one, twice over.
  const bars = 64, { x, beat, hit } = madeSong(bars, 112);
  for (let b = 0; b < bars; b++) { const three = Math.floor(b / 16) % 2 === 0; for (let q = 0; q < 4; q++) { const t = (b * 4 + q) * beat + .02; hit(q % 2 ? 'snare' : 'kick', t); if (q === 2) hit('kick', t + beat * (three ? 2 / 3 : .5)); for (const p of three ? [0, 1 / 3, 2 / 3] : [0, .25, .5, .75]) hit('hat', t + p * beat); } }
  const { song } = E.listen(x, {}), odd = n => Object.values(song.sections[n].odd || {}).flatMap(o => Object.values(o)).some(l => l.length === 3); assert.equal(song.mixed, true); assert.equal(song.sub, 4);
  assert.deepEqual(['Main A', 'Main B', 'Main C', 'Main D'].map(odd), [true, true, false, false]); assert.ok(song.bars.slice(2, 14).every(b => b.soft.three)); assert.ok(!song.bars.slice(18, 30).some(b => b.soft.three));
  for (const s of Object.values(song.sections)) for (const r of E.ROWS) { assert.ok(s.grid[r].every(v => v % 1 === 0), 'no marks left behind'); for (const b in s.odd?.[r] || {}) assert.ok(!s.grid[r].slice(b * 4, b * 4 + 4).some(Boolean)); }
});
test('hears a triplet answer on the snare in an otherwise straight part', () => {
  const bars = 40, { x, beat, hit } = madeSong(bars, 104);
  for (let b = 0; b < bars; b++) for (let q = 0; q < 4; q++) { const t = (b * 4 + q) * beat + .02, answer = b % 2 && q === 3; hit(q % 2 ? 'snare' : 'kick', t); if (answer) for (const p of [1 / 3, 2 / 3]) hit('snare', t + p * beat); if (q === 2) hit('kick', t + beat * .5); if (!answer) for (const p of [0, .25, .5, .75]) hit('hat', t + p * beat); }
  const { song } = E.listen(x, {}), odd = song.sections['Main B'].odd; assert.equal(song.sub, 4); assert.deepEqual(Object.keys(odd || {}).filter(r => ['kick', 'hat'].includes(r)), []);
  const l = Object.values(odd?.snare || {}); assert.equal(l.length, song.sections['Main B'].bars / 2); assert.ok(l.every(v => v.length === 3 && v.every(Boolean)));
});

test('glass plays the real glass of the one kit that has it, and opens as glass', () => {
  assert.equal(Y.noteOf('glass', {}, 58), 67); assert.equal(Y.noteOf('glass', {}, 0), 80); const sections = { 'Main A': { bars: 1, grid: E.blank(16) } }; for (const r of ['kick', 'glass']) sections['Main A'].grid[r][4] = E.LEVEL[r];
  const r = O.read(Y.write({ name: 'x', bpm: 100, meter: 4, sub: 4, sections, kit: 91, kit3: 58, part: { glass: 3 }, sounds: { glass: 68 } })); assert.ok(r.sections['Main A'].grid.glass[4]); assert.equal(r.sections['Main A'].grid.glass.filter(Boolean).length, 1);
});
test('listens to rolls a second time without touching the main parts', () => {
  const bars = 40, { x, beat, hit } = madeSong(bars, 96);
  for (let b = 0; b < bars; b++) for (let q = 0; q < 4; q++) { const t = (b * 4 + q) * beat + .02, roll = b % 8 === 7 && q > 1; if (!q || q === 2 && !roll) hit('kick', t); if (q % 2 && !roll) hit('snare', t); for (const p of [0, .25, .5, .75]) if (roll) hit('snare', t + p * beat); else if (p % .5 === 0) hit('hat', t + p * beat); }
  const S = Object.assign(E.hear(E.spectrum(x)), { foot: E.footing(x) }), after = E.arrange(S, {}), was = E.CH.rolls; E.CH.rolls = 0; let before; try { before = E.arrange(S, {}); } finally { E.CH.rolls = was; }
  for (const n of ['Main A', 'Main B', 'Main C', 'Main D']) assert.deepEqual(after.sections[n].grid, before.sections[n].grid); assert.ok(after.bars.every(b => !b.roll));
  const g = after.sections['Fill In DD'].grid, at = [8, 9, 10, 11, 12, 13, 14, 15].filter(s => g.snare[s] || g.tomh[s] || g.toml[s]); assert.ok(at.length >= 6, 'the roll is there: ' + at);
});

test('Main B and C have an intro and an ending of their own, up to eight bars long', () => {
  const S = s.sections, bar = (k, b) => E.ROWS.map(r => S[k].grid[r].slice(b * 16, b * 16 + 16).map(v => v ? 1 : 0).join('')).join(), T = ['snare', 'tomh', 'toml'];
  for (const [c, n] of [['B', 4], ['C', 8]]) {
    const i = S['Intro ' + c], e = S['Ending ' + c], f = S['Fill In ' + c + c]; assert.deepEqual([i.bars, e.bars], [n, n]); assert.ok(i.land && !e.land);
    for (const r of T) { assert.deepEqual(i.grid[r].slice(-16), f.grid[r], r); assert.deepEqual(e.grid[r].slice(-32, -16), f.grid[r], r); } assert.equal(bar('Intro ' + c, n / 2), bar('Main ' + c, 0)); assert.equal(bar('Ending ' + c, 0), bar('Main ' + c, 0));
    for (const r of E.ROWS) assert.deepEqual(e.grid[r].slice(-16).map((v, q) => v ? q : -1).filter(q => q >= 0), ['kick', 'snare', 'crash'].includes(r) ? [0] : [], r);
  }
  for (const k in S) if (/^(Intro|Ending)/.test(k)) assert.ok(S[k].bars <= 8, k);
});
test('songs saved before get the missing intros and endings, and nothing else changes', () => {
  const old = JSON.parse(JSON.stringify(s.sections)); for (const k of ['Intro B', 'Intro C', 'Ending B', 'Ending C']) delete old[k]; const was = JSON.stringify(old); E.ends(old, s.sub, s.meter); assert.deepEqual(Object.keys(old).sort(), Y.ORDER.slice().sort()); for (const k in JSON.parse(was)) assert.deepEqual(old[k], JSON.parse(was)[k], k);
  const mix = { 'Main B': mixedPart(), 'Fill In BB': { ...E.recast({ grid: E.blank(12), bars: 1 }, 3, 4), land: 1 } }; E.ends(mix, 4, 4); assert.deepEqual(Object.keys(mix['Ending B'].odd.hat), ['1', '5'], 'a beat with a feel of its own keeps it');
});
test('an intro or ending grows and shrinks at its start, and the roll and last hit stay', () => {
  const steps = 16; for (const k of ['Intro A', 'Intro B', 'Intro C', 'Ending A', 'Ending B', 'Ending C']) {
    const end = k[0] === 'E', main = s.sections['Main ' + k.slice(-1)], fit = (q, d) => E.stretch(q, d, main, s, s.sub, s.meter, end); let q = s.sections[k]; const before = JSON.stringify(q);
    while (q.bars > 1) { const p = q; q = fit(q, -1); assert.equal(q.bars, p.bars - 1); for (const r of E.ROWS) assert.deepEqual(q.grid[r], p.grid[r].slice(steps), k + ' ' + r); }
    while (q.bars < 8) { const p = q; q = fit(q, 1); assert.equal(q.bars, p.bars + 1); for (const r of E.ROWS) { assert.equal(q.grid[r].length, q.bars * steps); assert.deepEqual(q.grid[r].slice(steps), p.grid[r], k + ' ' + r); } assert.ok(E.ROWS.some(r => q.grid[r].slice(0, steps).some(Boolean)), k + ' has no empty bar'); if (!end) assert.ok(!['congah', 'congal', 'congam'].some(r => q.grid[r].some(Boolean))); }
    assert.equal(JSON.stringify(s.sections[k]), before, 'the part itself is left as it is'); const d = Y.write({ name: 'x', bpm: 120, meter: 4, sub: 4, kit: 0, sections: { ...s.sections, [k]: q } }); assert.equal(O.read(d).sections[k].bars, 8); assert.deepEqual(O.read(d).sections[k].grid.snare, q.grid.snare);
  }
  const g = E.blank(32); g.chime[0] = 70; g.kick[0] = g.kick[16] = 110; const c = E.stretch({ grid: g, bars: 2, from: 0, origin: 'made', doubt: {} }, 1, s.sections['Main A'], s, 4, 4, false); assert.deepEqual(c.grid.chime.map((v, i) => v ? i : -1).filter(i => i >= 0), [0], 'the chimes still open it');
});
test('a main part can have up to eight bars, and grows and shrinks at its end', () => {
  for (const k of ['Main A', 'Main B', 'Main C', 'Main D']) { assert.equal(s.sections[k].bars, 8, 'a song fills them'); assert.ok(!s.sections[k].edited); let m = s.sections[k]; while (m.bars > 2) m = E.lengthen(m, -1, s, 4, 4); const was = JSON.stringify(m); let q = m; while (q.bars < 8) { const p = q; q = E.lengthen(q, 1, s, 4, 4); assert.equal(q.bars, p.bars + 1); for (const r of E.ROWS) { assert.equal(q.grid[r].length, q.bars * 16); assert.deepEqual(q.grid[r].slice(0, p.bars * 16), p.grid[r]); } assert.ok(q.grid.kick.slice(-16).some(Boolean) && !q.grid.crash.some(Boolean)); }
    const d = O.read(Y.write({ name: 'x', bpm: 120, meter: 4, sub: 4, kit: 0, sections: { [k]: q } })); assert.equal(d.sections[k].bars, 8); assert.deepEqual(d.sections[k].grid, q.grid); while (q.bars > m.bars) q = E.lengthen(q, -1, s, 4, 4); assert.deepEqual(q.grid, m.grid); assert.equal(JSON.stringify(m), was); while (q.bars > 1) q = E.lengthen(q, -1, s, 4, 4); assert.equal(E.lengthen(q, -1, s, 4, 4).bars, 1); }
  // the song's next bar is used while it is the same beat; another beat, or none, and the pattern goes on
  const bar = o => { const soft = E.blank(16); for (const r in o) for (const i of o[r]) soft[r][i] = .9; return { soft }; }, beat = { kick: [0, 8], snare: [4, 12], hat: [0, 4, 8, 12] }, bars = [bar(beat), bar(beat), bar({ kick: [0, 8], clap: [4, 12], hat: [0, 2, 4, 8, 12], crash: [0], cowbell: [6] }), bar({ kick: [2, 5, 9], snare: [0, 1, 7] })], on = l => l.map((v, i) => v ? i : -1).filter(i => i >= 0), m = { ...E.piece({ bars, steps: 16 }, 0, 2), bars: 2, from: 0, origin: 'song', doubt: {} }, three = E.lengthen(m, 1, { bars }, 4, 4), four = E.lengthen(three, 1, { bars }, 4, 4), five = E.lengthen(four, 1, { bars }, 4, 4);
  assert.deepEqual(on(three.grid.hat.slice(32)), [0, 2, 4, 8, 12]); assert.ok(!['crash', 'clap', 'cowbell'].some(r => three.grid[r].some(Boolean)) && three.grid.snare[36] && three.grid.snare[44], 'the part keeps its own drums'); assert.deepEqual(on(four.grid.kick.slice(48)), [0, 8]); assert.deepEqual(on(five.grid.kick.slice(64)), [0, 8]);
  const two = E.lengthen({ ...mixedPart(), origin: 'made' }, 1, { bars: [] }, 4, 4); assert.deepEqual(two.odd.hat[1], [62, 62, 62]); assert.equal(two.bars, 3);
  const parts = { 'Main A': five, 'Main B': m }, out = globalThis.BeatDrummer.play(parts, { sub: 4, meter: 4 }); assert.deepEqual([out['Main A'].bars, out['Main B'].bars], [5, 4]);
});
