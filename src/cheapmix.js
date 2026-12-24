/* ---------- Cheapest mix with less overlap (#/models/cheaper/<id>) ----------
   "I like this allocation, but the funds overlap a lot: show me the cheapest set of funds for this mix of stocks."
   Builds the model's target exposures (look-through stocks, asset classes, sectors, regions, style) and its daily
   returns, then runs cheapMix (core.js) over a candidate set: the model's own funds + a low-cost lineup + any tickers
   typed in. Three answers side by side (closest match / balanced / lowest cost), each with cost, overlap, similarity,
   tracking error and back-tested results vs the current model. */
const CHEAP_LINEUP = ['VOO', 'IVV', 'SPLG', 'SCHX', 'VTI', 'ITOT', 'SCHB', 'VV', 'MGC', 'VUG', 'IWF', 'SPYG', 'IUSG', 'MGK', 'QQQM', 'VONG', 'SCHG', 'ILCG', 'VTV', 'IWD', 'SPYV', 'IUSV', 'MGV', 'VONV', 'SCHV', 'VO', 'IJH', 'SCHM', 'SPMD', 'VOT', 'VOE', 'IWP', 'IWS', 'IMCG', 'IWR', 'VB', 'IJR', 'SCHA', 'SPSM', 'VBR', 'VBK', 'AVUV', 'IJS', 'IJT', 'IWM', 'VEA', 'IEFA', 'SCHF', 'SPDW', 'VXUS', 'IXUS', 'VEU', 'AVDV', 'EFV', 'VWO', 'IEMG', 'SCHE', 'SPEM', 'XLK', 'XLF', 'XLV', 'XLE', 'XLI', 'XLY', 'XLP', 'XLU', 'XLB', 'XLRE', 'XLC', 'VGT', 'FTEC', 'SOXX', 'SMH', 'MTUM', 'QUAL', 'USMV', 'VLUE', 'VIG', 'DGRO', 'SCHD', 'AGG', 'BND', 'SCHZ', 'BIV', 'VGIT', 'VGSH', 'SGOV', 'BIL'];
const CHEAP_PRESETS = [['Closest match', 0.03, 0.6], ['Balanced', 0.12, 1], ['Lowest cost', 0.5, 1.4]];   // [label, λ on expense ratio, overlap multiplier]
async function vCheaper(id) {
  const m = WS.models.find(x => x.id === id); if (!m) return nav('#/models');
  const st = Object.assign({ per: '3Y', K: 0, minW: 2, sets: { own: true, lineup: true }, extra: '', excl: '', ovl: 'Medium' }, LS.get('dmwp:cheap', {}));
  const save = () => LS.set('dmwp:cheap', st);
  main().innerHTML = `<a class="small muted" href="#/models/${id}">← ${esc(m.name)}</a><h1 style="margin:4px 0 8px">Cheapest mix with less overlap</h1>
    <div class="card"><div class="row" style="align-items:flex-end;gap:10px">
      <label class="small muted">Return history<br><select class="in" id="chPer">${['1Y', '3Y', '5Y'].map(l => `<option ${l === st.per ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="small muted">Max funds<br><input class="in" id="chK" type="number" min="1" max="30" value="${st.K || ''}" placeholder="auto" style="width:70px"></label>
      <label class="small muted">Smallest position %<br><input class="in" id="chMin" type="number" min="0.5" max="25" step="0.5" value="${st.minW}" style="width:70px"></label>
      <label class="small muted">Overlap penalty<br><select class="in" id="chOvl">${['Low', 'Medium', 'High'].map(l => `<option ${l === st.ovl ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
      <div class="row" style="margin-top:8px;gap:6px"><span class="small muted">Choose from:</span><span class="chip ${st.sets.own ? 'on' : ''}" data-set="own">This model's funds</span><span class="chip ${st.sets.lineup ? 'on' : ''}" data-set="lineup">Low-cost lineup (${CHEAP_LINEUP.length})</span></div>
      <div class="row" style="margin-top:8px;gap:10px"><label class="small muted">Also consider<br><input class="in" id="chExtra" value="${esc(st.extra)}" placeholder="e.g. FELC, AVUS" style="width:200px;text-transform:uppercase"></label>
        <label class="small muted">Never use<br><input class="in" id="chExcl" value="${esc(st.excl)}" placeholder="e.g. QQQ" style="width:200px;text-transform:uppercase"></label><button class="btn pri" id="chGo">Find the mix</button></div>
      <p class="tiny muted" style="margin:6px 0 0">Keeps what the model holds underneath (stocks, sectors, asset classes, regions, style) and how it moves day to day, while lowering expense ratios and the overlap between funds. Three answers: closest match, balanced, lowest cost.</p></div>
    <div id="chOut"></div>`;
  $$('.chip[data-set]').forEach(c => c.onclick = () => { st.sets[c.dataset.set] = !st.sets[c.dataset.set]; c.classList.toggle('on', st.sets[c.dataset.set]); save(); });
  $('#chPer').onchange = e => { st.per = e.target.value; save(); };
  $('#chK').onchange = e => { st.K = Math.max(0, Math.min(30, +e.target.value || 0)); save(); };
  $('#chMin').onchange = e => { st.minW = Math.max(0.5, Math.min(25, +e.target.value || 2)); e.target.value = st.minW; save(); };
  $('#chOvl').onchange = e => { st.ovl = e.target.value; save(); };
  $('#chExtra').onchange = e => { st.extra = e.target.value.toUpperCase(); e.target.value = st.extra; save(); };
  $('#chExcl').onchange = e => { st.excl = e.target.value.toUpperCase(); e.target.value = st.excl; save(); };
  $('#chGo').onclick = () => go();
  let C_T = [];
  const go = async () => {
    const out = $('#chOut'), say = t => out.innerHTML = `<div class="card"><p class="muted">${t}</p></div>`;
    const need = allTickersDeep(m).filter(pending); if (need.length) return loadPanel(out, need, go);
    say('Looking through the model…');
    // ---- target ----
    const box = document.createElement('div'); await holdingsMatrix(m, box); const LT = box._rows || [];
    const ET = await exposures(m.holdings);
    // every column before the advisory fee: the alternatives carry no advisory fee, so the current model must not either
    // (audit Dec 20, 2026: it was net of its 1% fee, so each alternative looked ~1%/yr better and the quarterly fee dips
    // inflated tracking error). Fund expense ratios stay in every column through the funds' own prices.
    const run = await runModel({ ...m, fee: 0 }, perVal(st.per), undefined, { basis: 'today' })   /* match what the model holds now, not a past allocation */; if (run.error) return say(esc(run.error));
    const dates = run.bt.dates, rT = run.bt.r;
    // ---- candidates ----
    const own = [...new Set(LT.flatMap(x => Object.keys(x.by || {}).map(l => String(l).split(' › ').pop())))];
    const ownAll = [...new Set([...own, ...allTickersDeep(m).filter(t => !t.startsWith('@') && t !== 'CASH' && typeOf(t) !== 'EQUITY')])];
    const split = s => s.split(/[\s,;]+/).map(x => x.trim().toUpperCase()).filter(Boolean);
    const excl = new Set(split(st.excl));
    let cand = [...new Set([...(st.sets.own ? ownAll : []), ...(st.sets.lineup ? CHEAP_LINEUP : []), ...split(st.extra)])].filter(t => !excl.has(t));
    if (!cand.length) return say('Turn on at least one fund list.');
    say(`Checking ${cand.length} candidate funds…`);
    const noData = [], short = [], noHold = [], C = [];
    for (const t of cand) {
      const ps = OD.have(t) ? await prices(t) : null; if (!ps || !ps.d || !ps.d.length) { noData.push(t); continue; }
      const e = metaOf(t), er = isNum(e.erPct) ? e.erPct : isNum(e.erNet) ? e.erNet : null;
      if (!isNum(er)) { noData.push(t); continue; }
      const fh = await holdingsOf(t), E1 = await exposures([{ t, w: 100 }]), eq = E1.asset.Stocks || 0;
      if (eq > 0.5 && !(fh && fh.holdings && fh.holdings.length > 5)) { noHold.push(t); continue; }
      // daily returns on the model's dates
      const ix = Object.fromEntries(ps.d.map((d, i) => [d, i])), px = ps.ac || ps.c, R = [];
      let okR = true; for (let i = 1; i < dates.length; i++) { const a = ix[dates[i - 1]], b = ix[dates[i]]; if (a === undefined || b === undefined || !px[a] || !px[b]) { okR = false; break; } R.push(px[b] / px[a] - 1); }
      if (!okR) { short.push(t); continue; }
      const sm = {}; if (fh && fh.holdings) { const tot = fh.holdings.reduce((a, x) => a + (+x.w || 0), 0) || 1; fh.holdings.forEach(x => { const k = x.tk || x.k; if (k && !/^CASH|^USD$/i.test(k)) sm[k] = (sm[k] || 0) + (+x.w || 0) / tot * eq; }); }
      C.push({ t, er, E: E1, sm, R, complete: fh ? fh.complete : null });
    }
    if (C.length < 2) return say(`Not enough candidate funds have price, expense-ratio and holdings data yet${noData.length ? ` (missing: ${esc(noData.slice(0, 20).join(', '))}${noData.length > 20 ? '…' : ''})` : ''}. The low-cost lineup was added to the data robot on Dec 18, 2026 and fills in after its next run.`);
    C_T = C.map(c => c.t);
    say(`Optimizing over ${C.length} funds…`); await new Promise(r => setTimeout(r, 30));
    // ---- exposure keys ----
    const tStock = Object.fromEntries(LT.filter(x => x.tk).map(x => [x.tk, x.tot]));
    const keys = new Map();   // key -> [target, weight]
    const addGroup = (pre, obj, wgt) => Object.entries(obj).forEach(([k, v]) => keys.set(pre + k, [v, wgt]));
    Object.entries(tStock).forEach(([k, v]) => { if (v >= 0.0005) keys.set('s:' + k, [v, 1]); });
    C.forEach(c => Object.entries(c.sm).forEach(([k, v]) => { if (v >= 0.005 && !keys.has('s:' + k)) keys.set('s:' + k, [tStock[k] || 0, 1]); }));
    addGroup('a:', ET.asset, 3); addGroup('x:', ET.sector, 1); addGroup('r:', ET.region, 1.5); addGroup('y:', ET.style, 1);
    C.forEach(c => { for (const [pre, o, wgt] of [['a:', c.E.asset, 3], ['x:', c.E.sector, 1], ['r:', c.E.region, 1.5], ['y:', c.E.style, 1]]) Object.keys(o).forEach(k => { if (!keys.has(pre + k)) keys.set(pre + k, [0, wgt]); }); });
    const K = [...keys.keys()], h = K.map(k => keys.get(k)[0]), Wk = K.map(k => keys.get(k)[1]);
    const valOf = (c, k) => { const p = k.slice(0, 2), x = k.slice(2); return p === 's:' ? c.sm[x] || 0 : p === 'a:' ? c.E.asset[x] || 0 : p === 'x:' ? c.E.sector[x] || 0 : p === 'r:' ? c.E.region[x] || 0 : c.E.style[x] || 0; };
    const H = C.map(c => K.map(k => valOf(c, k)));
    const ovp = (a, b) => { let s = 0; const A = a.sm, B = b.sm, sa = sumO(A) || 1, sb = sumO(B) || 1; for (const k in A) if (B[k]) s += Math.min(A[k] / sa, B[k] / sb); return s; };
    const sumO = o => Object.values(o).reduce((a, b) => a + b, 0);
    const OV = C.map(a => C.map(b => a === b ? 0 : ovp(a, b)));
    const curFunds = [...new Set([...own, ...m.holdings.filter(x => !x.t.startsWith('@') && x.t !== 'CASH').map(x => x.t)])], ownN = curFunds.length, Kmax = st.K || Math.max(4, Math.min(8, Math.round(ownN * 0.6)));
    const ovMul = { Low: 0.4, Medium: 1, High: 2.5 }[st.ovl] || 1;
    // ---- solve the three presets ----
    // current model's own fund weights (top level, sleeves expanded) for its average fund overlap
    const curW = {}; LT.forEach(x => Object.entries(x.by || {}).forEach(([l, v]) => { const f = String(l).split(' › ').pop(); curW[f] = (curW[f] || 0) + v; }));
    const curEr = wavg(ET, 'er', 'erCov') / 100;
    const ovOf = w => { let num = 0, den = 0; C.forEach((a, i) => C.forEach((b, j) => { if (i < j && w[i] && w[j]) { num += w[i] * w[j] * OV[i][j]; den += w[i] * w[j]; } })); return den ? num / den : 0; };
    const curVec = C.map(c => curW[c.t] || 0), curOv = ovOf(curVec);
    const erOf = w => w.reduce((a, x, i) => a + x * C[i].er / 100, 0);
    // share of the mix in stocks that 2+ of its funds hold (the "In stocks held by 2+ funds" row)
    const dupOf = w => { const lt = {}, n = {}; C.forEach((c, i) => { if (!w[i]) return; Object.entries(c.sm).forEach(([k, v]) => { lt[k] = (lt[k] || 0) + w[i] * v; n[k] = (n[k] || 0) + 1; }); }); return Object.entries(lt).filter(([k]) => n[k] >= 2).reduce((a, [, v]) => a + v, 0); };
    const curDup = LT.filter(x => new Set(Object.keys(x.by || {}).map(l => String(l).split(' › ').pop())).size >= 2).reduce((a, x) => a + x.tot, 0);
    // every option must come out cheaper and less overlapping than today: tighten λ / μ until it does (up to 8 tries)
    const sols = CHEAP_PRESETS.map(([lab, lam, om]) => {
      let L = lam, M = 0.003 * om * ovMul, s = null, ok = false;
      for (let k = 0; k < 8; k++) { s = cheapMix({ H, h, Wk, R: C.map(c => c.R), r: rT, er: C.map(c => c.er / 100), OV, lam: L, mu: M, K: Kmax, minW: st.minW / 100 }); const e = erOf(s.w), o = ovOf(s.w); ok = true; if (e >= curEr * 0.97) { L *= 2; ok = false; } if (curOv && o >= curOv) { M *= 2; ok = false; } if (curDup && dupOf(s.w) >= curDup) { M *= 2; ok = false; } if (ok) break; }
      return { lab, w: roundW(s.w), miss: !ok };   // still not cheaper and less overlapping after 8 tries (said on the page)
    });
    // ---- describe every option the same way (current model included) ----
    const descr = (wts, isCur) => {
      // wts: [{t, w}] for options (fund-level); current uses the model itself
      const fundsIn = isCur ? ownAll : wts.map(x => x.t);
      let lt = {}, rS = [], er = 0, dup = 0, ovAvg = 0, fundsW = {};
      if (isCur) { LT.forEach(x => { if (x.tk) lt[x.tk] = x.tot; }); rS = rT; er = wavg(ET, 'er', 'erCov') / 100;
        dup = LT.filter(x => new Set(Object.keys(x.by || {}).map(l => String(l).split(' › ').pop())).size >= 2).reduce((a, x) => a + x.tot, 0); }
      else {
        const byStock = {};
        wts.forEach(({ t, w }) => { const c = C.find(z => z.t === t); er += w * c.er / 100; fundsW[t] = w; Object.entries(c.sm).forEach(([k, v]) => { lt[k] = (lt[k] || 0) + w * v; (byStock[k] = byStock[k] || new Set()).add(t); }); });
        dup = Object.entries(lt).filter(([k]) => byStock[k].size >= 2).reduce((a, [, v]) => a + v, 0);
        rS = rT.map((_, i) => wts.reduce((a, { t, w }) => a + w * C.find(z => z.t === t).R[i], 0));
        let num = 0, den = 0; wts.forEach(a => wts.forEach(b => { if (a.t < b.t) { const i = C.findIndex(z => z.t === a.t), j = C.findIndex(z => z.t === b.t); num += a.w * b.w * OV[i][j]; den += a.w * b.w; } })); ovAvg = den ? num / den : 0;
      }
      const sim = isCur ? 1 : Object.keys({ ...lt, ...tStock }).reduce((a, k) => a + Math.min(lt[k] || 0, tStock[k] || 0), 0) / Math.max(1e-9, Object.values(tStock).reduce((a, b) => a + b, 0));
      const ex = rS.map((x, i) => x - rT[i]), mex = ex.reduce((a, b) => a + b, 0) / Math.max(1, ex.length), te = Math.sqrt(ex.reduce((a, x) => a + (x - mex) ** 2, 0) / Math.max(1, ex.length - 1) * 252);
      const val = [1]; rS.forEach(x => val.push(val[val.length - 1] * (1 + x))); const yrs = rS.length / 252, ann = Math.pow(val[val.length - 1], 1 / Math.max(yrs, 1e-9)) - 1;
      const mu = rS.reduce((a, b) => a + b, 0) / rS.length, vol = Math.sqrt(rS.reduce((a, x) => a + (x - mu) ** 2, 0) / (rS.length - 1) * 252), mdd = Math.min(...drawdownSeries(val));
      // sector gap vs current (equity sectors as share of portfolio)
      let E = null; if (!isCur) { E = { asset: {}, sector: {} }; wts.forEach(({ t, w }) => { const c = C.find(z => z.t === t); for (const g of ['asset', 'sector']) Object.entries(c.E[g]).forEach(([k, v]) => E[g][k] = (E[g][k] || 0) + w * v); }); } else E = ET;
      const secGap = Math.max(0, ...Object.keys({ ...E.sector, ...ET.sector }).map(k => Math.abs((E.sector[k] || 0) - (ET.sector[k] || 0))));
      if (isCur) ovAvg = curOv;
      return { n: isCur ? ownN : wts.length, er, dup, ovAvg, sim, te, ann, vol, mdd, val, secGap, stocks: E.asset.Stocks || 0, bonds: E.asset.Bonds || 0, lt };
    };
    const cur = descr(null, true), opts = sols.map(s => ({ ...s, d: descr(s.w, false) }));
    const V = (Object.assign({}, CMPR_TAX0, LS.get('dmwp:cmptax', {})).value) || 1e6;
    const usd = v => (v < 0 ? '−$' : '$') + Math.abs(Math.round(v)).toLocaleString('en-US');
    const col = ['#00205B', ...MC_PAL.slice(1, 4)];
    const rowsT = [
      ['Funds', d => String(d.n)], ['Weighted expense ratio', d => (d.er * 100).toFixed(3) + '%'], [`Fund expenses per year on ${usd(V)}`, d => usd(d.er * V)], [`Saving per year vs current`, (d, c) => c ? '' : `<b class="${cls(cur.er - d.er)}">${usd((cur.er - d.er) * V)}</b>`],
      ['In stocks held by 2+ funds', d => fmt.w(d.dup * 100, 1)], ['Average overlap between its funds', d => fmt.w(d.ovAvg * 100, 0)],
      ['Same stocks as current (look-through)', (d, c) => c ? '100%' : fmt.w(d.sim * 100, 1)], ['Biggest sector difference', (d, c) => c ? '—' : fmt.pp(d.secGap * 100, 1)], ['Stocks / bonds', d => `${fmt.w(d.stocks * 100, 0)} / ${fmt.w(d.bonds * 100, 0)}`],
      [`Tracking error vs current (${st.per})`, (d, c) => c ? '—' : fmt.pct(d.te, 2, false)], [`Annualized return (${st.per}, back-tested, before advisory fee)`, d => fmt.pct(d.ann, 2)], ['Volatility', d => fmt.pct(d.vol, 2, false)], ['Max drawdown', d => fmt.pct(d.mdd, 1)]];
    out.innerHTML = `<div class="card"><h2>Current vs three cheaper, less-overlapping mixes</h2><div class="tbl-wrap"><table class="t"><tr><th class="l"></th><th>${esc(m.name)} (current)</th>${opts.map((o, k) => `<th>${esc(o.lab)}${o.miss ? ' <span class="tag" title="After 8 tries this mix is still not both cheaper and less overlapping than the current model on every measure; compare the rows before using it.">⚠ not on every measure</span>' : ''}</th>`).join('')}</tr>
      ${rowsT.map(([l, f]) => `<tr><td class="txt l">${l}</td><td>${f(cur, true)}</td>${opts.map(o => `<td>${f(o.d, false)}</td>`).join('')}</tr>`).join('')}</table></div>
      <div id="chG" style="height:280px;margin-top:10px"></div>
      <p class="tiny muted">Chose from ${C.length} funds with price, expense-ratio and holdings data${noData.length ? `; not yet available: ${esc(noData.slice(0, 25).join(', '))}${noData.length > 25 ? ` and ${noData.length - 25} more` : ''}` : ''}${noHold.length ? `; skipped for missing holdings: ${esc(noHold.join(', '))}` : ''}${short.length ? `; too young for the ${esc(st.per)} window: ${esc(short.join(', '))}` : ''}. Max ${Kmax} funds, each at least ${st.minW}%, weights rounded to 0.5%. Back-tested with the chosen weights held constant (daily rebalanced) over the same dates as the model; current model shown as back-tested with its own rebalancing. Every column is before the advisory fee (fund expense ratios are in all of them, through the funds' prices).</p></div>
      <div class="grid g3">${opts.map((o, k) => `<div class="card" style="margin:0"><h3 style="margin:0 0 6px">${esc(o.lab)}</h3><table class="t small"><tr><th class="l">Fund</th><th>Weight</th><th>Exp. ratio</th></tr>${o.w.map(x => { const c = C.find(z => z.t === x.t); return `<tr><td class="txt l">${tkLink(x.t)}<span class="nm">${esc((nameOf(x.t) || '').slice(0, 26))}</span></td><td><b>${fmt.w(x.w * 100, 1)}</b></td><td>${c.er.toFixed(2)}%</td></tr>`; }).join('')}</table>
        <div class="row" style="margin-top:8px;gap:6px"><button class="btn sm pri" data-wi="${k}">Try as what-if</button><button class="btn sm" data-sv="${k}">Save as new model</button></div></div>`).join('')}</div>
      <div class="card"><p class="small" style="margin:0"><b>Before acting:</b> expense ratio is one part of a fund decision. A cheaper index mix gives up any edge an active or factor fund was chosen for (the "same stocks" and tracking-error rows show how much changes), switching in a taxable account can realize gains (see Tax cost of switching on Compare models), and the past back-test doesn't promise the same results. Holdings-based matching uses each fund's latest holdings file.</p></div>`;
    new Chart($('#chG')).set({ bg: '#FFFFFF', log: true, x: dates, series: [{ name: m.name + ' (current)', y: run.bt.val.map(v => v * 10000), type: 'line', color: '#00205B', width: 2 }, ...opts.map((o, k) => ({ name: o.lab, y: o.d.val.map(v => v * 10000), type: 'line', color: MC_PAL[(k + 1) % MC_PAL.length] }))], yfmt: usdK });
    const asHold = o => o.w.map(x => ({ t: x.t, w: +(x.w * 100).toFixed(2) }));
    $$('#chOut [data-wi]').forEach(b => b.onclick = () => { const o = opts[+b.dataset.wi]; LS.set('dmwp:cmpwhatif', { on: true, from: m.id, holdings: asHold(o) }); const sel = LS.get('dmwp:cmpSel', []); CMPSEL.set([m.id, ...sel.filter(i => i !== m.id)]); nav('#/models/compare'); toast('Added as the what-if on Compare models, with this model as the control'); });
    $$('#chOut [data-sv]').forEach(b => b.onclick = async () => { const o = opts[+b.dataset.sv]; const nm = await ask('Name for the new model', `${m.name} (${o.lab.toLowerCase()})`); if (!nm) return; const x = { id: uid(), name: nm, benchmark: m.benchmark, rebalance: m.rebalance, fee: m.fee, feeFreq: m.feeFreq, holdings: asHold(o), notes: `Cheapest-mix optimizer (${o.lab}) from ${m.name} on ${new Date().toISOString().slice(0, 10)}` }; WS.models.push(x); saveWS(); toast('Saved as ' + nm); });
  };
  // weights to 0.5% steps that still add to 100%
  function roundW(w) {
    const idx = w.map((x, i) => [x, i]).filter(([x]) => x > 0), raw = idx.map(([x, i]) => ({ i, v: x * 200 })), fl = raw.map(r => ({ ...r, f: Math.floor(r.v) }));
    let left = 200 - fl.reduce((a, r) => a + r.f, 0); fl.sort((a, b) => (b.v - b.f) - (a.v - a.f)).forEach(r => { if (left > 0) { r.f++; left--; } });
    return fl.filter(r => r.f > 0).map(r => ({ t: C_T[r.i], w: r.f / 200 })).sort((a, b) => b.w - a.w);
  }
}
