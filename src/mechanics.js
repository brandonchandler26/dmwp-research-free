/* ===== Market mechanics: flows and positioning that move markets without any change in fundamentals =====
   Robot file: data/market/mechanics.json (scripts/fetch_mechanics.py, daily after the close).
   Live (with the browser FMP key): volatility indexes, futures, leveraged-ETF rebalance estimate, implied opening gap. */
const MX_TABS = [['score', 'Conditions'], ['gex', 'Dealer gamma'], ['flow', 'Options flow'], ['vol', 'Volatility'], ['pos', 'Positioning & forced flows'], ['opt', 'Put/call'], ['breadth', 'Breadth & credit'], ['cal', 'Calendar flows'], ['gap', 'Overnight & gaps']];
let MX = null, MXtimer = null;
const mxNum = (v, d = 2) => isNum(v) ? (+v).toFixed(d) : '—';
const mxPP = (v, d = 2) => isNum(v) ? (v > 0 ? '+' : '') + (+v).toFixed(d) + '%' : '—';
const mxUsd = v => isNum(v) ? (v < 0 ? '−$' : '$') + fmt.big(Math.abs(v)) : '—';
const mxSig = s => `<span class="${s > 0 ? 'up' : s < 0 ? 'down' : 'muted'}"><b>${s > 0 ? '+' + s : s < 0 ? '−' + Math.abs(s) : '0'}</b></span>`;
const mxVerdictCls = v => v === 'Supportive' ? 'up' : v === 'Fragile' ? 'down' : '';
const mxAfter = st => st ? `${mxPP(st.avg)} <span class="tiny muted">(${mxNum(st.pos, 0)}% up · n=${st.n})</span>` : '—';
function mxSlice(s, keys, n) { const L = s.d.length, mo = { 130: 6, 260: 12, 520: 24 }[n], i0 = mo && /^\d{4}-\d\d-\d\d$/.test(s.d[L - 1] || '') ? periodStart(s.d, 'm' + mo) : Math.max(0, L - n); /* 6M/1Y/2Y = calendar months back */ const o = { d: s.d.slice(i0) }; keys.forEach(k => o[k] = (s[k] || []).slice(i0)); return o; }
function mxRange(id, def = '260') { return segHTML(id, [['130', '6M'], ['260', '1Y'], ['520', '2Y']], LS.get('dmwp:' + id, def)); }

async function vMechanics(tab) {
  clearInterval(MXtimer);
  tab = MX_TABS.some(t => t[0] === tab) ? tab : LS.get('dmwp:mxtab', 'score');
  main().innerHTML = `<h1>Market mechanics</h1>
    <p class="small muted" style="margin-top:-6px">Flows and positioning that move markets with no change in the investment case: volatility, dealer and fund hedging, trend followers, leveraged ETFs, options sentiment, breadth and calendar flows. Use it to pace cash in, not to change a thesis.</p>
    <div class="row" style="margin:6px 0 10px;flex-wrap:wrap">${segHTML('mxTab', MX_TABS, tab)}</div><div id="mxBody"><p class="muted small">Loading…</p></div>`;
  wireSeg('mxTab', k => { LS.set('dmwp:mxtab', k); history.replaceState(history.state, '', '#/mechanics/' + k); mxDraw(k); });
  MX = await dataFile('data/market/mechanics.json');
  if (!$('#mxBody')) return;
  if (!MX) { $('#mxBody').innerHTML = '<div class="notice">Market mechanics data appears after the robot\'s first run (it runs every weekday evening after the close). Run "Market mechanics" from GitHub → Actions to get it now.</div>'; return; }
  mxDraw(tab);
}

function mxDraw(tab) {
  clearInterval(MXtimer);
  const B = $('#mxBody'); if (!B) return;
  const fn = { score: mxScore, gex: mxGex, flow: mxFlow, vol: mxVol, pos: mxPos, opt: mxOpt, breadth: mxBreadth, cal: mxCal, gap: mxGap }[tab] || mxScore;
  fn(B);
  B.insertAdjacentHTML('beforeend', `<p class="tiny muted" style="margin-top:12px">Robot data as of ${esc(new Date(MX.at).toLocaleString())} · sources: ${feed('FMP (prices, volatility indexes, CFTC Commitments of Traders, ETF data, earnings calendar)', 'Yahoo Finance (prices, volatility indexes, ETF data), CFTC Commitments of Traders, Finnhub (earnings calendar)')}, Cboe daily market statistics (put/call). Every flow figure is a model estimate from public data, not a record of actual trades.${FMPX.on() ? ' Live figures update from your FMP key.' : ' Add your FMP key in Settings for live figures.'}</p>`);
}

/* ---------------- Conditions (score) ---------------- */
function mxScore(B) {
  const S = MX.score || {}, H = MX.coreHist;
  const parts = (S.parts || []).map(p => `<div style="padding:8px 0;border-bottom:1px solid var(--line)"><div class="row between"><b>${esc(p.k)}</b>${mxSig(p.s)}</div><div class="small muted" style="margin-top:2px">${esc(p.why)}</div></div>`).join('');
  B.innerHTML = `<div class="grid g2">
    <div class="card"><h2>Deployment conditions</h2>
      <div class="row" style="gap:14px;align-items:baseline"><div class="p ${mxVerdictCls(S.verdict)}" style="font-size:30px;font-weight:700">${esc(S.verdict || '—')}</div><div class="small muted">score ${S.total > 0 ? '+' : ''}${S.total ?? '—'} of ±${S.max ?? '—'}</div></div>
      ${S.stretched ? `<div class="notice" style="margin-top:8px"><b>Stretched setup.</b> The S&P is ${mxPP(S.dd20, 1)} from its 20-day high with stress readings at extremes. Historically this is where buying weakness has paid off — the kind of setup where shorts and hedges get squeezed.</div>` : ''}
      <p class="small" style="margin-top:8px"><b>How to read it:</b> this measures how <i>bumpy</i> the next few days are likely to be, not which way the market goes. <b>Supportive</b> — calm, trending tape: put cash to work. <b>Neutral</b> — stage in over a few days. <b>Fragile</b> — big down days are more likely, so split cash into tranches over 1–2 weeks and add on the down days. Don't wait for calm: historically the 20 days after Fragile readings returned <i>more</i> than average (see below).</p>
    </div>
    <div class="card"><h2>What's driving it</h2>${parts || '<p class="muted small">—</p>'}</div></div>
    ${H ? `<div class="card"><h2>Has the core score worked? <span class="tiny muted">S&P 500, ${dshort(H.from)} – ${dshort(H.to)}</span></h2>
      ${tbl(['*Regime', 'Days', 'Next day', 'Next 5 days', 'Next 20 days', 'Chance of a −2% day within 5 days', 'Avg worst dip, next 10 days'], ['Supportive', 'Neutral', 'Fragile'].map(k => { const r = H.reg[k]; return r ? tr([`<b class="${mxVerdictCls(k)}">${k}</b>`, r.days.toLocaleString(), mxAfter(r.after['1']), mxAfter(r.after['5']), mxAfter(r.after['20']), r.risk ? `<b>${mxNum(r.risk.bigDown, 0)}%</b>` : '—', r.risk ? `<span class="down">${mxPP(r.risk.dd10)}</span>` : '—']) : ''; }).filter(Boolean))}
      <p class="tiny muted">S&P 500 price return after each day in that regime, and the downside along the way. The pattern: Fragile readings bring more big down days <i>and</i> better 20-day returns — the case for buying in tranches on weakness rather than all at once or not at all. The back-test uses only the parts with long history (${esc(H.rule)}); put/call, breadth, COT and calendar parts join the live score. Past patterns, not a forecast.</p></div>` : ''}
    ${mxGexCard()}`;
}

/* ---------------- Volatility ---------------- */
function mxVol(B) {
  const V = MX.vol || {}, L = V.lvls || {}, VC = MX.volctl || {};
  const order = ['^VIX1D', '^VIX9D', '^VIX', '^VIX3M', '^VIX6M', '^VIX1Y', '^VVIX', '^VXN', '^RVX'];
  const tile = s => { const x = L[s]; if (!x) return ''; return `<div class="tile"><div class="row between"><b class="small">${esc(x.lab)}</b><span class="tiny muted">${esc(s)}</span></div><div class="p" data-mxv="${esc(s)}">${mxNum(x.v)}</div><div class="tiny muted" data-mxc="${esc(s)}">close ${dshort(x.d)} · ${mxNum(x.pct1y, 0)}th pct of 1Y</div></div>`; };
  const ev = V.event || {}, base = ev.base || {}, aft = ev.after || {}, inv = (V.invertedStats || {}).after || {};
  B.innerHTML = `<div class="tiles">${order.map(tile).join('')}</div>
    <div class="grid g2" style="margin-top:12px">
      <div class="card"><h2>Term structure</h2><div class="kv">
        <div>VIX ÷ VIX3M<b id="mxRatio" class="${V.ratio > 1 ? 'down' : V.ratio < 0.9 ? 'up' : ''}">${mxNum(V.ratio, 3)}</b></div>
        <div>VIX9D ÷ VIX<b id="mxRatio9">${mxNum(V.ratio9, 3)}</b></div>
        <div>Realized vol, 10 / 21 days<b>${mxNum(V.rv10, 1)} / ${mxNum(V.rv21, 1)}</b></div>
        <div>VIX minus realized (21d)<b class="${V.vrp < 0 ? 'down' : ''}">${mxNum(V.vrp, 1)} pts</b></div>
        <div>Curve state<b class="${V.renormal ? 'up' : V.ratio > 1 ? 'down' : ''}">${V.renormal ? 'Just re-normalized' : V.ratio > 1 ? 'Inverted (stress)' : V.ratio > 0.95 ? 'Flat' : 'Normal'}</b></div></div>
        <p class="tiny muted">Normally longer-dated volatility costs more (ratio below 1). Above 1 = traders pay up for protection right now: acute fear and large swings both ways. The turn back below 1 is when hedges get sold, dealers buy back their own hedges, and rallies like Wednesday's reversal tend to start.</p></div>
      <div class="card"><h2>${esc(ev.name || 'VIX curve back to normal')}</h2>
        ${tbl(['*Horizon', 'After the event', 'Any day the curve is inverted', 'All days'], [...['5', '10', '20'].map(h => tr([`Next ${h} days`, mxAfter(aft[h]), mxAfter(inv[h]), mxAfter(base[h])])),
          ...(ev.risk ? [tr(['Chance of a −2% day within 5 days', mxNum(ev.risk.after.bigDown, 0) + '%', mxNum(ev.risk.inv.bigDown, 0) + '%', mxNum(ev.risk.base.bigDown, 0) + '%']), tr(['Avg worst dip, next 10 days', mxPP(ev.risk.after.dd10), mxPP(ev.risk.inv.dd10), mxPP(ev.risk.base.dd10)])] : [])])}
        <p class="tiny muted">S&P 500 price return, average and % of times up. Event = VIX/VIX3M closes back below 1 after at least 3 of the prior 5 days above 1. Recent events: ${(ev.dates || []).slice(-6).map(dshort).join(', ') || '—'}.</p></div></div>
    <div class="card chartcard"><div class="row between"><h2>VIX, 9-day and 3-month VIX</h2>${mxRange('mxVr')}</div><div class="chartbox" id="mxV1" style="height:260px"></div></div>
    <div class="grid g2"><div class="card chartcard"><h2>VIX ÷ VIX3M <span class="tiny muted">above 1 = inverted</span></h2><div class="chartbox" id="mxV2" style="height:220px"></div></div>
      <div class="card chartcard"><h2>Implied (VIX) vs realized volatility</h2><div class="chartbox" id="mxV3" style="height:220px"></div></div></div>
    <div class="card"><h2>Volatility-control funds <span class="tiny muted">estimated equity exposure, ${VC.target || 10}% vol target</span></h2>
      <div class="kv"><div>Now<b>${mxNum(VC.exp * 100, 0)}%</b></div><div>1 week ago<b>${mxNum(VC.exp5 * 100, 0)}%</b></div><div>1 month ago<b>${mxNum(VC.exp20 * 100, 0)}%</b></div>
        <div>In a week if calm (±0.5%/day)<b class="up">${mxNum(VC.calm5 * 100, 0)}%</b></div><div>In a week if rough (±2%/day)<b class="down">${mxNum(VC.rough5 * 100, 0)}%</b></div></div>
      <div class="chartbox" id="mxV4" style="height:200px;margin-top:8px"></div>
      <p class="tiny muted">Funds that target a fixed volatility hold less stock when markets swing and more when they calm down. After a volatility spike fades they have to buy back in, mechanically, for days. Exposure here = 10% ÷ 1-month realized volatility (floored at half the 3-month figure, capped at 150%).</p></div>`;
  const draw = () => {
    const n = +LS.get('dmwp:mxVr', '260'), s = mxSlice(V.s, ['vix', 'vix3m', 'vix9d', 'ratio', 'rv21', 'rv10'], n);
    new Chart($('#mxV1')).set({ x: s.d, series: [{ name: 'VIX', y: s.vix, type: 'line', color: RPAL[0] }, { name: 'VIX3M', y: s.vix3m, type: 'line', color: RPAL[1] }, { name: 'VIX9D', y: s.vix9d, type: 'line', color: RPAL[2] }], endLabels: true, yfmt: v => v.toFixed(1) });
    new Chart($('#mxV2')).set({ x: s.d, series: [{ name: 'VIX/VIX3M', y: s.ratio, type: 'line', color: RPAL[0] }], overlays: [{ name: '1.0', y: s.d.map(() => 1), color: '#C0392B', dash: [4, 3] }], yfmt: v => v.toFixed(2), endLabels: true });
    new Chart($('#mxV3')).set({ x: s.d, series: [{ name: 'VIX', y: s.vix, type: 'line', color: RPAL[0] }, { name: 'Realized 21d', y: s.rv21, type: 'line', color: RPAL[4] }], endLabels: true, yfmt: v => v.toFixed(1) });
    if (VC.s) { const c = mxSlice(VC.s, ['exp'], n); new Chart($('#mxV4')).set({ x: c.d, series: [{ name: 'Exposure', y: c.exp.map(v => isNum(v) ? v * 100 : null), type: 'area', color: RPAL[2] }], yfmt: v => v.toFixed(0) + '%', endLabels: true }); }
  };
  wireSeg('mxVr', k => { LS.set('dmwp:mxVr', k); draw(); }); draw();
  mxLiveVol();
  if (marketOpen()) MXtimer = setInterval(mxLiveVol, 30000);
}
async function mxLiveVol() {
  if (!FMPX.on()) return;
  const L = (MX.vol || {}).lvls || {}, syms = Object.keys(L);
  const qs = await Promise.all(syms.map(s => FMPX.quote(s)));
  const by = {}; syms.forEach((s, i) => { const q = qs[i]; if (q && isNum(q.p)) { by[s] = q.p; const a = $(`[data-mxv="${s}"]`), c = $(`[data-mxc="${s}"]`); if (a) a.textContent = q.p.toFixed(2); if (c && isNum(q.pc)) c.innerHTML = `<span class="${cls(q.p - q.pc)}">${mxPP((q.p / q.pc - 1) * 100, 1)}</span> live · ${mxNum(L[s].pct1y, 0)}th pct of 1Y`; } });
  if (by['^VIX'] && by['^VIX3M'] && $('#mxRatio')) { const r = by['^VIX'] / by['^VIX3M']; $('#mxRatio').textContent = r.toFixed(3) + ' live'; $('#mxRatio').className = r > 1 ? 'down' : r < 0.9 ? 'up' : ''; }
  if (by['^VIX'] && by['^VIX9D'] && $('#mxRatio9')) $('#mxRatio9').textContent = (by['^VIX9D'] / by['^VIX']).toFixed(3) + ' live';
}

/* ---------------- Positioning & forced flows ---------------- */
function mxPos(B) {
  const C = MX.cta || {}, LV = MX.lev || [], COT = MX.cot || [], F = MX.flows || {};
  const ctaRows = Object.entries(C).map(([s, m]) => tr([`<b>${esc(m.name)}</b>`, fmt.p(m.px), ...[20, 60, 120, 250].map(n => { const g = (m.sig || []).find(x => x.lb === n); return g ? `<span class="${g.sig > 0 ? 'up' : 'down'}">${g.sig > 0 ? 'Long' : 'Short'}</span> <span class="tiny muted">${fmt.p(g.ma, 0)}</span>` : '—'; }),
    `<b class="${cls(m.agg)}">${isNum(m.agg) ? (m.agg > 0 ? '+' : '') + m.agg.toFixed(2) : '—'}</b> <span class="tiny muted">${isNum(m.agg5) ? 'wk ago ' + (m.agg5 > 0 ? '+' : '') + m.agg5.toFixed(2) : ''}</span>`,
    m.sellBelow ? `${fmt.p(m.sellBelow.ma, 0)} <span class="tiny down">${mxPP(m.sellBelow.dist, 1)}</span>` : '—', m.buyAbove ? `${fmt.p(m.buyAbove.ma, 0)} <span class="tiny up">${mxPP(m.buyAbove.dist, 1)}</span>` : '—']));
  B.innerHTML = `<div class="card"><h2>Trend followers (CTAs) <span class="tiny muted">simplified model</span></h2>
      ${tbl(['*Index', 'Price', '20-day', '60-day', '120-day', '250-day', 'Signal (−1…+1)', 'Next sell trigger', 'Next buy trigger'], ctaRows)}
      <p class="tiny muted">Trend funds (~$300B+) vote long or short on each lookback; the moving average is the price that flips that vote. A break below the next sell trigger adds mechanical selling; reclaiming a buy trigger adds buying. Real CTA models are more complex — treat the levels as zones.</p></div>
    <div class="card"><div class="row between"><h2>Leveraged & inverse ETF rebalance <span class="tiny muted">into the close</span></h2><span class="tiny muted" id="mxLevAt"></span></div>
      <div id="mxLevSum"></div><div id="mxLevTbl"></div>
      <p class="tiny muted">Daily-reset leveraged funds must trade AUM × L × (L − 1) × today's move near the close — both 3× long and 3× short funds sell on down days and buy on up days, which pushes the last 15–30 minutes the same way the day went. Uses each fund's assets from ${feed('FMP', 'Yahoo Finance')} and the live move of its underlying (${FMPX.on() ? 'live' : 'last close — add your FMP key for live'}).</p></div>
    <div class="card"><h2>CFTC positioning <span class="tiny muted">Commitments of Traders, weekly</span></h2>
      ${tbl(['*Market', 'As of', 'Speculators net', 'Week change', 'Net % of open interest', '3-yr percentile', 'Commercials net', '*Trend'], COT.map(c => tr([`<b>${esc(c.lab)}</b>`, dshort(c.d), `<span class="${cls(c.net)}">${c.net.toLocaleString()}</span>`, `<span class="${cls(c.chg)}">${(c.chg > 0 ? '+' : '') + c.chg.toLocaleString()}</span>`, mxNum(c.netPctOi, 1) + '%',
        `<b class="${c.idx3y >= 90 ? 'down' : c.idx3y <= 10 ? 'up' : ''}">${mxNum(c.idx3y, 0)}</b>`, c.comm.toLocaleString(), { l: 1, h: sparkSVG(c.s.net.slice(-78), 110, 22) }])), 'COT data appears after the next robot run.')}
      <p class="tiny muted">Speculators = large non-commercial traders (hedge funds, CTAs) in the CFTC's legacy report; positions as of Tuesday, released Friday. A 3-year percentile above 90 = crowded long (fuel for a flush); below 10 = crowded short (fuel for a squeeze).</p></div>
    <div class="card"><h2>ETF creations & redemptions <span class="tiny muted">money in/out from share-count changes</span></h2>
      ${(() => { const IS = F.iss || {}, cell = (r, k) => r && isNum(r['f' + k]) ? `<span class="${cls(r['f' + k])}">${mxUsd(r['f' + k])}</span>${r['f' + k + 'From'] ? ` <span class="tiny muted">since ${dshort(r['f' + k + 'From'])}</span>` : ''}` : '<span class="tiny muted">—</span>';
        const rows = []; (F.rows || []).slice().sort((a, b) => (b.aum || 0) - (a.aum || 0)).forEach(r => {
          rows.push(tr([`<a href="${openHref(r.t)}">${esc(r.t)}</a>`, mxUsd(r.aum), { l: 1, h: `<span class="tiny">${feed('FMP', 'Yahoo Finance')} share count · data of ${dshort(r.asOf)}</span>` }, ...(r.frozen ? [{ l: 1, h: `<span class="tiny muted">${feed('FMP', 'Yahoo Finance')}'s share count hasn't changed since ${dshort(r.frozen)}; flow unknown</span>` }, '', ''] : [1, 5, 20].map(k => cell(r, k)))]));
          const x = IS[r.t];
          rows.push(tr(['', '', { l: 1, h: x ? `<span class="tiny"><b>Fund company</b> (${esc(x.src)}) · ${(x.sh / 1e6).toLocaleString('en-US', { maximumFractionDigits: 2 })}M shares as of ${dshort(x.asOf)}</span>` : '<span class="tiny muted">Fund company: not available for this fund yet</span>' }, ...(x ? [1, 5, 20].map(k => cell(x, k)) : ['', '', ''])]));
        });
        return tbl(['*ETF', 'Assets', '*Source and date', '1 day', '5 days', '20 days'], rows); })()}
      <p class="tiny muted">Flow = change in shares outstanding × price. <b>${feed('FMP', 'Yahoo Finance')} line:</b> ${feed('FMP', 'Yahoo Finance')}'s share count and NAV, which reach it a day or more after the fund company publishes them; each reading is dated by the close its NAV matches${feed(' (FMP stamps them with the time it fetched them)', '')}. <b>Fund company line:</b> the share count printed on the fund company's own product page with its own date, × that day's closing price; it builds up one reading per business day. "since" shows the reading each change is measured from, so a "1 day" figure can cover more than one day. Large outflows from SPY/QQQ while prices hold up = buyers elsewhere absorbing; heavy SGOV/BIL inflows = cash on the sidelines.</p></div>`;
  mxLev();
  if (marketOpen()) MXtimer = setInterval(mxLev, 30000);
}
async function mxLev() {
  const LV = MX.lev || []; if (!$('#mxLevTbl')) return;
  const us = [...new Set(LV.map(x => x.u))];
  const qs = await Promise.all(us.map(u => Q.get(u).catch(() => null)));
  const mv = {}; LV.forEach(x => { if (isNum(x.r)) mv[x.u] = x.r; });   // robot's last-session move, replaced by live quotes below
  us.forEach((u, i) => { const q = qs[i]; if (q && isNum(q.p) && isNum(q.pc) && q.pc) mv[u] = q.p / q.pc - 1; });
  const rows = LV.map(x => ({ ...x, r: mv[x.u], reb: isNum(mv[x.u]) ? x.aum * x.L * (x.L - 1) * mv[x.u] : null }));
  const G = {}; rows.forEach(r => { const g = G[r.g] || (G[r.g] = { g: r.g, u: r.u, r: r.r, reb: 0, aum: 0 }); g.reb += r.reb || 0; g.aum += r.aum; });
  const tot = rows.reduce((a, r) => a + (r.reb || 0), 0);
  if (!$('#mxLevTbl')) return;
  $('#mxLevSum').innerHTML = `<div class="kv"><div>Estimated total into the close<b class="${cls(tot)}">${tot >= 0 ? 'Buy ' : 'Sell '}${mxUsd(Math.abs(tot))}</b></div>${Object.values(G).sort((a, b) => Math.abs(b.reb) - Math.abs(a.reb)).slice(0, 4).map(g => `<div>${esc(g.g)} <span class="tiny muted">${esc(g.u)} ${mxPP(isNum(g.r) ? g.r * 100 : null)}</span><b class="${cls(g.reb)}">${mxUsd(g.reb)}</b></div>`).join('')}</div>`;
  $('#mxLevTbl').innerHTML = tbl(['*ETF', 'Leverage', '*Tracks', 'Assets', 'Underlying move', 'Est. rebalance'], rows.sort((a, b) => Math.abs(b.reb || 0) - Math.abs(a.reb || 0)).map(r => tr([`<a href="${openHref(r.t)}">${esc(r.t)}</a>`, (r.L > 0 ? '' : '−') + Math.abs(r.L) + '×', { l: 1, h: esc(r.g) + ` <span class="tiny muted">${esc(r.u)}</span>` }, mxUsd(r.aum), `<span class="${cls(r.r)}">${mxPP(isNum(r.r) ? r.r * 100 : null)}</span>`, `<b class="${cls(r.reb)}">${mxUsd(r.reb)}</b>`])));
  $('#mxLevAt').textContent = (marketOpen() ? 'live · ' : 'last session · ') + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/* ---------------- Put/call ---------------- */
function mxOpt(B) {
  const P = MX.putcall || {};
  if (!P.s) { B.innerHTML = `<div class="notice">Cboe put/call history is still loading (${P.n || 0} days so far). It back-fills about a year on the robot's first runs.</div>`; return; }
  const L = P.last || {};
  const t = (lab, v, sub) => `<div class="tile"><b class="small">${lab}</b><div class="p">${mxNum(v)}</div><div class="tiny muted">${sub || ''}</div></div>`;
  B.innerHTML = `<div class="tiles">${t('Equity put/call', L.equity, `${mxNum(P.eqPct, 0)}th pct of 1Y`)}${t('Equity, 10-day avg', P.eq10, `<b class="${P.eq10Pct >= 75 ? 'up' : P.eq10Pct <= 10 ? 'down' : ''}">${mxNum(P.eq10Pct, 0)}th pct</b> of 1Y`)}${t('Total put/call', L.total, '')}${t('Total, 5-day avg', P.tot5, `${mxNum(P.tot5Pct, 0)}th pct of 1Y`)}${t('Index put/call', L.index, '')}${t('SPX put/call', L.spx, '')}${t('VIX options put/call', L.vix, 'low = calls on VIX (hedging)')}</div>
    <div class="card chartcard" style="margin-top:12px"><div class="row between"><h2>Equity put/call (10-day) and total (5-day)</h2>${mxRange('mxPr')}</div><div class="chartbox" id="mxP1" style="height:260px"></div>
      <p class="tiny muted">As of ${dshort(P.asOf)} · Cboe daily market statistics. Equity put/call is the cleanest sentiment read (retail and active traders; index puts are mostly institutional hedges). A spike in puts — high percentile — means fear is crowded and is a contrarian buy signal; very low readings mean complacency. Index put/call falling while prices drop = hedges being closed out (often near lows).</p></div>`;
  const draw = () => { const s = mxSlice(P.s, ['eq10', 'tot5', 'equity', 'index'], +LS.get('dmwp:mxPr', '260')); new Chart($('#mxP1')).set({ x: s.d, series: [{ name: 'Equity 10d', y: s.eq10, type: 'line', color: RPAL[0] }, { name: 'Total 5d', y: s.tot5, type: 'line', color: RPAL[1] }, { name: 'Index', y: s.index, type: 'line', color: '#9AA3AF' }], endLabels: true, yfmt: v => v.toFixed(2) }); };
  wireSeg('mxPr', k => { LS.set('dmwp:mxPr', k); draw(); }); draw();
}

/* ---------------- Breadth & credit ---------------- */
function mxBreadth(B) {
  const R = MX.breadth || {};
  if (!R.s) { B.innerHTML = '<div class="notice">Breadth appears after the next robot run.</div>'; return; }
  const cr = R.credit || {};
  const can = !!(R.stocks && R.stocks.rows && R.stocks.rows.length);
  const t = (lab, v, sub, c = '', dr = '') => `<div class="tile"${dr && can ? ` data-dr="${dr}" style="cursor:pointer"` : ''}><div class="row between"><b class="small">${lab}</b>${dr && can ? '<span class="tiny muted">list ›</span>' : ''}</div><div class="p ${c}">${v}</div><div class="tiny muted">${sub || ''}</div></div>`;
  B.innerHTML = `<div class="tiles" id="mxBT">${t('Above 20-day avg', mxNum(R.pct20, 0) + '%', 'short-term', '', 'd20')}${t('Above 50-day avg', mxNum(R.pct50, 0) + '%', 'under 20% = washed out', R.pct50 < 20 ? 'up' : '', 'd50')}${t('Above 200-day avg', mxNum(R.pct200, 0) + '%', 'long-term health', '', 'd200')}
    ${t('New 52-wk highs / lows', `${R.nh} / ${R.nl}`, '', '', 'hl')}${t('Advancers / decliners', `${R.adv} / ${R.dec}`, dshort(R.asOf), '', 'ad')}${t('Up volume', mxNum(R.upvPct, 0) + '%', '≥90% or ≤10% = a 90% day', '', 'uv')}${t('McClellan oscillator', mxNum(R.mcc, 0), 'below −50 oversold, above +50 overbought', cls(R.mcc))}
    ${t('S&P 500 advancing, 10-day avg', mxNum(100 * (R.adv10 ?? R.zweig), 1) + '%', 'average share of S&P 500 stocks rising; not the Zweig Breadth Thrust, which uses NYSE issues')}</div>
    <div id="mxDrill"></div>
    <div class="card" style="margin-top:12px" id="zbCard"></div>
    <div class="grid g2" style="margin-top:12px"><div class="card"><h2>Signals</h2><div class="kv">
      <div>90% down days (recent)<b>${(R.dn90 || []).slice(-4).map(dshort).join(', ') || '—'}</b></div><div>90% up days (recent)<b>${(R.up90 || []).slice(-4).map(dshort).join(', ') || '—'}</b></div></div>
      <p class="tiny muted">A 90% down day (90%+ of volume in falling stocks) marks panic selling; a 90% up day soon after has historically marked durable lows. ${R.members} current S&P 500 members (today's list, so older history has a small survivor bias).</p></div>
      <div class="card"><h2>Confirmation checks <span class="tiny muted">last 20 days</span></h2><div class="kv">
        <div>Equal-weight (RSP) vs S&P (SPY)<b class="${cls(cr.ew)}">${mxPP(cr.ew)}</b></div><div>High yield (HYG)<b class="${cls(cr.hyg20)}">${mxPP(cr.hyg20)}</b></div>
        <div>Investment grade (LQD)<b class="${cls(cr.lqd20)}">${mxPP(cr.lqd20)}</b></div><div>S&P 500 (SPY)<b class="${cls(cr.spy20)}">${mxPP(cr.spy20)}</b></div>
        <div>High yield vs stocks (beta-adjusted)<b class="${cls(cr.div)}">${mxPP(cr.div)}</b></div></div>
        <p class="tiny muted">Credit usually cracks before stocks. If junk bonds hold up while stocks fall, the selloff is more likely positioning than fundamentals. Equal-weight beating cap-weight = broad participation.</p></div></div>
    <div class="card chartcard"><div class="row between"><h2>% of S&P 500 above moving averages</h2>${mxRange('mxBr')}</div><div class="chartbox" id="mxB1" style="height:240px"></div></div>
    <div class="grid g2"><div class="card chartcard"><h2>McClellan oscillator</h2><div class="chartbox" id="mxB2" style="height:200px"></div></div>
      <div class="card chartcard"><h2>Advance/decline line</h2><div class="chartbox" id="mxB3" style="height:200px"></div></div></div>
    ${R.ew ? `<div class="grid g2"><div class="card chartcard"><h2>Equal-weight ÷ cap-weight (RSP/SPY)</h2><div class="chartbox" id="mxB4" style="height:200px"></div></div><div class="card chartcard"><h2>High yield ÷ Treasuries (HYG/IEF)</h2><div class="chartbox" id="mxB5" style="height:200px"></div></div></div>` : ''}`;
  const draw = () => {
    const n = +LS.get('dmwp:mxBr', '260'), s = mxSlice(R.s, ['p20', 'p50', 'p200', 'mcc', 'ad'], n);
    new Chart($('#mxB1')).set({ x: s.d, series: [{ name: '20-day', y: s.p20, type: 'line', color: '#9AA3AF' }, { name: '50-day', y: s.p50, type: 'line', color: RPAL[0] }, { name: '200-day', y: s.p200, type: 'line', color: RPAL[1] }], endLabels: true, yfmt: v => v.toFixed(0) + '%' });
    new Chart($('#mxB2')).set({ x: s.d, series: [{ name: 'McClellan', y: s.mcc, type: 'area', color: RPAL[2] }], zero: true, endLabels: true, yfmt: v => v.toFixed(0) });
    new Chart($('#mxB3')).set({ x: s.d, series: [{ name: 'A/D line', y: s.ad, type: 'line', color: RPAL[0] }], endLabels: true, yfmt: v => v.toFixed(0) });
    if (R.ew && $('#mxB4')) { const e = mxSlice(R.ew, ['rsp_spy', 'hyg_ief'], n); new Chart($('#mxB4')).set({ x: e.d, series: [{ name: 'RSP/SPY', y: e.rsp_spy, type: 'line', color: RPAL[3] }], endLabels: true, yfmt: v => v.toFixed(3) }); new Chart($('#mxB5')).set({ x: e.d, series: [{ name: 'HYG/IEF', y: e.hyg_ief, type: 'line', color: RPAL[4] }], endLabels: true, yfmt: v => v.toFixed(3) }); }
  };
  zbCard($('#zbCard'));
  wireSeg('mxBr', k => { LS.set('dmwp:mxBr', k); draw(); }); draw();
  $$('#mxBT .tile[data-dr]').forEach(el => el.onclick = () => mxDrill(el.dataset.dr === LS.get('dmwp:mxdr', '') && $('#mxDrill').innerHTML ? '' : el.dataset.dr));
  const last = LS.get('dmwp:mxdr', ''); if (last && can) mxDrill(last, true);
}

/* Breadth drill-down: the S&P 500 stocks behind each breadth number */
const MX_DRILL = {
  d20: { title: '20-day average', opts: [['a', 'Above'], ['b', 'Below']], f: (r, o) => o === 'a' ? r.d20 > 0 : r.d20 <= 0, k: 'd20' },
  d50: { title: '50-day average', opts: [['a', 'Above'], ['b', 'Below']], f: (r, o) => o === 'a' ? r.d50 > 0 : r.d50 <= 0, k: 'd50' },
  d200: { title: '200-day average', opts: [['a', 'Above'], ['b', 'Below']], f: (r, o) => o === 'a' ? r.d200 > 0 : r.d200 <= 0, k: 'd200' },
  hl: { title: '52-week highs & lows', opts: [['h', 'New highs'], ['l', 'New lows'], ['n', 'Within 3% of high']], f: (r, o) => o === 'h' ? r.nh : o === 'l' ? r.nl : r.offHi > -3, k: 'offHi' },
  ad: { title: 'Advancers & decliners', opts: [['a', 'Advancing'], ['d', 'Declining'], ['u', 'Unchanged']], f: (r, o) => o === 'a' ? r.chg > 0 : o === 'd' ? r.chg < 0 : r.chg === 0, k: 'chg' },
  uv: { title: 'Up & down volume', opts: [['a', 'Up volume'], ['d', 'Down volume']], f: (r, o) => o === 'a' ? r.chg > 0 : r.chg < 0, k: 'dv' },
};
function mxDrill(key, keepScroll) {
  const box = $('#mxDrill'); if (!box) return;
  LS.set('dmwp:mxdr', key || '');
  $$('#mxBT .tile[data-dr]').forEach(el => el.style.borderColor = el.dataset.dr === key ? 'var(--accent)' : '');
  if (!key || !MX_DRILL[key]) { box.innerHTML = ''; return; }
  const R = MX.breadth, S = R.stocks, D = MX_DRILL[key];
  const all = S.rows.map(r => Object.fromEntries(S.cols.map((c, i) => [c, r[i]])));
  const st = LS.get('dmwp:mxdro', {}); const opt = D.opts.some(o => o[0] === st[key]) ? st[key] : D.opts[0][0];
  const sel = all.filter(r => D.f(r, opt));
  const byS = {}; all.forEach(r => { const g = byS[r.sec || 'Other'] || (byS[r.sec || 'Other'] = { n: 0, k: 0, dv: 0, dvAll: 0 }); g.n++; g.dvAll += r.dv || 0; if (D.f(r, opt)) { g.k++; g.dv += r.dv || 0; } });
  const totDv = all.reduce((a, r) => a + (r.dv || 0), 0), selDv = sel.reduce((a, r) => a + (r.dv || 0), 0);
  const label = D.opts.find(o => o[0] === opt)[1];
  const ma = { d20: '20-day', d50: '50-day', d200: '200-day' }[key];
  const sorted = sel.slice().sort((a, b) => key === 'uv' ? (b.dv || 0) - (a.dv || 0) : key === 'hl' && opt !== 'l' ? (b.offHi - a.offHi) || (b.chg - a.chg) : key === 'ad' && opt === 'd' ? a.chg - b.chg : ma ? (opt === 'a' ? b[key] - a[key] : a[key] - b[key]) : b.chg - a.chg);
  box.innerHTML = `<div class="card" style="margin-top:12px"><div class="row between" style="flex-wrap:wrap;gap:8px"><h2>${esc(D.title)} — ${sel.length} of ${all.length} stocks <span class="tiny muted">${dshort(R.asOf)}</span></h2><button class="btn sm" id="mxDrX">Close ✕</button></div>
    <div style="margin:6px 0 10px">${segHTML('mxDrO', D.opts, opt)}</div>
    ${key === 'uv' ? `<p class="small">${esc(label)}: <b>${mxUsd(selDv)}</b> of ${mxUsd(totDv)} traded (${mxNum(totDv ? selDv / totDv * 100 : null, 0)}%). The biggest names dominate this measure.</p>` : ''}
    <details ${LS.get('dmwp:mxdrsec', true) ? 'open' : ''} id="mxDrSecD"><summary class="small"><b>By sector</b></summary>${tbl(['*Sector', '% of sector', key === 'uv' ? (opt === 'a' ? 'Rising' : 'Falling') : label, 'Stocks', ...(key === 'uv' ? ['$ volume share'] : [])], Object.entries(byS).sort((a, b) => b[1].k / b[1].n - a[1].k / a[1].n).map(([g, v]) => tr([esc(g), `<b>${mxNum(v.k / v.n * 100, 0)}%</b>`, v.k, v.n, ...(key === 'uv' ? [mxNum(v.dvAll ? v.dv / v.dvAll * 100 : null, 0) + '%'] : [])])))}</details>
    ${tbl(['*Stock', 'Day', ...(ma ? [`vs ${ma} avg`] : ['vs 50-day avg']), 'From 52-wk high', '$ volume', 'Price', '*Sector'], sorted.map(r => tr([`<a href="${openHref(r.t)}"><b>${esc(r.t)}</b></a><div class="tiny muted" style="max-width:150px;white-space:normal">${esc(r.nm)}</div>`, `<span class="${cls(r.chg)}">${mxPP(r.chg)}</span>`,
      `<span class="${cls(ma ? r[key] : r.d50)}">${mxPP(ma ? r[key] : r.d50, 1)}</span>`, `${mxPP(r.offHi, 1)}${r.nh ? ' <span class="tiny up">new high</span>' : r.nl ? ' <span class="tiny down">new low</span>' : ''}`, mxUsd(r.dv), fmt.p(r.px), { l: 1, h: `<span class="small">${esc(r.sec)}</span>` }])), 'No stocks in this group today.')}
    <p class="tiny muted">S&P 500 members on the latest robot day. Tap a ticker for its chart; every column sorts, and CSV/TSV export the list.</p></div>`;
  $('#mxDrX').onclick = () => mxDrill('');
  $('#mxDrSecD').ontoggle = e => LS.set('dmwp:mxdrsec', e.target.open);
  wireSeg('mxDrO', k => { LS.set('dmwp:mxdro', { ...LS.get('dmwp:mxdro', {}), [key]: k }); mxDrill(key, true); });
  if (!keepScroll) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* ---------------- Calendar flows ---------------- */
function mxCal(B) {
  const C = MX.cal || {}, P = C.pension, T = C.tom, BO = C.blackout;
  const today = ymd(new Date());
  const days = d => { const n = Math.round((Date.parse(d) - Date.parse(today)) / 864e5); return n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`; };
  B.innerHTML = `<div class="grid g2"><div class="card"><h2>Expirations & month end</h2>
      ${tbl(['*Date', '*What', 'When'], [...(C.opex || []).map(o => [o.d, `${esc(o.kind)} options expiration`]), ...(C.vixExp || []).map(d => [d, 'VIX options & futures settle']), ...(C.monthEnd ? [[C.monthEnd.d, C.monthEnd.quarter ? '<b>Quarter end</b> (biggest rebalance)' : 'Month end']] : [])].sort((a, b) => a[0] < b[0] ? -1 : 1).slice(0, 10).map(([d, w]) => tr([dshort(d), { l: 1, h: w }, days(d)])))}
      <p class="tiny muted">Monthly expirations clear out dealer hedges: a market "pinned" by big option positions often moves freely the week after. VIX settlement removes a chunk of volatility hedges. Quarterly expirations are the largest.</p></div>
    <div class="card"><h2>Pension & balanced-fund rebalance</h2>${P ? `<div class="kv"><div>Stocks (SPY) ${esc(P.per)} to date<b class="${cls(P.stocks)}">${mxPP(P.stocks)}</b></div><div>Bonds (AGG)<b class="${cls(P.bonds)}">${mxPP(P.bonds)}</b></div><div>60/40 drift<b>${(P.drift > 0 ? '+' : '') + P.drift.toFixed(2)} pts equity</b></div><div>Likely flow into ${dshort(P.date)}<b class="${P.drift > 0 ? 'down' : 'up'}">${Math.abs(P.drift) < 0.75 ? 'Small' : P.drift > 0 ? 'Sell stocks / buy bonds' : 'Buy stocks / sell bonds'}</b></div></div>` : '<p class="muted small">—</p>'}
      <p class="tiny muted">Pensions, target-date and balanced funds rebalance back to target at month and quarter end. When stocks beat bonds by a lot, they sell stocks into the last days of the period (and vice versa). Drift under ~0.75 pts rarely matters.</p></div></div>
    <div class="card chartcard"><h2>Buyback blackout <span class="tiny muted">share of S&P 500 market value unable to buy back stock</span></h2>
      <div class="kv"><div>Today<b class="${C.blackoutNow >= 55 ? 'down' : C.blackoutNow <= 20 ? 'up' : ''}">${mxNum(C.blackoutNow, 0)}%</b></div>${BO ? `<div>Peak next 60 days<b>${mxNum(Math.max(...BO.pct.filter((_, i) => BO.d[i] >= today)), 0)}%</b></div><div>Companies with dates<b>${BO.n}</b></div>` : ''}</div>
      <div class="chartbox" id="mxC1" style="height:220px;margin-top:8px"></div>
      <p class="tiny muted">Companies are the largest net buyers of U.S. stock (~$1T a year) but usually stop buying from ~5 weeks before earnings until ~2 days after. Estimated from ${feed("FMP's", "Finnhub's")} earnings calendar (unscheduled reports assumed 91 days after the last). A high blackout share removes the market's steadiest buyer.</p></div>
    ${T ? `<div class="card"><h2>Turn-of-month effect <span class="tiny muted">S&P 500, 10+ years</span></h2>${tbl(['*Days', 'Avg daily return', '% up', 'Days counted'], [tr(['Last day + first 3 days of the month', `<b>${mxPP(T.tom, 3)}</b>`, mxNum(T.tomPos, 1) + '%', T.nTom.toLocaleString()]), tr(['All other days', mxPP(T.other, 3), mxNum(T.otherPos, 1) + '%', T.nOther.toLocaleString()])])}<p class="tiny muted">Paychecks, 401(k) contributions and fund inflows land at the turn of the month. Over this period those days averaged ${mxPP(T.tom, 3)} vs ${mxPP(T.other, 3)} on other days — ${T.tom > T.other * 1.15 ? 'a modest edge worth favoring for scheduled cash deployment' : 'little difference lately, so don\'t lean on it'}.</p></div>` : ''}`;
  if (BO) { new Chart($('#mxC1')).set({ x: BO.d, series: [{ name: 'In blackout', y: BO.pct, type: 'area', color: RPAL[3] }], yfmt: v => v.toFixed(0) + '%', endLabels: true }); }
}

/* ---------------- Overnight & gaps ---------------- */
function mxGap(B) {
  const G = MX.gaps || {}, O = MX.overnight || {};
  const onCard = (t, lab) => { const o = O[t]; if (!o) return ''; return `<div class="card"><h2>${lab} overnight <span class="tiny muted">${etClock(1080, false)} – ${etClock(570)}</span></h2><div class="kv"><div>Right now vs prior settle<b id="mxOn${t[0]}">—</b></div><div>Typical overnight move<b>±${mxNum(o.avgAbs)}%</b></div><div>Typical overnight range<b>${mxNum(o.avgRng)}%</b></div><div>Avg overnight volume<b>${o.avgV.toLocaleString()}</b></div></div>
      ${tbl(['Session', 'Move', 'Range', 'Volume'], o.rows.slice().reverse().slice(0, 10).map(r => tr([dshort(r.d), `<span class="${cls(r.ret)}">${mxPP(r.ret)}</span>`, mxNum(r.rng) + '%', `${r.v.toLocaleString()}${r.v > o.avgV * 1.5 ? ' <span class="tiny down">heavy</span>' : ''}`])))}</div>`; };
  B.innerHTML = `<div class="grid g2">${onCard('ES=F', 'S&P 500 futures')}${onCard('NQ=F', 'Nasdaq-100 futures')}</div>
    <p class="tiny muted">Unusual overnight volume or range before news (the kind of tell that shows up in futures before an announcement) stands out against the typical session. Overnight sessions are thin, so large moves there often reverse or extend sharply at the open.</p>
    <div class="card"><h2>SPY opening gaps <span class="tiny muted">since ${dshort(G.from)}</span></h2><div id="mxGapNow" class="small" style="margin-bottom:6px"></div>
      ${tbl(['*Gap at the open', 'Days', 'Gap filled same day', 'Open → close', 'Closed above open', 'Prior close → close'], (G.rows || []).map(r => `<tr data-lo="${r.lo}" data-hi="${r.hi}"><td class="txt l"><b>${esc(r.b)}</b></td><td>${r.n.toLocaleString()}</td><td>${r.n ? mxNum(r.fill, 0) + '%' : '—'}</td><td class="${cls(r.oc)}">${r.n ? mxPP(r.oc, 2) : '—'}</td><td>${r.n ? mxNum(r.ocPos, 0) + '%' : '—'}</td><td class="${cls(r.day)}">${r.n ? mxPP(r.day, 2) : '—'}</td></tr>`))}
      <p class="tiny muted">"Filled" = SPY traded back to the prior close the same day. Small gaps usually fill; big gap-downs fill less often but their open-to-close tends to be positive — a reason not to sell into a big down open.</p></div>`;
  mxLiveGap();
  MXtimer = setInterval(mxLiveGap, 60000);
}
const mxFresh = q => isNum(q.ts) && Date.now() / 1000 - q.ts < 45 * 60;   // only a quote from the current session counts
async function mxLiveGap() {
  const G = MX.gaps || {}, O = MX.overnight || {};
  for (const t of ['ES=F', 'NQ=F']) {
    const el = $('#mxOn' + t[0]); if (!el || !O[t]) continue;
    const q = await Q.get(t).catch(() => null);
    if (!q || !isNum(q.p) || !isNum(q.pc) || !mxFresh(q)) { el.innerHTML = futOpen(t) ? '<span class="muted small">no current futures quote</span>' : `<span class="muted small">futures closed — live after ${etClock(1080)} Sun–Thu</span>`; continue; }
    const r = (q.p / q.pc - 1) * 100, a = O[t].absMoves || [], pct = a.length ? Math.round(100 * a.filter(x => x <= Math.abs(r)).length / a.length) : null;
    el.innerHTML = `<span class="${cls(r)}">${mxPP(r)}</span> <span class="tiny muted">${isNum(pct) ? `bigger than ${pct}% of recent nights` : ''}</span>`;
  }
  const nyM = (() => { const n = nyNow(); return n.getHours() * 60 + n.getMinutes(); })();
  const box = $('#mxGapNow'); if (!box) return;
  const es = await Q.get('ES=F').catch(() => null);
  if (es && isNum(es.p) && isNum(es.pc) && mxFresh(es) && !marketOpen()) {
    const g = (es.p / es.pc - 1) * 100;
    $$('#mxBody tr[data-lo]').forEach(tr => { const on = g >= +tr.dataset.lo && g < +tr.dataset.hi; tr.style.background = on ? 'rgba(212,160,23,.18)' : ''; });
    box.innerHTML = `Futures point to a <b class="${cls(g)}">${mxPP(g)}</b> gap at the next open (approximate: futures vs prior settle) — highlighted below.`;
  } else box.textContent = nyM >= 570 && nyM < 960 && marketOpen() ? 'Market is open: the gap row highlights before the next open.' : `The implied gap appears while futures trade overnight (${etClock(1080, false)} – ${etClock(570)}, with your FMP key).`;
}

function mxGexCard() {
  const g = LS.get('dmwp:gexsum', null);
  if (!MV.on() && !TY.on()) return `<div class="card"><h2>Dealer gamma <span class="tiny muted">needs an options key</span></h2><p class="small">Add a Tradytics (free plan works) or Massive key in <a href="#/settings">Settings</a> to see whether dealers are long gamma (moves dampened) or short gamma (moves amplified), the flip level, call/put walls and unusual options flow on the <a href="#/mechanics/gex">Dealer gamma</a> tab.</p></div>`;
  if (!g) return `<div class="card"><h2>Dealer gamma</h2><p class="small"><a href="#/mechanics/gex">Open the Dealer gamma tab →</a> to load the option chain.</p></div>`;
  const pos = g.net >= 0;
  return `<div class="card"><h2>Dealer gamma <span class="tiny muted">${esc(g.sym)}${g.src ? ' · ' + esc(g.src) : ''} · loaded ${esc(new Date(g.at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }))}</span></h2><div class="kv"><div>Regime<b class="${pos ? 'up' : 'down'}">${pos ? 'Net long gamma (dampened)' : 'Net short gamma (amplified)'}</b></div><div>Flip level<b>${g.flip ? fmt.p(g.flip) : '—'}</b></div>${[['Call', 'cw', 'call'], ['Put', 'pw', 'put']].map(([n, k, t]) => `<div>${n} wall<b>${g[k] ? fmt.p(g[k], 0) : '—'}</b>${g[k] && GEX_WALL_TXT[t][g[k + 'S']] ? `<span class="tiny ${g[k + 'S'] === 'long' ? 'up' : g[k + 'S'] === 'short' ? 'down' : 'muted'}">${GEX_WALL_TXT[t][g[k + 'S']]}</span>` : ''}</div>`).join('')}</div><p class="small"><a href="#/mechanics/gex">Refresh on the Dealer gamma tab →</a></p></div>`;
}
