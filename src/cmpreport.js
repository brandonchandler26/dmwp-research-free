/* ---------- Side-by-side model comparison report (#/report/compare) ----------
   Opened from Compare models › "Click Report". Same look as the single-model report, but every section shows the
   selected models next to each other, with a change column measured from the control (the current model, CMPSEL).
   All models run on one common window (runModels), so the numbers are directly comparable. */
const CMPR_SECTIONS = [['glance', 'Changes at a glance'], ['stats', 'Key statistics'], ['riskscore', 'Risk vs. the S&P 500'], ['growth', 'Growth chart'], ['attrib', 'What drove the difference'], ['holdings', 'Holdings side by side'], ['calendar', 'Calendar-year returns'], ['rolling', 'Rolling returns'], ['drawdown', 'Drawdowns'], ['asset', 'Asset allocation'], ['sector', 'Sector exposure'], ['style', 'Style box & regions'], ['chars', 'Characteristics & cost'], ['top', 'Look-through holdings'], ['intersect', 'Stock intersection'], ['risk', 'Risk statistics'], ['riskc', 'Risk contribution'], ['factors', 'Factor exposures'], ['corr', 'Correlation & up/down months'], ['stress', 'Stress tests'], ['disc', 'Disclosures']];
const CMPR_NEW = ['attrib', 'rolling', 'drawdown', 'style', 'chars', 'riskc', 'corr', 'riskscore', 'intersect', 'factors'];
const CMPR_FACT = ['SPY', 'IWM', 'IWD', 'IWF', 'MTUM', 'QUAL', 'USMV', 'AGG'];
const CMPR_TAX0 = { value: 1000000 };   // account value for dollar ranges (the switching-tax section was removed Dec 20, 2026)
const cmprNeed = (models, bench, cfg) => [...new Set([...models.flatMap(m => allTickersDeep(m)), ...parseBlend(bench).map(b => b.t).filter(t => !t.startsWith('@'))])].filter(pending);   // factor ETFs never block the page: the factors section explains when they're missing   // added Dec 18, 2026: off by default in the printed report (it was tuned to ~5 pages), on in the live view
/* keep a saved section order, add sections that didn't exist when it was saved (before Disclosures) */
function cmprOrder(saved) { const keys = CMPR_SECTIONS.map(s => s[0]); const o = (saved || []).filter(k => keys.includes(k)); keys.forEach(k => { if (!o.includes(k)) { const at = o.indexOf('disc'); at < 0 ? o.push(k) : o.splice(at, 0, k); } }); return o; }
/* The comparison's one selection, shared by Compare models, Side by side, Click Report and saved comparisons:
   dmwp:cmpSel = [control, compared, compared, ...]. The first id is always the control (the current model): it is shown
   first everywhere and every change reads control → compared model, so more weight than the control is a buy and less is
   a sell. (Before Dec 23, 2026 the live view and the report each remembered their own base model, which outlived a new
   selection, and the top table used the order models were created in.) */
const CMPSEL = {
  usable() { return (WS.models || []).filter(m => m.holdings && m.holdings.some(h => h.t && +h.w > 0)); },
  ids() {
    const ok = new Set(CMPSEL.usable().map(m => m.id)), ids = [...new Set(LS.get('dmwp:cmpSel', null) || [])].filter(id => ok.has(id));
    return ids.length ? ids : [...ok].slice(0, 3);
  },
  set(ids) { LS.set('dmwp:cmpSel', [...new Set(ids)]); },
  models() { return CMPSEL.ids().map(id => WS.models.find(m => m.id === id)); },
  /* make id the control. If it was a compared model the two trade places; otherwise it replaces the old control. */
  control(id) { const [c, ...r] = CMPSEL.ids(); if (!id || id === c) return; CMPSEL.set([id, ...(r.includes(id) ? r.map(x => x === id ? c : x) : r)]); },
  toggle(id) { const [c, ...r] = CMPSEL.ids(); if (id === c) return; CMPSEL.set([c, ...(r.includes(id) ? r.filter(x => x !== id) : [...r, id])]); },
  swap() { const [c, d, ...r] = CMPSEL.ids(); if (d) CMPSEL.set([d, c, ...r]); },
};
/* which weights the comparison runs on: one choice for every model, shared by Compare models and Click Report */
const CMPBASIS = { get: () => LS.get('dmwp:cmpbasis', 'today') === 'dated' ? 'dated' : 'today', set: b => LS.set('dmwp:cmpbasis', b) };
const hasPast = ms => ms.some(m => (m.versions || []).length > 1);
const basisSelect = (id, cur) => `<label class="small muted">Back-test uses<br><select class="in" id="${id}" style="width:100%">${Object.entries(BASIS_LABEL).map(([k, l]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${l}${k === 'today' ? ' for the whole period' : ', switching on each change date'}</option>`).join('')}</select></label>`;
const basisBox = (basis, items, A) => `<div class="basisnote" style="margin:12px 0;padding:8px 12px;background:${items.some(x => x.ch) ? '#FFF6DB' : '#F4F6F9'};border-left:3px solid ${A || '#D4AF37'};border-radius:4px;color:#1B2433;font-size:12px;line-height:1.45"><b>How the back-test is calculated: ${items.some(x => x.ch) ? BASIS_LABEL[basis].toLowerCase() : BASIS_LABEL.today.toLowerCase()}.</b> ${esc(basisText(basis, items))}</div>`;
/* in "past allocations" mode the standard wording "at the model weights shown" would be untrue */
const basisDisc = (txt, past) => past ? String(txt).replace('held at the model weights shown', 'held at the allocation recorded for each date (which can differ from the weights shown)') : txt;
const CTL_TAG = '<span class="ctl">Control</span>';
const cmpNames = ms => ms.length < 2 ? (ms[0] || {}).name || '' : ms[0].name + ' → ' + ms.slice(1).map(m => m.name).join(', ');
/* Trades that turn the control into the compared model (funds the model holds directly; stocks inside funds aren't traded) */
const CMPR_TRADE = { ADDED: 'Buy (new)', UP: 'Buy more', REMOVED: 'Sell all', DOWN: 'Sell some' };
const CMPR_BADGE = { ADDED: ['b-NEW', 'Added'], REMOVED: ['b-EXIT', 'Removed'], UP: ['b-ADD', 'Increased'], DOWN: ['b-TRIM', 'Decreased'] };
async function vCmpReport() {
  const all = CMPSEL.models();   // control first
  if (all.length < 2) { main().innerHTML = `<a class="small muted" href="#/models/compare">← Compare models</a><h1>Comparison report</h1><div class="card"><p class="muted">Pick a control and at least one model to compare on Compare models, then tap Click Report.</p></div>`; return; }
  const cfg = LS.get('dmwp:cmpreport', {});
  cfg.order = cmprOrder(cfg.order);
  cfg.on = Object.assign(Object.fromEntries(CMPR_SECTIONS.map(s => [s[0], !CMPR_NEW.includes(s[0])])), cfg.on || {});
  cfg.prepared = cfg.prepared ?? (LS.get('dmwp:report', {}).prepared || ''); cfg.disc = cfg.disc ?? DEFAULT_DISC; cfg.accent = cfg.accent || '#D4AF37';
  cfg.per = cfg.per || LS.get('dmwp:mper', '5Y'); cfg.topN = +cfg.topN || 25;
  delete cfg.base;
  const save = () => LS.set('dmwp:cmpreport', cfg);
  const baseM = () => all[0];
  main().innerHTML = `<div class="noprint"><a class="small muted" href="#/models/compare">← Compare models</a><h1 style="margin:4px 0 10px">Comparison report</h1>
    <div class="card"><div class="grid g3">
      <label class="small muted">Prepared by<br><input class="in" id="qPrep" value="${esc(cfg.prepared)}" style="width:100%"></label>
      <label class="small muted">Prepared for (optional)<br><input class="in" id="qFor" value="${esc(cfg.for || '')}" style="width:100%"></label>
      <label class="small muted">Control (current model)<br><select class="in" id="qBase" style="width:100%">${all.map((m, i) => `<option value="${m.id}" ${i ? '' : 'selected'}>${esc(m.name)}</option>`).join('')}</select></label>
      <label class="small muted">Benchmark (blank = the control's)<br><input class="in" id="qBench" value="${esc(cfg.bench || '')}" placeholder="${esc(baseM().benchmark || 'SPY')}" style="width:100%;text-transform:uppercase"></label>
      <div class="row" style="align-items:flex-end"><label class="small muted">Period<br><select class="in" id="qPer">${PERIODS.map(([l]) => `<option ${l === cfg.per ? 'selected' : ''}>${l}</option>`).join('')}</select></label><label class="small muted">Look-through rows<br><input class="in" id="qTop" type="number" min="5" max="200" value="${cfg.topN}" style="width:80px"></label></div>
      ${hasPast(all) ? basisSelect('qBasis', CMPBASIS.get()) : ''}
      <div class="row" style="align-items:flex-end"><label class="small muted">Accent ${swatch('qAccent', cfg.accent, 'Accent color')}</label><button class="btn pri" id="qPrint">Print / Save PDF</button></div></div>
    <p class="tiny muted" style="margin:8px 0 0">${CTL_TAG} ${esc(cmpNames(all))}. Every change is measured from the control. Change the selection on Compare models.</p>
    <h3 style="margin-top:12px">Pages &amp; order</h3><div id="qSecs"></div>
    <details style="margin-top:8px"><summary class="small">Disclosures text</summary><textarea class="in" id="qDisc" rows="6" style="font-family:var(--sans)">${esc(discText(cfg.disc))}</textarea></details></div></div>
    <div id="qDoc" class="report"><p class="muted" style="padding:16px">Building report…</p></div>`;
  const secs = () => { $('#qSecs').innerHTML = cfg.order.map((k, i) => `<div class="row" style="gap:6px;margin:3px 0"><label class="small" style="min-width:210px"><input type="checkbox" data-k="${k}" ${cfg.on[k] ? 'checked' : ''}> ${esc(CMPR_SECTIONS.find(s => s[0] === k)[1])}</label><button class="btn sm" data-up="${i}" ${i ? '' : 'disabled'}>↑</button><button class="btn sm" data-dn="${i}" ${i < cfg.order.length - 1 ? '' : 'disabled'}>↓</button></div>`).join('');
    $$('#qSecs input').forEach(c => c.onchange = () => { cfg.on[c.dataset.k] = c.checked; save(); build(); });
    $$('#qSecs [data-up]').forEach(b => b.onclick = () => { const i = +b.dataset.up; [cfg.order[i - 1], cfg.order[i]] = [cfg.order[i], cfg.order[i - 1]]; save(); secs(); build(); });
    $$('#qSecs [data-dn]').forEach(b => b.onclick = () => { const i = +b.dataset.dn; [cfg.order[i + 1], cfg.order[i]] = [cfg.order[i], cfg.order[i + 1]]; save(); secs(); build(); }); };
  $('#qPrep').oninput = e => { cfg.prepared = e.target.value; save(); $$('.qPrepOut').forEach(x => x.textContent = cfg.prepared); };
  $('#qFor').oninput = e => { cfg.for = e.target.value; save(); $$('.qForOut').forEach(x => x.textContent = cfg.for ? 'Prepared for ' + cfg.for : ''); };
  $('#qDisc').oninput = e => { cfg.disc = e.target.value; save(); const d = $('#qDiscOut'); if (d) d.textContent = basisDisc(discText(cfg.disc), CMPBASIS.get() === 'dated' && hasPast(all)); };
  if ($('#qBasis')) $('#qBasis').onchange = e => { CMPBASIS.set(e.target.value); build(); };
  $('#qPer').onchange = e => { cfg.per = e.target.value; save(); build(); };
  $('#qBase').onchange = e => { CMPSEL.control(e.target.value); vCmpReport(); };
  $('#qBench').onchange = e => { cfg.bench = e.target.value.trim().toUpperCase(); e.target.value = cfg.bench; save(); build(); };
  $('#qTop').onchange = e => { cfg.topN = Math.max(5, Math.min(200, +e.target.value || 25)); e.target.value = cfg.topN; save(); build(); };
  $('.noprint input[type=color]').oninput = e => { cfg.accent = e.target.value; e.target.parentElement.style.background = cfg.accent; save(); build(); };
  $('#qPrint').onclick = reportPrint;
  const benchStr = () => cfg.bench || baseM().benchmark || 'SPY';
  const need = cmprNeed(all, benchStr(), cfg);
  if (need.length) return loadPanel($('#qDoc'), need, () => vCmpReport());
  let seq = 0;
  const build = async () => { const my = ++seq; await cmpBuild($('#qDoc'), all, cfg, { bench: benchStr(), alive: () => my === seq && !!$('#qDoc') }); };
  secs(); build();
}
/* Build the comparison sections into `doc`. ms = models, control first. opts: bench (blend string), alive() (still wanted?),
   live (render as collapsible cards on the Compare page, interactive charts, no report header), open {key: bool},
   onToggle(key, open). Used by the printed report and by the live view on Compare models. */
async function cmpBuild(doc, ms, cfg, opts = {}) {
  if (!doc) return;
  const live = !!opts.live, alive = opts.alive || (() => doc.isConnected), idp = live ? 'cl' : 'q';
  doc.innerHTML = `<p class="muted" style="padding:16px">${live ? 'Calculating…' : 'Building report…'}</p>`;
  const A = cfg.accent || '#D4AF37', init = 10000, on = k => !!cfg.on[k] && !(live && k === 'disc');
  const basis = CMPBASIS.get(), perV = String(cfg.per).startsWith('from:') ? cfg.per : perVal(cfg.per);
  const R = await runModels(ms, perV, opts.bench, { basis });
  if (!alive()) return;
  if (R.error) { doc.innerHTML = `<p class="muted" style="padding:16px">${esc(R.error)}</p>`; return; }
  const runs = R.runs, n = runs.length, two = n === 2;
  // every report says which weights it ran on and, for a model that changed, what the other way gives (same dates only)
  const chg = ms.map(m => datedChanges(m, R.bb.dates[0])), past = basis === 'dated' && chg.some(Boolean);
  const O = chg.some(Boolean) ? await runModels(ms, perV, opts.bench, { basis: basis === 'today' ? 'dated' : 'today' }) : null;
  if (!alive()) return;
  const sameWin = O && !O.error && O.bb.dates[0] === R.bb.dates[0] && O.bb.dates[O.bb.dates.length - 1] === R.bb.dates[R.bb.dates.length - 1];
  const BI = runs.map((r, k) => ({ name: r.m.name, ch: chg[k], R: r.sp.R, alt: sameWin ? O.runs[k].sp.R : null }));
  R.basis = basis;
  const col = runs.map((r, k) => mColor('m:' + r.m.id, MC_PAL[k % MC_PAL.length]));
  const K = runs.map(r => riskStats(r.bt, R.bb, R.rf)), KB = riskStats(R.bb, R.bb, R.rf);
  const E = await Promise.all(runs.map(r => exposures(r.m.holdings))), EB = await exposures(R.bench.map(b => ({ t: b.t, w: b.w })));
  const LT = on('top') || on('glance') || on('chars') || on('intersect') ? await Promise.all(runs.map(async r => { const box = document.createElement('div'); await holdingsMatrix(r.m, box); return box._rows || []; })) : runs.map(() => []);
  const st = on('stress') ? await stressTable([...runs.map(r => ({ targets: tgOf(r.m.holdings), rebalance: r.m.rebalance, fee: r.m.fee, feeFreq: r.m.feeFreq })), { targets: Object.fromEntries(R.bench.map(b => [b.t, b.w])), rebalance: 'M' }], R.al) : [];
  if (!alive()) return;
  const srcNote = on('disc') ? await dataSourcesNote([...new Set([...runs.flatMap(r => allTickersDeep(r.m)), ...R.bench.map(b => b.t)])]) : '';
  if (!alive()) return;
  const H = cmpHoldings(runs.map(r => r.m.holdings), 0);
  const ltNames = {}; LT.forEach(rows => rows.forEach(x => { const k = x.tk || x.nm; if (k && !ltNames[k]) ltNames[k] = x.nm; }));
  // look-through weights are shares of the whole model (cash and unreported holdings included), as in the single-model
  // report: rescaling them to 100% hid the cash (AAPL 3.83% here, 3.81% there). Only the overlap figure is per 100% of stocks.
  const LL = LT.map(rows => rows.map(x => ({ t: x.tk || x.nm, w: x.tot * 100 }))), HL = cmpHoldings(LL, 0, true), HLn = cmpHoldings(LL, 0);
  const bName = R.bench.map(b => b.t + (R.bench.length > 1 ? ' ' + b.w : '')).join(', ');
  // what the benchmark actually is (a model reference like "@Equity benchmark" is spelled out with its holdings)
  const bModel = R.bench.length === 1 && String(R.bench[0].t).startsWith('@') ? modelByRef(R.bench[0].t) : null;
  const bDesc = bModel ? `${bModel.name} (a model: ${(bModel.holdings || []).filter(h => +h.w > 0).map(h => `${h.t} ${+(+h.w).toFixed(2)}%`).join(', ')}; rebalanced ${({ M: 'monthly', Q: 'quarterly', A: 'annually', N: 'never' })[bModel.rebalance || 'Q']}, no advisory fee${+bModel.fee ? `: the ${(+bModel.fee).toFixed(2)}% fee set on that model is not charged when it is used as a benchmark` : ''})` : R.bench.map(b => `${b.t}${R.bench.length > 1 ? ' ' + b.w + '%' : ''}`).join(', ') + (R.bench.length > 1 ? ' (rebalanced monthly, no advisory fee)' : ' (no advisory fee)');
  const bHold = bModel ? (bModel.holdings || []).filter(h => +h.w > 0).length : R.bench.length, bReb = bModel ? ({ M: 'Monthly', Q: 'Quarterly', A: 'Annually', N: 'None' })[bModel.rebalance || 'Q'] : R.bench.length > 1 ? 'Monthly' : '—';
  const yrsWin = (Date.parse(R.bb.dates[R.bb.dates.length - 1]) - Date.parse(R.bb.dates[0])) / 864e5 / 365.25;
  const FEE_TXT = { D: 'daily accrual', M: 'monthly in arrears', Q: 'quarterly in arrears', QA: 'quarterly in advance', A: 'annually in arrears' };
  const SPL = (R.al.spliced || []).filter(x => runs.some(r => (r.m.holdings || []).some(h => h.t === x.t)));
  const aboutH = on('disc') ? await reportAboutHTML([...new Set([...runs.flatMap(r => allTickersDeep(r.m)), ...R.bench.map(b => b.t)])], { past,
    bench: bDesc + '.',
    fee: runs.map(r => `${r.m.name}: ${+r.m.fee ? `${(+r.m.fee).toFixed(2)}% a year, ${({ D: 'accrued daily', M: 'billed monthly in arrears', Q: 'billed quarterly in arrears', QA: 'billed quarterly in advance', A: 'billed annually in arrears' })[r.m.feeFreq || FEE_DEFAULT]}${feeWindowNote(r.bt, r.m.fee, true)}` : 'none deducted'}`).join('; ') + '. Returns are shown after this fee. Fees taken on billing dates mean a period that is not a whole number of billing periods can carry more or less than a pro-rata fee.',
    standins: standinText(runs.map(r => ({ name: r.m.name, bt: r.bt })), R.al, [...new Set(runs.flatMap(r => allTickersDeep(r.m)))]) }) : '';
  // ---- table helpers ----
  const dot = c => `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${c};margin-right:5px;vertical-align:0"></span>`;
  const short = (s, k = 22) => s.length > k ? s.slice(0, k - 1) + '…' : s;
  const ctl = k => k ? '' : ' ' + CTL_TAG;
  const mHead = () => runs.map((r, k) => `<th title="${esc(r.m.name)}">${dot(col[k])}${esc(r.m.name)}${ctl(k)}</th>`).join('');
  const dHead = () => runs.slice(1).map(r => `<th title="${esc(r.m.name)} minus ${esc(runs[0].m.name)} (control)">${two ? 'Change vs control' : `Δ ${esc(short(r.m.name))} vs control`}</th>`).join('');
  // "a 100/0 model [Control] → New model": the heading above each control → compared model block
  const pairH = j => `<h3 style="margin:10px 0 6px">${dot(col[0])}${esc(runs[0].m.name)} ${CTL_TAG} <span class="muted">→</span> ${dot(col[j])}${esc(runs[j].m.name)}</h3>`;
  const dCells = (v, df, dir) => runs.slice(1).map((r, k) => { const d = isNum(v[k + 1]) && isNum(v[0]) ? v[k + 1] - v[0] : null; return `<td class="${dir ? cls(isNum(d) ? d * dir : null) : ''}"><b>${isNum(d) ? df(d) : '—'}</b></td>`; }).join('');
  // rows: [label, values[], benchValue|undefined, formatter, diffFormatter|null, dir (1 higher is better, -1 lower is better, 0 neutral)]
  const grid = (rows, hasB) => `<div class="tbl-wrap"><table class="t"><tr><th class="l"></th>${mHead()}${hasB ? `<th class="muted">Benchmark</th>` : ''}${dHead()}</tr>${rows.map(([l, v, b, f, df, dir]) => `<tr><td class="txt l">${l}</td>${v.map(x => `<td>${typeof x === 'string' ? esc(x) : f(x)}</td>`).join('')}${hasB ? `<td class="muted">${b === undefined || b === null ? '' : typeof b === 'string' ? esc(b) : f(b)}</td>` : ''}${df ? dCells(v, df, dir) : runs.slice(1).map(() => '<td></td>').join('')}</tr>`).join('')}</table></div>`;
  const P = x => fmt.pct(x), Pu = x => fmt.pct(x, 2, false), X = x => fmt.x(x), dP = d => fmt.pp(d * 100, 2), dX = d => fmt.pp(d, 2);
  const usd = v => isNum(v) ? (v < 0 ? '−$' : '$') + Math.abs(Math.round(v)).toLocaleString('en-US') : '—', dUsd = d => (d >= 0 ? '+$' : '−$') + Math.abs(Math.round(d)).toLocaleString('en-US');
  const open = k => !opts.open || opts.open[k] !== false;
  const sec = (k, title, body, note) => live
    ? `<details class="card cmpsec" data-k="${k}" ${open(k) ? 'open' : ''}><summary><h2 style="display:inline;margin:0">${esc(title)}</h2></summary><div style="margin-top:10px">${body}${note ? `<p class="tiny muted" style="margin-top:6px">${note}</p>` : ''}</div></details>`
    : `<section class="rsec"><h2 style="color:#00205B;border-bottom:2px solid ${A};padding-bottom:4px">${esc(title)}</h2>${body}${note ? `<p class="tiny muted" style="margin-top:4px">${note}</p>` : ''}</section>`;
  const pctW = (o, s) => Object.fromEntries(Object.entries(o).map(([a, b]) => [a, s ? b / s : 0]));
  const sumV = o => Object.values(o).reduce((a, b) => a + b, 0);
  const expoGrid = (objs, objB, label) => {
    const keys = [...new Set([...objs.flatMap(Object.keys), ...Object.keys(objB)])].filter(k => objs.some(o => (o[k] || 0) > 0.0005) || (objB[k] || 0) > 0.0005).sort((a, b) => Math.max(...objs.map(o => o[b] || 0)) - Math.max(...objs.map(o => o[a] || 0)));
    if (!keys.length) return '<p class="small muted">No data.</p>';
    const mx = Math.max(0.01, ...keys.flatMap(k => objs.map(o => o[k] || 0)));
    return `<div class="tbl-wrap"><table class="t"><tr><th class="l">${label}</th>${mHead()}<th class="muted">Benchmark</th>${dHead()}</tr>${keys.map(k => `<tr><td class="txt l">${esc(k)}</td>${objs.map((o, j) => `<td><div style="display:flex;align-items:center;gap:6px;justify-content:flex-end"><span style="display:inline-block;height:6px;width:${Math.round((o[k] || 0) / mx * 46)}px;background:${col[j]};border-radius:2px"></span>${fmt.w((o[k] || 0) * 100, 1)}</div></td>`).join('')}<td class="muted">${fmt.w((objB[k] || 0) * 100, 1)}</td>${dCells(objs.map(o => o[k] || 0), d => fmt.pp(d * 100, 1), 0)}</tr>`).join('')}</table></div>`;
  };
  const wCell = w => `<td>${w ? fmt.w(w, 2) : '<span class="muted">—</span>'}</td>`;
  const holdGrid = (Hx, names, rows) => `<div class="tbl-wrap"><table class="t"><tr><th class="l">Holding</th>${mHead()}${dHead()}</tr>${rows.map(x => `<tr><td class="txt l"><b>${esc(x.t.replace(/^@/, '◧ '))}</b> <span class="nm">${esc(short((names[x.t] || nameOf(x.t) || '').replace(/^Model: /, ''), 40))}</span></td>${x.w.map(w => wCell(w)).join('')}${x.d.slice(1).map((d, k) => { const s = x.st[k + 1], b = CMPR_BADGE[s]; return `<td class="${cls(d)}">${s ? `<b>${fmt.pp(d, 2)}</b> <span class="badge ${b[0]}">${Hx === H ? CMPR_TRADE[s] : b[1]}</span>` : '<span class="muted">—</span>'}</td>`; }).join('')}</tr>`).join('')}
    ${Hx === H ? '' : (() => { const tw = runs.map((r, k) => rows.reduce((a, x) => a + (x.w[k] || 0), 0)); return `<tr class="tot"><td class="txt l">Top ${rows.length} total <span class="tiny muted" style="font-weight:400">share of each model in these stocks</span></td>${tw.map(w => `<td><b>${fmt.w(w, 2)}</b></td>`).join('')}${tw.slice(1).map(w => `<td class="${cls(w - tw[0])}"><b>${fmt.pp(w - tw[0], 2)}</b></td>`).join('')}</tr>`; })()}
    <tr class="tot"><td class="txt l">${Hx === H ? 'Positions' : 'Positions shown'}</td>${runs.map((r, k) => `<td>${Hx === H ? Hx.sum[k].n : rows.filter(x => x.w[k]).length}</td>`).join('')}${runs.slice(1).map((r, k) => `<td class="small">${Hx.sum[k + 1].added} added · ${Hx.sum[k + 1].removed} removed</td>`).join('')}</tr></table></div>`;
  const yrs = [...new Set([...Object.keys(R.calB), ...runs.flatMap(r => Object.keys(r.cal))])].sort().reverse().slice(0, 10);
  const thisY = String(new Date().getFullYear());
  const erOf = e => wavg(e, 'er', 'erCov');
  // compact grid: one column per change type, each cell ticker + change in pp (full weights are in Holdings side by side)
  const changeTable = j => {
    const kinds = ['ADDED', 'UP', 'REMOVED', 'DOWN'], tint = { ADDED: '#EAF6EE', REMOVED: '#FBECEA', UP: '#F3FAF5', DOWN: '#FDF4F1' };
    const L = Object.fromEntries(kinds.map(k => [k, H.rows.filter(x => x.st[j] === k).sort((p, q) => Math.abs(q.d[j]) - Math.abs(p.d[j]))]));
    const nr = Math.max(...kinds.map(k => L[k].length));
    if (!nr) return '<p class="small muted" style="margin-top:8px">No holdings changes — same funds at the same weights.</p>';
    const cell = (k, x) => x ? `<td class="txt l" style="background:${tint[k]}"><b>${esc(x.t.replace(/^@/, '◧ '))}</b> <span class="${cls(x.d[j])}" style="float:right">${fmt.pp(x.d[j], 2)}</span></td>` : '<td></td>';
    return `<p class="small" style="margin:10px 0 0">To go from <b>${esc(runs[0].m.name)}</b> (control) to <b>${esc(runs[j].m.name)}</b>, the trades are:</p><div class="tbl-wrap" style="margin-top:6px"><table class="t cmpchg"><tr>${kinds.map(k => `<th class="l"><span class="badge ${CMPR_BADGE[k][0]}">${CMPR_TRADE[k]}</span> <span class="muted">${L[k].length}</span></th>`).join('')}</tr>
      ${Array.from({ length: nr }, (_, i) => `<tr>${kinds.map(k => cell(k, L[k][i])).join('')}</tr>`).join('')}
      <tr class="tot">${kinds.map(k => { const t = Math.round(L[k].reduce((a, x) => a + x.d[j], 0) * 100) / 100; return `<td class="txt l">${L[k].length ? `Net <span class="${cls(t)}" style="float:right">${fmt.pp(t, 2)}</span>` : ''}</td>`; }).join('')}</tr></table></div>
      <p class="tiny muted" style="margin-top:4px">Change in percentage points of model weight, compared model minus control: + is a buy, − is a sell. Full before/after weights are in Holdings side by side.</p>`;
  };
  // ---- analytics for the newer sections ----
  const ND = R.bb.dates.length - 1;
  const win = ND >= 504 ? 252 : ND >= 130 ? 63 : 0, winLbl = win === 252 ? '1-year' : '3-month';
  const RR = win ? runs.map(r => rollingRet(r.bt.val, win)) : [], RRB = win ? rollingRet(R.bb.val, win) : [];
  const DC = on('attrib') ? runs.map(r => dollarContrib(r.bt)) : [];
  const RC = on('riskc') ? runs.map(r => riskContrib(r.bt, tgOf(r.m.holdings))) : [];
  const MO = runs.map(r => monthlyOf(r.bt.dates, r.bt.val)), MOB = monthlyOf(R.bb.dates, R.bb.val);
  const SPX = {}; if (on('riskscore')) { const s = pending('SPY') ? null : await prices('SPY'); if (s) s.d.forEach((d, i) => { SPX[d] = s.ac[i]; }); }
  const RS = on('riskscore') ? [...runs.map(r => riskVsSpx(r.bt, SPX, R.rf)), riskVsSpx(R.bb, SPX, R.rf)] : [];
  const TX = Object.assign({}, CMPR_TAX0, LS.get('dmwp:cmptax', {}));
  // factor regression on weekly returns: market = SPY − cash, size = IWM − SPY, value = IWD − IWF, momentum/quality/low vol = ETF − SPY, bonds = AGG − cash
  const FN = [['Market (stocks − cash)', 'mkt'], ['Size (small − large)', 'size'], ['Value (value − growth)', 'val'], ['Momentum', 'mom'], ['Quality', 'qual'], ['Low volatility', 'lowv'], ['Bonds (AGG − cash)', 'bond']];
  let FX = null;
  if (on('factors')) {
    const missF = CMPR_FACT.filter(t => pending(t));
    const alF = missF.length ? { dates: [] } : await alignSeries(CMPR_FACT, {}), d0 = R.bb.dates[0];
    if (missF.length) FX = { missing: missF };
    else if (alF.dates.length > 60) {
      const i0 = Math.max(0, _onOrBefore(alF.dates, d0)), ds = alF.dates.slice(i0), W = {};
      CMPR_FACT.forEach(t => W[t] = weeklyOf(ds, alF.px[t].slice(i0)));
      const rfw = Math.pow(1 + (R.rf || 0), 1 / 52) - 1;
      const MW = runs.map(r => weeklyOf(r.bt.dates, r.bt.val)), keys = Object.keys(W.SPY).slice(1).filter(k => MW.every(w => isNum(w[k])) && CMPR_FACT.every(t => isNum(W[t][k])));
      const col = { mkt: k => W.SPY[k] - rfw, size: k => W.IWM[k] - W.SPY[k], val: k => W.IWD[k] - W.IWF[k], mom: k => W.MTUM[k] - W.SPY[k], qual: k => W.QUAL[k] - W.SPY[k], lowv: k => W.USMV[k] - W.SPY[k], bond: k => W.AGG[k] - rfw };
      const X = FN.map(([, k]) => keys.map(col[k]));
      FX = { n: keys.length, from: keys[0], to: keys[keys.length - 1], fits: MW.map(w => keys.length >= 40 ? olsMulti(keys.map(k => w[k] - rfw), X) : null) };
    }
  }
  if (!alive()) return;
  // stock intersection: every fund held directly or through sleeves, with its reported holdings
  let IX = null;
  if (on('intersect')) {
    const funds = [...new Set(LT.flatMap(rows => rows.flatMap(x => Object.keys(x.by || {}).map(TOPS_FUNDKEY))))].slice(0, 24), FH = {};
    for (const f of funds) { const h = await holdingsOf(f); if (h && h.holdings && h.holdings.length) { const tot = h.holdings.reduce((a, x) => a + (+x.w || 0), 0) || 1, m = {}; h.holdings.forEach(x => { const k = x.tk || x.k || x.nm; if (k) m[k] = (m[k] || 0) + (+x.w || 0) / tot; }); FH[f] = { m, complete: h.complete, n: h.holdings.length }; } }
    IX = { funds: Object.keys(FH), FH };
  }
  if (!alive()) return;
  const dRet = runs.map(r => r.bt.r), dRetB = R.bb.r;
  const S = {
    glance: () => sec('glance', 'Changes at a glance', runs.slice(1).map((r, k) => {
      const j = k + 1, s = H.sum[j], sl = HLn.sum[j], b0 = runs[0];
      const kv = [['Holdings', `${H.sum[0].n} → ${s.n}`], ['Holdings overlap', fmt.w(s.overlap, 1)], ['One-way turnover to switch', fmt.w(s.turnover, 1)], ['Look-through stock overlap', LT[0].length && LT[j].length ? fmt.w(sl.overlap, 1) : '—'],
        [isNum(r.sp.ann) && isNum(b0.sp.ann) ? 'Annualized return' : 'Total return', isNum(r.sp.ann) && isNum(b0.sp.ann) ? `<span class="${cls(r.sp.ann - b0.sp.ann)}">${dP(r.sp.ann - b0.sp.ann)} pp</span>` : `<span class="${cls(r.sp.R - b0.sp.R)}">${dP(r.sp.R - b0.sp.R)} pp</span>`], ['Volatility', `<span class="${cls(b0.sp.vol - r.sp.vol)}">${dP(r.sp.vol - b0.sp.vol)} pp</span>`], ['Sharpe ratio', `<span class="${cls(r.sp.sharpe - b0.sp.sharpe)}">${dX(r.sp.sharpe - b0.sp.sharpe)}</span>`], ['Max drawdown', `<span class="${cls(r.sp.mdd - b0.sp.mdd)}">${dP(r.sp.mdd - b0.sp.mdd)} pp</span>`],
        ['Expense ratio', isNum(erOf(E[j])) && isNum(erOf(E[0])) ? `<span class="${cls(erOf(E[0]) - erOf(E[j]))}">${fmt.pp(erOf(E[j]) - erOf(E[0]), 3)} pp</span>` : '—'], ['Stocks / bonds', `${fmt.w((E[0].asset.Stocks || 0) * 100, 0)} / ${fmt.w((E[0].asset.Bonds || 0) * 100, 0)} → ${fmt.w((E[j].asset.Stocks || 0) * 100, 0)} / ${fmt.w((E[j].asset.Bonds || 0) * 100, 0)}`]];
      const fee = x => +x.m.fee ? (+x.m.fee).toFixed(2) + '%' : 'none';
      const feeNote = fee(r) !== fee(b0) ? `<p class="small" style="margin:6px 0;padding:6px 10px;background:#FFF6DB;border-left:3px solid ${A};border-radius:4px">⚠ Advisory fee differs: ${esc(fee(r))} here vs ${esc(fee(b0))} on ${esc(b0.m.name)}. The return differences below include that fee gap, not just the holdings change.</p>` : '';
      return `${pairH(j)}${feeNote}<div class="kv">${kv.map(([a, v]) => `<div>${a}<b>${v}</b></div>`).join('')}</div>${changeTable(j)}`;
    }).join(''), `Every change is the compared model minus the control. Return and risk differences are hypothetical back-tests over the report period.${yrsWin < 1 ? ` The period is under one year (${yrsWin.toFixed(2)} years): differences this short are mostly noise and can reflect one or two holdings' recent runs, so weigh them against longer periods, the stress tests and the holdings changes themselves.` : ''} Overlap = sum of the smaller weight of each holding in both models; turnover = half the sum of all weight changes.`),
    stats: () => sec('stats', 'Key statistics', grid([
      ['Total return', runs.map(r => r.sp.R), R.sb.R, P, dP, 1], ['Annualized return', runs.map(r => r.sp.ann), R.sb.ann, v => isNum(v) ? P(v) : 'n/a (under 1 yr)', dP, 1], ['Volatility', runs.map(r => r.sp.vol), R.sb.vol, Pu, dP, -1],
      ['Sharpe ratio', runs.map(r => r.sp.sharpe), R.sb.sharpe, X, dX, 1], ['Sortino ratio', K.map(k => k.sortino), KB.sortino, X, dX, 1], ['Max drawdown', runs.map(r => r.sp.mdd), R.sb.mdd, P, dP, 1],
      ['Beta', runs.map(r => r.sp.beta), 1, X, dX, 0], [yrsWin < 1 ? 'Alpha (over the period)' : 'Alpha (ann.)', K.map(k => k.alpha), null, P, dP, 1], ['Upside capture', runs.map(r => r.sp.upCap), null, X, dX, 1], ['Downside capture', runs.map(r => r.sp.dnCap), null, X, dX, -1],
      ['Tracking error', runs.map(r => r.sp.te), null, Pu, dP, 0], ['Weighted expense ratio', E.map(erOf), erOf(EB), v => isNum(v) ? v.toFixed(3) + '%' : '—', d => fmt.pp(d, 3), -1],
      ['Advisory fee', runs.map(r => r.m.fee ? `${(+r.m.fee).toFixed(2)}%/yr, ${FEE_TXT[r.m.feeFreq || FEE_DEFAULT] || 'daily accrual'}` : 'not deducted'), 'none', null, null], ['Rebalancing', runs.map(r => ({ M: 'Monthly', Q: 'Quarterly', A: 'Annually', N: 'None' })[r.m.rebalance || 'Q']), bReb, null, null],
      ['Holdings', H.sum.map(s => s.n), bHold, v => String(v), d => fmt.pp(d, 0), 0], ['Underlying positions', LT.map(x => x.length || null), null, v => isNum(v) ? String(v) : '—', d => fmt.pp(d, 0), 0],
    ], true), `Period ${esc(R.bb.dates[0])} – ${esc(R.bb.dates[ND])}, the same window for every model${R.al.limiter && R.i0 === 0 ? ` (start limited by ${esc(R.al.limiter)})` : ''}${R.full ? '' : ' — shorter than the period chosen'}. Benchmark: ${esc(bDesc)}. Beta, alpha, capture and tracking error are vs the benchmark. Risk-free: ${esc(R.rfSrc)}.${yrsWin < 1 ? ' The period is under one year, so returns and alpha are for the period itself, not annualized; read short-period differences with caution.' : ''}${runs.some(r => +r.m.fee && (r.m.feeFreq === 'QA' || r.m.feeFreq === 'A' || r.m.feeFreq === 'Q' || r.m.feeFreq === 'M')) ? ' Advisory fees are taken on billing dates (as on account statements), so a period that is not a whole number of billing periods can carry more or less than a pro-rata fee: billed quarterly in advance, every quarter that starts inside the period is charged in full.' : ''} Hypothetical back-test.`),
    growth: () => sec('growth', `Growth of $${fmt.big(init)}`, `<div class="row" style="gap:12px;margin-bottom:4px">${runs.map((r, k) => `<span class="small">${dot(col[k])}${esc(r.m.name)}${ctl(k)} <b>$${Math.round(r.bt.val[r.bt.val.length - 1] * init).toLocaleString('en-US')}</b></span>`).join('')}<span class="small muted">${dot('#8A93A3')}Benchmark $${Math.round(R.bb.val[ND] * init).toLocaleString('en-US')}</span></div><div id="${idp}G" class="rchart" style="height:340px"></div>`),
    attrib: () => sec('attrib', 'What drove the difference', runs.slice(1).map((r, k) => {
      const j = k + 1, a = DC[0], b = DC[j], ts = [...new Set([...Object.keys(a.by), ...Object.keys(b.by)])];
      const aw = t => (runs[0].bt.avgw[t] || 0) * 100, bw = t => (r.bt.avgw[t] || 0) * 100;
      const rows = ts.map(t => ({ t, ca: a.by[t] || 0, cb: b.by[t] || 0, d: (b.by[t] || 0) - (a.by[t] || 0) })).sort((x, y) => Math.abs(y.d) - Math.abs(x.d));
      const gap = b.net - a.net, top = rows.filter(x => Math.abs(x.d) > 1e-6), pos = top.filter(x => x.d > 0).slice(0, 2), neg = top.filter(x => x.d < 0).slice(0, 2);
      const say = `${esc(r.m.name)} ${gap >= 0 ? 'beat' : 'trailed'} ${esc(runs[0].m.name)} by <b class="${cls(gap)}">${fmt.pp(gap * 100, 2)} pp</b>${pos.length ? `. Biggest help: ${pos.map(x => `<b>${esc(x.t)}</b> (${fmt.pp(x.d * 100, 2)})`).join(', ')}` : ''}${neg.length ? `. Biggest drag: ${neg.map(x => `<b>${esc(x.t)}</b> (${fmt.pp(x.d * 100, 2)})`).join(', ')}` : ''}.`;
      return `${pairH(j)}<p class="small" style="margin:0 0 8px">${say}</p>
        <div class="tbl-wrap"><table class="t"><tr><th class="l">Holding</th><th>Avg weight · ${esc(short(runs[0].m.name, 16))}${ctl(0)}</th><th>Avg weight · ${esc(short(r.m.name, 16))}</th><th>Holding return</th><th>Contribution · ${esc(short(runs[0].m.name, 16))}${ctl(0)}</th><th>Contribution · ${esc(short(r.m.name, 16))}</th><th>Effect on difference</th></tr>
        ${top.map(x => { const hr = (r.bt.hr[x.t] || runs[0].bt.hr[x.t] || []).reduce((v, y) => v * (1 + y), 1) - 1; return `<tr><td class="txt l"><b>${esc(x.t.replace(/^@/, '◧ '))}</b> <span class="nm">${esc(short((nameOf(x.t) || '').replace(/^Model: /, ''), 30))}</span></td><td>${aw(x.t) ? fmt.w(aw(x.t), 2) : '—'}</td><td>${bw(x.t) ? fmt.w(bw(x.t), 2) : '—'}</td><td class="${cls(hr)}">${fmt.pct(hr, 1)}</td><td>${fmt.pp(x.ca * 100, 2)}</td><td>${fmt.pp(x.cb * 100, 2)}</td><td class="${cls(x.d)}"><b>${fmt.pp(x.d * 100, 2)}</b></td></tr>`; }).join('')}
        <tr class="tot"><td class="txt l">Holdings (before fees)</td><td></td><td></td><td></td><td>${fmt.pp(a.gross * 100, 2)}</td><td>${fmt.pp(b.gross * 100, 2)}</td><td class="${cls(b.gross - a.gross)}">${fmt.pp((b.gross - a.gross) * 100, 2)}</td></tr>
        <tr><td class="txt l">Advisory fee drag</td><td></td><td></td><td></td><td>${fmt.pp(a.fee * 100, 2)}</td><td>${fmt.pp(b.fee * 100, 2)}</td><td class="${cls(b.fee - a.fee)}">${fmt.pp((b.fee - a.fee) * 100, 2)}</td></tr>
        <tr class="tot"><td class="txt l">Total return</td><td></td><td></td><td></td><td>${fmt.pp(a.net * 100, 2)}</td><td>${fmt.pp(b.net * 100, 2)}</td><td class="${cls(gap)}"><b>${fmt.pp(gap * 100, 2)}</b></td></tr></table></div>`;
    }).join(''), 'Contribution = what each holding added to $1 invested over the period (its daily weight × daily return, compounded), so a model\'s holdings add up exactly to its return before fees. Effect on difference = the compared model\'s contribution minus the control\'s: a holding can matter because its weight changed, because it was added or removed, or because drift and rebalancing left it at a different weight. In percentage points of total return.'),
    holdings: () => sec('holdings', 'Holdings side by side', holdGrid(H, {}, H.rows), `Model weights as entered (normalized to 100%). Sorted by the control's (${esc(runs[0].m.name)}) weight; holdings only in the other model${two ? '' : 's'} are listed after. ◧ = model sleeve.`),
    calendar: () => sec('calendar', 'Calendar-year returns', `<div class="tbl-wrap"><table class="t"><tr><th class="l"></th>${yrs.map(y => `<th>${y}${y === thisY ? ' YTD' : ''}</th>`).join('')}</tr>${runs.map((r, k) => `<tr><td class="txt l">${dot(col[k])}${esc(short(r.m.name))}${ctl(k)}</td>${yrs.map(y => `<td>${fmt.pct(r.cal[y], 1)}</td>`).join('')}</tr>`).join('')}<tr><td class="txt l muted">Benchmark</td>${yrs.map(y => `<td class="muted">${fmt.pct(R.calB[y], 1)}</td>`).join('')}</tr>
      ${runs.slice(1).map(r => `<tr><td class="txt l"><b>${two ? 'Change vs control' : 'Δ ' + esc(short(r.m.name)) + ' vs control'}</b></td>${yrs.map(y => { const d = isNum(r.cal[y]) && isNum(runs[0].cal[y]) ? r.cal[y] - runs[0].cal[y] : null; return `<td class="${cls(d)}"><b>${isNum(d) ? fmt.pp(d * 100, 1) : '—'}</b></td>`; }).join('')}</tr>`).join('')}</table></div>`, `First and last years are partial when the window starts or ends mid-year. Changes in percentage points vs the control (${esc(runs[0].m.name)}).`),
    rolling: () => {
      if (!win) return sec('rolling', 'Rolling returns', '<p class="small muted">The period is too short for rolling returns. Pick 1Y or longer.</p>');
      const med = a => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
      const beat = RR.map(a => a.filter((x, i) => x > RR[0][i] + 1e-12).length / Math.max(1, a.length)), exc = RR.map(a => a.reduce((s, x, i) => s + x - RR[0][i], 0) / Math.max(1, a.length));
      return sec('rolling', `Rolling ${winLbl} returns`, `<div id="${idp}RR" class="rchart" style="height:280px"></div>` + grid([
        ['Median', RR.map(med), med(RRB), P, dP, 1], ['Best', RR.map(a => Math.max(...a)), Math.max(...RRB), P, dP, 1], ['Worst', RR.map(a => Math.min(...a)), Math.min(...RRB), P, dP, 1],
        ['Share of periods positive', RR.map(a => a.filter(x => x > 0).length / a.length), RRB.filter(x => x > 0).length / RRB.length, Pu, dP, 1],
        [`Share of periods ahead of ${esc(short(runs[0].m.name, 20))}`, beat.map((b, i) => i ? b : null), null, v => isNum(v) ? fmt.pct(v, 0, false) : '—', null], [`Average lead over ${esc(short(runs[0].m.name, 20))}`, exc.map((e, i) => i ? e : null), null, v => isNum(v) ? fmt.pct(v) : '—', null],
      ], true), `Every ${winLbl} window inside the period (${RR[0].length} overlapping windows, one per trading day). Shows how consistently one model led the other, not just where the period happened to start and end.`);
    },
    drawdown: () => sec('drawdown', 'Drawdowns', `<div id="${idp}DD" class="rchart" style="height:240px"></div>
      <div class="tbl-wrap"><table class="t"><tr><th class="l">Model</th><th class="l">Peak</th><th class="l">Low</th><th class="l">Recovered</th><th>Depth</th><th>Trading days</th></tr>${[...runs.map((r, k) => ({ nm: r.m.name, c: col[k], v: r.bt.val, tag: ctl(k) })), { nm: 'Benchmark', c: '#8A93A3', v: R.bb.val }].map(x => topDrawdowns(R.bb.dates, x.v, 3).map((d, i) => `<tr><td class="txt l">${i ? '' : dot(x.c) + esc(short(x.nm, 30)) + (x.tag || '')}</td><td class="txt l">${d.peak}</td><td class="txt l">${d.trough}</td><td class="txt l">${d.rec || '<span class="muted">not yet</span>'}</td><td class="${cls(d.depth)}">${fmt.pct(d.depth, 1)}</td><td>${d.days}</td></tr>`).join('')).join('')}</table></div>`, 'The three deepest separate declines from a high for each model inside the period, and how long each took to get back to the old high.'),
    asset: () => sec('asset', 'Asset allocation', expoGrid(E.map(e => e.asset), EB.asset, 'Asset class'), 'Look-through of current weights (sleeves expanded).'),
    sector: () => sec('sector', 'Equity sector exposure', expoGrid(E.map(e => pctW(e.sector, e.asset.Stocks || 1)), pctW(EB.sector, EB.asset.Stocks || 1), 'Sector'), 'Share of each model\'s equity portion.'),
    style: () => sec('style', 'Style box & regions', expoGrid(E.map(e => pctW(e.style, sumV(e.style))), pctW(EB.style, sumV(EB.style)), 'Equity style') + '<div style="height:10px"></div>' + expoGrid(E.map(e => pctW(e.region, sumV(e.region))), pctW(EB.region, sumV(EB.region)), 'Region'), 'Style = market cap and value/growth of the equity portion (Morningstar-style box, from each fund\'s category and holdings). Region = where the holdings are domiciled, stocks and bonds.'),
    chars: () => {
      const yl = e => wavg(e, 'yld', 'yldCov'), pe = e => e.peW && e.pe ? e.peW / e.pe : null, du = e => e.durW ? e.dur / e.durW : null;
      const top10 = rows => rows.length ? rows.slice().sort((a, b) => b.tot - a.tot).slice(0, 10).reduce((a, x) => a + x.tot, 0) : null;
      const effN = rows => rows.length ? 1 / rows.reduce((a, x) => a + x.tot * x.tot, 0) : null;
      const fees = runs.map(r => +r.m.fee || 0), cost = E.map((e, i) => Math.round((erOf(e) || 0) / 100 * 1e6) + Math.round(fees[i] / 100 * 1e6));   // total of the rounded lines, so it adds up
      return sec('chars', 'Characteristics & cost', grid([
        ['Dividend yield (12-month)', E.map(yl), yl(EB), v => isNum(v) ? v.toFixed(2) + '%' : '—', d => fmt.pp(d, 2), 1],
        ['Estimated income per $1M', E.map(e => isNum(yl(e)) ? yl(e) / 100 * 1e6 : null), isNum(yl(EB)) ? yl(EB) / 100 * 1e6 : null, usd, dUsd, 1],
        ['Fund expenses per $1M', E.map(e => isNum(erOf(e)) ? erOf(e) / 100 * 1e6 : null), isNum(erOf(EB)) ? erOf(EB) / 100 * 1e6 : null, usd, dUsd, -1],
        ['Advisory fee per $1M', fees.map(f => f / 100 * 1e6), null, usd, dUsd, -1],
        ['Total annual cost per $1M', cost, null, usd, dUsd, -1],
        ['Price / earnings', E.map(pe), pe(EB), v => isNum(v) ? v.toFixed(1) + '×' : '—', d => fmt.pp(d, 1), 0],
        ...(E.some(e => du(e)) ? [['Duration of bond portion (yrs)', E.map(du), du(EB), v => isNum(v) ? v.toFixed(1) : '—', d => fmt.pp(d, 1), 0]] : []),
        ['Top 10 underlying positions', LT.map(top10), null, v => isNum(v) ? fmt.w(v * 100, 1) : '—', d => fmt.pp(d * 100, 1), 0],
        ['Effective number of stocks', LT.map(effN), null, v => isNum(v) ? Math.round(v).toLocaleString('en-US') : '—', d => fmt.pp(d, 0), 0],
      ], true), 'Weighted from each fund\'s latest ' + feed('FMP', 'Yahoo Finance') + ' data. Price/earnings is the weighted harmonic average (how index providers combine it). Effective number of stocks = 1 ÷ sum of squared look-through weights: how many equal-weighted names would give the same concentration.');
    },
    top: () => { const rows = HL.rows.slice().sort((a, b) => b.max - a.max).slice(0, cfg.topN); const btns = live ? `<div class="row" style="margin-bottom:8px;gap:6px">${runs.filter(r => WS.models.some(x => x.id === r.m.id)).map(r => `<button class="btn sm" data-topwl="${r.m.id}">⭐ Watchlist: ${esc(short(r.m.name, 26))} top stocks (50%)</button><a class="btn sm" href="#/models/topstocks/${r.m.id}">📈 Over time</a><a class="btn sm" href="#/models/cheaper/${r.m.id}">💲 Cheapest mix</a>`).join('')}</div>` : ''; return sec('top', 'Look-through holdings', btns + holdGrid(HL, ltNames, rows), `Top ${rows.length} underlying positions by largest weight in any model, from fund holdings files (some funds report top holdings only). Shows how much the stock-level exposure actually changes.`); },
    risk: () => sec('risk', 'Risk statistics', grid([['Volatility', K.map(k => k.vol), KB.vol, Pu, dP, -1], ['Downside deviation', K.map(k => k.dn), KB.dn, Pu, dP, -1], ['Max drawdown', runs.map(r => r.sp.mdd), R.sb.mdd, P, dP, 1], ['Worst month', K.map(k => k.worst), KB.worst, P, dP, 1], ['Best month', K.map(k => k.best), KB.best, P, dP, 1], ['Positive months', K.map(k => k.pos), KB.pos, Pu, dP, 1], ['Monthly VaR (95%)', K.map(k => k.var95), KB.var95, v => isNum(v) ? P(v) : 'n/a (needs 20+ months)', dP, 1], ['Correlation to benchmark', runs.map(r => r.sp.corr), 1, X, dX, 0]], true)),
    riskc: () => {
      const ok = RC.every(Boolean); if (!ok) return sec('riskc', 'Risk contribution', '<p class="small muted">Not enough daily history to estimate.</p>');
      const ts = [...new Set(RC.flatMap(x => Object.keys(x.share)))].sort((a, b) => (RC[0].share[b] || 0) - (RC[0].share[a] || 0) || Math.max(...RC.map(x => x.share[b] || 0)) - Math.max(...RC.map(x => x.share[a] || 0)));
      const dr = RC.map(x => Object.keys(x.w).reduce((a, t) => a + x.w[t] * x.hvol[t], 0) / x.vol);
      return sec('riskc', 'Risk contribution', `<div class="tbl-wrap"><table class="t"><tr><th class="l">Holding</th>${runs.map((r, k) => `<th title="${esc(r.m.name)}">${dot(col[k])}Weight · ${esc(short(r.m.name, 16))}${ctl(k)}</th><th>Share of risk</th>`).join('')}${two ? '<th>Δ share of risk vs control</th>' : ''}</tr>
        ${ts.map(t => `<tr><td class="txt l"><b>${esc(t.replace(/^@/, '◧ '))}</b> <span class="nm">${esc(short((nameOf(t) || '').replace(/^Model: /, ''), 28))}</span></td>${RC.map(x => `<td class="muted">${x.w[t] ? fmt.w(x.w[t] * 100, 1) : '—'}</td><td><b>${x.share[t] ? fmt.w(x.share[t] * 100, 1) : '—'}</b></td>`).join('')}${two ? `<td class="${cls(-((RC[1].share[t] || 0) - (RC[0].share[t] || 0)))}">${fmt.pp(((RC[1].share[t] || 0) - (RC[0].share[t] || 0)) * 100, 1)}</td>` : ''}</tr>`).join('')}
        <tr class="tot"><td class="txt l">Portfolio volatility</td>${RC.map(x => `<td></td><td>${fmt.pct(x.vol, 2, false)}</td>`).join('')}${two ? `<td>${fmt.pp((RC[1].vol - RC[0].vol) * 100, 2)}</td>` : ''}</tr>
        <tr><td class="txt l">Diversification ratio</td>${dr.map(d => `<td></td><td>${d.toFixed(2)}</td>`).join('')}${two ? `<td>${fmt.pp(dr[1] - dr[0], 2)}</td>` : ''}</tr></table></div>`, `Share of each model's volatility that comes from each holding at target weights, using daily returns over the period (${esc(R.bb.dates[0])} – ${esc(R.bb.dates[ND])}). A holding with a bigger share of risk than of weight is a risk concentrator. Diversification ratio = weighted average of holdings' volatility ÷ portfolio volatility (higher = more diversification benefit). This volatility holds the target weights constant and is before the advisory fee, so it differs slightly from Key statistics, which follows the actual drifting weights after fees.`);
    },
    corr: () => {
      const names = [...runs.map(r => r.m.name), 'Benchmark'], rs = [...dRet, dRetB], cc = [...col, '#8A93A3'];
      const heat = v => !isNum(v) ? '' : `background:rgba(0,32,91,${Math.max(0, Math.min(1, (v - 0.5) * 2)) * 0.28})`;
      const mat = `<div class="tbl-wrap"><table class="t"><tr><th class="l">Daily return correlation</th>${names.map((nm, i) => `<th>${dot(cc[i])}${esc(short(nm, 24))}${ctl(i)}</th>`).join('')}</tr>${names.map((nm, i) => `<tr><td class="txt l">${dot(cc[i])}${esc(short(nm, 30))}${ctl(i)}</td>${names.map((_, j) => { const v = i === j ? 1 : corrOf(rs[i], rs[j]); return `<td style="${heat(v)}">${isNum(v) ? v.toFixed(3) : '—'}</td>`; }).join('')}</tr>`).join('')}</table></div>`;
      const up = MOB.map((x, i) => x.r > 0 ? i : -1).filter(i => i >= 0), dn = MOB.map((x, i) => x.r < 0 ? i : -1).filter(i => i >= 0);
      const avgAt = (mo, ix) => ix.length ? ix.reduce((a, i) => a + (mo[i] ? mo[i].r : 0), 0) / ix.length : null;
      const bat = MO.map((mo, k) => k ? mo.filter((x, i) => MO[0][i] && x.r > MO[0][i].r + 1e-12).length / Math.max(1, mo.length) : null);
      const rel = MO.map((mo, k) => k ? mo.map((x, i) => x.r - (MO[0][i] ? MO[0][i].r : 0)) : null);
      return sec('corr', 'Correlation & up/down months', mat + '<div style="height:10px"></div>' + grid([
        ['Months in period', MO.map(mo => mo.length), MOB.length, v => String(v), null],
        [`Average month when benchmark rose (${up.length})`, MO.map(mo => avgAt(mo, up)), avgAt(MOB, up), P, dP, 1],
        [`Average month when benchmark fell (${dn.length})`, MO.map(mo => avgAt(mo, dn)), avgAt(MOB, dn), P, dP, 1],
        [`Months ahead of ${esc(short(runs[0].m.name, 20))}`, bat, null, v => isNum(v) ? fmt.pct(v, 0, false) : '—', null],
        [`Best month vs ${esc(short(runs[0].m.name, 20))}`, rel.map(a => a ? Math.max(...a) : null), null, v => isNum(v) ? fmt.pp(v * 100, 2) + ' pp' : '—', null],
        [`Worst month vs ${esc(short(runs[0].m.name, 20))}`, rel.map(a => a ? Math.min(...a) : null), null, v => isNum(v) ? fmt.pp(v * 100, 2) + ' pp' : '—', null],
      ], true), 'Correlation near 1.00 means two models move almost in lockstep day to day, so the change is a fine-tune rather than a different strategy. Up/down months use calendar months (first and last can be partial).');
    },
    riskscore: () => {
      const nm = [...runs.map(r => r.m.name), 'Benchmark'], cc = [...col, '#8A93A3'], V = +TX.value || 1e6;
      const bar = p => `<div style="position:relative;height:10px;border-radius:5px;background:linear-gradient(90deg,#2E8B57,#D4AF37 50%,#C0392B);margin:8px 0 2px"><span style="position:absolute;left:calc(50% - 1px);top:-3px;width:2px;height:16px;background:#5B6472"></span><span style="position:absolute;left:calc(${Math.max(0, Math.min(100, p * 50))}% - 7px);top:-4px;width:14px;height:18px;border-radius:4px;background:#00205B;border:2px solid #fff"></span></div><div class="tiny muted" style="display:grid;grid-template-columns:1fr auto 1fr"><span>0</span><span>100 · S&amp;P 500</span><span style="text-align:right">200+</span></div>`;
      const p0 = x => (x * 100).toFixed(0) + '%', vS = (RS.find(x => x && isNum(x.volS)) || {}).volS, any = RS.some(Boolean);
      return sec('riskscore', 'Risk vs. the S&P 500', !any ? '<p class="small muted">Needs at least 40 trading days in the period.</p>' : `<label class="small muted noprint">Account value <input class="in cmptax" data-k="value" type="number" step="10000" value="${V}" style="width:130px"></label><div class="grid g3">${RS.map((x, i) => !x ? '' : `<div class="card" style="margin:0;padding:12px;border:1px solid var(--line)"><div class="small">${dot(cc[i])}<b>${esc(short(nm[i], 34))}</b>${ctl(i)}</div>
        <div style="margin-top:4px"><span style="font-size:30px;font-weight:700;color:#00205B">${isNum(x.rel) ? p0(x.rel) : '—'}</span> <span class="small muted">of the S&amp;P 500's total risk</span></div>${isNum(x.rel) ? bar(x.rel) : ''}
        <div class="kv" style="margin-top:8px"><div>Beta to the S&amp;P 500<b>${isNum(x.beta) ? x.beta.toFixed(2) : '—'}</b></div><div>If the S&amp;P falls 10%, roughly<b>${isNum(x.beta) ? fmt.pct(-0.1 * x.beta, 1) : '—'}</b></div><div>Correlation to the S&amp;P 500<b>${isNum(x.corr) ? x.corr.toFixed(2) : '—'}</b></div><div>Volatility<b>${fmt.pct(x.vol, 1, false)}</b></div><div>95% six-month range<b>${fmt.pct(x.lo, 1)} to ${fmt.pct(x.hi, 1)}</b></div><div>On ${usd(V)}<b>${dUsd(x.lo * V)} to ${dUsd(x.hi * V)}</b></div><div>Worst / best 6 months in this period<b>${isNum(x.worst6) ? fmt.pct(x.worst6, 1) + ' / ' + fmt.pct(x.best6, 1) : '—'}</b></div></div></div>`).join('')}</div>`,
        `Total risk = the model's volatility ÷ the S&P 500's (SPY${isNum(vS) ? ', ' + fmt.pct(vS, 1, false) : ''}) over the same days; it counts every swing. Beta = total risk × correlation; it counts only the part that moves with the S&P 500, so it looks low for bonds, gold or alternatives that swing on their own. The 95% range uses this period's volatility and is centered on what T-bills earned (${fmt.pct((R.rf || 0) / 2, 1)} per six months), not on the period's own return, and it assumes normal returns; real markets have fatter tails, so compare it with the worst six months and the stress tests. A calm period understates all of these. Not Nitrogen's Risk Number.`);
    },
    intersect: () => {
      if (!IX || !IX.funds.length) return sec('intersect', 'Stock intersection', '<p class="small muted">No fund holdings files for these models.</p>');
      const F = IX.funds, ov = (a, b) => { const A = IX.FH[a].m, B = IX.FH[b].m; let s = 0; for (const k in A) if (B[k]) s += Math.min(A[k], B[k]); return s; };
      const heat = v => `background:rgba(192,57,43,${Math.min(1, v / 0.6) * 0.35})`;
      const inM = f => runs.map((r, k) => LT[k].some(x => x.by && Object.keys(x.by).some(l => TOPS_FUNDKEY(l) === f)));
      const mat = `<div class="tbl-wrap"><table class="t"><tr><th class="l">Fund overlap</th>${F.map(f => `<th>${esc(f)}</th>`).join('')}</tr>${F.map(a => `<tr><td class="txt l"><b>${esc(a)}</b> <span class="nm">${inM(a).map((x, k) => x ? dot(col[k]) : '').join('')}${IX.FH[a].complete ? '' : 'top ' + IX.FH[a].n}</span></td>${F.map(b => { if (a === b) return '<td class="muted">—</td>'; const v = ov(a, b); return `<td style="${heat(v)}">${fmt.w(v * 100, 0)}</td>`; }).join('')}</tr>`).join('')}</table></div>`;
      const multi = HL.rows.map(x => { const lt = LT.map(rows => rows.find(y => (y.tk || y.nm) === x.t)); const fs = [...new Set(lt.flatMap(y => y ? Object.keys(y.by || {}).map(TOPS_FUNDKEY) : []))]; return { t: x.t, fs, w: x.w, nfs: lt.map(y => y ? new Set(Object.keys(y.by || {}).map(TOPS_FUNDKEY)).size : 0) }; }).filter(x => x.fs.length >= 2).sort((a, b) => b.fs.length - a.fs.length || Math.max(...b.w) - Math.max(...a.w)).slice(0, cfg.topN);
      const dup = LT.map(rows => rows.filter(x => Object.keys(x.by || {}).length >= 2).reduce((a, x) => a + x.tot, 0));
      const cbtn = live ? `<div class="row" style="margin-bottom:8px;gap:6px">${runs.filter(r => WS.models.some(x => x.id === r.m.id)).map(r => `<a class="btn sm pri" href="#/models/cheaper/${r.m.id}">💲 Show me the cheapest mix for ${esc(short(r.m.name, 24))} that reduces overlap</a>`).join('')}</div>` : '';
      return sec('intersect', 'Stock intersection', cbtn + mat + `<div class="kv" style="margin:10px 0">${runs.map((r, k) => `<div>${dot(col[k])}${esc(short(r.m.name, 24))}${ctl(k)}: in stocks held by 2+ of its funds<b>${fmt.w(dup[k] * 100, 1)}</b></div>`).join('')}</div>
        <div class="tbl-wrap"><table class="t"><tr><th class="l">Stock held by several funds</th>${runs.map((r, k) => `<th title="${esc(r.m.name)}">${dot(col[k])}Funds holding it · ${esc(short(r.m.name, 16))}${ctl(k)}</th><th>Weight</th>`).join('')}<th class="l">Funds</th></tr>${multi.map(x => `<tr><td class="txt l"><b>${esc(x.t)}</b> <span class="nm">${esc(short(ltNames[x.t] || '', 28))}</span></td>${runs.map((r, k) => `<td>${x.nfs[k] || '—'}</td><td>${x.w[k] ? fmt.w(x.w[k], 2) : '—'}</td>`).join('')}<td class="txt l small">${esc(x.fs.join(', '))}</td></tr>`).join('')}</table></div>`,
        'Fund overlap = share of one fund\'s holdings also held by the other, by weight (sum of the smaller of the two weights in each stock). Red = more overlap; dots show which model holds the fund. "top N" = the fund only publishes its largest holdings, so its overlap is understated. Stocks held by 2+ funds in a model are exposure you are buying more than once.');
    },
    factors: () => {
      if (FX && FX.missing) return sec('factors', 'Factor exposures', `<p class="small muted">Waiting for price history for the factor funds (${esc(FX.missing.join(', '))}). They were added to the daily data robot on Dec 18, 2026 and appear after its next run.</p>`);
      if (!FX || !FX.fits || !FX.fits.some(Boolean)) return sec('factors', 'Factor exposures', '<p class="small muted">Needs at least 40 weeks of history for the models and the factor funds (IWD, IWF, MTUM, QUAL, USMV). Pick a longer period, or wait for the next data update if those funds were just added.</p>');
      const tTxt = t => Math.abs(t) >= 1.95 && Math.abs(t) < 2.05 ? t.toFixed(2) : t.toFixed(1);   // two decimals near the |t| = 2 cut-off so '2.0 (n.s.)' never shows
      const fits = FX.fits, sig = t => isNum(t) ? (Math.abs(t) >= 2 ? '' : ' <span class="tiny muted">(n.s.)</span>') : '';
      const rows = FN.map(([l], i) => `<tr><td class="txt l">${esc(l)}</td>${fits.map(f => `<td>${f ? `<b>${f.beta[i].toFixed(2)}</b>${sig(f.t[i])}` : '—'}</td><td class="muted small">${f && isNum(f.t[i]) ? tTxt(f.t[i]) : ''}</td>`).join('')}${two ? `<td class="${''}"><b>${fits[0] && fits[1] ? fmt.pp(fits[1].beta[i] - fits[0].beta[i], 2) : '—'}</b></td>` : ''}</tr>`).join('');
      const shocks = [['Stocks fall 20%', 0, -0.2], ['Small caps lag large caps by 10%', 1, -0.1], ['Value beats growth by 10%', 2, 0.1], ['Momentum stocks lag by 10%', 3, -0.1], ['Quality beats the market by 5%', 4, 0.05], ['Low-volatility stocks beat the market by 5%', 5, 0.05], ['Bonds fall 5% (rates up about 1%)', 6, -0.05]];
      return sec('factors', 'Factor exposures', `<div class="tbl-wrap"><table class="t"><tr><th class="l">Factor</th>${runs.map((r, k) => `<th>${dot(col[k])}${esc(short(r.m.name, 24))}${ctl(k)}</th><th class="muted">t</th>`).join('')}${two ? '<th>Change vs control</th>' : ''}</tr>${rows}
        <tr class="tot"><td class="txt l">Alpha (annualized)</td>${fits.map(f => `<td>${f ? fmt.pct(f.alpha * 52, 2) + sig(f.tA) : '—'}</td><td class="muted small">${f && isNum(f.tA) ? tTxt(f.tA) : ''}</td>`).join('')}${two ? `<td>${fits[0] && fits[1] ? fmt.pp((fits[1].alpha - fits[0].alpha) * 52 * 100, 2) : ''}</td>` : ''}</tr>
        <tr><td class="txt l">R² (share of weekly moves explained)</td>${fits.map(f => `<td>${f ? fmt.w(f.r2 * 100, 1) : '—'}</td><td></td>`).join('')}${two ? '<td></td>' : ''}</tr></table></div>
        <h3 style="margin:12px 0 6px">What a factor move would do (hypothetical)</h3><div class="tbl-wrap"><table class="t"><tr><th class="l">Scenario</th>${runs.map((r, k) => `<th>${dot(col[k])}${esc(short(r.m.name, 24))}${ctl(k)}</th>`).join('')}${two ? '<th>Change vs control</th>' : ''}</tr>${shocks.map(([l, i, sh]) => { const v = fits.map(f => f ? f.beta[i] * sh : null); return `<tr><td class="txt l">${esc(l)}</td>${v.map(x => `<td class="${cls(x)}">${fmt.pct(x, 1)}</td>`).join('')}${two ? `<td class="${cls(isNum(v[0]) && isNum(v[1]) ? v[1] - v[0] : null)}"><b>${isNum(v[0]) && isNum(v[1]) ? fmt.pp((v[1] - v[0]) * 100, 1) : '—'}</b></td>` : ''}</tr>`; }).join('')}</table></div>`,
        `Regression of each model's weekly return (minus cash) on factor ETF spreads, ${esc(FX.from)} – ${esc(FX.to)} (${FX.n} weeks): market = SPY − T-bills, size = IWM − SPY, value = IWD − IWF, momentum = MTUM − SPY, quality = QUAL − SPY, low volatility = USMV − SPY, bonds = AGG − T-bills. Read a loading as "per 1% of that factor's return, the model moves this much". t = t-statistic; (n.s.) = not statistically significant (|t| < 2). Scenarios multiply each loading by the move shown, one at a time, and ignore everything else, so they are rough guides, not forecasts. The bond loading measures sensitivity to interest-rate moves over this sample (stocks also react to rates), not bond holdings: a portfolio with no bonds can still show one. Alpha here is from a short weekly sample and is not a forecast.`);
    },
    stress: () => {
      // stand-ins: a holding younger than a scenario is back-tested there with its proxy's returns (set in the model editor)
      const SP = (R.al.spliced || []);
      const wOf = m => { const hs = (m.holdings || []).filter(h => +h.w > 0), tot = hs.reduce((a, h) => a + +h.w, 0) || 1; return Object.fromEntries(hs.map(h => [h.t, +h.w / tot])); };
      const W = runs.map(r => wOf(r.m));
      const used = sc => runs.map((r, k) => SP.filter(x => x.until > sc.a && W[k][x.t]).map(x => ({ ...x, w: W[k][x.t] })));
      const rows = st.filter(s => s.res[0]);
      const allUsed = [...new Map(rows.flatMap(sc => used(sc).flat()).map(x => [x.t, x])).values()];
      const body = `<div class="tbl-wrap"><table class="t"><tr><th class="l">Scenario</th><th class="l">Dates</th>${mHead()}<th class="muted">Benchmark</th>${dHead()}<th>Weight on stand-ins</th></tr>${rows.map(sc => { const u = used(sc), sw = u.map(a => a.reduce((x, y) => x + y.w, 0)); return `<tr><td class="txt l">${esc(sc.name)}</td><td class="txt l small">${sc.a} – ${sc.b}</td>${runs.map((r, k) => `<td class="${cls(sc.res[k].R)}">${fmt.pct(sc.res[k].R, 1)}${sw[k] > 0.25 ? '†' : ''}</td>`).join('')}<td class="muted">${fmt.pct(sc.res[n].R, 1)}</td>${dCells(sc.res.slice(0, n).map(x => x.R), d => fmt.pp(d * 100, 1), 1)}<td class="small">${sw.map(x => x > 0 ? fmt.w(x * 100, 0) : '0%').join(' / ')}</td></tr>`; }).join('')}</table></div>`;
      const note = 'Back-tested at each model\'s current target weights over each historical window; the models did not exist then and these are not actual results. Scenarios start only where every holding (or its stand-in) and the benchmark have history.'
        + (allUsed.length ? ` Holdings that did not exist yet are represented by a stand-in fund's returns until their own first trading day: ${allUsed.map(x => `${esc(x.t)} → ${esc(x.proxy)} (until ${esc(x.until)})`).join(', ')}. "Weight on stand-ins" is the share of each model (in column order) that is a stand-in during that scenario; † = more than 25%, so the result says more about the stand-ins than the actual funds.` : ' No stand-ins were needed: every holding traded through every scenario shown.');
      return sec('stress', 'Historical stress tests', body, note);
    },
    disc: () => sec('disc', 'Important disclosures', `<p id="qDiscOut" class="small" style="white-space:pre-wrap;line-height:1.5">${esc(basisDisc(discText(cfg.disc), past))}</p>${aboutH}<p class="small" style="line-height:1.5">${esc(srcNote)}</p>`),
  };
  const body = cfg.order.filter(on).map(k => S[k]()).join('');
  doc.innerHTML = live ? basisBox(basis, BI, A) + (body || '<p class="muted small">Turn on a section above.</p>')
    : `<div class="rhead" style="background:#00205B;color:#fff;padding:18px 22px;border-bottom:4px solid ${A}"><div style="font-family:var(--serif);font-size:26px">Research Terminal</div></div>
    <div class="rbanner">${REPORT_BANNER}</div><div style="padding:16px 22px"><div class="row between"><div><div class="small muted">Model comparison report</div><h1 style="margin:2px 0">${esc(cmpNames(runs.map(r => r.m)))}</h1><div class="small">${CTL_TAG} <b>${esc(runs[0].m.name)}</b> is the current model. Every change is measured from it.</div><div class="small qForOut">${cfg.for ? 'Prepared for ' + esc(cfg.for) : ''}</div></div><div class="small" style="text-align:right">Prepared by <b class="qPrepOut">${esc(cfg.prepared)}</b><br>${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}<br><span class="muted">${esc(cfg.per)} · ${esc(R.bb.dates[0])} – ${esc(R.bb.dates[ND])}</span></div></div>
    ${basisBox(basis, BI, A)}${body}</div>`;
  // charts
  doc._charts = [];
  const mk = (id, set) => { const el = doc.querySelector('#' + id); if (!el) return; const ch = new Chart(el); doc._charts.push(ch); ch.set(Object.assign({ fixed: !live, bg: '#FFFFFF' }, set)); };
  const lines = (ys, yB, extra = {}) => [...runs.map((r, k) => ({ name: r.m.name + (k ? '' : ' (control)'), y: ys[k], type: 'line', color: col[k] })), { name: 'Benchmark', y: yB, type: 'line', color: '#8A93A3', dash: [5, 4], width: 1.2 }].map(s => Object.assign(s, extra));
  mk(idp + 'G', { log: true, x: R.bb.dates, series: lines(runs.map(r => r.bt.val.map(v => v * init)), R.bb.val.map(v => v * init)), yfmt: usdK });
  mk(idp + 'DD', { x: R.bb.dates, series: lines(runs.map(r => drawdownSeries(r.bt.val).map(v => v * 100)), drawdownSeries(R.bb.val).map(v => v * 100)), yfmt: v => v.toFixed(0) + '%' });
  if (win) mk(idp + 'RR', { x: R.bb.dates.slice(win), series: lines(RR.map(a => a.map(v => v * 100)), RRB.map(v => v * 100)), yfmt: v => v.toFixed(0) + '%' });
  if (live) doc.querySelectorAll('[data-topwl]').forEach(b => b.onclick = async () => { const m = WS.models.find(x => x.id === b.dataset.topwl); if (!m) return; const wl = await topStockButton(m, { mode: 'cum', v: 50 }); if (wl && await sure(`Open the watchlist "${wl.name}" now?`)) nav('#/watch'); });
  if (live) {
    const saveTax = () => { LS.set('dmwp:cmptax', TX); opts.rebuild && opts.rebuild(); };
    doc.querySelectorAll('.cmptax').forEach(el => el.onchange = () => { const k = el.dataset.k; TX[k] = el.type === 'checkbox' ? el.checked : el.tagName === 'SELECT' && k === 'acct' ? el.value : +el.value; saveTax(); });
  }
  if (live) doc.querySelectorAll('details.cmpsec').forEach(d => d.addEventListener('toggle', () => { opts.onToggle && opts.onToggle(d.dataset.k, d.open); if (d.open) doc._charts.forEach(c => { try { c.draw(); } catch (e) {} }); }));
  return R;
}
/* Live view on Compare models: the report's sections as interactive cards (sortable tables, CSV/TSV/Copy on every
   table, collapsible), with their own section choices saved per device (dmwp:cmplive). A what-if model (editable
   weights, dmwp:cmpwhatif) can be added as an extra column; every section recalculates as you type. */
/* sel = the selected models, control first (CMPSEL.models()); the what-if is always a compared model. */
async function cmpLive(box, sel) {
  if (!box) return;
  const WI = Object.assign({ on: false, from: null, holdings: null }, LS.get('dmwp:cmpwhatif', {}));
  const pool = sel.length ? sel : WS.models.filter(m => m.holdings.length).slice(0, 1);
  if (!WI.from || !WS.models.some(m => m.id === WI.from)) WI.from = (pool[0] || {}).id;
  const fromM = () => WS.models.find(m => m.id === WI.from);
  if (!WI.holdings && fromM()) WI.holdings = JSON.parse(JSON.stringify(fromM().holdings));
  const saveWI = () => LS.set('dmwp:cmpwhatif', WI);
  const wiModel = () => { const f = fromM() || {}; return { id: 'whatif', name: 'What-if' + (f.name ? ' (from ' + f.name + ')' : ''), holdings: (WI.holdings || []).filter(h => h.t && +h.w > 0), benchmark: f.benchmark || 'SPY', rebalance: f.rebalance || 'Q', fee: f.fee, feeFreq: f.feeFreq, feeAccrue: f.feeAccrue }; };
  const models = () => [...sel, ...(WI.on && wiModel().holdings.length ? [wiModel()] : [])];
  const cfg = LS.get('dmwp:cmplive', {});
  cfg.order = cmprOrder(cfg.order);
  cfg.on = Object.assign(Object.fromEntries(CMPR_SECTIONS.map(s => [s[0], s[0] !== 'growth' && s[0] !== 'disc'])), cfg.on || {});
  cfg.open = cfg.open || {}; cfg.topN = +cfg.topN || 25; cfg.per = LS.get('dmwp:mper', '1Y');
  const save = () => LS.set('dmwp:cmplive', { on: cfg.on, open: cfg.open, bench: cfg.bench, topN: cfg.topN, order: cfg.order });
  const baseM = () => models()[0], benchStr = () => cfg.bench || (baseM() || {}).benchmark || 'SPY';
  const secs = CMPR_SECTIONS.filter(s => s[0] !== 'disc');
  const snaps = (WS.cmpSnaps || []).slice().sort((a, b) => (b.at || '') < (a.at || '') ? -1 : 1);
  box.innerHTML = `<div class="card"><div class="row between"><h2 style="margin:0">What-if</h2><label class="small"><input type="checkbox" id="wiOn" ${WI.on ? 'checked' : ''}> Add a what-if model to the comparison</label></div>
      <div id="wiBody" style="${WI.on ? '' : 'display:none'};margin-top:8px"><div class="row" style="align-items:flex-end"><label class="small muted">Start from<br><select class="in" id="wiFrom">${modelsSorted().filter(m => m.holdings.length).map(m => `<option value="${m.id}" ${m.id === WI.from ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>
        <button class="btn sm" id="wiReset">Reset to start model</button><button class="btn sm pri" id="wiSave">Save as new model</button></div>
        <div id="wiEd" style="margin-top:8px"></div><p class="tiny muted" style="margin:6px 0 0">Change weights, add or remove tickers: every section below updates about a second after you stop typing. The what-if uses the start model's benchmark, rebalancing and fee. Nothing is saved to your models until you tap Save as new model.</p></div></div>
    <div class="card"><div class="row between" style="align-items:flex-end"><h2 style="margin:0">Side by side</h2><div class="row"><button class="btn sm" id="clOpen">Expand all</button><button class="btn sm" id="clShut">Collapse all</button><button class="btn sm" id="clAll" title="Every table below in one CSV file">⤓ All tables (CSV)</button><button class="btn sm" id="clLedger" title="Every day of the period for each model: start-of-day weight, return and contribution of each holding, at full precision, to rebuild the numbers in Excel">⤓ Daily ledger (TSV)</button><button class="btn sm pri" id="clSnap" title="Keep today's numbers and holdings, synced to your other devices">💾 Save comparison</button></div></div>
    <p class="small" id="clWho" style="margin:8px 0 0"></p>
    <div class="row" style="margin-top:8px;align-items:flex-end">
      <label class="small muted">Benchmark<br><input class="in" id="clBench" value="${esc(cfg.bench || '')}" style="width:120px;text-transform:uppercase"></label>
      <label class="small muted">Look-through rows<br><input class="in" id="clTop" type="number" min="5" max="200" value="${cfg.topN}" style="width:80px"></label></div>
    <div class="row" style="margin-top:8px;gap:6px">${secs.map(([k, l]) => `<span class="chip ${cfg.on[k] ? 'on' : ''}" data-sec="${k}">${esc(l)}</span>`).join('')}</div>
    <p class="tiny muted" style="margin:6px 0 0">Uses the period above. Every table can be sorted (tap a column) and downloaded on its own; the printed version is Click Report.</p></div>
    <div id="clOut"></div>
    <div class="card" id="clSaved"><h2 style="margin:0 0 6px">Saved comparisons</h2>${snaps.length ? `<div class="tbl-wrap"><table class="t"><tr><th class="l">Name</th><th class="l">Saved</th><th class="l">Control → compared</th><th class="l"></th></tr>${snaps.map(x => `<tr><td class="txt l"><a href="#/models/snap/${x.id}"><b>${esc(x.name)}</b></a></td><td class="txt l">${esc((x.at || '').slice(0, 10))}</td><td class="txt l small">${esc(cmpNames(x.models))}</td><td class="txt l"><button class="btn sm" data-del="${x.id}">Delete</button></td></tr>`).join('')}</table></div>` : '<p class="small muted" style="margin:0">None yet. Tap 💾 Save comparison to keep today\'s numbers; later you can open it to see how each model has done since.</p>'}</div>`;
  const who = () => { const ms = models(); $('#clWho').innerHTML = ms.length ? `${CTL_TAG} <b>${esc(ms[0].name)}</b>${ms.length > 1 ? ` <span class="muted">→ compared with</span> ${ms.slice(1).map(m => `<b>${esc(m.name)}</b>`).join(', ')}` : ''}` : ''; $('#clBench').placeholder = (baseM() || {}).benchmark || 'SPY'; };
  let seq = 0, last = null;
  const build = async () => {
    const my = ++seq, out = $('#clOut'); if (!out) return; who();
    const ms = models();
    if (ms.length < 2) { out.innerHTML = '<div class="card"><p class="small muted">Pick at least one model to compare with the control above, or turn on the what-if, to see them side by side.</p></div>'; return; }
    const need = cmprNeed(ms, benchStr(), cfg);
    if (need.length) return loadPanel(out, need, build);
    last = await cmpBuild(out, ms, cfg, { live: true, bench: benchStr(), open: cfg.open, alive: () => my === seq && !!$('#clOut'), onToggle: (k, o) => { cfg.open[k] = o; save(); }, rebuild: () => build() });
  };
  // what-if
  let ed = null, tmr = 0;
  const mountEd = () => { ed = holdingsEditor($('#wiEd'), WI.holdings || [], rows => { WI.holdings = rows; saveWI(); clearTimeout(tmr); tmr = setTimeout(build, 900); }); };
  if (WI.on) mountEd();
  $('#wiOn').onchange = e => { WI.on = e.target.checked; saveWI(); $('#wiBody').style.display = WI.on ? '' : 'none'; if (WI.on && !ed) mountEd(); build(); };
  $('#wiFrom').onchange = e => { WI.from = e.target.value; WI.holdings = JSON.parse(JSON.stringify(fromM().holdings)); saveWI(); mountEd(); build(); };
  $('#wiReset').onclick = () => { WI.holdings = JSON.parse(JSON.stringify(fromM().holdings)); saveWI(); mountEd(); build(); };
  $('#wiSave').onclick = async () => { const f = fromM(); const n = await ask('Name for the new model', (f ? f.name : 'Model') + ' (what-if)'); if (!n) return; const w = wiModel(); const x = { id: uid(), name: n, benchmark: w.benchmark, rebalance: w.rebalance, fee: w.fee, feeFreq: w.feeFreq, holdings: JSON.parse(JSON.stringify(w.holdings)), notes: 'Saved from Compare models › What-if on ' + new Date().toISOString().slice(0, 10) }; WS.models.push(x); saveWS(); toast('Saved as ' + n); };
  // side by side controls
  $$('.chip[data-sec]').forEach(c => c.onclick = () => { cfg.on[c.dataset.sec] = !cfg.on[c.dataset.sec]; c.classList.toggle('on', cfg.on[c.dataset.sec]); save(); build(); });
  $('#clBench').onchange = e => { cfg.bench = e.target.value.trim().toUpperCase(); e.target.value = cfg.bench; save(); build(); };
  $('#clTop').onchange = e => { cfg.topN = Math.max(5, Math.min(200, +e.target.value || 25)); e.target.value = cfg.topN; save(); build(); };
  const setAll = o => { $$('#clOut details.cmpsec').forEach(d => { d.open = o; cfg.open[d.dataset.k] = o; }); save(); };
  $('#clOpen').onclick = () => setAll(true); $('#clShut').onclick = () => setAll(false);
  $('#clAll').onclick = () => {
    const parts = $$('#clOut details.cmpsec').map(d => { const title = d.querySelector('summary').textContent.trim(); return [...d.querySelectorAll('table.t')].map(t => TK.csv([[title], ...TK.rowsForExport(t)])).join('\n\n'); }).filter(Boolean);
    if (!parts.length) return toast('Nothing to download yet');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([parts.join('\n\n\n')], { type: 'text/csv' })); a.download = 'model-comparison-' + new Date().toISOString().slice(0, 10) + '.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  $('#clLedger').onclick = () => {
    if (!last || !last.runs) return toast('Wait for the comparison to finish calculating');
    const txt = cmpLedger(last.runs); if (!txt) return toast('Nothing to download yet');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/tab-separated-values' })); a.download = 'model-comparison-daily-ledger-' + new Date().toISOString().slice(0, 10) + '.tsv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  $('#clSnap').onclick = async () => {
    if (!last || !last.runs) return toast('Wait for the comparison to finish calculating');
    const ms = last.runs.map(r => r.m), n = await ask('Name this comparison', cmpNames(ms) + ' · ' + new Date().toISOString().slice(0, 10)); if (!n) return;
    const keep = m => ({ id: m.id, name: m.name, holdings: JSON.parse(JSON.stringify(m.holdings)), benchmark: m.benchmark, rebalance: m.rebalance, fee: m.fee, feeFreq: m.feeFreq });
    const stats = last.runs.map(r => ({ R: r.sp.R, ann: r.sp.ann, vol: r.sp.vol, sharpe: r.sp.sharpe, mdd: r.sp.mdd, beta: r.sp.beta }));
    const x = { id: uid(), name: n, at: new Date().toISOString(), asOf: last.bb.dates[last.bb.dates.length - 1], from: last.bb.dates[0], per: cfg.per, basis: last.basis, bench: benchStr(), models: ms.map(keep), stats, statsB: { R: last.sb.R, ann: last.sb.ann, vol: last.sb.vol, sharpe: last.sb.sharpe, mdd: last.sb.mdd }, note: '' };
    WS.cmpSnaps = WS.cmpSnaps || []; WS.cmpSnaps.push(x); saveWS(); toast('Saved — find it under Saved comparisons'); cmpLive(box, sel);
  };
  $$('#clSaved [data-del]').forEach(b => b.onclick = async () => { if (!(await sure('Delete this saved comparison?'))) return; WS.cmpSnaps = WS.cmpSnaps.filter(x => x.id !== b.dataset.del); saveWS(); cmpLive(box, sel); });
  build();
}
/* A saved comparison: the numbers as they were on the day it was saved, and how the saved holdings have done since. */
async function vCmpSnap(id) {
  const x = (WS.cmpSnaps || []).find(s => s.id === id); if (!x) { toast('That saved comparison is gone'); return nav('#/models/compare'); }
  const ms = x.models.map((m, k) => Object.assign({}, m, { id: 'snap' + k + '_' + (m.id || k), name: m.name + ' (as saved)' }));
  main().innerHTML = `<a class="small muted" href="#/models/compare">← Compare models</a><h1 style="margin:4px 0">${esc(x.name)}</h1>
    <p class="small muted" style="margin:0 0 10px">Saved ${esc((x.at || '').slice(0, 10))} · numbers below are for ${esc(x.per)} (${esc(x.from)} – ${esc(x.asOf)}) · benchmark ${esc(x.bench)}${x.basis ? ` · back-test on ${esc(BASIS_LABEL[x.basis].toLowerCase())}` : ''}</p>
    <div class="card"><h2>Then: as saved</h2><div class="tbl-wrap"><table class="t"><tr><th class="l"></th>${x.models.map((m, k) => `<th>${esc(m.name)}${k ? '' : ' ' + CTL_TAG}</th>`).join('')}<th class="muted">Benchmark</th></tr>
      ${[['Total return', 'R', 1], ['Annualized return', 'ann', 1], ['Volatility', 'vol', 0], ['Sharpe ratio', 'sharpe', 2], ['Max drawdown', 'mdd', 1], ['Beta', 'beta', 2]].map(([l, k, f]) => `<tr><td class="txt l">${l}</td>${x.stats.map(s => `<td>${f === 2 ? fmt.x(s[k]) : fmt.pct(s[k], 2, !!f)}</td>`).join('')}<td class="muted">${x.statsB && k in x.statsB ? (f === 2 ? fmt.x(x.statsB[k]) : fmt.pct(x.statsB[k], 2, !!f)) : ''}</td></tr>`).join('')}</table></div>
      <label class="small muted" style="display:block;margin-top:8px">Notes<textarea class="in" id="snNote" rows="2" style="width:100%">${esc(x.note || '')}</textarea></label>
      <div class="row" style="margin-top:6px"><button class="btn sm" id="snLive">Open these models in Compare</button><button class="btn sm" id="snDel">Delete</button></div></div>
    <div class="card"><h2>Since saved</h2><p class="small muted" style="margin:0 0 8px">The holdings exactly as they were on ${esc(x.asOf)}, back-tested from that close to today.</p><div id="snOut"></div></div>`;
  $('#snNote').onchange = e => { x.note = e.target.value; saveWS(); toast('Note saved'); };
  $('#snDel').onclick = async () => { if (!(await sure('Delete this saved comparison?'))) return; WS.cmpSnaps = WS.cmpSnaps.filter(s => s.id !== id); saveWS(); nav('#/models/compare'); };
  $('#snLive').onclick = () => { const ids = x.models.map(m => m.id).filter(i => WS.models.some(m => m.id === i)); if (!ids.length) return toast('Those models no longer exist'); if (ids[0] !== x.models[0].id) toast('The saved control no longer exists: check the control before reading the changes'); CMPSEL.set(ids); nav('#/models/compare'); };
  const cfg = { order: cmprOrder(), on: Object.fromEntries(CMPR_SECTIONS.map(s => [s[0], ['stats', 'growth', 'attrib', 'drawdown', 'calendar'].includes(s[0])])), per: 'from:' + x.asOf, topN: 25 };
  const need = cmprNeed(ms, x.bench, cfg); const go = async () => {
    const out = $('#snOut'); if (!out) return;
    const R = await cmpBuild(out, ms, cfg, { live: true, bench: x.bench, alive: () => !!$('#snOut') });
    if (!R || R.error || R.bb.dates.length < 6) out.innerHTML = `<p class="small muted">Too soon: check back after at least 5 trading days past ${esc(x.asOf)}${R && R.bb && R.bb.dates.length > 1 ? ` (so far ${R.bb.dates.length - 1} day${R.bb.dates.length > 2 ? 's' : ''}: ${R.runs.map(r => esc(r.m.name.replace(' (as saved)', '')) + ' ' + fmt.pct(r.sp.R, 2)).join(', ')}, benchmark ${fmt.pct(R.sb.R, 2)})` : ''}.</p>`;
  };
  if (need.length) return loadPanel($('#snOut'), need, go);
  go();
}

/* Daily ledger for checking "What drove the difference" in a spreadsheet. One block per model, full precision:
   Date | Value at start (gross, $1 invested) | Portfolio return (gross) | Value at end (net of fees) | then for each
   holding: Weight at start of day | Return | Contribution ($ added to $1) = weight × return × value at start.
   Check in Excel: SUMPRODUCT(weight, return) = portfolio return each day; a holding's contribution column sums to its
   figure in the report; all holdings' sums = the model's return before fees; last net value − 1 = total return. */
function cmpLedger(runs) {
  const blocks = runs.map((r, k) => {
    const bt = r.bt, n = bt.dates.length - 1, g = bt.gross || bt.r, T = bt.T; if (!n) return '';
    const num = v => isNum(v) ? String(+v.toPrecision(12)) : '';
    const tot = Object.fromEntries(T.map(t => [t, 0])); let v = 1; const rows = [];
    for (let i = 0; i < n; i++) {
      const cells = [bt.dates[i + 1], num(v), num(g[i]), num(bt.val[i + 1])];
      for (const t of T) { const w = (bt.wd[t] || [])[i] || 0, x = (bt.hr[t] || [])[i] || 0, c = (bt.c[t][i] || 0) * v; tot[t] += c; cells.push(num(w), num(x), num(c)); }
      rows.push(cells.join('\t')); v *= 1 + g[i];
    }
    const head = ['Date', 'Value at start (gross)', 'Portfolio return (gross)', 'Value at end (net of fees)', ...T.flatMap(t => [`${t} weight`, `${t} return`, `${t} contribution`])].join('\t');
    const meta = [['Model', r.m.name], ['Role', k ? 'Compared model' : 'Control (current model)'], ['Period', `${bt.dates[0]} to ${bt.dates[n]}`], ['Rebalancing', ({ M: 'Monthly', Q: 'Quarterly', A: 'Annually', N: 'None' })[r.m.rebalance || 'Q']],
      ['Advisory fee', r.m.fee ? `${r.m.fee}%/yr` : 'none'], ['Return before fees', num(v - 1)], ['Total return (net)', num(bt.val[n] - 1)],
      ...T.map(t => [`Contribution · ${t}`, num(tot[t])])].map(x => x.join('\t'));
    return [...meta, '', head, ...rows].join('\n');
  }).filter(Boolean);
  return blocks.join('\n\n\n');
}

