/* ===== Composite models: build 100/0 … 0/100 families from an equity model + a fixed-income model ===== */
const isComp = m => !!(m && m.comp && m.comp.length);
const usedBy = m => WS.models.filter(x => isComp(x) && x.comp.some(p => p.ref === m.id));
const partName = p => { const m = compPart(p.ref); return m ? m.name : String(p.ref).toUpperCase(); };
const compLabel = m => m.comp.map(p => `${partName(p)} ${+(+p.w).toFixed(2)}%`).join(' + ');

/* look-through matrix: tickers down, models across */
function lookThrough(models) {
  const ts = [...new Set(models.flatMap(m => m.holdings.map(h => h.t)))];
  const W = (m, t) => { const h = m.holdings.find(x => x.t === t); return h ? h.w : null; };
  ts.sort((a, b) => models.reduce((s, m) => s + (W(m, b) || 0), 0) - models.reduce((s, m) => s + (W(m, a) || 0), 0));
  return `<div class="tbl-wrap"><table class="t"><tr><th class="l">Ticker</th>${models.map(m => `<th><a href="#/models/${m.id}" style="color:inherit">${esc(m.name)}</a></th>`).join('')}</tr>
    ${ts.map(t => `<tr><td>${t === 'CASH' ? '<b>CASH</b>' : tkLink(t)} <span class="muted small hide-sm">${esc((nameOf(t) || '').slice(0, 28))}</span></td>${models.map(m => { const w = W(m, t); return `<td>${isNum(w) ? w.toFixed(2) + '%' : '<span class="muted">—</span>'}</td>`; }).join('')}</tr>`).join('')}
    <tr class="tot"><td class="txt">Total</td>${models.map(m => `<td>${m.holdings.reduce((a, h) => a + h.w, 0).toFixed(2)}%</td>`).join('')}</tr></table></div>`;
}

/* editor panel inside the model page when the model is a composite */
function compositeEditor(box, m) {
  let parts = (m.comp || []).map(p => ({ ...p }));
  let auto = m.compBench !== false;
  const bases = () => WS.models.filter(x => x.id !== m.id && !(isComp(x) && x.comp.some(p => p.ref === m.id)));
  const draw = () => {
    const tot = parts.reduce((a, p) => a + (+p.w || 0), 0);
    const preview = { holdings: compositeFlatten(parts.filter(p => p.ref)), name: 'Look-through' };
    box.innerHTML = `<div class="notice" style="margin-bottom:10px"><b>Composite model.</b> Holdings are built from the models below and update automatically whenever those models change — edit the equity or fixed-income model, and every mix follows. <a href="#/models/composite">Composite builder →</a></div>
      <div class="tbl-wrap"><table class="t"><tr><th class="l">Sleeve (model or ticker)</th><th>Weight %</th><th></th></tr>
      ${parts.map((p, i) => `<tr data-i="${i}"><td class="l"><select class="in cpRef" style="max-width:280px">${bases().map(x => `<option value="${x.id}" ${x.id === p.ref ? 'selected' : ''}>◧ ${esc(x.name)}</option>`).join('')}<option value="__t" ${!compPart(p.ref) ? 'selected' : ''}>Ticker (e.g. CASH, BIL)…</option></select>${!compPart(p.ref) ? ` <input class="in cpTk" value="${esc(p.ref || '')}" placeholder="CASH" style="width:90px;text-transform:uppercase">` : ''}</td>
        <td><input class="in cpW num" type="number" step="0.01" min="0" value="${esc(p.w)}" style="width:90px;text-align:right"></td><td><button class="btn sm cpDel">✕</button></td></tr>`).join('')}</table></div>
      <div class="row between" style="margin-top:8px"><div class="row"><button class="btn sm" id="cpAdd">+ Sleeve</button><label class="small"><input type="checkbox" id="cpAuto" ${auto ? 'checked' : ''}> Benchmark follows the sleeves (${esc(compositeBench(parts) || '—')})</label></div>
        <span class="small">Total <b class="num ${Math.abs(tot - 100) < 0.005 ? 'up' : 'down'}">${tot.toFixed(2)}%</b></span></div>
      <h3 style="margin-top:12px">Look-through holdings</h3>${preview.holdings.length ? lookThrough([preview]) : '<p class="muted small">Add sleeves.</p>'}
      <div class="row" style="margin-top:8px"><button class="btn sm" id="cpDetach" title="Keep today's look-through weights as a normal model that no longer updates">Convert to a regular model</button></div>`;
    $$('tr[data-i]', box).forEach(tr => { const i = +tr.dataset.i;
      $('.cpRef', tr).onchange = e => { parts[i].ref = e.target.value === '__t' ? 'CASH' : e.target.value; draw(); };
      if ($('.cpTk', tr)) $('.cpTk', tr).onchange = e => { parts[i].ref = e.target.value.trim().toUpperCase(); draw(); };
      $('.cpW', tr).onchange = e => { parts[i].w = +e.target.value; draw(); };
      $('.cpDel', tr).onclick = () => { parts.splice(i, 1); draw(); }; });
    $('#cpAdd', box).onclick = () => { const b = bases()[0]; parts.push({ ref: b ? b.id : 'CASH', w: 0 }); draw(); };
    $('#cpAuto', box).onchange = e => { auto = e.target.checked; };
    $('#cpDetach', box).onclick = async () => { if (!(await sure(`Make "${m.name}" a regular model with today's look-through weights? It will stop following its sleeves.`))) return; m.holdings = compositeFlatten(parts); delete m.comp; delete m.compBench; saveWS(); vModels(m.id); };
  };
  draw();
  return { composite: true, get: () => compositeFlatten(parts.filter(p => p.ref && +p.w > 0)), parts: () => parts.filter(p => p.ref && +p.w > 0).map(p => ({ ref: p.ref, w: +p.w, ...(p.proxy ? { proxy: p.proxy } : {}) })), auto: () => auto };
}

/* builder page: #/models/composite
   Create always makes NEW models. It never writes over one that is already saved: until Dec 22, 2026 it matched on the name, so a second
   set with the same name pattern silently replaced the first. Changing a saved set is a separate, explicit step ("Edit this set"), matched by id.
   The form is a draft in memory only: it survives a data refresh, and is blank after Create, after Clear and when the page is opened again. */
const CB = { draft: null, edit: null, made: [] };
const CB_BLANK = () => ({ eq: '', fi: '', mixes: [], custom: '', cash: 0.5, cashTk: 'CASH', tpl: '{eq} {E}/{F}', reb: '', fee: '', auto: true });
const cbReset = () => { CB.draft = null; CB.edit = null; };
if (typeof addEventListener === 'function') addEventListener('hashchange', () => { if (!/^#\/models\/composite\b/.test(location.hash)) { cbReset(); CB.made = []; } });
/* a name no other model uses: "Growth 80/20", then "Growth 80/20 (2)", "(3)"… */
function freeModelName(nm, taken) {
  const used = new Set([...(taken || [])].map(x => String(x).trim().toLowerCase()));
  if (!used.has(nm.trim().toLowerCase())) return nm;
  let k = 2; while (used.has(`${nm} (${k})`.toLowerCase())) k++;
  return `${nm} (${k})`;
}
/* sleeves of one mix. Cash comes out of fixed income, or out of equity in a 100/0 */
function mixParts(e, eqId, fiId, cash, cashTk) {
  const c = Math.max(0, +cash || 0), ew = e < 100 ? e : +(100 - c).toFixed(4), fw = e < 100 ? +(100 - e - c).toFixed(4) : 0;
  return { ew, fw, c, bad: ew < 0 || fw < 0, comp: [...(ew > 0 ? [{ ref: eqId, w: ew }] : []), ...(fw > 0 ? [{ ref: fiId, w: fw }] : []), ...(c > 0 ? [{ ref: cashTk || 'CASH', w: c }] : [])] };
}
/* what the builder will do, one row per mix. edit = { "80": modelId } when changing a saved set; anything not in it is new */
function compositePlan(o, models, edit) {
  const eq = models.find(m => m.id === o.eq) || null, fi = models.find(m => m.id === o.fi) || null, taken = models.map(m => m.name);
  return o.mixes.map(e => {
    const x = mixParts(e, eq && eq.id, fi && fi.id, o.cash, o.cashTk), ex = edit && edit[e] ? models.find(m => m.id === edit[e]) || null : null;
    const want = (o.tpl || '').replace(/\{E\}/g, e).replace(/\{F\}/g, 100 - e).replace(/\{eq\}/g, eq ? eq.name : '').replace(/\{fi\}/g, fi ? fi.name : '').replace(/\s+/g, ' ').trim() || `${e}/${100 - e}`;
    const nm = ex ? ex.name : freeModelName(want, taken); if (!ex && !x.bad) taken.push(nm);
    return { e, nm, renamed: !ex && nm !== want, ex, ...x, missing: (x.ew > 0 && !eq) || (x.fw > 0 && !fi) };
  });
}
/* write the plan into the workspace; the caller saves */
function applyCompositePlan(P, o) {
  const eq = compPart(o.eq), fi = compPart(o.fi), base = eq || fi, out = { made: [], upd: [] };
  for (const p of P) {
    if (p.bad || p.missing) continue;
    const says = [p.ew > 0 ? `${p.ew}% ${eq.name}` : '', p.fw > 0 ? `${p.fw}% ${fi.name}` : '', p.c > 0 ? `${p.c}% ${o.cashTk === 'CASH' ? 'cash' : o.cashTk}` : ''].filter(Boolean).join(' + ');
    let m = p.ex; const isNew = !m;
    if (isNew) { m = { id: uid(), name: p.nm, benchmark: base.benchmark || 'SPY', rebalance: base.rebalance || 'Q', holdings: [], notes: `Composite: ${says}.`, initial: base.initial || 10000, fee: base.fee || 0, feeFreq: base.feeFreq || FEE_DEFAULT, feeAccrue: !!base.feeAccrue }; WS.models.push(m); }
    m.comp = p.comp; m.compBench = !!o.auto;
    if (!isNew && /^Composite: [^\n]*\.$/.test(m.notes || '')) m.notes = `Composite: ${says}.`;   // the builder's own line; typed notes are left alone
    if (o.reb) m.rebalance = o.reb;
    if (o.fee !== '' && isFinite(+o.fee)) m.fee = +o.fee;
    const n = (m.log || []).length; syncComposites();
    if ((m.log || []).length > n) m.log[0].note = `${isNew ? 'Created' : 'Changed'} in the Composite builder: ${says}`;
    out[isNew ? 'made' : 'upd'].push(m);
  }
  return out;
}
/* the builder's fields for a saved set, or null when its sleeves aren't equity + fixed income + one cash line */
function compositeSetForm(ms) {
  const F = CB_BLANK(), ids = {}; let cash = null;
  const two = ms.find(m => m.comp.filter(p => compPart(p.ref)).length === 2), mp = (two || ms[0]).comp.filter(p => compPart(p.ref));
  F.eq = (mp[0] || {}).ref || ''; F.fi = (mp[1] || {}).ref || '';
  for (const m of ms) {
    const mod = m.comp.filter(p => compPart(p.ref)), tk = m.comp.filter(p => !compPart(p.ref)), at = r => +(mod.find(p => p.ref === r) || { w: 0 }).w;
    if (!mod.length || mod.length > 2 || tk.length > 1 || mod.some(p => p.ref !== F.eq && p.ref !== F.fi)) return null;
    const c = tk.length ? +tk[0].w : 0, e = at(F.fi) > 0 ? at(F.eq) : 100;
    if ((cash !== null && Math.abs(cash - c) > 1e-6) || ids[e]) return null;
    cash = c; if (tk.length) F.cashTk = tk[0].ref; ids[e] = m.id; F.mixes.push(e);
  }
  F.cash = cash || 0; F.auto = ms.every(m => m.compBench !== false);
  const std = [100, 90, 80, 70, 60, 50, 40, 30, 20, 10, 0]; F.custom = F.mixes.filter(e => !std.includes(e)).map(e => `${e}/${+(100 - e).toFixed(4)}`).join(', ');
  return { form: F, ids };
}
function vCompositeBuilder() {
  if (CB.edit && !Object.values(CB.edit.ids).every(id => WS.models.some(m => m.id === id))) cbReset();   // a model of the set was deleted meanwhile
  const plain = modelsSorted().filter(m => !isComp(m)), S = Object.assign(CB_BLANK(), CB.draft || {}), ED = CB.edit;
  const sets = {}; modelsSorted().filter(isComp).forEach(m => { const k = m.comp.map(p => p.ref).sort().join('+'); (sets[k] = sets[k] || []).push(m); });
  const fams = Object.values(sets); fams.forEach(ms => ms.sort((a, b) => (b.comp[0].w || 0) - (a.comp[0].w || 0)));
  const made = CB.made.map(id => WS.models.find(m => m.id === id)).filter(Boolean);
  const opts = (sel, ph) => `<option value="">${ph}</option>` + plain.map(m => `<option value="${esc(m.id)}" ${m.id === sel ? 'selected' : ''}>${esc(m.name)}</option>`).join('');
  main().innerHTML = `<a class="small muted" href="#/models">← Models</a><h1>Composite model builder</h1>
  <p class="small muted" style="max-width:760px">Pick an equity model and a fixed-income model, tick the mixes you run, and press Create. Each mix is saved as its own model — e.g. <b>60/40</b> = 60% of every equity holding + 40% of every bond holding — and the form clears for the next set. Create never changes a composite you already have. From then on every composite re-weights itself the moment you save a change to its base models, and logs the update in its change log.</p>
  ${made.length ? `<div class="notice" id="cbMade" style="margin-bottom:10px"><b>Saved this visit:</b> ${made.map(m => `<a href="#/models/${esc(m.id)}">${esc(m.name)}</a>`).join(' · ')}</div>` : ''}
  ${ED ? `<div class="notice warn" id="cbEditing" style="margin-bottom:10px"><b>Editing a saved set:</b> ${Object.values(ED.ids).map(id => esc(compPart(id).name)).join(' · ')}. Saving changes these models. A mix you add becomes a new model; a mix you untick is left as it is.</div>` : ''}
  <div class="card"><div class="grid g2"><div><label class="small muted" for="cbEq">Equity model</label><select class="in" id="cbEq" style="width:100%">${opts(S.eq, 'Choose an equity model…')}</select></div>
    <div><label class="small muted" for="cbFi">Fixed-income model</label><select class="in" id="cbFi" style="width:100%">${opts(S.fi, 'Choose a fixed-income model…')}</select></div></div>
    <div style="margin-top:12px"><label class="small muted">Mixes (equity / fixed income)</label><div class="row" id="cbMix" style="margin-top:4px">${[100, 90, 80, 70, 60, 50, 40, 30, 20, 10, 0].map(e => `<span class="chip ${S.mixes.includes(e) ? 'on' : ''}" data-e="${e}">${e}/${100 - e}</span>`).join('')}
      <input class="in" id="cbCustom" placeholder="Other, e.g. 65/35, 85/15" value="${esc(S.custom)}" style="width:180px"></div></div>
    <div class="row" style="margin-top:12px;align-items:flex-end"><label class="small muted">Cash %<br><input class="in num" id="cbCash" type="number" step="0.1" min="0" max="20" value="${esc(S.cash)}" style="width:80px"></label>
      <label class="small muted">Cash held as<br><input class="in" id="cbCashTk" value="${esc(S.cashTk)}" style="width:90px;text-transform:uppercase" title="CASH (earns nothing in back-tests) or a money-market / T-bill ticker such as SWVXX, BIL, SGOV"></label>
      <span class="tiny muted" style="max-width:440px">Cash comes out of the fixed-income side — with 0.5% cash, 80/20 = 80% equity model + 19.5% fixed-income model + 0.5% cash. In a 100/0 it comes out of equity (99.5 / 0.5).</span></div>
    <div class="grid g2" style="margin-top:12px"><div><label class="small muted" for="cbTpl">${ED ? 'Name for added mixes' : 'Name'} <span class="tiny">({E} = equity %, {F} = fixed %, {eq} / {fi} = base model names)</span></label><input class="in" id="cbTpl" value="${esc(S.tpl)}" placeholder="e.g. Growth {E}/{F}" style="width:100%"></div>
      <div class="row" style="align-items:flex-end"><label class="small muted">Rebalance<br><select class="in" id="cbReb"><option value="">${ED ? 'Leave as it is' : 'Same as equity model'}</option>${[['M', 'Monthly'], ['Q', 'Quarterly'], ['A', 'Annually'], ['N', 'Never']].map(([k, l]) => `<option value="${k}" ${S.reb === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="small muted">Advisory fee %<br><input class="in num" id="cbFee" type="number" step="0.05" min="0" placeholder="same" value="${esc(S.fee)}" style="width:90px"></label>
        <label class="small"><input type="checkbox" id="cbAuto" ${S.auto ? 'checked' : ''}> Blend the benchmarks too</label></div></div>
    <div id="cbPrev" style="margin-top:12px"></div>
    <div class="row" style="margin-top:12px"><button class="btn pri" id="cbGo">${ED ? 'Save changes' : 'Create'}</button><button class="btn" id="cbClear">${ED ? 'Cancel' : 'Clear'}</button></div></div>
  ${fams.length ? `<div class="card"><h2>Your composite families</h2>${fams.map((ms, i) => { const ps = [...new Set(ms.flatMap(m => m.comp.map(partName)))]; return `<div class="row between" style="margin-top:10px"><h3 style="margin:0">${esc(ps.join(' + '))}</h3>${compositeSetForm(ms) ? `<button class="btn sm" data-set="${i}">Edit this set</button>` : ''}</div>${lookThrough(ms)}`; }).join('')}</div>` : ''}`;
  const custom = () => String($('#cbCustom').value).split(/[,;\s]+/).filter(x => /^\d/.test(x)).map(x => +String(x).split('/')[0]).filter(x => isFinite(x) && x >= 0 && x <= 100);
  const form = () => ({ eq: $('#cbEq').value, fi: $('#cbFi').value, mixes: [...new Set([...$$('#cbMix .chip.on').map(c => +c.dataset.e), ...custom()])].sort((a, b) => b - a), custom: $('#cbCustom').value, cash: +$('#cbCash').value || 0, cashTk: ($('#cbCashTk').value.trim() || 'CASH').toUpperCase(), tpl: $('#cbTpl').value, reb: $('#cbReb').value, fee: $('#cbFee').value, auto: $('#cbAuto').checked });
  const need = o => !o.mixes.length ? 'Pick at least one mix.' : o.eq && o.eq === o.fi ? 'Pick two different models.' : o.mixes.some(e => e > 0) && !o.eq ? 'Choose an equity model.' : o.mixes.some(e => e < 100) && !o.fi ? 'Choose a fixed-income model.' : '';
  const prev = () => {
    const o = CB.draft = form(), miss = need(o);
    if (miss) { $('#cbPrev').innerHTML = `<p class="muted small">${miss}</p>`; return; }
    const P = compositePlan(o, WS.models, ED && ED.ids);
    $('#cbPrev').innerHTML = `${tbl(['*Model', 'Equity model', 'Fixed-income model', 'Cash', '*Action'], P.map(p => tr([esc(p.nm), fmt.w(p.ew), fmt.w(p.fw), fmt.w(p.c), L(p.bad ? '<span class="down">cash is more than the fixed-income share — skipped</span>' : p.ex ? 'change' : p.renamed ? 'create — that name is taken, so a number is added' : 'create')])))}
      <h3>Preview — look-through weights</h3>${lookThrough(P.filter(p => !p.bad).map(p => ({ name: p.nm, id: '', holdings: compositeFlatten(p.comp) })))}`;
  };
  $$('#cbMix .chip').forEach(c => c.onclick = () => { c.classList.toggle('on'); prev(); });
  ['cbEq', 'cbFi', 'cbReb', 'cbAuto'].forEach(id => $('#' + id).onchange = prev);
  ['cbCustom', 'cbTpl', 'cbFee', 'cbCash', 'cbCashTk'].forEach(id => $('#' + id).oninput = debounce(() => { if ($('#cbPrev')) prev(); }, 250));
  $$('[data-set]').forEach(b => b.onclick = () => { const x = compositeSetForm(fams[+b.dataset.set]); if (!x) return; CB.edit = { ids: x.ids }; CB.draft = x.form; vCompositeBuilder(); SCROLL.to(0); });
  $('#cbClear').onclick = () => { cbReset(); vCompositeBuilder(); };
  $('#cbGo').onclick = () => {
    const o = form(), miss = need(o); if (miss) return toast(miss);
    const P = compositePlan(o, WS.models, ED && ED.ids), r = applyCompositePlan(P, o), skipped = P.length - r.made.length - r.upd.length;
    if (!r.made.length && !r.upd.length) return toast('Nothing saved: cash is more than the fixed-income share');
    saveWS(); CB.made = [...new Set([...CB.made, ...r.made.map(m => m.id), ...r.upd.map(m => m.id)])]; cbReset(); vCompositeBuilder(); SCROLL.to(0);
    toast([r.made.length ? `${r.made.length} created` : '', r.upd.length ? `${r.upd.length} changed` : '', skipped ? `${skipped} skipped` : ''].filter(Boolean).join(', '), 3500);
  };
  prev();
}
