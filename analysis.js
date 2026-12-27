/* Arya Trading Desk — mesin analisa (tanpa tampilan).
   Semua fungsi menerima candle: [{t, o, h, l, c, v}] urut dari lama ke baru.
   Candle terakhir dianggap masih berjalan (belum close). */
(function (root) {
  const ema = (v, n) => {
    const out = new Array(v.length).fill(null);
    if (v.length < n) return out;
    let s = 0; for (let i = 0; i < n; i++) s += v[i];
    let e = s / n; out[n - 1] = e; const a = 2 / (n + 1);
    for (let i = n; i < v.length; i++) { e = v[i] * a + e * (1 - a); out[i] = e; }
    return out;
  };
  const atr = (k, n = 14) => {
    if (k.length < n + 2) return null;
    let s = 0;
    for (let i = k.length - n - 1; i < k.length - 1; i++) {
      const p = k[i - 1] ? k[i - 1].c : k[i].o;
      s += Math.max(k[i].h - k[i].l, Math.abs(k[i].h - p), Math.abs(k[i].l - p));
    }
    return s / n;
  };
  // Gabungkan candle 1 jam menjadi 2 jam / 4 jam (selaras dengan jam UTC seperti Binance).
  const agg = (k, hours) => {
    const ms = hours * 3600e3, out = [];
    let cur = null;
    for (const x of k) {
      const g = Math.floor(x.t / ms) * ms;
      if (!cur || cur.t !== g) { if (cur) out.push(cur); cur = {t: g, o: x.o, h: x.h, l: x.l, c: x.c, v: x.v, n: 1}; }
      else { cur.h = Math.max(cur.h, x.h); cur.l = Math.min(cur.l, x.l); cur.c = x.c; cur.v += x.v; cur.n++; }
    }
    if (cur) out.push(cur);
    if (out.length && out[0].n < hours) out.shift();
    return out;
  };
  // Titik swing (fraktal): high/low tertinggi/terendah dibanding L candle kiri dan R candle kanan. Hanya candle yang sudah close.
  const swings = (k, L = 3, R = 3) => {
    const end = k.length - 1, raw = [];
    for (let i = L; i < end - R + 1 && i < end; i++) {
      let hi = true, lo = true;
      for (let j = i - L; j <= i + R; j++) { if (j === i || j >= end) continue; if (j < i ? k[j].h > k[i].h : k[j].h >= k[i].h) hi = false; if (j < i ? k[j].l < k[i].l : k[j].l <= k[i].l) lo = false; }
      if (hi) raw.push({i, type: 'H', p: k[i].h, t: k[i].t});
      if (lo) raw.push({i, type: 'L', p: k[i].l, t: k[i].t});
    }
    // rapikan: harus selang-seling H, L, H, L (ambil yang paling ekstrem)
    const out = [];
    for (const s of raw) {
      const last = out[out.length - 1];
      if (last && last.type === s.type) { if ((s.type === 'H' && s.p > last.p) || (s.type === 'L' && s.p < last.p)) out[out.length - 1] = s; }
      else out.push(s);
    }
    return out;
  };
  const structure = (k, L = 3) => {
    const piv = swings(k, L, L), H = piv.filter(p => p.type === 'H'), Lw = piv.filter(p => p.type === 'L');
    const c = k[k.length - 1].c, h = H.slice(-3), l = Lw.slice(-3);
    const inc = a => a.length >= 2 && a[a.length - 1].p > a[a.length - 2].p, dec = a => a.length >= 2 && a[a.length - 1].p < a[a.length - 2].p;
    const inc2 = a => a.length >= 3 && a[2].p > a[1].p && a[1].p > a[0].p, dec2 = a => a.length >= 3 && a[2].p < a[1].p && a[1].p < a[0].p;
    const lastH = H[H.length - 1] || null, lastL = Lw[Lw.length - 1] || null;
    let s = 'Sideways', dir = 0, strong = false, brk = '';
    if (inc2(h) && inc2(l)) { s = 'Naik kuat'; dir = 1; strong = true; }
    else if (inc(h) && inc(l)) { s = 'Naik'; dir = 1; }
    else if (dec2(h) && dec2(l)) { s = 'Turun kuat'; dir = -1; strong = true; }
    else if (dec(h) && dec(l)) { s = 'Turun'; dir = -1; }
    // CHoCH: struktur naik tapi close di bawah low terakhir (atau sebaliknya)
    if (dir === 1 && lastL && c < lastL.p) { s = 'Transisi ↓'; brk = 'CHoCH ↓'; dir = 0; strong = false; }
    else if (dir === -1 && lastH && c > lastH.p) { s = 'Transisi ↑'; brk = 'CHoCH ↑'; dir = 0; strong = false; }
    else if (dir === 1 && lastH && c > lastH.p) brk = 'BOS ↑';
    else if (dir === -1 && lastL && c < lastL.p) brk = 'BOS ↓';
    const since = piv.length >= 4 ? piv[piv.length - 4].t : piv.length ? piv[0].t : null;
    return {s, dir, strong, brk, piv, lastH, lastL, highs: h.map(x => x.p), lows: l.map(x => x.p), since};
  };
  // Zona demand (long) atau supply (short) terdekat: bekas resistance/support yang sudah ditembus (flip), atau HL/LH terakhir.
  const zoneFor = (k, piv, a, side) => {
    const c = k[k.length - 1].c, cand = [];
    if (side === 1) {
      piv.filter(p => p.type === 'H').forEach(p => {
        if (p.p >= c + 0.15 * a) return;
        const after = k.slice(p.i + 1, k.length - 1);
        if (!after.some(x => x.c > p.p)) return;
        const b = k[p.i];
        cand.push({top: p.p, bot: Math.min(p.p - 0.35 * a, Math.max(b.o, b.c)), kind: 'Flip', i: p.i});
      });
      const hl = piv.filter(p => p.type === 'L').pop();
      if (hl && hl.p < c) { const b = k[hl.i]; cand.push({top: Math.max(Math.min(b.o, b.c), hl.p + 0.35 * a), bot: hl.p, kind: 'HL', i: hl.i}); }
      cand.sort((x, y) => y.top - x.top);
    } else {
      piv.filter(p => p.type === 'L').forEach(p => {
        if (p.p <= c - 0.15 * a) return;
        const after = k.slice(p.i + 1, k.length - 1);
        if (!after.some(x => x.c < p.p)) return;
        const b = k[p.i];
        cand.push({bot: p.p, top: Math.max(p.p + 0.35 * a, Math.min(b.o, b.c)), kind: 'Flip', i: p.i});
      });
      const lh = piv.filter(p => p.type === 'H').pop();
      if (lh && lh.p > c) { const b = k[lh.i]; cand.push({bot: Math.min(Math.max(b.o, b.c), lh.p - 0.35 * a), top: lh.p, kind: 'LH', i: lh.i}); }
      cand.sort((x, y) => x.bot - y.bot);
    }
    const z = cand[0];
    if (!z) return null;
    // berapa kali zona sudah disentuh sejak terbentuk (fresh = belum pernah dites)
    let tests = 0, inZ = false;
    for (let i = z.i + 3; i < k.length - 1; i++) { const t = k[i].l <= z.top && k[i].h >= z.bot; if (t && !inZ) tests++; inZ = t; }
    z.tests = tests; z.fresh = tests <= 1;
    return z;
  };
  const zoneStatus = (k, z, a, side) => {
    if (!z) return {txt: 'Tidak ada zona', code: 'none', dist: null};
    const c = k[k.length - 1].c, rec = k.slice(-4), cl = k[k.length - 2];
    const word = side === 1 ? 'demand' : 'supply';
    const touched = rec.some(x => x.l <= z.top && x.h >= z.bot);
    const dist = side === 1 ? (c - z.top) / a : (z.bot - c) / a;
    const body = Math.abs(cl.c - cl.o), lowW = Math.min(cl.o, cl.c) - cl.l, upW = cl.h - Math.max(cl.o, cl.c);
    const rej = side === 1 ? (cl.c > cl.o || lowW > body * 0.8) && cl.c > z.bot : (cl.c < cl.o || upW > body * 0.8) && cl.c < z.top;
    if (side === 1 && c < z.bot - 0.2 * a) return {txt: 'Zona demand jebol', code: 'broken', dist};
    if (side === -1 && c > z.top + 0.2 * a) return {txt: 'Zona supply jebol', code: 'broken', dist};
    if (touched && dist <= 1 && rej) return {txt: `Di ${word} · rejection`, code: 'rej', dist};
    if (touched && dist <= 1) return {txt: `Di ${word}`, code: 'in', dist};
    if (touched) return {txt: `Sudah mantul dari ${word}`, code: 'left', dist};
    if (dist <= 1) return {txt: `Dekat ${word}`, code: 'near', dist};
    if (dist <= 2.5) return {txt: `Menuju ${word}`, code: 'toward', dist};
    return {txt: 'Jauh dari zona', code: 'far', dist};
  };
  // Pullback rapi: setelah puncak/lembah terakhir, high-nya makin turun (long) atau low makin naik (short), dan range menyempit.
  const pullback = (k, side) => {
    const n = 24, seg = k.slice(-n - 1, -1);
    if (seg.length < 12) return {ok: false, bars: 0};
    let ext = 0;
    seg.forEach((x, i) => { if (side === 1 ? x.h > seg[ext].h : x.l < seg[ext].l) ext = i; });
    const after = seg.slice(ext);
    if (after.length < 6) return {ok: false, bars: after.length};
    const ys = after.map(x => side === 1 ? x.h : x.l), m = ys.length, xm = (m - 1) / 2, ym = ys.reduce((s, v) => s + v, 0) / m;
    let num = 0, den = 0; ys.forEach((y, i) => { num += (i - xm) * (y - ym); den += (i - xm) ** 2; });
    const slope = num / den;
    const r1 = after.slice(-Math.ceil(m / 2)), r0 = after.slice(0, Math.floor(m / 2));
    const rng = a => Math.max(...a.map(x => x.h)) - Math.min(...a.map(x => x.l));
    const tight = rng(r1) <= rng(r0) * 1.05;
    const ok = (side === 1 ? slope < 0 : slope > 0) && tight;
    // garis tren pola (untuk digambar): dari candle ekstrem ke candle terakhir yang close
    return {ok, bars: m, from: {i: k.length - 1 - n + ext, p: ys[0]}, slope};
  };
  // Kompresi: candle sejak puncak (long) / lembah (short) terakhir sampai sekarang, lalu nama polanya dari kemiringan garis atas & bawah.
  const compression = (k, side, a, maxBars = 72) => {
    const L = k.length - 1, seg = k.slice(Math.max(0, L - maxBars), L);
    if (seg.length < 12 || !a) return {bars: 0, pattern: 'Belum ada', ok: false};
    let ext = 0;
    seg.forEach((x, i) => { if (side === 1 ? x.h >= seg[ext].h : x.l <= seg[ext].l) ext = i; });
    const w = seg.slice(ext), off = L - seg.length + ext;
    if (w.length < 6) return {bars: w.length, pattern: 'Baru mulai', ok: false};
    const fit = ys => { const m = ys.length, xm = (m - 1) / 2, ym = ys.reduce((p, q) => p + q, 0) / m; let nu = 0, de = 0; ys.forEach((y, i) => { nu += (i - xm) * (y - ym); de += (i - xm) ** 2; }); const sl = nu / de; return {sl, b: ym - sl * xm}; };
    const fh = fit(w.map(x => x.h)), fl = fit(w.map(x => x.l)), sH = fh.sl / a, sL = fl.sl / a, flat = 0.025;
    const rng = Math.max(...w.map(x => x.h)) - Math.min(...w.map(x => x.l)), half = Math.floor(w.length / 2);
    const r = q => Math.max(...q.map(x => x.h)) - Math.min(...q.map(x => x.l));
    const tight = r(w.slice(half)) <= r(w.slice(0, half)) * 1.1;
    let pattern;
    const fH = Math.abs(sH) < flat, fL = Math.abs(sL) < flat;
    if (fH && fL) pattern = 'Rectangle (range)';
    else if (side === 1) {
      if (sH < 0 && sL < 0) pattern = sH < sL - flat ? 'Falling wedge' : 'Bull flag';
      else if (fH && sL > 0) pattern = 'Ascending triangle';
      else if (sH < 0 && sL > 0) pattern = 'Symmetrical triangle';
      else if (sH < 0 && fL) pattern = 'Descending triangle';
      else pattern = 'Naik bertahap (bukan kompresi)';
    } else {
      if (sH > 0 && sL > 0) pattern = sL > sH + flat ? 'Rising wedge' : 'Bear flag';
      else if (fL && sH < 0) pattern = 'Descending triangle';
      else if (sH < 0 && sL > 0) pattern = 'Symmetrical triangle';
      else if (sL > 0 && fH) pattern = 'Ascending triangle';
      else pattern = 'Turun bertahap (bukan kompresi)';
    }
    const valid = !/bukan/.test(pattern);
    const ok = valid && w.length >= 18 && rng <= 8 * a && tight;
    return {bars: w.length, pattern, ok, valid, tight, rngAtr: rng / a,
      lines: {i0: off, i1: L - 1, h0: fh.b, h1: fh.b + fh.sl * (w.length - 1), l0: fl.b, l1: fl.b + fl.sl * (w.length - 1)}};
  };
  const plan = (k, st, z, a, side) => {
    if (!z) return null;
    const c = k[k.length - 1].c;
    let entry, sl, tps;
    if (side === 1) {
      entry = Math.min(c, z.top); sl = z.bot - 0.5 * a;
      tps = st.piv.filter(p => p.type === 'H' && p.p > entry).map(p => p.p).sort((x, y) => x - y);
    } else {
      entry = Math.max(c, z.bot); sl = z.top + 0.5 * a;
      tps = st.piv.filter(p => p.type === 'L' && p.p < entry).map(p => p.p).sort((x, y) => y - x);
    }
    const risk = Math.abs(entry - sl);
    if (!risk) return null;
    let tp = tps.find(p => Math.abs(p - entry) / risk >= 3) ?? tps[tps.length - 1], proj = false;
    if (tp == null) { tp = side === 1 ? entry + 3 * risk : entry - 3 * risk; proj = true; }
    const rr = Math.abs(tp - entry) / risk;
    return {entry, sl, tp, rr, proj, slPct: risk / entry * 100};
  };
  const pearson = (x, y) => {
    const n = Math.min(x.length, y.length); if (n < 10) return null;
    x = x.slice(-n); y = y.slice(-n);
    const mx = x.reduce((s, v) => s + v, 0) / n, my = y.reduce((s, v) => s + v, 0) / n;
    let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
    return {corr: sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0, beta: syy ? sxy / syy : 0};
  };
  const rets = k => { const r = []; for (let i = 1; i < k.length; i++) r.push(k[i].c / k[i - 1].c - 1); return r; };
  const trendEMA = k => {
    const c = k.map(x => x.c), e21 = ema(c, 21), e50 = ema(c, 50), e200 = ema(c, 200), L = c.length - 1;
    return {c: c[L], e21: e21[L], e50: e50[L], e200: e200[L], up: e200[L] != null ? e50[L] > e200[L] : null,
      d21: e21[L] ? (c[L] / e21[L] - 1) * 100 : null, d50: e50[L] ? (c[L] / e50[L] - 1) * 100 : null, d200: e200[L] ? (c[L] / e200[L] - 1) * 100 : null,
      slope21: e21[L] && e21[L - 5] ? (e21[L] / e21[L - 5] - 1) * 100 : null};
  };
  // Analisa lengkap satu koin untuk screener.
  // k1 = candle 1 jam (≥ 400), k4 = candle 4 jam (opsional, untuk EMA 200 H4).
  const analyze = (k1, k4, opt = {}) => {
    const stTF = opt.tf === '4h' ? 4 : 1;
    const kS = stTF === 4 ? (k4 || agg(k1, 4)) : k1;
    const k2 = agg(k1, 2), kA4 = k4 || agg(k1, 4);
    const a = atr(kS) || (kS[kS.length - 1].c * 0.01);
    const st = structure(kS), stH4 = structure(kA4, 2);
    const t1 = trendEMA(k1), t2 = trendEMA(k2), t4 = trendEMA(kA4);
    const side = st.dir !== 0 ? st.dir : (t2.up === true ? 1 : t2.up === false ? -1 : 0);
    const z = side ? zoneFor(kS, st.piv, a, side) : null;
    const zs = side ? zoneStatus(kS, z, a, side) : {txt: 'Sideways', code: 'none'};
    const pb = side ? pullback(kS, side) : {ok: false};
    const pl = side ? plan(kS, st, z, a, side) : null;
    const cp = side ? compression(kS, side, a) : {bars: 0, pattern: '–', ok: false};
    // skor 0-100
    let sc = 0; const why = [];
    const add = (v, t) => { sc += v; if (v > 0) why.push(t); };
    if (side) {
      add(st.dir === side ? (st.strong ? 20 : 12) : 0, st.strong ? (side === 1 ? '2 HH + 2 HL' : '2 LH + 2 LL') : 'Struktur searah');
      add(t2.up === (side === 1) ? 10 : 0, side === 1 ? 'EMA50 > EMA200 (H2)' : 'EMA50 < EMA200 (H2)');
      add(stH4.dir === side ? 5 : 0, 'Struktur H4 searah');
      add(t4.e200 != null && (side === 1 ? t4.c > t4.e200 : t4.c < t4.e200) ? 5 : 0, 'Di sisi benar EMA200 H4');
      add({rej: 20, in: 15, near: 10, toward: 4}[zs.code] || 0, zs.txt);
      add(z && z.fresh && ['rej', 'in', 'near'].includes(zs.code) ? 5 : 0, 'Zona fresh');
      add(cp.ok ? 25 : (cp.valid && cp.bars >= 12) ? 12 : pb.ok ? 6 : 0, cp.ok ? `Kompresi ${cp.pattern} ${cp.bars} jam` : 'Pullback menyempit');
      add(pl && pl.rr >= 3 ? 10 : 0, 'RR ≥ 3');
      if (zs.code === 'broken') sc = Math.min(sc, 40);
      if (Math.abs(t1.d21 || 0) > 8) sc -= 10;
    }
    sc = Math.max(0, Math.min(100, sc));
    const grade = sc >= 90 ? 'A+' : sc >= 80 ? 'A' : sc >= 70 ? 'B' : sc >= 55 ? 'C' : '–';
    let sig = 'skip';
    if (side && st.dir === side) {
      // fokus pola: Entry wajib kompresi rapi ≥ 18 jam (flag/wedge/triangle/range) di zona
      if (sc >= 80 && cp.ok && (zs.code === 'rej' || zs.code === 'in') && pl && pl.rr >= 3) sig = 'entry';
      else if (sc >= 60 && cp.valid && cp.bars >= 12 && ['rej', 'in', 'near', 'toward'].includes(zs.code)) sig = 'siap';
      else if (sc >= 50) sig = 'pantau';
    }
    return {side, st: {s: st.s, dir: st.dir, strong: st.strong, brk: st.brk, highs: st.highs, lows: st.lows, since: st.since},
      st4: {s: stH4.s, dir: stH4.dir}, t1, t2, t4, atr: a, atrPct: a / t1.c * 100, z, zs, pb: {ok: pb.ok, bars: pb.bars}, cp, pl, score: sc, grade, sig, why};
  };
  root.AD = {ema, atr, agg, swings, structure, zoneFor, zoneStatus, pullback, compression, plan, pearson, rets, trendEMA, analyze};
  if (typeof module !== 'undefined') module.exports = root.AD;
})(typeof window !== 'undefined' ? window : globalThis);
