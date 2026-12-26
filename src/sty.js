/* BeatLy style writer: turns drum patterns into a Yamaha style file (SFF1).
   SFF1 is the older of Yamaha's two style formats. Newer keyboards convert it when they load it. */
(function (root) {
  'use strict';
  const PPQ = 480, NOTES = { crash: 49, ride: 51, open: 46, hat: 42, shaker: 82, tamb: 54, cowbell: 56, timbh: 65, timbl: 66, bongoh: 60, bongol: 61, congah: 63, congal: 64, clap: 39, rim: 37, tomh: 48, toml: 43, snare: 38, kick: 36 };
  // The kick sits alone on Rhythm 2 (channel 10), everything else on Rhythm 1 (channel 9). Each of the two can use its own
  // kit. No more than two: Yamaha allows drum kits on these two parts only, the others follow the chords.
  const partOf = (r, own) => (own && own[r]) || (r === 'kick' ? 2 : 1), kitOf = (n, st) => (n === 2 && st.kit2 != null ? st.kit2 : st.kit) | 0;
  const ORDER = ['Intro A', 'Main A', 'Main B', 'Main C', 'Main D', 'Fill In AA', 'Fill In BB', 'Fill In CC', 'Fill In DD', 'Fill In BA', 'Ending A'];
  // XG kits: bank 127, the same programs on every XG keyboard
  const KITS = [['Standard', 0], ['Room', 8], ['Rock', 16], ['Electro', 24], ['Analog', 25], ['Jazz', 32], ['Brush', 40],
    // and the PSR-SX600's own, from its data list. A keyboard without one plays another kit in its place.
    ['Real', 91], ['Studio', 86], ['Acoustic', 89], ['Power', 87], ['Hit', 4], ['Dance', 27], ['House', 60], ['Hip hop', 56]];
  // Other keys of the same kits that can play each drum, named as Yamaha names them.
  const DRUMS = [[41, 'Floor tom L'], [43, 'Floor tom H'], [45, 'Low tom'], [47, 'Mid tom L'], [48, 'Mid tom H'], [50, 'High tom'], [66, 'Timbale L'], [65, 'Timbale H'], [64, 'Conga L'], [63, 'Conga H'], [61, 'Bongo L'], [60, 'Bongo H']];
  const SOUNDS = { kick: [[36, 'Kick'], [35, 'Tight'], [33, 'Soft']], snare: [[38, 'Snare'], [40, 'Tight'], [31, 'Soft']], tomh: DRUMS, toml: DRUMS, rim: [[37, 'Side stick'], [34, 'Open rim'], [75, 'Claves']], ride: [[51, 'Ride'], [59, 'Ride 2'], [53, 'Bell']], crash: [[49, 'Crash'], [57, 'Crash 2'], [55, 'Splash']], shaker: [[82, 'Shaker'], [70, 'Maracas'], [69, 'Cabasa']], cowbell: [[56, 'Cowbell'], [67, 'Agogo H'], [68, 'Agogo L'], [75, 'Claves'], [76, 'Wood block']], congah: [[63, 'Open'], [62, 'Mute']] };
  // The cymbal a roll ends on belongs to the next bar's one, but the next part must not repeat it every time round. So it is
  // written a hair before the bar line, too close to hear, and rings over it.
  const lands = (s, r, i) => !!s.land && r === 'crash' && i === s.grid.crash.length - 1, HAIR = 20;
  const noteOf = (r, own) => (own && own[r]) || NOTES[r];
  const VOLUME = 90; // the middle of what keyboards ship with: styles converted at full volume are known to come out too loud
  const text = s => Array.from(s, c => c.charCodeAt(0) & 127), u32 = n => [n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255], u16 = n => [n >> 8 & 255, n & 255];
  const chunk = (id, data) => [...text(id), ...u32(data.length), ...data];
  const vlq = n => { const o = [n & 127]; while (n >>= 7) o.unshift(n & 127 | 128); return o; };
  const meta = (type, data) => [255, type, ...vlq(data.length), ...data], sysex = d => [0xF0, ...vlq(d.length + 1), ...d, 0xF7];
  const plain = (s, n) => s.normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n).trim();

  /* style: {name, bpm (quarter notes a minute), meter (beats in a bar), unit (quarter notes in a beat), sub, kit (Rhythm 1), kit2 (Rhythm 2, the same when left out), volume, part: {clap: 1}, sounds: {tomh: 63}, sections: {'Main A': {bars, grid: {kick: [velocity per step]}}}} */
  function write(style) {
    const unit = style.unit || 1, bar = style.meter * unit * PPQ, step = unit * PPQ / style.sub, sign = unit === 1.5 ? [style.meter * 3, 3, 36, 8] : unit === .5 ? [style.meter, 3, 12, 8] : [style.meter, 2, 24, 8], ev = [], add = (t, rank, bytes) => ev.push({ t, rank, i: ev.length, bytes });
    const name = plain(style.name, 24) || 'BeatLy', us = Math.round(6e7 / style.bpm), names = ORDER.filter(n => style.sections[n]);
    // Bar 1 is setup only.
    add(0, 0, meta(0x58, sign)); add(0, 0, meta(0x51, [us >> 16 & 255, us >> 8 & 255, us & 255]));
    add(0, 0, meta(6, text('SFF1'))); add(0, 0, meta(3, text(name))); add(0, 0, meta(6, text('SInt')));
    add(0, 0, sysex([0x7E, 0x7F, 0x09, 0x01])); add(120, 0, sysex([0x43, 0x10, 0x4C, 0, 0, 0x7E, 0]));
    // Both rhythm parts are drum kits. Channel 9 isn't one by default, so it is told to be.
    [[8, 3], [9, 2]].forEach(([ch, set], n) => {
      add(240 + n * 10, 0, sysex([0x43, 0x10, 0x4C, 8, ch, 7, set]));
      [[0xB0, 0, 127], [0xB0, 32, 0], [0xC0, kitOf(n + 1, style)], [0xB0, 7, style.volume || VOLUME], [0xB0, 10, 64], [0xB0, 11, 127], [0xB0, 91, 24], [0xB0, 93, 0]].forEach((m, i) => add(480 + n * 120 + i * 10, 0, [m[0] | ch, ...m.slice(1)]));
    });
    let at = bar;
    for (const n of names) {
      const s = style.sections[n], len = s.bars * bar, taken = new Set(); add(at, 1, meta(6, text(n)));
      for (const r in NOTES) { const ch = 7 + partOf(r, style.part), key = noteOf(r, style.sounds); (s.grid[r] || []).forEach((v, i) => {
        const t = lands(s, r, i) ? len - HAIR : Math.round((i + (i % 2 && style.sub !== 3 ? s.swing ?? style.swing ?? 0 : 0)) * step); if (!v || t >= len || taken.has(ch + '/' + key + '/' + i)) return; taken.add(ch + '/' + key + '/' + i);
        add(at + t, 2, [0x90 | ch, key, Math.max(1, Math.min(127, Math.round(v)))]); add(Math.min(at + t + Math.min(step, 120) - 10, at + len - 1), 0, [0x80 | ch, key, 64]);
      }); }
      at += len;
    }
    add(at, 9, meta(0x2F, []));
    ev.sort((a, b) => a.t - b.t || a.rank - b.rank || a.i - b.i);
    const trk = []; let last = 0; for (const e of ev) { trk.push(...vlq(e.t - last), ...e.bytes); last = e.t; }
    // The rule for both rhythm channels: always play, never follow the chord.
    const ctab = (ch, name) => [ch, ...text(name), ch, 0, 0x0F, 0xFF, 0x07, 0xFF, 0xFF, 0xFF, 0xFF, 0, 2, 1, 0, 0, 0, 127, 1, 0];
    const casm = chunk('CASM', chunk('CSEG', [...chunk('Sdec', text(names.join(','))), ...chunk('Ctab', ctab(8, 'Rhythm1 ')), ...chunk('Ctab', ctab(9, 'Rhythm2 '))]));
    return Uint8Array.from([...chunk('MThd', [...u16(0), ...u16(1), ...u16(PPQ)]), ...chunk('MTrk', trk), ...casm]);
  }

  // A plain, uncompressed zip.
  const zip = (filename, data) => zipAll([[filename, data]]);
  function zipAll(files) {
    const l16 = n => [n & 255, n >> 8 & 255], l32 = n => [n & 255, n >>> 8 & 255, n >>> 16 & 255, n >>> 24 & 255], d = new Date(), out = [], dir = []; let at = 0, size = 0; const push = b => { out.push(b); at += b.length; };
    for (const [filename, data] of files) {
      let crc = -1; for (const b of data) { crc ^= b; for (let k = 0; k < 8; k++) crc = crc >>> 1 ^ (crc & 1 ? 0xEDB88320 : 0); } crc = ~crc >>> 0; const fn = text(filename);
      const head = [...l16(20), ...l16(0), ...l16(0), ...l16(d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1), ...l16(d.getFullYear() - 1980 << 9 | d.getMonth() + 1 << 5 | d.getDate()), ...l32(crc), ...l32(data.length), ...l32(data.length), ...l16(fn.length), ...l16(0)];
      dir.push(...[0x50, 0x4B, 1, 2, ...l16(20), ...head, ...l16(0), ...l16(0), ...l16(0), ...l32(0), ...l32(at), ...fn]); push(Uint8Array.from([0x50, 0x4B, 3, 4, ...head, ...fn])); push(data);
    }
    const start = at; push(Uint8Array.from(dir)); push(Uint8Array.from([0x50, 0x4B, 5, 6, 0, 0, 0, 0, ...l16(files.length), ...l16(files.length), ...l32(dir.length), ...l32(start), 0, 0]));
    const all = new Uint8Array(at); for (const b of out) { all.set(b, size); size += b.length; } return all;
  }
  root.BeatStyle = { write, zip, zipAll, plain, ORDER, KITS, NOTES, SOUNDS, noteOf, partOf, kitOf, lands, HAIR, VOLUME };
})(globalThis);
