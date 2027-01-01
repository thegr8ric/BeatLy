/* BeatLy style writer: turns drum patterns into a Yamaha style file (SFF1).
   SFF1 is the older of Yamaha's two style formats. Newer keyboards convert it when they load it. */
(function (root) {
  'use strict';
  const PPQ = 480, NOTES = { chime: 84, crash: 49, ride: 51, open: 46, hat: 42, shaker: 82, tamb: 54, glass: 80, cowbell: 56, timbh: 65, timbl: 66, bongoh: 60, bongol: 61, congah: 63, congal: 64, congam: 62, clap: 39, rim: 37, tomh: 48, toml: 43, snare: 38, kick: 36 };
  // The kick sits alone on Rhythm 2 (channel 10), everything else on Rhythm 1 (channel 9), each with its own kit. A drum
  // borrowed from a third kit plays on part 3: channel 16, the second phrase part, set up as drums that never follow the
  // chord. The keyboard's own editor allows drum kits on the rhythm parts only, but plays files made this way. Like every
  // phrase part, it is heard once a chord is held.
  const partOf = (r, own) => (own && own[r]) || (r === 'kick' ? 2 : 1), kitOf = (n, st) => (n === 3 && st.kit3 != null ? st.kit3 : n === 2 && st.kit2 != null ? st.kit2 : st.kit) | 0, CHANNEL = { 1: 8, 2: 9, 3: 15 }, partsOf = st => [1, 2, ...(st.kit3 != null && Object.values(st.part || {}).includes(3) ? [3] : [])], kitFor = (r, st) => kitOf(partOf(r, st.part), st);
  const ORDER = ['Intro A', 'Intro B', 'Intro C', 'Main A', 'Main B', 'Main C', 'Main D', 'Fill In AA', 'Fill In BB', 'Fill In CC', 'Fill In DD', 'Fill In BA', 'Ending A', 'Ending B', 'Ending C'];
  // The PSR-SX600's drum kits, from its data list: bank 127 and these programs. Kits from 86 up are its own. A keyboard without
  // one plays another kit in its place.
  const KITS = [['Standard', 0], ['Standard 2', 1], ['Real', 91], ['Acoustic', 89], ['Studio', 86], ['Power', 87], ['Power 2', 88], ['Rock live', 90], ['Rock', 16], ['Room', 8], ['Hit', 4], ['Jazz', 32], ['Brush', 40], ['Orchestra', 48], ['Break', 57], ['Electro', 24], ['Analog', 25], ['Dance', 27], ['House', 60], ['Analog T8', 58], ['Analog T9', 59],
    // Percussion kits sit in bank 126, marked here by adding 256. Their keys are laid out differently, see PERC.
    ['African', 307], ['Latin', 299], ['Cuban', 296], ['Indian', 370], ['Chinese', 380]];
  // Kits good for single sounds, but not for a whole beat: some usual drums are missing from them.
  const EXTRA = [['Chinese mix', 127], ['Hip hop', 56]], ALL = [...KITS, ...EXTRA], KN = root.BeatKits;
  const isPerc = kit => kit >= 256, bank = kit => [isPerc(kit) ? 126 : 127, kit & 127];
  const T6 = [[41, 'Floor tom L'], [43, 'Floor tom H'], [45, 'Low tom'], [47, 'Mid tom L'], [48, 'Mid tom H'], [50, 'High tom']], HANDS = [[66, 'Timbale L'], [65, 'Timbale H'], [64, 'Conga L'], [63, 'Conga H'], [62, 'Conga mute'], [61, 'Bongo L'], [60, 'Bongo H']], DRUMS = [...T6, ...HANDS, [14, 'Surdo open'], [13, 'Surdo mute']];
  // Every key of a drum kit that can play each drum.
  const SOUNDS = {
    kick: [[36, 'Kick'], [35, 'Tight'], [33, 'Soft'], [14, 'Surdo open']], snare: [[38, 'Snare'], [40, 'Tight'], [31, 'Soft'], [34, 'Open rim'], [29, 'Roll'], [27, 'Brush slap'], [25, 'Brush tap'], [28, 'Brush tap swirl']],
    rim: [[32, 'Sticks'], [75, 'Claves'], [30, 'Castanet'], [37, 'Side stick'], [34, 'Open rim']], tomh: DRUMS, toml: DRUMS,
    hat: [[42, 'Closed'], [44, 'Pedal']], open: [[46, 'Open'], [44, 'Pedal'], [55, 'Splash']], ride: [[51, 'Ride'], [59, 'Ride 2'], [53, 'Cup'], [52, 'Chinese']], crash: [[49, 'Crash'], [57, 'Crash 2'], [55, 'Splash'], [52, 'Chinese']],
    clap: [[39, 'Hand clap'], [19, 'Finger snap'], [16, 'Whip slap']], shaker: [[82, 'Shaker'], [70, 'Maracas'], [69, 'Cabasa'], [73, 'Guiro short'], [74, 'Guiro long']], tamb: [[54, 'Tambourine'], [83, 'Jingle bells']],
    cowbell: [[56, 'Cowbell'], [67, 'Agogo H'], [68, 'Agogo L'], [76, 'Wood block H'], [77, 'Wood block L'], [75, 'Claves'], [58, 'Vibraslap']], timbh: [[65, 'Timbale H'], [66, 'Timbale L'], [60, 'Bongo H'], [63, 'Conga H']], timbl: [[66, 'Timbale L'], [65, 'Timbale H'], [61, 'Bongo L'], [14, 'Surdo open'], [13, 'Surdo mute']],
    bongoh: [[60, 'Bongo H'], [61, 'Bongo L'], [65, 'Timbale H']], bongol: [[61, 'Bongo L'], [60, 'Bongo H'], [66, 'Timbale L']], congah: [[63, 'Open'], [62, 'Mute'], [64, 'Low'], [60, 'Bongo H']], congal: [[64, 'Low'], [63, 'High'], [62, 'Mute'], [61, 'Bongo L'], [14, 'Surdo open']], congam: [[62, 'Mute'], [63, 'Open'], [60, 'Bongo H'], [61, 'Bongo L']],
    chime: [[84, 'Chimes'], [81, 'Triangle'], [80, 'Triangle mute'], [83, 'Jingle bells']], glass: [[80, 'Triangle mute'], [81, 'Triangle'], [53, 'Ride cup']] };
  // The one kit with real glass, and its two keys. Other kits' nearest sounds stand in.
  const GLASS = { kit: 58, keys: [[67, 'Glass H'], [68, 'Glass L']] };
  // Where a kit has its own sound on a key, its own name for it.
  const OWN = {
    1: { 31: 'Soft 2', 34: 'Open rim high', 36: 'Short', 38: 'Short', 40: 'Tight high' },
    4: { 31: 'Electro', 33: 'Tight low', 34: 'Short snare', 35: 'Wet', 36: 'Tight high', 37: 'Light stick', 38: 'Ambient', 40: 'Tight 2', 41: 'Hybrid 1', 43: 'Hybrid 2', 45: 'Hybrid 3', 47: 'Hybrid 4', 48: 'Hybrid 5', 50: 'Hybrid 6' },
    8: { 34: 'Pitched rim', 37: 'Ambient stick', 38: 'Snappy', 40: 'Tight snappy', 41: 'Room 1', 43: 'Room 2', 45: 'Room 3', 47: 'Room 4', 48: 'Room 5', 50: 'Room 6' },
    16: { 31: 'Noisy', 35: 'Kick 2', 36: 'Gate', 38: 'Rock', 40: 'Rock tight', 41: 'Rock 1', 43: 'Rock 2', 45: 'Rock 3', 47: 'Rock 4', 48: 'Rock 5', 50: 'Rock 6' },
    24: { 31: 'Snappy', 33: 'Kick 3', 35: 'Gate 2', 36: 'Gate', 38: 'Noisy 2', 40: 'Noisy 3', 41: 'Electro 1', 43: 'Electro 2', 45: 'Electro 3', 47: 'Electro 4', 48: 'Electro 5', 50: 'Electro 6' },
    25: { 31: 'Noisy 4', 33: 'Kick 3', 35: 'Short', 36: 'Heavy', 37: 'Analog stick', 38: 'Analog', 40: 'Analog 2', 41: 'Analog 1', 43: 'Analog 2', 45: 'Analog 3', 47: 'Analog 4', 48: 'Analog 5', 50: 'Analog 6' },
    27: { 25: 'Analog 3', 27: 'Analog 4', 31: 'Techno', 32: 'Dance', 33: 'Techno Q', 34: 'Gated rim', 35: 'Techno low', 36: 'Techno', 37: 'Analog stick', 38: 'Clap snare', 39: 'Dance clap', 40: 'Dry', 54: 'Analog', 41: 'Dance 1', 43: 'Dance 2', 45: 'Dance 3', 47: 'Dance 4', 48: 'Dance 5', 50: 'Dance 6' },
    32: { 31: 'Jazz high', 36: 'Jazz', 37: 'Light stick', 38: 'Jazz low', 40: 'Jazz mid' },
    40: { 31: 'Brush slap 2', 36: 'Jazz', 37: 'Light stick', 38: 'Brush slap 3', 40: 'Brush tap 2', 41: 'Brush 1', 43: 'Brush 2', 45: 'Brush 3', 47: 'Brush 4', 48: 'Brush 5', 50: 'Brush 6' },
    48: { 33: 'Soft 2', 35: 'Gran cassa', 36: 'Gran cassa mute', 38: 'Band', 40: 'Band 2', 49: 'Hand cymbal', 57: 'Hand cymbal 2' },
    58: { 67: 'Glass H', 68: 'Glass L' },
    57: { 25: 'Hip', 26: 'Lo-fi', 27: 'Clappy', 28: 'Ludwig', 29: 'Rock roll', 30: 'Gate', 31: 'Mid', 32: 'Break rim', 33: 'Heavy', 34: 'Hip rim 4', 35: 'Break 2', 36: 'Break 1', 37: 'Hip rim 1', 38: 'Break 3', 39: 'Break 1', 40: 'Break 2', 41: 'Break 1', 43: 'Break 2', 45: 'Break 3', 47: 'Break 4', 48: 'Break 5', 50: 'Break 6' },
    60: { 25: 'T8 rim', 26: 'T8 5', 27: 'Hand clap', 28: 'Garage low', 29: 'Roll', 30: 'T9 3', 31: 'T8 1', 32: 'T9 5', 33: 'T9 1', 34: 'T9 gate', 35: 'T9 2', 36: 'T9 5', 37: 'T9 rim', 38: 'T9 1', 39: 'T9 clap', 40: 'T9 2', 54: 'Hit', 41: 'T9 1', 43: 'T9 2', 45: 'T9 3', 47: 'T9 4', 48: 'T9 5', 50: 'T9 6' },
    86: { 31: 'Studio 2', 33: 'Ambience high', 35: 'Ambience low', 36: 'Studio', 38: 'Studio mid', 40: 'Studio low' },
    87: { 31: 'Soft power', 33: 'Ambient', 34: 'Power rim', 35: 'Power open', 36: 'Power mute', 37: 'Power stick', 38: 'Power 1', 39: 'Power clap', 40: 'Rough', 41: 'Power 1', 43: 'Power 2', 45: 'Power 3', 47: 'Power 4', 48: 'Power 5', 50: 'Power 6' },
    88: { 31: 'Soft power 2', 33: 'Ambient', 34: 'Power rim 2', 35: 'Power open', 36: 'Power mute', 37: 'Power stick', 38: 'Power 2', 39: 'Power clap', 40: 'Loose', 41: 'Power 1', 43: 'Power 2', 45: 'Power 3', 47: 'Power 4', 48: 'Power 5', 50: 'Power 6' },
    89: { 29: 'Acoustic roll', 31: 'Soft acoustic', 33: 'Soft acoustic', 34: 'Acoustic rim', 35: 'Mute acoustic', 36: 'Open acoustic', 37: 'Acoustic stick', 38: 'Acoustic', 39: 'Power clap', 40: 'Rough acoustic', 41: 'Acoustic 1', 43: 'Acoustic 2', 45: 'Acoustic 3', 47: 'Acoustic 4', 48: 'Acoustic 5', 50: 'Acoustic 6' },
    90: { 29: 'Rock roll', 31: 'Soft rock', 33: 'Soft rock', 34: 'Rock rim', 35: 'Rock 1', 36: 'Rock 2', 37: 'Rock stick', 38: 'Rock', 40: 'Dry rock', 41: 'Rock 1', 43: 'Rock 2', 45: 'Rock 3', 47: 'Rock 4', 48: 'Rock 5', 50: 'Rock 6' },
    91: { 29: 'Rock roll', 31: 'Tight', 33: 'Genuine', 34: 'Real rim', 35: 'Real 1', 36: 'Real 2', 37: 'Real stick', 38: 'Real 1', 40: 'Real 2', 41: 'Real 1', 43: 'Real 2', 45: 'Real 3', 47: 'Real 4', 48: 'Real 5', 50: 'Real 6' }
  };
  // The two percussion kits: which of their sounds play each drum. Drums missing here can't be played by that kit.
  const PERC = {
    307: { congah: [[71, 'Baby talking open'], [53, 'Baby open 1'], [55, 'Baby open 2'], [57, 'Baby open snap'], [54, 'Baby roll'], [60, 'Baby scoop up'], [64, 'Baby scoop down']], congam: [[67, 'Baby muted'], [69, 'Baby semi damped'], [49, 'Baby dead']],
      congal: [[22, 'Mother talking open'], [21, 'Mother slap'], [33, 'Mother muted'], [31, 'Mother semi damped'], [35, 'Mother pitch 1'], [38, 'Mother pitch 4'], [41, 'Mother pitch 7'], [44, 'Mother pitch 10'], [47, 'Mother pitch 13'], [24, 'Mother scoop up'], [28, 'Mother scoop down'], [23, 'Mother roll']],
      bongoh: [[84, 'Bata open 1'], [85, 'Bata open 2'], [88, 'Bata slap'], [83, 'Bata left slap'], [86, 'Bata damped']], bongol: [[74, 'Bembe open'], [72, 'Bembe mute'], [73, 'Bembe dead'], [77, 'Bembe snap mute'], [79, 'Bembe snap open']],
      shaker: [[17, 'Shekere hit'], [13, 'Shekere left'], [15, 'Shekere right'], [20, 'Shekere 2 hit'], [18, 'Shekere 2 left'], [19, 'Shekere 2 right'], [91, 'Shekere 3 hit'], [89, 'Shekere 3 left'], [90, 'Shekere 3 right']], tamb: [[76, 'Bembe shekere'], [58, 'Front bells'], [59, 'Rear bells']],
      cowbell: [[75, 'Agogo black 1'], [78, 'Agogo black 2'], [80, 'Agogo black 3'], [82, 'Agogo silver 1'], [81, 'Agogo silver 2']] },
    299: { glass: [[81, 'Triangle mute'], [82, 'Triangle']], congam: [[22, 'Tip'], [23, 'Heel'], [25, 'Mute']], congah: [[24, 'Open'], [26, 'Slap open'], [27, 'Slap'], [28, 'Slap mute']], congal: [[31, 'Open'], [29, 'Tip'], [30, 'Heel'], [32, 'Mute'], [33, 'Slap open'], [34, 'Slap'], [35, 'Slide']],
      bongoh: [[36, 'Open'], [37, 'Open three finger'], [38, 'Rim'], [39, 'Tip'], [40, 'Heel'], [41, 'Slap']], bongol: [[42, 'Open'], [43, 'Open three finger'], [44, 'Rim'], [45, 'Tip'], [46, 'Heel'], [47, 'Slap']], timbh: [[54, 'Timbale H'], [59, 'Paila H']], timbl: [[48, 'Timbale L'], [53, 'Paila L'], [13, 'Cajon low'], [14, 'Cajon slap'], [15, 'Cajon tip']],
      rim: [[16, 'Claves high'], [17, 'Claves low'], [21, 'Castanet'], [15, 'Cajon tip']], clap: [[18, 'Hand clap'], [20, 'Finger snap']], cowbell: [[60, 'Cowbell'], [61, 'Cowbell 1'], [62, 'Cowbell 2'], [63, 'Cowbell 3']], chime: [[84, 'Chimes'], [82, 'Triangle'], [81, 'Triangle mute']], shaker: [[73, 'Shaker'], [72, 'Maracas'], [74, 'Cabasa'], [79, 'Shekere']], tamb: [[68, 'Tambourine'], [19, 'Pandeiro']] },
    370: { glass: [[69, 'Manjira close'], [68, 'Manjira open']], kick: [[31, 'Dhol open'], [24, 'Baya ge'], [57, 'Mridangam low']], snare: [[32, 'Dhol slap'], [34, 'Dhol open slap'], [82, 'Thavil slap']], rim: [[36, 'Dandia short'], [37, 'Dandia long'], [39, 'Chipri'], [18, 'Dafli rim'], [50, 'Dhol rim']], clap: [[15, 'Hand clap'], [38, 'Chutki snap']], tomh: [[45, 'Dholak open'], [81, 'Thavil open']], toml: [[48, 'Dhol 2 open'], [19, 'Duff open']],
      hat: [[69, 'Manjira close'], [71, 'Jhanji close']], open: [[68, 'Manjira open'], [70, 'Jhanji open']], tamb: [[84, 'Khartaal'], [58, 'Chimta']], congah: [[28, 'Tabla na'], [29, 'Tabla tin'], [40, 'Khanjira open']], congal: [[26, 'Baya ghe'], [65, 'Khol open']], congam: [[41, 'Khanjira slap'], [27, 'Baya ka'], [42, 'Khanjira mute']], bongoh: [[60, 'Dholki high'], [63, 'Dholki slap']], bongol: [[62, 'Dholki low'], [64, 'Dholki slide']] },
    380: { glass: [[51, 'Finger bell'], [50, 'Qing']], kick: [[26, 'Da gu loud'], [24, 'Da gu soft']], snare: [[59, 'Ban gu'], [61, 'Ban gu roll']], rim: [[60, 'Ban'], [58, 'Bang zi'], [56, 'Mu yu high'], [55, 'Mu yu mid'], [53, 'Mu yu low'], [25, 'Da gu rim']], tomh: [[35, 'Pai gu 1'], [34, 'Pai gu 2 high'], [33, 'Pai gu 2']], toml: [[29, 'Pai gu 4'], [30, 'Pai gu 4 high'], [31, 'Pai gu 3'], [32, 'Pai gu 3 high']],
      crash: [[43, 'Da cha'], [45, 'Zhong cha'], [47, 'Xiao cha'], [52, 'Big luo']], cowbell: [[36, 'Luo high'], [48, 'Mang luo low']], chime: [[50, 'Qing'], [51, 'Finger bell']], congam: [[27, 'Da gu hand']] } };
  { const { congah, congal, congam, bongoh, bongol } = PERC[299]; PERC[296] = { congah, congal, congam, bongoh, bongol, timbh: [[54, 'Timbale H'], [59, 'Paila H']], timbl: [[48, 'Timbale L'], [53, 'Paila L']], cowbell: PERC[299].cowbell, tamb: [[68, 'Tambourine']], shaker: [[73, 'Shaker'], [72, 'Maracas'], [74, 'Cabasa']], rim: [[38, 'Bongo rim'], [44, 'Bongo rim L']] }; }
  // The sounds a kit offers for a drum, and the key that plays it: the one chosen, or the kit's usual one.
  const KIND = { kick: /kick|bass$|zap/i, snare: /snare/i, clap: /clap|snap/i, cowbell: /cowbell/i, congah: /conga/i, congal: /conga/i, congam: /conga/i, shaker: /shaker/i, tamb: /tamb/i, chime: /chime|triangle|bells/i, glass: /glass|triangle/i, rim: /rim/i }, own = (k, kit, r) => (OWN[kit] || {})[k] && !(r === 'clap' && k !== 39);
  const choices = (r, kit) => { if (r === 'glass' && kit === GLASS.kit) return GLASS.keys; if (isPerc(kit)) return (PERC[kit] || {})[r] || []; const m = KN.keys(kit), mix = EXTRA.some(k => k[1] === kit), l = (SOUNDS[r] || []).filter(([k]) => !mix || !KN.differs(kit, k) || (KIND[r] || /./).test(m[k])).map(([k, n]) => [k, own(k, kit, r) ? OWN[kit][k] : KN.differs(kit, k) && mix ? m[k] : n]); return l; };
  // Any drum can also borrow any other sound of a kit. Its hits stay as they are.
  const every = kit => { const l = Object.entries(KN.keys(kit)).map(([k, n]) => [+k, n]); return l.length ? l : Object.values(PERC[kit] || {}).flat(); };
  // The cymbal a roll ends on belongs to the next bar's one, but the next part must not repeat it every time round. So it is
  // written a hair before the bar line, a few thousandths of a second, and rings over it.
  const lands = (s, r, i) => !!s.land && r === 'crash' && i === s.grid.crash.length - 1, HAIR = 5;
  const noteOf = (r, own, kit) => { const k = own && own[r]; if (k != null && (!isPerc(kit) || every(kit).some(c => c[0] === k))) return k; const l = choices(r, kit); return !isPerc(kit) && (!l.length || l.some(c => c[0] === NOTES[r])) ? NOTES[r] : l.length ? l[0][0] : null; };
  const DEEP = 4, ringing = bpm => Math.max(1, Math.min(1.4, 72 / bpm)); // semitones down for the congas; how many times longer the chimes ring
  const VOLUME = 90; // the middle of what keyboards ship with: styles converted at full volume are known to come out too loud
  const nrpn = ([ch, key, what, v]) => [[99, what], [98, key], [6, v], [99, 127], [98, 127]].map(([c, x]) => [0xB0 | ch, c, x]);
  const text = s => Array.from(s, c => c.charCodeAt(0) & 127), u32 = n => [n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255], u16 = n => [n >> 8 & 255, n & 255];
  const chunk = (id, data) => [...text(id), ...u32(data.length), ...data];
  const vlq = n => { const o = [n & 127]; while (n >>= 7) o.unshift(n & 127 | 128); return o; };
  const meta = (type, data) => [255, type, ...vlq(data.length), ...data], sysex = d => [0xF0, ...vlq(d.length + 1), ...d, 0xF7];
  const plain = (s, n) => s.normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n).trim();

  // How single drums are set up on the keyboard: [channel, key, what (23 how fast it fades, 24 pitch), value].
  function tuned(style, unit = style.unit || 1) {
    const set = [], long = ringing(style.bpm / (unit === 1.5 ? unit : 1)); for (const n of [1, 2]) { const kit = kitOf(n, style), ch = 7 + n; if (isPerc(kit)) continue; if (kit !== 56) for (const k of [62, 63, 64]) set.push([ch, k, 24, 64 - DEEP]); if (long > 1 && !KN.differs(kit, 84)) set.push([ch, 84, 24, 64 - Math.round(12 * Math.log2(long))], [ch, 84, 23, 64 - Math.round(60 * (long - 1))]); }
    return set;
  }

  /* style: {name, bpm (quarter notes a minute), meter (beats in a bar), unit (quarter notes in a beat), sub, kit (Rhythm 1), kit2 (Rhythm 2, the same when left out), volume, part: {clap: 1}, sounds: {tomh: 63}, sections: {'Main A': {bars, grid: {kick: [velocity per step]}}}} */
  function write(style) {
    const unit = style.unit || 1, bar = style.meter * unit * PPQ, step = unit * PPQ / style.sub, sign = unit === 1.5 ? [style.meter * 3, 3, 36, 8] : unit === .5 ? [style.meter, 3, 12, 8] : [style.meter, 2, 24, 8], ev = [], add = (t, rank, bytes) => ev.push({ t, rank, i: ev.length, bytes });
    const name = plain(style.name, 24) || 'BeatLy', us = Math.round(6e7 / style.bpm), names = ORDER.filter(n => style.sections[n]);
    // Bar 1 is setup only.
    add(0, 0, meta(0x58, sign)); add(0, 0, meta(0x51, [us >> 16 & 255, us >> 8 & 255, us & 255]));
    add(0, 0, meta(6, text('SFF1'))); add(0, 0, meta(3, text(name))); add(0, 0, meta(6, text('SInt')));
    add(0, 0, sysex([0x7E, 0x7F, 0x09, 0x01])); add(120, 0, sysex([0x43, 0x10, 0x4C, 0, 0, 0x7E, 0]));
    // Every part here is a drum kit. Only channel 10 is one by default, so the others are told to be.
    const parts = partsOf(style); parts.forEach((part, n) => {
      const ch = CHANNEL[part], set = [3, 2, 1][n];
      add(240 + n * 10, 0, sysex([0x43, 0x10, 0x4C, 8, ch, 7, set]));
      [[0xB0, 0, bank(kitOf(part, style))[0]], [0xB0, 32, 0], [0xC0, bank(kitOf(part, style))[1]], [0xB0, 7, style.volume || VOLUME], [0xB0, 10, 64], [0xB0, 11, 127], [0xB0, 91, 24], [0xB0, 93, 0]].forEach((m, i) => add(480 + n * 120 + i * 10, 0, [m[0] | ch, ...m.slice(1)]));
    });
    // The keyboard's congas sit high, so the kits tune their three keys down. Percussion kits have low drums of their own.
    // The chimes ring longer the slower the song is: played lower, which stretches the sweep, and fading later.
    const set = tuned(style, unit);
    set.forEach((q, k) => nrpn(q).forEach((m, i) => add(900 + k * 25 + i * 5, 0, m)));
    let at = bar;
    for (const n of names) {
      const s = style.sections[n], len = s.bars * bar, taken = new Map(); add(at, 1, meta(6, text(n)));
      for (const r in NOTES) { const ch = CHANNEL[partOf(r, style.part)], key = noteOf(r, style.sounds, kitFor(r, style)); if (key != null) root.BeatEngine.notes(s, r, style.sub, s.swing ?? style.swing ?? 0).forEach(({ at: b, v, i }) => {
        const t = lands(s, r, i) ? len - HAIR : Math.round(b * unit * PPQ); if (t >= len) return; const same = ch + '/' + key + '/' + t, was = taken.get(same); if (was) { was.bytes[2] = Math.max(was.bytes[2], Math.min(127, Math.round(v))); return; }
        add(at + t, 2, [0x90 | ch, key, Math.max(1, Math.min(127, Math.round(v)))]); taken.set(same, ev[ev.length - 1]); add(Math.min(at + t + Math.min(step, 120) - 10, at + len - 1), 0, [0x80 | ch, key, 64]);
      }); }
      at += len;
    }
    add(at, 9, meta(0x2F, []));
    ev.sort((a, b) => a.t - b.t || a.rank - b.rank || a.i - b.i);
    const trk = []; let last = 0; for (const e of ev) { trk.push(...vlq(e.t - last), ...e.bytes); last = e.t; }
    // The rule for every channel: always play, never follow the chord.
    const ctab = (ch, name) => [ch, ...text(name), ch, 0, 0x0F, 0xFF, 0x07, 0xFF, 0xFF, 0xFF, 0xFF, 0, 2, 1, 0, 0, 0, 127, 1, 0];
    const casm = chunk('CASM', chunk('CSEG', [...chunk('Sdec', text(names.join(','))), ...parts.flatMap(p => chunk('Ctab', ctab(CHANNEL[p], ['Rhythm1 ', 'Rhythm2 ', 'Phrase2 '][p - 1])))]));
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
  // Whether a key is the very same sound on two kits: most kits share their percussion.
  const same = (a, b, key) => a === b || !isPerc(a) && !isPerc(b) && !(OWN[a] || {})[key] && !(OWN[b] || {})[key] && !KN.differs(a, key) && !KN.differs(b, key);
  root.BeatStyle = { GLASS, ringing, tuned, nrpn, write, zip, zipAll, plain, ORDER, KITS, EXTRA, ALL, every, NOTES, SOUNDS, PERC, choices, isPerc, bank, noteOf, partOf, partsOf, CHANNEL, same, kitOf, kitFor, lands, HAIR, VOLUME };
})(globalThis);
