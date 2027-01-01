/* The window around the editor: menus, right-click menus, side panels and the status bar. It works by pressing the
   editor's own buttons, so a menu item is always as available as the button it stands for. */
{
  const $ = id => document.getElementById(id), root = $('edit'), shell = window.beatly || null, mac = /mac/i.test(navigator.platform), ctrl = k => mac ? '⌘' + k : 'Ctrl+' + k;
  if (shell && mac) document.documentElement.classList.add('mac'); // a Mac has its menus at the top of the screen
  const one = q => typeof q === 'string' ? (/^[\w]+$/.test(q) ? $(q) : document.querySelector(q)) : q, editing = () => document.body.dataset.view === 'edit';
  // [label, shortcut, button or function, kind]
  const press = (label, key, q, ticks) => ({ label, key, run: () => one(q).click(), off: () => { const b = one(q); return !editing() || !b || b.disabled || b.hidden; }, on: ticks && (() => /true/.test(one(q)?.getAttribute('aria-pressed') + one(q)?.getAttribute('aria-selected'))) }), act = (label, key, run, on) => ({ label, key, run, on, off: () => false }), gap = null;
  const part = (label, key, k) => press(label, key, `[data-tab="${k}"]`, true);

  // ---------- side panels ----------
  // Wide windows remember what was open. In narrower ones the panels start closed, to leave room for the drums.
  const LIMIT = { l: [170, 420, 228], r: [240, 400, 268] }, mid = matchMedia('(max-width:1059px)'), slim = matchMedia('(max-width:899px)');
  let kept = {}; try { kept = JSON.parse(localStorage.getItem('beatly-panels')) || {}; } catch { } let now = {};
  const store = () => { try { localStorage.setItem('beatly-panels', JSON.stringify(kept)); } catch { } };
  function lay() {
    root.classList.toggle('noL', !now.l); root.classList.toggle('noR', !now.r); $('sideL').setAttribute('aria-pressed', !!now.l); $('sideR').setAttribute('aria-pressed', !!now.r);
    for (const [k, v] of [['l', '--l'], ['r', '--rw']]) { const w = Math.min(LIMIT[k][1], Math.max(LIMIT[k][0], kept[k + 'w'] || LIMIT[k][2])); $(k === 'l' ? 'left' : 'right').style.setProperty('--wide', w + 'px'); now[k] ? root.style.setProperty(v, w + 'px') : root.style.removeProperty(v); }
  }
  const settle = () => { now = { l: !mid.matches && kept.l !== false, r: !slim.matches && kept.r !== false }; lay(); };
  const side = (k, open = !now[k]) => { now[k] = open; if (!mid.matches) { kept[k] = open; store(); } lay(); };
  $('sideL').onclick = () => side('l'); $('sideR').onclick = () => side('r'); mid.addEventListener('change', settle); slim.addEventListener('change', settle); settle(); addEventListener('beatly-settings', () => side('r', true));
  for (const [id, k, sign] of [['gripL', 'l', 1], ['gripR', 'r', -1]]) {
    const g = $(id), size = w => { kept[k + 'w'] = Math.min(LIMIT[k][1], Math.max(LIMIT[k][0], Math.round(w))); lay(); }, width = () => $(k === 'l' ? 'left' : 'right').offsetWidth; let from = null; g.title = 'Drag to resize. Double-click to reset';
    g.onpointerdown = e => { from = { x: e.clientX, w: width() }; g.setPointerCapture(e.pointerId); root.classList.add('pull'); }; g.onpointermove = e => { if (from) size(from.w + (e.clientX - from.x) * sign); }; g.onpointerup = g.onpointercancel = () => { from = null; root.classList.remove('pull'); store(); };
    g.ondblclick = () => { delete kept[k + 'w']; lay(); store(); }; g.onkeydown = e => { const d = { ArrowLeft: -12, ArrowRight: 12 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); size(width() + d * sign); store(); } };
  }

  // ---------- menus ----------
  const theme = () => $(editing() ? 'theme' : 'theme0').click(), dark = () => (document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light')) === 'dark';
  const MENUS = {
    File: () => [act('Open…', ctrl('O'), () => $('add').click()), press('Save style…', ctrl('S'), 'save'), press('Save all styles…', '', 'saveAll'), ...(shell ? [gap, act('Exit', 'Alt+F4', () => window.close())] : [])],
    Edit: () => [press('Undo', ctrl('Z'), 'undo'), press('Redo', mac ? '⇧⌘Z' : 'Ctrl+Y', 'redo'), gap, press('Copy', ctrl('C'), 'copy'), press('Paste', ctrl('V'), 'paste'), { ...act('Copy to…', '', () => ask('copy')), off: () => !editing() }, press('Clear', 'Del', 'clear'), gap, press('Drums in the grid…', '', 'drumsAll'), press('Drum sounds…', '', 'toSounds'), press('Build A to D', '', 'ramp'), press('Keep this beat', '', 'star')],
    Play: () => [press('Play or stop', 'Space', 'play'), gap, press('Drums', '', '[data-mode=drums]', true), press('Song', '', '[data-mode=song]', true), press('Both', '', '[data-mode=both]', true), gap, ...($('feelOf').hidden ? [] : [press('Exact', '', '[data-free=""]', true), press('Creative', '', '[data-free="1"]', true), gap]), press('Faster', '+', 'faster'), press('Slower', '−', 'slower'), ...($('keys').hidden ? [] : [gap, press('Play on the keyboard', '', 'keys', true)])],
    Section: () => [...['A', 'B', 'C'].map(l => part('Intro ' + l, '', 'Intro ' + l)), gap, ...['A', 'B', 'C', 'D'].map((l, i) => part('Main ' + l, i + 1 + '', 'Main ' + l)), gap, ...['A', 'B', 'C', 'D'].map((l, i) => part('Fill ' + l, 'Shift+' + (i + 1), `Fill In ${l}${l}`)), part('Break', '', 'Fill In BA'), gap, ...['A', 'B', 'C'].map(l => part('Ending ' + l, '', 'Ending ' + l)), gap, press('Feel by part…', '', 'byPart'), press('Another from this song', 'X', 'swap'), press('Earlier bar', '[', 'prev'), press('Later bar', ']', 'next'), press('Next hit to check', '', 'doubts')],
    View: () => [{ ...act('Songs panel', '', () => side('l'), () => now.l), off: () => !editing() }, { ...act('Settings panel', '', () => side('r'), () => now.r), off: () => !editing() }, gap, act('Dark theme', '', theme, dark), ...(shell?.view ? [gap, act('Zoom in', ctrl('+'), () => shell.view('in')), act('Zoom out', ctrl('−'), () => shell.view('out')), act('Actual size', ctrl('0'), () => shell.view('reset')), gap, act('Full screen', 'F11', () => shell.view('full'))] : [])],
    Help: () => [act('Shortcuts', 'F1', keys), act(shell ? 'Check for updates…' : 'What’s new', '', updates)],
  };
  // A window opens with nothing in it picked, so its Close button isn't ringed.
  const showModal = HTMLDialogElement.prototype.showModal; HTMLDialogElement.prototype.showModal = function () { showModal.call(this); this.focus(); };
  const KEYS = [['Space', 'Play or stop'], ['1 to 4', 'Main A to D'], ['Shift+1 to 4', 'Fill A to D'], ['X', 'Another one from this song'], ['[ and ]', 'Earlier or later bar'], ['+ and −', 'Tempo'], ['Click or drag', 'Draw or remove hits'], ['Right-click a beat', 'Straight or triplet'], ['Scroll on a hit', 'Softer or louder'], ['Del', 'Clear the section'], [ctrl('Z'), 'Undo'], [mac ? '⇧⌘Z' : 'Ctrl+Y', 'Redo'], [ctrl('C') + ', ' + ctrl('V'), 'Copy and paste the section'], [ctrl('O'), 'Open a song or style'], [ctrl('S'), 'Save style']];
  function keys() { $('keyList').replaceChildren(...KEYS.flatMap(([k, t]) => { const a = document.createElement('dt'), b = document.createElement('dd'); a.textContent = k; b.textContent = t; return [a, b]; })); const d = $('keyS'); if (!d.open && !document.querySelector('dialog[open]')) d.showModal(); }

  let drop = null, owner = null, back = null;
  function shut(focus) { if (!drop) return; drop.remove(); drop = null; owner?.setAttribute('aria-expanded', false); if (focus) back?.focus?.({ preventScroll: true }); owner = null; }
  function pop(items, x, y, from) {
    shut(); back = from || document.activeElement; owner = from || null; from?.setAttribute('aria-expanded', true); const d = drop = document.createElement('div'); d.className = 'drop'; d.setAttribute('role', 'menu');
    for (const m of items) { if (!m) { d.append(document.createElement('hr')); continue; } const b = document.createElement('button'), i = document.createElement('i'), t = document.createElement('span'), k = document.createElement('kbd'), on = m.on?.(); b.setAttribute('role', m.on ? 'menuitemcheckbox' : 'menuitem'); if (m.on) b.setAttribute('aria-checked', !!on); if (on) i.innerHTML = Icons.Check; t.textContent = m.label; k.textContent = m.key || ''; b.append(i, t, k); b.disabled = m.off(); b.tabIndex = -1; b.onpointermove = () => { if (document.activeElement !== b) b.focus({ preventScroll: true }); }; b.onclick = () => { shut(true); m.run(); }; d.append(b); }
    document.body.append(d); d.style.left = Math.max(4, Math.min(x, innerWidth - d.offsetWidth - 4)) + 'px'; d.style.top = Math.max(4, Math.min(y, innerHeight - d.offsetHeight - 4)) + 'px'; d.tabIndex = -1; d.focus({ preventScroll: true });
    d.oncontextmenu = e => e.preventDefault();
    d.onkeydown = e => { e.stopPropagation(); const l = [...d.querySelectorAll('button:not(:disabled)')], i = l.indexOf(document.activeElement), go = n => l[(n + l.length) % l.length]?.focus(); if (e.key === 'Tab') { e.preventDefault(); return shut(true); } if (e.key === 'Escape' || e.key === 'Alt') { e.preventDefault(); shut(true); } else if (e.key === 'ArrowDown') { e.preventDefault(); go(i + 1); } else if (e.key === 'ArrowUp') { e.preventDefault(); go(i < 0 ? -1 : i - 1); } else if (owner && /^Arrow(Left|Right)$/.test(e.key)) { e.preventDefault(); const t = [...$('menus').children]; show(t[(t.indexOf(owner) + (e.key === 'ArrowRight' ? 1 : -1) + t.length) % t.length], true); } };
  }
  function show(b, first) { const r = b.getBoundingClientRect(), before = owner ? back : document.activeElement; pop(MENUS[b.textContent](), r.left, r.bottom + 3, b); back = before; if (first) drop.querySelector('button:not(:disabled)')?.focus(); }
  for (const name of Object.keys(MENUS)) { const b = document.createElement('button'); b.textContent = name; b.setAttribute('role', 'menuitem'); b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', false); b.onpointerdown = e => { e.preventDefault(); if (e.button) return; owner === b ? shut(true) : show(b); }; b.onpointerenter = () => { if (owner && owner !== b) show(b); }; b.onclick = e => { if (e.detail === 0) show(b, true); }; $('menus').append(b); }
  addEventListener('pointerdown', e => { if (drop && !drop.contains(e.target) && !$('menus').contains(e.target)) shut(); }, true); addEventListener('blur', () => shut()); addEventListener('resize', () => shut());
  // Alt on its own opens the menus from the keys, as in other Windows programs.
  let alt = false; addEventListener('keydown', e => { alt = e.key === 'Alt' && !e.repeat; if (e.key === 'F1') { e.preventDefault(); keys(); } if (e.key === 'F10' && !document.querySelector('dialog[open]')) { e.preventDefault(); show($('menus').firstElementChild, true); } }); addEventListener('pointerdown', () => { alt = false; }); addEventListener('keyup', e => { if (e.key === 'Alt' && alt && !mac && !document.querySelector('dialog[open]')) { e.preventDefault(); show($('menus').firstElementChild, true); } alt = false; });

  // ---------- right-click ----------
  const ask = (what, r) => dispatchEvent(new CustomEvent('beatly-drum', { detail: { what, r } }));
  function lane(b, x, y, from) { const mute = b.querySelector('[data-lane]'), part = b.querySelector('.part'), r = b.dataset.row; pop([act('Copy to…', '', () => ask('copy', r)), ...(r === 'kick' ? [] : [act('Change to…', '', () => ask('change', r))]), act('Sound…', '', () => ask('sound', r)), gap, act('Play this drum', '', () => mute.click(), () => mute.getAttribute('aria-pressed') === 'true'), act(`Move to Rhythm ${part.textContent === '1' ? 2 : 1}`, '', () => part.click())], x, y); back = from || back; if (from) drop.querySelector('button').focus(); }
  $('lanes').addEventListener('click', e => { const to = e.target.closest('.to'); if (!to) return; const q = to.getBoundingClientRect(); lane(to.closest('.lane'), q.left, q.bottom + 3, to); });
  addEventListener('contextmenu', e => {
    if (e.target.matches?.('input')) return; e.preventDefault(); const at = q => e.target.closest?.(q); let b;
    if (b = at('.song:not(.wait)')) { const [use, gone] = b.querySelectorAll('button'); return pop([act(b.matches('.groove') ? 'Use here' : 'Open', '', () => use.click()), act('Remove', '', () => gone.click())], e.clientX, e.clientY); }
    if ((b = at('#tabs button')) && !b.disabled) { b.click(); return pop([act('Copy to…', '', () => ask('copy')), press('Feel by part…', '', 'byPart'), gap, press('Copy', ctrl('C'), 'copy'), press('Paste', ctrl('V'), 'paste'), press('Clear', 'Del', 'clear'), gap, press('Another from this song', 'X', 'swap'), press('Keep this beat', '', 'star')], e.clientX, e.clientY); }
    if (e.feel) { const { r, b, n, hit } = e.feel, turn = (at, n) => dispatchEvent(new CustomEvent('beatly-feel', { detail: { r, b: at, n } })); return pop([...(hit ? [act('Remove hit', '', () => dispatchEvent(new CustomEvent('beatly-off', { detail: hit }))), gap] : []), act('Straight beat', '', () => turn(b, 4), () => n === 4), act('Triplet beat', '', () => turn(b, 3), () => n === 3), act('Fast triplets', '', () => turn(b, 6), () => n === 6), gap, act('Whole row straight', '', () => turn(null, 4)), act('Whole row triplet', '', () => turn(null, 3)), gap, act('Whole part straight', '', () => turn('part', 4)), act('Whole part triplet', '', () => turn('part', 3))], e.clientX, e.clientY); }
    if (b = at('.lane')) return lane(b, e.clientX, e.clientY);
  });

  // ---------- updates ----------
  // The program looks for a new version by itself. This window shows where that stands, and what changed.
  const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number), i = x.findIndex((v, i) => v !== y[i]); return i >= 0 && x[i] > y[i]; };
  let up = { state: 'idle' };
  function tellUpdate() {
    const { state, version, p, notes } = up, go = $('upGo'), text = { idle: '', checking: 'Looking for a new version', latest: 'You have the newest version', loading: `Getting ${version}, ${Math.round(p * 100)}%`, ready: `${version} is ready. It also installs when you close BeatLy`, failed: 'Couldn’t check. Are you online?', stuck: `${version} is out, but couldn’t be installed here`, off: 'Updates work in the installed program' };
    $('upName').textContent = 'BeatLy ' + BeatNews.version; $('upText').textContent = shell ? text[state] : 'Browser copy'; $('upBar').hidden = state !== 'loading'; $('upBar').style.setProperty('--p', p || 0);
    go.hidden = !shell || state === 'off'; go.disabled = state === 'checking' || state === 'loading'; go.textContent = state === 'ready' ? 'Restart now' : 'Check now'; go.classList.toggle('main', state === 'ready'); $('ver').textContent = state === 'ready' ? 'Update ready' : state === 'loading' ? `Updating ${Math.round(p * 100)}%` : BeatNews.version; $('ver').classList.toggle('new', state === 'ready');
    const list = BeatNews.notes.filter(n => !newer(n.v, BeatNews.version)); if (version && notes?.length) list.unshift({ v: version, list: notes });
    $('news').replaceChildren(...list.flatMap(n => { const h = document.createElement('h3'), u = document.createElement('ul'); h.textContent = 'New in ' + n.v; u.append(...n.list.map(t => { const l = document.createElement('li'); l.textContent = t; return l; })); return [h, u]; }));
  }
  function updates() { tellUpdate(); const d = $('updS'); if (!d.open && !document.querySelector('dialog[open]')) d.showModal(); if (shell?.check && /idle|latest|failed/.test(up.state)) shell.check(); }
  $('ver').onclick = updates; $('upGo').onclick = () => up.state === 'ready' ? $('update').click() : shell.check(); shell?.onUpdateState?.(s => { up = s; tellUpdate(); }); tellUpdate();

  // ---------- status bar ----------
  // Says what the thing under the pointer does.
  const tip = $('tip'); addEventListener('pointerover', e => { const b = e.target.closest?.('[title]'); tip.textContent = b ? b.title : ''; });
  $('wave').title = 'Click to take the drums from there';
  shell?.onCommand((n, arg) => { if (n === 'panel') side(arg); if (n === 'theme') theme(); if (n === 'keys') keys(); if (n === 'updates') updates(); });
}
