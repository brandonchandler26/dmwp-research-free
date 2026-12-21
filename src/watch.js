/* ===== Watchlists: 80+ columns, saved views, live period returns ===== */

/* ---- date helpers (all calendar-based, like Morningstar/Koyfin: 1Y = same date last year) ---- */
const wd = {
  shift(ds, m = 0, y = 0) { // ds minus m months and y years, day clamped to month end
    const [Y, M, D] = ds.split('-').map(Number); let mm = (Y - y) * 12 + (M - 1) - m; const yy = Math.floor(mm / 12), m0 = mm - yy * 12;
    const last = new Date(Date.UTC(yy, m0 + 1, 0)).getUTCDate(); return `${yy}-${String(m0 + 1).padStart(2, '0')}-${String(Math.min(D, last)).padStart(2, '0')}`;
  },
  // index of the last bar strictly before ds (the "prior close" that anchors a period starting on ds)
  before(d, ds) { let lo = 0, hi = d.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (d[m] < ds) { r = m; lo = m + 1; } else hi = m - 1; } return r; },
  onOrBefore(d, ds) { let lo = 0, hi = d.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (d[m] <= ds) { r = m; lo = m + 1; } else hi = m - 1; } return r; },
  monday(ds) { const t = new Date(ds + 'T12:00:00Z'), k = (t.getUTCDay() + 6) % 7; t.setUTCDate(t.getUTCDate() - k); return t.toISOString().slice(0, 10); },
  years(a, b) { return (Date.parse(b) - Date.parse(a)) / (365.25 * 864e5); },
  etToday() { return new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }); }
};
const CREDIT = [['aaa', 'AAA'], ['aa', 'AA'], ['a', 'A'], ['bbb', 'BBB'], ['bb', 'BB'], ['b', 'B'], ['below_b', 'CCC']];
const SECTOR_NM = { realestate: 'Real Estate', consumer_cyclical: 'Cons. Cyclical', basic_materials: 'Materials', consumer_defensive: 'Cons. Defensive', technology: 'Technology', communication_services: 'Communication', financial_services: 'Financials', utilities: 'Utilities', industrials: 'Industrials', energy: 'Energy', healthcare: 'Health Care' };

/* ---- per-ticker analytics (cached for the session; live price folded in at read time) ---- */
const WLC = {};
async function wlCalc(t, bench) {
  const key = t + '|' + bench;
  if (WLC[key]) return WLC[key];
  const s = await prices(t); if (!s || s.c.length < 2) return (WLC[key] = null);
  const n = s.c.length, d = s.d, c = s.c, ac = s.ac, last = d[n - 1];
  const o = { s, n, last };
  // returns series (daily, total return)
  const r = new Array(n).fill(null); for (let i = 1; i < n; i++) r[i] = ac[i] / ac[i - 1] - 1;
  // first return index of a trailing window; anchored on the close on/before the same date back (same rule as every return column)
  const from = (yrs) => { const i0 = wd.onOrBefore(d, wd.shift(last, 0, yrs)) + 1; return d[0] <= wd.shift(last, 0, yrs) ? Math.max(1, i0) : null; };
  const std = a => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)); };
  const vol = yrs => { const i0 = from(yrs); return i0 ? std(r.slice(i0)) * Math.sqrt(252) : null; };
  o.vol1 = vol(1); o.vol3 = vol(3); o.vol5 = vol(5);
  const ann = yrs => { const i0 = from(yrs); return i0 ? Math.pow(ac[n - 1] / ac[i0 - 1], 1 / yrs) - 1 : null; };
  // risk-free: average 13-week T-bill over the window
  const irx = await prices('^IRX');
  const rfOver = yrs => { if (!irx) return 0; const a = wd.shift(last, 0, yrs); const v = irx.c.filter((_, i) => irx.d[i] >= a); return v.length ? v.reduce((x, y) => x + y, 0) / v.length / 100 : 0; };
  for (const y of [1, 3, 5]) {
    const R = ann(y), V = vol(y), rf = rfOver(y), i0 = from(y);
    o['sh' + y] = R !== null && V ? (R - rf) / V : null;
    if (i0) { const dn = r.slice(i0).map(x => Math.min(0, x - rf / 252)); const dd = Math.sqrt(dn.reduce((a, b) => a + b * b, 0) / dn.length) * Math.sqrt(252); o['so' + y] = dd ? (R - rf) / dd : null; }
  }
  const maxDD = i0 => { let pk = -Infinity, m = 0; for (let i = i0; i < n; i++) { pk = Math.max(pk, ac[i]); m = Math.min(m, ac[i] / pk - 1); } return m; };
  o.mdd1 = from(1) ? maxDD(from(1) - 1) : null; o.mdd3 = from(3) ? maxDD(from(3) - 1) : null; o.mdd5 = from(5) ? maxDD(from(5) - 1) : null; o.mddAll = maxDD(0);
  o.peakAc = Math.max(...ac); o.ath = Math.max(...(s.h || c).map((v, i) => v ?? c[i]));
  o.calmar3 = o.mdd3 && ann(3) !== null ? ann(3) / Math.abs(o.mdd3) : null;
  // vs benchmark: beta / correlation / capture (3Y, aligned dates)
  const b = bench && bench !== t ? await prices(bench) : null;
  if (b && from(3)) {
    const bm = new Map(b.d.map((x, i) => [x, b.ac[i]])); const i0 = from(3);
    const xs = [], ys = [];
    for (let i = i0; i < n; i++) { const p0 = bm.get(d[i - 1]), p1 = bm.get(d[i]); if (p0 && p1) { xs.push(p1 / p0 - 1); ys.push(r[i]); } }
    if (xs.length > 200) {
      const mx = xs.reduce((a, v) => a + v, 0) / xs.length, my = ys.reduce((a, v) => a + v, 0) / ys.length;
      let sxy = 0, sxx = 0, syy = 0; xs.forEach((x, k) => { sxy += (x - mx) * (ys[k] - my); sxx += (x - mx) ** 2; syy += (ys[k] - my) ** 2; });
      o.beta3 = sxy / sxx; o.corr3 = sxy / Math.sqrt(sxx * syy);
      // tracking error & information ratio (annualized)
      const ex = ys.map((y, k) => y - xs[k]); o.te3 = std(ex) * Math.sqrt(252);
    }
    // monthly up/down capture
    const me = []; for (let i = i0; i < n; i++) if (i === n - 1 || d[i].slice(0, 7) !== d[i + 1].slice(0, 7)) me.push(i);
    { const [Y, M, Dd] = d[n - 1].split('-').map(Number), dim = new Date(Date.UTC(Y, M, 0)).getUTCDate(); let full = true;   // complete months only (audit Dec 20, 2026)
      for (let k = Dd + 1; k <= dim; k++) { const w = new Date(Date.UTC(Y, M - 1, k)).getUTCDay(); if (w > 0 && w < 6) { full = false; break; } }
      if (!full && me[me.length - 1] === n - 1) me.pop(); }
    let up = [0, 0, 0], dn = [0, 0, 0];
    for (let k = 1; k < me.length; k++) {
      const a0 = d[me[k - 1]], a1 = d[me[k]]; const bi0 = wd.onOrBefore(b.d, a0), bi1 = wd.onOrBefore(b.d, a1); if (bi0 < 0 || bi1 <= bi0) continue;
      const rb = b.ac[bi1] / b.ac[bi0] - 1, rs = ac[me[k]] / ac[me[k - 1]] - 1;
      if (rb >= 0) { up[0]++; up[1] += Math.log(1 + rs); up[2] += Math.log(1 + rb); } else { dn[0]++; dn[1] += Math.log(1 + rs); dn[2] += Math.log(1 + rb); }
    }
    o.upCap = up[0] ? (Math.exp(up[1] / up[0]) - 1) / (Math.exp(up[2] / up[0]) - 1) : null;
    o.dnCap = dn[0] ? (Math.exp(dn[1] / dn[0]) - 1) / (Math.exp(dn[2] / dn[0]) - 1) : null;
    o.bench = b;
  } else if (b) o.bench = b;
  if (bench === t) Object.assign(o, { beta3: 1, corr3: 1, te3: 0, upCap: 1, dnCap: 1 });
  // technicals on the last ~420 bars
  const k0 = Math.max(0, n - 420), cc = c.slice(k0), N = cc.length;
  const s50 = Ind.sma(cc, 50), s200 = Ind.sma(cc, 200), s20 = Ind.sma(cc, 20), e20 = Ind.ema(cc, 20), bb = Ind.boll(cc), mc = Ind.macd(cc), rs = Ind.rsi(cc, 14);
  Object.assign(o, { sma20: s20[N - 1], sma50: s50[N - 1], sma200: s200[N - 1], ema20: e20[N - 1], bbU: bb.up[N - 1], bbL: bb.lo[N - 1], macd: mc.macd[N - 1], macdSig: mc.signal[N - 1], macdHist: mc.hist[N - 1], rsi: rs[N - 1] });
  // golden/death cross: state + days since the last flip
  let flip = null; for (let i = N - 1; i > 0; i--) { if (s50[i] === null || s200[i] === null || s50[i - 1] === null || s200[i - 1] === null) break; if ((s50[i] > s200[i]) !== (s50[i - 1] > s200[i - 1])) { flip = N - 1 - i; break; } }
  o.cross = o.sma50 !== null && o.sma200 !== null ? (o.sma50 > o.sma200 ? 1 : -1) : null; o.crossAge = flip;
  // ATR 14 (Wilder) as % of price
  if (s.h && s.l) { let atr = null; for (let i = Math.max(1, n - 200); i < n; i++) { const tr = Math.max((s.h[i] ?? c[i]) - (s.l[i] ?? c[i]), Math.abs((s.h[i] ?? c[i]) - c[i - 1]), Math.abs((s.l[i] ?? c[i]) - c[i - 1])); atr = atr === null ? tr : (atr * 13 + tr) / 14; } o.atrPct = atr / c[n - 1]; }
  // 52-week range (intraday highs/lows where available)
  const y0 = Math.max(0, wd.onOrBefore(d, wd.shift(last, 0, 1)) + 1);   // same 52-week window as every other page
  const hh = (s.h || c).slice(y0).map((v, i) => v ?? c[y0 + i]), ll = (s.l || c).slice(y0).map((v, i) => v ?? c[y0 + i]);
  o.hi52 = Math.max(...hh); o.lo52 = Math.min(...ll);
  const v = s.v || []; const vv = v.slice(-63).filter(isNum); o.avgVol3m = vv.length ? vv.reduce((a, b) => a + b, 0) / vv.length : null; o.vol = v[n - 1];
  const dv = v.slice(-20).map((x, i) => x * c[n - 20 + i]).filter(isNum); o.dollarVol = dv.length ? dv.reduce((a, b) => a + b, 0) / dv.length : null;
  o.spark3m = c.slice(periodStart(d, 'm3')); o.spark1y = c.slice(periodStart(d, 'y1'));   // calendar 3 months / 1 year
  // trailing-12-month distribution yield implied by total return vs price return (works for every fund)
  const i1 = from(1); if (i1) { const tr = ac[n - 1] / ac[i1 - 1], pr = c[n - 1] / c[i1 - 1]; o.ttmYld = Math.max(0, tr / pr - 1); }
  // up days / positive months
  const iy = from(1); if (iy) { const rr = r.slice(iy); o.upDays = rr.filter(x => x > 0).length / rr.length; }
  return (WLC[key] = o);
}

/* live view of a ticker: daily history + today's live quote folded in */
function wlLive(o, q) {
  const { s, n } = o; const c = s.c, ac = s.ac, d = s.d;
  let f = 1, asOf = o.last;
  if (q && isNum(q.p) && q.p > 0 && !/close|NAV/.test(q.src || '')) { f = q.p / c[n - 1]; const qd = q.ts ? new Date(q.ts * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) : null; if (qd && qd > asOf) asOf = qd; if (Math.abs(f - 1) < 1e-9) f = 1; }
  if (asOf === o.last) f = 1;   // quote is the same session as the last bar — no double counting
  const price = c[n - 1] * f, acNow = ac[n - 1] * f;
  const live = { price, asOf, f };
  const R = (i, tr) => i < 0 ? null : (tr ? acNow / ac[i] : price / c[i]) - 1;
  live.ret = (start, tr = true) => {            // start = first calendar day of the period
    if (d[0] >= start) return null;               // not enough history
    return R(wd.before(d, start), tr);
  };
  live.retBack = (m, y, tr = true) => {           // trailing m months / y years ending asOf
    const st = wd.shift(asOf, m, y); if (d[0] > st) return null;
    return R(wd.onOrBefore(d, st), tr);
  };
  live.retDays = (k, tr = true) => { const t = new Date(asOf + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() - k); const st = t.toISOString().slice(0, 10); if (d[0] > st) return null; return R(wd.onOrBefore(d, st), tr); };
  live.ann = (y, tr = true) => { const r = live.retBack(0, y, tr); return r === null ? null : Math.pow(1 + r, 1 / y) - 1; };
  live.cal = (yr, tr = true) => { const a = wd.before(d, `${yr}-01-01`), b = wd.before(d, `${yr + 1}-01-01`); if (a < 0 || b <= a || d[0] > `${yr}-01-07`) return null; const nowYr = +asOf.slice(0, 4); if (yr >= nowYr) return null; return (tr ? ac[b] / ac[a] : c[b] / c[a]) - 1; };
  live.si = (tr = true) => { const y = wd.years(d[0], asOf); const r = (tr ? acNow / ac[0] : price / c[0]) - 1; return y > 1 ? Math.pow(1 + r, 1 / y) - 1 : r; };
  return live;
}

/* ---- the column catalog ----
   g = group, k = kind (pct | p | x | big | int | txt | date | spark | bar | yn), c = color up/down, h = heat scale,
   desc = shown in the column picker. get(x) receives { t, o (calc), L (live), q (quote), m (meta), tr (total-return flag), B (benchmark live), note } */
const YR = new Date().getFullYear();
const wlTtmYld = x => x.m && /^TTM distributions/.test(x.m.yieldSrc || '') && isNum(x.m.yield) ? x.m.yield : x.o.ttmYld;
const WCOLS = [
  // Price & trading
  { id: 'name', g: 'Price & trading', l: 'Name', k: 'txt', desc: 'Fund / company name', get: x => nameOf(x.t) },
  { id: 'last', g: 'Price & trading', l: 'Last', k: 'p', desc: 'Latest price (real-time with Finnhub key, else 15-min delayed; funds = NAV)', get: x => x.L.price },
  { id: 'chg', g: 'Price & trading', l: 'Chg', k: 'p', c: 1, sign: 1, desc: 'Price change on the day', get: x => x.q && isNum(x.q.chg) ? x.q.chg : x.o.s.c[x.o.n - 1] - x.o.s.c[x.o.n - 2] },
  { id: 'd1', g: 'Price & trading', l: 'Chg %', k: 'pct', c: 1, h: .03, desc: '% change on the day', get: x => x.q && isNum(x.q.pct) ? x.q.pct : x.o.s.c[x.o.n - 1] / x.o.s.c[x.o.n - 2] - 1 },
  { id: 'ext', g: 'Price & trading', l: 'Pre/Post', k: 'pct', c: 1, desc: 'Pre-market, after-hours or overnight move vs the regular-session price', get: x => x.q && x.q.ext ? x.q.ext.pct : null },
  { id: 'extp', g: 'Price & trading', l: 'Pre/Post price', k: 'p', desc: `Latest pre-market (${etClock(240, false)}–${etClock(570)}) or after-hours (${etClock(960, false)}–${etClock(1200)}) trade price, stocks and ETFs`, get: x => x.q && x.q.ext ? x.q.ext.p : null },
  { id: 'extchg', g: 'Price & trading', l: 'Pre/Post chg', k: 'p', c: 1, sign: 1, desc: 'Pre-market, after-hours or overnight price minus the regular-session price, in dollars', get: x => x.q && x.q.ext ? x.q.ext.chg : null },
  { id: 'extwhen', g: 'Price & trading', l: 'Pre/Post time', k: 'txt', desc: 'Which session (Pre, After or Overnight) and the time of that trade, in your time zone (Settings)', get: x => { const e = x.q && x.q.ext; if (!e) return null; const tm = e.ts ? new Date(e.ts * 1000).toLocaleTimeString('en-US', { timeZone: TZ(), hour: 'numeric', minute: '2-digit' }) : ''; return `${extLabel(e.kind, 1)}${tm ? ' ' + tm : ''}`; } },
  { id: 'asof', g: 'Price & trading', l: 'As of', k: 'date', desc: 'Date of the latest price', get: x => x.L.asOf },
  { id: 'vol', g: 'Price & trading', l: 'Volume', k: 'big', desc: 'Last session volume', get: x => x.o.vol },
  { id: 'avgvol', g: 'Price & trading', l: 'Avg vol 3M (sh)', k: 'big', desc: 'Average daily volume in shares, last 3 months', get: x => x.o.avgVol3m },
  { id: 'avgdvol', g: 'Price & trading', l: 'Avg $ vol 3M', k: 'big$', desc: 'Average daily dollar volume (shares × price), last 3 months — under $1M means thinly traded', get: x => isNum(x.o.avgVol3m) && isNum(x.L.price) ? x.o.avgVol3m * x.L.price : null },
  { id: 'relvol', g: 'Price & trading', l: 'Rel vol', k: 'x', desc: 'Last session volume ÷ 3-month average (above 1.5 = unusual activity)', get: x => x.o.vol && x.o.avgVol3m ? x.o.vol / x.o.avgVol3m : null },
  { id: 'dollarvol', g: 'Price & trading', l: '$ Vol 20D', k: 'big', desc: 'Average daily dollar volume, 20 days (liquidity)', get: x => x.o.dollarVol },
  { id: 'hi52', g: 'Price & trading', l: '52W high', k: 'p', desc: '52-week high (intraday highs, from FMP daily bars)', get: x => x.o.hi52 },
  { id: 'lo52', g: 'Price & trading', l: '52W low', k: 'p', desc: '52-week low (intraday lows, from FMP daily bars)', get: x => x.o.lo52 },
  { id: 'offhi', g: 'Price & trading', l: 'vs 52W hi', k: 'pct', c: 1, desc: '% below the 52-week high', get: x => x.L.price / x.o.hi52 - 1 },
  { id: 'offlo', g: 'Price & trading', l: 'vs 52W lo', k: 'pct', c: 1, desc: '% above the 52-week low', get: x => x.L.price / x.o.lo52 - 1 },
  { id: 'range52', g: 'Price & trading', l: '52W range', k: 'bar', desc: 'Where the price sits in its 52-week range', get: x => (x.L.price - x.o.lo52) / ((x.o.hi52 - x.o.lo52) || 1) },
  { id: 'offath', g: 'Price & trading', l: 'vs ATH', k: 'pct', c: 1, desc: '% below the all-time high (price)', get: x => x.L.price / x.o.ath - 1 },
  // Returns
  ...[['wtd', 'WTD', 'Week to date', x => x.L.ret(wd.monday(x.L.asOf), x.tr)], ['mtd', 'MTD', 'Month to date', x => x.L.ret(x.L.asOf.slice(0, 8) + '01', x.tr)],
    ['qtd', 'QTD', 'Quarter to date', x => { const m = +x.L.asOf.slice(5, 7); return x.L.ret(`${x.L.asOf.slice(0, 4)}-${String(m - (m - 1) % 3).padStart(2, '0')}-01`, x.tr); }],
    ['ytd', 'YTD', 'Year to date', x => x.L.ret(x.L.asOf.slice(0, 4) + '-01-01', x.tr)],
    ['w1', '1W', 'Trailing 1 week (7 calendar days)', x => x.L.retDays(7, x.tr)],
    ['m1', '1M', 'Trailing 1 month', x => x.L.retBack(1, 0, x.tr)], ['m3', '3M', 'Trailing 3 months', x => x.L.retBack(3, 0, x.tr)], ['m6', '6M', 'Trailing 6 months', x => x.L.retBack(6, 0, x.tr)],
    ['y1', '1Y', 'Trailing 1 year', x => x.L.retBack(0, 1, x.tr)],
    ['y2', '2Y ann.', 'Trailing 2 years, annualized', x => x.L.ann(2, x.tr)], ['y3', '3Y ann.', 'Trailing 3 years, annualized', x => x.L.ann(3, x.tr)], ['y5', '5Y ann.', 'Trailing 5 years, annualized', x => x.L.ann(5, x.tr)],
    ['y10', '10Y ann.', 'Trailing 10 years, annualized', x => x.L.ann(10, x.tr)], ['y15', '15Y ann.', 'Trailing 15 years, annualized', x => x.L.ann(15, x.tr)], ['y20', '20Y ann.', 'Trailing 20 years, annualized', x => x.L.ann(20, x.tr)],
    ['y3c', '3Y cum.', 'Trailing 3 years, cumulative', x => x.L.retBack(0, 3, x.tr)], ['y5c', '5Y cum.', 'Trailing 5 years, cumulative', x => x.L.retBack(0, 5, x.tr)], ['y10c', '10Y cum.', 'Trailing 10 years, cumulative', x => x.L.retBack(0, 10, x.tr)],
    ['si', 'Since start', 'Since the start of available history (annualized if over 1 year)', x => x.L.si(x.tr)]
  ].map(([id, l, desc, get]) => ({ id, g: 'Returns', l, k: 'pct', c: 1, h: /^y(1[05]|20|[235])$/.test(id) ? .15 : .2, desc: desc + ' — total return (dividends reinvested) unless the view is set to price return', get })),
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(k => ({ id: 'cy' + k, g: 'Calendar years', l: String(YR - k), k: 'pct', c: 1, h: .3, desc: `Calendar ${YR - k} return`, get: x => x.L.cal(YR - k, x.tr) })),
  // Relative
  ...[['rel1m', '1M', 1, 0], ['rel3m', '3M', 3, 0], ['rel6m', '6M', 6, 0], ['relytd', 'YTD', 'ytd', 0], ['rel1y', '1Y', 0, 1], ['rel3y', '3Y ann.', 0, 3], ['rel5y', '5Y ann.', 0, 5]].map(([id, l, m, y]) => ({
    id, g: 'Relative to benchmark', l: l + ' vs bm', k: 'pct', c: 1, desc: `${l} return minus the benchmark's (set the benchmark in Columns)`,
    get: x => { if (!x.B) return null; const f = L => m === 'ytd' ? L.ret(x.L.asOf.slice(0, 4) + '-01-01', x.tr) : y > 1 ? L.ann(y, x.tr) : L.retBack(m, y, x.tr); const a = f(x.L), b = f(x.B); return a === null || b === null ? null : a - b; }
  })),
  // Risk
  { id: 'vol1', g: 'Risk', l: 'Volatility 1Y', k: 'pct', sign: 0, desc: 'Annualized standard deviation of daily returns, 1 year', get: x => x.o.vol1 },
  { id: 'vol3', g: 'Risk', l: 'Volatility 3Y', k: 'pct', sign: 0, desc: 'Annualized standard deviation, 3 years', get: x => x.o.vol3 },
  { id: 'vol5', g: 'Risk', l: 'Volatility 5Y', k: 'pct', sign: 0, desc: 'Annualized standard deviation, 5 years', get: x => x.o.vol5 },
  { id: 'sh1', g: 'Risk', l: 'Sharpe 1Y', k: 'x', desc: 'Excess return over T-bills ÷ volatility, 1 year', get: x => x.o.sh1 },
  { id: 'sh3', g: 'Risk', l: 'Sharpe 3Y', k: 'x', desc: 'Sharpe ratio, 3 years', get: x => x.o.sh3 },
  { id: 'sh5', g: 'Risk', l: 'Sharpe 5Y', k: 'x', desc: 'Sharpe ratio, 5 years', get: x => x.o.sh5 },
  { id: 'so3', g: 'Risk', l: 'Sortino 3Y', k: 'x', desc: 'Like Sharpe but only penalizes downside volatility, 3 years', get: x => x.o.so3 },
  { id: 'mdd1', g: 'Risk', l: 'Max DD 1Y', k: 'pct', c: 1, desc: 'Largest peak-to-trough drop, 1 year', get: x => x.o.mdd1 },
  { id: 'mdd3', g: 'Risk', l: 'Max DD 3Y', k: 'pct', c: 1, desc: 'Largest peak-to-trough drop, 3 years', get: x => x.o.mdd3 },
  { id: 'mdd5', g: 'Risk', l: 'Max DD 5Y', k: 'pct', c: 1, desc: 'Largest peak-to-trough drop, 5 years', get: x => x.o.mdd5 },
  { id: 'mddall', g: 'Risk', l: 'Max DD all', k: 'pct', c: 1, desc: 'Largest drop in all available history (includes 2008 where history allows)', get: x => x.o.mddAll },
  { id: 'ddnow', g: 'Risk', l: 'From peak', k: 'pct', c: 1, desc: 'Current drawdown from the all-time total-return peak', get: x => x.o.s.ac[x.o.n - 1] * x.L.f / Math.max(x.o.peakAc, x.o.s.ac[x.o.n - 1] * x.L.f) - 1 },
  { id: 'calmar3', g: 'Risk', l: 'Calmar 3Y', k: 'x', desc: '3-year annualized return ÷ 3-year max drawdown', get: x => x.o.calmar3 },
  { id: 'beta3', g: 'Risk', l: 'Beta 3Y', k: 'x', desc: 'Sensitivity to the benchmark, 3 years of daily returns', get: x => x.o.beta3 },
  { id: 'corr3', g: 'Risk', l: 'Corr 3Y', k: 'x', desc: 'Correlation with the benchmark, 3 years', get: x => x.o.corr3 },
  { id: 'r2', g: 'Risk', l: 'R² 3Y', k: 'x', desc: 'Share of moves explained by the benchmark (0–1)', get: x => isNum(x.o.corr3) ? x.o.corr3 ** 2 : null },
  { id: 'te3', g: 'Risk', l: 'Track err 3Y', k: 'pct', sign: 0, desc: 'Annualized volatility of the difference vs the benchmark', get: x => x.o.te3 },
  { id: 'upcap', g: 'Risk', l: 'Up capture', k: 'pctn', desc: 'Share of the benchmark\'s up-months gain captured, 3 years (monthly)', get: x => x.o.upCap },
  { id: 'dncap', g: 'Risk', l: 'Down capture', k: 'pctn', desc: 'Share of the benchmark\'s down-months loss captured, 3 years (lower is better)', get: x => x.o.dnCap },
  { id: 'updays', g: 'Risk', l: 'Up days 1Y', k: 'pctn', desc: 'Share of trading days with a gain, last year', get: x => x.o.upDays },
  { id: 'betaY', g: 'Risk', l: 'Beta (3Y)', k: 'x', desc: '3-year beta vs SPY from 36 monthly total returns (FMP prices); blank if under 3 years of history', get: x => x.m.beta3y ?? x.m.beta },
  // Technicals
  { id: 'vs20', g: 'Technicals', l: 'vs 20D', k: 'pct', c: 1, desc: 'Price vs 20-day moving average', get: x => x.o.sma20 ? x.L.price / x.o.sma20 - 1 : null },
  { id: 'vs50', g: 'Technicals', l: 'vs 50D', k: 'pct', c: 1, desc: 'Price vs 50-day moving average', get: x => x.o.sma50 ? x.L.price / x.o.sma50 - 1 : null },
  { id: 'vs200', g: 'Technicals', l: 'vs 200D', k: 'pct', c: 1, desc: 'Price vs 200-day moving average', get: x => x.o.sma200 ? x.L.price / x.o.sma200 - 1 : null },
  { id: 'sma50', g: 'Technicals', l: 'SMA 50', k: 'p', desc: '50-day simple moving average', get: x => x.o.sma50 },
  { id: 'sma200', g: 'Technicals', l: 'SMA 200', k: 'p', desc: '200-day simple moving average', get: x => x.o.sma200 },
  { id: 'cross', g: 'Technicals', l: '50/200', k: 'cross', desc: 'Golden cross (50D above 200D) or death cross, with days since it flipped', get: x => x.o.cross },
  { id: 'rsi', g: 'Technicals', l: 'RSI 14', k: 'rsi', desc: 'Relative Strength Index (above 70 overbought, below 30 oversold)', get: x => x.o.rsi },
  { id: 'macd', g: 'Technicals', l: 'MACD', k: 'macd', desc: 'MACD vs its signal line: bullish when above', get: x => x.o.macdHist },
  { id: 'pctb', g: 'Technicals', l: 'Boll %B', k: 'x', desc: 'Position within Bollinger Bands (0 = lower band, 1 = upper band)', get: x => x.o.bbU && x.o.bbL ? (x.L.price - x.o.bbL) / (x.o.bbU - x.o.bbL) : null },
  { id: 'atr', g: 'Technicals', l: 'ATR %', k: 'pct', sign: 0, desc: 'Average true range (14-day) as % of price — typical daily swing', get: x => x.o.atrPct },
  { id: 'spark1d', g: 'Price & trading', l: 'Today', k: 'day', desc: "Today's price line vs. the prior close (dotted), green when up on the day, red when down — like the iOS Stocks app", get: x => x.t },
  { id: 'spark3m', g: 'Technicals', l: '3M trend', k: 'spark', desc: '3-month price sparkline', get: x => x.o.spark3m },
  { id: 'spark1y', g: 'Technicals', l: '1Y trend', k: 'spark', desc: '1-year price sparkline', get: x => x.o.spark1y },
  // Fund & company details
  { id: 'type', g: 'Details', l: 'Type', k: 'txt', desc: 'ETF, mutual fund, stock, index', get: x => ({ ETF: 'ETF', MUTUALFUND: 'Mutual fund', EQUITY: 'Stock', INDEX: 'Index', FUTURE: 'Future' }[x.m.type] || x.m.type || '') },
  { id: 'cat', g: 'Details', l: 'Category', k: 'txt', desc: 'Morningstar-style category (funds)', get: x => x.m.category },
  { id: 'family', g: 'Details', l: 'Fund family', k: 'txt', desc: 'Issuer / fund company', get: x => x.m.family },
  { id: 'sector', g: 'Details', l: 'Sector', k: 'txt', desc: 'Sector (stocks)', get: x => x.m.sector },
  { id: 'industry', g: 'Details', l: 'Industry', k: 'txt', desc: 'Industry (stocks)', get: x => x.m.industry },
  { id: 'er', g: 'Details', l: 'Exp ratio', k: 'w', desc: 'Net expense ratio (FMP fund data; Yahoo where FMP has none)', get: x => x.m.erPct ?? (isNum(x.m.erNet) ? x.m.erNet : null) },
  { id: 'yld', g: 'Details', l: 'Yield', k: 'pctn', desc: 'Trailing-12-month yield as published (funds) / dividend yield (stocks)', get: x => x.m.yield ?? x.m.divYield ?? (isNum(x.m.divYield2) ? x.m.divYield2 / 100 : null) },
  // audit Dec 20, 2026: total-return growth ÷ price growth − 1 compounds and measures payouts against older prices (EWY
  // 13.04% vs 4.77%); the robot's TTM distributions ÷ price is used, the old estimate only where there are no records
  { id: 'ttmyld', g: 'Details', l: 'TTM dist. yld', k: 'pctn', desc: 'Distributions that went ex in the last 12 months ÷ price (from the dividend records; funds without records: estimated from total vs price return)', get: x => wlTtmYld(x) },
  { id: 'netyld', g: 'Details', l: 'Yield − ER', k: 'pctn', desc: 'TTM distribution yield minus expense ratio', get: x => { const e = x.m.erPct ?? x.m.erNet, y = wlTtmYld(x); return isNum(y) && isNum(e) ? y - e / 100 : null; } },
  { id: 'aum', g: 'Details', l: 'AUM / Mkt cap', k: 'big$', desc: 'Fund assets, or market cap for stocks', get: x => x.m.aum ?? x.m.mcap },
  { id: 'pe', g: 'Details', l: 'P/E', k: 'x1', desc: 'Price ÷ trailing earnings. Funds: harmonic average of the holdings (FMP holdings × TTM ratios, Morningstar method)', get: x => x.m.pe ?? (x.m.eq && x.m.eq['Price/Earnings'] ? 1 / x.m.eq['Price/Earnings'] : null) },
  { id: 'fpe', g: 'Details', l: 'Fwd P/E', k: 'x1', desc: 'Price ÷ next-year estimated earnings (stocks)', get: x => x.m.fpe },
  { id: 'pb', g: 'Details', l: 'P/B', k: 'x1', desc: 'Price ÷ book value (funds: harmonic average of the holdings, FMP)', get: x => x.m.pb ?? (x.m.eq && x.m.eq['Price/Book'] ? 1 / x.m.eq['Price/Book'] : null) },
  { id: 'ps', g: 'Details', l: 'P/S', k: 'x1', desc: 'Price ÷ sales (funds: harmonic average of the holdings, FMP)', get: x => x.m.ps ?? null },
  { id: 'pcf', g: 'Details', l: 'P/CF', k: 'x1', desc: 'Price ÷ operating cash flow (funds: harmonic average of the holdings, FMP)', get: x => x.m.pcf ?? null },
  { id: 'wmcap', g: 'Details', l: 'Wtd mkt cap', k: 'big$', desc: 'Weighted average market cap of the holdings (FMP)', get: x => x.m.wMcap ?? null },
  { id: 'medmcap', g: 'Details', l: 'Median mkt cap', k: 'big$', desc: 'Weight-median market cap of the holdings (FMP)', get: x => x.m.medMcap ?? null },
  { id: 'roe', g: 'Details', l: 'ROE', k: 'pctn', desc: 'Weighted return on equity of the holdings (FMP)', get: x => x.m.roe ?? null },
  { id: 'nmgn', g: 'Details', l: 'Net margin', k: 'pctn', desc: 'Weighted net profit margin of the holdings (FMP)', get: x => x.m.netMargin ?? null },
  { id: 'scov', g: 'Details', l: 'Stats coverage', k: 'w', desc: 'Share of the fund the P/E etc. are based on (holdings matched to FMP ratios)', get: x => x.m.statsCov ?? null },
  { id: 'epsg', g: 'Details', l: 'EPS gr 3Y', k: 'w', desc: '3-year earnings growth of the holdings (equity funds)', get: x => x.m.eq ? x.m.eq['3 Year Earnings Growth'] : null },
  { id: 'incep', g: 'Details', l: 'Inception', k: 'date', desc: 'Fund inception date (or start of price history); a converted mutual fund shows the predecessor fund\'s date — see History from', get: x => x.m.incepDate || (x.m.inception ? new Date(x.m.inception * 1000).toISOString().slice(0, 10) : x.o.s.d[0]) },
  { id: 'age', g: 'Details', l: 'Age (yrs)', k: 'x1', desc: 'Years since inception', get: x => wd.years(x.m.incepDate || (x.m.inception ? new Date(x.m.inception * 1000).toISOString().slice(0, 10) : x.o.s.d[0]), x.L.asOf) },
  { id: 'hist', g: 'Details', l: 'History from', k: 'date', desc: 'First date of price history in the data set (matters for backtests)', get: x => x.o.s.d[0] },
  { id: 'exch', g: 'Details', l: 'Exchange', k: 'txt', desc: 'Listing exchange', get: x => x.m.exch },
  { id: 'src', g: 'Details', l: 'Data source', k: 'txt', desc: 'Where the daily prices came from', get: x => x.m.src },
  // Holdings & exposure
  { id: 'nhold', g: 'Holdings', l: '# Holdings', k: 'int', desc: 'Number of holdings in the latest holdings file', get: x => (D.hindex && D.hindex[x.t] && D.hindex[x.t].n) || null },
  { id: 'top10', g: 'Holdings', l: 'Top 10 %', k: 'w', desc: 'Weight in the 10 largest holdings (concentration)', get: x => x.m.top && x.m.top.length ? x.m.top.slice(0, 10).reduce((a, h) => a + (h.w || 0), 0) : null },
  { id: 'top1', g: 'Holdings', l: 'Top holding', k: 'txt', desc: 'Largest holding and its weight', get: x => x.m.top && x.m.top[0] ? `${x.m.top[0].tk || x.m.top[0].nm} ${(+x.m.top[0].w).toFixed(1)}%` : null },
  { id: 'chgev', g: 'Holdings', l: 'Holding chgs', k: 'int', desc: 'Buys/sells detected in the latest holdings file', get: x => (D.hindex && D.hindex[x.t] && D.hindex[x.t].events) ?? null },
  { id: 'eqpct', g: 'Holdings', l: '% Stocks', k: 'w', desc: 'Share in stocks (SEC N-PORT via FMP; Yahoo where no filing)', get: x => x.m.assets ? x.m.assets.stockPosition : null },
  { id: 'bdpct', g: 'Holdings', l: '% Bonds', k: 'w', desc: 'Share in bonds', get: x => x.m.assets ? x.m.assets.bondPosition : null },
  { id: 'cashpct', g: 'Holdings', l: '% Cash', k: 'w', desc: 'Share in cash', get: x => x.m.assets ? x.m.assets.cashPosition : null },
  { id: 'prefpct', g: 'Holdings', l: '% Preferred', k: 'w', desc: 'Share in preferred stock (SEC N-PORT)', get: x => x.m.assets ? x.m.assets.preferredPosition ?? null : null },
  { id: 'tsypct', g: 'Holdings', l: '% Treasuries', k: 'w', desc: 'Share of the bonds that are U.S. Treasuries (SEC N-PORT)', get: x => x.m.fiIssuers ? x.m.fiIssuers['U.S. Treasury'] ?? 0 : null },
  { id: 'corppct', g: 'Holdings', l: '% Corporate bonds', k: 'w', desc: 'Share of the bonds that are corporate (SEC N-PORT)', get: x => x.m.fiIssuers ? x.m.fiIssuers['Corporate'] ?? 0 : null },
  { id: 'topsec', g: 'Holdings', l: 'Top sector', k: 'txt', desc: 'Largest sector and its weight', get: x => { const s = x.m.sectors; if (!s) return x.m.sector || null; const [k, v] = Object.entries(s).sort((a, b) => b[1] - a[1])[0] || []; return k ? `${SECTOR_NM[k] || k} ${(+v).toFixed(0)}%` : null; } },
  { id: 'techpct', g: 'Holdings', l: '% Tech', k: 'w', desc: 'Technology sector weight', get: x => x.m.sectors ? x.m.sectors.technology : null },
  { id: 'credit', g: 'Holdings', l: 'Avg credit', k: 'txt', desc: 'Weighted average credit quality of the bonds held', get: x => { const b = x.m.bondRatings; if (!b) return null; let w = 0, s = 0; CREDIT.forEach(([k], i) => { const v = b[k]; if (v > 0) { w += v; s += v * (i + 1); } }); if (!w) return null; return CREDIT[Math.min(CREDIT.length - 1, Math.round(s / w) - 1)][1]; } },
  { id: 'ig', g: 'Holdings', l: '% Inv grade', k: 'w', desc: 'Share of bonds rated BBB or better', get: x => { const b = x.m.bondRatings; if (!b) return null; const tot = CREDIT.reduce((a, [k]) => a + Math.max(0, b[k] || 0), 0); return tot ? CREDIT.slice(0, 4).reduce((a, [k]) => a + Math.max(0, b[k] || 0), 0) / tot * 100 : null; } },
  // My inputs
  { id: 'mw', g: 'My inputs', l: 'Model weight', k: 'w', desc: 'Target weight in the model (model watchlists only)', get: x => isNum(x.mw) ? x.mw : null },
  { id: 'note', g: 'My inputs', l: 'Note', k: 'note', desc: 'Your own note for the ticker (tap the cell to edit)', get: x => x.note.note || '' },
  { id: 'target', g: 'My inputs', l: 'Target', k: 'target', desc: 'Your target / alert price (tap to edit)', get: x => x.note.target ?? null },
  { id: 'totgt', g: 'My inputs', l: 'To target', k: 'pct', c: 1, desc: '% move needed to reach your target price', get: x => isNum(x.note.target) ? x.note.target / x.L.price - 1 : null },
  { id: 'added', g: 'My inputs', l: 'Since added', k: 'pct', c: 1, desc: 'Price change since you added the ticker to this list', get: x => isNum(x.note.addP) ? x.L.price / x.note.addP - 1 : null },
];
const WCOL = Object.fromEntries(WCOLS.map(c => [c.id, c]));

/* ---- built-in views (editable; edits are saved as your own version, "Reset" restores) ---- */
const WVIEWS = [
  { id: 'v_over', name: 'Overview', cols: ['last', 'chg', 'd1', 'wtd', 'mtd', 'qtd', 'ytd', 'y1', 'y3', 'er', 'yld', 'vs200', 'spark3m'] },
  { id: 'v_perf', name: 'Performance', cols: ['last', 'd1', 'wtd', 'mtd', 'qtd', 'ytd', 'm1', 'm3', 'm6', 'y1', 'y3', 'y5', 'y10', 'si'] },
  { id: 'v_cal', name: 'Calendar years', cols: ['ytd', 'cy1', 'cy2', 'cy3', 'cy4', 'cy5', 'cy6', 'cy7', 'cy8', 'cy9', 'cy10'] },
  { id: 'v_risk', name: 'Risk', cols: ['y3', 'vol3', 'sh3', 'so3', 'mdd3', 'mddall', 'ddnow', 'beta3', 'corr3', 'upcap', 'dncap', 'te3'] },
  { id: 'v_rel', name: 'vs Benchmark', cols: ['ytd', 'rel1m', 'rel3m', 'rel6m', 'relytd', 'rel1y', 'rel3y', 'rel5y', 'beta3', 'upcap', 'dncap'] },
  { id: 'v_fund', name: 'Fund details', cols: ['type', 'cat', 'family', 'er', 'yld', 'ttmyld', 'aum', 'incep', 'nhold', 'top10', 'topsec', 'eqpct', 'bdpct', 'credit'] },
  { id: 'v_inc', name: 'Income', cols: ['last', 'yld', 'ttmyld', 'er', 'netyld', 'ytd', 'y1', 'vol3', 'credit', 'ig', 'mdd3'] },
  { id: 'v_tech', name: 'Technicals', cols: ['last', 'd1', 'vs50', 'vs200', 'cross', 'rsi', 'macd', 'pctb', 'atr', 'offhi', 'range52', 'relvol', 'spark1y'] },
];
const WV = {
  all() { const mine = WS.wlViews || []; const out = WVIEWS.map(v => ({ ...v, ...(mine.find(m => m.id === v.id) || {}), builtin: 1 })); return out.concat(mine.filter(m => !WVIEWS.some(v => v.id === m.id))); },
  get(id) { return WV.all().find(v => v.id === id) || WV.all()[0]; },
  save(v) { WS.wlViews = WS.wlViews || []; const { builtin, ...rest } = v; const i = WS.wlViews.findIndex(x => x.id === v.id); if (i >= 0) WS.wlViews[i] = rest; else WS.wlViews.push(rest); saveWS(); },
  reset(id) { WS.wlViews = (WS.wlViews || []).filter(x => x.id !== id); saveWS(); },
  del(id) { WS.wlViews = (WS.wlViews || []).filter(x => x.id !== id); saveWS(); },
};

/* ---- cell rendering ---- */
function wlCell(col, v, x) {
  const n = isNum(v);
  switch (col.k) {
    case 'pct': return `<td class="${col.c ? cls(v) : ''}">${n ? fmt.pct(v, Math.abs(v) >= 10 ? 0 : 2, col.sign !== 0) : '—'}</td>`;
    case 'pctn': return `<td>${n ? (v * 100).toFixed(2) + '%' : '—'}</td>`;
    case 'p': return `<td class="${col.c ? cls(v) : ''}">${n ? (col.sign && v > 0 ? '+' : '') + fmt.p(v) : '—'}</td>`;
    case 'x': return `<td>${n ? v.toFixed(2) : '—'}</td>`;
    case 'x1': return `<td>${n ? v.toFixed(1) : '—'}</td>`;
    case 'w': return `<td>${n ? v.toFixed(2) + '%' : '—'}</td>`;
    case 'int': return `<td>${n ? Math.round(v).toLocaleString() : '—'}</td>`;
    case 'big': return `<td>${fmt.big(v)}</td>`;
    case 'big$': return `<td>${n ? '$' + fmt.big(v) : '—'}</td>`;
    case 'date': return `<td class="txt">${v ? esc(new Date(v + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit', timeZone: 'UTC' })) : '—'}</td>`;
    case 'txt': return `<td class="txt l wtxt" title="${esc(v || '')}">${esc(v || '—')}</td>`;
    case 'spark': return `<td>${sparkSVG(v, 84, 22)}</td>`;
    case 'day': return `<td class="dspk" data-t="${esc(v)}">${DAYSPK[v + '|84'] || ''}</td>`;
    case 'bar': return `<td>${n ? `<span class="rbar" title="${(v * 100).toFixed(0)}% of range"><i style="left:${Math.max(0, Math.min(100, v * 100)).toFixed(0)}%"></i></span>` : '—'}</td>`;
    case 'cross': return `<td class="txt">${v === 1 ? '<span class="up">Golden</span>' : v === -1 ? '<span class="down">Death</span>' : '—'}${isNum(x.o.crossAge) ? ` <span class="muted tiny">${x.o.crossAge}d</span>` : ''}</td>`;
    case 'rsi': return `<td class="${v >= 70 ? 'down' : v <= 30 ? 'up' : ''}">${n ? v.toFixed(0) : '—'}</td>`;
    case 'macd': return `<td class="txt">${n ? (v > 0 ? '<span class="up">Bullish</span>' : '<span class="down">Bearish</span>') : '—'}</td>`;
    case 'note': return `<td class="txt l wtxt edit" data-edit="note" title="Tap to edit">${esc(v) || '<span class="muted">＋</span>'}</td>`;
    case 'target': return `<td class="edit" data-edit="target" title="Tap to edit">${n ? fmt.p(v) : '<span class="muted">＋</span>'}</td>`;
  }
  return `<td>${esc(String(v ?? '—'))}</td>`;
}
const isNumCol = c => !['txt', 'date', 'spark', 'day', 'cross', 'macd', 'note'].includes(c.k);

/* ---- the page ---- */
/* Every model is also a watchlist group: its current holdings (composites looked through), kept in step with
   the model automatically. View choice, notes and targets for these lists are kept per device. */
function modelWatchlists() {
  return (WS.models || []).map(m => {
    const H = (m.holdings || []).filter(h => h && h.t && String(h.t).toUpperCase() !== 'CASH' && +h.w !== 0);
    const P = LS.get('dmwp:mwl:' + m.id, {});
    return { id: 'm:' + m.id, name: m.name, model: m, virtual: true, tickers: [...new Set(H.map(h => String(h.t).toUpperCase()))],
      weights: Object.fromEntries(H.map(h => [String(h.t).toUpperCase(), +h.w])), view: P.view || 'v_over', notes: P.notes || {} };
  }).filter(w => w.tickers.length);
}
async function vWatch() {
  const MW = modelWatchlists(), ALL = [...WS.watchlists, ...MW];
  let cur = LS.get('dmwp:wl', WS.watchlists[0] && WS.watchlists[0].id);
  if (!ALL.find(w => w.id === cur)) cur = ALL[0] && ALL[0].id;
  const wl = ALL.find(w => w.id === cur);
  const persist = () => wl && wl.virtual ? LS.set('dmwp:mwl:' + wl.model.id, { view: wl.view, notes: wl.notes }) : saveWS();
  const view = WV.get(wl && wl.view || 'v_over');
  const bench = WS.settings.wlBench || 'SPY';
  const route = location.hash;
  main().innerHTML = `<div class="row between"><h1>Watchlists</h1><div class="row"><button class="btn sm" id="wlNew">+ New list</button>${wl && !wl.virtual ? `<button class="btn sm" id="wlRen">Rename</button><button class="btn sm danger" id="wlDel">Delete</button>` : ''}${wl && wl.virtual ? '<button class="btn sm" id="wlCopy">Copy as my own list</button>' : ''}</div></div>
  <div class="row" style="margin-bottom:10px;align-items:center;flex-wrap:nowrap"><label class="small muted" style="white-space:nowrap">List</label><select class="in" id="wlPick" style="flex:1;min-width:0;max-width:560px;font-weight:600">
    <optgroup label="My watchlists">${[...WS.watchlists].sort((a, b) => byName(a.name, b.name)).map(w => `<option value="${esc(w.id)}" ${w.id === cur ? 'selected' : ''}>${esc(w.name)} (${w.tickers.length})</option>`).join('')}</optgroup>
    ${MW.length ? `<optgroup label="Models">${[...MW].sort((a, b) => byName(a.name, b.name)).map(w => `<option value="${esc(w.id)}" ${w.id === cur ? 'selected' : ''}>◧ ${esc(w.name)} (${w.tickers.length})</option>`).join('')}</optgroup>` : ''}</select></div>
  ${wl ? `<div class="card">
    <div class="row wl-bar">
      <label class="small muted">View</label><select class="in sm" id="wlView">${WV.all().map(v => `<option value="${esc(v.id)}" ${v.id === view.id ? 'selected' : ''}>${esc(v.name)}${v.builtin && (WS.wlViews || []).some(m => m.id === v.id) ? ' (edited)' : ''}</option>`).join('')}<option disabled>──────────</option><option value="__new">＋ Add a new view…</option></select>
      <button class="btn sm pri" id="wlCols">☰ Columns</button>
      <div class="seg sm" id="wlRet"><button data-r="tr" class="${view.ret !== 'pr' ? 'on' : ''}" title="Dividends reinvested">Total return</button><button data-r="pr" class="${view.ret === 'pr' ? 'on' : ''}" title="Price only">Price</button></div>
      <label class="small"><input type="checkbox" id="wlHeat" ${view.heat ? 'checked' : ''}> Heat map</label>
      <span class="spacer"></span><button class="btn sm" id="wlCsv">⤓ CSV</button>
    </div>
    ${wl && wl.virtual ? `<p class="small" style="margin:8px 0">Holdings of the model <a href="#/models/${esc(wl.model.id)}"><b>${esc(wl.model.name)}</b></a>${wl.model.comp && wl.model.comp.length ? ' (looked through to the underlying funds)' : ''}, updated automatically when the model changes. Edit holdings in the model; the Model weight column shows each target weight.</p>` : `<div class="row" style="margin:8px 0"><input class="in" id="wlAdd" placeholder="Add tickers: AAPL, VTI, FXAIX" style="flex:1;min-width:180px;text-transform:uppercase"><button class="btn pri" id="wlAddBtn">Add</button><label class="small" style="white-space:nowrap"><input type="checkbox" id="wlMassOn"> Mass upload tickers</label></div><div id="wlMass"></div>`}
    <div class="tbl-wrap wl-wrap"><table class="t wl" id="wlT"><tr><td class="muted">Calculating…</td></tr></table></div>
    <div class="tiny muted" style="margin-top:8px" id="wlNote"></div></div>` : '<p>No watchlists yet.</p>'}`;
  $('#wlPick').onchange = e => { LS.set('dmwp:wl', e.target.value); vWatch(); };
  $('#wlNew').onclick = async () => { const n = await ask('New watchlist name'); if (!n) return; const w = { id: uid(), name: n, tickers: [], view: wl ? wl.view : 'v_over' }; WS.watchlists.push(w); saveWS(); LS.set('dmwp:wl', w.id); vWatch(); };
  if (!wl) return;
  if (wl.virtual) $('#wlCopy').onclick = async () => { const n = await ask('Name for the copy', wl.name); if (!n) return; const w = { id: uid(), name: n, tickers: [...wl.tickers], view: wl.view, notes: JSON.parse(JSON.stringify(wl.notes || {})) }; WS.watchlists.push(w); saveWS(); LS.set('dmwp:wl', w.id); vWatch(); };
  if (!wl.virtual) $('#wlRen').onclick = async () => { const n = await ask('Rename watchlist', wl.name); if (n) { wl.name = n; saveWS(); vWatch(); } };
  if (!wl.virtual) $('#wlDel').onclick = async () => { if (await sure(`Delete "${wl.name}"?`)) { WS.watchlists = WS.watchlists.filter(w => w !== wl); saveWS(); vWatch(); } };
  const addList = async ts => {
    wl.notes = wl.notes || {}; const fresh = ts.filter(t => !wl.tickers.includes(t)); wl.tickers.push(...fresh);
    // remember the price on the day each ticker was added (a few lookups at a time)
    for (let i = 0; i < fresh.length; i += 6) await Promise.all(fresh.slice(i, i + 6).map(async t => { const q = await Q.get(t).catch(() => null); if (q && isNum(q.p)) wl.notes[t] = { ...(wl.notes[t] || {}), addP: q.p, addD: wd.etToday() }; }));
    saveWS(); vWatch();
  };
  const add = () => addList([...new Set($('#wlAdd').value.toUpperCase().split(/[\s,;]+/).filter(Boolean))]);
  if (!wl.virtual) $('#wlAddBtn').onclick = add; if (!wl.virtual) $('#wlAdd').onkeydown = e => { if (e.key === 'Enter') add(); };
  if (!wl.virtual) $('#wlMassOn').onchange = e => wlMassBox($('#wlMass'), e.target.checked, wl, addList);
  $('#wlView').onchange = async e => {
    if (e.target.value !== '__new') { wl.view = e.target.value; persist(); vWatch(); return; }
    e.target.value = view.id;   // until a name is given
    const n = await ask('Name for the new view — pick its columns next', 'My view'); if (!n) return;
    const nv = { id: 'u' + uid(), name: n.trim(), cols: [], labels: {}, ret: view.ret, heat: view.heat, sum: view.sum };   // blank slate
    WV.save(nv); wl.view = nv.id; persist(); vWatch(); wlColumns(wl, WV.get(nv.id));
  };
  $('#wlCols').onclick = () => wlColumns(wl, view);
  $$('#wlRet button').forEach(b => b.onclick = () => { view.ret = b.dataset.r; WV.save(view); vWatch(); });
  $('#wlHeat').onchange = e => { view.heat = e.target.checked; WV.save(view); draw(); };

  // load everything once, then redraw cheaply (sort / live ticks)
  const missing = wl.tickers.filter(pending);
  const cols = (wl.virtual && !view.cols.includes('mw') ? ['mw', ...view.cols] : view.cols).map(id => WCOL[id]).filter(Boolean);
  const needB = cols.some(c => /^rel|beta3|corr3|r2|te3|upcap|dncap/.test(c.id) || c.g === 'Returns' || c.g === 'Calendar years');
  const benchCalc = needB ? await wlCalc(bench, null) : null;
  const rows = [];
  for (const t of wl.tickers) { const o = await wlCalc(t, bench).catch(() => null); rows.push({ t, o }); }
  if (location.hash !== route) return;
  const sortKey = 'dmwp:wlsort:' + view.id;
  const tr = view.ret !== 'pr';
  async function draw() {
    if (location.hash !== route || !$('#wlT')) return;
    const sort = LS.get(sortKey, { k: null, d: -1 });
    const Bq = benchCalc ? await Q.get(bench).catch(() => null) : null; const B = benchCalc ? wlLive(benchCalc, Bq) : null;
    const data = [];
    for (const { t, o } of rows) {
      if (!o) { data.push({ t, vals: null }); continue; }
      const q = await Q.get(t).catch(() => null);
      const x = { t, o, q, m: metaOf(t), L: wlLive(o, q), tr, B, note: (wl.notes || {})[t] || {}, mw: wl.weights ? wl.weights[t] : null };
      data.push({ t, x, vals: cols.map(c => { try { const v = c.get(x); return isNum(v) && !isFinite(v) ? null : v; } catch (e) { return null; } }) });
    }
    if (sort.k !== null && sort.k !== undefined) {
      const i = cols.findIndex(c => c.id === sort.k);
      data.sort((a, b) => {
        if (sort.k === 't') return a.t < b.t ? -sort.d : sort.d;
        const va = a.vals ? a.vals[i] : null, vb = b.vals ? b.vals[i] : null;
        if (va === null || va === undefined || va === '') return 1; if (vb === null || vb === undefined || vb === '') return -1;
        return (typeof va === 'number' ? va - vb : String(va).localeCompare(String(vb))) * sort.d;
      });
    }
    // heat map: rank-based shading within each numeric column
    const HEAT = ['pct', 'pctn', 'x', 'x1', 'w'], LOWER = new Set(['er', 'dncap', 'vol1', 'vol3', 'vol5', 'te3', 'atr', 'pe', 'fpe', 'pb', 'top10']);
    const colVals = cols.map((c, ci) => data.map(r => r.vals && r.vals[ci]).filter(isNum).sort((a, b) => a - b));
    const heatOf = (ci, v) => { if (!view.heat || !isNum(v) || !HEAT.includes(cols[ci].k)) return ''; const vs = colVals[ci]; if (vs.length < 3) return ''; let p = vs.indexOf(v) / (vs.length - 1) - 0.5; if (LOWER.has(cols[ci].id)) p = -p; return ` style="background:${p >= 0 ? `rgba(31,138,76,${(p * 0.55).toFixed(2)})` : `rgba(192,57,43,${(-p * 0.55).toFixed(2)})`}"`; };
    const label = c => (view.labels && view.labels[c.id]) || c.l.replace(' vs bm', ' vs ' + bench.replace('^', ''));
    const hdr = `<tr><th class="sort l stick" data-k="t">Ticker${sort.k === 't' ? (sort.d > 0 ? ' ▲' : ' ▼') : ''}</th>${cols.map(c => `<th class="sort ${c.k === 'txt' || c.k === 'note' ? 'l' : ''}" data-k="${c.id}" title="${esc(c.desc)}">${esc(label(c))}${sort.k === c.id ? (sort.d > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}<th></th></tr>`;
    const body = data.map(({ t, x, vals }) => `<tr class="click" data-t="${esc(t)}"><td class="stick">${tkLink(t)}<span class="nm">${esc((nameOf(t) || (pending(t) ? 'loading…' : '')).slice(0, 34))}</span></td>${vals ? cols.map((c, i) => { const h = wlCell(c, vals[i], x); const hs = heatOf(i, vals[i]); return hs ? h.replace('<td', '<td' + hs) : h; }).join('') : `<td colspan="${cols.length}" class="txt l muted">${pending(t) ? 'Loading data…' : 'No price data'}</td>`}<td><button class="btn sm ghost" data-rm="${esc(t)}" title="Remove from list">✕</button></td></tr>`).join('');
    // summary rows: average & median of each numeric column
    const stat = (f) => cols.map((c, i) => { const vs = data.map(r => r.vals && r.vals[i]).filter(isNum); if (!vs.length || !['pct', 'pctn', 'x', 'x1', 'w', 'rsi', 'big$', 'int'].includes(c.k)) return '<td></td>'; return wlCell(c, f(vs), { o: {} }); }).join('');
    const avg = a => a.reduce((x, y) => x + y, 0) / a.length, med = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
    const foot = data.length > 1 && view.sum !== false ? `<tr class="tot"><td class="stick txt">Average</td>${stat(avg)}<td></td></tr><tr class="tot2"><td class="stick txt">Median</td>${stat(med)}<td></td></tr>` : '';
    const benchRow = B && view.cols.some(id => WCOL[id] && WCOL[id].g === 'Returns') ? (() => { const x = { t: bench, o: benchCalc, q: Bq, m: metaOf(bench), L: B, tr, B, note: {} }; return `<tr class="bm"><td class="stick txt">${esc(bench.replace('^', ''))} <span class="muted tiny">benchmark</span></td>${cols.map(c => { let v = null; if (c.g === 'Returns' || c.g === 'Calendar years' || c.g === 'Risk' && !/beta3|corr3|r2|te3|upcap|dncap/.test(c.id)) { try { v = c.get(x); } catch (e) { } return wlCell(c, v, x); } return '<td></td>'; }).join('')}<td></td></tr>`; })() : '';
    $('#wlT').innerHTML = hdr + body + benchRow + foot;
    $$('#wlT th.sort').forEach(th => th.onclick = () => { const k = th.dataset.k; LS.set(sortKey, { k, d: sort.k === k ? -sort.d : (k === 't' ? 1 : -1) }); draw(); });
    $$('#wlT tr.click').forEach(tr => tr.onclick = async e => {
      const ed = e.target.closest('[data-edit]'); const t = tr.dataset.t;
      if (ed) { wl.notes = wl.notes || {}; const nt = wl.notes[t] = wl.notes[t] || {};
        if (ed.dataset.edit === 'note') { const v = await ask(`Note for ${t}`, nt.note || ''); if (v !== null) { nt.note = v; persist(); draw(); } }
        else { const v = await ask(`Target price for ${t}`, nt.target ?? ''); if (v !== null) { nt.target = v === '' ? null : +String(v).replace(/[$,]/g, ''); persist(); draw(); } }
        return; }
      if (e.target.dataset.rm || e.target.closest('a')) return; openT(t);
    });
    if (wl.virtual) $$('#wlT [data-rm]').forEach(b => b.remove());
    $$('[data-rm]').forEach(b => b.onclick = e => { e.stopPropagation(); wl.tickers = wl.tickers.filter(x => x !== b.dataset.rm); saveWS(); vWatch(); });
    WL_LAST = { cols, data, label, bench };
    $$('#wlT td.dspk').forEach(td => { const t = td.dataset.t, x = data.find(r => r.t === t); daySpark(td, t, 84, 22, x && x.x && x.x.q); });
  }
  await draw();
  { const route0 = location.hash; metaFill(wl.tickers).then(n => { if (n && location.hash === route0) draw(); }); }   // names for tickers loaded on demand
  $('#wlCsv').onclick = () => { const L = WL_LAST; if (!L) return; const lines = [['Ticker', 'Name', ...L.cols.map(L.label)].join(',')].concat(L.data.map(r => [r.t, '"' + (nameOf(r.t) || '').replace(/"/g, '""') + '"', ...L.cols.map((c, i) => { const v = r.vals ? r.vals[i] : ''; return c.k === 'spark' || c.k === 'day' ? '' : isNum(v) ? (['pct', 'pctn'].includes(c.k) ? (v * 100).toFixed(4) : v) : '"' + String(v ?? '').replace(/"/g, '""') + '"'; })].join(','))); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' })); a.download = `${wl.name} - ${view.name}.csv`; a.click(); };
  const setNote = () => { const el = $('#wlNote'); if (el) el.innerHTML = `${tr ? 'Returns are total return (dividends reinvested)' : 'Returns are price only'}; 1Y and longer use the same calendar date, and 2Y+ are annualized. How each column is calculated: returns ${mi('ret.period')} risk ${mi('vol')} technicals ${mi('sma')} 52-week ${mi('hi52.intra')} · <a href="#/methodology">all methods</a>. ${(() => { const st = FMPX.status(); return FMPX.key() || !WS.settings.finnhub ? (st.ok ? st.msg : `<b class="down">⚠ ${esc(st.msg)}</b>`) : 'Prices refresh every 20 seconds (Finnhub) and are folded into today\'s WTD/MTD/QTD/YTD.'; })()} Mutual funds show end-of-day NAV. Hover or long-press a column header to see what it means. Relative and beta columns use ${esc(bench)}.`; }; setNote();
  QW.watch(wl.tickers);
  clearInterval(window._wlT); window._wlT = setInterval(() => { if (location.hash !== route) return clearInterval(window._wlT); draw().then(setNote); }, 20000);
  if (missing.length) { $('#wlNote').insertAdjacentHTML('beforebegin', '<div id="wlLoad"></div>'); loadPanel($('#wlLoad'), missing, () => { for (const t of missing) for (const k of Object.keys(WLC)) if (k.startsWith(t + '|')) delete WLC[k]; vWatch(); }); }
}
let WL_LAST = null;

/* ---- column picker: search, tick to add/remove, reorder, rename, benchmark, save views ---- */
/* ---- mass upload: paste anything (commas, spaces, tabs, one per line, a spreadsheet column) ---- */
const WL_SKIP = new Set(['TICKER', 'TICKERS', 'SYMBOL', 'SYMBOLS', 'SYM', 'NAME', 'WEIGHT', 'SHARES', 'PRICE', 'VALUE', 'AND', 'THE', 'INC', 'CORP', 'CO', 'LTD', 'ETF', 'FUND', 'CLASS', 'N/A', 'NA', 'TOTAL']);
let WL_KNOWN = null;
async function wlKnownSet() {
  if (WL_KNOWN) return WL_KNOWN;
  const k = new Set([...D.universe, ...Object.keys(D.meta || {})]);
  const S = await dataFile('data/market/screener.json'); if (S && S.rows) S.rows.forEach(r => k.add(r[0]));
  return WL_KNOWN = k;
}
function wlParse(text, known) {
  const seen = new Set(), ok = [], unknown = [];
  text.toUpperCase().split(/[\s,;|]+/).forEach(raw => {
    let t = raw.replace(/^\$/, '').replace(/^["'(\[]+|["')\].:]+$/g, '');
    if (!t || WL_SKIP.has(t) || /^[\d.,%$-]+$/.test(t) || !/^[A-Z0-9^][A-Z0-9.\-=^/]{0,11}$/.test(t)) return;
    if (t.includes('.') && !known.has(t) && known.has(t.replace(/\./g, '-'))) t = t.replace(/\./g, '-');   // BRK.B → BRK-B
    if (seen.has(t)) return; seen.add(t);
    (known.has(t) || t === 'CASH' || /^\^|=F$/.test(t) ? ok : unknown).push(t);
  });
  return { ok, unknown };
}
function wlMassBox(el, on, wl, addList) {
  if (!on) { el.innerHTML = ''; return; }
  el.innerHTML = `<div class="card" style="margin:6px 0;padding:10px"><textarea class="in" id="wlMassT" rows="6" style="width:100%;text-transform:uppercase;font-family:var(--mono)" placeholder="Paste tickers any way you like:&#10;AAPL, MSFT, NVDA&#10;VTI VXUS BND&#10;or one per line, or a column copied from Excel"></textarea>
    <div id="wlMassP" class="small muted" style="margin-top:6px">Paste, then check the list below before adding.</div></div>`;
  const ta = el.querySelector('#wlMassT'), pv = el.querySelector('#wlMassP');
  const preview = async () => {
    const known = await wlKnownSet(), { ok, unknown } = wlParse(ta.value, known);
    const dup = ok.concat(unknown).filter(t => wl.tickers.includes(t)), okN = ok.filter(t => !wl.tickers.includes(t)), unN = unknown.filter(t => !wl.tickers.includes(t));
    if (!okN.length && !unN.length) { pv.innerHTML = dup.length ? `All ${dup.length} are already on this list.` : 'Paste, then check the list below before adding.'; return; }
    pv.innerHTML = `${okN.length ? `<div><b>${okN.length} ticker${okN.length > 1 ? 's' : ''} to add:</b> ${okN.map(esc).join(', ')}</div>` : ''}
      ${unN.length ? `<div style="margin-top:4px" class="down"><b>${unN.length} not recognized:</b> ${unN.map(esc).join(', ')}</div><label class="small"><input type="checkbox" id="wlMassUn"> Add these too (small caps, new listings or typos — they'll load on demand)</label>` : ''}
      ${dup.length ? `<div class="tiny">Already on the list, skipped: ${dup.map(esc).join(', ')}</div>` : ''}
      <div class="row" style="margin-top:8px;gap:8px"><button class="btn pri sm" id="wlMassGo">Add ${okN.length + (unN.length && !okN.length ? unN.length : 0)}</button><button class="btn sm ghost" id="wlMassX">Clear</button></div>`;
    const go = el.querySelector('#wlMassGo'), un = el.querySelector('#wlMassUn');
    const cnt = () => okN.length + (un && un.checked ? unN.length : 0); if (un) { un.checked = !okN.length; un.onchange = () => go.textContent = `Add ${cnt()}`; } go.textContent = `Add ${cnt()}`;
    go.onclick = async () => { const list = okN.concat(un && un.checked ? unN : []); if (!list.length) return; go.disabled = true; go.textContent = 'Adding…'; await addList(list); toast(`Added ${list.length} ticker${list.length > 1 ? 's' : ''}`); };
    el.querySelector('#wlMassX').onclick = () => { ta.value = ''; preview(); };
  };
  ta.oninput = debounce(preview, 250); ta.focus();
}
function wlColumns(wl, view) {
  const o = document.createElement('div'); o.className = 'modal';
  let cols = [...view.cols]; const labels = { ...(view.labels || {}) };
  const groups = [...new Set(WCOLS.map(c => c.g))];
  const render = (q = '') => {
    const ql = q.toLowerCase();
    o.innerHTML = `<div class="mbox wide"><div class="row between"><h3 style="margin:0">Columns — ${esc(view.name)}</h3><button class="btn sm" data-x>✕</button></div>
    <div class="colpick">
      <div><input class="in" id="cpQ" placeholder="Search ${WCOLS.length} columns…" value="${esc(q)}" style="width:100%;margin-bottom:8px">
        <div class="cplist">${groups.map(g => { const cs = WCOLS.filter(c => c.g === g && (!ql || (c.l + ' ' + c.desc + ' ' + g).toLowerCase().includes(ql))); return cs.length ? `<div class="cpg">${esc(g)}</div>${cs.map(c => `<label class="cpi"><input type="checkbox" data-c="${c.id}" ${cols.includes(c.id) ? 'checked' : ''}><span><b>${esc(c.l)}</b><br><span class="tiny muted">${esc(c.desc)}</span></span></label>`).join('')}` : ''; }).join('')}</div></div>
      <div><div class="cpg">Shown (in order) — ${cols.length}</div><div class="cpord">${cols.map((id, i) => `<div class="cpo" data-i="${i}"><span class="cpl"><span class="cph" data-drag="${i}" title="Drag to reorder">⠿</span>${esc(labels[id] || WCOL[id].l)}</span><span><button class="btn sm ghost" data-up="${i}" title="Move up">↑</button><button class="btn sm ghost" data-dn="${i}" title="Move down">↓</button><button class="btn sm ghost" data-rn="${id}" title="Rename">✎</button><button class="btn sm ghost" data-rx="${id}" title="Remove">✕</button></span></div>`).join('')}</div>
        <div class="cpg" style="margin-top:12px">Benchmark for relative, beta &amp; capture columns</div>
        <input class="in" id="cpB" value="${esc(WS.settings.wlBench || 'SPY')}" style="width:120px;text-transform:uppercase">
        <div class="cpg" style="margin-top:12px">Options</div>
        <label class="small"><input type="checkbox" id="cpSum" ${view.sum !== false ? 'checked' : ''}> Average &amp; median rows</label>
      </div>
    </div>
    <div class="row" style="justify-content:flex-end;margin-top:14px;flex-wrap:wrap">
      ${view.builtin && (WS.wlViews || []).some(m => m.id === view.id) ? '<button class="btn" data-reset>Reset to default</button>' : ''}
      ${!view.builtin ? '<button class="btn" data-ren>Rename view</button><button class="btn danger" data-del>Delete view</button>' : ''}
      <button class="btn" data-new>Save as new view…</button>
      <button class="btn pri" data-ok>Apply${view.builtin ? '' : ' & save'}</button></div></div>`;
    const qi = o.querySelector('#cpQ'); qi.oninput = () => { const p = qi.selectionStart; render(qi.value); const n = o.querySelector('#cpQ'); n.focus(); n.setSelectionRange(p, p); };
    o.querySelectorAll('[data-c]').forEach(cb => cb.onchange = () => { const id = cb.dataset.c; cols = cb.checked ? [...cols, id] : cols.filter(x => x !== id); render(qi.value); });
    // drag a row by its ⠿ handle (mouse, touch or pen); the list auto-scrolls near its edges
    o.querySelectorAll('[data-drag]').forEach(hd => hd.onpointerdown = e => {
      e.preventDefault();
      const box = o.querySelector('.cpord'), row = hd.closest('.cpo');
      row.classList.add('drag');   // listen on window: moving the row in the DOM would drop a pointer capture on the handle
      let lastY = e.clientY, timer = null;
      const place = y => {
        const rows = [...box.querySelectorAll('.cpo')].filter(r => r !== row);
        const after = rows.find(r => { const b = r.getBoundingClientRect(); return y < b.top + b.height / 2; });
        if (after) box.insertBefore(row, after); else box.appendChild(row);
      };
      const edge = () => { const b = box.getBoundingClientRect(), d = lastY < b.top + 30 ? -8 : lastY > b.bottom - 30 ? 8 : 0; if (d) { box.scrollTop += d; place(lastY); } };
      timer = setInterval(edge, 16);
      const move = ev => { if (ev.pointerId !== e.pointerId) return; ev.preventDefault(); lastY = ev.clientY; place(ev.clientY); };
      const end = ev => {
        if (ev.pointerId !== e.pointerId) return;
        clearInterval(timer); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end);
        const st = box.scrollTop, order = [...box.querySelectorAll('.cpo')].map(r => cols[+r.dataset.i]);
        if (order.join() !== cols.join()) cols = order;
        render(qi.value); const nb = o.querySelector('.cpord'); if (nb) nb.scrollTop = st;
      };
      window.addEventListener('pointermove', move, { passive: false }); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
    });
    o.querySelectorAll('[data-up]').forEach(b => b.onclick = () => { const i = +b.dataset.up; if (i > 0) [cols[i - 1], cols[i]] = [cols[i], cols[i - 1]]; render(qi.value); });
    o.querySelectorAll('[data-dn]').forEach(b => b.onclick = () => { const i = +b.dataset.dn; if (i < cols.length - 1) [cols[i + 1], cols[i]] = [cols[i], cols[i + 1]]; render(qi.value); });
    o.querySelectorAll('[data-rx]').forEach(b => b.onclick = () => { cols = cols.filter(x => x !== b.dataset.rx); render(qi.value); });
    o.querySelectorAll('[data-rn]').forEach(b => b.onclick = async () => { const id = b.dataset.rn; o.style.display = 'none'; const v = await ask('Column name', labels[id] || WCOL[id].l); o.style.display = ''; if (v !== null) { if (v && v !== WCOL[id].l) labels[id] = v; else delete labels[id]; } render(qi.value); });
    const close = () => o.remove();
    const commit = () => { const b = o.querySelector('#cpB').value.trim().toUpperCase() || 'SPY'; if (b !== (WS.settings.wlBench || 'SPY')) { WS.settings.wlBench = b; } return { cols, labels, sum: o.querySelector('#cpSum').checked }; };
    o.querySelector('[data-x]').onclick = close;
    o.querySelector('[data-ok]').onclick = () => { Object.assign(view, commit()); WV.save(view); close(); vWatch(); };
    o.querySelector('[data-new]').onclick = async () => { const c = commit(); o.style.display = 'none'; const n = await ask('Name for the new view', view.name + ' (mine)'); o.style.display = ''; if (!n) return; const v = { id: 'u' + uid(), name: n, ret: view.ret, heat: view.heat, ...c }; WV.save(v); wl.view = v.id; saveWS(); close(); vWatch(); };
    const rs = o.querySelector('[data-reset]'); if (rs) rs.onclick = () => { WV.reset(view.id); close(); vWatch(); };
    const rn = o.querySelector('[data-ren]'); if (rn) rn.onclick = async () => { o.style.display = 'none'; const n = await ask('Rename view', view.name); o.style.display = ''; if (n) { view.name = n; render(qi.value); } };
    const dl = o.querySelector('[data-del]'); if (dl) dl.onclick = async () => { o.style.display = 'none'; if (await sure(`Delete the view "${view.name}"?`)) { WV.del(view.id); WS.watchlists.forEach(w => { if (w.view === view.id) w.view = 'v_over'; }); saveWS(); close(); vWatch(); } else o.style.display = ''; };
  };
  o.onclick = e => { if (e.target === o) o.remove(); };
  document.body.appendChild(o); render();
}
