{
  const $ = id => document.getElementById(id), all = (q, r = document) => r.querySelectorAll(q), E = BeatEngine, Y = BeatStyle, hosted = !!window.claude?.use, calm = matchMedia('(prefers-reduced-motion:reduce)'), desk = matchMedia('(min-width:760px)'), shell = window.beatly || null;
  const draw = root => all('[data-icon]', root).forEach(e => { e.innerHTML = Icons[e.dataset.icon]; e.setAttribute('aria-hidden', 'true'); });
  const NAMES = { chime: 'Chimes', shaker: 'Shaker', tamb: 'Tambourine', glass: 'Glass', cowbell: 'Cowbell', timbh: 'High timbale', timbl: 'Low timbale', bongoh: 'High bongo', bongol: 'Low bongo', congah: 'High conga', congal: 'Low conga', congam: 'Conga slap', clap: 'Clap', rim: 'Rim', crash: 'Crash', ride: 'Ride', open: 'Open hat', hat: 'Closed hat', tomh: 'High tom', toml: 'Low tom', snare: 'Snare', kick: 'Kick' };
  // Laid out like the keyboard's own buttons: each fill sits under its main, and each ending under its intro.
  const TABS = { 'Intro A': 'Intro A', 'Intro B': 'Intro B', 'Intro C': 'Intro C', 'Main A': 'Main A', 'Main B': 'Main B', 'Main C': 'Main C', 'Main D': 'Main D', 'Fill In BA': 'Break', 'Fill In AA': 'Fill A', 'Fill In BB': 'Fill B', 'Fill In CC': 'Fill C', 'Fill In DD': 'Fill D', 'Ending A': 'End A', 'Ending B': 'End B', 'Ending C': 'End C' }, KEYS = Object.keys(TABS);
  const clone = o => JSON.parse(JSON.stringify(o)), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), time = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
  const again = (el, c) => { el.classList.remove(c); void el.offsetWidth; el.classList.add(c); };

  // ---------- state ----------
  let st, buffer = null, peaks = null, undo = [], redo = [], clip = null, mode = 'drums', worker = null, job = 0, busy = false, page = 0, touched = 0, loading = false, heard = null, two = false;
  function example() {
    const two = (o, sub = 4) => { const g = E.blank(32); for (const r in o) [...(o[r] + o[r]).slice(0, 32)].forEach((c, i) => { g[r][i] = c === '.' ? 0 : E.LEVEL[r]; }); return g; };
    const main = (g, i) => ({ grid: two(g), bars: 2, from: 0, used: 0, origin: 'example' });
    const mains = [main({ hat: 'x...x...x...x...', kick: 'X.......X.......', snare: '....x.......x...' }), main({ hat: 'x.x.x.x.x.x.x.x.', kick: 'X.....x.X.......', snare: '....X.......X...' }), main({ ride: 'x.x.x.x.x.x.x.x.', kick: 'X.....x.X.x.....', snare: '....X.......X...' }), main({ open: '..x...x...x...x.', hat: 'x...x...x...x...', kick: 'X..x..x.X.x...x.', snare: '....X.......X...' })];
    const s = E.finish({ mains, fg: [] }, [], 16, 4, 4).sections; E.long(s, { bars: [] }, 4, 4); E.ends(s, 4, 4); for (const k in s) s[k].origin = 'example';
    return { v: 1, long: 1, file: '', dur: 0, name: 'Example beat', bpm: 112, kit: 0, sub: 4, meter: 4, unit: 1, time: '4/4', shift: 0, tracked: 112, clarity: 1, bars: [], sections: s, tab: 'Main B' };
  }
  const volume = st => { let v = st.volume; if (!v) try { v = +localStorage.getItem('beatly-volume'); } catch { } return v || Y.VOLUME; };
  const steps = () => st.meter * st.sub, sec = () => st.sections[st.tab];
  // Heard bars are kept as small whole numbers, so the whole project fits in the browser's own storage.
  const pack = song => song.bars.map(b => ({ t0: +b.t0.toFixed(3), t1: +b.t1.toFixed(3), soft: Object.fromEntries(E.ROWS.map(r => [r, Array.from(b.soft[r], v => Math.round(v * 100) / 100)])), ...(b.soft.three ? { three: true } : {}) }));
  // Songs and edits stay in this browser. Without storage the app still works, it just forgets.
  const db = (() => {
    const open = new Promise(ok => { try { const r = indexedDB.open('beatly', 2); r.onupgradeneeded = () => { for (const n of ['songs', 'files', 'grooves', 'fixes']) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, { keyPath: 'id' }); }; r.onsuccess = () => ok(r.result); r.onerror = r.onblocked = () => ok(null); } catch { ok(null); } });
    const run = (store, how, fn) => open.then(d => d && new Promise(ok => { try { const t = d.transaction(store, how), q = fn(t.objectStore(store)); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => ok(null); } catch { ok(null); } }));
    return { put: (s, v) => run(s, 'readwrite', o => o.put(v)), get: (s, id) => run(s, 'readonly', o => o.get(id)), all: s => run(s, 'readonly', o => o.getAll()).then(r => r || []), del: (s, id) => run(s, 'readwrite', o => o.delete(id)) };
  })();
  let keepT; const keep = () => { clearTimeout(keepT); keepT = setTimeout(() => { if (st) try { localStorage.setItem('beatly', JSON.stringify(st)); } catch { } if (st && st.id) db.put('songs', { id: st.id, at: Date.now(), st }).then(songs); }, 300); window.claude?.hot?.snapshot(() => st || {}); };
  const good = s => s && s.v === 1 && KEYS.includes(s.tab) && s.sections && s.sections[s.tab] && Array.isArray(s.bars) && !!ended(whole(s));
  // Songs saved before the main parts had eight bars get them once, after the bars they have.
  // Songs saved before every main part had an intro and an ending of its own get the missing ones. Edits stay, in both versions of the beat.
  const ended = s => { if (s.style || s.long && KEYS.every(k => s.sections[k])) return s; const kept = s.kept && s.kept.of === sum(s.sections); for (const l of [s.sections, s.exact, s.kept?.sections]) if (l) { if (!s.long) E.long(l, l === (s.exact || s.sections) ? s : { bars: [] }, s.sub, s.meter); E.ends(l, s.sub, s.meter); } if (!s.long && s.swaps?.main) s.swaps.main = s.swaps.main.map(m => E.filled(whole({ sections: { m } }).sections.m, s, s.sub, s.meter)); s.long = 1; if (kept) s.kept.of = sum(s.sections); return s; };
  // Songs saved before BeatLy knew every drum get empty rows for the new ones.
  const whole = s => { s.unit = s.unit || 1; s.time = s.time || s.meter + '/4'; for (const l of [s.sections, s.exact, s.kept?.sections]) for (const k in l) for (const q of [l[k], l[k].before?.s]) if (q) for (const r of E.ROWS) q.grid[r] = q.grid[r] || q.grid.kick.map(() => 0); return s; };
  // Percussion only takes up space when this song has it.
  // Drums most songs don't use get a row when the song has them, or when they are added.
  const EXTRA = ['congah', 'congal', 'congam', 'bongoh', 'bongol', 'timbh', 'timbl', 'shaker', 'tamb', 'chime', 'glass', 'cowbell', 'clap'], has = (s, r) => s.grid[r].some(Boolean) || Object.values(s.odd?.[r] || {}).some(l => l.some(Boolean)), played = r => Object.values(st.sections).some(s => has(s, r)), shown1 = r => !EXTRA.includes(r) || (st.rows || []).includes(r) || played(r), rows = () => E.ROWS.filter(shown1);
  const view = v => { if (v === 'edit' && document.body.dataset.view !== 'edit') again($('edit'), 'in'); document.body.dataset.view = v; $('hello').inert = v === 'edit'; $('edit').inert = v !== 'edit'; $('begin').inert = v !== 'start'; hero(v !== 'edit'); };

  // ---------- small parts ----------
  let toastT; function say(text, label, fn, stay) { const t = $('toast'), b = t.lastElementChild, over = document.querySelector('dialog[open]'); (over || document.body).append(t); /* a message must lie on top of an open sheet to be read and tapped */ if (over) over.addEventListener('close', () => document.body.append(t), { once: true }); t.firstElementChild.textContent = text; b.hidden = !label; b.textContent = label || ''; b.onclick = () => { t.classList.remove('on'); fn(); }; t.classList.add('on'); clearTimeout(toastT); if (!stay) toastT = setTimeout(() => t.classList.remove('on'), label ? 6000 : 2600); }
  // Walks through the steps BeatLy wasn't certain about, nearest part first. Moving on means the last one was right.
  // A correction in a part taken from the song also teaches BeatLy, as long as it's about something it could have misheard.
  let mind = null;
  function teach(r, i, y) {
    const s = sec(), b = s.from + Math.floor(i / steps()), k = i % steps(), heard = st.bars[b]?.soft[r]?.[k]; if (s.origin !== 'song' || !mind || heard == null || heard < .06 || heard > .96 || off(r)) return; const at = (b * steps() + k) * mind.h; if (mind.data.length < at + mind.h) return;
    db.put('fixes', { id: [st.id, st.sub, st.meter, st.shift, r, b, k].join('|'), at: Date.now(), model: BeatModel.id, drum: r, y: y ? 1 : 0, kit: st.match?.heard, scale: mind.scale, x: mind.data.slice(at, at + mind.h) });
  }
  let looked = null;
  function look() {
    if (looked && looked.st === st) { const [k, r, i] = looked.at; const d = st.sections[k]?.doubt; if (d?.[r]?.includes(i)) { if (k === st.tab) teach(r, i, sec().grid[r][i]); d[r] = d[r].filter(q => q !== i); if (!d[r].length) delete d[r]; } } looked = null; const l = unsure(); if (!l.length) { section(false); keep(); return say('All checked'); }
    const next = l.find(q => q[0] === st.tab) || l[0], [k, r, i] = next; looked = { st, at: next }; const move = k !== st.tab; if (move) { st.tab = k; page = 0; } section(move); if (move) carry(); const p = Math.floor(i / steps()); if (lead(p) !== lead(page)) turn(p); const c = cells[r]?.[i]; if (c) { all('.look').forEach(q => q.classList.remove('look')); c.classList.add('look'); c.tabIndex = 0; c.focus({ preventScroll: true }); if (!playing) { ready(); hit(r, E.LEVEL[r]); } } keep();
  }
  const buzz = n => { try { navigator.vibrate?.(n); } catch { } };
  function slide(tray) { const on = tray.querySelector('[aria-selected=true],[aria-pressed=true]'); let t = tray.querySelector('.thumb'); if (!on || !on.offsetWidth) return; const fresh = !t; if (fresh) { t = document.createElement('div'); t.className = 'thumb'; t.style.transition = 'none'; tray.append(t); } t.style.width = on.offsetWidth + 'px'; t.style.height = on.offsetHeight + 'px'; t.style.transform = `translate(${on.offsetLeft}px,${on.offsetTop}px)`; if (fresh) { void t.offsetWidth; t.style.transition = ''; } }
  const press = (tray, test) => { all('button', tray).forEach(b => b.setAttribute('aria-pressed', test(b))); slide(tray); };
  // In a computer window the panels stay open at the sides; in a small one they are sheets.
  const SIDES = [['moreS', 'p2'], ['timeS', 'p1'], ['saveS', 'p3'], ['songS', 'left']], homes = new Map();
  function dock() {
    for (const [d, p] of SIDES) { if (desk.matches) { if ($(d).open) $(d).close(); if (!homes.has(d)) homes.set(d, [...$(d).children].filter(e => !e.matches('.grab') && !(d === 'moreS' && e.matches('h2')))); homes.get(d).forEach(e => $(e.dataset.dock || p).append(e)); } else homes.get(d)?.forEach(e => $(d).append(e)); }
  }
  dock(); desk.addEventListener('change', () => { dock(); if (st) render(false); });
  function sheet(d) { if (desk.matches) { dispatchEvent(new Event('beatly-settings')); return again($(SIDES.find(s => s[0] === d.id)[1]), 'wink'); } d.showModal(); all('.tray', d).forEach(slide); }
  all('dialog').forEach(d => {
    d.addEventListener('click', e => { if (e.target === d) { const r = d.getBoundingClientRect(); if (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right) d.close(); } });
    d.querySelector('[data-shut]').onclick = () => d.close();
  });

  // ---------- first screen ----------
  const HERO = { hat: 'x.x.x.x.x.x.x.x.', snare: '....x.......x...', kick: 'x.....x.x.x.....' }; let heroT, heroI = 0;
  $('hero').innerHTML = Object.entries(HERO).map(([r, p]) => `<div><i data-icon="${r}"></i>${[...p].map(c => `<b${c === 'x' ? ' class="x"' : ''}></b>`).join('')}</div>`).join('');
  function hero(on) { clearInterval(heroT); if (!on || calm.matches) return; heroT = setInterval(() => { if (document.hidden) return; const i = heroI++ % 16; for (const d of $('hero').children) { all('.on', d).forEach(b => b.classList.remove('on')); const b = d.children[i + 1]; if (b.className.includes('x')) { b.classList.add('on'); again(d.firstElementChild, 'hit'); } } }, 134); }
  // While it listens, the same steps fill up from left to right.
  let shown = 0; function progress(text, p) { $('what').textContent = text; shown = p ? Math.max(shown, p) : 0; $('pct').textContent = Math.round(shown * 100) + '%'; for (const d of $('hero').children) [...d.children].slice(1).forEach((b, i) => b.classList.toggle('got', b.classList.contains('x') && i < shown * 16)); $('load').style.opacity = p > 0 && p < 1 ? 1 : 0; $('load').style.transform = `scaleX(${shown})`; }

  // ---------- drawing ----------
  $('tabs').innerHTML = KEYS.map(k => `<button role="tab" data-tab="${k}">${TABS[k]}</button>`).join('');
  draw(document);
  let cells = {}, odds = [], xs = [], cw = 0;
  function render(pop = true) {
    $('title').textContent = st.file ? st.file.replace(/\.[^.]+$/, '') : 'Demo'; tempo(); $('name').value = st.name; label();
    $('again').hidden = !!buffer || !!st.style; $('band').hidden = !!st.style; $('right').classList.toggle('styled', !!st.style); $('again').lastElementChild.textContent = st.file ? (loading ? 'Loading song' : 'Reopen song') : 'Open song or style'; $('again').disabled = loading; $('wave').style.visibility = buffer ? '' : 'hidden';
    $('byPart').disabled = st.unit !== 1; all('#feel button').forEach(b => { b.disabled = st.unit !== 1; }); $('sign').textContent = st.time; $('vol').textContent = volume(st); $('found').textContent = st.found || st.bpm; const m = st.shift > st.meter ? st.shift - st.meter * 2 : st.shift; $('moved').textContent = m ? (m > 0 ? '+' : '−') + Math.abs(m) / 2 : '0';
    voices(); section(pop); speeds();
  }
  // Under the song: how fast the band plays, part by part. A tap plays the style at that speed.
  function speeds() {
    const every = [5, 10, 15, 30, 60, 120, 300].find(s => s / st.dur * $('band').clientWidth > 56) || 600; $('times').replaceChildren(...!st.style && buffer ? Array.from({ length: Math.ceil(st.dur / every) }, (_, i) => { const e = document.createElement('span'); e.textContent = time(i * every); e.style.left = i * every / st.dur * 100 + '%'; return e; }) : []);
    const l = !st.style && buffer && st.tempos || [], w = $('band').clientWidth; $('band').classList.toggle('paced', l.length > 1); $('pace').replaceChildren(...l.map((q, i) => {
      const b = document.createElement('button'), end = i + 1 < l.length ? l[i + 1].t0 : st.dur, x0 = i ? q.t0 : 0, wide = (end - x0) / st.dur * w - 9, slow = l.length > 1 && q.bpm < st.found * .98, word = l.length < 2 || !q.held ? '' : slow ? 'Slow ' : 'Fast '; b.style.left = x0 / st.dur * 100 + '%'; b.style.width = `calc(${(end - x0) / st.dur * 100}%)`;
      b.className = (q.held ? '' : 'loose ') + (slow || !q.held || l.length < 2 ? '' : 'fast'); b.textContent = !q.held ? '' : wide > 74 ? word + q.bpm : wide > 38 ? q.bpm : ''; b.title = q.held ? `${word}${q.bpm}, from ${time(x0)}` : `Loose timing, from ${time(x0)}`; b.setAttribute('aria-label', b.title); b.disabled = !q.held; b.onclick = () => faster(q.bpm - st.bpm); return b;
    })); placed();
  }
  const placed = () => { const p = songPart(), l = st.tempos || []; [...$('pace').children].forEach((b, i) => b.classList.toggle('on', l.length > 1 && !!p && p.t0 >= (i ? l[i].t0 : 0) - .1 && (i + 1 === l.length || p.t0 < l[i + 1].t0 - .1))); };
  const tempo = () => { $('meta').textContent = st.style ? 'Style' : st.file ? time(st.dur) : st.bars.length ? '' : 'No song yet'; $('bpm').textContent = st.bpm; };
  // A part's own feel, which can differ from the song's, or both when its drums mix them. Hits on the beat fit either.
  const feelOf = (s, q = st) => { const own = q.sub === 4 ? 'Straight' : 'Triplet', main = E.ROWS.some(r => s.grid[r].some((v, i) => v && i % q.sub)), l = Object.values(s.odd || {}).flatMap(o => Object.values(o)).filter(o => o.some((v, k) => v && k)).map(o => o.length === 4 ? 'Straight' : 'Triplet'), all = new Set(main ? [own, ...l] : l.length ? l : [s.feel ? s.feel === 4 ? 'Straight' : 'Triplet' : own]); return all.size > 1 ? 'Straight and triplet' : [...all][0]; };
  // Gives every beat of a part the same feel, on empty rows too, so new hits land on it.
  const even = (s, n, q = st) => { for (const r of E.ROWS) for (let b = 0; b < s.bars * q.meter; b++) if (n !== 3 || s.odd?.[r]?.[b]?.length !== 6) E.turn(s, r, b, n, q.sub); s.feel = n; return s; };
  const lined = (s, q = st) => { const n = { Straight: 4, Triplet: 3 }[feelOf(s, q)]; return n && n !== q.sub && q.unit === 1 ? even(s, n, q) : s; };
  const lineAll = q => { for (const k in q.sections) lined(q.sections[k], q); return q; };
  const status = () => { const s = sec(); feelLit(); $('feelName').textContent = TABS[st.tab] + ' feel'; $('stat').replaceChildren(...[TABS[st.tab], s.bars + (s.bars > 1 ? ' bars' : ' bar'), st.time, feelOf(s), st.style ? 'Style' : st.file ? time(st.dur) : 'Demo'].map(t => { const e = document.createElement('span'); e.textContent = t; return e; })); };
  function section(pop = true) {
    const s = sec(), n = s.bars * steps(), sub = st.sub; page = Math.min(page, s.bars - 1);
    two = $('view').clientWidth >= 480; $('board').classList.toggle('two', two);
    all('[data-tab]').forEach(b => { b.disabled = !st.sections[b.dataset.tab]; const on = b.dataset.tab === st.tab; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; }); slide($('tabs'));
    const R = rows(); if ($('lanes').dataset.rows !== R.join()) { $('lanes').dataset.rows = R.join(); $('board').style.setProperty('--rows', R.length); $('lanes').innerHTML = R.map(r => `<div class="lane" data-row="${r}"><button data-lane="${r}" aria-label="${NAMES[r]}"><i data-icon="${r}"></i><span>${NAMES[r]}</span></button><button class="to" data-to="${r}" aria-haspopup="menu" aria-label="${NAMES[r]}: copy, change or sound" title="Copy, change or sound"><i data-icon="Down"></i></button><input type="range" class="vol" data-vol="${r}" min="10" max="150" step="5" aria-label="${NAMES[r]} volume"><button class="part" data-part="${r}"></button></div>`).join(''); draw($('lanes')); }
    // Twelve columns to a beat, so a drum can have four, three or six cells in it while its neighbours have others.
    let html = ''; const cell = (r, row, n, k, what, x) => `<button class="cell" data-r="${r}" ${what} tabindex="-1" style="--x:${x};grid-row:${row + 2};grid-column:${k * 12 / n + 1}/span ${12 / n}"></button>`;
    for (let b = 0; b < s.bars; b++) { html += '<div class="barp">'; for (let q = 0; q < st.meter; q++) { const at = b * st.meter + q; html += '<div class="beat">'; R.forEach((r, row) => { const odd = s.odd?.[r]?.[at]; if (odd) odd.forEach((_, k) => { html += cell(r, row, odd.length, k, `data-b="${at}" data-k="${k}"`, Math.round((at + k / odd.length) * sub)); }); else for (let k = 0; k < sub; k++) html += cell(r, row, sub, k, `data-i="${at * sub + k}"`, at * sub + k); }); html += '</div>'; } html += '</div>'; }
    const t = $('track'); t.innerHTML = html + '<div id="head"></div>'; t.classList.toggle('single', s.bars === 1); cells = {}; odds = []; for (const r of R) cells[r] = []; all('.cell', t).forEach(c => { if (c.dataset.b == null) cells[c.dataset.r][c.dataset.i] = c; else { c.classList.add('odd'); odds.push(c); } paint(c); }); t.classList.toggle('even', !!odds.length && !t.querySelector('.cell:not(.odd)')); t.querySelector('.cell').tabIndex = 0;
    if (pop) again(t, 'pop'); else t.classList.remove('pop');
    $('pages').className = 'tray' + (s.bars === 1 ? ' one' : s.bars > 4 ? ' many short' : s.bars > 2 ? ' many' : ''); $('pages').style.setProperty('--n', s.bars); $('pages').innerHTML = Array.from({ length: s.bars }, (_, i) => `<button data-page="${i}" aria-label="Bar ${i + 1}">${s.bars > 4 ? '' : 'Bar '}${i + 1}</button>`).join(''); turn(page); measure();
    const src = s.origin === 'song' && st.bars.length; $('origin').textContent = src ? 'Bar ' + (s.from + 1) : st.style ? 'Style' : st.file ? 'Added' : 'Demo'; $('origin').classList.toggle('alone', !st.bars.length); $('prev').hidden = $('next').hidden = !st.bars.length; $('swap').hidden = !swaps().length; $('prev').disabled = src && s.from <= 0; $('next').disabled = s.from >= st.bars.length - s.bars;
    size(); lanes(); parts(); faders(); buttons(); all('#mode button').forEach(b => { b.disabled = b.dataset.mode !== 'drums' && !songPart(); }); press($('mode'), b => b.dataset.mode === effMode()); $('feelOf').hidden = !!st.style; press($('feelOf'), b => !!b.dataset.free === !!st.free); glide(); placed();
    $('pos').textContent = lead(page) + 1 + '.1'; status();
  }
  const unsure = () => { const l = []; for (const k of KEYS) { const d = st.sections[k]?.origin === 'song' && st.sections[k].doubt; if (d) for (const r of E.ROWS) if (d[r] && !off(r)) for (const i of d[r]) l.push([k, r, i]); } return l; };
  const buttons = () => { const n = unsure().length; $('doubts').hidden = !n; $('doubts').lastElementChild.textContent = n; $('doubts').title = 'Unsure hits'; $('doubts').setAttribute('aria-label', n + ' unsure hits. Show the next one'); $('undo').disabled = !undo.length; $('redo').disabled = !redo.length; $('paste').disabled = !clip; };
  function measure() { const t = $('track'), L = [...all('.beat', t)]; if (!L.length) return; const o = t.getBoundingClientRect().left; xs = []; for (const b of L) { const q = b.getBoundingClientRect(); for (let k = 0; k < st.sub; k++) xs.push(q.left - o + k * q.width / st.sub); } cw = L[0].getBoundingClientRect().width / st.sub; $('head').style.width = cw + 'px'; }
  // A wide window shows two bars side by side, a narrow one shows one.
  const lead = p => two ? p - p % 2 : p;
  function turn(p) { page = p; $('track').style.transform = two ? `translateX(${-lead(p) * 50}%)` : `translateX(${-p * 100}%)`; press($('pages'), b => +b.dataset.page === p); }
  // A cell is a step of the main grid, or one of the evenly spaced hits of a beat with its own feel.
  const oddOf = c => sec().odd[c.dataset.r][c.dataset.b], valueOf = c => c.dataset.b == null ? sec().grid[c.dataset.r][c.dataset.i] : oddOf(c)[c.dataset.k], placeOf = c => c.dataset.b == null ? c.dataset.i / st.sub : +c.dataset.b + c.dataset.k / oddOf(c).length, rowOf = r => [...all(`.cell[data-r="${r}"]`, $('track'))];
  function paint(c) {
    const v = valueOf(c), i = +c.dataset.i; c.style.setProperty('--c', v ? clamp(100 - (v - 20) * .95, 0, 78) + '%' : '100%'); c.classList.toggle('h', !!v); c.classList.toggle('doubt', !!sec().doubt?.[c.dataset.r]?.includes(i));
    c.setAttribute('aria-label', `${NAMES[c.dataset.r]}, bar ${1 + Math.floor(placeOf(c) / st.meter)} beat ${1 + Math.floor(placeOf(c) % st.meter)} step ${1 + (c.dataset.b == null ? i % st.sub : +c.dataset.k)}, ${!v ? 'off' : v < 75 ? 'soft' : v < 108 ? 'normal' : 'loud'}`);
  }
  // The song strip. Bars grow in when a song opens, and the marked part glides to its new place.
  let grow = 1, mk = null, colors = null, waveRAF = 0;
  function drawWave(pos) {
    const c = $('wave'); if (!buffer || !peaks) return; const w = c.clientWidth, h = c.clientHeight, d = devicePixelRatio || 1; if (!w) return; if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); }
    if (!colors) { const g = n => { c.style.color = `var(--${n})`; return getComputedStyle(c).color; }; colors = [g('faint'), g('accent'), g('ink')]; }
    const x = c.getContext('2d'), n = Math.floor((w + 1) / 3); x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, w, h);
    if (mk) { x.fillStyle = colors[1]; x.globalAlpha = .13; x.fillRect(mk.a / st.dur * w, 0, Math.max(2, (mk.b - mk.a) / st.dur * w), h); x.globalAlpha = 1; }
    for (const hot of [0, 1]) { x.fillStyle = colors[hot]; x.beginPath(); for (let i = 0; i < n; i++) { const t = (i + .5) / n * st.dur, on = mk && t >= mk.a - st.dur / n * .6 && t <= mk.b + st.dur / n * .6; if (!!on !== !!hot) continue; const a = Math.floor(i / n * peaks.length), b = Math.max(a + 1, Math.floor((i + 1) / n * peaks.length)); let m = 0; for (let k = a; k < b; k++) m = Math.max(m, peaks[k]); const g = clamp(grow * 1.6 - i / n * .6, 0, 1), bh = Math.max(1, m * (h - 8) * (1 - Math.pow(1 - g, 3))); x.rect(i * 3, (h - bh) / 2, 2, bh); } x.fill(); }
    if (pos != null) { x.fillStyle = colors[2]; x.beginPath(); x.rect(pos / st.dur * w - .75, 0, 1.5, h); x.fill(); }
  }
  function glide() { cancelAnimationFrame(waveRAF); if (!buffer) return; const p = songPart(), from = mk, t0 = performance.now(); const f = now => { const k = calm.matches ? 1 : clamp((now - t0) / 320, 0, 1), e = 1 - Math.pow(1 - k, 3); mk = p ? { a: from ? from.a + (p.t0 - from.a) * e : p.t0, b: from ? from.b + (p.t1 - from.b) * e : p.t1 } : null; if (grow < 1) grow = calm.matches ? 1 : Math.min(1, grow + .028); if (!playing) drawWave(); if (k < 1 || grow < 1) waveRAF = requestAnimationFrame(f); }; waveRAF = requestAnimationFrame(f); }

  // ---------- listening ----------
  function engine() {
    if (worker) return worker;
    const code = $('engine').textContent + ';let S;onmessage=e=>{const{x,opts,id}=e.data;try{let song;if(x){const r=BeatEngine.listen(x,opts,p=>postMessage({id,p}));S=r.S;song=r.song}else song=BeatEngine.arrange(S,opts,p=>postMessage({id,p}));postMessage({id,song})}catch(err){postMessage({id,error:String(err)})}}';
    worker = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))); return worker;
  }
  // One song at a time: later ones wait their turn.
  let line = Promise.resolve(); const listen = (...a) => line = line.catch(() => { }).then(() => hearing(...a));
  function hearing(x, opts, quietly) {
    return new Promise((ok, no) => { const id = ++job, w = engine(); w.onerror = no; w.onmessage = e => { if (e.data.id !== id) return; if (e.data.p != null) { if (!quietly) progress(e.data.p < .7 ? 'Listening' : 'Finding the drums', .12 + .86 * e.data.p); } else if (e.data.error) no(e.data.error); else ok(e.data.song); }; if (typeof x === 'function') try { x = x(); } catch (e) { return no(e); } w.postMessage({ x, opts, id }, x ? [x.buffer] : []); });
  }
  const late = s => st.sub === 3 ? 0 : s.swing ?? st.swing ?? 0;
  const EAR = 21; // goes up when the converter hears better, so older songs can be offered another listen
  const put = song => { Object.assign(st, facts(song)); delete st.kept; if (!st.free) lineAll(st); if (st.free) { st.exact = st.sections; st.sections = perform(); } }, facts = song => ({ ear: EAR, found: Math.round(song.bpm), bpm: Math.round(song.bpm), tempos: song.tempos.map(q => ({ t0: q.t0, t1: q.t1, bpm: Math.round(q.bpm), held: q.held })), sub: song.sub, mixed: song.mixed, meter: song.meter, unit: song.unit, time: song.time, swing: song.swing, swaps: song.swaps, shift: song.shift, tracked: song.tracked, clarity: song.clarity, bars: pack(song), detail: song.detail, sections: song.sections });
  const pickFile = () => { ready(); all('dialog[open]').forEach(d => d.close()); $('file').click(); };
  const decode = async f => new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, E.SR).decodeAudioData(await f.arrayBuffer());
  const mono = buf => { const x = new Float32Array(buf.length); for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < x.length; i++) x[i] += d[i] / buf.numberOfChannels; } return x; };
  const outline = buf => { const x = buf.getChannelData(0), pk = new Float32Array(1200); let top = 0; for (let i = 0; i < x.length; i += 7) { const k = Math.floor(i / x.length * 1200), v = Math.abs(x[i]); if (v > pk[k]) pk[k] = v; if (v > top) top = v; } for (let k = 0; k < 1200; k++) pk[k] /= top || 1; return pk; };
  const fresh = () => { for (const k in asked) delete asked[k]; undo = []; redo = []; clip = null; page = 0; mk = null; grow = 0; };
  const isStyle = f => /\.(sty|prs|sst|pcs|bcs|fps)$/i.test(f.name), isSong = f => /\.(mp3|flac)$/i.test(f.name) || /^audio\//.test(f.type);
  // One file opens on the screen. Several are worked through one after the other and wait in the list.
  let queue = [];
  async function openAll(files) {
    const list = [...files].filter(f => isSong(f) || isStyle(f)); if (!list.length) return files.length && say('Use MP3, FLAC or STY'); if (list.length === 1 && !queue.length) return open(list[0]);
    const idle = !queue.length; queue.push(...list.map(file => ({ file }))); songs(); if (!idle) return; const total = () => done1 + queue.length; let done1 = 0, bad = 0, first = !st;
    while (queue.length) { const q = queue[0]; say(`Song ${done1 + 1} of ${total()}`, 0, 0, true); try { if (await quiet(q.file, first)) first = false; else bad++; } catch (e) { console.error(e); bad++; } queue.shift(); done1++; await songs(); }
    say(bad ? `${done1 - bad} ready, ${bad} couldn’t be read` : done1 + ' ready');
  }
  // Listens to a song without leaving the one on the screen.
  async function quiet(file, show) {
    const id = file.name + '|' + file.size, old = await db.get('songs', id); if (old && good(old.st) && (old.st.ear || 1) >= EAR) { if (show) await load(old.st, file); return true; }
    let made, mind; if (isStyle(file)) made = await fromStyle(file, id); else { while (busy) await new Promise(r => setTimeout(r, 200)); const buf = await decode(file); if (buf.duration < 8 || buf.duration > 2400) return false; const song = await listen(mono(buf), await opts(), true); if (!song || !song.bars.length) return false; heard = id; mind = song.mind; made = record(song, id, file, buf.duration); }
    await db.put('files', { id, file, mind }); await db.put('songs', { id, at: Date.now(), st: made }); if (show) await load(made, file); return true;
  }
  // The keyboard shows 24 letters. A longer "Artist - Song" keeps the song, cut between words.
  const shortName = t => { t = Y.plain(t, 200).trim(); if (t.length > 24 && / - /.test(t)) t = t.split(' - ').pop().trim() || t; if (t.length > 24) { const c = t.slice(0, 25).replace(/\s+\S*$/, ''); t = c.length <= 24 ? c : t.slice(0, 24); } return t || 'My style'; };
  const title = file => file.name.replace(/\.[^.]+$/, ''), opts = async () => ({ fixes: (await db.all('fixes')).filter(f => f.model === BeatModel.id).sort((a, b) => b.at - a.at).slice(0, 600) }), record = (song, id, file, dur) => lineAll(Object.assign(example(), facts(song), { kit: song.sounds.kit, sounds: { ...song.sounds.notes }, match: { kit: song.sounds.kit, notes: song.sounds.notes, heard: song.sounds.heard } }, { id, file: file.name, dur, name: shortName(title(file)), tab: 'Main B' }));
  // A style keeps everything but its drums: bass, chords and settings stay in the file and are saved back as they were.
  async function fromStyle(file, id) { const s = BeatOpen.read(await file.arrayBuffer()), sections = {}; for (const k of KEYS) if (s.sections[k]) sections[k] = s.sections[k]; const tab = ['Main B', 'Main A', ...KEYS].find(k => sections[k]); if (!tab) throw Error('no parts'); return { ...example(), ear: EAR, id, style: true, file: file.name, dur: 0, name: Y.plain(title(file), 24) || 'My style', bpm: s.bpm, found: s.bpm, tracked: s.bpm, kit: s.kit, kit2: s.kit2, sub: s.sub, meter: s.meter, unit: s.unit, time: s.time, volume: s.volume, part: s.part, sounds: s.sounds, bars: [], sections, tab, changed: [] }; }
  async function open(file, over) {
    if (!file || busy) return; const id = file.name + '|' + file.size, old = !over && await db.get('songs', id); if (old && good(old.st)) { await load(old.st, file); return (old.st.ear || 1) < EAR || say('Your edits are back', 'Start over', () => open(file, true)); }
    if (busy) return; stop(); all('dialog[open]').forEach(d => d.close()); busy = true; const prior = st; progress('Opening', 0); view('listen');
    const back = t => { busy = false; st = prior; view(st ? 'edit' : 'start'); progress('', 0); say(t, 'Open', pickFile); };
    try {
      if (isStyle(file)) { const s = await fromStyle(file, id); busy = false; await db.put('files', { id, file }); await load(s, file); if (s.volume) say('Match your songs to its volume', 'Match', () => matchTo(s.volume)); return; }
      const buf = await decode(file); if (buf.duration < 8) return back('That song is too short'); if (buf.duration > 2400) return back('That file is over 40 minutes');
      progress('Listening', .1); const song = await listen(mono(buf), await opts()); if (!song || !song.bars.length) return back('No steady beat found');
      clearTimeout(keepT); loading = false; st = record(song, id, file, buf.duration); buffer = buf; peaks = outline(buf); heard = id; fresh();
      progress('Done', 1); buzz(12); await new Promise(r => setTimeout(r, calm.matches ? 0 : 380)); busy = false; view('edit'); render(); keep(); progress('', 0); mind = song.mind; db.put('files', { id, file, mind }); ahead();
      if (st.clarity < .2) say('This beat is hard to hear', 'Fix timing', () => sheet($('timeS')));
    } catch (e) { console.error(e); heard = null; back(isStyle(file) ? 'Can’t read that style' : 'Can’t open that file'); }
  }
  // Brings back a song from the list, with its edits, without listening to it again.
  async function load(s, file) {
    if (busy) return;    stop(); all('dialog[open]').forEach(d => d.close()); if (st && st.id && st.id !== s.id) { clearTimeout(keepT); await db.put('songs', { id: st.id, at: Date.now(), st }); }
    st = s; buffer = peaks = null; fresh(); loading = !!s.id && !s.style; view('edit'); render(); keep(); if (!loading) return;
    try { const stored = await db.get('files', s.id); file = file || stored?.file; const buf = file && await decode(file); if (st !== s) return; loading = false; if (buf) { buffer = buf; peaks = outline(buf); } if (file) db.put('files', { id: s.id, file, mind: stored?.mind }); mind = stored?.mind; } catch (e) { console.error(e); if (st !== s) return; loading = false; }
    render(false); if (buffer && (s.ear || 1) < EAR) say('BeatLy hears better now', 'Listen again', () => open(file, true));
  }
  async function library() { if (await songs() && !desk.matches) sheet($('songS')); else pickFile(); }
  async function songs() {
    const list = (await db.all('songs')).filter(r => good(r.st)).sort((a, b) => a.st.file.localeCompare(b.st.file, undefined, { numeric: true }));
    $('songs').replaceChildren(...list.map(r => { const d = document.createElement('div'), title = r.st.file.replace(/\.[^.]+$/, ''); d.className = 'song' + (st && st.id === r.id ? ' on' : ''); d.innerHTML = '<button class="menu"><i data-icon="Wave"></i><span><b></b><small></small></span></button><button class="round"><i data-icon="Trash"></i></button>'; d.querySelector('b').textContent = title; d.querySelector('small').textContent = r.st.style ? `Style · ${r.st.bpm}` : `${time(r.st.dur)} · ${r.st.bpm}`; d.lastElementChild.setAttribute('aria-label', 'Remove ' + title); draw(d);
      d.firstElementChild.onclick = () => st && st.id === r.id ? $('songS').close() : load(r.st);
      d.lastElementChild.onclick = async () => { const f = await db.get('files', r.id); if (st && st.id === r.id) { stop(); clearTimeout(keepT); st = null; buffer = peaks = null; try { localStorage.removeItem('beatly'); } catch { } view('start'); } await db.del('songs', r.id); await db.del('files', r.id); await db.del('files', r.id + '#feels'); $('songS').close(); const left = list.find(q => q !== r); if (!st && left) load(left.st); else songs(); say(title + ' removed', 'Undo', async () => { if (f) await db.put('files', f); await db.put('songs', r); await load(r.st); }); }; return d; }));
    for (const q of queue) { if (list.some(r => r.id === q.file.name + '|' + q.file.size && r.st.ear >= EAR)) continue; const d = document.createElement('div'); d.className = 'song wait'; d.innerHTML = '<div class="menu"><i data-icon="Wave"></i><span><b></b><small>Waiting</small></span></div>'; d.querySelector('b').textContent = title(q.file); draw(d); $('songs').append(d); }
    $('saveAll').hidden = list.length < 2; all('.song .menu').forEach(b => { b.title = b.querySelector('b:not(.mini b)')?.textContent || ''; }); return list.length;
  }
  // ---------- kept beats ----------
  async function grooves() {
    const list = (await db.all('grooves')).sort((a, b) => b.at - a.at); $('beatsH').classList.toggle('none', !list.length);
    $('grooves').replaceChildren(...list.map(g => { const d = document.createElement('div'); d.className = 'song groove'; d.innerHTML = `<button class="menu"><span class="mini">${['hat', 'snare', 'kick'].map(r => Array.from({ length: 16 }, (_, i) => { const at = i * g.meter / 16, n = g.sub, hits = r => { const l = g.odd?.[r]?.[Math.floor(at)]; return l ? l[Math.floor(at % 1 * l.length)] : g.grid[r][Math.floor(at * n)]; }, on = r === 'hat' ? hits('hat') || hits('open') || hits('ride') : r === 'snare' ? hits('snare') || hits('clap') || hits('rim') : hits('kick'); return `<b${on ? ' class="x"' : ''}></b>`; }).join('')).join('')}</span><span><b></b></span></button><button class="round"><i data-icon="Trash"></i></button>`; d.querySelector('span b,span:last-child b').textContent = ''; d.querySelector('.menu>span:last-child>b').textContent = g.name; d.firstElementChild.setAttribute('aria-label', 'Use ' + g.name); d.lastElementChild.setAttribute('aria-label', 'Remove ' + g.name); draw(d);
      d.firstElementChild.onclick = () => { if (!st) return; if ((g.time || g.meter + '/4') !== st.time) return say(`That beat is in ${g.time || g.meter + '/4'}`); mark(); const s = sec(), n = steps(), per = g.meter * g.sub, o = E.blank(s.bars * n); for (const r of E.ROWS) (g.grid[r] || []).forEach((v, i) => { if (v) for (let b = Math.floor(i / per); b < s.bars; b += g.bars) o[r][b * n + Math.min(n - 1, Math.round(i % per * st.sub / g.sub))] = v; }); const made = st.sections[st.tab] = { grid: o, bars: s.bars, from: s.from, used: 0, origin: 'kept' }; for (const r in g.odd || {}) for (const b in g.odd[r]) for (let at = +b; at < s.bars * st.meter; at += g.bars * g.meter) beatOf(made, r, at, g.odd[r][b]); $('songS').close(); ready(); section(); carry(); done(); say(g.name + ' in ' + TABS[st.tab], 'Undo', () => swap(undo, redo)); };
      d.lastElementChild.onclick = async () => { await db.del('grooves', g.id); grooves(); say(g.name + ' removed', 'Undo', async () => { await db.put('grooves', g); grooves(); }); }; return d; }));
  }
  $('star').onclick = async () => { if (!st) return; const s = sec(); if (!E.ROWS.some(r => has(s, r))) return say('This part is empty'); const g = { id: Date.now() + '-' + Math.random().toString(36).slice(2, 7), at: Date.now(), name: `${st.file ? title({ name: st.file }) : 'Demo'}, ${TABS[st.tab]}`, meter: st.meter, time: st.time, sub: st.sub, bars: s.bars, grid: clone(s.grid), odd: s.odd && clone(s.odd) }; await db.put('grooves', g); $('star').firstElementChild.innerHTML = Icons.StarOn; again($('star'), 'hit'); setTimeout(() => { $('star').firstElementChild.innerHTML = Icons.Star; }, 900); await grooves(); say('Beat kept'); };
  async function retime(o) {
    if (busy || !buffer) return; const was = !!playing, before = clone(st), kept = 'own' in o ? [] : locks(); stop(); busy = true; all('#feel button,#beats button,#half,#dbl,#earlier,#later').forEach(b => { b.disabled = true; }); shown = 0; progress('', .05);
    try { const cold = heard !== st.id; heard = st.id; const song = await listen(cold ? mono(buffer) : null, { bpm: st.tracked, sub: st.mixed ? undefined : st.sub, own: !st.forced, time: st.time, shift: st.shift, ...o }); if (!song || !song.bars.length) say('That doesn’t fit this song'); else { put(song); await Promise.all([...new Set(kept.map(l => l[1]))].map(inFeel)); keepFeel(kept); if (o.own === false) st.forced = true; else if (o.own) delete st.forced; mind = song.mind; db.get('files', st.id).then(f => f && db.put('files', { ...f, mind: song.mind })); undo = []; redo = []; render(); keep(); if (was) start(); say(o.own && !st.mixed ? 'This song has one feel' : 'Timing changed', 'Undo', () => { stop(); st = before; render(); keep(); }); } } catch (e) { console.error(e); say('That doesn’t fit this song'); }
    busy = false; progress('', 0); all('#feel button,#beats button,#half,#dbl,#earlier,#later').forEach(b => { b.disabled = b.dataset.sub && st.unit !== 1; }); ahead();
  }

  // ---------- sound ----------
  let ac, playing = null; const kitBuf = {};
  /* BeatLy's own drums, one per key and kit, so a song's chosen sounds can be told apart here too. Their pitch follows
     the same table the converter picks from. */
  // How much the recorded cymbals are lifted to stand next to the drums the way they do in a band.
  const LIFT = { 42: 2.4, 44: 1.9, 46: 1.65, 51: 2.35, 59: 2.1 };
  const SKIN = { 60: [420, 20], 61: [300, 17], 62: [240, 42], 63: [230, 13], 64: [165, 11], 65: [330, 11], 66: [220, 9] };
  function voice(ac, key, kit, hard, long = 1) {
    const sr = ac.sampleRate, mk = (len, f) => { const b = ac.createBuffer(1, Math.ceil(len * sr), sr), d = b.getChannelData(0); let hp = 0, last = 0; const noise = c => { const n = Math.random() * 2 - 1; hp = c * (hp + n - last); last = n; return hp; }; for (let i = 0; i < d.length; i++) { const t = i / sr; d[i] = f(t, noise) * Math.min(1, (len - t) * 60); } return b; }, sin = p => Math.sin(2 * Math.PI * p), exp = Math.exp;
    // A recording where there is one: the kit's own, or the standard one, a little higher, lower or shorter from kit to kit.
    const set = { 16: 16, 87: 16, 88: 16, 90: 16, 24: 24, 27: 24, 60: 24, 25: 25, 56: 25, 32: 32, 91: 32, 40: 40, 48: 48, 8: 8, 86: 8 }[kit] ?? 0, tune = { 1: 1.07, 4: 1.1, 27: 1.14, 60: .93, 86: .95, 87: .96, 88: 1.04, 89: .97, 90: .92, 91: 1.05, 57: 1.12 }[kit] || 1;
    const play = (name, rate = 1, damp = 0, gain = 1) => { const q = BeatDrums.drum(name), x = q.data, step = q.rate / sr * rate, g = q.level * gain; return mk(Math.min(3, x.length / q.rate / rate), t => { const p = t * sr * step, i = p | 0, a = x[i] || 0; return (a + ((x[i + 1] || 0) - a) * (p - i)) * exp(-t * damp) * g; }); }, has = name => BeatDrums.drum(name);
    if (kit >= 256 || BeatKits.differs(kit, key) && !/^(8|16|24|25|32|40|48)$/.test(set) && !/^(Kick|Snare|Tom|.*Tom$|Hi-Hat|Crash|Ride)/.test(BeatKits.keys(kit)[key])) return kit === 307 ? hand(mk, key, kit, sin, exp) : named(BeatKits.keys(kit)[key] || '', mk, play, sin, exp) || hand(mk, key, kit, sin, exp);
    // Real congas, tuned a fourth apart. On the muted key a soft touch is the palm and a hard one is a slap.
    if (key === 63) return play('quinto', 220 / BeatDrums.pitch.quinto, 1, .7); if (key === 64) return play('conga', 1, 1, .75);
    if (key === 62) return hard ? both(mk, play('0/62', .72, 0, .8), play('quinto', 1.1, 26, .45)) : play('palm', 1, 4, .7);
    if (key === 84) return play('0/84', 1 / long);
    const metal = t => (sin(t * 3173) + sin(t * 4019 + 1.3) + sin(t * 4787 + 2.1) + sin(t * 5381 + .7) + sin(t * 6263 + 2.9) + sin(t * 7127 + 1.9) + sin(t * 8089 + .4) + sin(t * 9311 + 2.4)) / 8, bell = (a, b, d) => mk(.3, t => (Math.sign(sin(a * t)) + Math.sign(sin(b * t))) * .22 * exp(-t * d)), wood = (f, d) => mk(.12, (t, n) => sin(f * t) * exp(-t * d) * .8 + n(.5) * exp(-t * 300) * .2), shake = (c, up, d, len = .16) => mk(len, (t, n) => n(c) * Math.min(1, t * up) * exp(-t * d) * .9);
    if (key === 19 && !BeatKits.differs(kit, 19)) return play('snap'); if (key === 16 && !BeatKits.differs(kit, 16)) return play('whip'); if (key === 32 && !BeatKits.differs(kit, 32)) return play('0/31');
    const old = kit === 25 || kit === 56 || kit === 60, plug = kit === 24 || kit === 27, big = kit === 16 || kit === 87 || kit === 4, soft = kit === 32 || kit === 40, wet = kit === 8 || kit === 86;
    const kick = (f, d, click) => mk(old ? .7 : .45, (t, n) => sin(f * t + (plug ? 4.5 : 2.6) * (1 - exp(-t * (plug ? 55 : 38)))) * exp(-t * d) + n(.6) * exp(-t * 300) * click), K = [old ? 44 : plug ? 58 : soft ? 52 : big ? 46 : 47, old ? 5 : big ? 7 : soft ? 12 : 9, old ? .1 : big ? .6 : soft ? .18 : .4];
    // Recorded skins, tuned to the pitch asked for (Hz) and damped: high, dry and cracking, the way African church kits are tuned.
    const skin = (name, f, damp, len) => { const { data: x, rate } = BeatDrums.drum(name), step = f / BeatDrums.pitch[name] * rate / sr; return mk(len, (t, n) => { const p = t * sr * step, i = p | 0, a = x[i] || 0; return (a + ((x[i + 1] || 0) - a) * (p - i)) * exp(-t * damp) * .85; }); };
    const live = !old && !plug && kit !== 40 && kit !== 48, damp = big || kit === 90 ? 4 : wet ? 3 : kit === 1 ? 12 : 7;
    const snare = (f, d, c, body) => mk(.45, (t, n) => n(c) * exp(-t * d) * .75 + sin(f * t + .6 * (1 - exp(-t * 60))) * exp(-t * 26) * body), W = old ? [240, 24, .45, .5] : plug ? [205, 15, .6, .5] : big ? [180, 11, .7, .6] : wet ? [192, 10, .72, .5] : kit === 32 ? [205, 20, .78, .5] : [188, 17, .72, .55];
    if (live && E.TOMS[0][key]) { const f = E.TOMS[0][key] * 1.3 * tune; return skin(f > 165 ? 'high' : 'low', f, damp * .7, .5); }
    if (live && (key === 38 || key === 40 || key === 31)) return key === 31 ? skin('snare', 225 * tune, damp + 9, .25) : (kit === 32 || kit === 91 || kit === 86) && key === 38 ? play(kit === 86 ? '8/38' : '32/38', 1.12 * tune, damp * .5, 1.5) : key === 38 ? skin('snare', (big ? 215 : 232) * tune, damp, .36) : skin('crisp', (big ? 275 : 298) * tune, damp, .3);
    if (set === 24 && E.TOMS[0][key]) { const f = E.TOMS[24][key] * tune; return play(f > 230 ? '24/50' : '24/45', f / BeatDrums.pitch[f > 230 ? '24/50' : '24/45']); }
    if ((key === 36 || key === 35) && has(set + '/' + key)) return play(set + '/' + key, tune, 0, 1); if (key === 33 && set === 16) return play('16/36', tune * 1.05, 6, .8);
    if ((key === 38 || key === 40) && set && has(set + '/' + key)) return play(set + '/' + key, tune); if (key === 40 && set === 48) return play('48/38', 1.15);
    if (set === 25 && has('25/' + key)) return play('25/' + key, tune);
    if (key === 13 || key === 14) return mk(.9, (t, n) => sin(68 * t + .5 * (1 - exp(-t * 40))) * exp(-t * (key === 13 ? 13 : 4)) * .8 + n(.4) * exp(-t * 150) * .15);
    if (key === 29) return mk(.5, (t, n) => n(.7) * exp(-(t % .042) * 38) * exp(-t * 4) * .5); if (key === 27 || key === 25 || key === 28) return play('40/' + (key === 28 ? 40 : 38), key === 25 ? 1.2 : 1, key === 25 ? 14 : 3, .8);
    if (key === 30) return play('0/75', 1.25, 0, .8); if (key === 19 || key === 16) return play(key === 19 ? '0/75' : '0/39', key === 19 ? .8 : 1.3, key === 19 ? 0 : 10, .8);
    if (!E.TOMS[0][key] && key < 85 && key !== 36 && key !== 35 && key !== 33 && key !== 38 && key !== 40 && key !== 31 && has('0/' + key)) return play('0/' + key, /^(37|34|32|39|54|56)$/.test(key) ? tune : 1, 0, LIFT[key] || (key === 37 ? .85 : key > 61 && key < 65 ? .7 : 1));
    if (E.TOMS[0][key]) { const f = (E.TOMS[old ? 25 : plug ? 24 : 0])[key] * .97, d = old ? 7 : plug ? 10 : big || wet ? 6.5 : 8.5; return mk(.6, (t, n) => sin(f * t + (plug ? 30 : old ? 5 : 11) * (1 - exp(-t * 22)) * f / 110 * (old || plug ? .5 : 1)) * exp(-t * d) * .8 + n(.5) * exp(-t * 90) * (old || plug ? .05 : .2)); }
    if (SKIN[key]) { const [f, d] = SKIN[key]; return mk(.4, (t, n) => sin(f * t + 1.1 * (1 - exp(-t * 55))) * exp(-t * d) * .75 + n(.4) * exp(-t * 190) * .3); }
    switch (key) {
      // A church kick is short, and the beater is heard on it.
      case 36: return live ? both(mk, kick(K[0], K[1] * 1.5, K[2]), mk(.05, (t, n) => n(.35) * Math.min(1, t * 2000) * exp(-t * 170) * .3)) : kick(...K); case 35: return kick(K[0] * 1.08, K[1] * 1.7, K[2]); case 33: return kick(K[0], K[1] * 1.15, K[2] * .3);
      case 38: return kit === 40 ? mk(.4, (t, n) => n(.5) * Math.min(1, t * 90) * exp(-t * 11) * .6 + sin(200 * t) * exp(-t * 40) * .15) : snare(...W); case 40: return snare(W[0] * 1.35, W[1] * 1.35, W[2] * .85, W[3]); case 31: return snare(W[0] * .95, W[1] * 1.5, W[2], W[3] * .7);
      case 42: return mk(.09, (t, n) => (n(.25) * (old ? .4 : 1.1) + metal(t) * (old ? .5 : .12)) * exp(-t * 60) * .7); case 46: return mk(.5, (t, n) => (n(.25) * (old ? .4 : 1.1) + metal(t) * (old ? .5 : .12)) * exp(-t * 8) * .6);
      case 51: case 59: return mk(.8, (t, n) => (n(.12) * .8 + metal(t * (key === 59 ? 1.12 : 1)) * .12) * exp(-t * 9) * .8 + n(.3) * exp(-t * 120) * .2); case 53: return mk(.8, (t, n) => sin(1950 * t) * exp(-t * 7) * .3 + sin(3180 * t) * exp(-t * 9) * .2 + n(.2) * exp(-t * 30) * .2);
      case 49: case 57: return mk(1.6, (t, n) => (n(key === 57 ? .35 : .45) * .9 + metal(t) * .1) * exp(-t * 3) * .7); case 55: return mk(.7, (t, n) => (n(.3) * .9 + metal(t) * .1) * exp(-t * 8) * .7);
      case 39: return mk(.3, (t, n) => n(.55) * (t < .03 ? exp(-(t % .01) * 260) : exp(-(t - .03) * 20)) * .8); case 37: return mk(.08, (t, n) => (sin(1650 * t) * .16 + sin(480 * t) * .5 + n(.55) * .4) * exp(-t * 80)); case 34: return mk(.3, (t, n) => n(.7) * exp(-t * 18) * .6 + (sin(420 * t) + sin(1250 * t)) * .3 * exp(-t * 30));
      case 56: return bell(562, 845, 16); case 67: return bell(900, 1370, 14); case 68: return bell(670, 1010, 13); case 75: return wood(2450, 55); case 76: return wood(980, 60);
      case 82: return shake(.15, 60, 34); case 70: return shake(.12, 140, 60); case 69: return shake(.2, 45, 26); case 54: return mk(.25, (t, n) => (n(.15) * .5 + metal(t * 1.6) * .4) * exp(-t * 18) * .8);
    }
    return snare(...W);
  }
  /* Every other sound of the keyboard's kits, by its name: the nearest recording BeatLy has, or a drum shaped like it. It is a
     stand-in, close enough to choose by. The keyboard plays its own. */
  function named(name, mk, play, sin, exp) {
    const is = re => re.test(name), low = is(/ L\b|Low|Lo\b|Bass|\b4\b/), skin = (f, d, slap = .25, len = .7) => mk(len, (t, n) => sin(f * t + .8 * (1 - exp(-t * 60))) * exp(-t * d) * .7 + sin(f * 1.6 * t) * exp(-t * d * 2.6) * .2 + n(.45) * exp(-t * 200) * slap), ring = (f, d, len = 1.2) => mk(len, t => (sin(f * t) * .4 + sin(f * 2.76 * t) * .15 + sin(f * 5.4 * t) * .05) * exp(-t * d));
    if (is(/conga/i)) { if (is(/slap/i)) return low ? play('0/62', .55, 0, .8) : play('0/62', .72, 0, .9); if (is(/tip|heel|mute/i)) return play('palm', low ? .85 : 1.1, is(/mute/i) ? 14 : 4, .8); return low ? play('conga', 1, 1, .85) : play('quinto', 1.02, 1, .85); }
    if (is(/bongo/i)) return play(low ? '0/61' : '0/60', is(/slap|rim/i) ? 1.25 : 1, is(/slap|rim|tip|heel/i) ? 25 : 0, is(/tip|heel/i) ? .5 : 1);
    if (is(/timbale|paila/i)) return play(low ? '0/66' : '0/65', is(/paila/i) ? 1.4 : 1, is(/paila/i) ? 20 : 0);
    if (is(/snap|chutki/i)) return play('snap'); if (is(/whip/i)) return play('whip'); if (is(/clap/i)) return play('0/39', is(/hand|indian/i) ? 1 : 1.1); if (is(/cajon/i)) return is(/slap/i) ? play('snare', .9, 22, .7) : is(/tip/i) ? play('palm', 1.5, 20, .8) : skin(82, 14, .3, .4);
    if (is(/dandia|sticks?\b/i)) return play('0/31', is(/long/i) ? .8 : 1); if (is(/mu ?yu|wood block/i)) return play(is(/high/i) ? '0/76' : '0/77', /mid-high/i.test(name) ? 1.1 : /high/i.test(name) ? 1 : /mid-low/i.test(name) ? .8 : /mid/i.test(name) ? .9 : .65);
    if (is(/^ban\b(?! gu)|bang ?zi|clave|castanet|chipri|khartaal/i)) return play('0/75', is(/zi/i) ? .8 : is(/high/i) ? 1.05 : is(/castanet|chipri|khartaal/i) ? 1.3 : .9);
    if (is(/yun luo/i)) { const [, n, o] = name.match(/([A-G]#?)(\d)/), k = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].indexOf(n); return ring(440 * Math.pow(2, (k - 9) / 12 + o - 4), 4); }
    if (is(/cha\b|jhanji|zhongcha|xiaocha/i)) return play('0/52', is(/xiao/i) ? 1.5 : 1.2, is(/mute|close/i) ? 30 : 3, .9); if (is(/luo|gong/i)) return play('0/52', is(/xiao|high/i) ? .9 : .55, is(/mute/i) ? 25 : 2.5, .9); if (is(/finger bell|qing|manjira|mondira|bell/i)) return ring(2300, is(/clos/i) ? 40 : 5);
    if (is(/glass/i)) { const f = is(/ l$/i) ? 1480 : 2050; return mk(.7, (t, n) => (sin(f * t) * .42 * exp(-t * 11) + sin(f * 2.32 * t + .5) * .26 * exp(-t * 17) + sin(f * 4.25 * t + 1.1) * .12 * exp(-t * 30)) + n(.7) * exp(-t * 420) * .22); }
    if (is(/triangle/i)) return play(is(/mute/i) ? '0/80' : '0/81'); if (is(/chime|bell tree/i)) return play('0/84'); if (is(/maracas/i)) return play('0/70', 1); if (is(/cabasa|shekere/i)) return play('0/69'); if (is(/shaker/i)) return play('0/82'); if (is(/tambourine|pandeiro|chimta|jingle|sleigh/i)) return play(is(/sleigh|jingle/i) ? '0/83' : '0/54'); if (is(/cowbell/i)) return play('0/56', is(/high/i) ? 1.3 : is(/3/) ? .8 : 1); if (is(/guiro/i)) return play(is(/long/i) ? '0/74' : '0/73');
    const pai = name.match(/pai ?gu (\d|middle|low)/i); if (pai) return skin({ 1: 290, 2: 230, 3: 180, 4: 140, middle: 200, low: 140 }[pai[1].toLowerCase()] * (is(/high/i) ? 1.12 : 1), 8, .3); if (is(/ban ?gu/i)) return skin(520, 26, .8, .3); if (is(/da ?gu/i)) return skin(is(/rim/i) ? 420 : 78, is(/mute|hand|rim/i) ? 22 : 6, .35, 1);
    const f = is(/baya|thavil|dhol\b|low|lo\b|din\b/i) ? 110 : is(/tabla|mridangam|khanjira/i) ? 330 : is(/dholki hi/i) ? 300 : is(/dafli|duff|khol|dholak/i) ? 190 : 0; if (f) return skin(is(/rim|slap/i) ? f * 1.9 : f, is(/mute|short|ke\b|ka\b|clos/i) ? 30 : is(/slap|rim/i) ? 24 : 8, is(/slap|rim/i) ? .9 : .2);
    return null;
  }
  // The African percussion kit. A talking drum's pitch is squeezed up as it rings; the bata and bembe are plain skins.
  function hand(mk, key, kit, sin, exp) {
    const drum = (f, d, bend = 0, slap = .25, len = .6) => mk(len, (t, n) => sin(f * (t + bend * (t - (1 - exp(-t * 9)) / 9)) + .8 * (1 - exp(-t * 60))) * exp(-t * d) * .7 + sin(f * 1.6 * t) * exp(-t * d * 2.6) * .2 + n(.45) * exp(-t * 200) * slap), beads = (up, d, len = .22) => mk(len, (t, n) => n(.12) * Math.min(1, t * up) * exp(-t * d) * .8), iron = (f, d) => mk(.35, t => (sin(f * t) * .3 + sin(f * 2.71 * t) * .16 + sin(f * 5.2 * t) * .06) * exp(-t * d)), roll = f => mk(.6, (t, n) => sin(f * t) * exp(-(t % .055) * 22) * exp(-t * 3) * .6 + n(.4) * exp(-(t % .055) * 200) * .15);
    if (kit === 307) {
      if (key < 21 || key > 88) return beads(key % 3 ? 70 : 140, key === 17 || key === 20 || key === 91 ? 18 : 30); if (key >= 35 && key <= 47) return drum(105 * Math.pow(2, (key - 35) / 12), 7);
      const S = { 21: [150, 26, 0, .6], 22: [118, 7], 33: [120, 24], 31: [120, 14], 24: [105, 5, .5], 28: [165, 5, -.35], 71: [235, 10], 53: [215, 10], 55: [255, 10], 57: [265, 11, .2, .5], 67: [240, 30], 69: [240, 18], 49: [230, 40], 60: [205, 7, .6], 64: [310, 7, -.35], 84: [330, 14], 85: [280, 13], 88: [360, 32, 0, .8], 83: [300, 32, 0, .8], 86: [320, 30], 74: [135, 9], 72: [140, 28], 73: [135, 40], 77: [170, 30, 0, .7], 79: [165, 11, 0, .7] }[key];
      if (key === 23) return roll(118); if (key === 54) return roll(230); if (S) return drum(...S); if (key === 76) return beads(90, 22, .28); if (key === 58 || key === 59) return play2(mk, '0/83', key === 58 ? 1 : 1.15); return iron({ 75: 620, 78: 760, 80: 910, 82: 840, 81: 1040 }[key] || 700, 14);
    }
    const S = { 24: [230, 13], 22: [260, 38, 0, .4], 23: [170, 34], 25: [250, 34], 26: [300, 16, 0, .9], 27: [310, 34, 0, .9], 28: [320, 48, 0, .9], 31: [165, 11], 29: [190, 38, 0, .4], 30: [130, 34], 32: [175, 32], 33: [220, 16, 0, .9], 34: [225, 34, 0, .9], 35: [165, 8, .4], 36: [420, 20], 37: [415, 17], 38: [470, 30, 0, .7], 39: [440, 48, 0, .4], 40: [360, 44], 41: [480, 36, 0, .9], 42: [300, 17], 43: [295, 15], 44: [340, 28, 0, .7], 45: [320, 46, 0, .4], 46: [255, 42], 47: [345, 34, 0, .9], 54: [330, 11], 59: [380, 12], 48: [220, 9], 53: [260, 10], 13: [78, 13], 14: [210, 28, 0, 1], 15: [240, 46, 0, .7] }[key];
    if (S) return drum(...S); return play2(mk, { 16: '0/75', 17: '0/75', 21: '0/75', 18: '0/39', 20: '0/75', 60: '0/56', 84: '0/84', 82: '0/81', 81: '0/80' }[key] || '0/75', { 17: .85, 21: 1.25, 20: .8 }[key] || 1);
  }
  const both = (mk, a, b) => { const x = a.getChannelData(0), y = b.getChannelData(0), n = Math.max(x.length, y.length); let i = 0; return mk(n / a.sampleRate, () => (x[i] || 0) + (y[i++] || 0)); };
  const play2 = (mk, name, rate) => { const q = BeatDrums.drum(name), x = q.data; return mk(x.length / q.rate / rate, t => (x[t * q.rate * rate | 0] || 0) * q.level); };
  // The keyboard's own drums, over USB. While it is on, BeatLy sends notes and stays quiet itself.
  let port = null, access = null; const clock = t => performance.now() + Math.max(0, t - ac.currentTime) * 1000, keysOn = () => { const b = $('keys'); b.classList.toggle('on', !!port); b.setAttribute('aria-pressed', !!port); };
  const sendKit = () => { if (!port || !st) return; for (const n of Y.partsOf(st)) { const c = Y.CHANNEL[n]; for (const m of [...(n === 3 ? [[0xF0, 0x43, 0x10, 0x4C, 8, c, 7, 1, 0xF7]] : []), [0xB0 | c, 0, Y.bank(Y.kitOf(n, st))[0]], [0xB0 | c, 32, 0], [0xC0 | c, Y.bank(Y.kitOf(n, st))[1]], [0xB0 | c, 7, volume(st)]]) port.send(m); } for (const q of Y.tuned(st)) for (const m of Y.nrpn(q)) port.send(m); };
  const findKeys = () => { const l = [...access.outputs.values()].filter(o => o.state !== 'disconnected' && !/microsoft|wavetable|iac|through|network/i.test(o.name || '')); return l.find(o => /psr|sx\d|yamaha|genos|tyros|digital keyboard|dgx|cvp|e\d{3}/i.test(`${o.manufacturer} ${o.name}`)) || l[0] || null; };
  async function keyboard() {
    if (port) { port = null; keysOn(); return say('Playing here'); } if (!navigator.requestMIDIAccess) return say('Use BeatLy for Windows or Mac for this');
    try { access = access || await navigator.requestMIDIAccess(); access.onstatechange = () => { if (port && port.state === 'disconnected') { port = null; keysOn(); say('Keyboard unplugged'); } }; port = findKeys(); } catch (e) { console.error(e); port = null; return say('Can’t reach USB keyboards here'); }
    keysOn(); if (!port) return say('Connect the keyboard by USB', 'Try again', keyboard); ready(); sendKit(); say('Playing on ' + (port.name || 'your keyboard'));
  }
  const ready = () => { if (!ac) { ac = new (window.AudioContext || window.webkitAudioContext)(); } if (ac.state !== 'running') ac.resume(); };
  const kitFor = r => Y.kitFor(r, st), keyOf = r => Y.noteOf(r, st.sounds, kitFor(r)), sound = (key, kit, v) => { const hard = key === 62 && v >= 42, long = key === 84 ? Y.ringing(st.bpm / (st.unit === 1.5 ? 1.5 : 1)) : 1, id = kit + '/' + key + (hard ? '!' : '') + (long > 1 ? long : ''); return kitBuf[id] = kitBuf[id] || voice(ac, key, kit, hard, long); };
  // Each drum has its own volume, in percent of how hard it was played. On the muted conga a slap has to stay hard enough to be one.
  const level = r => st.level?.[r] ?? 100, loud = (r, v) => { if (!v || level(r) === 100) return v; const o = clamp(Math.round(v * level(r) / 100), 1, 127); return v >= 42 && keyOf(r) === 62 ? Math.max(42, o) : o; };
  const hit = (r, v, t, out) => { if (keyOf(r) == null) return; v = loud(r, v); if (port) { const at = clock(t || 0), n = keyOf(r); try { const c = Y.CHANNEL[Y.partOf(r, st.part)]; port.send([0x90 | c, n, Math.round(v)], at); port.send([0x80 | c, n, 0], at + 90); } catch (e) { port = null; keysOn(); } return; } const b = ac.createBufferSource(), a = ac.createGain(); b.buffer = sound(keyOf(r), kitFor(r), v); a.gain.value = Math.pow(v / 127, 1.5) * .8; const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = .5; f.frequency.value = Math.min(BeatDrums.tone(v, r), ac.sampleRate * .45); b.playbackRate.value = BeatDrums.stroke(); b.connect(f).connect(a).connect(out || ac.destination); b.start(t || 0); };
  const songPart = () => { const s = sec(), a = st.bars[s.from], b = st.bars[s.from + s.bars - 1]; return buffer && s.origin === 'song' && a ? { t0: a.t0, t1: (b || a).t1 } : null; };
  const effMode = () => songPart() ? mode : 'drums';
  // `when` is the moment step `at` is due. `out` is what the last section played through, so its hits ring on.
  function start(at = 0, when, out) {
    ready(); const s = sec(), m = effMode(), p = songPart(), n = s.bars * steps(), dur = m === 'drums' ? s.bars * st.meter * st.unit * 60 / st.bpm : p.t1 - p.t0, i0 = at % n, first = when ?? ac.currentTime + .06, me = playing = { m, p, n, dur, t0: first - i0 / n * dur, next: i0, src: [] };
    if (!out) { out = ac.createGain(); out.connect(ac.destination); } me.out = out; me.lag = ac.outputLatency || ac.baseLatency || 0;
    if (m !== 'drums') { const b = ac.createBufferSource(); b.buffer = buffer; b.loop = true; b.loopStart = p.t0; b.loopEnd = p.t1; const g = ac.createGain(); g.gain.value = m === 'both' ? .5 : .9; b.connect(g).connect(out); b.start(first, p.t0 + i0 / n * dur); me.src.push(b); }
    // Beats with a feel of their own fall between the grid's steps, so they are followed by time. `me.odd` is the moment they are done up to, which is
    // where the grid stands, so that nothing is lost or doubled when another part takes over.
    me.odd = first - .001; const odd = () => {
      const s = sec(), until = me.t0 + me.next * dur / n - .001, len = dur / (s.bars * st.meter); if (m !== 'song') for (const r in s.odd || {}) if (!off(r)) for (const b in s.odd[r]) s.odd[r][b].forEach((v, k, l) => {
        if (!v) return; const x = me.t0 + (+b + k / l.length) * len; for (let c = Math.max(0, Math.ceil((me.odd - x) / dur)), t = x + c * dur; t < until; t += dur) if (t >= me.odd) hit(r, v, Math.max(t, ac.currentTime), out); }); me.odd = until;
    };
    const tick = () => { if (playing !== me) return; const g = sec().grid; while (me.t0 + me.next * dur / n < ac.currentTime + .15) { const i = me.next % n, t = me.t0 + (me.next + (i % 2 ? late(sec()) : 0)) * dur / n; if (m !== 'song') for (const r of E.ROWS) if (g[r][i] && !off(r)) hit(r, g[r][i], Math.max(Y.lands(sec(), r, i) ? me.t0 + (me.next + 1) * dur / n - .005 : t, ac.currentTime), out); me.next++; } odd(); };
    me.timer = setInterval(tick, 30); tick(); me.shown = -1; $('head').classList.add('on'); $('pos').classList.add('on'); $('play').classList.add('on'); $('play').setAttribute('aria-label', 'Stop');
    const frame = () => {
      if (playing !== me) return; const el = Math.max(0, ac.currentTime - me.lag - me.t0) % dur, f = el / dur * n, i = Math.min(n - 1, Math.floor(f)); me.i = i;
      const nx = i + 1 < n && Math.floor((i + 1) / steps()) === Math.floor(i / steps()) ? xs[i + 1] : xs[i] + cw; $('head').style.transform = `translateX(${xs[i] + (nx - xs[i]) * (f - i)}px)`; $('ring').style.strokeDashoffset = 100 - f / n * 100;
      if (odds.length) { const was = me.f ?? -1; for (const c of odds) { const at = placeOf(c) * st.sub; if (valueOf(c) && !off(c.dataset.r) && (f >= was ? at > was && at <= f : at <= f)) again(c, 'hit'); } me.f = f; }
      if (i !== me.shown) { me.shown = i; $('pos').textContent = 1 + Math.floor(i / steps()) + '.' + (1 + Math.floor(i % steps() / st.sub)); const g = sec().grid; for (const r in cells) if (g[r][i] && !off(r)) { again(cells[r][i], 'hit'); again(document.querySelector(`[data-lane=${r}]`), 'hit'); } const pg = Math.floor(i / steps()); if (lead(pg) !== lead(page) && performance.now() - touched > 2500) turn(pg); }
      if (p && m !== 'drums') drawWave(p.t0 + el); requestAnimationFrame(frame);
    };
    frame();
  }
  function stop() { if (!playing) return; const me = playing; playing = null; clearInterval(me.timer); me.out.gain.setTargetAtTime(0, ac.currentTime, .01); me.src.forEach(b => b.stop(ac.currentTime + .1)); setTimeout(() => me.out.disconnect(), 300); $('head').classList.remove('on'); $('pos').classList.remove('on'); $('pos').textContent = lead(page) + 1 + '.1'; $('play').classList.remove('on'); $('play').setAttribute('aria-label', 'Play'); $('ring').style.strokeDashoffset = 100; drawWave(); }
  // Goes on in another section without a break. Hits up to the next one due are already on their way; the new section takes
  // over from there, on the same clock, so the beat never moves.
  const carry = () => { if (!playing) return; const me = playing, when = me.t0 + me.next * me.dur / me.n; clearInterval(me.timer); me.src.forEach(b => b.stop(when)); start(me.next % steps(), when, me.out); };

  /* ---------- the drummer ----------
     Exact is the song's own beat. Creative is the same beat played by a skilled drummer. Each keeps its own edits: `exact` holds
     the song's while the creative one shows, and `kept` holds the creative one while the song's shows. */
  const perform = () => { const l = whole({ sections: BeatDrummer.play(st.exact, st) }).sections; for (const k in l) { delete l[k].before; if (st.exact[k].lock) even(l[k], l[k].lock = st.exact[k].lock); } return l; }, sum = l => { let h = 7; for (const k in l) for (const r of E.ROWS) for (const v of l[k].grid[r] || []) h = (h * 31 + v) % 2147483647; for (const k in l) for (const c of l[k].odd ? JSON.stringify(l[k].odd) : '') h = (h * 31 + c.charCodeAt(0)) % 2147483647; return h; };
  function drummer(free) {
    if (!!st.free === free || st.style) return; const mine = st.sections;
    if (free) { const id = sum(mine), old = st.kept; st.exact = mine; st.sections = old && old.of === id ? old.sections : perform(); delete st.kept; } else { st.kept = { of: sum(st.exact), sections: mine }; st.sections = st.exact; delete st.exact; }
    st.free = free; undo = []; redo = []; page = 0; section(); carry(); keep(); label(); if (!playing) start(); say(free ? 'Creative drummer' : 'The song’s own beat');
  }
  // A part newly taken from the song is played by whoever sits at the drums.
  const seat = tab => { if (!st.free) return; st.exact[tab] = st.sections[tab]; st.sections[tab] = whole({ sections: perform() }).sections[tab]; };
  $('feelOf').onclick = e => { const b = e.target.closest('[data-free]'); if (b) drummer(!!b.dataset.free); };

  // ---------- drawing beats by hand ----------
  const mark = () => { undo.push({ tab: st.tab, s: clone(sec()) }); touch(st.tab); if (undo.length > 200) undo.shift(); redo = []; };
  const touch = (...tabs) => { if (st.style) st.changed = [...new Set([...(st.changed || []), ...tabs])]; };
  const every = () => ({ tab: st.tab, whole: clone(st.sections), ...(st.exact ? { exact: clone(st.exact) } : {}) }), markAll = () => { undo.push(every()); redo = []; };
  const swap = (a, b) => { const u = a.pop(); if (!u) return; if ('level' in u) { b.push({ level: st.level }); st.level = u.level; if (!u.level) delete st.level; faders(); buttons(); return keep(); } if (u.whole) { b.push(every()); st.sections = u.whole; if (u.exact && st.exact) st.exact = u.exact; st.tab = u.tab; section(); carry(); return keep(); } b.push({ tab: u.tab, s: clone(st.sections[u.tab]) }); const same = u.tab === st.tab && u.s.bars === sec().bars && u.s.from === sec().from, was = same && sec().grid, was2 = JSON.stringify(sec().odd); if (was) for (const r of E.ROWS) u.s.grid[r].forEach((v, i) => { if (!v !== !was[r][i]) teach(r, i, v); }); st.tab = u.tab; st.sections[u.tab] = u.s; touch(u.tab); if (same && was2 === JSON.stringify(sec().odd)) { all('.cell').forEach(paint); buttons(); } else if (same) section(false); else { section(); carry(); } keep(); };
  // Changing a step, or stepping past it, settles it.
  const settle = (r, i) => { const l = sec().doubt?.[r]; if (l && l.includes(+i)) { sec().doubt[r] = l.filter(k => k !== +i); if (!sec().doubt[r].length) delete sec().doubt[r]; } };
  const set = (c, v) => { if (c.dataset.b != null) { oddOf(c)[c.dataset.k] = v; return paint(c); } settle(c.dataset.r, c.dataset.i); const g = sec().grid[c.dataset.r]; if (g[c.dataset.i] === v) return; if (!g[c.dataset.i] !== !v) teach(c.dataset.r, +c.dataset.i, v); g[c.dataset.i] = v; paint(c); };
  const done = () => { sec().edited = true; status(); buttons(); keep(); };
  let g = null; const LOUD = E.LEVEL;
  const bubble = (c, v) => { const b = $('bub'), r = c.getBoundingClientRect(); b.textContent = v < 75 ? 'Soft' : v < 108 ? 'Normal' : 'Loud'; b.classList.add('on'); b.style.transform = `translate(${clamp(r.left + r.width / 2 - b.offsetWidth / 2, 8, innerWidth - b.offsetWidth - 8)}px,${Math.max(8, r.top - 52)}px)`; };
  $('view').onpointerdown = e => {
    const c = e.target.closest('.cell'); if (!c || g || e.button) return; c.focus({ preventScroll: true }); $('track').classList.remove('pop'); touched = performance.now(); $('view').setPointerCapture(e.pointerId); mark(); ready();
    const had = valueOf(c); g = { c, had, id: e.pointerId, y: e.clientY, erase: !!had, moved: false }; if (!had) { set(c, LOUD[c.dataset.r]); buzz(6); if (!playing) hit(c.dataset.r, LOUD[c.dataset.r]); }
    // hold a step, then slide up or down for loudness
    g.t = setTimeout(() => { if (!g || g.moved) return; g.loud = valueOf(c); g.v0 = g.loud; c.classList.add('hold'); buzz(14); bubble(c, g.loud); }, 300);
  };
  $('view').onpointermove = e => {
    if (!g || e.pointerId !== g.id) return; if (g.loud) { const v = Math.round(clamp(g.v0 + (g.y - e.clientY) * .9, 45, 124)); if (v !== g.loud) { g.loud = v; set(g.c, v); bubble(g.c, v); } return; }
    // draws along one drum's row
    const row = rowOf(g.c.dataset.r), x = e.clientX, q = row.find(c => { const r = c.getBoundingClientRect(); return x >= r.left - 2 && x <= r.right + 2; }); if (!q || (q === g.c && !g.moved)) return;
    if (!g.moved) { g.moved = true; clearTimeout(g.t); if (g.erase) set(g.c, 0); } if (q !== g.last) { g.last = q; set(q, g.erase ? 0 : valueOf(q) || LOUD[q.dataset.r]); buzz(4); }
  };
  const up = e => { if (!g || e.pointerId !== g.id) return; clearTimeout(g.t); touched = performance.now(); if (g.loud) { g.c.classList.remove('hold'); $('bub').classList.remove('on'); if (!playing) hit(g.c.dataset.r, g.loud); } else if (g.erase && !g.moved && e.type === 'pointerup') set(g.c, 0); g = null; done(); };
  $('view').onpointerup = up; $('view').onpointercancel = up;
  // Straight and triplet can be mixed in every rhythm but 6/8 and 9/8, which are made of triplets.
  const feels = () => E.turn && st.sub <= 4;
  $('view').oncontextmenu = e => { e.preventDefault(); const c = e.target.closest('.cell'); if (c && !g && valueOf(c) && !feels()) { mark(); set(c, 0); done(); } };
  addEventListener('beatly-off', e => { mark(); set(e.detail, 0); done(); });
  let spun = 0; $('view').addEventListener('wheel', e => { const c = e.target.closest('.cell'), v = c && valueOf(c); if (!v || g) return; e.preventDefault(); $('track').classList.remove('pop'); if (performance.now() - spun > 700) mark(); spun = performance.now(); const n = clamp(v - Math.sign(e.deltaY) * 6, 45, 124); set(c, n); bubble(c, n); clearTimeout(g0); g0 = setTimeout(() => $('bub').classList.remove('on'), 700); done(); }, { passive: false }); let g0;
  const flip = c => { mark(); const v = valueOf(c); set(c, v ? 0 : LOUD[c.dataset.r]); done(); };
  $('view').onclick = e => { const c = e.target.closest('.cell'); if (c && e.detail === 0 && e.pointerType === '') flip(c); };
  $('view').onkeydown = e => {
    const c = e.target.closest('.cell'); if (!c) return; if (e.key === 'Enter') { e.preventDefault(); return flip(c); }
    if ('+=-'.includes(e.key)) { const v = valueOf(c); if (v) { mark(); set(c, clamp(v + (e.key === '-' ? -12 : 12), 45, 124)); done(); } return; }
    const d = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key]; if (!d) return; e.preventDefault(); const R = rows(), here = placeOf(c), mine = rowOf(c.dataset.r), next = R[R.indexOf(c.dataset.r) + d[0]], q = d[1] ? mine[mine.indexOf(c) + d[1]] : next && rowOf(next).filter(o => placeOf(o) <= here + .001).pop(); if (q) { c.tabIndex = -1; q.tabIndex = 0; const p = Math.floor(placeOf(q) / st.meter); if (lead(p) !== lead(page)) turn(p); q.focus({ preventScroll: true }); }
  };
  // Tap a drum to switch it off everywhere: it goes quiet here and is left out of the saved file.
  const off = r => !!(st.mute && st.mute[r]);
  const lanes = () => all('[data-lane]').forEach(b => { const o = off(b.dataset.lane); b.classList.toggle('off', o); b.setAttribute('aria-pressed', !o); cells[b.dataset.lane].forEach(c => c.classList.toggle('mute', o)); }), parts = () => all('[data-part]').forEach(b => { const p = Y.partOf(b.dataset.part, st.part); const on = p === 3 ? 'Own part, plays with a chord held' : 'Rhythm ' + p; b.textContent = p; b.classList.toggle('one', p === 2); b.title = on; b.setAttribute('aria-label', `${NAMES[b.dataset.part]}: ${on}`); });
  const movePart = p => { const r = p.dataset.part, was = Y.partOf(r, st.part), n = was === 1 ? 2 : 1; if (r === 'kick' && was === 2 && !st.style) return say('The kick keeps Rhythm 2 to itself'); if (!Y.choices(r, Y.kitOf(n, st)).length) return say(`That kit has no ${NAMES[r].toLowerCase()}`); st.part = { ...st.part, [r]: n }; if (was === 3) { st.sounds = { ...st.sounds }; delete st.sounds[r]; if (!Y.partsOf(st).includes(3)) delete st.kit3; } st.moved = true; parts(); voices(); again(p, 'hit'); ready(); if (!playing) hit(r, 110); say(`${NAMES[r]} on Rhythm ${n}`); keep(); };
  $('lanes').onclick = e => { const to = e.target.closest('[data-to]'); if (to) return; const p = e.target.closest('[data-part]'); if (p) return movePart(p);
    const b = e.target.closest('[data-lane]'); if (!b) return; const r = b.dataset.lane; st.mute = { ...st.mute, [r]: !off(r) }; ready(); if (!off(r)) { if (!playing) hit(r, 110); again(b, 'hit'); } buzz(8); lanes(); say(NAMES[r] + (off(r) ? ' off' : ' on')); keep(); };

  // The volume sliders. Dragging is one step to undo; a double-click goes back to 100.
  const faders = () => all('[data-vol]').forEach(f => { const v = level(f.dataset.vol); f.value = v; f.style.setProperty('--at', (v - 10) / 140); f.classList.toggle('set', v !== 100); f.title = `${NAMES[f.dataset.vol]} volume ${v}%`; });
  let fading = null; const fade = (r, v) => { if (fading !== r) { undo.push({ level: st.level }); redo = []; fading = r; } st.level = { ...st.level, [r]: v }; if (v === 100) delete st.level[r]; if (!Object.keys(st.level).length) delete st.level; faders(); };
  $('lanes').addEventListener('input', e => { const f = e.target.closest('[data-vol]'); if (!f) return; fade(f.dataset.vol, +f.value); const b = $('bub'), q = f.getBoundingClientRect(); b.textContent = f.value + '%'; b.classList.add('on'); $('tip').textContent = f.title; b.style.transform = `translate(${q.left + q.width / 2 - b.offsetWidth / 2}px,${q.top - 24}px)`; });
  const faded = (f, blur) => { if (fading) { ready(); if (!playing) hit(fading, 110); fading = null; buttons(); label(); keep(); } $('bub').classList.remove('on'); if (blur) f.blur(); };
  $('lanes').addEventListener('change', e => { const f = e.target.closest('[data-vol]'); if (f) faded(f, !f.matches(':focus-visible') || !!f.held); });
  $('lanes').addEventListener('pointerdown', e => { const f = e.target.closest('[data-vol]'); if (f) f.held = true; }); $('lanes').addEventListener('pointerup', e => { const f = e.target.closest('[data-vol]'); if (f) setTimeout(() => { f.held = false; f.blur(); }); });
  $('lanes').addEventListener('dblclick', e => { const f = e.target.closest('[data-vol]'); if (f) { fade(f.dataset.vol, 100); faded(f, true); } });

  // ---------- buttons ----------
  $('tabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (!b || b.dataset.tab === st.tab) return; st.tab = b.dataset.tab; page = 0; section(); carry(); keep(); };
  $('tabs').onkeydown = e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!d) return; const b = document.querySelector(`[data-tab="${KEYS[(KEYS.indexOf(st.tab) + d + KEYS.length) % KEYS.length]}"]`); b.click(); b.focus(); };
  $('pages').onclick = e => { const b = e.target.closest('[data-page]'); if (b) { touched = performance.now(); turn(+b.dataset.page); } };
  $('mode').onclick = e => { const b = e.target.closest('[data-mode]'); if (!b) return; mode = b.dataset.mode; press($('mode'), q => q === b); carry(); };
  const takeFrom = i => { const s = sec(), from = clamp(i, 0, Math.max(0, st.bars.length - s.bars)); st.sections[st.tab] = { ...E.piece({ bars: st.bars, steps: steps() }, from, s.bars), bars: s.bars, from, used: s.bars, origin: 'song' }; lined(sec()); seat(st.tab); keepFeel([[st.tab, s.lock]]); section(); carry(); keep(); };
  const move = d => { mark(); const s = sec(); takeFrom(s.origin === 'song' ? s.from + d : s.from); }; 
  // Mains, intros and endings can have up to eight bars. In an opened style the file sets the length, and it stays.
  const sized = () => /^(Main|Intro|Ending)/.test(st.tab) && !st.style, size = () => { const n = sec().bars; $('len').hidden = !sized(); $('bars').textContent = n + (n > 1 ? ' bars' : ' bar'); $('fewer').disabled = n < 2; $('longer').disabled = n >= E.MOST; };
  // The exact beat and the creative one get the same length.
  const resize = d => { const n = sec().bars + d, k = st.tab; if (!sized() || n < 1 || n > E.MOST) return; markAll(); for (const l of [st.sections, st.exact]) if (l?.[k]) { let s = l[k]; while (s.bars !== n) { const way = Math.sign(n - s.bars); s = k[0] === 'M' ? E.lengthen(s, way, l === (st.exact || st.sections) ? st : { bars: [] }, st.sub, st.meter) : E.stretch(s, way, l['Main ' + k.slice(-1)], st, st.sub, st.meter, k[0] === 'E'); } l[k] = s.lock ? even(s, s.lock) : s; } page = k[0] === 'M' && d > 0 ? n - 1 : 0; section(false); carry(); done(); };
  $('fewer').onclick = () => resize(-1); $('longer').onclick = () => resize(1);
  // Another intro, fill, beat or ending from the same song.
  const swaps = () => st.swaps?.[{ M: 'main', B: 'brk', I: 'intro', E: 'ending', F: 'fill' }[st.tab === 'Fill In BA' ? 'B' : st.tab[0]]] || [], played2 = s => E.ROWS.map(r => Object.entries(s.odd?.[r] || {}).filter(([, l]) => l.some((v, k) => v && k)).join('|')).join(), first = (s, r, i) => s.grid[r]?.[i] || (i % st.sub ? 0 : s.odd?.[r]?.[i / st.sub]?.[0]), same = (a, b) => a.bars === b.bars && played2(a) === played2(b) && E.ROWS.every(r => a.grid[r].every((v, i) => !first(a, r, i) === !first(b, r, i)));
  $('swap').onclick = () => { const l = swaps().filter((o, i, a) => a.findIndex(q => same(q, o)) === i), s = sec(); if (!l.length) return; let at = l.findIndex(o => same(o, s)); if (at < 0) at = l.findIndex(o => o.from === s.from && o.bars === s.bars); const next = l.slice(at + 1).concat(l.slice(0, at + 1)).find(o => !same(o, s)); again($('swap'), 'turn'); if (!next) return say('This is the only one'); mark(); st.sections[st.tab] = lined(whole({ sections: { a: clone(next) } }).sections.a); seat(st.tab); keepFeel([[st.tab, s.lock]]); page = 0; section(); carry(); done(); };
  $('prev').onclick = () => move(-1); $('next').onclick = () => move(1);
  // Tap or drag along the song to take the drums from there.
  let scrub = false; const barAt = e => st.bars.findIndex(b => (e.clientX - $('wave').getBoundingClientRect().left) / $('wave').clientWidth * st.dur < b.t1), aim = e => { const i = barAt(e); if (i >= 0 && (sec().from !== i || sec().origin !== 'song')) takeFrom(i); };
  $('wave').onpointerdown = e => { if (!st.bars.length) return; scrub = true; $('wave').setPointerCapture(e.pointerId); mark(); aim(e); }; $('wave').onpointermove = e => { if (scrub) aim(e); }; $('wave').onpointerup = $('wave').onpointercancel = () => { scrub = false; };
  $('undo').onclick = () => swap(undo, redo); $('redo').onclick = () => swap(redo, undo); $('play').onclick = () => playing ? stop() : start(lead(page) * steps());
  $('doubts').onclick = look; $('keys').onclick = () => { $('moreS').close(); keyboard(); }; if (hosted) $('keys').hidden = true;
  $('ramp').onclick = () => { markAll(); const base = /^Main/.test(st.tab) ? sec() : st.sections['Main B'] || st.sections['Main A']; E.ramp(base, st.sub, st.meter).forEach((m, i) => { const k = 'Main ' + 'ABCD'[i]; if (st.sections[k]) { st.sections[k] = clone(m); touch(k); } }); $('moreS').close(); section(); carry(); done(); say('Main A to D built up', 'Undo', () => swap(undo, redo)); };
  const drumList = () => { $('drumSet').innerHTML = EXTRA.map(r => `<button class="pill" data-add="${r}" aria-pressed="${shown1(r)}"><i data-icon="${r}"></i><span>${NAMES[r]}</span></button>`).join(''); draw($('drumSet')); };
  $('drumsAll').onclick = $('addDrum').onclick = () => { $('moreS').close(); drumList(); const d = $('drumS'); if (!d.open) d.showModal(); };
  $('drumSet').onclick = e => { const b = e.target.closest('[data-add]'); if (!b) return; const r = b.dataset.add, on = shown1(r); if (on && played(r)) return say(`${NAMES[r]} is playing in this style`); st.rows = on ? (st.rows || []).filter(q => q !== r) : [...(st.rows || []), r]; if (r === 'glass') on ? noGlass() : glass(); b.setAttribute('aria-pressed', !on); ready(); if (!on && !playing) hit(r, 110); section(false); voices(); if (!on && Y.partOf(r, st.part) === 3) say(`${NAMES[r]} plays with a chord held`); keep(); };
  /* Real glass is in one kit only. The drum takes it from there, on a part of its own, unless another drum holds that place;
     then the kit's nearest sound plays. */
  const glass = () => { const { kit, keys } = Y.GLASS; if (st.style || st.sounds?.glass != null || kitFor('glass') === kit || E.ROWS.some(q => q !== 'glass' && Y.partOf(q, st.part) === 3) && st.kit3 !== kit) return; st.part = { ...st.part, glass: 3 }; st.kit3 = kit; st.sounds = { ...st.sounds, glass: keys[0][0] }; };
  const noGlass = () => { if (Y.partOf('glass', st.part) === 3) { st.part = { ...st.part }; delete st.part.glass; if (!Y.partsOf(st).includes(3)) delete st.kit3; } st.sounds = { ...st.sounds }; delete st.sounds.glass; };
  /* Changes one drum into another in every section: the hits and their loudness move to the other drum's row. The kick stays
     what it is, alone on Rhythm 2. */
  let changing = null;
  const changeList = r => { changing = r; $('changeS').querySelector('h2').textContent = `Change ${NAMES[r].toLowerCase()} to`; $('changeSet').innerHTML = E.ROWS.filter(q => q !== r && q !== 'kick').map(q => `<button class="pill" data-into="${q}"><i data-icon="${q}"></i><span>${NAMES[q]}</span></button>`).join(''); draw($('changeSet')); const d = $('changeS'); if (!d.open) d.showModal(); };
  function change(r, q) {
    if (!played(r)) return say(`${NAMES[r]} has no hits to change`); const was = { rows: st.rows, mute: st.mute, level: st.level, part: st.part, sounds: st.sounds, kit3: st.kit3 }; if (q === 'glass') glass(); if (keyOf(q) == null) return say(`That kit has no ${NAMES[q].toLowerCase()}`);
    if (!played(q) && level(q) !== level(r)) st.level = { ...st.level, [q]: level(r) }; markAll(); for (const k in st.sections) { const s = st.sections[k]; if (!has(s, r)) continue; touch(k); for (const b of new Set([...Object.keys(s.odd?.[r] || {}), ...Object.keys(s.odd?.[q] || {})])) { const n = (s.odd[r]?.[b] || s.odd[q]?.[b]).length; for (const o of [r, q]) if (s.odd?.[o]?.[b]?.length !== n) E.turn(s, o, +b, n, st.sub); const x = s.odd[r]?.[b] || [], y = s.odd[q]?.[b] || []; beatOf(s, q, +b, Array.from({ length: n }, (_, i) => Math.max(x[i] || 0, y[i] || 0))); } if (s.odd) delete s.odd[r]; s.grid[q] = s.grid[q].map((v, i) => Math.max(v, s.grid[r][i])); s.grid[r] = s.grid[r].map(() => 0); if (s.doubt) { delete s.doubt[r]; delete s.doubt[q]; } s.edited = true; }
    st.rows = [...(st.rows || []).filter(o => o !== r && o !== q), ...(EXTRA.includes(q) ? [q] : [])]; if (off(q)) st.mute = { ...st.mute, [q]: false };
    $('changeS').close(); ready(); section(false); voices(); if (!playing) hit(q, 110); done(); const mine = undo[undo.length - 1]; say(`${NAMES[r]} is now ${NAMES[q].toLowerCase()}${Y.partOf(q, st.part) === 3 ? ', heard with a chord held' : ''}`, 'Undo', () => { if (undo[undo.length - 1] !== mine) return say('Use undo to go back step by step'); Object.assign(st, was); for (const k in was) if (was[k] === undefined) delete st[k]; swap(undo, redo); voices(); });
  }
  $('changeSet').onclick = e => { const b = e.target.closest('[data-into]'); if (b) change(changing, b.dataset.into); };
  $('otherSound').onclick = () => { const r = changing; $('changeS').close(); $('toSounds').click(); document.querySelector(`#sounds [data-play="${r}"]`)?.click(); };
  // Puts one drum's hits from another section here. A longer section repeats the pattern; a shorter one takes its start.
  function lay(s, r, from) {
    s.grid[r] = Array.from({ length: s.bars * steps() }, (_, i) => from.grid[r][i % from.grid[r].length]); if (s.odd) delete s.odd[r];
    for (const b in from.odd?.[r] || {}) for (let at = +b; at < s.bars * st.meter; at += from.grid[r].length / st.sub) beatOf(s, r, at, from.odd[r][b]);
    if (s.odd && !Object.keys(s.odd).length) delete s.odd;
  }
  const beatOf = (s, r, at, l) => { s.grid[r].fill(0, at * st.sub, (at + 1) * st.sub); if (l.length === st.sub) l.forEach((v, k) => { s.grid[r][at * st.sub + k] = v; }); else ((s.odd = s.odd || {})[r] = s.odd[r] || {})[at] = [...l]; };
  // Copies one drum, or all of them, from this section into any others. What was there before is replaced.
  let copying = null, into = new Set();
  const SETS = [['Mains', /^Main/], ['Fills', /^Fill In (AA|BB|CC|DD)/], ['All', /./]], copyable = () => KEYS.filter(k => k !== st.tab && st.sections[k]);
  function copyList(r) {
    copying = { r, one: !!r }; into = new Set(); $('copyWhat').parentElement.hidden = !r; $('copyWhat').innerHTML = r ? `<button data-one="1">${NAMES[r]}</button><button data-one="">All drums</button>` : ''; $('copyWhat').querySelector('.thumb')?.remove();
    $('copySets').innerHTML = SETS.map(([n], i) => `<button class="pill" data-set="${i}">${n}</button>`).join(''); $('copyTo').innerHTML = KEYS.map(k => `<button class="pill" data-part-to="${k}"${copyable().includes(k) ? '' : ' disabled'}>${TABS[k]}</button>`).join(''); const d = $('copyS'); if (!d.open) d.showModal(); copyShow();
  }
  function copyShow() {
    $('copyS').querySelector('h2').textContent = `Copy ${copying.one ? NAMES[copying.r].toLowerCase() : 'all drums'} from ${TABS[st.tab]} to`; if (copying.r) press($('copyWhat'), b => !!b.dataset.one === copying.one);
    all('#copyTo button').forEach(b => b.setAttribute('aria-pressed', into.has(b.dataset.partTo))); all('#copySets button').forEach(b => { const l = copyable().filter(k => SETS[b.dataset.set][1].test(k)); b.disabled = !l.length; b.setAttribute('aria-pressed', !!l.length && l.every(k => into.has(k))); }); $('copyGo').disabled = !into.size;
  }
  $('copyWhat').onclick = e => { const b = e.target.closest('[data-one]'); if (b) { copying.one = !!b.dataset.one; copyShow(); } };
  $('copyTo').onclick = e => { const b = e.target.closest('[data-part-to]'); if (b) { const k = b.dataset.partTo; into.has(k) ? into.delete(k) : into.add(k); copyShow(); } };
  $('copySets').onclick = e => { const b = e.target.closest('[data-set]'); if (!b) return; const l = copyable().filter(k => SETS[b.dataset.set][1].test(k)), full = l.every(k => into.has(k)); for (const k of l) full ? into.delete(k) : into.add(k); copyShow(); };
  $('copyGo').onclick = () => {
    const from = sec(), l = copying.one ? [copying.r] : E.ROWS, n = into.size, only = [...into][0]; markAll();
    for (const k of into) { const s = st.sections[k]; for (const r of l) { lay(s, r, from); if (s.doubt) delete s.doubt[r]; } s.edited = true; touch(k); }
    $('copyS').close(); done(); voices(); const mine = undo[undo.length - 1]; say(`${copying.one ? NAMES[copying.r] : 'All drums'} copied to ${n > 1 ? n + ' parts' : TABS[only]}`, 'Undo', () => undo[undo.length - 1] === mine ? swap(undo, redo) : say('Use undo to go back step by step'));
  };
  /* The feel of each part. It stays until it is changed again, whatever happens to the other parts. A part as BeatLy heard it
     takes the same place from the song heard in that feel, so its hits land where the band plays them; one that was edited, or
     made, keeps its pattern on the nearest steps. The version from before is kept, so changing back brings back exactly that. */
  const NOTE = { Straight: 4, Triplet: 3 }, feelNow = k => NOTE[feelOf(st.sections[k])] || 0, print = s => JSON.stringify([s.grid, s.odd || {}]), bare = s => { const q = clone(s); delete q.before; return q; };
  const heardPart = k => { const s = (st.exact || st.sections)[k]; return st.id && !st.style && s.origin === 'song' && !s.edited && !st.sections[k].edited; }, before = (k, n) => { const s = (st.exact || st.sections)[k], old = s.before; return old && old.n === n && old.of === print(s) ? old.s : null; };
  // The song heard in one feel throughout, on the same bars. It is worked out once, soon after the song, and kept with it.
  let alts = {}; const altKey = () => [EAR, 'long', st.id, st.tracked, st.time, st.shift].join('|'), altsNow = () => { const key = altKey(); if (alts.key !== key) alts = { key, got: {}, wait: {} }; return alts; };
  function inFeel(n) {
    const a = altsNow(), mine = st, id = st.id, opts = { bpm: st.tracked, sub: n, own: false, time: st.time, shift: st.shift };
    return a.wait[n] = a.wait[n] || (async () => {
      const old = await db.get('files', id + '#feels'); if (old && old.key === a.key && old[n]) return a.got[n] = old[n]; while (loading && st === mine) await new Promise(r => setTimeout(r, 200));
      const song = await listen(() => { if (st !== mine || altsNow() !== a) throw Error('another song'); const cold = heard !== id; heard = id; return cold ? mono(buffer) : null; }, opts, true); if (!song || song.sub !== n || song.meter !== mine.meter) throw Error('no such feel');
      a.got[n] = { steps: song.steps, bars: pack(song), sections: song.sections }; const now = await db.get('files', id + '#feels'); db.put('files', { ...(now && now.key === a.key ? now : {}), id: id + '#feels', key: a.key, [n]: a.got[n] }); return a.got[n];
    })().catch(e => { console.warn(e); delete a.wait[n]; return null; });
  }
  const ahead = () => { if (st.id && !st.style && st.unit === 1 && buffer && heard === st.id) for (const n of [3, 4]) if (n !== st.sub || st.mixed) inFeel(n); };
  // A main part's two bars, and the ones after them while the same beat goes on.
  const longer = (song, at, bars, n) => { let m = { ...E.piece(song, at, 2), bars: 2, from: at, origin: 'song', doubt: {} }; while (m.bars < bars) m = E.lengthen(m, 1, song, n, st.meter); delete m.edited; return m; };
  function fitted(k, n) {
    const song = altsNow().got[n], s = (st.exact || st.sections)[k], t = st.bars[s.from]?.t0; if (!song || t == null) return null;
    const near = i => Math.abs((song.bars[i]?.t0 ?? 1e9) - t), at = song.bars.reduce((b, _, i) => near(i) < near(b) ? i : b, 0), own = song.sections[k], full = own && own.origin === 'song' && own.bars === s.bars && own.from === at; if (near(at) > .25) return null;
    let made = clone({ ...bare(s), ...(full ? own : /^Main/.test(k) && s.bars > 2 ? bare(longer(song, at, s.bars, n)) : E.piece(song, at, s.bars)), bars: s.bars, from: s.from, origin: 'song' }); delete made.doubt; if (!full || !own.odd) delete made.odd;
    made = whole({ sections: { made } }).sections.made; if (n !== st.sub) made = E.recast(made, n, st.sub); return E.ROWS.some(r => has(made, r)) ? even(made, n) : null;
  }
  function lock(k, n) {
    const l = st.exact || st.sections, s = l[k], old = before(k, n), was = NOTE[feelOf(s)] || 0, now = old ? clone(old) : heardPart(k) && fitted(k, n) || even(bare(s), n);
    now.feel = now.lock = n; now.before = { n: was, of: print(now), s: bare(s) }; l[k] = now; if (st.exact) st.sections[k] = perform()[k]; touch(k);
  }
  const asked = {}; async function setFeels(want) {
    if (busy || !want.length) return; const mine = st; for (const [k, n] of want) asked[k] = n; feelLit();
    const need = [...new Set(want.filter(([k, n]) => heardPart(k) && !before(k, n) && !altsNow().got[n]).map(w => w[1]))];
    if (need.length) { say(`Listening for ${need.length > 1 ? 'both feels' : need[0] === 3 ? 'triplets' : 'straight'}…`); progress('', .3); await Promise.all(need.map(inFeel)); progress('', 0); }
    const go = want.filter(([k, n]) => asked[k] === n); for (const [k] of go) delete asked[k]; if (st !== mine || busy) return feelLit(); const real = go.filter(([k, n]) => st.sections[k] && n !== feelNow(k)); if (!real.length) return feelLit();
    markAll(); for (const [k, n] of real) lock(k, n); section(false); carry(); buttons(); label(); voices(); keep();
    const at = undo[undo.length - 1], l = real.map(([k]) => TABS[k]), n = real[0][1]; say(`${l.length > 2 ? l.length + ' parts' : l.join(' and ')} ${real.every(w => w[1] === n) ? n === 3 ? 'in triplets' : 'straight' : 'set'}`, 'Undo', () => undo[undo.length - 1] === at ? swap(undo, redo) : say('Use undo to go back step by step'));
  }
  const feelLit = () => press($('feel'), b => +b.dataset.sub === (asked[st.tab] ?? feelNow(st.tab)));
  // Another place in the song, or another speed, keeps the feel a part was given.
  const keepFeel = l => { for (const [k, n] of l) if (n && st.sections[k]) lock(k, n); };
  const locks = () => Object.keys(st.sections).map(k => [k, st.sections[k].lock]).filter(l => l[1]);
  const wantFeel = {}, PAIRS = ['Main A', 'Fill In AA', 'Main B', 'Fill In BB', 'Main C', 'Fill In CC', 'Main D', 'Fill In DD', 'Intro A', 'Ending A', 'Intro B', 'Ending B', 'Intro C', 'Ending C', 'Fill In BA'];
  const feelShow = () => { all('#feelParts .tray').forEach(t => press(t, b => +b.dataset.n === (wantFeel[t.dataset.k] ?? feelNow(t.dataset.k)))); $('feelGo').disabled = !Object.keys(wantFeel).length; };
  $('byPart').onclick = () => {
    if (busy) return; for (const k in wantFeel) delete wantFeel[k];
    $('feelParts').innerHTML = PAIRS.filter(k => st.sections[k]).map(k => `<div><span>${TABS[k]}</span><div class="tray" data-k="${k}" role="group" aria-label="${TABS[k]}"><button data-n="4">Straight</button><button data-n="3">Triplet</button></div></div>`).join(''); $('feelHeard').hidden = !!st.style || !buffer; $('timeS').close(); $('feelS').showModal(); feelShow();
  };
  $('feelParts').onclick = e => { const b = e.target.closest('[data-n]'); if (!b) return; const k = b.parentElement.dataset.k, n = +b.dataset.n; if (n === feelNow(k)) delete wantFeel[k]; else wantFeel[k] = n; feelShow(); };
  $('feelGo').onclick = () => { $('feelS').close(); setFeels(Object.entries(wantFeel)); };
  $('feelHeard').onclick = () => { $('feelS').close(); retime({ sub: undefined, own: true }); };
  $('feel').onclick = e => { const b = e.target.closest('[data-sub]'); if (b && +b.dataset.sub !== (asked[st.tab] ?? feelNow(st.tab))) setFeels([[st.tab, +b.dataset.sub]]); };
  // Switches one beat of one drum, or all of its beats here, between straight and triplet.
  addEventListener('beatly-feel', e => { const { r, b, n } = e.detail, s = sec(); if (b === 'part') return setFeels([[st.tab, n]]); mark(); for (const at of typeof b === 'number' ? [b] : Array.from({ length: s.bars * st.meter }, (_, i) => i)) E.turn(s, r, at, n, st.sub); section(false); done(); });
  $('view').addEventListener('contextmenu', e => { const c = e.target.closest('.cell'); if (!c || g || !feels()) return; e.feel = { hit: valueOf(c) && c, r: c.dataset.r, b: Math.floor(placeOf(c) + .001), n: c.dataset.b == null ? st.sub : oddOf(c).length }; });
  addEventListener('beatly-drum', e => { const { what, r } = e.detail; if (!st) return; if (what === 'change') changeList(r); if (what === 'copy') copyList(r); if (what === 'sound') { changing = r; $('otherSound').click(); } });
  $('copy').onclick = () => { clip = clone({ grid: sec().grid, bars: sec().bars, odd: sec().odd }); buttons(); $('moreS').close(); say(TABS[st.tab] + ' copied'); };
  $('paste').onclick = () => { mark(); for (const r of E.ROWS) lay(sec(), r, clip); $('moreS').close(); section(); done(); };
  $('clear').onclick = () => { mark(); sec().grid = E.blank(sec().bars * steps()); delete sec().feel; if (sec().odd) { delete sec().odd; section(false); } else all('.cell').forEach(paint); done(); $('moreS').close(); say(TABS[st.tab] + ' cleared', 'Undo', () => swap(undo, redo)); };
  $('choose').onclick = $('again').onclick = $('add').onclick = pickFile; $('open').onclick = library; $('file').onchange = e => { openAll([...e.target.files]); e.target.value = ''; };
  $('demo').onclick = () => { ready(); st = example(); view('edit'); render(); start(); };
  for (const t of ['dragover', 'dragleave', 'drop']) addEventListener(t, e => { e.preventDefault(); document.body.classList.toggle('drag', t === 'dragover'); if (t === 'drop') openAll([...e.dataTransfer.files]); });
  $('toTime').onclick = () => buffer ? sheet($('timeS')) : loading ? say('Still loading the song') : say('Open the song first', 'Open', pickFile); $('toMore').onclick = () => sheet($('moreS')); $('toSave').onclick = () => { label(); sheet($('saveS')); };
  $('half').onclick = () => retime({ bpm: Math.max(40, st.tracked / 2), shift: 0 }); $('dbl').onclick = () => retime({ bpm: Math.min(260, st.tracked * 2), shift: 0 });
  // In 6/8 and 9/8 the beat is three eighths long, so a song counted in quarters is counted again at two thirds of the speed.
  const count = d => { const l = Object.keys(E.TIMES), time = l[(l.indexOf(st.time) + d + l.length) % l.length], long = t => /^[69]\/8/.test(t); again($('sign'), d > 0 ? 'down' : 'up'); const was = long(st.time), now = long(time), o = { time, shift: 0 }; if (now && !was) { st.before = [st.tracked, st.unit === 1 ? st.sub : 4]; if (st.sub !== 3) o.bpm = st.tracked * 2 / 3; o.sub = 6; } else if (was && !now) { if (st.before) [o.bpm, o.sub] = st.before; else o.sub = 3; } else if (!now) o.sub = st.unit === 1 ? st.sub : 4; retime(o); };
  $('timeDn').onclick = () => count(-1); $('timeUp').onclick = () => count(1);
  const nudge = d => retime({ shift: (st.shift + d + st.meter * 2) % (st.meter * 2) }); $('earlier').onclick = () => nudge(-1); $('later').onclick = () => nudge(1);
  $('name').oninput = e => { st.name = e.target.value; label(); keep(); };
  // The kit and the keys that play each drum. BeatLy picks the ones closest to the song; every pick can be changed.
  const DANDIA = [36, 'Dandia', 370];
  const kitName = n => (k => (Y.ALL.find(q => q[1] === k) || ['Kit ' + (k + 1)])[0])(Y.kitOf(n, st)), picks = r => { const l = Y.choices(r, kitFor(r)); return r !== 'rim' || st.style || Y.isPerc(st.kit) ? l : kitFor(r) === DANDIA[2] ? [...Y.choices(r, st.kit).map(k => [...k, st.kit]), DANDIA] : [...l, DANDIA]; }, pickName = r => (picks(r).find(k => k[0] === keyOf(r)) || ['', (Y.every(kitFor(r)).find(k => k[0] === keyOf(r)) || [])[1] || 'Key ' + keyOf(r)])[1];
  function voices() {
    $('kit').textContent = Y.kitOf(1, st) === Y.kitOf(2, st) ? kitName(1) : 'Mixed'; $('kitA').textContent = kitName(1); $('kitB').textContent = kitName(2); $('matched').hidden = !st.match || st.kit === st.match.kit && Y.kitOf(2, st) === st.match.kit && E.ROWS.every(r => keyOf(r) === Y.noteOf(r, st.match.notes)); const used = E.ROWS.slice().reverse().filter(played);
    if ($('sounds').dataset.rows !== used.join()) { $('sounds').dataset.rows = used.join(); $('sounds').innerHTML = used.map(r => `<div class="opt" data-row="${r}"><i data-icon="${r}"></i><span>${NAMES[r]}</span><button class="part" data-part="${r}"></button><div class="step"><button class="round" data-pick="${r}" data-d="-1" aria-label="${NAMES[r]}: sound before"><i data-icon="Back"></i></button><button class="now" data-play="${r}" aria-label="${NAMES[r]}: every sound"></button><button class="round" data-pick="${r}" data-d="1" aria-label="${NAMES[r]}: next sound"><i data-icon="Next"></i></button></div></div>`).join(''); draw($('sounds')); }
    all('[data-play]').forEach(b => { b.textContent = pickName(b.dataset.play); }); parts(); shelf();
  }
  // Every kit, or every sound a drum can have, laid out under its line. A tap plays it and keeps it. The sounds may come from
  // any kit: first the ones made for the drum, then everything else the kit has.
  let unfolded = null, browse = null;
  function shelf() {
    document.querySelector('.shelf')?.remove(); if (!unfolded) return; const kit = /^kit/.test(unfolded), n = +unfolded.slice(3), row = kit ? $('kit' + 'AB'[n - 1]).closest('.opt') : document.querySelector(`#sounds [data-row="${unfolded}"]`); if (!row) { unfolded = null; return; }
    const from = browse ?? kitFor(unfolded), own = kit ? [] : from === kitFor(unfolded) ? picks(unfolded) : Y.choices(unfolded, from), has = new Set(own.map(k => k[0])), l = kit ? Y.KITS.map(([name, k]) => [k, name]) : own.concat(Y.every(from).filter(k => !has.has(k[0]))), now = kit ? Y.kitOf(n, st) : from === kitFor(unfolded) ? keyOf(unfolded) : null, d = document.createElement('div'); d.className = 'shelf' + (browse == null ? '' : ' still'); d.setAttribute('role', 'group');
    d.innerHTML = (kit ? '' : `<div class="step"><button class="round" data-kits="-1" aria-label="Kit before"><i data-icon="Back"></i></button><b>${Y.ALL.find(k => k[1] === from)?.[0] || 'Kit'}</b><button class="round" data-kits="1" aria-label="Next kit"><i data-icon="Next"></i></button></div>`) + l.map(([k, name, kin]) => `<button data-key="${k}"${kin == null ? '' : ` data-from="${kin}"`}${kit || has.has(k) ? '' : ' class="more"'} aria-pressed="${k === now && (kin ?? from) === from}">${name}</button>`).join(''); draw(d); row.after(d);
    d.onclick = e => { const t = e.target.closest('[data-kits]'); if (t) { const a = Y.ALL.map(k => k[1]); browse = a[(a.indexOf(from) + +t.dataset.kits + a.length) % a.length]; shelf(); return document.querySelector(`.shelf [data-kits="${t.dataset.kits}"]`).focus(); } const b = e.target.closest('[data-key]'); if (!b) return; const k = +b.dataset.key; if (kit) setKit(k, n); else borrow(unfolded, b.dataset.from ? +b.dataset.from : from, k); };
  }
  /* A drum can take its sound from any kit, and its hits stay. The kick stays alone on Rhythm 2, so only the kick brings a new
     kit there. Any other drum stays on Rhythm 1 when that kit has the sound; if not, the kit gets a part of its own. */
  function borrow(r, kit, key) {
    const old = { kit: st.kit, kit2: st.kit2, kit3: st.kit3, part: st.part, sounds: st.sounds, home: st.home }, mine = Y.partOf(r, st.part), put = n => { st.part = { ...st.part, [r]: n }; }, others = n => E.ROWS.filter(q => q !== r && Y.partOf(q, st.part) === n); let back = [];
    // drums that leave with an older kit play their usual sound on Rhythm 1 again
    const clear = n => { const go = others(n), sounds = { ...st.sounds }; for (const q of go) delete sounds[q]; st.sounds = sounds; st.part = { ...st.part, ...Object.fromEntries(go.map(q => [q, 1])) }; back = go.filter(played); };
    if (Y.same(Y.kitOf(mine, st), kit, key)) { /* already where it is */ }
    else if (r === 'kick' && mine === 2) { if (Y.isPerc(kit) && Y.isPerc(st.kit)) return say('Keep a drum kit on Rhythm 1'); clear(2); st.kit2 = kit; }
    else if (Y.same(st.kit, kit, key)) put(1);
    else if (st.kit3 === kit && others(3).length) put(3);
    else if (st.style) { if (Y.kitOf(2, st) !== kit) return say('An opened style keeps its own two kits'); put(2); }
    else { clear(3); put(3); st.kit3 = kit; }
    if (!Object.values(st.part || {}).includes(3)) delete st.kit3;
    st.sounds = { ...st.sounds, [r]: key }; if (st.style) st.moved = st.rekit = true; browse = null; ready(); picked(); if (!playing) hit(r, 110);
    const undo = () => { Object.assign(st, old); for (const k in old) if (old[k] === undefined) delete st[k]; picked(); };
    if (back.length) say(`${back.length > 1 ? back.length + ' drums' : NAMES[back[0]]} went back to ${kitName(1)}`, 'Undo', undo); else if (Y.partOf(r, st.part) === 3 && mine !== 3) say(`${NAMES[r]} plays with a chord held`, 'Undo', undo);
  }
  // Sticks, claves and castanets sit on keys that are kicks and snares on a few kits. There the kit's own rim plays instead.
  const refit = was => { const k = st.sounds?.rim; if (k != null && Y.partOf('rim', st.part) === 1 && !Y.same(was, st.kit, k)) { st.sounds = { ...st.sounds }; delete st.sounds.rim; } };
  const setSound = (r, k) => { st.sounds = { ...st.sounds, [r]: k }; if (st.style) st.moved = true; ready(); picked(); if (!playing) hit(r, 110); };
  /* A percussion kit has no snare, hats or toms. Drums it can't play go to the other rhythm part, and come back when a drum
     kit returns. */
  function setKit(k, n) {
    const other = 3 - n, keep = Y.kitOf(other, st); if (Y.isPerc(k) && Y.isPerc(keep)) return say('Keep a drum kit on one of them'); if (n === 2 && Y.partOf('kick', st.part) === 2 && !Y.choices('kick', k).length) return say('That kit has no kick');
    const was = st.kit; if (n === 2) st.kit2 = k; else { st.kit2 = keep; st.kit = k; refit(was); } if (st.style) st.moved = st.rekit = true;
    const gone = Y.isPerc(k) ? E.ROWS.filter(r => Y.partOf(r, st.part) === n && !Y.choices(r, k).length) : [];
    if (gone.length) { st.home = st.home || { ...st.part }; st.part = { ...st.part, ...Object.fromEntries(gone.map(r => [r, other])) }; } else if (!Y.isPerc(k) && !Y.isPerc(keep) && st.home) { st.part = st.home; delete st.home; }
    ready(); picked(); const heard = E.ROWS.filter(r => Y.partOf(r, st.part) === n && played(r)).reverse().slice(0, 4); if (gone.some(played)) say(`Drums this kit doesn’t have are on Rhythm ${other}`);
    if (!playing) heard.forEach((r, i) => hit(r, 108, ac.currentTime + i * .22));
  }
  const picked = () => { sendKit(); voices(); label(); keep(); };
  const nextKit = (d, n) => { const l = Y.KITS.map(k => k[1]).filter(k => n || !Y.isPerc(k)), i = l.indexOf(Y.kitOf(n || 1, st)), k = l[(i + d + l.length) % l.length]; if (n) { setKit(k, n); again($('kit' + 'AB'[n - 1]), d > 0 ? 'down' : 'up'); return; } const was = st.kit; st.kit = st.kit2 = k; refit(was); if (st.home) { st.part = st.home; delete st.home; } if (st.style) st.moved = st.rekit = true; ready(); picked(); again($('kit'), d > 0 ? 'down' : 'up'); if (!playing) ['kick', 'snare', 'tomh'].forEach((r, i) => hit(r, 108, ac.currentTime + i * .22)); };
  $('kitDn').onclick = () => nextKit(-1); $('kitUp').onclick = () => nextKit(1); all('[data-kit]').forEach(b => { b.onclick = () => nextKit(+b.dataset.d, +b.dataset.kit); }); all('#kitA,#kitB').forEach((b, i) => { b.onclick = () => { unfolded = unfolded === 'kit' + (i + 1) ? null : 'kit' + (i + 1); shelf(); }; }); $('toSounds').onclick = () => { unfolded = browse = null; $('saveS').close(); voices(); const d = $('soundS'); if (!d.open) d.showModal(); };
  $('sounds').onclick = e => { const m = e.target.closest('[data-part]'); if (m) return movePart(m); const p = e.target.closest('[data-play]'); if (p) { const r = p.dataset.play; unfolded = unfolded === r ? null : r; browse = null; shelf(); ready(); if (!playing) hit(r, 110); if (unfolded) document.querySelector('.shelf')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; } const b = e.target.closest('[data-pick]'); if (!b) return; const r = b.dataset.pick, d = +b.dataset.d, l = picks(r), i = l.findIndex(k => k[0] === keyOf(r)); browse = null; const [k, , kin] = l[(i + d + l.length) % l.length]; if (kin == null) setSound(r, k); else borrow(r, kin, k); again(b.parentNode.children[1], d > 0 ? 'down' : 'up'); };
  $('matched').onclick = () => { st.kit = st.match.kit; delete st.kit2; delete st.kit3; st.part = st.home || st.part; delete st.home; if (st.part) st.part = Object.fromEntries(Object.entries(st.part).map(([r, p]) => [r, p === 3 ? 1 : p])); st.sounds = { ...st.match.notes }; picked(); say('Back to the song’s own sounds'); };
  const faster = d => { st.bpm = clamp(st.bpm + d, 30, 260); tempo(); again($('bpm'), d > 0 ? 'down' : 'up'); $('bpm').classList.remove(d > 0 ? 'up' : 'down'); label(); if (effMode() === 'drums') carry(); keep(); };
  const hold = (b, fn) => { let t, w; const end = () => { clearTimeout(w); clearInterval(t); }; b.onpointerdown = () => { ready(); fn(); w = setTimeout(() => { t = setInterval(fn, 70); }, 400); }; b.onpointerup = b.onpointerleave = b.onpointercancel = end; b.onclick = e => { if (e.detail === 0) fn(); }; };
  hold($('slower'), () => faster(-1)); hold($('faster'), () => faster(1));
  const press1 = id => { const b = $(id); if (b && !b.disabled) b.click(); };
  const DO = { open: () => { if (!busy) pickFile(); }, save: () => { if (!st) return; if (desk.matches) press1('save'); else press1('toSave'); }, play: () => press1('play'), undo: () => press1('undo'), redo: () => press1('redo'), copy: () => press1('copy'), paste: () => press1('paste'), clear: () => press1('clear'), swap: () => press1('swap'), prev: () => press1('prev'), next: () => press1('next'), faster: () => faster(1), slower: () => faster(-1), tab: k => document.querySelector(`[data-tab="${k}"]`).click(), mode: m => { const b = document.querySelector(`[data-mode=${m}]`); if (!b.disabled) b.click(); } };
  const command = (name, arg) => { if (name === 'open' || document.body.dataset.view === 'edit' && !document.querySelector('dialog[open]')) DO[name]?.(arg); };
  const mac = /mac/i.test(navigator.platform), SECT = { Digit1: 'A', Digit2: 'B', Digit3: 'C', Digit4: 'D' };
  all('[data-key]').forEach(k => { k.textContent = (mac ? '⌘' : 'Ctrl ') + k.dataset.key; });
  for (const [id, t] of [['play', 'Play or stop (Space)'], ['undo', `Undo (${mac ? '⌘' : 'Ctrl+'}Z)`], ['redo', `Redo (${mac ? '⇧⌘Z' : 'Ctrl+Y'})`], ['prev', 'Earlier bar ( [ )'], ['next', 'Later bar ( ] )'], ['slower', 'Slower ( − )'], ['faster', 'Faster ( + )'], ['copy', `Copy (${mac ? '⌘' : 'Ctrl+'}C)`], ['paste', `Paste (${mac ? '⌘' : 'Ctrl+'}V)`], ['clear', 'Clear (Del)'], ['swap', 'Another one from this song (X)'], ['star', 'Keep this beat'], ['keys', 'Hear it on the keyboard, over USB'], ['ramp', 'Build this beat up over Main A to D']]) $(id).title = t; all('button[aria-label]:not([title],[data-lane])').forEach(b => { b.title = b.getAttribute('aria-label'); });
  addEventListener('keydown', e => {
    if (e.target.matches('input') || document.querySelector('dialog[open]')) { if (e.target.id === 'name' && e.key === 'Enter') e.target.blur(); if (!((e.ctrlKey || e.metaKey) && /^[os]$/i.test(e.key))) return; }
    const k = e.key.toLowerCase(), c = e.ctrlKey || e.metaKey; let n, arg;
    if (c) { n = k === 'z' ? (e.shiftKey ? 'redo' : 'undo') : { y: 'redo', c: 'copy', v: 'paste', o: 'open', s: 'save' }[k]; if (k === 'c' && String(getSelection())) return; }
    else if (e.altKey) return; else if (e.code === 'Space') n = 'play'; else if (SECT[e.code]) { n = 'tab'; const l = SECT[e.code]; arg = e.shiftKey ? 'Fill In ' + l + l : 'Main ' + l; }
    else if (k === 'delete' || k === 'backspace') n = 'clear'; else if (k === 'x') n = 'swap'; else if (k === '[') n = 'prev'; else if (k === ']') n = 'next'; else if (!e.target.matches('.cell') && (k === '+' || k === '=')) n = 'faster'; else if (!e.target.matches('.cell') && k === '-') n = 'slower';
    if (!n) return; e.preventDefault(); if (!e.repeat || /faster|slower|undo|redo|prev|next/.test(n)) command(n, arg);
  });
  addEventListener('keyup', e => { if (e.code === 'Space' && e.target.matches('button') && document.body.dataset.view === 'edit') e.preventDefault(); });
  shell?.onCommand((n, arg) => { if (/^(undo|redo|copy|paste|cut|selectAll)$/.test(n) && document.activeElement?.matches('input')) shell.edit(n); else command(n, arg); });

  // ---------- saving ----------
  $('hint').textContent = hosted ? 'Unzip, copy to USB, open on the keyboard' : 'Copy to USB, open on the keyboard';
  let labelT; const label = ok => { clearTimeout(labelT); if (ok) labelT = setTimeout(label, 2400); const b = $('save'); b.classList.toggle('ok', !!ok); b.firstElementChild.innerHTML = Icons[ok ? 'Check' : 'Save']; b.lastElementChild.textContent = ok ? 'Saved' : 'Save'; };
  const saver = hosted ? Promise.resolve(window.claude.use('downloads')).catch(() => null) : null;
  const nameOf = st => Y.plain(st.name, 24).replace(/^\.+/, '') || 'BeatLy';
  async function bytes(st) {
    const sections = Object.fromEntries(Object.entries(st.sections).map(([k, s]) => [k, { bars: s.bars, land: s.land, grid: Object.fromEntries(E.ROWS.filter(r => !(st.mute && st.mute[r])).map(r => [r, Array.from(s.grid[r], v => loud(r, v))])), ...(s.odd ? { odd: Object.fromEntries(Object.entries(s.odd).filter(([r]) => !off(r)).map(([r, l]) => [r, Object.fromEntries(Object.entries(l).map(([b, q]) => [b, q.map(v => loud(r, v))]))])) } : {}) }]));
    if (!st.style) return Y.write({ name: nameOf(st), bpm: st.bpm, meter: st.meter, unit: st.unit, sub: st.sub, swing: st.swing, kit: st.kit, kit2: st.kit2, kit3: st.kit3, volume: volume(st), part: st.part, sounds: st.sounds, sections });
    const f = (await db.get('files', st.id))?.file; if (!f) throw Error('the original style is gone'); return BeatOpen.patch(await f.arrayBuffer(), { ...st, sections }, st.mute || st.moved || st.level ? Object.keys(sections) : st.changed || []);
  }
  // How loud the drums sit on the keyboard. Opening one of the keyboard's own styles gives a level to match.
  const louder = d => { st.volume = clamp(volume(st) + d, 20, 127); $('vol').textContent = st.volume; again($('vol'), d > 0 ? 'down' : 'up'); sendKit(); label(); keep(); };
  for (const [id, d] of [['softer', -2], ['louder', 2]]) hold($(id), () => louder(d));
  const matchTo = async v => { try { localStorage.setItem('beatly-volume', v); } catch { } for (const r of await db.all('songs')) if (!r.st.style && r.st.volume) { delete r.st.volume; await db.put('songs', r); } say('Your songs now play at ' + v); };
  $('saveAll').onclick = async () => {
    const list = (await db.all('songs')).filter(r => good(r.st)).map(r => st && r.id === st.id ? st : r.st), used = {}, out = []; for (const s of list) { try { let n = nameOf(s); const k = used[n.toLowerCase()] = (used[n.toLowerCase()] || 0) + 1; if (k > 1) n = n.slice(0, 21) + ' ' + k; out.push([n + '.sty', await bytes(s)]); } catch (e) { console.error(e); } } if (!out.length) return;
    if (shell) { try { const p = await shell.saveAll(out); if (p) say(out.length + ' styles saved', 'Show folder', () => shell.show(p)); } catch (e) { console.error(e); say('Can’t save there. Try another folder'); } return; }
    const data = Y.zipAll(out); if (hosted) { try { const d = await saver; if (!d) return say('Can’t save here. Open in a browser'); await d.save({ filename: 'BeatLy styles.zip', data }); } catch (e) { if (e?.code !== 'declined') say('Can’t save here. Open in a browser'); return; } } else download('BeatLy styles.zip', data); say(out.length + ' styles saved');
  };
  const download = (name, data) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
  $('saveT').onclick = () => $('save').click();
  $('save').onclick = async () => {
    let data; const file = nameOf(st); try { data = await bytes(st); } catch (e) { console.error(e); return say('Open the original style again first', 'Open', pickFile); } const no = t => { $('saveS').close(); say(t); };
    if (shell) { try { const p = await shell.save(file + '.sty', data); if (p) { label(true); say('Saved', 'Show file', () => shell.show(p)); } } catch (e) { console.error(e); say('Can’t save there. Try another folder'); } return; }
    if (!hosted) { download(file + '.sty', data); return label(true); }
    $('save').disabled = true;
    try { const d = await saver; if (!d) return no('Can’t save here. Open in a browser'); await d.save({ filename: file + '.zip', data: Y.zip(file + '.sty', data) }); label(true); buzz(12); }
    catch (e) { if (e?.code === 'rate_limited') no('Try again in a moment'); else if (e?.code !== 'declined') no('Can’t save here. Open in a browser'); } finally { $('save').disabled = false; }
  };

  shell?.onUpdate?.(() => { $('update').hidden = false; }); $('update').onclick = () => { if (st) { try { localStorage.setItem('beatly', JSON.stringify(st)); } catch { } } $('update').disabled = true; shell.update(); };
  grooves(); songs();
  const boot = d => { if (busy) return; let s = good(d) ? d : null; if (!s) try { const l = JSON.parse(localStorage.getItem('beatly')); if (good(l) && l.file) s = l; } catch { } if (s) load(s); else view('start'); };
  if (window.claude?.hot?.ready) window.claude.hot.ready(boot); else boot(window.claude?.hot?.data);
  const fit = () => { if (!st) return; two = $('view').clientWidth >= 480; $('board').classList.toggle('two', two); all('.thumb').forEach(t => { t.style.transition = 'none'; slide(t.parentNode); void t.offsetWidth; t.style.transition = ''; }); turn(page); measure(); speeds(); if (!playing) drawWave(); };
  const fitRO = new ResizeObserver(fit); fitRO.observe($('view')); fitRO.observe($('band')); document.fonts?.ready.then(fit);
  // Follows the computer until someone picks light or dark.
  const isDark = () => (document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light')) === 'dark';
  const sunMoon = () => { const d = isDark(); for (const id of ['theme', 'theme0']) { const b = $(id); b.firstElementChild.innerHTML = Icons[d ? 'Sun' : 'Moon']; if (b.children[1]) b.children[1].textContent = d ? 'Light' : 'Dark'; b.title = d ? 'Light theme' : 'Dark theme'; b.setAttribute('aria-label', b.title); } };
  const flipTheme = () => { const t = isDark() ? 'light' : 'dark'; document.documentElement.dataset.theme = t; try { localStorage.setItem('beatly-theme', t); } catch { } shell?.theme?.(t); for (const id of ['theme', 'theme0']) again($(id).firstElementChild, 'turn'); };
  if (!hosted) try { const t = localStorage.getItem('beatly-theme'); if (t) document.documentElement.dataset.theme = t; } catch { }
  $('theme').onclick = $('theme0').onclick = flipTheme; sunMoon();
  const theme = () => { sunMoon(); colors = null; if (st && !playing) drawWave(); }; new MutationObserver(theme).observe(document.documentElement, { attributeFilter: ['data-theme'] }); matchMedia('(prefers-color-scheme:dark)').addEventListener('change', theme);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
}
