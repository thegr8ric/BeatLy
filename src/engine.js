/* BeatLy engine: finds the beat and the drum hits in a song.
   Plain functions with no page access, so it runs in a worker, a page or Node. */
(function (root) {
  'use strict';
  const SR = 44100, N = 2048, HOP = 441, FPS = SR / HOP, NB = 48, NF = 96;

  // ---------- spectrum ----------
  function makeFFT(n) {
    const lv = Math.log2(n), rev = new Uint32Array(n), cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
    for (let i = 0; i < n; i++) { let r = 0; for (let j = 0; j < lv; j++) r |= ((i >> j) & 1) << (lv - 1 - j); rev[i] = r; }
    for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); }
    return (re, im) => {
      for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
      for (let size = 2; size <= n; size *= 2) {
        const h = size / 2, st = n / size;
        for (let i = 0; i < n; i += size) for (let j = i, k = 0; j < i + h; j++, k += st) {
          const a = re[j + h], b = im[j + h], x = a * cos[k] + b * sin[k], y = b * cos[k] - a * sin[k];
          re[j + h] = re[j] - x; im[j + h] = im[j] - y; re[j] += x; im[j] += y;
        }
      }
    };
  }
  // Band edges in FFT bins: single bins at the bottom, then evenly spaced in pitch up to 16 kHz.
  const EDGES = (() => {
    const e = [1]; while (e.length < 11) e.push(e[e.length - 1] + 1);
    const top = Math.round(16000 / SR * N), start = e[e.length - 1], left = NB + 1 - e.length;
    for (let i = 1; i <= left; i++) e.push(Math.max(e[e.length - 1] + 1, Math.round(start * Math.pow(top / start, i / left))));
    return e;
  })();

  function spectrum(x, progress) {
    const T = Math.max(1, Math.floor(x.length / HOP)), fft = makeFFT(N), re = new Float64Array(N), im = new Float64Array(N);
    const win = new Float64Array(N); for (let i = 0; i < N; i++) win[i] = .5 - .5 * Math.cos(2 * Math.PI * i / N);
    const V = new Float32Array(T * NB), F = new Float32Array(T * NF), M1 = new Float64Array(N / 2), M2 = new Float64Array(N / 2);
    // Two real frames go through each complex FFT.
    for (let t = 0; t < T; t += 2) {
      for (let i = 0; i < N; i++) { const p = t * HOP - N / 2 + i; re[i] = (p >= 0 && p < x.length ? x[p] : 0) * win[i]; const q = p + HOP; im[i] = (q >= 0 && q < x.length ? x[q] : 0) * win[i]; }
      fft(re, im);
      for (let k = 1; k < N / 2; k++) {
        const a = re[k], b = im[k], c = re[N - k], d = im[N - k];
        M1[k] = Math.hypot(a + c, b - d) / 2; M2[k] = Math.hypot(b + d, c - a) / 2;
      }
      for (let s = 0; s < 2 && t + s < T; s++) {
        const M = s ? M2 : M1, o = (t + s) * NB, f = (t + s) * NF;
        for (let b = 0; b < NB; b++) { let e = 0; for (let k = EDGES[b]; k < EDGES[b + 1]; k++) e += M[k] * M[k]; V[o + b] = Math.sqrt(e); }
        for (let k = 0; k < NF; k++) F[f + k] = M[k + 4];
      }
      if (progress && t % 1000 === 0) progress(t / T);
    }
    return { V, F, T };
  }

  // ---------- beat ----------
  function onsetEnvelope(V, T) {
    let mean = 0; for (let i = 0; i < V.length; i++) mean += V[i]; mean = mean / V.length || 1;
    const L = new Float32Array(V.length); for (let i = 0; i < V.length; i++) L[i] = Math.log1p(V[i] / mean * 2);
    const env = new Float32Array(T);
    for (let t = 2; t < T; t++) { let s = 0; for (let b = 0; b < NB; b++) { const d = L[t * NB + b] - L[(t - 2) * NB + b]; if (d > 0) s += b < 8 ? d * 1.6 : d; } env[t] = s; }
    // take away the slowly moving average
    const out = new Float32Array(T), w = 40; let acc = 0;
    for (let t = 0; t < T + w; t++) { if (t < T) acc += env[t]; if (t - 2 * w - 1 >= 0) acc -= env[t - 2 * w - 1]; const c = t - w; if (c >= 0 && c < T) out[c] = Math.max(0, env[c] - acc / (2 * w + 1)); }
    let sd = 0; for (const v of out) sd += v * v; sd = Math.sqrt(sd / T) || 1; for (let t = 0; t < T; t++) out[t] /= sd;
    return out;
  }
  function tempoCandidates(env) {
    const T = env.length, maxLag = Math.round(FPS * 4.2), ac = new Float32Array(maxLag + 2);
    for (let l = 20; l <= maxLag + 1 && l < T; l++) { let s = 0; for (let t = l; t < T; t++) s += env[t] * env[t - l]; ac[l] = s / (T - l); }
    const at = l => { const i = Math.floor(l), f = l - i; return i < maxLag ? ac[i] * (1 - f) + ac[i + 1] * f : 0; };
    const list = [];
    for (let bpm = 55; bpm <= 200; bpm += .25) {
      const l = 60 * FPS / bpm; let s = 0; for (let k = 1; k <= 4; k++) s += at(l * k) / Math.sqrt(k);
      list.push({ bpm, s: s * Math.exp(-.5 * Math.pow(Math.log2(bpm / 112) / .9, 2)) });
    }
    const peaks = list.filter((p, i) => i && i < list.length - 1 && p.s >= list[i - 1].s && p.s > list[i + 1].s).sort((a, b) => b.s - a.s);
    return peaks.length ? peaks : [{ bpm: 120, s: 1 }];
  }
  function trackBeats(env, bpm) {
    const T = env.length, P = 60 * FPS / bpm, sm = new Float32Array(T), score = new Float32Array(T), back = new Int32Array(T).fill(-1);
    for (let t = 0; t < T; t++) { let s = 0; for (let k = -3; k <= 3; k++) if (t + k >= 0 && t + k < T) s += env[t + k] * Math.exp(-k * k / 4); sm[t] = Math.min(s, 6); }
    const lo = Math.round(P * .6), hi = Math.round(P * 1.6), pen = new Float32Array(hi + 1); for (let l = lo; l <= hi; l++) pen[l] = 680 * Math.pow(Math.log(l / P), 2);
    for (let t = 0; t < T; t++) {
      let best = -1e9, bi = -1; for (let l = lo; l <= hi && l <= t; l++) { const v = score[t - l] - pen[l]; if (v > best) { best = v; bi = t - l; } }
      score[t] = sm[t] + (bi >= 0 ? Math.max(best, 0) : 0); back[t] = best > 0 ? bi : -1;
    }
    let e = T - 1; for (let t = Math.max(0, T - Math.round(P * 1.2)); t < T; t++) if (score[t] > score[e]) e = t;
    const beats = []; for (let t = e; t >= 0; t = back[t]) beats.push(t);
    beats.reverse();
    // straighten small wobbles: each beat becomes the local straight-line fit of its neighbours
    const W = 8, fit = beats.map((_, i) => { let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0; for (let j = Math.max(0, i - W); j <= Math.min(beats.length - 1, i + W); j++) { const x = j - i; n++; sx += x; sy += beats[j]; sxx += x * x; sxy += x * beats[j]; } const d = n * sxx - sx * sx; return d ? (sy * sxx - sx * sxy) / d : beats[i]; });
    while (fit.length > 1 && fit[0] - P > -2) fit.unshift(fit[0] - (fit[1] - fit[0]));
    while (fit.length > 1 && fit[fit.length - 1] + P < T) fit.push(2 * fit[fit.length - 1] - fit[fit.length - 2]);
    return fit;
  }

  // ---------- drum hits on a grid ----------
  // Average attack spectrum of each drum, 48 bands, made from General MIDI kits.
  const TPL = /*TPL*/[[0.0373,0.1007,0.1344,0.1227,0.1032,0.0787,0.0528,0.0327,0.0236,0.0191,0.0162,0.018,0.0099,0.013,0.0112,0.0113,0.0102,0.0093,0.0079,0.0068,0.0083,0.0066,0.0058,0.0061,0.0054,0.0059,0.0059,0.0077,0.0089,0.0083,0.0098,0.0101,0.0096,0.009,0.0086,0.0082,0.0086,0.0087,0.0072,0.0086,0.0071,0.0048,0.0037,0.0025,0.002,0.0015,0.0013,0.001],[0.0042,0.0046,0.005,0.0058,0.0087,0.0167,0.0216,0.0259,0.0425,0.0559,0.0445,0.0298,0.0128,0.0161,0.014,0.016,0.0219,0.0235,0.0186,0.0169,0.0176,0.0255,0.0219,0.0228,0.026,0.0298,0.0263,0.0294,0.0288,0.0326,0.0236,0.0251,0.0254,0.0246,0.0241,0.0236,0.0244,0.0233,0.0266,0.0212,0.0188,0.0159,0.0152,0.0119,0.0097,0.0086,0.0067,0.0054],[0.0014,0.0019,0.0021,0.0021,0.0025,0.0029,0.006,0.0115,0.0148,0.0184,0.0255,0.0295,0.0137,0.0136,0.009,0.0083,0.0125,0.0096,0.0055,0.0072,0.0055,0.0122,0.0116,0.0069,0.0111,0.0133,0.0098,0.0117,0.0077,0.0117,0.0108,0.0173,0.0156,0.0306,0.0238,0.029,0.0462,0.0286,0.0488,0.0388,0.0415,0.0435,0.0446,0.0535,0.0515,0.0591,0.0616,0.0557],[0.0007,0.0011,0.0013,0.0021,0.0029,0.0031,0.002,0.003,0.005,0.0062,0.0095,0.0139,0.012,0.0154,0.0139,0.0066,0.017,0.0094,0.0055,0.0025,0.0063,0.0118,0.0245,0.011,0.0127,0.0278,0.0169,0.0132,0.0078,0.0172,0.0094,0.0161,0.0241,0.022,0.0291,0.0334,0.0271,0.042,0.0546,0.0516,0.0541,0.0524,0.0498,0.0567,0.0544,0.0503,0.0436,0.0468],[0.0064,0.011,0.0122,0.0172,0.0423,0.0686,0.0634,0.0536,0.0443,0.0419,0.0432,0.0761,0.0378,0.045,0.0341,0.0204,0.0219,0.0175,0.0125,0.0094,0.0108,0.0172,0.0154,0.0156,0.01,0.0083,0.0094,0.0113,0.0103,0.0107,0.0103,0.0106,0.0107,0.0113,0.0121,0.0138,0.0153,0.0145,0.0142,0.0139,0.0139,0.0153,0.0128,0.012,0.0079,0.0062,0.0046,0.0029],[0.0088,0.0206,0.0415,0.0737,0.0723,0.0626,0.0522,0.0461,0.0492,0.041,0.0301,0.0367,0.019,0.0207,0.021,0.0126,0.0139,0.0154,0.0106,0.0144,0.015,0.0127,0.0092,0.0147,0.0134,0.0136,0.0135,0.0146,0.0118,0.015,0.016,0.0156,0.0169,0.0168,0.0196,0.018,0.0183,0.0179,0.0163,0.0147,0.0115,0.0075,0.0055,0.0034,0.0023,0.0019,0.0012,0.0007],[0.0001,0.0001,0.0001,0.0001,0.0002,0.0003,0.0009,0.0016,0.0016,0.0034,0.0058,0.01,0.0097,0.0065,0.0061,0.0131,0.0184,0.0499,0.0543,0.021,0.0334,0.0415,0.0355,0.0513,0.0451,0.0368,0.0256,0.0186,0.0298,0.0299,0.0279,0.0237,0.0226,0.0226,0.0572,0.0496,0.0505,0.0206,0.0279,0.033,0.0199,0.0177,0.0214,0.015,0.0137,0.0109,0.009,0.0064]]/*TPL*/;
  const DRUMS = ['kick', 'snare', 'hat', 'open', 'tomh', 'toml', 'crash'];

  function attacks(S, times) {
    const { V, T } = S, n = times.length, D = new Float32Array(n * NB), tail = new Float32Array(n), hold = new Float32Array(n);
    const flux = new Float32Array(T);
    for (let t = 2; t < T - 2; t++) { let s = 0; for (let b = 0; b < NB; b++) { const d = V[(t + 1) * NB + b] - V[(t - 1) * NB + b]; if (d > 0) s += Math.sqrt(d); } flux[t] = s; }
    for (let i = 0; i < n; i++) {
      const c = Math.round(times[i]); let bt = c, bv = -1;
      for (let t = c - 3; t <= c + 3; t++) if (t > 1 && t < T - 2) { const v = flux[t] * (1 - .06 * Math.abs(t - c)); if (v > bv) { bv = v; bt = t; } }
      let h0 = 0, h1 = 0, l0 = 0, l1 = 0;
      for (let b = 0; b < NB; b++) {
        const g = t => t >= 0 && t < T ? V[t * NB + b] : 0;
        const d = Math.max(g(bt + 1), g(bt + 2), g(bt + 3)) - Math.min(g(bt - 2), g(bt - 3)) * 1.05;
        D[i * NB + b] = d > 0 ? d : 0;
        if (b < 8) { const p = Math.min(g(bt - 2), g(bt - 3)); l0 += Math.max(0, Math.max(g(bt + 1), g(bt + 2), g(bt + 3)) - p); l1 += Math.max(0, Math.min(g(bt + 11), g(bt + 13)) - p); }
        if (b >= 38) { const p = Math.min(g(bt - 2), g(bt - 3)); h0 += Math.max(0, Math.max(g(bt + 1), g(bt + 2)) - p); h1 += Math.max(0, Math.min(g(bt + 9), g(bt + 10)) - p); }
      }
      tail[i] = h0 > 0 ? h1 / h0 : 0; hold[i] = l0 > 0 ? l1 / l0 : 0;
    }
    return { D, tail, hold };
  }
  // Splits every attack into known drums plus a few free parts that soak up bass, guitar and voice.
  function separate(D, n, snare) {
    const free = 4, R = DRUMS.length + free, W = [], H = new Float32Array(n * R).fill(.1), avg = new Float32Array(NB);
    for (let i = 0; i < n; i++) for (let b = 0; b < NB; b++) avg[b] += D[i * NB + b] / n;
    let tot = 0; for (const v of avg) tot += v; const eps = tot * 1e-5 + 1e-9;
    const base = DRUMS.map((_, r) => Float32Array.from(r === 1 && snare ? snare : TPL[r]));
    for (let r = 0; r < DRUMS.length; r++) W.push(Float32Array.from(base[r]));
    for (let r = 0; r < free; r++) { const w = new Float32Array(NB), c = 9 + r * 7; let s = 0; for (let b = 0; b < NB; b++) { w[b] = Math.exp(-Math.pow((b - c) / 5, 2)) * (avg[b] + eps) + eps; s += w[b]; } for (let b = 0; b < NB; b++) w[b] /= s; W.push(w); }
    let sum = 0; for (let i = 0; i < D.length; i++) sum += D[i]; H.fill(sum / n / R);
    const q = new Float32Array(NB), num = [], den = new Float32Array(R);
    for (let it = 0; it < 60; it++) {
      const adapt = it >= 15; for (let r = 0; r < R; r++) { num[r] = new Float32Array(NB); den[r] = 0; }
      for (let i = 0; i < n; i++) {
        const o = i * NB, h = i * R;
        for (let b = 0; b < NB; b++) { let y = eps; for (let r = 0; r < R; r++) y += W[r][b] * H[h + r]; q[b] = (D[o + b] + eps * .1) / y; }
        for (let r = 0; r < R; r++) { let s = 0; const w = W[r]; for (let b = 0; b < NB; b++) s += w[b] * q[b]; if (adapt) { const a = H[h + r], u = num[r]; den[r] += a; for (let b = 0; b < NB; b++) u[b] += a * q[b]; } H[h + r] *= s; }
      }
      if (adapt) for (let r = 0; r < R; r++) {
        const mix = r < 3 ? .45 : r < DRUMS.length ? .15 : 1; let s = 0; const nw = new Float32Array(NB);
        for (let b = 0; b < NB; b++) { nw[b] = W[r][b] * num[r][b]; s += nw[b]; }
        if (s > 0) for (let b = 0; b < NB; b++) W[r][b] = mix * nw[b] / s + (1 - mix) * (r < DRUMS.length ? base[r][b] : nw[b] / s);
      }
    }
    return { H, R, W };
  }

  // Learns what this song's own snare sounds like. The snare favours some beats of the bar, so whatever
  // rises and falls with it from beat to beat is the snare; hats and bass play on every beat and cancel out.
  function learnSnare(D, sep, sub, nBeats) {
    const { H, R } = sep, a = new Float64Array(4), m = [0, 1, 2, 3].map(() => new Float64Array(NB)), cnt = [0, 0, 0, 0];
    for (let k = 0; k < nBeats; k++) {
      const c = k % 4, i = k * sub; let e = 1e-9; for (let b = 0; b < NB; b++) e += D[i * NB + b];
      cnt[c]++; a[c] += H[i * R + 1] / e; for (let b = 0; b < NB; b++) m[c][b] += Math.sqrt(D[i * NB + b]);
    }
    for (let c = 0; c < 4; c++) { a[c] /= cnt[c] || 1; for (let b = 0; b < NB; b++) m[c][b] = Math.pow(m[c][b] / (cnt[c] || 1), 2); }
    const mean = (a[0] + a[1] + a[2] + a[3]) / 4, hi = Math.max(...a), lo = Math.min(...a), contrast = hi > 0 ? (hi - lo) / hi : 0;
    const w = new Float32Array(NB); let s = 0;
    for (let b = 0; b < NB; b++) { let v = 0; for (let c = 0; c < 4; c++) v += (a[c] - mean) * m[c][b]; w[b] = Math.max(0, v); s += w[b]; }
    if (!s || contrast < .25) return null;
    const trust = Math.min(.85, contrast); for (let b = 0; b < NB; b++) w[b] = trust * w[b] / s + (1 - trust) * TPL[1][b];
    return w;
  }

  // ---------- whole song ----------
  const ROWS = ['crash', 'ride', 'open', 'hat', 'tomh', 'toml', 'snare', 'kick'];
  const pct = (a, p) => { const s = Float32Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor(p * s.length))] || 0; };
  const col = (H, R, r, n) => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = H[i * R + r]; return a; };
  // Splits "no hit" from "hit" where the gap between the two groups is widest.
  function level(a, lo, hi) {
    const top = pct(a, .97) || 1e-9, h = new Float64Array(50); for (const v of a) h[Math.min(49, Math.floor(Math.sqrt(Math.min(1, v / top)) * 50))]++;
    let tot = 0, sum = 0; for (let i = 0; i < 50; i++) { tot += h[i]; sum += i * h[i]; }
    let w = 0, s = 0, best = -1, cut = 25; for (let i = 0; i < 49; i++) { w += h[i]; s += i * h[i]; if (!w || w === tot) continue; const m = s / w - (sum - s) / (tot - w), q = w * (tot - w) * m * m; if (q > best) { best = q; cut = i + 1; } }
    return { top, cut: Math.pow(Math.min(hi, Math.max(lo, cut / 50)), 2) };
  }
  const gridOf = (beats, sub) => { const g = []; for (let k = 0; k < beats.length - 1; k++) for (let s = 0; s < sub; s++) g.push(beats[k] + (beats[k + 1] - beats[k]) * s / sub); return g; };
  function feel(env, beats) {
    const at = f => { let s = 0; for (let k = 0; k < beats.length - 1; k++) { const c = Math.round(beats[k] + (beats[k + 1] - beats[k]) * f); s += Math.max(env[c - 1] || 0, env[c] || 0, env[c + 1] || 0); } return s; };
    return at(1 / 3) + at(2 / 3) > at(.5) + .5 * (at(.25) + at(.75)) ? 3 : 4;
  }
  function hits(S, beats, sub) {
    const grid = gridOf(beats, sub), n = grid.length, { D, tail, hold } = attacks(S, grid); let sep = separate(D, n);
    const w = learnSnare(D, sep, sub, beats.length - 1); if (w) sep = separate(D, n, w);
    // a bass note holds on where a kick dies away
    for (let i = 0; i < n; i++) sep.H[i * sep.R] *= Math.min(1, Math.max(.3, 1.45 - hold[i]));
    return { grid, n, tail, H: sep.H, R: sep.R, learned: !!w };
  }
  // How clearly the snare lands on beats 2 and 4, and nowhere in between.
  function backbeat(h, sub) {
    const a = [0, 0, 0, 0], c = [0, 0, 0, 0]; let off = 0, on = 0; const s = col(h.H, h.R, 1, h.n), top = pct(s, .97) || 1;
    for (let i = 0; i < h.n; i++) { const v = Math.min(1, s[i] / top); if (i % sub === 0) { const k = (i / sub) % 4; a[k] += v; c[k]++; } else if (sub === 4 ? i % sub === 2 : i % sub === 2) { off += v; on++; } }
    for (let k = 0; k < 4; k++) a[k] /= c[k] || 1; off /= on || 1;
    const q = p => Math.min(a[p], a[p + 2]) - Math.max(a[1 - p], a[3 - p], off); return Math.max(q(0), q(1));
  }
  function barStarts(S, h, beats, sub, meter) {
    const n = beats.length - 1, norm = r => { const a = col(h.H, h.R, r, h.n), t = pct(a, .97) || 1; return k => Math.min(1.2, a[k * sub] / t); };
    const kick = norm(0), snare = norm(1), crash = norm(6), prof = [];
    for (let k = 0; k < n; k++) { const v = new Float32Array(NF), a = Math.round(beats[k]) + 3, b = Math.max(a + 1, Math.round(beats[k + 1]) - 2); for (let t = a; t < b && t < S.T; t++) for (let i = 0; i < NF; i++) v[i] += S.F[t * NF + i]; let s = 0; for (let i = 0; i < NF; i++) { v[i] = Math.sqrt(v[i]); s += v[i] * v[i]; } s = Math.sqrt(s) || 1; for (let i = 0; i < NF; i++) v[i] /= s; prof.push(v); }
    const ch = new Float32Array(n); for (let k = 1; k < n; k++) { let d = 0; for (let i = 0; i < NF; i++) d += prof[k][i] * prof[k - 1][i]; ch[k] = 1 - d; }
    const ct = pct(ch, .9) || 1, emit = (k, p) => {
      const K = kick(k), N = snare(k), C = crash(k) * Math.min(1.5, h.tail[k * sub] * 2), X = Math.min(1.5, ch[k] / ct);
      if (p === 0) return K - N + C * .8 + X * 1.2; if (meter === 4 && p === 2) return .55 * K - .9 * N + X * .4;
      return N - .5 * K - X * .5 - C * .4;
    };
    const cost = [], from = []; for (let k = 0; k < n; k++) { cost.push(new Float64Array(meter)); from.push(new Int8Array(meter)); for (let p = 0; p < meter; p++) { let b = 0, bp = p; if (k) { b = -1e9; for (let q = 0; q < meter; q++) { const v = cost[k - 1][q] - ((q + 1) % meter === p ? 0 : 9); if (v > b) { b = v; bp = q; } } } cost[k][p] = b + emit(k, p); from[k][p] = bp; } }
    let p = 0; for (let q = 1; q < meter; q++) if (cost[n - 1][q] > cost[n - 1][p]) p = q;
    const pos = new Int8Array(n); for (let k = n - 1; k >= 0; k--) { pos[k] = p; p = from[k][p]; }
    return pos;
  }

  /* opts: bpm (track close to this tempo), sub (4 straight, 3 triplet), meter (3 or 4), shift (move the bar line, in half beats) */
  function listen(x, opts, progress) {
    const S = spectrum(x, p => progress && progress(p * .7)); S.env = onsetEnvelope(S.V, S.T);
    return { S, song: arrange(S, opts || {}, p => progress && progress(.7 + p * .3)) };
  }
  function arrange(S, opts, progress) {
    const env = S.env, meter = opts.meter || 4; let best = null;
    const tryTempo = bpm => { const beats = trackBeats(env, bpm); if (beats.length < 9) return null; const sub = opts.sub || feel(env, beats), h = hits(S, beats, sub); return { bpm, beats, sub, h, q: backbeat(h, sub) }; };
    if (opts.bpm) best = tryTempo(opts.bpm);
    else {
      const c = tempoCandidates(env)[0].bpm; best = tryTempo(c); if (progress) progress(.3);
      for (const m of [2, .5]) { const b = c * m; if (b < 60 || b > 185) continue; const r = tryTempo(b); if (r && best && r.q > best.q + (m === 2 ? .15 : .3)) best = r; if (progress) progress(m === 2 ? .6 : .8); }
    }
    if (!best) return null;
    let { beats, sub, h } = best; const half = opts.shift || 0, pos = barStarts(S, h, beats, sub, meter), shift = (Math.floor(half / 2) % meter + meter) % meter;
    if (half % 2) { beats = beats.slice(1).map((b, i) => (b + beats[i]) / 2); h = hits(S, beats, sub); }
    const { H, R, n, tail } = h;
    const steps = meter * sub, kA = col(H, R, 0, n), sA = col(H, R, 1, n), hA = new Float32Array(n), tH = col(H, R, 4, n), tL = col(H, R, 5, n), cA = col(H, R, 6, n);
    for (let i = 0; i < n; i++) hA[i] = H[i * R + 2] + H[i * R + 3];
    const lk = level(kA, .62, .8), ls = level(sA, .5, .8), lh = level(hA, .25, .3), tomTop = Math.max(pct(tH, .99), pct(tL, .99), ls.top * .35), ring = []; for (let i = 0; i < n; i++) if (hA[i] / lh.top > lh.cut && sA[i] / ls.top < ls.cut) ring.push(tail[i]);
    // an open hat keeps ringing, compared with how long this song's hats usually ring
    const usual = ring.length ? pct(ring, .4) : .2, openCut = Math.min(.45, Math.max(.12, usual * 2.6)), crashCut = Math.min(.9, Math.max(.28, usual * 5));
    const bars = [];
    for (let k = 0; k + meter < beats.length; k++) {
      if (pos[k] !== shift) continue; let ok = true; for (let j = 1; j < meter; j++) if (pos[k + j] !== (shift + j) % meter) ok = false; if (!ok) continue;
      const soft = {}; for (const r of ROWS) soft[r] = new Float32Array(steps);
      for (let s = 0; s < steps; s++) {
        const i = k * sub + s, K = kA[i] / lk.top, N = sA[i] / ls.top, Q = hA[i] / lh.top, t1 = tH[i], t2 = tL[i], tom = Math.max(t1, t2);
        // 0.5 is the line between a hit and no hit; below and above are scaled separately
        const f = (v, c) => v < c ? .5 * v / c : Math.min(1, .5 + .5 * (v - c) / (1 - c + 1e-6));
        soft.kick[s] = f(K, lk.cut); soft.snare[s] = f(N, ls.cut); const q = f(Q, lh.cut);
        if (tail[i] > openCut && q >= .5 && N < ls.cut) soft.open[s] = q; else soft.hat[s] = q;
        const tv = tom > sA[i] * .7 && tom > kA[i] * .5 ? f(tom / tomTop, .4) : 0; soft[t1 > t2 ? 'tomh' : 'toml'][s] = tv;
        if (s === 0 && tail[i] > crashCut && cA[i] + hA[i] > lh.top) soft.crash[s] = .8;
      }
      bars.push({ beat: k, t0: beats[k] / FPS, t1: beats[k + meter] / FPS, soft });
    }
    const iv = []; for (let k = 1; k < beats.length; k++) iv.push(beats[k] - beats[k - 1]);
    const bpm = 60 * FPS / pct(iv, .5);
    return { bpm: Math.round(bpm * 10) / 10, tracked: best.bpm, sub, meter, steps, shift: half, bars, clarity: best.q, ...build(bars, steps, sub, meter) };
  }

  // ---------- style sections ----------
  const vel = (r, v) => Math.round(r === 'hat' || r === 'open' || r === 'ride' ? 50 + 50 * v : 68 + 52 * v);
  const blank = steps => { const g = {}; for (const r of ROWS) g[r] = new Array(steps).fill(0); return g; };
  function toGrid(softs, steps, toms) {
    const g = blank(steps * softs.length);
    softs.forEach((soft, b) => { for (const r of ROWS) for (let s = 0; s < steps; s++) if (soft[r][s] >= .5 && (toms || (r !== 'tomh' && r !== 'toml'))) g[r][b * steps + s] = vel(r, soft[r][s]); });
    if (toms) for (let s = 0; s < steps * softs.length; s++) if (g.tomh[s] || g.toml[s]) g.snare[s] = 0;
    return g;
  }
  const mean = list => { const o = {}; for (const r of ROWS) { o[r] = new Float32Array(list[0][r].length); for (const b of list) for (let s = 0; s < o[r].length; s++) o[r][s] += b[r][s] / list.length; } for (let s = 0; s < o.hat.length; s++) { const t = o.hat[s] + o.open[s]; if (t >= .5) { const op = o.open[s] > o.hat[s]; o.open[s] = op ? Math.min(1, t) : 0; o.hat[s] = op ? 0 : Math.min(1, t); } } return o; };
  const hitCount = b => { let c = 0; for (const r of ROWS) for (const v of b[r]) if (v >= .5) c++; return c; };
  const rowHits = (b, r) => { let c = 0; for (const v of b[r]) if (v >= .5) c++; return c; };
  const energy = g => { let e = 0; const w = { kick: 1.2, snare: 1.3, hat: .5, open: 1, ride: .7, crash: 1, tomh: 1, toml: 1 }; for (const r of ROWS) for (const v of g[r]) e += w[r] * v / 100; return e; };

  function build(bars, steps, sub, meter) {
    const n = bars.length, live = bars.map(b => rowHits(b.soft, 'kick') + rowHits(b.soft, 'snare') >= 2);
    const feat = bars.map(b => { const v = []; for (const [r, w] of [['kick', 1], ['snare', 1.1], ['hat', .6], ['open', .6]]) for (const u of b.soft[r]) v.push(w * u); return v; });
    // compare four-bar stretches, so a two-bar groove counts as one thing
    const wide = feat.map((_, i) => { const o = new Float32Array(feat[i].length); let c = 0; for (let j = Math.max(0, i - 1); j <= Math.min(n - 1, i + 2); j++) { c++; for (let k = 0; k < o.length; k++) o[k] += feat[j][k]; } for (let k = 0; k < o.length; k++) o[k] /= c; return o; });
    const dist = (a, b) => { let d = 0; for (let k = 0; k < a.length; k++) d += (a[k] - b[k]) * (a[k] - b[k]); return Math.sqrt(d / a.length); };
    let groups = []; bars.forEach((_, i) => { if (live[i]) groups.push({ m: [i], c: wide[i] }); });
    while (groups.length > 1) {
      let bd = 1e9, bi = 0, bj = 0; for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) { const a = groups[i], b = groups[j]; const d = dist(a.c, b.c); if (d < bd) { bd = d; bi = i; bj = j; } }
      if (bd > .125) break;
      const a = groups[bi], b = groups[bj], c = new Float32Array(a.c.length), A = a.m.length, B = b.m.length; for (let k = 0; k < c.length; k++) c[k] = (a.c[k] * A + b.c[k] * B) / (A + B);
      groups.splice(bj, 1); groups[bi] = { m: a.m.concat(b.m), c };
    }
    const label = new Int16Array(n).fill(-1); groups.sort((a, b) => b.m.length - a.m.length); groups.forEach((g, i) => { for (const m of g.m) label[m] = i; });
    let picks = groups.filter(g => g.m.length >= 4).slice(0, 4); if (!picks.length) picks = groups.slice(0, 1);
    const mains = picks.map(g => {
      const m = g.m.slice().sort((a, b) => a - b), runs = []; for (const i of m) { const r = runs[runs.length - 1]; if (r && i - r[r.length - 1] <= 2) r.push(i); else runs.push([i]); }
      const long = runs.reduce((a, b) => b.length > a.length ? b : a), odd = [[], []]; for (const r of runs) for (const i of r) odd[(i - r[0]) % 2].push(bars[i].soft);
      if (!odd[1].length) odd[1] = odd[0];
      const avg = [mean(odd[0]), mean(odd[1])], far = (i, a) => { let d = 0; for (const r of ['kick', 'snare', 'hat', 'open']) for (let s = 0; s < steps; s++) d += Math.abs(bars[i].soft[r][s] - a[r][s]); return d; };
      // point at the two bars of the song that are closest to the pattern
      let from = long[0], bd = 1e9; for (const r of runs) for (let q = 0; q + 1 < r.length; q += 2) if (r[q + 1] === r[q] + 1) { const d = far(r[q], avg[0]) + far(r[q + 1], avg[1]); if (d < bd) { bd = d; from = r[q]; } }
      // lean on those two real bars, with the average of the rest steadying doubtful hits
      if (bd < 1e9) for (let q = 0; q < 2; q++) avg[q] = mean([bars[from + q].soft, bars[from + q].soft, avg[q]]);
      return { grid: toGrid(avg, steps), bars: 2, from, used: m.length, origin: 'song' };
    }).filter(m => energy(m.grid) > 0).sort((a, b) => energy(a.grid) - energy(b.grid));

    const loop = i => { const l = label[i]; return l >= 0 ? groups[l].c : wide[i]; };
    const fills = bars.map((b, i) => {
      if (!live[i] || i === 0) return null; const base = loop(i), S = steps; let extra = 0, late = 0;
      for (let s = 0; s < S; s++) { const sn = b.soft.snare[s] >= .5 && base[S + s] < .55 ? 1 : 0, tm = b.soft.tomh[s] >= .5 || b.soft.toml[s] >= .5 ? 1 : 0; const e = Math.max(sn, tm); extra += e; if (s >= S / 2) late += e; }
      const next = bars[i + 1]; let sc = late + extra * .5; if (next && next.soft.crash[0] >= .5) sc += 1.5; if (next && label[i + 1] !== label[Math.max(0, i - 2)]) sc += 1.5; return late >= 2 ? { i, sc } : null;
    }).filter(Boolean).sort((a, b) => b.sc - a.sc);
    const fg = [], key = g => ROWS.map(r => g[r].map(v => v ? 1 : 0).join('')).join();
    for (const f of fills) { if (fg.length >= 5) break; const grid = toGrid([bars[f.i].soft], steps, true); if (!fg.some(o => key(o.grid) === key(grid))) fg.push({ grid, bars: 1, from: f.i, used: 1, origin: 'song' }); }
    const first = live.indexOf(true), lastBar = live.lastIndexOf(true);
    return finish({ mains, fg, first, lastBar }, bars, steps, sub, meter);
  }

  // Keyboards expect every button to do something, so parts the song doesn't have are made from the ones it does.
  function finish(p, bars, steps, sub, meter) {
    const out = {}, copy = g => { const o = {}; for (const r of ROWS) o[r] = g[r].slice(); return o; };
    const quieter = m => { const g = copy(m.grid); for (const r of ROWS) for (let s = 0; s < g[r].length; s++) { if (!g[r][s]) continue; if ((r === 'kick' || r === 'snare') && s % sub) g[r][s] = 0; else g[r][s] = Math.round(g[r][s] * .82); } for (let s = 0; s < g.open.length; s++) if (g.open[s]) { g.hat[s] = g.open[s]; g.open[s] = 0; } return { ...m, grid: g, origin: 'made' }; };
    const ride = m => { const g = copy(m.grid); for (let s = 0; s < g.hat.length; s++) { const v = g.hat[s] || g.open[s]; if (v) { g.ride[s] = Math.min(115, v + 8); g.hat[s] = g.open[s] = 0; } } return { ...m, grid: g, origin: 'made' }; };
    const bigger = m => { const g = copy(m.grid), half = sub === 4 ? 2 : 2; for (let s = 0; s < g.hat.length; s++) { if (s % sub === half) { g.open[s] = 100; g.hat[s] = g.ride[s] = 0; } for (const r of ['kick', 'snare', 'hat', 'ride']) if (g[r][s]) g[r][s] = Math.min(124, g[r][s] + 8); } return { ...m, grid: g, origin: 'made' }; };
    let M = p.mains.slice(0, 4);
    if (!M.length) { const g = blank(steps * 2); for (let s = 0; s < steps * 2; s += sub) { g.hat[s] = 80; if ((s / sub) % meter === 0) g.kick[s] = 105; else if (meter === 3 || (s / sub) % 2) g.snare[s] = 100; } M = [{ grid: g, bars: 2, from: 0, used: 0, origin: 'made' }]; }
    if (M.length === 1) M = [quieter(M[0]), M[0], ride(M[0]), bigger(M[0])]; else if (M.length === 2) M = [M[0], M[1], ride(M[1]), bigger(M[1])]; else if (M.length === 3) M = [...M, bigger(M[2])];
    'ABCD'.split('').forEach((c, i) => { out['Main ' + c] = M[i]; });
    const madeFill = lv => { const base = M[Math.min(3, lv)].grid, g = blank(steps), h = steps - sub * (lv < 1 ? 1 : 2); for (const r of ROWS) for (let s = 0; s < h; s++) g[r][s] = base[r][s]; const seq = lv < 2 ? ['snare'] : ['snare', 'tomh', 'toml']; for (let s = h; s < steps; s++) { if (lv === 0 && sub === 4 && (s - h) % 2 && s < steps - 1) continue; g[seq[Math.floor((s - h) / (steps - h) * seq.length)]][s] = 88 + Math.round(28 * (s - h) / (steps - h)); } g.kick[h] = g.kick[h] || 95; return { grid: g, bars: 1, from: M[Math.min(3, lv)].from, used: 0, origin: 'made' }; };
    const F = p.fg.slice(0, 4).sort((a, b) => energy(a.grid) - energy(b.grid)), n = F.length;
    ['AA', 'BB', 'CC', 'DD'].forEach((c, i) => { const j = i - (4 - n); out['Fill In ' + c] = j >= 0 ? F[j] : madeFill(i); });
    const brk = blank(steps), end2 = blank(steps * 2), last = out['Fill In CC'].grid;
    brk.kick[0] = 112; brk.crash[0] = 105; for (let s = steps - sub; s < steps; s += sub === 4 ? 2 : 1) brk.snare[s] = 95 + (s - steps + sub) * 5;
    out['Fill In BA'] = { grid: brk, bars: 1, from: 0, used: 0, origin: 'made' };
    if (p.first >= 0 && bars[p.first]) { const two = bars.slice(p.first, p.first + 2); while (two.length < 2) two.push(two[0]); out['Intro A'] = { grid: toGrid(two.map(b => b.soft), steps, true), bars: 2, from: p.first, used: 2, origin: 'song' }; }
    else out['Intro A'] = { ...M[0], origin: 'made' };
    for (const r of ROWS) for (let s = 0; s < steps; s++) end2[r][s] = last[r][s]; end2.kick[steps] = 118; end2.crash[steps] = 115;
    out['Ending A'] = { grid: end2, bars: 2, from: out['Fill In CC'].from, used: 0, origin: 'made' };
    return { sections: out };
  }
  // One stretch of the song exactly as played, for picking a part by hand.
  function take(song, from, count, toms) { const list = []; for (let i = 0; i < count; i++) list.push(song.bars[Math.min(song.bars.length - 1, from + i)].soft); return toGrid(list, song.steps, toms !== false); }

  root.BeatEngine = { ROWS, listen, arrange, take, blank, finish, level, learnSnare, SR, HOP, FPS, NB, NF, EDGES, DRUMS, spectrum, onsetEnvelope, tempoCandidates, trackBeats, attacks, separate };
})(typeof globalThis !== 'undefined' ? globalThis : self);
if (typeof module !== 'undefined') module.exports = globalThis.BeatEngine;
