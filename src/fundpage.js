/* ===== Fund page: pick-your-sections layout =====
   Every section on the fund page is listed in "Customize page"; tick what to see (saved on this device).
   Sections that were already on the page are shown/hidden in place; the analytics sections below are built
   only when ticked. All analytics use total return (dividends reinvested) against the page's benchmark. */
const FSECS = [
  // id, group, title, built-in (existing card)?, default on
  ['facts', 'Overview', 'Key facts (type, family, expense ratio, assets…)', 1, 1],
  ['last', 'Overview', 'Latest distributions: dividend or interest, capital gain (short / long term)', 0, 1],
  ['trail', 'Performance', 'Trailing returns & 5-year chart', 1, 1],
  ['cal', 'Performance', 'Calendar-year returns since inception', 1, 1],
  ['growth', 'Performance', 'Growth of $10,000 vs benchmark', 0, 1],
  ['roll', 'Performance', 'Rolling returns (1, 3, 5 years)', 0, 1],
  ['monthly', 'Performance', 'Monthly returns grid (every month on record)', 0, 1],
  ['season', 'Performance', 'Seasonality: average return by month', 0, 1],
  ['risk', 'Risk', 'Risk & return statistics (Sharpe, Sortino, beta, capture…)', 0, 1],
  ['dd', 'Risk', 'Drawdowns: underwater chart & worst declines', 0, 1],
  ['corr', 'Risk', 'Correlation with major asset classes', 0, 1],
  ['val', 'Portfolio', 'Valuation & fundamentals vs benchmark', 0, 1],
  ['sector', 'Portfolio', 'Sector mix', 1, 1],
  ['deep', 'Portfolio', 'Concentration & countries', 1, 1],
  ['hold', 'Portfolio', 'Holdings', 1, 1],
  ['chg', 'Portfolio', 'Holdings changes', 1, 1],
  ['divs', 'Income & trading', 'Distribution history & yield', 0, 1],
  ['trade', 'Income & trading', 'Trading: price vs NAV, volume, liquidity', 0, 1],
];
const FSEC_NEW = ['last', 'growth', 'roll', 'monthly', 'season', 'risk', 'dd', 'corr', 'val', 'divs', 'trade'];
function fsecOn() { const s = LS.get('dmwp:fsecs', {}); return Object.fromEntries(FSECS.map(([id, , , , def]) => [id, s[id] ?? !!def])); }
function fundSecHTML() {   // placeholders for the analytics sections, in menu order
  return FSEC_NEW.filter(id => id !== 'last').map(id => { const f = FSECS.find(x => x[0] === id); return `<div class="card" data-fsec="${id}"><h2>${esc(fsecTitle(id))}</h2><div id="fs_${id}"><p class="muted small">Loading…</p></div></div>`; }).join('');
}
const fsecTitle = id => ({ last: 'Latest distributions', growth: 'Growth of $10,000', roll: 'Rolling returns', monthly: 'Monthly returns', season: 'Seasonality', risk: 'Risk & return', dd: 'Drawdowns', corr: 'Correlations', val: 'Valuation & fundamentals', divs: 'Distributions', trade: 'Trading & liquidity' }[id] || id);
function fundCustomize(t, m) {
  const on = fsecOn(), groups = [...new Set(FSECS.map(x => x[1]))];
  const o = document.createElement('div'); o.className = 'modal';
  o.innerHTML = `<div class="mbox"><div class="row between"><h3 style="margin:0">Customize the fund page</h3><button class="btn sm" data-x>✕</button></div>
    <p class="tiny muted">Tick what to show. Saved on this device; applies to every fund.</p>
    ${groups.map(g => `<p class="small" style="margin:10px 0 4px"><b>${esc(g)}</b></p>${FSECS.filter(x => x[1] === g).map(([id, , lab]) => `<label class="small" style="display:flex;gap:8px;align-items:center;padding:4px 0"><input type="checkbox" data-id="${id}" ${on[id] ? 'checked' : ''}> ${esc(lab)}</label>`).join('')}`).join('')}
    <div class="row" style="justify-content:space-between;margin-top:12px"><div class="row"><button class="btn sm" data-all>Show all</button><button class="btn sm" data-none>Hide all</button></div><button class="btn pri" data-x>Done</button></div></div>`;
  document.body.appendChild(o);
  const save = () => { const v = {}; o.querySelectorAll('input[data-id]').forEach(c => v[c.dataset.id] = c.checked); LS.set('dmwp:fsecs', v); fundApplySecs(t, m); };
  o.querySelectorAll('input[data-id]').forEach(c => c.onchange = save);
  o.querySelector('[data-all]').onclick = () => { o.querySelectorAll('input[data-id]').forEach(c => c.checked = true); save(); };
  o.querySelector('[data-none]').onclick = () => { o.querySelectorAll('input[data-id]').forEach(c => c.checked = false); save(); };
  o.querySelectorAll('[data-x]').forEach(b => b.onclick = () => o.remove());
  o.onclick = e => { if (e.target === o) o.remove(); };
}
function fundApplySecs(t, m) {
  const on = fsecOn();
  $$('[data-fsec]').forEach(el => { el.style.display = on[el.dataset.fsec] ? '' : 'none'; });
  // a grid with both halves hidden collapses; with one half hidden the other takes the row
  $$('.grid[data-fgrid]').forEach(g => { const kids = [...g.children].filter(c => c.style.display !== 'none'); g.style.display = kids.length ? '' : 'none'; g.classList.toggle('g2', kids.length > 1); });
  fundSecsRender(t, m);
}

/* ---------- analytics ---------- */
function fsAt(S, d) { let lo = 0, hi = S.d.length - 1, r = -1; while (lo <= hi) { const mid = (lo + hi) >> 1; if (S.d[mid] <= d) { r = mid; lo = mid + 1; } else hi = mid - 1; } return r; }
function fsAlign(s, b, from) {   // aligned daily total-return pairs from date `from`
  const bi = b ? Object.fromEntries(b.d.map((d, i) => [d, b.ac[i]])) : {};
  const out = { d: [], f: [], b: [] }; let pf = null, pb = null;
  for (let i = 0; i < s.d.length; i++) { const d = s.d[i]; if (d < from) continue; const bv = bi[d]; if (!isNum(bv)) continue; if (pf !== null) { out.d.push(d); out.f.push(s.ac[i] / pf - 1); out.b.push(bv / pb - 1); } pf = s.ac[i]; pb = bv; }
  return out;
}
const fsMean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const fsStd = a => { if (a.length < 2) return null; const m = fsMean(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)); };
function fsMonthEnds(S) { const out = []; for (let i = 0; i < S.d.length; i++) if (i === S.d.length - 1 || S.d[i + 1].slice(0, 7) !== S.d[i].slice(0, 7)) out.push(i); return out; }
function fsMonthly(S) { const me = fsMonthEnds(S), out = {}; for (let k = 1; k < me.length; k++) out[S.d[me[k]].slice(0, 7)] = S.ac[me[k]] / S.ac[me[k - 1]] - 1; if (me.length && S.d[0].slice(0, 7) === S.d[me[0]].slice(0, 7) && me[0] > 0) out[S.d[me[0]].slice(0, 7)] = S.ac[me[0]] / S.ac[0] - 1; return out; }
/* average 13-week T-bill over a window (same as the model pages' riskFree: each window gets its own rate) */
function fsRf(irx, from, to) { if (!irx) return 0; const v = irx.c.filter((x, i) => irx.d[i] >= from && irx.d[i] <= to && isNum(x)); return v.length ? irxYield(fsMean(v)) : 0; }
function fsWindow(s, b, years, irx) {
  // audit Dec 20, 2026: windows start at the close on/before the same date N years back (they started a day early), a
  // whole-year window is annualized over whole years, each window uses its own T-bill average, and Sharpe / Sortino /
  // capture follow the model pages' definitions (EWY 1Y showed +59.8% here vs +57.4% in the trailing table)
  const n = s.d.length, end = s.d[n - 1];
  const from = years ? _shiftD(end, years * 12) : s.d[0];
  if (years && s.d[0] > from) return null;
  const i0 = Math.max(0, fsAt(s, from)), yrs0 = (Date.parse(end) - Date.parse(s.d[i0])) / (365.25 * 864e5), yrs = years && Math.abs(yrs0 - years) * 365.25 <= 4 ? years : yrs0;
  const rf = fsRf(irx, s.d[i0], end), rfD = Math.pow(1 + rf, 1 / 252) - 1;
  if (yrs < 0.9) return null;
  const r = []; for (let i = i0 + 1; i < n; i++) r.push(s.ac[i] / s.ac[i - 1] - 1);
  const ann = Math.pow(s.ac[n - 1] / s.ac[i0], 1 / yrs) - 1, vol = fsStd(r) * Math.sqrt(252);
  const dd = Math.sqrt(r.reduce((a, x) => a + Math.min(0, x - rfD) ** 2, 0) / Math.max(1, r.length)) * Math.sqrt(252), mx = fsMean(r) - rfD;
  let pk = s.ac[i0], mdd = 0; for (let i = i0; i < n; i++) { if (s.ac[i] > pk) pk = s.ac[i]; mdd = Math.min(mdd, s.ac[i] / pk - 1); }
  const o = { ann, vol, rf, sharpe: vol ? mx * 252 / vol : null, sortino: dd ? mx * 252 / dd : null, mdd, best: Math.max(...r), worst: Math.min(...r), pos: r.filter(x => x > 0).length / r.length };
  if (b) {
    const A = fsAlign(s, b, s.d[i0]);
    if (A.f.length > 100) {
      const mf = fsMean(A.f), mb = fsMean(A.b); let cov = 0, vb = 0, vf = 0; for (let i = 0; i < A.f.length; i++) { cov += (A.f[i] - mf) * (A.b[i] - mb); vb += (A.b[i] - mb) ** 2; vf += (A.f[i] - mf) ** 2; }
      o.beta = vb ? cov / vb : null; o.corr = vb && vf ? cov / Math.sqrt(vb * vf) : null;
      o.te = fsStd(A.f.map((x, i) => x - A.b[i])) * Math.sqrt(252);
      const bi0 = fsAt(b, s.d[i0]), bn = fsAt(b, end);
      if (bi0 >= 0 && bn > bi0) { o.bAnn = Math.pow(b.ac[bn] / b.ac[bi0], 1 / yrs) - 1; o.ir = o.te ? (ann - o.bAnn) / o.te : null; let bp = b.ac[bi0], bm = 0; for (let i = bi0; i <= bn; i++) { if (b.ac[i] > bp) bp = b.ac[i]; bm = Math.min(bm, b.ac[i] / bp - 1); } o.bMdd = bm; const br = []; for (let i = bi0 + 1; i <= bn; i++) br.push(b.ac[i] / b.ac[i - 1] - 1); o.bVol = fsStd(br) * Math.sqrt(252); }
      const ad = [s.d[i0], ...A.d];   // the same days for both, complete months only, Morningstar geometric capture
      Object.assign(o, captureGeo(monthlyFull(A.f, ad), monthlyFull(A.b, ad)));
    }
  }
  return o;
}
function fsDrawdowns(s, k = 6) {
  const eps = []; let pk = 0, cur = null;
  for (let i = 0; i < s.d.length; i++) {
    if (s.ac[i] >= s.ac[pk]) { if (cur) { cur.rec = s.d[i]; eps.push(cur); cur = null; } pk = i; continue; }
    const dd = s.ac[i] / s.ac[pk] - 1;
    if (!cur) cur = { peak: s.d[pk], trough: s.d[i], depth: dd, ti: i, pi: pk };
    if (dd < cur.depth) { cur.depth = dd; cur.trough = s.d[i]; cur.ti = i; }
  }
  if (cur) eps.push(cur);
  return eps.sort((a, b) => a.depth - b.depth).slice(0, k);
}
function fsRolling(s, w) {   // rolling annualized total return over w trading days -> {d, v}
  const d = [], v = [], yrs = w / 252; for (let i = w; i < s.d.length; i++) { d.push(s.d[i]); v.push(Math.pow(s.ac[i] / s.ac[i - w], 1 / yrs) - 1); } return { d, v };
}
const fsStats = v => { if (!v.length) return null; const so = [...v].sort((a, b) => a - b); return { min: so[0], max: so[so.length - 1], avg: fsMean(v), med: so[so.length >> 1], pos: v.filter(x => x > 0).length / v.length, n: v.length }; };

let FS_CTX = null;
async function fundSecsRender(t, m) {
  const on = fsecOn(); if (!FSEC_NEW.some(id => on[id])) return;
  const bm = (LS.get('dmwp:fcybm', {})[t]) || fundDefaultBench(t, m);
  const key = t + '|' + bm;
  if (!FS_CTX || FS_CTX.key !== key) { const [s, b] = await Promise.all([prices(t), bm === t ? null : prices(bm).catch(() => null)]); FS_CTX = { key, s, b, bm, done: {} }; }
  const C = FS_CTX; if (!C.s || C.s.d.length < 30) { FSEC_NEW.forEach(id => { const el = $('#fs_' + id); if (el) el.innerHTML = '<p class="muted small">Not enough price history yet.</p>'; }); return; }
  for (const id of FSEC_NEW) {
    const el = $('#fs_' + id); if (!el || !on[id] || C.done[id] === el) continue;
    C.done[id] = el;
    try { await FS_RENDER[id](el, t, m, C); } catch (e) { console.error(e); el.innerHTML = `<p class="muted small">Couldn't build this section: ${esc(e.message)}</p>`; }
  }
}
function fundDefaultBench(t, m) {
  const bondy = /bond|income|treasur|municipal|fixed|credit|aggregate|mortgage|ultrashort|duration/i.test([m.category, m.assetClass, nameOf(t)].join(' '));
  const b = bondy ? 'AGG' : 'SPY'; return b === t ? (bondy ? 'BND' : 'VOO') : b;
}
/* Distributions for the fund page: income from the robot's FMP dividend file (live FMP if missing), capital gains
   from data/distributions/<T>.json (Yahoo, with the iShares short/long split) plus splits typed in (WS.distSplits).
   A capital gain that FMP folded into its dividend list on the same ex-date (±4 days) is taken out of the income
   rows. % of NAV = amount ÷ close on the trading day before the ex-date. */
async function distOf(t, m, C) {
  const A = await actionsOf(t).catch(() => null);
  let inc = A && A.divs ? A.divs.map(x => ({ ex: x[0], adj: +x[1], pay: x[2] || '', amt: +(x[5] || x[1]) })) : [];
  if (!inc.length && FMPX.on()) { const r = await FMPX.get('dividends', { symbol: t }, 3600e3); inc = (r || []).map(x => ({ ex: String(x.date).slice(0, 10), amt: +x.dividend, adj: +(x.adjDividend ?? x.dividend), pay: x.paymentDate || '' })).sort((a, b) => a.ex < b.ex ? -1 : 1); }
  let F = null; try { F = await getJSON(`data/distributions/${safeT(t)}.json`); } catch (e) { F = null; }
  const cg = ((F && F.cg) || []).map(r => ({ ex: r[0], amt: +r[1], st: r[2], lt: r[3], pay: r[4] || '', pct: isNum(r[5]) ? r[5] / 100 : null, src: r[6] || 'Yahoo' }));
  (WS.distSplits || []).filter(x => x.t === t).forEach(x => { const r = cg.find(c => c.ex === x.ex); if (r) { r.st = +x.st; r.lt = +x.lt; r.src = 'entered'; } });
  const dd = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;
  for (const c of cg) {
    const i = inc.findIndex(d => dd(d.ex, c.ex) <= 4 && d.amt >= c.amt * 0.98); if (i < 0) continue;
    const d = inc[i], rest = d.amt - c.amt; if (!c.pay) c.pay = d.pay;
    if (rest < Math.max(0.0005, d.amt * 0.02)) inc.splice(i, 1); else { d.adj = d.adj * rest / d.amt; d.amt = rest; d.split = true; }
  }
  const S = C && C.s, before = ex => { if (!S) return null; let k = fsAt(S, ex); if (k >= 0 && S.d[k] === ex) k--; return k >= 0 ? S.c[k] : null; };
  inc.forEach(x => { const p = before(x.ex); x.pct = p ? x.adj / p : null; });
  cg.forEach(x => { if (!isNum(x.pct)) { const p = before(x.ex); x.pct = p ? x.amt / p : null; } });
  cg.sort((a, b) => a.ex < b.ex ? -1 : 1);
  return { inc, cg, cgOn: !!F };
}
function distIncomeLabel(t, m) {
  const txt = [m.category, m.assetClass, nameOf(t)].join(' '), bond = (m.assets && +m.assets.bondPosition > 50) || /bond|treasur|municipal|muni|fixed income|mortgage|ultrashort|money market|government|credit|aggregate|tips|floating rate|loan/i.test(txt);
  if (!bond) return 'Dividend';
  return /municipal|muni|tax[- ]?exempt|tax[- ]?free/i.test(txt) ? 'Tax-exempt interest' : 'Interest';
}
const fsPct = (v, d = 1) => isNum(v) ? `<span class="${cls(v)}">${fmt.pct(v, d)}</span>` : '<span class="muted">—</span>';
const FS_RENDER = {
  async risk(el, t, m, C) {
    const irx = await prices('^IRX').catch(() => null);
    const W = [['1Y', 1], ['3Y', 3], ['5Y', 5], ['10Y', 10], ['Since start', 0]].map(([l, y]) => [l, fsWindow(C.s, C.b, y, irx)]).filter(x => x[1]);
    const row = (lab, f, bf) => tr([lab, ...W.map(([, w]) => `${f(w)}${bf && isNum(bf(w)) ? `<div class="tiny muted">${esc(C.bm)} ${bf.fmt ? bf.fmt(bf(w)) : fmt.pct(bf(w), 1)}</div>` : ''}`)]);
    const x2 = v => isNum(v) ? v.toFixed(2) : '—';
    el.innerHTML = tbl(['*Measure', ...W.map(w => w[0])], [
      row('Annualized return', w => `<b>${fsPct(w.ann)}</b>`, w => w.bAnn),
      row('Volatility (std dev)', w => fmt.pct(w.vol, 1, false), w => w.bVol),
      row('Max drawdown', w => fsPct(w.mdd), w => w.bMdd),
      row('Sharpe ratio', w => x2(w.sharpe)), row('Sortino ratio', w => x2(w.sortino)),
      row(`Beta vs ${esc(C.bm)}`, w => x2(w.beta)), row(`Correlation vs ${esc(C.bm)}`, w => x2(w.corr)),
      row('Up-market capture', w => isNum(w.upCap) ? (w.upCap * 100).toFixed(0) + '%' : '—'), row('Down-market capture', w => isNum(w.dnCap) ? (w.dnCap * 100).toFixed(0) + '%' : '—'),
      row('Tracking error', w => isNum(w.te) ? fmt.pct(w.te, 1, false) : '—'), row('Information ratio', w => x2(w.ir)),
      row('Best / worst day', w => `${fsPct(w.best)} / ${fsPct(w.worst)}`), row('Up days', w => (w.pos * 100).toFixed(0) + '%'),
    ]) + `<p class="tiny muted">Total return, daily data. Sharpe and Sortino use each window's own average 13-week T-bill (${W.map(([l, w]) => `${l} ${(w.rf * 100).toFixed(2)}%`).join(', ')}), as on the model pages. Capture ratios use complete calendar months (Morningstar method): 90% down capture = the fund fell 90% as much as ${esc(C.bm)} in its down months.</p>`;
  },
  async growth(el, t, m, C) {
    const s = C.s, b = C.b, i0 = b ? Math.max(0, fsAt(s, b.d[0])) : 0, d = s.d.slice(i0), f = s.ac.slice(i0).map(v => v / s.ac[i0] * 1e4);
    let by = null; if (b) { const bi = Object.fromEntries(b.d.map((x, i) => [x, b.ac[i]])); const b0 = bi[d[0]] || b.ac[Math.max(0, fsAt(b, d[0]))]; by = d.map(x => isNum(bi[x]) ? bi[x] / b0 * 1e4 : null); }
    el.innerHTML = `<div class="kv"><div>${esc(t)} today<b>$${Math.round(f[f.length - 1]).toLocaleString()}</b></div>${by ? `<div>${esc(C.bm)} today<b>$${Math.round(by.filter(isNum).pop()).toLocaleString()}</b></div>` : ''}<div>Starting<b>${esc(d[0])}</b></div></div><div class="chartbox" id="fsGrowth" style="height:260px;margin-top:8px"></div><p class="tiny muted">$10,000 invested at the start of the common history, distributions reinvested. Log scale.</p>`;
    new Chart($('#fsGrowth')).set({ log: true, x: d, series: [{ name: t, y: f, type: 'line', color: RPAL[0] }, ...(by ? [{ name: C.bm, y: by, type: 'line', color: RPAL[1] }] : [])], endLabels: true, yfmt: v => '$' + fmt.big(v) });
  },
  async dd(el, t, m, C) {
    const s = C.s; let pk = s.ac[0]; const u = s.ac.map(v => { if (v > pk) pk = v; return (v / pk - 1) * 100; });
    const eps = fsDrawdowns(s, 8);
    const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
    el.innerHTML = `<div class="kv"><div>Current drawdown<b class="${cls(u[u.length - 1])}">${u[u.length - 1].toFixed(1)}%</b></div><div>Worst ever<b class="down">${eps[0] ? fmt.pct(eps[0].depth, 1) : '—'}</b></div></div>
      <div class="chartbox" id="fsDD" style="height:200px;margin-top:8px"></div>
      ${tbl(['*Peak', '*Bottom', 'Decline', 'Days down (calendar)', '*Recovered', 'Days to recover (calendar)'], eps.map(e => tr([dshort(e.peak), dshort(e.trough), `<b class="down">${fmt.pct(e.depth, 1)}</b>`, days(e.peak, e.trough), e.rec ? dshort(e.rec) : '<span class="muted">not yet</span>', e.rec ? days(e.trough, e.rec) : '—'])))}
      <p class="tiny muted">Declines from a prior high in total return (distributions reinvested). "Recovered" = back to the old high.</p>`;
    new Chart($('#fsDD')).set({ x: s.d, series: [{ name: 'Drawdown', y: u, type: 'area', color: '#C0392B' }], zero: true, yfmt: v => v.toFixed(0) + '%', endLabels: true });
  },
  async roll(el, t, m, C) {
    const s = C.s, b = C.b;
    const W = [[252, '1 year'], [756, '3 years'], [1260, '5 years'], [2520, '10 years']].filter(([w]) => s.d.length > w + 60);
    const rows = W.map(([w, lab]) => { const F = fsRolling(s, w), st = fsStats(F.v); let bs = null; if (b) { const B = fsRolling(b, w), bi = Object.fromEntries(B.d.map((d, i) => [d, B.v[i]])); const pairs = F.d.map((d, i) => [F.v[i], bi[d]]).filter(p => isNum(p[1])); bs = { beat: pairs.length ? pairs.filter(p => p[0] > p[1]).length / pairs.length : null, st: fsStats(pairs.map(p => p[1])) }; }
      return tr([lab, fsPct(st.avg), fsPct(st.med), fsPct(st.min), fsPct(st.max), (st.pos * 100).toFixed(0) + '%', bs && isNum(bs.beat) ? `<b>${(bs.beat * 100).toFixed(0)}%</b>` : '—', bs && bs.st ? fsPct(bs.st.avg) : '—']); });
    el.innerHTML = (rows.length ? tbl(['*Holding period', 'Average', 'Median', 'Worst', 'Best', '% positive', `Beat ${esc(C.bm)}`, `${esc(C.bm)} avg`], rows) : '<p class="muted small">Needs more than a year of history.</p>') +
      `<div class="row between" style="margin-top:10px"><b class="small">Rolling annualized return</b>${segHTML('fsRollW', W.map(([w, l]) => [String(w), l.replace(' years', 'Y').replace(' year', 'Y')]), String(LS.get('dmwp:fsroll', W.length > 1 ? 756 : 252)))}</div><div class="chartbox" id="fsRoll" style="height:220px"></div>
      <p class="tiny muted">Every start date on record: what an investor earned per year over each holding period. Shows how consistent the fund has been, not just one start date.</p>`;
    const draw = w => { const F = fsRolling(s, w), series = [{ name: t, y: F.v.map(v => v * 100), type: 'line', color: RPAL[0] }]; if (b) { const B = fsRolling(b, w), bi = Object.fromEntries(B.d.map((d, i) => [d, B.v[i]])); series.push({ name: C.bm, y: F.d.map(d => isNum(bi[d]) ? bi[d] * 100 : null), type: 'line', color: RPAL[1] }); } new Chart($('#fsRoll')).set({ x: F.d, series, zero: true, endLabels: true, yfmt: v => v.toFixed(0) + '%' }); };
    if (W.length) { wireSeg('fsRollW', k => { LS.set('dmwp:fsroll', +k); draw(+k); }); draw(+((W.find(([w]) => w === LS.get('dmwp:fsroll', 0)) || W[Math.min(1, W.length - 1)])[0])); }
  },
  async monthly(el, t, m, C) {
    const M = fsMonthly(C.s), years = [...new Set(Object.keys(M).map(k => k.slice(0, 4)))].sort().reverse(), MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const yr = y => { const v = MN.map((_, i) => M[`${y}-${String(i + 1).padStart(2, '0')}`]).filter(isNum); return v.length ? v.reduce((a, x) => a * (1 + x), 1) - 1 : null; };
    el.innerHTML = `<div class="tbl-wrap"><table class="t nosort"><tr><th class="l">Year</th>${MN.map(x => `<th>${x}</th>`).join('')}<th>Year</th></tr>${years.map(y => `<tr><td class="txt l"><b>${y}</b></td>${MN.map((_, i) => { const v = M[`${y}-${String(i + 1).padStart(2, '0')}`]; return `<td style="${heat(v, 0.08)}">${isNum(v) ? (v * 100).toFixed(1) : ''}</td>`; }).join('')}<td style="${heat(yr(y), 0.3)}"><b>${isNum(yr(y)) ? (yr(y) * 100).toFixed(1) : ''}</b></td></tr>`).join('')}</table></div><p class="tiny muted">Total return by month, %. The Year column compounds the months shown (a partial first or current year covers only those months).</p>`;
  },
  async season(el, t, m, C) {
    const M = fsMonthly(C.s), MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], MB = C.b ? fsMonthly(C.b) : {};
    const rows = MN.map((n, i) => { const k = String(i + 1).padStart(2, '0'), v = Object.entries(M).filter(([d]) => d.slice(5) === k).map(x => x[1]), vb = Object.entries(MB).filter(([d]) => d.slice(5) === k && isNum(M[d])).map(x => x[1]); return { n, avg: fsMean(v), pos: v.length ? v.filter(x => x > 0).length / v.length : null, cnt: v.length, b: fsMean(vb) }; });
    const mx = Math.max(0.005, ...rows.map(r => Math.abs(r.avg || 0)));
    el.innerHTML = tbl(['*Month', 'Average', '', '% up', 'Years', `${esc(C.bm)} avg`], rows.map(r => tr([r.n, `<b>${fsPct(r.avg, 2)}</b>`, { l: 1, h: `<div style="position:relative;height:9px;width:100px;background:var(--panel2)"><div style="position:absolute;top:0;bottom:0;${r.avg >= 0 ? 'left:50%' : 'right:50%'};width:${Math.abs(r.avg || 0) / mx * 50}%;background:${r.avg >= 0 ? '#1F8A4C' : '#C0392B'}"></div></div>` }, isNum(r.pos) ? (r.pos * 100).toFixed(0) + '%' : '—', r.cnt, fsPct(r.b, 2)]))) + '<p class="tiny muted">Average total return in each calendar month across every year on record. Small samples — a tendency, not a rule.</p>';
  },
  async corr(el, t, m, C) {
    const list = [...new Set([C.bm, 'SPY', 'QQQ', 'IWM', 'EFA', 'EEM', 'AGG', 'TLT', 'HYG', 'GLD', 'USO', '^VIX'])].filter(x => x && x !== t);
    const S = await Promise.all(list.map(x => prices(x).catch(() => null)));
    const calc = (b, years) => { const A = fsAlign(C.s, b, ymd(new Date(Date.now() - years * 365.25 * 864e5))); if (A.f.length < 120) return null; const mf = fsMean(A.f), mb = fsMean(A.b); let c = 0, vf = 0, vb = 0; for (let i = 0; i < A.f.length; i++) { c += (A.f[i] - mf) * (A.b[i] - mb); vf += (A.f[i] - mf) ** 2; vb += (A.b[i] - mb) ** 2; } return { r: c / Math.sqrt(vf * vb), beta: c / vb }; };
    const rows = list.map((x, i) => S[i] ? [x, calc(S[i], 1), calc(S[i], 3), calc(S[i], 10)] : null).filter(Boolean);
    const cc = v => v ? `<span style="${heat(v.r, 1)}">${v.r.toFixed(2)}</span>` : '—';
    el.innerHTML = tbl(['*Asset', '*', '1Y corr', '3Y corr', '10Y corr', 'Beta (3Y)'], rows.map(([x, a, b3, c10]) => tr([`<a href="${openHref(x)}"><b>${esc(x.replace('^', ''))}</b></a>`, { l: 1, h: `<span class="tiny muted">${esc(nameOf(x).slice(0, 28))}</span>` }, cc(a), cc(b3), cc(c10), b3 ? b3.beta.toFixed(2) : '—']))) + '<p class="tiny muted">Correlation of daily total returns: 1 = moves in lockstep, 0 = unrelated, −1 = opposite. Useful for spotting what actually diversifies this fund.</p>';
  },
  async val(el, t, m, C) {
    const bmm = metaOf(C.bm) || {};
    const F = [['P/E', x => x.pe, 'x'], ['Forward P/E', x => x.fpe, 'x'], ['P/B', x => x.pb, 'x'], ['P/S', x => x.ps, 'x'], ['P/CF', x => x.pcf, 'x'], ['Weighted market cap', x => x.wMcap, '$'], ['Median market cap', x => x.medMcap, '$'],
      ['Return on equity', x => x.roe, '%'], ['Net margin', x => x.netMargin, '%'], ['Beta (3Y)', x => x.beta3y ?? x.beta, 'n'], ['Holdings', x => x.holdingsCount ?? x.nHold, 'i'], ['Expense ratio', x => x.erPct ?? x.erNet, 'w'], ['Yield', x => x.yield ?? x.divYield, '%'], ['Assets', x => x.aum, '$'], ['Stats coverage', x => x.statsCov, 'w']];
    const f = (v, k) => !isNum(v) ? '—' : k === 'x' ? v.toFixed(1) + '×' : k === '$' ? '$' + fmt.big(v) : k === '%' ? (Math.abs(v) < 1.5 ? (v * 100).toFixed(1) : v.toFixed(1)) + '%' : k === 'w' ? v.toFixed(2) + '%' : k === 'i' ? Math.round(v).toLocaleString() : v.toFixed(2);
    const rows = F.filter(([, g]) => isNum(g(m)) || isNum(g(bmm))).map(([l, g, k]) => tr([l, `<b>${f(g(m), k)}</b>`, f(g(bmm), k)]));
    el.innerHTML = rows.length ? tbl(['*Measure', esc(t), esc(C.bm)], rows) + '<p class="tiny muted">' + feed('Fund valuation is the harmonic average of the holdings (FMP holdings × TTM ratios, Morningstar method), updated nightly by the robot.', 'Fund valuation as Yahoo Finance reports it.') + ' Blank = not available for this fund.</p>' : '<p class="muted small">No valuation data for this fund yet (it fills in once the robot tracks it).</p>';
  },
  async last(el, t, m, C) {
    const D = await distOf(t, m, C), lab = distIncomeLabel(t, m);
    const today = ymd(new Date()), past = D.inc.filter(x => x.ex <= today), next = D.inc.find(x => x.ex > today), pastCg = D.cg.filter(x => x.ex <= today), nextCg = D.cg.find(x => x.ex > today);
    const li = past[past.length - 1], lc = pastCg[pastCg.length - 1];
    const yago = ymd(new Date(Date.now() - 365 * 864e5)), last = C.s.c[C.s.c.length - 1];
    const ttm = past.filter(x => x.ex > yago).reduce((a, x) => a + (x.adj || 0), 0), ttmCg = pastCg.filter(x => x.ex > yago).reduce((a, x) => a + (x.amt || 0), 0);
    const usd4 = v => isNum(+v) ? '$' + (+v).toFixed(4) : '—', pc = v => isNum(v) ? (v * 100).toFixed(2) + '%' : '—';
    const incBox = li ? `<div class="kv"><div>Ex-date<b>${dshort(li.ex)}</b></div><div>Paid<b>${li.pay ? dshort(li.pay) : '—'}</b></div><div>Amount per share<b>${usd4(li.amt)}</b></div><div>% of NAV<b>${pc(li.pct)}</b></div><div>Last 12 months<b>${usd4(ttm)} · ${last ? pc(ttm / last) : '—'}</b></div>${next ? `<div>Next (declared)<b>${usd4(next.amt)} · ex ${dshort(next.ex)}${next.pay ? ', paid ' + dshort(next.pay) : ''}</b></div>` : ''}</div>${li.split ? '<p class="tiny muted" style="margin:4px 0 0">This payment was reported together with a capital gain; the gain is shown on the right and left out here.</p>' : ''}`
      : '<p class="muted small" style="margin:0">No income distributions on record.</p>';
    let cgBox;
    if (!lc) cgBox = `<p class="muted small" style="margin:0">${D.cgOn ? 'No capital-gain distributions on record.' : 'Capital-gain history appears after the next daily data run.'}${nextCg ? ` Next (declared): $${(+nextCg.amt).toFixed(4)}, ex ${dshort(nextCg.ex)}.` : ''}</p>`;
    else {
      const has = isNum(+lc.st) && isNum(+lc.lt) && lc.st !== null && lc.lt !== null, tot = +lc.amt || ((+lc.st || 0) + (+lc.lt || 0));
      const part = (v, name) => `<div>${name}<b>${usd4(v)}</b><span class="tiny muted">${tot ? ((+v / tot) * 100).toFixed(1) + '% of the gain' : ''}${isNum(lc.pct) && tot ? ' · ' + (lc.pct * (+v / tot) * 100).toFixed(2) + '% of NAV' : ''}</span></div>`;
      const est = /^estimated/.test(String(lc.src || ''));
      cgBox = `${est ? `<p class="tiny" style="margin:0 0 6px"><b>Estimated:</b> the price history shows this payout but no data feed lists it yet. Amount = the drop in the adjustment factor on the ex-date, not yet confirmed by the fund company; type (income or capital gain) unconfirmed.</p>` : ''}<div class="kv"><div>Ex-date<b>${dshort(lc.ex)}</b></div><div>Paid<b>${lc.pay ? dshort(lc.pay) : '—'}</b></div><div>Amount per share<b>${usd4(tot)}</b></div><div>% of NAV<b>${pc(lc.pct)}</b></div>
        ${has ? part(lc.st, 'Short-term') + part(lc.lt, 'Long-term') : ''}<div>Last 12 months<b>${usd4(ttmCg)} · ${last ? pc(ttmCg / last) : '—'}</b></div>${nextCg ? `<div>Next (declared)<b>${usd4(nextCg.amt)} · ex ${dshort(nextCg.ex)}</b></div>` : ''}</div>
        ${has ? `<p class="tiny muted" style="margin:4px 0 0">Split from ${esc(lc.src === 'entered' ? 'your entry' : lc.src)}. Short-term gains are taxed like ordinary income; long-term at capital-gain rates.</p>` : `<p class="small" style="margin:6px 0 0">Short/long-term split: not published by our data sources for this fund family. <button class="btn sm" data-cgsplit="${esc(lc.ex)}">Enter it from the fund's notice</button></p>`}`;
    }
    const byY = {}; D.cg.forEach(x => { const y = x.ex.slice(0, 4), o = byY[y] = byY[y] || { amt: 0, st: 0, lt: 0, pct: 0, known: true }; o.amt += +x.amt || 0; o.pct += x.pct || 0; if (x.st === null || x.lt === null || x.st === undefined) o.known = false; else { o.st += +x.st; o.lt += +x.lt; } });
    const ys = Object.keys(byY).sort().reverse().slice(0, 10);
    el.innerHTML = `<div class="grid g2"><div><h3 style="margin:0 0 6px">Last ${esc(lab.toLowerCase())}</h3>${incBox}</div><div><h3 style="margin:0 0 6px">Last capital gain</h3>${cgBox}</div></div>
      ${ys.length ? `<h3 style="margin:12px 0 6px">Capital gains by year</h3>${tbl(['*Year', 'Per share', '% of NAV', 'Short-term', 'Long-term'], ys.map(y => { const o = byY[y]; return tr([y, '$' + o.amt.toFixed(4), (o.pct * 100).toFixed(2) + '%', o.known ? '$' + o.st.toFixed(4) + ` <span class="tiny muted">${o.amt ? (o.st / o.amt * 100).toFixed(0) + '%' : ''}</span>` : '—', o.known ? '$' + o.lt.toFixed(4) + ` <span class="tiny muted">${o.amt ? (o.lt / o.amt * 100).toFixed(0) + '%' : ''}</span>` : '—']); }))}` : ''}
      <p class="tiny muted" style="margin-top:6px">% of NAV = amount ÷ the closing price the trading day before the ex-date. Data feeds no longer list capital gains separately, so a large year-end payout shown as income may include one: check the fund company's notice before using it for taxes. Income from ${feed("FMP's", "Yahoo Finance's")} dividend history${D.cgOn ? '; capital gains from Yahoo Finance or the fund company’s own page (iShares), with the short/long-term split from the fund company or your entry; a payout the price history shows but no feed lists is shown as an estimate and marked' : ''}. ${esc(lab)} = ${lab === 'Dividend' ? 'income from stock holdings' : 'income from bond / cash holdings'}.</p>`;
    el.querySelectorAll('[data-cgsplit]').forEach(b => b.onclick = async () => {
      const ex = b.dataset.cgsplit, row = D.cg.find(x => x.ex === ex), tot = +row.amt;
      const st = await ask(`Short-term capital gain per share for the ${ex} distribution (total $${tot.toFixed(4)})`, '0'); if (st === null || st === undefined || st === '') return;
      const s1 = +String(st).replace(/[$,]/g, ''); if (!(s1 >= 0)) return toast('Enter a number');
      const lt = await ask('Long-term capital gain per share', Math.max(0, tot - s1).toFixed(6)); if (lt === null || lt === undefined || lt === '') return;
      const l1 = +String(lt).replace(/[$,]/g, ''); if (!(l1 >= 0)) return toast('Enter a number');
      WS.distSplits = (WS.distSplits || []).filter(x => !(x.t === t && x.ex === ex)); WS.distSplits.push({ id: uid(), t, ex, st: s1, lt: l1 }); saveWS();
      if (Math.abs(s1 + l1 - tot) > 0.0005 * Math.max(1, tot)) toast(`Saved. Note: $${(s1 + l1).toFixed(4)} doesn't match the $${tot.toFixed(4)} on file.`); else toast('Split saved (synced to your other devices)');
      C.done.last = null; FS_RENDER.last(el, t, m, C);
    });
  },
  async divs(el, t, m, C) {
    const D = await distOf(t, m, C), lab = distIncomeLabel(t, m);
    const all = [...D.inc.map(x => ({ ...x, kind: lab, amtA: x.adj })), ...D.cg.map(x => ({ ...x, kind: 'Capital gain', amtA: +x.amt }))].sort((a, b) => a.ex < b.ex ? -1 : 1);
    if (!all.length) { el.innerHTML = '<p class="muted small">No distributions on record (or the fund doesn\'t pay them).</p>'; return; }
    const last = C.s.c[C.s.c.length - 1], yago = ymd(new Date(Date.now() - 365 * 864e5)), today = ymd(new Date()), ttmI = D.inc.filter(x => x.ex > yago && x.ex <= today), ttmAmt = ttmI.reduce((a, x) => a + (x.adj || 0), 0), ttmCg = D.cg.filter(x => x.ex > yago && x.ex <= today).reduce((a, x) => a + (+x.amt || 0), 0);
    const byY = {}; all.forEach(x => { const y = x.ex.slice(0, 4), o = byY[y] = byY[y] || { inc: 0, cg: 0 }; x.kind === 'Capital gain' ? o.cg += x.amtA || 0 : o.inc += x.amtA || 0; });
    const ys = Object.keys(byY).sort().reverse();
    const freq = ttmI.length >= 11 ? 'Monthly' : ttmI.length >= 4 ? 'Quarterly' : ttmI.length >= 2 ? 'Semi-annual' : ttmI.length ? 'Annual' : '—';
    el.innerHTML = `<div class="kv"><div>Trailing 12-month ${esc(lab.toLowerCase())}<b>$${ttmAmt.toFixed(4)}</b></div><div>TTM ${esc(lab.toLowerCase())} yield<b>${last ? (ttmAmt / last * 100).toFixed(2) + '%' : '—'}</b></div><div>TTM capital gains<b>$${ttmCg.toFixed(4)}${last && ttmCg ? ' · ' + (ttmCg / last * 100).toFixed(2) + '%' : ''}</b></div><div>Frequency<b>${freq}</b></div></div>
      <div class="grid g2" style="margin-top:8px"><div>${tbl(['*Year', esc(lab), 'Capital gains', 'Total', 'Change'], ys.slice(0, 20).map((y, i) => { const o = byY[y], p = byY[ys[i + 1]], tot = o.inc + o.cg, pt = p ? p.inc + p.cg : null; return tr([y + (y === String(new Date().getFullYear()) ? ' <span class="tiny muted">so far</span>' : ''), '$' + o.inc.toFixed(4), o.cg ? '$' + o.cg.toFixed(4) : '—', '$' + tot.toFixed(4), isNum(pt) && pt ? fsPct(tot / pt - 1) : '—']); }))}</div>
      <div>${tbl(['*Ex-date', '*Paid', '*Type', 'Amount', '% of NAV'], all.slice(-20).reverse().map(x => tr([dshort(x.ex), { l: 1, h: x.pay ? dshort(x.pay) : '—' }, { l: 1, h: x.kind === 'Capital gain' ? `Capital gain${isNum(+x.st) && x.st !== null && x.st !== undefined ? ` <span class="tiny muted">ST ${(+x.st / (+x.amt || 1) * 100).toFixed(0)}% · LT ${(+x.lt / (+x.amt || 1) * 100).toFixed(0)}%</span>` : ''}` : esc(x.kind) }, '$' + (+x.amt).toFixed(4), isNum(x.pct) ? (x.pct * 100).toFixed(2) + '%' : '—'])))}</div></div>
      <p class="tiny muted">Per share, adjusted for later splits in the yearly totals. Yield = last 12 months of ${esc(lab.toLowerCase())} ÷ today's price; capital gains shown separately.</p>`;
  },
  async trade(el, t, m, C) {
    const q = await Q.get(t).catch(() => null), info = FMPX.on() ? await FMPX.one('etf/info', { symbol: t }, 3600e3).catch(() => null) : null;
    const st = await tickerStats(t).catch(() => null), s = C.s, n = s.d.length;
    const v = (s.v || []).slice(-63).filter(isNum), av = fsMean(v), adv = av ? av * s.c[n - 1] : null;
    const mf = typeOf(t) === 'MUTUALFUND', p = q && q.p, nav = mf ? p : info && isNum(info.nav) ? info.nav : m.nav;
    if (mf) { el.innerHTML = `<div class="kv"><div>NAV<b>${fmt.p(p)}</b></div><div>NAV date<b>${dshort(s.d[n - 1])}</b></div><div>52-week range (NAV)${mi('hi52.intra')}<b>${st ? fmt.p(st.lo52) + ' – ' + fmt.p(st.hi52) : '—'}</b></div><div>Holdings count<b>${info && info.holdingsCount ? info.holdingsCount.toLocaleString() : '—'}</b></div></div><p class="tiny muted">Mutual funds trade once a day at NAV: no premium/discount, bid/ask spread or intraday volume. Orders placed before the ${etClock(960)} cutoff get that day's NAV.</p>`; return; }
    el.innerHTML = `<div class="kv"><div>Price<b>${fmt.p(p)}</b></div><div>NAV<b>${fmt.p(nav)}</b></div><div>Premium / discount<b class="${cls(isNum(p) && nav ? p / nav - 1 : null)}">${isNum(p) && nav ? fmt.pct(p / nav - 1, 2) : '—'}</b></div>
      <div>Avg daily volume (3M)<b>${av ? Math.round(av).toLocaleString() + ' sh' : '—'}</b></div><div>Avg $ traded per day<b>${adv ? '$' + fmt.big(adv) : '—'}</b></div><div>Liquidity<b class="${adv && adv < 1e6 ? 'down' : 'up'}">${!adv ? '—' : adv < 1e6 ? 'Thin — use limit orders' : adv < 2e7 ? 'Moderate' : 'Deep'}</b></div>
      <div>Today's range<b>${q && isNum(q.l) ? fmt.p(q.l) + ' – ' + fmt.p(q.h) : '—'}</b></div><div>52-week range (price)${mi('hi52.intra')}<b>${st ? fmt.p(st.lo52) + ' – ' + fmt.p(st.hi52) : '—'}</b></div><div>Holdings count<b>${info && info.holdingsCount ? info.holdingsCount.toLocaleString() : '—'}</b></div></div>
      <p class="tiny muted">${typeOf(t) === 'MUTUALFUND' ? 'Mutual funds trade once a day at NAV, so there is no premium/discount or intraday volume.' : 'An ETF\'s price can drift from its NAV, especially in thinly traded or bond/international funds. For funds trading under ~$1M a day, use limit orders; the underlying holdings\' liquidity matters more than the ETF\'s own volume.'}</p>`;
  },
};
