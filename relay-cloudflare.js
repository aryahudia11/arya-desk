// Relay Arya Trading Desk: data futures USDT Perpetual dari Bybit, diubah ke format Binance.
// Binance memblokir server Cloudflare, Bybit tidak. Hanya data harga publik, tanpa login.
const B = 'https://api.bybit.com';
const CORS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': '*'};
const IV = {'1m': '1', '3m': '3', '5m': '5', '15m': '15', '30m': '30', '1h': '60', '2h': '120', '4h': '240', '6h': '360', '12h': '720', '1d': 'D', '1w': 'W'};
const MS = {'1': 6e4, '3': 18e4, '5': 3e5, '15': 9e5, '30': 18e5, '60': 36e5, '120': 72e5, '240': 144e5, '360': 216e5, '720': 432e5, 'D': 864e5, 'W': 6048e5};
const PER = {'5m': '5min', '15m': '15min', '30m': '30min', '1h': '1h', '4h': '4h', '1d': '1d'};

const json = (d, status = 200) => new Response(JSON.stringify(d), {status, headers: {...CORS, 'content-type': 'application/json'}});
async function by(path, ttl = 10) {
  let last = '';
  for (let a = 0; a < 4; a++) {
    try {
      const host = a % 2 ? 'https://api.bytick.com' : B; // domain resmi kedua Bybit
      const r = await fetch(host + path, {cf: {cacheTtlByStatus: {'200-299': ttl, '300-599': 0}, cacheEverything: true}});
      const t = await r.text();
      let j; try { j = JSON.parse(t); } catch (e) { throw new Error('HTTP ' + r.status + ' ' + t.slice(0, 60)); }
      if (j.retCode === 0) return j.result;
      last = j.retMsg || ('retCode ' + j.retCode);
      if (!/too many|frequen|limit|10006|10018/i.test(last + j.retCode)) throw new Error(last);
    } catch (e) { last = e.message; if (/Invalid|not exist|symbol/i.test(last)) break; }
    await new Promise(r => setTimeout(r, 400 * (a + 1)));
  }
  throw new Error(last || 'Bybit error');
}
async function tickers(ttl = 10) { return (await by('/v5/market/tickers?category=linear', ttl)).list.filter(t => t.symbol.endsWith('USDT')); }
async function instruments() {
  let out = [], cursor = '';
  for (let i = 0; i < 5; i++) {
    const r = await by('/v5/market/instruments-info?category=linear&limit=1000' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''), 600);
    out = out.concat(r.list); cursor = r.nextPageCursor; if (!cursor) break;
  }
  return out.filter(s => s.quoteCoin === 'USDT' && s.contractType === 'LinearPerpetual' && s.status === 'Trading');
}
async function klines(symbol, interval, limit) {
  const iv = IV[interval] || '60', ms = MS[iv];
  const r = await by(`/v5/market/kline?category=linear&symbol=${symbol}&interval=${iv}&limit=${Math.min(+limit || 500, 1000)}`, 20);
  return r.list.slice().reverse().map(k => [+k[0], k[1], k[2], k[3], k[4], k[5], +k[0] + ms - 1, k[6], 0, '0', '0', '0']);
}

// Cadangan: OKX USDT Perpetual (SWAP), diubah ke format Binance.
const OKX = 'https://www.okx.com';
const OBAR = {'15m': '15m', '30m': '30m', '1h': '1H', '2h': '2H', '4h': '4H', '1d': '1Dutc', '1w': '1Wutc'};
async function okxKlines(symbol, interval, limit) {
  const mm = symbol.match(/^(1000+)(.+)USDT$/), f = mm ? +mm[1] : 1, inst = (mm ? mm[2] : symbol.replace(/USDT$/, '')) + '-USDT-SWAP', bar = OBAR[interval] || '1H', want = Math.min(+limit || 300, 1000);
  let out = [], after = '';
  for (let i = 0; i < 5 && out.length < want; i++) {
    let j, last = '';
    for (let a = 0; a < 5; a++) {
      const r = await fetch(`${OKX}/api/v5/market/candles?instId=${inst}&bar=${bar}&limit=300${after ? '&after=' + after : ''}`, {cf: {cacheTtl: 20, cacheEverything: true}});
      try { j = JSON.parse(await r.text()); } catch (e) { j = null; last = 'OKX HTTP ' + r.status; }
      if (j && j.code === '0') break;
      if (j) last = 'OKX: ' + (j.msg || j.code);
      if (j && /exist|instId|51001/i.test(last)) throw new Error(last);
      j = null; await new Promise(r => setTimeout(r, (/many|50011/i.test(last) ? 1200 : 500) * (a + 1)));
    }
    if (!j) throw new Error(last || 'OKX error');
    if (!j.data.length) break;
    out = out.concat(j.data); after = j.data[j.data.length - 1][0];
  }
  if (!out.length) throw new Error('OKX: koin tidak ada');
  const ms = {'15m': 9e5, '30m': 18e5, '1H': 36e5, '2H': 72e5, '4H': 144e5, '1Dutc': 864e5, '1Wutc': 6048e5}[bar];
  return out.slice(0, want).reverse().map(k => [+k[0], String(k[1] * f), String(k[2] * f), String(k[3] * f), String(k[4] * f), k[5], +k[0] + ms - 1, k[7], 0, '0', '0', '0']);
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') return new Response(null, {headers: CORS});
    const u = new URL(request.url), p = u.pathname, q = u.searchParams, sym = q.get('symbol');
    try {
      if (p === '/fapi/v1/time') return json({serverTime: Date.now(), source: 'bybit', okx: true});
      if (p === '/fapi/v1/exchangeInfo') {
        const l = await instruments();
        return json({symbols: l.map(s => ({symbol: s.symbol, baseAsset: s.baseCoin, quoteAsset: 'USDT', contractType: 'PERPETUAL', status: 'TRADING', underlyingType: 'COIN', underlyingSubType: [], onboardDate: +s.launchTime || 0}))});
      }
      if (p === '/fapi/v1/fundingInfo') {
        const l = await instruments();
        return json(l.map(s => ({symbol: s.symbol, fundingIntervalHours: (+s.fundingInterval || 480) / 60})));
      }
      if (p === '/okx/klines') return json(await okxKlines(sym, q.get('interval'), q.get('limit')));
      if (p === '/fapi/v1/klines') return json(await klines(sym, q.get('interval'), q.get('limit')));
      if (p === '/fapi/v1/ticker/24hr' || p === '/fapi/v1/premiumIndex' || p === '/fapi/v1/ticker/price') {
        let l = await tickers();
        if (sym) l = l.filter(t => t.symbol === sym);
        const m = t => p.endsWith('24hr') ? {symbol: t.symbol, lastPrice: t.lastPrice, priceChangePercent: String((+t.price24hPcnt || 0) * 100), quoteVolume: t.turnover24h, volume: t.volume24h, highPrice: t.highPrice24h, lowPrice: t.lowPrice24h}
          : p.endsWith('premiumIndex') ? {symbol: t.symbol, markPrice: t.markPrice, lastFundingRate: t.fundingRate || '0', nextFundingTime: +t.nextFundingTime || 0}
          : {symbol: t.symbol, price: t.lastPrice};
        if (sym) return l.length ? json(m(l[0])) : json({code: -1121, msg: 'Invalid symbol'}, 400);
        return json(l.map(m));
      }
      if (p === '/futures/data/openInterestHist') {
        const per = PER[q.get('period')] || '1h', lim = Math.min(+q.get('limit') || 30, 200);
        const [oi, kl] = await Promise.all([by(`/v5/market/open-interest?category=linear&symbol=${sym}&intervalTime=${per}&limit=${lim}`, 60), klines(sym, q.get('period') || '1h', lim + 2)]);
        const px = new Map(kl.map(k => [k[0], +k[4]])), last = kl.length ? +kl[kl.length - 1][4] : 0;
        return json(oi.list.slice().reverse().map(x => ({symbol: sym, sumOpenInterest: x.openInterest, sumOpenInterestValue: String(+x.openInterest * (px.get(+x.timestamp) || last)), timestamp: +x.timestamp})));
      }
      if (p === '/futures/data/globalLongShortAccountRatio') {
        const per = PER[q.get('period')] || '1h', lim = Math.min(+q.get('limit') || 30, 500);
        const r = await by(`/v5/market/account-ratio?category=linear&symbol=${sym}&period=${per}&limit=${lim}`, 60);
        return json(r.list.slice().reverse().map(x => ({symbol: sym, longShortRatio: String(+x.buyRatio / (+x.sellRatio || 1)), longAccount: x.buyRatio, shortAccount: x.sellRatio, timestamp: +x.timestamp})));
      }
      return json({code: -1, msg: 'Tidak tersedia di relay Bybit'}, 404);
    } catch (e) {
      return json({code: -1, msg: String(e.message || e)}, 400);
    }
  }
};
