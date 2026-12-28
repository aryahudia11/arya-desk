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
  // ===== Setup pola seperti trade WIN Arya (CATI, SPK, FUSDT, FLOW, BTCDOM, CHIP) =====
  // Long: tren H1 naik dengan trendline naik → impuls kuat menembus resistance → pullback berbentuk flag/wedge
  // 18–36 jam turun ke titik temu zona SnR flip + trendline → entry saat garis atas pola ditembus. Short = cerminan.
  const NAMES_S = {'Bull flag': 'Bear flag', 'Falling wedge': 'Rising wedge', 'Ascending triangle': 'Descending triangle', 'Descending triangle': 'Ascending triangle', 'Symmetrical triangle': 'Symmetrical triangle', 'Rectangle (range)': 'Rectangle (range)'};
  const flagSetup = (k, side, a, z, st) => {
    const sg = side === 1 ? 1 : -1;
    const m = sg === 1 ? k : k.map(x => ({t: x.t, o: -x.o, h: -x.l, l: -x.h, c: -x.c}));
    const zm = z ? (sg === 1 ? {top: z.top, bot: z.bot} : {top: -z.bot, bot: -z.top}) : null;
    const L = m.length - 1, C = L - 1, back = 40;
    const res = {side, ok: false, valid: false, checks: [], score: 0};
    if (m.length < 120 || !a) return res;
    let P = Math.max(0, L - back);
    for (let i = P; i <= L; i++) if (m[i].h >= m[P].h) P = i;
    let S = Math.max(0, P - 30);
    for (let i = S; i <= P; i++) if (m[i].l <= m[S].l) S = i;
    const pole = m[P].h - m[S].l, impAtr = pole / a, flagBars = L - P;
    let minIdx = P; for (let i = P; i <= L; i++) if (m[i].l < m[minIdx].l) minIdx = i;
    const minLow = m[minIdx].l, retr = pole > 0 ? (m[P].h - minLow) / pole : 1;
    let prevHigh = -Infinity; for (let i = Math.max(0, S - 80); i < S; i++) prevHigh = Math.max(prevHigh, m[i].h);
    const bos = m[P].h > prevHigh;
    // garis pola (regresi high & low sejak puncak)
    let pattern = 'Belum ada pola', fh = null, fl = null, upAt = () => m[L].h;
    const w = m.slice(P);
    if (w.length >= 5) {
      const fit = ys => { const n = ys.length, xm = (n - 1) / 2, ym = ys.reduce((p, q) => p + q, 0) / n; let nu = 0, de = 0; ys.forEach((y, i) => { nu += (i - xm) * (y - ym); de += (i - xm) ** 2; }); const sl = nu / de; return {sl, b: ym - sl * xm}; };
      fh = fit(w.map(x => x.h)); fl = fit(w.map(x => x.l));
      const sH = fh.sl / a, sL = fl.sl / a, f = 0.025, fH = Math.abs(sH) < f, fL = Math.abs(sL) < f;
      if (fH && fL) pattern = 'Rectangle (range)';
      else if (sH < 0 && sL < 0) pattern = sH < sL - f ? 'Falling wedge' : 'Bull flag';
      else if (fH && sL > 0) pattern = 'Ascending triangle';
      else if (sH < 0 && sL > 0) pattern = 'Symmetrical triangle';
      else if (sH < 0 && fL) pattern = 'Descending triangle';
      else pattern = sg === 1 ? 'Naik lanjut (belum pullback)' : 'Turun lanjut (belum pullback)';
      upAt = i => fh.b + fh.sl * (i - P);
    } else pattern = flagBars <= 1 ? (sg === 1 ? 'Masih impuls naik' : 'Masih impuls turun') : 'Baru mulai';
    const goodNames = ['Bull flag', 'Falling wedge', 'Symmetrical triangle', 'Ascending triangle', 'Rectangle (range)'];
    const valid = goodNames.includes(pattern) && impAtr >= 3 && retr <= 0.7;
    const dur = flagBars >= 18 && flagBars <= 36 ? 'ok' : flagBars >= 10 && flagBars < 18 ? 'hampir' : flagBars > 36 ? 'lama' : 'baru';
    // trendline: dua swing low naik terakhir (jarak ≥ 8 candle)
    const lows = swings(m, 3, 3).filter(p => p.type === 'L' && p.i <= L - 2);
    let tl = null;
    for (let x = lows.length - 1; x > 0 && !tl; x--) for (let y = x - 1; y >= 0; y--) { if (lows[x].i - lows[y].i >= 8 && lows[y].p < lows[x].p) { tl = {i1: lows[y].i, p1: lows[y].p, i2: lows[x].i, p2: lows[x].p}; break; } if (lows[y].p >= lows[x].p) break; }
    const tlAt = i => tl ? tl.p1 + (tl.p2 - tl.p1) / (tl.i2 - tl.i1) * (i - tl.i1) : null;
    const tlDist = tl ? (minLow - tlAt(minIdx)) / a : null;
    const tlOk = !!tl && tlDist >= -0.8 && tlDist <= 1.2 && m[C].c >= tlAt(C) - 0.3 * a;
    const zoneOk = !!zm && minLow <= zm.top + 0.8 * a && minLow >= zm.bot - 0.8 * a;
    const breakout = fh ? m[C].c > upAt(C) + 0.05 * a : false;
    // rencana
    const entry = breakout ? m[C].c : Math.max(upAt(L + 1), m[L].c);
    const slBase = Math.min(minLow, zoneOk ? zm.bot : Infinity, tlOk ? tlAt(L) : Infinity);
    const sl = slBase - 0.25 * a, risk = entry - sl;
    const highs = swings(m, 3, 3).filter(p => p.type === 'H' && p.p > entry).map(p => p.p).sort((x, y) => x - y);
    const cands = [m[P].h, ...highs, entry + pole].filter(v => v > entry).sort((x, y) => x - y);
    let tp = cands.find(v => (v - entry) / risk >= 3), proj = false;
    if (tp == null) { tp = entry + 3 * risk; proj = true; }
    const rr = risk > 0 ? (tp - entry) / risk : 0;
    const un = v => v == null ? null : v * sg;
    const realName = sg === 1 ? pattern : (NAMES_S[pattern] || pattern);
    const isL = sg === 1;
    const chk = (key, label, ok, detail, pts, part = 0) => ({key, label, ok, detail, pts: ok === true ? pts : ok === 'part' ? part : 0, max: pts});
    // struktur dinilai dari swing sampai puncak impuls (pullback flag sendiri membuat lower low kecil, jangan dihitung)
    const stPre = structure(m.slice(0, Math.min(m.length, P + 4)), 3);
    const preTxt = sg === 1 ? stPre.s : stPre.s.replace('Naik', 'TURUN').replace('Turun', 'Naik').replace('TURUN', 'Turun');
    const stOk = stPre.dir === 1 ? (stPre.strong ? true : 'part') : (st && st.dir === side ? (st.strong ? true : 'part') : false);
    res.stPre = {dir: stPre.dir * sg, strong: stPre.strong, s: preTxt};
    res.checks = [
      chk('st', isL ? 'Struktur H1: 2 HH + 2 HL' : 'Struktur H1: 2 LH + 2 LL', stOk, `sebelum pullback: ${preTxt}${st ? ' · sekarang: ' + st.s : ''}`, 15, 8),
      chk('imp', isL ? 'Impuls kuat menembus resistance' : 'Impuls kuat menembus support', impAtr >= 3 && bos ? true : impAtr >= 3 ? 'part' : false, `${impAtr.toFixed(1)}× ATR dalam ${P - S} jam${bos ? ', tembus high/low sebelumnya' : ', belum tembus level penting'}`, 10, 5),
      chk('pat', 'Bentuk pola kompresi', valid ? true : false, `${realName}${valid ? '' : retr > 0.7 ? ' · pullback terlalu dalam' : ''}`, 15),
      chk('dur', 'Durasi kompresi 18–36 jam', dur === 'ok' ? true : dur === 'hampir' ? 'part' : false, `${flagBars} jam sejak ${isL ? 'puncak' : 'lembah'} impuls${dur === 'lama' ? ' (terlalu lama)' : dur === 'baru' ? ' (baru mulai)' : ''}`, 15, 7),
      chk('ret', 'Pullback tidak terlalu dalam (≤ 61,8%)', retr <= 0.618 ? true : retr <= 0.7 ? 'part' : false, `turun ${(retr * 100).toFixed(0)}% dari tinggi impuls`, 5, 2),
      chk('zone', isL ? 'Menyentuh zona SnR flip (demand)' : 'Menyentuh zona SnR flip (supply)', zoneOk, zm ? `zona ${un(sg === 1 ? zm.bot : -zm.top).toPrecision(5)}–${un(sg === 1 ? zm.top : -zm.bot).toPrecision(5)}` : 'tidak ada zona', 15),
      chk('tl', isL ? 'Menyentuh trendline naik' : 'Menyentuh trendline turun', tlOk, tl ? `jarak ${tlDist.toFixed(2)} ATR dari trendline` : 'trendline belum terbentuk', 10),
      chk('brk', 'Trigger: tembus garis pola (candle close)', breakout, breakout ? 'sudah break, cari retest/entry' : `tunggu close ${isL ? 'di atas' : 'di bawah'} ${un(upAt(L + 1)).toPrecision(5)}`, 5),
      chk('rr', 'RR ≥ 3', rr >= 3, `RR ${rr.toFixed(2)}${proj ? ' (target proyeksi)' : ''}`, 10)
    ];
    res.score = res.checks.reduce((p, c) => p + c.pts, 0);
    Object.assign(res, {valid, ok: valid && dur === 'ok', pattern: realName, flagBars, dur, impAtr, retr, bos, breakout, zoneOk, tlOk, P, S,
      lines: fh ? {i0: P, i1: L, h0: un(fh.b), h1: un(fh.b + fh.sl * (L - P)), l0: un(fl.b), l1: un(fl.b + fl.sl * (L - P))} : null,
      tl: tl ? {i1: tl.i1, p1: un(tl.p1), i2: L + 6, p2: un(tlAt(L + 6))} : null,
      plan: {entry: un(entry), sl: un(sl), tp: un(tp), rr, proj, slPct: risk / Math.abs(entry) * 100, waitBreak: !breakout}});
    return res;
  };
  const analyze = (k1, k4, opt = {}) => {
    const stTF = opt.tf === '4h' ? 4 : 1;
    const kS = stTF === 4 ? (k4 || agg(k1, 4)) : k1;
    const k2 = agg(k1, 2), kA4 = k4 || agg(k1, 4);
    const a = atr(kS) || (kS[kS.length - 1].c * 0.01);
    const st3 = structure(kS), st5 = structure(kS, 5), stH4 = structure(kA4, 2);
    const st = st5.dir !== 0 ? st5 : st3;
    const t1 = trendEMA(k1), t2 = trendEMA(k2), t4 = trendEMA(kA4);
    // arah: struktur besar → EMA H2 → kalau masih ragu, coba pola long & short lalu ambil yang lebih lengkap
    let side = st.dir !== 0 ? st.dir : (t2.up === true ? 1 : t2.up === false ? -1 : 0);
    const tryS = sd => { const zz = zoneFor(kS, st.piv, a, sd); return {sd, z: zz, fs: flagSetup(kS, sd, a, zz, st)}; };
    let best = side ? tryS(side) : null;
    if (!side || !best.fs.valid) {
      const alt = [1, -1].filter(x => !best || x !== best.sd).map(tryS);
      for (const c of alt) if (!best || (c.fs.valid && !best.fs.valid) || (c.fs.valid === best.fs.valid && c.fs.score > best.fs.score + 15)) best = c;
    }
    side = best ? best.sd : 0;
    const z = best ? best.z : null, fs = best ? best.fs : {checks: [], score: 0, valid: false, ok: false, pattern: '–', flagBars: 0};
    const zs = side ? zoneStatus(kS, z, a, side) : {txt: 'Sideways', code: 'none'};
    const pb = side ? pullback(kS, side) : {ok: false};
    const pl = side ? (fs.valid ? fs.plan : plan(kS, st, z, a, side)) : null;
    const cp = {bars: fs.flagBars || 0, pattern: fs.pattern || '–', ok: !!fs.ok, valid: !!fs.valid, lines: fs.lines};
    let sc = fs.score || 0; const why = (fs.checks || []).filter(c => c.pts > 0).map(c => c.label);
    const pen = [];
    if (side) {
      if (t2.up != null && t2.up !== (side === 1)) { sc -= 10; pen.push('EMA50/200 H2 berlawanan (−10)'); }
      if (stH4.dir === -side) { sc -= 5; pen.push('Struktur H4 berlawanan (−5)'); }
      if (Math.abs(t1.d21 || 0) > 8) { sc -= 10; pen.push('Harga terlalu jauh dari EMA21 (−10)'); }
      if (zs.code === 'broken') { sc = Math.min(sc, 40); pen.push('Zona sudah jebol (maks 40)'); }
    }
    sc = Math.max(0, Math.min(100, Math.round(sc)));
    const grade = sc >= 90 ? 'A+' : sc >= 80 ? 'A' : sc >= 70 ? 'B' : sc >= 55 ? 'C' : '–';
    let sig = 'skip';
    const trendOk = side && (st.dir === side || (fs.stPre && fs.stPre.dir === side && fs.valid));
    if (trendOk) {
      if (sc >= 80 && fs.ok && (fs.zoneOk || fs.tlOk) && pl && pl.rr >= 3 && fs.breakout) sig = 'entry';
      else if (sc >= 65 && fs.valid && fs.flagBars >= 10 && (fs.zoneOk || fs.tlOk)) sig = 'siap';
      else if (sc >= 50) sig = 'pantau';
    }
    const S = side === 1 ? 'LONG' : 'SHORT';
    const rec = sig === 'entry' ? {act: S, txt: `${S}: pola ${fs.pattern} ${fs.flagBars} jam sudah break di ${fs.zoneOk ? 'zona SnR' : ''}${fs.zoneOk && fs.tlOk ? ' + ' : ''}${fs.tlOk ? 'trendline' : ''}. Cek retest lalu entry sesuai rencana.`}
      : sig === 'siap' ? {act: 'SIAP ' + S, txt: `Siapkan ${S}: pola ${fs.pattern} ${fs.flagBars} jam di area konfluensi. Pasang alert di garis pola, entry setelah candle H1 close menembus.`}
      : sig === 'pantau' ? {act: 'PANTAU', txt: `Tren ${side === 1 ? 'naik' : 'turun'}, tapi pola belum lengkap. Masukkan watchlist, belum entry.`}
      : {act: 'TUNGGU', txt: side ? 'Belum ada setup sesuai pola WIN. Lewati.' : 'Struktur sideways, lewati.'};
    const stView = side && fs.valid && fs.stPre && fs.stPre.dir === side && st.dir !== side ? {s: fs.stPre.s + ' · pullback', dir: side, strong: fs.stPre.strong} : {s: st.s, dir: st.dir, strong: st.strong};
    return {side, st: {s: stView.s, dir: stView.dir, strong: stView.strong, brk: st.brk, highs: st.highs, lows: st.lows, since: st.since},
      st4: {s: stH4.s, dir: stH4.dir}, t1, t2, t4, atr: a, atrPct: a / t1.c * 100, z, zs, pb: {ok: pb.ok, bars: pb.bars}, fs, cp, pl, score: sc, grade, sig, why, pen, rec};
  };
  root.AD = {ema, atr, agg, swings, structure, zoneFor, zoneStatus, pullback, compression, flagSetup, plan, pearson, rets, trendEMA, analyze};
  if (typeof module !== 'undefined') module.exports = root.AD;
})(typeof window !== 'undefined' ? window : globalThis);
