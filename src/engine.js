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
  function pulse(env) {
    const T = env.length, maxLag = Math.round(FPS * 4.4), ac = new Float32Array(maxLag + 2);
    for (let l = 20; l <= maxLag + 1 && l < T; l++) { let s = 0; for (let t = l; t < T; t++) s += env[t] * env[t - l]; ac[l] = s / (T - l); }
    const at = l => { const i = Math.floor(l), f = l - i; return i < maxLag ? ac[i] * (1 - f) + ac[i + 1] * f : 0; };
    return bpm => { const l = 60 * FPS / bpm; let s = 0; for (let k = 1; k <= 4; k++) s += at(l * k) / Math.sqrt(k); return s * Math.exp(-.5 * Math.pow(Math.log2(bpm / 112) / .9, 2)); };
  }
  const strength = (env, bpm) => pulse(env)(bpm);
  function tempoCandidates(env) {
    const p = pulse(env), list = []; for (let bpm = 55; bpm <= 200; bpm += .25) list.push({ bpm, s: p(bpm) });
    const peaks = list.filter((p, i) => i && i < list.length - 1 && p.s >= list[i - 1].s && p.s > list[i + 1].s).sort((a, b) => b.s - a.s);
    return peaks.length ? peaks : [{ bpm: 120, s: 1 }];
  }
  /* For players who speed up or slow down: the beat's length at every moment. Each stretch of the song votes for the
     lengths that fit it, and the path through those votes may bend but not jump. */
  function tempoCurve(env, bpm) {
    const T = env.length, W = Math.round(FPS * 5), hop = Math.round(FPS * 1.5), N = 41, base = 60 * FPS / bpm, lens = Array.from({ length: N }, (_, i) => base * Math.pow(2, (i - 20) / 40)), cost = [], from = [];
    for (let c = 0; c < T; c += hop) {
      const a = Math.max(0, c - W), b = Math.min(T, c + W), ac = l => { const i = Math.floor(l), f = l - i; let s = 0, m = 0; for (let t = a + i + 1; t < b; t++) { s += env[t] * (env[t - i] * (1 - f) + env[t - i - 1] * f); m += env[t] * env[t]; } return s / (m + 1e-6); };
      const v = lens.map(l => ac(l) + .7 * ac(2 * l) + .5 * ac(4 * l)), k = cost.length, last = cost[k - 1]; cost.push(new Float64Array(N)); from.push(new Int16Array(N));
      for (let i = 0; i < N; i++) { let m = 0, at = i; if (last) { m = -1e9; for (let j = Math.max(0, i - 6); j <= Math.min(N - 1, i + 6); j++) { const q = last[j] - .012 * (i - j) * (i - j); if (q > m) { m = q; at = j; } } } cost[k][i] = m + v[i]; from[k][i] = at; }
    }
    let k = cost.length - 1, i = cost[k].indexOf(Math.max(...cost[k])); const path = new Array(k + 1); for (; k >= 0; k--) { path[k] = lens[i]; i = from[k][i]; }
    const smooth = path.map((_, q) => { let s = 0, n = 0; for (let j = Math.max(0, q - 1); j <= Math.min(path.length - 1, q + 1); j++) { s += path[j]; n++; } return s / n; });
    return t => { const x = Math.min(smooth.length - 1, t / hop), q = Math.floor(x), f = x - q; return q + 1 < smooth.length ? smooth[q] * (1 - f) + smooth[q + 1] * f : smooth[q]; };
  }
  function followBeats(env, bpm) {
    const T = env.length, len = tempoCurve(env, bpm), sm = new Float32Array(T), score = new Float32Array(T), back = new Int32Array(T).fill(-1);
    for (let t = 0; t < T; t++) { let s = 0; for (let k = -3; k <= 3; k++) if (t + k >= 0 && t + k < T) s += env[t + k] * Math.exp(-k * k / 4); sm[t] = Math.min(s, 6); }
    for (let t = 0; t < T; t++) { const P = len(t), lo = Math.round(P * .7), hi = Math.round(P * 1.4); let best = -1e9, bi = -1; for (let l = lo; l <= hi && l <= t; l++) { const v = score[t - l] - 680 * Math.pow(Math.log(l / P), 2); if (v > best) { best = v; bi = t - l; } } score[t] = sm[t] + (bi >= 0 ? Math.max(best, 0) : 0); back[t] = best > 0 ? bi : -1; }
    let e = T - 1; for (let t = Math.max(0, T - Math.round(len(T) * 1.2)); t < T; t++) if (score[t] > score[e]) e = t; const beats = []; for (let t = e; t >= 0; t = back[t]) beats.push(t); beats.reverse(); if (beats.length < 9) return beats;
    // Small wobbles go, bends stay: each beat takes the place a gentle curve through its neighbours gives it.
    const W = 5, fit = beats.map((_, i) => { const a = Math.max(0, i - W), b = Math.min(beats.length - 1, i + W); let n = 0, x1 = 0, x2 = 0, x3 = 0, x4 = 0, y0 = 0, y1 = 0, y2 = 0; for (let j = a; j <= b; j++) { const x = j - i, y = beats[j] - beats[i]; n++; x1 += x; x2 += x * x; x3 += x ** 3; x4 += x ** 4; y0 += y; y1 += x * y; y2 += x * x * y; } const d = n * (x2 * x4 - x3 * x3) - x1 * (x1 * x4 - x2 * x3) + x2 * (x1 * x3 - x2 * x2); return beats[i] + (d ? (y0 * (x2 * x4 - x3 * x3) - x1 * (y1 * x4 - x3 * y2) + x2 * (y1 * x3 - x2 * y2)) / d : 0); });
    while (fit[0] - (fit[1] - fit[0]) > -2) fit.unshift(2 * fit[0] - fit[1]); while (2 * fit[fit.length - 1] - fit[fit.length - 2] < T) fit.push(2 * fit[fit.length - 1] - fit[fit.length - 2]); return fit;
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

  // ---------- telling the drums apart ----------
  const ROWS = ['chime', 'shaker', 'tamb', 'glass', 'cowbell', 'timbh', 'timbl', 'bongoh', 'bongol', 'congah', 'congal', 'congam', 'clap', 'crash', 'ride', 'open', 'hat', 'rim', 'tomh', 'toml', 'snare', 'kick'];
  /* A small network that has heard thousands of recorded drum hits under music. It looks at a fifth of a second
     around every moment and gives the chance that each drum starts there. The weights are in model.js. */
  let net = null, ears = null;
  function loadNet() { return net = net || unpack(root.BeatModel); }
  // A second one, the same size, that spent its time on real congas under a full band. It alone decides about congas, and it
  // has a say in every other drum: two listeners miss less than one.
  function loadEars() { return ears = ears || root.BeatModel.congas && unpack(root.BeatModel.congas); }
  // A third, much bigger one, taught snares above all, with real music of every kind in front of them. It is heard on the drums
  // that are easily taken for one another there.
  let snares = null; function loadSnares() { return snares = snares || root.BeatModel.snares && unpack(root.BeatModel.snares); }
  // What it was later taught about toms: a small layer of its own, on top of what the third listener has already worked out.
  let skins = null; function loadSkins() { return skins = skins || unpack(root.BeatModel.skins); }
  function unpack(m) {
    if (!m) return null; const net = {}, raw = typeof atob === 'function' ? Uint8Array.from(atob(m.data), c => c.charCodeAt(0)) : Uint8Array.from(Buffer.from(m.data, 'base64')); let o = 0; Object.assign(net, { drums: m.drums, cut: m.cut, a: m.a, b: m.b, h: m.h });
    for (const [name, rows, cols] of m.parts) { const w = new Float32Array(rows * cols), v = new DataView(raw.buffer, raw.byteOffset + o); o += rows * 4; for (let r = 0; r < rows; r++) { const k = v.getFloat32(r * 4, true); for (let c = 0; c < cols; c++) w[r * cols + c] = (raw[o + r * cols + c] << 24 >> 24) * k; } o += rows * cols; net[name] = w; }
    for (const [name, n] of m.bias) { const v = new DataView(raw.buffer, raw.byteOffset + o), w = new Float32Array(n); for (let i = 0; i < n; i++) w[i] = v.getFloat32(i * 4, true); o += n * 4; net[name] = w; }
    return net;
  }
  // One 3 by 3 layer. Frames sit `gap` apart in time; pitch is padded, then every second band is kept at its loudest.
  function layer(inp, T, F, cin, w, bias, cout, gap) {
    const H = F >> 1, out = new Float32Array(T * H * cout), acc = new Float64Array(cout), xs = new Float64Array(9 * cin), ks = new Int32Array(9 * cin);
    for (let t = 0; t < T; t++) for (let f = 0; f < F; f++) {
      acc.set(bias); let m = 0;
      for (let dt = 0; dt < 3; dt++) { const tt = Math.min(T - 1, t + dt * gap) * F; for (let df = 0; df < 3; df++) { const ff = f + df - 1; if (ff < 0 || ff >= F) continue; const p = (tt + ff) * cin, g = (dt * 3 + df) * cin; for (let ci = 0; ci < cin; ci++) { const x = inp[p + ci]; if (x !== 0) { xs[m] = x; ks[m++] = (g + ci) * cout; } } } }
      let q = 0; for (; q + 3 < m; q += 4) { const a = xs[q], b = xs[q + 1], c = xs[q + 2], d = xs[q + 3], i = ks[q], j = ks[q + 1], k = ks[q + 2], l = ks[q + 3]; for (let co = 0; co < cout; co++) acc[co] += a * w[i + co] + b * w[j + co] + c * w[k + co] + d * w[l + co]; } // four at a time is much quicker
      for (; q < m; q++) { const x = xs[q], k = ks[q]; for (let co = 0; co < cout; co++) acc[co] += x * w[k + co]; }
      const o = (t * H + (f >> 1)) * cout; for (let co = 0; co < cout; co++) if (acc[co] > out[o + co]) out[o + co] = acc[co];
    }
    return out;
  }
  const maxAhead = (x, T, size, gap) => { const o = x.slice(); for (let t = 0; t < T; t++) { const a = t * size, b = Math.min(T - 1, t + gap) * size; for (let i = 0; i < size; i++) if (x[b + i] > o[a + i]) o[a + i] = x[b + i]; } return o; };
  // Notes hold still and drums jump. Taking away what each pitch band was doing around a moment leaves mostly drums.
  function jumps(X, T) {
    const W = 8, out = new Float32Array(T * NB), win = new Float32Array(2 * W + 1);
    for (let b = 0; b < NB; b++) {
      const at = t => X[(t < 0 ? 0 : t >= T ? T - 1 : t) * NB + b]; for (let k = -W; k <= W; k++) win[k + W] = at(k); win.sort();
      for (let t = 0; t < T; t++) {
        const v = X[t * NB + b] - win[W]; if (v > 0) out[t * NB + b] = v;
        // the window stays sorted: one value leaves, one comes in
        const old = at(t - W), nu = at(t + W + 1); let i = 0; while (win[i] !== old) i++; while (i < 2 * W && win[i + 1] < nu) { win[i] = win[i + 1]; i++; } while (i > 0 && win[i - 1] > nu) { win[i] = win[i - 1]; i--; } win[i] = nu;
      }
    }
    return out;
  }
  function chances(V, T, progress, N = loadNet(), side = null) {
    const C = N.drums.length, D = side ? side.drums.length : 0, extra = new Float32Array(T * D), g = side && new Float32Array(side.h), before = 6, pad = 24, out = new Float32Array(T * C), mind = new Float32Array(T * N.h); let m = 0; for (let i = 0; i < T * NB; i++) m += V[i]; m = m / (T * NB) + 1e-6;
    const X = new Float32Array(T * NB), mu = new Float64Array(NB); for (let t = 0; t < T; t++) for (let b = 0; b < NB; b++) mu[b] += (X[t * NB + b] = Math.log1p(V[t * NB + b] / m * 20)) / T; const J = jumps(X, T);
    // worked through in stretches to keep memory small
    for (let s = 0; s < T; s += 1000) {
      const n = Math.min(1000, T - s), L = n + pad, x = new Float32Array(L * NB * 3);
      for (let t = 0; t < L; t++) { const q = s + t - before; for (let b = 0; b < NB; b++) { const o = (t * NB + b) * 3, inside = q >= 0 && q < T, v = inside ? X[q * NB + b] : 0; x[o] = v * .4; x[o + 1] = (v - mu[b]) * .4; x[o + 2] = inside ? J[q * NB + b] * .4 : 0; } }
      const c1 = layer(x, L, 48, 3, N.c1, N.c1b, N.a, 1), c2 = maxAhead(layer(c1, L, 24, N.a, N.c2, N.c2b, N.b, 1), L, 12 * N.b, 1), c3 = maxAhead(layer(c2, L, 12, N.b, N.c3, N.c3b, N.b, 2), L, 6 * N.b, 2), h = new Float32Array(N.h);
      for (let t = 0; t < n; t++) {
        h.set(N.f1b); if (side) g.set(side.f1b); for (let k = 0; k < 3; k++) for (let f = 0; f < 6; f++) { const p = ((t + k * 4) * 6 + f) * N.b; for (let c = 0; c < N.b; c++) { const v = c3[p + c]; if (v === 0) continue; const o = ((k * 6 + f) * N.b + c) * N.h; for (let i = 0; i < N.h; i++) h[i] += v * N.f1[o + i]; if (side) { const o = ((k * 6 + f) * N.b + c) * side.h; for (let i = 0; i < side.h; i++) g[i] += v * side.f1[o + i]; } } }
        for (let c = 0; c < D; c++) { let y = side.f2b[c]; for (let i = 0; i < side.h; i++) if (g[i] > 0) y += g[i] * side.f2[i * D + c]; extra[(s + t) * D + c] = 1 / (1 + Math.exp(-y)); }
        for (let i = 0; i < N.h; i++) mind[(s + t) * N.h + i] = h[i] > 0 ? h[i] : 0;
        for (let c = 0; c < C; c++) { let y = N.f2b[c]; for (let i = 0; i < N.h; i++) if (h[i] > 0) y += h[i] * N.f2[i * C + c]; out[(s + t) * C + c] = 1 / (1 + Math.exp(-y)); }
      }
      if (progress) progress((s + n) / T);
    }
    return { P: out, mind, extra };
  }
  const CONGAS = ['congah', 'congal'], odds = p => Math.log(Math.max(p, 1e-6) / Math.max(1 - p, 1e-6));
  // How much more, or less, sure the second listener is than the first one, at every moment: `hands` for the congas, `other` for all drums.
  function handsOf(S, progress) {
    const N = loadNet(), E = loadEars(); if (!E) return null; const C = N.drums.length, D = E.drums.length, { P } = chances(S.V, S.T, progress, E), hands = new Float32Array(S.T * CONGAS.length), other = new Float32Array(S.T * C);
    N.drums.forEach((d, c) => { const e = E.drums.indexOf(d), k = CONGAS.indexOf(d); if (e < 0) return; for (let t = 0; t < S.T; t++) { const v = odds(P[t * D + e]) - odds(S.P[t * C + c]); if (k < 0) other[t * C + c] = v; else hands[t * CONGAS.length + k] = v; } }); return { hands, other };
  }
  function snaresOf(S, progress) {
    const E = loadSnares(); if (!E) return null; const C = E.drums.length, K = loadSkins(), { P, extra } = chances(S.V, S.T, progress, E, K), bias = E.drums.map((d, c) => odds(E.cut[c]) - odds(net.cut[net.drums.indexOf(d)])), lean = new Float32Array(S.T * C);
    // each says how sure it is measured from its own cut, so that the two can be weighed against each other
    for (let t = 0; t < S.T; t++) for (let c = 0; c < C; c++) lean[t * C + c] = odds(P[t * C + c]) - bias[c]; if (!K) return { lean };
    const skin = lean.slice(); K.drums.forEach((d, k) => { const c = E.drums.indexOf(d), off = odds(K.cut[k]) - odds(net.cut[net.drums.indexOf(d)]); for (let t = 0; t < S.T; t++) skin[t * C + c] = odds(extra[t * K.drums.length + k]) - off; }); return { lean, skin };
  }
  // The word of the third listener, weighed drum by drum. It has none about the rim: a soft one far back in a band is something the first listener hears better.
  // Whatever the song itself taught the first one since stays in.
  function led(S, P) {
    if (!S.lean || !CH.snares) return P; const C = net.drums.length, out = P.slice(), w = net.drums.map(d => d === 'snare' || d === 'clap' ? CH.snares : d === 'tomh' || d === 'toml' ? CH.snares * CH.skins : d === 'kick' ? CH.snares * CH.feet : 0);
    for (let i = 0; i < out.length; i++) { const k = w[i % C]; if (k) out[i] = 1 / (1 + Math.exp(-(1 - k) * odds(P[i]) - k * S.lean[i])); }
    // It does say when a hit is a real snare and no rim.
    const a = net.drums.indexOf('snare'), b = net.drums.indexOf('rim'); for (let t = 0; t < P.length; t += C) if (S.lean[t + a] > 0 && S.lean[t + b] < 0) out[t + b] = 1 / (1 + Math.exp(-(1 - CH.snares) * odds(P[t + b]) - CH.snares * S.lean[t + b])); return out;
  }
  function agreed(S, P) { return led(S, both(S, P)); }
  function both(S, P) { if (!S.other || !CH.second) return P; const out = P.slice(); const C = net.drums.length, w = net.drums.map(d => d === 'kick' ? CH.second * CH.k : d === 'snare' ? CH.second * CH.s : CH.second); for (let i = 0; i < out.length; i++) { const v = S.other[i]; if (v) out[i] = 1 / (1 + Math.exp(-odds(P[i]) - (v < 0 ? w[i % C] : CH.second) * v)); } return out; }
  function withHands(S, P) {
    if (!S.hands) return P; const N = loadNet(), C = N.drums.length, out = P.slice();
    CONGAS.forEach((d, k) => { const c = N.drums.indexOf(d); for (let t = 0; t < S.T; t++) out[t * C + c] = 1 / (1 + Math.exp(-odds(P[t * C + c]) - CH.ears * S.hands[t * CONGAS.length + k])); }); return out;
  }
  /* Learns from corrections. Each one is what the network noticed at a step someone fixed, and what the answer should have
     been. Only the last layer moves, and it is held close to where it started, so a few odd fixes can't spoil it. */
  function tune(fixes) {
    const N = loadNet(), h = N.h, C = N.drums.length; N.f20 = N.f20 || N.f2; N.f2b0 = N.f2b0 || N.f2b; N.f2 = N.f20.slice(); N.f2b = N.f2b0.slice(); let learned = 0;
    N.drums.forEach((d, c) => {
      const use = (fixes || []).filter(f => f.drum === d && f.x.length === h); if (use.length < 3) return; learned += use.length; const X = use.map(f => Float32Array.from(f.x, v => v * f.scale / 255)), len = X.reduce((a, x) => a + x.reduce((p, v) => p + v * v, 0), 0) / X.length + 1e-6, pull = Math.min(1, use.length / 25);
      for (let it = 0; it < 80; it++) { const g = new Float32Array(h); let gb = 0; X.forEach((x, k) => { let y = N.f2b[c]; for (let i = 0; i < h; i++) y += x[i] * N.f2[i * C + c]; const e = (1 / (1 + Math.exp(-y)) - (use[k].y ? .9 : .1)) / X.length; gb += e; for (let i = 0; i < h; i++) g[i] += e * x[i]; }); for (let i = 0; i < h; i++) N.f2[i * C + c] -= .6 * (pull * g[i] / len * 1 + .04 * (N.f2[i * C + c] - N.f20[i * C + c])); N.f2b[c] -= .6 * (pull * gb * .3 + .04 * (N.f2b[c] - N.f2b0[c])); }
    }); return learned;
  }
  const alike = (a, b) => { if (!a || !b) return false; let d = 0, n = 0; for (const [r, i] of [['kick', 0], ['kick', 1], ['snare', 1]]) if (a[r] && b[r]) { d += Math.abs(Math.log(a[r][i] / b[r][i])); n++; } return n > 1 && d / n < .12; };
  // The last layer once more, over what was already noticed.
  function again(S) { const N = net, h = N.h, C = N.drums.length, P = new Float32Array(S.T * C); for (let t = 0; t < S.T; t++) for (let c = 0; c < C; c++) { let y = N.f2b[c]; for (let i = 0; i < h; i++) y += S.mind[t * h + i] * N.f2[i * C + c]; P[t * C + c] = 1 / (1 + Math.exp(-y)); } return P; }
  /* Double-checks the first pass against the song itself. A record uses one drum kit and repeats its beat, so hits that
     the repeats agree on show what this song's own kick, snare and hats sound like, and the doubtful ones are judged again. */
  function relearn(S, grid, song) {
    const N = net, h = N.h, C = N.drums.length, { bars, steps, parts } = song, vote = {}, key = i => parts.label[i] + '/' + i % 2, spots = [];
    bars.forEach((b, i) => { const v = vote[key(i)] = vote[key(i)] || { n: 0, s: new Float32Array(steps * C) }; v.n++; for (let s = 0; s < steps; s++) N.drums.forEach((d, c) => { v.s[s * C + c] += b.soft[d][s]; }); });
    bars.forEach((b, i) => { const v = vote[key(i)], alone = parts.kind[i] || parts.label[i] < 0 || v.n < 3; for (let s = 0; s < steps; s++) { const c = Math.round(grid[b.at + s]); let t = c, top = -1; for (let q = Math.max(0, c - 2); q <= c + 2 && q < S.T; q++) { let m = 0; for (let k = 0; k < C; k++) m += (S.P0 || S.P)[q * C + k]; if (m > top) { top = m; t = q; } } spots.push({ t, y: N.drums.map((d, k) => { const own = b.soft[d][s]; return alone ? own : .5 * own + .5 * v.s[s * C + k] / v.n; }) }); } });
    const w = N.f2.slice(), b0 = N.f2b.slice(), size = new Float32Array(h).fill(1e-6); for (const p of spots) for (let i = 0; i < h; i++) size[i] += S.mind[p.t * h + i] ** 2 / spots.length;
    for (let c = 0; c < C; c++) {
      if (['tomh', 'toml', 'crash', ...(S.hands ? CONGAS : [])].includes(N.drums[c])) continue; // too few of these in a song to learn from, and the congas have their own listener
      const use = spots.filter(p => p.y[c] > .62 || p.y[c] < .35), yes = use.filter(p => p.y[c] > .62).length; if (yes < 8) continue; const g = new Float32Array(h);
      for (let it = 0; it < 60; it++) {
        g.fill(0); let gb = 0; for (const p of use) { const o = p.t * h; let y = b0[c]; for (let i = 0; i < h; i++) y += S.mind[o + i] * w[i * C + c]; const e = 1 / (1 + Math.exp(-y)) - (p.y[c] > .62 ? 1 : 0), k = e / use.length; gb += k; for (let i = 0; i < h; i++) g[i] += k * S.mind[o + i]; }
        for (let i = 0; i < h; i++) w[i * C + c] -= RATE * (g[i] / size[i] + HOLD * (w[i * C + c] - N.f2[i * C + c])); b0[c] -= RATE * gb * 4;
      }
    }
    const P = new Float32Array(S.T * C); for (let t = 0; t < S.T; t++) for (let c = 0; c < C; c++) { let y = b0[c]; for (let i = 0; i < h; i++) y += S.mind[t * h + i] * w[i * C + c]; P[t * C + c] = 1 / (1 + Math.exp(-y)); } return P;
  }
  const RATE = .1, HOLD = .1;

  // ---------- whole song ----------
  const pct = (a, p) => { const s = Float32Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor(p * s.length))] || 0; };
  /* Songs can hold two feels. The bars then share one grid of four steps to the beat, and in a triplet beat its three hits
     sit on the first, second and last of them. The third step stays empty there. */
  const THIRDS = [0, 1 / 3, .5, 2 / 3], within = (beats, k, s, sub) => beats.three && beats.three[k] && sub === 4 ? (beats.thirds && beats.thirds[k] || THIRDS)[s] : (s + (s % 2 && beats.lean ? beats.lean[k] || 0 : 0)) / sub;
  const gridOf = (beats, sub) => { const g = []; for (let k = 0; k < beats.length - 1; k++) for (let s = 0; s < sub; s++) g.push(beats[k] + (beats[k + 1] - beats[k]) * within(beats, k, s, sub)); return g; };
  const spare = (h, beats, sub) => { if (beats.three && sub === 4) beats.three.forEach((v, k) => { if (v) for (const r in h) if (h[r] && h[r].length > k * 4 + 2) h[r][k * 4 + 2] = 0; }); return h; };
  // Straight or triplet: where between the beats the drums land.
  function feel(S, beats) {
    const at = f => { let s = 0; for (let k = 0; k < beats.length - 1; k++) { const c = Math.round(beats[k] + (beats[k + 1] - beats[k]) * f); s += Math.max(S.env[c - 1] || 0, S.env[c] || 0, S.env[c + 1] || 0); } return s; };
    return at(1 / 3) + at(2 / 3) > at(.5) + .5 * (at(.25) + at(.75)) ? 3 : 4;
  }
  /* A song played to a click has one exact tempo, so every beat belongs on one straight line. Find that line to a
     hundredth of a beat per minute; only songs that really drift keep their own beat times. */
  function straighten(S, beats) {
    const n = beats.length, x = i => i - (n - 1) / 2; if (n < 16) return { beats, steady: false };
    let use = beats.map((_, i) => i), a = 0, b = 0;
    for (let round = 0; round < 6; round++) { let sy = 0, sx = 0, sxx = 0, sxy = 0; for (const i of use) { sx += x(i); sy += beats[i]; sxx += x(i) * x(i); sxy += x(i) * beats[i]; } const c = use.length, d = c * sxx - sx * sx; b = (c * sxy - sx * sy) / d; a = (sy - b * sx) / c; const next = beats.map((_, i) => i).filter(i => Math.abs(beats[i] - a - b * x(i)) < 5); if (next.length < n * .5) break; use = next; }
    const near = beats.filter((t, i) => Math.abs(t - a - b * x(i)) < 5).length / n; if (near < .72) return { beats, steady: false };
    const act = S.sharp, val = t => { const i = Math.floor(t), f = t - i; return i >= 0 && i + 1 < S.T ? act[i] * (1 - f) + act[i + 1] * f : 0; }, score = (p, q) => { let s = 0; for (let i = 0; i < n; i++) s += val(q + p * x(i)) + .5 * val(q + p * (x(i) + .5)); return s; };
    let best = -1, P = b, Q = a; const span = 8 / n; for (let i = -40; i <= 40; i++) for (let j = -8; j <= 8; j++) { const p = b + span * i / 40, q = a + j * .5, v = score(p, q); if (v > best) { best = v; P = p; Q = q; } }
    // most recorded tempos are whole numbers; take one when the song can't tell the difference
    const whole = 6000 / Math.round(6000 / P); if (Math.abs(whole - P) * n / 2 < 2.2) { let w = -1, wq = Q; for (let j = -10; j <= 10; j++) { const v = score(whole, Q + j * .3); if (v > w) { w = v; wq = Q + j * .3; } } if (w > best * .985) { P = whole; Q = wq; } }
    const out = beats.map((_, i) => Q + P * x(i)); while (out[0] - P > -2) out.unshift(out[0] - P); while (out[0] < -2) out.shift(); while (out[out.length - 1] + P < S.T) out.push(out[out.length - 1] + P);
    return { beats: out, steady: true };
  }
  // Slow songs open with chimes: one gentle sweep as the intro starts, left to ring.
  const chimes = m => { if (m && !m.grid.chime.some(Boolean)) m.grid.chime[0] = LEVEL.chime - 14; };
  // A slow song counted twice as fast gives itself away: nothing but hats on every other beat, and hardly a hit on the finest steps.
  function doubled({ h, sub }) {
    if (sub !== 4) return false; const hit = [0, 0], n = [0, 0]; let fine = 0, fines = 0; for (let i = 0; i < h.n; i++) { if (i % 4 === 0) { const q = i / 4 % 2; hit[q] += Math.max(h.kick[i], h.back[i]) >= .5; n[q]++; } else if (i % 2) { fine += Math.max(h.kick[i], h.back[i], h.hat[i], h.open[i]) >= .5; fines++; } }
    const a = hit[0] / n[0], b = hit[1] / n[1]; return Math.max(a, b) > .5 && Math.min(a, b) < Math.max(a, b) * CH.bare && fine < fines * CH.finest;
  }
  // A quick song counted at half its speed only looks slow: its backbeat falls between the beats instead of on them.
  function halved(bars, sub, steps) { if (sub % 2) return false; let on = 0, off = 0; for (const { soft } of bars) for (let s = 0; s < steps; s += sub) { on += Math.max(soft.snare[s], soft.clap[s], soft.rim[s] * .5); off += Math.max(soft.snare[s + sub / 2], soft.clap[s + sub / 2], soft.rim[s + sub / 2] * .5); } return off > on * 1.2; }
  /* Where the song is slower or faster: the fewest stretches of one speed that explain the length of its bars. The style
     itself gets one speed, the fastest the band holds; the keyboard's own tempo buttons do the rest on stage. */
  function speeds(bars, beats, label) {
    const n = bars.length, v = bars.map(b => Math.log(60 * beats / (b.t1 - b.t0))), y = v.map((_, i) => pct(v.slice(Math.max(0, i - 2), i + 3), .5)), least = Math.min(8, n);
    const a = [0], q = [0]; y.forEach((x, i) => { a.push(a[i] + x); q.push(q[i] + x * x); }); const miss = (i, j) => q[j] - q[i] - (a[j] - a[i]) ** 2 / (j - i), cost = [0], from = [0];
    for (let j = 1; j <= n; j++) { cost[j] = Infinity; for (let i = 0; i <= j - least; i++) { const c = cost[i] + miss(i, j) + .004; if (c < cost[j]) { cost[j] = c; from[j] = i; } } }
    const cut = []; for (let j = n; j > 0; j = from[j]) cut.unshift([from[j], j]); const pace = ([i, j]) => pct(y.slice(i, j), .5), near = (p, r) => Math.abs(pace(p) - pace(r)) < .02;
    for (let i = 1; i < cut.length;) if (near(cut[i - 1], cut[i])) { cut[i - 1] = [cut[i - 1][0], cut[i][1]]; cut.splice(i, 1); i = Math.max(1, i - 1); } else i++;
    // Loose playing, such as a free opening or ending, has no speed worth copying.
    const list = cut.map(c => { const m = pace(c); return { from: c[0], to: c[1], t0: bars[c[0]].t0, t1: bars[c[1] - 1].t1, bpm: Math.exp(m), beat: !label || label.slice(c[0], c[1]).filter(l => l >= 0).length * 2 >= c[1] - c[0], held: pct(v.slice(c[0], c[1]).map(x => Math.abs(x - m)), .75) < .035 }; });
    // Only where the drums play a beat does the count follow them. In an opening of voices alone it can run at any speed.
    const good = list.filter(s => s.held && s.beat), long = good.filter(s => s.to - s.from >= 16), sure = long.length ? long : good.length ? good : list.filter(s => s.held); for (const s of list) delete s.beat; const fast = Math.max(...(sure.length ? sure : list).map(s => s.bpm)); return { list, fast };
  }
  /* Off-beat hats and guitars can pull the count half a beat away from the drummer's foot. Kicks and backbeats settle it,
     stretch by stretch; a change of mind in the middle of a song has to be well earned. */
  function steer(S, beats) {
    const n = beats.length; if (n < 9) return beats; const C = net.drums.length, id = d => net.drums.indexOf(d), K = id('kick'), B = [id('snare'), id('clap')], peak = t => { let k = 0, b = 0; const c = Math.round(t); for (let q = Math.max(0, c - 3); q <= c + 3 && q < S.T; q++) { k = Math.max(k, S.P[q * C + K]); for (const i of B) b = Math.max(b, S.P[q * C + i]); } return k + .5 * b; };
    const from = []; let a = 0, b = 0; for (let i = 0; i + 1 < n; i++) { const on = peak(beats[i]), off = peak((beats[i] + beats[i + 1]) / 2), d = on - off; const a1 = Math.max(a, b - 14), b1 = Math.max(b, a - 14); from.push([a >= b - 14 ? 0 : 1, b >= a - 14 ? 1 : 0]); a = a1 + d; b = b1 - d; }
    let st = b > a + 6 ? 1 : 0; const half = new Uint8Array(n); half[n - 1] = st; for (let i = n - 2; i >= 0; i--) { half[i] = st; st = from[i][st]; }
    const out = []; for (let i = 0; i < n; i++) { const t = half[i] && i + 1 < n ? (beats[i] + beats[i + 1]) / 2 : beats[i]; if (half[i] && i + 1 >= n) break; const gap = i + 1 < n ? beats[i + 1] - beats[i] : 60; if (out.length && t - out[out.length - 1] < gap * .75) continue; out.push(t); } return out;
  }
  /* One even count can fit most of a song and still be wrong for the part where the band plays faster or slower. So the
     count is held against a player who follows the band, stretch by stretch. When the follower hits clearly more of the
     drumming, at another speed, for long enough to be a part of the song, the song isn't steady. */
  function strays(S, line, bpm) {
    const f = followBeats(S.low, bpm); if (f.length < 24) return false; const W = 6 * FPS, on = t => { let m = 0; for (let k = -2; k <= 2; k++) m = Math.max(m, S.sharp[Math.round(t) + k] || 0); return m; };
    const look = (b, a) => { const q = b.filter(t => t >= a && t < a + 2 * W); let s = 0; for (const t of q) s += on(t); return q.length < 5 ? null : { hit: s / q.length, gap: (q[q.length - 1] - q[0]) / (q.length - 1) }; };
    const all = []; for (let a = 0; a + 2 * W <= S.T; a += W) { const l = look(line, a), g = look(f, a); if (l && g) all.push({ l, g }); } if (!all.length) return false;
    const usual = pct(all.map(q => q.g.hit), .5); let run = 0; for (const { l, g } of all) { run = g.hit > l.hit * CH.stray && g.hit > usual * CH.solid && Math.abs(g.gap / l.gap - 1) > .02 ? run + 1 : 0; if (run >= 2) return true; } return false;
  }
  // How much of the drumming falls on these beats and halfway between them.
  const onBeat = (S, beats) => { let s = 0; for (let i = 0; i + 1 < beats.length; i++) for (const t of [beats[i], (beats[i] + beats[i + 1]) / 2]) { let m = 0; for (let k = -2; k <= 2; k++) m = Math.max(m, S.sharp[Math.round(t) + k] || 0); s += m; } return s / beats.length; };
  // The chance of each drum at every step of the grid.
  function hits(S, beats, sub) {
    const grid = gridOf(beats, sub), n = grid.length, C = net.drums.length, H = new Float32Array(n * C), w = Math.min(2, Math.max(1, Math.floor((beats[1] - beats[0]) / sub * .3)));
    for (let i = 0; i < n; i++) { const c = Math.round(grid[i]); for (let t = Math.max(0, c - w); t <= c + w && t < S.T; t++) for (let k = 0; k < C; k++) if (S.P[t * C + k] > H[i * C + k]) H[i * C + k] = S.P[t * C + k]; }
    const r = {}; net.drums.forEach((d, k) => { const a = r[d] = new Float32Array(n), cut = net.cut[k]; for (let i = 0; i < n; i++) { const v = H[i * C + k]; a[i] = v < cut ? .5 * v / cut : .5 + .5 * (v - cut) / (1 - cut); } });
    r.back = new Float32Array(n); for (let i = 0; i < n; i++) r.back[i] = Math.max(r.snare[i], r.clap[i], r.rim[i]); r.n = n; return spare(r, beats, sub);
  }
  /* The same song can be counted at half, double or one and a half times the speed. These numbers describe how
     a count fits the drums; the weights for them were learned from songs with known tempos. */
  const COUNT = /*COUNT*/[4.6007, 2.3384, -3.4759, -1.1941, 1.4066, -0.8346, -0.2169, 1.3312, 1.4318, 0.0031, 0.9567, -0.2156, 0.3977, -0.0852, -2.1643, -0.3472, 3.5178, 1.5712, 1.1044, 0.577, 0.8732, 0.937, -0.5207]/*COUNT*/;
  function describe(S, c, top) {
    const { h, beats, sub } = c, n = h.n, half = 2, on = a => { let s = 0; for (let i = 0; i < n; i += sub) s += a[i] >= .5; return s / (n / sub); }, at = (a, f) => { let s = 0, m = 0; for (let i = 0; i < n; i++) if (f(i % sub)) { s += a[i] >= .5; m++; } return s / (m || 1); };
    const cym = new Float32Array(n); for (let i = 0; i < n; i++) cym[i] = Math.max(h.hat[i], h.open[i], h.ride[i], h.shaker[i]);
    const fold = a => { const o = [0, 0, 0, 0], m = [0, 0, 0, 0]; for (let i = 0; i < n; i += sub) { o[i / sub % 4] += a[i] >= .5; m[i / sub % 4]++; } return o.map((v, k) => v / (m[k] || 1)); }, K = fold(h.kick), B = fold(h.back); let two = -9, three = -9, one = -9;
    for (let p = 0; p < 4; p++) { const q = k => (p + k) % 4; two = Math.max(two, K[p] + .5 * K[q(2)] + B[q(1)] + B[q(3)] - B[p] - B[q(2)]); three = Math.max(three, K[p] + B[q(2)] - B[p] - B[q(1)] - B[q(3)]); one = Math.max(one, B[p]); }
    let got = 0, tot = 1e-9; for (let t = 0; t < S.T; t++) tot += S.sharp[t]; for (const t of gridOf(beats, sub)) for (let k = -3; k <= 3; k++) got += S.sharp[Math.round(t) + k] || 0;
    const bpm = 60 * FPS * (beats.length - 1) / (beats[beats.length - 1] - beats[0]), l = Math.log2(bpm / 110), off = i => i === half, odd = i => i % 2 === 1, f = [Math.log(c.s / top + 1e-3), on(h.kick), at(h.kick, off), at(h.kick, odd), on(h.back), at(h.back, off), at(h.back, odd), on(cym), at(cym, off), at(cym, odd), two, three, one, l, l * l, sub === 3 ? 1 : 0, Math.min(1, got / tot), c.steady ? 1 : 0];
    return f.concat([f[7] * f[8], f[7] * f[8] * f[9], f[10] * f[8], f[13] * f[9], f[15] * f[9]]);
  }
  /* Beats in a bar, and how long each beat is in quarter notes. In 6/8 the foot taps twice, once every three eighths;
     5/8 and 7/8 have no even beat, so there the eighths are counted. */
  const TIMES = { '2/4': [2, 1], '3/4': [3, 1], '4/4': [4, 1], '5/4': [5, 1], '6/4': [6, 1], '7/4': [7, 1], '5/8': [5, .5], '6/8': [2, 1.5], '7/8': [7, .5], '9/8': [3, 1.5] };
  // A drummer comes back to the same thing every bar. The distance at which the song looks most like itself is the bar.
  function guessTime(h, sub) {
    if (sub === 3) { let mid = 0, last = 0, beat = 0; for (let i = 0; i < h.n; i++) { const v = Math.max(h.hat[i], h.open[i], h.ride[i], h.shaker[i], h.cowbell ? h.cowbell[i] : 0) >= .5 ? 1 : 0; if (i % 3 === 1) mid += v; else if (i % 3 === 2) last += v; else beat += v; } return mid > .3 * h.n / 3 && mid > last * .6 && beat > .3 * h.n / 3 ? '6/8' : null; }
    const w = { kick: 1.2, snare: 1.2, clap: 1, rim: 1, hat: .5, open: .6, ride: .5, tomh: .4, toml: .4, cowbell: .5, congah: .4, congal: .4 }, rows = Object.keys(w).filter(r => h[r]), D = rows.length * 2, n = h.n >> 1, X = new Float32Array(n * D), mu = new Float32Array(D);
    for (let i = 0; i < n; i++) rows.forEach((r, k) => { for (const j of [0, 1]) { const v = w[r] * h[r][i * 2 + j]; X[i * D + k * 2 + j] = v; mu[k * 2 + j] += v / n; } }); for (let i = 0; i < n; i++) for (let k = 0; k < D; k++) X[i * D + k] -= mu[k];
    const same = L => { let a = 0, b = 1e-6; for (let i = 0; i + L < n; i++) for (let k = 0; k < D; k++) { const p = X[i * D + k], q = X[(i + L) * D + k]; a += p * q; b += (p * p + q * q) / 2; } return a / b; };
    const fit = m => (same(m) + same(2 * m)) / 2, four = Math.max(fit(8), fit(4) * .98); let top = null, best = four + .1; for (const [name, m] of [['3/4', 6], ['5/4', 10], ['7/4', 14], ['7/8', 7], ['5/8', 5]]) { const v = fit(m) - (m === 14 || m === 10 ? .02 : 0); if (v - (m === 6 ? 0 : CH.odd - .1) > best) { best = v - (m === 6 ? 0 : CH.odd - .1); top = name; } } return top || '4/4';
  }
  function barStarts(S, h, beats, sub, meter) {
    const n = beats.length - 1, prof = [];
    for (let k = 0; k < n; k++) { const v = new Float32Array(NF), a = Math.round(beats[k]) + 3, b = Math.max(a + 1, Math.round(beats[k + 1]) - 2); for (let t = a; t < b && t < S.T; t++) for (let i = 0; i < NF; i++) v[i] += S.F[t * NF + i]; let s = 0; for (let i = 0; i < NF; i++) { v[i] = Math.sqrt(v[i]); s += v[i] * v[i]; } s = Math.sqrt(s) || 1; for (let i = 0; i < NF; i++) v[i] /= s; prof.push(v); }
    const ch = new Float32Array(n); for (let k = 1; k < n; k++) { let d = 0; for (let i = 0; i < NF; i++) d += prof[k][i] * prof[k - 1][i]; ch[k] = 1 - d; }
    const ct = pct(ch, .9) || 1, emit = (k, p) => {
      const K = h.kick[k * sub], N = h.back[k * sub], C = h.crash[k * sub], X = Math.min(1.5, ch[k] / ct);
      if (p === 0) return K - N + C * 1.6 + X * 1.2; if (meter === 4 && p === 2) return .55 * K - .9 * N + X * .4;
      return N - .5 * K - X * .5 - C * .8;
    };
    const cost = [], from = []; for (let k = 0; k < n; k++) { cost.push(new Float64Array(meter)); from.push(new Int8Array(meter)); for (let p = 0; p < meter; p++) { let b = 0, bp = p; if (k) { b = -1e9; for (let q = 0; q < meter; q++) { const v = cost[k - 1][q] - ((q + 1) % meter === p ? 0 : 14); if (v > b) { b = v; bp = q; } } } cost[k][p] = b + emit(k, p); from[k][p] = bp; } }
    let p = 0; for (let q = 1; q < meter; q++) if (cost[n - 1][q] > cost[n - 1][p]) p = q;
    const sure = cost[n - 1][p] / n, pos = new Int8Array(n); for (let k = n - 1; k >= 0; k--) { pos[k] = p; p = from[k][p]; }
    return { pos, sure };
  }

  /* opts: bpm (track close to this tempo), sub (4 straight, 3 triplet), meter (3 or 4), shift (move the bar line, in half beats) */
  function listen(x, opts, progress) {
    tune(); const fixes = opts && opts.fixes || [], S = hear(spectrum(x, p => progress && progress(p * .3)), p => progress && progress(.3 + p * .55)); S.foot = footing(x); let song = arrange(S, opts || {}, p => progress && progress(.85 + p * .15));
    // Corrections carry over to songs with much the same drums. On a different kit they would do more harm than good.
    const near = song && fixes.filter(f => alike(f.kit, song.sounds.heard)); if (near && near.length > 2 && tune(near)) { S.P = again(S); song = arrange(S, opts); }
    return { S, song };
  }
  // Everything later steps need to know about the sound, worked out once.
  function hear(S, progress) {
    const { V, T } = S, D = loadNet().drums, C = D.length; Object.assign(S, chances(V, T, progress && (p => progress(p * .5)))); Object.assign(S, handsOf(S, progress && (p => progress(.5 + p * .2)))); Object.assign(S, snaresOf(S, progress && (p => progress(.7 + p * .3)))); S.sharp = new Float32Array(T); const env = onsetEnvelope(V, T), w = D.map(d => ({ kick: 1.3, snare: 1.3, clap: 1, rim: 1, hat: .7, open: .7, ride: .7, crash: .8, tomh: .6, toml: .6, shaker: .4 })[d] || .5);
    for (let t = 0; t < T; t++) { let s = 0; for (let c = 0; c < C; c++) s += S.P[t * C + c] * w[c]; S.sharp[t] = s; }
    S.env = new Float32Array(T); for (let t = 0; t < T; t++) S.env[t] = .5 * Math.min(env[t], 5) + 1.2 * S.sharp[t];
    // Kick and snare on their own, for following a player who isn't steady.
    S.low = new Float32Array(T); for (let t = 0; t < T; t++) S.low[t] = .5 * S.env[t] + 2 * S.P[t * C + D.indexOf('kick')] + S.P[t * C + D.indexOf('snare')]; return S;
  }
  function arrange(S, opts, progress) {
    loadNet(); S = { ...S, P: agreed(S, S.P) }; if (S.hands) S = { ...S, P0: S.P, P: withHands(S, S.P) };
    const env = S.env; let best = null;
    const tryTempo = (bpm, s = 1) => { const raw = trackBeats(env, bpm); if (raw.length < 9) return null; let { beats, steady } = straighten(S, raw); if (steady && strays(S, beats, bpm)) { steady = false; beats = raw; } if (!steady) { const f = steer(S, followBeats(S.low, bpm)); if (f.length > 8 && onBeat(S, f) > onBeat(S, beats) * .97) beats = f; } else beats = steer(S, beats); const sub = opts.sub || feel(S, beats); return { bpm, s, beats, steady, sub, h: hits(S, beats, sub) }; };
    if (opts.bpm) best = tryTempo(opts.bpm);
    else {
      const c = tempoCandidates(env).slice(0, 5), all = c.slice(); for (const m of [2, .5, 1.5, 2 / 3]) all.push({ bpm: c[0].bpm * m, s: 0 }); const list = [];
      for (const t of all) { if (t.bpm < 56 || t.bpm > 205 || list.some(o => Math.abs(o.bpm / t.bpm - 1) < .03)) continue; const r = tryTempo(t.bpm, t.s || strength(env, t.bpm)); if (r) list.push(r); if (progress) progress(.9 * list.length / 8); }
      for (const r of list) { r.f = describe(S, r, c[0].s); r.score = COUNT ? COUNT.reduce((a, w, i) => a + w * r.f[i], 0) : r.f[0]; if (!best || r.score > best.score) best = r; } 
    }
    if (!best) return null;
    if (!opts.bpm && best.bpm >= 108 && doubled(best)) best = tryTempo(best.bpm / 2) || best;
    let { beats, sub, h } = best, time = opts.time, rate = 60 * FPS / pct(beats.slice(1).map((b, i) => b - beats[i]), .5); const half = opts.shift || 0;
    if (!time) { time = guessTime(h, sub); if (!time) time = barStarts(S, h, beats, sub, 3).sure > barStarts(S, h, beats, sub, 4).sure * 1.25 + .12 ? '3/4' : '4/4'; if (time === '6/8' && rate > 105) time = '4/4'; }
    // 6/8 and 3/4 fill the same bar. When the answer to the kick comes halfway through it, the foot taps twice, not three times.
    if (!opts.time && time === '3/4' && sub === 4) {
      const { pos } = barStarts(S, h, beats, sub, 3), f = new Float32Array(12); pos.forEach((p, k) => { for (let q = 0; q < 4; q++) f[p * 4 + q] += h.back[k * 4 + q] >= .5; });
      if (f[6] > 1.5 * Math.max(f[4], f[8])) { const two = []; pos.forEach((p, k) => { if (p === 0 && k + 2 < beats.length) two.push(beats[k], (beats[k + 1] + beats[k + 2]) / 2); }); if (two.length > 8) { beats = two; time = '6/8'; rate /= 1.5; sub = 3; } }
    }
    const [meter, unit] = TIMES[time] || TIMES['4/4'];
    // Sixteenths in 6/8 only when someone plays them.
    if (unit === 1.5) { const fine = hits(S, beats, 6); let on = 0, odd = 0; for (let i = 0; i < fine.n; i++) if (Math.max(fine.kick[i], fine.back[i], fine.hat[i], fine.open[i]) >= .5) { on++; odd += i % 2; } sub = opts.sub === 6 || opts.sub == null && odd > on * .08 ? 6 : 3; h = sub === 6 ? fine : hits(S, beats, 3); }
    if (unit === .5) { const fine = []; beats.forEach((b, i) => { fine.push(b); if (i + 1 < beats.length) fine.push((b + beats[i + 1]) / 2); }); beats = fine; sub = 2; h = hits(S, beats, sub); }
    if (CH.level) { const b = level(h, beats, sub, meter); if (b) { beats = b; h = hits(S, beats, sub); } }
    const line = barStarts(S, h, beats, sub, meter); if (CH.hold) line.pos = hold(h, line.pos, meter, sub); { const turn = CH.level && turns(h, line.pos.length, sub, meter, line.pos); if (turn) line.pos = Array.from(line.pos, (p, k) => (p - turn(k) + meter) % meter); }
    const shift = (Math.floor(half / 2) % meter + meter) % meter; if (half % 2) { beats = beats.slice(1).map((b, i) => (b + beats[i]) / 2); h = hits(S, beats, sub); }
    let steps = meter * sub; const collect = h => { const bars = []; for (let k = 0; k + meter < beats.length; k++) {
      if (line.pos[k] !== shift) continue; let ok = true; for (let j = 1; j < meter; j++) if (line.pos[k + j] !== (shift + j) % meter) ok = false; if (!ok) continue;
      const soft = {}; for (const r of ROWS) soft[r] = h[r] ? h[r].slice(k * sub, k * sub + steps) : new Float32Array(steps); const raw = {}; for (const r of QUIET) raw[r] = soft[r].slice(); for (let s = 0; s < steps; s++) one(soft, s);
      if (beats.three && beats.three[k]) soft.three = true;
      const places = soft.three && Array.from({ length: steps }, (_, s) => { const b = k + Math.floor(s / sub); return (beats[b] + (beats[b + 1] - beats[b]) * within(beats, b, s % sub, sub)) / FPS; });
      bars.push({ ...(places ? { places } : {}), raw, ...bite(S, beats, sub, k, steps), beat: k, at: k * sub, t0: Math.max(0, beats[k] / FPS), t1: beats[k + meter] / FPS, soft });
    } return tidy(bars); };
    // The conga listener only says where the congas are. Where the parts of the song lie is settled without it.
    const gather = (h, Q) => { const bars = collect(h); if (Q.P0) collect(hits({ ...Q, P: Q.P0 }, beats, sub)).forEach((b, i) => { bars[i].first = b; }); Object.defineProperty(bars, 'airy', { value: l => airy(Q, bars, steps, l) }); Object.defineProperty(bars, 'deep', { value: deep(Q, bars, steps) }); Object.defineProperty(bars, 'husk', { value: () => (Q !== S || !S.mind || bars.length < 8) && husk(Q, bars, steps) }); /* hidden, so that the song can still be handed from the worker to the page */ return bars; };
    let bars = gather(h, S); { const own = opts.sub || unit !== 1 || meter * bars.length < 48 ? null : feels(S, beats, bars, meter, sub); if (own) { beats = beats.slice(); beats.three = own.three; beats.thirds = own.thirds; sub = 4; steps = meter * sub; h = hits(S, beats, sub); bars = gather(h, S); } }
    let built = build(bars, steps, sub, meter);
    // In a part that swings, the steps between are listened for where they really land.
    if (sub !== 3 && bars.length > 7) {
      const all = lilt(S, bars, steps), l = built.parts.label, own = {}, lean = new Float32Array(beats.length).fill(all); for (const k of new Set(l)) if (k >= 0) own[k] = lilt(S, bars.filter((_, i) => l[i] === k), steps, all);
      bars.forEach((b, i) => { for (let j = 0; j < meter; j++) lean[b.beat + j] = own[l[i]] ?? all; }); for (let i = 0; i < lean.length; i++) if (lean[i] < CH.lean) lean[i] = 0; if (lean.some(v => v)) { beats.lean = lean; bars = gather(h = hits(S, beats, sub), S); built = build(bars, steps, sub, meter); }
    }
    if (S.mind && bars.length > 7) { const P2 = both(S, relearn(S, gridOf(beats, sub), { bars, steps, parts: built.parts })), P = led(S, P2), hand = P => S.hands ? { ...S, P0: P, P: withHands(S, P) } : { ...S, P }, Q = hand(P), own = hand(P2), h1 = h = hits(own, beats, sub); /* the second look weighs the third listener itself */ if (CH.dump) CH.dump({ ...views(own, beats, sub, h, steps), sub, h }); const was = hits(Q, beats, sub), better = finer(own, beats, sub, h, steps, was); h = spare(look(Q, beats, sub, was, steps), beats, sub); if (better) spare(better, beats, sub); if (better && S.skin) { const keen = { ...S, lean: S.skin }, P = led(keen, P2), K = { ...Q, lean: S.skin, P: S.hands ? withHands(S, P) : P }, k = look(K, beats, sub, hits(K, beats, sub), steps); for (const r of TOMTOMS) better[r] = k[r]; } if (better) for (const r in h) if (h[r] && r !== 'n' && !(CH.fine || FINE).includes(r)) better[r] = h[r]; bars = gather(h, Q); if (better) collect(better).forEach((b, i) => { bars[i].fine = b; }); const rolled = rollsOf(S, own, beats, sub, h1, steps); if (rolled) for (const b of bars) b.roll = Object.fromEntries(Object.entries(rolled).map(([r, l]) => [r, l.slice(b.at, b.at + steps)])); built = build(bars, steps, sub, meter); for (const b of bars) { if (better) { b.soft = b.fine; delete b.fine; } if (!CH.keeproll) delete b.roll; } }
    // One swing for the whole style: a fill or a part that swings differently from the next sounds like a slip.
    const pace = best.steady ? null : speeds(bars, meter * unit, built.parts.label), bpm = pace ? pace.fast : rate * (unit === 1.5 ? 1.5 : 1), swing = sub === 3 ? 0 : lilt(S, bars, steps);
    const start = pace ? (pace.list.find(q => q.held) || pace.list[0]).bpm : bpm; if (CH.chimes && Math.min(start, start / unit) < 70 && !halved(bars, sub, steps)) for (const m of new Set([built.sections['Intro A'], ...built.swaps.intro])) chimes(m); // Intro B and C take theirs from Intro A
    const manner = detail(S, gridOf(beats, sub), bars, steps, built); const other = CH.fewfeel && unit === 1 && (!opts.sub || opts.own) && aside(S, beats, bars, built, meter, sub, swing); if (beats.three) apart(built, sub); if (other) other(); { const song = { bars: bars.map(b => ({ soft: b.soft, three: b.soft.three })) }; long(built.sections, song, sub, meter); built.swaps.main = built.swaps.main.map(m => filled(m, song, sub, meter)); } ends(built.sections, sub, meter);
    return { mixed: !!beats.three, swing, bpm: Math.round(bpm * 100) / 100, tracked: unit === 1.5 ? rate : best.bpm, steady: best.steady, tempos: pace ? pace.list : [{ from: 0, to: bars.length, t0: bars[0].t0, t1: bars[bars.length - 1].t1, bpm, held: true }], mind: S.mind && notes(S, gridOf(beats, sub), bars, steps), sub, meter, unit, time, steps, shift: half, bars, clarity: clear(h, sub), sounds: sounds(S, gridOf(beats, sub), bars, steps), detail: manner, ...built };
  }
  /* How the band really plays it, for the creative drummer: which hits of a part are strong and which are light, where the snare
     is only touched, how often each step is played over all the bars alike, what the drummer adds at the end of a phrase, and
     where in the bar the song's own rolls strike and on which drums. */
  function detail(S, grid, bars, steps, { sections, parts }) {
    const at = f => MIDDLE.findIndex(m => m > f), band = { kick: [0, 9], snare: [6, at(6000)], rim: [at(1400), at(7000)], hat: [at(6000), NB], ride: [at(6000), NB], shaker: [at(6000), NB] }, two = steps * 2, out = {}, N = grid.length;
    const push = (r, i, s) => { const t = Math.round(grid[Math.min(N - 1, bars[i].at + s)]), [a, b] = band[r]; if (t < 4 || t + 3 >= S.T) return 0; let on = 0, bed = 0; for (let k = a; k < b; k++) for (let q = 0; q < 3; q++) { on += S.V[(t + q) * NB + k]; bed += S.V[(t - 4 + q) * NB + k]; } return Math.max(0, on - bed); };
    for (const n of ['A', 'B', 'C', 'D']) {
      const m = sections['Main ' + n], from = m.from, own = bars.map((_, i) => i).filter(i => parts.label[i] === parts.label[from] && !parts.kind[i] && Math.abs(i - from) < 48), o = out[n] = { hard: {}, faint: new Array(two).fill(0) }, seen = [0, 0]; if (own.length < 4) continue;
      for (const i of own) { const p = (i - from) & 1; seen[p]++; for (let s = 0; s < steps; s++) o.faint[p * steps + s] += bars[i].soft.snare[s]; } o.faint = o.faint.map((v, s) => Math.round(v / (seen[s < steps ? 0 : 1] || 1) * 100));
      if (own.length >= 8 && seen[0] && seen[1]) {
        const often = (...rows) => Array.from({ length: two }, (_, q) => { const p = q < steps ? 0 : 1; let v = 0; for (const i of own) if ((i - from & 1) === p && rows.some(r => bars[i].soft[r][q % steps] >= .5)) v++; return Math.round(v / seen[p] * 100); }), g = m.grid, len = g.kick.length;
        o.often = { snare: often('snare', 'clap'), time: often('hat', 'open', 'ride'), open: often('open'), tom: often('tomh', 'toml') };
        // The drummer's own way out of a phrase: a real bar that keeps the pattern and adds a few hits the drummer also plays elsewhere.
        let top = 0; for (const i of own) { if (!(i - from & 1)) continue; let kept = 0, all = 0, v = 0; const add = []; for (let s = 0; s < steps; s++) { const on = g.snare[(steps + s) % len] > 60, r = ['snare', 'tomh', 'toml'].reduce((a, b) => bars[i].soft[b][s] > bars[i].soft[a][s] ? b : a), x = bars[i].soft[r][s]; if (on) { all++; kept += bars[i].soft.snare[s] >= .5; } else if (x >= .6 && s >= steps / 2 && o.often[r === 'snare' ? 'snare' : 'tom'][steps + s] >= 12) { add.push([r, s]); v += x; } } if (add.length && add.length < 5 && all && kept >= all * .75 && v * kept / all > top) { top = v * kept / all; o.turn = add; } }
      }
      for (const r in band) { const sum = new Float32Array(two), c = new Float32Array(two); for (const i of own) for (let s = 0; s < steps; s++) if (bars[i].soft[r][s] >= .5) { const q = ((i - from) & 1) * steps + s; sum[q] += Math.sqrt(push(r, i, s)); c[q]++; } const got = Array.from(sum, (v, q) => c[q] > 1 ? v / c[q] : 0), mid = pct(got.filter(Boolean), .5); if (mid) o.hard[r] = got.map(v => v ? Math.round(Math.max(.7, Math.min(1.25, v / mid)) * 100) : 0); }
    }
    const roll = new Array(steps).fill(0); let c = 0; bars.forEach((b, i) => { if (parts.kind[i] !== 'fill') return; c++; for (let s = 0; s < steps; s++) roll[s] += Math.max(b.soft.snare[s], b.soft.clap[s], b.soft.tomh[s], b.soft.toml[s]) >= .5; });
    let drum = 0, tom = 0; bars.forEach((b, i) => { if (parts.kind[i] === 'fill') for (let s = steps >> 1; s < steps; s++) { drum += b.soft.snare[s] >= .5; tom += Math.max(b.soft.tomh[s], b.soft.toml[s]) >= .5; } });
    return { mains: out, toms: c > 2 ? Math.round(tom / Math.max(1, tom + drum) * 100) : null, roll: c > 2 ? roll.map(v => Math.round(v / c * 100)) : null };
  }
  /* With a kick on every beat, nothing says where a bar starts except the pattern on top. Bands also drop or add a beat live.
     While the same pattern goes on, its bars must keep starting at the same place in it, so a slip shows up as the pattern turned round. */
  /* Which beats are played in triplets, in a song that has both feels. Every hit inside a beat is held against the places a
     triplet has and those four even steps have. One bar can mislead, so the feel only changes when bars in a row say so, and
     both feels must carry a part of the song. Gives nothing when one feel runs through it all. */
  // Every hit in every bar with its exact place in the beat, and how far the foot is off the count there.
  function strikes(S, beats, bars, meter, use, least = .5) {
    const C = net.drums.length;
    const kick = net.drums.indexOf('kick'), seen = bars.map(b => {
      const l = []; for (let q = 0; q < meter; q++) {
        const t0 = beats[b.beat + q], len = beats[b.beat + q + 1] - t0; for (let t = Math.max(3, Math.round(t0 - len * .12)); t < t0 + len * .88 && t + 3 < S.T; t++) for (let c = 0; c < C; c++) {
          const p = S.P[t * C + c]; if (!use[c] || p < least || p < S.P[(t - 1) * C + c] || p <= S.P[(t + 1) * C + c]) continue; let w = 0, m = 0; for (let z = -3; z <= 3; z++) { const x = S.P[(t + z) * C + c]; w += x; m += x * z; }
          l.push({ c, q, p, len, x: (t + m / w - t0) / len });
        }
      } return l;
    });
    const offs = seen.map((_, i) => { const down = seen.slice(Math.max(0, i - 4), i + 5).flat().filter(h => h.c === kick && Math.abs(h.x) < .12).map(h => h.x); return down.length > 7 ? pct(down, .5) : 0; }); return { seen, offs };
  }
  /* Inside one part, one player's hands can be in triplets while the foot stays straight, or the other way round. So every beat of
     a part is looked at again, drum by drum: over the bars that play it, where do the hits between the beats fall? A drum leaves
     the grid for a beat only when those hits agree on it. A roll has just its own bar to go by, so there all of it must fit. */
  const PLAYER = [['kick'], ['snare', 'clap', 'rim', 'tomh', 'toml'], ['hat', 'open', 'ride'], ['shaker']], SLOTS = { 3: [0, 1 / 3, 2 / 3], 4: [0, .25, .5, .75] };
  function aside(S, beats, bars, built, meter, sub, swing) {
    if (sub !== 4 && sub !== 3) return; const D = net.drums, { seen, offs } = strikes(S, beats, bars, meter, D.map(() => true), CH.hearfeel), { label, kind } = built.parts, gap = (x, l) => Math.min(...l.map(([a, b]) => x < a ? a - x : x > b ? x - b : 0)), late = swing && [[.25 + swing / 4 - .02, .25 + swing / 4 + .01], [.45, .51], [.75 + swing / 4 - .03, .75 + swing / 4 + .01]];
    // One stroke can show up as two or three peaks close together. They count once, at their middle, for the drum heard best.
    const strokes = l => { const out = []; for (const h of l.slice().sort((a, b) => a.x - b.x)) { const o = out[out.length - 1]; if (o && h.x - o.end < .07) { o.x = (o.x * o.w + h.x * h.p) / (o.w + h.p); o.w += h.p; o.end = h.x; if (h.p > o.p) { o.p = h.p; o.c = h.c; } } else out.push({ ...h, w: h.p, end: h.x }); } return out; };
    const lean = (l, i) => strokes(l).map(h => { const x = h.x - offs[i], wide = Math.max(.035, 1.5 / h.len), d = [PLACES[0], PLACES[1], late || PLACES[1]].map(p => Math.min(3, gap(x, p) / wide) ** 2 / 2); return { ...h, x, i, three: Math.min(d[1], d[2]) - d[0], fit: Math.min(...d) }; }), near = (h, n) => Math.round(Math.max(0, h.x) * n) % n;
    // Two strokes that split the beat evenly in three say it by their distance too: even steps are a quarter or a half apart.
    const evenly = l => l.length === 2 && Math.abs((l[0].x + l[1].x) / 2 - .5) < CH.pairmid && Math.abs(l[1].x - l[0].x - .335) < CH.pairgap;
    const parts = new Set([...Object.keys(built.sections).filter(k => /^Main/.test(k)).map(k => built.sections[k]), ...built.swaps.main]), changes = [];
    for (const m of parts) {
      if (!bars[m.from] || !m.used || m.bars > 4) continue; const base = bars[m.from].soft.three || sub === 3 ? 3 : 4, own = bars.map((_, i) => i).filter(i => label[i] === label[m.from] && !kind[i] && Math.abs(i - m.from) <= 24 && !!bars[i].soft.three === !!bars[m.from].soft.three);
      for (const f of PLAYER) {
        if (m.origin !== 'song' && f.length > 3) continue; const ids = f.map(r => D.indexOf(r)), count = r => hitsIn(m.grid, [r]), top = f.reduce((a, r) => count(r) > count(a) ? r : a); if (!count(top) || top === 'open') continue;
        for (let q = 0; q < m.bars * meter; q++) {
          const src = m.from + Math.floor(q / meter); if (kind[src] && f.length > 3 && base === 4 && !swing && hitsIn(m.grid, f, q * sub, q * sub + sub)) { // a turn at the end of a part is played once, like a roll
            const all = lean(seen[src].filter(h => h.q === q % meter && ids.includes(h.c)), src), loud = Math.max(0, ...all.map(h => h.p)), l = all.filter(h => h.x > .1 && h.p >= loud * .75);
            if (evenly(l)) changes.push([m, f, q, 3, [false, true, true], [null, ...l.map(h => f[ids.indexOf(h.c)])]]); continue;
          }
          const mine = own.filter(i => (((i - m.from) % m.bars) + m.bars) % m.bars === Math.floor(q / meter)); if (mine.length < CH.fewpair) continue;
          if (!hitsIn(m.grid, f, q * sub, q * sub + sub)) continue;
          const l = mine.flatMap(i => lean(seen[i].filter(h => h.q === q % meter && ids.includes(h.c)), i)).filter(h => h.x > .1), sign = base === 3 ? -1 : 1, in3 = new Set(l.map(h => h.i)).size; if (in3 < mine.length * .5) continue;
          const other = l.filter(h => h.three * sign > .5).length, mean = l.reduce((v, h) => v + h.three * sign, 0) / l.length;
          const n = 7 - base, share = SLOTS[n].map((_, k) => new Set(l.filter(h => near(h, n) === k).map(h => h.i)).size / mine.length), slots = share.slice(1).filter(v => v >= CH.slotfeel).length;
          const strong = i => { const v = l.filter(h => h.i === i), loud = Math.max(...v.map(h => h.p)); return v.filter(h => h.p >= loud * .75); }, pairs = n === 3 && !swing ? mine.filter(i => evenly(strong(i))).length : 0;
          let agree = other >= l.length * CH.agreefeel && mean >= CH.surefeel && (n === 3 ? share[2] >= CH.slotfeel || !swing && share[1] >= .7 : slots > 0);
          if (mine.length < CH.fewfeel || slots < 2 && (mean < CH.surefeel * 2.5 || mine.length < 6)) agree = false; // one lone hit is easily a little early or late
          /* A single stroke can be too close to call between two thirds of a beat and three quarters. Over many bars it isn't: what
             counts then is the middle of them all, and that they keep together. */
          if (!agree && pairs >= CH.fewpair - (evenly(strong(src)) ? 1 : 0) && pairs >= in3 * CH.pairshare) { agree = true; share[1] = share[2] = 1; }
          if (!agree) {
            if (n !== 3 || mine.length < CH.manyfeel) continue; const at = (a, b) => { const v = l.filter(h => h.x >= a && h.x < b), x = v.map(h => h.x).sort((c, d) => c - d); return { share: new Set(v.map(h => h.i)).size / mine.length, mid: x.length ? pct(x, .5) : 0, wide: x.length ? pct(x, .8) - pct(x, .2) : 1, count: x.length }; };
            const one = at(.2, .42), half = at(.42, .585), two = at(.585, .85), first = one.share >= CH.slotfeel && one.mid > .3 && one.mid < .38 && !swing;
            if (two.share < CH.midfeel || two.count < 5 || two.mid < .6 || two.mid > CH.edgefeel || two.wide > .08 || half.share >= .25 || one.share >= .25 && !first) continue; share[1] = first ? 1 : 0; share[2] = 1;
          }
          const by = SLOTS[n].map((_, k) => { const c = f.map((r, z) => l.filter(h => h.c === ids[z] && near(h, n) === k).length), best = c.indexOf(Math.max(...c)); return f.length > 3 ? f[best] : top; }); changes.push([m, f, q, n, share.map(v => v >= CH.slotfeel), by]);
        }
      }
    }
    // A part made out of another one's bars answers the way that one does.
    for (const [m, f, q, n, on, by] of changes.slice()) if (f.length > 3 && m.origin === 'song') for (const o of parts) if (o !== m && o.origin !== 'song' && o.from === m.from && o.bars === m.bars && by.every((r, k) => !k || !on[k] || hitsIn(o.grid, [r]))) changes.push([o, f, q, n, on, by]);
    for (const m of new Set([...Object.keys(built.sections).filter(k => /^Fill In (.)\1/.test(k)).map(k => built.sections[k]), ...built.swaps.fill])) {
      if (m.origin !== 'song' || !bars[m.from] || m.bars !== 1) continue; const base = bars[m.from].soft.three || sub === 3 ? 3 : 4, f = PLAYER[1], ids = f.map(r => D.indexOf(r)), n = 7 - base, sign = base === 3 ? -1 : 1;
      for (let q = 0; q < meter; q++) {
        if (!hitsIn(m.grid, ['snare', 'tomh', 'toml'], q * sub, q * sub + sub)) continue; const all = lean(seen[m.from].filter(h => h.q === q && ids.includes(h.c)), m.from), loud = Math.max(0, ...all.map(h => h.p)), l = all.filter(h => h.x > .1 && h.p >= loud * .75), on = SLOTS[n].map((_, k) => l.some(h => near(h, n) === k)), pair = n === 3 && !swing && evenly(l) && all.filter(h => h.x > .1 && h.p >= loud * CH.quietpair).length < 3;
        if (l.length < 2 || !pair && (!l.every(h => h.three * sign > .5) || l.reduce((v, h) => v + h.three * sign, 0) < l.length * CH.surefeel * 1.25) || n === 3 && !(on[1] && on[2]) || n === 4 && on.filter(Boolean).length < 2) continue;
        changes.push([m, f, q, n, on, SLOTS[n].map((_, k) => { const c = l.filter(h => near(h, n) === k).sort((a, b) => b.p - a.p)[0]; return c ? f[ids.indexOf(c.c)] : null; })]);
      }
    }
    return () => { for (const [m, f, q, n, on, by] of changes) for (const r of f) { const was = beatOf(m, r, q, sub), l = SLOTS[n].map((_, k) => k ? on[k] && by[k] === r ? LEVEL[r] : 0 : was[0]); if (was.some(Boolean) || l.some(Boolean)) lay(m, r, q, l, sub); } if (CH.tell) CH.tell({ aside: changes.map(([m, f, q, n, on]) => [m.from, f[0], q, n, on.map(Number).join('')]) }); };
  }
  const PLACES = [[[.3, .345], [.59, .68]], [[.23, .27], [.44, .52], [.71, .77]]];
  function feels(S, beats, bars, meter, sub) {
    const C = net.drums.length, use = net.drums.map(d => !/cong|bong|cowbell/.test(d)), gap = (x, l) => Math.min(...l.map(([a, b]) => x < a ? a - x : x > b ? x - b : 0)), swing = sub === 4 ? lilt(S, bars, meter * 4) / 4 : 0, late = swing && [[.25 + swing - .02, .25 + swing + .01], [.45, .51], [.75 + swing - .03, .75 + swing + .01]];
    const { seen, offs } = strikes(S, beats, bars, meter, use);
    const say = seen.map((l, i) => {
      const off = offs[i], v = [0, 0, 0];
      for (const { x, p, len } of l) if (x - off > .1) [...PLACES, late || PLACES[1]].forEach((l, i) => { const d = Math.min(3, gap(x - off, l) / Math.max(.035, 1.5 / len)); v[i] += p * d * d / 2; });
      return Math.max(-CH.nod, Math.min(CH.nod, Math.min(v[1], v[2]) - v[0]));
    });
    // The likeliest course through the song, where every change of feel has its price.
    const n = say.length, from = []; let a = 0, b = 0; for (const v of say) { const a1 = Math.max(a, b - CH.turnfeel), b1 = Math.max(b, a - CH.turnfeel); from.push([a >= b - CH.turnfeel ? 0 : 1, b >= a - CH.turnfeel ? 1 : 0]); a = a1 - v / 2; b = b1 + v / 2; }
    const three = new Uint8Array(n); let st = b > a ? 1 : 0; for (let i = n - 1; i >= 0; i--) { three[i] = st; st = from[i][st]; }
    const runs = () => { const l = []; for (let i = 0; i < n;) { let j = i; while (j < n && three[j] === three[i]) j++; const q = say.slice(i, j).map(v => three[i] ? v : -v).filter(v => Math.abs(v) > 1); l.push({ i, j, on: three[i], sure: q.filter(v => v > 2).length, said: q.length, mean: q.reduce((x, y) => x + y, 0) / (q.length || 1) }); i = j; } return l; };
    // A stretch that is short, or that only some of its bars speak for, goes with the bars around it.
    for (let l = runs(); l.length > 1; l = runs()) { const weak = l.filter(r => r.sure < CH.spanfeel || r.mean < CH.meanfeel || r.sure < r.said * .6).sort((x, y) => x.sure * x.mean - y.sure * y.mean)[0]; if (!weak) break; three.fill(1 - weak.on, weak.i, weak.j); }
    if (CH.tell) CH.tell({ say, three }); const sure = [0, 0]; say.forEach((v, i) => { if (three[i] ? v > 2 : v < -2) sure[three[i]]++; }); if (Math.min(...sure) < (sure[0] + sure[1]) * CH.partfeel) return null;
    // Drummers rarely play a triplet with a ruler: the two hits after the beat are listened for where this band puts them.
    const third = runs().filter(r => r.on).map(r => { const at = (a, b, x) => { const l = []; for (let i = r.i; i < r.j; i++) for (const h of seen[i]) if (h.x - offs[i] > a && h.x - offs[i] < b) l.push(h.x); return l.length > 11 ? pct(l, .5) : x; }, a = at(.24, .42, 1 / 3), b = at(.56, .76, 2 / 3); return { ...r, at: [0, a, (a + b) / 2, b] }; });
    const out = new Uint8Array(beats.length), thirds = []; let k = 0; for (let i = 0; i < beats.length; i++) { while (k + 1 < n && bars[k + 1].beat <= i) k++; out[i] = three[k]; thirds.push(three[k] ? third.find(r => k >= r.i && k < r.j).at : null); } if (CH.tell) CH.tell({ say, three, third }); return { three: out, thirds };
  }
  /* How late the steps between land, as a share of a step: 0 is straight, a third is a full shuffle. Quantizing keeps every
     hit in time, and this keeps the feel. Less than a tenth is only how players and recordings are. */
  function lilt(S, bars, steps, other = 0) {
    const C = net.drums.length, on = [], off = []; for (const r of ['kick', 'snare', 'rim', 'hat', 'shaker', 'congah', 'congal']) {
      const c = net.drums.indexOf(r), two = [[], []]; if (c < 0) continue; for (const b of bars) { if (b.soft.three) continue; const w = (b.t1 - b.t0) * FPS / steps; for (let s = 0; s < steps; s++) if (b.soft[r][s] >= .6) { const t = b.t0 * FPS + s * w, a = Math.round(t), reach = Math.max(2, Math.round(w * .45)); let q = a; for (let k = a - reach; k <= a + reach; k++) if (k >= 0 && k < S.T && S.P[k * C + c] > S.P[Math.min(q, S.T - 1) * C + c]) q = k; two[s % 2].push((q - t) / w); } }
      if (two[0].length > 5 && two[1].length > 5) { const m = pct(two[0], .5); for (const v of two[1]) on.push(v - m); }
      else if (r === 'snare' && two[1].length > 20) for (const v of two[1]) off.push(v);
    }
    // Steps under a tenth of a second are too short to tell swing from chance.
    if (!bars.length || (bars[0].t1 - bars[0].t0) / steps < .1) return other;
    const l = on.length >= 24 ? on : off.length >= 24 ? off : null; if (!l) return other; const m = pct(l, .5); return m < .11 ? 0 : Math.min(.34, Math.round(m * 100) / 100);
  }
  /* A band plays much the same pattern all song long, so every stretch of eight bars is held against all the others. Gives how
     far each has turned round from the rest: in steps of less than a beat, or in whole beats when `pos` says where the bars start. */
  function turns(h, n, sub, meter, pos) {
    const rows = ['kick', 'snare', 'clap', 'rim', 'hat', 'open', 'ride', 'shaker'].filter(r => h[r]), L = meter * sub, G = pos ? meter : sub, wide = meter * 8, hop = meter * 4, W = []; if (n < wide * 3) return null;
    for (let k = 0; k + wide <= n; k += hop) { const v = rows.map(r => { const o = new Float32Array(L); let m = 0; for (let i = 0; i < wide * sub; i++) { const x = h[r][k * sub + i]; o[pos ? pos[k + Math.floor(i / sub)] * sub + i % sub : i % L] += x; m += x / L; } return o.map(x => x - m); }), z = Math.sqrt(v.reduce((a, o) => a + o.reduce((b, x) => b + x * x, 0), 0)) || 1; W.push(v.map(o => o.map(x => x / z))); }
    // how well stretch i matches stretch j when it is turned by c. Less than a beat: whatever beat of the bar each starts on
    const N = W.length, like = new Float32Array(N * N * G).fill(-1); for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (i !== j) for (let z = 0; z < L; z++) { if (pos && z % sub) continue; let t = 0; for (let r = 0; r < rows.length; r++) for (let q = 0; q < L; q++) t += W[j][r][q] * W[i][r][(q + z) % L]; const c = (i * N + j) * G + (pos ? z / sub : z % sub); if (t > like[c]) like[c] = t; }
    const f = new Int8Array(N), fit = i => { const o = new Float32Array(G); let c = 0; for (let j = 0; j < N; j++) { if (i === j) continue; let top = -1; for (let q = 0; q < G; q++) top = Math.max(top, like[(i * N + j) * G + q]); if (top < .5) continue; c++; for (let q = 0; q < G; q++) o[q] += like[(i * N + j) * G + (q - f[j] + G) % G]; } return c < 3 ? null : o.map(v => v / c); };
    for (let round = 0; round < 6; round++) { let moved = 0; const want = W.map((_, i) => { const o = fit(i); if (!o) return f[i]; let b = 0; o.forEach((v, q) => { if (v > o[b]) b = q; }); return o[b] > o[f[i]] + CH.level ? b : f[i]; });
      for (let i = 0; i < N; i++) if (want[i] !== f[i] && (want[i - 1] === want[i] || want[i + 1] === want[i])) { f[i] = want[i]; moved++; } if (!moved) break; }
    // a stretch like no other goes with the one beside it
    const lone = W.map((_, i) => !fit(i)); for (let i = 1; i < N; i++) if (lone[i]) f[i] = f[i - 1]; for (let i = N - 2; i >= 0; i--) if (lone[i] && lone.slice(0, i).every(Boolean)) f[i] = f[i + 1];
    const count = new Array(G).fill(0); for (const q of f) count[q]++; const home = count.indexOf(Math.max(...count)); if (count[home] === N) return null;
    return k => (f[Math.min(N - 1, Math.max(0, Math.round((k - wide / 2) / hop)))] - home + G) % G;
  }
  /* In a loose part the count can land between the beats and stay there. The part then starts half a beat away from the rest
     of the song, and the beat jumps when the keyboard goes from one part to the other. Such a stretch is moved back. */
  function level(h, beats, sub, meter) {
    const n = beats.length - 1, turn = turns(h, n, sub, meter); if (!turn) return null; const out = [], at = k => beats[Math.max(0, Math.min(n, k))];
    for (let k = 0; k <= n; k++) { let z = turn(k); if (z > sub / 2) z -= sub; const t = z ? beats[k] + (z > 0 ? at(k + 1) - at(k) : at(k) - at(k - 1)) * z / sub : beats[k], gap = at(k + 1) - at(k) || 50; if (out.length && t - out[out.length - 1] < gap * .6) continue; out.push(t); }
    return out;
  }
  const SEBENE = [...'...x..x...xx....'].map(c => c === 'x' ? 1 : 0);
  function hold(h, pos, meter, sub) {
    const n = pos.length, rows = ['kick', 'snare', 'clap', 'rim', 'hat', 'open', 'ride'].filter(r => h[r]), hop = meter * 4, wide = meter * 8, K = rows.length * sub; if (n < wide * 3) return pos;
    const face = from => { const o = Array.from({ length: meter }, () => new Float32Array(K)); let c = 0; for (let k = from; k + meter <= Math.min(n, from + wide); k += meter) { c++; for (let p = 0; p < meter; p++) rows.forEach((r, i) => { for (let q = 0; q < sub; q++) o[(k + p) % meter][i * sub + q] += h[r][(k + p) * sub + q]; }); } for (let i = 0; i < K; i++) { let m = 0; for (const a of o) m += a[i] / meter; for (const a of o) a[i] = (a[i] - m) / c; } return o; };
    const near = (a, b, z) => { let x = 0, y = 1e-6, w = 1e-6; for (let p = 0; p < meter; p++) for (let i = 0; i < K; i++) { const u = a[p][i], v = b[(p + z) % meter][i]; x += u * v; y += u * u; w += v * v; } return x / Math.sqrt(y * w); };
    const W = []; for (let k = 0; k + wide <= n; k += hop) W.push(face(k)); const turn = [0], part = [0]; let ref = [W[0]], odd = 0;
    const mid = () => { const o = Array.from({ length: meter }, () => new Float32Array(K)); for (const f of ref) for (let p = 0; p < meter; p++) for (let i = 0; i < K; i++) o[p][i] += f[p][i]; return o; };
    // turned by z, beat p of this stretch lies where beat p + z lies in the pattern so far
    for (let i = 1; i < W.length; i++) {
      const m = mid(), last = turn[i - 1], at = Array.from({ length: meter }, (_, z) => near(W[i], m, z)), top = at.indexOf(Math.max(...at)), next = W[i + 1] && Array.from({ length: meter }, (_, z) => near(W[i + 1], m, z)); let z = last, p = part[i - 1];
      if (top !== last && at[top] > CH.hold && at[top] > at[last] + .3 && next && next[top] > CH.hold && next[top] > next[last] + .3) z = top;
      if (Math.max(...at) < .35) { if (++odd > 2) { p++; ref = []; odd = 0; } } else odd = 0;
      turn.push(z); part.push(p); if (!ref.length || at[z] > .35) { const f = W[i]; ref.push(Array.from({ length: meter }, (_, q) => f[(q - z + meter) % meter])); if (ref.length > 6) ref.shift(); }
    }
    const which = k => Math.min(W.length - 1, Math.max(0, Math.round((k - wide / 2) / hop))), out = pos.slice ? pos.slice() : Array.from(pos), sets = {}; for (let k = 0; k < n; k++) (sets[part[which(k)]] = sets[part[which(k)]] || []).push(k);
    for (const p in sets) { if (sets[p].length < wide * 2) continue; const vote = new Array(meter).fill(0); for (const k of sets[p]) vote[(pos[k] - k - turn[which(k)] + (Math.ceil(n / meter) + 2) * meter * 2) % meter]++; let v = vote.indexOf(Math.max(...vote));
      // The snare of a sebene is a signature of its own, and it says where the bar starts.
      if (meter === 4 && sub === 4) { const u = new Float32Array(16); for (const k of sets[p]) for (let q = 0; q < 4; q++) u[(k + turn[which(k)]) % 4 * 4 + q] += Math.max(h.snare[k * 4 + q], h.rim ? h.rim[k * 4 + q] : 0); const m = u.reduce((a, b) => a + b, 0) / 16, sd = Math.sqrt(u.reduce((a, b) => a + (b - m) ** 2, 0)) || 1, fit = [0, 1, 2, 3].map(z => { let t = 0; for (let x = 0; x < 16; x++) t += (u[(x + z * 4) % 16] - m) * (SEBENE[x] - .25); return t / sd / Math.sqrt(3); }), top = Math.max(...fit), other = Math.max(...fit.filter(x => x !== top)); if (top > CH.signature && top > other + .3) v = (4 - fit.indexOf(top)) % 4; }
      for (const k of sets[p]) out[k] = (k + turn[which(k)] + v) % meter; }
    return out;
  }
  // What the network noticed at every step, packed small, so a later correction can teach it something.
  function notes(S, grid, bars, steps) { const h = net.h, f = new Float32Array(bars.length * steps * h), C = net.drums.length; bars.forEach((b, k) => { for (let s = 0; s < steps; s++) { const c = Math.round(grid[b.at + s]); let t = Math.min(c, S.T - 1), top = -1; for (let q = Math.max(0, c - 2); q <= c + 2 && q < S.T; q++) { let m = 0; for (let i = 0; i < C; i++) m += S.P[q * C + i]; if (m > top) { top = m; t = q; } } f.set(S.mind.subarray(t * h, t * h + h), (k * steps + s) * h); } }); let scale = 1e-6; for (const v of f) if (v > scale) scale = v; return { h, scale, data: Uint8Array.from(f, v => Math.round(v / scale * 255)) }; }
  /* Hand percussion plays all through a song or not at all. A stray cowbell or conga is a drum misheard, and a song
     that is mostly congas has its few bongo hits counted as congas. */
  const HANDS = ['cowbell', 'congah', 'congal', 'bongoh', 'bongol'];
  function tidy(bars) {
    // Toms come in runs. One on its own, and not a clear one, is a bass note or a guitar.
    for (const { soft: b } of bars) { const at = []; for (const r of ['tomh', 'toml']) b[r].forEach((v, s) => { if (v >= .5) at.push([r, s]); }); if (at.length === 1 && b[at[0][0]][at[0][1]] < .75) b[at[0][0]][at[0][1]] = .3; }
    if (!bars.length || !bars[0].soft.congah) return bars; const sum = r => { let s = 0; for (const b of bars) for (const v of b.soft[r]) s += v >= .5; return s; }, conga = sum('congah') + sum('congal'), bongo = sum('bongoh') + sum('bongol'), [few, many] = conga >= bongo ? ['bongo', 'conga'] : ['conga', 'bongo'];
    if (Math.min(conga, bongo) < Math.max(conga, bongo) * .35) for (const b of bars) for (const p of 'hl') { const a = b.soft[many + p], q = b.soft[few + p]; for (let s = 0; s < q.length; s++) { if (q[s] > a[s]) a[s] = q[s]; q[s] = Math.min(q[s], .05); } }
    // and it repeats itself: hits scattered over the bar are something else ringing in the same range
    const loose = r => { const n = bars[0].soft[r].length; let all = 0, held = 0; for (let s = 0; s < n * 2; s++) { let hit = 0, m = 0; for (let i = s >= n ? 1 : 0; i < bars.length; i += 2) { m++; hit += bars[i].soft[r][s % n] >= .5; } all += hit; if (hit >= m * .3) held += hit; } return held < all * .4; };
    for (const r of HANDS) if (sum(r) < Math.max(4, bars.length * .4) || loose(r)) for (const b of bars) for (let s = 0; s < b.soft[r].length; s++) b.soft[r][s] = Math.min(b.soft[r][s], .05); return bars;
  }
  /* What this song's own drums sound like: how high and how bright its kick, snare and toms are, measured on the clearest
     hits with the music around them taken away. From that come the closest kit and drums a Yamaha keyboard has. */
  const MIDDLE = Array.from({ length: NB }, (_, b) => (EDGES[b] + EDGES[b + 1] - 1) / 2 * SR / N), SPAN = { kick: [0, 9], tomh: [2, 16], toml: [2, 16], snare: [6, 48] };
  function tone(S, times, drum) {
    const [lo, hi] = SPAN[drum], from = drum === 'snare' ? 0 : 3, to = drum === 'snare' ? 4 : 8, all = [], mid = l => l.sort((a, b) => a - b)[l.length >> 1];
    for (const t of times) {
      if (t < 5 || t + 26 >= S.T) continue; const at = (a, b, k) => { let s = 0; for (let q = a; q < b; q++) s += S.V[(t + q) * NB + k]; return s / (b - a); }, e = [], back = []; let sum = 0, bed = 0, top = 0;
      for (let k = lo; k < hi; k++) { const b = at(-4, -1, k), v = Math.max(0, at(from, to, k) - b); e.push(v); back.push(b); sum += v; bed += b; if (v > e[top]) top = k - lo; } if (!sum) continue;
      let w = 0, p = 0, c = 0; for (let k = 0; k < e.length; k++) { const f = Math.log(MIDDLE[lo + k]); c += f * e[k] / sum; if (Math.abs(k - top) < 2) { w += e[k] * e[k]; p += f * e[k] * e[k]; } }
      const env = []; for (let q = 2; q < 24; q += 2) { let v = 0; for (let k = lo; k < hi; k++) v += Math.max(0, at(q, q + 2, k) - back[k - lo]); env.push(v); }
      all.push({ clean: sum / (bed + .1 * sum), pitch: Math.exp(p / w), bright: Math.exp(c), long: env.reduce((a, b) => a + b, 0) / (Math.max(...env) + 1e-9) });
    }
    if (all.length < 3) return null; all.sort((a, b) => b.clean - a.clean); const best = all.slice(0, Math.max(3, all.length >> 1)); return { pitch: mid(best.map(o => o.pitch)), bright: mid(best.map(o => o.bright)), long: mid(best.map(o => o.long)), n: all.length };
  }
  // The same measurements for the usual kits, averaged over open General MIDI sound sets: kick pitch, brightness and length, snare brightness.
  const LIKE = { 0: [60, 66, 3.6, 720], 16: [64, 72, 6.4, 1200], 24: [96, 94, 5.5, 1450], 25: [54, 57, 5.8, 2100], 32: [44, 63, 3.6, 850] };
  // How high each tom key plays, in the acoustic kits and in the two electronic ones.
  const TOMS = { 0: { 41: 72, 43: 90, 45: 104, 47: 121, 48: 138, 50: 155 }, 24: { 41: 130, 43: 158, 45: 188, 47: 216, 48: 265, 50: 340 }, 25: { 41: 90, 43: 110, 45: 134, 47: 167, 48: 202, 50: 259 } };
  // How much the bright end of the sound jumps at every step of a bar.
  const BRIGHT = MIDDLE.findIndex(f => f > 1500), BODY = [MIDDLE.findIndex(f => f > 125), MIDDLE.findIndex(f => f > 240)];
  function rise(S, t, lo, hi) { let v = 0; for (let k = lo; k < hi; k++) { let a = 0, b = 0; for (let q = 0; q < 4; q++) { a += S.V[Math.max(0, t - 5 + q) * NB + k] || 0; b += S.V[Math.min(S.T - 1, t + q) * NB + k] || 0; } v += (b - a) / 4; } return Math.max(0, v / (hi - lo)); }
  function bite(S, beats, sub, k, steps) {
    const at = Array.from({ length: steps }, (_, s) => { const b = k + Math.floor(s / sub); return Math.round(beats[b] + ((beats[b + 1] ?? beats[b]) - beats[b]) * (beats.three ? within(beats, b, s % sub, sub) : s % sub / sub)); }), top = (lo, hi) => Float32Array.from(at, t => Math.max(...[-2, -1, 0, 1, 2].map(o => rise(S, t + o, lo, hi))));
    return { bite: top(BRIGHT, NB), body: top(...BODY) };
  }
  function sounds(S, grid, bars, steps) {
    const C = net.drums.length, heard = {}, o = { kit: 0, notes: {} }, gap = (a, b) => Math.abs(Math.log(a / b));
    for (const d of ['kick', 'snare', 'tomh', 'toml']) { const c = net.drums.indexOf(d), times = []; for (const b of bars) for (let s = 0; s < steps; s++) if (b.soft[d][s] >= .6) { const m = Math.round(grid[b.at + s]); let t = m; for (let q = Math.max(0, m - 3); q <= m + 3 && q < S.T; q++) if (S.P[q * C + c] > S.P[Math.min(t, S.T - 1) * C + c]) t = q; times.push(t); } const v = tone(S, times.slice(0, 600), d); if (v) heard[d] = v; }
    const { kick, snare } = heard; if (kick && snare) { let best = 1e9; for (const k in LIKE) { const [p, b, l, w] = LIKE[k], d = .7 * gap(kick.pitch, p) + 1.6 * gap(kick.bright, b) + .4 * gap(kick.long, l) + .9 * gap(snare.bright, w) + (+k === 24 || +k === 25 ? .7 : +k ? .25 : 0); if (d < best) { best = d; o.kit = +k; } } }
    // African church kits carry a tight, high snare and high, short toms. Only a snare that is clearly deep gets the wide one.
    const live = o.kit !== 24 && o.kit !== 25; if (live ? !snare || snare.pitch >= CH.wood : snare && snare.pitch > 235 && snare.pitch < 420 && o.kit !== 25) o.notes.snare = 40;
    const keys = TOMS[o.kit] || TOMS[0], near = f => +Object.keys(keys).reduce((a, k) => gap(keys[k], f) < gap(keys[a], f) ? k : a), hi = heard.tomh, lo = heard.toml;
    if (hi && hi.pitch > 235 && !TOMS[o.kit * 1 || 1]) { o.notes.tomh = 63; o.notes.toml = lo && lo.pitch < 150 ? near(lo.pitch) : 64; }
    else { const list = Object.keys(keys).map(Number); if (hi) o.notes.tomh = Math.max(near(hi.pitch), 43); if (lo) o.notes.toml = Math.min(near(lo.pitch), 48); const a = o.notes.tomh || 48, b = o.notes.toml || 43; if (b >= a) { const i = list.indexOf(a); if (hi && lo && i > 0 || !lo) o.notes.toml = list[Math.max(0, i - 1)]; else o.notes.tomh = list[Math.min(list.length - 1, list.indexOf(b) + 1)]; } }
    if (live && !(o.notes.tomh > 50)) { o.notes.tomh = Math.max(48, o.notes.tomh || 48); o.notes.toml = Math.max(45, Math.min(47, o.notes.toml || 45)); }
    /* What the light taps of Main A sound like. A ring on one note is a pair of claves, a bright and dry click is a castanet,
       anything between is two sticks. Only the middle of the sound is looked at, to keep kicks and hats out of it. */
    { const lo = MIDDLE.findIndex(f => f > 1400), hi = MIDDLE.findIndex(f => f > 7000), mix = new Array(hi - lo).fill(0); let n = 0;
      for (const b of bars) for (let s = 0; s < steps; s++) { const t = Math.round(grid[b.at + s]); if (!(b.soft.rim[s] >= .5) || t < 4 || t + 3 >= S.T) continue; const e = mix.map((_, k) => { let on = 0, bed = 0; for (let q = 0; q < 3; q++) { on += S.V[(t + q) * NB + lo + k]; bed += S.V[(t - 4 + q) * NB + lo + k]; } return Math.max(0, on - bed); }), all = e.reduce((x, y) => x + y, 0); if (all) { n++; e.forEach((v, k) => { mix[k] += v / all; }); } }
      const top = mix.indexOf(Math.max(...mix)), ring = mix.slice(Math.max(0, top - 1), top + 2).reduce((x, y) => x + y, 0) / (n || 1), bright = Math.exp(mix.reduce((x, v, k) => x + v * Math.log(MIDDLE[lo + k]), 0) / (n || 1)); o.tap = [Math.round(ring * 100), Math.round(bright), n];
      o.notes.rim = n < 8 ? 32 : ring >= .5 ? 75 : bright >= 3200 ? 30 : 32; }
    o.heard = Object.fromEntries(Object.entries(heard).map(([k, v]) => [k, [Math.round(v.pitch), Math.round(v.bright), Math.round(v.long * 10) / 10, v.n]])); return o;
  }
  /* Two snares in a row are real when the bars around agree on both. If not, it is one hit that rang on or fell between two
     steps, and one goes: the one the bars around rarely play or, when they can't tell, the one fainter in the copied bar. */
  function single(avg, usual, own, steps) {
    const n = steps * 2, get = (o, k) => o[k / steps | 0][k % steps], put = k => { avg[k / steps | 0].snare[k % steps] = .39; };
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n; if (avg[i / steps | 0].snare[i % steps] < .5 || avg[j / steps | 0].snare[j % steps] < .5) continue;
      const a = get(usual, i), b = get(usual, j), clear = Math.min(a, b) < Math.max(a, b) * CH.twice; if (!clear && Math.max(a, b) >= CH.both) continue;
      put((clear ? a < b : get(own, i) < get(own, j)) ? i : j);
    }
  }
  /* A rim, a conga or a snare deep in a busy band never sounds certain on any one hit. But when it lands in the same places
     bar after bar and nowhere else, it is there. This looks for that over all the bars that share a beat. */
  const QUIET = ['rim', 'snare', 'clap', 'shaker', 'cowbell', 'congah', 'congal', 'bongoh', 'bongol'], CH = Object.assign({ rolls: 1, dense: .31, vouch: .8, echo: .2, plainest: .95, quietpair: .5, fewpair: 3, pairshare: .6, manyfeel: 7, pairmid: .035, pairgap: .055, midfeel: .6, edgefeel: .688, hearfeel: .5, fewfeel: 4, agreefeel: .7, surefeel: .8, slotfeel: .4, nod: 6, turnfeel: 8, spanfeel: 8, meanfeel: 2.5, partfeel: .08, second: .6, air: .42, metal: .65, look: .6, sight: .8, trace: .25, firm: .4, half: .5, nearly: .8, root: .5, hint: .4, husk: .25, husked: 1, entry: .4, loose: .025, kin: .3, real: .3, snares: .8, skins: .6, feet: 0, sn: 1.5, twice: .65, both: .6, sub: .6, answer: .7, wood: 290, k: 0, s: 0, level: .25, bare: .2, finest: .15, chimes: 1, slaps: 2, stray: 1.25, solid: .6, n: 6, ears: 1, lift: .1, times: 2.2, sure: 1.8, apart: 2.5, same: .6, hand: .16, skins: 1.3, deep: 1.9, leak: .5, ties: .5, sway: .8, plainly: .125, match: .7, enter: .35, spell: 8, habit: 2.2, heard: 0, most: .3, other: 2, keeps: .5, gap: .7, tapped: .3, palm: .7, snare: 1.6, shade: .8, skin: .92, share: .3, faint: .25, split: .25, place: 1, hiss: .15, agree: .9, tap: .7, taps: 1.3, lone: .6, least: .3, hold: .55, signature: .65, lean: .1, plain: 1, bell: .85, wide: 2, odd: .2, firm: .55, back: 0, part: .31, flam: .55, dull: .3, steady: .85, alone: .62, shell: .35, sound: .8, twin: .5, pair: .6 }), FULL = { hat: .5, open: .7, ride: .5, shaker: .7 };
  /* Kicks, snares and toms throw a faint shadow on the rows of quieter drums, and it repeats just as neatly as a real part.
     A quiet drum that is really there is also heard between them, so that is where its place in the band is measured. */
  const PLACE = { rim: .06, shaker: .12, cowbell: .15, congah: .115, congal: .115, bongoh: .115, bongol: .115 }, SKINS = ['congah', 'congal', 'bongoh', 'bongol'];
  function room(bars) {
    const out = {}; for (const set of [['rim'], ['shaker'], ['cowbell'], SKINS]) { let t = 0, c = 0; for (const { soft, raw } of bars) if (raw) for (let s = 0; s < soft.kick.length; s++) if (soft.kick[s] < .15 && soft.snare[s] < .15 && soft.tomh[s] < .15 && soft.toml[s] < .15) { let m = 0; for (const r of set) m = Math.max(m, raw[r][s]); t += m; c++; } for (const r of set) out[r] = c ? t / c : 0; } return out;
  }
  const like = (a, b) => { const m = l => l.reduce((x, y) => x + y, 0) / l.length, p = m(a), q = m(b); let x = 0, y = 1e-9, z = 1e-9; for (let i = 0; i < a.length; i++) { x += (a[i] - p) * (b[i] - q); y += (a[i] - p) ** 2; z += (b[i] - q) ** 2; } return x / Math.sqrt(y * z); };
  function chorus(mine, avg, near, all) {
    let odd = mine;
    if (odd[0].length + odd[1].length < CH.n * 2 || odd[0] === odd[1]) return; const n = avg[0].kick.length, half = (l, h) => l.filter((_, i) => l.length < 4 || (i < l.length / 2) === h), prof = (r, pick) => { const o = new Float32Array(n * 2); odd.forEach((l, p) => { const q = pick(l); for (const b of q) for (let s = 0; s < n; s++) o[p * n + s] += b[r][s] / q.length; }); return o; };
    const found = [], foot = Float32Array.from({ length: n * 2 }, (_, i) => avg[i / n | 0].kick[i % n]), bright = Float32Array.from({ length: n * 2 }, (_, i) => { const a = avg[i / n | 0], s = i % n; return Math.max(a.hat[s], a.open[s], a.ride[s]); });
    for (const r of QUIET) {
      odd = r === 'snare' || r === 'clap' || !all[0].length || !all[1].length ? mine : all;
      const v = prof(r, l => l), sorted = Array.from(v).sort((a, b) => b - a), sum = (a, b) => { let t = 0; for (let i = a; i < b; i++) t += sorted[i]; return t / (b - a); }; let k = 0, top = 0; for (let i = 2; i < sorted.length - 4; i++) { const g = i * (sorted.length - i) * (sum(0, i) - sum(i, sorted.length)) ** 2; if (g > top) { top = g; k = i; } }
      if (k < 3 || k > n * 1.4) continue; const H = sum(0, k), L = sum(k, sorted.length); let w = 0; sorted.forEach((x, i) => { w += (x - (i < k ? H : L)) ** 2; }); w = Math.sqrt(w / sorted.length); const same = like(prof(r, l => half(l, true)), prof(r, l => half(l, false)));
      // Congas can sit far back in the mix. Those are only believed when they come back at the same places all through the part.
      if (near[r] < PLACE[r] * (/^conga/.test(r) ? CH.skins : CH.place)) { if (!/^conga/.test(r) || odd[0].length < 12 || H < .2 || H < L * CH.deep || (H - L) / w < 3.2 || same < CH.steady) continue; near.congah = near.congal = PLACE.congah * CH.skins; near.back = 1; }
      if (H - L < CH.lift || (H - L) / w < CH.apart || same < CH.same || H < L * (r === 'snare' && H > .3 ? CH.snare : same > (/^conga/.test(r) ? CH.palm : .8) ? CH.sure : CH.times) || r !== 'rim' && r !== 'snare' && H < (/^conga|shaker/.test(r) ? CH.hand : .3)) continue; found.push({ r, v, cut: Math.max((sorted[k - 1] + sorted[k]) / 2, near.back && /^conga/.test(r) ? Math.max(.2, sorted[0] * .65) : 0), sure: H / (L + .03) });
    }
    // One drum can throw a faint shadow on the rows of others. The clearest claim to a pattern keeps it.
    const kept = []; for (const f of found.sort((a, b) => b.sure - a.sure)) { if (kept.some(o => like(o.v, f.v) > (f.r === 'congah' ? CH.skin : CH.shade)) || f.r === 'shaker' && like(bright, f.v) > CH.shade || f.r !== 'snare' && f.r !== 'shaker' && f.v.every((v, i) => v <= f.cut || foot[i] >= .5)) continue; kept.push(f);
      // A hand on a skin leaves room between hits, so of neighbours that sound alike only the strongest is a hit.
      const hand = /^(conga|bongo|cowbell)/.test(f.r), m = f.v.length, other = f.r === 'congah' && (odd = all[0].length && all[1].length ? all : mine) && prof('congal', l => l), top = other && [Math.max(...f.v), Math.max(...other)];
      for (let i = 0; i < m; i++) if (f.v[i] > f.cut && !(hand && (f.v[(i + m - 1) % m] > f.v[i] || f.v[(i + 1) % m] >= f.v[i]))) { const a = avg[i / n | 0], row = other && other[i] / top[1] > f.v[i] / top[0] ? 'congal' : f.r; a[row][i % n] = Math.max(a[row][i % n], .64); } }
    for (const a of avg) for (let s = 0; s < n; s++) one(a, s);
  }
  // Whether there is a beat to hear at all: some steps clearly hit, the rest clearly not.
  const clear = (h, sub) => { let s = 0, m = 0; for (let i = 0; i < h.n; i++) { const v = Math.max(h.kick[i], h.back[i]); if (v > .3) { s += Math.abs(v - .5) * 2; m++; } } return m < h.n / sub * .3 ? 0 : s / m; };
  // One hand can't play these together, so the clearer one wins.
  const RIVALS = [['hat', 'open', 'ride'], ['tomh', 'toml'], ['congah', 'congal'], ['bongoh', 'bongol']];
  function one(soft, s) { for (const set of RIVALS) { if (!soft[set[0]]) continue; let top = set[0]; for (const r of set) if (soft[r][s] > soft[top][s]) top = r; for (const r of set) if (r !== top) soft[r][s] = Math.min(.49, soft[r][s]); } if (soft.rim[s] >= .5 && soft.snare[s] >= .5) soft[soft.rim[s] > soft.snare[s] ? 'snare' : 'rim'][s] = .49; }

  // ---------- style sections ----------
  // Kick and snare lead; the rim and the hand percussion lie behind them.
  // Every drum has one loudness, so no hit jumps out. Hits only differ when someone changes them by hand.
  const HANDSET = ['congah', 'congal', 'congam'], SLAP = 54, loud = (r, v) => !v ? 0 : v === 2 ? SLAP : LEVEL[r]; // on the conga's muted key a soft touch is a tap, a hard one a slap
  // In real bands the snare lies 2 to 5 dB above the kick to the ear, and BeatLy sits at the soft end of that.
  const LEVEL = { kick: 112, snare: 84, clap: 80, rim: 66, tomh: 90, toml: 92, hat: 62, open: 68, ride: 58, crash: 104, shaker: 62, cowbell: 72, congah: 44, congal: 46, congam: 28, bongoh: 74, bongol: 76, chime: 74, tamb: 68, glass: 72, timbh: 88, timbl: 90 };
  /* Until a style is finished, a hit from a triplet beat carries a quarter in its strength, so that it is known for one wherever
     it is copied to. Then its beats are taken off the grid. */
  const MARK = .25, marked = v => v % 1 === MARK, triple = g => ROWS.some(r => g[r].some(marked)), mark = g => { for (const r of ROWS) g[r] = g[r].map(v => v ? Math.floor(v) + MARK : 0); };
  function unmark(m, sub) {
    if (!m || !m.grid) return; const beats = m.grid.kick.length / sub, last = m.land ? m.grid.crash[m.grid.crash.length - 1] : 0;
    for (let b = 0; b < beats; b++) if (ROWS.some(r => m.grid[r].slice(b * sub, b * sub + sub).some(marked))) for (const r of ROWS) {
      const [p, q, x, y] = m.grid[r].slice(b * sub, b * sub + sub).map(Math.floor); if (p || q || x || y) lay(m, r, b, x && !y ? [p, q, x] : [p, q || (y && x) || 0, y], sub);
    }
    if (last) { if (m.odd && m.odd.crash) { delete m.odd.crash[beats - 1]; if (!Object.keys(m.odd.crash).length) delete m.odd.crash; if (!Object.keys(m.odd).length) delete m.odd; } m.grid.crash[m.grid.crash.length - 1] = Math.floor(last); }
    if (m.odd) for (const r in m.doubt || {}) { m.doubt[r] = m.doubt[r].filter(i => !(m.odd[r] && m.odd[r][Math.floor(i / sub)])); if (!m.doubt[r].length) delete m.doubt[r]; }
  }
  const apart = ({ sections, swaps }, sub) => { for (const m of new Set([...Object.values(sections), ...Object.values(swaps).flat()])) unmark(m, sub); };
  const blank = steps => { const g = {}; for (const r of ROWS) g[r] = new Array(steps).fill(0); return g; };
  function toGrid(softs, steps, toms) {
    const g = blank(steps * softs.length);
    softs.forEach((soft, b) => { for (const r of ROWS) if (soft[r]) for (let s = 0; s < steps; s++) if (soft[r][s] >= .5 && (toms || (r !== 'tomh' && r !== 'toml'))) g[r][b * steps + s] = LEVEL[r] + (soft.three ? MARK : 0); });
    return g;
  }
  /* One groove can hold several beats: the snare goes on while the foot changes from verse to chorus. Stretches of about eight
     bars are held against each other, and those that are played alike make one part. The bars come back in pairs, first and
     second bar of the pattern, with the pairs of every stretch the same way round. */
  function strands(list, bars, steps) {
    const W = { kick: 1, snare: CH.sn, clap: CH.sn * .7, rim: .4 }, rows = Object.keys(W), runs = []; for (const i of list) { const r = runs[runs.length - 1]; if (r && i - r[r.length - 1] <= 2) r.push(i); else runs.push([i]); }
    const pieces = []; for (const r of runs) { const c = Math.max(1, Math.round(r.length / 8)); for (let k = 0; k < c; k++) pieces.push(r.slice(Math.round(k * r.length / c), Math.round((k + 1) * r.length / c))); }
    const make = l => { const o = [0, 1].map(p => { let q = l.filter(([i, t]) => ((i + t) & 1) === p); if (!q.length) q = l; return rows.map(r => { const v = new Float32Array(steps); for (const [i] of q) for (let s = 0; s < steps; s++) v[s] += bars[i].soft[r][s] / q.length; return v; }); }); return { l, o }; };
    const gap = (a, b, turn) => { let d = 0, m = 1e-6; for (let p = 0; p < 2; p++) rows.forEach((r, k) => { const x = a.o[p][k], y = b.o[p ^ turn][k]; for (let s = 0; s < steps; s++) { d += W[r] * Math.abs(x[s] - y[s]); m += W[r] * Math.max(x[s], y[s]); } }); return d / m; };
    const near = (a, b) => { const u = gap(a, b, 0), v = gap(a, b, 1), t = v < u - .06 ? 1 : 0; return [Math.min(u, t ? v : u), t]; }, join = (a, b, t) => make(a.l.concat(b.l.map(([i, q]) => [i, q ^ t])));
    let g = pieces.filter(p => p.length > 3).map(p => make(p.map(i => [i, 0]))); if (!g.length) { const x = make(list.map(i => [i, 0])); x.all = x.l; return [x]; } const rest = pieces.filter(p => p.length < 4).map(p => make(p.map(i => [i, 0])));
    const closest = (x, l) => { let b = 0, v = [9, 0]; l.forEach((y, i) => { const w = near(y, x); if (w[0] < v[0]) { v = w; b = i; } }); return [b, v]; };
    while (g.length > 1) { let bd = 9, bi = 0, bj = 0, bt = 0; for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) { const [d, t] = near(g[i], g[j]); if (d < bd) { bd = d; bi = i; bj = j; bt = t; } } if (bd > CH.part) break; const b = g.splice(bj, 1)[0]; g[bi] = join(g[bi], b, bt); }
    // A handful of bars is a passing moment of the beat it resembles, unless it resembles none.
    g.sort((a, b) => b.l.length - a.l.length); for (let i = g.length - 1; i > 0; i--) if (g[i].l.length < 12) { const [b, [d, t]] = closest(g[i], g.slice(0, i)); if (d < .5) { const x = g.splice(i, 1)[0]; g[b] = join(g[b], x, t); } }
    for (const x of rest) { const [b, [, t]] = closest(x, g); g[b] = join(g[b], x, t); }
    // Hands go on while the foot changes, so those are heard over all the bars together.
    g.sort((a, b) => b.l.length - a.l.length); const all = g.flatMap((x, i) => { const t = i ? near(g[0], x)[1] : 0; return x.l.map(([k, q]) => [k, q ^ t]); }); g.forEach((x, i) => { const t = i ? near(g[0], x)[1] : 0; x.all = all.map(([k, q]) => [k, q ^ t]); });
    return g;
  }
  // How reliably the bars of a part hold what is written down for it.
  const firmness = (avg, usual) => { let v = 0, c = 0; avg.forEach((a, q) => { for (const r of CORE) for (let s = 0; s < a[r].length; s++) if (a[r][s] >= .5) { v += Math.min(1, usual[q][r][s] / .8); c++; } }); return c ? v / c : 0; };
  /* Four buttons, four beats: first the one the song spends most time on, then whichever is both common and different from
     those already chosen, the kick counting most. A beat heard in only a few bars is a passing moment, not a main part. */
  function pickMains(every, calm, count = 4) {
    const W = { kick: 1.6, snare: 1, clap: .7, rim: .7, congah: .3, congal: .3, cowbell: .3, hat: .25, open: .25, ride: .25 }, apart = (a, b) => { let d = 0, m = 1e-6; for (const r in W) for (let s = 0; s < a.grid[r].length; s++) { const x = !!a.grid[r][s], y = !!b.grid[r][s % b.grid[r].length]; d += W[r] * (x !== y); m += W[r] * (x || y); } return triple(a.grid) !== triple(b.grid) ? 1 : d / m; };
    const left = every.slice(1).filter(m => m.used >= Math.max(8, calm * .07) && m.sure > .6 && hitsIn(m.grid, ['kick', 'snare', 'clap', 'rim']) >= 4), out = every.slice(0, 1);
    while (out.length < count && left.length) { let b = 0, top = -1; left.forEach((m, i) => { const v = Math.sqrt(m.used) * m.sure * Math.min(.5, ...out.map(o => apart(o, m))); if (v > top) { top = v; b = i; } }); if (top <= 0) break; out.push(left.splice(b, 1)[0]); }
    return out;
  }
  // Steps where it could have gone either way, so the app can point at them.
  const doubts = (softs, from = 0) => { const out = {}; for (const r of ROWS) { const l = []; softs.forEach((b, k) => { if (b[r]) b[r].forEach((v, s) => { if (s >= from && v > DOUBT[0] && v < DOUBT[1]) l.push(k * b[r].length + s); }); }); if (l.length) out[r] = l; } return out; }, DOUBT = [.44, .56];
  const mean = list => { const o = {}; for (const r of ROWS) { o[r] = new Float32Array(list[0].kick.length); for (const b of list) if (b[r]) for (let s = 0; s < o[r].length; s++) o[r][s] += b[r][s] / list.length; } if (list[0].three) o.three = true; for (let s = 0; s < o.kick.length; s++) { let t = 0, top = 'hat'; for (const r of RIVALS[0]) { t += o[r][s]; if (o[r][s] > o[top][s]) top = r; } if (t >= .55) for (const r of RIVALS[0]) o[r][s] = r === top ? Math.max(.5, Math.min(1, t)) : 0; one(o, s); } return o; };
  const count = (b, rows) => { let c = 0; for (const r of rows || ROWS) if (b[r]) for (const v of b[r]) if (v >= .5) c++; return c; };
  const energy = g => { let e = 0; const w = { kick: 1.2, snare: 1.3, clap: 1.2, rim: .8, hat: .5, open: 1, ride: .7, crash: 1, tomh: 1, toml: 1, shaker: .3 }; for (const r of ROWS) for (const v of g[r]) e += (w[r] || .3) * v / 100; return e; };
  const CORE = ['kick', 'snare', 'clap', 'rim'], FEEL = { kick: 1, snare: 1.1, clap: .8, rim: .8, hat: .5, open: .5, ride: .5, tomh: .5, toml: .5 };

  function build(bars, steps, sub, meter) {
    const near = room(bars), raws = new Map(bars.map(b => [b.soft, b.raw])), n = bars.length, soft = bars.map(b => b.soft), basis = bars.map(b => b.first || b), core = soft.map(b => count(b, CORE)), all = basis.map(b => count(b.soft)), beat = core.map((c, i) => c >= 2 && all[i] >= 4), full = pct(all.filter((_, i) => beat[i]), .5) || 1;
    const feat = soft.map(b => { const v = []; for (const r in FEEL) for (const u of b[r]) v.push(FEEL[r] * u); v.push(0); /* the last place is for the feel: triplet bars never join a straight part */ return v; }), dist = (a, b) => { let d = 0; for (let k = 0; k < a.length; k++) d += (a[k] - b[k]) * (a[k] - b[k]); return Math.sqrt(d / (a.length - 1)); };
    // compare four-bar stretches, so a two-bar groove counts as one thing
    const wide = feat.map((_, i) => { const o = new Float32Array(feat[i].length); let c = 0; for (let j = Math.max(0, i - 1); j <= Math.min(n - 1, i + 2); j++) { c++; for (let k = 0; k < o.length; k++) o[k] += feat[j][k]; } for (let k = 0; k < o.length; k++) o[k] /= c; if (soft[i].three) o[o.length - 1] = 9; return o; });
    let groups = []; bars.forEach((_, i) => { if (beat[i]) groups.push({ m: [i], c: wide[i] }); });
    while (groups.length > 1) {
      let bd = 1e9, bi = 0, bj = 0; for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) { if (groups[i].d && groups[i].d[groups[j].id] != null) { } const d = dist(groups[i].c, groups[j].c); if (d < bd) { bd = d; bi = i; bj = j; } }
      if (bd > .11) break;
      const a = groups[bi], b = groups[bj], c = new Float32Array(a.c.length), A = a.m.length, B = b.m.length; for (let k = 0; k < c.length; k++) c[k] = (a.c[k] * A + b.c[k] * B) / (A + B);
      groups.splice(bj, 1); groups[bi] = { m: a.m.concat(b.m), c };
    }
    /* A long stretch can keep its kick while the band around it changes: a snare comes in, the hats move to the ride. Where
       the drums in use change for good, it becomes two parts. */
    const SNARES = new Set(['kick', 'snare', 'clap', 'rim', 'congah', 'congal', 'cowbell']), face = basis.map(b => { const o = new Float32Array(ROWS.length * steps); ROWS.forEach((r, k) => { const v = b.raw && b.raw[r] || b.soft[r], w = SNARES.has(r) ? 1 : .5; for (let s = 0; s < steps; s++) o[k * steps + s] = v[s] * w; }); return o; });
    for (let g = 0; g < groups.length && groups.length < 9; g++) {
      const m = groups[g].m.sort((a, b) => a - b), N = m.length, K = ROWS.length * steps; if (N < 24) continue; let top = CH.split, at = 0; const tot = new Float32Array(K), left = new Float32Array(K); for (const i of m) for (let k = 0; k < K; k++) tot[k] += face[i][k];
      for (let c = 1; c < N; c++) { let d = 0, w = 1e-6; const f = face[m[c - 1]]; for (let k = 0; k < K; k++) { left[k] += f[k]; const a = left[k] / c, b = (tot[k] - left[k]) / (N - c); d += Math.abs(a - b); w += Math.max(a, b); } if (c >= 10 && N - c >= 10 && d / w - .5 / Math.sqrt(Math.min(c, N - c)) > top) { top = d / w - .5 / Math.sqrt(Math.min(c, N - c)); at = c; } }
      if (!at) continue; const part = l => { const c = new Float32Array(wide[0].length); for (const i of l) for (let k = 0; k < c.length; k++) c[k] += wide[i][k] / l.length; return { m: l, c }; }; groups.splice(g, 1, part(m.slice(0, at)), part(m.slice(at))); g--;
    }
    const label = new Int16Array(n).fill(-1); groups.sort((a, b) => b.m.length - a.m.length); groups.forEach((g, i) => { for (const m of g.m) label[m] = i; });

    // What the bars around this one agree on; a fill or a break is a bar that leaves it.
    // Grooves are often two bars long, so odd bars are held against odd bars and even against even.
    const usual = i => { const near = step => { const l = []; for (let d = step; d <= 16 && l.length < 5; d += step) for (const j of [i - d, i + d]) if (j >= 0 && j < n && all[j] >= 3 && (label[j] < 0 || [label[i], label[i - 1], label[i - 2]].includes(label[j]))) l.push(feat[j]); return l; }; let l = near(2); if (l.length < 3) l = l.concat(near(1)); if (l.length < 2) return null; const o = new Float32Array(feat[0].length); for (let k = 0; k < o.length; k++) { const v = l.map(f => f[k]).sort((a, b) => a - b); o[k] = v[v.length >> 1]; } return o; };
    const rows = Object.keys(FEEL), kind = new Array(n).fill(''), score = new Float32Array(n), last = beat.lastIndexOf(true);
    for (let i = 1; i < n; i++) {
      const u = usual(i); if (!u) continue; const at = (r, s) => u[rows.indexOf(r) * steps + s] / FEEL[r]; let late = 0, extra = 0, usualHits = 0; for (let s = 0; s < steps; s++) { for (const r of rows) if (at(r, s) >= .5) usualHits++; }
      for (let s = 0; s < steps; s++) { const sn = Math.max(soft[i].snare[s], soft[i].clap[s]) >= .5 && Math.max(at('snare', s), at('clap', s)) < .5, tm = Math.max(soft[i].tomh[s], soft[i].toml[s]) >= .5 && Math.max(at('tomh', s), at('toml', s)) < .5, e = tm ? 1.2 : sn ? 1 : 0; extra += e; if (s >= steps / 2) late += e; }
      const turn = i + 1 < n && (soft[i + 1].crash[0] >= .5 || label[i + 1] !== label[i - 1]);
      if (i < last && beat[i - 1] && all[i] <= usualHits * .45 && count(soft[i], rows) <= usualHits * .4 && (beat[i + 1] || beat[i + 2])) { kind[i] = 'break'; score[i] = 1 - all[i] / usualHits + (turn ? .3 : 0) + (beat[i + 1] ? .3 : 0); }
      else if (all[i] >= 3 && late >= (turn ? 1.9 : 2.9)) { kind[i] = 'fill'; score[i] = late + extra * .4 + (turn ? 2 : 0); }
    }

    // The steady beat starts where two bars in a row match their neighbours.
    const inGroove = i => beat[i] && label[i] >= 0 && groups[label[i]].m.length >= Math.min(4, Math.max(2, n >> 3)) && !kind[i];
    let first = all.findIndex((c, i) => c >= 3 || c >= 2 && all[i + 1] >= 2), g0 = -1; for (let i = Math.max(0, first); i < n; i++) if (inGroove(i) && (inGroove(i + 1) || inGroove(i + 2))) { g0 = i; break; }
    // An opening is anything before that: a pick-up fill, hats alone, a lighter beat.
    // It ends where the drums change most, one, two, four or eight bars in.
    let lead = null; if (first >= 0) {
      const every = basis.map(({ soft: b }) => ROWS.flatMap(r => b[r] ? Array.from(b[r], v => v * ({ kick: 1, snare: 1.1, clap: .8, rim: .8, tomh: .6, toml: .6, crash: 0, shaker: .4, congah: .4, congal: .4, bongoh: .4, bongol: .4 }[r] ?? .5)) : [])), avg = (a, b) => { b = Math.min(b, n); const o = new Float32Array(every[0].length); for (let i = a; i < b; i++) for (let k = 0; k < o.length; k++) o[k] += every[i][k] / (b - a); return o; }, unlike = (a, b) => { let d = 0, m = 1e-6; for (let k = 0; k < a.length; k++) { d += Math.abs(a[k] - b[k]); m += Math.max(a[k], b[k]); } return d / m; }; let top = .1;
      for (const k of [1, 2, 4, 8]) { const m = first + k; if (m + Math.max(4, k) > n) break; const o = avg(first, m), d = unlike(o, avg(m, m + 4)), v = d - .7 * unlike(avg(m, m + 2), avg(m + 2, m + 4)); if (d < .5 || v <= top) continue; let back = 9; for (let j = m; j + k <= n; j++) back = Math.min(back, unlike(o, avg(j, j + k))); if (back < .28) continue; top = v + .03; lead = { from: first, bars: k }; }
      if (lead) g0 = first + lead.bars;
    }
    // Nothing that repeats is heard for a while after it: then that was the singers' opening, and the beat starts later.
    if (g0 >= 0 && !label.slice(g0, g0 + 8).some(l => l >= 0)) { let i = g0; while (i < n && !(inGroove(i) && (inGroove(i + 1) || inGroove(i + 2)))) i++; if (i < n) { g0 = i; lead = null; } }
    /* A song has two openings. Its own intro is voices and instruments, often in free time. The beat's intro is the drummer leading
       in. The beat itself starts when the kick comes in for good. Only the drummer's part belongs in a style. */
    const long = bars.map(b => b.t1 - b.t0), pace = pct(long.filter((_, i) => label[i] >= 0), .5) || pct(long, .5), free = i => { const l = long.slice(i, i + 4), m = pct(l, .5); return l.some(v => Math.abs(v / m - 1) > CH.loose) || long[i] > pace * 1.15; }; let start = lead ? lead.from : Math.max(0, g0);
    if (CH.entry && first >= 0 && g0 >= 0 && n > 24) {
      const far = Math.min(first + 32, n >> 2); while (g0 < far && (free(g0) || all[g0] < 2)) g0++; let base = first; while (base < g0 && free(base)) base++;
      const k = soft.map(b => count(b, ['kick'])), usual = pct(k.filter((_, i) => label[i] >= 0 && !kind[i]), .5), over = (a, b) => { let v = 0; for (let i = a; i < b; i++) v += Math.min(k[i], usual); return v / (b - a); }; let at = base;
      if (usual >= 1) { while (at < far && !(k[at] >= usual * .5 && over(at, at + 4) >= usual * CH.entry)) at++; if (at < far && at - base >= 2 && at > g0 && k.slice(base, at).filter(v => v).length <= (at - base) * .25 && over(base, at) < usual * .25) g0 = at; }
      // Back from the beat for as long as somebody keeps a pattern going.
      const kin = (a, b) => { let v = 0, w = 1e-6; for (const r of ROWS) if (soft[a][r] && soft[b] && r !== 'crash') for (let s = 0; s < steps; s++) { v += Math.min(soft[a][r][s], soft[b][r][s]); w += Math.max(soft[a][r][s], soft[b][r][s]); } return v / w; };
      const played = i => i >= first && !free(i) && all[i] >= 2 && [-2, -1, 1, 2].some(d => i + d >= 0 && i + d < n && kin(i, i + d) >= CH.kin); let last = g0; start = g0; for (let i = g0 - 1; i >= 0; i--) { if (played(i)) { if (start === g0) last = i + 1; start = i; } else if (i < start - 2 || free(i)) break; } if (g0 - last < 2) last = g0;
      if (lead && (lead.from < start || lead.from + lead.bars > g0)) lead = null; if (!lead && last - start >= 2) lead = { from: start, bars: last - start };
      // A roll or a pick-up right before the beat is an intro too, if nothing else is.
      if (!lead && g0 > 0 && !free(g0 - 1) && count(soft[g0 - 1], ['snare', 'tomh', 'toml', 'kick', 'clap']) >= 3) { start = g0 - 1; lead = { from: start, bars: 1 }; }
    }
    const intro = lead && { from: lead.from + Math.max(0, lead.bars - MOST), bars: Math.min(MOST, lead.bars) };
    /* Many songs open on one thin pattern, tapped on a rim or a shell for bars on end. Any single bar of it looks almost
       empty, but together they say clearly what is played. */
    let own = null; const metal = (list, least = CH.air) => {
      const a = bars.airy ? bars.airy(list) : 0; if (a < least) return false; const rest = on => { const o = []; for (let i = Math.max(0, g0); i < n; i++) for (let s = 0; s < steps && o.length < 300; s++) if (soft[i].kick[s] < .3 && on(soft[i], s)) o.push([i, s]); return bars.airy(o); };
      own = own || [rest((b, s) => b.hat[s] >= .6 && b.snare[s] < .2 && b.rim[s] < .2), rest((b, s) => b.snare[s] >= .8 && b.hat[s] < .3 && b.ride[s] < .3)]; const [hat, skin] = own; return hat > skin && skin ? a > (hat + skin) / 2 : a > .55;
    };
    const tap = lead && lead.bars >= 3 ? (() => {
      const l = Array.from({ length: lead.bars }, (_, i) => lead.from + i).slice(-8), half = l.length >> 1, over = (q, r) => { const v = new Float32Array(steps); for (const i of q) for (let s = 0; s < steps; s++) v[s] += soft[i][r][s] / q.length; return v; }, g = blank(steps); let c = 0;
      for (const r of ['kick', 'snare', 'clap', 'rim', 'hat', 'ride', 'shaker', 'cowbell']) { const v = over(l, r), top = Math.max(...v); if (top < .4 || like(over(l.slice(0, half), r), over(l.slice(half), r)) < .5) continue; v.forEach((x, s) => { if (x >= Math.max(.25, top * .5)) { g[r][s] = LEVEL[r]; c++; } }); }
      if (c < 3) return null;
      // Tapped on the rim, the drum itself hardly sounds: there is far less low body in it than in the song's own snare.
      const mid = a => a.sort((x, y) => x - y)[a.length >> 1] || 0, bodies = (q, on) => { const o = []; for (const i of q) for (let s = 0; s < steps; s++) if (on(i, s)) o.push(bars[i].body[s]); return o; }, full = bodies(bars.map((_, i) => i).filter(i => i >= g0 && label[i] >= 0), (i, s) => soft[i].snare[s] >= .75 && soft[i].kick[s] < .3);
      if (bars[0].body && full.length > 7 && mid(bodies(l, (i, s) => g.snare[s] && soft[i].snare[s] >= .3)) < mid(full) * CH.shell) for (let s = 0; s < steps; s++) if (g.snare[s]) { g.snare[s] = 0; g.rim[s] = 92; }
      // Hats on their own are easily taken for a rim or a light snare. Then the sound itself decides, held against this song's own hats and snare.
      const near = []; for (const i of l) for (let s = 0; s < steps; s++) if ((g.rim[s] || g.snare[s]) && !g.kick[s] && Math.max(soft[i].rim[s], soft[i].snare[s]) >= .2) near.push([i, s]);
      if (metal(near)) { for (let s = 0; s < steps; s++) if (g.rim[s] || g.snare[s]) { g.rim[s] = g.snare[s] = 0; g.hat[s] = LEVEL.hat; } g.airy = true; }
            const hats = g.airy; delete g.airy; if (soft[l[0]].three) mark(g); return { grid: g, bars: 1, from: lead.from + lead.bars - 4, used: lead.bars, origin: 'song', hats };
    })() : null;
    const before = bars[0].fine && soft.map(b => b.snare.slice()); if (bars.husk) bars.husk(); // where the parts lie is settled by now; what is played in them is not
    // What is copied into the parts comes from the finer ear, where there is one.
    if (before) bars.forEach((b, i) => {
      const f = b.fine.soft; for (let s = 0; s < steps; s++) { if (before[i][s] >= .5 && soft[i].snare[s] < .5 && soft[i].hat[s] >= .5) f.hat[s] = Math.max(f.hat[s], .5); if (f.rim[s] >= .5 && soft[i].snare[s] >= .5) f.rim[s] = .49; }
      const raw = { ...b.raw }; for (const r of CH.fine || FINE) if (raw[r]) raw[r] = b.fine.raw[r]; const o = { ...soft[i] }; for (const r of CH.fine || FINE) o[r] = f[r]; b.fine = o; raws.set(o, raw);
    });
    const exact = before ? bars.map(b => b.fine) : soft;
    // The close: a last hit that rings on its own, with the bar that leads into it.
    let close = null; const end = (() => { let e = n - 1; while (e >= 0 && !(soft[e].kick[0] >= .5 || soft[e].crash[0] >= .5 || all[e] >= 3)) e--; return e; })();
    if (end > 0 && all[end] <= Math.max(4, full * .35) && (soft[end].kick[0] >= .5 || soft[end].crash[0] >= .5) && (all[end - 1] >= 3 || all[end - 2] >= 3) && !soft[end].hat.slice(sub * 2).some(v => v >= .5)) close = all[end - 1] >= 3 ? { from: end - 1, bars: 2 } : { from: end - 2, bars: 3 }; // sometimes the band stops for a bar before the last hit
    // When the song plays one last thing before that hit, and it is short enough for a button, all of it is the ending.
    let outro = null; if (close) { const k = label[close.from - 1]; let i = close.from; while (i > 0 && (label[i - 1] === k || kind[i - 1])) i--; while (i < close.from && kind[i]) i++; /* the roll into it belongs to what came before */ if (i > Math.max(0, g0) && i < close.from && end - i < MOST) outro = { from: i, bars: end - i + 1 }; }

    const calmBar = i => !kind[i] && i !== (close ? end : -1) && !(intro && i < (g0 < 0 ? 0 : g0));
    let picks = groups.map(g => g.m.filter(calmBar).sort((a, b) => a - b)).filter(m => m.length >= 3); if (!picks.length) picks = groups.slice(0, 1).map(g => g.m.slice().sort((a, b) => a - b)); picks = picks.flatMap(m => strands(m, bars, steps)).filter((g, _, l) => g.l.length >= 3 || l.length === 1).sort((a, b) => b.l.length - a.l.length).slice(0, 8);
    const back = Math.max(near.congah, near.congal), second = hands(bars, kind, label, sub);
    const every = picks.map(g => {
      const at = g.l.slice().sort((a, b) => a[0] - b[0]), side = ([i, t]) => (i + t) & 1, which = [0, 1].map(p => at.filter(x => side(x) === p).map(x => x[0])); if (!which[1].length) which[1] = which[0]; if (!which[0].length) which[0] = which[1]; const m = at.map(x => x[0]);
      const heard = src => { const l = which.map(l => l.map(i => src[i])), a = [mean(l[0]), mean(l[1])]; chorus(l.map(l => l.map(b => raws.get(b))), a, near, [0, 1].map(p => g.all.filter(x => side(x) === p).map(x => raws.get(src[x[0]])))); return a; };
      const first = heard(soft), avg = before ? heard(exact) : first;
      /* Bands vary from bar to bar, and an average keeps only what never changes. So the part is copied from a real pair of
         bars: the pair with the most drums clearly played. The other bars only have a veto, on hits that none of them share. */
      const usual = avg.map(a => Object.fromEntries(ROWS.map(r => [r, a[r].slice()])));
      let from = which[0][0], bd = -1e9; const shared = (r, s, q, a = avg) => a[q][r][s] >= (PLACE[r] ? CH.faint : CH.share), own = (i, q) => { const mine = basis[i].soft; let v = 0; for (const r of ROWS) if (r !== 'crash') for (let s = 0; s < steps; s++) if (mine[r][s] >= .5) v += shared(r, s, q, first) ? (FULL[r] || 1) : -.7; else if (first[q][r][s] >= .6) v -= .5; return v; };
      for (let q = 0; q + 1 < at.length; q++) if (at[q + 1][0] === at[q][0] + 1 && at[q + 1][1] === at[q][1] && !side(at[q])) { const i = at[q][0], v = own(i, 0) + own(i + 1, 1); if (v > bd) { bd = v; from = i; } }
      if (bd > -1e9) for (let q = 0; q < 2; q++) { const b = exact[from + q], a = avg[q]; for (const r of ROWS) for (let s = 0; s < steps; s++) if (b[r][s] >= .5 && shared(r, s, q)) a[r][s] = Math.max(a[r][s], b[r][s]); else if (b[r][s] < .3 && a[r][s] < .56) a[r][s] = Math.min(a[r][s], .49); for (let s = 0; s < steps; s++) one(a, s); }
      /* In a part tapped on the rim, some of the taps are heard as a snare. When nearly all of those fall where the rim also plays,
         and the rim is heard more often, one stick plays them all. */
      if (like(usual[0].rim, usual[1].rim) > .7) {
        const share = r => Array.from({ length: steps }, (_, s) => m.reduce((v, i) => v + (exact[i][r][s] >= .5), 0) / m.length), R = share('rim'), N = share('snare'), sum = l => l.reduce((x, y) => x + y, 0), tapped = R.map((v, s) => v + N[s] >= .45 && v >= N[s]), snares = sum(N);
        if (CH.tell) CH.tell({ rims: sum(R), snares, inside: sum(N.filter((_, s) => tapped[s])) / snares, from, used: m.length });
        if (tapped.filter(Boolean).length > 2 && sum(R) > snares * CH.taps && sum(N.filter((_, s) => tapped[s])) > snares * .55) avg.forEach((a, q) => { for (let s = 0; s < steps; s++) { usual[q].snare[s] = Math.min(usual[q].snare[s], .3); a.snare[s] = Math.min(a.snare[s], .39); usual[q].rim[s] = R[s] + N[s]; a.rim[s] = tapped[s] ? Math.max(a.rim[s], .64) : Math.min(a.rim[s], .39); } });
      }
      // Players decorate, so the copied bar can hold a snare that belongs to that bar alone. What the other bars hold strongest stays.
      if (CH.agree) for (const r of ['snare', 'clap', 'rim']) {
        const p = usual.map(a => a[r]), same = like(p[0], p[1]) > .7, lvl = (q, s) => same && Math.abs(p[0][s] - p[1][s]) < .35 ? (p[0][s] + p[1][s]) / 2 : p[q][s], hit = []; for (let q = 0; q < 2; q++) for (let s = 0; s < steps; s++) if (avg[q][r][s] >= .5) hit.push(lvl(q, s)); if (hit.length < 4) continue; hit.sort((x, y) => x - y); const mid = hit[hit.length >> 1];
        for (let q = 0; q < 2; q++) for (let s = 0; s < steps; s++) { const v = lvl(q, s); if (avg[q][r][s] >= .5 && v < mid * CH.lone) avg[q][r][s] = .39; else if (avg[q][r][s] < .5 && v >= mid * (r === 'rim' && same ? CH.tap : CH.agree) && v > CH.least) avg[q][r][s] = .64; } for (const a of avg) for (let s = 0; s < steps; s++) one(a, s);
      }
      // A snare rattles. A hit without any of that brightness is a hand on a conga, or a voice.
      if (bars[0].bite) {
        const mid = l => l.sort((a, b) => a - b)[l.length >> 1], sharp = which.map(l => Array.from({ length: steps }, (_, s) => mid(l.map(i => bars[i].bite[s])))), hit = []; avg.forEach((a, q) => { for (let s = 0; s < steps; s++) if (a.snare[s] >= .5) hit.push([usual[q].snare[s], sharp[q][s]]); });
        if (hit.length > 2) { const sure = mid(hit.sort((a, b) => b[0] - a[0]).slice(0, Math.max(3, hit.length >> 1)).map(h => h[1])); avg.forEach((a, q) => { for (let s = 0; s < steps; s++) if (a.snare[s] >= .5 && usual[q].snare[s] < CH.sound && sharp[q][s] < sure * CH.dull) a.snare[s] = .39; }); }
      }
      // A shaker that only ever plays along with the hats, and is hardly heard elsewhere, is the hats' own hiss.
      if (near.shaker < CH.hiss) { let on = 0, all = 0; for (const b of avg) for (let s = 0; s < steps; s++) if (b.shaker[s] >= .5) { all++; if (Math.max(b.hat[s], b.open[s], b.ride[s]) >= .5) on++; } if (on >= all * .75) for (const b of avg) for (let s = 0; s < steps; s++) b.shaker[s] = Math.min(b.shaker[s], .39); }
      // the crash that opens a section belongs to the fill before it, not to a loop
      for (const a of avg) a.crash.fill(0); if (CH.plain) plain(avg, usual, steps, sub, m.length);
      /* What usually sounds right is not what this song plays. A snare stays only if it is heard in the very bars the part is
         copied from. Heard faintly there, it is kept and marked as unsure; not heard there, it goes. */
      if (CH.twice) single(avg, [0, 1].map(q => { const l = [...soft.keys()].filter(i => Math.abs(i - from) <= 13 && (i - from & 1) === q && label[i] === label[from] && !kind[i]); return l.length > 3 ? Float32Array.from({ length: steps }, (_, s) => l.reduce((t, i) => t + soft[i].snare[s], 0) / l.length) : usual[q].snare; }), [0, 1].map(q => soft[from + q].snare), steps);
      const unsure = doubts(avg); if (CH.real && bd > -1e9) for (let q = 0; q < 2; q++) for (let s = 0; s < steps; s++) for (const r of ['snare', 'clap']) if (avg[q][r][s] >= .5) {
        const b = soft[from + q], v = Math.max(b.snare[s], b.clap[s]); if (v < CH.real) avg[q][r][s] = 0; else if (v < .5 || Math.max(usual[q].snare[s], usual[q].clap[s]) < .4) { const l = unsure[r] = unsure[r] || [], k = q * steps + s; if (!l.includes(k)) l.push(k); }
      }
      const play = second && second(at.map(x => [x[0], side(x)])); return { near: label[from], hands: play, grid: toGrid(avg, steps), doubt: unsure, bars: 2, from, used: m.length, sure: firmness(avg, usual), origin: 'song' };
    }).filter(m => energy(m.grid) > 0), quietFirst = l => l.slice().sort((a, b) => energy(a.grid) - energy(b.grid)), calm = every.reduce((a, m) => a + m.used, 0), /* A song with two feels gives buttons to both: two each, or one to a feel that is only heard in a small part of it. */
    played = soft.filter((_, i) => label[i] >= 0), triplets = played.filter(b => b.three).length / (played.length || 1), slots = triplets < .2 ? 1 : triplets > .8 ? 3 : 2, feels = [true, false].map(f => every.filter(m => triple(m.grid) === f)),
      mains = quietFirst(feels[0].length && feels[1].length ? [...pickMains(feels[0], calm * triplets, slots), ...pickMains(feels[1], calm * (1 - triplets), 4 - slots)] : pickMains(every, calm));

    const turnsAt = i => i + 1 < n && label[i + 1] >= 0 && label[i] >= 0 && label[i + 1] !== label[i];
    const order = k => kind.map((q, i) => q === k ? i : -1).filter(i => i >= 0).sort((a, b) => score[b] - score[a]), key = g => ROWS.map(r => g[r].map(v => v ? 1 : 0).join('')).join(), fg = [];
    /* The drummer's own rolls. Each is taken as it was played, from the first drum that leaves the beat to the end of the bar.
       A roll is worth more when its hits are clearly heard, when it leads into a cymbal or a new part, and when the drummer
       comes back to it, because then it is this song's way of filling and no accident. */
    const skins = ['snare', 'clap', 'tomh', 'toml']; if (bars[0].roll) bars.forEach((b, i) => { for (let s = 0; s < steps; s++) if (Math.max(...skins.map(r => soft[i][r][s])) < CH.echo) for (const r of ['snare', 'tomh', 'toml']) if (b.roll[r][s] < CH.plainest) b.roll[r][s] = Math.min(.49, b.roll[r][s]); }); const struck = (i, s) => bars[i].roll ? Math.max(bars[i].roll.snare[s], bars[i].roll.tomh[s], bars[i].roll.toml[s]) : Math.max(...skins.map(r => soft[i][r][s])), found = [];
    // Heard as a fill from the start, or full of strikes to the end of the bar now that it is heard as a whole.
    const plainly = i => { if (kind[i] === 'fill') return true; if (!bars[i].roll) return false; let c = 0, t = 0, u = 0; for (let s = steps >> 1; s < steps; s++) { c += struck(i, s) >= .5; u += Math.max(...skins.map(r => soft[i][r][s])) >= .5; t += Math.max(bars[i].roll.tomh[s], bars[i].roll.toml[s]) >= .5; } if (u < c * CH.vouch) return false; return c >= steps * CH.dense || c >= steps * .19 && t >= 2; };
    // The bar of a roll, from where it starts, as the roll listener has it.
    const rolling = (i, start) => { const b = bars[i].roll; if (!b) return exact[i]; const o = { ...exact[i] }; for (const r of ['snare', 'clap', 'rim', 'tomh', 'toml', 'kick']) { o[r] = o[r].slice(); for (let s = start; s < steps; s++) o[r][s] = b[r] ? b[r][s] : 0; } return o; };
    for (let i = Math.max(1, g0); i < n; i++) {
      if (kind[i] === 'break' || close && i >= end - 1) continue; const u = usual(i); if (!u) continue; const known = s => Math.max(...['snare', 'clap', 'tomh', 'toml'].map(r => u[rows.indexOf(r) * steps + s] / FEEL[r])) >= .5;
      const hit = [...Array(steps).keys()].filter(s => struck(i, s) >= .5), odd = hit.filter(s => !known(s)); if (odd.length < 2) continue; let start = odd[odd.length - 1]; for (let q = odd.length - 2; q >= 0 && start - odd[q] <= sub; q--) start = odd[q]; start -= start % sub;
      const own = hit.filter(s => s >= start), len = steps - start; if (own.length < 3 || own.length < len * .3 || steps - own[own.length - 1] > sub) continue;
      const clear = own.reduce((a, s) => a + struck(i, s), 0) / own.length, lands = i + 1 < n && soft[i + 1].crash[0] >= .5, turn = i + 1 < n && label[i + 1] !== label[i - 1], grid = toGrid([rolling(i, start)], steps, true);
      found.push({ grid, start, hits: own.length, near: label[i - 1], doubt: doubts([soft[i]], start), bars: 1, from: i, used: 1, origin: 'song', way: Float32Array.from({ length: steps * 2 }, (_, k) => k < steps ? k >= start ? Math.max(soft[i].snare[k], soft[i].clap[k]) : 0 : k - steps >= start ? Math.max(soft[i].tomh[k - steps], soft[i].toml[k - steps]) : 0), worth: clear * 2 + own.length / len + (lands ? .6 : 0) + (turn ? .3 : 0) - (plainly(i) ? 0 : 1), roll: plainly(i) });
    }
    // A groove with a hit or two more is no roll. It only stands in when the song has fewer than two real ones.
    if (CH.rolls && bars[0].roll) { const real = found.filter(f => f.roll).length; if (real > 1) found.splice(0, 99999, ...found.filter(f => f.roll)); }
    for (const f of found) f.worth += .25 * Math.min(4, found.filter(o => o !== f && like(o.way, f.way) > .7).length); found.sort((a, b) => b.worth - a.worth); for (const f of found) if (fg.filter(o => triple(o.grid) === triple(f.grid)).length < (kind[f.from] === 'fill' ? 12 : 4) && !fg.some(o => key(o.grid) === key(f.grid) || like(o.way, f.way) > .85)) fg.push(f);
    const br = order('break')[0], cut = p => p && { doubt: doubts(soft.slice(p.from, p.from + p.bars)), grid: toGrid(exact.slice(p.from, p.from + p.bars), steps, true), bars: p.bars, from: p.from, used: p.bars, origin: 'song' };
    // Everything else the song offers for each kind of part, best first, for swapping with one click.
    const piece = (from, bars) => from >= 0 && from + bars <= n ? cut({ from, bars }) : null, opening = Math.max(0, first), swaps = {
      main: every, fill: fg.concat(kind.map((k, i) => !k && turnsAt(i) ? piece(i, 1) : null).filter(Boolean).slice(0, 4)), brk: order('break').slice(0, 8).map(i => piece(i, 1)).filter(Boolean),
      intro: [intro && cut(intro), ...[1, 2, 4, MOST].map(b => piece(opening, b))].filter(Boolean), ending: [outro && cut(outro), close && cut(close), piece(end - 1, 2), piece(end, 1), piece(end - 3, 4), piece(end - MOST + 1, MOST)].filter(Boolean) };
    // A kick is kept where the song hits as deep as its other kicks do there, over the part's own stretch of the song.
    if (bars.deep) for (const m of every) {
      const K = m.grid.kick, N = K.length, near = [...soft.keys()].filter(i => label[i] === label[m.from] && !kind[i] && Math.abs(i - m.from) < 48).sort((a, b) => Math.abs(a - m.from - 4) - Math.abs(b - m.from - 4)).slice(0, 24); if (near.length < 6) continue;
      const v = K.map((_, q) => bars.deep(near.filter(i => (i - m.from & 1) * steps % N === (q / steps | 0) * steps).map(i => [i, q % steps]))), most = K.map((on, q) => on ? v[q] : 0).sort((a, b) => b - a).slice(0, 3), top = most.reduce((a, b) => a + b, 0) / most.filter(Boolean).length; if (!top) continue;
      // Between the beats is where bass players lead in. A softer kick there counts when it stands out from the steps without one.
      const often = q => { const l = near.filter(i => (i - m.from & 1) * steps % N === (q / steps | 0) * steps); return l.length > 5 ? l.reduce((c, i) => c + (soft[i].kick[q % steps] >= .5), 0) / l.length : 0; };
      const still = Math.max(0, ...v.filter((_, q) => !K[q]).map(x => x / top)), least = Math.min(CH.root, Math.max(CH.hint, still * 1.3)); for (let q = 0; q < N; q++) if (K[q] && v[q] < top * (q % sub ? least : CH.root * .6) && !(often(q) >= CH.nearly && (v[q] >= top * .15 || bars[m.from].soft.three))) K[q] = 0; // what nearly every round has is no accident, and in triplets the kick before still rings under the next
      for (let q = 0; q < N; q++) if (!K[q] && v[q] >= top * Math.max(CH.hint, 1.3 * Math.max(0, ...v.filter((_, z) => !K[z] && z !== q)) / top) && often(q) >= CH.half) K[q] = LEVEL.kick - (v[q] < top * .6 ? 16 : 0); // heard in most rounds and deep enough: a soft kick, not a bass note
    }
    /* Some drummers answer every second round, so the pattern is four bars long. It shows as a hit that one pair of bars nearly
       always has and the other pair nearly never. */
    for (const m of every) {
      const N = m.grid.kick.length; if (N !== steps * 2) continue; const near = [...soft.keys()].filter(i => label[i] === label[m.from] && !kind[i] && Math.abs(i - m.from) < 40), by = [0, 1, 2, 3].map(p => near.filter(i => ((i - m.from) % 4 + 4) % 4 === p)), odd = [];
      for (const r of ['kick', 'snare', 'clap', 'rim', 'tomh', 'toml']) for (let q = 0; q < N; q++) {
        const b = q / steps | 0, [x, y] = [by[b], by[b + 2]]; if (Math.min(x.length, y.length) < 4) continue; const rate = l => l.reduce((a, i) => a + (soft[i][r][q % steps] >= .5), 0) / l.length, u = rate(x), v = rate(y); if (Math.abs(u - v) < CH.answer) continue;
        if (r === 'kick' && bars.deep) { const f = l => bars.deep(l.map(i => [i, q % steps])), lo = f(u > v ? y : x), hi = f(u > v ? x : y); if (lo > hi * .5) continue; }
        odd.push([r, q, u > v]);
      }
      if (!odd.length) continue; const g = blank(N * 2); for (const r of ROWS) for (let s = 0; s < N * 2; s++) g[r][s] = m.grid[r][s % N]; for (const [r, q, first] of odd) { g[r][q] = first ? LEVEL[r] : 0; g[r][q + N] = first ? 0 : LEVEL[r]; } m.grid = g; m.bars = 4;
    }
    // The same question for the rim of a main part.
    for (const m of every) {
      const N = m.grid.kick.length; if (hitsIn(m.grid, ['rim']) < m.bars * 2) continue; const l = []; for (let i = 0; i < n && l.length < 300; i++) if (label[i] === label[m.from] && !kind[i]) for (let s = 0; s < steps; s++) if (soft[i].rim[s] >= .4 && soft[i].hat[s] < .4 && soft[i].kick[s] < .3) l.push([i, s]);
      if (metal(l, CH.metal)) for (let s = 0; s < N; s++) if (m.grid.rim[s]) { m.grid.rim[s] = 0; if (!m.grid.open[s] && !m.grid.ride[s]) m.grid.hat[s] = LEVEL.hat; }
    }
    // One conga player for the whole song: once they are heard anywhere, they play under every main part.
    const share = ok => every.reduce((a, m) => a + (m.hands && ok(m) ? m.used : 0), 0) / calm, some = share(m => present(m.hands, back) > CH.heard) > CH.most || share(m => CONGAS.some(r => m.grid[r].some(Boolean))) > CH.most, lay = (g, h, bar, from = 0, to = g.kick.length) => { for (const r of HANDSET) for (let s = from; s < to; s++) g[r][s] = loud(r, h && h[r][(bar * steps + s) % (steps * 2)]); };
    // One player, one pattern: the one heard best and over the most bars goes through the whole song.
    const player = some && every.filter(m => m.hands).sort((a, b) => b.hands.lift * Math.sqrt(b.hands.bars) * b.hands.same - a.hands.lift * Math.sqrt(a.hands.bars) * a.hands.same)[0];
    for (const m of every) { m.hands = player ? player.hands : null; lay(m.grid, m.hands, 0); }
    const opens = soft.filter((_, i) => label[i] >= 0).slice(0, 16).filter(b => b.three).length, three = feels[0].length && feels[1].length ? opens >= 8 : null;
    const made = finish({ three, slots: three ? slots : 4 - slots, tap, mains, own: roll(soft), fg, first, intro: cut(intro), outro: cut(outro), ending: cut(close), brk: br == null || !all[br] ? null : cut({ from: br, bars: 1 }) }, bars, steps, sub, meter); swaps.fill = made.rolls; delete made.rolls;
    under(made.sections, swaps, player && player.hands, steps);
    return { swaps, parts: { playing: some ? second.playing : null, kind, label: Array.from(label), g0, start, first, intro, close, br: br == null ? -1 : br }, ...made };
  }

  /* The conga player is a second person. What they play stays in tempo, but it is not the drummer's pattern: it has its own
     hits, carries on through the drummer's changes and fills, and lies softly under the kit. So the congas are worked out on
     their own, from every bar where the hands go on the same way, whatever the kit does there. */
  // How much each drum of the kit sounds like a conga when no conga is played: its own share, and that share squared.
  const LEAK = { snare: [.26, -.21], open: [.02, .12], ride: [-.04, .03], tomh: [.42, -.43], toml: [-.06, -.06], shaker: [.16, -.07], cowbell: [.94, -.78] };
  /* What conga players play: the tumbao in its usual forms, quick and slow, on one drum and on two. O and L are open notes on
     the high and the low drum, s is a slap, and - is the soft touch of heel and fingers that keeps the time in between. */
  const TUMBAO = ['--s---OO--s---OO', '--s---OO--sLL-OO', '--s---O---s---O-', '-.-.s.-.-.-.O.O.', '-.-.s.-.-.-.O.O.-.-.s.L.L.-.O.O.', '-.-.s.-.-.-.s.O.', '-.s.-.O.-.s.-.O.', '-.s.-.OO-.s.-.OO', '-.s.OO-.-.s.OO-.'], TOUCH = { O: 1, L: 1, s: .6, '-': .2, '.': 0 };
  // The one that fits best with what is heard, started on whichever beat it fits.
  function groove(p, steps, sub) {
    if (steps !== 16 || sub !== 4) return null; const N = p.length; let top = null;
    for (const t of TUMBAO) for (let q = 0; q < Math.min(16, t.length); q += 4) { const m = Array.from({ length: N }, (_, i) => t[(i + q) % t.length]), v = like(p, m.map(c => TOUCH[c])) - (q ? .06 : 0) - (t.length > 16 ? .04 : 0); if (!top || v > top.fit) top = { fit: v, m }; }
    return top;
  }
  // How likely it is that there are congas at all, from how far their hits stand out, how steadily, and how much is heard between the drums.
  const present = (h, back) => 9.3 + 3.6 * Math.log(h.lift + .01) - .9 * h.same + 2 * Math.log(back + .01) + 2 * Math.min(1, h.bars / 48);
  /* Slaps answer the open notes: where the player's way of playing has them, and otherwise on the backbeats. Each bar gets
     its two where there is room, never on top of an open note. */
  function slaps(out, shown, style, steps, sub) {
    const N = steps * 2, taken = new Set(shown), beats = steps / sub; for (let b = 0; b < 2; b++) {
      const back = beats === 3 ? [1, 2] : beats === 2 ? [1] : [1, 3], want = (style ? [...Array(steps).keys()].filter(s => style.m[b * steps + s] === 's') : []).concat(back.map(q => q * sub), sub > 2 ? back.map(q => q * sub - (sub >> 1)) : []); let c = 0;
      for (const s of want) { const i = b * steps + s; if (c >= CH.slaps || taken.has(i) || out.congam[i] === 2 || out.congam[(i + N - 1) % N] === 2 || out.congam[(i + 1) % N] === 2) continue; out.congam[i] = 2; c++; }
    }
  }
  function hands(bars, kind, label, sub) {
    const steps = bars[0].soft.kick.length, n = bars.length, N = steps * 2, rows = Object.keys(LEAK); if (!bars[0].raw) return null;
    const tot = r => { let t = 0; for (const b of bars) for (const v of b.raw[r]) t += v; return t; }; if (tot('bongoh') + tot('bongol') > (tot('congah') + tot('congal')) * CH.other) return null;
    const both = bars.map(({ raw, soft }) => Float32Array.from(raw.congah, (h, s) => { let v = Math.max(h, raw.congal[s]); for (const r of rows) { const x = (raw[r] || soft[r])[s]; v -= CH.leak * x * (LEAK[r][0] + LEAK[r][1] * x); } return v; }));
    /* When they are there. The bars where one pattern of the hands shows best say what it looks like, and every stretch of the
       song is then held against it: before the conga player comes in, and while they rest, nothing matches. */
    const quiet = [...both.keys()].filter(i => !kind[i]), shape = l => { const o = new Float32Array(steps); for (const i of l) for (let s = 0; s < steps; s++) o[s] += both[i][s] / l.length; const m = o.reduce((a, b) => a + b, 0) / steps; let d = 1e-6; for (let s = 0; s < steps; s++) d += (o[s] - m) ** 2; d = Math.sqrt(d); return o.map(v => (v - m) / d); };
    const smooth = v => v.map((_, i) => { let t = 0, c = 0; for (let j = Math.max(0, i - 4); j < Math.min(n, i + 4); j++) { t += v[j]; c++; } return t / c; }), high = v => v.slice().sort((a, b) => a - b)[Math.floor((n - 1) * .85)] || 1e-6;
    let look = shape(quiet.length ? quiet : [...both.keys()]), match = []; for (let k = 0; k < 5; k++) { match = smooth(both.map(b => b.reduce((a, v, s) => a + v * look[s], 0))); if (k === 4) break; const half = match.slice().sort((a, b) => a - b)[n >> 1], l = quiet.filter(i => match[i] > half); if (l.length > 3) look = shape(l); }
    const much = smooth(both.map(b => b.reduce((a, v) => a + v, 0) / steps)), hm = high(match), hl = high(much), playing = match.map((v, i) => n < 12 || v / hm * CH.match + much[i] / hl * (1 - CH.match) > CH.enter);
    // Nobody comes in for a bar or two, or rests that briefly.
    for (const on of [false, true]) for (let i = 0; i < n;) { let j = i; while (j < n && playing[j] === playing[i]) j++; if (playing[i] === on && j - i < CH.spell && i > 0 && j < n) playing.fill(!on, i, j); i = j; }
    const calm = i => !kind[i] && label[i] >= 0 && playing[i], units = []; for (let i = 0; i < n; i++) if (calm(i)) { const u = units[units.length - 1]; if (u && i - u[u.length - 1] <= 2 && i - u[0] < 16) u.push(i); else units.push([i]); }
    // bars as [number, which bar of the two]
    const fold = l => { const o = new Float32Array(N), c = [0, 0]; for (const [, q] of l) c[q]++; for (const [i, q] of l) for (let s = 0; s < steps; s++) o[q * steps + s] += both[i][s] / c[q]; if (!c[0] || !c[1]) { const a = c[0] ? 0 : steps; for (let s = 0; s < steps; s++) o[(steps - a) + s] = o[a + s]; } return o; }, turn = l => l.map(([i, q]) => [i, q ^ 1]);
    const split = v => { const o = Array.from(v).sort((a, b) => b - a), sum = (a, b) => { let t = 0; for (let i = a; i < b; i++) t += o[i]; return t / (b - a); }; let k = 0, top = 0; for (let i = 2; i < o.length - 2; i++) { const g = i * (o.length - i) * (sum(0, i) - sum(i, o.length)) ** 2; if (g > top) { top = g; k = i; } } return k ? { cut: (o[k - 1] + o[k]) / 2, H: sum(0, k), L: sum(k, o.length), k } : null; };
    // One player, one way of playing: the form is settled once, over all the bars they play in.
    let form; const settle = p => form === undefined ? form = groove(p, steps, sub) : form;
    const second = list => {
      let l = list.filter(([i]) => calm(i)); if (l.length < 3) return null; const had = new Set(l.map(x => x[0]));
      for (const u of units) { const m = u.filter(i => !had.has(i)).map(i => [i, i & 1]); if (m.length < 6) continue; const p = fold(l), a = like(p, fold(m)), b = like(p, fold(turn(m))); if (Math.max(a, b) > CH.ties) l = l.concat(b > a ? turn(m) : m); }
      const p = fold(l), half = l.slice().sort((a, b) => a[0] - b[0]), c = half.length >> 1, same = like(fold(half.slice(0, c)), fold(half.slice(c))); if (l.length > 7 && same < CH.keeps) return null;
      // One bar that comes round again, unless the second one really answers it.
      if (like(p.slice(0, steps), p.slice(steps)) > CH.sway) for (let s = 0; s < steps; s++) p[s] = p[s + steps] = (p[s] + p[s + steps]) / 2;
      const g = split(p); if (!g || g.H - g.L < .05) return null; const open = [], rest = []; for (let s = 0; s < N; s++) (p[s] > g.cut ? open : rest).push(s);
      const sure = g.H - g.L >= CH.plainly, out = { congah: new Array(N).fill(0), congal: new Array(N).fill(0), congam: new Array(N).fill(0), same, lift: g.H - g.L, bars: l.length };
      const style = sure ? null : settle(p), soft = split(rest.map(s => p[s])); let shown = open;
      if (soft) for (const s of rest) if (p[s] > soft.cut && p[s] > g.L) out.congam[s] = 1;
      /* Deep under a band, the congas are heard only as a leaning towards some steps. Then the usual way of playing that leans
         the same way fills in the rest: it says how many open notes there are, and what is heard says where. */
      if (style) {
        const z = v => { const m = v.reduce((a, b) => a + b, 0) / N, d = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / N) || 1; return Array.from(v, x => (x - m) / d); }, a = z(p), b = z(style.m.map(c => TOUCH[c])), both = a.map((x, s) => x + CH.habit * b[s]);
        shown = Array.from({ length: N }, (_, s) => s).sort((x, y) => both[y] - both[x]).slice(0, style.m.filter(c => c === 'O' || c === 'L').length); const on = new Set(shown); for (let s = 0; s < N; s++) out.congam[s] = on.has(s) || style.m[s] === '.' ? 0 : 1;
      }
      // Two drums only where they clearly sound like two. Under a full band one drum is the safer guess.
      const tone = new Float32Array(N); { const c = [0, 0]; for (const [, q] of l) c[q]++; const h = new Float32Array(N), w = new Float32Array(N); for (const [i, q] of l) for (let s = 0; s < steps; s++) { h[q * steps + s] += bars[i].raw.congah[s] / c[q]; w[q * steps + s] += bars[i].raw.congal[s] / c[q]; } for (let s = 0; s < N; s++) tone[s] = Math.log((w[s] + .02) / (h[s] + .02)); }
      const two = shown.length > 4 && split(shown.map(s => tone[s])), low = two && two.H - two.L > CH.gap ? s => tone[s] > two.cut : () => false; for (const s of shown) out[style && !two && style.m[s] === 'L' || low(s) ? 'congal' : 'congah'][s] = 1; slaps(out, shown, style, steps, sub); out.fit = style && style.fit; out.groove = style; return out;
    }; second.playing = playing; return second;
  }

  /* What a drummer would call the pattern. Hits that few bars share are dropped, two hits that fell a step apart become
     one, and each drum repeats as often as it can: hats every beat or two, the rest every bar. */
  function plain(avg, usual, steps, sub, bars) {
    const alone = bars < 24 ? .45 : CH.alone; // over many bars, a hit only one of the two bars has is no accident
    const n = steps * 2, put = (r, i, on) => { const a = avg[i / steps | 0][r], s = i % steps; a[s] = on ? Math.max(a[s], .64) : Math.min(a[s], .39); };
    const pat = r => Array.from({ length: n }, (_, i) => avg[i / steps | 0][r][i % steps] >= .5 ? 1 : 0), lvl = r => Array.from({ length: n }, (_, i) => usual[i / steps | 0][r][i % steps]);
    const mid = l => l.length ? l.slice().sort((a, b) => a - b)[l.length >> 1] : 0;
    // cymbals first: whichever keeps the time gets the hits of the others that fit it
    const tick = Array.from({ length: n }, (_, i) => Math.max(...['hat', 'open', 'ride'].map(r => usual[i / steps | 0][r][i % steps])));
    for (const r of ['kick', 'snare', 'clap', 'rim', 'cowbell', 'congah', 'congal', 'bongoh', 'bongol']) {
      const p = pat(r), u = lvl(r), m = mid(u.filter((_, i) => p[i])); if (!m) continue; const low = r === 'kick' ? .55 : .5;
      // A bass note often sounds like a kick, but it wanders. What the drummer really plays comes back about as often as the surest hits do.
      const top = u.filter((_, i) => p[i]).sort((a, b) => b - a).slice(0, 3).reduce((a, b, _, l) => a + b / l.length, 0), firm = r === 'kick' ? CH.firm : r === 'snare' ? CH.back : 0;
      for (let i = 0; i < n; i++) if (p[i] && u[i] < Math.max(m * low, top * firm)) p[i] = 0;
      if (!avg[0].three) for (let i = 0; i < n; i++) { const j = (i + 1) % n; if (p[i] && p[j] && Math.min(u[i], u[j]) < (r === 'kick' ? Math.max(CH.twin, m * CH.pair) : r === 'snare' ? Math.max(m * CH.flam, Math.max(u[i], u[j]) * CH.twice) : m * .7)) p[u[i] < u[j] ? i : j] = 0; }
      // the same in both bars, unless the song really answers itself
      let both = 0, tot = 0; for (let i = 0; i < steps; i++) { both += 2 * (p[i] & p[i + steps]); tot += p[i] + p[i + steps]; }
      if (tot && both / tot >= .6) for (let i = 0; i < steps; i++) if (p[i] !== p[i + steps]) { const a = u[i], b = u[i + steps]; if (Math.min(a, b) > Math.max(a, b) * alone || Math.max(a, b) < .5) p[i] = p[i + steps] = (a + b) / 2 >= m * .7 ? 1 : 0; }
      // One hit here in this bar and one there in the next, neither of them sure, is not a pattern.
      if (r === 'snare' || r === 'clap' || r === 'rim') { let c = 0, twice = 0, top = 0; for (let i = 0; i < n; i++) if (p[i]) { c++; twice += p[(i + steps) % n]; top = Math.max(top, u[i]); } if (c <= 2 && !twice && top < .75) p.fill(0); }
      for (let i = 0; i < n; i++) put(r, i, p[i]);
    }
    const regular = (p, u) => { const m = mid(u.filter((_, i) => p[i])); for (const [len, need] of [[sub, .95], [sub * 2, .84], [steps, .7]]) { if (n % len) continue; const q = Array.from({ length: len }, (_, i) => { let on = 0, v = 0, c = 0; for (let k = i; k < n; k += len) { on += p[k]; v += u[k]; c++; } return on / c > .5 || on / c === .5 && v / c >= m * .75 ? 1 : 0; }); let hit = 0, all = 0; for (let i = 0; i < n; i++) { hit += 2 * (p[i] & q[i % len]); all += p[i] + q[i % len]; } if (all && hit / all >= need) return p.map((_, i) => q[i % len]); } return p; };
    const hats = pat('hat'), rides = pat('ride'), opens = pat('open'), sum = l => l.reduce((a, b) => a + b, 0), beats = n / sub, lead = sum(lvl('ride')) > sum(lvl('hat')) * CH.bell ? 'ride' : 'hat', off = lead === 'ride' ? 'hat' : 'ride';
    let time = hats.map((v, i) => v | rides[i]), u = tick;
    if (sum(time) < beats * .8) { const f = Array.from({ length: sub }, (_, i) => { let v = 0; for (let k = i; k < n; k += sub) v += u[k] * sub / n; return v; }), top = Math.max(...f); if (top >= .18) time = time.map((_, i) => f[i % sub] >= top * .62 ? 1 : 0); }
    else time = regular(time, u);
    const o = regular(opens, lvl('open')), few = sum(o) <= beats * CH.wide; for (let i = 0; i < n; i++) { const op = o[i] && few; put('open', i, op); put(lead, i, time[i] && !op); put(off, i, 0); }
    const sh = pat('shaker'); if (sum(sh)) { const q = sum(sh) < beats * .8 ? sh.map(() => 0) : regular(sh, lvl('shaker')); for (let i = 0; i < n; i++) put('shaker', i, q[i]); }
    for (const a of avg) for (let s = 0; s < steps; s++) { if (a.rim[s] >= .5 && a.snare[s] >= .5) a.rim[s] = .39; }
  }
  // When a step of a bar sounds, in seconds.
  const placed = (b, s, steps) => b.places ? b.places[s] : b.t0 + (b.t1 - b.t0) * s / steps;
  /* How much of a drum's sound lies high up, over many of its hits: [bar, step] pairs. A cymbal is mostly air, while a rim, a stick
     or a snare always has wood or skin in it. The middle value of every band leaves out what the band happens to play on top. */
  function airy(S, bars, steps, list) {
    const got = Array.from({ length: NB }, () => []); if (!S.V) return 0;
    for (const [i, s] of list) {
      const b = bars[i], at = Math.round(placed(b, s, steps) * FPS); let t = -1, top = -1;
      for (let q = Math.max(6, at - 3); q <= at + 3 && q + 2 < S.T; q++) { let v = 0; for (let k = 0; k < NB; k++) v += Math.max(0, S.V[q * NB + k] - S.V[(q - 2) * NB + k]); if (v > top) { top = v; t = q; } } if (t < 0) continue;
      for (let k = 0; k < NB; k++) got[k].push(Math.max(S.V[t * NB + k], S.V[(t + 1) * NB + k]) - Math.max(S.V[(t - 3) * NB + k], S.V[(t - 4) * NB + k]));
    }
    if (got[0].length < 12) return 0; let all = 1e-6, high = 0; got.forEach((l, k) => { const v = Math.max(0, pct(l, .5)); all += v; if (k >= AIR) high += v; }); return high / all;
  }
  /* How hard a step hits down where this song's kick lives. Bass notes land on the kick's steps and next to them, and are easily
     taken for a kick, but their first moment is higher and softer. The sound is followed every five milliseconds in four narrow
     bands, because a hundred frames a second blur a kick with the bass around it. */
  const FEET = [45, 55, 68, 85, 105], PACE = 220, SKIN = [170, 220, 280, 360], TOP = [800, 1800, 3500, 6500, 11000], LOW = [...FEET, ...SKIN, ...TOP];
  function footing(x) {
    const T = Math.floor(x.length / PACE), o = new Float32Array(T * LOW.length);
    LOW.forEach((f, k) => { const w = 2 * Math.PI * f / SR, a = Math.sin(w) / 2.4, d = 1 + a, b = a / d, c = -2 * Math.cos(w) / d, e = (1 - a) / d; let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let t = 0, i = 0; t < T; t++) { let p = 0; for (const end = i + PACE; i < end; i++) { const y = b * (x[i] - x2) - c * y1 - e * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = y; p += y * y; } o[t * LOW.length + k] = Math.sqrt(p / PACE); } }); return o;
  }
  // Gives a function from [bar, step] pairs to the middle value, in the deepest band where the song's surest kicks are still strong:
  // a bass note played on the way to a kick fades out down there, and a soft second kick does not.
  const leap = (S, bars, steps) => {
    const F = S.foot, n = LOW.length, T = F.length / n; return ([i, s], k) => { const b = bars[i], at = Math.round(placed(b, s, steps) * SR / PACE); if (at < 9 || at + 5 >= T) return 0; let on = 0, bed = 1e9; for (let q = -2; q <= 5; q++) on = Math.max(on, F[(at + q) * n + k]); for (let q = -9; q <= -3; q++) bed = Math.min(bed, F[(at + q) * n + k]); return Math.max(0, on - bed); };
  };
  function deep(S, bars, steps) {
    if (!S.foot) return null; const jump = leap(S, bars, steps);
    const sure = []; bars.forEach((b, i) => { for (let s = 0; s < steps; s++) if (b.soft.kick[s] >= .9) sure.push([i, s]); }); if (sure.length < 24) return null; const step = Math.ceil(sure.length / 400), some = sure.filter((_, i) => i % step === 0);
    const v = FEET.map((_, k) => pct(some.map(q => jump(q, k)), .5)), own = v.findIndex(x => x >= Math.max(...v) * CH.sub); return list => list.length ? pct(list.map(q => jump(q, own)), .5) : 0;
  }
  /* A snare is a drum: under its rattle there is a body, and a song's own snare has it every time. Hats, sticks and guitar picks
     have only the click, so a "snare" with next to no body, held against the surest ones of the same song, is not one. */
  function husk(S, bars, steps) {
    if (!S.foot || !CH.husk) return; const jump = leap(S, bars, steps), sure = []; bars.forEach((b, i) => { for (let s = 0; s < steps; s++) if (b.soft.snare[s] >= .9 && b.soft.kick[s] < .3) sure.push([i, s]); }); if (sure.length < 24) return;
    const K = SKIN.map((_, k) => k + FEET.length), ref = K.map(k => pct(sure.map(q => jump(q, k)), .6)), full = ([i, s]) => { let v = 0; K.forEach((k, j) => { if (ref[j]) v = Math.max(v, jump([i, s], k) / ref[j]); }); return v; };
    bars.forEach((b, i) => { for (let s = 0; s < steps; s++) { const v = b.soft.snare[s]; if (v < .2 || full([i, s]) >= CH.husk) continue; b.soft.snare[s] = Math.min(v, .2); if (CH.husked && v >= .5 && b.soft.kick[s] < .5 && !ROWS.some(r => r !== 'snare' && b.soft[r][s] >= .5)) b.soft.hat[s] = Math.max(b.soft.hat[s], .5); } });
  }
  /* The second look. The first pass hears each moment on its own. This one knows the song: how hard its surest kicks and snares
     hit in every band and how fast they die, what is played on the same step in the bars around, and what comes just before and
     after. For each step of the grid it writes all of that down as a row of numbers. */
  const VIEW = 16 * 5 + LOW.length * 3 + 9 * 2 + 12 + 16 * 3;
  function views(S, beats, sub, h, steps) {
    if (!S.foot) return null; const grid = gridOf(beats, sub), n = grid.length, D = net.drums, C = D.length, B = LOW.length, F = S.foot, T = F.length / B, X = new Float32Array(n * VIEW), P = D.map(d => h[d]), hit = new Float32Array(n * B), tail = new Float32Array(n * 9);
    for (let i = 0; i < n; i++) {
      const at = Math.round(grid[i] / FPS * SR / PACE); if (at < 9 || at + 18 >= T) continue;
      for (let k = 0; k < B; k++) { let on = 0, bed = 1e9, end = 0; for (let q = -2; q <= 5; q++) on = Math.max(on, F[(at + q) * B + k]); for (let q = -9; q <= -3; q++) bed = Math.min(bed, F[(at + q) * B + k]); hit[i * B + k] = Math.max(0, on - bed); if (k < 9) { for (let q = 11; q <= 16; q++) end += F[(at + q) * B + k] / 6; tail[i * 9 + k] = Math.min(1.5, end / (on + 1e-6)); } }
    }
    // What the third listener makes of every step, on its own.
    const third = S.lean && new Float32Array(n * C), w = Math.min(2, Math.max(1, Math.floor((beats[1] - beats[0]) / sub * .3))); if (third) for (let i = 0; i < n; i++) for (let c = 0, m = Math.round(grid[i]); c < C; c++) { let v = -20; for (let t = Math.max(0, m - w); t <= m + w && t < S.T; t++) v = Math.max(v, S.lean[t * C + c]); third[i * C + c] = 1 / (1 + Math.exp(-v)); }
    // What this song's surest kicks and snares look like.
    const like = (yes, no) => { const l = []; for (const least of [.9, .75, .6]) { l.length = 0; for (let i = 0; i < n; i++) if (P[yes][i] >= least && P[no][i] < .4) l.push(i); if (l.length >= 16) break; } const pick = l.length > 400 ? l.filter((_, i) => i % Math.ceil(l.length / 400) === 0) : l; return pick.length < 4 ? null : { hit: LOW.map((_, k) => pct(pick.map(i => hit[i * B + k]), .5) + 1e-6), tail: Array.from({ length: 9 }, (_, k) => pct(pick.map(i => tail[i * 9 + k]), .5)) }; };
    const kick = like(D.indexOf('kick'), D.indexOf('snare')), skin = like(D.indexOf('snare'), D.indexOf('kick')), all = { hit: LOW.map((_, k) => { const l = []; for (let i = 0; i < n; i += Math.max(1, n >> 11)) l.push(hit[i * B + k]); return pct(l, .97) + 1e-6; }) }, K = (kick || all).hit, Q = (skin || all).hit, KT = kick ? kick.tail : new Array(9).fill(.5);
    const over = (i, ds, f) => { let v = 0, w = 0; for (const d of ds) { const j = i + d * steps; if (j >= 0 && j < n) { v += f(j); w++; } } return w ? v / w : 0; }, near = [-2, -1, 1, 2, 3, -3], even = [-8, -6, -4, -2, 2, 4, 6, 8], fours = [-12, -8, -4, 4, 8, 12], rel = (j, k) => Math.min(2.5, hit[j * B + k] / K[k]);
    for (let i = 0; i < n; i++) {
      let o = i * VIEW; for (let c = 0; c < C; c++) { X[o++] = P[c][i]; X[o++] = over(i, near, j => P[c][j]); X[o++] = over(i, even, j => P[c][j]); X[o++] = i ? P[c][i - 1] : 0; X[o++] = i + 1 < n ? P[c][i + 1] : 0; }
      for (let k = 0; k < B; k++) { X[o++] = rel(i, k); X[o++] = Math.min(2.5, hit[i * B + k] / Q[k]); X[o++] = over(i, even, j => rel(j, k)); }
      for (let k = 0; k < 9; k++) { X[o++] = tail[i * 9 + k] - KT[k]; X[o++] = over(i, even, j => tail[j * 9 + k]) - KT[k]; }
      X[o + i % sub] = 1; X[o + 6] = kick ? 1 : 0; X[o + 7] = skin ? 1 : 0; X[o + 8] = over(i, fours, j => P[D.indexOf('kick')][j]); X[o + 9] = over(i, fours, j => P[D.indexOf('snare')][j]); X[o + 10] = i ? rel(i - 1, 1) : 0; X[o + 11] = i + 1 < n ? rel(i + 1, 1) : 0; o += 12;
      if (third) for (let c = 0; c < C; c++) { X[o++] = third[i * C + c]; X[o++] = over(i, near, j => third[j * C + c]); X[o++] = over(i, even, j => third[j * C + c]); }
    }
    return { X, n, grid };
  }
  // Judges every step again from its row. Congas, bongos and cowbells stay as they were heard: the second look was not taught those.
  const eyes = {}; function look(S, beats, sub, h, steps, was = h, name = 'look', part = CH.look) {
    const L = root.BeatModel[name], v = L && part && views(S, beats, sub, h, steps); if (!v) return h; let eye = eyes[name];
    if (!eye) { const b = atob(L.data), u = new Uint8Array(b.length); for (let i = 0; i < u.length; i++) u[i] = b.charCodeAt(i); const f = new Float32Array(u.buffer), C = net.drums.length; let o = 0; const cut = n => f.subarray(o, o += n); eye = eyes[name] = { w: cut(L.rows * L.h), b: cut(L.h), v: cut(L.h * C), c: cut(C), own: cut(C), third: cut(C) }; }
    const { X, n } = v, R = L.rows, H = L.h, D = net.drums, C = D.length, out = { n }, m = new Float32Array(H), y = new Float32Array(C), far = R - C * 3; for (const d of D) out[d] = L.keep.includes(d) ? h[d] : new Float32Array(n);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < H; j++) { let a = eye.b[j]; const at = j * R; for (let k = 0; k < R; k++) a += eye.w[at + k] * X[i * VIEW + k]; m[j] = a > 0 ? a : 0; }
      y.set(eye.c); for (let j = 0; j < H; j++) if (m[j]) for (let c = 0; c < C; c++) y[c] += m[j] * eye.v[j * C + c];
      for (let c = 0; c < C; c++) { if (out[D[c]] === h[D[c]]) continue; const tame = v => Math.min(.99, Math.max(.01, v)), p = tame(X[i * VIEW + c * 5]), z = eye.third.length ? tame(X[i * VIEW + far + c * 3]) : .5, q = 1 / (1 + Math.exp(-y[c] - eye.own[c] * Math.log(p / (1 - p)) - (eye.third[c] || 0) * Math.log(z / (1 - z)))), cut = L.cut[c]; out[D[c]][i] = (1 - part) * was[D[c]][i] + part * (q < cut ? .5 * q / cut : .5 + .5 * (q - cut) / (1 - cut)); }
    }
    for (const d of L.lift || []) for (let i = 0; i < n; i++) if (Math.max(out.snare[i], out.clap[i]) < .5 && out[d][i] >= CH.trace) out[d][i] = Math.max(out[d][i], h[d][i]); // a quiet drum is easier to find than to lose
    // A soft kick heard the first time stays when it goes as deep as this song's own kicks do, here and in the bars around.
    const low = D.length * 5; for (let i = 0; i < n; i++) if (h.kick[i] >= .5 && out.kick[i] < .5) { const x = k => X[i * VIEW + low + k]; if (Math.min(x(0), x(3)) >= CH.firm && Math.min(x(2), x(5)) >= CH.firm * .8) out.kick[i] = h.kick[i]; }
    out.back = new Float32Array(n); for (let i = 0; i < n; i++) out.back[i] = Math.max(out.snare[i], out.clap[i], out.rim[i]); return out;
  }
  /* The first look was taught before the third listener came. It still judges kicks and snares best, and where the parts of the
     song lie is settled by it. The newer one weighs all three listeners, and hears the cymbals, the shaker and the rim better.
     The toms come in the same way: what was taught about them later is only asked once the parts are found. */
  const TOMTOMS = ['tomh', 'toml'], FINE = ['hat', 'open', 'ride', 'shaker', 'rim', ...TOMTOMS];
  function finer(own, beats, sub, h, steps, was) {
    if (!root.BeatModel.sight || !own.lean || !CH.sight) return null; const b = look(own, beats, sub, h, steps, was, 'sight', CH.sight), o = { ...was }; if (b === h) return null; for (const r of CH.fine || FINE) if (!TOMTOMS.includes(r)) o[r] = b[r]; return o;
  }
  /* A roll is heard as a whole. One hit in the middle of it says little: its ring runs into the next, and a tom sounds like a
     kick. This listener reads every step together with the ones around it: the sound itself, and what all the others made of
     it. It was taught rolls above all, so it is only asked about them. */
  let tumble = null; function rollsOf(S, own, beats, sub, h, steps) {
    const N = tumble = tumble || unpack(root.BeatModel.rolls); if (!N || !S.lean || !S.skin || !CH.rolls) return null; const v = views(own, beats, sub, h, steps); if (!v) return null;
    const { X, n, grid } = v, D = net.drums, C = D.length, E = loadSnares(), K = loadSkins(), T = S.T, H = N.h, wide = 152, R = wide + C + 2 + NB * 2 + 3, row = new Float32Array(R), w = Math.min(2, Math.max(1, Math.floor((grid[4] - grid[0]) / 4 * .3)));
    const far = (e, i) => odds(e.cut[i]) - odds(net.cut[D.indexOf(e.drums[i])]), tame = x => Math.max(-6, Math.min(6, x)) * .5, bias = E.drums.map((_, c) => far(E, c)), low = K.drums.map((_, k) => far(K, k)), at = D.map(d => E.drums.indexOf(d));
    let m = 0; for (let i = 0; i < T * NB; i++) m += S.V[i]; m = m / (T * NB) + 1e-6; const L = new Float32Array(T * NB), mu = new Float64Array(NB); for (let t = 0; t < T; t++) for (let b = 0; b < NB; b++) mu[b] += (L[t * NB + b] = Math.log1p(S.V[t * NB + b] / m * 20)) / T; const J = jumps(L, T), clip = t => Math.max(0, Math.min(T - 1, t));
    let a = new Float32Array(n * H); for (let i = 0; i < n; i++) {
      const g = Math.round(grid[i]); let o = 0; for (; o < wide; o++) row[o] = X[i * VIEW + o];
      for (let c = 0; c < C; c++) { let x = -50; for (let t = clip(g - w); t <= clip(g + w); t++) x = Math.max(x, S.lean[t * C + c]); row[o++] = tame(x + bias[c]); }
      K.drums.forEach((d, k) => { const c = E.drums.indexOf(d); let x = -50; for (let t = clip(g - w); t <= clip(g + w); t++) x = Math.max(x, S.skin[t * C + c]); row[o++] = tame(x + low[k]); });
      for (let b = 0; b < NB; b++, o++) { let x = 0; for (let q = -2; q <= 2; q++) x = Math.max(x, J[clip(g + q) * NB + b]); row[o] = x; }
      for (let b = 0; b < NB; b++, o++) { let x = -50; for (let q = 4; q <= 6; q++) x = Math.max(x, L[clip(g + q) * NB + b]); row[o] = x - mu[b]; }
      const p = i % sub; row[o++] = p ? 0 : 1; row[o++] = p * 2 === sub ? 1 : 0; row[o] = sub === 3 ? 1 : 0;
      const y = a.subarray(i * H, i * H + H); y.set(N.f1b); for (let k = 0; k < R; k++) if (row[k]) for (let j = 0; j < H; j++) y[j] += row[k] * N.f1[k * H + j]; for (let j = 0; j < H; j++) if (y[j] < 0) y[j] = 0;
    }
    for (const [W, b, gap] of [[N.c1, N.c1b, 1], [N.c2, N.c2b, 2]]) { const out = a.slice(), y = new Float32Array(H); for (let i = 0; i < n; i++) { y.set(b); for (let k = 0; k < 5; k++) { const z = i + (k - 2) * gap; if (z < 0 || z >= n) continue; for (let c = 0; c < H; c++) { const x = a[z * H + c]; if (x) for (let j = 0, q = (k * H + c) * H; j < H; j++) y[j] += x * W[q + j]; } } for (let j = 0; j < H; j++) if (y[j] > 0) out[i * H + j] += y[j]; } a = out; }
    const out = {}; N.drums.forEach((d, k) => { const cut = N.cut[k]; out[d] = Float32Array.from({ length: n }, (_, i) => { let y = N.f2b[k]; for (let j = 0; j < H; j++) y += a[i * H + j] * N.f2[j * N.drums.length + k]; const q = 1 / (1 + Math.exp(-y)); return q < cut ? .5 * q / cut : .5 + .5 * (q - cut) / (1 - cut); }); }); return out;
  }
  const AIR = 30; // the band where cymbals begin, about 2.5 kHz
  // The drums a made-up fill may use: toms only if the song has them, its congas if it has those instead.
  const roll = softs => { const n = (...rows) => softs.reduce((a, b) => a + count(b, rows), 0), least = Math.max(4, softs.length * .04); return n('tomh', 'toml') >= Math.min(least, 6) ? ['snare', 'tomh', 'toml'] : n('bongoh', 'bongol') >= least * 4 ? ['snare', 'bongoh', 'bongol'] : ['snare', 'tomh', 'toml']; };
  const OFF = { 2: 1, 3: 2, 4: 2, 6: 4 }; // the step between two beats
  // Three more versions of a beat: with less in it, moved to the ride, and opened up.
  const copyGrid = g => { const o = {}; for (const r of ROWS) o[r] = g[r].slice(); return o; }, version = (m, change) => { const g = copyGrid(m.grid); for (let s = 0; s < g.kick.length; s++) change(g, s); return { ...m, grid: g, ...(m.odd ? { odd: JSON.parse(JSON.stringify(m.odd)) } : {}), doubt: {}, origin: 'made' }; };
  const lighter = (m, sub) => version(m, (g, s) => { if (s % sub) g.kick[s] = g.snare[s] = g.clap[s] = 0; g.shaker[s] = 0; if (g.open[s]) { g.hat[s] = LEVEL.hat; g.open[s] = 0; } });
  const riding = m => version(m, (g, s) => { if (g.hat[s] || g.open[s]) { g.ride[s] = LEVEL.ride; g.hat[s] = g.open[s] = 0; } });
  const fuller = (m, sub) => version(m, (g, s) => { if (s % sub === OFF[sub]) { g.open[s] = LEVEL.open; g.hat[s] = g.ride[s] = 0; } });
  const hitsIn = (g, rows, a = 0, b = g.kick.length) => { let c = 0; for (const r of rows) for (let s = a; s < b; s++) c += g[r][s] > 0; return c; };
  // The verse is tapped on the rim; the snare waits for Main B.
  const tapped = m => { const q = version(m, (g, s) => { if ((g.snare[s] || g.clap[s]) && !hitsIn(m.grid, ['rim'])) g.rim[s] = LEVEL.rim; g.snare[s] = g.clap[s] = g.tomh[s] = g.toml[s] = 0; if (g.open[s]) { g.hat[s] = LEVEL.hat; g.open[s] = 0; } }); return hitsIn(m.grid, ['snare', 'clap', 'tomh', 'toml', 'open']) ? q : m; };
  function snared(m, from, sub, meter) {
    if (hitsIn(m.grid, ['snare', 'clap']) >= m.bars) return m; /* one hit a bar is a beat of its own, slow and heavy */ const n = m.grid.kick.length, rim = hitsIn(m.grid, ['rim']) >= m.bars * 2;
    return version(m, (g, s) => { const on = rim ? m.grid.rim[s] : from ? from.grid.snare[s % from.grid.snare.length] || from.grid.clap[s % from.grid.snare.length] : (s % sub === 0 && (meter === 3 ? s / sub % 3 === 2 : meter % 2 ? s / sub % meter === meter - 1 : s / sub % 2 === 1)); g.snare[s] = on ? LEVEL.snare : 0; g.clap[s] = 0; g.rim[s] = 0; });
  }
  // One beat, built up over Main A to D.
  const ramp = (m, sub, meter = 4) => { const b = snared(m, null, sub, meter); return [tapped(lighter(m, sub)), b, riding(b), fuller(b, sub)]; };

  /* Fills. A fill is a roll: once it starts there is no hole in it until the next part. The drums come from the song's own
     fill, and only the holes are filled in. Before the roll starts, the beat simply goes on. */
  const ROLL = ['snare', 'tomh', 'toml'], LONG = [1, 2, 3, 4];
  // How drummers take a roll round the drums, two hits to a letter: s the snare, h the high tom, l the low one. Each fill of a
  // song goes its own way, and the next song starts somewhere else in the list.
  const WAY = ['ss', 'sshh ssll shsl hhll sslh'.split(' '), 'sshhll shshll sslsll hhssll shlshl'.split(' '), 'sssshhll sshhssll shslshll hhllssll sshlsshl'.split(' ')], DRUM = { s: 'snare', h: 'tomh', l: 'toml' };
  function real(f, base, steps, lv) {
    const g = blank(steps), L = LEVEL; for (const r of ROWS) if (r !== 'crash') for (let s = 0; s < steps; s++) g[r][s] = (s < f.start || r === 'kick' && hitsIn(base, ['kick'], 0, steps) ? base : f.grid)[r][s] || 0;
    for (const r of ['snare', 'clap', 'tomh', 'toml']) for (let s = f.start; s < steps; s++) if (g[r][s]) g[r][s] = Math.round(L[r] * (s % (steps / 4) ? .92 : 1)); // the kick goes on in the part's own pattern
    if (triple(f.grid)) mark(g); g.crash[steps - 1] = lv ? L.crash : Math.round(L.crash * .85); return { grid: g, bars: 1, land: 1, from: f.from, used: 1, doubt: f.doubt || {}, origin: 'song', fill: 1 };
  }
  // Only for a song where the drummer never rolls, or where none can be heard: a roll made up to go with the beat.
  function rolled(src, base, lv, steps, sub, meter, own, quick, turn = 0) {
    const g = blank(steps), L = LEVEL, beats = Math.max(1, Math.round(meter * LONG[lv] / 4)), hop = quick || sub === 2 || sub === 3 ? 1 : 1, wide = quick ? 2 : 1, at = new Array(steps).fill(null); let start = steps - beats * sub, real = 0, made = 0;
    if (src) { for (let s = 0; s < steps; s++) for (const r of ['snare', 'clap', 'tomh', 'toml']) if (src.grid[r][s] && (r === 'snare' || r === 'clap' || own.includes(r))) at[s] = r === 'clap' ? 'snare' : r; const first = at.findIndex(Boolean); if (first >= 0) start = Math.min(start, Math.max(first - first % sub, steps - (beats + 1) * sub, 0)); }
    const seq = [...(lv ? WAY[lv][turn % WAY[lv].length] : WAY[0])].map(c => DRUM[c]);
    let last = null; for (let s = start; s < steps; s += hop) {
      const p = (s - start) / (steps - start), way = seq[Math.min(seq.length - 1, Math.floor(p * seq.length))]; let r = at[s];
      if (r) real++; else { const gap = s === start || !at[s - 1] && !g._ || s === steps - 1; if (wide === 2 && s % 2) continue; const prev = s > start && ROLL.some(k => g[k][s - 1]); if (lv < 2 && prev && s % 2 && s < steps - 1 && sub === 4 && s - start < sub) continue; r = last && at.slice(s).some(Boolean) ? last : way; made++; }
      g[r][s] = Math.round(L[r] * (s % sub === 0 ? .96 + .04 * p : .84 + .1 * p)); last = r; // it leans on the beat and grows
    }
    for (const r of ROWS) if (r !== 'crash') for (let s = 0; s < start; s++) g[r][s] = base[r][s];
    // The foot keeps the part's own pattern under the roll. A kick on every beat would turn any song into a march.
    if (hitsIn(base, ['kick'], 0, steps)) for (let s = start; s < steps; s++) g.kick[s] = base.kick[s] ? L.kick : 0; else for (let s = start; s < steps; s += sub) g.kick[s] = L.kick;
    if (triple(base)) mark(g);
    // A roll ends in a cymbal on the next bar's one. `land` moves the crash in the last step there.
    g.crash[steps - 1] = lv ? L.crash : Math.round(L.crash * .85);
    return { grid: g, bars: 1, land: 1, from: src ? src.from : 0, used: src ? 1 : 0, doubt: {}, origin: src && real >= made ? 'song' : 'made', fill: 1 };
  }

  // Keyboards expect every button to do something, so parts the song doesn't have are made from the ones it does.
  function finish(p, bars, steps, sub, meter) {
    const out = {}, L = LEVEL, stepTime = bars && bars[0] ? (bars[0].t1 - bars[0].t0) / steps : .12, quick = sub === 4 && stepTime < .092;
    let M = p.mains.slice(0, 4);
    if (!M.length) { const g = blank(steps * 2); for (let s = 0; s < steps * 2; s += sub) { g.hat[s] = L.hat; if ((s / sub) % meter === 0) g.kick[s] = L.kick; else if (meter === 3 || (s / sub) % 2) g.snare[s] = L.snare; } M = [{ grid: g, bars: 2, from: 0, used: 0, origin: 'made' }]; }
    const snary = m => hitsIn(m.grid, ['snare', 'clap']) / m.bars, lend = M.filter(m => snary(m) >= 1).sort((a, b) => b.used - a.used), sn = m => snared(m, lend.find(l => triple(l.grid) === triple(m.grid)), sub, meter);
    // A short stretch where the snare rests is an interlude, not a part of its own.
    const bare = m => snary(m) < 1 && !hitsIn(m.grid, ['rim']), sum = M.reduce((a, m) => a + (m.used || 0), 0); { const kept = M.filter(m => !(bare(m) && m.used < sum * .15)); if (kept.length > 1 && kept.length < M.length) M = kept; }
    // With two feels, the parts in the feel the beat starts with come first, and Main A is one of them.
    const later = p.three == null ? [] : M.filter(m => triple(m.grid) !== p.three); if (later.length && later.length < M.length) M = M.filter(m => !later.includes(m)); else later.length = 0;
    /* Main A is the part tapped on the rim, if the song has one. If not, it is the part the song itself starts with, and it has a
       snare when the song plays one there: heard clearly, and with the body of the song's other snares. */
    const rim = M.findIndex(m => hitsIn(m.grid, ['rim']) >= m.bars * 2 && snary(m) < 1), lead = rim >= 0 ? rim : M.reduce((b, m, i) => m.from < M[b].from ? i : b, 0); if (lead > 0) M.unshift(...M.splice(lead, 1));
    M.push(...later);
    const middle = l => l.sort((x, y) => x - y)[l.length >> 1] || 0, near = m => (bars || []).slice(m.from, m.from + 8), at = m => near(m).flatMap(b => Array.from({ length: steps }, (_, s) => m.grid.snare[s] && b.soft.snare[s] >= .3 ? [b.soft.snare[s], b.body ? b.body[s] : 1] : null)).filter(Boolean);
    const drum = middle((bars || []).flatMap(b => b.body ? Array.from(b.body).filter((_, s) => b.soft.snare[s] >= .75 && b.soft.kick[s] < .3) : [])), struck = m => { const l = at(m); return m.origin === 'song' && snary(m) >= 1 && l.length > 3 && middle(l.map(q => q[0])) >= .6 && middle(l.map(q => q[1])) >= drum * CH.shell; };
    // Every part gets a kick, so that it can be muted on the keyboard rather than missed. One without takes it from the part most like it.
    const kicked = M.filter(m => hitsIn(m.grid, ['kick']) >= m.bars), feet = m => { if (hitsIn(m.grid, ['kick']) || !kicked.length) return m; const N = steps * 2, look = q => ['snare', 'clap', 'rim', 'hat', 'open', 'ride'].map((r, i) => Array.from({ length: N }, (_, s) => q.grid[r][s % q.grid[r].length] ? (i < 3 ? 2 : 1) : 0)), a = look(m); let best = kicked[0], top = -1; for (const q of kicked) { const b = look(q); let v = 0, w = 1; for (let i = 0; i < 6; i++) for (let s = 0; s < N; s++) { v += Math.min(a[i][s], b[i][s]); w += Math.max(a[i][s], b[i][s]); } v = v / w + (triple(q.grid) === triple(m.grid) ? 1 : 0) + (q.used || 0) * 1e-5; if (v > top) { top = v; best = q; } } return { ...version(m, (g, s) => { g.kick[s] = best.grid.kick[s % best.grid.kick.length]; }), origin: m.origin }; };
    M = M.map(feet);
    const first = M[0], snareA = rim < 0 && struck(first); let open = snareA ? first : tapped(first); if (snareA && hitsIn(first.grid, ['tomh', 'toml'])) open = { ...version(first, (g, s) => { g.tomh[s] = g.toml[s] = 0; }), origin: 'song' }; if (!snareA && !hitsIn(open.grid, ['rim'])) { const b = sn(first); open = version(first, (g, s) => { g.rim[s] = b.grid.snare[s] ? L.rim : 0; g.snare[s] = g.clap[s] = 0; }); }
    if (later.length) {
      const k = M.length - later.length, grow = (l, n) => { const o = l.slice(0, n), b = o[o.length - 1], more = [riding, m => fuller(m, sub), m => fuller(riding(m), sub)]; while (o.length < n) o.push(more.shift()(b)); return o; }, opening = open === first ? M.slice(0, k) : [open, ...(k > 1 ? M.slice(1, k) : [first])].map((m, i) => i ? sn(m) : m);
      M = [...grow(opening, p.slots), ...grow(M.slice(k).map(sn), 4 - p.slots)];
    } else if (snareA && M.length === 1) M = [open, riding(first), fuller(first, sub), fuller(riding(first), sub)]; else if (snareA && M.length === 2) { const c = sn(M[1]); M = [open, c, riding(c), fuller(c, sub)]; } else if (M.length === 1) { const b = sn(first); M = [open, b, riding(b), fuller(b, sub)]; } else if (M.length === 2) { const c = sn(M[1]); M = [open, sn(first), c, fuller(c, sub)]; } else if (M.length === 3) { const d = sn(M[2]); M = [open, sn(M[1]), d, fuller(d, sub)]; } else M = [open, ...M.slice(1).map(sn)];
    'ABCD'.split('').forEach((c, i) => { out['Main ' + c] = M[i]; });
    // where in the lists of rolls this song starts
    let seed = 0; M.forEach(m => m.grid.kick.forEach((v, s) => { if (v) seed = (seed * 7 + s) % 9973; }));
    /* Every fill is a roll from this song. Each part first looks among the rolls played out of that same part, and the four go
       from the smallest to the biggest. A song with fewer rolls than that plays the ones it has again. */
    const own = p.own || ROLL, size = f => f.hits + hitsIn(f.grid, ['tomh', 'toml'], f.start) * .5, choose = three => { const left = p.fg.filter(f => triple(f.grid) === three).slice(0, 8), pick = []; for (let k = 0; k < 4 && left.length; k++) { const worth = f => f.worth + (M.some((m, i) => m.near === f.near && f.near >= 0) ? .4 : 0); left.sort((a, b) => worth(b) - worth(a)); pick.push(left.shift()); } return pick.sort((a, b) => size(a) - size(b)); };
    // A roll keeps the feel of the part it leads out of.
    const two = [choose(false), choose(true)], roll = (i, base, mine = two[+triple(base)]) => mine.length ? real(mine[Math.min(mine.length - 1, Math.floor(i * mine.length / 4))], base, steps, i) : rolled(null, base, i, steps, sub, meter, own, quick, seed + i);
    'ABCD'.split('').forEach((c, i) => { out['Fill In ' + c + c] = roll(i, M[i].grid); });
    const busy = g => { const n = g.kick.length / steps; return Array.from({ length: n }, (_, b) => { let c = 0; for (let s = 0; s < steps; s++) c += ROWS.some(r => r !== 'crash' && !HANDSET.includes(r) && g[r][b * steps + s]); return c; }); }, join = (...l) => { const g = blank(steps * l.length); l.forEach((x, b) => { for (const r of ROWS) for (let s = 0; s < steps; s++) g[r][b * steps + s] = x[r][s] || 0; }); return g; }, barOf = (g, b) => { const o = {}; for (const r of ROWS) o[r] = g[r].slice(b * steps, b * steps + steps); return o; };
    if (p.brk && busy(p.brk.grid)[0] >= 3) out['Fill In BA'] = p.brk;
    else { const g = blank(steps), f = out['Fill In AA'].grid; g.kick[0] = L.kick; g.crash[0] = L.crash; for (let s = steps - sub; s < steps; s++) for (const r of ROWS) g[r][s] = f[r][s]; out['Fill In BA'] = { grid: g, bars: 1, land: 1, from: 0, used: 0, origin: 'made' }; }
    // An opening that is mostly silence is not one: its empty bars go, and it always leads into the beat.
    // What comes before the kick gets the kick it leads into: the one of Main A, bar for bar.
    const footless = p.tap && !hitsIn(p.tap.grid, ['kick']); for (const k of ['intro', 'tap', 'brk']) if (p[k]) p = { ...p, [k]: feet(p[k]) };
    let intro = null; const taps = p.tap && (p.tap.hats || hitsIn(p.tap.grid, ['rim']) > 2); /* four bars or more on the rim or the hats are clearest taken together */ if (p.intro && !taps) { const b = busy(p.intro.grid), keep = b.map((c, i) => c >= meter * 1.25 ? i : -1).filter(i => i >= 0), from = keep.length ? keep[0] : -1; if (from >= 0 && keep.length >= (b.length - from) * .6) { const l = []; for (let i = from; i < b.length; i++) l.push(barOf(p.intro.grid, i)); const end = l[l.length - 1]; if (hitsIn(end, ['snare', 'clap', 'tomh', 'toml'], steps - sub * 2) < sub) l[l.length - 1] = roll(1, end).grid; if (l.length === 1) l.unshift(barOf(out['Main A'].grid, 0)); const e = l[l.length - 1]; e.crash = e.crash.slice(); e.crash[steps - 1] = L.crash; intro = { ...p.intro, land: 1, grid: join(...l), bars: l.length, from: p.intro.from + from, doubt: {} }; } }
    if (!intro && p.tap) { const n = Math.max(4, Math.min(MOST, p.tap.used)); intro = { ...p.tap, grid: join(...new Array(n).fill(p.tap.grid)), bars: n, from: Math.max(0, p.tap.from + 4 - n), doubt: {} }; } if (intro && p.tap && footless && intro.used === p.tap.used && kicked.length) for (let s = 0; s < steps * intro.bars; s++) intro.grid.kick[s] = M[0].grid.kick[s % M[0].grid.kick.length];
    out['Intro A'] = intro || { grid: join(barOf(out['Main A'].grid, 0), (triple(out['Main A'].grid) === triple(out['Fill In CC'].grid) ? out['Fill In CC'] : out['Fill In AA']).grid), bars: 2, land: 1, from: 0, used: 0, origin: 'made' };
    // The last bar is one hit, and a roll leads up to it.
    const upTo = g => { const o = barOf(g, 0); o.crash = blank(steps).crash; return o; };
    const hit = blank(steps); hit.kick[0] = L.kick; hit.crash[0] = L.crash; hit.snare[0] = L.snare;
    const last = [p.outro, p.ending].find(q => q && q.bars > 1 && busy(q.grid)[0] >= meter * 1.5); if (last) { const l = Array.from({ length: last.bars }, (_, i) => barOf(last.grid, i)); l[l.length - 2] = upTo(hitsIn(l[l.length - 2], ['snare', 'clap', 'tomh', 'toml'], steps - sub * 2) >= sub ? l[l.length - 2] : roll(1, l[l.length - 2]).grid); l[l.length - 1] = hit; out['Ending A'] = { ...last, grid: join(...l), doubt: {} }; }
    else out['Ending A'] = { grid: join(upTo(out['Fill In DD'].grid), hit), bars: 2, from: out['Fill In DD'].from, used: 0, origin: 'made' };
    // Every other fill in the song, rolled out the same way, for the swap button.
    return { sections: out, rolls: p.fg.slice(0, 8).map(f => real(f, (M.slice(1).find(m => triple(m.grid) === triple(f.grid)) || M[1]).grid, steps, 1)) };
  }
  const MOST = 8; // bars in the longest intro, main part or ending
  // Puts bars from any parts in a row, each given as [part, bar], and keeps the beats that have a feel of their own.
  function chain(list, sub, meter) {
    const steps = sub * meter, grid = blank(steps * list.length), odd = {};
    list.forEach(([m, b], at) => { const from = b % m.bars; for (const r of ROWS) { for (let s = 0; s < steps; s++) grid[r][at * steps + s] = (m.grid[r] || [])[from * steps + s] || 0; for (let q = 0; q < meter; q++) { const l = m.odd && m.odd[r] && m.odd[r][from * meter + q]; if (l) (odd[r] = odd[r] || {})[at * meter + q] = l.slice(); } } });
    return { grid, bars: list.length, ...(Object.keys(odd).length ? { odd } : {}) };
  }
  const silence = (m, rows) => { for (const r of rows) { m.grid[r].fill(0); if (m.odd) delete m.odd[r]; } if (m.odd && !Object.keys(m.odd).length) delete m.odd; return m; };
  /* Main B and C get an intro and an ending of their own, made from their own beat and roll: four bars for B, eight for C.
     Intro A and Ending A are the song's. Only what is missing is added, so songs saved before these parts existed get them too. */
  function ends(sections, sub, meter) {
    for (const [c, n] of [['B', 4], ['C', MOST]]) {
      const main = sections['Main ' + c], fill = sections['Fill In ' + c + c]; if (!main || !fill) continue; const made = { from: main.from || 0, used: 0, doubt: {}, origin: 'made' }, row = (k, f) => Array.from({ length: k }, (_, i) => f(i));
      // It starts light, the whole beat comes in halfway, and the roll leads into the main part.
      if (!sections['Intro ' + c]) { const light = lighter(main, sub), m = silence(chain([...row(n / 2, i => [light, i]), ...row(n / 2 - 1, i => [main, i]), [fill, fill.bars - 1]], sub, meter), HANDSET), a = sections['Intro A']; if (a && a.grid.chime[0]) m.grid.chime[0] = a.grid.chime[0]; sections['Intro ' + c] = { ...made, ...m, ...(fill.land ? { land: 1 } : {}) }; }
      // The beat goes on, the roll leads to the last hit, and that hit has the last bar to itself.
      if (!sections['Ending ' + c]) { const hit = { grid: blank(sub * meter), bars: 1 }; for (const r of ['kick', 'snare', 'crash']) hit.grid[r][0] = LEVEL[r]; const roll = chain([[fill, fill.bars - 1]], sub, meter); if (fill.land) silence(roll, ['crash']); sections['Ending ' + c] = { ...made, ...chain([...row(n - 2, i => [main, i]), [roll, 0], [hit, 0]], sub, meter) }; }
    }
    return sections;
  }
  /* Makes an intro or ending one bar longer or shorter. That happens at its start, so the roll into the beat, or the last hit,
     stays where it is. A new bar is the one the song has there; without one, the part's own pattern goes on. */
  function stretch(s, d, main, song, sub, meter, ending) {
    const steps = sub * meter, tail = ending ? 2 : 1, all = Array.from({ length: s.bars }, (_, b) => [s, b]), ours = s.origin === 'song', { doubt, odd, grid, bars, before, ...rest } = s; let list = all.slice(1), from = s.from + 1;
    if (d > 0) {
      from = s.from - 1; const own = ours && from >= 0 && song.bars[from] ? { ...piece({ bars: song.bars, steps }, from, 1), bars: 1 } : null, full = own && Array.from({ length: steps }, (_, q) => ROWS.some(r => own.grid[r][q])).filter(Boolean).length >= meter * 1.5, body = s.bars - tail;
      list = [full ? [own, 0] : body >= 2 ? [s, 1] : [main, Math.max(0, main.bars - 1 - Math.max(0, body))], ...all];
    }
    if (!list.length) return s; const out = { ...rest, ...chain(list, sub, meter), from: ours ? Math.max(0, from) : s.from, doubt: {}, edited: true }; if (ours && from < 0) out.origin = 'made';
    for (const r in doubt || {}) { const l = doubt[r].map(i => i + d * steps).filter(i => i >= 0); if (l.length) out.doubt[r] = l; }
    if (!ending) { if (d > 0 && list[0][0] !== s) for (const r of HANDSET) { out.grid[r].fill(0, 0, steps); for (let q = 0; q < meter; q++) if (out.odd && out.odd[r]) delete out.odd[r][q]; } const at = d * steps, v = grid.chime[0]; if (v) { if (d > 0) out.grid.chime[at] = 0; out.grid.chime[0] = v; } } // the chimes open the intro, wherever it starts
    return out;
  }
  /* A main part goes round and round, so it grows and shrinks at its end. A new bar is the next one of the song when the same
     beat goes on there, with whatever the drummer varies in it. If not, the pattern goes on. */
  function lengthen(s, d, song, sub, meter) {
    const steps = sub * meter, n = s.bars, all = Array.from({ length: n }, (_, b) => [s, b]), { doubt, odd, grid, bars, before, ...rest } = s; if (d < 0 && n < 2) return s; let list = all.slice(0, -1);
    if (d > 0) {
      const at = n - (n >= 4 ? 4 : n >= 2 ? 2 : 1), due = chain([[s, at]], sub, meter); let next = due;
      if (s.origin === 'song' && song.bars[s.from + n]) {
        const own = { ...piece({ bars: song.bars, steps }, s.from + n, 1), bars: 1 }, plays = r => s.grid[r].some(Boolean) || !!(s.odd && s.odd[r]), on = (m, r, q) => m.grid[r][q] > 60 || !!(m.odd && m.odd[r] && m.odd[r][q / sub | 0]?.[0] && q % sub === 0); let both = 0, any = 0;
        // a snare and a clap are easily taken for each other: the part says which one it is
        for (const [r, o] of [['snare', 'clap'], ['clap', 'snare']]) if (plays(r) && !plays(o)) { own.grid[r] = own.grid[r].map((v, q) => v || (own.grid[o][q] ? LEVEL[r] : 0)); silence(own, [o]); }
        for (const r of ['kick', 'snare', 'clap', 'rim', 'tomh', 'toml']) for (let q = 0; q < steps; q++) { const a = on(due, r, q), b = on(own, r, q); both += a && b; any += a || b; }
        // the crash of a new part doesn't belong in a loop, and the congas keep their own pattern
        if (any && both >= any * .75) { silence(own, ['crash', ...HANDSET, ...ROWS.filter(r => !plays(r))]); // no new drum comes in halfway through a loop
          for (const r of HANDSET) { own.grid[r] = due.grid[r]; if (due.odd && due.odd[r]) (own.odd = own.odd || {})[r] = due.odd[r]; }
          // cymbals are easily missed in a single bar, and a hole in them sounds like a slip
          const C = ['hat', 'open', 'ride', 'shaker', 'tamb'], rings = (m, q) => C.some(r => m.grid[r][q] || m.odd && m.odd[r] && m.odd[r][q / sub | 0]?.[0] && q % sub === 0); let kept = 0, all = 0; for (let q = 0; q < steps; q++) { const a = rings(due, q), b = rings(own, q); kept += a && b; all += a || b; }
          if (kept < all * .75) { silence(own, C); for (const r of C) { own.grid[r] = due.grid[r]; if (due.odd && due.odd[r]) (own.odd = own.odd || {})[r] = due.odd[r]; } } next = own; }
      }
      list = [...all, [next, 0]];
    }
    const out = { ...rest, ...chain(list, sub, meter), doubt: {}, edited: true }; for (const r in doubt || {}) { const l = doubt[r].filter(i => i < out.bars * steps); if (l.length) out.doubt[r] = l; } return out;
  }
  // Gives a main part all its bars. It is still the song's own, unless it was edited before.
  const filled = (m, song, sub, meter) => { const was = m.edited; while (m.bars < MOST) m = lengthen(m, 1, song, sub, meter); m = { ...m }; if (!was) delete m.edited; return m; };
  const long = (sections, song, sub, meter) => { for (const c of 'ABCD') if (sections['Main ' + c]) sections['Main ' + c] = filled(sections['Main ' + c], song, sub, meter); return sections; };
  /* The conga player plays on while the drummer rolls. They leave out the break and the last hit, and are in an opening or a
     close only if the song has them there. */
  function under(sections, swaps, main, steps) {
    const put = (m, h, to, bar) => { for (const r of HANDSET) for (let s = 0; s < m.grid.kick.length; s++) m.grid[r][s] = s < to ? loud(r, h && h[r][(bar * steps + s) % (steps * 2)]) : 0; if (h && triple(m.grid)) for (const r of HANDSET) for (let s = 2; s < m.grid.kick.length; s += 4) { const g = m.grid[r]; g[s + 1] = Math.max(g[s], g[s + 1]); g[s] = 0; } /* congas swing along in triplets */ }, all = m => m.grid.kick.length;
    // The congas come in with the beat and stay in to the end: under every main part and every fill, up to the last bar of the ending. The intro and the break do without them.
    for (const c of 'ABCD') { put(sections['Main ' + c], main, 1e9, 0); put(sections['Fill In ' + c + c], main, 1e9, 1); } for (const m of swaps.fill) put(m, main, 1e9, 1);
    for (const m of [sections['Fill In BA'], sections['Intro A'], ...swaps.brk, ...swaps.intro]) put(m, null, 0, 0); for (const m of [sections['Ending A'], ...swaps.ending]) put(m, main, all(m) - steps, 0);
  }
  // One stretch of the song exactly as played, for picking a part by hand.
  function piece(song, from, n, toms) { const list = []; for (let i = 0; i < n; i++) { const b = song.bars[Math.min(song.bars.length - 1, from + i)]; list.push(b.three ? { ...b.soft, three: true } : b.soft); } const m = { grid: toGrid(list, song.steps, toms !== false) }; if (list.some(b => b.three)) unmark(m, 4); return m; }
  const take = (...a) => piece(...a).grid;

  /* Two feels at once. A part keeps one grid, but any drum may play single beats in another feel: section.odd[drum][beat] then
     holds that beat's evenly spaced hits (3 for a triplet, 4 for straight sixteenths), and its cells in the grid stay empty. */
  const beatOf = (s, r, b, sub) => (s.odd && s.odd[r] && s.odd[r][b]) || Array.from({ length: sub }, (_, k) => (s.grid[r] || [])[b * sub + k] || 0);
  // Every hit of a drum, with its place in beats. Only the grid swings: a beat with a feel of its own is played as it is.
  function hitsOf(s, r, sub, swing = 0) {
    const out = [], g = s.grid[r] || []; for (let i = 0; i < g.length; i++) if (g[i]) out.push({ at: (i + (i % 2 && sub !== 3 ? swing : 0)) / sub, v: g[i], i });
    const o = s.odd && s.odd[r]; for (const b in o || {}) o[b].forEach((v, k) => { if (v) out.push({ at: +b + k / o[b].length, v, beat: +b, k }); }); return out.sort((a, b) => a.at - b.at);
  }
  // A beat's hits on another number of steps: each goes to the nearest one, and a beat with every step played stays full.
  function moved(l, n) { const out = new Array(n).fill(0); if (l.every(Boolean)) return out.map((_, k) => l[Math.min(l.length - 1, Math.round(k * l.length / n))]); l.forEach((v, k) => { const q = Math.min(n - 1, Math.round(k * n / l.length)); out[q] = Math.max(out[q], v); }); return out; }
  // Lays a beat down as it is: in the grid when it has the grid's feel, or no more than its first hit, and beside it otherwise.
  function lay(s, r, b, l, sub, stay) {
    const plain = l.length === sub || !stay && !l.some((v, k) => v && k); for (let k = 0; k < sub; k++) s.grid[r][b * sub + k] = plain ? (l.length === sub ? l[k] : k ? 0 : l[0]) : 0;
    if (!plain) { s.odd = s.odd || {}; (s.odd[r] = s.odd[r] || {})[b] = l.slice(); } else if (s.odd && s.odd[r]) { delete s.odd[r][b]; if (!Object.keys(s.odd[r]).length) delete s.odd[r]; if (!Object.keys(s.odd).length) delete s.odd; }
  }
  // Gives one beat of a drum another feel, or the grid's own again.
  const turnBeat = (s, r, b, n, sub) => { const l = beatOf(s, r, b, sub); if (l.length !== n) lay(s, r, b, moved(l, n), sub, true); };
  // The same part, hit for hit, on a grid with `n` steps to the beat.
  function recast(s, sub, n) {
    const beats = s.grid.kick.length / sub, out = { ...s, grid: blank(beats * n), doubt: {} }; delete out.odd; for (const r of ROWS) for (let b = 0; b < beats; b++) { const l = beatOf(s, r, b, sub); if (l.some(Boolean)) lay(out, r, b, l, n); }
    if (s.land) { const l = beatOf(s, 'crash', beats - 1, sub), v = l[l.length - 1]; if (v) { lay(out, 'crash', beats - 1, new Array(n).fill(0), n); out.grid.crash[beats * n - 1] = v; } }
    for (const r in s.doubt || {}) { const l = s.doubt[r].filter(i => i % sub === 0 || sub === n).map(i => i / sub * n); if (l.length) out.doubt[r] = l; } return out;
  }

  root.BeatEngine = { MOST, ends, stretch, lengthen, filled, long, notes: hitsOf, turn: turnBeat, recast, VIEW, views, look, turns, airy, footing, husk, single, ROWS, TOMS, CH, LEVEL, listen, hear, arrange, take, piece, blank, finish, ramp, tune, TIMES, guessTime, tempoCurve, followBeats, chances, handsOf, SR, HOP, FPS, NB, NF, EDGES, spectrum, onsetEnvelope, tempoCandidates, trackBeats, straighten };
})(typeof globalThis !== 'undefined' ? globalThis : self);
if (typeof module !== 'undefined') module.exports = globalThis.BeatEngine;
