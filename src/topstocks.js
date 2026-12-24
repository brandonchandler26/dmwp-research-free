/* ---------- Top stock exposure (#/models/topstocks/<id>) ----------
   The individual stocks that make up more than a threshold (default 1%) of a model once its funds are looked through.
   One button turns them into a watchlist (kept in step on every press: "<model> · stocks over 1%"). The page shows how each
   stock's share of the portfolio and its market cap have changed over time.
   Share over time: today's fund holdings rolled back with each stock's price relative to its fund (the fund's other
   holdings are assumed to move with the fund), times the fund's drifting weight in the model from the back-test.
   Fund holdings history is only on file since Nov 29, 2026, so this is "today's portfolio, looked at back in time". */
const TOPS_FUNDKEY = lab => String(lab).split(' › ').pop();
/* rule: { mode: 'cum', v: 50 } = the biggest stocks that together make up v% of the model's stock holdings (looked
   through); { mode: 'min', v: 1 } = every stock at least v% of the model. A bare number means 'min' (older calls). */
const topRule = r => typeof r === 'number' ? { mode: 'min', v: r } : Object.assign({ mode: 'cum', v: 50 }, r || {});
const topRuleLabel = r => { r = topRule(r); return r.mode === 'cum' ? `top stocks = ${r.v}% of stocks` : `stocks over ${r.v}%`; };
async function topStockRows(m, rule) {
  const r = topRule(rule), box = document.createElement('div'); await holdingsMatrix(m, box);
  const all = (box._rows || []).filter(x => x.tk && !x.custom && !String(x.tk).startsWith('#'));
  if (r.mode === 'min') return all.filter(x => x.tot * 100 >= r.v - 1e-9);
  const tot = all.reduce((a, x) => a + x.tot, 0), out = []; let cum = 0;
  for (const x of all) { if (cum >= tot * r.v / 100 - 1e-12) break; out.push(x); cum += x.tot; }
  out.cum = cum; out.tot = tot; return out;
}
/* create or refresh the watchlist for a model's big look-through stocks; returns the watchlist */
function topStockWatchlist(m, rows, rule) {
  const r = topRule(rule), key = r.mode + ':' + r.v, name = `${m.name} · ${topRuleLabel(r)}`;
  let wl = WS.watchlists.find(w => w.topOf === m.id && (w.topKey === key || (!w.topKey && r.mode === 'min' && +w.topThr === +r.v))) || WS.watchlists.find(w => w.name === name);
  const tickers = rows.map(x => x.tk), notes = Object.fromEntries(rows.map(x => [x.tk, `${fmt.w(x.tot * 100, 2)} of ${m.name} (look-through, ${new Date().toISOString().slice(0, 10)})`]));
  if (wl) { wl.tickers = tickers; wl.notes = Object.assign(wl.notes || {}, notes); wl.name = name; }
  else { wl = { id: uid(), name, tickers, view: 'v_over', notes, topOf: m.id, topKey: key }; WS.watchlists.push(wl); }
  wl.topKey = key;
  saveWS(); return wl;
}
async function topStockButton(m, rule = { mode: 'cum', v: 50 }) {
  const r = topRule(rule), rows = await topStockRows(m, r);
  if (!rows.length) return toast(r.mode === 'min' ? `No single stock is ${r.v}% or more of ${m.name}` : `No stock holdings found for ${m.name}`);
  const wl = topStockWatchlist(m, rows, r);
  toast(`Watchlist "${wl.name}": ${rows.length} stocks${r.mode === 'cum' ? ` (${fmt.w(rows.cum * 100, 1)} of the model)` : ''}`); LS.set('dmwp:wl', wl.id);
  return wl;
}
async function vTopStocks(id) {
  const m = WS.models.find(x => x.id === id); if (!m) return nav('#/models');
  const st = Object.assign({ thr: 1, cum: 50, mode: 'cum', per: '5Y', show: 10 }, LS.get('dmwp:tops', {}));
  const rule = () => st.mode === 'cum' ? { mode: 'cum', v: st.cum } : { mode: 'min', v: st.thr };
  const save = () => LS.set('dmwp:tops', st);
  main().innerHTML = `<a class="small muted" href="#/models/${id}">← ${esc(m.name)}</a><h1 style="margin:4px 0 8px">Top stock exposure</h1>
    <div class="card"><div class="row" style="align-items:flex-end">
      <label class="small muted">Which stocks<br><select class="in" id="tsMode"><option value="cum" ${st.mode === 'cum' ? 'selected' : ''}>Biggest stocks adding up to</option><option value="min" ${st.mode === 'min' ? 'selected' : ''}>Every stock at least</option></select></label>
      <label class="small muted"><span id="tsLbl">${st.mode === 'cum' ? '% of the stocks' : '% of the model'}</span><br><input class="in" id="tsThr" type="number" min="0.1" max="100" step="0.1" value="${st.mode === 'cum' ? st.cum : st.thr}" style="width:70px"></label>
      <div class="seg" id="tsPer">${['1Y', '3Y', '5Y', '10Y'].map(l => `<button class="${l === st.per ? 'on' : ''}">${l}</button>`).join('')}</div>
      <button class="btn pri" id="tsWl">⭐ Make / update watchlist</button><a class="btn" id="tsOpenWl" href="#/watch" style="display:none">Open watchlist</a></div>
    <p class="tiny muted" style="margin:6px 0 0">Stocks held directly or through the model's funds and sleeves. The watchlist keeps the same name and is refreshed each time you tap the button.</p></div>
    <div id="tsOut"><p class="muted" style="padding:12px">Looking through the funds…</p></div>`;
  const wlNow = () => { const r = rule(); return WS.watchlists.find(w => w.topOf === m.id && w.topKey === r.mode + ':' + r.v); };
  const showOpen = () => { const w = wlNow(); const a = $('#tsOpenWl'); if (!a) return; a.style.display = w ? '' : 'none'; if (w) a.onclick = () => LS.set('dmwp:wl', w.id); };
  showOpen();
  $('#tsThr').onchange = e => { if (st.mode === 'cum') { st.cum = Math.max(1, Math.min(100, +e.target.value || 50)); e.target.value = st.cum; } else { st.thr = Math.max(0.1, Math.min(20, +e.target.value || 1)); e.target.value = st.thr; } save(); showOpen(); go(); };
  $('#tsMode').onchange = e => { st.mode = e.target.value; $('#tsThr').value = st.mode === 'cum' ? st.cum : st.thr; $('#tsLbl').textContent = st.mode === 'cum' ? '% of the stocks' : '% of the model'; save(); showOpen(); go(); };
  $$('#tsPer button').forEach(b => b.onclick = () => { st.per = b.textContent; save(); $$('#tsPer button').forEach(x => x.classList.toggle('on', x === b)); go(); });
  $('#tsWl').onclick = async () => { await topStockButton(m, rule()); showOpen(); };
  let seq = 0;
  const go = async () => {
    const my = ++seq, out = $('#tsOut'); out.innerHTML = '<p class="muted" style="padding:12px">Looking through the funds…</p>';
    const need = allTickersDeep(m).filter(pending); if (need.length) return loadPanel(out, need, go);
    const rows = await topStockRows(m, rule()); if (my !== seq) return;
    if (!rows.length) { out.innerHTML = `<div class="card"><p class="muted">${st.mode === 'min' ? `No single stock is ${st.thr}% or more of ${esc(m.name)}.` : 'No stock holdings found.'}</p></div>`; return; }
    const minW = Math.min(...rows.map(x => x.tot)) * 100;
    const r = await runModel(m, perVal(st.per), undefined, { basis: 'today' }); if (my !== seq) return;
    if (r.error) { out.innerHTML = `<div class="card"><p class="muted">${esc(r.error)}</p></div>`; return; }
    const D0 = r.bt.dates[0], DT = r.bt.dates[r.bt.dates.length - 1], dates = r.bt.dates, n = dates.length;
    out.innerHTML = `<p class="muted" style="padding:12px">Loading price and market-cap history for ${rows.length} stocks…</p>`;
    // price + market cap history per stock: robot file if tracked, else FMP live (needs the browser key)
    const live = FMPX.on(), PX = {}, MC = {}, miss = [];
    const pull = async x => {
      const t = x.tk; let s = null;
      if (OD.have(t)) s = await prices(t);
      if (s && s.d && s.d.length) PX[t] = { d: s.d, c: s.c || s.ac || s.close };
      else if (live) { const j = await FMPX.get('historical-price-eod/light', { symbol: t, from: D0 }, 3600e3); if (Array.isArray(j) && j.length) { const a = j.slice().reverse(); PX[t] = { d: a.map(y => y.date), c: a.map(y => +y.price) }; } }
      if (live) { const j = await FMPX.get('historical-market-capitalization', { symbol: t, from: D0, to: DT, limit: 5000 }, 3600e3); if (Array.isArray(j) && j.length) { const a = j.slice().reverse(); MC[t] = { d: a.map(y => y.date), v: a.map(y => +y.marketCap), src: 'FMP' }; } }
      if (!MC[t] && PX[t]) { const mc = (metaOf(t) || {}).mcap, last = PX[t].c[PX[t].c.length - 1]; if (isNum(mc) && last) MC[t] = { d: PX[t].d, v: PX[t].c.map(p => p / last * mc), src: 'est' }; }
      if (!PX[t]) miss.push(t);
    };
    for (let i = 0; i < rows.length; i += 8) { await Promise.all(rows.slice(i, i + 8).map(pull)); if (my !== seq) return; }
    // align a series to the back-test dates (carry the last value forward over gaps)
    const onDates = (sd, sv) => { const o = new Array(n).fill(null); let j = 0, lastV = null; for (let i = 0; i < n; i++) { while (j < sd.length && sd[j] <= dates[i]) { lastV = sv[j]; j++; } o[i] = lastV; } return o; };
    // fund prices + this stock's weight inside each fund (today's holdings)
    const fundOf = {}; for (const x of rows) for (const lab of Object.keys(x.by || {})) { const f = TOPS_FUNDKEY(lab); fundOf[f] = 1; }
    const FP = {}, FH = {};
    for (const f of Object.keys(fundOf)) { const s = await prices(f); if (s && s.d) FP[f] = onDates(s.d, s.c || s.ac); const h = await holdingsOf(f); if (h) FH[f] = Object.fromEntries(h.holdings.map(y => [y.tk || y.k, (+y.w || 0) / 100])); }
    const W = {}, MCa = {};
    for (const x of rows) {
      const t = x.tk; if (!PX[t]) continue;
      const P = onDates(PX[t].d, PX[t].c), PT = P[n - 1]; if (!PT) continue;
      const w = new Array(n).fill(0);
      for (const f of Object.keys(x.by || {}).map(TOPS_FUNDKEY)) {
        const wd = r.bt.wd[f], fp = FP[f], h = FH[f] && FH[f][t]; if (!wd || !fp || !h) continue;
        const fT = fp[n - 1];
        for (let i = 1; i < n; i++) if (P[i] && fp[i]) w[i] += wd[i - 1] * h * (P[i] / PT) / (fp[i] / fT);   // wd[i-1] = weight going into day i
        if (P[0] && fp[0]) w[0] += (wd[0] || 0) * h * (P[0] / PT) / (fp[0] / fT);
      }
      if (x.d && r.bt.wd[t]) for (let i = 0; i < n; i++) w[i] += r.bt.wd[t][Math.max(0, i - 1)] || 0;   // held directly
      W[t] = w; if (MC[t]) MCa[t] = onDates(MC[t].d, MC[t].v);
    }
    const ok = rows.filter(x => W[x.tk]);
    const sumW = dates.map((_, i) => ok.reduce((a, x) => a + (W[x.tk][i] || 0), 0));
    const cut = st.mode === 'cum' ? minW : st.thr, first = i => ok.filter(x => (W[x.tk][i] || 0) * 100 >= cut - 1e-9).length, lbl = st.mode === 'cum' ? `Top stocks (${st.cum}% of stocks)` : `Stocks over ${st.thr}%`;
    const cap = v => !isNum(v) ? '—' : v >= 1e12 ? '$' + (v / 1e12).toFixed(2) + 'T' : v >= 1e9 ? '$' + (v / 1e9).toFixed(1) + 'B' : '$' + (v / 1e6).toFixed(0) + 'M';
    const firstVal = a => { if (!a) return null; for (const v of a) if (isNum(v) && v) return v; return null; };
    const tbl = ok.map(x => { const w = W[x.tk], mc = MCa[x.tk], px = onDates(PX[x.tk].d, PX[x.tk].c); return { x, w0: w.find(v => v > 0) ?? null, wT: w[n - 1], mc0: firstVal(mc), mcT: mc ? mc[n - 1] : null, pr: firstVal(px) ? px[n - 1] / firstVal(px) - 1 : null, est: MC[x.tk] && MC[x.tk].src === 'est' }; }).sort((a, b) => b.x.tot - a.x.tot);
    const pal = MC_PAL.concat(['#5C8A2E', '#8E44AD', '#16A085', '#D35400', '#2C3E50', '#C0392B', '#7F8C8D', '#27AE60']);
    out.innerHTML = `<div class="kv card"><div>${esc(lbl)} today<b>${rows.length}</b></div>${st.mode === 'cum' ? `<div>Smallest of them<b>${fmt.w(minW, 2)}</b></div>` : ''}<div>Their combined share<b>${fmt.w(rows.reduce((a, x) => a + x.tot, 0) * 100, 1)}</b></div><div>Combined share on ${esc(D0)}<b>${fmt.w(sumW.find(v => v > 0) * 100 || 0, 1)}</b></div><div>At or above ${fmt.w(cut, 2)} back then<b>${first(dates.findIndex((_, i) => sumW[i] > 0))} of these</b></div></div>
      <div class="card"><h2>Share of the portfolio over time</h2><div id="tsLegW"></div><div id="tsW" style="height:320px"></div>
        <p class="tiny muted">Today's fund holdings rolled back with each stock's price relative to its fund, times each fund's drifting weight in the model (back-test, ${esc(st.per)}). Shows how much of the concentration came from these stocks outrunning their funds. Actual daily fund holdings are on file only since Nov 29, 2026.</p></div>
      <div class="card"><h2>Market cap over time</h2><div id="tsLegM"></div><div id="tsM" style="height:320px"></div>
        <p class="tiny muted">${live ? 'FMP historical market capitalization' : 'Estimated as price × today\'s share count (add the FMP key in Settings for FMP\'s actual market-cap history, which reflects buybacks and new shares)'}${tbl.some(t => t.est) && live ? '; marked ≈ where FMP had no history and the estimate is used' : ''}. Log scale.</p></div>
      <div class="card"><h2>${esc(lbl)}</h2><div class="tbl-wrap"><table class="t"><tr><th class="l">Stock</th><th>Share now</th><th>Share on ${esc(D0)}</th><th>Change</th><th>Market cap now</th><th>Market cap then</th><th>Market cap change</th><th>Price return</th><th class="l">Held via</th></tr>
        ${tbl.map(t => `<tr><td class="txt l">${tkLink(t.x.tk)}<span class="nm">${esc((t.x.nm || '').slice(0, 30))}</span></td><td><b>${fmt.w(t.x.tot * 100, 2)}</b></td><td>${isNum(t.w0) ? fmt.w(t.w0 * 100, 2) : '—'}</td><td class="${cls(isNum(t.w0) ? t.wT - t.w0 : null)}">${isNum(t.w0) ? fmt.pp((t.wT - t.w0) * 100, 2) : '—'}</td><td>${t.est ? '≈' : ''}${cap(t.mcT)}</td><td>${t.est ? '≈' : ''}${cap(t.mc0)}</td><td class="${cls(t.mc0 ? t.mcT / t.mc0 - 1 : null)}">${t.mc0 ? fmt.pct(t.mcT / t.mc0 - 1, 0) : '—'}</td><td class="${cls(t.pr)}">${fmt.pct(t.pr, 0)}</td><td class="txt l small">${esc([...new Set(Object.keys(t.x.by || {}).map(TOPS_FUNDKEY))].join(', ') + (t.x.d ? (Object.keys(t.x.by || {}).length ? ', direct' : 'direct') : ''))}</td></tr>`).join('')}
        ${miss.length ? `<tr><td class="txt l muted" colspan="9">No price history yet for ${esc(miss.join(', '))}${live ? '' : ' — add the FMP key in Settings, or make the watchlist so the data robot starts tracking them tonight'}.</td></tr>` : ''}</table></div>
        <p class="tiny muted">"Share now" is today's look-through weight at the model's weights; the chart's last point can differ slightly because it uses the back-test's drifted fund weights.</p></div>`;
    // charts with legend chips (top `show` on by default)
    const draw = (boxId, legId, ys, opts) => {
      const items = ok.map((x, k) => ({ key: 'ts:' + x.tk, label: x.tk, color: pal[k % pal.length], on: k < st.show }));
      const ch = new Chart($('#' + boxId));
      const paint = () => { const legOn = LS.get('dmwp:tsleg', {}); const vis = items.filter(it => legOn[it.key] ?? it.on); $('#' + legId).innerHTML = items.map(it => `<span class="chip ${(legOn[it.key] ?? it.on) ? 'on' : ''}" data-k="${it.key}" style="border-color:${it.color}"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${it.color};margin-right:4px"></span>${esc(it.label)}</span>`).join('');
        $$('#' + legId + ' .chip').forEach(c => c.onclick = () => { const l = LS.get('dmwp:tsleg', {}); const it = items.find(i => i.key === c.dataset.k); l[c.dataset.k] = !(l[c.dataset.k] ?? it.on); LS.set('dmwp:tsleg', l); paintAll(); });
        ch.set(Object.assign({ bg: '#FFFFFF', x: dates, series: vis.map(it => ({ name: it.label, y: ys(it.label), type: 'line', color: it.color })) }, opts)); };
      return paint;
    };
    const pW = draw('tsW', 'tsLegW', t => W[t].map(v => v * 100), { yfmt: v => v.toFixed(1) + '%', tipfmt: v => v.toFixed(2) + '%' });
    const pM = draw('tsM', 'tsLegM', t => (MCa[t] || []).map(v => isNum(v) && v > 0 ? v : null), { log: true, yfmt: v => cap(v), tipfmt: v => cap(v) });
    const paintAll = () => { pW(); pM(); };
    paintAll();
  };
  go();
}
