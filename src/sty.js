/* BeatLy style writer: turns drum patterns into a Yamaha style file (SFF1).
   SFF1 is the older of Yamaha's two style formats. Newer keyboards convert it when they load it. */
(function (root) {
  'use strict';
  const PPQ = 480, NOTES = { crash: 49, ride: 51, open: 46, hat: 42, tomh: 48, toml: 43, snare: 38, kick: 36 };
  const ORDER = ['Intro A', 'Main A', 'Main B', 'Main C', 'Main D', 'Fill In AA', 'Fill In BB', 'Fill In CC', 'Fill In DD', 'Fill In BA', 'Ending A'];
  // XG kits: bank 127, the same programs on every XG keyboard
  const KITS = [['Standard', 0], ['Room', 8], ['Rock', 16], ['Electro', 24], ['Analog', 25], ['Jazz', 32], ['Brush', 40]];
  const text = s => Array.from(s, c => c.charCodeAt(0) & 127), u32 = n => [n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255], u16 = n => [n >> 8 & 255, n & 255];
  const chunk = (id, data) => [...text(id), ...u32(data.length), ...data];
  const vlq = n => { const o = [n & 127]; while (n >>= 7) o.unshift(n & 127 | 128); return o; };
  const meta = (type, data) => [255, type, ...vlq(data.length), ...data], sysex = d => [0xF0, ...vlq(d.length + 1), ...d, 0xF7];
  const plain = (s, n) => s.normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n).trim();

  /* style: {name, bpm, meter, sub, kit, sections: {'Main A': {bars, grid: {kick: [velocity per step]}}}} */
  function write(style) {
    const bar = style.meter * PPQ, step = PPQ / style.sub, ev = [], add = (t, rank, bytes) => ev.push({ t, rank, i: ev.length, bytes });
    const name = plain(style.name, 24) || 'BeatLy', us = Math.round(6e7 / style.bpm), names = ORDER.filter(n => style.sections[n]);
    // Bar 1 is setup only.
    add(0, 0, meta(0x58, [style.meter, 2, 24, 8])); add(0, 0, meta(0x51, [us >> 16 & 255, us >> 8 & 255, us & 255]));
    add(0, 0, meta(6, text('SFF1'))); add(0, 0, meta(3, text(name))); add(0, 0, meta(6, text('SInt')));
    add(0, 0, sysex([0x7E, 0x7F, 0x09, 0x01])); add(120, 0, sysex([0x43, 0x10, 0x4C, 0, 0, 0x7E, 0]));
    [[0xB9, 0, 127], [0xB9, 32, 0], [0xC9, style.kit | 0], [0xB9, 7, 100], [0xB9, 10, 64], [0xB9, 11, 127], [0xB9, 91, 24], [0xB9, 93, 0]].forEach((m, i) => add(480 + i * 10, 0, m));
    let at = bar;
    for (const n of names) {
      const s = style.sections[n], len = s.bars * bar; add(at, 1, meta(6, text(n)));
      for (const r in NOTES) (s.grid[r] || []).forEach((v, i) => {
        const t = i * step; if (!v || t >= len) return;
        add(at + t, 2, [0x99, NOTES[r], Math.max(1, Math.min(127, Math.round(v)))]); add(Math.min(at + t + Math.min(step, 120) - 10, at + len - 1), 0, [0x89, NOTES[r], 64]);
      });
      at += len;
    }
    add(at, 9, meta(0x2F, []));
    ev.sort((a, b) => a.t - b.t || a.rank - b.rank || a.i - b.i);
    const trk = []; let last = 0; for (const e of ev) { trk.push(...vlq(e.t - last), ...e.bytes); last = e.t; }
    // The rule for the rhythm channel: always plays, never follows the chord.
    const ctab = [9, ...text('Rhythm  '), 9, 0, 0x0F, 0xFF, 0x07, 0xFF, 0xFF, 0xFF, 0xFF, 0, 2, 1, 0, 0, 0, 127, 1, 0];
    const casm = chunk('CASM', chunk('CSEG', [...chunk('Sdec', text(names.join(','))), ...chunk('Ctab', ctab)]));
    return Uint8Array.from([...chunk('MThd', [...u16(0), ...u16(1), ...u16(PPQ)]), ...chunk('MTrk', trk), ...casm]);
  }

  // A plain, uncompressed zip with one file in it.
  function zip(filename, data) {
    let crc = -1; for (const b of data) { crc ^= b; for (let k = 0; k < 8; k++) crc = crc >>> 1 ^ (crc & 1 ? 0xEDB88320 : 0); } crc = ~crc >>> 0;
    const l16 = n => [n & 255, n >> 8 & 255], l32 = n => [n & 255, n >>> 8 & 255, n >>> 16 & 255, n >>> 24 & 255], fn = text(filename), d = new Date();
    const head = [...l16(20), ...l16(0), ...l16(0), ...l16(d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1), ...l16(d.getFullYear() - 1980 << 9 | d.getMonth() + 1 << 5 | d.getDate()), ...l32(crc), ...l32(data.length), ...l32(data.length), ...l16(fn.length), ...l16(0)];
    const local = [0x50, 0x4B, 3, 4, ...head, ...fn], dir = [0x50, 0x4B, 1, 2, ...l16(20), ...head, ...l16(0), ...l16(0), ...l16(0), ...l32(0), ...l32(0), ...fn];
    return Uint8Array.from([...local, ...data, ...dir, 0x50, 0x4B, 5, 6, 0, 0, 0, 0, 1, 0, 1, 0, ...l32(dir.length), ...l32(local.length + data.length), 0, 0]);
  }
  root.BeatStyle = { write, zip, plain, ORDER, KITS, NOTES };
})(globalThis);
