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
  return { composite: true, get: () => compositeFlatten(parts.filter(p => p.ref && +p.w > 0)), parts: () => parts.filter(p => p.ref && +p.w > 0).map(p => ({ ref: p.ref, w: +p.w })), auto: () => auto };
}

/* builder page: #/models/composite */
function vCompositeBuilder() {
  const plain = modelsSorted().filter(m => !isComp(m));
  const guess = re => (plain.find(m => re.test(m.name)) || {}).id;
  const S = Object.assign({ eq: guess(/equit|stock|growth|100/i) || (plain[0] || {}).id, fi: guess(/fixed|bond|income/i) || (plain[1] || {}).id, mixes: [100, 80, 70, 60, 50], custom: '', cash: 0.5, cashTk: 'CASH', tpl: '{E}/{F}', reb: '', fee: '', feeFreq: '', auto: true }, LS.get('dmwp:compb', {}));
  const sets = {}; modelsSorted().filter(isComp).forEach(m => { const k = m.comp.map(p => p.ref).sort().join('+'); (sets[k] = sets[k] || []).push(m); });
  main().innerHTML = `<a class="small muted" href="#/models">← Models</a><h1>Composite model builder</h1>
  <p class="small muted" style="max-width:760px">Pick your equity model and your fixed-income model, tick the mixes you run, and the builder creates (or updates) one model per mix — e.g. <b>60/40</b> = 60% of every equity holding + 40% of every bond holding. From then on you only maintain the two base models: every composite re-weights itself the moment you save a change, keeps the dated allocation history for back-tests, and logs the update in its change log.</p>
  <div class="card"><div class="grid g2"><div><label class="small muted">Equity model</label><select class="in" id="cbEq" style="width:100%">${plain.map(m => `<option value="${m.id}" ${m.id === S.eq ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div>
    <div><label class="small muted">Fixed-income model</label><select class="in" id="cbFi" style="width:100%">${plain.map(m => `<option value="${m.id}" ${m.id === S.fi ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div></div>
    <div style="margin-top:12px"><label class="small muted">Mixes (equity / fixed income)</label><div class="row" id="cbMix" style="margin-top:4px">${[100, 90, 80, 70, 60, 50, 40, 30, 20, 10, 0].map(e => `<span class="chip ${S.mixes.includes(e) ? 'on' : ''}" data-e="${e}">${e}/${100 - e}</span>`).join('')}
      <input class="in" id="cbCustom" placeholder="Other, e.g. 65/35, 85/15" value="${esc(S.custom)}" style="width:180px"></div></div>
    <div class="row" style="margin-top:12px;align-items:flex-end"><label class="small muted">Cash %<br><input class="in num" id="cbCash" type="number" step="0.1" min="0" max="20" value="${esc(S.cash)}" style="width:80px"></label>
      <label class="small muted">Cash held as<br><input class="in" id="cbCashTk" value="${esc(S.cashTk)}" style="width:90px;text-transform:uppercase" title="CASH (earns nothing in back-tests) or a money-market / T-bill ticker such as SWVXX, BIL, SGOV"></label>
      <span class="tiny muted" style="max-width:440px">Cash comes out of the fixed-income side — with 0.5% cash, 80/20 = 80% equity model + 19.5% fixed-income model + 0.5% cash. In a 100/0 it comes out of equity (99.5 / 0.5).</span></div>
    <div class="grid g2" style="margin-top:12px"><div><label class="small muted">Name pattern <span class="tiny">({E} = equity %, {F} = fixed %, {eq} / {fi} = base model names)</span></label><input class="in" id="cbTpl" value="${esc(S.tpl)}" style="width:100%"></div>
      <div class="row" style="align-items:flex-end"><label class="small muted">Rebalance<br><select class="in" id="cbReb"><option value="">Same as equity model</option>${[['M', 'Monthly'], ['Q', 'Quarterly'], ['A', 'Annually'], ['N', 'Never']].map(([k, l]) => `<option value="${k}" ${S.reb === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="small muted">Advisory fee %<br><input class="in num" id="cbFee" type="number" step="0.05" min="0" placeholder="same" value="${esc(S.fee)}" style="width:90px"></label>
        <label class="small"><input type="checkbox" id="cbAuto" ${S.auto ? 'checked' : ''}> Blend the benchmarks too</label></div></div>
    <div id="cbPrev" style="margin-top:12px"></div>
    <div class="row" style="margin-top:12px"><button class="btn pri" id="cbGo">Create / update models</button><span class="tiny muted" id="cbMsg"></span></div></div>
  ${Object.values(sets).length ? `<div class="card"><h2>Your composite families</h2>${Object.values(sets).map(ms => { ms.sort((a, b) => (b.comp[0].w || 0) - (a.comp[0].w || 0)); const ps = [...new Set(ms.flatMap(m => m.comp.map(partName)))]; return `<h3>${esc(ps.join(' + '))}</h3>${lookThrough(ms)}`; }).join('')}</div>` : ''}`;
  const mixes = () => { const c = String($('#cbCustom').value).split(/[,;\s]+/).filter(x => /^\d/.test(x)).map(x => +String(x).split('/')[0]).filter(x => isFinite(x) && x >= 0 && x <= 100); return [...new Set([...$$('#cbMix .chip.on').map(c => +c.dataset.e), ...c])].sort((a, b) => b - a); };
  const name = (e, eq, fi) => $('#cbTpl').value.replace(/\{E\}/g, e).replace(/\{F\}/g, 100 - e).replace(/\{eq\}/g, eq ? eq.name : '').replace(/\{fi\}/g, fi ? fi.name : '').trim() || `${e}/${100 - e}`;
  const plan = () => {
    const eq = compPart($('#cbEq').value), fi = compPart($('#cbFi').value);
    return mixes().map(e => { const nm = name(e, eq, fi), ex = WS.models.find(x => x.name.toLowerCase() === nm.toLowerCase());
      const c = Math.max(0, +$('#cbCash').value || 0), ctk = ($('#cbCashTk').value.trim() || 'CASH').toUpperCase();
      const ew = e < 100 ? e : 100 - c, fw = e < 100 ? +(100 - e - c).toFixed(4) : 0;
      return { e, nm, ex, ew, fw, c, comp: [...(ew > 0 ? [{ ref: eq && eq.id, w: ew }] : []), ...(fw > 0 ? [{ ref: fi && fi.id, w: fw }] : []), ...(c > 0 ? [{ ref: ctk, w: c }] : [])], bad: e < 100 && fw < 0, clash: ex && !isComp(ex) && ex !== eq && ex !== fi, self: ex && (ex === eq || ex === fi) }; });
  };
  const prev = () => {
    LS.set('dmwp:compb', { eq: $('#cbEq').value, fi: $('#cbFi').value, mixes: $$('#cbMix .chip.on').map(c => +c.dataset.e), custom: $('#cbCustom').value, cash: +$('#cbCash').value || 0, cashTk: $('#cbCashTk').value.trim().toUpperCase() || 'CASH', tpl: $('#cbTpl').value, reb: $('#cbReb').value, fee: $('#cbFee').value, auto: $('#cbAuto').checked });
    const P = plan(); if (!P.length) { $('#cbPrev').innerHTML = '<p class="muted small">Pick at least one mix.</p>'; return; }
    if ($('#cbEq').value === $('#cbFi').value) { $('#cbPrev').innerHTML = '<div class="notice warn">Pick two different models.</div>'; return; }
    $('#cbPrev').innerHTML = `${tbl(['*Model', 'Equity model', 'Fixed-income model', 'Cash', '*Action'], P.map(p => tr([esc(p.nm), fmt.w(p.ew), fmt.w(p.fw), fmt.w(p.c), L(p.bad ? '<span class="down">cash is more than the fixed-income share — skipped</span>' : p.clash || p.self ? '<span class="down">name taken by a regular model — skipped</span>' : p.ex ? 'update' : 'create')])))}
      <h3>Preview — look-through weights</h3>${lookThrough(P.map(p => ({ name: p.nm, id: '', holdings: compositeFlatten(p.comp) })))}`;
  };
  $$('#cbMix .chip').forEach(c => c.onclick = () => { c.classList.toggle('on'); prev(); });
  ['cbEq', 'cbFi', 'cbReb', 'cbAuto'].forEach(id => $('#' + id).onchange = prev);
  ['cbCustom', 'cbTpl', 'cbFee', 'cbCash', 'cbCashTk'].forEach(id => $('#' + id).oninput = debounce(prev, 250));
  $('#cbGo').onclick = () => {
    const eq = compPart($('#cbEq').value), fi = compPart($('#cbFi').value); if (!eq || !fi || eq === fi) return toast('Pick two different base models');
    const P = plan().filter(p => !p.clash && !p.self && !p.bad); let made = 0, upd = 0;
    for (const p of P) {
      let m = p.ex;
      if (!m) { m = { id: uid(), name: p.nm, benchmark: eq.benchmark || 'SPY', rebalance: eq.rebalance || 'Q', holdings: [], notes: `Composite: ${p.ew}% ${eq.name}${p.fw ? ` + ${p.fw}% ${fi.name}` : ''}${p.c ? ` + ${p.c}% cash` : ''}.`, initial: eq.initial || 10000, fee: eq.fee || 0, feeFreq: eq.feeFreq || FEE_DEFAULT, feeAccrue: !!eq.feeAccrue }; WS.models.push(m); made++; } else upd++;
      m.comp = p.comp; m.compBench = $('#cbAuto').checked ? true : false;
      if ($('#cbReb').value) m.rebalance = $('#cbReb').value;
      if ($('#cbFee').value !== '') m.fee = +$('#cbFee').value;
    }
    saveWS(); toast(`${made} created, ${upd} updated`); vCompositeBuilder();
  };
  prev();
}
