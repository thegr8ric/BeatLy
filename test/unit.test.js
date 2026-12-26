const test = require('node:test'), assert = require('node:assert');
require('../src/engine.js'); require('../src/sty.js');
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
  const g = s.sections['Main B'].grid, on = r => g[r].slice(0, 16).map((v, i) => v ? i : -1).filter(i => i >= 0);
  assert.deepEqual(on('snare'), [4, 12]); assert.deepEqual(on('kick'), [0, 8]);
});
test('writes a complete style file', () => {
  const d = Y.write({ name: 'Tést/1', bpm: 120, meter: 4, sub: 4, kit: 16, sections: s.sections }), txt = Buffer.from(d).toString('latin1');
  assert.equal(txt.slice(0, 4), 'MThd'); const n = Buffer.from(d).readUInt32BE(18); assert.equal(txt.slice(22 + n, 26 + n), 'CASM'); assert.equal(Buffer.from(d).readUInt32BE(26 + n), d.length - 30 - n);
  for (const k of ['SFF1', 'SInt', ...Y.ORDER]) assert.ok(txt.includes(k), k);
});
test('every section has the length its bars say', () => { for (const [k, v] of Object.entries(s.sections)) for (const r of E.ROWS) assert.equal(v.grid[r].length, v.bars * s.steps, k); });
