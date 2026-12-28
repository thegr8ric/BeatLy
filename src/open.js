/* Opens a Yamaha style, shows its drums as patterns, and puts changed drums back without touching anything else in the file. */
(function (root) {
  'use strict';
  const Y = root.BeatStyle, PARTS = ['Intro A', 'Intro B', 'Intro C', 'Intro D', 'Main A', 'Main B', 'Main C', 'Main D', 'Fill In AA', 'Fill In BB', 'Fill In CC', 'Fill In DD', 'Fill In BA', 'Ending A', 'Ending B', 'Ending C', 'Ending D'];
  // Every drum key of a Yamaha kit that belongs to one of the rows.
  const KEYS = { kick: [36, 35, 33], snare: [38, 40, 31, 34, 29, 25, 26], rim: [37], clap: [39], hat: [42, 44], open: [46], ride: [51, 59, 53], crash: [49, 57, 55, 52], tomh: [48, 50, 47], toml: [43, 45, 41], shaker: [82, 70, 69], tamb: [54], glass: [], chime: [84], timbh: [65], timbl: [66], cowbell: [56, 67, 68], bongoh: [60], bongol: [61], congah: [63], congal: [64], congam: [62] }, ROW = {};
  for (const r in KEYS) for (const k of KEYS[r]) ROW[k] = r; for (const r of ['rim', 'clap', 'cowbell', 'shaker', 'tamb', 'chime', 'crash', 'toml', 'snare']) for (const [k] of Y.SOUNDS[r]) ROW[k] = ROW[k] || r;
  // The percussion kits have their own layout.
  const PROW = {}; for (const k in Y.PERC) { PROW[k] = {}; for (const r in Y.PERC[k]) for (const [key] of Y.PERC[k][r]) PROW[k][key] = r; }
  const rowOf = (key, kit) => kit === Y.GLASS.kit && Y.GLASS.keys.some(k => k[0] === key) ? 'glass' : (PROW[kit] || ROW)[key];
  // The kit each channel starts with.
  const kitsOf = f => Object.fromEntries([...Array(16).keys()].map(c => { const p = f.ev.find(e => e.cmd === 12 && e.ch === c), b = f.ev.find(e => e.cmd === 11 && e.ch === c && e.a === 0); return [c, p && p.a + (b && b.v === 126 && Y.PERC[p.a + 256] ? 256 : 0)]; }));
  const str = (d, a, n) => String.fromCharCode(...d.subarray(a, a + n)), u32 = (d, p) => (d[p] << 24 | d[p + 1] << 16 | d[p + 2] << 8 | d[p + 3]) >>> 0;

  function parse(d) {
    if (d.length < 26 || str(d, 0, 4) !== 'MThd') throw Error('not a style'); let p = 8 + u32(d, 4); const ppq = d[12] << 8 | d[13]; if (!ppq || ppq & 0x8000 || str(d, p, 4) !== 'MTrk') throw Error('not a style');
    const start = p, end = Math.min(d.length, p + 8 + u32(d, p + 4)); p += 8; let t = 0, run = 0; const ev = [], num = () => { let v = 0, c, n = 0; do { c = d[p++]; v = v << 7 | c & 127; } while (c & 128 && ++n < 4); return v; };
    while (p < end) {
      t += num(); let s = d[p]; if (s & 128) p++; else s = run; if (!s) throw Error('damaged'); const a = p;
      if (s === 255) { const type = d[p++], n = num(), q = p; p += n; ev.push({ t, type, text: type === 6 || type === 3 ? str(d, q, n) : '', data: d.subarray(q, q + n), raw: [255, ...d.subarray(a, p)] }); if (type === 0x2F) break; }
      else if (s >= 0xF0) { const n = num(); p += n; ev.push({ t, raw: [s, ...d.subarray(a, p)] }); }
      else { run = s; p += (s & 0xE0) === 0xC0 ? 1 : 2; ev.push({ t, cmd: s >> 4, ch: s & 15, a: d[a], v: d[a + 1], raw: [s, ...d.subarray(a, p)] }); }
    }
    return { ppq, start, end, ev, ctab: tables(d, end, ev.some(e => e.cmd === 11 && e.ch === 15 && e.a === 0 && (e.v === 126 || e.v === 127))) };
  }
  // Which recorded channels play as Rhythm 1 and Rhythm 2, part by part, and which one BeatLy uses for a third kit. Styles
  // without a table use channels 9 and 10.
  function tables(d, p, third) {
    const out = {}; if (p + 8 > d.length || str(d, p, 4) !== 'CASM') return out; const end = Math.min(d.length, p + 8 + u32(d, p + 4)); p += 8;
    while (p + 8 <= end) { const e = p + 8 + u32(d, p + 4); if (str(d, p, 4) === 'CSEG') { let q = p + 8, names = []; while (q + 8 <= e) { const id = str(d, q, 4), n = u32(d, q + 4), b = q + 8; if (id === 'Sdec') names = str(d, b, n).split(',').map(s => s.trim()); else if ((id === 'Ctab' || id === 'Ctb2') && (d[b + 9] === 8 || d[b + 9] === 9 || third && d[b] === 15 && d[b + 9] === 15)) for (const s of names) (out[s] = out[s] || {})[d[b]] = d[b + 9] === 15 ? 3 : d[b + 9] - 7; q = b + n; } } p = e; }
    return out;
  }
  /* A style can hold both feels, so each drum is looked at beat by beat. A beat only leaves the file's main feel when a hit of it
     sits on a step that feel doesn't have. Late off-steps of a file that swings are not triplets. */
  const EARLY = .06, NEAR = .035;
  function feels(parts, ppq, sub) {
    const near = (x, l) => l.some(y => Math.abs(x - y) < NEAR), all = parts.flatMap(p => p.notes.map(e => ((e.t - p.t) / ppq + EARLY) % 1 - EARLY)), count = l => all.filter(x => near(x, l)).length, swings = count([.835, .86, .89]) > count([2 / 3]) * .5;
    return at => { const three = at.some(x => near(x, swings ? [2 / 3] : [1 / 3, 2 / 3])), four = at.some(x => near(x, [.25, .5, .75])); return sub === 4 ? three && !four ? 3 : 4 : sub === 3 ? four && !three ? 4 : 3 : sub; };
  }
  function read(data) {
    const d = data instanceof Uint8Array ? data : new Uint8Array(data), f = parse(d), marks = f.ev.filter(e => e.type === 6 && PARTS.includes(e.text)); if (!marks.length) throw Error('no parts');
    const tempo = f.ev.find(e => e.type === 0x51), sig = f.ev.find(e => e.type === 0x58), nn = sig ? sig.data[0] : 4, dd = sig ? 1 << sig.data[1] : 4, unit = dd === 8 ? (nn % 3 ? .5 : 1.5) : 4 / dd, meter = unit === 1.5 ? nn / 3 : nn, time = nn + '/' + dd, bpm = tempo ? 6e7 / (tempo.data[0] << 16 | tempo.data[1] << 8 | tempo.data[2]) : 120, last = f.ev[f.ev.length - 1].t, parts = [], chans = kitsOf(f), rowAt = e => rowOf(e.a, chans[e.ch]);
    marks.forEach((m, i) => { const to = marks[i + 1] ? marks[i + 1].t : last, map = f.ctab[m.text] || { 8: 1, 9: 2 }; parts.push({ name: m.text, t: m.t, to, map, notes: f.ev.filter(e => e.cmd === 9 && e.v && e.t >= m.t && e.t < to && map[e.ch] && rowAt(e)) }); });
    // straight or triplet: whichever grid the notes sit closer to
    const miss = n => { let s = 0; for (const p of parts) for (const e of p.notes) { const x = (e.t - p.t) / f.ppq * n; s += Math.abs(x - Math.round(x)) / n; } return s; }, sub = unit === 1.5 ? 6 : unit === .5 ? 2 : miss(3) < miss(4) * .6 ? 3 : 4, beat = f.ppq * unit, feel = feels(parts, f.ppq, sub), part = {}, used = {}, sections = {}, kits = [chans[8], chans[9]], kit = kits[0] ?? kits[1] ?? 0;
    for (const p of parts) {
      const steps = meter * sub, bars = Math.max(1, Math.round((p.to - p.t) / beat / meter)), grid = root.BeatEngine.blank(steps * bars), own = {}, odd = {};
      if (unit === 1) for (const e of p.notes) { const x = (e.t - p.t) / beat, b = Math.floor(x + EARLY), r = rowAt(e); if (b < bars * meter) ((own[r] = own[r] || {})[b] = own[r][b] || []).push([x - b, e.v]); }
      for (const r in own) for (const b in own[r]) { const n = feel(own[r][b].map(q => q[0])); if (n === sub) { delete own[r][b]; continue; } const l = new Array(n).fill(0); for (const [x, v] of own[r][b]) { const k = Math.min(n - 1, Math.round(Math.max(0, x) * n)); l[k] = Math.max(l[k], v); } (odd[r] = odd[r] || {})[b] = l; }
      for (const e of p.notes) { const s = Math.min(steps * bars - 1, Math.round((e.t - p.t) / beat * sub)), r = rowAt(e); if (!odd[r]?.[Math.floor((e.t - p.t) / beat + EARLY)]) grid[r][s] = Math.max(grid[r][s], e.v); (part[r] = part[r] || [0, 0, 0, 0])[p.map[e.ch]]++; const u = used[r] = used[r] || {}; u[e.a] = (u[e.a] || 0) + 1; }
      const land = p.notes.some(e => rowAt(e) === 'crash' && p.to - e.t <= f.ppq / 24 + 1);
      sections[p.name] = { grid, bars, ...(Object.keys(odd).length ? { odd } : {}), ...(land ? { land: 1 } : {}), from: 0, used: 0, origin: 'style' };
    }
    for (const r in part) part[r] = part[r].indexOf(Math.max(...part[r]));
    // which key each drum mostly plays, so added hits sound like the ones already there
    const sounds = {}; for (const r in used) { const k = +Object.keys(used[r]).reduce((a, b) => used[r][b] > used[r][a] ? b : a); if (k !== Y.NOTES[r]) sounds[r] = k; }
    return { name: (f.ev.find(e => e.type === 3) || {}).text || '', bpm: Math.round(bpm), meter, unit, time, sub, kit, kit2: kits[1] ?? kit, ...(Object.values(part).includes(3) ? { kit3: chans[15] } : {}), part, sounds, sections, volume: loudness(f, parts) };
  }
  /* How loud a style's drums play: the volume its rhythm channel is set to, and how hard the kick and snare are hit.
     BeatLy can then set its own styles level with it. */
  function loudness(f, parts) {
    const hits = []; let vol = 100, exp = 127; for (const e of f.ev) if (e.cmd === 11 && (e.ch === 9 || e.ch === 8 && !hits.length)) { if (e.a === 7) vol = e.v; if (e.a === 11) exp = e.v; if (parts[0] && e.t > parts[0].t) break; }
    for (const p of parts) for (const e of p.notes) if (ROW[e.a] === 'kick' || ROW[e.a] === 'snare') hits.push(e.v); if (hits.length < 8) return null; hits.sort((a, b) => a - b); const L = root.BeatEngine.LEVEL, hit = hits[hits.length >> 1];
    return Math.max(20, Math.min(127, Math.round(vol * exp / 127 * hit / ((L.kick + L.snare) / 2))));
  }
  const vlq = n => { const o = [n & 127]; while (n >>= 7) o.unshift(n & 127 | 128); return o; };
  /* Puts drums back. Only parts named in `changed` are touched, and in them only the drum keys BeatLy shows. */
  function patch(data, st, changed) {
    const d = data instanceof Uint8Array ? data : new Uint8Array(data), f = parse(d), us = Math.round(6e7 / st.bpm), chans = kitsOf(f), marks = f.ev.filter(e => e.type === 6 && PARTS.includes(e.text)), last = f.ev[f.ev.length - 1].t, drop = new Set(), add = [];
    marks.forEach((m, i) => {
      if (!changed.includes(m.text) || !st.sections[m.text]) return; const to = marks[i + 1] ? marks[i + 1].t : last, map = f.ctab[m.text] || { 8: 1, 9: 2 }, chan = n => { const c = Object.keys(map).find(c => map[c] === n); return c == null ? +Object.keys(map)[0] : +c; };
      f.ev.forEach((e, k) => { if ((e.cmd === 9 || e.cmd === 8) && e.t >= m.t && e.t < to && map[e.ch] && rowOf(e.a, chans[e.ch])) drop.add(k); });
      for (const r in KEYS) root.BeatEngine.notes(st.sections[m.text], r, st.sub, st.sections[m.text].swing ?? st.swing ?? 0).forEach(({ at, v, i }) => { const t = Y.lands(st.sections[m.text], r, i) ? to - Math.round(f.ppq * Y.HAIR / 480) : m.t + Math.round(at * f.ppq * (st.unit || 1)), ch = chan(Y.partOf(r, st.part)), key = Y.noteOf(r, st.sounds, Y.kitFor(r, st)); if (t >= to || key == null) return; add.push({ t, raw: [0x90 | ch, key, Math.round(v)] }, { t: Math.min(to - 1, t + Math.max(1, Math.round(f.ppq / 5))), off: 1, raw: [0x80 | ch, key, 64] }); });
    });
    // A kit chosen in BeatLy replaces the file's own.
    const kitted = e => { if (!st.rekit || e.ch !== 8 && e.ch !== 9 && !(e.ch === 15 && st.kit3 != null)) return e.raw; const [b, p] = Y.bank(Y.kitOf(e.ch === 15 ? 3 : e.ch - 7, st)); return e.cmd === 12 ? [0xC0 | e.ch, p] : e.cmd === 11 && e.a === 0 ? [0xB0 | e.ch, 0, b] : e.cmd === 11 && e.a === 32 ? [0xB0 | e.ch, 32, 0] : e.raw; };
    // note ends go first, then what the file had at that moment, then new hits
    const all = f.ev.map((e, k) => ({ t: e.t, o: 1, k, raw: e.type === 0x51 ? [255, 0x51, 3, us >> 16 & 255, us >> 8 & 255, us & 255] : kitted(e), gone: drop.has(k), end: e.type === 0x2F })).filter(e => !e.gone).concat(add.map((e, k) => ({ t: e.t, o: e.off ? 0 : 2, k, raw: e.raw }))).sort((a, b) => a.t - b.t || (a.end ? 1 : 0) - (b.end ? 1 : 0) || a.o - b.o || a.k - b.k), trk = []; let at = 0; for (const e of all) { trk.push(...vlq(e.t - at), ...e.raw); at = e.t; }
    const n = trk.length, out = new Uint8Array(f.start + 8 + n + d.length - f.end); out.set(d.subarray(0, f.start + 4)); out.set([n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255], f.start + 4); out.set(trk, f.start + 8); out.set(d.subarray(f.end), f.start + 8 + n); return out;
  }
  root.BeatOpen = { read, patch, PARTS };
})(globalThis);
