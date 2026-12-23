/* ===== AI investment committee =====
   Each AI was asked: "if you could watch any data to make better predictive, data-driven investment decisions, what
   10 things would you watch?" Their picks are mapped onto shared signals, so overlap shows up as votes. Signals the
   robot already has are drawn live; the rest say what it would take to wire them. To add a member's list, add its
   picks to AIC_PICKS (and any new signal to AIC_SIGNALS). */
const AIC_MEMBERS = [
  { k: 'claude', nm: 'Claude', ab: 'Claude', by: 'Anthropic', col: '#C2410C' },
  { k: 'gemini', nm: 'Gemini', ab: 'Gemini', by: 'Google', col: '#1A73E8' },
  { k: 'gpt', nm: 'ChatGPT', ab: 'GPT', by: 'OpenAI', col: '#10A37F' },
];
const AIC_PICKS = {
  claude: [
    { s: ['revisions'], t: 'Earnings estimate revisions', why: 'Whether analysts are raising or cutting forward EPS. Stocks with rising estimates tend to keep outperforming for months.' },
    { s: ['credit'], t: 'High-yield credit spreads', why: 'Credit usually cracks before stocks; widening spreads with stocks near highs is a classic warning.' },
    { s: ['insiders'], t: 'Insider buying clusters', why: 'Several executives buying with their own money. Insider selling is mostly noise.' },
    { s: ['erp'], t: 'Equity risk premium', why: 'Earnings yield vs. real Treasury yield: poor for timing, one of the better guides to 5–10 year returns.' },
    { s: ['issuance'], t: 'Net share issuance', why: 'Buyback-heavy companies tend to outperform; heavy issuers lag.' },
    { s: ['liquidity'], t: 'Financial conditions & liquidity', why: 'NFCI, Fed balance sheet net of TGA and reverse repo. Tightening liquidity pressures risk assets.' },
    { s: ['recession'], t: 'Recession indicators', why: 'Jobless claims trend, Sahm rule, ISM new orders minus inventories. Bear markets are far deeper with a recession.' },
    { s: ['short'], t: 'Short interest & days to cover', why: 'Heavily shorted stocks underperform on average; crowded shorts plus good news is how squeezes start.' },
    { s: ['sentiment'], t: 'Sentiment extremes', why: 'AAII, NAAIM, margin debt. Useful only at extremes, as a contrarian signal.' },
    { s: ['options'], t: 'Options skew & dealer gamma', why: 'What investors pay for downside protection and where dealer hedging speeds up or dampens moves.' },
  ],
  gemini: [
    { s: ['credit'], t: 'Credit spreads by rating tier (BBB vs. CCC)', why: 'Isolating CCC debt shows when credit markets start pricing rising default risk and tighter conditions.' },
    { s: ['liquidity'], t: 'Macro liquidity & financial conditions', why: 'Multi-week changes in central bank balance sheets, real yields, the dollar and the NFCI separate expansion from tightening.' },
    { s: ['cards'], t: 'Consumer card & transaction panels', why: 'Daily card spending mapped to tickers estimates revenue and same-store sales weeks before companies report.' },
    { s: ['receipts'], t: 'Product-level receipt & loyalty data', why: 'What is in the basket: purchase frequency, discounting, trading down.' },
    { s: ['supply'], t: 'Supply chain, shipping & commodity flows', why: 'Vessel tracking, port congestion and inventories give an early read on industrial demand and input costs.' },
    { s: ['hiring'], t: 'Hiring & attrition velocity', why: "Job postings and department headcount as a proxy for management's confidence and priorities." },
    { s: ['nlp'], t: 'Transcript & filing text analytics', why: 'NLP on 10-K/10-Qs and calls flags shifts in tone, new risk factors, and how executives talk about margins.' },
    { s: ['web'], t: 'Web traffic & app usage', why: 'Daily active users, conversion funnels and pricing-page traffic track demand in real time.' },
    { s: ['predict'], t: 'Prediction market probabilities', why: 'Money-weighted odds on Fed decisions, policy and elections, updating minute by minute.' },
    { s: ['revisions', 'positioning'], t: 'Revision breadth + institutional positioning', why: 'Up/down revision ratio cross-checked with 13F, ETF flows and skew, to tell real inflections from crowded trades.' },
  ],
  gpt: [
    { s: ['revisions'], t: 'Earnings revisions across fund holdings', why: 'Per fund: % of holdings with rising 90-day estimates minus % falling. Falling prices with rising estimates can be an opportunity; estimates falling faster than prices means the fund got more expensive.' },
    { s: ['credit'], t: 'Credit stress by rating and industry', why: 'BB and single-B spreads, how fast they widen and which industries drive it; plus the Fed\'s excess bond premium as a recession check.' },
    { s: ['breadth'], t: 'The drawdown beneath the index', why: 'S&P drawdown vs. the median stock\'s drawdown and % of members down 20%+. Measures "index down 1%, everything I watch down 20%."' },
    { s: ['cards'], t: 'Customer demand vs. Wall Street\'s forecast', why: 'Card-panel sales estimates compared with consensus before the report; the surprise is what matters.' },
    { s: ['capex'], t: 'AI customers\' capex vs. their plans', why: 'Hyperscaler capex guidance, revisions and actuals, with cloud revenue and free cash flow, to see when spending is deferred (SMH, BAI).' },
    { s: ['realyield'], t: 'What moved the 10-year yield', why: 'Split nominal moves into TIPS real yield vs. breakeven inflation; each points to a different question.' },
    { s: ['correlation'], t: 'Implied correlation', why: 'Cboe 3-month implied correlation vs. realized correlation among QQQ, SCHG, SMH and BAI, to stress-test one common decline.' },
    { s: ['trend'], t: 'Trends across asset classes', why: '12-month total return over cash for U.S. and international stocks, Treasuries and commodities, as a check on the narrative.' },
    { s: ['supply'], t: 'Commodity inventories & futures curve', why: 'Inventories vs. seasonal norms and front vs. 6-month futures: falling inventories plus a rising prompt premium means real scarcity.' },
    { s: ['valuation'], t: 'Valuation gap between sleeves', why: 'Normalized earnings yields for growth, value, small and international vs. their own history, adjusted for sector mix. For 5–10 year rebalancing.' },
  ],
};

/* status: live = robot data drawn here · proxy = a stand-in for the real thing · partial = some of it · none = not wired */
const AIC_SIGNALS = {
  revisions: { fmp: 1, t: 'Estimate & rating revisions', status: 'live', live: aicRevisions, note: 'Analyst Buy/Strong Buy share now vs. 3 months ago (FMP grades-historical, monthly) for ~700 stocks: researched names and top holdings of tracked funds; fund rows are holdings-weighted. Earnings beats from FMP earnings-surprises-bulk. True EPS-estimate revision breadth builds in the data library.' },
  credit: { t: 'Credit spreads', status: 'proxy', live: aicCredit, note: 'Proxy: high-yield bonds (HYG) vs. Treasuries (IEF), total return. Actual BBB/CCC spreads need FRED (ICE BofA OAS series).' },
  liquidity: { t: 'Liquidity & financial conditions', status: 'partial', live: aicLiquidity, note: 'Partial: dollar, 10-year yield and credit over 3 months. Missing: Fed balance sheet, Treasury cash account, reverse repo and NFCI (FRED).' },
  insiders: { fmp: 1, t: 'Insider buying clusters', status: 'live', live: aicInsiders, note: 'SEC Form 4 open-market purchases, last 30 days, via the robot (FMP).' },
  erp: { fmp: 1, t: 'Equity risk premium', status: 'live', live: aicErp, note: 'FMP equity risk premium for the U.S. and the 10-year Treasury.' },
  issuance: { fmp: 1, t: 'Net share issuance', status: 'live', live: aicIssuance, note: 'Diluted share count vs. a year earlier, for the stocks the robot researches (FMP income statements).' },
  recession: { t: 'Recession indicators', status: 'live', live: aicRecession, note: 'Jobless claims, Sahm rule (unemployment) and the Fed\'s smoothed recession probability (' + feed('FMP economic data', 'FRED') + '). ISM not wired.' },
  short: { t: 'Short interest', status: 'none', need: 'FINRA short interest (twice a month, free) or an FMP short-interest feed if the plan has one.' },
  sentiment: { t: 'Sentiment extremes', status: 'partial', live: aicSentiment, note: 'Partial: Cboe equity put/call and consumer sentiment. AAII, NAAIM and margin debt not wired.' },
  options: { t: 'Options skew & dealer gamma', status: 'partial', live: aicOptions, note: 'Partial: VIX term structure and implied-vs-realized from Market mechanics. Skew and dealer gamma wait on the Massive options key.' },
  positioning: { t: 'Institutional positioning', status: 'partial', live: aicPositioning, note: 'Partial: vol-control and trend-follower estimates from Market mechanics; 13F and ETF flows live on the Smart money page.' },
  breadth: { t: 'Breadth & the drawdown beneath the index', status: 'partial', live: aicBreadth, note: 'Partial: S&P drawdown and share of S&P stocks above their moving averages (Market mechanics). Median-stock drawdown and % down 20%+ not built yet.' },
  capex: { fmp: 1, t: 'Hyperscaler AI capex', status: 'live', live: aicCapex, note: 'Capital spending, trailing 4 quarters vs. the 4 before, from FMP cash-flow statements. Guidance vs. actual isn\'t tracked yet (it would come from call transcripts).' },
  realyield: { t: 'Real yield vs. breakeven inflation', status: 'partial', live: aicTenYear, note: 'Partial: nominal 10-year only. The real-yield / breakeven split needs FRED (DFII10, T10YIE).' },
  correlation: { t: 'Correlation (implied & realized)', status: 'partial', live: aicCorrelation, note: 'Partial: realized 3-month correlation among QQQ, SCHG, SMH and BAI. Cboe implied correlation (COR3M) not wired.' },
  trend: { t: 'Cross-asset trend', status: 'live', live: aicTrend, note: '12-month total return minus cash (SHY). Gold stands in for commodities (no broad commodity fund in the robot yet).' },
  valuation: { fmp: 1, t: 'Valuation gap between sleeves', status: 'live', live: aicValuation, note: 'Fund P/Es from the robot\'s holdings math; sector P/E percentile vs. each sector\'s own 10 years (FMP historical-sector-pe, NYSE).' },
  supply: { t: 'Supply chain, commodities & inventories', status: 'proxy', live: aicCopperGold, note: 'Proxy: copper vs. gold (industrial demand vs. safety). Inventories and the futures curve (EIA, LME, deferred contracts) and vessel/port data aren\'t wired.' },
  nlp: { t: 'Transcript & filing text', status: 'partial', live: aicNlp, note: 'The robot already saves the latest earnings call per stock; tone scoring isn\'t built yet (Claude could score each new transcript).' },
  predict: { t: 'Prediction markets', status: 'none', need: 'Kalshi and Polymarket have free public APIs (Fed decisions, policy). Easy add to the robot.' },
  cards: { t: 'Card & transaction panels', status: 'none', need: 'Paid alternative data (e.g. Bloomberg Second Measure, Consumer Edge, Earnest). Not on FMP.' },
  receipts: { t: 'Receipt & loyalty data', status: 'none', need: 'Paid alternative data (e.g. Numerator, Circana). Not on FMP.' },
  hiring: { t: 'Hiring & attrition', status: 'none', need: 'Paid (LinkUp, Revelio Labs, Thinknum). A free partial: BLS JOLTS openings.' },
  web: { t: 'Web traffic & app usage', status: 'none', need: 'Paid (Similarweb, Sensor Tower). Not on FMP.' },
};
const AIC_STATUS = { live: ['Live', '#1F7A44', '#E3F2E8'], proxy: ['Proxy', '#8A5A00', '#FBF0D9'], partial: ['Partial', '#1F4E8C', '#E2ECF8'], none: ['Not wired', '#4B5568', '#ECEDF2'] };
const AIC_CACHE = {};

async function vCommittee(who) {
  who = AIC_MEMBERS.some(m => m.k === who) ? who : 'all';
  const votes = {};
  for (const m of AIC_MEMBERS) (AIC_PICKS[m.k] || []).forEach((p, i) => p.s.forEach(s => (votes[s] = votes[s] || []).push({ m, rank: i + 1, p })));
  const agree = Object.entries(votes).filter(([, v]) => new Set(v.map(x => x.m.k)).size >= 2).sort((a, b) => b[1].length - a[1].length);
  const tabs = [['all', 'All signals'], ...AIC_MEMBERS.map(m => [m.k, m.nm + ((AIC_PICKS[m.k] || []).length ? '' : ' (pending)')])];
  main().innerHTML = `<h1>AI investment committee</h1>
    <p class="small muted" style="margin-top:-6px">Each AI was asked which 10 pieces of data it would watch to make better predictive, data-driven investment decisions. Picks are grouped into shared signals, so overlap shows as votes. Where the robot already has the data, the current reading is shown. For fun — not a model.</p>
    <div class="row" style="margin:6px 0 10px;flex-wrap:wrap">${segHTML('aicTab', tabs, who)}</div>
    ${agree.length ? `<div class="card" style="margin-bottom:12px"><h2>Where they agree</h2><div class="row" style="flex-wrap:wrap;gap:8px">${agree.map(([s, v]) => `<span class="chip" style="cursor:default">${aicDots(v)} <b>${esc((AIC_SIGNALS[s] || {}).t || s)}</b></span>`).join('')}</div></div>` : ''}
    <div id="aicBody"></div>`;
  wireSeg('aicTab', k => { history.replaceState(history.state, '', '#/committee' + (k === 'all' ? '' : '/' + k)); aicDraw(k, votes); });
  aicDraw(who, votes);
}

const aicDots = v => [...new Map(v.map(x => [x.m.k, x])).values()].map(x => `<span title="${esc(x.m.nm)}'s #${x.rank} pick" style="display:inline-block;padding:1px 6px;border-radius:10px;background:${x.m.col};color:#fff;font-size:10px;font-weight:700;line-height:16px">${x.m.ab}</span>`).join('');
const aicBadge = st => { const [l, c, bg] = AIC_STATUS[st] || AIC_STATUS.none; return `<span class="badge" style="color:${c};background:${bg}">${l}</span>`; };

function aicDraw(who, votes) {
  const B = $('#aicBody'); if (!B) return;
  const m = AIC_MEMBERS.find(x => x.k === who);
  if (m && !(AIC_PICKS[m.k] || []).length) {
    B.innerHTML = `<div class="notice">${esc(m.nm)}'s list isn't in yet. Paste its answer into the chat with Claude and it gets added here.</div>`;
    return;
  }
  let keys = Object.keys(votes);
  if (m) keys = AIC_PICKS[m.k].flatMap(p => p.s).filter((s, i, a) => a.indexOf(s) === i);
  else keys.sort((a, b) => new Set(votes[b].map(x => x.m.k)).size - new Set(votes[a].map(x => x.m.k)).size
    || (AIC_SIGNALS[a].status === 'none') - (AIC_SIGNALS[b].status === 'none')
    || Math.min(...votes[a].map(x => x.rank)) - Math.min(...votes[b].map(x => x.rank)));
  B.innerHTML = `<div class="grid g3">${keys.map(s => {
    const S = AIC_SIGNALS[s] || { t: s, status: 'none' }, v = votes[s] || [];
    const whys = v.filter(x => !m || x.m.k === m.k).map(x => `<div style="margin-top:6px"><b style="color:${x.m.col}">${esc(x.m.nm)} #${x.rank}</b> <span class="small">${esc(x.p.t)}</span><div class="tiny muted">${esc(x.p.why)}</div></div>`).join('');
    return `<div class="card" style="display:flex;flex-direction:column;gap:6px">
      <div class="row between" style="align-items:flex-start;gap:8px"><h2 style="margin:0">${esc(S.t)}</h2><div class="row" style="gap:3px;flex-shrink:0">${aicDots(v)}</div></div>
      <div>${aicBadge(S.fmp && freeFeed() ? 'none' : S.status)}</div>
      <div class="aicLive" data-s="${esc(s)}">${S.live ? (AIC_CACHE[s] || '<span class="small muted">Loading…</span>') : `<div class="small muted">${esc(S.need || '')}</div>`}</div>
      ${S.note ? `<div class="tiny muted">${esc(S.note)}</div>` : ''}
      <details><summary class="small">Why it was picked</summary>${whys}</details>
    </div>`;
  }).join('')}</div>`;
  keys.forEach(async s => {
    const S = AIC_SIGNALS[s]; if (!S || !S.live || AIC_CACHE[s]) return;
    let html;
    try { const r = await S.live(); html = r ? aicReading(r) : `<span class="small muted">${S.fmp && freeFeed() ? 'Needs an FMP key.' : 'No data yet.'}</span>`; }
    catch (e) { console.error(e); html = '<span class="small muted">Couldn\'t load this reading.</span>'; }
    AIC_CACHE[s] = html;
    const el = $(`.aicLive[data-s="${s}"]`); if (el) el.innerHTML = html;
  });
}

/* r: { v: headline, sub: one line, tone: +1 tailwind / -1 headwind / 0, spark: [..], rows: [[label, value]] } */
function aicReading(r) {
  const tone = r.tone > 0 ? '<span class="up small"><b>Tailwind</b></span>' : r.tone < 0 ? '<span class="down small"><b>Headwind</b></span>' : r.tone === 0 ? '<span class="muted small"><b>Neutral</b></span>' : '';
  return `<div class="row between" style="align-items:baseline;gap:8px"><div style="font-size:22px;font-weight:700" class="p">${r.v}</div>${tone}</div>
    ${r.spark && r.spark.length > 1 ? sparkSVG(r.spark, 220, 34, r.tone) : ''}
    ${r.sub ? `<div class="small">${r.sub}</div>` : ''}
    ${r.rows ? `<table class="tiny" style="width:100%;margin-top:4px">${r.rows.map(([a, b]) => `<tr><td class="muted">${a}</td><td style="text-align:right">${b}</td></tr>`).join('')}</table>` : ''}`;
}

/* ---------- helpers ---------- */
const aicChg = (a, n) => a && a.length > n ? a[a.length - 1] / a[a.length - 1 - n] - 1 : null;
const aicWeekday = d => { const w = new Date(d + 'T12:00:00Z').getUTCDay(); return w > 0 && w < 6; };
async function aicRatio(a, b, n = 252) {
  const [A, B] = await Promise.all([prices(a), prices(b)]); if (!A || !B) return null;
  const mb = new Map(B.d.map((d, i) => [d, (B.ac || B.c)[i]])), out = [];
  A.d.forEach((d, i) => { const y = mb.get(d), x = (A.ac || A.c)[i]; if (isNum(x) && isNum(y) && aicWeekday(d)) out.push(x / y); });   // one point per trading day (futures files carry Sunday bars; audit M6)
  return out.slice(-n);
}
async function aicResearch() {
  if (AIC_CACHE._res) return AIC_CACHE._res;
  const stocks = [...D.universe].filter(t => (D.meta[t] || {}).type === 'EQUITY');
  const all = await Promise.all(stocks.map(t => dataFile(`data/research/${safeT(t)}.json`).catch(() => null)));
  return (AIC_CACHE._res = all.filter(r => r && r.kind === 'stock'));
}
const aicEcon = async () => (await dataFile('data/macro/econ.json')) || {};
const aicMx = async () => AIC_CACHE._mx || (AIC_CACHE._mx = await dataFile('data/market/mechanics.json'));

/* ---------- live readings ---------- */
async function aicRevisions() {
  const [RV, SU, IX] = await Promise.all([dataFile('data/market/revisions.json'), dataFile('data/market/surprises.json'), dataFile('data/market/indexes.json')]);
  if (!RV || !RV.t) return null;
  const ch = {};   // ticker -> change in Buy share (points) vs ~3 months ago
  for (const [t, pts] of Object.entries(RV.t)) { if (pts.length < 2) continue; const now = pts[pts.length - 1], cut = addDays(now[0], -85); const old = [...pts].reverse().find(p => p[0] <= cut); if (old && now[1] >= 3) ch[t] = (now[2] - old[2]) * 100; }
  const v = Object.values(ch); if (!v.length) return null;
  const up = v.filter(x => x > 1).length, dn = v.filter(x => x < -1).length, br = up + dn ? up / (up + dn) : 0.5;
  const rows = [];
  for (const f of ['SPY', 'QQQ', 'SCHG', 'SMH', 'BAI', 'DGRO']) {
    const h = await dataFile(`data/holdings/${f}/latest.json`); const H = h && h.holdings; if (!H) continue;
    let w = 0, net = 0; H.forEach(x => { const c = ch[x.tk]; if (isNum(c) && isNum(x.w)) { w += x.w; net += x.w * Math.sign(Math.abs(c) > 1 ? c : 0); } });
    if (w > 20) rows.push([`${esc(f)} holdings <span class="muted">(${w.toFixed(0)}% covered)</span>`, `<span class="${cls(net)}">${net > 0 ? '+' : ''}${(net / w * 100).toFixed(0)} net</span>`]);
  }
  const sp = new Set(((IX && IX.sp500) || []).map(r => r[0])), cut90 = addDays(new Date().toISOString().slice(0, 10), -90);
  const rep = Object.entries((SU && SU.t) || {}).filter(([t, r]) => sp.has(t) && r[0] >= cut90 && isNum(r[1]) && isNum(r[2]));
  if (rep.length >= 20) rows.push([`S&P 500 earnings beats, last 90 days <span class="muted">(${rep.length} reports)</span>`, `${Math.round(rep.filter(([, r]) => r[1] > r[2]).length / rep.length * 100)}%`]);
  return { v: `${Math.round(br * 100)}% rising`, tone: br >= 0.6 ? 1 : br <= 0.4 ? -1 : 0, sub: `Of ${v.length} stocks, ${up} have a higher analyst Buy share than 3 months ago and ${dn} lower. Fund rows: holdings-weighted net % of names with rising ratings.`, rows };
}
async function aicCredit() {
  const r = await aicRatio('HYG', 'IEF'); if (!r || r.length < 70) return null;
  const c3 = aicChg(r, 63), c1 = aicChg(r, 21), ma50 = r.slice(-50).reduce((a, b) => a + b, 0) / 50, above = r[r.length - 1] >= ma50;
  return { v: fmt.pct(c3, 1), spark: r, tone: above && c3 >= 0 ? 1 : !above && c3 < 0 ? -1 : 0,
    sub: `Junk bonds vs. Treasuries over 3 months; ${above ? 'above' : 'below'} its 50-day average. Falling = spreads widening.`, rows: [['1 month', fmt.pct(c1, 1)], ['3 months', fmt.pct(c3, 1)]] };
}
async function aicLiquidity() {
  const [dx, y, cr] = await Promise.all([prices('DX-Y.NYB'), dataFile('data/macro/yields.json'), aicRatio('HYG', 'IEF')]);
  const parts = [];
  const dxc = dx ? aicChg(dx.c.filter((_, i) => aicWeekday(dx.d[i])), 63) : null; if (isNum(dxc)) parts.push(['Dollar, 3 mo', fmt.pct(dxc, 1), dxc < -0.01 ? 1 : dxc > 0.01 ? -1 : 0]);
  const t10 = y && y.s && y.s['10Y']; if (t10 && t10.length > 63) { const ch = t10[t10.length - 1] - t10[t10.length - 64]; parts.push(['10-yr yield, 3 mo', (ch > 0 ? '+' : '') + Math.round(ch * 100) + ' bp', ch < -0.15 ? 1 : ch > 0.15 ? -1 : 0]); }
  const crc = aicChg(cr, 63); if (isNum(crc)) parts.push(['Credit (HYG/IEF), 3 mo', fmt.pct(crc, 1), crc > 0.005 ? 1 : crc < -0.005 ? -1 : 0]);
  if (!parts.length) return null;
  const sc = parts.reduce((a, p) => a + p[2], 0);
  return { v: sc > 0 ? 'Easing' : sc < 0 ? 'Tightening' : 'Mixed', tone: Math.sign(sc), sub: `${parts.length}-part read; + means easier conditions.`,
    rows: parts.map(p => [p[0], `<span class="${p[2] > 0 ? 'up' : p[2] < 0 ? 'down' : ''}">${p[1]}</span>`]) };
}
async function aicInsiders() {
  const H = await dataFile('data/market/smart_heat.json'); const W = H && H.w && H.w.d30; if (!W) return null;
  const c = H.cols.ins, ix = k => c.indexOf(k);
  const buys = W.ins.filter(r => r[ix('nB')] >= 2 && r[ix('bUsd')] > r[ix('sUsd')]).sort((a, b) => b[ix('bUsd')] - a[ix('bUsd')]);
  const anyBuy = W.ins.filter(r => r[ix('bUsd')] > 0).length;
  return { v: `${buys.length} cluster${buys.length === 1 ? '' : 's'}`, sub: `Companies where 2+ insiders bought on the open market in the last 30 days (${anyBuy} companies had any insider buying).`,
    rows: buys.slice(0, 6).map(r => [`<a href="#/company/${esc(r[ix('t')])}">${esc(r[ix('t')])}</a> <span class="muted">${r[ix('nB')]} buyers</span>`, '$' + fmt.big(r[ix('bUsd')])]) };
}
async function aicErp() {
  const [E, y] = await Promise.all([aicEcon(), dataFile('data/macro/yields.json')]);
  const erp = E.erp && E.erp.totalEquityRiskPremium; if (!isNum(erp)) return null;
  const t10 = y && y.s && y.s['10Y'] ? y.s['10Y'][y.s['10Y'].length - 1] : null;
  return { v: erp.toFixed(2) + '%', tone: erp >= 5 ? 1 : erp < 3.5 ? -1 : 0, sub: 'Extra return stocks are priced to earn over Treasuries. Higher = better long-run odds for stocks.',
    rows: [['10-yr Treasury', isNum(t10) ? t10.toFixed(2) + '%' : '—']] };
}
async function aicIssuance() {
  const R = (await aicResearch()).map(r => { const q = r.incQ || []; const a = q[0] && q[0].weightedAverageShsOutDil, b = q[4] && q[4].weightedAverageShsOutDil; return { t: r.t, ch: isNum(a) && isNum(b) && b > 0 ? a / b - 1 : null }; }).filter(x => isNum(x.ch) && Math.abs(x.ch) < 1);   // skip IPOs/mergers (share count more than doubled)
  if (!R.length) return null;
  R.sort((a, b) => a.ch - b.ch);
  const med = R[Math.floor(R.length / 2)].ch, bb = R.filter(x => x.ch < -0.005).length, dil = R.filter(x => x.ch > 0.02).length;
  return { v: fmt.pct(med, 1), tone: med < -0.005 ? 1 : med > 0.02 ? -1 : 0, sub: `Median change in diluted shares over a year: ${bb} shrinking (buybacks), ${dil} diluting 2%+ (of ${R.length}).`,
    rows: [...R.slice(0, 3), ...R.slice(-3).reverse()].filter((x, i, a) => a.indexOf(x) === i).map(x => [`<a href="#/company/${esc(x.t)}">${esc(x.t)}</a>`, `<span class="${cls(-x.ch)}">${fmt.pct(x.ch, 1)}</span>`]) };
}
async function aicRecession() {
  const S = (await aicEcon()).series || {}, cl = S.initialClaims, ur = S.unemploymentRate, rp = S.smoothedUSRecessionProbabilities;
  const rows = []; let warn = 0, n = 0, spark = null;
  if (cl && cl.v.length > 56) {
    const ma = cl.v.map((_, i) => i >= 3 ? (cl.v[i] + cl.v[i - 1] + cl.v[i - 2] + cl.v[i - 3]) / 4 : null).filter(isNum);
    const now = ma[ma.length - 1], low = Math.min(...ma.slice(-52)), up = now / low - 1; spark = ma.slice(-104);
    rows.push(['Claims 4-wk avg vs 1-yr low', `<span class="${up > 0.2 ? 'down' : ''}">${fmt.big(now)} (${fmt.pct(up, 0)})</span>`]); n++; if (up > 0.2) warn++;
  }
  if (ur && ur.v.length > 15) {
    const m3 = ur.v.map((_, i) => i >= 2 ? (ur.v[i] + ur.v[i - 1] + ur.v[i - 2]) / 3 : null), L = m3.length - 1;
    const sahm = m3[L] - Math.min(...m3.slice(L - 12, L).filter(isNum));
    rows.push(['Sahm rule (0.50 = triggered)', `<span class="${sahm >= 0.5 ? 'down' : ''}">${sahm.toFixed(2)}</span>`]); n++; if (sahm >= 0.5) warn++;
  }
  if (rp && rp.v.length) { const p = rp.v[rp.v.length - 1]; rows.push(['Fed recession probability', `<span class="${p >= 30 ? 'down' : ''}">${p.toFixed(1)}%</span>`]); n++; if (p >= 30) warn++; }
  if (!n) return null;
  return { v: warn ? `${warn} of ${n} flashing` : 'All clear', tone: warn >= 2 ? -1 : warn ? 0 : 1, spark, sub: 'Line: jobless claims, 4-week average, 2 years.', rows };
}
async function aicSentiment() {
  const M = await aicMx(), S = (await aicEcon()).series || {}, rows = []; let tone = 0;
  const pc = M && M.putcall;
  if (pc && isNum(pc.eq10Pct)) { rows.push(['Equity put/call, 10-day (1-yr percentile)', `${pc.eq10.toFixed(2)} (${Math.round(pc.eq10Pct)}th)`]); tone = pc.eq10Pct >= 85 ? 1 : pc.eq10Pct <= 15 ? -1 : 0; }
  const cs = S.consumerSentiment; if (cs && cs.v.length) rows.push(['Consumer sentiment (UMich)', `${cs.v[cs.v.length - 1].toFixed(1)}`]);
  if (!rows.length) return null;
  return { v: tone > 0 ? 'Fearful' : tone < 0 ? 'Complacent' : 'Middle', tone, sub: 'Contrarian: heavy put buying (fear) has tended to precede better returns.', rows };
}
async function aicOptions() {
  const M = await aicMx(), V = M && M.vol; if (!V) return null;
  const r = V.ratio, vrp = V.vrp;
  const tone = isNum(r) ? (r < 0.9 ? 1 : r > 1 ? -1 : 0) : null;
  return { v: isNum(r) ? r.toFixed(2) : '—', tone, sub: 'VIX ÷ 3-month VIX. Above 1 = near-term fear (inverted curve); below 0.9 = calm. <a href="#/mechanics/vol">Details →</a>',
    rows: [['VIX', V.lvls && V.lvls['^VIX'] ? V.lvls['^VIX'].v.toFixed(2) : '—'], ['Implied minus realized', isNum(vrp) ? fmt.pp(vrp, 1) + ' pts' : '—']] };
}
async function aicPositioning() {
  const M = await aicMx(), P = (M && M.score && M.score.parts) || [];
  const pick = P.filter(p => /vol-control|trend/i.test(p.k)); if (!pick.length) return null;
  const sc = pick.reduce((a, p) => a + p.s, 0);
  return { v: (sc > 0 ? '+' : '') + sc, tone: Math.sign(sc), sub: pick.map(p => `<b>${esc(p.k)}:</b> ${esc(p.why)}`).join('<br>') + ' <a href="#/smart">13F & flows →</a>' };
}
async function aicCopperGold() {
  const r = await aicRatio('HG=F', 'GC=F'); if (!r || r.length < 70) return null;
  const c3 = aicChg(r, 63);
  return { v: fmt.pct(c3, 1), spark: r, tone: c3 > 0.03 ? 1 : c3 < -0.03 ? -1 : 0, sub: 'Copper vs. gold over 3 months. Rising = industrial demand beating safety demand.' };
}
async function aicNlp() {
  const R = await aicResearch(); if (!R.length) return null;
  return { v: `${R.length} stocks`, sub: 'Latest call transcripts are saved for these; open a company to read them.', rows: R.slice(0, 4).map(r => [`<a href="#/company/${esc(r.t)}">${esc(r.t)}</a>`, (r.tdates && r.tdates[0] && r.tdates[0].date) || '']) };
}

async function aicBreadth() {
  const [M, spy] = await Promise.all([aicMx(), prices('SPY')]); const b = M && M.breadth; if (!b && !spy) return null;
  const rows = [];
  let dd = null; if (spy) { const a = (spy.ac || spy.c).slice(-252); dd = a[a.length - 1] / Math.max(...a) - 1; rows.push(['S&P 500 (SPY) from 52-wk high', `<span class="${cls(dd)}">${fmt.pct(dd, 1)}</span>`]); }
  if (b) { rows.push(['Above 50-day average', b.pct50.toFixed(0) + '%'], ['Above 200-day average', b.pct200.toFixed(0) + '%'], ['New highs / new lows', `${b.nh} / ${b.nl}`]); }
  const p = b ? b.pct200 : null;
  return { v: isNum(p) ? p.toFixed(0) + '%' : fmt.pct(dd, 1), tone: isNum(p) ? (p >= 60 ? 1 : p < 40 ? -1 : 0) : null, sub: 'Share of S&P 500 stocks above their 200-day average. Low participation with the index near highs = narrow market.', rows };
}
async function aicCapex() {
  const R = (await aicResearch()).filter(r => ['MSFT', 'AMZN', 'GOOG', 'GOOGL', 'META', 'ORCL'].includes(r.t));
  const rows = []; let now = 0, prev = 0;
  R.forEach(r => { const q = (r.cfQ || []).map(x => Math.abs(x.capitalExpenditure || 0)); if (q.length < 8) return; const a = q.slice(0, 4).reduce((x, y) => x + y, 0), b = q.slice(4, 8).reduce((x, y) => x + y, 0); now += a; prev += b; rows.push([`<a href="#/company/${esc(r.t)}">${esc(r.t)}</a> <span class="muted">$${fmt.big(a)}</span>`, `<span class="${cls(a / b - 1)}">${fmt.pct(a / b - 1, 0)}</span>`]); });
  if (!prev) return null;
  const g = now / prev - 1;
  return { v: '$' + fmt.big(now), tone: g > 0.15 ? 1 : g < 0 ? -1 : 0, sub: `Combined capex, last 4 quarters: ${fmt.pct(g, 0)} vs. the 4 before. For chip funds, rising = demand still growing.`, rows };
}
async function aicTenYear() {
  const y = await dataFile('data/macro/yields.json'), t = y && y.s && y.s['10Y']; if (!t || t.length < 64) return null;
  const ch = (n) => Math.round((t[t.length - 1] - t[t.length - 1 - n]) * 100);
  return { v: t[t.length - 1].toFixed(2) + '%', sub: '10-year Treasury yield and how far it moved.', rows: [['1 month', ch(21) + ' bp'], ['3 months', ch(63) + ' bp']] };
}
async function aicCorrelation() {
  const T = ['QQQ', 'SCHG', 'SMH', 'BAI'], S = await Promise.all(T.map(t => prices(t).catch(() => null)));
  const rets = S.map(s => { if (!s) return null; const m = new Map(), a = s.ac || s.c; for (let i = 1; i < s.d.length; i++) m.set(s.d[i], a[i] / a[i - 1] - 1); return m; });
  const ok = rets.filter(Boolean); if (ok.length < 2) return null;
  const days = [...ok[0].keys()].filter(d => ok.every(m => m.has(d))).slice(-63);
  const corr = (x, y) => { const n = x.length, mx = x.reduce((a, b) => a + b) / n, my = y.reduce((a, b) => a + b) / n; let c = 0, vx = 0, vy = 0; for (let i = 0; i < n; i++) { c += (x[i] - mx) * (y[i] - my); vx += (x[i] - mx) ** 2; vy += (y[i] - my) ** 2; } return c / Math.sqrt(vx * vy); };
  const cs = []; for (let i = 0; i < ok.length; i++) for (let j = i + 1; j < ok.length; j++) cs.push(corr(days.map(d => ok[i].get(d)), days.map(d => ok[j].get(d))));
  const avg = cs.reduce((a, b) => a + b, 0) / cs.length;
  return { v: avg.toFixed(2), tone: avg > 0.85 ? -1 : avg < 0.6 ? 1 : 0, sub: `Average 3-month correlation of daily returns among ${T.filter((t, i) => S[i]).join(', ')}. Near 1 = they behave like one position.` };
}
async function aicTrend() {
  const A = [['SPY', 'U.S. stocks'], ['EFA', 'International stocks'], ['IEF', 'Treasuries (7–10 yr)'], ['GC=F', 'Gold (commodity stand-in)']];
  const [cash, ...S] = await Promise.all(['SHY', ...A.map(a => a[0])].map(t => prices(t).catch(() => null)));
  const r12 = s => s ? aicChg(s.ac || s.c, 252) : null, c = r12(cash) || 0, rows = []; let up = 0, n = 0;
  A.forEach(([t, l], i) => { const r = r12(S[i]); if (!isNum(r)) return; const x = r - c; n++; if (x > 0) up++; rows.push([l, `<span class="${cls(x)}">${fmt.pct(x, 1)}</span>`]); });
  if (!n) return null;
  return { v: `${up} of ${n} up`, tone: up >= n - 1 ? 1 : up <= 1 ? -1 : 0, sub: '12-month total return above cash (SHY).', rows };
}
async function aicValuation() {
  const F = [['SPY', 'S&P 500'], ['QQQ', 'Nasdaq-100 (growth)'], ['SCHG', 'U.S. large growth'], ['DGRO', 'Dividend growth (value tilt)'], ['EFA', 'International developed'], ['EEM', 'Emerging markets']];
  const rows = F.map(([t, l]) => { const m = D.meta[t]; return m && isNum(m.pe) && m.pe > 0 && m.pe < 80 ? [l, `${m.pe.toFixed(1)}× · ${(100 / m.pe).toFixed(1)}% yield`] : null; }).filter(Boolean);
  if (!rows.length) return null;
  const PH = await dataFile('data/market/pe_hist.json'), cut10 = addDays(new Date().toISOString().slice(0, 10), -3653);
  const sec = Object.entries((PH && PH.sectors) || {}).map(([k, by]) => { const pts = (by.NYSE || Object.values(by)[0] || []).filter(p => p[0] >= cut10); if (pts.length < 24) return null; const now = pts[pts.length - 1][1]; return [k, now, Math.round(pts.filter(p => p[1] <= now).length / pts.length * 100)]; }).filter(Boolean).sort((a, b) => b[2] - a[2]);
  if (sec.length) { rows.push(['<b>Sector P/E vs. its own 10 years</b>', '']); sec.forEach(([k, pe, pct]) => rows.push([esc(k), `${pe.toFixed(1)}× · <span class="${pct >= 80 ? 'down' : pct <= 20 ? 'up' : ''}">${pct}${[,'st','nd','rd'][pct % 100 >> 3 ^ 1 && pct % 10] || 'th'} pct</span>`])); }
  const us = D.meta.SPY && D.meta.SPY.pe, intl = D.meta.EFA && D.meta.EFA.pe;
  return { v: isNum(us) && isNum(intl) ? `${(us / intl - 1) * 100 > 0 ? '+' : ''}${((us / intl - 1) * 100).toFixed(0)}%` : '—', sub: 'U.S. P/E premium over international developed (holdings-weighted P/E; earnings yield = 1 ÷ P/E). Sector percentiles: 90th = pricier than 90% of the last 10 years.', rows };
}
