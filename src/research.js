/* ===== Research dashboards (FMP): Company, Market pulse, Economy, Calendars, Screener, Insiders & Congress, More ===== */
const coLink = (t, label) => `<a class="tk" href="#/company/${encodeURIComponent(t)}">${esc(label || t)}</a>`;
const dshort = d => d ? esc(String(d).slice(0, 10)) : '—';
const pctS = (v, d = 2) => isNum(v) ? (v > 0 ? '+' : '') + v.toFixed(d) + '%' : '—';          // value already in percent points
const frac = (v, d = 1) => isNum(v) ? (v * 100).toFixed(d) + '%' : '—';                     // fraction -> percent
const N = v => v === null || v === undefined || v === '' ? null : (isNum(+v) ? +v : null);
const usdB = v => isNum(v) ? (Math.abs(v) >= 1e5 ? '$' + fmt.big(v) : '$' + fmt.p(v)) : '—';
const segHTML = (id, items, cur) => `<div class="seg" id="${id}">${items.map(([k, l]) => `<button data-k="${esc(k)}" class="${k === cur ? 'on' : ''}">${l}</button>`).join('')}</div>`;
function wireSeg(id, fn) { $$(`#${id} button`).forEach(b => b.onclick = () => { $$(`#${id} button`).forEach(x => x.classList.toggle('on', x === b)); fn(b.dataset.k); }); }
const tbl = (head, rows, empty = 'Nothing to show.') => rows.length ? `<div class="tbl-wrap"><table class="t"><tr>${head.map((h, i) => `<th class="${i === 0 || /^\*/.test(h) ? 'l' : ''}">${h.replace(/^\*/, '')}</th>`).join('')}</tr>${rows.join('')}</table></div>` : `<p class="muted small">${empty}</p>`;
const tr = cells => `<tr>${cells.map((c, i) => `<td class="${i === 0 ? 'txt l' : typeof c === 'object' && c && c.l ? 'txt l' : ''}">${typeof c === 'object' && c ? c.h : c}</td>`).join('')}</tr>`;
const L = h => ({ l: 1, h });                                                                  // left-aligned text cell
function hbars(rows, fmtv = pctS) {
  const m = Math.max(...rows.map(r => Math.abs(r[1] || 0)), 1e-9);
  return rows.map(([l, v, extra]) => `<div class="bar-row wide"><span>${l}</span><div class="bar-track">${rows.some(r => r[1] < 0) ? '<div class="mid"></div>' : ''}${isNum(v) ? `<div class="bar-fill" style="${rows.some(r => r[1] < 0) ? (v >= 0 ? 'left:50%' : 'right:50%') + `;width:${Math.abs(v) / m * 50}%` : `left:0;width:${Math.abs(v) / m * 100}%`};background:var(${v >= 0 ? '--up' : '--down'})"></div>` : ''}</div><span class="num ${cls(v)}">${fmtv(v)}${extra || ''}</span></div>`).join('');
}
function colBars(labels, series, fmtv = v => fmt.big(v)) {
  const all = series.flatMap(s => s.vals).filter(isNum); if (!all.length) return '';
  const W = Math.max(360, labels.length * 60), H = 180, base = H - 20;
  const mx = Math.max(0, ...all), mn = Math.min(0, ...all), span = mx - mn || 1, Y = v => 8 + (mx - v) / span * (base - 8);
  const gw = W / labels.length, bw = Math.min(20, (gw - 10) / series.length);
  let g = `<line x1="0" x2="${W}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--line)"/>`;
  labels.forEach((l, i) => {
    const x0 = i * gw + (gw - bw * series.length) / 2;
    series.forEach((s, j) => { const v = s.vals[i]; if (!isNum(v)) return; g += `<rect x="${x0 + j * bw}" y="${Math.min(Y(v), Y(0))}" width="${bw - 2}" height="${Math.max(1, Math.abs(Y(v) - Y(0)))}" fill="${v < 0 ? 'var(--down)' : s.color}" rx="2"><title>${esc(s.name)} · ${esc(l)}: ${fmtv(v)}</title></rect>`; });
    g += `<text x="${i * gw + gw / 2}" y="${H - 5}" text-anchor="middle" font-size="10" fill="var(--muted)">${esc(l)}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;max-height:220px">${g}</svg><div class="row tiny muted">${series.map(s => `<span><span style="display:inline-block;width:10px;height:10px;background:${s.color};border-radius:2px;vertical-align:-1px"></span> ${esc(s.name)}</span>`).join('')}</div>`;
}
const RPAL = ['#00205B', '#D4A017', '#0E9F9F', '#7A5AA6', '#E07B00', '#5C8A2E', '#C0392B', '#2E86C1', '#8E6C3A', '#AD1457', '#546E7A', '#1B5E20'];
const needKey = what => `<div class="notice">${what} Add your FMP key in <a href="#/settings">Settings</a> to load it live in this browser for any ticker.</div>`;
const srcLine = (R, extra = '') => `<p class="tiny muted" style="margin-top:8px">Source: ${esc(R && R.src || 'FMP')}${R && R.at ? ' · ' + esc(new Date(R.at).toLocaleString()) : ''}${extra}</p>`;

/* ======================= COMPANY / FUND RESEARCH ======================= */
const CO_TABS = [['ov', 'Overview'], ['fin', 'Financials'], ['an', 'Analysts'], ['ern', 'Earnings'], ['own', 'Ownership'], ['news', 'News & filings']];
async function vCompany(t) {
  t = (t || '').toUpperCase().trim();
  if (!t) return coLanding();
  const rec = LS.get('dmwp:coRecent', []).filter(x => x !== t); rec.unshift(t); LS.set('dmwp:coRecent', rec.slice(0, 12));
  await OD.profile(t);
  let tp = typeOf(t);
  main().innerHTML = `<div class="row between" style="align-items:flex-end"><div><h1 style="margin-bottom:2px">${esc(t.replace('^', ''))} <span class="small muted" style="font-family:var(--sans)">${esc(nameOf(t))}</span></h1>
    <div class="row"><span class="quote-big">${qspan(t, 'p')}</span><span style="font-size:16px">${qspan(t, 'both')}</span></div><div class="small">${qspan(t, 'ext')}</div></div>
    <div class="row noprint"><a class="btn sm" href="#/chart/${encodeURIComponent(t)}">∿ Chart</a>${tp === 'ETF' || tp === 'MUTUALFUND' ? `<a class="btn sm" href="#/funds/${encodeURIComponent(t)}">▤ Holdings</a>` : ''}<button class="btn sm" id="coRefresh">↻ Refresh</button></div></div>
    <div id="coBody"><p class="muted small" style="margin-top:14px">Loading research…</p></div>`;
  QW.watch([t]);
  const load = async () => {
    const R0 = await researchOf(t, (tp === 'ETF' || tp === 'MUTUALFUND') ? 'fund' : 'stock');
    if (location.hash.split('/')[2] && decodeURIComponent(location.hash.split('/')[2]).toUpperCase() !== t) return;
    let R = R0;
    // a ticker we hadn't typed yet: the stock spec came back fund-like (no statements) -> retry as a fund
    if (R && R.kind === 'stock' && R.profile && (R.profile.isEtf || R.profile.isFund)) { tp = R.profile.isEtf ? 'ETF' : 'MUTUALFUND'; R = await researchOf(t, 'fund'); }
    const body = $('#coBody'); if (!body) return;
    if (!R) {
      body.innerHTML = needKey(`No research on file for ${esc(t)} yet.`) + (GH.ok() ? `<button class="btn" id="coRobot">Ask the robot to fetch ${esc(t)} (about a minute)</button>` : '');
      if ($('#coRobot')) $('#coRobot').onclick = async () => { $('#coRobot').disabled = true; $('#coRobot').textContent = 'Working…'; const r = await OD.ensure([t], s => { $('#coRobot').textContent = s; }); if (r.ok) setTimeout(load, 2000); else $('#coRobot').textContent = r.msg || 'Could not fetch'; };
      return;
    }
    if (R.kind === 'fund') return fundResearch(t, R, body);
    const cur = LS.get('dmwp:cotab', 'ov');
    body.innerHTML = `<div style="margin:12px 0">${segHTML('coTabs', CO_TABS, cur)}</div><div id="coTab"></div>`;
    const show = k => { LS.set('dmwp:cotab', k); const el = $('#coTab'); el.innerHTML = ''; ({ ov: coOverview, fin: coFinancials, an: coAnalysts, ern: coEarnings, own: coOwnership, news: coNews })[k](t, R, el); };
    wireSeg('coTabs', show); show(CO_TABS.some(x => x[0] === cur) ? cur : 'ov');
  };
  $('#coRefresh').onclick = () => { FMPX._c.clear(); $('#coBody').innerHTML = '<p class="muted small" style="margin-top:14px">Refreshing…</p>'; load(); };
  load();
}
function coLanding() {
  const rec = LS.get('dmwp:coRecent', []);
  main().innerHTML = `<h1>Company research</h1>
  <div class="card"><div class="row"><input class="in" id="coQ" placeholder="Ticker or company name" style="flex:1;max-width:420px;text-transform:uppercase"><button class="btn pri" id="coGo">Open</button></div><div id="coHits" style="margin-top:8px"></div>
  ${rec.length ? `<p class="small muted" style="margin-top:10px">Recent: ${rec.map(x => coLink(x)).join(' · ')}</p>` : ''}
  ${FMPX.on() ? '<p class="tiny muted">Live from FMP for any US-listed stock, ETF or mutual fund.</p>' : needKey('Without a browser key, research is available for the tickers the robot tracks.')}</div>
  <div class="card"><h2>What's on a company page</h2><div class="kv">${[['Overview', 'Profile, valuation, quality scores, DCF, float, peers, executives &amp; pay'], ['Financials', '10 years / 12 quarters of income, balance sheet, cash flow, growth, revenue by product &amp; region'], ['Analysts', 'Price targets, ratings, rating changes, estimates'], ['Earnings', 'Beat / miss history, next date, call transcripts'], ['Ownership', '13F institutions, ETFs that hold it, insiders, Congress'], ['News &amp; filings', 'Headlines, press releases, SEC filings']].map(([a, b]) => `<div>${a}<b style="font-family:var(--sans);font-size:12px;white-space:normal">${b}</b></div>`).join('')}</div></div>`;
  const go = t => t && nav('#/company/' + encodeURIComponent(t.toUpperCase()));
  $('#coGo').onclick = () => go($('#coQ').value.trim());
  $('#coQ').onkeydown = e => { if (e.key === 'Enter') go($('#coQ').value.trim()); };
  $('#coQ').oninput = debounce(async () => { const q = $('#coQ').value.trim(); if (q.length < 2) { $('#coHits').innerHTML = ''; return; } const r = await OD.search(q); $('#coHits').innerHTML = r.map(x => `<div class="small" style="padding:3px 0">${coLink(x.t)} <span class="muted">${esc(x.nm)}</span></div>`).join(''); }, 300);
  $('#coQ').focus();
}
const zone = z => !isNum(z) ? '' : z > 2.99 ? ' <span class="up tiny">safe</span>' : z >= 1.81 ? ' <span class="tiny muted">grey zone</span>' : ' <span class="down tiny">distress</span>';
function coOverview(t, R, el) {
  const p = R.profile || {}, q = R.quote || {}, ra = R.ratios || {}, me = R.metrics || {}, sc = R.scores || {}, dc = R.dcf || {}, fl = R.float || {};
  const px = q.price ?? p.price, dcf = N(dc.dcf);
  const kv = [['Sector', esc(p.sector || '—')], ['Industry', esc(p.industry || '—')], ['Market cap', usdB(q.marketCap ?? p.marketCap)], ['Enterprise value', usdB(me.enterpriseValueTTM)],
    ['52-wk range', isNum(q.yearLow) ? `${fmt.p(q.yearLow)} – ${fmt.p(q.yearHigh)}` : esc(p.range || '—')], ['50D / 200D avg', isNum(q.priceAvg50) ? `${fmt.p(q.priceAvg50)} / ${fmt.p(q.priceAvg200)}` : '—'],
    ['Beta', fmt.x(p.beta)], ['P/E (ttm)', fmt.x(ra.priceToEarningsRatioTTM, 1)], ['PEG', fmt.x(ra.priceToEarningsGrowthRatioTTM)], ['Fwd PEG', fmt.x(ra.forwardPriceToEarningsGrowthRatioTTM)],
    ['P/B', fmt.x(ra.priceToBookRatioTTM)], ['P/S', fmt.x(ra.priceToSalesRatioTTM)], ['P/FCF', fmt.x(ra.priceToFreeCashFlowRatioTTM, 1)], ['EV/EBITDA', fmt.x(me.evToEBITDATTM, 1)], ['EV/Sales', fmt.x(me.evToSalesTTM)],
    ['Earnings yield', frac(me.earningsYieldTTM)], ['FCF yield', frac(me.freeCashFlowYieldTTM)], ['Dividend yield', frac(ra.dividendYieldTTM, 2)], ['Dividend / share', fmt.p(ra.dividendPerShareTTM)], ['Payout ratio', frac(ra.dividendPayoutRatioTTM)],
    ['Gross margin', frac(ra.grossProfitMarginTTM)], ['Operating margin', frac(ra.operatingProfitMarginTTM)], ['Net margin', frac(ra.netProfitMarginTTM)], ['ROE', frac(me.returnOnEquityTTM)], ['ROIC', frac(me.returnOnInvestedCapitalTTM)], ['ROA', frac(me.returnOnAssetsTTM)],
    ['Debt / equity', fmt.x(ra.debtToEquityRatioTTM)], ['Net debt / EBITDA', fmt.x(me.netDebtToEBITDATTM)], ['Current ratio', fmt.x(ra.currentRatioTTM)], ['Interest coverage', fmt.x(ra.interestCoverageRatioTTM, 1)],
    ['Altman Z', fmt.x(sc.altmanZScore) + zone(sc.altmanZScore)], ['Piotroski F', isNum(sc.piotroskiScore) ? sc.piotroskiScore + ' / 9' : '—'],
    ['DCF value', isNum(dcf) ? `${fmt.p(dcf)}${isNum(px) ? ` <span class="tiny ${cls(dcf / px - 1)}">${fmt.pct(dcf / px - 1, 0)}</span>` : ''}` : '—'],
    ['Shares out', fmt.big(fl.outstandingShares)], ['Float', isNum(fl.freeFloat) ? fl.freeFloat.toFixed(1) + '%' : '—'], ['Employees', isNum(p.fullTimeEmployees) ? (+p.fullTimeEmployees).toLocaleString() : fmt.big(N(p.fullTimeEmployees))], ['CEO', esc(p.ceo || '—')], ['IPO', dshort(p.ipoDate)], ['Exchange', esc(p.exchange || '—')], ['Country', esc(p.country || '—')]];
  const peers = (R.peers || []).filter(x => x.symbol && !/\.[A-Z]+$/.test(x.symbol));
  const execs = R.execs || [];
  const yrs = [...new Set((R.comp || []).map(c => c.year))].sort((a, b) => b - a), cy = yrs[0];
  const comp = (R.comp || []).filter(c => c.year === cy).sort((a, b) => (b.total || 0) - (a.total || 0));
  el.innerHTML = `<div class="card"><h2>Key numbers</h2><div class="kv">${kv.map(([k, v]) => `<div>${k}<b>${v}</b></div>`).join('')}</div>
    <p class="tiny muted" style="margin-top:8px">Altman Z above 3 = financially safe, below 1.8 = distress risk. Piotroski 8–9 = strong fundamentals, 0–2 = weak. DCF is FMP's discounted-cash-flow estimate of fair value — a model, not a target.</p></div>
  <div class="card chartcard"><h2>Price, 1 year</h2><div class="chartbox" id="coPx" style="height:260px"></div></div>
  ${p.description ? `<div class="card"><h2>About</h2><p class="small" style="line-height:1.55">${esc(p.description)}</p>${p.website ? `<a class="small" href="${esc(p.website)}" target="_blank" rel="noopener">${esc(p.website)}</a>` : ''}</div>` : ''}
  ${peers.length ? `<div class="card"><h2>Peers</h2>${tbl(['Ticker', '*Company', 'Price', 'Market cap'], peers.map(x => tr([coLink(x.symbol), L(esc(x.companyName || '')), fmt.p(x.price), usdB(x.mktCap)])))}</div>` : ''}
  <div class="grid g2"><div class="card"><h2>Executives</h2>${tbl(['*Name', '*Title', 'Pay'], execs.map(x => tr([esc(x.name), L(esc(x.title || '')), x.pay ? usdB(x.pay) : '—'])))}</div>
  <div class="card"><h2>Executive pay${cy ? ' · ' + cy : ''}</h2>${tbl(['*Name', 'Salary', 'Bonus + incentive', 'Stock', 'Total'], comp.slice(0, 10).map(c => tr([esc(String(c.nameAndPosition || '').slice(0, 60)), usdB(c.salary), usdB((c.bonus || 0) + (c.incentivePlanCompensation || 0)), usdB((c.stockAward || 0) + (c.optionAward || 0)), `<b>${usdB(c.total)}</b>`])), 'No proxy compensation data.')}</div></div>
  ${srcLine(R)}`;
  coPriceChart(t, $('#coPx'));
}
async function coPriceChart(t, box) {
  let x = [], y = [];
  const s = OD.have(t) ? await prices(t) : null;
  if (s && s.d.length) { const i0 = Math.max(0, s.d.length - 252); x = s.d.slice(i0); y = s.c.slice(i0); }
  else if (FMPX.on()) { const rows = (await FMPX.get('historical-price-eod/light', { symbol: t, from: ymd(new Date(Date.now() - 366 * 864e5)) }, 3600e3) || []).slice().reverse(); x = rows.map(r => r.date); y = rows.map(r => r.price); }
  if (!box) return;
  if (x.length < 2) { box.outerHTML = '<p class="muted small">No price history.</p>'; return; }
  new Chart(box).set({ x, series: [{ name: t, y, type: 'area' }], endLabels: true });
}
const INC = [['Revenue', ['revenue']], ['Cost of revenue', ['costOfRevenue']], ['Gross profit', ['grossProfit']], ['R&D', ['researchAndDevelopmentExpenses']], ['SG&A', ['sellingGeneralAndAdministrativeExpenses']], ['Operating expenses', ['operatingExpenses']],
  ['Operating income', ['operatingIncome']], ['EBITDA', ['ebitda']], ['Interest expense', ['interestExpense']], ['Pre-tax income', ['incomeBeforeTax']], ['Income tax', ['incomeTaxExpense']], ['Net income', ['netIncome']],
  ['EPS', ['eps'], 'p'], ['EPS (diluted)', ['epsDiluted', 'epsdiluted'], 'p'], ['Diluted shares', ['weightedAverageShsOutDil']], ['Gross margin', r => r.revenue ? r.grossProfit / r.revenue : null, '%'], ['Operating margin', r => r.revenue ? r.operatingIncome / r.revenue : null, '%'], ['Net margin', r => r.revenue ? r.netIncome / r.revenue : null, '%']];
const BAL = [['Cash & equivalents', ['cashAndCashEquivalents']], ['Cash + short-term investments', ['cashAndShortTermInvestments']], ['Receivables', ['netReceivables']], ['Inventory', ['inventory']], ['Total current assets', ['totalCurrentAssets']],
  ['PP&E (net)', ['propertyPlantEquipmentNet']], ['Goodwill', ['goodwill']], ['Intangibles', ['intangibleAssets']], ['Total assets', ['totalAssets']], ['Accounts payable', ['accountPayables', 'accountsPayables']], ['Short-term debt', ['shortTermDebt']],
  ['Total current liabilities', ['totalCurrentLiabilities']], ['Long-term debt', ['longTermDebt']], ['Total liabilities', ['totalLiabilities']], ['Shareholders\' equity', ['totalStockholdersEquity']], ['Total debt', ['totalDebt']], ['Net debt', ['netDebt']], ['Retained earnings', ['retainedEarnings']]];
const CFS = [['Net income', ['netIncome']], ['Depreciation & amortization', ['depreciationAndAmortization']], ['Stock-based comp', ['stockBasedCompensation']], ['Change in working capital', ['changeInWorkingCapital']], ['Operating cash flow', ['operatingCashFlow', 'netCashProvidedByOperatingActivities']],
  ['Capital expenditure', ['capitalExpenditure']], ['Acquisitions', ['acquisitionsNet']], ['Investing cash flow', ['netCashProvidedByInvestingActivities', 'netCashUsedForInvestingActivites']], ['Dividends paid', ['commonDividendsPaid', 'netDividendsPaid', 'dividendsPaid']],
  ['Buybacks', ['commonStockRepurchased']], ['Net debt issued', ['netDebtIssuance']], ['Financing cash flow', ['netCashProvidedByFinancingActivities', 'netCashUsedProvidedByFinancingActivities']], ['Free cash flow', ['freeCashFlow']]];
const GRO = [['Revenue', 'revenueGrowth'], ['Gross profit', 'grossProfitGrowth'], ['Operating income', 'operatingIncomeGrowth'], ['Net income', 'netIncomeGrowth'], ['EPS (diluted)', 'epsdilutedGrowth'], ['Operating cash flow', 'operatingCashFlowGrowth'], ['Free cash flow', 'freeCashFlowGrowth'],
  ['Dividends / share', 'dividendsPerShareGrowth', 'dividendsperShareGrowth'], ['Shares (diluted)', 'weightedAverageSharesDilutedGrowth'], ['Book value / share', 'bookValueperShareGrowth'], ['Debt', 'debtGrowth'], ['R&D', 'rdexpenseGrowth'],
  ['3Y revenue / share (ann.)', 'threeYRevenueGrowthPerShare'], ['5Y revenue / share (ann.)', 'fiveYRevenueGrowthPerShare'], ['10Y revenue / share (ann.)', 'tenYRevenueGrowthPerShare'], ['5Y net income / share', 'fiveYNetIncomeGrowthPerShare'], ['5Y dividends / share', 'fiveYDividendperShareGrowthPerShare']];
const perLbl = r => r.period && r.period !== 'FY' ? `${r.period} '${String(r.fiscalYear || r.date).slice(2, 4)}` : String(r.fiscalYear || String(r.date).slice(0, 4));
const pickV = (r, keys) => typeof keys === 'function' ? keys(r) : keys.map(k => r[k]).find(v => v !== undefined && v !== null);
function coFinancials(t, R, el) {
  const S = LS.get('dmwp:cofin', { st: 'inc', per: 'A' });
  el.innerHTML = `<div class="card"><div class="row between"><div class="row">${segHTML('finSt', [['inc', 'Income'], ['bal', 'Balance sheet'], ['cf', 'Cash flow'], ['gro', 'Growth'], ['seg', 'Segments']], S.st)}${segHTML('finPer', [['A', 'Annual'], ['Q', 'Quarterly']], S.per)}</div></div><div id="finOut" style="margin-top:10px"></div></div>${srcLine(R, ' · figures in reported currency')}`;
  const draw = () => {
    LS.set('dmwp:cofin', S);
    const out = $('#finOut');
    if (S.st === 'seg') return segView(R, out);
    if (S.st === 'gro') {
      const rows = (R.growth || []).slice().reverse();
      if (!rows.length) { out.innerHTML = '<p class="muted small">No growth data.</p>'; return; }
      out.innerHTML = colBars(rows.map(perLbl), [{ name: 'Revenue growth', vals: rows.map(r => r.revenueGrowth * 100), color: RPAL[0] }, { name: 'EPS growth', vals: rows.map(r => (r.epsdilutedGrowth ?? r.epsgrowth) * 100), color: RPAL[1] }], v => pctS(v, 1)) +
        tbl(['*Year-over-year', ...rows.map(perLbl)], GRO.filter(([, ...ks]) => rows.some(r => ks.some(k => isNum(r[k])))).map(([l, ...ks]) => tr([esc(l), ...rows.map(r => { const v = ks.map(k => r[k]).find(isNum); return `<span class="${cls(v)}">${frac(v)}</span>`; })])));
      return;
    }
    const key = { inc: 'inc', bal: 'bal', cf: 'cf' }[S.st] + S.per, LINES = { inc: INC, bal: BAL, cf: CFS }[S.st];
    const rows = (R[key] || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
    if (!rows.length) { out.innerHTML = '<p class="muted small">No statement data.</p>'; return; }
    const chartSpec = { inc: [['Revenue', 'revenue'], ['Net income', 'netIncome']], bal: [['Total assets', 'totalAssets'], ['Total liabilities', 'totalLiabilities'], ['Equity', 'totalStockholdersEquity']], cf: [['Operating cash flow', 'operatingCashFlow'], ['Free cash flow', 'freeCashFlow']] }[S.st];
    out.innerHTML = colBars(rows.map(perLbl), chartSpec.map(([n, k], i) => ({ name: n, vals: rows.map(r => r[k] ?? (k === 'operatingCashFlow' ? r.netCashProvidedByOperatingActivities : null)), color: RPAL[i] }))) +
      tbl(['*' + (S.per === 'A' ? 'Fiscal year' : 'Quarter'), ...rows.map(perLbl)], LINES.filter(([, k]) => rows.some(r => isNum(pickV(r, k)))).map(([l, k, f]) => tr([esc(l), ...rows.map(r => { const v = pickV(r, k); return f === 'p' ? fmt.p(v) : f === '%' ? frac(v) : isNum(v) ? fmt.big(v) : '—'; })]))) +
      `<p class="tiny muted">Period ends: ${rows.map(r => dshort(r.date)).join(' · ')}. Latest filing ${dshort(rows[rows.length - 1].filingDate)}.</p>`;
  };
  wireSeg('finSt', k => { S.st = k; draw(); }); wireSeg('finPer', k => { S.per = k; draw(); }); draw();
}
function segView(R, out) {
  const one = (rows, title) => {
    rows = (rows || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
    if (!rows.length) return `<h3>${title}</h3><p class="muted small">Not reported.</p>`;
    const last = rows[rows.length - 1].data || {}, tot = Object.values(last).reduce((a, v) => a + (+v || 0), 0) || 1;
    const names = [...new Set(rows.flatMap(r => Object.keys(r.data || {})))].sort((a, b) => (last[b] || 0) - (last[a] || 0));
    return `<h3>${title} · FY${esc(String(rows[rows.length - 1].fiscalYear || ''))}</h3>${hbars(names.filter(n => last[n]).map(n => [esc(n), last[n] / tot * 100]), v => fmt.w(v, 1))}
      ${tbl(['*Segment', ...rows.map(r => 'FY' + r.fiscalYear)], names.map(n => tr([esc(n), ...rows.map(r => isNum(r.data && r.data[n]) ? fmt.big(r.data[n]) : '—')])))}`;
  };
  out.innerHTML = `<div class="grid g2"><div>${one(R.segP, 'Revenue by product / segment')}</div><div>${one(R.segG, 'Revenue by region')}</div></div>`;
}
function coAnalysts(t, R, el) {
  const pt = R.target || {}, ts = R.targetSum || {}, gc = R.gradesCons || {}, q = R.quote || {}, px = q.price;
  const lo = N(pt.targetLow), hi = N(pt.targetHigh), con = N(pt.targetConsensus), med = N(pt.targetMedian);
  const span = isNum(lo) && isNum(hi) ? [Math.min(lo, px ?? lo), Math.max(hi, px ?? hi)] : null, X = v => span ? (v - span[0]) / (span[1] - span[0] || 1) * 100 : 0;
  const tot = ['strongBuy', 'buy', 'hold', 'sell', 'strongSell'].reduce((a, k) => a + (gc[k] || 0), 0);
  const seg = (n, c, l) => tot && n ? `<div style="width:${n / tot * 100}%;background:${c};color:#fff;font-size:10px;text-align:center;line-height:16px" title="${l} ${n}">${n}</div>` : '';
  const est = (R.estimates || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
  el.innerHTML = `<div class="grid g2"><div class="card"><h2>Price targets</h2>
    ${span ? `<div style="position:relative;height:46px;margin:18px 6px 6px"><div style="position:absolute;top:20px;left:0;right:0;height:6px;background:var(--panel2);border-radius:3px"></div>
      <div style="position:absolute;top:20px;left:${X(lo)}%;width:${X(hi) - X(lo)}%;height:6px;background:var(--accent);opacity:.35;border-radius:3px"></div>
      ${[[lo, 'Low'], [con, 'Consensus'], [hi, 'High']].map(([v, l]) => isNum(v) ? `<div style="position:absolute;left:${X(v)}%;top:0;transform:translateX(-50%);text-align:center" class="tiny"><b>${fmt.p(v, 0)}</b><div style="width:2px;height:14px;background:var(--accent);margin:2px auto"></div></div><div style="position:absolute;left:${X(v)}%;top:30px;transform:translateX(-50%)" class="tiny muted">${l}</div>` : '').join('')}
      ${isNum(px) ? `<div style="position:absolute;left:${X(px)}%;top:14px;transform:translateX(-50%);width:12px;height:12px;border-radius:50%;background:var(--gold);border:2px solid var(--panel)" title="Price ${fmt.p(px)}"></div>` : ''}</div>` : '<p class="muted small">No price targets.</p>'}
    <div class="kv" style="margin-top:12px">${[['Consensus', fmt.p(con)], ['Median', fmt.p(med)], ['Upside to consensus', isNum(con) && isNum(px) ? `<span class="${cls(con / px - 1)}">${fmt.pct(con / px - 1, 1)}</span>` : '—'],
      ['Last month', ts.lastMonthCount ? `${fmt.p(ts.lastMonthAvgPriceTarget)} <span class="tiny muted">(${ts.lastMonthCount})</span>` : '—'], ['Last quarter', ts.lastQuarterCount ? `${fmt.p(ts.lastQuarterAvgPriceTarget)} <span class="tiny muted">(${ts.lastQuarterCount})</span>` : '—'], ['Last year', ts.lastYearCount ? `${fmt.p(ts.lastYearAvgPriceTarget)} <span class="tiny muted">(${ts.lastYearCount})</span>` : '—']].map(([k, v]) => `<div>${k}<b>${v}</b></div>`).join('')}</div></div>
  <div class="card"><h2>Ratings${gc.consensus ? ` <span class="tiny muted">consensus: <b>${esc(gc.consensus)}</b> · ${tot} analysts</span>` : ''}</h2>
    ${tot ? `<div style="display:flex;height:16px;border-radius:4px;overflow:hidden;margin:10px 0">${seg(gc.strongBuy, '#166534', 'Strong buy')}${seg(gc.buy, '#22C55E', 'Buy')}${seg(gc.hold, '#94A3B8', 'Hold')}${seg(gc.sell, '#F87171', 'Sell')}${seg(gc.strongSell, '#B91C1C', 'Strong sell')}</div>
    <div class="tiny muted">Strong buy ${gc.strongBuy || 0} · Buy ${gc.buy || 0} · Hold ${gc.hold || 0} · Sell ${gc.sell || 0} · Strong sell ${gc.strongSell || 0}</div>` : '<p class="muted small">No ratings.</p>'}</div></div>
  <div class="card"><h2>Consensus estimates (annual)</h2>${tbl(['*Fiscal year end', 'Revenue (avg)', 'Low', 'High', 'EPS (avg)', 'Low', 'High', 'EBITDA (avg)', 'Net income (avg)', 'Analysts'], est.map(e => tr([dshort(e.date), fmt.big(e.revenueAvg), fmt.big(e.revenueLow), fmt.big(e.revenueHigh), `<b>${fmt.p(e.epsAvg)}</b>`, fmt.p(e.epsLow), fmt.p(e.epsHigh), fmt.big(e.ebitdaAvg), fmt.big(e.netIncomeAvg), e.numAnalystsEps ?? e.numAnalystsRevenue ?? '—'])))}</div>
  <div class="grid g2"><div class="card"><h2>Rating changes</h2>${tbl(['Date', '*Firm', '*Change', '*Action'], (R.grades || []).slice(0, 40).map(g => tr([dshort(g.date), L(esc(g.gradingCompany)), L(`${esc(g.previousGrade || '—')} → <b>${esc(g.newGrade || '')}</b>`), L(`<span class="${g.action === 'upgrade' ? 'up' : g.action === 'downgrade' ? 'down' : 'muted'}">${esc(g.action || '')}</span>`)])))}</div>
  <div class="card"><h2>Price target changes</h2>${(R.ptNews || []).map(n => `<div style="padding:6px 0;border-bottom:1px solid var(--line)"><div class="row between"><b class="num">${fmt.p(n.priceTarget)}</b><span class="tiny muted">${dshort(n.publishedDate)}</span></div><a class="small" href="${esc(n.newsURL)}" target="_blank" rel="noopener">${esc(n.newsTitle)}</a><div class="tiny muted">${esc(n.analystCompany || n.newsPublisher || '')}${isNum(n.priceWhenPosted) ? ' · price then ' + fmt.p(n.priceWhenPosted) : ''}</div></div>`).join('') || '<p class="muted small">None.</p>'}
  ${(R.gradesNews || []).length ? `<h3 style="margin-top:14px">Rating headlines</h3>${R.gradesNews.map(n => `<div style="padding:5px 0;border-bottom:1px solid var(--line)"><a class="small" href="${esc(n.newsURL)}" target="_blank" rel="noopener">${esc(n.newsTitle)}</a><div class="tiny muted">${dshort(n.publishedDate)} · ${esc(n.newsPublisher || '')}</div></div>`).join('')}` : ''}</div></div>${srcLine(R)}`;
}
function coEarnings(t, R, el) {
  const today = ymd(new Date());
  const rows = (R.earnings || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const next = rows.filter(r => r.date > today || (r.date === today && r.epsActual == null)).pop();
  const past = rows.filter(r => r.epsActual != null);
  const sur = (a, e) => isNum(a) && isNum(e) && e !== 0 ? (a - e) / Math.abs(e) : null;
  const lastN = past.slice(0, 12).reverse();
  el.innerHTML = `<div class="grid g2"><div class="card"><h2>Next report</h2>${next ? `<div class="kv"><div>Date<b>${dshort(next.date)}</b></div><div>EPS estimate<b>${fmt.p(next.epsEstimated)}</b></div><div>Revenue estimate<b>${fmt.big(next.revenueEstimated)}</b></div><div>Beat rate (last 12)<b>${past.slice(0, 12).filter(r => r.epsActual > r.epsEstimated).length} / ${Math.min(12, past.length)}</b></div></div>` : '<p class="muted small">Not scheduled yet.</p>'}</div>
    <div class="card"><h2>EPS: actual vs estimate</h2>${colBars(lastN.map(r => String(r.date).slice(2, 7)), [{ name: 'Estimate', vals: lastN.map(r => r.epsEstimated), color: '#94A3B8' }, { name: 'Actual', vals: lastN.map(r => r.epsActual), color: RPAL[0] }], v => fmt.p(v))}</div></div>
  <div class="card"><h2>History</h2>${tbl(['Date', 'EPS', 'Estimate', 'Surprise', 'Revenue', 'Estimate', 'Surprise'], past.slice(0, 24).map(r => { const s1 = sur(r.epsActual, r.epsEstimated), s2 = sur(r.revenueActual, r.revenueEstimated); return tr([dshort(r.date), `<b>${fmt.p(r.epsActual)}</b>`, fmt.p(r.epsEstimated), `<span class="${cls(s1)}">${fmt.pct(s1, 1)}</span>`, fmt.big(r.revenueActual), fmt.big(r.revenueEstimated), `<span class="${cls(s2)}">${fmt.pct(s2, 1)}</span>`]); }))}</div>
  <div class="card"><h2>Earnings-call transcripts</h2><div class="row" id="trList">${(R.tdates || []).map((d, i) => `<button class="btn sm" data-i="${i}">Q${d.quarter} ${d.fiscalYear}<span class="tiny muted"> · ${dshort(d.date)}</span></button>`).join('') || '<span class="muted small">None listed.</span>'}</div><div id="trBox" style="margin-top:10px"></div></div>${srcLine(R)}`;
  $$('#trList button').forEach(b => b.onclick = async () => {
    const d = R.tdates[+b.dataset.i], box = $('#trBox'); box.innerHTML = '<p class="muted small">Loading transcript…</p>';
    let tx = null;
    const f = await dataFile(`data/transcripts/${safeT(t)}.json`); if (f && f.year == d.fiscalYear && f.quarter == d.quarter) tx = f;
    if (!tx && FMPX.on()) { const r = await FMPX.one('earning-call-transcript', { symbol: t, year: d.fiscalYear, quarter: d.quarter }, 86400e3); if (r && r.content) tx = r; }
    if (!tx) { box.innerHTML = needKey('The robot keeps only the latest transcript.'); return; }
    const paras = String(tx.content).split(/\n+/).filter(Boolean);
    box.innerHTML = `<div class="row between"><b>Q${d.quarter} ${d.fiscalYear} call · ${dshort(tx.date || d.date)}</b><input class="in" id="trFind" placeholder="Find in transcript" style="width:200px"></div>
      <div id="trText" style="max-height:520px;overflow:auto;margin-top:8px;padding-right:6px;line-height:1.55" class="small">${paras.map(p => { const m = p.match(/^([^:]{2,60}):\s([\s\S]*)$/); return `<p>${m ? `<b>${esc(m[1])}:</b> ${esc(m[2])}` : esc(p)}</p>`; }).join('')}</div>`;
    $('#trFind').oninput = debounce(() => { const q = $('#trFind').value.trim().toLowerCase(); $$('#trText p').forEach(p => { p.style.display = !q || p.textContent.toLowerCase().includes(q) ? '' : 'none'; }); }, 200);
  });
}
const INST_LBL = [['Institutions holding', 'investorsHolding', 'investorsHoldingChange', 'n'], ['Institutional ownership', 'ownershipPercent', 'ownershipPercentChange', '%'], ['13F shares', 'numberOf13Fshares', 'numberOf13FsharesChange', 'big'], ['Value held', 'totalInvested', 'totalInvestedChange', '$'],
  ['New positions', 'newPositions', 'newPositionsChange', 'n'], ['Added to', 'increasedPositions', 'increasedPositionsChange', 'n'], ['Trimmed', 'reducedPositions', 'reducedPositionsChange', 'n'], ['Sold out', 'closedPositions', 'closedPositionsChange', 'n'], ['Put / call ratio', 'putCallRatio', 'putCallRatioChange', 'x']];
function coOwnership(t, R, el) {
  const s = R.instSum || {};
  const f = (v, k) => k === '%' ? fmt.w(v) : k === 'big' ? fmt.big(v) : k === '$' ? usdB(v) : k === 'x' ? fmt.x(v) : isNum(v) ? v.toLocaleString() : '—';
  const etfs = (R.etfs || []).filter(x => x.symbol);
  const ins = R.insider || [];
  const congress = [...(R.senate || []).map(x => ({ ...x, ch: 'Senate' })), ...(R.house || []).map(x => ({ ...x, ch: 'House' }))].sort((a, b) => String(b.transactionDate).localeCompare(String(a.transactionDate)));
  const buys = ins.filter(x => /^P/.test(x.transactionType || '')), sells = ins.filter(x => /^S/.test(x.transactionType || ''));
  el.innerHTML = `<div class="card"><h2>Institutional ownership (13F) <span class="tiny muted">${esc(R.q13f || '')} filings · changes vs the prior quarter</span></h2>
    <div class="kv">${INST_LBL.filter(([, k]) => s[k] != null).map(([l, k, c, fm]) => `<div>${l}<b>${f(s[k], fm)}${isNum(s[c]) && s[c] !== 0 ? ` <span class="tiny ${cls(s[c])}">${s[c] > 0 ? '+' : ''}${f(s[c], fm)}</span>` : ''}</b></div>`).join('') || '<p class="muted small">No 13F summary.</p>'}</div>
    <div id="instTrend"></div>
    <h3 style="margin-top:14px">Largest holders <span class="tiny muted">share counts, split-adjusted</span></h3><div id="instHoldT">${tbl(['*Institution', 'Shares', 'Change', 'Change %', 'Value', '% of their portfolio', '% of company'], (R.instTop || []).map(h => tr([esc(h.investorName) + (h.isNew ? ' <span class="tiny up">new</span>' : '') + (h.isSoldOut ? ' <span class="tiny down">sold out</span>' : ''), fmt.big(h.sharesNumber), `<span class="${cls(h.changeInSharesNumber)}">${fmt.big(h.changeInSharesNumber)}</span>`, `<span class="${cls(h.changeInSharesNumberPercentage)}">${pctS(h.changeInSharesNumberPercentage, 1)}</span>`, usdB(h.marketValue), fmt.w(h.weight), fmt.w(h.ownership)])))}</div></div>
  <div class="card"><div class="row between"><h2>ETFs that hold ${esc(t)}</h2><label class="small"><input type="checkbox" id="etfUs" checked> U.S.-listed only</label></div><div id="etfTbl"></div></div>
  <div class="card"><h2>Insider trades <span class="tiny muted">${buys.length} buys · ${sells.length} sells in the last ${ins.length}</span></h2>${tbl(['Date', '*Insider', '*Role', '*Type', 'Shares', 'Price', 'Value', 'Owned after'], ins.map(x => tr([dshort(x.transactionDate), L(esc(x.reportingName)), L(esc(x.typeOfOwner || '')), L(`<span class="${/^P/.test(x.transactionType) ? 'up' : /^S/.test(x.transactionType) ? 'down' : 'muted'}">${esc(x.transactionType || x.acquisitionOrDisposition || '')}</span>`), fmt.big(x.securitiesTransacted), fmt.p(x.price), x.price ? usdB(x.price * x.securitiesTransacted) : '—', fmt.big(x.securitiesOwned)])), 'No insider filings.')}</div>
  <div class="card"><h2>Congress trades</h2>${tbl(['Traded', 'Disclosed', '*Member', '*Chamber', '*Owner', '*Type', '*Amount'], congress.map(x => tr([dshort(x.transactionDate), dshort(x.disclosureDate), L(x.link ? `<a href="${esc(x.link)}" target="_blank" rel="noopener">${esc(`${x.firstName || ''} ${x.lastName || ''}`.trim() || x.office)}</a>` : esc(x.office)), L(x.ch), L(esc(x.owner || '')), L(`<span class="${/Purchase/i.test(x.type) ? 'up' : /Sale/i.test(x.type) ? 'down' : ''}">${esc(x.type || '')}</span>`), L(esc(x.amount || ''))])), 'No disclosed trades by members of Congress.')}</div>${srcLine(R)}`;
  const drawEtf = () => { const us = $('#etfUs').checked; const rows = etfs.filter(x => !us || !/[.\-]/.test(x.symbol)).slice(0, 40); $('#etfTbl').innerHTML = tbl(['ETF', '*Name', 'Weight', 'Shares', 'Value'], rows.map(x => tr([coLink(x.symbol), L(esc(nameOf(x.symbol) || '')), fmt.w(x.weightPercentage), fmt.big(x.sharesNumber), usdB(x.marketValue)])), 'No ETF holdings found.'); };
  $('#etfUs').onchange = drawEtf; drawEtf();
  instTrend(t, R);
}
/* 13F share-count trend: share counts (split-adjusted) rather than dollar values, which move with the price */
async function splitsOf(t) {
  const A = await actionsOf(t).catch(() => null); if (A && A.splits) return A.splits;
  if (FMPX.on()) { const r = await FMPX.get('splits', { symbol: t }, 24 * 3600e3); return (r || []).filter(x => x.numerator && x.denominator).map(x => [String(x.date).slice(0, 10), x.numerator / x.denominator]); }
  return [];
}
const qEnd = p => { const y = +p.slice(0, 4), q = +p.slice(5); return `${y}-${['03-31', '06-30', '09-30', '12-31'][q - 1]}`; };
function shareStreak(sh) {   // consecutive quarters (ending latest) of adding (+) or trimming (−); moves under 0.5% count as holding
  let n = 0, dir = 0;
  for (let i = sh.length - 1; i > 0; i--) {
    const a = sh[i], b = sh[i - 1]; if (!isNum(a) || !isNum(b) || !b) break;
    const ch = a / b - 1, d = ch > 0.005 ? 1 : ch < -0.005 ? -1 : 0;
    if (!d) break; if (!dir) dir = d; if (d !== dir) break; n++;
  }
  return dir * n;
}
async function instTrend(t, R) {
  const el = $('#instTrend'); if (!el) return;
  const H = R.instHist || [], HH = R.instHold;
  if (!H.length) { el.innerHTML = '<p class="tiny muted">Share-count history appears after the next research run (or live with your FMP key).</p>'; return; }
  const spl = await splitsOf(t), today = ymd(new Date());
  const adj = d => spl.filter(([sd]) => sd > d && sd <= today).reduce((a, [, r]) => a * r, 1);   // older quarters -> today's share basis
  const rows = H.map(h => ({ ...h, sa: isNum(h.sh) ? h.sh * adj(h.d || qEnd(h.p)) : null }));
  rows.forEach((r, i) => { const p = rows[i - 1]; r.ch = p && isNum(p.sa) && isNum(r.sa) ? r.sa - p.sa : null; r.chp = p && p.sa ? r.sa / p.sa - 1 : null; });
  const st = shareStreak(rows.map(r => r.sa)), last = rows[rows.length - 1];
  const splitNote = spl.some(([sd]) => sd > (rows[0].d || qEnd(rows[0].p))) ? ' Earlier quarters are adjusted for the stock split(s) so they compare with today\'s shares.' : '';
  if (!$('#instTrend')) return;
  el.innerHTML = `<h3 style="margin-top:14px">Share-count trend <span class="tiny muted">13F shares held by all institutions</span></h3>
    <div class="kv"><div>Net change, ${esc(last.p)}<b class="${cls(last.ch)}">${isNum(last.ch) ? (last.ch > 0 ? '+' : '') + fmt.big(last.ch) + ' sh' : '—'} <span class="tiny">${isNum(last.chp) ? fmt.pct(last.chp, 2) : ''}</span></b></div>
      <div>Streak<b class="${cls(st)}">${st ? `${Math.abs(st)} quarter${Math.abs(st) > 1 ? 's' : ''} of net ${st > 0 ? 'buying' : 'selling'}` : 'mixed'}</b></div>
      <div>Adding vs trimming (institutions)<b>${last.inc ?? '—'} vs ${last.red ?? '—'}</b></div><div>Over ${rows.length} quarters<b class="${cls(last.sa - rows[0].sa)}">${rows[0].sa ? fmt.pct(last.sa / rows[0].sa - 1, 1) : '—'} shares</b></div></div>
    <div class="chartbox" id="instCh" style="height:200px;margin-top:6px"></div>
    ${tbl(['*Quarter', 'Shares held', 'Net change', 'Change %', 'Institutions', 'Adding', 'Trimming', 'New', 'Sold out', 'Ownership'], rows.slice().reverse().map(r => tr([esc(r.p), fmt.big(r.sa), `<b class="${cls(r.ch)}">${isNum(r.ch) ? (r.ch > 0 ? '+' : '') + fmt.big(r.ch) : '—'}</b>`, `<span class="${cls(r.chp)}">${isNum(r.chp) ? fmt.pct(r.chp, 2) : '—'}</span>`, isNum(r.inv) ? r.inv.toLocaleString() : '—', `<span class="up">${r.inc ?? '—'}</span>`, `<span class="down">${r.red ?? '—'}</span>`, r.nw ?? '—', r.cl ?? '—', isNum(r.own) ? fmt.w(r.own) : '—'])))}
    <p class="tiny muted">Counted in shares, not dollars: a holder's dollar value rises and falls with the stock price even when they don't trade, while the share count only changes when a manager actually buys or sells.${splitNote} The latest quarter fills in as 13F filings arrive (due 45 days after quarter end), so its count can be low early on.</p>`;
  new Chart($('#instCh')).set({ x: rows.map(r => r.d || qEnd(r.p)), series: [{ name: '13F shares', y: rows.map(r => r.sa), type: 'area', color: RPAL[0] }], endLabels: true, yfmt: v => fmt.big(v) });
  // largest holders: share history + streak
  if (HH && HH.rows && HH.rows.length && $('#instHoldT')) {
    const qa = HH.qs.map(p => adj(qEnd(p))), top = Object.fromEntries((R.instTop || []).map(h => [String(h.cik), h]));
    const hr = HH.rows.map(r => { const sa = r.sh.map((v, i) => isNum(v) ? v * qa[i] : null), n = sa.length, ch = isNum(sa[n - 1]) && isNum(sa[n - 2]) ? sa[n - 1] - sa[n - 2] : null; return { ...r, sa, ch, chp: ch !== null && sa[n - 2] ? ch / sa[n - 2] : null, st: shareStreak(sa), x: top[r.cik] || {} }; });
    $('#instHoldT').innerHTML = tbl(['*Institution', 'Shares', 'Δ shares (qtr)', 'Δ %', `Trend (${esc(HH.qs[0])}–${esc(HH.qs[HH.qs.length - 1])})`, 'Streak', 'Value', '% of their portfolio', '% of company'],
      hr.map(h => tr([esc(h.nm || '') + (h.x.isNew ? ' <span class="tiny up">new</span>' : ''), fmt.big(h.sa[h.sa.length - 1]), `<b class="${cls(h.ch)}">${isNum(h.ch) ? (h.ch > 0 ? '+' : '') + fmt.big(h.ch) : '—'}</b>`, `<span class="${cls(h.chp)}">${isNum(h.chp) ? fmt.pct(h.chp, 1) : '—'}</span>`,
        { l: 1, h: sparkSVG(h.sa.map(v => isNum(v) ? v : null).filter(isNum), 100, 22) }, `<span class="${cls(h.st)}">${h.st ? (h.st > 0 ? '▲ ' : '▼ ') + Math.abs(h.st) + 'q' : '—'}</span>`, usdB(h.x.marketValue), fmt.w(h.x.weight), fmt.w(h.x.ownership)])));
  }
}
function coNews(t, R, el) {
  const item = n => `<div style="padding:7px 0;border-bottom:1px solid var(--line)"><a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a><div class="tiny muted">${esc(n.publisher || n.site || '')} · ${esc(String(n.publishedDate || '').slice(0, 16))}</div>${n.text ? `<div class="small muted" style="margin-top:2px">${esc(n.text)}</div>` : ''}</div>`;
  const forms = [...new Set((R.filings || []).map(f => f.formType))];
  el.innerHTML = `<div class="grid g2"><div class="card"><h2>News</h2>${(R.news || []).map(item).join('') || '<p class="muted small">No recent news.</p>'}</div>
    <div class="card"><h2>Press releases</h2>${(R.press || []).map(item).join('') || '<p class="muted small">None.</p>'}</div></div>
  <div class="card"><div class="row between"><h2>SEC filings · last 12 months</h2><select class="in" id="fForm"><option value="">All forms</option>${forms.map(f => `<option>${esc(f)}</option>`).join('')}</select></div><div id="fTbl"></div>
    <p class="tiny muted">10-K annual · 10-Q quarterly · 8-K events · 4 insider trades · DEF 14A proxy · 13G/13D 5%+ owners.</p></div>${srcLine(R)}`;
  const draw = () => { const f = $('#fForm').value; $('#fTbl').innerHTML = tbl(['Filed', '*Form', '*Links'], (R.filings || []).filter(x => !f || x.formType === f).map(x => tr([dshort(x.filingDate), L(`<b>${esc(x.formType)}</b>`), L(`<a href="${esc(x.link)}" target="_blank" rel="noopener">index</a>${x.finalLink ? ` · <a href="${esc(x.finalLink)}" target="_blank" rel="noopener">document</a>` : ''}`)])), 'No filings.'); };
  $('#fForm').onchange = draw; draw();
}
function fundResearch(t, R, body) {
  const i = R.info || {}, p = R.profile || {}, q = R.quote || {};
  const secs = (R.sectors || []).map(x => [esc(x.sector), N(fmp_pct(x.weightPercentage))]).filter(x => x[1]).sort((a, b) => b[1] - a[1]);
  const ctry = (R.countries || []).map(x => [esc(x.country), N(fmp_pct(x.weightPercentage))]).filter(x => x[1]).sort((a, b) => b[1] - a[1]).slice(0, 15);
  const kv = [['Fund family', esc(i.etfCompany || p.companyName || '—')], ['AUM', usdB(i.assetsUnderManagement)], ['Expense ratio', isNum(i.expenseRatio) ? i.expenseRatio.toFixed(2) + '%' : '—'], ['Holdings', i.holdingsCount ?? '—'], ['Inception', dshort(i.inceptionDate)],
    ['Asset class', esc(i.assetClass || '—')], ['NAV', fmt.p(i.nav)], ['Price', qspan(t, 'p')], ['Premium / discount', `<span data-prem>${'—'}</span>`], ['Avg daily volume', (() => { const v = i.avgVolume ?? q.avgVolume ?? q.volume, px = q.price ?? i.nav; if (!isNum(v)) return '—'; const dv = isNum(px) ? v * px : null; return `${v >= 1000 ? fmt.big(v) : Math.round(v).toLocaleString()} shares${isNum(dv) ? ` <span class="tiny muted">≈ ${usdB(dv)}/day</span>` : ''}${isNum(dv) && dv < 1e6 ? '<div class="tiny down" style="font-family:var(--sans)">Thinly traded — use limit orders</div>' : ''}`; })()], ['52-wk range (price)', isNum(q.yearLow) ? `${fmt.p(q.yearLow)} – ${fmt.p(q.yearHigh)}` : '—'], ['Domicile', esc(i.domicile || '—')], ['CUSIP', esc(i.securityCusip || p.cusip || '—')]];
  { const M = metaOf(t), A = M.assets || {};
    if (isNum(M.pe)) kv.push(['P/E (holdings)', fmt.x(M.pe, 1)], ['P/B', fmt.x(M.pb, 2)], ['P/S', fmt.x(M.ps, 2)], ['Wtd mkt cap', usdB(M.wMcap)], ['Median mkt cap', usdB(M.medMcap)], ['ROE', frac(M.roe)], ['Stats coverage', fmt.w(M.statsCov, 0)]);
    if (Object.keys(A).length) kv.push(['Stocks / bonds / cash', `${fmt.w(A.stockPosition || 0, 1)} / ${fmt.w(A.bondPosition || 0, 1)} / ${fmt.w(A.cashPosition || 0, 1)}`]);
    if (M.fiIssuers) kv.push(['Bond issuers', Object.entries(M.fiIssuers).slice(0, 3).map(([k, v]) => `${esc(k)} ${v.toFixed(0)}%`).join(', ')]);
    if (isNum(M.beta3y)) kv.push(['Beta (3Y vs SPY)', fmt.x(M.beta3y, 2)]);
    if (M.category) kv.push(['Category', esc(M.category)]); }
  body.innerHTML = `<div class="card" style="margin-top:12px"><h2>Fund facts</h2><div class="kv">${kv.map(([k, v]) => `<div>${k}<b>${v}</b></div>`).join('')}</div>${i.website ? `<p class="small" style="margin-top:8px"><a href="${esc(i.website)}" target="_blank" rel="noopener">${esc(i.website)}</a></p>` : ''}</div>
  <div class="card chartcard"><h2>Price, 1 year</h2><div class="chartbox" id="coPx" style="height:240px"></div></div>
  <div class="grid g2"><div class="card"><h2>Sectors</h2>${secs.length ? hbars(secs, v => fmt.w(v, 1)) : '<p class="muted small">Not reported.</p>'}</div><div class="card"><h2>Countries</h2>${ctry.length ? hbars(ctry, v => fmt.w(v, 1)) : '<p class="muted small">Not reported.</p>'}</div></div>
  ${(i.description || p.description) ? `<div class="card"><h2>About</h2><p class="small" style="line-height:1.55">${esc(i.description || p.description)}</p></div>` : ''}
  <div class="card"><h2>News</h2>${(R.news || []).map(n => `<div style="padding:7px 0;border-bottom:1px solid var(--line)"><a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a><div class="tiny muted">${esc(n.publisher || '')} · ${esc(String(n.publishedDate || '').slice(0, 16))}</div></div>`).join('') || '<p class="muted small">No recent news.</p>'}</div>
  <p class="small"><a href="#/funds/${encodeURIComponent(t)}">Full holdings, overlap and change history on the fund page →</a></p>${srcLine(R)}`;
  coPriceChart(t, $('#coPx'));
  Q.get(t).then(qq => { const el = $('[data-prem]'); if (el && qq && isNum(qq.p) && isNum(i.nav) && i.nav) { const v = qq.p / i.nav - 1; el.innerHTML = `<span class="${cls(v)}">${fmt.pct(v, 2)}</span>`; } });
}
const fmp_pct = v => typeof v === 'string' ? parseFloat(v.replace('%', '')) : v;
/* compact company card on the chart page */
async function coSummary(t, el) {
  const R = await researchOf(t, 'stock');
  if (!R || R.kind !== 'stock') return companyPanel(t, el);
  const p = R.profile || {}, ra = R.ratios || {}, pt = R.target || {}, gc = R.gradesCons || {}, sc = R.scores || {}, q = R.quote || {};
  const nx = (R.earnings || []).filter(r => r.epsActual == null && r.date >= ymd(new Date())).sort((a, b) => String(a.date).localeCompare(String(b.date)))[0];
  el.innerHTML = `<div class="kv">${[['Sector', esc(p.sector || '—')], ['Market cap', usdB(q.marketCap ?? p.marketCap)], ['P/E (ttm)', fmt.x(ra.priceToEarningsRatioTTM, 1)], ['Dividend yield', frac(ra.dividendYieldTTM, 2)], ['Net margin', frac(ra.netProfitMarginTTM)],
    ['Target (consensus)', fmt.p(N(pt.targetConsensus))], ['Ratings', esc(gc.consensus || '—')], ['Altman Z / Piotroski', `${fmt.x(sc.altmanZScore, 1)} / ${sc.piotroskiScore ?? '—'}`], ['Next earnings', nx ? dshort(nx.date) : '—']].map(([k, v]) => `<div>${k}<b>${v}</b></div>`).join('')}</div>
    <p style="margin-top:10px"><a class="btn sm pri" href="#/company/${encodeURIComponent(t)}">Full company research →</a></p>`;
}

/* ======================= MARKET PULSE ======================= */
async function pulseLive(robot) {
  const [g, l, a] = await Promise.all(['biggest-gainers', 'biggest-losers', 'most-actives'].map(e => FMPX.get(e, {}, 60e3)));
  const syms = ['commodities', 'fx', 'crypto', 'indexes'].flatMap(k => (robot[k] || []).map(x => x.symbol));
  const qs = {};
  for (let i = 0; i < syms.length; i += 100) (await FMPX.get('batch-quote', { symbols: syms.slice(i, i + 100).join(',') }, 30e3) || []).forEach(r => { if (r && r.symbol) qs[r.symbol] = r; });
  const upd = arr => (arr || []).map(x => qs[x.symbol] ? { ...x, ...Object.fromEntries(Object.entries(qs[x.symbol]).filter(([k, v]) => v != null && k !== 'name')) } : x);
  const mv = r => r && r.length ? r.map(x => ({ symbol: x.symbol, name: x.name, price: x.price, change: x.change, changesPercentage: x.changesPercentage, exchange: x.exchange })) : null;
  return { ...robot, gainers: mv(g) || robot.gainers, losers: mv(l) || robot.losers, actives: mv(a) || robot.actives, commodities: upd(robot.commodities), fx: upd(robot.fx), crypto: upd(robot.crypto), indexes: upd(robot.indexes), at: new Date().toISOString(), src: 'FMP (live)' };
}
const COMM_GRP = [['Energy', /crude|brent|oil|gas|gasoline|heating/i], ['Metals', /gold|silver|copper|platinum|palladium|alumin/i], ['Grains & oilseeds', /corn|wheat|soy|oat|rice|canola/i], ['Softs', /coffee|cocoa|sugar|cotton|orange|lumber/i], ['Livestock', /cattle|hog|pork|milk/i], ['Index & rates', /s&p|nasdaq|dow|russell|treasury|note|bond|dollar|vix|e-mini|mini/i]];
const US_IDX = new Set(['^GSPC', '^DJI', '^IXIC', '^NDX', '^RUT', '^VIX']);
async function vPulse() { return vMarkets(); }   // Market pulse now lives on the Markets page
async function pulseSection() {   // renders into #puBody (Markets page); expects #puAt / #puRef in the page header
  const draw = async live => {
    const robot = await dataFile('data/market/pulse.json');
    if (!robot) { $('#puBody').innerHTML = '<div class="notice">The market pulse appears after the data robot\'s next 15-minute run with your FMP key.</div>'; return; }
    const P = live && FMPX.on() ? await pulseLive(robot) : robot;
    await futYieldPrep();
    const SX = await dataFile('data/market/sectors.json') || {};
    PU_RET = await dataFile('data/market/returns.json');
    if (!$('#puBody')) return;
    if ($('#puAt')) $('#puAt').textContent = `${P.src || 'FMP'} · ${new Date(P.at).toLocaleString()}`;
    const mS = LS.get('dmwp:pulse', { mv: 'gainers', min: 5, per: '1D', reg: 'Americas' });
    $('#puBody').innerHTML = `<div class="card"><div class="row between"><h2>International indexes</h2><div class="row">${segHTML('puReg', [['Americas', 'Americas ex-U.S.'], ['Europe', 'Europe'], ['Asia-Pacific', 'Asia-Pacific']], mS.reg)}${segHTML('puMode', [['ret', 'Returns 1D–10Y'], ['tech', '50D / 200D / 52-wk']], LS.get('dmwp:pumode', 'ret'))}</div></div><div id="puIdx"></div></div>
    <div class="grid g2"><div class="card"><div class="row between"><h2>Movers</h2><div class="row">${segHTML('puMv', [['gainers', 'Gainers'], ['losers', 'Losers'], ['actives', 'Most active']], mS.mv)}<select class="in" id="puMin">${[[0, 'All prices'], [1, '≥ $1'], [5, '≥ $5'], [10, '≥ $10'], [20, '≥ $20']].map(([v, l]) => `<option value="${v}" ${+mS.min === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div><div id="puMvT"></div></div>
      <div class="card"><div class="row between"><h2>Sectors</h2>${segHTML('puPer', [['1D', '1D'], ['1W', '1W'], ['1M', '1M'], ['3M', '3M'], ['YTD', 'YTD'], ['1Y', '1Y']], mS.per)}</div><div id="puSec"></div></div></div>
    <div class="card chartcard"><h2>Sector ETFs, total return</h2><div class="chartbox" id="puSecCh" style="height:300px"></div></div>
    <div class="card"><h2>Daily sector breadth <span class="tiny muted">average % move of each sector's stocks, last 10 sessions (FMP)</span></h2><div id="puHeat"></div></div>
    <div class="card"><div class="row between"><h2>Industries <span class="tiny muted">${esc(SX.date || '')}</span></h2><input class="in" id="puInd" placeholder="Filter industries" style="width:200px"></div><div id="puIndT" style="max-height:420px;overflow:auto"></div></div>
    <div class="card"><h2>Commodities</h2><div id="puCom"></div></div>
    <div class="card"><h2>Currencies</h2>${qTable(P.fx, 4)}</div><div class="card"><h2>Crypto</h2>${qTable(P.crypto, 2)}</div>
    <p class="tiny muted">Returns are price returns (indexes, commodities, currencies and crypto pay no dividends to reinvest), from FMP daily closes measured to the latest price; *3Y, 5Y and 10Y are annualized. Movers cover the whole U.S. market (FMP). Industry moves are FMP's average daily change across each industry's stocks.</p>`;
    const drawIdx = r => { mS.reg = r; LS.set('dmwp:pulse', mS); $('#puIdx').innerHTML = qTable((P.indexes || []).filter(x => x.region === r && !US_IDX.has(x.symbol)), 2, true); };
    const drawMv = () => { const rows = (P[mS.mv] || []).filter(x => (x.price || 0) >= +mS.min).slice(0, 25); $('#puMvT').innerHTML = tbl(['Ticker', 'Price', 'Chg', '%'], rows.map(x => tr([`${coLink(x.symbol)}<div class="tiny muted" style="max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(x.name || '')}</div>`, fmt.p(x.price), `<span class="${cls(x.change)}">${fmt.pp(x.change)}</span>`, `<b class="${cls(x.changesPercentage)}">${pctS(x.changesPercentage)}</b>`]))); };
    const ETF = { 'Technology': 'XLK', 'Communication Services': 'XLC', 'Consumer Cyclical': 'XLY', 'Financial Services': 'XLF', 'Healthcare': 'XLV', 'Industrials': 'XLI', 'Consumer Defensive': 'XLP', 'Energy': 'XLE', 'Basic Materials': 'XLB', 'Utilities': 'XLU', 'Real Estate': 'XLRE' };
    const PK = { '1W': 'w1', '1M': 'm1', '3M': 'm3', 'YTD': 'ytd', '1Y': 'y1' };
    const names = [...new Set([...(SX.snapshot || []), ...(P.sectors || [])].map(x => x.sector))];
    const drawSec = async per => {
      mS.per = per; LS.set('dmwp:pulse', mS);
      let rows;
      if (per === '1D') rows = names.map(n => { const live = (P.sectors || []).find(x => x.sector === n), s0 = (SX.snapshot || []).find(x => x.sector === n); return [n, (live || s0 || {}).chg]; });
      else rows = await Promise.all(names.map(async n => { const st = ETF[n] ? await tickerStats(ETF[n]) : null; return [n, st && isNum(st[PK[per]]) ? st[PK[per]] * 100 : null]; }));
      rows.sort((a, b) => (b[1] ?? -1e9) - (a[1] ?? -1e9));
      if (!$('#puSec')) return;
      $('#puSec').innerHTML = hbars(rows.map(([n, v]) => [`${esc(n)}<div class="tiny muted">${per === '1D' ? '' : esc(ETF[n] || '') + ' · '}P/E ${fmt.x((SX.pe || {})[n], 0)}</div>`, v])) +
        `<p class="tiny muted">${per === '1D' ? 'Average move of all U.S. stocks in each sector today (FMP, equal-weighted).' : 'Total return of the SPDR sector ETF (cap-weighted, the standard sector yardstick).'} P/E is FMP's sector average.</p>`;
      const pick = per === '1D' || per === '1W' ? 5 : per === '1M' ? 21 : per === '3M' ? 63 : per === 'YTD' ? 'ytd' : 252;
      const ser = [];
      for (const [i, n] of names.entries()) {
        const s = ETF[n] ? await prices(ETF[n]) : null; if (!s) continue;
        const i0 = pick === 'ytd' ? Math.max(0, s.d.findIndex(d => d >= s.d[s.d.length - 1].slice(0, 4) + '-01-01') - 1) : Math.max(0, s.d.length - 1 - pick);
        ser.push({ name: ETF[n] + ' ' + n, color: RPAL[i % RPAL.length], type: 'line', x: s.d.slice(i0), y: s.ac.slice(i0) });
      }
      if (ser.length && $('#puSecCh')) { const x = ser[0].x; new Chart($('#puSecCh')).set({ x, series: ser.map(z => ({ ...z, y: x.map(d => { const k = z.x.indexOf(d); return k >= 0 ? z.y[k] : null; }) })), pct: true, endLabels: true }); }
    };
    const drawHeat = () => {
      const H = SX.hist || {}, ds = [...new Set(Object.values(H).flatMap(h => h.map(x => x[0])))].sort().slice(-10);
      if (!ds.length || !$('#puHeat')) return;
      $('#puHeat').innerHTML = `<div class="tbl-wrap"><table class="t"><tr><th class="l">Sector</th>${ds.map(d => `<th>${esc(d.slice(5))}</th>`).join('')}</tr>${names.map(n => { const m = Object.fromEntries(H[n] || []); return `<tr><td class="txt l">${esc(n)}</td>${ds.map(d => `<td style="${heat(isNum(m[d]) ? m[d] / 100 : null, 0.02)}">${isNum(m[d]) ? m[d].toFixed(1) : '—'}</td>`).join('')}</tr>`; }).join('')}</table></div>`;
    };
    const drawInd = () => { const f = $('#puInd').value.trim().toLowerCase(); $('#puIndT').innerHTML = tbl(['*Industry', 'Day', 'P/E'], (SX.industries || []).filter(x => !f || x.industry.toLowerCase().includes(f)).map(x => tr([esc(x.industry), `<b class="${cls(x.chg)}">${pctS(x.chg)}</b>`, fmt.x((SX.industryPe || {})[x.industry], 1)]))); };
    const com = P.commodities || [];
    const grp = x => (COMM_GRP.find(([, re]) => re.test(x.name || x.symbol)) || ['Other'])[0];
    $('#puCom').innerHTML = [...COMM_GRP.map(g => g[0]), 'Other'].map(g => { const rows = com.filter(x => grp(x) === g); return rows.length ? `<h3>${g}</h3>${qTable(rows, 2)}` : ''; }).join('');
    wireSeg('puReg', drawIdx); wireSeg('puMv', k => { mS.mv = k; LS.set('dmwp:pulse', mS); drawMv(); }); $('#puMin').onchange = () => { mS.min = +$('#puMin').value; LS.set('dmwp:pulse', mS); drawMv(); };
    wireSeg('puPer', drawSec); $('#puInd').oninput = drawInd;
    wireSeg('puMode', k => { LS.set('dmwp:pumode', k); draw(live); });
    drawIdx(mS.reg); drawMv(); drawSec(mS.per); drawHeat(); drawInd();
  };
  if ($('#puRef')) $('#puRef').onclick = () => { draw(true); if (typeof QW !== 'undefined') QW.tick(); };
  return draw(FMPX.on());
}
let PU_RET = null;     // data/market/returns.json -> starting closes per period
const PU_COLS = [['w1', '1W'], ['m1', '1M'], ['m3', '3M'], ['ytd', 'YTD'], ['y1', '1Y'], ['y3', '3Y*'], ['y5', '5Y*'], ['y10', '10Y*']];
function qTable(rows, d = 2, link = false) {
  const mode = LS.get('dmwp:pumode', 'ret'), B = (PU_RET && PU_RET.base) || {};
  const nameCell = x => { const pcv = isNum(x.previousClose) ? x.previousClose : isNum(x.change) ? x.price - x.change : null, fy = rateFutKey(x.symbol) ? futYield(x.symbol, x.price, pcv, x.timestamp) : null;
    return `${link && /^\^(GSPC|DJI|IXIC|NDX|RUT|VIX)$/.test(x.symbol) ? tkLink(x.symbol) : `<b>${esc(x.symbol)}</b>`} <span class="muted small">${esc(String(x.name || '').slice(0, 30))}</span>${fy ? `<div>${futYieldHTML(fy, true)} <span class="tiny muted">${esc(fy.lab)}</span></div>` : ''}`; };
  const pc1 = x => isNum(x.changePercentage) ? x.changePercentage : (isNum(x.change) && x.price - x.change ? x.change / (x.price - x.change) * 100 : null);
  if (mode === 'ret') {
    return tbl(['*Name', 'Last', '1D', ...PU_COLS.map(c => c[1])], (rows || []).map(x => {
      const b = B[x.symbol] || {}, v1 = pc1(x);
      return tr([nameCell(x), fmt.p(x.price, d), `<b class="${cls(v1)}">${pctS(v1)}</b>`, ...PU_COLS.map(([k]) => {
        const s = b[k]; if (!isNum(s) || !s || !isNum(x.price)) return '<span class="muted">—</span>';
        let r = x.price / s - 1; const yrs = { y3: 3, y5: 5, y10: 10 }[k]; if (yrs) r = Math.pow(1 + r, 1 / yrs) - 1;
        return `<span class="${cls(r)}" style="${heat(r, yrs ? 0.2 : 0.25)}">${fmt.pct(r, 1)}</span>`; })]);
    }), 'No data yet.');
  }
  return tbl(['*Name', 'Last', 'Chg', '%', '50D', '200D', '52-wk range'], (rows || []).map(x => {
    const pos = isNum(x.yearLow) && x.yearHigh > x.yearLow ? (x.price - x.yearLow) / (x.yearHigh - x.yearLow) : null;
    const chg = x.change, pc = pc1(x);
    return tr([nameCell(x), fmt.p(x.price, d), `<span class="${cls(chg)}">${isNum(chg) ? (chg > 0 ? '+' : '') + chg.toFixed(d) : '—'}</span>`, `<b class="${cls(pc)}">${pctS(pc)}</b>`,
      isNum(x.priceAvg50) ? `<span class="${cls(x.price - x.priceAvg50)}">${fmt.pct(x.price / x.priceAvg50 - 1, 1)}</span>` : '—', isNum(x.priceAvg200) ? `<span class="${cls(x.price - x.priceAvg200)}">${fmt.pct(x.price / x.priceAvg200 - 1, 1)}</span>` : '—',
      isNum(pos) ? `<span style="display:inline-block;width:70px;height:6px;background:var(--panel2);border-radius:3px;position:relative;vertical-align:middle"><span style="position:absolute;left:${Math.max(0, Math.min(100, pos * 100))}%;top:-2px;width:3px;height:10px;background:var(--accent)"></span></span>` : '—']);
  }), 'No data yet.');
}

/* ======================= ECONOMY ======================= */
async function vEconomy() {
  main().innerHTML = `<h1>Economy</h1><div id="ecBody"><p class="muted small">Loading…</p></div>`;
  const [E, Y, C] = await Promise.all([dataFile('data/macro/econ.json'), yields(), dataFile('data/calendar.json')]);
  if (!$('#ecBody')) return;
  if (!E) { $('#ecBody').innerHTML = '<div class="notice">Economic data appears after the next daily robot run with your FMP key.</div>'; return; }
  const S = { ...(E.series || {}) };
  // derived: CPI year over year
  if (S.CPI && S.CPI.d.length > 13) {   // year-over-year; a missing month a year back (e.g. Oct 2025, no release during the shutdown) is interpolated from its neighbours
    const d = S.CPI.d, v = S.CPI.v, t = d.map(x => Date.parse(x));
    const at = ms => { let j = t.findIndex(x => x >= ms); if (j < 0) return null; if (t[j] === ms) return v[j]; if (j === 0 || ms - t[j - 1] > 75 * 864e5 || t[j] - ms > 75 * 864e5) return null; const f = (ms - t[j - 1]) / (t[j] - t[j - 1]); return v[j - 1] * Math.pow(v[j] / v[j - 1], f); };
    const pts = d.map((x, i) => { const b = at(Date.parse(String(+x.slice(0, 4) - 1) + x.slice(4))); return isNum(b) ? [x, +((v[i] / b - 1) * 100).toFixed(3)] : null; }).filter(Boolean);
    if (pts.length) S.CPIyoy = { d: pts.map(p => p[0]), v: pts.map(p => p[1]), label: 'CPI, year over year', unit: '%', grp: 'Inflation' }; }
  const order = ['Growth', 'Jobs', 'Inflation', 'Rates', 'Consumer', 'Housing', 'Risk'];
  const fv = (v, u) => !isNum(v) ? '—' : u === '%' ? v.toFixed(2) + '%' : u === '$bn' ? '$' + fmt.big(v * 1e9) : u === '$m' ? '$' + fmt.big(v * 1e6) : u === 'thousands' ? fmt.big(v * 1e3) : u === '$' ? '$' + Math.round(v).toLocaleString() : Math.abs(v) >= 1e4 ? fmt.big(v) : v.toFixed(1);
  const card = (k, s) => { const n = s.v.length, last = s.v[n - 1], prev = s.v[n - 2]; const ch = s.unit === '%' ? last - prev : prev ? last / prev - 1 : null;
    return `<div class="tile" data-k="${esc(k)}"><div class="row between"><b class="small">${esc(s.label)}</b><span class="tiny muted">${dshort(s.d[n - 1])}</span></div><div class="p">${fv(last, s.unit)}</div><div class="small ${cls(ch)}">${isNum(ch) ? (s.unit === '%' ? (ch > 0 ? '+' : '') + ch.toFixed(2) + ' pts' : fmt.pct(ch, 1)) + ' vs prior' : ''}</div><div>${sparkSVG(s.v.slice(-60), 150, 26)}</div></div>`; };
  const yc = Y && Y.d && Y.d.length ? Y : null;
  const ycRow = i => yc.tenors.map(t => yc.s[t][i]);
  const back = days => { const target = ymd(new Date(new Date(yc.d[yc.d.length - 1]) - days * 864e5)); let i = yc.d.length - 1; while (i > 0 && yc.d[i] > target) i--; return i; };
  const ev = (C && C.economic) || [];
  const erp = E.erp;
  const erpCard = erp ? `<div class="card"><h2>Equity risk premium (U.S.)</h2><div class="kv"><div>Total equity risk premium<b>${fmt.w(erp.totalEquityRiskPremium)}</b></div><div>Country risk premium<b>${fmt.w(erp.countryRiskPremium)}</b></div></div><p class="tiny muted">Expected stock return above the risk-free rate (FMP, Damodaran method).</p></div>` : '';
  $('#ecBody').innerHTML = `<div class="card chartcard"><div class="row between"><h2 id="ecTitle">—</h2>${segHTML('ecRng', [['2', '2Y'], ['5', '5Y'], ['10', '10Y'], ['30', 'Max']], LS.get('dmwp:ecrng', '10'))}</div><div class="chartbox" id="ecCh" style="height:300px"></div><p class="tiny muted" id="ecNote"></p></div>
    ${order.map(g => { const ks = Object.keys(S).filter(k => S[k].grp === g && S[k].v && S[k].v.length); return ks.length ? `<h2 style="margin:16px 0 8px">${g}</h2><div class="tiles">${ks.map(k => card(k, S[k])).join('')}</div>` : ''; }).join('')}
    ${yc ? `<div class="grid g2" style="margin-top:14px"><div class="card chartcard"><h2>Treasury yield curve</h2>${yieldCurveSVG(yc)}</div><div class="card chartcard"><h2>Curve spreads</h2><div class="chartbox" id="ecSpr" style="height:260px"></div><p class="tiny" style="color:#5B6474">Below zero = inverted curve, historically an early recession warning.</p></div></div>
      <div class="grid g2"><div class="card"><h2>Yields by maturity</h2>${tbl(['*Tenor', 'Now', '1M ago', '1Y ago', 'Δ 1Y'], yc.tenors.map((t, j) => { const a = ycRow(yc.d.length - 1)[j], b = ycRow(back(30))[j], c = ycRow(back(365))[j]; return tr([t, fmt.x(a), fmt.x(b), fmt.x(c), `<span class="${cls(a - c)}">${isNum(a) && isNum(c) ? ((a - c) * 100 > 0 ? '+' : '') + ((a - c) * 100).toFixed(0) + ' bp' : '—'}</span>`]); }))}<p class="tiny muted">As of ${dshort(yc.d[yc.d.length - 1])} · ${esc(yc.src || 'FRED')}</p></div>${erp ? erpCard : '<div></div>'}</div>` : ''}
    ${!yc && erp ? erpCard : ''}
    <div class="card"><h2>Economic calendar <span class="tiny muted">U.S., high &amp; medium impact</span></h2>${econCal(ev)}<p class="small"><a href="#/calendar">All calendars →</a></p></div>
    <p class="tiny muted">Source: FMP economic indicators (from the Fed, BLS, BEA and Census) · updated ${esc(new Date(E.at).toLocaleString())}.</p>`;
  let cur = LS.get('dmwp:eck', 'unemploymentRate'); if (!S[cur]) cur = Object.keys(S)[0];
  const drawE = () => {
    const s = S[cur]; if (!s) return; const yrs = +LS.get('dmwp:ecrng', '10'); const from = String(new Date().getFullYear() - yrs) + ymd(new Date()).slice(4);
    const i0 = Math.max(0, s.d.findIndex(d => d >= from)); $('#ecTitle').textContent = s.label;
    new Chart($('#ecCh')).set({ x: s.d.slice(i0), series: [{ name: s.label, y: s.v.slice(i0), type: 'area' }], yfmt: v => fv(v, s.unit), endLabels: true });
    $('#ecNote').textContent = `${s.d.length} observations since ${s.d[0]} · tap any tile to chart it`;
    $$('.tiles .tile[data-k]').forEach(t => t.style.borderColor = t.dataset.k === cur ? 'var(--accent)' : '');
  };
  $$('.tiles .tile[data-k]').forEach(t => t.onclick = () => { cur = t.dataset.k; LS.set('dmwp:eck', cur); drawE(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
  wireSeg('ecRng', k => { LS.set('dmwp:ecrng', k); drawE(); }); drawE();
  if (yc && $('#ecSpr')) { const ix = t => yc.tenors.indexOf(t); const sp = (a, b) => yc.d.map((_, i) => isNum(yc.s[a][i]) && isNum(yc.s[b][i]) ? +(yc.s[a][i] - yc.s[b][i]).toFixed(3) : null); if (ix('10Y') >= 0 && ix('2Y') >= 0) new Chart($('#ecSpr')).set({ x: yc.d, series: [{ name: '10Y − 2Y', y: sp('10Y', '2Y'), type: 'line', color: RPAL[0] }, ...(ix('3M') >= 0 ? [{ name: '10Y − 3M', y: sp('10Y', '3M'), type: 'line', color: RPAL[1] }] : [])], yfmt: v => v.toFixed(2), zero: true, endLabels: true }); }
}
function econCal(ev) {
  if (!ev.length) return '<p class="muted small">No releases on file.</p>';
  const etTime = e => esc(new Date(String(e.date).replace(' ', 'T') + 'Z').toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' }));
  if (LS.get('dmwp:calflat', false)) return tbl(['Date', 'Time (ET)', '*Release', '*Impact', 'Prior', 'Forecast', 'Actual'], ev.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).map(e => tr([dshort(e.date), etTime(e), L(esc(e.event)), L(`<span class="${e.impact === 'High' ? 'down' : 'muted'}">${esc(e.impact)}</span>`), fmt.x(e.previous), fmt.x(e.estimate), e.actual != null ? `<b>${fmt.x(e.actual)}</b>` : '—'])));
  const by = {}; ev.forEach(e => (by[String(e.date).slice(0, 10)] = by[String(e.date).slice(0, 10)] || []).push(e));
  return Object.keys(by).sort().map(d => `<h3 style="margin:10px 0 4px">${new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</h3>${tbl(['Time (ET)', '*Release', '*Impact', 'Prior', 'Forecast', 'Actual'], by[d].map(e => tr([esc(new Date(String(e.date).replace(' ', 'T') + 'Z').toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })), L(esc(e.event)), L(`<span class="${e.impact === 'High' ? 'down' : 'muted'}">${esc(e.impact)}</span>`), fmt.x(e.previous), fmt.x(e.estimate), e.actual != null ? `<b>${fmt.x(e.actual)}</b>` : '—'])))}`).join('');
}

/* ======================= CALENDARS ======================= */
async function vCalendar() {
  main().innerHTML = `<h1>Calendars</h1><div id="caBody"><p class="muted small">Loading…</p></div>`;
  const C = await dataFile('data/calendar.json');
  if (!$('#caBody')) return;
  if (!C) { $('#caBody').innerHTML = '<div class="notice">Calendars appear after the next daily robot run with your FMP key.</div>'; return; }
  const tab = LS.get('dmwp:caltab', 'earn');
  $('#caBody').innerHTML = `<div class="row between" style="margin-bottom:10px"><div class="row">${segHTML('caTab', [['earn', 'Earnings'], ['div', 'Dividends'], ['eco', 'Economic'], ['ipo', 'IPOs'], ['spl', 'Splits']], tab)}${segHTML('caFlat', [['0', 'By day'], ['1', 'One table']], LS.get('dmwp:calflat', false) ? '1' : '0')}</div><span class="tiny muted">Updated ${esc(new Date(C.at).toLocaleString())}</span></div><div id="caOut"></div>`;
  const cut = ymd(new Date(Date.now() - 3 * 864e5));
  const byDate = (rows, key, render, head) => {
    rows = rows.filter(r => String(r[key]).slice(0, 10) >= cut);
    if (LS.get('dmwp:calflat', false)) {   // one sortable / exportable table with a date column
      const srt = rows.slice().sort((a, b) => String(a[key]).localeCompare(String(b[key])));
      return srt.length ? tbl(['Date', ...head], srt.map(r => render(r).replace('<tr><td class="txt l">', `<tr><td class="txt l">${dshort(r[key])}</td><td class="txt l">`))) : '<p class="muted small">Nothing scheduled.</p>';
    }
    const by = {}; rows.forEach(r => (by[String(r[key]).slice(0, 10)] = by[String(r[key]).slice(0, 10)] || []).push(r)); const ks = Object.keys(by).sort(); return ks.length ? ks.map(d => `<h3 style="margin:12px 0 4px">${new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}${d === ymd(new Date()) ? ' <span class="tiny up">today</span>' : ''}</h3>${tbl(head, by[d].map(render))}`).join('') : '<p class="muted small">Nothing scheduled.</p>'; };
  const show = k => {
    LS.set('dmwp:caltab', k); const out = $('#caOut');
    if (k === 'earn') {
      const sub = LS.get('dmwp:calearn', 'mine');
      out.innerHTML = `<div class="card"><div class="row between">${segHTML('caE', [['mine', 'My tickers'], ['funds', 'Inside my funds'], ['big', 'All large caps ($10B+)']], sub)}<span class="tiny muted">"Inside my funds" = stocks that are 1%+ of a fund you track</span></div><div id="caEo"></div></div>`;
      const d = s => { LS.set('dmwp:calearn', s); const rows = s === 'mine' ? (C.earnings || []).filter(r => r.mine) : s === 'funds' ? (C.earnings || []).filter(r => !r.mine && (r.via || []).length) : (C.earningsAll || []);
        $('#caEo').innerHTML = byDate(rows, 'date', r => tr([coLink(r.symbol) + ` <span class="muted small">${esc((nameOf(r.symbol) || '').slice(0, 28))}</span>`, fmt.p(r.epsEstimated), fmt.big(r.revenueEstimated), r.mcap ? usdB(r.mcap) : '', L(esc((r.via || []).join(', ')))]), ['Company', 'EPS est.', 'Revenue est.', 'Mkt cap', '*In funds']); };
      wireSeg('caE', d); d(sub);
    } else if (k === 'div') out.innerHTML = `<div class="card">${byDate(C.dividends || [], 'date', r => tr([tkLink(r.symbol) + ` <span class="muted small">${esc((nameOf(r.symbol) || '').slice(0, 28))}</span>`, fmt.p(r.dividend, 4), isNum(r.yield) ? fmt.w(r.yield) : '—', dshort(r.recordDate), dshort(r.paymentDate), L(esc(r.frequency || ''))]), ['Ex-dividend', 'Amount', 'Yield', 'Record', 'Pay', '*Frequency'])}<p class="tiny muted">Grouped by ex-dividend date — own it the day before to get paid. Your tickers only.</p></div>`;
    else if (k === 'eco') out.innerHTML = `<div class="card">${econCal(C.economic || [])}</div>`;
    else if (k === 'ipo') out.innerHTML = `<div class="card">${byDate(C.ipos || [], 'date', r => tr([`<b>${esc(r.symbol)}</b> <span class="muted small">${esc(r.company || '')}</span>`, L(esc(r.exchange || '')), L(esc(r.actions || '')), fmt.big(r.shares), L(esc(r.priceRange || '—')), usdB(r.marketCap)]), ['Company', '*Exchange', '*Status', 'Shares', '*Price range', 'Mkt cap'])}</div>`;
    else out.innerHTML = `<div class="card">${byDate((C.splits || []).slice().sort((a, b) => (b.mine ? 1 : 0) - (a.mine ? 1 : 0)), 'date', r => tr([coLink(r.symbol) + (r.mine ? ' <span class="tiny up">yours</span>' : ''), `${r.numerator} : ${r.denominator}`, L(r.numerator > r.denominator ? 'Forward split' : 'Reverse split')]), ['Ticker', 'Ratio', '*Kind'])}</div>`;
  };
  wireSeg('caTab', show); wireSeg('caFlat', k => { LS.set('dmwp:calflat', k === '1'); show(LS.get('dmwp:caltab', 'earn')); }); show(tab);
}

/* ======================= SCREENER ======================= */
const SCR_COLS = [['t', 'Ticker'], ['nm', 'Name'], ['sector', 'Sector'], ['industry', 'Industry'], ['mcap', 'Mkt cap'], ['px', 'Price'], ['yld', 'Div yield'], ['beta', 'Beta'], ['avgVol', 'Avg volume (sh)']];
async function vScreener() {
  main().innerHTML = `<h1>Screener</h1><div id="scBody"><p class="muted small">Loading…</p></div>`;
  const [S, IX] = await Promise.all([dataFile('data/market/screener.json'), dataFile('data/market/indexes.json')]);
  if (!$('#scBody')) return;
  if (!S) { $('#scBody').innerHTML = '<div class="notice">The screener appears after the next daily robot run with your FMP key.</div>'; return; }
  const ci = Object.fromEntries(S.cols.map((c, i) => [c, i]));
  const all = S.rows.map(r => { const o = Object.fromEntries(S.cols.map((c, i) => [c, r[i]])); o.yld = o.px && o.div ? o.div / o.px * 100 : null; return o; });
  const sets = { sp500: new Set((IX && IX.sp500 || []).map(r => r[0])), nasdaq100: new Set((IX && IX.nasdaq100 || []).map(r => r[0])), dow30: new Set((IX && IX.dow30 || []).map(r => r[0])) };
  const F = Object.assign({ u: 'stocks', sector: '', mcap: 0, yld: '', bmin: '', bmax: '', pmin: '', q: '', sort: 'mcap', dir: -1 }, LS.get('dmwp:scr', {}));
  const sectors = [...new Set(all.filter(r => r.type === 'S').map(r => r.sector).filter(Boolean))].sort();
  $('#scBody').innerHTML = `<div class="card"><div class="row" style="margin-bottom:10px">${segHTML('scU', [['stocks', 'All stocks'], ['sp500', 'S&P 500'], ['nasdaq100', 'Nasdaq-100'], ['dow30', 'Dow 30'], ['etf', 'ETFs'], ['fund', 'Mutual funds'], ['chg', 'S&P 500 changes']], F.u)}</div>
    <div class="row" id="scF"><input class="in" id="scQ" placeholder="Name / ticker / industry" value="${esc(F.q)}" style="width:190px">
      <select class="in" id="scSec"><option value="">All sectors</option>${sectors.map(s => `<option ${s === F.sector ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
      <select class="in" id="scCap">${[[0, 'Any size'], [300e6, '≥ $300M'], [2e9, '≥ $2B (mid+)'], [10e9, '≥ $10B (large)'], [200e9, '≥ $200B (mega)']].map(([v, l]) => `<option value="${v}" ${+F.mcap === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <input class="in" id="scY" type="number" step="0.1" placeholder="Min yield %" value="${esc(F.yld)}" style="width:110px"><input class="in" id="scB1" type="number" step="0.1" placeholder="Beta ≥" value="${esc(F.bmin)}" style="width:80px"><input class="in" id="scB2" type="number" step="0.1" placeholder="Beta ≤" value="${esc(F.bmax)}" style="width:80px"><input class="in" id="scP" type="number" placeholder="Price ≥" value="${esc(F.pmin)}" style="width:90px">
      <button class="btn sm" id="scReset">Reset</button><button class="btn sm" id="scCsv">⤓ CSV</button></div>
    <div class="row between" style="margin-top:8px"><span class="small muted" id="scN"></span><span class="tiny muted">Snapshot ${esc(new Date(S.at).toLocaleString())} · FMP</span></div><div id="scT" style="margin-top:6px"></div></div>`;
  let shown = 200, cur = [];
  const run = () => {
    LS.set('dmwp:scr', F);
    if (F.u === 'chg') { $('#scF').style.display = 'none'; $('#scN').textContent = ''; $('#scT').innerHTML = tbl(['Date', '*Added', '*Removed', '*Reason'], ((IX && IX.sp500Changes) || []).map(c => tr([dshort(c.date), L(c.addedTicker ? `${coLink(c.addedTicker)} <span class="muted small">${esc(c.addedSecurity || '')}</span>` : '—'), L(c.removedTicker ? `<b>${esc(c.removedTicker)}</b> <span class="muted small">${esc(c.removedSecurity || '')}</span>` : '—'), L(`<span class="small" style="white-space:normal">${esc(c.reason || '')}</span>`)]))); return; }
    $('#scF').style.display = '';
    const q = F.q.trim().toLowerCase();
    cur = all.filter(r => (F.u === 'etf' ? r.type === 'E' : F.u === 'fund' ? r.type === 'F' : r.type === 'S' && (F.u === 'stocks' || sets[F.u].has(r.t)))
      && (!F.sector || r.sector === F.sector) && (!+F.mcap || (r.mcap || 0) >= +F.mcap) && (F.yld === '' || (r.yld || 0) >= +F.yld)
      && (F.bmin === '' || (isNum(r.beta) && r.beta >= +F.bmin)) && (F.bmax === '' || (isNum(r.beta) && r.beta <= +F.bmax)) && (F.pmin === '' || (r.px || 0) >= +F.pmin)
      && (!q || `${r.t} ${r.nm} ${r.industry}`.toLowerCase().includes(q)));
    cur.sort((a, b) => { const x = a[F.sort], y = b[F.sort]; return (typeof x === 'string' || typeof y === 'string' ? String(x || '').localeCompare(String(y || '')) : (x ?? -Infinity) - (y ?? -Infinity)) * F.dir; });
    $('#scN').textContent = `${cur.length.toLocaleString()} match${cur.length === 1 ? '' : 'es'}`;
    $('#scT').innerHTML = `<div class="tbl-wrap"><table class="t"><tr>${SCR_COLS.map(([k, l], i) => `<th class="sort ${i < 4 ? 'l' : ''} ${['sector', 'industry'].includes(k) ? 'hide-sm' : ''}" data-k="${k}">${l}${F.sort === k ? (F.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr>
      ${cur.slice(0, shown).map(r => `<tr><td>${coLink(r.t)}</td><td class="txt l">${esc(String(r.nm || '').slice(0, 40))}</td><td class="txt l hide-sm">${esc(r.sector || '')}</td><td class="txt l hide-sm">${esc(String(r.industry || '').slice(0, 30))}</td><td>${usdB(r.mcap)}</td><td>${fmt.p(r.px)}</td><td>${isNum(r.yld) ? r.yld.toFixed(2) + '%' : '—'}</td><td>${fmt.x(r.beta)}</td><td>${fmt.big(r.avgVol)}</td></tr>`).join('')}</table></div>
      ${cur.length > shown ? `<p><button class="btn sm" id="scMore">Show ${Math.min(200, cur.length - shown)} more</button></p>` : ''}`;
    $$('#scT th.sort').forEach(th => th.onclick = () => { const k = th.dataset.k; if (F.sort === k) F.dir *= -1; else { F.sort = k; F.dir = ['t', 'nm', 'sector', 'industry'].includes(k) ? 1 : -1; } run(); });
    if ($('#scMore')) $('#scMore').onclick = () => { shown += 200; run(); };
  };
  wireSeg('scU', k => { F.u = k; shown = 200; run(); });
  const bind = (id, key) => { $('#' + id).oninput = debounce(() => { F[key] = $('#' + id).value; shown = 200; run(); }, 250); };
  bind('scQ', 'q'); bind('scY', 'yld'); bind('scB1', 'bmin'); bind('scB2', 'bmax'); bind('scP', 'pmin');
  $('#scSec').onchange = () => { F.sector = $('#scSec').value; run(); }; $('#scCap').onchange = () => { F.mcap = +$('#scCap').value; run(); };
  $('#scReset').onclick = () => { LS.set('dmwp:scr', { u: F.u }); vScreener(); };
  $('#scCsv').onclick = () => { const head = SCR_COLS.map(c => c[1]); const lines = [head.join(','), ...cur.map(r => SCR_COLS.map(([k]) => { const v = k === 'yld' && isNum(r.yld) ? r.yld.toFixed(3) : r[k]; return /[",]/.test(String(v ?? '')) ? `"${String(v).replace(/"/g, '""')}"` : (v ?? ''); }).join(','))]; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' })); a.download = `screener-${ymd(new Date())}.csv`; a.click(); };
  run();
}

/* ======================= 13F MANAGERS ======================= */
async function mgrLive(cik) {
  if (!FMPX.on()) return null;
  const dates = ((await FMPX.get('institutional-ownership/dates', { cik }, 3600e3)) || []).filter(r => r.year).sort((a, b) => b.date.localeCompare(a.date));
  if (!dates.length) return null;
  const ex = async (y, q) => {
    const rows = [], seen = new Set();
    for (let page = 0; page < 12; page++) {
      const got = (await FMPX.get('institutional-ownership/extract', { cik, year: y, quarter: q, page }, 3600e3)) || [];
      const fresh = got.filter(r => !seen.has(`${r.securityCusip}|${r.putCallShare}|${r.shares}`)); if (!fresh.length) break;
      fresh.forEach(r => { seen.add(`${r.securityCusip}|${r.putCallShare}|${r.shares}`); rows.push(r); }); if (got.length < 100) break;
    }
    const agg = new Map(); rows.forEach(r => { const k = `${r.securityCusip || r.nameOfIssuer}|${r.putCallShare || ''}`; const a = agg.get(k) || { t: r.symbol || '', nm: r.nameOfIssuer || '', pc: r.putCallShare || '', sh: 0, v: 0 }; a.sh += r.shares || 0; a.v += r.value || 0; agg.set(k, a); });
    return { agg, head: rows[0] || {} };
  };
  const [d0, d1] = dates;
  const [cur, old, perfRows, indRows] = await Promise.all([ex(d0.year, d0.quarter), d1 ? ex(d1.year, d1.quarter) : { agg: new Map() }, FMPX.get('institutional-ownership/holder-performance-summary', { cik }, 3600e3), FMPX.get('institutional-ownership/holder-industry-breakdown', { cik, year: d0.year, quarter: d0.quarter }, 3600e3)]);
  const tot = [...cur.agg.values()].reduce((a, x) => a + x.v, 0) || 1;
  const holdings = [...cur.agg.entries()].map(([k, a]) => { const o = old.agg.get(k); return { ...a, w: a.v / tot * 100, psh: o ? o.sh : 0, pv: o ? o.v : 0, st: !o ? 'NEW' : a.sh > o.sh * 1.001 ? 'ADD' : a.sh < o.sh * 0.999 ? 'TRIM' : 'SAME' }; }).sort((a, b) => b.v - a.v);
  const sold = [...old.agg.entries()].filter(([k]) => !cur.agg.has(k)).map(([, o]) => ({ ...o, st: 'SOLD' })).sort((a, b) => b.v - a.v);
  const perf = (perfRows || []).slice(0, 24).map(r => ({ d: r.date, mv: r.marketValue, n: r.portfolioSize, added: r.securitiesAdded, removed: r.securitiesRemoved, turn: r.turnover, perf: r.performancePercentage, hold: r.averageHoldingPeriod, hold10: r.averageHoldingPeriodTop10, name: r.investorName }));
  const counts = { NEW: 0, ADD: 0, TRIM: 0, SAME: 0, SOLD: sold.length }; holdings.forEach(h => counts[h.st]++);
  return { cik, name: (perf[0] && perf[0].name) || cik, label: (perf[0] && perf[0].name) || cik, q: d0.date, prevQ: d1 && d1.date, filingDate: cur.head.filingDate, link: cur.head.link, total: tot, n: holdings.length, holdings, sold, perf, counts,
    ind: (indRows || []).map(r => ({ ind: r.industryTitle, w: r.weight, lw: r.lastWeight })).sort((a, b) => (b.w || 0) - (a.w || 0)).slice(0, 25), live: true };
}
const MST = { NEW: ['New', 'up'], ADD: ['Added', 'up'], TRIM: ['Trimmed', 'down'], SOLD: ['Sold out', 'down'], SAME: ['Unchanged', 'muted'] };
function mgrDetail(M, el) {
  const stF = LS.get('dmwp:mgrst', 'all');
  const perf = (M.perf || []).slice().reverse();
  el.innerHTML = `<div class="row between"><div><h2 style="margin:0">${esc(M.label)}</h2><div class="tiny muted">${esc(M.name)} · CIK ${esc(M.cik)} · quarter ending ${dshort(M.q)} · filed ${dshort(M.filingDate)}${M.link ? ` · <a href="${esc(M.link)}" target="_blank" rel="noopener">SEC filing</a>` : ''}${M.live ? ' · live' : ''}</div></div></div>
    <div class="kv" style="margin-top:10px">${[['Reported value', usdB(M.total)], ['Positions', M.n], ['New', M.counts.NEW], ['Added to', M.counts.ADD], ['Trimmed', M.counts.TRIM], ['Sold out', M.counts.SOLD],
      ['Quarter performance', perf.length ? `<span class="${cls(perf[perf.length - 1].perf)}">${pctS(perf[perf.length - 1].perf)}</span>` : '—'], ['Turnover', perf.length && isNum(perf[perf.length - 1].turn) ? frac(perf[perf.length - 1].turn) : '—'], ['Avg holding period', perf.length && isNum(perf[perf.length - 1].hold) ? perf[perf.length - 1].hold + ' qtrs' : '—']].map(([k, v]) => `<div>${k}<b>${v}</b></div>`).join('')}</div>
    ${perf.length > 2 ? `<div class="chartcard" style="margin-top:12px;border-radius:10px;padding:8px"><div class="tiny" style="color:#5B6474">Reported 13F value by quarter</div><div id="mgrCh" style="height:200px"></div></div>` : ''}
    <div class="row between" style="margin-top:12px"><h3 style="margin:0">Positions</h3>${segHTML('mgrSt', [['all', 'All'], ['NEW', 'New'], ['ADD', 'Added'], ['TRIM', 'Trimmed'], ['SOLD', 'Sold out']], stF)}</div><div id="mgrTbl"></div>
    ${M.ind && M.ind.length ? `<h3>Industry mix</h3>${hbars(M.ind.slice(0, 15).map(r => [esc(String(r.ind || '').toLowerCase().replace(/\b\w/g, c => c.toUpperCase()).slice(0, 40)), r.w, isNum(r.lw) ? ` <span class="tiny muted">was ${r.lw.toFixed(1)}</span>` : '']), v => fmt.w(v, 1))}` : ''}
    <p class="tiny muted">13F filings list U.S.-listed long positions (plus options) as of quarter end, filed up to 45 days later — no shorts, cash, bonds or foreign holdings. Changes compare share counts with the prior quarter${M.prevQ ? ' (' + dshort(M.prevQ) + ')' : ''}. Performance and turnover are FMP's estimates.</p>`;
  const draw = st => {
    LS.set('dmwp:mgrst', st);
    const rows = st === 'SOLD' ? (M.sold || []) : (M.holdings || []).filter(h => st === 'all' || h.st === st);
    $('#mgrTbl').innerHTML = tbl(['Ticker', '*Company', 'Weight', 'Value', 'Shares', 'Change in shares', '*Status'], rows.slice(0, 200).map(h => { const ch = h.st === 'SOLD' ? -h.sh : h.sh - (h.psh || 0), pct = h.psh ? ch / h.psh : null;
      return tr([h.t ? coLink(h.t) : '—', L(esc(String(h.nm || '').slice(0, 34)) + (h.pc && h.pc !== 'Share' ? ` <span class="tiny muted">${esc(h.pc)}</span>` : '')), h.st === 'SOLD' ? '—' : fmt.w(h.w), usdB(h.st === 'SOLD' ? h.v : h.v), fmt.big(h.sh), h.st === 'NEW' ? '<span class="up">new</span>' : `<span class="${cls(ch)}">${ch ? (ch > 0 ? '+' : '') + fmt.big(ch) : '0'}${isNum(pct) && ch ? ` (${fmt.pct(pct, 0)})` : ''}</span>`, L(`<span class="${MST[h.st][1]}">${MST[h.st][0]}</span>`)]); }), 'Nothing in this group.');
  };
  wireSeg('mgrSt', draw); draw(stF);
  if ($('#mgrCh')) new Chart($('#mgrCh')).set({ x: perf.map(p => p.d), series: [{ name: 'Value', y: perf.map(p => p.mv), type: 'area' }], yfmt: v => '$' + fmt.big(v) });
}

/* ======================= INSIDERS & CONGRESS ======================= */
async function vSmart() {
  main().innerHTML = `<h1>Smart money</h1><p class="small muted" style="margin:-6px 0 10px">Active ETF managers (daily), insiders (Form 4), Congress (STOCK Act) and 13F filers (quarterly)</p><div id="smBody"><p class="muted small">Loading…</p></div>`;
  const [M, BY, MG, AF, SH] = await Promise.all([dataFile('data/market/smart.json'), dataFile('data/holdings/by_stock.json'), dataFile('data/market/managers.json'), dataFile('data/market/active_flows.json'), dataFile('data/market/smart_heat.json')]);
  if (!$('#smBody')) return;
  if (!M) { $('#smBody').innerHTML = '<div class="notice">This page fills in after the next daily robot run with your FMP key.</div>'; return; }
  const mine = new Set([...D.universe, ...(WS.watchlists || []).flatMap(w => w.tickers || [])]);
  const inFunds = new Set(Object.keys((BY && BY.map) || {}));
  const F = Object.assign({ tab: 'heat', who: 'all', side: 'all', q: '' }, LS.get('dmwp:smart', {}));
  $('#smBody').innerHTML = `<div class="card"><div class="row between">${segHTML('smTab', [['heat', 'Heat map'], ['af', 'Active ETF flows'], ['congress', 'Congress'], ['ins', 'Insiders'], ['mgr', '13F managers'], ['f13', 'Latest 13F filings']], F.tab)}<span class="tiny muted">Updated ${esc(new Date(M.at).toLocaleString())}</span></div>
    <div class="row" style="margin-top:10px">${segHTML('smWho', [['all', 'All'], ['mine', 'My tickers'], ['funds', 'Held by my funds']], F.who)}${segHTML('smSide', [['all', 'Buys + sells'], ['buy', 'Buys'], ['sell', 'Sells']], F.side)}<input class="in" id="smQ" placeholder="Ticker / name" value="${esc(F.q)}" style="width:160px"></div><div id="smOut" style="margin-top:10px"></div></div>
    <p class="tiny muted">Congress members must disclose trades within 45 days, so "traded" can be weeks before "disclosed". Insider trades come from SEC Form 4 (P = open-market buy, S = sale; awards and option exercises are usually routine).</p>`;
  const keep = sym => F.who === 'all' || (F.who === 'mine' ? mine.has(sym) : inFunds.has(sym) || mine.has(sym));
  const qok = (...xs) => !F.q || xs.join(' ').toLowerCase().includes(F.q.toLowerCase());
  const run = () => {
    LS.set('dmwp:smart', F); const out = $('#smOut');
    $('#smSide').style.display = /f13|mgr|af|heat/.test(F.tab) ? 'none' : ''; $('#smWho').style.display = /f13|mgr|af/.test(F.tab) ? 'none' : '';
    if (F.tab === 'af') return activeFlows(out, AF, F.q);
    if (F.tab === 'heat') return smartHeat(out, SH, M, keep, F.q);
    if (F.tab === 'congress') {
      const rows = [...(M.senate || []).map(x => ({ ...x, ch: 'Senate' })), ...(M.house || []).map(x => ({ ...x, ch: 'House' }))]
        .filter(x => keep(x.symbol) && (F.side === 'all' || (F.side === 'buy' ? /Purchase/i.test(x.type) : /Sale/i.test(x.type))) && qok(x.symbol, x.firstName, x.lastName, x.office, x.assetDescription))
        .sort((a, b) => String(b.disclosureDate).localeCompare(String(a.disclosureDate)));
      out.innerHTML = tbl(['Disclosed', 'Traded', 'Ticker', '*Member', '*Chamber', '*Owner', '*Type', '*Amount'], rows.map(x => tr([dshort(x.disclosureDate), dshort(x.transactionDate), x.symbol ? coLink(x.symbol) : '—', L(x.link ? `<a href="${esc(x.link)}" target="_blank" rel="noopener">${esc(`${x.firstName || ''} ${x.lastName || ''}`.trim() || x.office)}</a>` : esc(x.office)), L(x.ch), L(esc(x.owner || '')), L(`<span class="${/Purchase/i.test(x.type) ? 'up' : /Sale/i.test(x.type) ? 'down' : ''}">${esc(x.type || '')}</span>`), L(esc(x.amount || ''))])), 'No trades match.');
    } else if (F.tab === 'ins') {
      const rows = (M.insiders || []).filter(x => keep(x.symbol) && (F.side === 'all' || (F.side === 'buy' ? /^P/.test(x.transactionType || '') : /^S/.test(x.transactionType || ''))) && qok(x.symbol, x.reportingName));
      out.innerHTML = tbl(['Traded', 'Ticker', '*Insider', '*Role', '*Type', 'Shares', 'Price', 'Value'], rows.map(x => tr([dshort(x.transactionDate), coLink(x.symbol), L(esc(x.reportingName)), L(esc(x.typeOfOwner || '')), L(`<span class="${/^P/.test(x.transactionType) ? 'up' : /^S/.test(x.transactionType) ? 'down' : 'muted'}">${esc(x.transactionType || '')}</span>`), fmt.big(x.securitiesTransacted), fmt.p(x.price), x.price ? usdB(x.price * x.securitiesTransacted) : '—'])), 'No trades match.');
    } else if (F.tab === 'mgr') {
      const list = ((MG && MG.managers) || []).filter(m => qok(m.label, m.name, m.cik, ...(m.holdings || []).slice(0, 20).map(h => h.t)));
      out.innerHTML = `${list.length ? `<p class="tiny muted">Tap a manager for its full 13F portfolio and what changed last quarter. Search also matches the tickers they hold. Updated ${MG ? esc(new Date(MG.at).toLocaleDateString()) : ''}.</p>` : '<p class="muted small">Manager profiles appear after the next daily robot run.</p>'}
        ${tbl(['*Manager', 'Quarter', 'Value', 'Positions', 'New', 'Added', 'Trimmed', 'Sold', 'Qtr perf.', '*Top holdings'], list.map((m, i) => { const p0 = (m.perf || [])[0] || {};
          return `<tr class="click" data-mg="${i}">` + tr([`<b>${esc(m.label)}</b>`, dshort(m.q), usdB(m.total), m.n, `<span class="up">${m.counts.NEW}</span>`, m.counts.ADD, m.counts.TRIM, `<span class="down">${m.counts.SOLD}</span>`, `<span class="${cls(p0.perf)}">${pctS(p0.perf, 1)}</span>`, L(`<span class="small">${(m.holdings || []).slice(0, 5).map(h => esc(h.t || h.nm.slice(0, 10))).join(', ')}</span>`)]).slice(4); }))}
        <div class="card" id="mgrBox" style="margin-top:12px;display:none"></div>`;
      $$('#smOut tr[data-mg]').forEach(r => r.onclick = () => { const b = $('#mgrBox'); b.style.display = ''; mgrDetail(list[+r.dataset.mg], b); b.scrollIntoView({ behavior: 'smooth' }); });
    } else {
      const rows = (M.filings13f || []).filter(x => qok(x.name, x.cik));
      out.innerHTML = `<p class="tiny muted">${FMPX.on() ? 'Tap any filer to build its full portfolio and quarter-over-quarter changes live.' : 'Add your FMP key in Settings to open any filer\'s full portfolio here.'}</p>
        ${tbl(['Filed', '*Manager', 'Quarter end', '*Form', '*Link'], rows.map((x, i) => `<tr class="click" data-f="${i}">` + tr([dshort(x.filingDate), L(`<b>${esc(x.name)}</b>`), dshort(x.date), L(esc(x.formType)), L(x.link ? `<a href="${esc(x.link)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">SEC</a>` : '')]).slice(4)), 'No filings.')}
        <div class="card" id="mgrBox" style="margin-top:12px;display:none"></div>`;
      $$('#smOut tr[data-f]').forEach(r => r.onclick = async () => { const x = rows[+r.dataset.f], b = $('#mgrBox'); b.style.display = ''; b.scrollIntoView({ behavior: 'smooth' });
        if (!FMPX.on()) { b.innerHTML = needKey('Full portfolios for any filer load live.'); return; }
        b.innerHTML = `<p class="muted small">Building ${esc(x.name)}'s portfolio…</p>`; const Mg = await mgrLive(x.cik); if (!Mg) { b.innerHTML = '<p class="muted small">FMP has no position data for this filer yet.</p>'; return; } Mg.label = x.name; mgrDetail(Mg, b); });
    }
  };
  wireSeg('smTab', k => { F.tab = k; run(); }); wireSeg('smWho', k => { F.who = k; run(); }); wireSeg('smSide', k => { F.side = k; run(); });
  $('#smQ').oninput = debounce(() => { F.q = $('#smQ').value.trim(); run(); }, 250);
  run();
}

/* ======================= MORE (phone menu) ======================= */
function vMore() {
  const items = $$('nav.side a[data-v]').map(a => [a.getAttribute('href'), a.innerHTML]);
  main().innerHTML = `<h1>All pages</h1><div class="tiles">${items.map(([h, l]) => `<a class="tile" href="${h}" style="text-decoration:none;color:var(--ink);font-weight:600;display:flex;gap:8px;align-items:center">${l}</a>`).join('')}</div>`;
}

/* ======================= INSIDER + CONGRESS HEAT MAP ======================= */
function smartHeat(out, SH, M, keep, q = '') {
  if (!SH || !SH.w) { out.innerHTML = '<div class="notice">The heat map appears after the next daily robot run (it pulls 90 days of insider buys and sales).</div>'; return; }
  const S = Object.assign({ w: 'd30', src: 'ins', view: 'map', met: 'net', open: '' }, LS.get('dmwp:sheat', {}));
  const save = () => LS.set('dmwp:sheat', S);
  const IC = SH.cols.ins, CC = SH.cols.cong, TC = SH.cols.trade;
  const obj = (cols, r) => Object.fromEntries(cols.map((c, i) => [c, r[i]]));
  const W = SH.w[S.w] || {};
  const qok = r => !q || `${r.t} ${r.nm || ''} ${r.sec || ''}`.toLowerCase().includes(q.toLowerCase());
  const ins = (W.ins || []).map(r => obj(IC, r)).filter(r => keep(r.t) && qok(r)), cong = (W.cong || []).map(r => obj(CC, r)).filter(r => keep(r.t) && qok(r));
  const rows = S.src === 'ins' ? ins : cong;
  const metOpts = S.src === 'ins' ? [['net', 'Net $'], ['adv', '% of avg volume'], ['n', '# of insiders'], ['score', 'Signal']] : [['net', 'Net $ (midpoint)'], ['n', '# of members']];
  if (!metOpts.some(m => m[0] === S.met)) S.met = 'net';
  const mv = r => S.met === 'net' ? r.net : S.met === 'adv' ? r.advPct : S.met === 'score' ? r.score : (r.nB - r.nS);
  const fmtM = (r, v = mv(r)) => !isNum(v) ? '—' : S.met === 'net' ? (v < 0 ? '−$' : '$') + fmt.big(Math.abs(v)) : S.met === 'adv' ? (v > 0 ? '+' : '') + v.toFixed(1) + '% ADV' : S.met === 'score' ? (v > 0 ? '+' : '') + v.toFixed(1) : (v > 0 ? '+' : '') + v;
  out.innerHTML = `<p class="small" style="margin:0 0 8px">Where insiders and members of Congress are putting money in or taking it out. Open-market buys and sales only (awards and option exercises left out). Size is judged against each stock's normal trading: insider shares as a share of the 3-month <b>average daily volume</b>.</p>
    <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:8px">${segHTML('shW', [['d7', '7 days'], ['d30', '30 days'], ['d90', '90 days']], S.w)}${segHTML('shSrc', [['ins', 'Insiders'], ['cong', 'Congress']], S.src)}
      ${segHTML('shView', [['map', 'Heat map'], ['buy', 'Top buyers'], ['sell', 'Top sellers'], ...(S.src === 'ins' ? [['big', 'Unusual size']] : [])], S.view)}</div>
    ${S.view === 'map' ? `<div class="row" style="gap:6px;margin-bottom:8px"><span class="tiny muted">Color by</span>${segHTML('shMet', metOpts, S.met)}</div>` : ''}
    <div id="shBody"></div><div id="shDet"></div>
    <p class="tiny muted" style="margin-top:8px">Insiders: SEC Form 4 via FMP. Sales are common for routine reasons (taxes, diversification, pre-set 10b5-1 plans), so buys — especially several insiders at once ("cluster") or a CEO/CFO buying — carry more signal. Signal score = size vs average volume + number of insiders + C-suite involvement; sales count half. Congress amounts are ranges (midpoint used) and trades can be disclosed up to 45 days late. Updated ${esc(new Date(SH.at).toLocaleString())}.</p>`;
  const body = $('#shBody');
  const insCols = ['*Stock', 'Net $', 'Bought', 'Sold', 'Buyers', 'Sellers', 'Net shares', '% of avg volume', '% of shares out', 'Biggest trade (% ADV)', '*Who', 'Last'];
  const insRow = r => tr([`<a href="#/company/${encodeURIComponent(r.t)}"><b>${esc(r.t)}</b></a><div class="tiny muted" style="max-width:160px;white-space:normal">${esc(r.nm || '')}</div>`, `<b class="${cls(r.net)}">${mxUsd(r.net)}</b>`, mxUsd(r.bUsd), mxUsd(r.sUsd), `<span class="up">${r.nB}</span>${r.cluster ? ' <span class="tiny up">cluster</span>' : ''}`, `<span class="down">${r.nS}</span>`,
    `<span class="${cls(r.bSh - r.sSh)}">${fmt.big(r.bSh - r.sSh)}</span>`, isNum(r.advPct) ? `<b class="${cls(r.advPct)}">${r.advPct.toFixed(1)}%</b>` : '—', isNum(r.outPct) ? r.outPct.toFixed(3) + '%' : '—', r.maxTradeAdv ? r.maxTradeAdv.toFixed(1) + '%' : '—', { l: 1, h: `<span class="tiny">${esc((r.roles || []).join(', '))}</span>` }, dshort(r.last)]);
  const congRow = r => tr([`<a href="#/company/${encodeURIComponent(r.t)}"><b>${esc(r.t)}</b></a><div class="tiny muted" style="max-width:160px;white-space:normal">${esc(r.nm || '')}</div>`, `<b class="${cls(r.net)}">${mxUsd(r.net)}</b>`, mxUsd(r.bUsd), mxUsd(r.sUsd), `<span class="up">${r.nB}</span>`, `<span class="down">${r.nS}</span>`, { l: 1, h: `<span class="tiny">${esc((r.members || []).join(', '))}</span>` }, dshort(r.last)]);
  const congCols = ['*Stock', 'Net $ (midpoint)', 'Bought', 'Sold', 'Members buying', 'Members selling', '*Members', 'Last trade'];
  if (S.view === 'map') {
    const top = rows.filter(r => isNum(mv(r)) && mv(r) !== 0).sort((a, b) => Math.abs(mv(b)) - Math.abs(mv(a))).slice(0, 80);
    const mx = Math.max(1e-9, ...top.map(r => Math.abs(mv(r))));
    // sector strip (net $)
    const secs = {}; rows.forEach(r => { const k = r.sec || 'Other'; secs[k] = (secs[k] || 0) + (r.net || 0); });
    const smx = Math.max(1, ...Object.values(secs).map(Math.abs));
    body.innerHTML = `<div class="row" style="gap:4px;flex-wrap:wrap;margin-bottom:8px">${Object.entries(secs).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<span class="chip" style="${heat(v / smx * 0.1, 0.1)}">${esc(k)} <b>${mxUsd(v)}</b></span>`).join('')}</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:4px">${top.map(r => { const v = mv(r), a = Math.sqrt(Math.abs(v) / mx), sz = a;
        return `<div class="shT" data-t="${esc(r.t)}" style="cursor:pointer;border-radius:6px;padding:6px 7px;min-height:${52 + sz * 26}px;background:${v >= 0 ? `rgba(31,138,76,${0.12 + a * 0.75})` : `rgba(192,57,43,${0.12 + a * 0.75})`};color:${a > 0.45 ? '#fff' : 'var(--ink)'}">
          <div style="font-weight:700;font-size:${13 + sz * 5}px">${esc(r.t)}</div><div style="font-size:11px;font-family:var(--mono)">${fmtM(r)}</div>
          <div style="font-size:10px;opacity:.85">${S.src === 'ins' ? `${r.nB}↑ ${r.nS}↓${isNum(r.advPct) && Math.abs(r.advPct) >= 5 ? ` · ${Math.abs(r.advPct).toFixed(0)}% ADV` : ''}${r.cluster ? ' · cluster' : ''}${(r.roles || []).includes('C-suite') ? ' · CEO/CFO' : ''}` : `${r.nB}↑ ${r.nS}↓ members`}</div></div>`; }).join('') || '<p class="muted small">Nothing in this window.</p>'}</div>
      <p class="tiny muted" style="margin-top:6px">Green = net buying, red = net selling; darker and bigger = larger by the chosen measure. Tap a tile for the individual trades. Top ${top.length} shown.</p>`;
    $$('.shT').forEach(el => el.onclick = () => { S.open = el.dataset.t; save(); shDetail(S.open); });
  } else if (S.view === 'big') {
    const T = (SH.unusual || []).map(r => obj(TC, r)).filter(r => keep(r.t) && (!q || r.t.toLowerCase().includes(q.toLowerCase()) || r.who.toLowerCase().includes(q.toLowerCase())) && r.d >= ymd(new Date(Date.now() - WSPAN[S.w] * 864e5)));
    body.innerHTML = tbl(['Date', 'Ticker', '*Insider', '*Role', '*Side', 'Shares', '% of avg daily volume', 'Price', 'Value'], T.map(r => tr([dshort(r.d), coLink(r.t), L(esc(r.who)), L(`<span class="tiny">${esc(r.role)}</span>`), L(`<b class="${r.side === 'B' ? 'up' : 'down'}">${r.side === 'B' ? 'Buy' : 'Sell'}</b>`), fmt.big(r.sh), isNum(r.advPct) ? `<b>${r.advPct.toFixed(1)}%</b>` : '—', fmt.p(r.px), mxUsd(r.usd)])), 'No unusually large insider trades in this window.') +
      '<p class="tiny muted">Single trades of at least 5% of the stock\'s average daily volume, or $1M+. Large relative to normal trading = more likely to matter.</p>';
  } else {
    const sel = rows.filter(r => S.view === 'buy' ? r.net > 0 : r.net < 0).sort((a, b) => S.src === 'ins' ? (S.view === 'buy' ? b.score - a.score || b.net - a.net : a.net - b.net) : (S.view === 'buy' ? b.net - a.net : a.net - b.net)).slice(0, 150);
    body.innerHTML = S.src === 'ins' ? tbl(insCols, sel.map(insRow), 'None in this window.') : tbl(congCols, sel.map(congRow), 'None in this window.');
  }
  function shDetail(t) {
    const box = $('#shDet'); if (!box || !t) return;
    const days = WSPAN[S.w], from = ymd(new Date(Date.now() - days * 864e5));
    if (S.src === 'ins') {
      const T = (SH.trades || []).map(r => obj(TC, r)).filter(r => r.t === t && r.d >= from);
      const r = ins.find(x => x.t === t);
      box.innerHTML = `<div class="card" style="margin-top:10px"><div class="row between"><h2>${esc(t)} insider trades <span class="tiny muted">${esc((r && r.nm) || '')}, last ${days} days</span></h2><button class="btn sm" id="shX">Close ✕</button></div>${r ? tbl(insCols, [insRow(r)]) : ''}
        ${tbl(['Date', '*Insider', '*Role', '*Side', 'Shares', '% ADV', 'Price', 'Value'], T.map(x => tr([dshort(x.d), L(esc(x.who)), L(`<span class="tiny">${esc(x.role)}</span>`), L(`<b class="${x.side === 'B' ? 'up' : 'down'}">${x.side === 'B' ? 'Buy' : 'Sell'}</b>`), fmt.big(x.sh), isNum(x.advPct) ? x.advPct.toFixed(1) + '%' : '—', fmt.p(x.px), mxUsd(x.usd)])))}
        <p class="small"><a href="#/company/${encodeURIComponent(t)}">Full research page →</a></p></div>`;
    } else {
      const T = [...(M.senate || []).map(x => ({ ...x, ch: 'Senate' })), ...(M.house || []).map(x => ({ ...x, ch: 'House' }))].filter(x => x.symbol === t && String(x.transactionDate) >= from);
      box.innerHTML = `<div class="card" style="margin-top:10px"><div class="row between"><h2>${esc(t)} Congress trades <span class="tiny muted">last ${days} days</span></h2><button class="btn sm" id="shX">Close ✕</button></div>
        ${tbl(['Traded', 'Disclosed', '*Member', '*Chamber', '*Owner', '*Type', '*Amount'], T.map(x => tr([dshort(x.transactionDate), dshort(x.disclosureDate), L(x.link ? `<a href="${esc(x.link)}" target="_blank" rel="noopener">${esc(`${x.firstName || ''} ${x.lastName || ''}`.trim() || x.office)}</a>` : esc(x.office)), L(x.ch), L(esc(x.owner || '')), L(`<span class="${/Purchase/i.test(x.type) ? 'up' : 'down'}">${esc(x.type || '')}</span>`), L(esc(x.amount || ''))])))}</div>`;
    }
    $('#shX').onclick = () => { S.open = ''; save(); box.innerHTML = ''; };
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  const re = () => smartHeat(out, SH, M, keep, q);
  wireSeg('shW', k => { S.w = k; save(); re(); }); wireSeg('shSrc', k => { S.src = k; if (k === 'cong' && S.view === 'big') S.view = 'map'; save(); re(); }); wireSeg('shView', k => { S.view = k; save(); re(); });
  if ($('#shMet')) wireSeg('shMet', k => { S.met = k; save(); re(); });
}
const WSPAN = { d7: 7, d30: 30, d90: 90 };

/* ======================= ACTIVE ETF FLOWS ("Blue Horseshoe" idea, Eric Balchunas) ======================= */
function activeFlows(out, AF, q = '') {
  if (!AF || !AF.windows) { out.innerHTML = '<div class="notice">The active-manager tracker starts with the next daily robot run: day one records every fund\'s holdings, and buys and sells appear from the second day on.</div>'; return; }
  const S = Object.assign({ w: 'd1', iss: 'All', view: 'buy', min: 1 }, LS.get('dmwp:af', {}));
  const issuers = ['All', ...new Set(AF.funds.map(f => f.issuer))];
  const ready = AF.funds.filter(f => f.days > 0).length;
  out.innerHTML = `<p class="small" style="margin:0 0 8px">Active ETFs publish their full holdings <b>every day</b>, so their managers' trades show up the next morning instead of 45 days after quarter end. Each fund is compared with the day before, its own inflows/outflows are netted out, and trades are added up across ${AF.funds.length} funds from ${issuers.length - 1} firms: <b>what are several managers buying at the same time?</b></p>
    <div class="row" style="gap:8px;margin-bottom:8px">${segHTML('afW', [['d1', 'Latest day'], ['d5', '5 days'], ['d20', '20 days']], S.w)}${segHTML('afV', [['buy', 'Most bought'], ['sell', 'Most sold'], ['fund', 'By fund']], S.view)}
      <select class="in" id="afMin">${[1, 2, 3, 4].map(n => `<option value="${n}" ${+S.min === n ? 'selected' : ''}>${n === 1 ? 'Any # of funds' : n + '+ funds'}</option>`).join('')}</select></div>
    <div class="row" style="gap:6px;margin-bottom:8px">${issuers.map(i => `<span class="chip ${S.iss === i ? 'on' : ''}" data-iss="${esc(i)}">${esc(i)}</span>`).join('')}</div><div id="afOut"></div>
    <p class="tiny muted" style="margin-top:8px">${ready} of ${AF.funds.length} funds have at least one day-over-day comparison. Dollar amounts are estimates: shares traded beyond the fund's own creations/redemptions × the price in its holdings file. Market moves and options/swaps aren't trades and are left out. Updated ${esc(new Date(AF.at).toLocaleString())}. Idea credit: Eric Balchunas (Bloomberg).</p>`;
  const draw = () => {
    LS.set('dmwp:af', S);
    const W = AF.windows[S.w] || { stocks: [], funds: {} };
    const inIss = f => S.iss === 'All' || f[1] === S.iss;
    const qq = q.toLowerCase();
    if (S.view === 'fund') {
      const fs = AF.funds.filter(f => S.iss === 'All' || f.issuer === S.iss).filter(f => !qq || `${f.t} ${f.name}`.toLowerCase().includes(qq));
      $('#afOut').innerHTML = `<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(280px,1fr))">${fs.map(f => { const pf = W.funds[f.t] || { buys: [], sells: [] };
        const li = (x, c) => `<div class="row between small" style="padding:2px 0;border-bottom:1px solid var(--line)"><span>${coLink(x[0])} <span class="tiny muted">${esc(x[2] === 'NEW' ? 'new' : x[2] === 'EXIT' ? 'sold out' : '')}</span></span><span class="num ${c}">${x[1] ? usdB(x[1]) : '—'}</span></div>`;
        return `<div class="card" style="margin:0"><div class="row between"><b>${coLink(f.t)}</b><span class="tiny muted">${esc(f.issuer)} · ${f.n || '—'} holdings</span></div><div class="tiny muted" style="margin-bottom:6px">${esc(String(f.name).slice(0, 44))}${f.lastChange ? ' · last change ' + dshort(f.lastChange) : ' · waiting for 2nd day'}</div>
          <div class="grid g2" style="gap:8px"><div><div class="tiny up">Bought</div>${pf.buys.slice(0, 6).map(x => li(x, 'up')).join('') || '<div class="tiny muted">—</div>'}</div><div><div class="tiny down">Sold</div>${pf.sells.slice(0, 6).map(x => li(x, 'down')).join('') || '<div class="tiny muted">—</div>'}</div></div></div>`; }).join('')}</div>`;
      return;
    }
    const rows = W.stocks.map(s => { const f = s.f.filter(inIss), b = f.filter(x => x[2] > 0 || (x[2] === 0 && ['NEW', 'ADD'].includes(x[3]))), sl = f.filter(x => !b.includes(x));
        return { ...s, f, buy: b.length, sell: sl.length, netUsd: f.reduce((a, x) => a + x[2], 0) }; })
      .filter(s => s.f.length && (S.view === 'buy' ? s.buy >= +S.min && s.netUsd >= 0 : s.sell >= +S.min && s.netUsd <= 0) && (!qq || `${s.tk} ${s.nm}`.toLowerCase().includes(qq)))
      .sort((a, b) => S.view === 'buy' ? (b.buy - a.buy) || (b.netUsd - a.netUsd) : (b.sell - a.sell) || (a.netUsd - b.netUsd)).slice(0, 150);
    $('#afOut').innerHTML = tbl(['Stock', '*Company', 'Funds buying', 'Funds selling', 'Net $ (est.)', '*Who'], rows.map((s, i) => `<tr class="click" data-i="${i}">` + tr([coLink(s.tk), L(esc(String(s.nm || nameOf(s.tk) || '').slice(0, 30))), s.buy ? `<b class="up">${s.buy}</b>` : '0', s.sell ? `<b class="down">${s.sell}</b>` : '0', `<b class="${cls(s.netUsd)}">${s.netUsd ? (s.netUsd > 0 ? '+' : '−') + usdB(Math.abs(s.netUsd)) : '—'}</b>`,
        L(`<span class="small">${s.f.slice(0, 6).map(x => `<span class="${x[2] > 0 || x[3] === 'NEW' || x[3] === 'ADD' ? 'up' : 'down'}">${esc(x[0])}${x[3] === 'NEW' ? '★' : x[3] === 'EXIT' ? '✕' : ''}</span>`).join(' ')}${s.f.length > 6 ? ` +${s.f.length - 6}` : ''}</span>`)]).slice(4) + `<tr class="afDet" data-d="${i}" style="display:none"><td colspan="6" class="txt l">${tbl(['Fund', '*Firm', '*Trade', 'Shares vs. prior day', 'Est. $', 'Date'], s.f.map(x => tr([coLink(x[0]), L(esc(x[1])), L(esc({ NEW: 'New position', ADD: 'Added', TRIM: 'Trimmed', EXIT: 'Sold out' }[x[3]] || x[3])), isNum(x[4]) ? `<span class="${cls(x[4])}">${pctS(x[4], 1)}</span>` : '—', `<span class="${cls(x[2])}">${x[2] ? usdB(Math.abs(x[2])) : '—'}</span>`, dshort(x[5])])))}</td></tr>`),
      S.view === 'buy' ? 'No stocks bought by that many funds in this window yet.' : 'No stocks sold by that many funds in this window yet.') + '<p class="tiny muted">★ new position · ✕ sold out · tap a row for each fund\'s trade.</p>';
    $$('#afOut tr[data-i]').forEach(r => r.onclick = () => { const d = $(`#afOut tr[data-d="${r.dataset.i}"]`); d.style.display = d.style.display === 'none' ? '' : 'none'; });
  };
  wireSeg('afW', k => { S.w = k; draw(); }); wireSeg('afV', k => { S.view = k; draw(); });
  $('#afMin').onchange = e => { S.min = +e.target.value; draw(); };
  $$('[data-iss]', out).forEach(c => c.onclick = () => { S.iss = c.dataset.iss; $$('[data-iss]', out).forEach(x => x.classList.toggle('on', x === c)); draw(); });
  draw();
}
