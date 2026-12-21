/* ===== Model portfolio tabs, Koyfin layout =====
   Summary · Exposure · Performance Chart · Returns Analysis · Historical Returns · Risk · Analysis · Holdings Matrix · Scatter Plot */
const MTABS2 = ['Summary', 'Exposure', 'Performance Chart', 'Returns Analysis', 'Historical Returns', 'Risk', 'Analysis', 'Holdings Matrix', 'Scatter Plot', 'Efficient Frontier', 'Version History', 'Notes & Log'];
const RANGE_TABS = new Set(['Version History', 'Performance Chart', 'Returns Analysis', 'Risk', 'Analysis', 'Scatter Plot']);
function mTabNow() {
  let t = LS.get('dmwp:mtab', 'Summary');
  t = ({ Performance: 'Performance Chart', Contribution: 'Returns Analysis', 'Stress & factors': 'Analysis', Correlation: 'Analysis', Holdings: 'Holdings Matrix', 'Look-through': 'Holdings Matrix' })[t] || t;
  return MTABS2.includes(t) ? t : 'Summary';
}
function mPerNow() {
  const l = LS.get('dmwp:mper', '1Y');
  if (l === 'Custom') { const c = LS.get('dmwp:mrange', {}); return { p: c.from ? 'c:' + c.from : 'y1', to: c.to || null, label: c.from ? `${c.from} → ${c.to || 'latest'}` : '1Y' }; }
  return { p: PERIODS.some(x => x[0] === l) ? perVal(l) : 'y1', to: null, label: l };
}
const bps = v => isNum(v) ? `${v > 0 ? '+' : ''}${(v * 1e4).toFixed(0)}bps` : '—';
const pc2 = v => isNum(v) ? (v * 100).toFixed(2) + '%' : '—';
function subSeg(key, opts, def) {
  const cur = opts.includes(LS.get(key, def)) ? LS.get(key, def) : def;
  return { cur, html: `<div class="subtabs" data-k="${key}">${opts.map(o => `<button class="${o === cur ? 'on' : ''}">${esc(o)}</button>`).join('')}</div>` };
}
/* only subSeg rows (data-k): tabs with their own button rows, like the Efficient Frontier presets, wire themselves */
function wireSub(root, m) { $$('.subtabs[data-k]', root).forEach(s => $$('button', s).forEach(b => b.onclick = () => { LS.set(s.dataset.k, b.textContent); analyze(m); })); }
const nm = t => t === 'CASH' ? 'Cash' : t === 'FEE' ? 'Advisor fees' : t.startsWith('@') ? 'Model sleeve' : (nameOf(t) || '');
const tkCell = t => t.startsWith('@') ? `<b>◧ ${esc(t.slice(1))}</b>` : t === 'CASH' ? '<b>CASH</b>' : tkLink(t);
const csvBtn = (id) => `<button class="btn sm ghost dl" data-dl="${id}">⤓ Download</button>`;
function wireDl(root, name) { $$('[data-dl]', root).forEach(b => b.onclick = () => { const t = document.getElementById(b.dataset.dl); if (!t) return; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t.tagName === 'TABLE' ? tableCsv(t) : t.dataset.csv || ''], { type: 'text/csv' })); a.download = `${name} - ${b.dataset.dl}.csv`; a.click(); }); }
const panel = (title, body, right = '') => `<div class="kpanel"><div class="kph"><h3>${title}</h3><div class="row">${right}</div></div>${body}</div>`;
const benchName = m => m.benchmark || 'SPY';

/* ---------- dispatcher ---------- */
async function analyze(m) {
  const out = $('#mOut'); if (!out) return;
  const tab = mTabNow();
  const per = $('#mPerWrap'); if (per) per.style.display = RANGE_TABS.has(tab) ? '' : 'none';
  if (!m.holdings.length) { out.innerHTML = '<p class="muted">Add holdings above, then Save.</p>'; return; }
  out.innerHTML = '<p class="muted">Calculating…</p>';
  const missM = allTickersDeep(m).filter(pending);
  if (missM.length) return loadPanel(out, missM, () => analyze(m));
  const base = m.name.replace(/[^\w]+/g, '-');
  $$('#mPer button').forEach(b => b.classList.toggle('on', b.textContent === LS.get('dmwp:mper', '1Y')));   // Version History may have cleared these
  try {
    if (tab === 'Summary') await tabSummary(m, out);
    else if (tab === 'Exposure') await tabExposure(m, out);
    else if (tab === 'Performance Chart') await tabPerfChart(m, out);
    else if (tab === 'Returns Analysis') await tabReturns(m, out);
    else if (tab === 'Historical Returns') await tabHistory(m, out);
    else if (tab === 'Risk') { const s = subSeg('dmwp:msub:risk', ['Quantitative Metrics', 'Drawdown Chart'], 'Quantitative Metrics'); if (s.cur === 'Drawdown Chart') await tabDrawdown(m, out, s.html); else { await analyzeLegacy(m, 'Risk'); out.insertAdjacentHTML('afterbegin', s.html); } }
    else if (tab === 'Analysis') { const s = subSeg('dmwp:msub:an', ['Stress tests & factors', 'Correlation', 'Fund Overlap'], 'Stress tests & factors'); if (s.cur === 'Fund Overlap') await overlapTab(m, out, s.html); else { await analyzeLegacy(m, s.cur === 'Correlation' ? 'Correlation' : 'Stress & factors'); out.insertAdjacentHTML('afterbegin', s.html); } }
    else if (tab === 'Notes & Log') await logTab(m, out);
    else if (tab === 'Holdings Matrix') await analyzeLegacy(m, 'Holdings');
    else if (tab === 'Scatter Plot') await tabScatter(m, out);
    else if (tab === 'Efficient Frontier') await tabOptimize(m, out);
    else if (tab === 'Version History') await tabVersions(m, out);
  } catch (e) { console.error(e); out.innerHTML = `<div class="notice warn">Couldn't build this tab: ${esc(e.message)}</div>`; }
  wireSub(out, m); wireDl(out, base);
}

/* ---------- Summary ---------- */
function donutSVG(items, size = 230) {
  const tot = items.reduce((a, x) => a + Math.max(0, x.v), 0) || 1, R = size / 2 - 6, r0 = R * 0.58, c = size / 2;
  let a0 = -Math.PI / 2, paths = '';
  items.forEach(x => { const f = Math.max(0, x.v) / tot; if (f <= 0) return; const a1 = a0 + f * Math.PI * 2 - (f >= .9999 ? 1e-4 : 0); const L = f > .5 ? 1 : 0;
    const p = (rr, a) => `${(c + rr * Math.cos(a)).toFixed(2)},${(c + rr * Math.sin(a)).toFixed(2)}`;
    paths += `<path d="M${p(R, a0)} A${R},${R} 0 ${L} 1 ${p(R, a1)} L${p(r0, a1)} A${r0},${r0} 0 ${L} 0 ${p(r0, a0)} Z" fill="${x.color}"><title>${esc(x.label)} ${(f * 100).toFixed(1)}%</title></path>`; a0 = a1; });
  return `<div class="donut"><svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">${paths}</svg><div class="dleg">${items.filter(x => x.v > 0).map(x => `<div><i style="background:${x.color}"></i>${esc(x.label)}<b>${(x.v / tot * 100).toFixed(1)}%</b></div>`).join('')}</div></div>`;
}
const PAL = ['#0A6CFF', '#F26B21', '#16A34A', '#7C3AED', '#D4A017', '#0E9F9F', '#C2185B', '#5D4037', '#00205B', '#94A3B8', '#E11D48', '#65A30D', '#0891B2', '#A16207', '#4338CA'];
/* fixed-income style box: credit (High/Medium/Low) × interest-rate sensitivity (Limited/Moderate/Extensive) */
function fiBucket(t) {
  const m = metaOf(t), txt = `${m.category || ''} ${m.name || nameOf(t) || ''}`;
  const du = m.bond && (m.bond.Duration ?? m.bond.duration);
  const dur = isNum(du) ? (du < 3.5 ? 'Limited' : du < 6 ? 'Moderate' : 'Extensive') : /ultra|short|floating|limited|0-|1-3|treasury bill|money/i.test(txt) ? 'Limited' : /long|extended|20\+|25\+|10\+/i.test(txt) ? 'Extensive' : 'Moderate';
  let cr = 'High';
  const br = m.bondRatings; if (br) { let w = 0, s = 0; CREDIT.forEach(([k], i) => { const v = br[k]; if (v > 0) { w += v; s += v * (i + 1); } }); const a = w ? s / w : 1; cr = a <= 2.5 ? 'High' : a <= 4.5 ? 'Medium' : 'Low'; }
  if (/high yield|junk|bank loan|leveraged|emerging.*bond|high.?income/i.test(txt)) cr = 'Low'; else if (/treasur|government|tips|mortgage|aggregate/i.test(txt) && !br) cr = 'High';
  return cr + ' ' + dur;
}
async function fiStyle(holdings, depth = 0) {
  const tot = holdings.reduce((a, h) => a + (+h.w || 0), 0) || 1, S = {};
  for (const h of holdings) {
    const w = (+h.w || 0) / tot; if (!w || h.t === 'CASH') continue;
    if (h.t.startsWith('@')) { const sub = modelByRef(h.t); if (sub && depth < 4) Object.entries(await fiStyle(sub.holdings, depth + 1)).forEach(([k, v]) => S[k] = (S[k] || 0) + v * w); continue; }
    const m = metaOf(h.t); let bd = m.assets ? (m.assets.bondPosition || 0) / 100 : /bond|treasur|income|aggregate|credit|muni|yield|duration/i.test(`${m.category || ''} ${m.name || ''}`) ? 1 : 0;
    if (bd > 0) { const k = fiBucket(h.t); S[k] = (S[k] || 0) + w * bd; }
  }
  return S;
}
function boxGrid(S, rows, cols, color = '0,108,255', clickKey = '', sel = '') {
  const tot = Object.values(S).reduce((a, b) => a + b, 0);
  return `<div class="sbox"><div></div>${cols.map(c => `<div class="sbh">${c}</div>`).join('')}${rows.map(r => `<div class="sbr">${r}</div>${cols.map(c => { const k = r + ' ' + c, v = tot ? (S[k] || 0) / tot : 0; return `<div class="sbc ${clickKey ? 'click' : ''} ${sel === k ? 'sel' : ''}" ${clickKey ? `data-${clickKey}="${esc(k)}"` : ''} style="background:rgba(${color},${tot ? Math.min(.95, .06 + v * 2.2).toFixed(2) : .04});color:${v > .22 ? '#fff' : 'inherit'}">${tot ? Math.round(v * 100) + '%' : ''}</div>`; }).join('')}`).join('')}</div>`;
}
const STY_R = ['Large', 'Mid', 'Small'], STY_C = ['Value', 'Blend', 'Growth'], FI_R = ['High', 'Medium', 'Low'], FI_C = ['Limited', 'Moderate', 'Extensive'];
async function tabSummary(m, out) {
  const r = await runModel(m, 'max'); if (r.error) { out.innerHTML = `<p class="muted">${esc(r.error)}</p>`; return; }
  const bm = { holdings: r.bench.map(b => ({ t: b.t, w: b.w })), benchmark: m.benchmark, rebalance: 'M' };
  const rB = await runModel(bm, 'max', undefined, { asBenchmark: true });
  const E = await exposures(m.holdings), EB = await exposures(bm.holdings);
  const er = wavg(E, 'er', 'erCov'), yl = wavg(E, 'yld', 'yldCov'), erB = wavg(EB, 'er', 'erCov'), ylB = wavg(EB, 'yld', 'yldCov');
  const K = ['QTD', 'YTD', '1Y', '3Y', '5Y', '10Y'];
  const ks = `<div class="tbl-wrap"><table class="t kt" id="keyStats"><tr><th class="l">Name</th>${K.map(k => `<th>${k}${/^\d+Y$/.test(k) && k !== '1Y' ? ' <span class="tiny muted">ann.</span>' : ''}</th>`).join('')}<th>Div Yield</th><th>Expense Ratio</th></tr>
    <tr><td class="txt l"><b>${esc(m.name)}</b></td>${K.map(k => { const v = trailing(r.bt, k); return `<td class="${cls(v)}">${pc2(v)}</td>`; }).join('')}<td>${isNum(yl) ? yl.toFixed(2) + '%' : '—'}</td><td>${isNum(er) ? er.toFixed(2) + '%' : '—'}</td></tr>
    <tr><td class="txt l">${esc(benchName(m))}</td>${K.map(k => { const v = rB.error ? null : trailing(rB.bt, k); return `<td class="${cls(v)}">${pc2(v)}</td>`; }).join('')}<td>${isNum(ylB) ? ylB.toFixed(2) + '%' : '—'}</td><td>${isNum(erB) ? erB.toFixed(2) + '%' : '—'}</td></tr></table></div>
    <div class="tiny muted">Model history starts ${esc(r.bt.dates[0])} (earliest common date${r.al.spliced && r.al.spliced.length ? ', with proxies' : ''}); "—" = not enough history. Back-tested, ${m.fee ? `net of ${(+m.fee).toFixed(2)}% advisory fee` : 'no advisory fee'}.</div>`;
  const rows = r.bt.T.map(t => ({ t, cur: r.bt.ew[t] || 0, tgt: r.bt.tw[t] || 0 })).sort((a, b) => b.cur - a.cur);
  const ht = `<div class="tbl-wrap" style="max-height:360px"><table class="t" id="holdingsTable"><tr><th class="l">Ticker</th><th class="l">Name</th><th title="Weight today after drifting since the last rebalance">Current Weight</th><th>Target Weight</th><th>Div Yield</th><th>Expense Ratio</th></tr>
    ${rows.map(x => { const mt = metaOf(x.t), y = mt.yield ?? mt.divYield; return `<tr><td>${tkCell(x.t)}</td><td class="txt l small">${esc(nm(x.t).slice(0, 40))}</td><td><b>${pc2(x.cur)}</b></td><td>${pc2(x.tgt)}</td><td>${isNum(y) ? pc2(y > 1 ? y / 100 : y) : '—'}</td><td>${isNum(mt.erPct) ? mt.erPct.toFixed(2) + '%' : '—'}</td></tr>`; }).join('')}</table></div>`;
  const ac = subSeg('dmwp:msub:donut', ['Asset Allocation', 'Holdings'], 'Asset Allocation');
  const AC = { Stocks: '#0A6CFF', Bonds: '#F26B21', Cash: '#16A34A', Other: '#94A3B8' };
  const items = ac.cur === 'Holdings' ? rows.map((x, i) => ({ label: x.t.replace(/^@/, '◧ '), v: x.cur, color: PAL[i % PAL.length] })) : Object.entries(E.asset).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: k === 'Stocks' ? 'Equity' : k === 'Bonds' ? 'Fixed Income' : k, v, color: AC[k] || '#94A3B8' }));
  const sb = subSeg('dmwp:msub:sbox', ['Equity', 'Fixed Income'], 'Equity');
  const styleN = Object.fromEntries(Object.entries(E.style).map(([k, v]) => [k.replace(/ (Blend|Core)$/, ' Blend'), v]));
  const fi = sb.cur === 'Fixed Income' ? await fiStyle(m.holdings) : null;
  const sum = `<div class="kv" style="margin-top:12px">${[['Since ' + r.bt.dates[0], pc2(r.sp.R)], ['Annualized', pc2(r.sp.ann)], ['Volatility', pc2(r.sp.vol)], ['Sharpe', fmt.x(r.sp.sharpe)], ['Max drawdown', pc2(r.sp.mdd)], ['Rebalancing', ({ M: 'Monthly', Q: 'Quarterly', A: 'Annually', N: 'None (drift)' })[m.rebalance || 'Q']]].map(([k, v]) => `<div>${esc(k)}<b>${v}</b></div>`).join('')}</div>`;
  out.innerHTML = `${historyNotice(r.al, r.i0, [m])}<div class="kgrid">
    <div>${panel('Key Stats', ks, csvBtn('keyStats'))}${panel('Holdings Chart', ac.html + donutSVG(items))}</div>
    <div>${panel('Holdings Table', ht, csvBtn('holdingsTable'))}${panel('Style Box', sb.html + (sb.cur === 'Equity' ? boxGrid(styleN, STY_R, STY_C) : boxGrid(fi, FI_R, FI_C, '242,107,33')) + `<div class="tiny muted">${sb.cur === 'Equity' ? 'Equity portion, from fund categories / market cap.' : 'Bond portion: credit quality × interest-rate sensitivity (duration where reported, otherwise fund category).'}</div>`)}</div></div>${sum}`;
  setTimeout(() => wireProxy(out, [m], () => analyze(m)), 0);
}

/* ---------- Exposure ---------- */
const XSUBS = [['Asset Allocation', 'asset'], ['Equity Sectors', 'sector'], ['Styles', 'style'], ['Region', 'region'], ['Country', 'country'], ['Credit Quality', 'credit'], ['Fixed Income Style', 'fi']];
const ALBL = { Stocks: 'Equity', Bonds: 'Fixed Income' };
async function perHolding(m) {
  const tot = m.holdings.reduce((a, h) => a + (+h.w || 0), 0) || 1, H = [];
  for (const h of m.holdings) { if (!(+h.w > 0)) continue; const e = await exposures([{ t: h.t, w: 1 }]); e.fi = await fiStyle([{ t: h.t, w: 1 }]);
    if (h.t.startsWith('@')) { const sub = modelByRef(h.t); const C = {}; if (sub) { const st = sub.holdings.reduce((a, x) => a + (+x.w || 0), 0) || 1; for (const x of sub.holdings) { const c = await countryOf(x.t); Object.entries(c.m).forEach(([k, v]) => C[k] = (C[k] || 0) + v * (+x.w || 0) / st); } } e.country = C; e.countrySrc = 'sleeve'; }
    else { const c = await countryOf(h.t); e.country = c.m; e.countrySrc = c.src; } e.style = Object.fromEntries(Object.entries(e.style).map(([k, v]) => [k.replace(/ (Blend|Core)$/, ' Blend'), v])); H.push({ t: h.t, w: h.w / tot, e }); }
  return H;
}
async function tabExposure(m, out) {
  const s = subSeg('dmwp:msub:x', XSUBS.map(x => x[0]), 'Asset Allocation'); const key = XSUBS.find(x => x[0] === s.cur)[1];
  const vb = LS.get('dmwp:xbench', 'Vs. Benchmark') === 'Vs. Benchmark';
  const bench = parseBlend(m.benchmark || 'SPY');
  const H = await perHolding(m), HB = await perHolding({ holdings: bench.map(b => ({ t: b.t, w: b.w })) });
  const agg = (HH, k) => { const o = {}; HH.forEach(h => Object.entries(h.e[k] || {}).forEach(([c, v]) => o[c] = (o[c] || 0) + v * h.w)); return o; };
  const A = agg(H, key), B = agg(HB, key);
  const lbl = c => key === 'asset' ? (ALBL[c] || c) : c;
  const benchTog = `<div class="seg sm" id="xBench">${['No Benchmark', 'Vs. Benchmark'].map(x => `<button class="${(x === 'Vs. Benchmark') === vb ? 'on' : ''}">${x}</button>`).join('')}</div>`;
  let sel = LS.get('dmwp:xsel:' + key, 'All');
  let left;
  if (key === 'style' || key === 'fi') {
    const R = key === 'style' ? STY_R : FI_R, C = key === 'style' ? STY_C : FI_C;
    if (sel !== 'All' && !R.some(r => C.some(c => r + ' ' + c === sel))) sel = 'All';
    const legend = `<div class="row small" style="gap:14px;margin:4px 0 8px"><span><i class="lsq" style="background:${mColor('model')}"></i>${esc(m.name)}</span>${vb ? `<span><i class="lsq" style="background:#555"></i>${esc(benchName(m))}</span>` : ''}</div>`;
    left = panel(key === 'style' ? 'Style Box' : 'Fixed Income Style', legend + boxGrid(A, R, C, key === 'style' ? '10,108,255' : '242,107,33', 'cell', sel) + (vb ? `<div style="height:10px"></div>` + boxGrid(B, R, C, '85,85,85', 'cell', sel) : '') + `<div class="tiny muted">Tap a box to see which holdings put you there.</div>`, csvBtn('xTbl'));
  } else {
    const keys = [...new Set([...Object.keys(A), ...(vb ? Object.keys(B) : [])])].filter(k => (A[k] || 0) > 5e-5 || (vb && (B[k] || 0) > 5e-5));
    const sortBy = LS.get('dmwp:xsort', 'Weight');
    keys.sort((a, b) => sortBy === 'Name' ? lbl(a).localeCompare(lbl(b)) : sortBy === 'Over / Under' ? ((A[b] || 0) - (B[b] || 0)) - ((A[a] || 0) - (B[a] || 0)) : (A[b] || 0) - (A[a] || 0) || (B[b] || 0) - (B[a] || 0));
    const mx = Math.max(...keys.map(k => Math.max(A[k] || 0, vb ? B[k] || 0 : 0)), .01), md = Math.max(...keys.map(k => Math.abs((A[k] || 0) - (B[k] || 0))), .005);
    const cA = mColor('model');
    left = panel('Portfolio Breakdown', `<div class="row between" style="margin-bottom:6px"><div class="row small" style="gap:14px"><span><i class="lsq" style="background:${cA}"></i>${esc(m.name)}</span>${vb ? `<span><i class="lsq" style="background:#CBD2DC"></i>${esc(benchName(m))}</span>` : ''}</div>
      <select class="in sm" id="xSort">${['Weight', 'Over / Under', 'Name'].map(x => `<option ${x === sortBy ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      <div class="tbl-wrap"><table class="t xb" id="xTbl"><tr><th class="l">${esc(s.cur)}</th><th class="l" style="width:46%"></th>${vb ? '<th class="l" style="width:26%">Over / Under Weight</th>' : ''}</tr>
      ${keys.map(k => { const a = A[k] || 0, b = B[k] || 0, d = a - b; return `<tr class="click ${sel === k ? 'selrow' : ''}" data-cat="${esc(k)}"><td class="txt l">${esc(lbl(k))}</td><td class="l"><div class="xbar"><i style="width:${a / mx * 100}%;background:${cA}"></i><span>${(a * 100).toFixed(1)}%</span></div>${vb ? `<div class="xbar b"><i style="width:${b / mx * 100}%"></i><span>${(b * 100).toFixed(1)}%</span></div>` : ''}</td>${vb ? `<td class="l"><div class="ou"><div class="ou0"></div>${Math.abs(d) >= 5e-5 ? `<i class="${d >= 0 ? 'pos' : 'neg'}" style="width:${Math.abs(d) / md * 46}%"></i><span class="${cls(d)}" style="${d >= 0 ? 'left' : 'right'}:${50 + Math.abs(d) / md * 46}%">${d > 0 ? '+' : ''}${(d * 100).toFixed(1)}%</span>` : ''}</div></td>` : ''}</tr>`; }).join('')}</table></div>
      <div class="tiny muted">Look-through of target weights (model sleeves expanded). ${key === 'country' ? (() => { const cov = H.filter(h => ['FMP', 'stock', 'cash'].includes(h.e.countrySrc)).reduce((a, h) => a + h.w, 0); return `Country weights from FMP cover ${(cov * 100).toFixed(0)}% of the model${cov < .999 ? '; the rest is estimated from fund category and marked (est.) — connect the FMP key in Settings for exact countries' : ''}.`; })() : ''} ${key === 'region' ? 'Regions are estimated from fund category.' : key === 'sector' ? 'Sector mix from each fund\'s reported breakdown or holdings file.' : ''} Tap a row to see the holdings behind it.</div>`, csvBtn('xTbl'));
    if (sel !== 'All' && !keys.includes(sel)) sel = 'All';
  }
  const cats = key === 'style' ? STY_R.flatMap(r => STY_C.map(c => r + ' ' + c)) : key === 'fi' ? FI_R.flatMap(r => FI_C.map(c => r + ' ' + c)) : Object.keys(A).filter(k => A[k] > 5e-5).sort((a, b) => A[b] - A[a]);
  const rows = H.map(h => { const ex = sel === 'All' ? 1 : (h.e[key] || {})[sel] || 0; return { t: h.t, w: h.w, ex, ct: h.w * ex }; }).filter(x => x.ct > 5e-6).sort((a, b) => b.ct - a.ct);
  const right = panel('Holdings Contribution', `<select class="in sm" id="xSel" style="margin-bottom:8px"><option>All</option>${cats.map(c => `<option value="${esc(c)}" ${c === sel ? 'selected' : ''}>${esc(lbl(c))}</option>`).join('')}</select>
    <div class="tbl-wrap"><table class="t" id="xHold"><tr><th class="l">Ticker</th><th class="l">Name</th><th>Weight</th><th title="Share of that holding in the selected ${esc(s.cur.toLowerCase())} bucket">Exposure</th><th>Portfolio Contribution</th></tr>
    ${rows.map(x => `<tr><td>${tkCell(x.t)}</td><td class="txt l small" title="${esc(nm(x.t))}">${esc(nm(x.t).slice(0, 26))}</td><td>${(x.w * 100).toFixed(1)}%</td><td>${(x.ex * 100).toFixed(1)}%</td><td><b>${(x.ct * 100).toFixed(1)}%</b></td></tr>`).join('') || '<tr><td colspan="5" class="muted txt">No holdings in this bucket.</td></tr>'}
    ${rows.length ? `<tr class="tot"><td class="txt">Total</td><td></td><td></td><td></td><td>${(rows.reduce((a, x) => a + x.ct, 0) * 100).toFixed(1)}%</td></tr>` : ''}</table></div>`, csvBtn('xHold'));
  out.innerHTML = `<div class="row between" style="margin-bottom:10px">${s.html}${benchTog}</div><div class="kgrid">${left}${right}</div>`;
  $$('#xBench button').forEach(b => b.onclick = () => { LS.set('dmwp:xbench', b.textContent); analyze(m); });
  if ($('#xSort')) $('#xSort').onchange = e => { LS.set('dmwp:xsort', e.target.value); analyze(m); };
  $('#xSel').onchange = e => { LS.set('dmwp:xsel:' + key, e.target.value); analyze(m); };
  $$('[data-cat]', out).forEach(tr => tr.onclick = () => { LS.set('dmwp:xsel:' + key, sel === tr.dataset.cat ? 'All' : tr.dataset.cat); analyze(m); });
  $$('[data-cell]', out).forEach(c => c.onclick = () => { LS.set('dmwp:xsel:' + key, sel === c.dataset.cell ? 'All' : c.dataset.cell); analyze(m); });
}

/* ---------- Performance Chart ---------- */
async function tabPerfChart(m, out) {
  const s = subSeg('dmwp:msub:pc', ['Performance', 'Rolling Return'], 'Performance');
  const P = mPerNow(), r = await runModel(m, P.p, P.to); if (r.error) { out.innerHTML = `<p class="muted">${esc(r.error)}</p>`; return; }
  const mode = LS.get('dmwp:pcmode', 'Percent'), init = +m.initial || 10000;
  const span = `${r.bt.dates[0]} → ${r.bt.dates[r.bt.dates.length - 1]}`;
  if (s.cur === 'Performance') {
    out.innerHTML = `${s.html}${historyNotice(r.al, r.i0, [m])}${!r.full ? `<div class="notice">Not enough common history for ${esc(P.label)} — showing since ${esc(r.bt.dates[0])}.</div>` : ''}
      <div class="row between" style="margin:6px 0"><div class="row"><span class="small muted">${esc(span)}</span><select class="in sm" id="pcMode">${['Percent', 'Growth of $' + fmt.big(init)].map(x => `<option ${x.startsWith(mode) ? 'selected' : ''}>${x}</option>`).join('')}</select></div>${csvBtn('pcData')}</div>
      <div class="chartcard pcbox"><div id="pcLeg"></div><div id="pcChart" style="height:${innerWidth < 700 ? 330 : 470}px"></div></div><div id="pcData" style="display:none"></div>
      <div class="tiny muted">Total return${m.fee ? `, net of ${(+m.fee).toFixed(2)}% advisory fee` : ''}. Log scale. Click-and-drag (or press-hold-slide) to measure any stretch.</div>`;
    const ch = new Chart($('#pcChart'));
    const draw = () => {
      const cM = mColor('model'), cB = mColor('bench');
      $('#pcLeg').innerHTML = legendChips([{ key: 'model', label: m.name, color: cM }, { key: 'bench', label: benchName(m), color: cB }]); wireLegend($('#pcLeg'), draw);
      const pct = mode === 'Percent';
      ch.set({ log: true, pct, bg: '#FFFFFF', endLabels: true, x: r.bt.dates, series: [{ name: m.name, y: r.bt.val.map(v => v * init), type: 'line', color: cM, mp: r.bt.val }, { name: benchName(m), y: r.bb.val.map(v => v * init), type: 'line', color: cB, mp: r.bb.val }], yfmt: pct ? null : usdK });
    };
    $('#pcData').dataset.csv = ['Date,' + m.name + ',' + benchName(m)].concat(r.bt.dates.map((d, i) => `${d},${((r.bt.val[i] - 1) * 100).toFixed(4)},${((r.bb.val[i] - 1) * 100).toFixed(4)}`)).join('\n');
    draw();
    $('#pcMode').onchange = e => { LS.set('dmwp:pcmode', e.target.value.startsWith('Percent') ? 'Percent' : 'Growth'); analyze(m); };
  } else {
    const win = LS.get('dmwp:rollwin', '1Y'), N = win === '3Y' ? 756 : win === '5Y' ? 1260 : 252, yrs = N / 252;
    const roll = bt => bt.val.map((v, i) => i >= N ? Math.pow(v / bt.val[i - N], 1 / yrs) - 1 : null);
    out.innerHTML = `${s.html}<div class="row" style="margin:6px 0"><span class="small muted">Rolling window</span><div class="seg sm" id="rwin">${['1Y', '3Y', '5Y'].map(x => `<button class="${x === win ? 'on' : ''}">${x}</button>`).join('')}</div><span class="small muted">${esc(span)}</span></div>
      <div class="chartcard pcbox"><div id="rLeg"></div><div id="rChart" style="height:400px"></div></div><div class="tiny muted">Each point = the ${win === '1Y' ? '' : 'annualized '}trailing ${win} return ending that day. Pick a longer range above to see more history.</div>`;
    $$('#rwin button').forEach(b => b.onclick = () => { LS.set('dmwp:rollwin', b.textContent); analyze(m); });
    if (r.bt.val.length <= N + 5) { $('#rChart').innerHTML = `<p class="muted small" style="padding:20px">Pick a range longer than ${win} to see rolling returns.</p>`; return; }
    const rp = roll(r.bt), rb = roll(r.bb), ch = new Chart($('#rChart'));
    const draw = () => { const cM = mColor('model'), cB = mColor('bench'); $('#rLeg').innerHTML = legendChips([{ key: 'model', label: m.name, color: cM }, { key: 'bench', label: benchName(m), color: cB }]); wireLegend($('#rLeg'), draw);
      ch.set({ bg: '#FFFFFF', endLabels: true, x: r.bt.dates.slice(N), series: [{ name: m.name, y: rp.slice(N).map(x => x * 100), type: 'line', color: cM }, { name: benchName(m), y: rb.slice(N).map(x => x * 100), type: 'line', color: cB }], yfmt: v => (v > 0 ? '+' : '') + v.toFixed(0) + '%', zero: true }); };
    draw();
  }
}

/* ---------- Returns Analysis: Contribution & Attribution ---------- */
const CLASSIFY = {
  'Category': t => t === 'CASH' ? 'Cash' : t.startsWith('@') ? 'Sleeve: ' + t.slice(1) : (metaOf(t).category || ({ EQUITY: 'Individual stocks', INDEX: 'Index' })[typeOf(t)] || 'Unclassified'),
  'Asset class': t => { if (t === 'CASH') return 'Cash'; if (t.startsWith('@')) return 'Model sleeve'; const m = metaOf(t), a = m.assets || {}; if (typeOf(t) === 'EQUITY') return 'Equity'; if (isNum(a.bondPosition) || isNum(a.stockPosition)) return (a.bondPosition || 0) > (a.stockPosition || 0) ? 'Fixed income' : 'Equity'; return /bond|treasur|income|aggregate|credit|muni|yield/i.test(`${m.category || ''} ${m.name || ''}`) ? 'Fixed income' : 'Equity'; },
  'Region': t => { if (t === 'CASH') return 'Cash'; if (t.startsWith('@')) return 'Model sleeve'; const R = regionOf(t); return Object.entries(R).sort((a, b) => b[1] - a[1])[0][0]; },
  'Holding': t => t,
};
async function tabReturns(m, out) {
  const s = subSeg('dmwp:msub:ra', ['Contribution', 'Attribution'], 'Contribution');
  const P = mPerNow(), r = await runModel(m, P.p, P.to); if (r.error) { out.innerHTML = `<p class="muted">${esc(r.error)}</p>`; return; }
  const span = `<span class="small muted">${esc(r.bt.dates[0])} → ${esc(r.bt.dates[r.bt.dates.length - 1])}</span>`;
  const short = !r.full ? `<div class="notice">Not enough common history for ${esc(P.label)} — showing since ${esc(r.bt.dates[0])}.</div>` : '';
  if (s.cur === 'Contribution') {
    const rows = r.contrib.map(x => ({ ...x, sw: x.t === 'FEE' ? null : r.bt.wd[x.t][0], ew: x.t === 'FEE' ? null : r.bt.ew[x.t] })).sort((a, b) => (a.t === 'FEE') - (b.t === 'FEE') || b.ct - a.ct);
    const mx = Math.max(...rows.map(x => Math.abs(x.ct)), 1e-9), mxa = Math.max(...rows.map(x => Math.abs(x.act)), 1e-9);
    const bar = (v, mm) => `<span class="cbar"><i class="${v >= 0 ? 'pos' : 'neg'}" style="width:${Math.abs(v) / mm * 100}%"></i></span>`;
    out.innerHTML = `${s.html}${short}<div class="row between" style="margin:6px 0">${span}${csvBtn('raC')}</div><div class="tbl-wrap"><table class="t ra" id="raC"><tr><th class="l">Ticker</th><th class="l">Name</th><th>Start Weight</th><th>Return</th><th>End Weight</th><th class="l" style="min-width:170px">Contribution</th><th class="l hide-sm" style="min-width:150px">vs ${esc(benchName(m))}</th></tr>
      <tr class="tot"><td class="txt">TOTAL</td><td></td><td></td><td></td><td></td><td class="l"><b class="${cls(r.sp.R)}">${pc2(r.sp.R)}</b></td><td class="l hide-sm"><b class="${cls(r.sp.R - r.sb.R)}">${bps(r.sp.R - r.sb.R)}</b> <span class="tiny muted">(${esc(benchName(m))} ${pc2(r.sb.R)})</span></td></tr>
      ${rows.map(x => `<tr><td>${x.t === 'FEE' ? '—' : tkCell(x.t)}</td><td class="txt l small">${x.t === 'FEE' ? `<i>Advisor fees</i> <span class="muted tiny">${(+m.fee).toFixed(2)}%/yr · ${esc((FEE_METHODS.find(x => x[0] === (m.feeFreq || FEE_DEFAULT)) || [])[1] || '')}</span>` : esc(nm(x.t).slice(0, 38))}</td><td>${x.sw === null ? '' : pc2(x.sw)}</td><td class="${cls(x.ret)}">${x.t === 'FEE' ? '' : pc2(x.ret)}</td><td>${x.ew === null ? '' : pc2(x.ew)}</td><td class="l">${bar(x.ct, mx)} <span class="${cls(x.ct)}">${bps(x.ct)}</span></td><td class="l hide-sm">${bar(x.act, mxa)} <span class="${cls(x.act)}">${bps(x.act)}</span></td></tr>`).join('')}</table></div>
      <div class="tiny muted" style="margin-top:6px">Contribution = each holding's share of the model's return (1 bp = 0.01%); the rows add up exactly to the total. "vs ${esc(benchName(m))}" = how much each holding added to or subtracted from the lead over the benchmark (also adds up exactly). Daily drifted weights, Carino-linked. Start/End weight = weight at the start and end of the range, after drift.</div>`;
  } else {
    const ckey = Object.keys(CLASSIFY).includes(LS.get('dmwp:attcls', 'Category')) ? LS.get('dmwp:attcls', 'Category') : 'Category';
    const A = attribution(r, CLASSIFY[ckey]);
    const rows = A.rows.slice().sort((a, b) => b.tot - a.tot);
    const card = (l, v, sub = '') => `<div class="acard"><div class="small muted">${l}</div><div class="big ${typeof v === 'number' && l !== 'Portfolio return' && l !== 'Benchmark return' ? cls(v) : ''}">${typeof v === 'number' ? (l.includes('return') && !l.includes('Active') ? pc2(v) : (v > 0 ? '+' : '') + pc2(v)) : v}</div><div class="tiny muted">${sub}</div></div>`;
    const tr = x => `<tr class="click att" data-c="${esc(x.c)}"><td class="txt l"><span class="caret">›</span> ${esc(x.c)}</td><td>${pc2(x.wp)}</td><td>${pc2(x.wb)}</td><td class="${cls(x.wp - x.wb)}">${pc2(x.wp - x.wb)}</td><td class="${cls(x.rp)}">${pc2(x.rp)}</td><td class="${cls(x.rb)}">${pc2(x.rb)}</td><td class="${cls(isNum(x.rp) && isNum(x.rb) ? x.rp - x.rb : null)}">${isNum(x.rp) && isNum(x.rb) ? pc2(x.rp - x.rb) : '—'}</td><td class="${cls(x.alloc)}">${bps(x.alloc)}</td><td class="${cls(x.sel)}">${bps(x.sel)}</td><td class="${cls(x.tot)}"><b>${bps(x.tot)}</b></td></tr>
      ${x.hold.filter(h => h.w > 0).sort((a, b) => b.sel - a.sel).map(h => `<tr class="attsub" data-p="${esc(x.c)}" style="display:none"><td class="txt l" style="padding-left:28px">${tkCell(h.t)} <span class="tiny muted">${esc(nm(h.t).slice(0, 30))}</span></td><td>${pc2(h.w)}</td><td></td><td></td><td></td><td></td><td></td><td></td><td class="${cls(h.sel)}">${bps(h.sel)}</td><td></td></tr>`).join('')}`;
    out.innerHTML = `${s.html}${short}<div class="row between" style="margin:6px 0">${span}<div class="row"><span class="small muted">Benchmark: <b>${esc(benchName(m))}</b></span><label class="small muted">Classification <select class="in sm" id="attCls">${Object.keys(CLASSIFY).map(k => `<option ${k === ckey ? 'selected' : ''}>${k}</option>`).join('')}</select></label>${csvBtn('raA')}</div></div>
      <div class="acards">${card('Portfolio return', A.Rp)}${card('Benchmark return', A.Rb, esc(benchName(m)))}${card('Active return', A.active, 'after fees')}${card('Allocation effect', A.alloc)}${card('Selection effect', A.sel)}${A.fee ? card('Fees', A.fee) : ''}</div>
      <div class="tbl-wrap"><table class="t ra" id="raA"><tr><th class="l">${esc(ckey)}</th><th>Port. Avg Wt</th><th>Bench Avg Wt</th><th>Active Wt</th><th>Port. Return</th><th>Bench Return</th><th>Active Return</th><th>Allocation</th><th>Selection</th><th>Total Effect</th></tr>
      ${rows.map(tr).join('')}${A.fee ? `<tr><td class="txt l">Advisor fees</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td class="${cls(A.fee)}"><b>${bps(A.fee)}</b></td></tr>` : ''}
      <tr class="tot"><td class="txt">TOTAL</td><td>100.00%</td><td>100.00%</td><td></td><td>${pc2(A.Rp)}</td><td>${pc2(A.Rb)}</td><td class="${cls(A.active)}">${pc2(A.active)}</td><td class="${cls(A.alloc)}">${bps(A.alloc)}</td><td class="${cls(A.sel)}">${bps(A.sel)}</td><td class="${cls(A.active)}"><b>${bps(A.active)}</b></td></tr></table></div>
      <div class="tiny muted" style="margin-top:6px"><b>Allocation</b> = gain from over/under-weighting groups vs the benchmark (did you overweight groups that beat the benchmark?). <b>Selection</b> = gain from what you held inside each group vs the benchmark's own holdings in that group (includes interaction). When a group isn't in the benchmark at all, its whole result counts as selection against the overall benchmark return. Calculated daily on drifted weights (Brinson-Fachler) and linked so Allocation + Selection${A.fee ? ' + Fees' : ''} = Active return exactly. Tap a row to see its holdings.</div>`;
    $('#attCls').onchange = e => { LS.set('dmwp:attcls', e.target.value); analyze(m); };
    $$('tr.att', out).forEach(t => t.onclick = () => { const open = t.classList.toggle('open'); $$(`tr.attsub`, out).filter(x => x.dataset.p === t.dataset.c).forEach(x => x.style.display = open ? '' : 'none'); });
  }
}

/* ---------- Historical Returns ---------- */
async function tabHistory(m, out) {
  const r = await runModel(m, 'max'); if (r.error) { out.innerHTML = `<p class="muted">${esc(r.error)}</p>`; return; }
  const bm = { holdings: r.bench.map(b => ({ t: b.t, w: b.w })), benchmark: m.benchmark, rebalance: 'M' };
  const rB = await runModel(bm, 'max', undefined, { asBenchmark: true });
  const K = [['1D', '1 Day'], ['1W', '1 Week'], ['1M', '1 Month'], ['3M', '3 Month'], ['6M', '6 Month'], ['MTD', 'MTD'], ['QTD', 'QTD'], ['YTD', 'YTD'], ['1Y', '1 Year'], ['3Y', '3 Year CAGR'], ['5Y', '5 Year CAGR'], ['10Y', '10 Year CAGR']];
  const vM = K.map(([k]) => trailing(r.bt, k)), vB = K.map(([k]) => rB.error ? null : trailing(rB.bt, k));
  const s = subSeg('dmwp:msub:mr', ['Portfolio', 'Benchmark', 'Vs. Benchmark'], 'Portfolio');
  const MM = monthMatrix(r.bt), MB = monthMatrix(r.bb), MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const years = [...new Set([...MM.years])].sort();
  const val = (y, i) => { const k = i === null ? null : `${y}-${String(i + 1).padStart(2, '0')}`; const a = k ? MM.M[k] : r.cal[y], b = k ? MB.M[k] : r.calB[y]; return s.cur === 'Portfolio' ? a : s.cur === 'Benchmark' ? b : isNum(a) && isNum(b) ? a - b : undefined; };
  const cell = v => isNum(v) ? `<td class="hm" style="background:${v >= 0 ? `rgba(22,163,74,${Math.min(.55, .12 + Math.abs(v) * (s.cur === 'Vs. Benchmark' ? 8 : 3))})` : `rgba(220,38,38,${Math.min(.55, .12 + Math.abs(v) * (s.cur === 'Vs. Benchmark' ? 8 : 3))})`}">${pc2(v)}</td>` : '<td class="hm na">—</td>';
  out.innerHTML = panel('Trailing Returns', `<div class="tbl-wrap"><table class="t" id="trail"><tr><th class="l">Period</th>${K.map(k => `<th>${k[1]}</th>`).join('')}</tr>
      <tr><td class="txt l"><b>${esc(m.name)}</b></td>${vM.map(v => `<td class="${cls(v)}">${pc2(v)}</td>`).join('')}</tr>
      <tr><td class="txt l">${esc(benchName(m))}</td>${vB.map(v => `<td class="${cls(v)}">${pc2(v)}</td>`).join('')}</tr>
      <tr><td class="txt l">Vs. Benchmark</td>${vM.map((v, i) => { const d = isNum(v) && isNum(vB[i]) ? v - vB[i] : null; return `<td class="${cls(d)}">${pc2(d)}</td>`; }).join('')}</tr></table></div>
      <div class="tiny muted">Model since ${esc(r.bt.dates[0])} (earliest common history); benchmark uses its own full history. 3Y+ are compound annual rates.</div>`, csvBtn('trail'))
    + panel('Monthly Returns', `${s.html}<div class="tbl-wrap"><table class="t mret" id="mret"><tr><th class="l">Year</th><th>Annual</th>${MON.map(x => `<th>${x}</th>`).join('')}</tr>
      ${years.map(y => `<tr><td class="txt l"><b>${y}</b></td>${cell(val(y, null))}${MON.map((_, i) => cell(val(y, i))).join('')}</tr>`).join('')}</table></div>
      <div class="tiny muted">First and current years are partial. ${s.cur === 'Vs. Benchmark' ? 'Model minus benchmark, in percentage points.' : ''}</div>`, csvBtn('mret'));
}

/* ---------- Risk: drawdown chart ---------- */
async function tabDrawdown(m, out, subHtml) {
  const P = mPerNow(), r = await runModel(m, P.p, P.to); if (r.error) { out.innerHTML = subHtml + `<p class="muted">${esc(r.error)}</p>`; return; }
  const freq = LS.get('dmwp:ddfreq', 'Daily');
  const pick = (dates, val) => { if (freq === 'Daily') return { d: dates, v: val }; const d = [], v = []; for (let i = 0; i < dates.length; i++) { const nx = dates[i + 1]; const k = x => { const t = new Date(x + 'T12:00:00Z'); if (freq === 'Monthly') return x.slice(0, 7); t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7)); return t.toISOString().slice(0, 10); }; if (!nx || k(nx) !== k(dates[i])) { d.push(dates[i]); v.push(val[i]); } } return { d, v }; };
  const dd = v => { let pk = -Infinity; return v.map(x => { pk = Math.max(pk, x); return (x / pk - 1) * 100; }); };
  const A = pick(r.bt.dates, r.bt.val), B = pick(r.bb.dates, r.bb.val);
  out.innerHTML = `${subHtml}<div class="row between" style="margin:6px 0"><div class="row"><span class="small muted">${esc(r.bt.dates[0])} → ${esc(r.bt.dates[r.bt.dates.length - 1])}</span><div class="seg sm" id="ddF">${['Daily', 'Weekly', 'Monthly'].map(x => `<button class="${x === freq ? 'on' : ''}">${x}</button>`).join('')}</div></div>${csvBtn('ddData')}</div>
    <div class="chartcard pcbox"><div id="ddLeg"></div><div id="ddChart" style="height:${innerWidth < 700 ? 320 : 440}px"></div></div><div id="ddData" style="display:none"></div>
    <div class="kv" style="margin-top:10px"><div>Max drawdown — model<b class="down">${pc2(r.sp.mdd)}</b></div><div>Max drawdown — ${esc(benchName(m))}<b class="down">${pc2(r.sb.mdd)}</b></div><div>Current — model<b>${pc2(dd(r.bt.val).slice(-1)[0] / 100)}</b></div><div>Current — ${esc(benchName(m))}<b>${pc2(dd(r.bb.val).slice(-1)[0] / 100)}</b></div></div>`;
  $$('#ddF button').forEach(b => b.onclick = () => { LS.set('dmwp:ddfreq', b.textContent); analyze(m); });
  const ch = new Chart($('#ddChart'));
  const draw = () => { const cM = mColor('model'), cB = mColor('bench'); $('#ddLeg').innerHTML = legendChips([{ key: 'model', label: m.name, color: cM }, { key: 'bench', label: benchName(m), color: cB }]); wireLegend($('#ddLeg'), draw);
    ch.set({ bg: '#FFFFFF', endLabels: true, x: A.d, series: [{ name: benchName(m), y: dd(B.v), type: 'area', color: cB }, { name: m.name, y: dd(A.v), type: 'area', color: cM }], yfmt: v => v.toFixed(1) + '%', zero: true }); };
  $('#ddData').dataset.csv = ['Date,' + m.name + ',' + benchName(m)].concat(A.d.map((d, i) => `${d},${dd(A.v)[i].toFixed(3)},${dd(B.v)[i].toFixed(3)}`)).join('\n');
  draw();
}

/* ---------- Scatter Plot ---------- */
const SC_METRICS = { 'Return (ann.)': 'ann', 'Total return': 'R', 'Volatility': 'vol', 'Sharpe': 'sharpe', 'Max drawdown': 'mdd', 'Beta': 'beta', 'Yield': 'yld', 'Expense ratio': 'er', 'Weight': 'w' };
async function tabScatter(m, out) {
  const P = mPerNow(), r = await runModel(m, P.p, P.to); if (r.error) { out.innerHTML = `<p class="muted">${esc(r.error)}</p>`; return; }
  const xK = LS.get('dmwp:scx', 'Volatility'), yK = LS.get('dmwp:scy', 'Return (ann.)');
  const n = r.bt.r.length, yrs = Math.max(n / 252, 1 / 252), rfD = Math.pow(1 + (r.rf || 0), 1 / 252) - 1;
  const stat = (rets, w, t) => { const R = rets.reduce((a, x) => a * (1 + x), 1) - 1, ann = yrs >= 1 ? Math.pow(1 + R, 1 / yrs) - 1 : R, vol = sd(rets) * Math.sqrt(252); let v = 1, pk = 1, mdd = 0; rets.forEach(x => { v *= 1 + x; pk = Math.max(pk, v); mdd = Math.min(mdd, v / pk - 1); }); const mt = t ? metaOf(t) : {}; const y = mt.yield ?? mt.divYield;
    return { R, ann, vol, sharpe: vol ? (mean(rets) - rfD) * 252 / vol : null, mdd, beta: cov(rets, r.bb.r) / (sd(r.bb.r) ** 2 || 1), yld: isNum(y) ? (y > 1 ? y / 100 : y) : null, er: isNum(mt.erPct) ? mt.erPct / 100 : null, w }; };
  const pts = r.bt.T.filter(t => t !== 'CASH').map((t, i) => ({ t, lab: t.replace(/^@/, '◧ '), kind: 'h', c: PAL[i % PAL.length], ...stat(r.bt.hr[t], r.bt.tw[t], t.startsWith('@') ? null : t) }));
  const E = await exposures(m.holdings), EB = await exposures(r.bench.map(b => ({ t: b.t, w: b.w })));
  pts.push({ t: 'MODEL', lab: m.name, kind: 'm', c: mColor('model'), ...stat(r.bt.r, 1), yld: isNum(wavg(E, 'yld', 'yldCov')) ? wavg(E, 'yld', 'yldCov') / 100 : null, er: isNum(wavg(E, 'er', 'erCov')) ? wavg(E, 'er', 'erCov') / 100 : null });
  pts.push({ t: 'BENCH', lab: benchName(m), kind: 'b', c: mColor('bench'), ...stat(r.bb.r, 1), yld: isNum(wavg(EB, 'yld', 'yldCov')) ? wavg(EB, 'yld', 'yldCov') / 100 : null, er: isNum(wavg(EB, 'er', 'erCov')) ? wavg(EB, 'er', 'erCov') / 100 : null });
  const xk = SC_METRICS[xK], yk = SC_METRICS[yK], P2 = pts.filter(p => isNum(p[xk]) && isNum(p[yk]));
  const isPct = k => !['sharpe', 'beta'].includes(k), f = (k, v) => isPct(k) ? (v * 100).toFixed(k === 'er' || k === 'yld' ? 2 : 1) + '%' : v.toFixed(2);
  const W = 860, H = 500, pl = 64, pr = 24, pt = 20, pb = 48;
  let x0 = Math.min(...P2.map(p => p[xk])), x1 = Math.max(...P2.map(p => p[xk])), y0 = Math.min(...P2.map(p => p[yk])), y1 = Math.max(...P2.map(p => p[yk]));
  const px = (x1 - x0) * .1 || Math.abs(x1) * .1 || .01, py = (y1 - y0) * .1 || Math.abs(y1) * .1 || .01; x0 -= px; x1 += px; y0 -= py; y1 += py;
  const X = v => pl + (v - x0) / (x1 - x0) * (W - pl - pr), Y = v => pt + (y1 - v) / (y1 - y0) * (H - pt - pb);
  const tx = niceTicks(x0, x1, 7), ty = niceTicks(y0, y1, 7);
  const svg = `<svg viewBox="0 0 ${W} ${H}" class="scatter" style="width:100%;height:auto;background:#fff;border-radius:8px">
    ${ty.map(v => `<line x1="${pl}" x2="${W - pr}" y1="${Y(v)}" y2="${Y(v)}" stroke="#EEF0F3"/><text x="${pl - 6}" y="${Y(v) + 4}" text-anchor="end" font-size="11" fill="#6B7280">${f(yk, v)}</text>`).join('')}
    ${tx.map(v => `<line y1="${pt}" y2="${H - pb}" x1="${X(v)}" x2="${X(v)}" stroke="#EEF0F3"/><text y="${H - pb + 16}" x="${X(v)}" text-anchor="middle" font-size="11" fill="#6B7280">${f(xk, v)}</text>`).join('')}
    ${y0 < 0 && y1 > 0 ? `<line x1="${pl}" x2="${W - pr}" y1="${Y(0)}" y2="${Y(0)}" stroke="#9CA3AF" stroke-dasharray="3 3"/>` : ''}
    <text x="${(pl + W - pr) / 2}" y="${H - 8}" text-anchor="middle" font-size="12" fill="#374151" font-weight="600">${esc(xK)}</text>
    <text transform="translate(14,${(pt + H - pb) / 2}) rotate(-90)" text-anchor="middle" font-size="12" fill="#374151" font-weight="600">${esc(yK)}</text>
    ${P2.sort((a, b) => (a.kind !== 'h') - (b.kind !== 'h')).map(p => { const rr = p.kind === 'h' ? 5 + Math.sqrt(p.w || 0) * 22 : 9; return `<g><circle cx="${X(p[xk])}" cy="${Y(p[yk])}" r="${rr}" fill="${p.c}" fill-opacity="${p.kind === 'h' ? .55 : .95}" stroke="${p.kind === 'h' ? p.c : '#fff'}" stroke-width="${p.kind === 'h' ? 1 : 2}"${p.kind === 'b' ? ' transform-origin="center"' : ''}><title>${esc(p.lab)}: ${esc(xK)} ${f(xk, p[xk])}, ${esc(yK)} ${f(yk, p[yk])}</title></circle><text x="${X(p[xk]) + rr + 3}" y="${Y(p[yk]) + 4}" font-size="${p.kind === 'h' ? 11 : 12}" font-weight="${p.kind === 'h' ? 500 : 700}" fill="#111827">${esc(p.lab.length > 22 ? p.lab.slice(0, 21) + '…' : p.lab)}</text></g>`; }).join('')}</svg>`;
  const opt = sel => Object.keys(SC_METRICS).map(k => `<option ${k === sel ? 'selected' : ''}>${k}</option>`).join('');
  out.innerHTML = `<div class="row" style="margin:6px 0;gap:12px"><label class="small muted">X axis <select class="in sm" id="scX">${opt(xK)}</select></label><label class="small muted">Y axis <select class="in sm" id="scY">${opt(yK)}</select></label><span class="small muted">${esc(r.bt.dates[0])} → ${esc(r.bt.dates[r.bt.dates.length - 1])}</span></div>
    <div class="chartcard pcbox">${svg}</div>
    <div class="tbl-wrap" style="margin-top:10px"><table class="t" id="scT"><tr><th class="l">Name</th>${Object.keys(SC_METRICS).map(k => `<th>${k}</th>`).join('')}</tr>${pts.map(p => `<tr><td class="txt l">${p.kind === 'h' ? tkCell(p.t) : `<b>${esc(p.lab)}</b>`}</td>${Object.values(SC_METRICS).map(k => `<td>${isNum(p[k]) ? f(k, p[k]) : '—'}</td>`).join('')}</tr>`).join('')}</table></div>
    <div class="tiny muted">Holdings are sized by target weight. Up-and-to-the-left on Return vs Volatility = better risk-adjusted. Yield and expense ratio are current; everything else covers the selected range.</div>${csvBtn('scT')}`;
  $('#scX').onchange = e => { LS.set('dmwp:scx', e.target.value); analyze(m); };
  $('#scY').onchange = e => { LS.set('dmwp:scy', e.target.value); analyze(m); };
}
