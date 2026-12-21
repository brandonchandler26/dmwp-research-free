/* ===== ETF screener: a screen (filters = which funds qualify) and a view (columns = what you see) are kept apart,
   so any screen can be seen through any view. Data: data/market/etf_screen.json (weekly robot: facts, classification,
   cap mix, style, risk), etf_perf.json (daily returns), etf_flowlog.json (daily estimated flows), screener.json (daily
   price, AUM, volume). ===== */
const ESF = [];   // field catalog: {k, l, g, ty, dir, h}
(() => {
  const add = (g, list) => list.forEach(([k, l, ty, dir, h]) => ESF.push({ k, l, g, ty, dir: dir || 0, h: h || '' }));
  add('Basics', [['t', 'Ticker', 'tk'], ['nm', 'Name', 'txt'], ['iss', 'Issuer', 'cat'], ['px', 'Price', 'px'], ['aum', 'AUM', 'usd', 0, 'Assets under management (daily, FMP)'],
    ['inc', 'Inception', 'date'], ['age', 'Age (yrs)', 'x1'], ['nh', 'Holdings', 'int']]);
  add('Classification', [['ac', 'Asset class', 'cat'], ['cat', 'FMP category', 'cat', 0, 'FMP\'s own fund category'], ['size', 'Size', 'cat', 0, 'Large / Mid / Small: the fund\'s asset-weighted median holding vs breakpoints from all U.S. stocks over $300M (large = biggest stocks making up 70% of total market cap, mid = next 20%)'],
    ['sty', 'Style', 'cat', 0, 'Value / Blend / Growth: style score 4+ points above 50 = Value, 4+ below = Growth'], ['vs', 'Style score', 'x1', 0, '50 = neutral; higher = more value. Each stock\'s earnings-yield and book-yield percentile among U.S. stocks of its own size class, minus that class\'s cap-weighted average, weighted by holdings'],
    ['box', 'Style box', 'cat'], ['reg', 'Region', 'cat'], ['ctry', 'Top country', 'cat'], ['ctryw', 'Top country %', 'w1'], ['us', 'U.S. %', 'w1'], ['dev', 'Developed ex-U.S. %', 'w1'], ['em', 'Emerging %', 'w1'],
    ['theme', 'Theme', 'cat', 0, 'From the fund name'], ['fac', 'Factor', 'cat', 0, 'From the fund name'], ['btype', 'Bond type', 'cat'], ['bcred', 'Credit', 'cat'], ['bmat', 'Maturity', 'cat'], ['comm', 'Commodity', 'cat']]);
  add('Structure', [['act', 'Management', 'cat'], ['idx', 'Index provider', 'cat'], ['wt', 'Weighting', 'cat'], ['levL', 'Leverage', 'cat'], ['buf', 'Buffer / defined outcome', 'bool'],
    ['opt', 'Option income', 'bool'], ['etn', 'ETN', 'bool'], ['hdg', 'Currency hedged', 'bool']]);
  add('Cost & trading', [['er', 'Expense ratio', 'er', -1], ['avgVol', 'Avg volume', 'int', 1], ['dvol', 'Avg $ volume', 'usd', 1], ['prem', 'Premium / discount', 'ret', 0, 'Price vs latest NAV FMP reports (only when the NAV is under a week old)'],
    ['fl1w', 'Flow 1W', 'usdM', 1, 'Estimated: daily AUM change minus price change, summed'], ['fl1m', 'Flow 1M', 'usdM', 1], ['fl3m', 'Flow 3M', 'usdM', 1], ['fl1y', 'Flow 1Y', 'usdM', 1]]);
  add('Performance', [['r1d', '1D', 'ret', 1], ['r1w', '1W', 'ret', 1], ['r1m', '1M', 'ret', 1], ['r3m', '3M', 'ret', 1], ['r6m', '6M', 'ret', 1], ['ytd', 'YTD', 'ret', 1], ['r1y', '1Y', 'ret', 1],
    ['r3y', '3Y ann.', 'ret', 1], ['r5y', '5Y ann.', 'ret', 1], ['r10y', '10Y ann.', 'ret', 1], ['cy0', 'Year −5', 'ret', 1], ['cy1', 'Year −4', 'ret', 1], ['cy2', 'Year −3', 'ret', 1], ['cy3', 'Year −2', 'ret', 1], ['cy4', 'Last year', 'ret', 1],
    ['hi52', 'From 52W high', 'ret', 1], ['lo52', 'From 52W low', 'ret', 0], ['s50', 'vs 50-day avg', 'ret', 0], ['s200', 'vs 200-day avg', 'ret', 0]]);
  const R = [['ann', 'Return ann.', 'ret', 1], ['sd', 'Std dev', 'w', -1], ['dd', 'Downside dev', 'w', -1], ['sharpe', 'Sharpe', 'x', 1], ['sortino', 'Sortino', 'x', 1], ['treynor', 'Treynor', 'x', 1],
    ['alpha', 'Alpha', 'ret', 1], ['beta', 'Beta', 'x', 0], ['r2', 'R²', 'w1', 0], ['te', 'Tracking error', 'w', 0], ['ir', 'Info ratio', 'x', 1], ['upc', 'Up capture', 'w1', 1], ['dnc', 'Down capture', 'w1', -1],
    ['mdd', 'Max drawdown', 'ret', 1], ['rec', 'Recovery (days)', 'rec', -1], ['calmar', 'Calmar', 'x', 1], ['skew', 'Skewness', 'x', 1], ['kurt', 'Excess kurtosis', 'x', -1], ['var', 'VaR 95% (mo)', 'ret', 1], ['cvar', 'CVaR 95% (mo)', 'ret', 1],
    ['cspy', 'Corr. to SPY', 'x', 0], ['cagg', 'Corr. to AGG', 'x', 0]];
  const LONG = ['ann', 'sd', 'sharpe', 'sortino', 'alpha', 'beta', 'r2', 'upc', 'dnc', 'mdd', 'skew', 'kurt'];
  add('Risk 3Y', R.map(([k, l, ty, dir]) => [k + '3', l + ' 3Y', ty, dir]).concat([['bm', 'Benchmark', 'cat', 0, 'AGG for bond funds, ACWX for non-U.S. equity, SPY otherwise']]));
  add('Risk 5Y', R.filter(r => LONG.includes(r[0])).map(([k, l, ty, dir]) => [k + '5', l + ' 5Y', ty, dir]));
  add('Risk 10Y', R.filter(r => LONG.includes(r[0])).map(([k, l, ty, dir]) => [k + '10', l + ' 10Y', ty, dir]));
  add('Income', [['yld', 'Yield (TTM)', 'w', 1], ['dttm', 'Distributions TTM ($/sh)', 'px'], ['freq', 'Frequency', 'cat'], ['dg', 'Distribution growth 1Y', 'ret', 1]]);
  add('Cap mix', [['capbar', 'Cap mix', 'bar'], ['wmed', 'Median holding cap', 'usd'], ['cm_mega', 'Mega %', 'w1'], ['cm_large', 'Large %', 'w1'], ['cm_mid', 'Mid %', 'w1'], ['cm_small', 'Small %', 'w1'], ['cm_micro', 'Micro %', 'w1'],
    ['a_mega', 'AUM in mega', 'usd'], ['a_large', 'AUM in large', 'usd'], ['a_mid', 'AUM in mid', 'usd'], ['a_small', 'AUM in small', 'usd'], ['a_micro', 'AUM in micro', 'usd'], ['capCov', 'Stocks matched %', 'w1']]);
  add('Holdings & sectors', [['top10', 'Top-10 weight', 'w1', 0], ['topT', 'Top holdings', 'txt']]);
  ['Technology', 'Healthcare', 'Financial Services', 'Consumer Cyclical', 'Communication Services', 'Industrials', 'Consumer Defensive', 'Energy', 'Utilities', 'Real Estate', 'Basic Materials']
    .forEach((s, i) => ESF.push({ k: 'sec' + i, l: s + ' %', g: 'Holdings & sectors', ty: 'w1', dir: 0, h: '' }));
})();
const ESK = Object.fromEntries(ESF.map(f => [f.k, f]));
const ES_VIEWS = [
  { id: 'ov', name: 'Overview', cols: ['t', 'nm', 'iss', 'ac', 'size', 'sty', 'reg', 'er', 'aum', 'yld', 'ytd', 'r1y', 'sd3'] },
  { id: 'perf', name: 'Performance', cols: ['t', 'nm', 'r1d', 'r1w', 'r1m', 'r3m', 'ytd', 'r1y', 'r3y', 'r5y', 'r10y', 'cy4', 'cy3', 'cy2'] },
  { id: 'risk', name: 'Risk', cols: ['t', 'nm', 'sd3', 'dd3', 'sharpe3', 'sortino3', 'beta3', 'r23', 'alpha3', 'upc3', 'dnc3', 'mdd3', 'skew3', 'kurt3', 'var3', 'cvar3', 'bm'] },
  { id: 'cost', name: 'Cost & trading', cols: ['t', 'nm', 'er', 'aum', 'avgVol', 'dvol', 'prem', 'fl1w', 'fl1m', 'fl3m', 'age'] },
  { id: 'inc', name: 'Income', cols: ['t', 'nm', 'yld', 'freq', 'dg', 'dttm', 'px', 'ac'] },
  { id: 'cap', name: 'Cap mix', cols: ['t', 'nm', 'aum', 'capbar', 'size', 'wmed', 'cm_mega', 'cm_large', 'cm_mid', 'cm_small', 'a_mega', 'a_large', 'a_mid', 'a_small'] },
  { id: 'hold', name: 'Holdings & sectors', cols: ['t', 'nm', 'nh', 'top10', 'topT', 'sec0', 'sec1', 'sec2', 'sec3', 'sec4', 'sec5', 'sec6', 'sec7'] },
  { id: 'bond', name: 'Bonds', cols: ['t', 'nm', 'btype', 'bcred', 'bmat', 'er', 'yld', 'r1y', 'sd3', 'cagg3', 'aum'] },
  { id: 'str', name: 'Structure', cols: ['t', 'nm', 'act', 'idx', 'wt', 'fac', 'theme', 'levL', 'buf', 'opt', 'etn', 'hdg', 'inc'] },
];
const ES_QUICK = [['ac', 'Asset class'], ['size', 'Size'], ['sty', 'Style'], ['reg', 'Region'], ['iss', 'Issuer']];
const ES = { rows: null, at: null };

function esFmt(f, v, r) {
  if (f.ty === 'bar') return esCapBar(r);
  if (v === null || v === undefined || v === '') return '—';
  switch (f.ty) {
    case 'tk': return `<a class="tk" href="#/funds/${encodeURIComponent(v)}">${esc(v)}</a>`;
    case 'txt': return `<span title="${esc(v)}">${esc(String(v).slice(0, 44))}</span>`;
    case 'cat': case 'date': return esc(v);
    case 'bool': return v ? 'Yes' : 'No';
    case 'usd': return usdB(v);
    case 'usdM': return isNum(v) ? (v < 0 ? '−' : '') + '$' + fmt.big(Math.abs(v) * 1e6) : '—';
    case 'px': return fmt.p(v);
    case 'int': return isNum(v) ? Math.round(v).toLocaleString() : '—';
    case 'er': return isNum(v) ? v.toFixed(2) + '%' : '—';
    case 'ret': return `<span class="${cls(v)}">${pctS(v)}</span>`;
    case 'w': return fmt.w(v, 2);
    case 'w1': return fmt.w(v, 1);
    case 'x1': return fmt.x(v, 1);
    case 'rec': return v < 0 ? 'not yet' : String(v);
    default: return fmt.x(v, 2);
  }
}
const esNum = f => !['tk', 'txt', 'cat', 'date', 'bool', 'bar'].includes(f.ty);
function esCapBar(r) {
  const parts = [['cm_mega', '#00205B'], ['cm_large', '#3D5A99'], ['cm_mid', '#D4AF37'], ['cm_small', '#2E5941'], ['cm_micro', '#9AA3B2']];
  if (!isNum(r.cm_mega)) return '—';
  return `<span class="esbar" title="${parts.map(([k]) => ESK[k].l.replace(' %', '') + ' ' + fmt.w(r[k], 0)).join(' · ')}">${parts.map(([k, c]) => `<i style="width:${Math.max(0, r[k] || 0).toFixed(1)}%;background:${c}"></i>`).join('')}</span>`;
}

async function esLoad(S) {
  const [E, P, FL] = await Promise.all([dataFile('data/market/etf_screen.json'), dataFile('data/market/etf_perf.json'), dataFile('data/market/etf_flowlog.json')]);
  const base = new Map();
  for (const r of S.rows) if (r[10] === 'E') base.set(r[0], { t: r[0], nm: r[1], aum: r[2], beta: r[5], px: r[6], div: r[7], avgVol: r[8] });
  const sat = S.at ? S.at.slice(0, 10) : null;
  if (E) for (const a of E.rows) {
    const o = Object.fromEntries(E.cols.map((c, i) => [c, a[i]]));
    const b = base.get(o.t) || { t: o.t };
    for (const [k, v] of Object.entries(o)) if (v !== null && v !== undefined && !(k in b && b[k] !== null && ['aum', 'px', 'nm'].includes(k))) b[k] = v;
    base.set(o.t, b);
  }
  if (P) { for (const a of P.rows) { const b = base.get(a[0]); if (!b) continue; const o = Object.fromEntries(P.cols.map((c, i) => [c, a[i]])); if (!b.asOf || o.asOf >= b.asOf) Object.assign(b, o); } }
  const flow = esFlows(FL);
  const ia = E ? E.cols.indexOf('asOf') : -1, ar = ia >= 0 ? E.rows.find(r => r[ia]) : null;
  const yr = ar ? +String(ar[ia]).slice(0, 4) : new Date().getFullYear();
  ['cy0', 'cy1', 'cy2', 'cy3', 'cy4'].forEach((k, i) => { ESK[k].l = String(yr - 5 + i); });
  const now = Date.now();
  for (const r of base.values()) {
    if (Array.isArray(r.cy)) r.cy.forEach((v, i) => r['cy' + i] = v);
    if (Array.isArray(r.sec)) r.sec.forEach((v, i) => r['sec' + i] = v);
    r.age = r.inc ? (now - Date.parse(r.inc)) / 3.156e10 : null;
    r.yld = r.px && isNum(r.dttm) ? r.dttm / r.px * 100 : r.px && r.div ? r.div / r.px * 100 : null;
    r.dvol = r.px && r.avgVol ? r.px * r.avgVol : null;
    r.prem = r.nav && r.px && r.navd && sat && Math.abs(Date.parse(sat) - Date.parse(r.navd)) < 6 * 864e5 ? (r.px / r.nav - 1) * 100 : null;
    for (const b of ['mega', 'large', 'mid', 'small', 'micro']) r['a_' + b] = isNum(r['cm_' + b]) && r.aum ? r.aum * r['cm_' + b] / 100 : null;
    r.levL = isNum(r.lev) ? (r.lev > 0 ? r.lev + 'x' : '−' + Math.abs(r.lev) + 'x (inverse)') : (E ? '1x (none)' : null);
    r.box = r.size && r.sty ? r.size + ' ' + r.sty.toLowerCase() : null;
    const f = flow[r.t]; if (f) Object.assign(r, f);
  }
  ES.rows = [...base.values()].sort((a, b) => (b.aum || 0) - (a.aum || 0));
  ES.meta = { E: E ? E.at : null, P: P ? P.at : null, FL: FL ? FL.start : null, ref: E && E.ref };
  return ES.rows;
}
function esFlows(FL) {
  const out = {};
  if (!FL || !FL.days) return out;
  const days = FL.days, sum = (n, t) => days.slice(-n).reduce((a, d) => a + (d[1][t] || 0), 0);
  const tick = new Set(); days.forEach(d => Object.keys(d[1]).forEach(t => tick.add(t)));
  const snapAt = mo => { const cut = new Date(Date.now() - mo * 30.44 * 864e5).toISOString().slice(0, 10); const s = (FL.snaps || []).filter(x => x.d <= cut).pop(); return s; };
  const s3 = snapAt(3), s12 = snapAt(12);
  for (const t of tick) {
    out[t] = { fl1w: days.length >= 5 ? sum(5, t) : null, fl1m: days.length >= 21 ? sum(21, t) : null,
      fl3m: s3 && FL.cum ? (FL.cum[t] || 0) - (s3.cum[t] || 0) : null, fl1y: s12 && FL.cum ? (FL.cum[t] || 0) - (s12.cum[t] || 0) : null };
  }
  return out;
}

/* ---------------- state ---------------- */
function esState() {
  return Object.assign({ f: {}, q: '', view: 'ov', cols: ES_VIEWS[0].cols.slice(), sort: 'aum', dir: -1, shade: true, only: false, holds: '' }, LS.get('dmwp:es', {}));
}
const esSave = st => LS.set('dmwp:es', st);
const esViews = () => LS.get('dmwp:esviews', []);
function esEnc(st) { const o = { f: st.f, q: st.q, cols: st.cols, sort: st.sort, dir: st.dir, holds: st.holds }; return btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function esDec(s) { try { return JSON.parse(decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))))); } catch (e) { return null; } }

function esFilter(rows, st, skip) {
  const q = (st.q || '').trim().toLowerCase();
  return rows.filter(r => {
    if (q && !`${r.t} ${r.nm || ''} ${r.iss || ''} ${r.theme || ''}`.toLowerCase().includes(q)) return false;
    for (const [k, c] of Object.entries(st.f)) {
      if (k === skip) continue;
      const v = r[k];
      if (c.in) { const vv = ESK[k] && ESK[k].ty === 'bool' ? (v ? 'Yes' : 'No') : (v ?? '—'); if (!c.in.includes(String(vv))) return false; }
      else { if (!isNum(v)) return false; if (c.min !== '' && c.min !== undefined && v < +c.min) return false; if (c.max !== '' && c.max !== undefined && v > +c.max) return false; }
    }
    if (st.holds && ES.hx && !(r.t in ES.hx)) return false;
    return true;
  });
}

/* ---------------- page ---------------- */
async function vEtfScreen(el, S, arg) {
  el.innerHTML = '<p class="muted small">Loading ETF data…</p>';
  const rows = ES.rows && ES.src === S.at ? ES.rows : await esLoad(S); ES.src = S.at;
  const st = esState();
  if (arg) { const d = esDec(arg); if (d) { Object.assign(st, d, { view: 'link' }); esSave(st); } }
  if (st.holds && !ES.hx) await esHolds(st.holds);
  const SEL = new Set(LS.get('dmwp:essel', []));
  const saveSel = () => LS.set('dmwp:essel', [...SEL]);
  let shown = 200;
  const draw = () => {
    esSave(st);
    let cur = esFilter(rows, st);
    if (st.only) cur = cur.filter(r => SEL.has(r.t));
    const sf = ESK[st.sort] || (st.sort === 'hx' ? { ty: 'w' } : ESK.aum);
    const key = st.sort === 'capbar' ? (r => isNum(r.cm_mega) ? r.cm_mega + r.cm_large : null) : (r => st.sort === 'hx' ? (ES.hx || {})[r.t] : r[st.sort]);
    cur.sort((a, b) => { const x = key(a), y = key(b), ex = x === null || x === undefined, ey = y === null || y === undefined; if (ex !== ey) return ex ? 1 : -1; return (typeof x === 'string' || typeof y === 'string' ? String(x).localeCompare(String(y)) : x - y) * st.dir; });
    const cols = st.cols.filter(k => ESK[k]).concat(st.holds && ES.hx ? ['hx'] : []);
    const fdef = k => k === 'hx' ? { k: 'hx', l: `Weight in ${st.holds}`, ty: 'w', dir: 1 } : ESK[k];
    // percentile shading within the current results
    const rank = {};
    if (st.shade) for (const k of cols) { const f = fdef(k); if (!esNum(f) || !f.dir) continue; const vs = cur.map(r => k === 'hx' ? ES.hx[r.t] : r[k]).filter(isNum).sort((a, b) => a - b); if (vs.length >= 5) rank[k] = vs; }
    const shade = (k, v) => { const vs = rank[k]; if (!vs || !isNum(v)) return ''; const p = (bisectL(vs, v) + 0.5) / vs.length, g = fdef(k).dir > 0 ? p : 1 - p; return g >= 0.8 ? 'esg' : g <= 0.2 ? 'esr' : ''; };
    const med = k => { const f = fdef(k); if (!esNum(f) || f.ty === 'bar') return ''; const vs = cur.map(r => k === 'hx' ? ES.hx[r.t] : r[k]).filter(isNum).sort((a, b) => a - b); if (!vs.length) return '—'; const m = vs.length % 2 ? vs[(vs.length - 1) / 2] : (vs[vs.length / 2 - 1] + vs[vs.length / 2]) / 2; return esFmt(f, m, {}); };
    const allSel = cur.length && cur.every(r => SEL.has(r.t)), someSel = cur.some(r => SEL.has(r.t));
    const views = [...ES_VIEWS, ...esViews()];
    const chips = Object.entries(st.f).map(([k, c]) => `<span class="chip on" data-edit="${esc(k)}">${esc((ESK[k] || {}).l || k)}: ${esc(c.in ? (c.in.length > 2 ? c.in.slice(0, 2).join(', ') + ` +${c.in.length - 2}` : c.in.join(', ')) : [c.min !== '' && c.min !== undefined ? '≥ ' + c.min : '', c.max !== '' && c.max !== undefined ? '≤ ' + c.max : ''].filter(Boolean).join(' '))}<span class="x" data-rmf="${esc(k)}">✕</span></span>`).join('')
      + (st.holds ? `<span class="chip on">Holds ${esc(st.holds)}<span class="x" data-rmh="1">✕</span></span>` : '');
    el.innerHTML = `
      <div class="row" style="gap:6px;flex-wrap:wrap"><input class="in" id="esQ" placeholder="Name, ticker, issuer, theme" value="${esc(st.q)}" style="width:200px">
        ${ES_QUICK.map(([k, l]) => `<button class="btn sm" data-quick="${k}">${l} ▾</button>`).join('')}<button class="btn sm" id="esAdd">+ Filter</button>${Object.keys(st.f).length || st.holds || st.q ? '<button class="btn sm" id="esClr">Clear all</button>' : ''}</div>
      ${chips ? `<div class="row" style="gap:6px;margin-top:8px;flex-wrap:wrap">${chips}</div>` : ''}
      <div class="row" style="gap:6px;margin-top:10px;flex-wrap:wrap;align-items:center"><span class="tiny muted">View</span>
        ${views.map(v => `<span class="chip ${st.view === v.id ? 'on' : ''}" data-view="${esc(v.id)}">${esc(v.name)}${v.mine ? `<span class="x" data-delv="${esc(v.id)}">✕</span>` : ''}</span>`).join('')}
        <button class="btn sm" id="esCols">☰ Columns</button></div>
      <div class="row between" style="margin-top:10px;align-items:center;flex-wrap:wrap;gap:6px"><span class="small"><b>${cur.length.toLocaleString()}</b> <span class="muted">of ${rows.length.toLocaleString()} ETFs</span></span>
        <span class="row" style="gap:4px"><button class="tkb" id="esShade">${st.shade ? '◐ Shading on' : '◑ Shading off'}</button><button class="tkb" id="esLink">⧉ Link</button></span></div>
      <div class="esbar2" id="esSelBar"><span class="small"><b>${SEL.size}</b> selected</span>
        <button class="tkb" data-ex="csv" data-dl="esT">⤓ CSV</button><button class="tkb" data-ex="tsv">⤓ TSV</button><button class="tkb" data-ex="copy">⧉ Copy</button>
        <button class="tkb" id="esCmp">⇄ Compare</button><button class="tkb" id="esOnly">${st.only ? '☑ Only selected' : '☐ Only selected'}</button>${SEL.size ? '<button class="tkb" id="esSelClr">Clear</button>' : ''}
        <span class="tiny muted">${SEL.size ? 'Exports the selected funds' : 'Nothing selected: exports all matches'}</span></div>
      <div class="tbl-wrap" style="margin-top:6px"><table class="t est nosort" id="esT"><tr><th class="l esc"><input type="checkbox" id="esAll" aria-label="Select all matches" ${allSel ? 'checked' : ''}></th>
        ${cols.map((k, i) => { const f = fdef(k); return `<th class="${i < 2 || !esNum(f) ? 'l' : ''} ${i === 0 ? 'esk' : ''}" title="${esc(f.h || '')}"><span data-sort="${esc(k)}">${esc(f.l)}${st.sort === k ? (st.dir > 0 ? ' ▲' : ' ▼') : ''}</span>${f.ty !== 'tk' ? `<span class="esm" data-menu="${esc(k)}">⋯</span>` : ''}</th>`; }).join('')}</tr>
        <tr class="esmed"><td class="esc"></td>${cols.map((k, i) => `<td class="${i === 0 ? 'l esk' : ''}">${i === 0 ? 'Median' : med(k)}</td>`).join('')}</tr>
        ${cur.slice(0, shown).map(r => `<tr><td class="l esc"><input type="checkbox" data-sel="${esc(r.t)}" ${SEL.has(r.t) ? 'checked' : ''} aria-label="Select ${esc(r.t)}"></td>${cols.map((k, i) => { const f = fdef(k), v = k === 'hx' ? ES.hx[r.t] : r[k]; return `<td class="${i === 0 ? 'l esk' : !esNum(f) ? 'txt l' + (f.ty === 'txt' ? ' esn' : '') : shade(k, v)}">${esFmt(f, v, r)}</td>`; }).join('')}</tr>`).join('')}
      </table></div>
      ${cur.length > shown ? `<p><button class="btn sm" id="esMore">Show ${Math.min(200, cur.length - shown)} more</button> <span class="tiny muted">Sorting, selection and export cover all ${cur.length.toLocaleString()} matches.</span></p>` : ''}
      <p class="tiny muted" style="margin-top:8px">${ES.meta.E ? `Fund data ${esc(new Date(ES.meta.E).toLocaleDateString())} (weekly)` : 'Fund details (classification, cap mix, risk) arrive after the first weekly robot run; until then only price, AUM and volume show.'}${ES.meta.P ? ` · returns ${esc(new Date(ES.meta.P).toLocaleDateString())}` : ''}${ES.meta.FL ? ` · flows estimated since ${esc(dshort(ES.meta.FL))}` : ''} · FMP.
        Risk uses monthly total returns over completed months; risk-free = BIL. Shading compares each fund with the other matches (top fifth green, bottom fifth red, where higher or lower is better). Classification of themes, bond type and structure comes from fund names and descriptions.</p>`;
    const T = $('#esT', el);
    const all = $('#esAll', el); if (all) all.indeterminate = !allSel && someSel;
    all && (all.onchange = () => { if (allSel) cur.forEach(r => SEL.delete(r.t)); else cur.forEach(r => SEL.add(r.t)); saveSel(); draw(); });
    T.onchange = e => { const t = e.target.dataset.sel; if (!t) return; e.target.checked ? SEL.add(t) : SEL.delete(t); saveSel(); draw(); };
    T.querySelectorAll('[data-sort]').forEach(s => s.onclick = () => { const k = s.dataset.sort; if (st.sort === k) st.dir *= -1; else { st.sort = k; st.dir = esNum(fdef(k)) ? -1 : 1; } draw(); });
    T.querySelectorAll('[data-menu]').forEach(s => s.onclick = e => { e.stopPropagation(); esColMenu(s.dataset.menu, st, cur, draw); });
    $('#esQ', el).oninput = debounce(() => { st.q = $('#esQ', el).value; shown = 200; draw(); const q = $('#esQ', el); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }, 300);
    el.querySelectorAll('[data-quick]').forEach(b => b.onclick = () => esCatDialog(b.dataset.quick, st, rows, () => { shown = 200; draw(); }));
    $('#esAdd', el).onclick = () => esAddDialog(st, rows, () => { shown = 200; draw(); });
    $('#esClr', el) && ($('#esClr', el).onclick = () => { st.f = {}; st.q = ''; st.holds = ''; ES.hx = null; draw(); });
    el.querySelectorAll('[data-rmf]').forEach(x => x.onclick = e => { e.stopPropagation(); delete st.f[x.dataset.rmf]; draw(); });
    el.querySelectorAll('[data-edit]').forEach(x => x.onclick = () => { const k = x.dataset.edit; (ESK[k] && !esNum(ESK[k])) ? esCatDialog(k, st, rows, draw) : esRangeDialog(k, st, cur, draw); });
    el.querySelectorAll('[data-rmh]').forEach(x => x.onclick = () => { st.holds = ''; ES.hx = null; draw(); });
    el.querySelectorAll('[data-view]').forEach(x => x.onclick = e => { if (e.target.dataset.delv) return; const v = views.find(v => v.id === x.dataset.view); if (v) { st.view = v.id; st.cols = v.cols.slice(); draw(); } });
    el.querySelectorAll('[data-delv]').forEach(x => x.onclick = async e => { e.stopPropagation(); if (!(await sure('Delete this saved view?'))) return; LS.set('dmwp:esviews', esViews().filter(v => v.id !== x.dataset.delv)); if (st.view === x.dataset.delv) st.view = ''; draw(); });
    $('#esCols', el).onclick = () => esColPicker(st, draw);
    $('#esShade', el).onclick = () => { st.shade = !st.shade; draw(); };
    $('#esLink', el).onclick = async () => { const u = location.href.split('#')[0] + '#/screener/etf/' + esEnc(st); try { await navigator.clipboard.writeText(u); toast('Link to this screen and view copied'); } catch (e) { await ask('Copy this link', u); } };
    el.querySelectorAll('[data-ex]').forEach(b => b.onclick = async () => {
      const list = SEL.size ? rows.filter(r => SEL.has(r.t)) : cur;
      const order = new Map(cur.map((r, i) => [r.t, i])); list.sort((a, b) => (order.has(a.t) ? order.get(a.t) : 1e9) - (order.has(b.t) ? order.get(b.t) : 1e9));
      const ex = cols.filter(k => k !== 'capbar'); if (cols.includes('capbar')) ex.push('cm_mega', 'cm_large', 'cm_mid', 'cm_small', 'cm_micro');
      const head = ex.map(k => fdef(k).l);
      const val = (r, k) => { const v = k === 'hx' ? ES.hx[r.t] : r[k]; const f = fdef(k); return v === null || v === undefined ? '' : f.ty === 'bool' ? (v ? 'Yes' : 'No') : isNum(v) ? String(Math.round(v * 1e4) / 1e4) : String(v); };
      const data = [head, ...list.map(r => ex.map(k => val(r, k)))];
      const name = `ETF-screen-${ymd(new Date())}`;
      if (b.dataset.ex === 'copy') { try { await navigator.clipboard.writeText(TK.tsv(data)); toast(`Copied ${list.length} funds — paste into Excel`); } catch (e) { esDownload(name + '.tsv', TK.tsv(data), 'text/tab-separated-values'); } }
      else if (b.dataset.ex === 'tsv') esDownload(name + '.tsv', TK.tsv(data), 'text/tab-separated-values');
      else esDownload(name + '.csv', TK.csv(data), 'text/csv');
    });
    $('#esCmp', el).onclick = () => { const l = [...SEL].slice(0, 6); if (l.length < 2) return toast('Select 2 to 6 funds to compare'); if (SEL.size > 6) toast('Comparing the first 6 selected'); nav('#/funds/compare/' + encodeURIComponent(l.join(','))); };
    $('#esOnly', el).onclick = () => { st.only = !st.only; draw(); };
    $('#esSelClr', el) && ($('#esSelClr', el).onclick = () => { SEL.clear(); saveSel(); draw(); });
    $('#esMore', el) && ($('#esMore', el).onclick = () => { shown += 200; draw(); });
  };
  draw();
}
function bisectL(a, v) { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < v) lo = m + 1; else hi = m; } return lo; }
function esDownload(name, txt, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); }
async function esHolds(sym) {
  ES.hx = null;
  if (!FMPX.on()) { toast('"Holds a stock" needs your FMP key in Settings'); return false; }
  const got = await FMPX.get('etf/asset-exposure', { symbol: sym }, 3600e3);
  ES.hx = {}; (got || []).forEach(r => { if (r.symbol && !/\./.test(r.symbol)) ES.hx[r.symbol] = Math.max(ES.hx[r.symbol] || 0, esPct(r.weightPercentage)); });
  return true;
}
const esPct = v => { const x = typeof v === 'string' ? parseFloat(v.replace('%', '')) : v; return isNum(x) ? x : null; };

/* ---------------- dialogs ---------------- */
function esModal(html) {
  const o = document.createElement('div'); o.className = 'modal';
  o.innerHTML = `<div class="mbox wide esmod">${html}</div>`;
  document.body.appendChild(o);
  const close = () => o.remove();
  o.onclick = e => { if (e.target === o) close(); };
  o.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  return { o, close };
}
function esCatDialog(k, st, rows, done) {
  const f = ESK[k]; const base = esFilter(rows, st, k);
  const cnt = new Map(); base.forEach(r => { const v = f.ty === 'bool' ? (r[k] ? 'Yes' : 'No') : (r[k] ?? '—'); cnt.set(String(v), (cnt.get(String(v)) || 0) + 1); });
  const sel = new Set((st.f[k] && st.f[k].in) || []);
  const vals = [...cnt.entries()].sort((a, b) => k === 'size' ? ['Large', 'Mid', 'Small', '—'].indexOf(a[0]) - ['Large', 'Mid', 'Small', '—'].indexOf(b[0]) : b[1] - a[1]);
  const M = esModal(`<div class="row between"><h3 style="margin:0">${esc(f.l)}</h3><span class="tiny muted">counts within your other filters</span></div>
    ${vals.length > 12 ? '<input class="in" id="ecQ" placeholder="Search" style="width:100%;margin:8px 0">' : ''}
    ${f.h ? `<p class="tiny muted">${esc(f.h)}</p>` : ''}<div class="eslist" id="ecL">${vals.map(([v, n]) => `<label class="esopt"><input type="checkbox" value="${esc(v)}" ${sel.has(v) ? 'checked' : ''}> ${esc(v)} <span class="muted tiny">${n.toLocaleString()}</span></label>`).join('')}</div>
    <div class="row" style="justify-content:flex-end;margin-top:12px;gap:6px"><button class="btn" id="ecNone">Clear</button><button class="btn" id="ecX">Cancel</button><button class="btn pri" id="ecOk">Apply</button></div>`);
  const q = $('#ecQ', M.o); if (q) { q.focus(); q.oninput = () => { const s = q.value.toLowerCase(); M.o.querySelectorAll('.esopt').forEach(l => l.style.display = l.textContent.toLowerCase().includes(s) ? '' : 'none'); }; }
  $('#ecX', M.o).onclick = M.close;
  $('#ecNone', M.o).onclick = () => { delete st.f[k]; M.close(); done(); };
  $('#ecOk', M.o).onclick = () => { const v = [...M.o.querySelectorAll('#ecL input:checked')].map(i => i.value); if (v.length) st.f[k] = { in: v }; else delete st.f[k]; M.close(); done(); };
}
function esHist(vals) {
  if (vals.length < 3) return '';
  const s = vals.slice().sort((a, b) => a - b), lo = s[Math.floor(s.length * 0.02)], hi = s[Math.ceil(s.length * 0.98) - 1];
  if (!(hi > lo)) return '';
  const B = 24, bins = Array(B).fill(0); s.forEach(v => { if (v >= lo && v <= hi) bins[Math.min(B - 1, Math.floor((v - lo) / (hi - lo) * B))]++; });
  const mx = Math.max(...bins);
  return `<svg viewBox="0 0 240 60" style="width:100%;height:70px;margin:6px 0" role="img" aria-label="Distribution of values among current matches">${bins.map((n, i) => `<rect x="${i * 10 + 1}" y="${56 - n / mx * 52}" width="8" height="${n / mx * 52}" fill="var(--accent)" opacity=".75"/>`).join('')}<line x1="0" y1="56.5" x2="240" y2="56.5" stroke="var(--line)"/></svg>
    <div class="row between tiny muted"><span>${+lo.toPrecision(3)}</span><span>median ${+s[Math.floor(s.length / 2)].toPrecision(3)}</span><span>${+hi.toPrecision(3)}</span></div>`;
}
function esRangeDialog(k, st, cur, done) {
  const f = ESK[k]; const c = st.f[k] || {};
  const vals = cur.map(r => r[k]).filter(isNum);
  const unit = ['ret', 'w', 'w1', 'er'].includes(f.ty) ? ' (%)' : f.ty === 'usd' ? ' ($)' : f.ty === 'usdM' ? ' ($ millions)' : '';
  const M = esModal(`<h3 style="margin:0 0 4px">${esc(f.l)}${unit}</h3>${f.h ? `<p class="tiny muted" style="margin:0">${esc(f.h)}</p>` : ''}${esHist(vals)}
    <div class="row" style="gap:8px;margin-top:8px"><label class="small muted">At least<br><input class="in" id="erMin" type="number" step="any" value="${esc(c.min ?? '')}" style="width:130px"></label>
    <label class="small muted">At most<br><input class="in" id="erMax" type="number" step="any" value="${esc(c.max ?? '')}" style="width:130px"></label></div>
    ${f.ty === 'usd' ? '<p class="tiny muted">Dollars: 1e9 = $1B, 2e9 = $2B.</p>' : ''}
    <div class="row" style="justify-content:flex-end;margin-top:12px;gap:6px"><button class="btn" id="erNone">Remove</button><button class="btn" id="erX">Cancel</button><button class="btn pri" id="erOk">Apply</button></div>`);
  $('#erMin', M.o).focus();
  $('#erX', M.o).onclick = M.close;
  $('#erNone', M.o).onclick = () => { delete st.f[k]; M.close(); done(); };
  const ok = () => { const a = $('#erMin', M.o).value.trim(), b = $('#erMax', M.o).value.trim(); if (a === '' && b === '') delete st.f[k]; else st.f[k] = { min: a, max: b }; M.close(); done(); };
  $('#erOk', M.o).onclick = ok;
  M.o.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); });
}
function esAddDialog(st, rows, done) {
  const groups = [...new Set(ESF.map(f => f.g))];
  const M = esModal(`<h3 style="margin:0 0 8px">Add a filter</h3><input class="in" id="eaQ" placeholder="Search fields (e.g. sharpe, kurtosis, expense)" style="width:100%">
    <div class="eslist" id="eaL" style="margin-top:8px">${groups.map(g => `<div class="esgrp">${esc(g)}</div>${ESF.filter(f => f.g === g && !['tk', 'txt', 'bar'].includes(f.ty)).map(f => `<button class="esopt esbtn" data-k="${esc(f.k)}">${esc(f.l)}</button>`).join('')}`).join('')}
    <div class="esgrp">Holdings</div><button class="esopt esbtn" data-k="__holds">Holds a stock (live, FMP)</button></div>
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" id="eaX">Cancel</button></div>`);
  const q = $('#eaQ', M.o); q.focus();
  q.oninput = () => { const s = q.value.toLowerCase(); M.o.querySelectorAll('.esbtn').forEach(b => b.style.display = b.textContent.toLowerCase().includes(s) ? '' : 'none'); M.o.querySelectorAll('.esgrp').forEach(g => g.style.display = s ? 'none' : ''); };
  $('#eaX', M.o).onclick = M.close;
  M.o.querySelectorAll('.esbtn').forEach(b => b.onclick = async () => {
    M.close(); const k = b.dataset.k;
    if (k === '__holds') { const t = await ask('Ticker of the stock (e.g. NVDA)', st.holds || ''); if (!t) return; const T = t.trim().toUpperCase(); if (await esHolds(T)) { st.holds = T; done(); } return; }
    const cur = esFilter(rows, st, k);
    esNum(ESK[k]) ? esRangeDialog(k, st, cur, done) : esCatDialog(k, st, rows, done);
  });
}
function esColMenu(k, st, cur, draw) {
  const f = k === 'hx' ? { l: 'Holding weight', ty: 'w' } : ESK[k];
  const M = esModal(`<h3 style="margin:0 0 8px">${esc(f.l)}</h3>${f.h ? `<p class="tiny muted">${esc(f.h)}</p>` : ''}${esNum(f) && k !== 'hx' ? esHist(cur.map(r => r[k]).filter(isNum)) : ''}
    <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px"><button class="btn sm" data-a="up">Sort ▲</button><button class="btn sm" data-a="dn">Sort ▼</button>
    ${k !== 'hx' && f.ty !== 'bar' ? `<button class="btn sm" data-a="flt">Filter…</button>` : ''}${k !== 'hx' ? '<button class="btn sm" data-a="hide">Hide column</button>' : ''}<button class="btn sm" data-a="x">Close</button></div>`);
  M.o.querySelectorAll('[data-a]').forEach(b => b.onclick = () => {
    const a = b.dataset.a; M.close();
    if (a === 'up' || a === 'dn') { st.sort = k; st.dir = a === 'up' ? 1 : -1; draw(); }
    else if (a === 'flt') { esNum(f) ? esRangeDialog(k, st, cur, draw) : esCatDialog(k, st, ES.rows, draw); }
    else if (a === 'hide') { st.cols = st.cols.filter(c => c !== k); st.view = ''; draw(); }
  });
}
function esColPicker(st, draw) {
  let cols = st.cols.slice();
  const groups = [...new Set(ESF.map(f => f.g))];
  const M = esModal(`<div class="row between"><h3 style="margin:0">Columns</h3><span class="tiny muted">${ESF.length} fields</span></div>
    <div class="espick"><div><div class="tiny muted" style="margin:8px 0 4px">Showing, in order</div><div id="epOrd" class="eslist"></div></div>
    <div><input class="in" id="epQ" placeholder="Search fields" style="width:100%;margin:8px 0 4px"><div id="epAll" class="eslist"></div></div></div>
    <div class="row" style="justify-content:flex-end;margin-top:12px;gap:6px;flex-wrap:wrap"><button class="btn" id="epSave">Save as view…</button><button class="btn" id="epX">Cancel</button><button class="btn pri" id="epOk">Apply</button></div>`);
  const ord = () => { $('#epOrd', M.o).innerHTML = cols.map((k, i) => `<div class="esord"><span>${esc(ESK[k].l)}</span><span><button class="tkb" data-up="${i}" ${i ? '' : 'disabled'}>↑</button><button class="tkb" data-dn="${i}">↓</button>${k === 't' ? '' : `<button class="tkb" data-rm="${i}">✕</button>`}</span></div>`).join('');
    M.o.querySelectorAll('[data-up]').forEach(b => b.onclick = () => { const i = +b.dataset.up; if (i > 0) { [cols[i - 1], cols[i]] = [cols[i], cols[i - 1]]; ord(); } });
    M.o.querySelectorAll('[data-dn]').forEach(b => b.onclick = () => { const i = +b.dataset.dn; if (i < cols.length - 1) { [cols[i + 1], cols[i]] = [cols[i], cols[i + 1]]; ord(); } });
    M.o.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { cols.splice(+b.dataset.rm, 1); ord(); list(); }); };
  const list = () => { const s = ($('#epQ', M.o).value || '').toLowerCase();
    $('#epAll', M.o).innerHTML = groups.map(g => { const fs = ESF.filter(f => f.g === g && (!s || f.l.toLowerCase().includes(s))); if (!fs.length) return ''; const on = fs.filter(f => cols.includes(f.k)).length;
      return `<label class="esgrp"><input type="checkbox" data-g="${esc(g)}" ${on === fs.length ? 'checked' : ''}> ${esc(g)}</label>${fs.map(f => `<label class="esopt"><input type="checkbox" data-k="${esc(f.k)}" ${cols.includes(f.k) ? 'checked' : ''} ${f.k === 't' ? 'disabled' : ''}> ${esc(f.l)}</label>`).join('')}`; }).join('');
    M.o.querySelectorAll('#epAll [data-k]').forEach(c => c.onchange = () => { const k = c.dataset.k; if (c.checked) { if (!cols.includes(k)) cols.push(k); } else cols = cols.filter(x => x !== k); ord(); list(); });
    M.o.querySelectorAll('#epAll [data-g]').forEach(c => c.onchange = () => { const fs = ESF.filter(f => f.g === c.dataset.g && (!s || f.l.toLowerCase().includes(s))).map(f => f.k); if (c.checked) fs.forEach(k => { if (!cols.includes(k)) cols.push(k); }); else cols = cols.filter(k => k === 't' || !fs.includes(k)); ord(); list(); });
  };
  $('#epQ', M.o).oninput = list; ord(); list();
  const apply = () => { if (!cols.includes('t')) cols.unshift('t'); st.cols = cols; st.view = ''; };
  $('#epX', M.o).onclick = M.close;
  $('#epOk', M.o).onclick = () => { apply(); M.close(); draw(); };
  $('#epSave', M.o).onclick = async () => { const n = await ask('Name for this view'); if (!n) return; apply(); const id = 'v' + Date.now().toString(36); LS.set('dmwp:esviews', [...esViews(), { id, name: n.trim().slice(0, 30), cols: st.cols.slice(), mine: 1 }]); st.view = id; M.close(); draw(); };
}
