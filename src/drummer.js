/* The creative drummer. It takes the parts as the song has them and plays them the way a skilled drummer would: the same beat,
   with strong and light hits, soft touches between them, hats that open into the next phrase, and rolls built on accents.
   Every hit stays exactly on its step, the kick keeps the song's own pattern, and the congas are another player: left alone. */
(function (root) {
  'use strict';
  const E = root.BeatEngine, L = E.LEVEL, MAINS = ['Main A', 'Main B', 'Main C', 'Main D'], SNARES = ['snare', 'clap'], DRUMS = ['snare', 'clap', 'rim', 'tomh', 'toml'], CYMBALS = ['hat', 'ride', 'shaker', 'tamb', 'cowbell'];
  const put = v => Math.max(1, Math.min(124, Math.round(v))), copy = g => { const o = {}; for (const r of E.ROWS) o[r] = (g[r] || g.kick.map(() => 0)).slice(); return o; };

  /* Where a roll leans. Groups of three across the beat are the way of rumba, sebene and most African praise; a song with its
     snare squarely on two and four is played in even groups, and triplets in threes. */
  const LEAN = { cross: { 1: ['4', '31'], 2: ['332', '323', '233'], 3: ['33222', '3333', '33 24'], 4: ['332332', '33424', '333322', '3 333 4'] }, square: { 1: ['4', '22'], 2: ['422', '332', '2222'], 3: ['44 22', '33222', '4 332'], 4: ['442222', '44 332', '333322'] } };
  // The drums the leaning hits walk over: s the snare, h the high tom, l the low one.
  const WALK = [['s'], ['ssh', 'shl', 'sl'], ['shl', 'shsl', 'sshl'], ['shhl', 'shslhl', 'hhll', 'shlshl']], ROW = { s: 'snare', h: 'tomh', l: 'toml' };

  // What kind of beat the song has, and a number of its own, so that two songs don't get the same rolls.
  function style(sections, sub, meter) {
    let off = 0, all = 0, seed = 7; for (const n of MAINS) { const g = sections[n] && sections[n].grid; if (!g) continue; for (let s = 0; s < g.kick.length; s++) { if (g.kick[s]) seed = (seed * 31 + s) % 99991; if (SNARES.some(r => g[r][s] > 60)) { all++; off += s % sub !== 0; seed = (seed * 31 + s + 64) % 99991; } } }
    return { seed, cross: sub === 4 && off > all * .4, sub, meter, steps: meter * sub };
  }
  const chance = seed => () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };

  /* Strong on the beat, lighter between, and never two hits in a row quite the same. Where the song was heard well enough to say
     how hard each hit is played, that counts as much as the rule. */
  function shape(g, x, level, wave, heard) {
    const own = (r, s) => { const h = heard && heard.hard && heard.hard[r], v = h && h[s % h.length]; return v ? (1 + v / 100) / 2 : 1; };
    const { sub, steps } = x, N = g.kick.length, half = sub === 6 ? 3 : sub === 4 ? 2 : 0, on = (r, s) => g[r][(s + N) % N] > 0;
    for (const r of CYMBALS) for (let s = 0; s < N; s++) if (g[r][s]) g[r][s] = put(g[r][s] * level * (s % sub === 0 ? 1.06 : s % sub === half && half ? .86 : .7) * own(r, s) * (1 + .04 * wave() - .02));
    for (let s = 0; s < N; s++) {
      if (g.open[s]) g.open[s] = put(g.open[s] * level * (.96 + .05 * wave()));
      // of two kicks close together, the first leads into the second
      if (g.kick[s]) g.kick[s] = put(g.kick[s] * own('kick', s) * (s % steps === 0 ? 1.03 : on('kick', s + 1) ? .84 : s % sub === 0 ? .97 : .92));
      if (g.rim[s]) g.rim[s] = put(g.rim[s] * own('rim', s) * (s % sub === 0 ? 1.04 : on('rim', s + 1) || on('rim', s - 1) ? .8 : .92));
      for (const r of SNARES) if (g[r][s] > 60) g[r][s] = put(g[r][s] * level * own('snare', s) * (on(r, s + 1) ? .86 : 1.02));
    }
  }
  /* A main part of one or two bars becomes a phrase of four; a longer one keeps its length. The third bar is the first again; the fourth answers it with a short lead into the
     next round. From A to D the touches grow in number and the hats open up. The touches go
     first where the song itself has something faint on the snare. */
  function main(m, lv, x, busier, heard) {
    const { sub, steps } = x, rnd = chance(x.seed + lv * 977), bars = m.bars > 2 ? m.bars : 4, N = bars * steps, src = copy(m.grid), n = src.kick.length, g = E.blank(N); for (const r of E.ROWS) for (let s = 0; s < N; s++) g[r][s] = src[r][s % n] || 0;
    // quiet verses are played on closed hats, and the ride waits for the bigger parts
    if (lv === 0 && busier) for (let s = 0; s < N; s++) if (g.ride[s]) { if (!g.open[s]) g.hat[s] = L.hat; g.ride[s] = 0; }
    const often = heard && heard.often, usual = (r, s) => often[r][s % often[r].length], beat = sub === 6 ? 3 : sub === 4 ? 2 : 1;
    if (often) {
      // The time never stops: where the song's cymbals keep going and this bar of it has holes, they are filled in.
      // A pattern the drummer leaves open on purpose stays open: there, the missing steps are rarely heard.
      const kept = s => CYMBALS.some(r => g[r][s]) || g.open[s], on = [0, 0], miss = [0, 0]; for (let s = 0; s < N; s += beat) { const l = kept(s) ? on : miss; l[0] += usual('time', s); l[1]++; }
      if (on[1] < miss[1] * 1.5 && miss[0] / miss[1] >= Math.max(30, on[1] ? on[0] / on[1] * .65 : 0)) { const r = hits(g, ['ride']) > hits(g, ['hat']) ? 'ride' : 'hat'; for (let s = 0; s < N; s += beat) if (!kept(s)) g[r][s] = L[r]; }
      // A hat thrown open on every beat belongs to songs that have it. Elsewhere the ride carries the biggest part.
      if (m.origin === 'made') { let o = 0, c = 0; for (let s = 0; s < N; s++) if (g.open[s]) { o += usual('open', s); c++; } if (c >= bars * 2 && o / c < 20) for (let s = 0; s < N; s++) { if (g.open[s] || g.hat[s]) g.ride[s] = L.ride; g.open[s] = g.hat[s] = 0; } }
      // The soft touches are placed anew, only where this drummer has them.
      for (let s = 0; s < N; s++) if (g.snare[s] && g.snare[s] < 60) g.snare[s] = 0;
    }
    shape(g, x, [.9, .96, 1, 1.05][lv], rnd, heard);
    const hit = s => DRUMS.some(r => g[r][(s + N) % N] > 50), snared = hits(g, SNARES) > 0, lead = N - sub;
    if (lv && snared) for (let b = 0; b < bars; b++) {
      const full = Array.from({ length: steps }, (_, s) => hit(b * steps + s)).filter(Boolean).length, list = []; if (full > steps * .5) continue;
      for (let s = 0; s < steps; s++) { const q = b * steps + s; if (hit(q)) continue; if (often) { const v = usual('snare', q); if (v >= (b % 2 ? 12 : 25)) list.push([v + rnd(), q]); continue; } if (s % sub === 0 || q > lead) continue; list.push([(hit(q - 1) ? .4 : 0) + (hit(q + 1) ? .25 : 0) - (g.kick[q] ? .3 : 0) + (heard ? 2.5 * (heard.faint[q % heard.faint.length] || 0) / 100 : 0) - (s === steps - 1 ? .3 : 0) + rnd() * (b % 2 ? .35 : .15), q]); }
      list.sort((a, c) => c[0] - a[0]); const got = []; for (const [, q] of list) { if (got.length >= Math.min(lv, Math.floor(steps / 2) - full)) break; if (got.some(k => Math.abs(k - q) < 2)) continue; got.push(q); g.snare[q] = put(27 + 5 * lv + 9 * rnd()); }
    }
    // The hats open on the last half beat of a phrase, and in the bigger parts of every bar pair. The next closed one shuts them.
    const half = sub === 3 ? 2 : sub === 6 ? 3 : sub >> 1; for (let b = 1; b < bars; b += 2) { const s = b * steps + steps - sub + half; if (b < bars - 1 && lv < 2 || g.open[s]) continue; if (['hat', 'ride'].some(r => hits(g, [r]) > 0) && !hits(g, ['open'], s - half, s)) { g.open[s] = put(L.open * [.8, .88, .96, 1][lv]); g.hat[s] = g.ride[s] = 0; if (g.hat[s + 1]) g.hat[s + 1] = 0; } }
    // The answer at the end of the fourth bar. It is shorter than a fill, and it makes way for the song's own hits. It is the drummer's own where one was heard.
    const say = sub === 4 ? [[['rim', 3, 40]], [['snare', 1, 34], ['snare', 3, 52]], [['snare', 1, 46], ['snare', 2, 60], ['snare', 3, 76]], [['snare', 1, 62], ['tomh', 2, 82], ['toml', 3, 92]]][lv] : [[['rim', sub - 1, 40]], [['snare', sub - 1, 50]], [['snare', sub - 2, 56], ['snare', sub - 1, 74]], [['tomh', sub - 2, 80], ['toml', sub - 1, 92]]][lv];
    if (lv && snared && heard && heard.turn) heard.turn.forEach(([r, s], i) => { const q = N - steps + s; if (!hit(q)) { g[r][q] = put(L[r] * (.5 + .1 * lv + .08 * i)); if (r !== 'snare') g.snare[q] = 0; } });
    else if (lv || hits(g, ['rim'])) for (const [r, at, v] of say) if (!hit(lead + at) && !SNARES.some(d => src[d][(lead + at) % n] > 50)) { g[r][lead + at] = put(v); if (r !== 'rim' && r !== 'snare') g.snare[lead + at] = 0; }
    return { ...m, grid: g, bars, doubt: {} };
  }
  function hits(g, rows, a = 0, b = g.kick.length) { let c = 0; for (const r of rows) for (let s = a; s < b; s++) c += g[r][s] > 0; return c; }

  // The groupings that fit the way this song's own rolls strike come first; the drummer changes between the best two.
  function leaning(x, beats, from) {
    const l = [...LEAN.cross[beats], ...LEAN.square[beats]].map(v => v.replace(/ /g, '')).filter((v, i, a) => a.indexOf(v) === i); if (!x.roll) return LEAN[x.cross ? 'cross' : 'square'][beats];
    const all = x.roll.slice(from), mean = all.reduce((a, b) => a + b, 0) / all.length, fit = v => { let s = from, t = 0; for (const w of v) { t += (x.roll[s] || 0) - mean; s += +w; } return t / Math.sqrt(v.length); }; return l.sort((a, b) => fit(b) - fit(a)).slice(0, 2);
  }
  /* A roll from step `from` to the end of the bar. The hands never stop: strong hits walk over the drums and soft ones fill the
     space between them, all growing towards the cymbal on the next one. */
  function roll(g, from, lv, x, turn) {
    const { sub, steps } = x, len = steps - from, beats = Math.max(1, Math.min(4, Math.round(len / sub))), sets = sub === 4 ? leaning(x, beats, from) : null, groups = sets ? [...sets[turn % sets.length].replace(/ /g, '')].map(Number) : [], lean = new Set(); let at = from; if (!sets) for (; at < steps; at += lv > 1 && at >= steps - sub ? 1 : sub === 6 ? 3 : sub) lean.add(at); else for (const w of groups) { if (at < steps) lean.add(at); at += w; }
    const plain = x.toms != null && x.toms < 25, walk = plain ? ['s', 's', 'ssh', 'ssssshl'][lv] : WALK[lv][(turn >> 2) % WALK[lv].length], /* a drummer who rolls on the snare keeps to it, and turns to the toms last */ list = [...lean], last = steps - sub; for (const r of [...DRUMS, ...CYMBALS, 'open', 'crash']) for (let s = from; s < steps; s++) g[r][s] = 0;
    let voice = 's'; for (let s = from; s < steps; s++) { const p = (s - from) / len, k = list.indexOf(s); if (k >= 0) voice = walk[Math.min(walk.length - 1, Math.floor(k / list.length * walk.length))];
      // in the last beat the soft hits move to the drum that leads, and nearly match it
      const strong = k >= 0, r = ROW[strong || lv && s >= last ? voice : 's']; g[r][s] = put(strong ? L[r] * (.88 + .16 * p) : L[r] * (s >= last ? .71 + .18 * p : .44 + .3 * p)); }
    if (!g.kick.some(Boolean)) for (let s = from; s < steps; s++) g.kick[s] = s % sub === 0 ? put(L.kick * (.86 + .1 * (s - from) / len)) : 0;
  }
  // The song's own roll: its drums stay, and only the weight of the hits changes.
  function weigh(g, from, x) { const N = g.kick.length; for (let s = from; s < N; s++) { const p = (s - from) / Math.max(1, N - from); for (const r of DRUMS) if (g[r][s]) { const turn = s === from || !g[r][s - 1], beat = s % x.sub === 0; g[r][s] = put(g[r][s] * (beat || turn ? .92 + .14 * p : .62 + .3 * p)); } } }

  /* parts: the style's sections as the song has them; detail: what BeatLy heard of how they are played. Gives new ones, and leaves the old untouched. */
  /* A part in the other feel is played on a grid of that feel, and put back afterwards. Where a drum leaves the grid for single
     beats only, the song's own hits stay: soft touches there would blur the two feels. */
  function play(parts, song) {
    const { sub, meter } = song, n = sub === 4 ? 3 : sub === 3 ? 4 : 0, groups = { [sub]: {}, [n]: {} }, all = {}; for (const k in parts) { const m = parts[k]; if (!m) continue; const q = m.odd && n ? E.recast(m, sub, n) : m; groups[m.odd && n && !q.odd ? n : sub][k] = m.odd && n && !q.odd ? q : m; }
    for (const [size, l] of Object.entries(groups)) if (Object.keys(l).length) { const own = +size === sub, made = perform(l, { sub: +size, meter, detail: own ? song.detail : null }); for (const k in made) all[k] = own ? mixed(l[k], made[k], sub) : E.recast(made[k], n, sub); }
    return Object.fromEntries(Object.keys(parts).filter(k => all[k]).map(k => [k, all[k]]));
  }
  function mixed(from, to, sub) {
    if (!from.odd) return to; const n = from.grid.kick.length / sub, N = to.grid.kick.length / sub, out = { ...to, odd: {} };
    for (const l of [['kick'], DRUMS, [...CYMBALS, 'open'], ['crash']]) for (let b = 0; b < N; b++) if (l.some(r => from.odd[r] && from.odd[r][b % n])) for (const r of l) { for (let k = 0; k < sub; k++) out.grid[r][b * sub + k] = from.grid[r][b % n * sub + k]; const o = from.odd[r] && from.odd[r][b % n]; if (o) (out.odd[r] = out.odd[r] || {})[b] = o.slice(); }
    for (const r in from.odd) for (let b = 0; b < N; b++) { const o = from.odd[r][b % n]; if (o && !(out.odd[r] && out.odd[r][b])) (out.odd[r] = out.odd[r] || {})[b] = o.slice(); } return out;
  }
  function perform(parts, { sub, meter, detail }) {
    const x = { ...style(parts, sub, meter), roll: detail && detail.roll, toms: detail ? detail.toms : null }, out = {}, { steps } = x, start = g => { let s = steps; while (s > 0 && DRUMS.some(r => g[r][s - 1] > 60)) s--; return s; }, ridden = m => m && hits(m.grid, ['ride']) > 0;
    for (const n in parts) {
      const m = parts[n], lv = MAINS.indexOf(n), f = /^Fill In ([A-D])\1/.exec(n), rnd = chance(x.seed + n.length * 31 + n.charCodeAt(n.length - 1)); if (!m) continue;
      if (lv >= 0) { out[n] = main(m, lv, x, ridden(m) && MAINS.slice(1).some(k => ridden(parts[k])), detail && detail.mains['ABCD'[lv]]); continue; }
      const g = copy(m.grid), crash = g.crash.slice();
      if (f && m.bars === 1) {
        const k = 'ABCD'.indexOf(f[1]), from = Math.min(start(g), steps - sub), long = Math.min(from - from % sub, steps - sub * Math.min(meter, k + 1)); shape(g, x, 1, rnd);
        // The song's own rolls are kept, and only weighed. A song without any gets the drummer's.
        if (m.origin === 'song') weigh(g, long, x); else roll(g, long, k, x, x.seed + k * 5); g.crash = crash; out[n] = { ...m, grid: g, doubt: {} }; continue;
      }
      shape(g, x, 1, rnd); if (m.land) { const N = g.kick.length, one = E.blank(steps); for (const r of E.ROWS) one[r] = g[r].slice(N - steps); const from = start(one); if (steps - from >= sub) weigh(g, N - steps + from, x); } out[n] = { ...m, grid: g, doubt: {} };
    }
    return out;
  }
  root.BeatDrummer = { play, style };
})(typeof globalThis !== 'undefined' ? globalThis : this);
