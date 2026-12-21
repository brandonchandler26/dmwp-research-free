/* ===== Alerts · Index returns · Fund overlap · Country exposure · Change log · Fund deep-dive · Data sources ===== */

/* ---------- shared loaders ---------- */
const XC = {};
async function cachedJSON(path) { if (path in XC) return XC[path]; try { XC[path] = await getJSON(path); } catch (e) { XC[path] = null; } return XC[path]; }
const fundProfile = t => cachedJSON(`data/funds/${safeT(t)}.json`);
const keysStatus = () => cachedJSON('data/status/keys.json');
const isFund = t => ['ETF', 'MUTUALFUND'].includes(typeOf(t));

/* ======================= INDEX RETURNS (Markets) ======================= */
const INDEXES = [['^GSPC', 'S&P 500', 'Price'], ['^SP500TR', 'S&P 500 Total Return', 'Total return'], ['^DJI', 'Dow Jones Industrial Average', 'Price'], ['^IXIC', 'Nasdaq Composite', 'Price'], ['^NDX', 'Nasdaq-100', 'Price'], ['^RUT', 'Russell 2000', 'Price'], ['^SP400', 'S&P MidCap 400', 'Price'], ['^SP600', 'S&P SmallCap 600', 'Price'], ['^VIX', 'CBOE Volatility Index', 'Level']];
const INDEX_PROXIES = [['RSP', 'S&P 500 Equal Weight'], ['ACWI', 'MSCI ACWI (global stocks)'], ['EFA', 'MSCI EAFE (intl developed)'], ['EEM', 'MSCI Emerging Markets'], ['AGG', 'Bloomberg US Aggregate Bond'], ['TLT', 'ICE US Treasury 20+ Year'], ['HYG', 'iBoxx USD High Yield'], ['LQD', 'iBoxx USD Investment Grade'], ['TIP', 'U.S. TIPS'], ['GLD', 'Gold']];
async function indexReturns(el) {
  const K = [['d1', 'Day'], ['wtd', 'WTD'], ['mtd', 'MTD'], ['qtd', 'QTD'], ['ytd', 'YTD'], ['y1', '1Y'], ['y3', '3Y ann.'], ['y5', '5Y ann.'], ['y10', '10Y ann.']];
  const row = async (t, label, basis, proxy) => {
    const o = await wlCalc(t, null).catch(() => null);
    if (!o) return `<tr><td class="txt l"><b>${esc(label)}</b> <span class="tiny muted">${esc(t.replace('^', ''))}</span></td><td colspan="${K.length + 3}" class="txt l muted small">Loads after the next daily data run</td></tr>`;
    const q = await Q.get(t).catch(() => null), L = wlLive(o, q), tr = basis !== 'Price', y0 = L.asOf.slice(0, 4) + '-01-01', m0 = +L.asOf.slice(5, 7);
    // total-return rows: the day's move includes a dividend going ex that day (audit Dec 20, 2026: AGG showed −0.28% on its
    // Dec 18 ex-date, the price change, while its total return was +0.09%)
    let d1 = q && isNum(q.pct) ? q.pct : o.s.c[o.n - 1] / o.s.c[o.n - 2] - 1;
    if (tr && proxy) {
      const qd = q && q.ts ? new Date(q.ts * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) : null, last = o.s.d[o.n - 1];
      if (!qd || qd <= last) d1 = o.s.ac[o.n - 1] / o.s.ac[o.n - 2] - 1;
      else if (q && isNum(q.p) && isNum(q.pc) && q.pc) { const a = await cachedJSON(`data/actions/${safeT(t)}.json`).catch(() => null); const ex = ((a && a.divs) || []).filter(x => x[0] === qd).reduce((s2, x) => s2 + (+x[1] || 0), 0); d1 = (q.p + ex) / q.pc - 1; }
    }
    const V = { d1, wtd: L.ret(wd.monday(L.asOf), tr), mtd: L.ret(L.asOf.slice(0, 8) + '01', tr), qtd: L.ret(`${L.asOf.slice(0, 4)}-${String(m0 - (m0 - 1) % 3).padStart(2, '0')}-01`, tr), ytd: L.ret(y0, tr), y1: L.retBack(0, 1, tr), y3: L.ann(3, tr), y5: L.ann(5, tr), y10: L.ann(10, tr) };
    const chg = q && isNum(q.chg) ? q.chg : o.s.c[o.n - 1] - o.s.c[o.n - 2];
    return `<tr class="click" data-t="${esc(t)}"><td class="txt l"><b>${esc(label)}</b> <span class="tiny muted">${esc(t.replace('^', ''))}</span></td><td class="num"><b>${L.price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b></td><td class="${cls(chg)}">${chg > 0 ? '+' : ''}${chg.toFixed(2)}</td>${K.map(([k]) => `<td><span class="heat" style="${t === '^VIX' ? '' : heat(V[k], k === 'd1' ? .02 : k === 'wtd' ? .03 : /y/.test(k) && k !== 'ytd' ? .15 : .08)}">${fmt.pct(V[k], 2)}</span></td>`).join('')}<td class="txt l tiny muted">${esc(proxy ? 'ETF total return' : basis)}</td></tr>`;
  };
  const hdr = `<tr><th class="l">Index</th><th>Level</th><th>Chg</th>${K.map(k => `<th>${k[1]}</th>`).join('')}<th class="l">Basis</th></tr>`;
  let body = ''; for (const [t, n, b] of INDEXES) body += await row(t, n, b);
  let prox = ''; for (const [t, n] of INDEX_PROXIES) prox += await row(t, n, 'Total return', true);
  el.innerHTML = `<div class="tbl-wrap"><table class="t">${hdr}${body}<tr><td colspan="${K.length + 4}" class="txt l tiny muted" style="padding-top:10px"><b>Where the official index isn't free, its biggest ETF stands in</b> (shown as the ETF's total return, which includes its small expense ratio):</td></tr>${prox}</table></div>
    <div class="tiny muted">Index levels are price return unless marked: the S&P 500 Total Return index reinvests dividends, so compare it with the S&P 500 line to see the dividend effect. Licensed MSCI / Bloomberg index levels need a paid index feed (for example Massive's Indices plan).</div>`;
  $$('tr[data-t]', el).forEach(tr => tr.onclick = () => openT(tr.dataset.t));
  QW.watch([...INDEXES.map(x => x[0]), ...INDEX_PROXIES.map(x => x[0])]);
}

/* ======================= ALERTS ======================= */
const ALERT_TYPES = {
  price: { l: 'Price crosses a level', needsV: 'Price', ops: [['above', 'Rises above'], ['below', 'Falls below']] },
  move: { l: 'Big daily move', needsV: '% move (either way)', ops: [] },
  ma: { l: 'Crosses moving average', needsV: null, ops: [['cross', 'Crosses either way'], ['above', 'Closes above'], ['below', 'Closes below']], ma: true },
  rsi: { l: 'RSI (14) zone', needsV: 'RSI level', ops: [['above', 'Goes above (overbought)'], ['below', 'Goes below (oversold)']] },
  offhigh: { l: 'Drop from 52-week high', needsV: '% below high', ops: [] },
  holdings: { l: 'Fund holdings change', needsV: 'Min weight change (pct pts)', ops: [], fund: true },
};
const alertText = r => { const A = ALERT_TYPES[r.type] || {}; const op = (A.ops || []).find(o => o[0] === r.op);
  return r.type === 'price' ? `${op ? op[1] : ''} ${fmt.p(+r.v)}` : r.type === 'move' ? `Moves ±${r.v}% or more in a day` : r.type === 'ma' ? `${op ? op[1] : 'Crosses'} ${r.ma || 200}-day average` : r.type === 'rsi' ? `RSI ${r.op === 'below' ? 'below' : 'above'} ${r.v}` : r.type === 'offhigh' ? `${r.v}% or more below 52-week high` : `NEW / EXIT positions, or weight changes ≥ ${r.v || 0.25} pts`; };
function addAlert(rule) { WS.alerts = WS.alerts || []; WS.alerts.push({ id: 'a' + uid(), on: true, ...rule }); saveWS(); toast(GH.ok() ? 'Alert saved — the data robot checks it on every run' : 'Alert saved. Connect GitHub in Settings so the robot can check it.'); }
async function alertQuick(t) {
  const opts = [['Price rises above…', 'price', 'above'], ['Price falls below…', 'price', 'below'], ['Closes above/below its 200-day', 'ma', 'cross', 200], ['Closes above/below its 50-day', 'ma', 'cross', 50], ['Moves ±3% or more in a day', 'move', null, null, 3], ['RSI goes above 70', 'rsi', 'above', null, 70], ['RSI goes below 30', 'rsi', 'below', null, 30], ['Falls 10% below its 52-week high', 'offhigh', null, null, 10], ...(isFund(t) ? [['Fund buys or sells (holdings change)', 'holdings', null, null, 0.25]] : [])];
  const k = await choose(`Alert me when ${t}…`, opts.map(o => o[0])); if (k === null) return;
  const [, type, op, ma, v0] = opts[+k]; let v = v0;
  if (type === 'price') { const q = await Q.get(t).catch(() => null); const a = await ask(`${op === 'above' ? 'Rises above' : 'Falls below'} what price?`, q && isNum(q.p) ? (op === 'above' ? q.p * 1.05 : q.p * .95).toFixed(2) : ''); if (!a) return; v = +String(a).replace(/[$,]/g, ''); if (!isNum(v)) return toast('Enter a number'); }
  addAlert({ type, t, op: op || undefined, ma: ma || undefined, v });
}
async function vAlerts() {
  WS.alerts = WS.alerts || [];
  const keys = await keysStatus(), log = await cachedJSON('data/alerts/log.json');
  const typeSel = LS.get('dmwp:alType', 'price');
  const A = ALERT_TYPES[typeSel];
  main().innerHTML = `<div class="row between"><h1>Alerts</h1><span class="small muted">${WS.alerts.filter(a => a.on).length} active</span></div>
  ${GH.ok() ? '' : '<div class="notice warn">Alerts run on your GitHub data robot. Connect GitHub in Settings so your rules sync there.</div>'}
  <div class="card"><h2>New alert</h2><div class="row" style="gap:10px;align-items:flex-end;flex-wrap:wrap">
    <label class="small muted">Type<br><select class="in" id="alType">${Object.entries(ALERT_TYPES).map(([k, x]) => `<option value="${k}" ${k === typeSel ? 'selected' : ''}>${x.l}</option>`).join('')}</select></label>
    <label class="small muted">${A.fund ? 'Fund ticker (or MODELS = every fund in your models)' : 'Ticker'}<br><input class="in" id="alT" style="width:${A.fund ? 230 : 110}px;text-transform:uppercase" placeholder="${A.fund ? 'MODELS' : 'SPY'}"></label>
    ${A.ops.length ? `<label class="small muted">Condition<br><select class="in" id="alOp">${A.ops.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>` : ''}
    ${A.ma ? `<label class="small muted">Average<br><select class="in" id="alMa"><option>200</option><option>50</option></select></label>` : ''}
    ${A.needsV ? `<label class="small muted">${A.needsV}<br><input class="in num" id="alV" type="number" step="any" style="width:110px" value="${typeSel === 'move' ? 3 : typeSel === 'rsi' ? 70 : typeSel === 'offhigh' ? 10 : typeSel === 'holdings' ? 0.25 : ''}"></label>` : ''}
    <label class="small muted" style="flex:1;min-width:160px">Note (optional)<br><input class="in" id="alNote" style="width:100%" placeholder="e.g. rebalance trigger"></label>
    <button class="btn pri" id="alAdd">Add alert</button></div>
    <div class="row small" style="margin-top:10px;gap:8px"><span class="muted">Quick sets:</span><button class="btn sm" id="alQ1">200-day crosses for a watchlist…</button><button class="btn sm" id="alQ2">Holdings changes in all model funds</button><button class="btn sm" id="alQ3">±3% days for a watchlist…</button></div></div>
  <div class="card"><h2>Your alerts</h2>${WS.alerts.length ? `<div class="tbl-wrap"><table class="t"><tr><th class="l">On</th><th class="l">Ticker</th><th class="l">Alert when</th><th class="l">Note</th><th></th></tr>${WS.alerts.map((r, i) => `<tr><td class="l"><input type="checkbox" data-on="${i}" ${r.on !== false ? 'checked' : ''}></td><td class="l">${r.t === 'MODELS' ? '<b>All model funds</b>' : tkLink(r.t)}</td><td class="txt l">${esc(alertText(r))}</td><td class="txt l small muted">${esc(r.note || '')}</td><td><button class="btn sm ghost" data-del="${i}">✕</button></td></tr>`).join('')}</table></div>` : '<p class="muted small">No alerts yet. Add one above, or tap 🔔 on any chart or fund page.</p>'}
    <p class="tiny muted">Checked every 15 minutes during market hours (price and big-move alerts) and after each daily run (moving averages, RSI, 52-week high, holdings changes). Each alert fires once when the condition starts, not on every run.</p></div>
  <div class="card"><h2>Where alerts go</h2><div class="tbl-wrap"><table class="t"><tr><th class="l">Channel</th><th class="l">Status</th><th class="l">Setup</th></tr>
    <tr><td class="txt l"><b>Email via GitHub</b></td><td class="txt l up">✓ Always on</td><td class="txt l small">Each alert opens (and closes) an issue in your repo, so GitHub emails you. Check github.com → Settings → Notifications → "Issues" is on for email, and that you're watching the repo.</td></tr>
    <tr><td class="txt l"><b>Phone push (ntfy)</b></td><td class="txt l ${keys && keys.ntfy ? 'up' : 'muted'}">${keys && keys.ntfy ? '✓ Set up' : 'Not set'}</td><td class="txt l small">Free. Install the <b>ntfy</b> app, subscribe to a hard-to-guess topic name (e.g. my-alerts-8k2q), then add that name as repo secret <code>NTFY_TOPIC</code>.</td></tr>
    <tr><td class="txt l"><b>Direct email (SMTP)</b></td><td class="txt l ${keys && keys.smtp ? 'up' : 'muted'}">${keys && keys.smtp ? '✓ Set up' : 'Not set'}</td><td class="txt l small">Optional. Secrets <code>SMTP_HOST</code>, <code>SMTP_PORT</code> (587), <code>SMTP_USER</code>, <code>SMTP_PASS</code> (an app password), <code>ALERT_EMAIL</code>.</td></tr></table></div></div>
  <div class="card"><h2>Recent alerts</h2>${log && log.items && log.items.length ? `<div class="tbl-wrap" style="max-height:420px"><table class="t"><tr><th class="l">When</th><th class="l">Alert</th><th class="l">Sent via</th></tr>${log.items.slice(0, 100).map(x => `<tr><td class="txt l small muted">${esc(new Date(x.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</td><td class="txt l small" style="white-space:normal">${esc(x.msg)}</td><td class="txt l tiny muted">${esc((x.via || []).join(', '))}</td></tr>`).join('')}</table></div>` : '<p class="muted small">Nothing has triggered yet.</p>'}</div>`;
  $('#alType').onchange = e => { LS.set('dmwp:alType', e.target.value); vAlerts(); };
  $('#alAdd').onclick = () => {
    const t = ($('#alT').value || (A.fund ? 'MODELS' : '')).trim().toUpperCase(); if (!t) return toast('Enter a ticker');
    const v = $('#alV') ? +$('#alV').value : undefined; if (A.needsV && !isNum(v)) return toast('Enter a value');
    addAlert({ type: typeSel, t, op: $('#alOp') ? $('#alOp').value : undefined, ma: $('#alMa') ? +$('#alMa').value : undefined, v, note: $('#alNote').value.trim() || undefined }); vAlerts();
  };
  const pickList = async () => { const k = await choose('Which watchlist?', WS.watchlists.map(w => `${w.name} (${w.tickers.length})`)); return k === null ? null : WS.watchlists[+k]; };
  $('#alQ1').onclick = async () => { const w = await pickList(); if (!w) return; w.tickers.forEach(t => { if (!WS.alerts.some(a => a.type === 'ma' && a.t === t && a.ma === 200)) WS.alerts.push({ id: 'a' + uid(), on: true, type: 'ma', t, op: 'cross', ma: 200, note: w.name }); }); saveWS(); toast(`Added 200-day alerts for ${w.tickers.length} tickers`); vAlerts(); };
  $('#alQ3').onclick = async () => { const w = await pickList(); if (!w) return; w.tickers.forEach(t => { if (!WS.alerts.some(a => a.type === 'move' && a.t === t)) WS.alerts.push({ id: 'a' + uid(), on: true, type: 'move', t, v: 3, note: w.name }); }); saveWS(); toast('Added ±3% alerts'); vAlerts(); };
  $('#alQ2').onclick = () => { if (!WS.alerts.some(a => a.type === 'holdings' && a.t === 'MODELS')) addAlert({ type: 'holdings', t: 'MODELS', v: 0.25 }); vAlerts(); };
  $$('[data-on]').forEach(cb => cb.onchange = () => { WS.alerts[+cb.dataset.on].on = cb.checked; saveWS(); });
  $$('[data-del]').forEach(b => b.onclick = () => { WS.alerts.splice(+b.dataset.del, 1); saveWS(); vAlerts(); });
}

/* ======================= DATA SOURCES (Settings) ======================= */
async function dataSourcesCard() {
  const k = await keysStatus() || {};
  const row = (name, on, what, how) => `<tr><td class="txt l"><b>${name}</b></td><td class="txt l ${on ? 'up' : 'muted'}">${on ? '✓ Connected' : 'Not set'}</td><td class="txt l small" style="white-space:normal">${what}</td><td class="txt l small" style="white-space:normal">${how}</td></tr>`;
  return `<div class="card"><h2>Data sources &amp; keys</h2><p class="tiny muted">Keys live in GitHub → your repo → Settings → Secrets and variables → Actions. The robot reports which are set (never the values)${k.at ? ' · checked ' + esc(new Date(k.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })) : ' after its next daily run'}.</p>
  <div class="tbl-wrap"><table class="t"><tr><th class="l">Source</th><th class="l">Status</th><th class="l">What it adds</th><th class="l">How to connect</th></tr>
  ${row('Tiingo', k.tiingo, `${feed('Backup end-of-day prices (used only when FMP fails a ticker)', 'End-of-day prices for stocks, ETFs and mutual funds, mutual funds first; Yahoo covers the rest')}${k.tiingo ? ` · up to ${k.tiingoMax || 40} tickers per run` : ''}. On the Power plan, set it to cover everything.`, 'Secret <code>TIINGO_API_KEY</code>. After upgrading to Power: add a repo <b>variable</b> <code>TIINGO_MAX_PER_RUN</code> = <code>2000</code>.')}
  ${row('Finnhub', k.finnhub, feed('Backup real-time quotes and search when no FMP key is in this browser.', 'Real-time stock and ETF quotes, ticker search and the earnings calendar.'), 'Secret <code>FINNHUB_API_KEY</code> (and the same key in this page\'s Finnhub box for live in-browser quotes).')}
  ${row(feed('Financial Modeling Prep (FMP) — primary', 'Financial Modeling Prep (FMP) — optional, paid'), k.fmp, feed('The main feed:', 'With your own key it becomes the main feed:') + ' daily prices for stocks, ETFs, mutual funds, indexes and futures (checked against what\'s on file before use); real-time and pre/after-market quotes; 5-minute bars; dividends with record/pay dates; splits; fund facts, sectors, countries and full holdings; Treasury yields; company research (statements, ratios, scores, DCF, estimates, ratings, price targets, earnings and transcripts, 13F owners, ETFs holding a stock, insiders, Congress, news, filings); market pulse, economy, calendars, screener and index members.', 'Secret <code>FMP_API_KEY</code> for the robot, plus the same key in this page\'s FMP box for live research and quotes in this browser.')}
  ${row('ntfy phone push', k.ntfy, 'Alerts as push notifications on your phone.', 'Secret <code>NTFY_TOPIC</code> — see Alerts.')}
  ${row('SMTP email', k.smtp, 'Alerts emailed directly.', 'Secrets <code>SMTP_HOST</code>, <code>SMTP_PORT</code>, <code>SMTP_USER</code>, <code>SMTP_PASS</code>, <code>ALERT_EMAIL</code>.')}
  ${row('Yahoo Finance', true, feed('Backup only: prices / bars if FMP fails a ticker, yen futures (FMP doesn\'t carry them), and Morningstar-style fund details FMP doesn\'t publish (category, asset-class mix, bond credit quality and duration).', 'World indexes, futures, currencies and crypto; prices Tiingo doesn\'t cover; dividends and splits; 5-minute bars; fund details (expense ratio, category, top holdings, bond credit quality and duration).'), 'Built in — no key.')}</table></div></div>`;
}

/* ======================= FUND OVERLAP (Models → Analysis) ======================= */
async function overlapTab(m, out, subHtml) {
  const tot = m.holdings.reduce((a, h) => a + (+h.w || 0), 0) || 1;
  const funds = [];
  for (const h of m.holdings) { if (!(+h.w > 0) || h.t === 'CASH' || h.t.startsWith('@')) continue; const fh = await holdingsOf(h.t); if (fh && fh.holdings && fh.holdings.length) funds.push({ t: h.t, w: h.w / tot, fh, map: Object.fromEntries(fh.holdings.filter(x => x.tk || x.k).map(x => [(x.tk || x.k).toUpperCase(), x.w])) }); }
  const no = m.holdings.filter(h => h.t !== 'CASH' && !h.t.startsWith('@') && !funds.some(f => f.t === h.t) && isFund(h.t)).map(h => h.t);
  if (funds.length < 2) { out.innerHTML = subHtml + '<p class="muted">Needs at least two funds with holdings data.</p>'; return; }
  const ov = (a, b) => Object.entries(a.map).reduce((s, [k, w]) => s + (b.map[k] ? Math.min(w, b.map[k]) : 0), 0);
  const M = funds.map(a => funds.map(b => a === b ? null : ov(a, b)));
  const pairs = []; funds.forEach((a, i) => funds.forEach((b, j) => { if (j > i) pairs.push({ a: a.t, b: b.t, v: M[i][j] }); }));
  pairs.sort((x, y) => y.v - x.v);
  // stocks held by several funds, with model look-through weight
  const S = {};
  funds.forEach(f => Object.entries(f.map).forEach(([k, w]) => { if (/^(CASH|USD|XTSLA|MSFUT|-)/.test(k)) return; const s = S[k] = S[k] || { k, n: 0, lw: 0, via: [] }; s.n++; s.lw += f.w * w; s.via.push(`${f.t} ${w.toFixed(1)}`); }));
  const shared = Object.values(S).filter(s => s.n >= 2).sort((a, b) => b.lw - a.lw).slice(0, 30);
  const covered = funds.filter(f => f.fh.complete).length;
  out.innerHTML = `${subHtml}<div class="kgrid"><div>${panel('Overlap matrix', `<div class="tbl-wrap"><table class="t" id="ovM"><tr><th class="l"></th>${funds.map(f => `<th title="${esc(nameOf(f.t))}">${esc(f.t)}${f.fh.complete ? '' : '*'}</th>`).join('')}</tr>
      ${funds.map((a, i) => `<tr><td>${tkLink(a.t)}${a.fh.complete ? '' : '<span class="tiny muted">*</span>'}</td>${M[i].map(v => v === null ? '<td class="muted">—</td>' : `<td><span class="heat" style="background:rgba(220,38,38,${Math.min(.75, v / 100 * 1.1).toFixed(2)})${v > 55 ? ';color:#fff' : ''}">${v.toFixed(0)}%</span></td>`).join('')}</tr>`).join('')}</table></div>
      <div class="tiny muted">Overlap = the share of two funds' portfolios that's in the same stocks (sum of the smaller weight of each common holding). Above ~50% = largely redundant. * = top-10 holdings only, so overlap is a floor${no.length ? `. No holdings data yet: ${esc(no.join(', '))}` : ''}.</div>`, csvBtn('ovM'))}
    ${panel('Most redundant pairs', `<table class="t">${pairs.slice(0, 8).map(p => `<tr><td class="txt l">${tkLink(p.a)} &amp; ${tkLink(p.b)}</td><td><b class="${p.v >= 50 ? 'down' : ''}">${p.v.toFixed(1)}%</b></td><td class="txt l tiny muted">${p.v >= 50 ? 'Largely the same stocks' : p.v >= 30 ? 'Meaningful overlap' : 'Mostly different'}</td></tr>`).join('')}</table>`)}</div>
    <div>${panel('Stocks you own through several funds', `<div class="tbl-wrap" style="max-height:520px"><table class="t" id="ovS"><tr><th class="l">Stock</th><th>Funds</th><th>Model weight (look-through)</th><th class="l">Held via (fund weight %)</th></tr>${shared.map(s => `<tr><td>${tkLink(s.k)}</td><td>${s.n}</td><td><b>${(s.lw).toFixed(2)}%</b></td><td class="txt l tiny" style="white-space:normal">${esc(s.via.join(' · '))}</td></tr>`).join('')}</table></div>`, csvBtn('ovS'))}</div></div>
    <p class="tiny muted">Based on ${covered} of ${funds.length} funds with full holdings files. Add the FMP key to fill in funds that only publish their top 10.</p>`;
}

/* ======================= COUNTRY EXPOSURE (Models → Exposure) ======================= */
async function countryOf(t) {
  if (t === 'CASH') return { m: { Cash: 1 }, src: 'cash' };
  if (typeOf(t) === 'EQUITY') return { m: { [metaOf(t).country || 'United States']: 1 }, src: 'stock' };
  const p = await fundProfile(t);
  if (p && p.country) { const tot = Object.values(p.country).reduce((a, b) => a + b, 0) || 100; return { m: Object.fromEntries(Object.entries(p.country).map(([k, v]) => [k, v / tot])), src: 'FMP' }; }
  const R = regionOf(t); return { m: Object.fromEntries(Object.entries(R).map(([k, v]) => [k === 'United States' ? 'United States' : k + ' (est.)', v])), src: 'estimate' };
}

/* ======================= CHANGE LOG (Models) ======================= */
function modelDiff(a, b) {
  const ch = [], A = Object.fromEntries((a.holdings || []).map(h => [h.t, +h.w])), B = Object.fromEntries((b.holdings || []).map(h => [h.t, +h.w]));
  Object.keys(B).forEach(t => { if (!(t in A)) ch.push(`Added ${t} ${B[t]}%`); else if (Math.abs(A[t] - B[t]) > 1e-9) ch.push(`${t} ${A[t]}% → ${B[t]}%`); });
  Object.keys(A).forEach(t => { if (!(t in B)) ch.push(`Removed ${t} (was ${A[t]}%)`); });
  [['benchmark', 'Benchmark'], ['rebalance', 'Rebalancing'], ['fee', 'Advisory fee'], ['feeFreq', 'Fee collection'], ['feeAccrue', 'Accrue unbilled fee'], ['name', 'Name']].forEach(([k, l]) => { if ((a[k] ?? '') !== (b[k] ?? '') && !(k === 'fee' && +a[k] === +b[k])) ch.push(`${l}: ${a[k] ?? '—'} → ${b[k] ?? '—'}`); });
  return ch;
}
function logModelChange(m, before, note, eff) {
  const changes = modelDiff(before, m); if (!changes.length && !note) return;
  // eff = effective date picked in the editor (YYYY-MM-DD); Version History starts the new version there instead of the save date
  m.log = m.log || []; m.log.unshift({ at: new Date().toISOString(), note: note || '', changes, holdings: JSON.parse(JSON.stringify(m.holdings)), ...(eff ? { eff } : {}) }); m.log = m.log.slice(0, 300);
}
async function logTab(m, out) {
  const L = m.log || [];
  out.innerHTML = `<div class="kgrid"><div>${panel('Notes', `<textarea class="in" id="mNotes" style="width:100%;min-height:220px;font:13px var(--sans)" placeholder="Investment thesis, who uses this model, review dates…">${esc(m.notes || '')}</textarea><div class="row" style="margin-top:6px"><button class="btn sm pri" id="mNotesSave">Save notes</button><span class="tiny muted">Synced with your models.</span></div>`)}</div>
    <div>${panel('Change log', L.length ? `<div class="tbl-wrap" style="max-height:560px"><table class="t" id="mLogT"><tr><th class="l">Date</th><th class="l">Changes</th><th class="l">Note</th><th></th></tr>${L.map((x, i) => `<tr><td class="txt l small">${esc(new Date(x.at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }))}</td><td class="txt l small" style="white-space:normal">${x.changes.map(esc).join('<br>') || '<span class="muted">—</span>'}</td><td class="txt l small" style="white-space:normal">${esc(x.note)}</td><td>${x.holdings && i > 0 ? `<button class="btn sm ghost" data-restore="${i}" title="Load these weights into the editor">↺</button>` : ''}</td></tr>`).join('')}</table></div>` : '<p class="muted small">Every save of this model is recorded here with what changed and your note (add one in Edit portfolio → "Change note"). Earlier saves weren\'t tracked.</p>', L.length ? csvBtn('mLogT') : '')}</div></div>`;
  $('#mNotesSave').onclick = () => { m.notes = $('#mNotes').value; saveWS(); toast('Notes saved'); };
  $$('[data-restore]', out).forEach(b => b.onclick = async () => { const x = L[+b.dataset.restore]; if (!(await sure(`Restore the allocation from ${new Date(x.at).toLocaleDateString()}? (Logged as a new change.)`))) return; const before = JSON.parse(JSON.stringify(m)); m.holdings = JSON.parse(JSON.stringify(x.holdings)); logModelChange(m, before, `Restored allocation from ${new Date(x.at).toLocaleDateString()}`); saveWS(); vModels(m.id); });
}

/* ======================= FUND DEEP-DIVE (Funds page) ======================= */
async function fundDeep(t, fh) {
  const el = $('#fDeep'); if (!el) return;
  const prof = await fundProfile(t);
  let html = '';
  if (fh && fh.holdings.length) {
    const w = fh.holdings.map(x => x.w / 100).filter(x => x > 0), top10 = fh.holdings.slice(0, 10).reduce((a, x) => a + x.w, 0);
    const hhi = w.reduce((a, x) => a + x * x, 0), eff = hhi ? 1 / hhi : null;
    html += `<div class="kv">${[['Positions', fh.n], ['Top 10 weight', top10.toFixed(1) + '%'], ['Largest position', `${esc(fh.holdings[0].tk || fh.holdings[0].nm)} ${fh.holdings[0].w.toFixed(2)}%`], ['Effective # of holdings', isNum(eff) && fh.complete ? eff.toFixed(0) : '—'], ['Holdings source', esc(fh.source) + (fh.complete ? '' : ' (top only)')], ['As of', esc(fh.asOf)]].map(([k, v]) => `<div>${k}<b>${v}</b></div>`).join('')}</div>
      <div class="tiny muted">Effective # of holdings = how many equal-weight positions would give the same concentration (1 ÷ sum of squared weights).</div>`;
  }
  if (prof && prof.country) {
    const c = Object.entries(prof.country).sort((a, b) => b[1] - a[1]); const mx = c[0][1];
    html += `<h3 style="margin-top:14px">Country weights <span class="tiny muted">FMP · ${esc(prof.asOf)}</span></h3>${c.slice(0, 15).map(([k, v]) => `<div class="bar-row" style="grid-template-columns:150px 1fr 56px"><span class="small">${esc(k)}</span><div class="bar-track"><div class="bar-fill" style="left:0;width:${v / mx * 100}%;background:var(--c1)"></div></div><span class="num" style="text-align:right">${v.toFixed(1)}%</span></div>`).join('')}`;
  } else if (isFund(t)) html += `<p class="tiny muted" style="margin-top:10px">Country weights appear here once the FMP key is connected (Settings → Data sources).</p>`;
  el.innerHTML = html || '<p class="muted small">No holdings data yet.</p>';
}
/* a holding's weight in this fund over time, + which other funds hold it */
async function holdingHistory(fund, tk, nm) {
  const o = document.createElement('div'); o.className = 'modal'; o.innerHTML = `<div class="mbox wide"><div class="row between"><h3 style="margin:0">${esc(tk || nm)} in ${esc(fund)}</h3><button class="btn sm" data-x>✕</button></div><div id="hhOut"><p class="muted">Loading…</p></div></div>`;
  document.body.appendChild(o); o.onclick = e => { if (e.target === o || e.target.dataset.x !== undefined) o.remove(); };
  const idx = await cachedJSON(`data/holdings/${safeT(fund)}/hist_index.json`); const dates = (idx && idx.dates || []).slice(-60);
  const snaps = await Promise.all(dates.map(d => cachedJSON(`data/holdings/${safeT(fund)}/hist/${d}.json`)));
  const key = (tk || nm || '').toUpperCase();
  const pts = dates.map((d, i) => { const h = snaps[i] && snaps[i].holdings.find(x => (x.tk || x.k || '').toUpperCase() === key || (!tk && x.nm === nm)); return { d, w: h ? h.w : 0, sh: h ? h.sh : null }; });
  const by = await cachedJSON('data/holdings/by_stock.json'); const others = by && by.map && tk ? (by.map[tk.toUpperCase()] || []) : [];
  const box = o.querySelector('#hhOut');
  box.innerHTML = `${pts.length > 1 ? `<div id="hhChart" style="height:220px"></div>` : '<p class="small muted">Weight history builds up one snapshot per day (we keep 90 days). Check back after a few more morning runs.</p>'}
    <div class="tbl-wrap" style="max-height:220px;margin-top:8px"><table class="t"><tr><th class="l">Date</th><th>Weight</th><th>Shares</th></tr>${pts.slice().reverse().map(p => `<tr><td class="txt l">${esc(p.d)}</td><td>${p.w.toFixed(3)}%</td><td>${p.sh ? fmt.big(p.sh) : '—'}</td></tr>`).join('')}</table></div>
    ${others.length ? `<h3 style="margin-top:12px">Other tracked funds holding ${esc(tk)}</h3><div class="row" style="flex-wrap:wrap;gap:6px">${others.map(([f, w]) => `<a class="chip" href="#/funds/${encodeURIComponent(f)}">${esc(f)} <b>${w.toFixed(2)}%</b></a>`).join('')}</div>` : ''}`;
  if (pts.length > 1) new Chart(box.querySelector('#hhChart')).set({ bg: '#FFFFFF', x: pts.map(p => p.d), series: [{ name: 'Weight %', y: pts.map(p => p.w), type: 'area' }], yfmt: v => v.toFixed(2) + '%' });
}
/* Funds landing: which tracked funds hold a stock */
async function whoHolds(el, tk) {
  const by = await cachedJSON('data/holdings/by_stock.json');
  if (!by) { el.innerHTML = '<p class="small muted">The cross-fund index builds on the next morning holdings run.</p>'; return; }
  const rows = by.map[tk.toUpperCase()] || [];
  el.innerHTML = rows.length ? `<div class="tbl-wrap"><table class="t"><tr><th class="l">Fund</th><th class="l">Name</th><th>Weight of ${esc(tk)}</th></tr>${rows.map(([f, w]) => `<tr class="click" data-f="${esc(f)}"><td>${tkLink(f)}</td><td class="txt l small">${esc((nameOf(f) || '').slice(0, 40))}</td><td><b>${w.toFixed(2)}%</b></td></tr>`).join('')}</table></div><div class="tiny muted">Across ${by.funds} tracked funds (as of ${esc(by.at)}). Funds with only top-10 data are included only if the stock is in their top 10.</div>`
    : `<p class="small muted">None of the ${by.funds} tracked funds hold ${esc(tk)}${''}.</p>`;
  $$('tr[data-f]', el).forEach(tr => tr.onclick = () => nav('#/funds/' + encodeURIComponent(tr.dataset.f)));
}
