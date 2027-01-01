/* ===== Research Terminal — views ===== */
const main = () => $('#main');
const nav = (h) => { location.hash = h; };
const qspan = (t, f, extra = '') => `<span data-q="${esc(t)}" data-f="${f}" ${extra}>…</span>`;
/* ---------- Where a ticker opens ----------
   Every ticker click and the header search start on the research page: the fund page for ETFs, mutual funds and
   money-market funds, company research for stocks. Indexes, futures, FX, crypto and models have no research page, so
   they open the chart. Links point at #/open/T because the type often isn't known when the link is drawn; vOpen looks
   it up (meta file, on-demand file, screener snapshot, live FMP profile) and replaces the address, so Back skips it. */
const FUNDISH = new Set(['ETF', 'MUTUALFUND', 'MONEYMARKET']);
const chartOnly = t => /^[\^@]|=F$|=X$|-USD$/.test(t);
const noResearch = () => EDITION === 'free' && !FMPX.on();   // company research needs an FMP key; the free edition opens the chart
const stockRoute = t => (noResearch() ? '#/chart/' : '#/company/') + encodeURIComponent(t);
function openRoute(t) {
  t = String(t || '').trim().toUpperCase(); const e = encodeURIComponent(t);
  if (t.startsWith('#')) return '#/assets/' + encodeURIComponent(t.slice(1));
  if (chartOnly(t)) return '#/chart/' + e;
  const tp = D.meta[t] && D.meta[t].type;
  if (FUNDISH.has(tp)) return '#/funds/' + e;
  if (tp === 'INDEX' || tp === 'FUTURE' || tp === 'CRYPTO' || tp === 'FX') return '#/chart/' + e;
  if (tp) return stockRoute(t);
  return /^[A-Z]{4}X$/.test(t) ? '#/funds/' + e : null;   // type unknown: vOpen looks it up
}
const openHref = t => openRoute(t) || '#/open/' + encodeURIComponent(String(t).toUpperCase());
const openT = t => nav(openHref(t));
async function vOpen(t) {
  t = (t || '').trim().toUpperCase(); if (!t) return nav('#/markets');
  let r = openRoute(t);
  if (!r) { main().innerHTML = `<p class="muted small">Opening ${esc(t)}…</p>`; const h = location.hash; await metaFill([t]).catch(() => 0); if (location.hash !== h) return; r = openRoute(t) || stockRoute(t); }
  NAVBACK.replace(location.pathname + location.search + r);
}
const tkLink = t => `<a class="tk" href="${openHref(t)}">${esc(t)}</a>`;
const pending = t => !OD.have(t);
/* Loader card shown while a new ticker is fetched; re-runs `redo` when data lands */
function loadPanel(el, tickers, redo) {
  const route = location.hash;
  el.innerHTML = `<div class="notice" id="odMsg">Looking up ${esc(tickers.join(', '))}…</div>`;
  OD.ensure(tickers, txt => { const m = $('#odMsg'); if (m) m.textContent = txt; }).then(res => {
    if (location.hash !== route) return;
    const k = route + '|' + tickers.join(','); OD.tries = OD.tries || {};
    if (res.ok && (OD.tries[k] = (OD.tries[k] || 0) + 1) <= 2) return redo();
    if (res.ok) res = { ok: false, msg: `No data came back for ${tickers.join(', ')}. Check the symbol.` };
    const m = $('#odMsg'); if (!m) return;
    m.className = 'notice warn';
    m.innerHTML = res.msg === 'nogh' ? `${esc(tickers.join(', '))} isn't in your data set yet. To load new tickers automatically, connect GitHub once in <a href="#/settings">Settings</a> (token with Contents: read &amp; write).${WS.settings.finnhub ? '' : ' Add your Finnhub key there too for instant names and live prices.'}` : esc(res.msg);
  });
}

/* ---------- Today sparklines (iOS Stocks style) ----------
   The latest session's 5-minute line across the full session width (blank to the right while trading), a dotted
   line at the prior close, green above it / red below it. Used by the Markets tiles and the watchlist "Today" column. */
const DAYSPK = {};   // t -> last rendered svg, so 20-second redraws don't flicker
async function dayLine(t, q) {
  let s = await intraday(t).catch(() => null);
  const nowS = Date.now() / 1000, lastTs = s && s.ts.length ? s.ts[s.ts.length - 1] : 0;
  // robot file is behind during/after today's session: top up from FMP live bars (cached ~1 min)
  if (FMPX.on() && nowS - lastTs > 900) {
    const z = lastTs ? sessionOf(t, lastTs) : null, today = etParts(nowS).date;
    const done = z && z.key >= today && z.rel >= z.close - 5;
    if (!done) { const f = await intradayFMP(t).catch(() => null); if (f && f.ts.length && f.ts[f.ts.length - 1] > lastTs) s = f; }
  }
  if (!s || !s.ts.length || /-USD$|=X$/.test(t)) return null;
  const ss = s.ts.map(ts => sessionOf(t, ts)), inS = i => ss[i].rel >= ss[i].open && ss[i].rel < ss[i].close;
  let last = -1; for (let i = s.ts.length - 1; i >= 0; i--) if (inS(i)) { last = i; break; }
  if (last < 0) return null;
  const Z = ss[last], x = [], y = [];
  for (let i = 0; i <= last; i++) if (ss[i].key === Z.key && inS(i)) { x.push(ss[i].rel + 5); y.push(s.c[i]); }   // bar close sits at the bar's end
  x.unshift(Z.open); y.unshift(s.o[s.ts.findIndex((ts, i) => ss[i].key === Z.key && inS(i))]);
  // live price on the end (the closing auction isn't in the 5-minute bars)
  if (q && isNum(q.p) && q.ts) { const zq = sessionOf(t, q.ts); if (zq.key === Z.key && zq.rel > x[x.length - 1] - 5) { x.push(Math.min(zq.rel, Z.close)); y.push(q.p); } }
  // prior close: the daily close before this session (falls back to the quote's)
  let pc = null; const d = await prices(t).catch(() => null);
  if (d && d.d.length) { let k = d.d.length - 1; while (k >= 0 && d.d[k] >= Z.key) k--; if (k >= 0) pc = d.c[k]; }
  if (!isNum(pc) && q) pc = q.pc;
  return { x, y, open: Z.open, close: Z.close, pc, key: Z.key };
}
function daySparkSVG(L, w, h, dir) {
  if (!L || L.x.length < 2) return '';
  // a minimum height: a series quoted to 2 decimals that only ticks 4.98 <-> 4.99 (the 10-yr yield) must not fill the
  // box with square waves; moves smaller than 0.25% of the level stay small on the chart
  const vals = isNum(L.pc) ? [...L.y, L.pc] : L.y, mn0 = Math.min(...vals), mx0 = Math.max(...vals), pad = Math.max(0, Math.abs((mn0 + mx0) / 2) * 0.0025 - (mx0 - mn0)) / 2;
  const mn = mn0 - pad, mx = mx0 + pad, rg = mx - mn || 1;
  const X = m => ((m - L.open) / (L.close - L.open) * w).toFixed(1), Y = v => (h - 2 - (v - mn) / rg * (h - 4)).toFixed(1);
  const up = isNum(dir) ? dir >= 0 : !isNum(L.pc) || L.y[L.y.length - 1] >= L.pc;
  const base = isNum(L.pc) ? `<line x1="0" x2="${w}" y1="${Y(L.pc)}" y2="${Y(L.pc)}" stroke="var(--muted)" stroke-width="1" stroke-dasharray="1.5 2.5" opacity=".7"/>` : '';
  return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${base}<polyline fill="none" stroke="${up ? 'var(--up)' : 'var(--down)'}" stroke-width="1.5" stroke-linejoin="round" points="${L.x.map((m, i) => X(m) + ',' + Y(L.y[i])).join(' ')}"/></svg>`;
}
/* today's line for ticker t into element el (falls back to the 3-month line, still colored by today's move) */
async function daySpark(el, t, w, h, q) {
  if (!el) return;
  q = q || D.quotes[t] || await Q.get(t).catch(() => null);
  const L = await dayLine(t, q).catch(() => null);
  // color by the quote's day move when it's for the session drawn (matches the % shown next to it)
  const qd = q && q.ts ? sessionOf(t, q.ts).key : null, dir = q && isNum(q.pct) && (!L || qd === L.key) ? q.pct : null;
  let svg = L ? daySparkSVG(L, w, h, dir) : '';
  if (!svg) { const st = STATS[t] || await tickerStats(t).catch(() => null); if (st && st.spark) svg = sparkSVG(st.spark, w, h, isNum(dir) ? dir : st.d1); }
  if (svg) { DAYSPK[t + '|' + w] = svg; if (el.isConnected !== false) el.innerHTML = svg; }
}
const tileSpark = (el, t, q) => daySpark(el, t, 130, 28, q);

/* ---------- live quote updater ---------- */
/* yields quoted in percent: their daily change reads in basis points, not as a % of the yield */
const YIELD_IDX = new Set(['^TNX', '^IRX', '^FVX', '^TYX']);
const QW = {
  set: new Set(), timer: null,
  watch(ts) { ts.forEach(t => this.set.add(t)); this.tick(); if (!this.timer) this.timer = setInterval(() => this.tick(), 20000); },
  clear() { this.set.clear(); },
  async tick() {
    const ts = [...this.set], all = await Promise.all(ts.map(t => Q.get(t).catch(() => null)));   // parallel so FMP batches them
    for (const [i, t] of ts.entries()) {
      const q = all[i]; if (!q) continue;
      $$(`[data-q="${CSS.escape(t)}"]`).forEach(el => {
        const f = el.dataset.f;
        if (f === 'p') el.textContent = fmt.p(q.p);
        else if (f === 'spark') tileSpark(el, t, q);
        else if (f === 'chg') { el.textContent = (q.chg > 0 ? '+' : '') + fmt.p(q.chg); el.className = cls(q.chg); }
        else if (f === 'pct') { if (YIELD_IDX.has(t)) { const bp = (q.p - q.pc) * 100; el.textContent = isNum(bp) ? `${bp > 0 ? '+' : ''}${bp.toFixed(1)} bp` : '—'; el.className = cls(bp); } else { el.textContent = fmt.pct(q.pct); el.className = cls(q.pct); } }
        else if (f === 'both') { el.innerHTML = `<span class="${cls(q.chg)}">${q.chg > 0 ? '+' : ''}${fmt.p(q.chg)} (${fmt.pct(q.pct)})</span>`; }
        else if (f === 'ext') { const e = q.ext; el.innerHTML = e ? `${extLabel(e.kind)} <b class="num">${fmt.p(e.p)}</b> <span class="${cls(e.chg)}">${e.chg > 0 ? '+' : ''}${fmt.p(e.chg)} (${fmt.pct(e.pct)})</span>` : ''; }
        else if (f === 'src') { const d = q.ts ? new Date(q.ts * 1000) : null; el.textContent = (/close/.test(q.src) ? 'At close' : q.src) + (d ? ' · ' + (/close|NAV/.test(q.src) ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : fmtTZ(d.getTime(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ' + tzAbbr(d)) : ''); }
        else if (f === 'vs50' || f === 'vs200') { const st = STATS[t]; const m = st && st[f === 'vs50' ? 'sma50' : 'sma200']; const v = m ? q.p / m - 1 : null; el.textContent = fmt.pct(v, 1); el.className = cls(v); }
      });
    }
  }
};

/* ---------- Markets ---------- */
const MKT_TILES = [['^GSPC', 'S&P 500'], ['^IXIC', 'Nasdaq'], ['^DJI', 'Dow'], ['^RUT', 'Russell 2000'], ['^NDX', 'Nasdaq-100'], ['^VIX', 'VIX'], ['^TNX', '10-yr yield'], ['ES=F', 'S&P futures'], ['GC=F', 'Gold'], ['CL=F', 'Crude oil'], ['DX-Y.NYB', 'U.S. dollar'], ['BTC=F', 'Bitcoin']];
const SECTORS = [['XLK', 'Technology'], ['XLC', 'Communication'], ['XLY', 'Cons. Disc.'], ['XLF', 'Financials'], ['XLV', 'Health Care'], ['XLI', 'Industrials'], ['XLP', 'Cons. Staples'], ['XLE', 'Energy'], ['XLB', 'Materials'], ['XLU', 'Utilities'], ['XLRE', 'Real Estate']];
const ASSETS = [['SPY', 'US Large Cap'], ['QQQ', 'Nasdaq 100'], ['RSP', 'S&P Equal Wt'], ['IWM', 'US Small Cap'], ['EFA', 'Intl Developed'], ['EEM', 'Emerging Mkts'], ['AGG', 'US Agg Bonds'], ['TLT', 'Long Treasury'], ['HYG', 'High Yield'], ['GLD', 'Gold'], ['USO', 'Oil'], ['UUP', 'US Dollar']];
async function vMarkets() {
  main().innerHTML = `<div class="row between"><h1>Markets</h1><div class="row"><span class="small muted" id="puAt"></span><button class="btn sm" id="puRef">↻ Refresh</button><a class="btn sm" href="#/overnight">◐ Overnight &amp; 24/7 →</a></div></div>
  <div class="small muted" id="fresh" style="margin:-4px 0 8px"></div>
  ${EDITION === 'free' && D.mode !== 'live' ? '<a href="#/setup" style="display:block;text-decoration:none;color:var(--ink);margin:0 0 10px"><div class="notice warn" style="margin:0"><b>Free edition — not set up yet.</b> You\'re looking at demo data. <span class="small">Open the setup guide (about 15 minutes) →</span></div></a>' : ''}
  <a id="mxChip" href="#/mechanics" class="hide" style="display:block;text-decoration:none;color:var(--ink);margin:0 0 10px"></a>
  <div class="tiles" id="tiles">${MKT_TILES.map(([t, n]) => `<div class="tile" data-t="${t}"><div class="row between"><b>${esc(n)}</b><span class="tiny muted">${esc(t.replace('^', '').replace('=F', '').replace('-Y.NYB', ''))}</span></div><div class="p">${qspan(t, 'p')}</div><div class="small">${qspan(t, 'pct')}</div><div class="spk" data-q="${esc(t)}" data-f="spark"></div></div>`).join('')}</div>
  <div class="card" style="margin-top:14px"><div class="row between"><h2>U.S. indexes &amp; benchmarks</h2><span class="tiny muted">tap a row for its chart</span></div><div id="idxTbl"><p class="muted small">Loading…</p></div></div>
  <div id="puBody"><p class="muted small">Loading…</p></div>`;
  $$('#tiles .tile').forEach(el => el.onclick = () => openT(el.dataset.t));
  QW.watch(MKT_TILES.map(x => x[0]));
  prices('SPY').then(sp => { if ($('#fresh')) $('#fresh').innerHTML = D.mode === 'demo' ? 'Demo data — synthetic prices' : `Daily closes through ${esc(sp ? sp.d[sp.d.length - 1] : '—')} · quotes ${WS.settings.fmp ? 'real-time (FMP)' : WS.settings.finnhub ? 'real-time (Finnhub)' : feed('15-min delayed', 'delayed')} ${mi('mkt.tiles')} <a class="tiny" href="#/methodology">How numbers are calculated</a>`; });
  indexReturns($('#idxTbl'));
  dataFile('data/market/mechanics.json').then(M => { const el = $('#mxChip'), S = M && M.score; if (!el || !S) return; el.classList.remove('hide'); el.innerHTML = `<div class="notice" style="margin:0">⚡ <b>Market mechanics: <span class="${mxVerdictCls(S.verdict)}">${esc(S.verdict)}</span></b> <span class="small muted">(score ${S.total > 0 ? '+' : ''}${S.total} · ${S.parts.filter(p => p.s < 0).length} headwinds, ${S.parts.filter(p => p.s > 0).length} tailwinds${S.stretched ? ' · stretched setup' : ''})</span> <span class="small">Details →</span></div>`; });
  pulseSection();
  for (const el of $$('#tiles .tile')) { const s0 = await tickerStats(el.dataset.t); if (s0 && el.isConnected) tileSpark($('.spk', el), el.dataset.t); }
}

function yieldCurveSVG(y) {
  // 1M / 1Y ago = the close on/before the same date a month / year back, as in the table beside it (audit Dec 20, 2026:
  // 253 rows back was 2025-12-16 while the table used 2025-12-18)
  const n = y.d.length, ago = m => Math.max(0, _onOrBefore(y.d, _shiftD(y.d[n - 1], m)));
  const idx = [[n - 1, 'Today', 'var(--c1)', ''], [ago(1), '1M ago', 'var(--c2)', '4 3'], [ago(12), '1Y ago', 'var(--muted)', '2 3']];
  const W = 520, H = 230, pl = 36, pr = 12, pt = 14, pb = 34;
  const vals = idx.flatMap(([i]) => y.tenors.map(t => y.s[t][i])).filter(isNum);
  const mn = Math.floor(Math.min(...vals) * 4) / 4 - .25, mx = Math.ceil(Math.max(...vals) * 4) / 4 + .25;
  const X = k => pl + k / (y.tenors.length - 1) * (W - pl - pr), Y = v => pt + (mx - v) / (mx - mn) * (H - pt - pb);
  let g = '';
  for (let v = Math.ceil(mn * 2) / 2; v <= mx; v += 0.5) g += `<line x1="${pl}" x2="${W - pr}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--grid)"/><text x="${pl - 6}" y="${Y(v) + 4}" font-size="10" text-anchor="end" fill="var(--muted)">${v.toFixed(1)}</text>`;
  y.tenors.forEach((t, k) => g += `<text x="${X(k)}" y="${H - pb + 16}" font-size="10" text-anchor="middle" fill="var(--muted)">${t}</text>`);
  idx.reverse().forEach(([i, lab, c, dash]) => { const pts = y.tenors.map((t, k) => isNum(y.s[t][i]) ? `${X(k)},${Y(y.s[t][i])}` : null).filter(Boolean).join(' '); g += `<polyline points="${pts}" fill="none" stroke="${c}" stroke-width="${lab === 'Today' ? 2.2 : 1.5}" stroke-dasharray="${dash}"/>`; });
  const leg = idx.reverse().map(([i, lab, c]) => `<span class="chip" style="cursor:default"><span class="sw" style="background:${c}"></span>${lab} <span class="muted">${esc(y.d[i])}</span></span>`).join(' ');
  const t10 = y.s['10Y'] && y.s['10Y'][n - 1], t2 = y.s['2Y'] && y.s['2Y'][n - 1], t3m = y.s['3M'] && y.s['3M'][n - 1];
  return `<svg viewBox="0 0 ${W} ${H}" width="100%">${g}</svg><div class="row small">${leg}</div><div class="small muted" style="margin-top:6px">10Y–2Y spread <b class="num">${isNum(t10) && isNum(t2) ? ((t10 - t2) * 100).toFixed(0) + ' bp' : '—'}</b> · 10Y–3M <b class="num">${isNum(t10) && isNum(t3m) ? ((t10 - t3m) * 100).toFixed(0) + ' bp' : '—'}</b> · Source: ${D.mode === 'demo' ? 'demo' : esc(y.src || 'FRED') + ' (end of day)'}</div>`;
}

/* ---------- Watchlists ---------- */
/* Watchlists live in watch.js */

/* ---------- Chart ---------- */
/* chart ranges: w<n> = the last n minutes (ZOOM below); i<n> = n intraday sessions; calendar periods (m1 = one month back to the same date, like the return tables) */
const RANGES = [['15 min', 'w15'], ['1 hour', 'w60'], ['1D', 'i1'], ['5D', 'i5'], ['10D', 'i10'], ['1M', 'm1'], ['3M', 'm3'], ['6M', 'm6'], ['YTD', 'ytd'], ['1Y', 'y1'], ['3Y', 'y3'], ['5Y', 'y5'], ['10Y', 'y10'], ['Max', 'max']];
// key, label, default color (null = no line color)
const INDS = [['sma50', 'SMA 50', '#D4A017'], ['sma200', 'SMA 200', '#7A5AA6'], ['ema20', 'EMA 20', '#0E9F9F'], ['bb', 'Bollinger 20,2', '#5C8A2E'], ['vol', 'Volume', null], ['rsi', 'RSI 14', '#7A5AA6'], ['macd', 'MACD', '#00205B']];
const CH_DEF = { main: '#00205B', up: '#16A34A', down: '#DC2626', macdSig: '#E07B00', sma50: '#D4A017', sma200: '#7A5AA6', ema20: '#0E9F9F', bb: '#5C8A2E', rsi: '#7A5AA6', macd: '#00205B' };
const CMP_DEF = ['#E07B00', '#0E9F9F', '#C2185B', '#7A5AA6', '#2E7D32', '#5D4037'];
let CH = null;
/* close-up views: candle size in seconds and candles per view. "15 min" / "1 hour" are spelled out because 1M/3M/6M are months */
const ZOOM = { '15 min': { step: 60, n: 15, lab: '1-minute' }, '1 hour': { step: 300, n: 12, lab: '5-minute' } };
let ZEND = null, ZTK = '';   // close-up stepped back in time: the view ends at the last bar at or before ZEND (null = latest), for ticker ZTK
/* small color swatch that opens the device's native color picker */
const swatch = (key, color, title) => `<label class="swatch" title="${esc(title || 'Change color')}" style="background:${esc(color)}"><input type="color" data-ck="${esc(key)}" value="${esc(color)}"></label>`;
async function vChart(t) {
  t = (t || LS.get('dmwp:lastT', 'SPY')).toUpperCase(); LS.set('dmwp:lastT', t);
  if (pending(t)) await OD.profile(t);
  const S = LS.get('dmwp:chart', {});
  S.range = S.range || '1Y'; S.type = S.type || 'candle';
  if (!S.scaleV2) { S.scale = 'log'; S.scaleV2 = 1; }  /* log scale is the default everywhere */ S.ind = S.ind || { sma50: 1, sma200: 1, vol: 1, rsi: 1 };
  S.colors = Object.assign({}, CH_DEF, S.colors || {}); S.cmpColors = S.cmpColors || {};
  S.cmpList = S.cmpList || (S.cmp ? S.cmp.split(/[\s,;]+/).filter(Boolean) : []);
  const col = k => S.colors[k];
  const cmpCol = (ct, i) => S.cmpColors[ct] || CMP_DEF[i % CMP_DEF.length];
  const m = metaOf(t), tp = typeOf(t);
  main().innerHTML = `<div class="row between" style="align-items:flex-end"><div><h1 style="margin-bottom:2px">${esc(t.replace('^', ''))} <span class="small muted" style="font-family:var(--sans)">${esc(nameOf(t))}</span></h1>
    <div class="row"><span class="quote-big">${qspan(t, 'p')}</span><span style="font-size:16px">${qspan(t, 'both')}</span></div><div class="small">${qspan(t, 'ext')}</div><div class="small" id="ytdBoth"></div>${rateFutKey(t) ? '<div class="small" id="futYld"></div>' : ''}<div class="tiny muted">${qspan(t, 'src')}</div></div>
    <div class="row noprint">${tp !== 'INDEX' && tp !== 'FUTURE' && !t.startsWith('@') ? `<a class="btn sm" href="#/company/${encodeURIComponent(t)}">◎ Research</a>` : ''}${tp === 'ETF' || tp === 'MUTUALFUND' ? `<a class="btn sm" href="#/funds/${encodeURIComponent(t)}">Fund page</a>` : ''}<button class="btn sm" id="addWl">+ Watchlist</button><button class="btn sm" id="addAl" title="Create an alert">🔔 Alert</button><a class="btn sm" href="#/history/${encodeURIComponent(t)}" onclick="LS.set('dmwp:htab','Price history')">⌛ Prices</a></div></div>
  <div class="card chartcard" style="margin-top:10px">
    <div class="row between" style="margin-bottom:8px"><div class="seg" id="rng">${RANGES.map(([l]) => `<button class="${S.range === l ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="row"><div class="seg" id="typ">${[['candle', 'Candle'], ['ohlc', 'Bars'], ['line', 'Line'], ['area', 'Area']].map(([x, lb]) => `<button data-v="${x}" class="${S.type === x ? 'on' : ''}">${lb}</button>`).join('')}</div>
      <div class="seg" id="scl">${[['log', 'Log'], ['lin', 'Linear']].map(([k, l]) => `<button data-v="${k}" class="${S.scale === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="seg" id="bas" title="Price = what the ticker trades at (like Apple/Yahoo charts). Total return = price with dividends reinvested.">${[['pr', 'Price'], ['tr', 'Total return']].map(([k, l]) => `<button data-v="${k}" class="${(S.basis || 'pr') === k ? 'on' : ''}">${l}</button>`).join('')}</div></div></div>
    <div class="row" style="margin-bottom:8px" id="inds">
      <span class="chip on" style="cursor:default">${swatch('main', col('main'), 'Price line color')}${esc(t.replace('^', ''))}</span>
      <span class="chip on" style="cursor:default">${swatch('up', col('up'), 'Up-day color')}${swatch('down', col('down'), 'Down-day color')}Up / down</span>
      ${INDS.map(([k, l]) => `<span class="chip ${S.ind[k] ? 'on' : ''}" data-k="${k}">${CH_DEF[k] ? swatch(k, col(k), l + ' color') : ''}${k === 'macd' ? swatch('macdSig', col('macdSig'), 'MACD signal line color') : ''}<span class="lbl">${l}</span></span>`).join('')}</div>
    <div class="row" style="margin-bottom:8px" id="cmpRow">
      ${S.cmpList.map((ct, i) => `<span class="chip on" data-ct="${esc(ct)}">${swatch('cmp:' + ct, cmpCol(ct, i), ct + ' line color')}<b>${esc(ct)}</b><span class="x" data-rm="${esc(ct)}" title="Remove">✕</span></span>`).join('')}
      ${S.cmpList.length < 6 ? `<input class="in" id="cmpAdd" placeholder="+ Compare ticker" style="width:150px;text-transform:uppercase;padding:4px 8px;font-size:13px">` : ''}</div>
    <div class="row" id="zoomNav" style="margin-bottom:8px;display:none"></div>
    <div id="chart"></div><div class="tiny muted" id="chNote" style="margin-top:6px"></div>
  </div>
  <div class="card"><h2>Key stats</h2><div class="kv" id="kv"></div></div>
  ${tp === 'EQUITY' || (pending(t) && !/X$/.test(t)) ? '<div class="card" id="coCard"><h2>Company</h2><div id="co"></div></div>' : ''}`;
  CH = new Chart($('#chart')); if (ZTK !== t) { ZEND = null; ZTK = t; }
  if ($('#co')) coSummary(t, $('#co'));
  const redraw = async () => { S.cmp = S.cmpList.join(','); LS.set('dmwp:chart', S); await drawMain(t, S); };
  // intraday ranges keep moving during a live session (needs the FMP key on this device)
  { const route = location.hash; clearInterval(window._chT); window._chT = setInterval(() => { if (location.hash !== route) return clearInterval(window._chT); if (document.hidden || !(ZOOM[S.range] ? ZEND === null : /^\d+D$/.test(S.range)) || (CH && CH.M) || !FMPX.on()) return; if (/=F$/.test(t) || marketOpen() || (ZOOM[S.range] && /-USD$|=X$/.test(t))) drawMain(t, S); }, 60000); }
  $$('#rng button').forEach(b => b.onclick = () => { if (!ZOOM[S.range] || !ZOOM[b.textContent] || S.range === b.textContent) ZEND = null; S.range = b.textContent; $$('#rng button').forEach(x => x.classList.toggle('on', x === b)); redraw(); });
  $$('#typ button').forEach(b => b.onclick = () => { S.type = b.dataset.v; $$('#typ button').forEach(x => x.classList.toggle('on', x === b)); redraw(); });
  $$('#scl button').forEach(b => b.onclick = () => { S.scale = b.dataset.v; $$('#scl button').forEach(x => x.classList.toggle('on', x === b)); redraw(); });
  $$('#bas button').forEach(b => b.onclick = () => { S.basis = b.dataset.v; $$('#bas button').forEach(x => x.classList.toggle('on', x === b)); redraw(); });
  $$('#inds .chip[data-k]').forEach(c => c.onclick = e => { if (e.target.closest('.swatch')) return; S.ind[c.dataset.k] = !S.ind[c.dataset.k]; c.classList.toggle('on'); redraw(); });
  $$('.chartcard input[type=color]').forEach(inp => {
    inp.onclick = e => e.stopPropagation();
    inp.oninput = () => {
      const k = inp.dataset.ck, v = inp.value; inp.parentElement.style.background = v;
      if (k.startsWith('cmp:')) S.cmpColors[k.slice(4)] = v; else S.colors[k] = v;
      redraw();
    };
  });
  $$('#cmpRow [data-rm]').forEach(x => x.onclick = e => { e.stopPropagation(); S.cmpList = S.cmpList.filter(c => c !== x.dataset.rm); redraw().then(() => vChart(t)); });
  if ($('#cmpAdd')) $('#cmpAdd').onkeydown = e => { if (e.key !== 'Enter') return; const add = $('#cmpAdd').value.toUpperCase().split(/[\s,;]+/).filter(c => c && c !== t && !S.cmpList.includes(c)); S.cmpList = [...S.cmpList, ...add].slice(0, 6); redraw().then(() => vChart(t)); };
  if ($('#cmpAdd')) $('#cmpAdd').onchange = () => $('#cmpAdd').onkeydown({ key: 'Enter' });
  $('#addAl').onclick = () => alertQuick(t);
  $('#addWl').onclick = async () => { const k = await choose(`Add ${t} to which watchlist?`, WS.watchlists.map(w => w.name)); const w = k === null ? null : WS.watchlists[+k]; if (w && !w.tickers.includes(t)) { w.tickers.push(t); saveWS(); toast(`Added to ${w.name}`); } };
  QW.watch([t]);
  if (rateFutKey(t)) { const fy = async () => { const el = $('#futYld'); if (!el) return false; await futYieldPrep(); const q = await Q.get(t).catch(() => null); if (q && $('#futYld')) $('#futYld').innerHTML = futYieldHTML(futYield(t, q.p, q.pc, q.ts)); return true; };
    fy(); const tk = setInterval(async () => { if (!(await fy())) clearInterval(tk); }, 20000); }
  await redraw();
  const st = await tickerStats(t);
  const kv = [];
  const wc = await wlCalc(t, null).catch(() => null);
  let px = st ? st.last : null;   // latest price: live during the session, else the official close
  if (wc) {
    const q = await Q.get(t).catch(() => null), Lv = wlLive(wc, q), y0 = Lv.asOf.slice(0, 4) + '-01-01'; px = Lv.price;
    const both = (a, b) => `<span class="${cls(a)}">${fmt.pct(a)}</span> <span class="muted">/</span> <span class="${cls(b)}" style="font-weight:500">${fmt.pct(b)}</span>`;
    kv.push([`YTD <span class="muted tiny">total / price</span>${mi('ret.todate')}`, both(Lv.ret(y0, true), Lv.ret(y0, false))], [`1Y <span class="muted tiny">total / price</span>${mi('ret.period')}`, both(Lv.retBack(0, 1, true), Lv.retBack(0, 1, false))], [`3Y ann. <span class="muted tiny">total / price</span>${mi('ret.ann')}`, both(Lv.ann(3, true), Lv.ann(3, false))], [`5Y ann. <span class="muted tiny">total / price</span>${mi('ret.ann')}`, both(Lv.ann(5, true), Lv.ann(5, false))], [`10Y ann. <span class="muted tiny">total / price</span>${mi('ret.ann')}`, both(Lv.ann(10, true), Lv.ann(10, false))], ['TTM dist. yield', isNum(wc.ttmYld) ? (wc.ttmYld * 100).toFixed(2) + '%' : '—']);
    const yb = $('#ytdBoth'); if (yb) yb.innerHTML = `YTD <b class="${cls(Lv.ret(y0, true))}">${fmt.pct(Lv.ret(y0, true))}</b> total return · <b class="${cls(Lv.ret(y0, false))}">${fmt.pct(Lv.ret(y0, false))}</b> price <span class="muted tiny">(from Dec 31 close ${fmt.p(wc.s.c[wd.before(wc.s.d, y0)])})</span>${mi('ret.todate')}`;
  }
  if (st) kv.push([`52-wk range${mi('hi52.intra')}`, `${fmt.p(st.lo52)} – ${fmt.p(st.hi52)}`], [`52-wk closing range${mi('hi52.close')}`, `${fmt.p(st.lo52c)} – ${fmt.p(st.hi52c)}`], [`From 52-wk high${mi('hi52.intra')}`, fmt.pct(px / st.hi52 - 1, 1)], [`vs SMA 50${mi('sma')}`, fmt.pct(st.sma50 ? px / st.sma50 - 1 : null, 1) + (st.sma50 ? ` <span class="tiny muted">${fmt.p(st.sma50)}</span>` : '')], [`vs SMA 200${mi('sma')}`, fmt.pct(st.sma200 ? px / st.sma200 - 1 : null, 1) + (st.sma200 ? ` <span class="tiny muted">${fmt.p(st.sma200)}</span>` : '')], [`RSI 14${mi('rsi')}`, fmt.x(st.rsi, 1)], [`Avg vol (3M)${mi('avgvol')}`, `${fmt.big(st.avgVol)} sh <span class="tiny muted">≈ $${fmt.big(st.avgVol * px)}/day</span>`], ['History from', st.first]);
  if (m.erPct != null) kv.push([`Expense ratio${mi('fund.facts')}`, fmt.w(m.erPct)]);
  if (m.aum) kv.push([`Assets${mi('fund.facts')}`, '$' + fmt.big(m.aum)]);
  if (m.category) kv.push(['Category', esc(m.category)]);
  if (m.sector) kv.push(['Sector', esc(m.sector)]);
  if (m.mcap) kv.push([`Market cap${mi('fmp.mcap')}`, '$' + fmt.big(m.mcap)]);
  if (m.pe) kv.push([`P/E (ttm)${mi(['ETF', 'MUTUALFUND'].includes(typeOf(t)) ? 'fund.pe' : 'fmp.ratios')}`, fmt.x(m.pe, 1)]);
  $('#kv').innerHTML = st ? kv.map(([k, v]) => `<div>${k}<b>${v}</b></div>`).join('') : `<p class="muted small">Stats appear once the history loads.</p>`;
}
/* Daily bars -> weekly or monthly bars (absolute end indexes kept so daily indicators can be sampled) */
function aggregateBars(x, o, h, l, c, v, i0, per) {
  const key = d => { if (per === 'M') return d.slice(0, 7); const dt = new Date(d + 'T12:00:00Z'); dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7)); return dt.toISOString().slice(0, 10); };
  const R = { x: [], o: [], h: [], l: [], c: [], v: [], end: [] };
  let k = null;
  for (let i = i0; i < x.length; i++) {
    const kk = key(x[i]);
    if (kk !== k) { k = kk; R.x.push(per === 'M' ? x[i].slice(0, 7) + '-01' : x[i]); R.o.push(o[i]); R.h.push(h[i]); R.l.push(l[i]); R.c.push(c[i]); R.v.push(v[i] || 0); R.end.push(i); }
    else { const j = R.x.length - 1; R.h[j] = Math.max(R.h[j], h[i]); R.l[j] = Math.min(R.l[j], l[i]); R.c[j] = c[i]; R.v[j] += v[i] || 0; R.end[j] = i; }
  }
  return R;
}
/* ---- 1D = one trading session, open to close ----
   Stocks, ETFs, indexes: 9:30 am–4:00 pm ET (1:00 pm on early-close days). Futures (=F): CME session, 6:00 pm ET the
   evening before → 5:00 pm ET. Before the open, the last full session shows. While a session is live, empty slots run
   to the close so the day fills in left to right. Anything else (FX, crypto) keeps the calendar-day view. */
function addDays(ymd, k) { const d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); }
function earlyCloseMin(ymd) {   // NYSE early close in ET minutes: the robot's exchange calendar (FMP) first, else the usual 1:00 pm days
  if (D.hol && D.hol[ymd]) return D.hol[ymd].closed ? null : D.hol[ymd].close || null;
  const d = new Date(ymd + 'T12:00:00Z'), y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, day = d.getUTCDate(), wd = d.getUTCDay();
  if (wd === 0 || wd === 6) return null;
  const nov1 = new Date(Date.UTC(y, 10, 1)).getUTCDay(), thanks = 1 + ((4 - nov1 + 7) % 7) + 21;
  if (m === 11 && day === thanks + 1) return 780;
  if (m === 12 && day === 24) return 780;
  if (m === 7 && day === 3) return 780;
  return null;
}
function sessionOf(t, ts) {   // {key, open, close} in ET minutes relative to the key date (futures open is negative = evening before)
  const e = etParts(ts);
  if (/=F$/.test(t)) return { key: e.min >= 1080 ? addDays(e.date, 1) : e.date, open: -360, close: 1020, rel: e.min >= 1080 ? e.min - 1440 : e.min };
  return { key: e.date, open: 570, close: earlyCloseMin(e.date) || 960, rel: e.min };
}
/* Which bars a close-up shows. ts = in-session bar start times (seconds, oldest first); a closing print may sit at the close itself.
   The view is n candles long, stays inside one session, and starts at the open when the session is younger than that
   (the rest stays blank and fills in). Returns {i0, i1, start, stop, prev, next}: prev / next = `end` for the view on either side. */
function zoomWindow(t, ts, step, n, end = null) {
  if (!ts.length) return null;
  let last = ts.length - 1; if (end !== null) while (last > 0 && ts[last] > end) last--;
  const all = /-USD$|=X$|\.NYB$/.test(t), z = sessionOf(t, ts[last]), day0 = ts[last] - z.rel * 60;
  const open = all ? -Infinity : day0 + z.open * 60, close = all ? Infinity : day0 + z.close * 60;
  const slot = Math.min(Math.floor(ts[last] / step) * step, close - step), start = Math.max(open, slot - (n - 1) * step), stop = start + n * step;
  const inV = x => x >= start && (x < stop || (x === stop && x === close));
  let i0 = last, i1 = last; while (i0 > 0 && inV(ts[i0 - 1])) i0--; while (i1 < ts.length - 1 && inV(ts[i1 + 1])) i1++;
  return { i0, i1, start, stop, prev: i0 > 0 ? ts[i0 - 1] : null, next: i1 < ts.length - 1 ? Math.floor(ts[i1 + 1] / step) * step + (n - 1) * step : null };
}
/* load a close-up's bars: in-session only, plus the official closing price once the session is over */
async function zoomBars(t, Z) {
  const s = Z.step === 60 ? (FMPX.on() ? await minuteFMP(t, ZEND).catch(() => null) : null) : await freshBars(t, 300);
  if (!s || !s.ts.length) return null;
  const all = /-USD$|=X$|\.NYB$/.test(t), R = { ts: [], o: [], h: [], l: [], c: [], v: [], live: Z.step === 60 || s.live };
  s.ts.forEach((x, i) => { const z = sessionOf(t, x); if (all || (z.rel >= z.open && z.rel < z.close)) ['ts', 'o', 'h', 'l', 'c', 'v'].forEach(k => R[k].push(s[k][i])); });
  const m = R.ts.length - 1; if (m < 0) return null;
  if (!all && !/=F$/.test(t)) {
    const q = D.quotes[t] || await Q.get(t).catch(() => null), zl = sessionOf(t, R.ts[m]), zq = q && q.ts ? sessionOf(t, q.ts) : null;
    if (zq && isNum(q.p) && zq.key === zl.key && zq.rel >= zq.close) { const pc = R.c[m]; R.ts.push(Math.round(etInstant(zl.close, zl.key) / 1000)); R.o.push(pc); R.h.push(Math.max(pc, q.p)); R.l.push(Math.min(pc, q.p)); R.c.push(q.p); R.v.push(0); R.print = true; }
  }
  return R;
}
/* ‹ Earlier · time shown · Later › · Latest */
function zoomNav(t, S, W) {
  const el = $('#zoomNav'); if (!el) return;
  el.style.display = W ? '' : 'none'; if (!W) { el.innerHTML = ''; return; }
  const f = x => new Date(x * 1000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TZ() });
  const d = new Date(W.start * 1000).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: TZ() });
  el.innerHTML = `<button class="btn sm" id="zPrev" ${W.prev === null ? 'disabled' : ''}>‹ Earlier</button><b class="small">${esc(d)}, ${esc(f(W.start))} – ${esc(f(W.stop))} ${esc(tzAbbr(new Date(W.start * 1000)))}</b><button class="btn sm" id="zNext" ${W.next === null ? 'disabled' : ''}>Later ›</button>${ZEND !== null ? '<button class="btn sm" id="zNow">Latest</button>' : ''}`;
  const go = e => { ZEND = e; drawMain(t, S); };
  $('#zPrev').onclick = () => go(W.prev);
  $('#zNext').onclick = () => go(W.next >= W.lastTs ? null : W.next);
  if ($('#zNow')) $('#zNow').onclick = () => go(null);
}
let DRAWN = 0;
async function drawMain(t, S) {
  if ($('#chart') && !$('#chart').querySelector('canvas')) return vChart(t);   // a notice replaced the chart earlier: rebuild it
  const rk = RANGES.find(r => r[0] === S.range)[1];
  const cmp = (S.cmpList || []).filter(x => x && x !== t).slice(0, 6);
  const C = S.colors;
  let x, o, h, l, c, v, intra = false, days = 1, note = '', intraStart = 0, S1D = null, W = null;
  const Z = ZOOM[S.range], turn = ++DRAWN;
  if (Z) {
    const s = await zoomBars(t, Z); if (turn !== DRAWN || !$('#chart')) return;   // a newer tap is already drawing, or the page changed
    W = s && zoomWindow(t, s.ts, Z.step, Z.n, ZEND);
    if (!W) {
      zoomNav(t, S, null); const box = $('#chart'); box.classList.remove('chartbox'); $('#chNote').textContent = '';
      box.innerHTML = Z.step === 60 && !FMPX.on() ? `<div class="notice warn">1-minute candles load live, so this device needs an FMP key in <a href="#/settings">Settings</a>. The 1 hour view works without one.</div>`
        : `<div class="notice warn">${Z.lab} bars for ${esc(t)} aren't available right now. <button class="btn sm" id="chRetry">Try again</button></div>`;
      if ($('#chRetry')) $('#chRetry').onclick = () => { delete D.intra[t.toUpperCase()]; vChart(t); }; return;
    }
    intra = true; W.lastTs = s.ts[s.ts.length - 1];
    // bars after the view are dropped; bars before it stay so the averages and RSI are warmed up
    [x, o, h, l, c, v] = ['ts', 'o', 'h', 'l', 'c', 'v'].map(k => s[k].slice(0, W.i1 + 1)); intraStart = W.i0;
    note = `${Z.lab} candles${D.mode === 'demo' ? ' (demo)' : s.live ? ' live from FMP, refreshed every minute' : ', refreshed ' + feed('every 15 min', 'hourly in market hours')}. `;
    const now = Date.now() / 1000, zn = sessionOf(t, now), zl = sessionOf(t, W.lastTs), late = Math.round((now - W.lastTs - Z.step) / 60);
    if (ZEND === null && zn.key === zl.key && zn.rel < zn.close && late >= 5) note += `The newest candle is about ${late} minutes behind the clock. `;
    if (s.print && W.i1 === s.ts.length - 1) note += 'The last mark is the official closing price. ';
    if (['sma50', 'sma200', 'ema20', 'bb', 'rsi', 'macd'].some(k => S.ind[k])) note += `Averages, RSI and MACD count ${Z.lab} candles here, not days. The price scale fits the candles, so an average that is far away can sit off the chart (its value is in the line above). `;
  }
  zoomNav(t, S, W);
  if (!Z && typeof rk === 'string' && rk[0] === 'i') {
    days = +rk.slice(1);
    // live session: GitHub's 15-minute robot schedule is unreliable, so freshBars pulls today's 5-minute bars straight from FMP
    // (cached ~1 min) whenever the stored file is more than 15 minutes old, and splices them onto the stored history
    let s = await freshBars(t);
    // the robot keeps a few sessions; for 5D/10D top up from FMP's live 5-minute bars when they cover more
    if (days > 1 && FMPX.on()) { const sess = z => z && z.ts ? new Set(z.ts.map(x => etParts(x).date)).size : 0; if (sess(s) < days) { const f = await intradayFMP(t).catch(() => null); if (sess(f) > sess(s)) s = f; } }
    if (s && s.ts.length) {
      intra = true; days = +rk.slice(1);
      const dkey = ts => new Date(ts * 1000).toLocaleDateString('en-US', { timeZone: 'America/New_York' });
      // keep every stored bar so indicators warm up on earlier sessions; show only the last `days`
      const uniq = [...new Set(s.ts.map(dkey))]; const firstShown = uniq.slice(-days)[0];
      x = s.ts.slice(); o = s.o.slice(); h = s.h.slice(); l = s.l.slice(); c = s.c.slice(); v = s.v.slice();
      intraStart = x.findIndex(ts => dkey(ts) === firstShown);
      const tp1 = /=F$/.test(t) ? 'FUT' : /-USD$|=X$|\.NYB$/.test(t) ? null : 'REG';
      if (days === 1 && tp1) {
        // keep earlier bars (indicator warm-up) + the latest session's in-session bars; drop anything after it (e.g. today's pre-market)
        const ss = x.map(ts => sessionOf(t, ts)), inS = i => ss[i].rel >= ss[i].open && ss[i].rel < ss[i].close;
        let last = -1; for (let i = x.length - 1; i >= 0; i--) if (inS(i)) { last = i; break; }
        if (last >= 0) {
          const key = ss[last].key; let first = last; while (first > 0 && ss[first - 1].key === key && inS(first - 1)) first--;
          const keep = [...Array(first).keys(), ...Array.from({ length: last - first + 1 }, (_, k) => first + k).filter(inS)];
          [x, o, h, l, c, v] = [x, o, h, l, c, v].map(a => keep.map(i => a[i])); intraStart = first;
          S1D = { key, close: ss[last].close, fut: tp1 === 'FUT' };
        }
      }
      // close the day on the official price: the closing auction print isn't in the 5-minute bars
      const q = D.quotes[t] || await Q.get(t);
      // place it inside the session it belongs to: a close print stamped after an early close sits at the real close time
      let qts = q && q.ts, inWin = !!qts;
      if (qts && tp1) { const z = sessionOf(t, qts), zl = sessionOf(t, x[x.length - 1]);
        inWin = z.key === zl.key && z.rel >= z.open && (!S1D || z.key === S1D.key);
        if (inWin && z.rel > z.close) qts = tp1 === 'REG' ? Math.round(etInstant(z.close, z.key) / 1000) : qts; }
      if (q && qts > x[x.length - 1] + 60 && isNum(q.p) && inWin) { x.push(qts); o.push(c[c.length - 1]); h.push(Math.max(q.p, c[c.length - 1])); l.push(Math.min(q.p, c[c.length - 1])); c.push(q.p); v.push(0); }
      if (uniq.length < days) note = `Only ${uniq.length} sessions of intraday bars stored so far. `;
      note += `5-minute bars${D.mode === 'demo' ? ' (demo)' : s.live ? ' live from FMP, chart refreshes every minute' : ', refreshed ' + feed('every 15 min', 'hourly in market hours')}.`;
    } else if (days === 1) {   // never substitute a longer range for 1D
      const box = $('#chart'); box.classList.remove('chartbox');
      box.innerHTML = `<div class="notice warn">Intraday (5-minute) bars for ${esc(t)} aren't available right now. <button class="btn sm" id="chRetry">Try again</button></div>`;
      $('#chRetry').onclick = () => { delete D.intra[t.toUpperCase()]; vChart(t); }; return;
    } else note = `No intraday bars available, so this shows the last ${days} daily closes instead. `;
  }
  let full;
  if (!intra) {
    const s = await prices(t);
    if (!s) { const box = $('#chart'); box.classList.remove('chartbox');
      if (!pending(t)) { box.innerHTML = `<div class="notice warn">Couldn't load the price history for ${esc(t)} just now (connection hiccup or the site was updating). <button class="btn sm" id="chRetry">Try again</button></div>`; $('#chRetry').onclick = () => vChart(t); return; }
      loadPanel(box, [t], () => vChart(t)); return; }
    full = s;
    x = s.d; o = s.o; h = s.h; l = s.l; c = s.c; v = s.v;
    // Total-return basis: scale every bar by its dividend-adjustment factor (ac/c), the way "adjusted" charts do
    if (S.basis === 'tr') { const f = s.c.map((cc, i) => s.ac[i] / cc); o = o.map((z, i) => z * f[i]); h = h.map((z, i) => z * f[i]); l = l.map((z, i) => z * f[i]); c = s.ac; }
  }
  const n = x.length;
  // start at the base close of the requested period (same rule as the return tables), never earlier
  const i0 = intra ? intraStart : (typeof rk === 'string' && rk[0] === 'i') ? Math.max(0, n - 1 - days) : periodStart(x, rk);
  const pct = cmp.length > 0;
  // candles: switch to weekly / monthly bars when daily ones would be thinner than ~3px (like Koyfin/Yahoo)
  const plotW = Math.max(200, ($('#chart').clientWidth || 600) - 64);
  let agg = null;
  if (!intra && !pct && S.type === 'candle') { const nd = n - i0; if (nd > plotW / 3) agg = nd / 5 > plotW / 3 ? 'M' : 'W'; }
  if (!intra && !pct && S.type === 'ohlc') { const nd = n - i0; if (nd > plotW / 1.2) agg = nd / 5 > plotW / 1.2 ? 'M' : 'W'; }
  let idx, X, O, Hh, Lw, Cc, V;
  if (agg) { const A = aggregateBars(x, o, h, l, c, v, i0, agg); idx = A.end; X = A.x; O = A.o; Hh = A.h; Lw = A.l; Cc = A.c; V = A.v; note += (agg === 'W' ? 'Weekly' : 'Monthly') + (S.type === 'ohlc' ? ' bars' : ' candles') + ' at this range (indicators use daily data). '; }
  else { idx = Array.from({ length: n - i0 }, (_, k) => i0 + k); const sl = a => a.slice(i0); X = sl(x); O = sl(o); Hh = sl(h); Lw = sl(l); Cc = sl(c); V = sl(v); }
  // 1D during a live session: blank 5-minute slots out to the close, so the axis spans the whole trading day
  let PAD = 0;
  if (S1D && X.length) {
    const lastTs = X[X.length - 1], z = sessionOf(t, lastTs), today = etParts(Date.now() / 1000).date;
    const live = S1D.key === today || (S1D.fut && S1D.key === addDays(today, 1));
    if (live && z.rel < S1D.close - 5) { let ts = Math.floor(lastTs / 300) * 300 + 300; while (sessionOf(t, ts).rel < S1D.close && PAD < 300) { X.push(ts); O.push(null); Hh.push(null); Lw.push(null); Cc.push(null); V.push(0); ts += 300; PAD++; } }
    note = (S1D.fut ? `Futures session: ${etClock(1080, false)} the evening before → ${etClock(1020)}. ` : `Regular session: ${etClock(570, false)} → ${etClock(S1D.close)}${S1D.close === 960 ? '' : ' (early close)'}. `) + (PAD ? '' : S1D.key !== today ? 'Showing the last full session. ' : '') + note;
  }
  if (W) for (let ts = Math.floor(X[X.length - 1] / Z.step) * Z.step + Z.step; ts < W.stop; ts += Z.step) { X.push(ts); O.push(null); Hh.push(null); Lw.push(null); Cc.push(null); V.push(0); PAD++; }
  const pick = a => [...idx.map(i => a[i]), ...Array(PAD).fill(null)];   // sample a full-length series at the shown bars (+ blank slots)
  const useLog = S.scale !== 'lin';
  const cfg = { x: X, intraday: intra, days, pct, agg, log: useLog, bg: '#FFFFFF', colors: { up: C.up, down: C.down }, fitPrice: !!W, maxBody: W ? 30 : 0,
    series: [{ name: t.replace('^', ''), o: O, h: Hh, l: Lw, c: Cc, y: Cc, type: pct ? 'line' : S.type, color: C.main, mp: intra ? Cc : pick(full.c), mt: intra ? null : pick(full.ac) }], overlays: [], bands: [], panes: [] };
  if (S.ind.sma50) cfg.overlays.push({ name: 'SMA 50', y: pick(Ind.sma(c, 50)), color: C.sma50 });
  if (S.ind.sma200) cfg.overlays.push({ name: 'SMA 200', y: pick(Ind.sma(c, 200)), color: C.sma200 });
  if (S.ind.ema20) cfg.overlays.push({ name: 'EMA 20', y: pick(Ind.ema(c, 20)), color: C.ema20 });
  if (S.ind.bb && !pct) { const b = Ind.boll(c, 20, 2); cfg.bands.push({ up: pick(b.up), lo: pick(b.lo), color: C.bb }); cfg.overlays.push({ name: 'BB mid', y: pick(b.mid), color: C.bb, dash: [2, 3], width: 1 }); }
  if (S.ind.vol && !pct && v.some(Boolean)) cfg.vol = { v: V, up: Cc.map((cc, i) => cc >= O[i]) };
  if (S.ind.rsi) cfg.panes.push({ kind: 'rsi', y: pick(Ind.rsi(c, 14)), color: C.rsi });
  if (S.ind.macd) { const mm = Ind.macd(c); cfg.panes.push({ kind: 'macd', macd: pick(mm.macd), signal: pick(mm.signal), hist: pick(mm.hist), colors: [C.macd, C.macdSig] }); }
  if (pct) {
    cfg.overlays = [];
    for (const [k, ct] of cmp.entries()) {
      let y;
      if (intra) { const s2 = Z ? await zoomBars(ct, Z) : await intraday(ct); if (!s2) { if (Z) note += `No ${Z.lab} bars for ${ct}. `; continue; } const mp = new Map(s2.ts.map((ts, i) => [ts, s2.c[i]])); let last = null; y = cfg.x.map((ts, k) => { if (k >= cfg.x.length - PAD) return null; if (mp.has(ts)) last = mp.get(ts); return last; }); }
      let yp = null, yt = null;
      if (!intra) { const s2 = await prices(ct); if (!s2) { note += `No data for ${ct} yet. `; OD.ensure([ct]).then(r => r.ok && location.hash.startsWith('#/chart') && drawMain(t, S)); continue; }
        const al = arr => { const mp = new Map(s2.d.map((d, i) => [d, arr[i]])); let last = null; return cfg.x.map(d => { if (mp.has(d)) last = mp.get(d); return last; }); };
        yp = al(s2.c); yt = al(s2.ac); y = S.basis === 'tr' ? yt : yp; }
      cfg.series.push({ name: ct.replace('^', ''), y, type: 'line', color: S.cmpColors[ct] || CMP_DEF[k % CMP_DEF.length], mp: yp || y, mt: yt });
    }
    if (!intra) cfg.series[0].y = (S.basis === 'tr' ? full.ac : full.c).slice(i0);
    note += 'Compare mode: % change from the first visible ' + (Z ? 'candle' : 'day') + (intra ? '.' : S.basis === 'tr' ? ', total return (dividends reinvested).' : ', price only (switch to Total return to include dividends).');
  }
  if (!intra && !pct) note += S.basis === 'tr' ? ' Total-return basis: past prices are adjusted down for dividends paid since.' : ' Price basis (dividends not included).';
  if (useLog) note += ' Log scale.';
  note += ' Tip: click-and-drag (or press, hold and slide on a phone) to measure the change between two dates.';
  if (turn !== DRAWN) return;
  CH.set(cfg);
  $('#chNote').textContent = note.trim();
}

/* ---------- Models ---------- */
/* ---------- Model chart colors: white chart card + per-line color pickers (saved per role) ---------- */
const MC_DEF = { model: '#00205B', bench: '#D4A017', current: '#8A93A3', proposed: '#00205B', ddFill: '#DC2626' };
const MC_PAL = ['#00205B', '#E07B00', '#0E9F9F', '#C2185B', '#7A5AA6', '#2E7D32', '#5D4037', '#D4A017'];
const usdK = v => v >= 1e6 ? '$' + (v / 1e6).toFixed(2) + 'M' : '$' + (v / 1e3).toFixed(Math.abs(v / 1e3 - Math.round(v / 1e3)) < 0.05 ? 0 : 1) + 'K';
function mColor(key, fallback) { return (LS.get('dmwp:mcolors', {})[key]) || fallback || MC_DEF[key] || '#00205B'; }
/* items: [{key, label, color}] — renders legend chips with color dots; onPick redraws */
function legendChips(items) { return `<div class="row" style="margin-bottom:6px">${items.map(it => `<span class="chip on" style="cursor:default">${swatch(it.key, it.color, it.label + ' color')}${esc(it.label)}</span>`).join('')}</div>`; }
function wireLegend(root, redraw) {
  $$('input[type=color]', root).forEach(inp => { inp.oninput = () => { const c = LS.get('dmwp:mcolors', {}); c[inp.dataset.ck] = inp.value; LS.set('dmwp:mcolors', c); inp.parentElement.style.background = inp.value; redraw(); }; });
}

/* ---------- Holdings editor: Table (row by row, running subtotal) or Paste from Excel ---------- */
function parsePasted(txt) {
  const rows = [];
  String(txt || '').split(/\r?\n/).forEach(line => {
    const cells = line.split(/\t|,|;|\s{2,}|\s(?=[\d.]+%?\s*$)|\s(?=[\d.]+%?\s+[\^A-Za-z])/).map(c => c.trim()).filter(Boolean);
    if (!cells.length) return;
    const mc = cells.find(c => c.startsWith('@'));
    const t = mc || (cells.find(c => /^[\^A-Za-z][A-Za-z0-9.\-\/^]{0,11}$/.test(c)) || '').toUpperCase();
    const wc = cells.find(c => /^-?[\d.]+\s*%?$/.test(c));
    if (!t || wc === undefined || /^(TICKER|SYMBOL|WEIGHT|TOTAL)$/.test(t)) return;
    const rest = cells.filter(c => c !== wc && c !== t && c.toUpperCase() !== t);
    const proxy = (rest.find(c => /^[\^A-Za-z][A-Za-z0-9.\-]{0,11}$/.test(c)) || '').toUpperCase();
    rows.push({ t, w: parseFloat(wc), ...(proxy ? { proxy } : {}) });
  });
  const tot = rows.reduce((a, r) => a + r.w, 0);
  if (rows.length && tot > 0.5 && rows.every(r => r.w <= 1)) rows.forEach(r => r.w = +(r.w * 100).toFixed(4));   // weights pasted as decimals (0.25 = 25%)
  return rows;
}
function holdingsEditor(box, rows, onChange) {
  let mode = LS.get('dmwp:edmode', 'table');
  rows = rows.map(r => ({ ...r }));
  const px0 = Object.fromEntries(rows.filter(r => r.proxy).map(r => [r.t, r.proxy]));   // a list pasted without the proxy column keeps the saved proxies
  const total = () => rows.reduce((a, r) => a + (+r.w || 0), 0);
  const sumHtml = () => { const s = total(), left = 100 - s; return `Total <b class="num ${Math.abs(left) < 0.005 ? 'up' : 'down'}">${s.toFixed(2)}%</b>${Math.abs(left) < 0.005 ? ' ✓' : ` · <span class="${left > 0 ? '' : 'down'}">${left > 0 ? 'remaining' : 'over by'} <b class="num">${Math.abs(left).toFixed(2)}%</b></span>`}`; };
  const emit = () => { const el = $('.edSum', box); if (el) el.innerHTML = sumHtml(); onChange && onChange(rows.filter(r => r.t)); };
  const draw = () => {
    box.innerHTML = IMP.html() + `<datalist id="mdlList">${modelsSorted().map(x => `<option value="@${esc(x.name)}">`).join('')}</datalist><div class="row between" style="margin-bottom:8px"><div class="seg edMode">${[['table', 'Enter one by one'], ['paste', 'Paste from Excel']].map(([k, l]) => `<button data-m="${k}" class="${mode === k ? 'on' : ''}">${l}</button>`).join('')}</div><span class="small edSum">${sumHtml()}</span></div>
    ${mode === 'table' ? `<div class="tbl-wrap"><table class="t edT"><tr><th class="l">Ticker</th><th>Weight %</th><th class="l">Proxy for early history <span class="tiny muted" title="Used only before this fund existed">(optional)</span></th><th></th></tr>
      ${rows.map((r, i) => `<tr data-i="${i}"><td class="l"><input class="in edTk" list="mdlList" value="${esc(r.t || '')}" placeholder="SCHG or @model" style="width:130px"></td>
        <td><input class="in edW num" type="number" inputmode="decimal" step="0.01" min="0" value="${r.w === '' || r.w === undefined ? '' : esc(r.w)}" style="width:90px;text-align:right"></td>
        <td class="l"><input class="in edPx" value="${esc(r.proxy || '')}" placeholder="—" style="width:90px;text-transform:uppercase"></td>
        <td><button class="btn sm edDel" title="Remove">✕</button></td></tr>`).join('')}</table></div>
      <div class="row" style="margin-top:8px"><button class="btn sm edAdd">+ Add row</button><button class="btn sm edNorm">Scale to 100%</button><span class="tiny muted">Tip: press Enter in a weight to add the next row.</span></div>`
    : `<textarea class="in edPaste" rows="${Math.max(6, rows.length + 2)}" spellcheck="false" placeholder="Copy the two (or three) columns from Excel and paste here:&#10;SCHG	25%&#10;QQQ	25&#10;BAI	10	XLK   ← optional 3rd column = proxy">${esc(rows.map(r => [r.t, r.w, r.proxy || ''].join('\t').trim()).join('\n'))}</textarea>
      <div class="tiny muted" style="margin-top:4px">Accepts tabs, commas or spaces; weights as 25, 25% or 0.25; a header row is ignored. Third column (optional) = proxy ticker. Use <b>@Model name</b> to hold another model as a sleeve.</div>`}`;
    $$('.edMode button', box).forEach(b => b.onclick = () => { mode = b.dataset.m; LS.set('dmwp:edmode', mode); draw(); });
    IMP.zone($('.imZone', box), r => {
      if (r.mode === 'replace') rows = r.rows.map(x => { const old = rows.find(y => y.t === x.t); return old && old.proxy ? { ...x, proxy: old.proxy } : x; });
      else r.rows.forEach(x => { const y = rows.find(z => z.t === x.t); if (y) y.w = x.w; else rows.push(x); });
      rows = rows.filter(x => x.t); draw(); emit(); toast(`Imported ${r.rows.length} holdings — review, then Save`);
    });
    if (mode === 'table') {
      $$('tr[data-i]', box).forEach(tr => {
        const i = +tr.dataset.i;
        $('.edTk', tr).oninput = e => { const s = e.target.value.trim(); rows[i].t = s.startsWith('@') ? s : s.toUpperCase(); emit(); };
        $('.edW', tr).oninput = e => { rows[i].w = e.target.value === '' ? '' : +e.target.value; emit(); };
        $('.edW', tr).onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); if (i === rows.length - 1) { rows.push({ t: '', w: '' }); draw(); } $$('.edTk', box)[i + 1].focus(); } };
        $('.edPx', tr).oninput = e => { const v = e.target.value.toUpperCase().trim(); if (v) rows[i].proxy = v; else delete rows[i].proxy; emit(); };
        $('.edDel', tr).onclick = () => { rows.splice(i, 1); draw(); emit(); };
      });
      $('.edAdd', box).onclick = () => { rows.push({ t: '', w: '' }); draw(); $$('.edTk', box).slice(-1)[0].focus(); };
      $('.edNorm', box).onclick = () => { const s = total(); if (!s) return; rows.forEach(r => r.w = +((+r.w || 0) / s * 100).toFixed(2)); draw(); emit(); };
    } else {
      $('.edPaste', box).oninput = e => { rows = parsePasted(e.target.value).map(r => !r.proxy && px0[r.t] ? { ...r, proxy: px0[r.t] } : r); emit(); };
    }
  };
  if (!rows.length) rows = [{ t: '', w: '' }];
  draw();
  return { get: () => rows.filter(r => r.t && +r.w > 0).map(r => ({ t: r.t, w: +r.w, ...(r.proxy ? { proxy: r.proxy } : {}) })) };
}

async function vModels(arg) {
  if (arg === 'compare') return vCompare();
  if (arg === 'composite') return vCompositeBuilder();
  if (arg && arg.startsWith('test/')) return vTest(arg.slice(5));
  if (arg && arg.startsWith('snap/')) return vCmpSnap(arg.slice(5));
  if (arg && arg.startsWith('topstocks/')) return vTopStocks(arg.slice(10));
  if (arg && arg.startsWith('cheaper/')) return vCheaper(arg.slice(8));
  let m = WS.models.find(x => x.id === arg) || WS.models.find(x => x.id === LS.get('dmwp:lastM')) || WS.models[0];
  if (m) LS.set('dmwp:lastM', m.id);
  main().innerHTML = `<div class="row between"><h1>Model portfolios</h1><div class="row noprint"><button class="btn sm" id="mNew">+ New model</button><a class="btn sm" href="#/models/composite">◧ Composite builder</a><a class="btn sm" href="#/models/compare">Compare models</a></div></div>
  ${WS.models.length ? `<div class="row noprint" style="margin:6px 0 12px;align-items:center;flex-wrap:nowrap"><label class="small muted" style="white-space:nowrap">Model</label><select class="in" id="mPick" style="flex:1;min-width:0;max-width:560px;font-weight:600">${[...WS.models].sort((a, b) => byName(a.name, b.name)).map(x => `<option value="${esc(x.id)}" ${m && x.id === m.id ? 'selected' : ''}>${isComp(x) ? '◧ ' : ''}${esc(x.name)} (${x.holdings.length}${usedBy(x).length ? ` · in ${usedBy(x).length} composite${usedBy(x).length > 1 ? 's' : ''}` : ''})</option>`).join('')}</select></div>` : '<p class="muted small">No models yet.</p>'}
  <div id="mBody"></div>`;
  if ($('#mPick')) $('#mPick').onchange = e => nav('#/models/' + e.target.value);
  $('#mNew').onclick = () => { const x = { id: uid(), name: 'New model', benchmark: 'SPY', rebalance: 'Q', holdings: [], notes: '', feeFreq: FEE_DEFAULT }; WS.models.push(x); saveWS(); nav('#/models/' + x.id); };
  if (!m) return;
  $('#mBody').innerHTML = `<details class="card noprint" ${!m.holdings.length ? 'open' : ''}><summary class="row between" style="display:flex"><h2 style="margin:0">✎ Edit portfolio ▾</h2><span class="small muted">${m.holdings.length} holdings</span></summary><div style="margin-top:10px">
    <div class="grid g2"><div><label class="small muted">Name</label><input class="in" id="mName" value="${esc(m.name)}" style="width:100%"></div>
    <div class="row" style="align-items:flex-end"><div style="flex:1"><label class="small muted">Benchmark (ticker or blend)</label><div class="row" style="flex-wrap:nowrap"><input class="in" id="mBench" list="mdlList2" value="${esc(m.benchmark)}" style="width:100%" placeholder="SPY 60, AGG 40 · or @Model"><select class="in" id="mBenchPick" title="Use another model as the benchmark" style="max-width:150px"><option value="">or a model…</option>${WS.models.filter(x => x !== m).map(x => `<option value="@${esc(x.name)}">${esc(x.name)}</option>`).join('')}</select></div><datalist id="mdlList2">${modelsSorted().filter(x => x !== m).map(x => `<option value="@${esc(x.name)}">`).join('')}</datalist></div>
    <div><label class="small muted">Rebalance</label><br><select class="in" id="mReb">${[['M', 'Monthly'], ['Q', 'Quarterly'], ['A', 'Annually'], ['N', 'Never (drift)']].map(([k, l]) => `<option value="${k}" ${m.rebalance === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div></div>
    <div class="row" style="margin-top:10px;gap:14px"><label class="small muted">Initial value $<br><input class="in num" id="mInit" type="number" step="1000" min="0" value="${esc(m.initial || 10000)}" style="width:130px"></label>
      <label class="small muted">Advisory fee % / yr<br><input class="in num" id="mFee" type="number" step="0.05" min="0" value="${esc(m.fee || 0)}" style="width:110px"></label>
      <label class="small muted">Fee collection<br><select class="in" id="mFeeF">${FEE_METHODS.map(([k, l]) => `<option value="${k}" ${(m.feeFreq || FEE_DEFAULT) === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="small muted" title="Off = fees come out only on billing dates (matches Koyfin and statements). On = the current unbilled period is also deducted, so returns are fully net."><input type="checkbox" id="mFeeAcc" ${m.feeAccrue ? 'checked' : ''}> Accrue unbilled fee</label>
      <span class="tiny muted" style="align-self:flex-end;max-width:360px">Benchmark can be a ticker, a blend, or another model (e.g. <b>@Balanced 60/40 (sample)</b>). Currency: USD.</span></div>
    <div id="mEd" style="margin-top:12px"></div>
    <div class="card" style="margin-top:10px;background:var(--panel2)"><label class="small"><input type="checkbox" id="mVerOn"> Record this change as a new allocation effective <input class="in" type="date" id="mVerDate" value="${ymd(new Date())}" style="padding:3px 6px"></label>
      <div class="tiny muted">Keeps the earlier weights in the back-test before that date (like Koyfin's historical allocations).</div>
      ${m.versions && m.versions.length ? `<table class="t small" style="margin-top:8px"><tr><th class="l">Effective</th><th class="l">Allocation</th><th></th></tr>${m.versions.slice().sort((a, b) => a.from < b.from ? 1 : -1).map(x => `<tr><td class="txt l">${esc(x.from < '1901' ? 'Start' : x.from)}</td><td class="txt l small" style="white-space:normal">${esc(x.holdings.map(h => h.t + ' ' + h.w).join(', '))}</td><td>${x.from < '1901' ? '' : `<button class="btn sm verDel" data-f="${esc(x.from)}">✕</button>`}</td></tr>`).join('')}</table>` : ''}</div>
    <div style="margin-top:10px"><label class="small muted">Change note <span class="tiny">(optional — saved in the model's change log)</span><br><input class="in" id="mChgNote" style="width:100%" placeholder="e.g. Trimmed QQQ, added SMH per Q4 committee"></label></div>
    <div class="row" style="margin-top:10px"><button class="btn pri" id="mSave">Save &amp; analyze</button><a class="btn" href="#/models/test/${m.id}">Test changes…</a><button class="btn" id="mDup">Duplicate</button><a class="btn" href="#/report/${m.id}">Client-style report</a><button class="btn danger" id="mDel">Delete</button></div>
    <div class="tiny muted" id="mWarn" style="margin-top:6px"></div></div></details>
  <div class="card"><div class="row between"><h2 id="mTitle">${esc(m.name)} <span class="muted" style="text-transform:none;letter-spacing:0">vs ${esc(m.benchmark)}</span></h2><div class="row noprint"><button class="btn sm" id="mBenchModel" title="Benchmark this model against another of your models">⇄ Use another model as benchmark</button>${String(m.benchmark || '').startsWith('@') ? '<button class="btn sm" id="mBenchReset" title="Go back to a ticker / blend benchmark">Reset benchmark</button>' : ''}</div></div>
    <div class="row noprint ktabs-row"><div class="ktabs" id="mTab">${MTABS2.map(x => `<button class="${x === mTabNow() ? 'on' : ''}">${x}</button>`).join('')}</div><div class="row"><a class="btn sm" href="#/models/test/${m.id}">⇄ Test changes</a><a class="btn sm" href="#/report/${m.id}">📄 Create report</a></div></div>
    <div class="row noprint" id="mPerWrap" style="margin:8px 0;gap:8px;flex-wrap:wrap"><div class="seg sm" id="mPer">${[...PERIODS.map(p => p[0]), 'Custom'].map(l => `<button class="${l === LS.get('dmwp:mper', '1Y') ? 'on' : ''}">${l}</button>`).join('')}</div>
      <span id="mCustom" style="display:${LS.get('dmwp:mper', '1Y') === 'Custom' ? 'inline-flex' : 'none'};gap:6px;align-items:center"><input class="in sm" type="date" id="mFrom" value="${esc(LS.get('dmwp:mrange', {}).from || '')}"> → <input class="in sm" type="date" id="mTo" value="${esc(LS.get('dmwp:mrange', {}).to || '')}"><button class="btn sm pri" id="mGo">Apply</button></span></div>
    <div id="mOut"><p class="muted">Calculating…</p></div></div>`;
  if (usedBy(m).length) $('#mEd').insertAdjacentHTML('beforebegin', `<div class="notice">Saving this model also re-weights <b>${usedBy(m).length}</b> composite model${usedBy(m).length > 1 ? 's' : ''}: ${usedBy(m).map(x => `<a href="#/models/${x.id}">${esc(x.name)}</a>`).join(', ')}.</div>`);
  if (!isComp(m)) $('#mEd').insertAdjacentHTML('beforebegin', `<div class="row" style="margin:-2px 0 8px"><button class="btn sm" id="mToComp" title="Build this model from other models (e.g. 80% Equity + 19.5% Fixed Income + 0.5% cash)">◧ Make this a composite of models</button></div>`);
  if ($('#mToComp')) $('#mToComp').onclick = () => { m.comp = []; vModels(m.id).then(() => { const d = $('details.card'); if (d) d.open = true; }); };
  if (isComp(m)) { const vc = $('#mVerOn'); if (vc) vc.closest('.card').style.display = 'none'; }
  const ed = m.comp ? compositeEditor($('#mEd'), m) : holdingsEditor($('#mEd'), withProxies(m), rows => { const unk = rows.filter(x => pending(x.t)).map(x => x.t); $('#mWarn').textContent = unk.length ? `New tickers ${unk.join(', ')} will be loaded when you save.` : ''; });
  $('#mSave').onclick = () => {
    const before = JSON.parse(JSON.stringify({ ...m, log: undefined }));
    const nh = ed.get();
    if (ed.composite) {
      const ps = ed.parts(), tot = ps.reduce((a, p) => a + p.w, 0);
      if (!ps.length) return toast('Add at least one sleeve');
      if (Math.abs(tot - 100) > 0.01) return toast(`Sleeves add to ${tot.toFixed(2)}% — make them 100%`);
      m.comp = ps; m.compBench = ed.auto();
    }
    if (nh.some(h => h.t.startsWith('@') && modelByRef(h.t) === m)) return toast("A model can't hold itself");
    const badRef = nh.find(h => h.t.startsWith('@') && !modelByRef(h.t)); if (badRef) return toast(`No model named ${badRef.t.slice(1)}`);
    const px0 = proxiesOf([m]), cleared = ed.composite ? [] : nh.filter(h => px0[h.t] && !h.proxy).map(h => h.t);
    if (ed.composite) { /* holdings + dated versions come from the sleeves (syncComposites) */ }
    else if ($('#mVerOn').checked) {
      const d = $('#mVerDate').value; if (!d) return toast('Pick the effective date');
      if (!m.versions || !m.versions.length) m.versions = [{ from: '1900-01-01', holdings: JSON.parse(JSON.stringify(m.holdings)) }];
      m.versions = m.versions.filter(x => x.from !== d); m.versions.push({ from: d, holdings: nh });
    } else if (m.versions && m.versions.length) { const last = m.versions.slice().sort((a, b) => a.from < b.from ? 1 : -1)[0]; last.holdings = nh; }
    const bm = $('#mBench').value.trim(); m.name = $('#mName').value.trim() || 'Untitled'; m.benchmark = (bm.startsWith('@') ? bm : bm.toUpperCase()) || 'SPY'; if (ed.composite && m.benchmark !== before.benchmark) m.compBench = false; m.rebalance = $('#mReb').value; m.holdings = nh;
    m.initial = +$('#mInit').value || 10000; m.fee = +$('#mFee').value || 0; m.feeFreq = $('#mFeeF').value; m.feeAccrue = $('#mFeeAcc').checked;
    cleared.forEach(t => setProxy(m, t, ''));   // emptied in the editor: remove it from earlier allocations too
    logModelChange(m, before, $('#mChgNote').value.trim(), !ed.composite && $('#mVerOn').checked ? $('#mVerDate').value : null);
    saveWS(); toast('Model saved'); vModels(m.id);
  };
  $$('.verDel').forEach(b => b.onclick = async () => { if (!(await sure('Remove this allocation change?'))) return; m.versions = m.versions.filter(x => x.from !== b.dataset.f); if (m.versions.length === 1) { m.holdings = m.versions[0].holdings; m.versions = []; } else m.holdings = m.versions.slice().sort((a, b) => a.from < b.from ? 1 : -1)[0].holdings; saveWS(); vModels(m.id); });
  const setBench = (b, note) => { const before = JSON.parse(JSON.stringify({ ...m, log: undefined })); m.benchmark = b; if (isComp(m)) m.compBench = false; logModelChange(m, before, note); saveWS(); toast('Benchmark: ' + b); vModels(m.id); };
  $('#mBenchModel').onclick = async () => {
    const others = WS.models.filter(x => x.id !== m.id && !(String(x.benchmark || '') === '@' + m.name));
    if (!others.length) return toast('Create another model first');
    const k = await dlg(`<h3>Benchmark ${esc(m.name)} against…</h3><select class="in" style="width:100%">${others.map((x, i) => `<option value="${i}" ${m.benchmark === '@' + x.name ? 'selected' : ''}>${isComp(x) ? '◧ ' : ''}${esc(x.name)}</option>`).join('')}</select><p class="tiny muted" style="margin-top:6px">The other model's full back-test (its holdings, rebalancing and fee) becomes the benchmark line, and every tab compares against it.</p>`, [{ l: 'Cancel', v: null }, { l: 'Use this model', pri: 1 }]);
    if (k === null || k === undefined) return; const x = others[+k]; if (x) setBench('@' + x.name, 'Benchmark set to model ' + x.name);
  };
  if ($('#mBenchReset')) $('#mBenchReset').onclick = async () => { const v = await ask('Benchmark ticker or blend (e.g. SPY, or ACWI 60, AGG 40)', isComp(m) ? compositeBench(m.comp) : 'SPY'); if (v && v.trim()) { if (isComp(m) && v.trim().toUpperCase() === compositeBench(m.comp).toUpperCase()) { const before = JSON.parse(JSON.stringify({ ...m, log: undefined })); m.compBench = true; logModelChange(m, before, 'Benchmark follows the sleeves again'); saveWS(); vModels(m.id); } else setBench(v.trim().toUpperCase(), 'Benchmark reset'); } };
  if ($('#mBenchPick')) $('#mBenchPick').onchange = e => { if (e.target.value) { $('#mBench').value = e.target.value; toast('Save to apply the new benchmark'); } };
  $('#mDup').onclick = () => { const x = JSON.parse(JSON.stringify(m)); x.id = uid(); x.name = m.name + ' (copy)'; WS.models.push(x); saveWS(); nav('#/models/' + x.id); };
  $('#mDel').onclick = async () => { if (usedBy(m).length) return dlg(`<p style="margin:0">"${esc(m.name)}" is a sleeve in ${usedBy(m).map(x => '<b>' + esc(x.name) + '</b>').join(', ')}. Remove it from those composites (or convert them to regular models) before deleting it.</p>`, [{ l: 'OK', pri: 1 }]); if (await sure(`Delete model "${m.name}"?`)) { WS.models = WS.models.filter(x => x !== m); saveWS(); nav('#/models'); } };
  $$('#mPer button').forEach(b => b.onclick = () => { LS.set('dmwp:mper', b.textContent); $$('#mPer button').forEach(x => x.classList.toggle('on', x === b)); $('#mCustom').style.display = b.textContent === 'Custom' ? 'inline-flex' : 'none'; if (b.textContent !== 'Custom' || (LS.get('dmwp:mrange', {}).from)) analyze(m); });
  $('#mGo').onclick = () => { const f = $('#mFrom').value, t = $('#mTo').value; if (!f) return toast('Pick a start date'); LS.set('dmwp:mrange', { from: f, to: t || null }); analyze(m); };
  $$('#mTab button').forEach(b => b.onclick = () => { LS.set('dmwp:mtab', b.textContent); $$('#mTab button').forEach(x => x.classList.toggle('on', x === b)); analyze(m); });
  analyze(m);
}
/* notice about the start date, with one-tap proxy suggestion for the fund that limits history */
function historyNotice(al, i0, models, onProxy) {
  let html = '';
  models.forEach(m => { const s = m.holdings.reduce((a, h) => a + (+h.w || 0), 0); if (Math.abs(s - 100) > 0.01) html += `<div class="notice warn">${esc(m.name || 'Model')} weights add to ${s.toFixed(2)}%, not 100% — they're scaled to 100% for the analysis.</div>`; });
  if (al.spliced && al.spliced.length) html += `<div class="notice">Proxies in use: ${al.spliced.map(s => `<b>${esc(s.t)}</b> uses ${esc(s.proxy)} before ${esc(s.until)}`).join(' · ')}. Results before those dates are hypothetical.</div>`;
  if (al.limiter && i0 === 0) {
    const t = al.limiter, has = proxiesOf(models)[t], held = models.some(m => tickersOf(m).includes(t));
    if (String(t).startsWith('@')) { const sub = modelByRef(t); html += `<div class="notice">History starts <b>${esc(al.dates[0])}</b>, where the back-test of <b>${esc(sub ? sub.name : t.slice(1))}</b> begins (its youngest holding's start date). Add proxies inside that model to reach further back.</div>`; return html; }
    const at = `History starts <b>${esc(al.dates[0])}</b>`, pick = ` <input class="in pxIn" value="${esc(suggestProxy(t))}" style="width:80px;text-transform:uppercase;padding:3px 6px"> <button class="btn sm pri pxGo" data-t="${esc(t)}">Use proxy</button>`;
    if (!held) html += `<div class="notice">${at}, when <b>${esc(t)}</b> in the benchmark began trading. Choose a benchmark with a longer record to reach further back.</div>`;
    else if (!has) html += `<div class="notice">${at}, when <b>${esc(t)}</b> began trading. To test further back, substitute a proxy for ${esc(t)} before that date:${pick}</div>`;
    else if (!(al.spliced || []).some(s => s.t === t)) html += `<div class="notice warn">${at}. <b>${esc(has)}</b> is set as the proxy for <b>${esc(t)}</b>, but it has no earlier prices. Try an older fund:${pick}</div>`;
  }
  return html;
}
function wireProxy(out, models, redo) {
  const b = $('.pxGo', out); if (!b) return;
  b.onclick = async () => {
    const t = b.dataset.t, p = $('.pxIn', out).value.toUpperCase().trim(); if (!p) return;
    if (p === t) return toast('Pick a different fund as the proxy');
    const saved = [...new Set(models.flatMap(m => setProxy(m, t, p)))];
    saveWS(); toast(`${p} stands in for ${t}${saved.some(x => !models.includes(x)) ? ' · saved in ' + saved.map(x => x.name).join(', ') : ''}`);
    if (pending(p)) await OD.ensure([p]); redo();
  };
}
function stressHtml(st, names) {
  const avail = st.filter(s => s.res.some(Boolean));
  const miss = st.filter(s => !s.res.some(Boolean));
  return `<div class="tbl-wrap"><table class="t"><tr><th class="l">Historical scenario</th><th class="l hide-sm">Dates</th>${names.map(n => `<th>${esc(n)}<br><span class="tiny muted">return / max DD</span></th>`).join('')}${names.length === 3 ? '<th>Δ</th>' : ''}</tr>
    ${avail.map(s => `<tr><td class="txt l">${esc(s.name)}</td><td class="txt l small muted hide-sm">${esc(s.a)} → ${esc(s.b)}</td>${s.res.map(r => `<td>${r ? `<span class="${cls(r.R)}">${fmt.pct(r.R, 1)}</span> <span class="tiny muted">${fmt.pct(r.dd, 0)}</span>` : '<span class="muted">n/a</span>'}</td>`).join('')}${names.length === 3 && s.res[0] && s.res[1] ? `<td class="${cls(s.res[1].R - s.res[0].R)}">${fmt.pct(s.res[1].R - s.res[0].R, 1)}</td>` : names.length === 3 ? '<td></td>' : ''}</tr>`).join('')}</table></div>
    ${miss.length ? `<p class="tiny muted">Not covered by this history: ${miss.map(s => esc(s.name)).join(', ')}. Add proxies for newer funds to reach these periods.</p>` : ''}`;
}
async function factorHtml(bt, label) {
  const f = await factorProfile(bt); if (!f) return '<p class="muted small">Needs at least 6 months of history.</p>';
  return `<div class="grid g2"><div><h3>Factor coefficients${label ? ' — ' + esc(label) : ''}</h3><p class="tiny muted">Daily returns ${esc(f.from)} → ${esc(f.to)}. Beta = % move in the model for a 1% move in the factor.</p>
    <table class="t"><tr><th class="l">Factor</th><th>Beta</th><th>Correlation</th><th>R²</th></tr>${f.single.map(x => `<tr><td class="txt l">${esc(FACTORS.find(y => y[0] === x.f)[1])} <span class="tiny muted">${x.f}</span></td><td>${x.beta.toFixed(2)}</td><td><span class="heat" style="${heat(x.corr, 1)}">${x.corr.toFixed(2)}</span></td><td>${(x.r2 * 100).toFixed(0)}%</td></tr>`).join('')}</table>
    ${f.two ? `<p class="small" style="margin-top:8px">Two-factor fit (stocks + rates) explains <b>${(f.two.r2 * 100).toFixed(0)}%</b> of daily moves: stock beta <b>${f.two.eq.toFixed(2)}</b>, rate beta <b>${f.two.rate.toFixed(2)}</b>.</p>` : ''}</div>
    <div><h3>Hypothetical shocks</h3><p class="tiny muted">Estimated instant move from the two-factor fit. Rate shocks assume 7–10Y Treasuries move ≈7% per 1% change in yield.</p>
    <table class="t">${f.shocks.map(([n, v]) => `<tr><td class="txt l">${esc(n)}</td><td class="${cls(v)}">${fmt.pct(v, 1)}</td></tr>`).join('')}</table></div></div>`;
}

/* ---------- Exposure engine: asset class, sector, style box, region, fixed income, costs (look-through, recursive for @models) ---------- */
const STYLE_ROWS = ['Large', 'Mid', 'Small'], STYLE_COLS = ['Value', 'Blend', 'Growth'];
function styleOf(t) {
  const m = metaOf(t), cat = `${m.category || ''}`;
  if (typeOf(t) === 'EQUITY') { const cap = m.mcap || 0; return [cap >= 10e9 ? 'Large' : cap >= 2e9 ? 'Mid' : 'Small', 'Blend']; }
  const size = /small/i.test(cat) ? 'Small' : /mid/i.test(cat) ? 'Mid' : /large|foreign|world|emerging|tech|health|financ|communica|consumer|industr|utilit|energy|equity|blend|growth|value/i.test(cat) ? 'Large' : null;
  const sty = /value/i.test(cat) ? 'Value' : /growth|tech/i.test(cat) ? 'Growth' : 'Blend';
  return size ? [size, sty] : null;
}
function regionOf(t, kind) {
  const m = metaOf(t), txt = `${m.category || ''} ${m.name || ''}`;
  if (/emerging|china|india|latin|brazil/i.test(txt)) return { 'Emerging markets': 1 };
  if (/world|global|all.?world|acwi/i.test(txt)) return { 'United States': .6, 'International developed': .3, 'Emerging markets': .1 };
  if (/foreign|international|intl|developed|eafe|europe|japan|pacific|ex.?us|vxus|vea|efa/i.test(txt) || /^(VXUS|VEA|EFA|IEFA|FNDF|SCHF|IXUS)$/.test(t)) return /total international|vxus|ixus/i.test(txt + t) ? { 'International developed': .75, 'Emerging markets': .25 } : { 'International developed': 1 };
  return { 'United States': 1 };
}
const RATING_LBL = { us_government: 'U.S. Government', aaa: 'AAA', aa: 'AA', a: 'A', bbb: 'BBB', bb: 'BB', b: 'B', below_b: 'Below B', other: 'Other / not rated' };
async function exposures(holdings, depth = 0) {
  const tot = holdings.reduce((a, h) => a + (+h.w || 0), 0) || 1;
  const E = { asset: {}, sector: {}, style: {}, region: {}, credit: {}, er: 0, erCov: 0, yld: 0, yldCov: 0, dur: 0, durW: 0, mat: 0, matW: 0, pe: 0, peW: 0, cov: [] };
  const add = (o, k, v) => { if (v) o[k] = (o[k] || 0) + v; };
  const merge = (S, w) => { ['asset', 'sector', 'style', 'region', 'credit'].forEach(k => Object.entries(S[k]).forEach(([a, v]) => add(E[k], a, v * w))); E.er += S.er * w; E.erCov += S.erCov * w; E.yld += S.yld * w; E.yldCov += S.yldCov * w; E.dur += S.dur * w; E.durW += S.durW * w; E.mat += S.mat * w; E.matW += S.matW * w; E.pe += S.pe * w; E.peW += S.peW * w; };
  for (const h of holdings) {
    const w = (+h.w || 0) / tot, t = h.t; if (!w) continue;
    if (t === 'CASH') { add(E.asset, 'Cash', w); E.erCov += w; E.yldCov += 0; E.cov.push([t, 'cash', w]); continue; }
    if (t.startsWith('@')) { const sub = modelByRef(t); if (sub && depth < 4) { merge(await exposures(sub.holdings, depth + 1), w); E.cov.push([t, 'model sleeve', w]); } continue; }
    if (t.startsWith('#')) { const ca = assetByRef(t), k = assetKind(ca && ca.kind); add(E.asset, k[2], w); add(E.region, (ca && ca.region) || 'United States', w); if (ca && isNum(+ca.er) && ca.er !== '' && ca.er !== undefined) { E.er += +ca.er * w; } E.erCov += w; if (ca && isNum(+ca.yld)) { E.yld += (+ca.yld || 0) * w; E.yldCov += w; } E.cov.push([t, 'custom asset', w]); continue; }
    const m = metaOf(t), tp = typeOf(t);
    if (tp === 'EQUITY') { add(E.asset, 'Stocks', w); add(E.sector, normSector(m.sector), w); const st = styleOf(t); if (st) add(E.style, st.join(' '), w); add(E.region, 'United States', w); E.erCov += w; if (isNum(m.pe) && m.pe > 0) { E.pe += w / m.pe; E.peW += w; }   /* earnings yield, like the funds below, so P/E = peW / pe is harmonic */ E.cov.push([t, 'stock', w]); continue; }
    if (isNum(m.erPct)) { E.er += m.erPct * w; E.erCov += w; }
    const y = m.yield ?? m.divYield; if (isNum(y)) { E.yld += (y > 1 ? y : y * 100) * w; E.yldCov += w; }
    const A = m.assets || {};
    let eq = A.stockPosition, bd = A.bondPosition, ca = A.cashPosition;
    if (!isNum(eq) && !isNum(bd) && (isNum(A.otherPosition) || isNum(ca))) { eq = 0; bd = 0; }   // e.g. a gold trust reports only "other 100%"
    if (!isNum(eq) && !isNum(bd)) { const txt = `${m.category || ''} ${m.name || ''} ${m.assetClass || ''}`; if (/commodit|gold|silver|precious metal|bitcoin|ether|crypto|oil fund|natural gas|managed futures/i.test(txt)) { eq = 0; bd = 0; ca = 0; } else if (/bond|treasur|income|aggregate|credit|muni|yield|duration/i.test(txt)) { eq = 0; bd = 100; ca = 0; } else { eq = 100; bd = 0; ca = 0; } }
    eq = (eq || 0) / 100; bd = (bd || 0) / 100; ca = (ca || 0) / 100; const ot = Math.max(0, 1 - eq - bd - ca);
    add(E.asset, 'Stocks', w * eq); add(E.asset, 'Bonds', w * bd); add(E.asset, 'Cash', w * ca); add(E.asset, 'Other', w * ot);
    if (eq > 0) {
      const ms = m.sectors || {}; const ssum = Object.values(ms).reduce((a, b) => a + b, 0);
      if (ssum) Object.entries(ms).forEach(([k, v]) => add(E.sector, normSector(k), w * eq * v / ssum));
      else { const fh = await holdingsOf(t); if (fh && fh.holdings.some(x => x.sec)) { const cv = fh.holdings.reduce((a, x) => a + x.w, 0) || 100; fh.holdings.forEach(x => add(E.sector, normSector(x.sec), w * eq * x.w / cv)); } else add(E.sector, 'Unclassified', w * eq); }
      const st = styleOf(t); if (st) add(E.style, st.join(' '), w * eq);
      Object.entries(regionOf(t)).forEach(([k, v]) => add(E.region, k, w * eq * v));
      const pe = isNum(m.pe) && isFund(t) ? 1 / m.pe : m.eq && (m.eq['Price/Earnings'] ?? m.eq['Price/Earnings Ratio']); if (isNum(pe) && pe > 0) { E.pe += pe * w * eq; E.peW += w * eq; }   /* earnings yield, harmonic */
    }
    if (bd > 0) {
      // Yahoo reports "us_government" as an overlapping share, so it's left out of the rating mix
      const br = Object.fromEntries(Object.entries(m.bondRatings || {}).filter(([k, v]) => k !== 'us_government' && v > 0)); const bs = Object.values(br).reduce((a, b) => a + b, 0);
      if (bs) Object.entries(br).forEach(([k, v]) => add(E.credit, RATING_LBL[k] || k, w * bd * v / bs)); else add(E.credit, 'Not reported', w * bd);
      const bdat = m.bond || {}; const du = bdat.Duration ?? bdat.duration, ma = bdat.Maturity ?? bdat.maturity;
      if (isNum(du)) { E.dur += du * w * bd; E.durW += w * bd; } if (isNum(ma)) { E.mat += ma * w * bd; E.matW += w * bd; }
      Object.entries(regionOf(t)).forEach(([k, v]) => add(E.region, k, w * bd * v));
    }
    E.cov.push([t, m.assets ? 'fund data' : 'estimated from category', w]);
  }
  return E;
}
function wavg(E, k, kw) { return E[kw] ? E[k] / E[kw] : null; }
/* paired horizontal bars: model vs benchmark with over/under column (Koyfin-style) */
function vsBars(A, B, opts = {}) {
  const keys = [...new Set([...Object.keys(A), ...Object.keys(B)])].filter(k => (A[k] || 0) > 0.0005 || (B[k] || 0) > 0.0005).sort((a, b) => (B[b] || 0) + (A[b] || 0) - (A[a] || 0) - (B[a] || 0));
  const mx = Math.max(...keys.map(k => Math.max(A[k] || 0, B[k] || 0)), 0.01);
  const cA = mColor('model'), cB = mColor('bench');
  return `<div class="tbl-wrap"><table class="t vsb"><tr><th class="l">${esc(opts.label || '')}</th><th class="l" style="width:45%"><span class="sw" style="background:${cA};display:inline-block;width:10px;height:10px;border-radius:2px"></span> Model &nbsp;<span class="sw" style="background:${cB};display:inline-block;width:10px;height:10px;border-radius:2px"></span> Benchmark</th><th>Model</th><th>Bench</th><th>Over / under</th></tr>
  ${keys.map(k => { const a = A[k] || 0, b = B[k] || 0, d = a - b; return `<tr><td class="txt l">${esc(k)}</td><td class="l"><div style="height:7px;width:${a / mx * 100}%;background:${cA};border-radius:2px;margin:2px 0"></div><div style="height:7px;width:${b / mx * 100}%;background:${cB};opacity:.7;border-radius:2px;margin:2px 0"></div></td><td>${fmt.w(a * 100, 1)}</td><td class="muted">${fmt.w(b * 100, 1)}</td><td class="${cls(d)}">${fmt.pp(d * 100, 1)}</td></tr>`; }).join('')}</table></div>`;
}
function styleBox(S) {
  const tot = Object.values(S).reduce((a, b) => a + b, 0) || 1;
  return `<table class="t" style="width:auto"><tr><th></th>${STYLE_COLS.map(c => `<th style="text-align:center">${c}</th>`).join('')}</tr>${STYLE_ROWS.map(r => `<tr><td class="txt l">${r}</td>${STYLE_COLS.map(c => { const v = (S[r + ' ' + c] || 0) / tot; return `<td style="text-align:center;min-width:64px;background:rgba(0,32,91,${Math.min(.85, v * 1.6)});color:${v > .3 ? '#fff' : 'inherit'}">${v > 0.0005 ? (v * 100).toFixed(0) + '%' : ''}</td>`; }).join('')}</tr>`).join('')}</table><div class="tiny muted">Equity portion; from fund categories / market cap.</div>`;
}
/* ---------- CSV export for any table ---------- */
function tableCsv(tbl) { return [...tbl.rows].map(r => [...r.cells].map(c => '"' + c.innerText.replace(/\s+/g, ' ').trim().replace(/"/g, '""') + '"').join(',')).join('\n'); }
function addCsvButtons(root, base) {
  if (typeof TK !== 'undefined') return;   // tablekit already gives every table CSV / TSV / Copy (no second CSV button)
  $$('table.t', root).forEach((tbl, i) => {
    if (tbl.dataset.csv) return; tbl.dataset.csv = 1;
    const d = document.createElement('div'); d.className = 'noprint'; d.style.cssText = 'text-align:right;margin:0 0 4px';
    const b = document.createElement('button'); b.className = 'btn sm'; b.textContent = '⬇ CSV'; b.style.cssText = 'font-size:11px;padding:2px 8px'; d.appendChild(b);
    b.onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([tableCsv(tbl)], { type: 'text/csv' })); a.download = `${base}-${i + 1}.csv`; a.click(); };
    const wrap = tbl.closest('.tbl-wrap'); if (wrap) wrap.prepend(d); else tbl.before(d);
  });
}
/* ---------- risk helpers ---------- */
function drawdownTable(bt, top = 5) {
  const v = bt.val, d = bt.dates, out = []; let pk = 0, i = 1;
  while (i < v.length) {
    if (v[i] >= v[pk]) { pk = i; i++; continue; }
    let tr = i; while (i < v.length && v[i] < v[pk]) { if (v[i] < v[tr]) tr = i; i++; }
    out.push({ peak: d[pk], trough: d[tr], rec: i < v.length ? d[i] : null, depth: v[tr] / v[pk] - 1, toTrough: tr - pk, toRec: i < v.length ? i - tr : null });
    if (i < v.length) pk = i;
  }
  return out.sort((a, b) => a.depth - b.depth).slice(0, top);
}
function riskStats(bt, bb, rf) {
  // a run holding a custom asset valued monthly/quarterly measures risk on monthly returns (Dec 2026 audit H7; see perfStats)
  if ((bt.lowFreq && bt.lowFreq.length) || (bb.lowFreq && bb.lowFreq.length)) return riskStatsMonthly(bt, bb, rf);
  // one source of truth: return, volatility, Sharpe, beta, tracking error and drawdown come from perfStats, the same
  // numbers the Summary, chart table and reports show; this adds only what perfStats doesn't compute. Under a year,
  // returns are NOT annualized anywhere (Dec 2026: the Risk tab showed YTD 9.95% as "+10.35% annualized").
  const sp = perfStats(bt, bb, rf), sb = perfStats(bb, null, rf), short = !isNum(sp.ann);
  const rfD = Math.pow(1 + (rf || 0), 1 / 252) - 1, n = bt.r.length;
  const aP = short ? sp.R : sp.ann, aB = short ? sb.R : sb.ann, rfP = short ? Math.pow(1 + (rf || 0), sp.yrs) - 1 : rf;
  const dn = Math.sqrt(bt.r.reduce((s, x) => s + Math.min(0, x - rfD) ** 2, 0) / Math.max(1, n)) * Math.sqrt(252);
  const mo = monthly(bt.r, bt.dates), moB = monthly(bb.r, bb.dates);
  const srt = mo.slice().sort((a, b) => a - b);
  return { ann: sp.ann, annB: sb.ann, R: sp.R, RB: sb.R, short, excess: aP - aB, vol: sp.vol, volB: sb.vol, dn, sharpe: sp.sharpe, sortino: dn ? (mean(bt.r) - rfD) * 252 / dn : null, beta: sp.beta, corr: sp.corr, r2: sp.corr * sp.corr, alpha: aP - (rfP + sp.beta * (aB - rfP)), te: sp.te, ir: sp.ir, mdd: sp.mdd, var95: srt.length >= 20 ? srt[Math.floor(srt.length * .05)] : null, best: mo.length ? Math.max(...mo) : null, worst: mo.length ? Math.min(...mo) : null, pos: mo.filter(x => x > 0).length / (mo.length || 1), bestB: moB.length ? Math.max(...moB) : null, worstB: moB.length ? Math.min(...moB) : null, posB: moB.filter(x => x > 0).length / (moB.length || 1), months: mo.length };
}
function riskStatsMonthly(bt, bb, rf) {
  const yrs = (Date.parse(bt.dates[bt.dates.length - 1]) - Date.parse(bt.dates[0])) / 864e5 / 365.25;
  const ann = x => Math.pow(x.val[x.val.length - 1], 1 / Math.max(yrs, 1 / 252)) - 1;
  const P = lowPer(Math.max(bt.lowDays || 0, bb.lowDays || 0)), aP = ann(bt), aB = ann(bb), rfM = Math.pow(1 + (rf || 0), 1 / P) - 1;
  const mo = periodRets(bt.r, bt.dates, P), moB = periodRets(bb.r, bb.dates, P), n = mo.length, k = Math.sqrt(P);
  const dn = Math.sqrt(mo.reduce((s, x) => s + Math.min(0, x - rfM) ** 2, 0) / Math.max(1, n)) * k;
  const vol = sd(mo) * k, volB = sd(moB) * k, beta = cov(mo, moB) / (sd(moB) ** 2 || 1), corr = cov(mo, moB) / (sd(mo) * sd(moB) || 1);
  const srt = mo.slice().sort((a, b) => a - b);
  return { ann: aP, annB: aB, excess: aP - aB, vol, volB, dn, sharpe: vol ? (mean(mo) - rfM) * P / vol : null, sortino: dn ? (mean(mo) - rfM) * P / dn : null, beta, corr, r2: corr * corr,
    alpha: aP - (rf + beta * (aB - rf)), te: sd(mo.map((x, i) => x - moB[i])) * k, var95: srt.length >= 20 ? srt[Math.floor(srt.length * .05)] : null,
    best: Math.max(...mo), worst: Math.min(...mo), pos: mo.filter(x => x > 0).length / (mo.length || 1), bestB: Math.max(...moB), worstB: Math.min(...moB), posB: moB.filter(x => x > 0).length / (moB.length || 1), months: mo.length, freq: PER_NAME[P] };
}
function monthMatrix(bt) {
  const M = {}; let k = null, acc = 1;
  for (let i = 0; i < bt.r.length; i++) { const d = bt.dates[i + 1], key = d.slice(0, 7); if (k && key !== k) { M[k] = acc - 1; acc = 1; } k = key; acc *= 1 + bt.r[i]; }
  if (k) M[k] = acc - 1;
  const years = [...new Set(Object.keys(M).map(x => x.slice(0, 4)))].sort().reverse();
  return { M, years };
}

const MTABS = ['Summary', 'Performance', 'Risk', 'Exposure', 'Holdings', 'Contribution', 'Stress & factors', 'Correlation'];
/* every ticker a model needs, including sleeves (@models), past allocations and proxies */
function allTickersDeep(m, seen = new Set()) {
  if (seen.has(m.id)) return []; seen.add(m.id);
  const out = [];
  [...m.holdings, ...((m.versions || []).flatMap(v => v.holdings))].forEach(h => {
    if (h.t && h.t.startsWith('@')) { const s = modelByRef(h.t); if (s) out.push(...allTickersDeep(s, seen)); }
    else if (h.t) out.push(h.t);
    if (h.proxy) out.push(h.proxy);
  });
  parseBlend(m.benchmark).forEach(b => { if (b.t.startsWith('@')) { const s = modelByRef(b.t); if (s) out.push(...allTickersDeep(s, seen)); } else out.push(b.t); });
  return [...new Set(out)];
}
async function analyzeLegacy(m, tabOverride) {
  const out = $('#mOut'); if (!out) return;
  if (!m.holdings.length) { out.innerHTML = '<p class="muted">Add holdings above, then Save.</p>'; return; }
  const PN = mPerNow(), per = PN.p;
  let tab = tabOverride || 'Summary';
  out.innerHTML = '<p class="muted">Calculating…</p>';
  const missM = allTickersDeep(m).filter(pending);
  if (missM.length) return loadPanel(out, missM, () => analyze(m));
  const done = () => addCsvButtons(out, m.name.replace(/[^\w]+/g, '-'));
  if (tab === 'Holdings') { await holdingsMatrix(m, out); return done(); }
  if (tab === 'Exposure') { await exposureTab(m, out); return done(); }
  const r = await runModel(m, per, PN.to);
  if (r.error) { out.innerHTML = `<p class="muted">${esc(r.error)}</p>`; return; }
  const limitNote = historyNotice(r.al, r.i0, [m]) + (m.versions && m.versions.length > 1 ? `<div class="notice">Allocation history: ${m.versions.slice().sort((a, b) => a.from < b.from ? -1 : 1).map(v => `<b>${esc(v.from === '0000' || v.from < '1901' ? 'start' : v.from)}</b> ${esc(v.holdings.map(h => h.t + ' ' + h.w).join(', '))}`).join(' → ')}</div>` : '');
  setTimeout(() => wireProxy(out, [m], () => analyze(m)), 0);
  const stl = r.al.stale || [], stT = new Set(stl.map(x => x.t)), noData = r.al.missing.filter(t => !stT.has(t));
  const miss = (noData.length ? `<div class="notice warn">No price data for ${esc(noData.join(', '))} — left out of the calculation; remaining weights are scaled to 100%.</div>` : '')
    + ((r.al.lag || []).length ? `<div class="notice">Figures run through ${esc(r.al.dates[r.al.dates.length - 1])}, the latest date every holding has: ${esc(r.al.lag.join(', '))} ${r.al.lag.length > 1 ? 'publish' : 'publishes'} a day after ETFs.</div>` : '')
    + (stl.length ? `<div class="notice warn">Prices stopped updating for ${esc(stl.map(x => `${x.t} (last ${x.last})`).join(', '))} — a renamed, merged or closed fund? Left out of the calculation; remaining weights are scaled to 100%. Replace the ticker in the model.</div>` : '');
  const init = +m.initial || 10000, feeTxt = m.fee ? `net of a ${(+m.fee).toFixed(2)}% advisory fee` : 'no advisory fee';
  const disclaim = `<p class="tiny muted">Hypothetical, back-tested performance using fund total returns (fund expenses are inside fund prices); ${feeTxt}; no trading costs or taxes. Not indicative of future results.</p>`;
  const ddOf = bt => { let pk = 1; return bt.val.map(v => { pk = Math.max(pk, v); return v / pk - 1; }); };
  const growthChart = (el, legEl) => {
    const ch = new Chart(el);
    const draw = () => {
      const cM = mColor('model'), cB = mColor('bench'), cD = mColor('ddFill');
      legEl.innerHTML = legendChips([{ key: 'model', label: m.name, color: cM }, { key: 'bench', label: 'Benchmark (' + m.benchmark + ')', color: cB }, { key: 'ddFill', label: 'Drawdown', color: cD }]);
      wireLegend(legEl, draw);
      ch.set({ log: true, bg: '#FFFFFF', x: r.bt.dates, series: [{ name: 'Model', y: r.bt.val.map(v => v * init), type: 'line', color: cM }, { name: 'Benchmark', y: r.bb.val.map(v => v * init), type: 'line', color: cB }], panes: [{ kind: 'dd', y: r.sp.dd, y2: ddOf(r.bb), color: cD, color2: cB }], yfmt: usdK });
    };
    draw();
  };
  const card = (id, h = 340, note = '') => `<div class="chartcard" style="border-radius:10px;padding:10px;border:1px solid #E2E5EA"><div id="${id}Leg"></div><div id="${id}" style="height:${h}px"></div>${note ? `<div class="tiny muted">${note}</div>` : ''}</div>`;
  const span = `${esc(r.bt.dates[0])} → ${esc(r.bt.dates[r.bt.dates.length - 1])}`;

  if (tab === 'Summary') {
    const E = await exposures(m.holdings), EB = await exposures(r.bench.map(b => ({ t: b.t, w: b.w })));
    const er = wavg(E, 'er', 'erCov'), yl = wavg(E, 'yld', 'yldCov');
    const end = init * r.bt.val[r.bt.val.length - 1];
    const kv = [['Period', span], ['Total return', fmt.pct(r.sp.R)], ['Annualized', fmt.pct(r.sp.ann)], ['Benchmark (ann.)', fmt.pct(r.sb.ann ?? r.sb.R)], ['Volatility', fmt.pct(r.sp.vol, 2, false)], ['Sharpe', fmt.x(r.sp.sharpe)], ['Max drawdown', fmt.pct(r.sp.mdd)], [`$${fmt.big(init)} grew to`, '$' + end.toLocaleString('en-US', { maximumFractionDigits: 0 })], ['Weighted expense ratio', isNum(er) ? er.toFixed(3) + '%' : '—'], ['Est. yield', isNum(yl) ? yl.toFixed(2) + '%' : '—'], ['Advisory fee', m.fee ? (+m.fee).toFixed(2) + '%' : 'none'], ['Rebalancing', ({ M: 'Monthly', Q: 'Quarterly', A: 'Annually', N: 'None (drift)' })[m.rebalance || 'Q']], ['Holdings', m.holdings.length]];
    const hs = m.holdings.slice().sort((a, b) => b.w - a.w), mx = Math.max(...hs.map(h => h.w), 1);
    out.innerHTML = `${miss}${limitNote}<div class="kv">${kv.map(([k, v]) => `<div>${esc(k)}<b>${v}</b></div>`).join('')}</div>
      <div class="grid g2" style="margin-top:14px"><div>${card('mChart', 300, 'Growth of $' + fmt.big(init) + ' · log scale')}</div>
      <div><h3>Allocation</h3>${hs.map(h => `<div class="bar-row" style="grid-template-columns:minmax(0,150px) 1fr 56px"><span class="small"><b>${esc(h.t.startsWith('@') ? '◧ ' + h.t.slice(1) : h.t)}</b> <span class="muted tiny">${esc((nameOf(h.t) || '').replace(/^Model: /, '').slice(0, 22))}</span></span><div class="bar-track"><div class="bar-fill" style="left:0;width:${h.w / mx * 100}%;background:${mColor('model')}"></div></div><span class="num" style="text-align:right">${fmt.w(h.w, 1)}</span></div>`).join('')}</div></div>
      <div class="grid g2" style="margin-top:14px"><div><h3>Asset allocation vs benchmark</h3>${vsBars(E.asset, EB.asset, { label: 'Asset class' })}</div><div><h3>Equity style box</h3>${styleBox(E.style)}</div></div>${disclaim}`;
    growthChart($('#mChart'), $('#mChartLeg'));
  } else if (tab === 'Performance') {
    const sp = r.sp, sb = r.sb;
    const rows = [['Total return', sp.R, sb.R, 'pct'], ['Annualized return', sp.ann, sb.ann, 'pct'], ['Volatility (ann.)', sp.vol, sb.vol, 'pct'], [`Sharpe (rf: ${r.rfSrc})`, sp.sharpe, sb.sharpe, 'x'], ['Max drawdown', sp.mdd, sb.mdd, 'pct'], ['Upside capture', sp.upCap, 1, 'cap'], ['Downside capture', sp.dnCap, 1, 'cap']];
    const f = (v, k) => k === 'pct' ? fmt.pct(v) : k === 'cap' ? (isNum(v) ? (v * 100).toFixed(0) + '%' : '—') : fmt.x(v);
    const yrs = Object.keys(r.cal).sort().reverse().slice(0, 12);
    const MM = monthMatrix(r.bt), MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    out.innerHTML = `${miss}${limitNote}<div class="grid g2"><div>${card('mChart', 330, `Growth of $${fmt.big(init)} · ${span} · ${({ M: 'monthly', Q: 'quarterly', A: 'annual', N: 'no' })[m.rebalance || 'Q']} rebalancing · log scale`)}</div>
      <div class="tbl-wrap"><table class="t"><tr><th class="l">Statistic</th><th>Model</th><th>Benchmark</th><th>Diff.</th></tr>${rows.map(([l, a, b, k]) => `<tr><td class="txt">${esc(l)}</td><td>${f(a, k)}</td><td class="muted">${k === 'cap' ? '—' : f(b, k)}</td><td class="${k === 'pct' && !/Vol/.test(l) && isNum(a) && isNum(b) ? cls(a - b) : ''}">${isNum(a) && isNum(b) && k !== 'cap' ? (k === 'pct' ? fmt.pct(a - b) : fmt.x(a - b)) : ''}</td></tr>`).join('')}</table></div></div>
      <h3 style="margin-top:14px">Rolling 1-year return</h3>${card('mRoll', 230, 'Each point = trailing 12-month total return ending that day.')}
      <h3 style="margin-top:14px">Calendar-year returns</h3><div class="tbl-wrap"><table class="t"><tr><th class="l"></th>${yrs.map(y => `<th>${y}${y === String(new Date().getFullYear()) ? ' YTD' : ''}</th>`).join('')}</tr>
      <tr><td class="txt">Model</td>${yrs.map(y => `<td class="${cls(r.cal[y])}">${fmt.pct(r.cal[y], 1)}</td>`).join('')}</tr><tr><td class="txt">Benchmark</td>${yrs.map(y => `<td class="muted">${fmt.pct(r.calB[y], 1)}</td>`).join('')}</tr>
      <tr><td class="txt">Excess</td>${yrs.map(y => `<td class="${cls(r.cal[y] - r.calB[y])}">${fmt.pct(r.cal[y] - r.calB[y], 1)}</td>`).join('')}</tr></table></div>
      <h3 style="margin-top:14px">Monthly returns</h3><div class="tbl-wrap"><table class="t"><tr><th class="l">Year</th>${MON.map(x => `<th>${x}</th>`).join('')}<th>Year</th></tr>${MM.years.map(y => `<tr><td class="txt l"><b>${y}</b></td>${MON.map((_, i) => { const v = MM.M[`${y}-${String(i + 1).padStart(2, '0')}`]; return `<td><span class="heat" style="${heat(v, .08)}">${isNum(v) ? (v * 100).toFixed(1) : ''}</span></td>`; }).join('')}<td><b class="${cls(r.cal[y])}">${fmt.pct(r.cal[y], 1)}</b></td></tr>`).join('')}</table></div>${disclaim}`;
    growthChart($('#mChart'), $('#mChartLeg'));
    const roll = (bt) => bt.val.map((v, i) => i >= 252 ? v / bt.val[i - 252] - 1 : null);
    const rp = roll(r.bt), rb = roll(r.bb);
    if (r.bt.val.length > 260) {
      const rc = new Chart($('#mRoll'));
      const drawR = () => { const cM = mColor('model'), cB = mColor('bench'); $('#mRollLeg').innerHTML = legendChips([{ key: 'model', label: m.name, color: cM }, { key: 'bench', label: 'Benchmark', color: cB }]); wireLegend($('#mRollLeg'), drawR); rc.set({ bg: '#FFFFFF', x: r.bt.dates.slice(252), series: [{ name: 'Model', y: rp.slice(252).map(x => x * 100), type: 'line', color: cM }, { name: 'Benchmark', y: rb.slice(252).map(x => x * 100), type: 'line', color: cB }], yfmt: v => (v > 0 ? '+' : '') + v.toFixed(0) + '%' }); };
      drawR();
    } else $('#mRoll').innerHTML = '<p class="muted small" style="padding:20px">Pick a period longer than 1 year to see rolling returns.</p>';
  } else if (tab === 'Risk') {
    const k = riskStats(r.bt, r.bb, r.rf), kb = riskStats(r.bb, r.bb, r.rf);
    const R = [...(k.short ? [['Total return (under 1 yr, not annualized)', k.R, kb.R, 'pct'], ['Excess return vs benchmark (period)', k.excess, null, 'pct']] : [['Annualized return', k.ann, kb.ann, 'pct'], ['Excess return vs benchmark (ann.)', k.excess, null, 'pct']]), ['Volatility', k.vol, kb.vol, 'pctu'], ['Downside deviation', k.dn, kb.dn, 'pctu'], ['Sharpe ratio', k.sharpe, kb.sharpe, 'x'], ['Sortino ratio', k.sortino, kb.sortino, 'x'], ['Beta', k.beta, 1, 'x'], [k.short ? 'Alpha (Jensen, over the period)' : 'Alpha (Jensen, ann.)', k.alpha, 0, 'pct'], ['R²', k.r2, 1, 'x'], ['Tracking error', k.te, null, 'pctu'], ['Information ratio', r.sp.ir, null, 'x'], ['Max drawdown', r.sp.mdd, r.sb.mdd, 'pct'], ['Monthly VaR (95%, historical)', k.var95, kb.var95, 'pct'], ['Best month', k.best, k.bestB, 'pct'], ['Worst month', k.worst, k.worstB, 'pct'], ['Positive months', k.pos, k.posB, 'pct0']];
    const f = (v, t) => !isNum(v) ? '—' : t === 'pct' ? fmt.pct(v) : t === 'pctu' ? fmt.pct(v, 2, false) : t === 'pct0' ? (v * 100).toFixed(0) + '%' : v.toFixed(2);
    const dd = drawdownTable(r.bt), ddB = drawdownTable(r.bb, 3);
    out.innerHTML = `${miss}${limitNote}<div class="grid g2"><div class="tbl-wrap"><table class="t"><tr><th class="l">Risk statistic</th><th>Model</th><th>Benchmark</th></tr>${R.map(([l, a, b, t]) => `<tr><td class="txt l">${esc(l)}</td><td><b>${f(a, t)}</b></td><td class="muted">${b === null ? '' : f(b, t)}</td></tr>`).join('')}</table><p class="tiny muted">Risk-free rate: ${esc(r.rfSrc)}. ${k.months} months · ${span}.</p></div>
      <div>${card('mDD', 260, 'Underwater chart: distance below the prior high.')}</div></div>
      <h3 style="margin-top:14px">Largest drawdowns — model</h3><div class="tbl-wrap"><table class="t"><tr><th class="l">Peak</th><th class="l">Trough</th><th class="l">Recovered</th><th>Depth</th><th>Days down</th><th>Days to recover</th></tr>${dd.map(x => `<tr><td class="txt l">${esc(x.peak)}</td><td class="txt l">${esc(x.trough)}</td><td class="txt l">${esc(x.rec || 'not yet')}</td><td class="down">${fmt.pct(x.depth, 1)}</td><td>${x.toTrough}</td><td>${x.toRec ?? '—'}</td></tr>`).join('')}</table></div>
      <h3 style="margin-top:14px">Largest drawdowns — benchmark</h3><div class="tbl-wrap"><table class="t"><tr><th class="l">Peak</th><th class="l">Trough</th><th class="l">Recovered</th><th>Depth</th></tr>${ddB.map(x => `<tr><td class="txt l">${esc(x.peak)}</td><td class="txt l">${esc(x.trough)}</td><td class="txt l">${esc(x.rec || 'not yet')}</td><td class="down">${fmt.pct(x.depth, 1)}</td></tr>`).join('')}</table></div>
      <p class="small" style="margin-top:10px">For named market episodes (2008, COVID, 2022…) see <a href="#" id="toStress">Stress &amp; factors</a>.</p>${disclaim}`;
    $('#toStress').onclick = e => { e.preventDefault(); LS.set('dmwp:mtab', 'Analysis'); LS.set('dmwp:msub:an', 'Stress tests & factors'); $$('#mTab button').forEach(x => x.classList.toggle('on', x.textContent === 'Analysis')); analyze(m); };
    const dc = new Chart($('#mDD'));
    const drawD = () => { const cD = mColor('ddFill'), cB = mColor('bench'); $('#mDDLeg').innerHTML = legendChips([{ key: 'ddFill', label: 'Model drawdown', color: cD }, { key: 'bench', label: 'Benchmark', color: cB }]); wireLegend($('#mDDLeg'), drawD); dc.set({ bg: '#FFFFFF', x: r.bt.dates, series: [{ name: 'Model', y: ddOf(r.bt).map(x => x * 100), type: 'area', color: cD }, { name: 'Benchmark', y: ddOf(r.bb).map(x => x * 100), type: 'line', color: cB }], yfmt: v => v.toFixed(0) + '%' }); };
    drawD();
  } else if (tab === 'Contribution') {
    const rows = r.contrib.slice().sort((a, b) => (a.t === 'FEE') - (b.t === 'FEE') || b.ct - a.ct);
    const mx = Math.max(...rows.map(x => Math.abs(x.ct)), 1e-9), mxa = Math.max(...rows.map(x => Math.abs(x.act)), 1e-9);
    const bar = (v, mm, w = 70) => `<div style="display:inline-block;width:${w}px;height:8px;background:var(--panel2);position:relative;vertical-align:middle;margin-left:6px"><div style="position:absolute;top:0;bottom:0;${v >= 0 ? 'left:50%' : 'right:50%'};width:${Math.abs(v) / mm * 50}%;background:${v >= 0 ? 'var(--up)' : 'var(--down)'}"></div></div>`;
    const sT = rows.reduce((a, x) => a + x.ct, 0), sA = rows.reduce((a, x) => a + x.act, 0);
    out.innerHTML = `${miss}${limitNote}<div class="tbl-wrap"><table class="t"><tr><th class="l">Holding</th><th>Target</th><th class="hide-sm">Avg wt</th><th>Return</th><th>Contribution</th><th>vs benchmark</th></tr>
      ${rows.map(x => `<tr><td>${x.t === 'FEE' ? '<b>Advisory fee</b>' : x.t === 'CASH' ? '<b>CASH</b>' : x.t.startsWith('@') ? `<b>◧ ${esc(x.t.slice(1))}</b>` : tkLink(x.t)}<span class="nm">${x.t === 'FEE' ? (+m.fee).toFixed(2) + '% a year' : esc(nameOf(x.t))}</span></td><td>${x.t === 'FEE' ? '' : fmt.w(x.target * 100, 1)}</td><td class="hide-sm">${x.t === 'FEE' ? '' : fmt.w(x.avgw * 100, 1)}</td><td class="${cls(x.ret)}">${fmt.pct(x.ret)}</td><td class="${cls(x.ct)}">${fmt.pp(x.ct * 100)}${bar(x.ct, mx)}</td><td class="${cls(x.act)}">${fmt.pp(x.act * 100)}${bar(x.act, mxa)}</td></tr>`).join('')}
      <tr class="tot"><td class="txt">Model total</td><td>100%</td><td class="hide-sm"></td><td class="${cls(r.sp.R)}">${fmt.pct(r.sp.R)}</td><td class="${cls(sT)}">${fmt.pp(sT * 100)}</td><td class="${cls(sA)}">${fmt.pp(sA * 100)}</td></tr>
      <tr><td class="txt muted">Benchmark (${esc(m.benchmark)})</td><td></td><td class="hide-sm"></td><td class="muted">${fmt.pct(r.sb.R)}</td><td></td><td></td></tr></table></div>
      <div class="notice" style="margin-top:12px"><b>How to read this.</b> <i>Contribution</i> is each holding's share of the model's return, in percentage points; the column adds up exactly to the model's return${m.fee ? ' (the advisory fee is its own row)' : ''}. <i>vs benchmark</i> shows how much each holding added to or took away from the model's lead over ${esc(m.benchmark)}: each day, weight × (holding return − benchmark return), adding up exactly to the excess return. Daily figures are linked with the Carino method, using each day's drifted weights.</div>`;
  } else if (tab === 'Stress & factors') {
    const st = await stressTable([{ targets: scheduleOf(m), rebalance: m.rebalance, fee: m.fee, feeFreq: m.feeFreq }, { targets: Object.fromEntries(r.bench.map(b => [b.t, b.w])), rebalance: 'M' }], r.al);
    out.innerHTML = `${miss}${limitNote}<h3>Historical stress tests</h3>${stressHtml(st, ['Model', 'Benchmark'])}<div style="margin-top:16px">${await factorHtml(r.bt)}</div>
    <p class="tiny muted">Stress tests replay each period with the model's allocation (including any dated allocation changes) and rebalancing rule; the period selector doesn't apply. Hypothetical; not indicative of future results.</p>`;
  } else if (tab === 'Correlation') {
    const T = r.bt.T.filter(t => t !== 'CASH'); const bT = r.bench.map(b => b.t).filter(t => !T.includes(t));
    const all = [...T, ...bT]; const ret = {};
    all.forEach(t => { const p = r.al.px[t]; ret[t] = []; for (let i = r.i0 + 1; i <= r.i1; i++) ret[t].push(p[i - 1] ? p[i] / p[i - 1] - 1 : 0); });
    const corr = (a, b) => cov(a, b) / (sd(a) * sd(b) || 1);
    const lbl = t => t.startsWith('@') ? '◧ ' + t.slice(1, 14) : t;
    out.innerHTML = `${limitNote}<div class="tbl-wrap"><table class="t"><tr><th class="l"></th>${all.map(t => `<th>${esc(lbl(t))}</th>`).join('')}</tr>${all.map(a => `<tr><td>${a.startsWith('@') ? esc(lbl(a)) : tkLink(a)}${bT.includes(a) ? ' <span class="tiny muted">bench</span>' : ''}</td>${all.map(b => { const c = corr(ret[a], ret[b]); return `<td><span class="heat" style="background:rgba(0,32,91,${Math.max(0, c) * .45})${c > .6 ? ';color:#fff' : ''}">${c.toFixed(2)}</span></td>`; }).join('')}</tr>`).join('')}</table></div>
    <p class="tiny muted">Daily-return correlation over the selected period. Pairs above 0.95 are close substitutes and add little diversification.</p>`;
  }
  done();
}
const SECT_MAP = [[/tech|information/i, 'Technology'], [/financ/i, 'Financials'], [/health/i, 'Health Care'], [/consumer_cyc|discretion|consumer cyc|cons(umer)?\.? ?disc/i, 'Consumer Disc.'], [/consumer_def|staples|consumer def/i, 'Consumer Staples'], [/commun/i, 'Communication'], [/industr/i, 'Industrials'], [/energy/i, 'Energy'], [/material/i, 'Materials'], [/real ?estate|realestate/i, 'Real Estate'], [/utilit/i, 'Utilities'], [/cash|money market/i, 'Cash']];
const normSector = s => { for (const [re, n] of SECT_MAP) if (re.test(s || '')) return n; return s ? 'Other' : 'Unclassified'; };
async function exposureTab(m, out) {
  const bench = parseBlend(m.benchmark || 'SPY');
  const E = await exposures(m.holdings), EB = await exposures(bench.map(b => ({ t: b.t, w: b.w })));
  const eqA = E.asset.Stocks || 0, eqB = EB.asset.Stocks || 0, bdA = E.asset.Bonds || 0, bdB = EB.asset.Bonds || 0;
  const scale = (o, s) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, s ? v / s : 0]));
  const dur = wavg(E, 'dur', 'durW'), durB = wavg(EB, 'dur', 'durW'), mat = wavg(E, 'mat', 'matW'), matB = wavg(EB, 'mat', 'matW');
  out.innerHTML = `<div class="seg" id="xSub" style="margin-bottom:12px">${['Asset allocation', 'Equity sectors', 'Region', 'Fixed income', 'Style'].map(x => `<button class="${x === LS.get('dmwp:xsub', 'Asset allocation') ? 'on' : ''}">${x}</button>`).join('')}</div><div id="xOut"></div>
    <p class="tiny muted">Look-through of current weights (sleeves expanded). Sector and fixed-income mixes come from each fund's reported breakdown (Yahoo fund data) or its holdings file; region is estimated from fund categories. Benchmark: ${esc(m.benchmark)}.</p>`;
  const draw = () => {
    const sub = LS.get('dmwp:xsub', 'Asset allocation'); const x = $('#xOut');
    if (sub === 'Asset allocation') x.innerHTML = vsBars(E.asset, EB.asset, { label: 'Asset class' });
    else if (sub === 'Equity sectors') x.innerHTML = `<p class="small muted">Share of the <b>equity</b> portion (model ${fmt.w(eqA * 100, 0)} stocks, benchmark ${fmt.w(eqB * 100, 0)}).</p>` + vsBars(scale(E.sector, eqA), scale(EB.sector, eqB), { label: 'Sector' });
    else if (sub === 'Region') x.innerHTML = vsBars(scale(E.region, eqA + bdA), scale(EB.region, eqB + bdB), { label: 'Region (stocks + bonds)' });
    else if (sub === 'Fixed income') x.innerHTML = bdA + bdB < 0.001 ? '<p class="muted">No bond exposure in the model or benchmark.</p>' : `<div class="kv" style="margin-bottom:12px">${[['Bonds in model', fmt.w(bdA * 100, 1)], ['Bonds in benchmark', fmt.w(bdB * 100, 1)], ['Avg duration (model)', isNum(dur) ? dur.toFixed(2) + ' yrs' : '—'], ['Avg duration (bench)', isNum(durB) ? durB.toFixed(2) + ' yrs' : '—'], ['Avg maturity (model)', isNum(mat) ? mat.toFixed(1) + ' yrs' : '—'], ['Avg maturity (bench)', isNum(matB) ? matB.toFixed(1) + ' yrs' : '—']].map(([k, v]) => `<div>${k}<b>${v}</b></div>`).join('')}</div><h3>Credit quality (share of bonds)</h3>${vsBars(scale(E.credit, bdA), scale(EB.credit, bdB), { label: 'Rating' })}`;
    else x.innerHTML = `<div class="grid g2"><div><h3>Model</h3>${styleBox(E.style)}</div><div><h3>Benchmark</h3>${styleBox(EB.style)}</div></div>`;
    addCsvButtons(x, m.name.replace(/[^\w]+/g, '-') + '-exposure');
  };
  $$('#xSub button').forEach(b => b.onclick = () => { LS.set('dmwp:xsub', b.textContent); $$('#xSub button').forEach(y => y.classList.toggle('on', y === b)); draw(); });
  draw();
}
/* Holdings matrix: every underlying position, split into direct (held outright) vs indirect (via funds / sleeves) */
async function holdingsMatrix(m, out) {
  const agg = {}, cover = [], fundH = {};
  const walk = async (holdings, mult, via, depth) => {
    const tot = holdings.reduce((a, h) => a + (+h.w || 0), 0) || 1;
    for (const h of holdings) {
      const w = mult * (+h.w || 0) / tot, t = h.t; if (!w) continue;
      if (t.startsWith('@')) { const s = modelByRef(t); if (s && depth < 4) { cover.push([t, 'model sleeve', w]); await walk(s.holdings, w, t.slice(1), depth + 1); } continue; }
      if (t.startsWith('#')) { agg[t] = agg[t] || { tk: t, nm: nameOf(t), d: 0, i: 0, by: {}, custom: true }; via ? (agg[t].i += w, agg[t].by[via] = (agg[t].by[via] || 0) + w) : agg[t].d += w; if (!via) cover.push([t, 'custom asset', w]); continue; }
      if (t === 'CASH') { agg.CASH = agg.CASH || { tk: 'CASH', nm: 'Cash', d: 0, i: 0, by: {} }; via ? agg.CASH.i += w : agg.CASH.d += w; continue; }
      if (typeOf(t) === 'EQUITY') { agg[t] = agg[t] || { tk: t, nm: nameOf(t), d: 0, i: 0, by: {} }; if (via) { agg[t].i += w; agg[t].by[via] = (agg[t].by[via] || 0) + w; } else agg[t].d += w; if (!via) cover.push([t, 'stock', w]); continue; }
      const fh = await holdingsOf(t); fundH[t] = fh;
      if (!via) cover.push([t, fh ? (fh.complete ? `full holdings (${fh.n})` : `top ${fh.n} only`) : 'no holdings data', w]);
      if (fh) fh.holdings.forEach(x => { const k = x.tk || x.k; if (/^CASH|^USD$/i.test(k) || /cash/i.test(x.nm || '')) return; agg[k] = agg[k] || { tk: x.tk, nm: x.nm, d: 0, i: 0, by: {} }; const v = w * x.w / 100; agg[k].i += v; const lab = via ? `${via} › ${t}` : t; agg[k].by[lab] = (agg[k].by[lab] || 0) + v; });
    }
  };
  await walk(m.holdings, 1, '', 0);
  const rows = Object.values(agg).filter(x => x.tk !== 'CASH').map(x => ({ ...x, tot: x.d + x.i })).sort((a, b) => b.tot - a.tot);
  const top = rows.slice(0, 50), top10 = rows.slice(0, 10).reduce((a, x) => a + x.tot, 0);
  out._rows = rows;
  const funds = Object.keys(fundH).filter(t => fundH[t]);
  const ov = (A, B) => { const a = Object.fromEntries(fundH[A].holdings.map(x => [x.tk || x.k, x.w])); return fundH[B].holdings.reduce((s, x) => s + Math.min(a[x.tk || x.k] || 0, x.w), 0); };
  const real = WS.models.some(x => x.id === m.id);
  out.innerHTML = `${real ? `<div class="row" style="margin-bottom:8px"><button class="btn sm pri" data-topwl>⭐ Watchlist: top stocks (50% of stocks)</button><a class="btn sm" href="#/models/topstocks/${m.id}">📈 Top stocks over time</a><a class="btn sm" href="#/models/cheaper/${m.id}">💲 Cheapest mix with less overlap</a></div>` : ''}<p class="small muted">${rows.length} underlying positions found · top 10 = <b class="num">${fmt.w(top10 * 100, 1)}</b> of the model.</p>
    <div class="tbl-wrap"><table class="t"><tr><th class="l">#</th><th class="l">Holding</th><th>Direct</th><th>Indirect</th><th>Total</th><th class="l">Held via</th></tr>${top.map((x, i) => `<tr><td class="muted">${i + 1}</td><td class="l">${x.tk ? tkLink(x.tk) : ''}<span class="nm">${esc(x.nm)}</span></td><td>${x.d ? fmt.w(x.d * 100) : ''}</td><td>${x.i ? fmt.w(x.i * 100) : ''}</td><td><b>${fmt.w(x.tot * 100)}</b></td><td class="txt small muted l" style="white-space:normal;min-width:160px">${Object.entries(x.by).sort((a, b) => b[1] - a[1]).map(([f, v]) => `${esc(f)} ${(v * 100).toFixed(2)}`).join(', ')}</td></tr>`).join('')}</table></div>
    <div class="grid g2" style="margin-top:14px"><div><h3>Data coverage</h3><table class="t small">${cover.map(([t, c, w]) => `<tr><td>${esc(t)}</td><td class="txt l">${esc(c)}</td><td>${fmt.w(w * 100, 1)}</td></tr>`).join('')}</table></div>
    ${funds.length > 1 ? `<div><h3>Fund overlap</h3><div class="tbl-wrap"><table class="t"><tr><th class="l"></th>${funds.map(f => `<th>${esc(f)}</th>`).join('')}</tr>${funds.map(a => `<tr><td>${tkLink(a)}</td>${funds.map(b => { if (a === b) return '<td class="muted">—</td>'; const v = ov(a, b); return `<td><span class="heat" style="background:rgba(212,175,55,${Math.min(1, v / 80) * .7})">${v.toFixed(0)}%</span></td>`; }).join('')}</tr>`).join('')}</table></div><p class="tiny muted">Overlap = sum of the smaller weight of each stock held by both funds; a minimum where a fund reports top holdings only.</p></div>` : ''}</div>`;
  const tb = out.querySelector('[data-topwl]'); if (tb) tb.onclick = async () => { const wl = await topStockButton(m, { mode: 'cum', v: 50 }); if (wl && await sure(`Open the watchlist "${wl.name}" now?`)) nav('#/watch'); };
}

async function vCompare() {
  const my = vCompare.seq = (vCompare.seq || 0) + 1;   // a slower, older calculation must never paint over a newer selection
  const models = CMPSEL.models(), sel = models.map(m => m.id), pool = CMPSEL.usable();
  const per = LS.get('dmwp:mper', '1Y');
  const pick = modelsSorted().filter(m => pool.includes(m));
  main().innerHTML = `<div class="row between"><h1>Compare models</h1><div class="row"><a class="btn pri sm" id="cRep" href="#/report/compare" title="Side-by-side report of the selected models: stats, holdings differences, exposures, risk">📄 Click Report</a><a class="btn sm" href="#/models">← Models</a></div></div>
  <div class="card" id="cPick"><h3 style="margin:0 0 2px">1. ${CTL_TAG} the current model</h3><p class="small muted" style="margin:0 0 6px">What you have now. Every change is measured from this model.</p>
  <div class="row" style="gap:8px"><select class="in" id="cCtl" aria-label="Control: the current model" style="flex:1 1 200px;min-width:0;max-width:460px;font-weight:600">${pick.map(m => `<option value="${m.id}" ${m.id === sel[0] ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select><button class="btn sm" id="cSwap" ${models.length > 1 ? '' : 'disabled'} title="Make the first compared model the control">⇄ Swap</button></div>
  <h3 style="margin:14px 0 2px">2. Compare it with</h3><p class="small muted" style="margin:0 0 6px">The new or proposed models. Tap as many as you want; they show in the order you tap them.</p>
  <div class="row">${pick.filter(m => m.id !== sel[0]).map(m => `<span class="chip ${sel.includes(m.id) ? 'on' : ''}" data-id="${m.id}">${sel.includes(m.id) ? '✓ ' : ''}${esc(m.name)}</span>`).join('')}</div>
  ${models.length > 1 ? `<p class="notice" id="cSay" style="margin:12px 0 0">Showing the move from <b>${esc(models[0].name)}</b> (control) to ${models.slice(1).map(m => `<b>${esc(m.name)}</b>`).join(', ')}. Buys are what ${models.length > 2 ? 'each compared model' : 'the compared model'} holds more of than the control; sells are what it holds less of.</p>` : ''}
  <div class="seg" id="cPer" style="margin-top:12px">${PERIODS.map(([l]) => `<button class="${l === per ? 'on' : ''}">${l}</button>`).join('')}</div>
  ${hasPast(models) ? `<h3 style="margin:14px 0 4px">Back-test uses</h3><div class="seg" id="cBasis">${Object.entries(BASIS_LABEL).map(([k, l]) => `<button data-b="${k}" class="${k === CMPBASIS.get() ? 'on' : ''}">${l}</button>`).join('')}</div><p class="tiny muted" style="margin:6px 0 0">Today's weights: judges the change itself, holdings against holdings. Past allocations: shows each model's own history, switching on the day it changed.</p>` : ''}</div>
  <div class="card chartcard"><div id="cLeg"></div><div id="cChart" style="height:360px"></div></div><div class="card"><div class="tbl-wrap" id="cTbl"></div></div><div id="cLive"></div>`;
  if ($('#cCtl')) $('#cCtl').onchange = e => { CMPSEL.control(e.target.value); vCompare(); };
  $('#cSwap').onclick = () => { CMPSEL.swap(); vCompare(); };
  $$('#cPick .chip[data-id]').forEach(c => c.onclick = () => { CMPSEL.toggle(c.dataset.id); vCompare(); });
  $$('#cPer button').forEach(b => b.onclick = () => { LS.set('dmwp:mper', b.textContent); vCompare(); });
  $$('#cBasis button').forEach(b => b.onclick = () => { CMPBASIS.set(b.dataset.b); vCompare(); });
  $('#cRep').onclick = e => { if (models.length < 2) { e.preventDefault(); toast('Pick at least one model to compare with the control'); } };
  if (!models.length) { cmpLive($('#cLive'), []); return; }
  // common window: run all tickers together so every model starts on the same day
  // the same engine as the model page, the what-if table and the comparison report: one continuous run per model with
  // its own schedule, rebalancing and advisory fee, cut to the period (Dec 2026: this chart ran gross of fees from the
  // window start, so a 100/0 model YTD read 11.06% here and 9.95% everywhere else)
  const RM = await runModels(models, perVal(per), undefined, { basis: CMPBASIS.get() });
  if (my !== vCompare.seq || !$('#cTbl')) return;
  if (RM.error) { $('#cTbl').innerHTML = `<p class="muted">${esc(RM.error)}</p>`; return; }
  const al = RM.al, i0 = RM.i0;
  const res = RM.runs.map(x => ({ m: x.m, bt: x.bt, s: x.sp })), c0 = res[0].s;
  const cch = new Chart($('#cChart'));
  const drawC = () => {
    const items = res.map((r, k) => ({ key: 'm:' + r.m.id, label: r.m.name + (k ? '' : ' (control)'), color: mColor('m:' + r.m.id, MC_PAL[k % MC_PAL.length]) }));
    $('#cLeg').innerHTML = legendChips(items); wireLegend($('#cLeg'), drawC);
    cch.set({ log: true, bg: '#FFFFFF', x: res[0].bt.dates, series: res.map((r, k) => ({ name: items[k].label, y: r.bt.val.map(v => v * 10000), type: 'line', color: items[k].color })), yfmt: usdK });
  };
  drawC();
  const dC = (a, b, dir, pct = true) => isNum(a) && isNum(b) ? `<td class="${cls((a - b) * dir)}">${fmt.pp((a - b) * (pct ? 100 : 1), 2)}${pct ? ' pp' : ''}</td>` : '<td>—</td>';
  $('#cTbl').innerHTML = `<table class="t"><tr><th class="l">Model</th><th>Total</th><th>Annualized</th><th>Volatility</th><th>Sharpe</th><th>Max DD</th></tr>${res.map((r, k) => `<tr><td class="txt">${esc(r.m.name)}${k ? '' : ' ' + CTL_TAG}</td><td class="${cls(r.s.R)}">${fmt.pct(r.s.R)}</td><td>${isNum(r.s.ann) ? fmt.pct(r.s.ann) : '<span class="muted">n/a (under 1 yr)</span>'}</td><td>${fmt.pct(r.s.vol, 2, false)}</td><td>${fmt.x(r.s.sharpe)}</td><td class="down">${fmt.pct(r.s.mdd)}</td></tr>`).join('')}
  ${res.slice(1).map(r => `<tr class="tot"><td class="txt">${res.length > 2 ? esc(r.m.name) + ': change' : 'Change'} vs control</td>${dC(r.s.R, c0.R, 1)}${dC(r.s.ann, c0.ann, 1)}${dC(r.s.vol, c0.vol, -1)}${dC(r.s.sharpe, c0.sharpe, 1, false)}${dC(r.s.mdd, c0.mdd, 1)}</tr>`).join('')}</table>
  <p class="tiny muted">All models start ${esc(al.dates[i0])}${al.limiter && i0 === 0 ? ` (limited by ${esc(al.limiter)})` : ''}. Hypothetical back-test${hasPast(models) ? ` on ${BASIS_LABEL[CMPBASIS.get()].toLowerCase()}` : ''}, after each model's advisory fee. Changes are the compared model minus the control; green is better, red is worse.</p>`;
  cmpLive($('#cLive'), models);
}

/* ---------- Test changes: current model vs an editable proposal, side by side ---------- */
async function vTest(id) {
  const m = WS.models.find(x => x.id === id); if (!m) return nav('#/models');
  const key = 'dmwp:prop:' + id;
  let prop = LS.get(key, null) || { holdings: withProxies(m), rebalance: m.rebalance || 'Q' };
  const per = LS.get('dmwp:tper', '5Y');
  main().innerHTML = `<div class="row between"><div><a class="small muted" href="#/models/${id}">← ${esc(m.name)}</a><h1 style="margin:4px 0">Test changes</h1></div></div>
  <div class="grid g2">
    <div class="card"><h2>Current — ${esc(m.name)}</h2><table class="t"><tr><th class="l">Ticker</th><th>Weight</th><th class="l">Proxy</th></tr>${m.holdings.map(h => `<tr><td>${tkLink(h.t)}<span class="nm">${esc(nameOf(h.t))}</span></td><td>${fmt.w(h.w)}</td><td class="txt l muted">${esc(h.proxy || '')}</td></tr>`).join('')}
      <tr class="tot"><td class="txt">Total</td><td>${fmt.w(m.holdings.reduce((a, h) => a + h.w, 0))}</td><td></td></tr></table>
      <p class="small muted" style="margin-top:8px">Rebalance: ${({ M: 'monthly', Q: 'quarterly', A: 'annually', N: 'never' })[m.rebalance || 'Q']}</p></div>
    <div class="card"><div class="row between"><h2>Proposed</h2><button class="btn sm" id="tReset">Reset to current</button></div><div id="tEd"></div>
      <div class="row" style="margin-top:8px"><label class="small muted">Rebalance <select class="in" id="tReb">${[['M', 'Monthly'], ['Q', 'Quarterly'], ['A', 'Annually'], ['N', 'Never']].map(([k, l]) => `<option value="${k}" ${prop.rebalance === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div></div>
  </div>
  <div class="card"><div class="row between"><div class="row"><label class="small muted">Benchmark <input class="in" id="tBench" value="${esc(m.benchmark)}" style="width:140px;text-transform:uppercase"></label>
    <div class="seg" id="tPer">${PERIODS.map(([l]) => `<button class="${l === per ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <button class="btn pri" id="tGo">Analyze &amp; compare</button></div><div id="tOut" style="margin-top:12px"><p class="muted small">Edit the proposed side, then tap Analyze &amp; compare.</p></div></div>`;
  const ed = holdingsEditor($('#tEd'), prop.holdings, rows => { prop.holdings = rows; LS.set(key, prop); });
  $('#tReb').onchange = e => { prop.rebalance = e.target.value; LS.set(key, prop); };
  $('#tReset').onclick = () => { LS.set(key, null); vTest(id); };
  $$('#tPer button').forEach(b => b.onclick = () => { LS.set('dmwp:tper', b.textContent); $$('#tPer button').forEach(x => x.classList.toggle('on', x === b)); go(); });
  const go = async () => {
    const out = $('#tOut'); prop.holdings = ed.get(); LS.set(key, prop);
    const P = { name: 'Proposed', holdings: prop.holdings, rebalance: prop.rebalance, fee: m.fee, feeFreq: m.feeFreq };
    const bench = $('#tBench').value.toUpperCase().trim() || 'SPY';
    const need = [...withProxies(m), ...P.holdings].flatMap(h => [h.t, h.proxy]).filter(Boolean).concat(parseBlend(bench).map(b => b.t)).filter(pending);
    if (need.length) return loadPanel(out, [...new Set(need)], go);
    out.innerHTML = '<p class="muted">Calculating…</p>';
    const pr = perVal(LS.get('dmwp:tper', '5Y'));
    // both sides on the weights shown: this page judges the change itself, so the current side must not switch back to
    // allocations the model held in the past
    const R = await runSet([onBasis(m, 'today'), P], bench, pr);
    if (R.error) { out.innerHTML = `<p class="muted">${esc(R.error)}</p>`; return; }
    const [c, p] = R.res;
    const rows = [['Total return', 'R', 'pct'], ['Annualized return', 'ann', 'pct'], ['Volatility', 'vol', 'pct', 1], [`Sharpe (rf: ${R.rfSrc})`, 'sharpe', 'x'], ['Max drawdown', 'mdd', 'pct'], ['Beta vs benchmark', 'beta', 'x', 1], ['Upside capture', 'upCap', 'cap'], ['Downside capture', 'dnCap', 'cap', 1], ['Tracking error', 'te', 'pct', 1], ['Information ratio', 'ir', 'x']];
    const f = (v, k) => k === 'pct' ? fmt.pct(v) : k === 'cap' ? (isNum(v) ? (v * 100).toFixed(0) + '%' : '—') : fmt.x(v);
    const d = (a, b, k, inv) => { if (!isNum(a) || !isNum(b)) return ''; const x = b - a; const good = inv ? x < 0 : x > 0; return `<span class="${Math.abs(x) < 1e-9 ? '' : good ? 'up' : 'down'}">${k === 'pct' ? fmt.pct(x) : k === 'cap' ? (x > 0 ? '+' : '') + (x * 100).toFixed(0) + ' pts' : (x > 0 ? '+' : '') + x.toFixed(2)}</span>`; };
    const st = await stressTable([{ targets: c.tg, rebalance: m.rebalance, fee: m.fee, feeFreq: m.feeFreq }, { targets: p.tg, rebalance: P.rebalance, fee: m.fee, feeFreq: m.feeFreq }, { targets: Object.fromEntries(R.bench.map(b => [b.t, b.w])), rebalance: 'M' }], R.al);
    const yrs = Object.keys(c.cal).sort().reverse().slice(0, 10);
    const allT = [...new Set([...m.holdings.map(h => h.t), ...P.holdings.map(h => h.t)])];
    const wOf = (hs, t) => hs.filter(h => h.t === t).reduce((a, h) => a + h.w, 0);
    const trades = allT.map(t => ({ t, a: wOf(m.holdings, t), b: wOf(P.holdings, t) })).filter(x => Math.abs(x.b - x.a) > 1e-9).sort((x, y) => (y.b - y.a) - (x.b - x.a));
    out.innerHTML = `${historyNotice(R.al, R.i0, [m, P])}
      <div class="grid g2"><div class="chartcard" style="border-radius:10px;padding:10px;border:1px solid #E2E5EA"><div id="tLeg"></div><div id="tChart" style="height:340px"></div><div class="tiny muted">Growth of $10,000 · ${esc(c.bt.dates[0])} → ${esc(c.bt.dates[c.bt.dates.length - 1])} · log scale · same start date for both</div></div>
      <div class="tbl-wrap"><table class="t"><tr><th class="l"></th><th>Current</th><th>Proposed</th><th>Change</th><th class="hide-sm">${esc(bench)}</th></tr>
      ${rows.map(([l, k, ty, inv]) => `<tr><td class="txt l">${esc(l)}</td><td>${f(c.s[k], ty)}</td><td><b>${f(p.s[k], ty)}</b></td><td>${d(c.s[k], p.s[k], ty, inv)}</td><td class="muted hide-sm">${['beta', 'upCap', 'dnCap', 'te', 'ir'].includes(k) ? '' : f(R.sb[k], ty)}</td></tr>`).join('')}</table></div></div>
      <h3 style="margin-top:16px">Changes</h3><div class="tbl-wrap"><table class="t"><tr><th class="l">Ticker</th><th>Current</th><th>Proposed</th><th>Change</th></tr>${trades.length ? trades.map(x => `<tr><td>${tkLink(x.t)}<span class="nm">${esc(nameOf(x.t))}</span></td><td>${fmt.w(x.a)}</td><td>${fmt.w(x.b)}</td><td class="${cls(x.b - x.a)}">${fmt.pp(x.b - x.a)}</td></tr>`).join('') : '<tr><td class="txt" colspan="4">No weight changes yet.</td></tr>'}</table></div>
      <h3 style="margin-top:16px">Stress tests</h3>${stressHtml(st, ['Current', 'Proposed', bench])}
      <h3 style="margin-top:16px">Calendar-year returns</h3><div class="tbl-wrap"><table class="t"><tr><th class="l"></th>${yrs.map(y => `<th>${y}</th>`).join('')}</tr>
        <tr><td class="txt">Current</td>${yrs.map(y => `<td class="${cls(c.cal[y])}">${fmt.pct(c.cal[y], 1)}</td>`).join('')}</tr>
        <tr><td class="txt"><b>Proposed</b></td>${yrs.map(y => `<td class="${cls(p.cal[y])}">${fmt.pct(p.cal[y], 1)}</td>`).join('')}</tr>
        <tr><td class="txt">Difference</td>${yrs.map(y => `<td class="${cls(p.cal[y] - c.cal[y])}">${fmt.pct(p.cal[y] - c.cal[y], 1)}</td>`).join('')}</tr></table></div>
      <div style="margin-top:16px">${await factorHtml(p.bt, 'proposed')}</div>
      <div class="row" style="margin-top:14px"><button class="btn pri" id="tSaveNew">Save proposed as new model</button><button class="btn" id="tReplace">Replace current model with proposed</button></div>
      <p class="tiny muted">Hypothetical back-test with fund total returns, no fees or trading costs. Not indicative of future results.</p>`;
    const ddOf = bt => { let pk = 1; return bt.val.map(v => { pk = Math.max(pk, v); return v / pk - 1; }); };
    const tch = new Chart($('#tChart'));
    const drawT = () => {
      const cC = mColor('current'), cP = mColor('proposed'), cB = mColor('bench'), cD = mColor('ddFill');
      $('#tLeg').innerHTML = legendChips([{ key: 'current', label: 'Current', color: cC }, { key: 'proposed', label: 'Proposed', color: cP }, { key: 'bench', label: bench, color: cB }, { key: 'ddFill', label: 'Drawdown', color: cD }]);
      wireLegend($('#tLeg'), drawT);
      tch.set({ log: true, bg: '#FFFFFF', x: c.bt.dates, series: [{ name: 'Current', y: c.bt.val.map(v => v * 1e4), type: 'line', color: cC }, { name: 'Proposed', y: p.bt.val.map(v => v * 1e4), type: 'line', color: cP }, { name: bench, y: R.bb.val.map(v => v * 1e4), type: 'line', color: cB }], panes: [{ kind: 'dd', y: ddOf(p.bt), y2: ddOf(c.bt), color: cD, color2: cC }], yfmt: usdK });
    };
    drawT();
    wireProxy(out, [m, P], go);
    $('#tSaveNew').onclick = async () => { const n = await ask('Name for the new model', m.name + ' (proposed)'); if (!n) return; const x = { id: uid(), name: n, benchmark: bench, rebalance: P.rebalance, holdings: P.holdings, notes: '' }; WS.models.push(x); saveWS(); LS.set(key, null); toast('Saved as new model'); nav('#/models/' + x.id); };
    $('#tReplace').onclick = async () => { if (!(await sure(`Replace "${m.name}" holdings with the proposed weights?`))) return; m.holdings = P.holdings; m.rebalance = P.rebalance; saveWS(); LS.set(key, null); toast('Model updated'); nav('#/models/' + id); };
  };
  $('#tGo').onclick = go;
}

/* ---------- Single stocks: company panel (Finnhub free endpoints, browser key) ---------- */
async function fh(path, params) {
  const key = WS.settings.finnhub; if (!key) return null;
  const q = new URLSearchParams({ ...params, token: key });
  try { const r = await fetch(`https://finnhub.io/api/v1/${path}?${q}`); return r.ok ? await r.json() : null; } catch (e) { return null; }
}
async function companyPanel(t, el) {
  if (!WS.settings.finnhub) { el.innerHTML = `<p class="small muted">Add your free Finnhub key in <a href="#/settings">Settings</a> for company fundamentals, analyst ratings, earnings surprises and news.</p>`; return; }
  el.innerHTML = '<p class="muted small">Loading company data…</p>';
  const today = ymd(new Date()), from = ymd(new Date(Date.now() - 14 * 864e5));
  const [prof, met, rec, earn, news] = await Promise.all([fh('stock/profile2', { symbol: t }), fh('stock/metric', { symbol: t, metric: 'all' }), fh('stock/recommendation', { symbol: t }), fh('stock/earnings', { symbol: t }), fh('company-news', { symbol: t, from, to: today })]);
  const M = (met && met.metric) || {};
  const pc = v => isNum(v) ? v.toFixed(1) + '%' : '—';
  const kv = [['Industry', esc((prof && prof.finnhubIndustry) || metaOf(t).sector || '—')], ['Market cap', prof && prof.marketCapitalization ? '$' + fmt.big(prof.marketCapitalization * 1e6) : '—'], ['P/E (ttm)', fmt.x(M.peTTM ?? M.peBasicExclExtraTTM, 1)], ['Forward-ish P/E', fmt.x(M.peNormalizedAnnual, 1)], ['Price / book', fmt.x(M.pbAnnual ?? M.pbQuarterly, 1)], ['Price / sales', fmt.x(M.psTTM, 1)], ['Dividend yield', pc(M.dividendYieldIndicatedAnnual ?? M.currentDividendYieldTTM)], ['EPS (ttm)', fmt.x(M.epsTTM ?? M.epsBasicExclExtraItemsTTM)], ['Revenue growth (yoy)', pc(M.revenueGrowthTTMYoy)], ['EPS growth (yoy)', pc(M.epsGrowthTTMYoy)], ['Gross margin', pc(M.grossMarginTTM)], ['Net margin', pc(M.netProfitMarginTTM)], ['ROE', pc(M.roeTTM)], ['Debt / equity', fmt.x(M['totalDebt/totalEquityQuarterly'], 2)], ['Beta', fmt.x(M.beta, 2)], ['IPO', esc((prof && prof.ipo) || '—')]];
  const r0 = Array.isArray(rec) && rec[0];
  const recTot = r0 ? r0.strongBuy + r0.buy + r0.hold + r0.sell + r0.strongSell : 0;
  const seg = (n, c) => recTot ? `<div style="width:${n / recTot * 100}%;background:${c}" title="${n}"></div>` : '';
  el.innerHTML = `<div class="kv">${kv.map(([k, v]) => `<div>${k}<b>${v}</b></div>`).join('')}</div>
    ${r0 ? `<h3 style="margin-top:14px">Analyst ratings <span class="tiny muted">${esc(r0.period)} · ${recTot} analysts</span></h3>
      <div style="display:flex;height:14px;border-radius:4px;overflow:hidden">${seg(r0.strongBuy, '#166534')}${seg(r0.buy, '#22C55E')}${seg(r0.hold, '#CBD5E1')}${seg(r0.sell, '#F87171')}${seg(r0.strongSell, '#B91C1C')}</div>
      <div class="tiny muted" style="margin-top:4px">Strong buy ${r0.strongBuy} · Buy ${r0.buy} · Hold ${r0.hold} · Sell ${r0.sell} · Strong sell ${r0.strongSell}</div>` : ''}
    ${Array.isArray(earn) && earn.length ? `<h3 style="margin-top:14px">Earnings vs estimates</h3><div class="tbl-wrap"><table class="t"><tr><th class="l">Quarter</th><th>EPS actual</th><th>Estimate</th><th>Surprise</th></tr>${earn.slice(0, 4).map(e => `<tr><td class="txt l">${esc(e.period)}</td><td>${fmt.x(e.actual)}</td><td>${fmt.x(e.estimate)}</td><td class="${cls(e.surprisePercent)}">${isNum(e.surprisePercent) ? fmt.pp(e.surprisePercent, 1) + '%' : '—'}</td></tr>`).join('')}</table></div>` : ''}
    ${Array.isArray(news) && news.length ? `<h3 style="margin-top:14px">Recent news</h3>${news.slice(0, 6).map(n => `<div style="padding:6px 0;border-bottom:1px solid var(--line)"><a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.headline)}</a><div class="tiny muted">${esc(n.source)} · ${new Date(n.datetime * 1000).toLocaleDateString()}</div></div>`).join('')}` : ''}
    <p class="tiny muted" style="margin-top:8px">Source: Finnhub (free tier).</p>`;
}

/* ---------- Bonds, Treasuries & CDs by CUSIP ---------- */
function cusipOk(c) {
  if (!/^[0-9A-Z*@#]{9}$/.test(c)) return false;
  let s = 0;
  for (let i = 0; i < 8; i++) { const ch = c[i]; let v = /\d/.test(ch) ? +ch : /[A-Z]/.test(ch) ? ch.charCodeAt(0) - 55 : { '*': 36, '@': 37, '#': 38 }[ch]; if (i % 2) v *= 2; s += Math.floor(v / 10) + v % 10; }
  return (10 - s % 10) % 10 === +c[8];
}
const looksCusip = q => /^[0-9]{3}[0-9A-Z]{5}[0-9]$/.test(q) && cusipOk(q);
/* Bond math. freq = coupons per year (0 = pays everything at maturity, like many CDs) */
const Bond = {
  addMonths(d, m) { const x = new Date(d); const day = x.getUTCDate(); x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() + m); const dim = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate(); x.setUTCDate(Math.min(day, dim)); return x; },
  schedule(settle, mat, freq) {
    const step = 12 / freq; let next = new Date(mat), prev, n = 1;
    while (true) { prev = this.addMonths(next, -step); if (prev <= settle) break; next = prev; n++; }
    const w = (next - settle) / (next - prev);
    return { n, w, prev, next };
  },
  dirty(cpn, y, settle, mat, freq) {
    if (freq === 0) { const T = (mat - settle) / (365.25 * 864e5); return (100 + cpn * T) / Math.pow(1 + y, T); }
    const { n, w } = this.schedule(settle, mat, freq), c = cpn / freq, r = y / freq; let p = 0;
    for (let k = 0; k < n; k++) p += c / Math.pow(1 + r, k + w);
    return p + 100 / Math.pow(1 + r, n - 1 + w);
  },
  accrued(cpn, settle, mat, freq) { if (freq === 0) return 0; const { w } = this.schedule(settle, mat, freq); return cpn / freq * (1 - w); },
  ytm(cpn, clean, settle, mat, freq) {
    const target = clean + this.accrued(cpn, settle, mat, freq); let lo = -0.2, hi = 1;
    for (let i = 0; i < 200; i++) { const mid = (lo + hi) / 2; if (this.dirty(cpn, mid, settle, mat, freq) > target) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  },
  risk(cpn, y, settle, mat, freq) {
    const h = 1e-4, P = this.dirty(cpn, y, settle, mat, freq), Pu = this.dirty(cpn, y + h, settle, mat, freq), Pd = this.dirty(cpn, y - h, settle, mat, freq);
    const mod = (Pd - Pu) / (2 * h * P), conv = (Pu + Pd - 2 * P) / (P * h * h);
    return { mod, mac: freq ? mod * (1 + y / freq) : mod * (1 + y), conv, dv01: (Pd - Pu) / 2 };
  }
};
async function bondData(c) {
  try { const j = await getJSON(`data/bonds/${c}.json`); if (j) return j; } catch (e) { }
  if (GH.ok()) { try { return await GH.raw(`data/bonds/${c}.json`); } catch (e) { } }
  return null;
}
async function vBonds(c) {
  c = (c || '').toUpperCase().trim();
  main().innerHTML = `<h1>Bonds, Treasuries &amp; CDs</h1>
  <div class="card"><div class="row"><input class="in" id="bIn" placeholder="CUSIP, e.g. 912810TM0" value="${esc(c)}" style="flex:1;min-width:180px;text-transform:uppercase;font-family:var(--mono)"><button class="btn pri" id="bGo">Look up</button><button class="btn" id="bManual">Calculator only</button></div>
  <p class="tiny muted" style="margin-top:6px">Looks up the security's terms (OpenFIGI, TreasuryDirect) and, for Treasuries, an estimated price from today's yield curve. Free sources don't publish corporate, muni or CD prices — enter the price from your trading screen and the calculator does the rest.</p></div>
  <div id="bOut"></div>`;
  const go = () => { const v = $('#bIn').value.toUpperCase().trim(); if (v) nav('#/bonds/' + encodeURIComponent(v)); };
  $('#bGo').onclick = go; $('#bIn').onkeydown = e => { if (e.key === 'Enter') go(); };
  $('#bManual').onclick = () => bondCalc($('#bOut'), {});
  if (!c) return;
  const out = $('#bOut');
  if (!cusipOk(c)) { out.innerHTML = `<div class="notice warn">${esc(c)} isn't a valid CUSIP (9 characters, last one is a check digit).</div>`; return; }
  let b = D.mode === 'demo' ? null : await bondData(c);
  if (!b) {
    if (D.mode === 'demo') { out.innerHTML = '<div class="notice">CUSIP lookups run on the live site.</div>'; return bondCalc(out, {}); }
    if (!GH.ok()) { out.innerHTML = `<div class="notice warn">To look up new CUSIPs, connect GitHub once in <a href="#/settings">Settings</a>. You can still use the calculator below.</div>`; return bondCalc($('#bOut').appendChild(document.createElement('div')), {}); }
    out.innerHTML = '<div class="notice" id="bMsg">Looking up CUSIP…</div>';
    try {
      const g = WS.settings.gh, t0 = Date.now();
      const r = await fetch(`https://api.github.com/repos/${g.owner}/${g.repo}/dispatches`, { method: 'POST', headers: { Authorization: `Bearer ${g.token}`, Accept: 'application/vnd.github+json' }, body: JSON.stringify({ event_type: 'cusip', client_payload: { cusips: c } }) });
      if (!r.ok) throw new Error(GH.why(r.status));
      while (!b && Date.now() - t0 < 180000) { await new Promise(r => setTimeout(r, 5000)); if (location.hash !== '#/bonds/' + c) return; const m = $('#bMsg'); if (m) m.textContent = `Looking up ${c}… ${Math.round((Date.now() - t0) / 1000)}s (usually ~30s)`; try { b = await GH.raw(`data/bonds/${c}.json`); } catch (e) { } }
    } catch (e) { out.innerHTML = `<div class="notice warn">${esc(e.message)}</div>`; return; }
    if (!b) { out.innerHTML = '<div class="notice warn">Still waiting — check the repo\'s Actions tab.</div>'; return; }
  }
  if (!b.ok) { out.innerHTML = `<div class="notice warn">${esc(b.msg || 'Not found.')} You can enter the terms yourself below.</div><div id="bCalc"></div>`; return bondCalc($('#bCalc'), {}); }
  if (b.sector === 'Equity') { out.innerHTML = `<div class="notice">${esc(c)} is <b>${esc(b.name)}</b> (${esc(b.type)}). <a href="${openHref(b.ticker)}">Open ${esc(b.ticker)} →</a></div>`; return; }
  const matured = b.yearsToMaturity !== undefined && b.yearsToMaturity <= 0;
  out.innerHTML = `<div class="card"><h2>${esc(b.name || c)}</h2><div class="kv">${[['CUSIP', esc(c)], ['Description', esc(b.ticker || '—')], ['Type', esc([b.sector, b.type, b.term].filter(Boolean).join(' · '))], ['Coupon', isNum(b.coupon) ? b.coupon.toFixed(3) + '%' : '—'], ['Maturity', esc(b.maturity || '—') + (matured ? ' <span class="badge b-EXIT">matured</span>' : '')], ['Years to maturity', isNum(b.yearsToMaturity) && !matured ? b.yearsToMaturity.toFixed(2) : '—'], ['Issue date', esc(b.issueDate || '—')], ['Auction yield', b.auctionYield ? esc(b.auctionYield) + '%' : '—'], ['Treasury yield at this maturity', isNum(b.curveYield) ? b.curveYield.toFixed(2) + '% <span class="tiny muted">' + esc(b.curveDate) + '</span>' : '—'], ['Est. price (Treasury curve)', isNum(b.modelPrice) ? b.modelPrice.toFixed(3) : '—']].map(([k, v]) => `<div>${k}<b>${v}</b></div>`).join('')}</div>
    <p class="tiny muted" style="margin-top:8px">Sources: OpenFIGI${b.treasury ? ', TreasuryDirect' : ''}, FRED. ${b.treasury ? 'Estimated price discounts the bond at the interpolated Treasury yield; actual quotes differ slightly.' : 'For a corporate or muni, the yield above is the Treasury benchmark — spread = your YTM minus it.'} Looked up ${esc((b.at || '').slice(0, 10))}.</p></div><div id="bCalc"></div>`;
  if (!matured) bondCalc($('#bCalc'), { coupon: b.coupon, maturity: b.maturity, price: b.modelPrice, curve: b.curveYield, freq: /CD|certificate/i.test(b.name || '') ? 0 : 2 });
}
function bondCalc(el, o) {
  const st = LS.get('dmwp:bcalc', {});
  const v = { coupon: o.coupon ?? st.coupon ?? 4, maturity: o.maturity || st.maturity || ymd(new Date(Date.now() + 5 * 365.25 * 864e5)), price: o.price ?? st.price ?? 100, freq: o.freq ?? st.freq ?? 2, face: st.face ?? 100000 };
  el.innerHTML = `<div class="card"><h2>Bond / CD calculator</h2><div class="grid g3">
    <label class="small muted">Coupon %<br><input class="in num" id="cCpn" type="number" step="0.001" value="${v.coupon}" style="width:100%"></label>
    <label class="small muted">Maturity<br><input class="in" id="cMat" type="date" value="${esc(v.maturity)}" style="width:100%"></label>
    <label class="small muted">Payments<br><select class="in" id="cFreq" style="width:100%">${[[2, 'Semiannual (most bonds)'], [12, 'Monthly (many CDs)'], [4, 'Quarterly'], [1, 'Annual'], [0, 'At maturity']].map(([k, l]) => `<option value="${k}" ${+v.freq === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="small muted">Clean price (per $100)<br><input class="in num" id="cPx" type="number" step="0.001" value="${v.price}" style="width:100%"></label>
    <label class="small muted">…or yield to maturity %<br><input class="in num" id="cY" type="number" step="0.001" placeholder="solve price" style="width:100%"></label>
    <label class="small muted">Face amount $<br><input class="in num" id="cFace" type="number" step="1000" value="${v.face}" style="width:100%"></label></div>
    <div class="kv" id="cOut" style="margin-top:14px"></div>
    <p class="tiny muted">Settles today. Yield is the standard street yield (compounded at the payment frequency). Duration/convexity from a 1bp bump. Accrued interest uses actual days.</p></div>`;
  const calc = src => {
    const cpn = +$('#cCpn').value || 0, mat = new Date($('#cMat').value + 'T00:00:00Z'), freq = +$('#cFreq').value, face = +$('#cFace').value || 0;
    const settle = new Date(ymd(new Date()) + 'T00:00:00Z');
    if (!(mat > settle)) { $('#cOut').innerHTML = '<div>Maturity must be in the future.</div>'; return; }
    let px = +$('#cPx').value, y;
    if (src === 'y' && $('#cY').value !== '') { y = +$('#cY').value / 100; px = Bond.dirty(cpn, y, settle, mat, freq) - Bond.accrued(cpn, settle, mat, freq); $('#cPx').value = px.toFixed(3); }
    else { y = Bond.ytm(cpn, px, settle, mat, freq); $('#cY').value = ''; }
    const ai = Bond.accrued(cpn, settle, mat, freq), rk = Bond.risk(cpn, y, settle, mat, freq), yrs = (mat - settle) / (365.25 * 864e5);
    LS.set('dmwp:bcalc', { coupon: cpn, maturity: $('#cMat').value, price: px, freq, face });
    const k = [['Yield to maturity', (y * 100).toFixed(3) + '%'], ['Current yield', px ? (cpn / px * 100).toFixed(3) + '%' : '—'], ['Years to maturity', yrs.toFixed(2)], ['Accrued interest', (ai).toFixed(4) + ' / 100'], ['Dirty price', (px + ai).toFixed(4)], ['Cost for face', '$' + (face * (px + ai) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })], ['Annual income', '$' + (face * cpn / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })], ['Modified duration', rk.mod.toFixed(2)], ['Macaulay duration', rk.mac.toFixed(2) + ' yrs'], ['Convexity', rk.conv.toFixed(1)], ['Price move per +1% yield', fmt.pct(-rk.mod * 0.01 + 0.5 * rk.conv * 0.0001, 2)], ['DV01 per $100k face', '$' + (rk.dv01 * 1000).toFixed(2)]];
    if (isNum(o.curve)) k.splice(2, 0, ['Spread vs Treasury curve', ((y * 100 - o.curve) * 100).toFixed(0) + ' bp']);
    $('#cOut').innerHTML = k.map(([a, b]) => `<div>${a}<b>${b}</b></div>`).join('');
  };
  ['#cCpn', '#cMat', '#cFreq', '#cPx', '#cFace'].forEach(s => $(s).oninput = () => calc('p'));
  $('#cY').oninput = () => calc('y');
  calc('p');
}

/* ---------- Branded model report (print / save as PDF) ---------- */
const REPORT_SECTIONS = [['stats', 'Key statistics'], ['growth', 'Growth chart'], ['alloc', 'Allocation'], ['calendar', 'Calendar-year returns'], ['asset', 'Asset allocation'], ['sector', 'Sector exposure'], ['top', 'Top underlying holdings'], ['risk', 'Risk statistics'], ['stress', 'Stress tests'], ['disc', 'Disclosures']];
/* The old default disclosure named sources the robot no longer uses for these numbers; drop that sentence from saved
   text (the real sources are listed from the data under the disclosures, see dataSourcesNote). */
const discText = t => String(t || '').replace(/\s*Data sources: fund sponsors, Tiingo, Yahoo Finance, FRED\./, '');
/* "Data sources" line built from the files this report actually used: price file src, holdings file source, meta src. */
/* Fixed disclosure block on every printed report (not editable in the report settings): what the tool is and is
   not, how hypothetical performance was built, the benchmark, fee billing, and any automatic data corrections that
   touched the funds in the report (from data/status/adjfix.json, written by the data robot). */
const REPORT_BANNER = 'Internal use only · Not for redistribution';
/* Stand-in (proxy) disclosure with the actual share of the report window that rests on stand-ins (Dec 2026 audit H10:
   the old wording said stand-ins only touch old stress windows, while 13% of a 5-year window and half of a Max window
   could be stand-in history). Also names ticker histories that are really an earlier, different security. */
const LINEAGE = { SMH: ['2011-12-20', 'SMH before Dec 20, 2011 is the earlier Semiconductor HOLDRS trust, a different fixed basket of about 20 stocks'] };
function standinShare(bt, spliced) {
  const S = (spliced || []).filter(x => bt.wd && bt.wd[x.t]); const n = bt.dates.length - 1; if (!S.length || n < 1) return 0;
  let tot = 0; for (let i = 0; i < n; i++) for (const x of S) if (bt.dates[i] < x.until) tot += bt.wd[x.t][i] || 0;
  return tot / n;
}
function standinText(runs, al, tickers) {
  const used = (al.spliced || []).filter(x => runs.some(r => r.bt.wd && r.bt.wd[x.t] && r.bt.dates[0] < x.until));
  const d0 = runs[0].bt.dates[0], d1 = runs[0].bt.dates[runs[0].bt.dates.length - 1];
  const lin = Object.entries(LINEAGE).filter(([t, [until]]) => tickers.includes(t) && d0 < until).map(([, [, txt]]) => txt);
  let out = '';
  if (used.length) {
    const sh = runs.map(r => [r.name, standinShare(r.bt, al.spliced)]).filter(([, v]) => v > 0.0005);
    out = `Before a fund's first trading day, its returns come from a stand-in fund chosen in the model editor, joined at the fund's first price: ${used.map(x => `${x.t} → ${x.proxy} (before ${x.until})`).join(', ')}. Over this report's period (${d0} to ${d1}), stand-ins carried ${sh.map(([n, v]) => `${(v * 100).toFixed(1)}% of ${n}'s value on average`).join('; ')}: that part of the history shown is the stand-in fund's, not the holding's.`;
  }
  if (lin.length) out += (out ? ' ' : '') + lin.join('. ') + '.';
  return out;
}
async function reportAboutHTML(tickers, o = {}) {
  let fx = {}; try { fx = await getJSON('data/status/adjfix.json') || {}; } catch (e) { fx = {}; }
  const fixes = [...new Set(tickers)].filter(t => fx[t] && fx[t].length).map(t => `${t}: ${fx[t].join('; ')}`);   // every correction (audit L3: only the last 3 were listed)
  const P = (h, b) => `<p class="small" style="line-height:1.5;margin:6px 0"><b>${h}.</b> ${b}</p>`;
  return P('About this report', 'Made with Research Terminal, a personal research tool, using sources believed to be accurate but not guaranteed. For personal research. Not for redistribution.')
    + P('Hypothetical performance', 'All returns, risk figures, stress tests and charts are hypothetical back-tests: each model is run at ' + (o.past ? 'the allocation recorded for each date, which can differ from the holdings listed,' : 'its stated weights') + ' using the funds\' historical total returns. The results are computed with hindsight, do not reflect actual trading, cash flows, taxes or transaction costs, and the models did not exist in their current form for most or all of the period shown. Under the SEC Marketing Rule (206(4)-1), hypothetical performance may only be shown to audiences with the resources to understand its risks and limitations, with these disclosures. Past performance, actual or hypothetical, does not guarantee future results.')
    + (o.bench ? P('Benchmark', esc(o.bench)) : '')
    + (o.fee ? P('Advisory fee', esc(o.fee)) : '')
    + (o.standins ? P('Stand-in funds', esc(o.standins)) : '')
    + P('Data', 'Prices, dividends, fund holdings and fund data come from third-party feeds (' + feed('primarily Financial Modeling Prep', 'Tiingo and Yahoo Finance') + ') and can contain errors or lag the fund sponsor. Automatic checks correct the adjusted prices: a distribution the vendor put on the wrong day is moved to the day the price fell, one the price and payment records do not support is removed, a payout recorded twice is counted once, and mutual funds sourced from Tiingo are rebuilt from NAV plus their recorded distributions.' + (fixes.length ? ' Corrections applied to funds in this report: ' + esc(fixes.join(' · ')) + '.' : '') + ' Check important figures against the fund sponsor before relying on them.');
}
async function dataSourcesNote(tickers, withHoldings = true) {
  const ts = [...new Set(tickers.filter(t => t && !t.startsWith('@') && t !== 'CASH'))];
  const P = {}, Hs = {}, M = {}, add = (o, k, t) => (o[k] = o[k] || []).push(t);
  const norm = x => !x ? 'unknown' : /^fmp/i.test(x) ? 'FMP' : /tiingo/i.test(x) ? 'Tiingo' : /yahoo|yf/i.test(x) ? 'Yahoo Finance' : /top10/i.test(x) ? 'Yahoo Finance (top 10 only)' : x;
  for (const t of ts) {
    const s = await prices(t); add(P, norm(s && s.src), t);
    if (metaOf(t).erNet != null || metaOf(t).src) add(M, norm(metaOf(t).src), t);
    if (withHoldings && !t.startsWith('^')) { const h = await holdingsOf(t); if (h) add(Hs, norm(h.source), t); }
  }
  const rf = await prices('^IRX');
  const part = (label, o) => { const ks = Object.keys(o).sort((a, b) => (b === 'FMP') - (a === 'FMP') || o[b].length - o[a].length); if (!ks.length) return ''; const n = ks.reduce((a, k) => a + o[k].length, 0);
    return `${label}: ` + ks.map(k => k === 'FMP' && ks.length === 1 ? 'FMP (all ' + n + ')' : `${k} (${o[k].length > 4 ? o[k].length + ' of ' + n : o[k].join(', ')})`).join('; '); };
  const cap = x => x ? x[0].toUpperCase() + x.slice(1) : x;
  const bits = [part('daily prices and dividend-adjusted total returns', P), part('fund holdings', Hs), part('expense ratios and fund data', M), rf ? `risk-free rate: 13-week Treasury bill (^IRX, ${norm(rf.src)})` : ''].filter(Boolean).map(cap);
  return 'Data sources: ' + feed('Financial Modeling Prep (FMP) is the primary source. ', '') + bits.join('. ') + '.';
}
/* Print a report at full page width: lay it out at the printable width (Letter, 0.45 in margins), redraw its charts
   at that width, print, then restore. Also runs on the browser's own print command (beforeprint). */
const RPRINT_W = 730;
/* Printing paginates the report itself instead of trusting the browser: Safari (iPhone, iPad, Mac) neither repeats
   table headers on new pages nor keeps rows whole, so the report is cut into page-sized pieces here. A copy of the
   report is laid out at the printable width with print type sizes, every block and table row is measured, and the
   copy is rebuilt as explicit pages (each ends in a forced page break). Rules:
   - a section title never sits alone at the bottom of a page: it moves with its first chart or first rows;
   - tables split only between rows, and every continuation page repeats "Section (continued)" and the column headers;
   - a table's notes stay with at least its last rows (no note alone at the top of a page);
   - charts and other blocks are never split.
   RPAGE_H (CSS px of content per page at RPRINT_W) leaves room for Safari, which scales the page slightly and prints
   its own header/footer; Chrome fits ~970. The on-screen report is untouched; the copy is removed after printing. */
const RPAGE_H = 860, RPAGE_MAX = 870;
function reportPaginate(doc, PH = RPAGE_H) {
  const src = doc.cloneNode(true);
  src.classList.add('rpclone'); src.removeAttribute('id'); src.querySelectorAll('[id]').forEach(e => e.removeAttribute('id'));
  src.querySelectorAll('.tkbar,.fsbtn,.noprint').forEach(e => e.remove());
  const oc = [...doc.querySelectorAll('canvas')], cc = [...src.querySelectorAll('canvas')];
  cc.forEach((c, k) => { const o = oc[k]; if (!o) return; const img = new Image(), cs = getComputedStyle(o);
    try { img.src = o.toDataURL('image/png'); } catch (e) {}
    img.style.cssText = `width:${o.offsetWidth}px;height:${o.offsetHeight}px;display:block;` + (cs.position === 'absolute' ? `position:absolute;left:${cs.left};top:${cs.top}` : '');
    c.replaceWith(img); });
  src.style.width = RPRINT_W + 'px'; doc.after(src);
  // a table wider than the page (a comparison of many models, with a change column for each) prints with smaller type
  // and tighter cells, and as a last resort scaled down, instead of losing its right-hand columns
  src.querySelectorAll('table.t').forEach(t => {
    const box = () => Math.min(RPRINT_W, (t.closest('.tbl-wrap') || t.parentElement || src).clientWidth || RPRINT_W);
    if (t.scrollWidth <= box() + 1) return;
    const cells = [...t.querySelectorAll('th,td')]; let fs = parseFloat(getComputedStyle(cells[0] || t).fontSize) || 10, n = 0;
    cells.forEach(c => { c.style.paddingLeft = c.style.paddingRight = '3px'; });
    while (t.scrollWidth > box() + 1 && fs > 6.5 && n++ < 16) { fs -= 0.5; cells.forEach(c => { c.style.fontSize = fs + 'px'; }); }
    if (t.scrollWidth > box() + 1) t.style.zoom = String(Math.max(0.5, box() / t.scrollWidth));
  });
  const mv = el => { const cs = getComputedStyle(el); return (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0); };
  const hOf = el => el.getBoundingClientRect().height + mv(el);
  const isHeadRow = r => r.cells.length && [...r.cells].every(c => c.tagName === 'TH');
  // 1. flatten into sections and atoms (with the chain of wrappers each atom lives in)
  const items = [];
  const atomize = (el, anc, out) => {
    for (const ch of [...el.children]) {
      const tbl = ch.matches('table.t') ? ch : ch.matches('.tbl-wrap') ? ch.querySelector(':scope > table.t') : null;
      if (tbl) {
        const rows = [...tbl.rows], head = []; for (const r of rows) { if (isHeadRow(r) && head.length === rows.indexOf(r)) head.push(r); else break; }
        const body = rows.slice(head.length), rh = body.map(r => r.getBoundingClientRect().height), hh = head.reduce((a, r) => a + r.getBoundingClientRect().height, 0);
        const tot = hOf(ch); out.push({ type: 'table', node: ch, tbl, anc, head, body, rh, hh, extra: Math.max(0, tot - hh - rh.reduce((a, x) => a + x, 0)) });
      } else if (ch.querySelector('table.t') && !ch.matches('.rchart,.grid,.g2,.kv') && getComputedStyle(ch).display === 'block') atomize(ch, [...anc, ch], out);
      else if (ch.offsetHeight || ch.matches('h2,h3,h4,p')) out.push({ type: ch.matches('h1,h2,h3,h4') ? 'head' : ch.matches('p') ? 'text' : 'block', node: ch, anc, h: hOf(ch) });
    }
  };
  const walk = (el, anc) => {
    for (const ch of [...el.children]) {
      if (ch.matches('section.rsec')) { const atoms = []; atomize(ch, [...anc, ch], atoms); items.push({ sec: ch, anc, atoms, h2: ch.querySelector(':scope > h2'), mt: parseFloat(getComputedStyle(ch).marginTop) || 0 }); }
      else if (ch.querySelector('section.rsec')) walk(ch, [...anc, ch]);
      else items.push({ sec: null, anc, atoms: [{ type: 'block', node: ch, anc, h: hOf(ch) }], mt: 0 });
    }
  };
  walk(src, []);
  // 2. units: pieces that must stay together on one page
  const unitsOf = it => {
    const U = []; let pend = [], prev = null;
    const push = (parts, h) => { U.push({ parts: [...pend.map(a => ({ a })), ...parts], h: h + pend.reduce((s, a) => s + a.h, 0) }); pend = []; };
    for (const a of it.atoms) {
      if (a.type === 'head') pend.push(a);
      else if (a.type === 'text') { if (prev && (prev.type === 'table' || prev.type === 'block') && U.length && !pend.length) { const u = U[U.length - 1]; u.parts.push({ a }); u.h += a.h; } else pend.push(a); }
      else if (a.type === 'block') push([{ a }], a.h);
      else {
        const n = a.body.length, sum = (f, t) => a.rh.slice(f, t).reduce((s, x) => s + x, 0);
        const whole = n <= 6 || a.hh + a.extra + sum(0, n) <= PH * 0.3, k1 = whole ? n : Math.min(3, n);   // short tables never split
        push([{ a, from: 0, to: k1 }], a.hh + a.extra + sum(0, k1));
        const lastFrom = Math.max(k1, n - 3);
        for (let r = k1; r < lastFrom; r++) U.push({ parts: [{ a, from: r, to: r + 1 }], h: a.rh[r] });
        if (lastFrom < n) U.push({ parts: [{ a, from: lastFrom, to: n }], h: sum(lastFrom, n) });
      }
      prev = a;
    }
    if (pend.length) push([], 0);
    return U;
  };
  // 3. lay the units onto pages
  const pages = []; let page, map, tmap, y = 0;
  const newPage = () => { page = document.createElement('div'); page.className = 'rpage'; pages.push(page); map = new Map(); tmap = new Map(); y = 0; };
  const ensure = anc => { let par = page; for (const a of anc) { if (!map.has(a)) { const c = a.cloneNode(false); par.appendChild(c); map.set(a, c); } par = map.get(a); } return par; };
  const emit = p => {
    const a = p.a;
    if (a.type !== 'table') { ensure(a.anc).appendChild(a.node); return; }
    let t = tmap.get(a);
    if (!t) {
      const par = ensure(a.anc), wrap = a.node === a.tbl ? null : a.node.cloneNode(false), tb = a.tbl.cloneNode(false), body = document.createElement('tbody');
      tb.appendChild(body); (wrap ? (wrap.appendChild(tb), par.appendChild(wrap)) : par.appendChild(tb));
      a.head.forEach(r => body.appendChild(p.from === 0 && !a._started ? r : r.cloneNode(true)));
      t = { body }; tmap.set(a, t); a._started = true;
    }
    for (let r = p.from; r < p.to; r++) t.body.appendChild(a.body[r]);
  };
  newPage();
  for (const it of items) {
    let U = it.sec ? unitsOf(it) : [{ parts: [{ a: it.atoms[0] }], h: it.atoms[0].h }];
    const tot = U.reduce((x, u) => x + u.h, 0);
    if (U.length > 1 && tot <= PH * (it.sec && it.sec.querySelector('.rchart') ? 0.8 : 0.4)) U = [{ parts: U.flatMap(u => u.parts), h: tot }];   // small sections, and a chart with its table, stay on one page
    U.forEach((u, j) => {
      let h = u.h + (j === 0 && y > 0 ? it.mt : 0);
      if (y + h > PH && y > 0) {
        newPage(); h = u.h;
        if (j > 0 && it.h2) { const c = it.h2.cloneNode(true); c.insertAdjacentHTML('beforeend', ' <span style="font-weight:400;text-transform:none;letter-spacing:0;color:#5B6474">(continued)</span>'); c.style.marginTop = '0'; ensure([...it.anc, it.sec]).appendChild(c); y += hOf(it.h2); }
        const f = u.parts[0]; if (f.a.type === 'table' && f.from > 0) y += f.a.hh + f.a.extra;
      }
      u.parts.forEach(emit); y += h;
    });
  }
  pages.forEach(pg => { const s0 = pg.querySelector('section.rsec'); if (s0 && pg.firstElementChild && (pg.firstElementChild === s0 || pg.firstElementChild.contains(s0))) s0.style.marginTop = '0'; });
  src.innerHTML = ''; pages.forEach(pg => src.appendChild(pg));
  return src;
}
/* The print copy is built, then the on-screen report is put straight back; the copy (off screen, shown only in print)
   stays until the next print or until you leave the page. Dec 19, 2026: on iPhone, window.print() returns at once and
   afterprint can fire while the print sheet is still drawing; the old clean-up (afterprint / a 1.5 s timer) removed the
   copy mid-render, so the sheet held 17 empty pages. */
let _rpAt = 0;
function reportPrintPrep() {
  const doc = document.querySelector('.report:not(.rpclone)'); if (!doc) return;
  if (Date.now() - _rpAt < 3000 && document.querySelector('.rpclone')) return;   // the Print button just built it
  document.body.classList.add('rprint'); doc.style.width = RPRINT_W + 'px';
  (doc._charts || []).forEach(c => { try { c.draw(); } catch (e) {} });
  document.querySelectorAll('.rpclone').forEach(e => e.remove()); document.body.classList.remove('rpready');
  try {
    // build, then check the real page heights: if a page came out taller than RPAGE_MAX (estimates are a little low
    // for continued headers), rebuild with a smaller budget. Overfull pages make Safari spill whitespace onto a blank page.
    let ph = RPAGE_H;
    for (let k = 0; k < 5; k++) {
      const out = reportPaginate(doc, ph), mx = Math.max(0, ...[...out.querySelectorAll(':scope > .rpage')].map(p => p.getBoundingClientRect().height));
      if (mx <= RPAGE_MAX || k === 4) break;
      out.remove(); ph -= Math.ceil(mx - RPAGE_MAX) + 6;
    }
    document.body.classList.add('rpready'); _rpAt = Date.now();
  } catch (e) { console.warn('paginate', e); document.querySelectorAll('.rpclone').forEach(x => x.remove()); }
  document.body.classList.remove('rprint'); doc.style.width = '';
  (doc._charts || []).forEach(c => { try { c.draw(); } catch (e) {} });
}
function reportPrintDone() {
  document.querySelectorAll('.rpclone').forEach(e => e.remove()); document.body.classList.remove('rpready', 'rprint'); _rpAt = 0;
}
/* Any other page printed from the browser: lay main out at the printed width, let cards taller than a page break across
   pages (otherwise the browser pushes them whole onto the next page and leaves a near-empty page), and shrink tables
   wider than the page to fit instead of cutting off their right-hand columns (watchlists, holdings, company tables). */
function pagePrintPrep() {
  if (document.querySelector('.report') || document.body.classList.contains('pprint')) return;
  const m = document.querySelector('main'); if (!m) return;
  document.body.classList.add('pprint'); m.style.width = RPRINT_W + 'px';
  m.querySelectorAll('.card,section').forEach(c => { if (c.getBoundingClientRect().height > RPAGE_H) { c.dataset.ppb = c.style.breakInside || '-'; c.style.breakInside = 'auto'; } });
  m.querySelectorAll('.tbl-wrap,table.t').forEach(t => { if (t.matches('table.t') && t.closest('.tbl-wrap')) return;
    const w = t.scrollWidth, avail = Math.min(RPRINT_W, t.parentElement ? t.parentElement.clientWidth : RPRINT_W);
    if (w > avail + 1) { t.dataset.ppz = '1'; t.style.overflow = 'visible'; t.style.zoom = String(Math.max(0.45, avail / w)); } });
}
function pagePrintDone() {
  if (!document.body.classList.contains('pprint')) return;
  document.body.classList.remove('pprint'); const m = document.querySelector('main'); if (m) m.style.width = '';
  document.querySelectorAll('[data-ppb]').forEach(c => { c.style.breakInside = c.dataset.ppb === '-' ? '' : c.dataset.ppb; delete c.dataset.ppb; });
  document.querySelectorAll('[data-ppz]').forEach(t => { t.style.zoom = ''; t.style.overflow = ''; delete t.dataset.ppz; });
}
addEventListener('beforeprint', reportPrintPrep); addEventListener('hashchange', reportPrintDone);
addEventListener('beforeprint', pagePrintPrep); addEventListener('afterprint', pagePrintDone);
function reportPrint() {
  reportPrintPrep();
  const imgs = [...document.querySelectorAll('.rpclone img')].map(i => i.decode ? i.decode().catch(() => {}) : null);
  Promise.race([Promise.all(imgs), new Promise(r => setTimeout(r, 1500))]).then(() => setTimeout(() => { try { window.print(); } catch (e) { toast('Printing is blocked here — open the GitHub Pages version'); } }, 60));
}
const DEFAULT_DISC = 'This report is for informational purposes only and is not an offer or solicitation to buy or sell any security. Performance shown is hypothetical and back-tested, based on the total returns of the funds held at the model weights shown, rebalanced as stated, and does not reflect actual trading, taxes or transaction costs. Fund expense ratios are reflected in fund returns; an advisory fee is deducted only if stated. Back-tested results have inherent limitations and are not indicative of future results. Investing involves risk, including possible loss of principal. Benchmark indices and ETFs are shown for comparison only. Please consult your financial advisor regarding your individual situation.';
async function vReport(id) {
  if (id === 'compare') return vCmpReport();
  if (/^ask\//.test(id)) return vAskReport(id.slice(4));   // report from an Ask-about-this-page conversation (pageask.js)
  const m = WS.models.find(x => x.id === id); if (!m) return nav('#/models');
  const cfg = LS.get('dmwp:report', {}); cfg.order = cfg.order && cfg.order.length === REPORT_SECTIONS.length ? cfg.order : REPORT_SECTIONS.map(s => s[0]); cfg.on = cfg.on || Object.fromEntries(REPORT_SECTIONS.map(s => [s[0], true]));
  cfg.prepared = cfg.prepared ?? ''; cfg.disc = cfg.disc ?? DEFAULT_DISC; cfg.accent = cfg.accent || '#D4AF37'; cfg.per = cfg.per || '5Y'; cfg.basis = cfg.basis === 'today' ? 'today' : 'dated';   // a model's own report shows its history unless told otherwise
  const save = () => LS.set('dmwp:report', cfg);
  main().innerHTML = `<div class="noprint"><a class="small muted" href="#/models/${id}">← ${esc(m.name)}</a><h1 style="margin:4px 0 10px">Report builder</h1>
    <div class="card"><div class="grid g3">
      <label class="small muted">Prepared by<br><input class="in" id="rPrep" value="${esc(cfg.prepared)}" style="width:100%"></label>
      <label class="small muted">Prepared for (optional)<br><input class="in" id="rFor" value="${esc(cfg.for || '')}" style="width:100%"></label>
      ${hasPast([m]) ? basisSelect('rBasis', cfg.basis) : ''}
      <div class="row" style="align-items:flex-end"><label class="small muted">Period<br><select class="in" id="rPer">${PERIODS.map(([l]) => `<option ${l === cfg.per ? 'selected' : ''}>${l}</option>`).join('')}</select></label><label class="small muted">Accent ${swatch('rAccent', cfg.accent, 'Accent color')}</label><button class="btn pri" id="rPrint">Print / Save PDF</button></div></div>
    <h3 style="margin-top:12px">Pages &amp; order</h3><div id="rSecs"></div>
    <details style="margin-top:8px"><summary class="small">Disclosures text</summary><textarea class="in" id="rDisc" rows="6" style="font-family:var(--sans)">${esc(discText(cfg.disc))}</textarea></details></div></div>
    <div id="rDoc" class="report"><p class="muted">Building report…</p></div>`;
  const secs = () => { $('#rSecs').innerHTML = cfg.order.map((k, i) => `<div class="row" style="gap:6px;margin:3px 0"><label class="small" style="min-width:210px"><input type="checkbox" data-k="${k}" ${cfg.on[k] ? 'checked' : ''}> ${esc(REPORT_SECTIONS.find(s => s[0] === k)[1])}</label><button class="btn sm" data-up="${i}" ${i ? '' : 'disabled'}>↑</button><button class="btn sm" data-dn="${i}" ${i < cfg.order.length - 1 ? '' : 'disabled'}>↓</button></div>`).join('');
    $$('#rSecs input').forEach(c => c.onchange = () => { cfg.on[c.dataset.k] = c.checked; save(); build(); });
    $$('#rSecs [data-up]').forEach(b => b.onclick = () => { const i = +b.dataset.up; [cfg.order[i - 1], cfg.order[i]] = [cfg.order[i], cfg.order[i - 1]]; save(); secs(); build(); });
    $$('#rSecs [data-dn]').forEach(b => b.onclick = () => { const i = +b.dataset.dn; [cfg.order[i + 1], cfg.order[i]] = [cfg.order[i], cfg.order[i + 1]]; save(); secs(); build(); }); };
  $('#rPrep').oninput = e => { cfg.prepared = e.target.value; save(); $$('.rPrepOut').forEach(x => x.textContent = cfg.prepared); };
  $('#rFor').oninput = e => { cfg.for = e.target.value; save(); $$('.rForOut').forEach(x => x.textContent = cfg.for ? 'Prepared for ' + cfg.for : ''); };
  $('#rDisc').oninput = e => { cfg.disc = e.target.value; save(); const d = $('#rDiscOut'); if (d) d.textContent = basisDisc(discText(cfg.disc), cfg.basis === 'dated' && hasPast([m])); };
  if ($('#rBasis')) $('#rBasis').onchange = e => { cfg.basis = e.target.value; save(); build(); };
  $('#rPer').onchange = e => { cfg.per = e.target.value; save(); build(); };
  $('.noprint input[type=color]').oninput = e => { cfg.accent = e.target.value; e.target.parentElement.style.background = cfg.accent; save(); build(); };
  $('#rPrint').onclick = reportPrint;
  const need = allTickersDeep(m).filter(pending);
  if (need.length) return loadPanel($('#rDoc'), need, () => vReport(id));
  let charts = [];
  const build = async () => {
    const doc = $('#rDoc'); doc.innerHTML = '<p class="muted">Building report…</p>';
    const r = await runModel(m, perVal(cfg.per), undefined, { basis: cfg.basis });
    if (r.error) { doc.innerHTML = `<p class="muted">${esc(r.error)}</p>`; return; }
    const ch = datedChanges(m, r.bt.dates[0]), past = cfg.basis === 'dated' && !!ch, o = ch ? await runModel(m, perVal(cfg.per), undefined, { basis: cfg.basis === 'today' ? 'dated' : 'today' }) : null;
    const sameWin = o && !o.error && o.bt.dates[0] === r.bt.dates[0] && o.bt.dates[o.bt.dates.length - 1] === r.bt.dates[r.bt.dates.length - 1];
    const bnote = basisBox(cfg.basis, [{ name: m.name, ch, R: r.sp.R, alt: sameWin ? o.sp.R : null }], cfg.accent);
    const E = await exposures(m.holdings), EB = await exposures(r.bench.map(b => ({ t: b.t, w: b.w })));
    const k = riskStats(r.bt, r.bb, r.rf), init = +m.initial || 10000, A = cfg.accent;
    const srcNote = cfg.on.disc ? await dataSourcesNote([...allTickersDeep(m), ...r.bench.map(b => b.t)]) : '';
    const bM = r.bench.length === 1 && String(r.bench[0].t).startsWith('@') ? modelByRef(r.bench[0].t) : null;
    const aboutH = cfg.on.disc ? await reportAboutHTML([...allTickersDeep(m), ...r.bench.map(b => b.t)], { past,
      bench: bM ? `${bM.name} = ${(bM.holdings || []).filter(h => +h.w > 0).map(h => `${h.t} ${+(+h.w).toFixed(2)}%`).join(', ')} (a model; no advisory fee${+bM.fee ? `: the ${(+bM.fee).toFixed(2)}% fee set on that model is not charged when it is used as a benchmark` : ''}).` : `${r.bench.map(b => b.t + (r.bench.length > 1 ? ' ' + b.w + '%' : '')).join(', ')} (no advisory fee).`,
      standins: standinText([{ name: m.name, bt: r.bt }], r.al, allTickersDeep(m)),
      fee: +m.fee ? `${(+m.fee).toFixed(2)}% a year, ${({ D: 'accrued daily', M: 'billed monthly in arrears', Q: 'billed quarterly in arrears', QA: 'billed quarterly in advance', A: 'billed annually in arrears' })[m.feeFreq || FEE_DEFAULT]}; returns are shown after this fee.${feeWindowNote(r.bt, m.fee)}` : 'No advisory fee is deducted; returns are after fund expenses only.' }) : '';
    const sec = (title, body) => `<section class="rsec"><h2 style="color:#00205B;border-bottom:2px solid ${A};padding-bottom:4px">${esc(title)}</h2>${body}</section>`;
    const yrs = Object.keys(r.cal).sort().reverse().slice(0, 10);
    // a first or last year the period only partly covers is labelled with its dates (audit Dec 20, 2026: a 5Y report
    // showed Dec 17-31, 2021 as "2021 +3.1%")
    const cd = r.bt.dates, cd0 = cd[0], cd1 = cd[cd.length - 1], mdy = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    const calPart = y => y === String(new Date().getFullYear()) ? (cd0.slice(0, 4) === y && cd0.slice(5) > '01-07' ? ` (${mdy(cd0)} on)` : ' YTD')
      : cd0.slice(0, 4) === y && cd0.slice(5) > '01-07' ? ` (${mdy(cd0)}–Dec 31)` : cd1.slice(0, 4) === y && cd1.slice(5) < '12-24' ? ` (to ${mdy(cd1)})` : '';
    const calNote = yrs.some(y => calPart(y) && !/YTD/.test(calPart(y))) ? '<p class="tiny muted">A year in brackets is only partly inside the report period.</p>' : '';
    const st = cfg.on.stress ? await stressTable([{ targets: tgOf(m.holdings), rebalance: m.rebalance, fee: m.fee, feeFreq: m.feeFreq }, { targets: Object.fromEntries(r.bench.map(b => [b.t, b.w])), rebalance: 'M' }], r.al) : [];
    const lt = cfg.on.top ? await (async () => { const box = document.createElement('div'); await holdingsMatrix(m, box); return (box._rows || []).slice(0, 15); })() : [];
    const S = {
      stats: () => sec('Key statistics', `<div class="kv">${[['Period', `${r.bt.dates[0]} – ${r.bt.dates[r.bt.dates.length - 1]}`], ['Total return', fmt.pct(r.sp.R)], ['Annualized return', fmt.pct(r.sp.ann)], ['Benchmark annualized', fmt.pct(r.sb.ann)], ['Volatility', fmt.pct(r.sp.vol, 2, false)], ['Sharpe ratio', fmt.x(r.sp.sharpe)], ['Max drawdown', fmt.pct(r.sp.mdd)], ['Beta', fmt.x(k.beta)], ['Weighted expense ratio', isNum(wavg(E, 'er', 'erCov')) ? wavg(E, 'er', 'erCov').toFixed(3) + '%' : '—'], ['Advisory fee', m.fee ? (+m.fee).toFixed(2) + '%' : 'not deducted'], ['Rebalancing', ({ M: 'Monthly', Q: 'Quarterly', A: 'Annually', N: 'None' })[m.rebalance || 'Q']], ['Benchmark', esc(m.benchmark)]].map(([a, b]) => `<div>${a}<b>${b}</b></div>`).join('')}</div>`),
      growth: () => { const end = v => '$' + Math.round(v[v.length - 1] * init).toLocaleString('en-US'); return sec(`Growth of $${fmt.big(init)}`, `<div class="row" style="gap:14px;margin-bottom:4px"><span class="small"><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:#00205B;margin-right:5px"></span>${esc(m.name)} <b>${end(r.bt.val)}</b> <span class="muted">(${fmt.pct(r.sp.R)})</span></span><span class="small"><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${A};margin-right:5px"></span>Benchmark <b>${end(r.bb.val)}</b> <span class="muted">(${fmt.pct(r.sb.R)})</span></span><span class="small muted">${esc(r.bt.dates[0])} – ${esc(r.bt.dates[r.bt.dates.length - 1])}</span></div><div id="rG" class="rchart" style="height:340px"></div>`); },
      alloc: () => sec('Allocation', `<table class="t"><tr><th class="l">Holding</th><th class="l">Name</th><th>Weight</th></tr>${m.holdings.slice().sort((a, b) => b.w - a.w).map(h => `<tr><td class="txt l"><b>${esc(h.t.replace(/^@/, '◧ '))}</b></td><td class="txt l">${esc(nameOf(h.t).replace(/^Model: /, ''))}</td><td>${fmt.w(h.w, 2)}</td></tr>`).join('')}</table>`),
      calendar: () => sec('Calendar-year returns', `<table class="t"><tr><th class="l"></th>${yrs.map(y => `<th>${y}${calPart(y)}</th>`).join('')}</tr><tr><td class="txt l">Model</td>${yrs.map(y => `<td>${fmt.pct(r.cal[y], 1)}</td>`).join('')}</tr><tr><td class="txt l">Benchmark</td>${yrs.map(y => `<td>${fmt.pct(r.calB[y], 1)}</td>`).join('')}</tr></table>${calNote}`),
      asset: () => sec('Asset allocation vs benchmark', vsBars(E.asset, EB.asset, { label: 'Asset class' })),
      sector: () => { const eA = E.asset.Stocks || 1, eB = EB.asset.Stocks || 1; const sc = (o, s) => Object.fromEntries(Object.entries(o).map(([a, b]) => [a, b / s])); return sec('Equity sector exposure vs benchmark', vsBars(sc(E.sector, eA), sc(EB.sector, eB), { label: 'Sector' })); },
      top: () => sec('Top underlying holdings (look-through)', `<table class="t"><tr><th class="l">#</th><th class="l">Holding</th><th>Weight</th></tr>${lt.map((x, i) => `<tr><td class="txt l">${i + 1}</td><td class="txt l"><b>${esc(x.tk || '')}</b> ${esc(x.nm || '')}</td><td>${fmt.w(x.tot * 100)}</td></tr>`).join('')}</table>`),
      risk: () => sec('Risk statistics', `<table class="t"><tr><th class="l"></th><th>Model</th><th>Benchmark</th></tr>${[['Volatility', k.vol, k.volB, 0, 1], ['Downside deviation', k.dn, null, 0, 1], ['Sortino ratio', k.sortino, null, 1], ['Alpha (ann.)', k.alpha, null], ['Beta', k.beta, 1, 1], ['Max drawdown', r.sp.mdd, r.sb.mdd], ['Worst month', k.worst, k.worstB], ['Best month', k.best, k.bestB]].map(([l, a, b, x, u]) => `<tr><td class="txt l">${l}</td><td>${x ? fmt.x(a) : u ? fmt.pct(a, 2, false) : fmt.pct(a)}</td><td>${b === null ? '' : x ? fmt.x(b) : u ? fmt.pct(b, 2, false) : fmt.pct(b)}</td></tr>`).join('')}</table>${k.freq && k.freq !== 'daily' ? `<p class="tiny muted">Risk figures use ${k.freq} returns: a holding is a custom asset valued ${k.freq === 'monthly' ? 'monthly' : k.freq === 'quarterly' ? 'quarterly' : 'yearly'}, and daily figures would hide most of its swings.</p>` : ''}`),
      stress: () => {
        // stand-ins per scenario, as in the comparison report (audit Dec 20, 2026: a 100/0 model's 2011 scenario was ~51% stand-ins
        // with no flag, and the disclosure listed only stand-ins inside the report period)
        const SP = (r.al && r.al.spliced) || [], hs = m.holdings.filter(h => +h.w > 0), tw = hs.reduce((a, h) => a + +h.w, 0) || 1, W = Object.fromEntries(hs.map(h => [h.t, +h.w / tw]));
        const rows = st.filter(s => s.res[0]), used = sc => SP.filter(x => x.until > sc.a && W[x.t]), allU = [...new Map(rows.flatMap(used).map(x => [x.t, x])).values()];
        return sec('Historical stress tests', `<table class="t"><tr><th class="l">Scenario</th><th class="l">Dates</th><th>Model</th><th>Benchmark</th><th>Weight on stand-ins</th></tr>${rows.map(s => { const sw = used(s).reduce((a, x) => a + W[x.t], 0); return `<tr><td class="txt l">${esc(s.name)}</td><td class="txt l small">${s.a} – ${s.b}</td><td>${fmt.pct(s.res[0].R, 1)}${sw > 0.25 ? '†' : ''}</td><td>${fmt.pct(s.res[1].R, 1)}</td><td class="small">${sw > 0 ? fmt.w(sw * 100, 0) : '0%'}</td></tr>`; }).join('')}</table>
          <p class="tiny muted">Back-tested at the model's current target weights; the model did not exist then and these are not actual results. ${allU.length ? `Holdings that did not exist yet use a stand-in fund's returns until their first trading day: ${allU.map(x => `${esc(x.t)} → ${esc(x.proxy)} (until ${esc(x.until)})`).join(', ')}. † = more than 25% of the model on stand-ins, so the result says more about the stand-ins than the actual funds.` : 'No stand-ins were needed: every holding traded through every scenario shown.'}</p>`);
      },
      disc: () => sec('Important disclosures', `<p id="rDiscOut" class="small" style="white-space:pre-wrap;line-height:1.5">${esc(basisDisc(discText(cfg.disc), past))}</p>${aboutH}<p class="small" style="line-height:1.5">${esc(srcNote)}</p>`),
    };
    doc.innerHTML = `<div class="rhead" style="background:#00205B;color:#fff;padding:18px 22px;border-bottom:4px solid ${A}"><div style="font-family:var(--serif);font-size:26px">Research Terminal</div></div>
      <div class="rbanner">${REPORT_BANNER}</div><div style="padding:16px 22px"><div class="row between"><div><div class="small muted">Model portfolio report</div><h1 style="margin:2px 0">${esc(m.name)}</h1><div class="small rForOut">${cfg.for ? 'Prepared for ' + esc(cfg.for) : ''}</div></div><div class="small" style="text-align:right">Prepared by <b class="rPrepOut">${esc(cfg.prepared)}</b><br>${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</div></div>
      ${bnote}${cfg.order.filter(x => cfg.on[x]).map(x => S[x]()).join('')}</div>`;
    const rdoc = document.querySelector('.report'); if (rdoc) rdoc._charts = [];
    if (cfg.on.growth && $('#rG')) (rdoc._charts[0] = new Chart($('#rG'))).set({ fixed: true, log: true, bg: '#FFFFFF', x: r.bt.dates, series: [{ name: m.name, y: r.bt.val.map(v => v * init), type: 'line', color: '#00205B' }, { name: 'Benchmark', y: r.bb.val.map(v => v * init), type: 'line', color: A }], yfmt: usdK });
  };
  secs(); build();
}

/* ---------- Overnight & 24/7: futures, pre/after-hours movers, Hyperliquid ---------- */
const HL = 'https://api.hyperliquid.xyz/info';
const hlPost = body => fetch(HL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
const IMPLIED = [['ES=F', 'SPY'], ['NQ=F', 'QQQ'], ['YM=F', 'DIA'], ['RTY=F', 'IWM']];
// Hyperliquid 24/7 symbol -> reference (US ticker or CME future) for "vs last close"
const HL_REF = { GOLD: 'GC=F', SILVER: 'SI=F', CL: 'CL=F', OIL: 'CL=F', NATGAS: 'NG=F', GAS: 'NG=F', COPPER: 'HG=F', EUR: '6E=F', XYZ100: 'NQ=F', USA100: 'NQ=F', USA500: 'ES=F', BTC: 'BTC=F' };
const put = (sel, h) => { const el = $(sel); if (el) el.innerHTML = h; return !!el; };
const ago = ts => { if (!ts) return ''; const m = Math.round((Date.now() / 1000 - ts) / 60); return m < 1 ? 'now' : m < 60 ? m + 'm ago' : m < 1440 ? Math.round(m / 60) + 'h ago' : Math.round(m / 1440) + 'd ago'; };
async function vOvernight() {
  main().innerHTML = `<div class="row between"><h1>Overnight &amp; 24/7</h1><div class="row"><a class="btn sm" href="#/markets">← Markets</a><span class="tiny muted" id="ovAt"></span></div></div>
  <div class="card"><div class="row between"><h2>Futures</h2><span class="tiny muted" id="ovFutSrc">${feed('FMP continuous contracts', 'Yahoo Finance')} · change vs prior settle</span></div><div id="ovStall"></div><div id="ovImp" class="row" style="margin-bottom:10px"></div><div class="tiles" id="ovFut"><p class="muted small">Loading…</p></div></div>
  <div class="card"><div class="row between"><h2>International markets</h2><span class="tiny muted" id="ovIntSrc"></span></div><div id="ovInt"><p class="muted small">Loading…</p></div>
    <p class="tiny muted">Index level and day move from ${feed('FMP', 'Yahoo Finance')}. The Nikkei has a CME future that trades nearly around the clock (change vs prior settle). For the other markets no local index future trades during U.S. hours on our feeds, so the U.S.-listed country ETF is shown instead — its pre-market or after-hours move vs the close when the U.S. market is shut, or its day move during the session. The ETF tracks the market in dollars, so currency moves are included.</p></div>
  <div class="card"><div class="row between"><h2>Pre-market, after-hours &amp; overnight movers</h2><div class="seg" id="ovScope">${[['mine', 'My lists & models'], ['all', 'Everything tracked']].map(([k, l]) => `<button data-k="${k}" class="${LS.get('dmwp:ovscope', 'mine') === k ? 'on' : ''}">${l}</button>`).join('')}</div></div><div id="ovMov"></div></div>
  <div class="card"><div class="row between"><h2>24/7 stocks &amp; commodities — Hyperliquid</h2><span class="tiny muted">HIP-3 perpetuals · <span class="ovSrc">live</span></span></div><div id="ovHip"><p class="muted small">Loading…</p></div>
    <p class="tiny muted">Crypto-exchange perpetual contracts that track stocks, indexes and commodities around the clock — a read on weekend/overnight sentiment, not an official price. "vs last close" compares to the U.S. close or CME future.</p></div>
  <div class="card"><div class="row between"><h2>Crypto — Hyperliquid</h2><span class="tiny muted"><span class="ovSrc">live</span> · funding annualized</span></div><div id="ovCry"><p class="muted small">Loading…</p></div></div>`;
  { const tick = setInterval(() => { if (!$('#ovFut')) return clearInterval(tick); if (!document.hidden && FMPX.on()) futures(); }, 20000); }
  $$('#ovScope button').forEach(b => b.onclick = () => { LS.set('dmwp:ovscope', b.dataset.k); $$('#ovScope button').forEach(x => x.classList.toggle('on', x === b)); movers(); });
  let FUTL = null;   // latest futures board, with live FMP quotes overlaid
  const futures = async () => {
    let o = null; await futYieldPrep();
    if (D.mode === 'demo') o = { at: new Date().toISOString(), fut: ['ES=F', 'NQ=F', 'YM=F', 'RTY=F', 'ZN=F', 'CL=F', 'GC=F', 'BTC=F'].map((t, i) => ({ t, name: t, grp: '', p: 100 + i, pc: 99.5 + i, ts: Date.now() / 1000 - 600, spark: Array.from({ length: 40 }, (_, k) => 100 + i + Math.sin(k / 5 + i)) })) };
    else { try { o = await getJSON('data/overnight.json'); } catch (e) { } }
    if (!o) { put('#ovFut', '<p class="muted small">The futures board fills in on the first run after futures open (Sunday 5pm Central).</p>'); return; }
    if (!$('#ovFut')) return;
    // live: overlay real-time FMP quotes on the robot's board (sparklines and implied opens keep the robot's bars)
    let by = null;
    if (FMPX.on()) {
      const syms = o.fut.filter(f => f.fmp).map(f => f.fmp);
      const rows = syms.length ? await FMPX.get('batch-quote', { symbols: syms.join(',') }, 15e3) : null;
      by = Object.fromEntries((rows || []).filter(r => r && r.symbol && isNum(r.price)).map(r => [r.symbol, r]));
    }
    const B = futBoard(o, by), when = ts => fmtTZ(ts * 1000, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) + ' ' + tzAbbr();
    o = { ...o, fut: B.fut }; FUTL = o.fut;
    const old = o.fut.filter(f => f.stale && !f.stalled).length;
    put('#ovFutSrc', (B.live ? `FMP real-time · ${B.live} of ${o.fut.length} live` : feed('FMP continuous contracts, saved by the robot', 'Yahoo Finance, saved by the robot')) + (B.bak ? ` · ${B.bak} from Yahoo, delayed` : '') + ' · change vs prior settle');
    put('#ovAt', 'Robot file ' + when(Date.parse(o.at) / 1000));
    put('#ovStall', B.stalled ? `<div class="notice warn"><b>FMP futures feed stalled${B.since ? ' since ' + when(B.since) : ''}</b> (${B.stalled} of ${o.fut.length} contracts). ${B.bak ? 'Tiles marked Yahoo use its delayed quote, saved by the robot. ' : ''}Gray tiles have no current price.${B.bak < B.stalled || o.fut.some(f => f.bak && f.stale) ? ' ↻ Fresh data asks the robot for newer Yahoo quotes.' : ''}</div>`
      : old ? `<p class="tiny muted">Gray tiles: saved prices more than 45 minutes old. ↻ Fresh data asks the robot for new ones.</p>` : '');
    const F = Object.fromEntries(o.fut.map(f => [f.t, f]));
    put('#ovFut', o.fut.map(f => { const ch = f.pc ? f.p / f.pc - 1 : null; const dec = f.p < 10 ? 4 : 2; return `<div class="tile${f.stale ? ' stale' : ''}" onclick="nav('#/chart/${encodeURIComponent(f.t)}')"><div class="row between"><b>${esc(f.t.replace('=F', ''))}</b><span class="tiny muted">${esc(f.grp)}</span></div><div class="tiny muted">${esc(f.name)}</div><div class="p">${fmt.p(f.p, dec)}</div>${rateFutKey(f.t) ? `<div>${futYieldHTML(futYield(f.t, f.p, f.pc, f.ts), true)}</div>` : ''}<div class="small"><span class="${cls(ch)}">${f.pc ? (f.p - f.pc > 0 ? '+' : '') + fmt.p(f.p - f.pc, dec) + ' (' + fmt.pct(ch) + ')' : '—'}</span></div><div>${f.bak ? '' : sparkSVG(f.spark, 130, 26, ch)}</div><div class="tiny muted">${f.ts ? ago(f.ts) : 'no time given'}${f.bak ? ' · Yahoo, delayed' : ''}${f.stale ? ' · not current' : ''}</div></div>`; }).join(''));
    // implied opens need a current future; when FMP's has stalled, the ETF's own extended-hours trade is the better read
    const imp = [], chip = (lab, p, ch) => `<span class="chip on" style="cursor:default">${lab} <b class="num ${cls(ch)}" style="margin-left:4px">${fmt.p(p)}</b> <span class="${cls(ch)}">${fmt.pct(ch)}</span></span>`;
    let nFut = 0, nEtf = 0, nYh = 0, gone = 0;
    for (const [fu, et] of IMPLIED) {
      const f = F[fu]; if (!f) continue;
      if (f.stalled || f.stale) {
        const q = await Q.get(et).catch(() => null), x = q && q.ext;
        if (x && isNum(x.p) && isNum(q.p) && Date.now() / 1000 - x.ts < FUT_STALE) { nEtf++; imp.push(chip(`${et} ${extLabel(x.kind).toLowerCase()}`, x.p, x.p / q.p - 1)); continue; }
        if (f.stale) { gone++; continue; }
      }
      if (!f.pStock) continue;
      const s = await prices(et); if (!s) continue; const ch = f.p / f.pStock - 1, last = s.c[s.c.length - 1]; nFut++; if (f.bak) nYh++; imp.push(chip(`${et} implied open`, last * (1 + ch), ch));
    }
    const notes = [];
    if (nFut) notes.push(`≈ last close × futures move since the stock close${o.stockClose ? ' (' + fmtTZ(o.stockClose * 1000, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) + ')' : ''}${nYh ? ', from Yahoo\'s delayed futures' : ''}`);
    if (nEtf) notes.push('Futures stalled, so this is the ETF\'s latest actual trade vs its close');
    if (gone && !imp.length) notes.push('No implied opens: futures prices are not current');
    put('#ovImp', imp.join('') + (notes.length ? `<span class="tiny muted">${notes.join(' · ')}</span>` : ''));
  };
  // index -> overnight read: CME Nikkei future where one trades in U.S. hours; otherwise the U.S.-listed country ETF
  // (its regular-session move, or its pre-market / after-hours move outside the session)
  const INT_FUT = { '^N225': 'NKD=F', '^GSPTSE': 'EWC', '^BVSP': 'EWZ', '^MXX': 'EWW', '^FTSE': 'EWU', '^GDAXI': 'EWG', '^FCHI': 'EWQ', '^STOXX50E': 'FEZ', '^IBEX': 'EWP', '^SSMI': 'EWL',
    '^HSI': 'EWH', '000001.SS': 'ASHR', '^KS11': 'EWY', '^TWII': 'EWT', '^BSESN': 'INDA', '^NSEI': 'INDA', '^AXJO': 'EWA', '^STI': 'EWS' };
  const intl = async () => {
    const P = D.mode === 'demo' ? null : await dataFile('data/market/pulse.json');
    let idx = ((P && P.indexes) || []).filter(x => x.region && !US_IDX.has(x.symbol));
    if (!idx.length) { put('#ovInt', '<p class="muted small">International indexes appear after the data robot\'s next market-pulse run.</p>'); return; }
    let live = false;
    if (FMPX.on()) {
      const rows = await FMPX.get('batch-quote', { symbols: idx.map(x => x.symbol).join(',') }, 30e3);
      const by = Object.fromEntries((rows || []).filter(r => r && r.symbol && isNum(r.price)).map(r => [r.symbol, r]));
      if (Object.keys(by).length) { live = true; idx = idx.map(x => by[x.symbol] ? { ...x, ...Object.fromEntries(Object.entries(by[x.symbol]).filter(([k, v]) => v != null && k !== 'name')) } : x); }
    }
    let fut = FUTL; if (!fut) { try { fut = (await getJSON('data/overnight.json')).fut; } catch (e) { fut = []; } }
    const F = Object.fromEntries((fut || []).map(f => [f.t, f]));
    const etfs = [...new Set(Object.values(INT_FUT).filter(t => !t.endsWith('=F')))];
    const EQ = Object.fromEntries(await Promise.all(etfs.map(t => Q.get(t).then(q => [t, q]).catch(() => [t, null]))));
    const pc1 = x => isNum(x.changePercentage) ? x.changePercentage / 100 : (isNum(x.change) && x.price - x.change ? x.change / (x.price - x.change) : null);
    const nowS = Date.now() / 1000;
    const state = x => { const ts = x.timestamp; if (!ts) return ''; const m = (nowS - ts) / 60; return m < 20 ? '<span class="badge b-ADD">Open</span>' : `<span class="tiny muted">${ago(ts)}</span>`; };
    const futCell = (sym, sm) => {
      const t = INT_FUT[sym]; if (!t) return '<span class="muted">—</span>';
      const lk = `<a class="tk" href="#/chart/${encodeURIComponent(t)}">${esc(t.replace('=F', ''))}</a>`;
      if (t.endsWith('=F')) { const f = F[t]; if (!f || !isNum(f.p)) return `${lk} <span class="tiny muted">pending</span>`; const ch = f.pc ? f.p / f.pc - 1 : null; return `${lk} <b class="${cls(ch)}">${fmt.pct(ch)}</b> <span class="tiny muted">future${sm ? ' · ' + ago(f.ts) : ''}</span>${sm ? '' : `<div class="tiny muted">${ago(f.ts)}</div>`}`; }
      const q = EQ[t]; if (!q) return `${lk} <span class="muted">—</span>`;
      if (q.ext && isNum(q.ext.pct)) return `${lk} <b class="${cls(q.ext.pct)}">${fmt.pct(q.ext.pct)}</b> <span class="tiny muted">ETF ${q.ext.kind === 'pre' ? 'pre-mkt' : q.ext.kind === 'night' ? 'overnight' : 'after-hrs'}</span>`;
      return `${lk} <b class="${cls(q.pct)}">${fmt.pct(q.pct)}</b> <span class="tiny muted">ETF ${marketOpen() ? 'today' : 'last session'}</span>`;
    };
    const regs = [['Americas', 'Americas ex-U.S.'], ['Europe', 'Europe'], ['Asia-Pacific', 'Asia-Pacific']];
    put('#ovIntSrc', live ? 'FMP real-time' : feed('FMP', 'Yahoo Finance') + ', robot snapshot ' + (P && P.at ? ago(Date.parse(P.at) / 1000) : ''));
    put('#ovInt', `<div class="tbl-wrap"><table class="t"><tr><th class="l">Index</th><th>Last</th><th>Day</th><th class="l hide-sm">Futures / U.S. ETF</th><th class="hide-sm">Status</th></tr>${regs.map(([r, lab]) => { const rows = idx.filter(x => x.region === r); return rows.length ? `<tr><td class="txt l" colspan="5"><b class="small">${lab}</b></td></tr>` + rows.map(x => { const v = pc1(x); return `<tr><td class="txt l"><b>${esc(x.symbol)}</b> <span class="nm">${esc(String(x.name || '').slice(0, 28))}</span><div class="only-sm small">${futCell(x.symbol, 1)}</div></td><td>${fmt.p(x.price, 2)}</td><td class="${cls(v)}"><b>${fmt.pct(v)}</b></td><td class="txt l hide-sm">${futCell(x.symbol)}</td><td class="hide-sm">${state(x)}</td></tr>`; }).join('') : ''; }).join('')}</table></div>`);
  };
  const movers = async () => {
    const box = $('#ovMov'); if (!box) return;
    const scope = LS.get('dmwp:ovscope', 'mine');
    const mine = new Set([...WS.watchlists.flatMap(w => w.tickers), ...WS.models.flatMap(m => tickersOf(m))].filter(t => t && !t.startsWith('@') && t !== 'CASH').map(t => t.toUpperCase()));
    let rows = [], src = 'robot';
    if (D.mode === 'live' && FMPX.on() && extKind()) {
      // live: FMP batch-aftermarket-trade for every stock/ETF in scope (batched 100 per call inside Q.get)
      const want = [...(scope === 'all' ? new Set([...D.universe, ...mine]) : mine)].filter(t => ['EQUITY', 'ETF'].includes(typeOf(t)) && !/=F$|^\^/.test(t));
      const got = await Promise.all(want.map(t => Q.get(t).then(q => [t, q]).catch(() => [t, null])));
      rows = got.filter(([, q]) => q && q.ext && isNum(q.ext.p) && isNum(q.p)).map(([t, q]) => ({ t, kind: q.ext.kind, base: q.p, p: q.ext.p, ch: q.ext.p / q.p - 1, ts: q.ext.ts }));
      src = 'live';
    }
    if (!rows.length) {
      const b = D.mode === 'demo' ? null : await Q.board(); const q = (b && b.q) || {};
      rows = Object.entries(q).filter(([t, x]) => x.ext && x.ext.p && x.ext.base && extFresh(x.ext) && (scope === 'all' || mine.has(t))).map(([t, x]) => ({ t, kind: extKindAt(x.ext.ts) || extKind() || x.ext.kind, base: x.ext.base, p: x.ext.p, ch: x.ext.p / x.ext.base - 1, ts: x.ext.ts }));
      if (rows.length) src = 'robot';
    }
    rows = rows.sort((a, c) => Math.abs(c.ch) - Math.abs(a.ch)).slice(0, 40);
    const note = src === 'live' ? `FMP real-time extended-hours trades (pre-market ${etClock(240, false)}–${etClock(570)}, after-hours from the close; the last after-hours trade stays up overnight). Change is vs the official close. Thin trading — prices can jump on small volume.` : `${feed('FMP extended-hours trades saved by the data robot every 15 min', 'Yahoo Finance extended-hours prices saved by the data robot hourly')} from ${etClock(240, false)} to ${etClock(1200)} on weekdays. Add your FMP key in Settings for live updates. Thin trading — prices can jump on small volume.`;
    if (!box.isConnected) return;
    box.innerHTML = rows.length ? `<div class="tbl-wrap"><table class="t"><tr><th class="l">Ticker</th><th class="l">Session</th><th>Close</th><th>Extended</th><th>Change</th><th class="hide-sm">As of</th></tr>${rows.map(x => `<tr><td>${tkLink(x.t)}<span class="nm">${esc(nameOf(x.t))}</span></td><td class="txt l"><span class="badge ${x.kind === 'pre' ? 'b-ADD' : 'b-DRIFT'}">${extLabel(x.kind)}</span></td><td>${fmt.p(x.base)}</td><td><b>${fmt.p(x.p)}</b></td><td class="${cls(x.ch)}">${fmt.pct(x.ch)}</td><td class="hide-sm muted">${fmtTZ(x.ts * 1000, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</td></tr>`).join('')}</table></div><p class="tiny muted">${note}</p>` : `<p class="muted small">${!extKind() ? 'Regular session is open — pre-market and after-hours moves show here from the close until the next open.' : FMPX.on() ? 'None of the stocks or ETFs in this list have traded since the close yet.' : 'No pre-market or after-hours trades saved yet for this list. Add your FMP key in Settings for live extended-hours prices.'}</p>`;
  };
  const hyper = async () => {
    let main0, rest, dexs, src = 'live';
    try {
      const T = p => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timed out')), 8000))]);
      dexs = (await T(hlPost({ type: 'perpDexs' }))).filter(Boolean).map(d => d.name);
      main0 = await T(hlPost({ type: 'metaAndAssetCtxs' }));
      rest = (await Promise.allSettled(dexs.map(d => T(hlPost({ type: 'metaAndAssetCtxs', dex: d }))))).map(r => r.status === 'fulfilled' ? r.value : null);
    } catch (e) {
      // network blocks the API (common on work/firm networks) — use the robot's 15-minute snapshot
      try { const s = await getJSON('data/hyperliquid.json?' + Math.floor(Date.now() / 60000)); main0 = s.main; dexs = Object.keys(s.dexs); rest = dexs.map(d => s.dexs[d]); src = 'snapshot ' + ago(Date.parse(s.at) / 1000); }
      catch (e2) { put('#ovHip', `<p class="muted small">Couldn't reach Hyperliquid from this network (${esc(e.message)}), and no snapshot yet — the data robot saves one every 15 minutes.</p>`); put('#ovCry', ''); return; }
    }
    try {
      const rowsOf = (r, dex) => !r || !r[0] || !r[1] ? [] : r[0].universe.map((u, i) => ({ dex, name: u.name, sym: u.name.includes(':') ? u.name.split(':')[1] : u.name, ...r[1][i] })).filter(x => x.markPx && +x.dayNtlVlm > 0);
      const cry = rowsOf(main0, '').sort((a, b) => b.dayNtlVlm - a.dayNtlVlm).slice(0, 20);
      const hip = rest.flatMap((r, k) => rowsOf(r, dexs[k])).sort((a, b) => b.dayNtlVlm - a.dayNtlVlm);
      // keep the most-traded venue per symbol
      const seen = new Set(), hip1 = hip.filter(x => !seen.has(x.sym) && seen.add(x.sym)).slice(0, 40);
      const refPx = async sym => { const ref = HL_REF[sym] || sym; if (ref.endsWith('=F')) { try { const o = await getJSON('data/overnight.json'); const f = o.fut.find(x => x.t === ref); return f ? { p: f.pc, ref } : null; } catch (e) { return null; } } if (!OD.have(ref) || !D.universe.has(ref)) return null; const s = await prices(ref); return s ? { p: s.c[s.c.length - 1], ref } : null; };
      const refs = await Promise.all(hip1.map(x => refPx(x.sym)));
      const money = v => '$' + fmt.big(+v);
      put('#ovHip', `<div class="tbl-wrap"><table class="t"><tr><th class="l">Market</th><th>Price</th><th>24h</th><th>vs last close</th><th class="hide-sm">Funding (ann.)</th><th class="hide-sm">Open interest</th><th>24h volume</th></tr>${hip1.map((x, i) => { const p = +x.markPx, pd = +x.prevDayPx, ch = pd ? p / pd - 1 : null, r = refs[i], vs = r && r.p ? p / r.p - 1 : null, f = +x.funding * 24 * 365; return `<tr><td class="txt l"><b>${esc(x.sym)}</b> <span class="tiny muted">${esc(x.dex)}</span></td><td>${fmt.p(p, p < 10 ? 4 : 2)}</td><td class="${cls(ch)}">${fmt.pct(ch)}</td><td class="${cls(vs)}">${vs === null ? '<span class="muted">—</span>' : fmt.pct(vs) + ` <span class="tiny muted">${esc(r.ref)}</span>`}</td><td class="hide-sm ${cls(f)}">${fmt.pct(f, 1)}</td><td class="hide-sm">${money(+x.openInterest * p)}</td><td>${money(x.dayNtlVlm)}</td></tr>`; }).join('')}</table></div>`);
      put('#ovCry', `<div class="tbl-wrap"><table class="t"><tr><th class="l">Coin</th><th>Price</th><th>24h</th><th class="hide-sm">Funding (ann.)</th><th>Open interest</th><th>24h volume</th></tr>${cry.map(x => { const p = +x.markPx, pd = +x.prevDayPx, ch = pd ? p / pd - 1 : null, f = +x.funding * 24 * 365; return `<tr><td class="txt l"><b>${esc(x.name)}</b></td><td>${fmt.p(p, p < 10 ? 4 : 2)}</td><td class="${cls(ch)}">${fmt.pct(ch)}</td><td class="hide-sm ${cls(f)}">${fmt.pct(f, 1)}</td><td>${money(+x.openInterest * p)}</td><td>${money(x.dayNtlVlm)}</td></tr>`; }).join('')}</table></div><p class="tiny muted">Funding = hourly rate × 24 × 365. Positive means longs pay shorts (bullish crowding); negative, the reverse.</p>`);
      $$('.ovSrc').forEach(el => el.textContent = src === 'live' ? 'live' : src);
    } catch (e) { put('#ovHip', `<p class="muted small">Hyperliquid data came back in an unexpected shape (${esc(e.message)}).</p>`); put('#ovCry', ''); }
  };
  const safe = f => f().catch(e => console.warn('overnight', e));
  await Promise.all([safe(futures).then(() => safe(intl)), safe(movers), safe(hyper)]);
  clearInterval(window._ovT); window._ovT = setInterval(() => { if (!location.hash.startsWith('#/overnight')) return clearInterval(window._ovT); safe(hyper); D.qboard = null; safe(movers); safe(futures).then(() => safe(intl)); }, 30000);
}

/* ---------- Funds ---------- */
/* Calendar-year returns since the first price on file, against a benchmark (SPY for stock funds, AGG for bond funds by default) */
function calYears(s, b) {
  const at = (S, d) => { if (!S) return null; let lo = 0, hi = S.d.length - 1, r = -1; while (lo <= hi) { const mid = (lo + hi) >> 1; if (S.d[mid] <= d) { r = mid; lo = mid + 1; } else hi = mid - 1; } return r; };
  const y0 = +s.d[0].slice(0, 4), y1 = +s.d[s.d.length - 1].slice(0, 4), out = [];
  for (let y = y0; y <= y1; y++) {
    const e = at(s, y + '-12-31'), st = at(s, (y - 1) + '-12-31'), partStart = st < 0, i0 = partStart ? 0 : st;
    if (e < 0 || e <= i0) continue;
    let pk = s.ac[i0], mdd = 0; for (let i = i0; i <= e; i++) { if (s.ac[i] > pk) pk = s.ac[i]; const dd = s.ac[i] / pk - 1; if (dd < mdd) mdd = dd; }
    const r = { y, from: s.d[i0], to: s.d[e], tr: s.ac[e] / s.ac[i0] - 1, pr: s.c[e] / s.c[i0] - 1, mdd, partial: partStart ? 'start' : (y === y1 && s.d[e] < y + '-12-31' ? 'ytd' : null) };
    if (b) { const be = at(b, s.d[e]), bs = at(b, s.d[i0]); if (be >= 0 && bs >= 0 && b.d[bs] === s.d[i0]) r.b = b.ac[be] / b.ac[bs] - 1; else if (be >= 0 && bs >= 0 && !partStart) r.b = b.ac[be] / b.ac[bs] - 1; }
    out.push(r);
  }
  return out;
}
async function fundCalYears(t, m) {
  const box = $('#fCY'); if (!box) return;
  const bm = (LS.get('dmwp:fcybm', {})[t]) || fundDefaultBench(t, m);
  $('#fCyB').value = bm;
  const go = () => { const v = $('#fCyB').value.trim().toUpperCase(); if (!v) return; LS.set('dmwp:fcybm', { ...LS.get('dmwp:fcybm', {}), [t]: v }); FS_CTX = null; fundCalYears(t, m); fundSecsRender(t, m); };
  $('#fCyGo').onclick = go; $('#fCyB').onkeydown = e => { if (e.key === 'Enter') go(); };
  const [s, b] = await Promise.all([prices(t), bm === t ? null : prices(bm).catch(() => null)]);
  if (!$('#fCY')) return;
  if (!s || s.d.length < 30) { box.innerHTML = '<p class="muted small">Not enough price history yet.</p>'; return; }
  const Y = calYears(s, b);
  const full = Y.filter(r => !r.partial), trs = full.map(r => r.tr);
  const best = full.reduce((a, r) => !a || r.tr > a.tr ? r : a, null), worst = full.reduce((a, r) => !a || r.tr < a.tr ? r : a, null);
  const avg = trs.length ? trs.reduce((a, v) => a + v, 0) / trs.length : null, med = trs.length ? [...trs].sort((a, c) => a - c)[trs.length >> 1] : null;
  const withB = full.filter(r => isNum(r.b)), beat = withB.filter(r => r.tr > r.b).length;
  const yrs = (Date.parse(s.d[s.d.length - 1]) - Date.parse(s.d[0])) / (365.25 * 864e5), cum = s.ac[s.ac.length - 1] / s.ac[0] - 1, ann = yrs > 1 ? Math.pow(1 + cum, 1 / yrs) - 1 : null;
  const mx = Math.max(0.01, ...Y.map(r => Math.abs(r.tr)), ...Y.filter(r => isNum(r.b)).map(r => Math.abs(r.b)));
  const bar = v => isNum(v) ? `<div style="position:relative;height:10px;width:110px;background:var(--panel2);border-radius:2px"><div style="position:absolute;top:0;bottom:0;${v >= 0 ? 'left:50%' : `right:50%`};width:${Math.abs(v) / mx * 50}%;background:${v >= 0 ? '#1F8A4C' : '#C0392B'}"></div><div style="position:absolute;left:50%;top:-2px;bottom:-2px;width:1px;background:var(--muted)"></div></div>` : '';
  const lab = r => r.partial === 'start' ? `${r.y} <span class="tiny muted">from ${esc(r.from.slice(5))}</span>` : r.partial === 'ytd' ? `${r.y} <span class="tiny muted">YTD</span>` : String(r.y);
  box.innerHTML = `<div class="kv"><div>Years on record<b>${full.length}${Y.some(r => r.partial === 'start') ? ' + partial' : ''}</b></div><div>Up years<b>${full.filter(r => r.tr > 0).length} of ${full.length} (${mxNum(full.length ? full.filter(r => r.tr > 0).length / full.length * 100 : null, 0)}%)</b></div>
      <div>Best year<b class="up">${best ? fmt.pct(best.tr, 1) + ' (' + best.y + ')' : '—'}</b></div><div>Worst year<b class="down">${worst ? fmt.pct(worst.tr, 1) + ' (' + worst.y + ')' : '—'}</b></div>
      <div>Average / median year<b>${fmt.pct(avg, 1)} / ${fmt.pct(med, 1)}</b></div><div>Beat ${esc(bm)}<b>${withB.length ? `${beat} of ${withB.length} years` : '—'}</b></div>
      <div>Since ${esc(s.d[0])}<b class="${cls(cum)}">${fmt.pct(cum, 0)} · ${fmt.pct(ann, 1)}/yr</b></div></div>
    ${tbl(['*Year', 'Total return', '', 'Price only', esc(bm), `vs ${esc(bm)}`, 'Worst dip in year'], Y.slice().reverse().map(r => tr([lab(r), `<b class="${cls(r.tr)}">${fmt.pct(r.tr, 2)}</b>`, { l: 1, h: bar(r.tr) }, `<span class="${cls(r.pr)}">${fmt.pct(r.pr, 2)}</span>`, isNum(r.b) ? `<span class="${cls(r.b)}">${fmt.pct(r.b, 2)}</span>` : '<span class="muted">—</span>', isNum(r.b) ? `<b class="${cls(r.tr - r.b)}">${(r.tr - r.b > 0 ? '+' : '') + ((r.tr - r.b) * 100).toFixed(2)} pts</b>` : '—', `<span class="down">${fmt.pct(r.mdd, 1)}</span>`])))}
    <p class="tiny muted">Total return reinvests distributions; "price only" leaves them out (the gap is roughly the year's yield). Years run from the last trading day of the prior year. Price history on file starts ${esc(s.d[0])}; the first year is partial when the fund started mid-year. Worst dip = largest peak-to-trough decline inside the year.</p>`;
}
async function vFunds(t) {
  if (/^compare(\/|$)/i.test(t || '')) return vFundCompare(t.replace(/^compare\/?/i, ''));
  const tracked = trackedFunds();
  if (!t) {
    main().innerHTML = `<div class="row between"><h1>Funds — ETFs &amp; mutual funds</h1><div class="row"><a class="btn sm pri" href="#/funds/compare">⇄ Compare funds</a><a class="btn sm" href="#/bonds">Bond / CD lookup by CUSIP →</a></div></div><div class="card"><div class="row"><input class="in" id="fIn" placeholder="Fund ticker (e.g. SCHD, FAGCX)" style="flex:1;text-transform:uppercase"><button class="btn pri" id="fGo">Open</button></div></div>
    <div class="card"><h2>Which funds hold a stock?</h2><div class="row"><input class="in" id="whIn" placeholder="Stock ticker, e.g. NVDA" style="flex:1;text-transform:uppercase"><button class="btn" id="whGo">Look up</button></div><div id="whOut" style="margin-top:8px"></div></div>
    <div class="card"><h2>Funds with daily holdings tracking</h2><div class="tiles">${tracked.map(f => `<div class="tile" data-t="${f}"><b>${esc(f)}</b><div class="tiny muted">${esc(nameOf(f).slice(0, 34))}</div><div class="small" style="margin-top:4px">${D.hindex[f] ? `${D.hindex[f].complete ? 'Full holdings' : 'Top 10'} · ${esc(D.hindex[f].asOf || '')}` : 'Queued'}</div></div>`).join('')}</div></div>`;
    const go = () => { const v = $('#fIn').value.trim().toUpperCase(); if (v) nav('#/funds/' + encodeURIComponent(v)); };
    $('#fGo').onclick = go; $('#fIn').onkeydown = e => { if (e.key === 'Enter') go(); };
    const wh = () => { const v = $('#whIn').value.trim().toUpperCase(); if (v) whoHolds($('#whOut'), v); };
    $('#whGo').onclick = wh; $('#whIn').onkeydown = e => { if (e.key === 'Enter') wh(); };
    $$('.tile[data-t]').forEach(el => el.onclick = () => nav('#/funds/' + el.dataset.t));
    return;
  }
  t = t.toUpperCase();
  // a fund the data set doesn't have yet: open the page at once with the robot's progress, instead of leaving the
  // previous page on screen while the on-demand job runs (that looked like the click did nothing)
  if (pending(t)) {
    const route = location.hash;
    main().innerHTML = `<a class="small muted" href="#/funds">← All funds</a><h1 id="fHead">${esc(t)} <span class="small muted">${esc(nameOf(t))}</span></h1><div id="fLoad"></div>`;
    OD.profile(t).then(() => { const h = $('#fHead'); if (h && location.hash === route) h.innerHTML = `${esc(t)} <span class="small muted">${esc(nameOf(t))}</span>`; }).catch(() => { });
    return loadPanel($('#fLoad'), [t], () => vFunds(t));
  }
  const m = metaOf(t), st = await tickerStats(t);
  const isTracked = tracked.includes(t);
  main().innerHTML = `<div class="row between" style="align-items:flex-end"><div><a class="small muted" href="#/funds">← All funds</a><h1 style="margin:4px 0 2px">${esc(t)} <span class="small muted" style="font-family:var(--sans)">${esc(nameOf(t))}</span></h1>
    <div class="row"><span class="quote-big">${qspan(t, 'p')}</span>${qspan(t, 'both')}</div><div class="small">${qspan(t, 'ext')}</div><div class="small" id="ytdBoth"></div><div class="tiny muted">${qspan(t, 'src')}</div></div>
    <div class="row noprint"><button class="btn sm pri" id="fCust">☰ Customize page</button><a class="btn sm" href="#/chart/${encodeURIComponent(t)}">Chart</a><a class="btn sm" href="#/company/${encodeURIComponent(t)}">◎ Research</a><a class="btn sm" href="#/funds/compare/${encodeURIComponent([t, ...LS.get('dmwp:fcmp', []).filter(x => x !== t)].slice(0, 6).join(','))}">⇄ Compare</a>${isTracked ? '' : `<button class="btn sm pri" id="fTrack">Track holdings daily</button>`}<button class="btn sm" id="fAlert" title="Get an alert when this fund buys or sells">🔔 Holdings alert</button><button class="btn sm" onclick="window.print()">Print</button></div></div>
  <div class="card" data-fsec="facts" style="margin-top:10px"><div class="kv">${[['Type', esc(typeOf(t))], ['Family', esc(m.family || '—')], ['Category', esc(m.category || '—')], ['Expense ratio', m.erPct != null ? fmt.w(m.erPct) : '—'], ['Assets', m.aum ? '$' + fmt.big(m.aum) : '—'], ['Yield', m.yield != null ? fmt.w(m.yield > 1 ? m.yield : m.yield * 100) : '—'], ['Beta (3Y)', fmt.x(m.beta3y)], ['History from', st ? st.first : '—']].map(([k, v]) => `<div>${k}<b>${v}</b></div>`).join('')}</div></div>
  <div class="card" data-fsec="last"><h2>Latest distributions</h2><div id="fs_last"><p class="muted small">Loading…</p></div></div>
  <div class="grid g2" data-fgrid><div class="card" data-fsec="trail"><h2>Trailing returns ${mi('ret.period')}</h2><div class="tbl-wrap"><table class="t"><tr>${['1M', '3M', 'YTD', '1Y', '3Y*', '5Y*', '10Y*'].map(x => `<th>${x}</th>`).join('')}</tr><tr>${st ? ['m1', 'm3', 'ytd', 'y1', 'y3', 'y5', 'y10'].map(k => `<td class="${cls(st[k])}">${fmt.pct(st[k], 1)}</td>`).join('') : ''}</tr></table></div><div class="tiny muted">*annualized · total return</div><div id="fChart" style="height:220px;margin-top:10px"></div></div>
  <div class="card" data-fsec="sector"><h2>Sector mix</h2><div id="fSec"></div></div></div>
  <div class="card" data-fsec="cal"><div class="row between" style="flex-wrap:wrap;gap:6px"><h2>Calendar-year returns <span class="tiny muted">every year on record</span></h2><div class="row"><span class="tiny muted">vs</span><input class="in" id="fCyB" style="width:110px;padding:4px 8px;text-transform:uppercase" placeholder="Benchmark"><button class="btn sm" id="fCyGo">Compare</button></div></div><div id="fCY"><p class="muted small">Loading…</p></div></div>
  ${fundSecHTML()}
  <div class="card" data-fsec="deep"><h2>Concentration &amp; countries</h2><div id="fDeep"><p class="muted small">Loading…</p></div></div>
  <div class="card" data-fsec="hold"><div class="row between"><h2 id="fHTitle">Holdings</h2><div class="row"><input class="in" id="fFilter" placeholder="Filter" style="width:140px;padding:4px 8px"><input class="in" id="fOv" placeholder="Overlap vs…" style="width:120px;padding:4px 8px;text-transform:uppercase"></div></div><div id="fOvOut"></div><div class="tbl-wrap" style="max-height:520px;overflow:auto" id="fH"></div></div>
  <div class="card" data-fsec="chg"><h2>Holdings changes</h2><div id="fChg"></div></div>`;
  QW.watch([t]);
  FS_CTX = null; $('#fCust').onclick = () => fundCustomize(t, m); fundApplySecs(t, m);
  fundCalYears(t, m);
  if ($('#fTrack')) $('#fTrack').onclick = () => { WS.holdingsTrack.push(t); saveWS(); toast(GH.ok() ? 'Tracking — holdings arrive after the next morning run' : 'Added. Turn on GitHub sync in Settings so the data robot picks it up.'); vFunds(t); };
  const s = await prices(t);
  if (s) new Chart($('#fChart')).set({ log: true, x: s.d.slice(periodStart(s.d, 'y5')), series: [{ name: t, y: s.c.slice(periodStart(s.d, 'y5')), mp: s.c.slice(periodStart(s.d, 'y5')), mt: s.ac.slice(periodStart(s.d, 'y5')), type: 'area' }], yfmt: v => v.toFixed(0) });   // plots the market price; a selected range shows price change and total return
  const fh = await holdingsOf(t);
  fundDeep(t, fh);
  $('#fAlert').onclick = () => { if ((WS.alerts || []).some(a => a.type === 'holdings' && a.t === t)) return toast('Already alerting on ' + t); addAlert({ type: 'holdings', t, v: 0.25 }); if (!isTracked) { WS.holdingsTrack.push(t); saveWS(); } };
  // sector
  let secs = {};
  if (m.sectors && Object.keys(m.sectors).length) Object.entries(m.sectors).forEach(([k, v]) => secs[normSector(k)] = (secs[normSector(k)] || 0) + v);
  else if (fh) fh.holdings.forEach(x => { const n = normSector(x.sec); secs[n] = (secs[n] || 0) + x.w; });
  const sr = Object.entries(secs).sort((a, b) => b[1] - a[1]);
  $('#fSec').innerHTML = sr.length ? sr.map(([k, v]) => `<div class="bar-row" style="grid-template-columns:120px 1fr 56px"><span>${esc(k)}</span><div class="bar-track"><div class="bar-fill" style="left:0;width:${v / sr[0][1] * 100}%;background:var(--c1)"></div></div><span class="num" style="text-align:right">${fmt.w(v, 1)}</span></div>`).join('') + (fh && !fh.complete && !m.sectors ? '<p class="tiny muted">Based on top holdings only.</p>' : '') : '<p class="muted small">No sector data.</p>';
  const drawH = () => {
    if (!fh) { $('#fH').innerHTML = `<p class="muted small">No holdings file yet${isTracked ? ' — it loads after the next morning data run' : '. Tap "Track holdings daily"'}.</p>`; return; }
    const q = ($('#fFilter').value || '').toLowerCase();
    const rows = fh.holdings.filter(x => !q || (x.tk + ' ' + x.nm + ' ' + (x.sec || '')).toLowerCase().includes(q));
    $('#fHTitle').innerHTML = `Holdings <span class="muted" style="text-transform:none;letter-spacing:0">${fh.n} positions · fetched ${esc(fh.asOf)} · ${esc(fh.source)}${fh.priced ? ` · weights of ${fh.priced.n} priced lines updated to ${esc(fh.priced.at)} closes` : ''}${fh.complete ? '' : ' · top holdings only'}</span>`;
    $('#fH').innerHTML = `<table class="t"><tr><th class="l">#</th><th class="l">Holding</th><th>Weight</th><th class="hide-sm">Shares</th><th class="l hide-sm">Sector</th></tr>${rows.slice(0, 500).map((x, i) => `<tr class="click hrow" data-tk="${esc(x.tk || '')}" data-nm="${esc(x.nm || '')}" title="Tap for weight history and other funds that hold it"><td class="muted">${i + 1}</td><td class="txt l">${x.tk ? tkLink(x.tk) : ''} <span class="muted small">${esc(x.nm)}</span></td><td>${fmt.w(x.w)}</td><td class="hide-sm">${x.sh ? fmt.big(x.sh) : ''}</td><td class="txt l small muted hide-sm">${esc(x.sec || '')}</td></tr>`).join('')}</table>`;
  };
  const wireH = () => $$('#fH tr.hrow').forEach(tr => tr.onclick = e => { if (e.target.closest('a')) return; holdingHistory(t, tr.dataset.tk, tr.dataset.nm); });
  drawH(); wireH(); $('#fFilter').oninput = () => { drawH(); wireH(); };
  $('#fOv').onchange = async () => {
    const b = $('#fOv').value.trim().toUpperCase(); if (!b || !fh) return; const hb = await holdingsOf(b);
    if (!hb) { $('#fOvOut').innerHTML = `<p class="small muted">No holdings data for ${esc(b)}.</p>`; return; }
    const a = Object.fromEntries(fh.holdings.map(x => [x.tk || x.k, x])); const common = hb.holdings.filter(x => a[x.tk || x.k]).map(x => ({ tk: x.tk || x.k, nm: x.nm, wa: a[x.tk || x.k].w, wb: x.w, mn: Math.min(a[x.tk || x.k].w, x.w) })).sort((p, q) => q.mn - p.mn);
    const ov = common.reduce((s, x) => s + x.mn, 0);
    $('#fOvOut').innerHTML = `<div class="notice"><b>${esc(t)} vs ${esc(b)}: ${ov.toFixed(1)}% overlap</b> by weight · ${common.length} names in common${(!fh.complete || !hb.complete) ? ' · at least (one fund has top holdings only)' : ''}<div class="small" style="margin-top:6px">${common.slice(0, 12).map(x => `${esc(x.tk)} ${x.wa.toFixed(1)}/${x.wb.toFixed(1)}`).join(' · ')}</div></div>`;
  };
  const ch = await changesOf(t);
  $('#fChg').innerHTML = ch && ch.days.length ? ch.days.slice().reverse().slice(0, 10).map(d => `<div style="margin-bottom:12px"><div class="row between"><b>${esc(d.d)}</b><span class="small muted">vs ${esc(d.from || '')}${d.flow !== null && d.flow !== undefined ? ` · fund flow ${fmt.pp(d.flow, 2)}% shares` : ''}</span></div>${d.ev.length ? changeTable(d.ev.filter(e => e.type !== 'DRIFT').slice(0, 30), false) + (d.ev.some(e => e.type === 'DRIFT') ? `<div class="tiny muted">${d.ev.filter(e => e.type === 'DRIFT').length} weight changes from price drift hidden (no trades).</div>` : '') : '<div class="small muted">No meaningful changes.</div>'}</div>`).join('') : '<p class="muted small">Change history builds up from the second daily snapshot onward.</p>';
}
function changeTable(ev, showFund = true) {
  return `<div class="tbl-wrap"><table class="t"><tr>${showFund ? '<th class="l">Date</th><th class="l">Fund</th>' : ''}<th class="l">Change</th><th class="l">Holding</th><th>Weight</th><th>Δ wt</th><th class="hide-sm">Shares Δ</th></tr>${ev.map(e => `<tr>${showFund ? `<td class="l muted">${esc(e.d.slice(5))}</td><td>${tkLink(e.etf)}</td>` : ''}<td class="l"><span class="badge b-${e.type}">${CHG_LABEL[e.type]}</span></td><td class="txt l">${e.tk ? `<b>${esc(e.tk)}</b> ` : ''}<span class="muted small">${esc((e.nm || '').slice(0, 34))}</span></td><td>${e.w0 ? e.w0.toFixed(2) : '0'} → ${e.w1 ? e.w1.toFixed(2) : '0'}</td><td class="${cls(e.dw)}">${fmt.pp(e.dw)}</td><td class="hide-sm ${cls(e.relChg)}">${isNum(e.relChg) ? fmt.pp(e.relChg, 1) + '%' : ''}</td></tr>`).join('')}</table></div>`;
}

/* ---------- Changes feed ---------- */
async function vChanges() {
  const F = LS.get('dmwp:chgF', { days: 5, types: ['NEW', 'EXIT', 'ADD', 'TRIM', 'ENTER_TOP', 'LEAVE_TOP'], fund: '', min: 0 });
  const feed = await changeFeed();
  const dates = [...new Set(feed.ev.map(e => e.d))].sort().reverse();
  const keep = new Set(dates.slice(0, F.days));
  const ev = feed.ev.filter(e => keep.has(e.d) && F.types.includes(e.type) && (!F.fund || e.etf === F.fund) && Math.abs(e.dw) >= F.min);
  const latest = dates[0]; const today = feed.ev.filter(e => e.d === latest);
  const cnt = k => today.filter(e => e.type === k).length;
  const funds = [...new Set(feed.ev.map(e => e.etf))].sort();
  // Names bought or sold by more than one fund recently = consensus signal
  const cons = {}; feed.ev.filter(e => keep.has(e.d) && ['NEW', 'ADD', 'EXIT', 'TRIM'].includes(e.type) && e.tk).forEach(e => { const k = e.tk; cons[k] = cons[k] || { buy: new Set(), sell: new Set(), nm: e.nm }; (['NEW', 'ADD'].includes(e.type) ? cons[k].buy : cons[k].sell).add(e.etf); });
  const consRows = Object.entries(cons).map(([k, v]) => ({ k, nm: v.nm, b: [...v.buy], s: [...v.sell] })).filter(x => x.b.length + x.s.length >= 2).sort((a, b) => (b.b.length + b.s.length) - (a.b.length + a.s.length)).slice(0, 12);
  main().innerHTML = `<div class="row between"><h1>Holdings changes</h1><span class="small muted">${latest ? 'Latest: ' + esc(latest) : ''}${D.mode === 'demo' ? ' · demo data' : ''}</span></div><div class="notice" style="margin-bottom:12px"><b>Active ETF flows:</b> what JPMorgan, Fidelity, BlackRock, Capital Group, T. Rowe and ARK's active managers bought and sold yesterday, added up across funds. <a href="#/smart" onclick="LS.set('dmwp:smart', Object.assign(LS.get('dmwp:smart', {}), { tab: 'af' }))">Open the tracker →</a></div>
  <div class="tiles" style="margin-bottom:14px">${[['NEW', 'New buys'], ['EXIT', 'Sold out'], ['ADD', 'Added to'], ['TRIM', 'Trimmed']].map(([k, l]) => `<div class="tile" style="cursor:default"><span class="badge b-${k}">${l}</span><div class="p">${cnt(k)}</div><div class="tiny muted">across ${new Set(today.filter(e => e.type === k).map(e => e.etf)).size} funds</div></div>`).join('')}</div>
  <div class="card noprint"><div class="row"><div class="seg" id="cDays">${[[1, 'Latest day'], [5, '5 days'], [20, '20 days']].map(([d, l]) => `<button data-d="${d}" class="${F.days === d ? 'on' : ''}">${l}</button>`).join('')}</div>
    <select class="in" id="cFund"><option value="">All funds</option>${funds.map(f => `<option ${F.fund === f ? 'selected' : ''}>${f}</option>`).join('')}</select>
    <label class="small">Min |Δwt| <input class="in" id="cMin" type="number" step="0.05" min="0" value="${F.min}" style="width:70px"></label></div>
    <div class="row" style="margin-top:8px">${Object.keys(CHG_LABEL).map(k => `<span class="chip ${F.types.includes(k) ? 'on' : ''}" data-k="${k}"><span class="badge b-${k}">${CHG_LABEL[k]}</span></span>`).join('')}</div></div>
  ${consRows.length ? `<div class="card"><h2>Same name, several funds</h2><div class="tbl-wrap"><table class="t"><tr><th class="l">Holding</th><th class="l">Bought / added by</th><th class="l">Sold / trimmed by</th></tr>${consRows.map(x => `<tr><td class="txt l"><b>${esc(x.k)}</b> <span class="muted small hide-sm">${esc((x.nm || '').slice(0, 30))}</span></td><td class="txt l up">${esc(x.b.join(', '))}</td><td class="txt l down">${esc(x.s.join(', '))}</td></tr>`).join('')}</table></div></div>` : ''}
  <div class="card">${ev.length ? changeTable(ev.slice(0, 400)) : '<p class="muted">No changes match these filters yet. The feed fills in after two daily holdings snapshots.</p>'}</div>
  <details class="card"><summary>How changes are classified</summary><div class="small" style="margin-top:8px;line-height:1.6">
  A weight change isn't always a trade. Three things move a fund's holdings file from one day to the next:
  <ul><li><b>Real decisions</b> — new positions, full exits, and share counts that move <i>more than the fund as a whole</i> (Added / Trimmed).</li>
  <li><b>Creations and redemptions</b> — new money in or out moves every share count by about the same %. We measure that "fund flow" as the median share change and strip it out, so it isn't mistaken for buying or selling.</li>
  <li><b>Price drift</b> — the weight moves because the stock's price moved, with no change in shares (Drift; hidden by default).</li></ul>
  Funds that only publish top-10 lists (most mutual funds, some ETFs) can only show names entering or leaving the top list and weight changes. Thresholds: share change of at least 1% relative to the fund flow, or a weight change of at least 0.10 points. Edit in <code>config/universe.json</code>.</div></details>`;
  const save = () => { LS.set('dmwp:chgF', F); vChanges(); };
  $$('#cDays button').forEach(b => b.onclick = () => { F.days = +b.dataset.d; save(); });
  $('#cFund').onchange = e => { F.fund = e.target.value; save(); };
  $('#cMin').onchange = e => { F.min = +e.target.value || 0; save(); };
  $$('.chip[data-k]').forEach(c => c.onclick = () => { const k = c.dataset.k; F.types = F.types.includes(k) ? F.types.filter(x => x !== k) : [...F.types, k]; save(); });
}

/* ---------- Settings ---------- */
function vSettings() {
  const g = WS.settings.gh;
  const st = D.status || {};
  main().innerHTML = `<h1>Settings &amp; data</h1><div id="dsCard"></div>
  <div class="grid g2"><div>
  <div class="card"><h2>Live data in this browser</h2><p class="small">Your <b>FMP</b> key here turns on real-time and pre/after-market quotes for everything (stocks, ETFs, fund NAVs, indexes, futures), symbol search across all US listings, and live company / fund research for <i>any</i> ticker — not just the ones the robot tracks. Without it, pages use the robot's files${feed(' (quotes every 15 minutes, research nightly)', ', and company research, the screener, calendars, smart money and filings stay hidden')}.</p>
    <div class="row"><input class="in" id="sFmp" type="password" placeholder="FMP API key" value="${esc(WS.settings.fmp || '')}" style="flex:1"><button class="btn pri" id="sFmpSave">Save</button><button class="btn" id="sFmpTest">Test</button></div>
    <p class="tiny muted" id="sFmpMsg">financialmodelingprep.com → Dashboard → API key. It's stored only in this browser's local storage — never synced to GitHub. Add it once on your phone and once on your work computer.</p>
    <p class="small" style="margin-top:12px"><b>Massive</b> options key (formerly Polygon.io) — dealer gamma, open interest and options flow on Market mechanics</p>
    <div class="row"><input class="in" id="sMv" type="password" placeholder="Massive API key" value="${esc(WS.settings.massive || '')}" style="flex:1"><button class="btn pri" id="sMvSave">Save</button><button class="btn" id="sMvTest">Test</button></div>
    <p class="tiny muted" id="sMvMsg">massive.com → Dashboard → API keys. Options Starter or higher is needed for the chain snapshot. Stored only in this browser, never synced.</p>
    <p class="small" style="margin-top:12px"><b>Tradytics</b> key — options flow (sweeps &amp; splits, bought vs sold, opening orders) and ready-made dealer gamma, walls and flip for about 2,500 tickers</p>
    <div class="row"><input class="in" id="sTy" type="password" placeholder="Tradytics API key (tdy_…)" value="${esc(WS.settings.tradytics || '')}" style="flex:1" autocapitalize="off" autocorrect="off" spellcheck="false"><button class="btn pri" id="sTySave">Save</button><button class="btn" id="sTyTest">Test</button></div>
    <p class="tiny muted" id="sTyMsg">tradytics.com → Developer → <a href="https://tradytics.com/developer/keys" target="_blank" rel="noopener">API keys</a> (give the key the <i>options</i> scope). Free plan: 50 calls a day, 5 a minute, previous session's data — answers are kept 15 minutes (flow 5) so reloading doesn't spend calls; a Dealer gamma load uses 3–4. Shows on Market mechanics › Options flow, and as a source on Dealer gamma next to Massive. Stored only in this browser, never synced.</p>
    <p class="small" style="margin-top:12px"><b>Finnhub</b> ${feed("(backup, used only when there's no FMP key here)", "— real-time stock and ETF quotes and ticker search")}</p>
    <div class="row"><input class="in" id="sFh" type="password" placeholder="Finnhub API key" value="${esc(WS.settings.finnhub)}" style="flex:1"><button class="btn pri" id="sFhSave">Save</button></div>
    <p class="tiny muted"><b>Tiingo key:</b> not entered here — it lives in your GitHub repo as the secret <code>TIINGO_API_KEY</code>, where the data robot uses it for daily prices. ${D.status && D.status.prices ? 'Last price run: ' + esc(new Date(D.status.prices.at).toLocaleString()) + '.' : ''}</p></div>
  <div class="card"><h2>GitHub connection</h2><p class="small">Turns on two things: <b>instant loading</b> of any ticker you type (the app asks your repo's data robot to fetch it, about a minute), and <b>syncing</b> your models and watchlists between your phone and work computer. Create a fine-grained token at GitHub → Settings → Developer settings → Fine-grained tokens, limited to <i>only</i> ${EDITION === 'free' ? 'your private copy, with <i>Actions, Contents, Secrets and Workflows: read &amp; write</i>' : ''}. It's stored only in this browser.</p>
    <div class="grid g2"><input class="in" id="gOwner" placeholder="GitHub username" value="${esc(g.owner)}" autocapitalize="off" autocorrect="off" spellcheck="false"><input class="in" id="gRepo" placeholder="repo name" value="${esc(g.repo)}" autocapitalize="off" autocorrect="off" spellcheck="false"></div>
    <div class="row" style="margin-top:8px"><input class="in" id="gTok" type="password" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="github_pat_…" value="${esc(g.token)}" style="flex:1"><label class="small"><input type="checkbox" id="gAuto" ${g.auto ? 'checked' : ''}> auto-save</label></div>
    <div class="row" style="margin-top:8px"><button class="btn pri" id="gSave">Save</button><button class="btn" id="gPull">Sync now</button></div></div>
  <div class="card" ${EDITION === 'free' ? 'style="display:none"' : ''}><h2>Data protection</h2>
    <p class="small">Market data from FMP and other licensed sources, your models and Jeeves' memory are <b>sealed</b> (encrypted) in your GitHub repo, so the public repo and website show only scrambled files. This device opens them with your <b>data key</b>; the data robot has the same key as the <code>DATA_KEY</code> secret. Keep a copy of the key in your password manager — without it nobody, including you, can read the sealed files.</p>
    <p class="small" id="dkStat">Checking…</p>
    <div class="row" style="margin-top:8px;flex-wrap:wrap;gap:6px"><input class="in" id="dkIn" type="password" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Paste your data key (44 characters)" style="flex:1;min-width:220px"><button class="btn" id="dkSave">Use this key</button></div>
    <div class="row" style="margin-top:8px;flex-wrap:wrap;gap:6px"><button class="btn pri" id="dkNew">Create a key and turn on sealing</button><button class="btn" id="dkShow">Show this device's key</button><button class="btn" id="dkDel">Remove key from this device</button></div>
    <p class="tiny muted" id="dkMsg"></p></div>
  <div class="card"><h2>Data safety</h2>
    <p class="small" id="sSafe"></p>
    <p class="tiny muted">Your models and watchlists live in three places: this device, your GitHub repo (every save is a permanent, dated version in its history), and the rolling version list below. Syncing merges the two devices item by item, so an edit on one never wipes out an edit on the other.</p>
    <details><summary class="small">Version history on this device (${(LS.get('dmwp:wshist', [])).length})</summary><table class="t small">${LS.get('dmwp:wshist', []).slice().reverse().map((h, i, arr) => `<tr><td class="txt l">${esc(new Date(h.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</td><td class="txt l muted">${esc(h.label)}</td><td class="txt l">${h.data.models.length} models · ${h.data.watchlists.length} lists</td><td><button class="btn sm" data-restore="${arr.length - 1 - i}">Restore</button></td></tr>`).join('')}</table></details>
    ${GH.ok() ? `<p class="tiny muted">Older versions: <a href="https://github.com/${esc(g.owner)}/${esc(g.repo)}/commits/${esc(g.branch || 'main')}/config/workspace.json" target="_blank" rel="noopener">every saved copy on GitHub →</a></p>` : ''}</div>
  <div class="card"><h2>Appearance &amp; backup</h2><div class="row" style="margin-bottom:10px;align-items:center;gap:8px;flex-wrap:wrap"><label class="small muted" for="sHdr">Header buttons (↻ ⚙) on this device</label><select class="in sm" id="sHdr">${[['auto', 'Auto (left on touch screens)'], ['left', 'Left, next to the logo'], ['right', 'Right corner']].map(([v, l]) => `<option value="${v}" ${LS.get('dmwp:hdrpos', 'auto') === v ? 'selected' : ''}>${l}</option>`).join('')}</select><span class="tiny muted">Keeps them clear of the Dynamic Island / camera. Settings is also in the bottom bar, in More, and on the , key.</span></div><div class="row" style="margin-bottom:10px;align-items:center"><label class="small muted">Time zone for times shown</label><select class="in sm" id="sTz">${[['auto', `This device (${Intl.DateTimeFormat().resolvedOptions().timeZone || '?'})`], ['America/New_York', 'Eastern — market time'], ['America/Chicago', 'Central'], ['America/Denver', 'Mountain'], ['America/Phoenix', 'Arizona'], ['America/Los_Angeles', 'Pacific'], ['America/Anchorage', 'Alaska'], ['Pacific/Honolulu', 'Hawaii'], ['UTC', 'UTC']].map(([k, l]) => `<option value="${k}" ${LS.get('dmwp:tz', 'auto') === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select><span class="tiny muted">Chart times, quote stamps and session hours. Saved on this device. Market logic (sessions, closes) always runs on exchange time.</span></div><div class="row"><div class="seg" id="sTheme">${[['auto', 'Auto (match device)'], ['light', 'Light (brand)'], ['dark', 'Terminal (dark)']].map(([k, l]) => `<button data-k="${k}" class="${((WS.settings.theme === 'dark' || (WS.settings.theme === 'light' && WS.settings.themePicked)) ? WS.settings.theme : 'auto') === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="row" style="margin-top:10px;align-items:center;gap:8px;flex-wrap:wrap"><span class="small muted">App version <code>${esc(BUILD || 'dev')}</code></span><button class="btn sm" id="sUpd">Check for update</button><span class="tiny muted" id="sUpdMsg">Home-screen icons keep their own copy of the page; this (and the "Tap to update" bar) loads the newest one.</span></div>
    <div class="row" style="margin-top:10px"><button class="btn" id="sExp">Back up to file</button><label class="btn">Restore from file<input type="file" id="sImp" accept=".json" hidden></label><button class="btn danger" id="sReset">Reset to samples</button></div></div>
  ${jvSettingsHTML()}</div><div>
  <div class="card"><h2>Data status</h2><div class="tbl-wrap"><table class="t small wrapt" style="table-layout:auto;word-break:break-word"><tr><td class="txt">Mode</td><td class="txt l"><b>${D.mode === 'demo' ? 'Demo (synthetic data)' : 'Live (GitHub data robot)'}</b></td></tr>
    ${['prices', 'intraday', 'holdings', 'macro'].map(k => `<tr><td class="txt">${k}</td><td class="txt l">${st[k] ? esc(new Date(st[k].at).toLocaleString()) + (st[k].missing && st[k].missing.length ? ` · missing: ${esc(st[k].missing.join(', '))}` : '') : '—'}</td></tr>`).join('')}
    ${st.health ? `<tr><td class="txt">Health check</td><td class="txt l ${st.health.ok ? 'up' : 'down'}">${st.health.ok ? '✓ all checks passed' : '⚠ ' + esc(st.health.problems.slice(0, 4).join(' · '))} <span class="muted">(${esc(new Date(st.health.at).toLocaleString())})</span></td></tr>` : ''}
    ${st.prices && st.prices.guarded && st.prices.guarded.length ? `<tr><td class="txt">Protected</td><td class="txt l">${esc(st.prices.guarded.length)} bad downloads rejected, prior data kept</td></tr>` : ''}
    <tr><td class="txt">Tickers loaded</td><td class="txt l">${D.universe.size}</td></tr><tr><td class="txt">Funds with holdings</td><td class="txt l">${Object.keys(D.hindex || {}).length}</td></tr></table></div>
    ${st.holdings && st.holdings.log ? `<details style="margin-top:8px"><summary class="small">Holdings run log</summary><table class="t small">${st.holdings.log.map(x => `<tr><td>${esc(x.t)}</td><td class="txt l ${x.ok ? 'up' : 'down'}">${x.ok ? `${esc(x.src)} · ${x.n} holdings · ${x.events} changes` : esc((x.err || []).join(' | '))}</td></tr>`).join('')}</table></details>` : ''}</div>
  <div class="card"><h2>Where the data comes from</h2><div class="tbl-wrap"><table class="t small wrapt" style="table-layout:auto;word-break:break-word">
    ${feed(`<tr><td class="txt l">Daily prices, NAVs, total return, dividends, splits</td><td class="txt l">FMP (checked against history on file) · Tiingo, then Yahoo, only if FMP fails a ticker</td></tr>
    <tr><td class="txt l">Intraday 5-min bars, futures board</td><td class="txt l">FMP every 15 min · Yahoo backup (and yen futures)</td></tr>
    <tr><td class="txt l">Real-time + pre/after-market quotes</td><td class="txt l">FMP (robot every 15 min; live with the key above)</td></tr>
    <tr><td class="txt l">Fund holdings, sectors, countries, expense ratio, AUM, inception</td><td class="txt l">FMP · issuer files as backup</td></tr>
    <tr><td class="txt l">Fund category, asset mix, bond credit quality / duration</td><td class="txt l">Yahoo (FMP doesn't publish these)</td></tr>
    <tr><td class="txt l">Treasury yields</td><td class="txt l">FMP · FRED backup</td></tr>
    <tr><td class="txt l">Company research, calendars, economy, screener, Congress / insiders / 13F</td><td class="txt l">FMP</td></tr>`, freeSourceRows())}
    <tr><td class="txt l">Bond / Treasury CUSIPs</td><td class="txt l">TreasuryDirect, OpenFIGI (FMP covers stock &amp; fund CUSIPs only)</td></tr>
    <tr><td class="txt l">Hyperliquid perps</td><td class="txt l">Hyperliquid's own API</td></tr>
    <tr><td class="txt l">Options: dealer gamma, options flow</td><td class="txt l">Massive and/or Tradytics, with your keys, live in this browser (never saved to the repo)</td></tr></table></div>
    <p class="tiny muted">${feed('FMP is a licensed commercial feed. Even so, keep anything client-facing to approved data sources.', 'Free feeds are for personal use, can be delayed and can break. Check important figures against the fund company or your broker, and follow your own firm\'s policies on approved data sources.')}</p></div>
  </div></div>`;
  $('#sMvSave').onclick = () => { WS.settings.massive = $('#sMv').value.trim(); saveWS(false); MV.host = null; toast('Saved'); };
  $('#sMvTest').onclick = async () => { WS.settings.massive = $('#sMv').value.trim(); MV.host = null; const m = $('#sMvMsg'); m.textContent = 'Testing…';
    try { const j = await MV.get('/v3/snapshot/options/SPY', { limit: 1 }); const r = (j.results || [])[0]; m.innerHTML = r ? `<span class="up">✓ Working</span> — option chain snapshot OK (${esc(r.details && r.details.ticker || '')}${isNum(r.open_interest) ? ', open interest ' + r.open_interest.toLocaleString() : ''}). Click Save to keep it.` : '<span class="down">✕ Connected, but no contracts came back.</span>'; }
    catch (e) { m.innerHTML = String(e.message).startsWith('AUTH') ? `<span class="down">✕ Massive refused: ${esc(e.message.slice(5))}</span> — the chain snapshot needs Options Starter or higher.` : `<span class="down">✕ ${esc(e.message)}</span>`; } };
  $('#sUpd').onclick = async () => { const m = $('#sUpdMsg'); m.textContent = 'Checking…'; const r = await UPD.check(true);
    m.innerHTML = r === 'new' ? '<span class="up">A newer version is posted — tap “Tap to update” below.</span>' : r === 'same' ? '✓ You have the newest version.' : 'Couldn\'t check right now. <a href="#" id="sUpdForce">Reload anyway</a>';
    const f = $('#sUpdForce'); if (f) f.onclick = e => { e.preventDefault(); UPD.go(); }; };
  $('#sTySave').onclick = () => { WS.settings.tradytics = $('#sTy').value.trim(); saveWS(false); toast('Saved'); };
  $('#sTyTest').onclick = async () => { WS.settings.tradytics = $('#sTy').value.trim(); const m = $('#sTyMsg'); m.textContent = 'Testing…';
    try { const j = await TY.get('/options/exposure', { symbol: 'SPY', greek: 'gamma', by: 'strike', limit: 1 }, 0); const d = j.data || j, lv = d.levels || {};
      m.innerHTML = `<span class="up">✓ Working</span> — SPY dealer gamma${d.date ? ' for ' + esc(dshort(d.date)) : ''}${isNum(lv.flip) ? ', flip ' + fmt.p(lv.flip) : ''}${isNum(lv.call_wall) ? ', call wall ' + fmt.p(lv.call_wall, 0) : ''}. ${esc(TY.useText())}. Click Save to keep it.`; }
    catch (e) { m.innerHTML = `<span class="down">✕</span> ${TY.errHTML(e)}`; } };
  $('#sFhSave').onclick = () => { WS.settings.finnhub = $('#sFh').value.trim(); saveWS(false); D.quotes = {}; toast('Saved'); };
  jvSettingsWire();
  $('#sFmpSave').onclick = () => { WS.settings.fmp = $('#sFmp').value.trim(); saveWS(false); D.quotes = {}; FMPX._c.clear(); toast('Saved'); };
  $('#sFmpTest').onclick = async () => { WS.settings.fmp = $('#sFmp').value.trim(); FMPX._c.clear(); const q = await FMPX.one('quote', { symbol: 'SPY' }, 0); $('#sFmpMsg').innerHTML = q && q.price ? `<span class="up">✓ Working</span> — SPY ${fmt.p(q.price)} real-time. Click Save to keep it.` : `<span class="down">✕ ${esc((FMPX.health && FMPX.health.why) || 'No answer from FMP with that key.')}</span>`; };
  const dkStat = async () => {
    const el = $('#dkStat'); if (!el) return;
    let sealed = null; try { const r = await fetch('data/status.json?t=' + Date.now(), { cache: 'no-store' }); if (r.ok) sealed = VAULT.isSealed(await r.text()); } catch (e) { }
    const k = VAULT.key(); let ok = null;
    if (k && sealed) { try { await getJSON('data/status.json'); ok = true; } catch (e) { ok = false; } }
    el.innerHTML = `Repo data: <b>${sealed === null ? 'unknown' : sealed ? 'sealed' : 'not sealed yet (public)'}</b> · This device: <b>${!k ? 'no key' : ok === false ? 'key does not match' : 'key saved'}</b>${sealed === false && k ? ' — sealing starts on the robot\'s next run once the DATA_KEY secret is set' : ''}`;
  };
  dkStat();
  const dkMsg = t => { const m = $('#dkMsg'); if (m) m.textContent = t; };
  $('#dkSave').onclick = async () => { const k = $('#dkIn').value.trim(); try { if (VAULT.b64.dec(k).length !== 32) throw 0; } catch (e) { return dkMsg('That is not a data key (it should be 44 characters ending in =).'); } VAULT.setKey(k); $('#dkIn').value = ''; if (D.mode === 'locked') { dkMsg('Key saved. Opening your data…'); return setTimeout(() => location.reload(), 400); } dkMsg('Key saved on this device.'); dkStat(); };
  $('#dkShow').onclick = () => { const k = VAULT.key(); if (!k) return dkMsg('No key on this device.'); $('#dkIn').type = 'text'; $('#dkIn').value = k; dkMsg('Copy it into your password manager, or paste it on your other devices. Clear the box when done.'); };
  $('#dkDel').onclick = async () => { if (!(await sure('Remove the data key from this device? Sealed data will stop loading here until you paste the key again.'))) return; VAULT.setKey(''); dkMsg('Removed from this device.'); dkStat(); };
  $('#dkNew').onclick = async () => {
    if (VAULT.key() && !(await sure('This device already has a key. A new key replaces the robot\'s key too, and files sealed with the old key will need the old key. Continue?'))) return;
    if (!GH.ok()) return dkMsg('Connect GitHub above first (the token also needs "Secrets: Read and write") so the robot gets the key.');
    const k = VAULT.newKey();
    try { await ghSecret('DATA_KEY', k); } catch (e) { return dkMsg('Could not save the key to GitHub: ' + e.message + '. Nothing was changed.'); }
    VAULT.setKey(k); $('#dkIn').type = 'text'; $('#dkIn').value = k;
    dkMsg('Done. The robot seals everything on its next daily run. Save this key in your password manager now, then paste it on your other devices.'); dkStat();
  };
  $('#gSave').onclick = async () => { Object.assign(g, { owner: $('#gOwner').value.trim().toLowerCase(), repo: $('#gRepo').value.trim().toLowerCase(), token: $('#gTok').value.trim(), auto: $('#gAuto').checked }); saveWS(false);
    try { const t = await GH.test(); GH.lastErr = t.ok ? null : t.msg; syncDot(); toast(t.msg, t.ok ? 2600 : 9000); if (t.ok) GH.pull(true); } catch (e) { toast('Could not reach GitHub'); } };
  $('#gPull').onclick = async () => { await GH.pull(); };
  dataSourcesCard().then(h => { const el = $('#dsCard'); if (el) el.innerHTML = h; });
  const safe = () => { const el = $('#sSafe'); if (!el) return; const last = g.lastSync ? new Date(g.lastSync).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : null;
    el.innerHTML = !GH.ok() ? '<span class="down">⚠ Not connected to GitHub — models and lists exist only on this device.</span> Connect above so they are backed up.' : GH.lastErr ? `<span class="down">⚠ Last upload failed (${esc(GH.lastErr)}).</span> Your changes are safe on this device and will retry automatically.` : WS.dirty ? '<span class="tag">Changes waiting to upload…</span>' : `<span class="up">✓ Backed up to GitHub</span>${last ? ' · last sync ' + esc(last) : ''}`;
    el.innerHTML += WSX.persisted === false ? '<br><span class="tiny muted">Tip: on iPhone, Share → Add to Home Screen so Safari never clears this app\'s storage.</span>' : ''; };
  safe();
  $$('[data-restore]').forEach(b => b.onclick = async () => { const h = LS.get('dmwp:wshist', [])[+b.dataset.restore]; if (h && await sure(`Restore the version from ${new Date(h.at).toLocaleString()}? Your current version is saved to the history first.`)) { WSX.restore(h.data); toast('Restored'); vSettings(); } });
  $('#sHdr').onchange = e => { LS.set('dmwp:hdrpos', e.target.value); hdrSide(); toast('Header buttons moved'); };
  $('#sTz').onchange = e => { LS.set('dmwp:tz', e.target.value); toast('Time zone saved — reloading'); setTimeout(() => location.reload(), 400); };
  $$('#sTheme button').forEach(b => b.onclick = () => { WS.settings.theme = b.dataset.k; WS.settings.themePicked = b.dataset.k !== 'auto'; saveWS(false); applyTheme(); vSettings(); });
  $('#sExp').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(GH.payload(), null, 1)], { type: 'application/json' })); a.download = 'research-terminal-workspace.json'; a.click(); };
  $('#sImp').onchange = async e => { try { const js = JSON.parse(await e.target.files[0].text()); if (!Array.isArray(js.models) || !Array.isArray(js.watchlists)) throw 0; WSX.restore(js); toast('Imported — previous version kept in history'); vSettings(); } catch (err) { toast('Could not read that file'); } };
  $('#sReset').onclick = async () => { if (await sure('Replace your models and watchlists with the samples?')) { WSX.restore(JSON.parse(JSON.stringify(DEFAULT_WS))); toast('Reset — previous version kept in history'); vSettings(); } };
}
/* Theme: 'auto' follows the device's light/dark setting. Devices that never picked a theme get 'auto' (the old default was
   'light', which made phones in dark mode force-darken the light page — washed-out numbers on colored cells). */
function themeNow() { const t = WS.settings.theme; if (t === 'dark' || (t === 'light' && WS.settings.themePicked)) return t; return window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; }
function applyTheme() {
  const t = themeNow(), el = document.documentElement; el.dataset.theme = t; el.style.colorScheme = t;
  if (!applyTheme._mq && window.matchMedia) { applyTheme._mq = matchMedia('(prefers-color-scheme: dark)'); const f = () => { if (themeNow() !== el.dataset.theme) { applyTheme(); if (typeof route === 'function') try { route(); } catch (e) { } } }; applyTheme._mq.addEventListener ? applyTheme._mq.addEventListener('change', f) : applyTheme._mq.addListener(f); }
}
