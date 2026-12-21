/* ---------- Custom assets (#/assets, #/assets/<CODE>) ----------
   Anything without a market feed — a house, farmland, a business, coins, a collectible, an annuity, a private fund,
   a single bond — kept as dated valuations (+ optional income and cost). It is used in models as #CODE, exactly like a
   ticker: back-tests, Compare models, reports and exposures all pick it up (engine: customSeriesFrom in core.js).
   Synced across devices with the rest of the workspace (WS.assets). Feeds (Zillow, USDA, FRED…) attach later through
   `a.feed`; for now values come from typing, pasting from Excel or a CSV file. */
const ASSET_TEMPLATES = [
  ['House (owner-occupied)', { kind: 'real', yld: 0, cost: 0, desmooth: false, proxy: '', notes: 'Appraisals, assessor values or a Zillow estimate. Add one value per date.' }],
  ['Rental property', { kind: 'real', yld: 5, cost: 1.5, desmooth: true, proxy: 'VNQ', notes: 'Income = net rent ÷ value. Cost = upkeep/management not already netted out.' }],
  ['Farmland', { kind: 'land', yld: 3, cost: 0, desmooth: true, proxy: '', notes: 'Income = cash rent ÷ land value (USDA land values by state are a good yardstick).' }],
  ['Private business', { kind: 'biz', yld: 0, cost: 0, desmooth: true, proxy: 'IWM', notes: 'Valuations from appraisals or a multiple of earnings; income = owner distributions ÷ value.' }],
  ['Private fund / alternative', { kind: 'pe', yld: 0, cost: 0, desmooth: true, proxy: '', notes: 'Quarterly NAVs from statements. Fees are usually already in the NAV.' }],
  ['Gold / silver coins', { kind: 'metal', yld: 0, cost: 0, desmooth: false, proxy: 'GLD', notes: 'Dealer bid or a price-guide value. Track premium over melt in the notes.' }],
  ['Collectible', { kind: 'coll', yld: 0, cost: 0.5, desmooth: true, proxy: '', notes: 'Auction comps or price-guide values; cost = insurance/storage.' }],
  ['Fixed annuity (MYGA)', { kind: 'annuity', yld: 5, cost: 0, desmooth: false, proxy: '', notes: 'One valuation (the premium) and the credited rate as income. Surrender charges are not modeled.' }],
  ['Single bond / CD', { kind: 'bond', yld: 4.5, cost: 0, desmooth: false, proxy: '', notes: 'Purchase price as the first value, coupon/price as income; add market values if you have them.' }],
];
function assetParseDate(s) {
  s = String(s || '').trim().replace(/^"|"$/g, ''); let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  if ((m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/))) { let y = +m[3]; if (y < 100) y += y > (new Date().getFullYear() % 100) + 1 ? 1900 : 2000; return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; }
  if ((m = s.match(/^(\d{4})-(\d{1,2})$/))) { const last = new Date(Date.UTC(+m[1], +m[2], 0)).getUTCDate(); return `${m[1]}-${m[2].padStart(2, '0')}-${last}`; }
  if ((m = s.match(/^(\d{4})$/))) return `${m[1]}-12-31`;
  if ((m = s.match(/^Q([1-4])\s*(\d{4})$/i)) || (m = s.match(/^(\d{4})\s*Q([1-4])$/i))) { const q = /^Q/i.test(s) ? +m[1] : +m[2], y = /^Q/i.test(s) ? m[2] : m[1]; const mo = q * 3, last = new Date(Date.UTC(+y, mo, 0)).getUTCDate(); return `${y}-${String(mo).padStart(2, '0')}-${last}`; }
  const t = Date.parse(s); return isNaN(t) ? null : new Date(t).toISOString().slice(0, 10);
}
function assetParseRows(text) {
  const out = [], bad = [];
  String(text || '').split(/\r?\n/).forEach(line => {
    if (!line.trim()) return;
    // tab (Excel) or semicolon first; for commas, the date is before the first comma and the value may itself contain thousands commas
    let dS, vS, note = '';
    if (line.includes('\t') || line.includes(';')) { const c = line.split(line.includes('\t') ? '\t' : ';').map(x => x.trim()); dS = c[0]; vS = c[1] || ''; note = c.slice(2).join(' '); }
    else { const i = line.indexOf(','); dS = i < 0 ? line : line.slice(0, i); const rest = i < 0 ? '' : line.slice(i + 1); const mm = rest.match(/^\s*"?\s*\$?\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*"?\s*(?:,(.*))?$/); if (mm) { vS = mm[1] + (mm[2] || ''); note = (mm[3] || '').trim(); } else vS = rest; }
    const d = assetParseDate(dS), v = +String(vS).replace(/[$,\s"]/g, '');
    if (d && isFinite(v) && v > 0) out.push([d, v, note.replace(/^"|"$/g, '')]); else if (!/date|value/i.test(line)) bad.push(line.slice(0, 40));
  });
  return { rows: out, bad };
}
function assetCodeFrom(name) { return (String(name || 'ASSET').toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 10) || 'ASSET'); }
function assetUniqueCode(c, self) { let code = c, i = 2; while ((WS.assets || []).some(a => a !== self && String(a.code).toUpperCase() === code)) code = c.slice(0, 9) + i++; return code; }
function assetStats(a, s) {
  // s = customSeriesFrom result (daily) or null; valuation-based stats from the points
  const p = (a.pts || []).slice().sort((x, y) => x[0] < y[0] ? -1 : 1);
  if (!p.length) return null;
  const yrs = (Date.parse(p[p.length - 1][0]) - Date.parse(p[0][0])) / 864e5 / 365.25;
  const pr = p[p.length - 1][1] / p[0][1] - 1, cagr = yrs > 0.25 ? Math.pow(1 + pr, 1 / yrs) - 1 : null;
  const tr = s ? s.ac[s.ac.length - 1] / s.ac[0] - 1 : null, tcagr = s && yrs > 0.25 ? Math.pow(1 + tr, 1 / Math.max(yrs, (Date.parse(s.d[s.d.length - 1]) - Date.parse(s.d[0])) / 864e5 / 365.25)) - 1 : null;
  const rets = []; for (let i = 1; i < p.length; i++) rets.push({ r: p[i][1] / p[i - 1][1] - 1, dt: (Date.parse(p[i][0]) - Date.parse(p[i - 1][0])) / 864e5 / 365.25 });
  let vol = null; if (rets.length >= 3) { const avgDt = rets.reduce((x, y) => x + y.dt, 0) / rets.length, m = rets.reduce((x, y) => x + y.r, 0) / rets.length; vol = Math.sqrt(rets.reduce((x, y) => x + (y.r - m) ** 2, 0) / (rets.length - 1) / Math.max(avgDt, 1 / 365)); }
  return { first: p[0], last: p[p.length - 1], n: p.length, yrs, pr, cagr, tr, tcagr, vol, rho: assetRho(p) };
}
async function vAssets(arg) {
  WS.assets = WS.assets || [];
  if (arg) return vAssetEdit(decodeURIComponent(arg));
  const spy = await prices('SPY'), td = spy && spy.d ? spy.d : [];
  const rows = WS.assets.map(a => { const s = customSeriesFrom(a, td); return { a, s, st: assetStats(a, s), used: WS.models.filter(m => m.holdings.some(h => String(h.t).toUpperCase() === '#' + String(a.code).toUpperCase())).map(m => m.name) }; });
  main().innerHTML = `<div class="row between"><h1>Custom assets</h1><div class="row"><button class="btn pri" id="caNew">+ New custom asset</button></div></div>
    <div class="card"><p class="small" style="margin:0">For anything without a market price feed: real estate, land, a business, private funds, coins, collectibles, annuities, single bonds. Enter dated values (type, paste from Excel, or upload a CSV); income and costs are optional. Put <b>#CODE</b> in any model's holdings and it is back-tested, compared and reported like a fund. Synced to your other devices.</p>
      <div class="row" style="margin-top:8px;gap:6px"><span class="small muted">Start from:</span>${ASSET_TEMPLATES.map(([l], i) => `<button class="btn sm" data-tpl="${i}">${esc(l)}</button>`).join('')}</div></div>
    <div class="card">${rows.length ? `<div class="tbl-wrap"><table class="t"><tr><th class="l">Code</th><th class="l">Name</th><th class="l">Type</th><th>Latest value</th><th class="l">As of</th><th>Values</th><th>Growth / yr</th><th>Income</th><th>Total / yr</th><th class="l">Used in</th></tr>
      ${rows.map(({ a, st, used }) => `<tr><td class="txt l"><a href="#/assets/${encodeURIComponent(a.code)}"><b>#${esc(a.code)}</b></a></td><td class="txt l">${esc(a.name)}</td><td class="txt l small">${esc(assetKind(a.kind)[1])}</td><td>${st ? '$' + Math.round(st.last[1]).toLocaleString('en-US') : '—'}</td><td class="txt l">${st ? esc(st.last[0]) : '—'}</td><td>${st ? st.n : 0}</td><td class="${cls(st && st.cagr)}">${st && isNum(st.cagr) ? fmt.pct(st.cagr, 1) : '—'}</td><td>${+a.yld ? (+a.yld).toFixed(2) + '%' : '—'}</td><td class="${cls(st && st.tcagr)}">${st && isNum(st.tcagr) ? fmt.pct(st.tcagr, 1) : '—'}</td><td class="txt l small">${esc(used.join(', ') || '—')}</td></tr>`).join('')}</table></div>` : '<p class="muted small" style="margin:0">No custom assets yet. Pick a starting point above.</p>'}</div>`;
  const make = async (tpl, label) => {
    const name = await ask('Name for the asset', label || 'New asset'); if (!name) return;
    const a = Object.assign({ id: uid(), name, code: assetUniqueCode(assetCodeFrom(name)), kind: 'other', yld: 0, cost: 0, desmooth: false, rho: '', proxy: '', region: 'United States', pts: [], notes: '' }, JSON.parse(JSON.stringify(tpl || {})));
    a.name = name; WS.assets.push(a); saveWS(); nav('#/assets/' + encodeURIComponent(a.code));
  };
  $('#caNew').onclick = () => make(null);
  $$('[data-tpl]').forEach(b => b.onclick = () => { const [l, t] = ASSET_TEMPLATES[+b.dataset.tpl]; make(t, l); });
}
async function vAssetEdit(code) {
  const a = assetByRef(code); if (!a) { toast('No custom asset #' + code); return nav('#/assets'); }
  a.pts = a.pts || [];
  const save = () => { a.pts.sort((x, y) => x[0] < y[0] ? -1 : 1); saveWS(); };
  const used = () => WS.models.filter(m => m.holdings.some(h => String(h.t).toUpperCase() === '#' + String(a.code).toUpperCase()));
  main().innerHTML = `<a class="small muted" href="#/assets">← Custom assets</a>
    <div class="row between" style="align-items:flex-end"><h1 style="margin:4px 0">${esc(a.name)} <span class="muted" style="font-weight:400">#${esc(a.code)}</span></h1><div class="row"><button class="btn sm" id="caAdd">Add to a model</button><button class="btn sm" id="caDel">Delete</button></div></div>
    <div class="card"><div class="grid g3">
      <label class="small muted">Name<br><input class="in ca" data-k="name" value="${esc(a.name)}" style="width:100%"></label>
      <label class="small muted">Code (used in models as #CODE)<br><input class="in" id="caCode" value="${esc(a.code)}" style="width:100%;text-transform:uppercase"></label>
      <label class="small muted">Type<br><select class="in ca" data-k="kind" style="width:100%">${ASSET_KINDS.map(([k, l]) => `<option value="${k}" ${a.kind === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      <label class="small muted">Income, % a year (rent, interest, credited rate)<br><input class="in ca" data-k="yld" type="number" step="0.01" value="${+a.yld || 0}" style="width:100%"></label>
      <label class="small muted">Costs, % a year (upkeep, insurance, storage, fees)<br><input class="in ca" data-k="cost" type="number" step="0.01" value="${+a.cost || 0}" style="width:100%"></label>
      <label class="small muted">Region<br><input class="in ca" data-k="region" value="${esc(a.region || 'United States')}" style="width:100%"></label>
      <label class="small muted">Stand-in before the first value (optional ticker)<br><input class="in ca" data-k="proxy" value="${esc(a.proxy || '')}" placeholder="e.g. VNQ" style="width:100%;text-transform:uppercase"></label>
      <label class="small" style="align-self:end"><input type="checkbox" class="ca" data-k="desmooth" ${a.desmooth ? 'checked' : ''}> Correct appraisal smoothing</label>
      <label class="small muted">Smoothing ρ (blank = estimate)<br><input class="in ca" data-k="rho" type="number" step="0.05" min="0" max="0.9" value="${a.rho ?? ''}" style="width:100%"></label></div>
      <label class="small muted" style="display:block;margin-top:8px">Notes<textarea class="in ca" data-k="notes" rows="2" style="width:100%">${esc(a.notes || '')}</textarea></label></div>
    <div class="card"><h2>Value over time</h2><div id="caStats"></div><div id="caChart" style="height:280px"></div></div>
    <div class="card"><div class="row between"><h2 style="margin:0">Valuations</h2><div class="row"><button class="btn sm" id="caRow">+ Add value</button><label class="btn sm" style="cursor:pointer">⤒ CSV / text file<input type="file" id="caFile" accept=".csv,.txt,.tsv" style="display:none"></label></div></div>
      <div id="caTbl" style="margin-top:8px"></div>
      <details style="margin-top:8px"><summary class="small">Paste from Excel or a statement</summary><textarea class="in" id="caPaste" rows="5" placeholder="One per line: date, value[, note]&#10;2024-06-30, 650000&#10;12/31/2025	712,500	Appraisal&#10;Q3 2026, 730000" style="width:100%;font-family:var(--mono)"></textarea><div class="row" style="margin-top:6px"><button class="btn sm pri" id="caPasteGo">Add these</button><label class="small"><input type="checkbox" id="caReplace"> Replace all existing values</label></div></details>
      <p class="tiny muted" style="margin:8px 0 0">Dates: 2026-06-30, 6/30/2026, 2026-06 (month end), 2026 (year end) or Q2 2026. Values can be the whole asset or one unit — only the changes matter for returns.</p></div>
    <div class="card"><h2>How it's used</h2><p class="small" style="margin:0">Between valuations the value moves at a steady rate; after the last one it stays flat until you add another. Income minus costs is added every day (reinvested), so the model sees a total return. ${a.desmooth ? '' : 'Appraisal-based values (real estate, land, private funds, businesses) look smoother than the real thing; turn on "Correct appraisal smoothing" for a more honest volatility.'} The stand-in ticker fills history before the first value in model back-tests (set it on the model's holding row as its proxy). Used in: <b id="caUsed">${esc(used().map(m => m.name).join(', ') || 'no models yet')}</b>.</p></div>`;
  const redraw = async () => {
    const spy = await prices('SPY'), td = spy && spy.d ? spy.d : [];
    const s = customSeriesFrom(a, td), st = assetStats(a, s);
    $('#caStats').innerHTML = st ? `<div class="kv"><div>Latest value<b>$${Math.round(st.last[1]).toLocaleString('en-US')}</b></div><div>As of<b>${esc(st.last[0])}</b></div><div>Valuations<b>${st.n} over ${st.yrs.toFixed(1)} yrs</b></div><div>Growth / yr<b class="${cls(st.cagr)}">${isNum(st.cagr) ? fmt.pct(st.cagr, 2) : '—'}</b></div><div>Total return / yr (income − costs added)<b class="${cls(st.tcagr)}">${isNum(st.tcagr) ? fmt.pct(st.tcagr, 2) : '—'}</b></div><div>Volatility (from valuations)<b>${isNum(st.vol) ? fmt.pct(st.vol, 1, false) : 'needs 4+ values'}</b></div><div>Smoothing ρ estimate<b>${isNum(st.rho) ? st.rho.toFixed(2) : 'needs 9+ values'}</b></div>${s && s.rho ? `<div>De-smoothed with ρ<b>${s.rho.toFixed(2)}</b></div>` : ''}</div>` : '<p class="muted small">Add a value to start.</p>';
    if (s && s.d.length > 1) new Chart($('#caChart')).set({ bg: '#FFFFFF', x: s.d, series: [{ name: 'Value', y: s.c, type: 'line', color: '#00205B' }, ...((+a.yld || +a.cost) ? [{ name: 'Total return (value × income − costs)', y: s.ac.map(v => v / s.ac[0] * s.c[0]), type: 'line', color: '#D4AF37', dash: [5, 4] }] : [])], yfmt: v => '$' + fmt.big(v) });
    else $('#caChart').innerHTML = '<p class="muted small">The chart appears once there is a value (and market dates after it).</p>';
    $('#caTbl').innerHTML = `<div class="tbl-wrap"><table class="t"><tr><th class="l">Date</th><th>Value</th><th>Change</th><th class="l">Note</th><th></th></tr>${a.pts.map((p, i) => `<tr><td class="txt l"><input class="in caD" data-i="${i}" type="date" value="${esc(p[0])}"></td><td><input class="in caV" data-i="${i}" type="number" step="any" value="${p[1]}" style="width:130px;text-align:right"></td><td class="${cls(i ? p[1] / a.pts[i - 1][1] - 1 : null)}">${i ? fmt.pct(p[1] / a.pts[i - 1][1] - 1, 1) : ''}</td><td class="txt l"><input class="in caN" data-i="${i}" value="${esc(p[2] || '')}" style="width:100%"></td><td><button class="btn sm" data-x="${i}">✕</button></td></tr>`).join('') || '<tr><td class="txt l muted" colspan="5">No values yet.</td></tr>'}</table></div>`;
    $$('.caD').forEach(el => el.onchange = () => { a.pts[+el.dataset.i][0] = el.value; save(); redraw(); });
    $$('.caV').forEach(el => el.onchange = () => { const v = +el.value; if (v > 0) { a.pts[+el.dataset.i][1] = v; save(); redraw(); } });
    $$('.caN').forEach(el => el.onchange = () => { a.pts[+el.dataset.i][2] = el.value; save(); });
    $$('#caTbl [data-x]').forEach(b => b.onclick = () => { a.pts.splice(+b.dataset.x, 1); save(); redraw(); });
  };
  $$('.ca').forEach(el => el.onchange = () => { const k = el.dataset.k; a[k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? (el.value === '' ? '' : +el.value) : k === 'proxy' ? el.value.trim().toUpperCase() : el.value; save(); if (k === 'name') $('h1').firstChild.textContent = a.name + ' '; redraw(); });
  $('#caCode').onchange = async e => {
    const nc = assetUniqueCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 12) || a.code, a); if (nc === a.code) { e.target.value = a.code; return; }
    const old = '#' + a.code.toUpperCase(), ms = used();
    if (ms.length && !(await sure(`Rename #${a.code} to #${nc}? ${ms.length} model(s) will be updated.`))) { e.target.value = a.code; return; }
    ms.forEach(m => m.holdings.forEach(h => { if (String(h.t).toUpperCase() === old) h.t = '#' + nc; }));
    a.code = nc; save(); location.replace(location.pathname + location.search + '#/assets/' + encodeURIComponent(nc));
  };
  $('#caRow').onclick = () => { const last = a.pts[a.pts.length - 1]; a.pts.push([new Date().toISOString().slice(0, 10), last ? last[1] : 100000, '']); save(); redraw(); };
  const addRows = (text, replace) => { const { rows, bad } = assetParseRows(text); if (!rows.length) return toast('No dated values found' + (bad.length ? ' — check: ' + bad.slice(0, 2).join(' | ') : '')); if (replace) a.pts = []; const m = new Map(a.pts.map(p => [p[0], p])); rows.forEach(r => m.set(r[0], r)); a.pts = [...m.values()]; save(); redraw(); toast(`${rows.length} value${rows.length > 1 ? 's' : ''} added${bad.length ? ` · ${bad.length} line(s) skipped` : ''}`); };
  $('#caPasteGo').onclick = () => addRows($('#caPaste').value, $('#caReplace').checked);
  $('#caFile').onchange = async e => { const f = e.target.files[0]; if (!f) return; addRows(await f.text(), false); e.target.value = ''; };
  $('#caDel').onclick = async () => { const ms = used(); if (!(await sure(ms.length ? `Delete #${a.code}? It is used in ${ms.map(m => m.name).join(', ')} — those holdings will have no price data.` : `Delete #${a.code}?`))) return; WS.assets = WS.assets.filter(x => x !== a); saveWS(); nav('#/assets'); };
  $('#caAdd').onclick = async () => {
    const ms = modelsSorted(); if (!ms.length) return toast('Make a model first');
    const i = await choose('Add #' + a.code + ' to which model?', ms.map(m => m.name)); if (i === null || i === undefined) return;
    const m = ms[+i], w = await ask('Weight in that model (%)', '5'); if (!w || !(+w > 0)) return;
    const before = JSON.parse(JSON.stringify(m)); m.holdings.push({ t: '#' + a.code, w: +w, ...(a.proxy ? { proxy: a.proxy } : {}) }); logModelChange(m, before, 'Added from Custom assets');
    saveWS(); $('#caUsed').textContent = used().map(x => x.name).join(', '); toast(`Added to ${m.name} at ${+w}% — the model now totals ${m.holdings.reduce((s, h) => s + (+h.w || 0), 0).toFixed(1)}%; adjust its other weights in the model editor`);
  };
  redraw();
}
