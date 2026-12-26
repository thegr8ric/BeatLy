{
  const $ = id => document.getElementById(id), all = (q, r = document) => r.querySelectorAll(q), E = BeatEngine, Y = BeatStyle, hosted = !!window.claude?.use, calm = matchMedia('(prefers-reduced-motion:reduce)'), desk = matchMedia('(min-width:1000px)'), shell = window.beatly || null;
  const draw = root => all('[data-icon]', root).forEach(e => { e.innerHTML = Icons[e.dataset.icon]; e.setAttribute('aria-hidden', 'true'); });
  const NAMES = { crash: 'Crash', ride: 'Ride', open: 'Open hat', hat: 'Closed hat', tomh: 'High tom', toml: 'Low tom', snare: 'Snare', kick: 'Kick' };
  // Laid out like the keyboard's own buttons: each fill sits under its main.
  const TABS = { 'Intro A': 'Intro', 'Main A': 'Main A', 'Main B': 'Main B', 'Main C': 'Main C', 'Main D': 'Main D', 'Fill In BA': 'Break', 'Fill In AA': 'Fill A', 'Fill In BB': 'Fill B', 'Fill In CC': 'Fill C', 'Fill In DD': 'Fill D', 'Ending A': 'End' }, KEYS = Object.keys(TABS);
  const clone = o => JSON.parse(JSON.stringify(o)), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), time = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
  const again = (el, c) => { el.classList.remove(c); void el.offsetWidth; el.classList.add(c); };

  // ---------- state ----------
  let st, buffer = null, peaks = null, undo = [], redo = [], clip = null, mode = 'both', worker = null, job = 0, busy = false, page = 0, touched = 0, loading = false, heard = null, two = false;
  function example() {
    const two = (o, sub = 4) => { const g = E.blank(32); for (const r in o) [...(o[r] + o[r]).slice(0, 32)].forEach((c, i) => { g[r][i] = { x: 88, X: 112, o: 60 }[c] || 0; }); return g; };
    const main = (g, i) => ({ grid: two(g), bars: 2, from: 0, used: 0, origin: 'example' });
    const mains = [main({ hat: 'x...x...x...x...', kick: 'X.......X.......', snare: '....x.......x...' }), main({ hat: 'x.x.x.x.x.x.x.x.', kick: 'X.....x.X.......', snare: '....X.......X..o' }), main({ ride: 'x.x.x.x.x.x.x.x.', kick: 'X.....x.X.x.....', snare: '....X..o.o..X...' }), main({ open: '..x...x...x...x.', hat: 'x...x...x...x...', kick: 'X..x..x.X.x...x.', snare: '....X.......X..o' })];
    const s = E.finish({ mains, fg: [], first: -1 }, [], 16, 4, 4).sections; for (const k in s) s[k].origin = 'example';
    return { v: 1, file: '', dur: 0, name: 'Example beat', bpm: 112, kit: 0, sub: 4, meter: 4, shift: 0, tracked: 112, clarity: 1, bars: [], sections: s, tab: 'Main B' };
  }
  const steps = () => st.meter * st.sub, sec = () => st.sections[st.tab];
  // Heard bars are kept as small whole numbers, so the whole project fits in the browser's own storage.
  const pack = song => song.bars.map(b => ({ t0: +b.t0.toFixed(3), t1: +b.t1.toFixed(3), soft: Object.fromEntries(E.ROWS.map(r => [r, Array.from(b.soft[r], v => Math.round(v * 100) / 100)])) }));
  // Songs and edits stay in this browser. Without storage the app still works, it just forgets.
  const db = (() => {
    const open = new Promise(ok => { try { const r = indexedDB.open('beatly', 1); r.onupgradeneeded = () => { r.result.createObjectStore('songs', { keyPath: 'id' }); r.result.createObjectStore('files', { keyPath: 'id' }); }; r.onsuccess = () => ok(r.result); r.onerror = r.onblocked = () => ok(null); } catch { ok(null); } });
    const run = (store, how, fn) => open.then(d => d && new Promise(ok => { try { const t = d.transaction(store, how), q = fn(t.objectStore(store)); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => ok(null); } catch { ok(null); } }));
    return { put: (s, v) => run(s, 'readwrite', o => o.put(v)), get: (s, id) => run(s, 'readonly', o => o.get(id)), all: s => run(s, 'readonly', o => o.getAll()).then(r => r || []), del: (s, id) => run(s, 'readwrite', o => o.delete(id)) };
  })();
  let keepT; const keep = () => { clearTimeout(keepT); keepT = setTimeout(() => { if (st) try { localStorage.setItem('beatly', JSON.stringify(st)); } catch { } if (st && st.id) db.put('songs', { id: st.id, at: Date.now(), st }).then(songs); }, 300); window.claude?.hot?.snapshot(() => st || {}); };
  const good = s => s && s.v === 1 && s.sections && s.sections[s.tab] && Array.isArray(s.bars);
  const view = v => { if (v === 'edit' && document.body.dataset.view !== 'edit') again($('edit'), 'in'); document.body.dataset.view = v; $('hello').inert = v === 'edit'; $('edit').inert = v !== 'edit'; $('begin').inert = v !== 'start'; hero(v !== 'edit'); };

  // ---------- small parts ----------
  let toastT; function say(text, label, fn) { const t = $('toast'), b = t.lastElementChild; t.firstElementChild.textContent = text; b.hidden = !label; b.textContent = label || ''; b.onclick = () => { t.classList.remove('on'); fn(); }; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), label ? 6000 : 2600); }
  const buzz = n => { try { navigator.vibrate?.(n); } catch { } };
  function slide(tray) { const on = tray.querySelector('[aria-selected=true],[aria-pressed=true]'); let t = tray.querySelector('.thumb'); if (!on || !on.offsetWidth) return; const fresh = !t; if (fresh) { t = document.createElement('div'); t.className = 'thumb'; t.style.transition = 'none'; tray.append(t); } t.style.width = on.offsetWidth + 'px'; t.style.height = on.offsetHeight + 'px'; t.style.transform = `translate(${on.offsetLeft}px,${on.offsetTop}px)`; if (fresh) { void t.offsetWidth; t.style.transition = ''; } }
  const press = (tray, test) => { all('button', tray).forEach(b => b.setAttribute('aria-pressed', test(b))); slide(tray); };
  // In a computer window the panels stay open at the sides; in a small one they are sheets.
  const SIDES = [['timeS', 'p1'], ['moreS', 'p2'], ['saveS', 'p3'], ['songS', 'left']];
  function dock() { for (const [d, p] of SIDES) { const a = $(desk.matches ? d : p), b = $(desk.matches ? p : d); if (desk.matches && $(d).open) $(d).close(); [...a.children].filter(e => !e.matches('.grab')).forEach(e => b.append(e)); } }
  dock(); desk.addEventListener('change', () => { dock(); if (st) render(false); });
  function sheet(d) { if (desk.matches) return again($(SIDES.find(s => s[0] === d.id)[1]), 'wink'); d.style.removeProperty('--drag'); d.showModal(); all('.tray', d).forEach(slide); }
  all('dialog').forEach(d => {
    d.addEventListener('click', e => { if (e.target === d) { const r = d.getBoundingClientRect(); if (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right) d.close(); } });
    let y0 = null; const h = d.querySelector('.grab'); // pull a sheet down to close it
    h.onpointerdown = e => { y0 = e.clientY; h.setPointerCapture(e.pointerId); d.style.transition = 'none'; };
    h.onpointermove = e => { if (y0 != null) d.style.setProperty('--drag', Math.max(0, e.clientY - y0) + 'px'); };
    h.onpointerup = h.onpointercancel = e => { if (y0 == null) return; const far = e.clientY - y0 > 70; y0 = null; d.style.transition = ''; void d.offsetWidth; if (far) d.close(); else d.style.setProperty('--drag', '0px'); };
  });

  // ---------- first screen ----------
  const HERO = { hat: 'x.x.x.x.x.x.x.x.', snare: '....x.......x...', kick: 'x.....x.x.x.....' }; let heroT, heroI = 0;
  $('hero').innerHTML = Object.entries(HERO).map(([r, p]) => `<div><i data-icon="${r}"></i>${[...p].map(c => `<b${c === 'x' ? ' class="x"' : ''}></b>`).join('')}</div>`).join('');
  function hero(on) { clearInterval(heroT); if (!on || calm.matches) return; heroT = setInterval(() => { if (document.hidden) return; const i = heroI++ % 16; for (const d of $('hero').children) { all('.on', d).forEach(b => b.classList.remove('on')); const b = d.children[i + 1]; if (b.className.includes('x')) { b.classList.add('on'); again(d.firstElementChild, 'hit'); } } }, 134); }
  // While it listens, the same steps fill up from left to right.
  let shown = 0; function progress(text, p) { $('what').textContent = text; shown = p ? Math.max(shown, p) : 0; $('pct').textContent = Math.round(shown * 100) + '%'; for (const d of $('hero').children) [...d.children].slice(1).forEach((b, i) => b.classList.toggle('got', b.classList.contains('x') && i < shown * 16)); $('load').style.opacity = p > 0 && p < 1 ? 1 : 0; $('load').style.transform = `scaleX(${shown})`; }

  // ---------- drawing ----------
  $('kits').innerHTML = Y.KITS.map(([n, p]) => `<button class="pill" data-kit="${p}">${n}</button>`).join('');
  $('tabs').innerHTML = KEYS.map(k => `<button role="tab" data-tab="${k}">${TABS[k]}</button>`).join('');
  $('lanes').innerHTML = E.ROWS.map(r => `<button data-lane="${r}" aria-label="${NAMES[r]}"><i data-icon="${r}"></i><span>${NAMES[r]}</span></button>`).join('');
  draw(document);
  let cells = {}, xs = [], cw = 0;
  function render(pop = true) {
    $('title').textContent = st.file ? st.file.replace(/\.[^.]+$/, '') : 'Demo'; tempo(); $('name').value = st.name; label();
    $('again').hidden = !!buffer; $('again').lastElementChild.textContent = st.file ? (loading ? 'Loading song' : 'Reopen song') : 'Open MP3 or FLAC'; $('again').disabled = loading; $('wave').style.visibility = buffer ? '' : 'hidden';
    press($('feel'), b => +b.dataset.sub === st.sub); press($('beats'), b => +b.dataset.meter === st.meter); $('found').textContent = st.found || st.bpm; const m = st.shift > st.meter ? st.shift - st.meter * 2 : st.shift; $('moved').textContent = m ? (m > 0 ? '+' : '−') + Math.abs(m) / 2 : '0';
    all('[data-kit]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.kit === st.kit)); section(pop);
  }
  const tempo = () => { $('meta').textContent = st.file ? time(st.dur) : st.bars.length ? '' : 'No song yet'; $('bpm').textContent = st.bpm; };
  function section(pop = true) {
    const s = sec(), n = s.bars * steps(), sub = st.sub; page = Math.min(page, s.bars - 1);
    all('[data-tab]').forEach(b => { const on = b.dataset.tab === st.tab; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; }); slide($('tabs'));
    let html = ''; for (let b = 0; b < s.bars; b++) { html += '<div class="barp">'; for (let q = 0; q < st.meter; q++) { html += '<div class="beat">'; for (let k = 0; k < sub; k++) { const i = b * steps() + q * sub + k; for (const r of E.ROWS) html += `<button class="cell" data-r="${r}" data-i="${i}" tabindex="-1" style="--x:${i}"></button>`; } html += '</div>'; } html += '</div>'; }
    const t = $('track'); t.innerHTML = html + '<div id="head"></div>'; t.classList.toggle('single', s.bars === 1); cells = {}; for (const r of E.ROWS) cells[r] = []; all('.cell', t).forEach(c => { cells[c.dataset.r][c.dataset.i] = c; paint(c); }); cells.kick[0].tabIndex = 0;
    if (pop) again(t, 'pop'); else t.classList.remove('pop');
    $('pages').className = 'tray' + (s.bars === 1 ? ' one' : ''); $('pages').innerHTML = Array.from({ length: s.bars }, (_, i) => `<button data-page="${i}">Bar ${i + 1}</button>`).join(''); turn(page); measure();
    const src = s.origin === 'song' && st.bars.length; $('origin').textContent = src ? 'Bar ' + (s.from + 1) : st.file ? 'Added' : 'Demo'; $('origin').classList.toggle('alone', !st.bars.length); $('prev').hidden = $('next').hidden = !st.bars.length; $('prev').disabled = src && s.from <= 0; $('next').disabled = s.from >= st.bars.length - s.bars;
    lanes(); buttons(); all('#mode button').forEach(b => { b.disabled = b.dataset.mode !== 'drums' && !songPart(); }); press($('mode'), b => b.dataset.mode === effMode()); glide();
  }
  const buttons = () => { $('undo').disabled = !undo.length; $('redo').disabled = !redo.length; $('paste').disabled = !clip; };
  function measure() { const t = $('track'), L = cells.kick; if (!L) return; const o = t.getBoundingClientRect().left; xs = L.map(c => c.getBoundingClientRect().left - o); cw = L[0].getBoundingClientRect().width; $('head').style.width = cw + 'px'; }
  function turn(p) { page = p; $('track').style.transform = two ? '' : `translateX(calc(${-p} * (100% + 12px)))`; press($('pages'), b => +b.dataset.page === p); }
  function paint(c) {
    const v = sec().grid[c.dataset.r][c.dataset.i], i = +c.dataset.i; c.style.setProperty('--c', v ? clamp(100 - (v - 20) * .95, 0, 78) + '%' : '100%'); c.classList.toggle('h', !!v);
    c.setAttribute('aria-label', `${NAMES[c.dataset.r]}, bar ${1 + Math.floor(i / steps())} beat ${1 + Math.floor(i % steps() / st.sub)} step ${1 + i % st.sub}, ${!v ? 'off' : v < 75 ? 'soft' : v < 108 ? 'normal' : 'loud'}`);
  }
  // The song strip. Bars grow in when a song opens, and the marked part glides to its new place.
  let grow = 1, mk = null, colors = null, waveRAF = 0;
  function drawWave(pos) {
    const c = $('wave'); if (!buffer || !peaks) return; const w = c.clientWidth, h = c.clientHeight, d = devicePixelRatio || 1; if (!w) return; if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); }
    if (!colors) { const g = n => { c.style.color = `var(--${n})`; return getComputedStyle(c).color; }; colors = [g('faint'), g('accent'), g('ink')]; }
    const x = c.getContext('2d'), n = Math.floor((w + 2) / 5); x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, w, h);
    for (const hot of [0, 1]) { x.fillStyle = colors[hot]; x.beginPath(); for (let i = 0; i < n; i++) { const t = (i + .5) / n * st.dur, on = mk && t >= mk.a - st.dur / n * .6 && t <= mk.b + st.dur / n * .6; if (!!on !== !!hot) continue; const a = Math.floor(i / n * peaks.length), b = Math.max(a + 1, Math.floor((i + 1) / n * peaks.length)); let m = 0; for (let k = a; k < b; k++) m = Math.max(m, peaks[k]); const g = clamp(grow * 1.6 - i / n * .6, 0, 1), bh = Math.max(3, m * h * (1 - Math.pow(1 - g, 3)) * (hot ? 1 : .86)); x.roundRect(i * (w + 2) / n, (h - bh) / 2, 3, bh, 1.5); } x.fill(); }
    if (pos != null) { x.fillStyle = colors[2]; x.beginPath(); x.roundRect(pos / st.dur * w - 1.25, 0, 2.5, h, 1.25); x.fill(); }
  }
  function glide() { cancelAnimationFrame(waveRAF); if (!buffer) return; const p = songPart(), from = mk, t0 = performance.now(); const f = now => { const k = calm.matches ? 1 : clamp((now - t0) / 320, 0, 1), e = 1 - Math.pow(1 - k, 3); mk = p ? { a: from ? from.a + (p.t0 - from.a) * e : p.t0, b: from ? from.b + (p.t1 - from.b) * e : p.t1 } : null; if (grow < 1) grow = calm.matches ? 1 : Math.min(1, grow + .028); if (!playing) drawWave(); if (k < 1 || grow < 1) waveRAF = requestAnimationFrame(f); }; waveRAF = requestAnimationFrame(f); }

  // ---------- listening ----------
  function engine() {
    if (worker) return worker;
    const code = $('engine').textContent + ';let S;onmessage=e=>{const{x,opts,id}=e.data;try{let song;if(x){const r=BeatEngine.listen(x,opts,p=>postMessage({id,p}));S=r.S;song=r.song}else song=BeatEngine.arrange(S,opts,p=>postMessage({id,p}));postMessage({id,song})}catch(err){postMessage({id,error:String(err)})}}';
    worker = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))); return worker;
  }
  function listen(x, opts) {
    return new Promise((ok, no) => { const id = ++job, w = engine(); w.onerror = no; w.onmessage = e => { if (e.data.id !== id) return; if (e.data.p != null) progress(e.data.p < .7 ? 'Listening' : 'Finding the drums', .12 + .86 * e.data.p); else if (e.data.error) no(e.data.error); else ok(e.data.song); }; w.postMessage({ x, opts, id }, x ? [x.buffer] : []); });
  }
  const put = song => Object.assign(st, { found: Math.round(song.bpm), bpm: Math.round(song.bpm), sub: song.sub, meter: song.meter, shift: song.shift, tracked: song.tracked, clarity: song.clarity, bars: pack(song), sections: song.sections });
  const pickFile = () => { ready(); all('dialog[open]').forEach(d => d.close()); $('file').click(); };
  const decode = async f => new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, E.SR).decodeAudioData(await f.arrayBuffer());
  const mono = buf => { const x = new Float32Array(buf.length); for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < x.length; i++) x[i] += d[i] / buf.numberOfChannels; } return x; };
  const outline = buf => { const x = buf.getChannelData(0), pk = new Float32Array(1200); let top = 0; for (let i = 0; i < x.length; i += 7) { const k = Math.floor(i / x.length * 1200), v = Math.abs(x[i]); if (v > pk[k]) pk[k] = v; if (v > top) top = v; } for (let k = 0; k < 1200; k++) pk[k] /= top || 1; return pk; };
  const fresh = () => { undo = []; redo = []; clip = null; page = 0; mk = null; grow = 0; };
  async function open(file, over) {
    if (!file || busy) return; const id = file.name + '|' + file.size, old = !over && await db.get('songs', id); if (old && good(old.st)) { await load(old.st, file); return say('Your edits are back', 'Start over', () => open(file, true)); }
    if (busy) return; stop(); all('dialog[open]').forEach(d => d.close()); busy = true; const prior = st; progress('Opening', 0); view('listen');
    const back = t => { busy = false; st = prior; view(st ? 'edit' : 'start'); progress('', 0); say(t, 'Open', pickFile); };
    try {
      const buf = await decode(file); if (buf.duration < 8) return back('That song is too short'); if (buf.duration > 1200) return back('That file is over 20 minutes');
      progress('Listening', .1); const song = await listen(mono(buf), {}); if (!song || !song.bars.length) return back('No steady beat found');
      clearTimeout(keepT); loading = false; st = example(); buffer = buf; peaks = outline(buf); heard = id; fresh(); put(song); Object.assign(st, { id, file: file.name, dur: buf.duration, name: Y.plain(file.name.replace(/\.[^.]+$/, ''), 24) || 'My style', tab: 'Main B' });
      progress('Done', 1); buzz(12); await new Promise(r => setTimeout(r, calm.matches ? 0 : 380)); busy = false; view('edit'); render(); keep(); progress('', 0); db.put('files', { id, file });
      if (st.clarity < .2) say('This beat is hard to hear', 'Fix timing', () => sheet($('timeS')));
    } catch (e) { console.error(e); heard = null; back('Can’t open that file'); }
  }
  // Brings back a song from the list, with its edits, without listening to it again.
  async function load(s, file) {
    if (busy) return;    stop(); all('dialog[open]').forEach(d => d.close()); if (st && st.id && st.id !== s.id) { clearTimeout(keepT); await db.put('songs', { id: st.id, at: Date.now(), st }); }
    st = s; buffer = peaks = null; fresh(); loading = !!s.id; view('edit'); render(); keep(); if (!s.id) return;
    try { file = file || (await db.get('files', s.id))?.file; const buf = file && await decode(file); if (st !== s) return; loading = false; if (buf) { buffer = buf; peaks = outline(buf); } if (file) db.put('files', { id: s.id, file }); } catch (e) { console.error(e); if (st !== s) return; loading = false; }
    render(false);
  }
  async function library() { if (await songs() && !desk.matches) sheet($('songS')); else pickFile(); }
  async function songs() {
    const list = (await db.all('songs')).filter(r => good(r.st)).sort((a, b) => a.st.file.localeCompare(b.st.file, undefined, { numeric: true }));
    $('songs').replaceChildren(...list.map(r => { const d = document.createElement('div'), title = r.st.file.replace(/\.[^.]+$/, ''); d.className = 'song' + (st && st.id === r.id ? ' on' : ''); d.innerHTML = '<button class="menu"><i data-icon="Wave"></i><span><b></b><small></small></span></button><button class="round"><i data-icon="Trash"></i></button>'; d.querySelector('b').textContent = title; d.querySelector('small').textContent = `${time(r.st.dur)} · ${r.st.bpm}`; d.lastElementChild.setAttribute('aria-label', 'Remove ' + title); draw(d);
      d.firstElementChild.onclick = () => st && st.id === r.id ? $('songS').close() : load(r.st);
      d.lastElementChild.onclick = async () => { const f = await db.get('files', r.id); if (st && st.id === r.id) { stop(); clearTimeout(keepT); st = null; buffer = peaks = null; try { localStorage.removeItem('beatly'); } catch { } view('start'); } await db.del('songs', r.id); await db.del('files', r.id); $('songS').close(); const left = list.find(q => q !== r); if (!st && left) load(left.st); else songs(); say(title + ' removed', 'Undo', async () => { if (f) await db.put('files', f); await db.put('songs', r); await load(r.st); }); }; return d; }));
    return list.length;
  }
  async function retime(o) {
    if (busy || !buffer) return; const was = !!playing, before = clone(st); stop(); busy = true; all('#feel button,#beats button,#half,#dbl,#earlier,#later').forEach(b => { b.disabled = true; }); shown = 0; progress('', .05);
    try { const cold = heard !== st.id; heard = st.id; const song = await listen(cold ? mono(buffer) : null, { bpm: st.tracked, sub: st.sub, meter: st.meter, shift: st.shift, ...o }); if (!song || !song.bars.length) say('That doesn’t fit this song'); else { put(song); undo = []; redo = []; render(); keep(); if (was) start(); say('Timing changed', 'Undo', () => { stop(); st = before; render(); keep(); }); } } catch (e) { console.error(e); say('That doesn’t fit this song'); }
    busy = false; progress('', 0); all('#feel button,#beats button,#half,#dbl,#earlier,#later').forEach(b => { b.disabled = false; });
  }

  // ---------- sound ----------
  let ac, kitBuf, playing = null;
  function drums(ac) {
    const sr = ac.sampleRate, mk = (len, f) => { const b = ac.createBuffer(1, Math.ceil(len * sr), sr), d = b.getChannelData(0); let hp = 0, last = 0; const noise = c => { const n = Math.random() * 2 - 1; hp = c * (hp + n - last); last = n; return hp; }; for (let i = 0; i < d.length; i++) { const t = i / sr; d[i] = f(t, noise) * Math.min(1, (len - t) * 60); } return b; }, sin = p => Math.sin(2 * Math.PI * p);
    const metal = t => (Math.sign(sin(t * 3170)) + Math.sign(sin(t * 4211)) + Math.sign(sin(t * 5433)) + Math.sign(sin(t * 6907))) / 4, tom = f => mk(.45, (t, n) => sin(f * t + 14 * (1 - Math.exp(-t * 22)) * f / 110) * Math.exp(-t * 9) * .8 + n(.5) * Math.exp(-t * 90) * .2);
    return { kick: mk(.4, (t, n) => sin(47 * t + 2.6 * (1 - Math.exp(-t * 38))) * Math.exp(-t * 9) + n(.6) * Math.exp(-t * 300) * .4), snare: mk(.28, (t, n) => n(.72) * Math.exp(-t * 17) * .75 + sin(188 * t + .6 * (1 - Math.exp(-t * 60))) * Math.exp(-t * 26) * .55), hat: mk(.09, (t, n) => (n(.25) * 1.1 + metal(t) * .12) * Math.exp(-t * 60) * .7), open: mk(.5, (t, n) => (n(.25) * 1.1 + metal(t) * .12) * Math.exp(-t * 8) * .6), ride: mk(.8, (t, n) => (n(.2) * .5 + metal(t) * .2) * Math.exp(-t * 6) * .4 + sin(2900 * t) * Math.exp(-t * 14) * .1), crash: mk(1.6, (t, n) => (n(.45) * .9 + metal(t) * .1) * Math.exp(-t * 3) * .7), tomh: tom(150), toml: tom(88) };
  }
  const ready = () => { if (!ac) { ac = new (window.AudioContext || window.webkitAudioContext)(); kitBuf = drums(ac); } if (ac.state !== 'running') ac.resume(); };
  const hit = (r, v, t, out) => { const b = ac.createBufferSource(), a = ac.createGain(); b.buffer = kitBuf[r]; a.gain.value = Math.pow(v / 127, 1.5) * .8; b.connect(a).connect(out || ac.destination); b.start(t || 0); };
  const songPart = () => { const s = sec(), a = st.bars[s.from], b = st.bars[s.from + s.bars - 1]; return buffer && s.origin === 'song' && a ? { t0: a.t0, t1: (b || a).t1 } : null; };
  const effMode = () => songPart() ? mode : 'drums';
  function start(at = 0) {
    ready(); const s = sec(), m = effMode(), p = songPart(), n = s.bars * steps(), dur = m === 'drums' ? s.bars * st.meter * 60 / st.bpm : p.t1 - p.t0, i0 = at % n, me = playing = { m, p, n, dur, t0: ac.currentTime + .06 - i0 / n * dur, next: i0, src: [] };
    const out = me.out = ac.createGain(); out.connect(ac.destination); me.lag = ac.outputLatency || ac.baseLatency || 0;
    if (m !== 'drums') { const b = ac.createBufferSource(); b.buffer = buffer; b.loop = true; b.loopStart = p.t0; b.loopEnd = p.t1; const g = ac.createGain(); g.gain.value = m === 'both' ? .5 : .9; b.connect(g).connect(out); b.start(ac.currentTime + .06, p.t0 + i0 / n * dur); me.src.push(b); }
    const tick = () => { if (playing !== me) return; const g = sec().grid; while (me.t0 + me.next * dur / n < ac.currentTime + .15) { const i = me.next % n, t = me.t0 + me.next * dur / n; if (m !== 'song') for (const r of E.ROWS) if (g[r][i] && !off(r)) hit(r, g[r][i], Math.max(t, ac.currentTime), out); me.next++; } };
    me.timer = setInterval(tick, 30); tick(); me.shown = -1; $('head').classList.add('on'); $('play').classList.add('on'); $('play').setAttribute('aria-label', 'Stop');
    const frame = () => {
      if (playing !== me) return; const el = Math.max(0, ac.currentTime - me.lag - me.t0) % dur, f = el / dur * n, i = Math.min(n - 1, Math.floor(f)); me.i = i;
      const nx = i + 1 < n && Math.floor((i + 1) / steps()) === Math.floor(i / steps()) ? xs[i + 1] : xs[i] + cw; $('head').style.transform = `translateX(${xs[i] + (nx - xs[i]) * (f - i)}px)`; $('ring').style.strokeDashoffset = 100 - f / n * 100;
      if (i !== me.shown) { me.shown = i; const g = sec().grid; for (const r of E.ROWS) if (g[r][i] && !off(r)) { again(cells[r][i], 'hit'); again(document.querySelector(`[data-lane=${r}]`), 'hit'); } const pg = Math.floor(i / steps()); if (!two && pg !== page && performance.now() - touched > 2500) turn(pg); }
      if (p && m !== 'drums') drawWave(p.t0 + el); requestAnimationFrame(frame);
    };
    frame();
  }
  function stop() { if (!playing) return; const me = playing; playing = null; clearInterval(me.timer); me.out.gain.setTargetAtTime(0, ac.currentTime, .01); me.src.forEach(b => b.stop(ac.currentTime + .1)); setTimeout(() => me.out.disconnect(), 300); $('head').classList.remove('on'); $('play').classList.remove('on'); $('play').setAttribute('aria-label', 'Play'); $('ring').style.strokeDashoffset = 100; drawWave(); }
  // Carries on from the same step of the bar, so switching sections never drops the beat.
  const carry = () => { if (!playing) return; const i = (playing.i || 0) + 1; stop(); start(i % steps()); };

  // ---------- drawing beats by hand ----------
  const mark = () => { undo.push({ tab: st.tab, s: clone(sec()) }); if (undo.length > 200) undo.shift(); redo = []; };
  const swap = (a, b) => { const u = a.pop(); if (!u) return; b.push({ tab: u.tab, s: clone(st.sections[u.tab]) }); const same = u.tab === st.tab && u.s.bars === sec().bars && u.s.from === sec().from; st.tab = u.tab; st.sections[u.tab] = u.s; if (same) { all('.cell').forEach(paint); buttons(); } else { section(); carry(); } keep(); };
  const set = (c, v) => { const g = sec().grid[c.dataset.r]; if (g[c.dataset.i] === v) return; g[c.dataset.i] = v; paint(c); };
  const done = () => { sec().edited = true; buttons(); keep(); };
  let g = null; const LOUD = 100;
  const bubble = (c, v) => { const b = $('bub'), r = c.getBoundingClientRect(); b.textContent = v < 75 ? 'Soft' : v < 108 ? 'Normal' : 'Loud'; b.classList.add('on'); b.style.transform = `translate(${clamp(r.left + r.width / 2 - b.offsetWidth / 2, 8, innerWidth - b.offsetWidth - 8)}px,${Math.max(8, r.top - 52)}px)`; };
  $('view').onpointerdown = e => {
    const c = e.target.closest('.cell'); if (!c || g || e.button) return; c.focus({ preventScroll: true }); $('track').classList.remove('pop'); touched = performance.now(); $('view').setPointerCapture(e.pointerId); mark(); ready();
    const had = sec().grid[c.dataset.r][c.dataset.i]; g = { c, had, id: e.pointerId, y: e.clientY, erase: !!had, moved: false }; if (!had) { set(c, LOUD); buzz(6); if (!playing) hit(c.dataset.r, LOUD); }
    // hold a step, then slide up or down for loudness
    g.t = setTimeout(() => { if (!g || g.moved) return; g.loud = sec().grid[c.dataset.r][c.dataset.i]; g.v0 = g.loud; c.classList.add('hold'); buzz(14); bubble(c, g.loud); }, 300);
  };
  $('view').onpointermove = e => {
    if (!g || e.pointerId !== g.id) return; if (g.loud) { const v = Math.round(clamp(g.v0 + (g.y - e.clientY) * .9, 45, 124)); if (v !== g.loud) { g.loud = v; set(g.c, v); bubble(g.c, v); } return; }
    // draws along one drum's row
    const row = cells[g.c.dataset.r], x = e.clientX, q = row.find(c => { const r = c.getBoundingClientRect(); return x >= r.left - 2 && x <= r.right + 2; }); if (!q || (q === g.c && !g.moved)) return;
    if (!g.moved) { g.moved = true; clearTimeout(g.t); if (g.erase) set(g.c, 0); } if (q !== g.last) { g.last = q; set(q, g.erase ? 0 : sec().grid[q.dataset.r][q.dataset.i] || LOUD); buzz(4); }
  };
  const up = e => { if (!g || e.pointerId !== g.id) return; clearTimeout(g.t); touched = performance.now(); if (g.loud) { g.c.classList.remove('hold'); $('bub').classList.remove('on'); if (!playing) hit(g.c.dataset.r, g.loud); } else if (g.erase && !g.moved && e.type === 'pointerup') set(g.c, 0); g = null; done(); };
  $('view').onpointerup = up; $('view').onpointercancel = up;
  $('view').oncontextmenu = e => { e.preventDefault(); const c = e.target.closest('.cell'); if (c && !g && sec().grid[c.dataset.r][c.dataset.i]) { mark(); set(c, 0); done(); } };
  let spun = 0; $('view').addEventListener('wheel', e => { const c = e.target.closest('.cell'), v = c && sec().grid[c.dataset.r][c.dataset.i]; if (!v || g) return; e.preventDefault(); $('track').classList.remove('pop'); if (performance.now() - spun > 700) mark(); spun = performance.now(); const n = clamp(v - Math.sign(e.deltaY) * 6, 45, 124); set(c, n); bubble(c, n); clearTimeout(g0); g0 = setTimeout(() => $('bub').classList.remove('on'), 700); done(); }, { passive: false }); let g0;
  const flip = c => { mark(); const v = sec().grid[c.dataset.r][c.dataset.i]; set(c, v ? 0 : LOUD); done(); };
  $('view').onclick = e => { const c = e.target.closest('.cell'); if (c && e.detail === 0 && e.pointerType === '') flip(c); };
  $('view').onkeydown = e => {
    const c = e.target.closest('.cell'); if (!c) return; if (e.key === 'Enter') { e.preventDefault(); return flip(c); }
    if ('+=-'.includes(e.key)) { const v = sec().grid[c.dataset.r][c.dataset.i]; if (v) { mark(); set(c, clamp(v + (e.key === '-' ? -12 : 12), 45, 124)); done(); } return; }
    const d = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key]; if (!d) return; e.preventDefault(); const q = cells[E.ROWS[E.ROWS.indexOf(c.dataset.r) + d[0]]]?.[+c.dataset.i + d[1]]; if (q) { c.tabIndex = -1; q.tabIndex = 0; const p = Math.floor(q.dataset.i / steps()); if (p !== page) turn(p); q.focus({ preventScroll: true }); }
  };
  // Tap a drum to switch it off everywhere: it goes quiet here and is left out of the saved file.
  const off = r => !!(st.mute && st.mute[r]);
  const lanes = () => all('[data-lane]').forEach(b => { const o = off(b.dataset.lane); b.classList.toggle('off', o); b.setAttribute('aria-pressed', !o); cells[b.dataset.lane].forEach(c => c.classList.toggle('mute', o)); });
  $('lanes').onclick = e => { const b = e.target.closest('[data-lane]'); if (!b) return; const r = b.dataset.lane; st.mute = { ...st.mute, [r]: !off(r) }; ready(); if (!off(r)) { if (!playing) hit(r, 110); again(b, 'hit'); } buzz(8); lanes(); say(NAMES[r] + (off(r) ? ' off' : ' on')); keep(); };

  // ---------- buttons ----------
  $('tabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (!b || b.dataset.tab === st.tab) return; st.tab = b.dataset.tab; page = 0; section(); carry(); keep(); };
  $('tabs').onkeydown = e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!d) return; const b = document.querySelector(`[data-tab="${KEYS[(KEYS.indexOf(st.tab) + d + KEYS.length) % KEYS.length]}"]`); b.click(); b.focus(); };
  $('pages').onclick = e => { const b = e.target.closest('[data-page]'); if (b) { touched = performance.now(); turn(+b.dataset.page); } };
  $('mode').onclick = e => { const b = e.target.closest('[data-mode]'); if (!b) return; mode = b.dataset.mode; press($('mode'), q => q === b); carry(); };
  const takeFrom = i => { const s = sec(), from = clamp(i, 0, Math.max(0, st.bars.length - s.bars)); st.sections[st.tab] = { grid: E.take({ bars: st.bars, steps: steps() }, from, s.bars), bars: s.bars, from, used: s.bars, origin: 'song' }; section(); carry(); keep(); };
  const move = d => { mark(); const s = sec(); takeFrom(s.origin === 'song' ? s.from + d : s.from); }; $('prev').onclick = () => move(-1); $('next').onclick = () => move(1);
  // Tap or drag along the song to take the drums from there.
  let scrub = false; const barAt = e => st.bars.findIndex(b => (e.clientX - $('wave').getBoundingClientRect().left) / $('wave').clientWidth * st.dur < b.t1), aim = e => { const i = barAt(e); if (i >= 0 && (sec().from !== i || sec().origin !== 'song')) takeFrom(i); };
  $('wave').onpointerdown = e => { if (!st.bars.length) return; scrub = true; $('wave').setPointerCapture(e.pointerId); mark(); aim(e); }; $('wave').onpointermove = e => { if (scrub) aim(e); }; $('wave').onpointerup = $('wave').onpointercancel = () => { scrub = false; };
  $('undo').onclick = () => swap(undo, redo); $('redo').onclick = () => swap(redo, undo); $('play').onclick = () => playing ? stop() : start(!two && page ? page * steps() : 0);
  $('copy').onclick = () => { clip = clone(sec().grid); buttons(); $('moreS').close(); say(TABS[st.tab] + ' copied'); };
  $('paste').onclick = () => { mark(); const s = sec(), n = s.bars * steps(); for (const r of E.ROWS) s.grid[r] = Array.from({ length: n }, (_, i) => clip[r][i % clip[r].length]); $('moreS').close(); section(); done(); };
  $('clear').onclick = () => { mark(); sec().grid = E.blank(sec().bars * steps()); all('.cell').forEach(paint); done(); $('moreS').close(); say(TABS[st.tab] + ' cleared', 'Undo', () => swap(undo, redo)); };
  $('choose').onclick = $('again').onclick = $('add').onclick = pickFile; $('open').onclick = library; $('file').onchange = e => { open(e.target.files[0]); e.target.value = ''; };
  $('demo').onclick = () => { ready(); st = example(); view('edit'); render(); start(); };
  for (const t of ['dragover', 'dragleave', 'drop']) addEventListener(t, e => { e.preventDefault(); document.body.classList.toggle('drag', t === 'dragover'); if (t === 'drop') open(e.dataTransfer.files[0]); });
  $('toTime').onclick = () => buffer ? sheet($('timeS')) : loading ? say('Still loading the song') : say('Open the song first', 'Open', pickFile); $('toMore').onclick = () => sheet($('moreS')); $('toSave').onclick = () => { label(); sheet($('saveS')); };
  $('half').onclick = () => retime({ bpm: Math.max(40, st.tracked / 2), shift: 0 }); $('dbl').onclick = () => retime({ bpm: Math.min(260, st.tracked * 2), shift: 0 });
  $('feel').onclick = e => { const b = e.target.closest('[data-sub]'); if (b && !busy && +b.dataset.sub !== st.sub) { press($('feel'), q => q === b); retime({ sub: +b.dataset.sub }); } }; $('beats').onclick = e => { const b = e.target.closest('[data-meter]'); if (b && !busy && +b.dataset.meter !== st.meter) { press($('beats'), q => q === b); retime({ meter: +b.dataset.meter, shift: 0 }); } };
  const nudge = d => retime({ shift: (st.shift + d + st.meter * 2) % (st.meter * 2) }); $('earlier').onclick = () => nudge(-1); $('later').onclick = () => nudge(1);
  $('name').oninput = e => { st.name = e.target.value; label(); keep(); }; $('kits').onclick = e => { const b = e.target.closest('[data-kit]'); if (!b) return; st.kit = +b.dataset.kit; all('[data-kit]').forEach(q => q.setAttribute('aria-pressed', q === b)); label(); keep(); };
  const faster = d => { st.bpm = clamp(st.bpm + d, 30, 260); tempo(); again($('bpm'), d > 0 ? 'down' : 'up'); $('bpm').classList.remove(d > 0 ? 'up' : 'down'); label(); if (effMode() === 'drums') carry(); keep(); };
  for (const [id, d] of [['slower', -1], ['faster', 1]]) { let t, w; const b = $(id), end = () => { clearTimeout(w); clearInterval(t); }; b.onpointerdown = () => { ready(); faster(d); w = setTimeout(() => { t = setInterval(() => faster(d), 70); }, 400); }; b.onpointerup = b.onpointerleave = b.onpointercancel = end; b.onclick = e => { if (e.detail === 0) faster(d); }; }
  const press1 = id => { const b = $(id); if (b && !b.disabled) b.click(); };
  const DO = { open: () => { if (!busy) pickFile(); }, save: () => { if (!st) return; if (desk.matches) press1('save'); else press1('toSave'); }, play: () => press1('play'), undo: () => press1('undo'), redo: () => press1('redo'), copy: () => press1('copy'), paste: () => press1('paste'), clear: () => press1('clear'), prev: () => press1('prev'), next: () => press1('next'), faster: () => faster(1), slower: () => faster(-1), tab: k => document.querySelector(`[data-tab="${k}"]`).click(), mode: m => { const b = document.querySelector(`[data-mode=${m}]`); if (!b.disabled) b.click(); } };
  const command = (name, arg) => { if (name === 'open' || document.body.dataset.view === 'edit' && !document.querySelector('dialog[open]')) DO[name]?.(arg); };
  const mac = /mac/i.test(navigator.platform), SECT = { Digit1: 'A', Digit2: 'B', Digit3: 'C', Digit4: 'D' };
  all('[data-key]').forEach(k => { k.textContent = (mac ? '⌘' : 'Ctrl ') + k.dataset.key; });
  for (const [id, t] of [['play', 'Play or stop (Space)'], ['undo', `Undo (${mac ? '⌘' : 'Ctrl+'}Z)`], ['redo', `Redo (${mac ? '⇧⌘Z' : 'Ctrl+Y'})`], ['prev', 'Earlier bar ( [ )'], ['next', 'Later bar ( ] )'], ['slower', 'Slower ( − )'], ['faster', 'Faster ( + )']]) $(id).title = t;
  addEventListener('keydown', e => {
    if (e.target.matches('input') || document.querySelector('dialog[open]')) { if (e.target.id === 'name' && e.key === 'Enter') e.target.blur(); if (!((e.ctrlKey || e.metaKey) && /^[os]$/i.test(e.key))) return; }
    const k = e.key.toLowerCase(), c = e.ctrlKey || e.metaKey; let n, arg;
    if (c) { n = k === 'z' ? (e.shiftKey ? 'redo' : 'undo') : { y: 'redo', c: 'copy', v: 'paste', o: 'open', s: 'save' }[k]; if (k === 'c' && String(getSelection())) return; }
    else if (e.altKey) return; else if (e.code === 'Space') n = 'play'; else if (SECT[e.code]) { n = 'tab'; const l = SECT[e.code]; arg = e.shiftKey ? 'Fill In ' + l + l : 'Main ' + l; }
    else if (k === 'delete' || k === 'backspace') n = 'clear'; else if (k === '[') n = 'prev'; else if (k === ']') n = 'next'; else if (!e.target.matches('.cell') && (k === '+' || k === '=')) n = 'faster'; else if (!e.target.matches('.cell') && k === '-') n = 'slower';
    if (!n) return; e.preventDefault(); if (!e.repeat || /faster|slower|undo|redo|prev|next/.test(n)) command(n, arg);
  });
  addEventListener('keyup', e => { if (e.code === 'Space' && e.target.matches('button') && document.body.dataset.view === 'edit') e.preventDefault(); });
  shell?.onCommand((n, arg) => { if (/^(undo|redo|copy|paste|cut|selectAll)$/.test(n) && document.activeElement?.matches('input')) shell.edit(n); else command(n, arg); });

  // ---------- saving ----------
  $('hint').textContent = hosted ? 'Unzip, copy to USB, open on the keyboard' : 'Copy to USB, open on the keyboard';
  let labelT; const label = ok => { clearTimeout(labelT); if (ok) labelT = setTimeout(label, 2400); const b = $('save'); b.classList.toggle('ok', !!ok); b.firstElementChild.innerHTML = Icons[ok ? 'Check' : 'Save']; b.lastElementChild.textContent = ok ? 'Saved' : 'Save'; };
  const saver = hosted ? Promise.resolve(window.claude.use('downloads')).catch(() => null) : null;
  $('save').onclick = async () => {
    const file = Y.plain(st.name, 24).replace(/^\.+/, '') || 'BeatLy', data = Y.write({ name: file, bpm: st.bpm, meter: st.meter, sub: st.sub, kit: st.kit, sections: Object.fromEntries(Object.entries(st.sections).map(([k, s]) => [k, { bars: s.bars, grid: Object.fromEntries(E.ROWS.filter(r => !off(r)).map(r => [r, s.grid[r]])) }])) }), no = t => { $('saveS').close(); say(t); };
    if (shell) { try { const p = await shell.save(file + '.sty', data); if (p) { label(true); say('Saved', 'Show file', () => shell.show(p)); } } catch (e) { console.error(e); say('Can’t save there. Try another folder'); } return; }
    if (!hosted) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' })); a.download = file + '.sty'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); return label(true); }
    $('save').disabled = true;
    try { const d = await saver; if (!d) return no('Can’t save here. Open in a browser'); await d.save({ filename: file + '.zip', data: Y.zip(file + '.sty', data) }); label(true); buzz(12); }
    catch (e) { if (e?.code === 'rate_limited') no('Try again in a moment'); else if (e?.code !== 'declined') no('Can’t save here. Open in a browser'); } finally { $('save').disabled = false; }
  };

  const boot = d => { if (busy) return; let s = good(d) ? d : null; if (!s) try { const l = JSON.parse(localStorage.getItem('beatly')); if (good(l) && l.file) s = l; } catch { } if (s) load(s); else view('start'); };
  if (window.claude?.hot?.ready) window.claude.hot.ready(boot); else boot(window.claude?.hot?.data);
  const fit = () => { if (!st) return; two = $('view').clientWidth >= 560; $('board').classList.toggle('two', two); all('.thumb').forEach(t => { t.style.transition = 'none'; slide(t.parentNode); void t.offsetWidth; t.style.transition = ''; }); turn(page); measure(); if (!playing) drawWave(); };
  const fitRO = new ResizeObserver(fit); fitRO.observe($('view')); fitRO.observe($('band')); document.fonts?.ready.then(fit);
  const theme = () => { colors = null; if (st && !playing) drawWave(); }; new MutationObserver(theme).observe(document.documentElement, { attributeFilter: ['data-theme'] }); matchMedia('(prefers-color-scheme:dark)').addEventListener('change', theme);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
}
