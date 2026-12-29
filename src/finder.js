/* ===== Finder: the header search also finds DATA, not just tickers =====
   Type a topic ("advance decline", "put/call", "yield curve", "insider buying", "CPI") and the dropdown lists every
   place in the app that shows it. Picking one opens the page, switches to the right tab, scrolls to the card and
   flashes it. Also finds your models, watchlists and every economic series, and "AAPL earnings"-style ticker + topic.
   To add a topic: one row in FIND below — [title, where it lives, route, extra search words, options].
   Options: ls = {localStorage key: value} set before opening (tab memory), h = card heading / tile label to scroll to,
   click = also tap that element (e.g. open a drill-down list). */
const FIND = [
  // ---- Market mechanics › Breadth & credit
  ['Advance/decline line (S&P 500)', 'Market mechanics › Breadth & credit', '#/mechanics/breadth', 'a/d ad adline advance decline advancers decliners cumulative net advances breadth line', { h: 'Advance/decline line' }],
  ['Market breadth (S&P 500): all breadth charts & tiles', 'Market mechanics › Breadth & credit', '#/mechanics/breadth', 'breadth internals participation advance decline above averages highs lows', {}],
  ['Advancers / decliners today (list of stocks)', 'Market mechanics › Breadth & credit', '#/mechanics/breadth', 'a/d ad advancing declining up down stocks count breadth', { h: 'Advancers / decliners', ls: { 'dmwp:mxdr': 'ad' } }],
  ['% of S&P 500 above 20/50/200-day moving averages', 'Market mechanics › Breadth & credit', '#/mechanics/breadth', 'percent above moving average sma 50 day 200 day 20 day breadth participation washed out', { h: '% of S&P 500 above moving averages' }],
  ['New 52-week highs / lows', 'Market mechanics › Breadth & credit', '#/mechanics/breadth', 'new highs new lows 52 week nh nl breadth', { h: 'New 52-wk highs / lows', ls: { 'dmwp:mxdr': 'hl' } }],
  ['McClellan oscillator', 'Market mechanics › Breadth & credit', '#/mechanics/breadth', 'mcclellan summation overbought oversold breadth momentum', { h: 'McClellan oscillator' }],
  ['Up volume % / 90% days', 'Market mechanics › Breadth & credit', '#/mechanics/breadth', 'up volume down volume 90 percent day panic selling capitulation breadth', { h: 'Up volume', ls: { 'dmwp:mxdr': 'uv' } }],
  ['Zweig Breadth Thrust (NYSE)', 'Market mechanics › Breadth & credit', '#/mechanics/breadth', 'zweig thrust breadth thrust signal zbt nyse advancing declining issues', { h: 'Zweig Breadth Thrust' }],
  ['S&P 500 advancing, 10-day average', 'Market mechanics › Breadth & credit', '#/mechanics/breadth', 'percent advancing 10 day average', { h: 'S&P 500 advancing, 10-day avg' }],
  ['Equal-weight vs cap-weight (RSP/SPY)', 'Market mechanics › Breadth & credit', '#/mechanics/breadth', 'rsp spy equal weight cap weight participation concentration breadth', { h: 'Equal-weight ÷ cap-weight' }],
  ['High yield vs Treasuries (HYG/IEF) & credit checks', 'Market mechanics › Breadth & credit', '#/mechanics/breadth', 'credit spreads junk bonds high yield hyg ief lqd investment grade confirmation', { h: 'High yield ÷ Treasuries' }],
  ['Breadth signals (90% days)', 'Market mechanics › Breadth & credit', '#/mechanics/breadth', 'breadth signals 90 down day 90 up day', { h: 'Signals' }],
  // ---- Charts
  ['15-minute chart (1-minute candles)', 'Charts › 15 min', '#/chart', '15 minute 15m 15min one minute 1 minute candles intraday zoom close-up chart', { ls: { 'dmwp:chart': { range: '15 min' } } }],
  ['Hourly chart (5-minute candles)', 'Charts › 1 hour', '#/chart', 'hourly hour 1h 60 minute five minute 5 minute candles intraday zoom close-up chart', { ls: { 'dmwp:chart': { range: '1 hour' } } }],
  // ---- Market mechanics, other tabs
  ['Deployment conditions score', 'Market mechanics › Conditions', '#/mechanics/score', 'conditions score supportive fragile stretched pacing deploy cash tranche', { h: 'Deployment conditions' }],
  ['Dealer gamma (GEX), flip level, call & put walls', 'Market mechanics › Dealer gamma', '#/mechanics/gex', 'gamma gex dealer flip call wall put wall options positioning 0dte', {}],
  ['Unusual options trades', 'Market mechanics › Dealer gamma', '#/mechanics/gex', 'unusual options trades sweeps', { h: 'Unusual options trades' }],
  ['Options flow (sweeps, bought vs sold, opening orders)', 'Market mechanics › Options flow', '#/mechanics/flow', 'options flow tradytics sweeps splits unusual premium bullish bearish calls bought puts bought opening orders', {}],
  ['App version / check for update', 'Settings', '#/settings', 'update new version refresh reload home screen app version cache', { h: 'Appearance' }],
  ['Tradytics API key', 'Settings', '#/settings', 'tradytics key options flow api', { h: 'Live data in this browser' }],
  ['VIX term structure (VIX ÷ VIX3M)', 'Market mechanics › Volatility', '#/mechanics/vol', 'vix vix3m vix9d term structure contango backwardation inverted volatility curve', { h: 'Term structure' }],
  ['Implied vs realized volatility', 'Market mechanics › Volatility', '#/mechanics/vol', 'implied realized volatility vix vol risk premium', { h: 'Implied (VIX) vs realized' }],
  ['Volatility-control funds exposure', 'Market mechanics › Volatility', '#/mechanics/vol', 'vol control target volatility funds risk parity exposure', { h: 'Volatility-control funds' }],
  ['Trend followers (CTAs)', 'Market mechanics › Positioning', '#/mechanics/pos', 'cta trend following managed futures flip levels', { h: 'Trend followers' }],
  ['Leveraged & inverse ETF rebalance', 'Market mechanics › Positioning', '#/mechanics/pos', 'leveraged inverse etf rebalance tqqq sqqq end of day flow', { h: 'Leveraged & inverse ETF rebalance' }],
  ['CFTC Commitments of Traders (COT)', 'Market mechanics › Positioning', '#/mechanics/pos', 'cot cftc commitments of traders speculators net long futures positioning', { h: 'CFTC positioning' }],
  ['ETF creations & redemptions (flows)', 'Market mechanics › Positioning', '#/mechanics/pos', 'etf flows creations redemptions shares outstanding inflows outflows', { h: 'ETF creations & redemptions' }],
  ['Put/call ratios (equity, index, total)', 'Market mechanics › Put/call', '#/mechanics/opt', 'put call ratio pcr cboe sentiment options fear', {}],
  ['Buyback blackout', 'Market mechanics › Calendar flows', '#/mechanics/cal', 'buyback blackout repurchases earnings window', { h: 'Buyback blackout' }],
  ['Options expiration (OpEx) & month end', 'Market mechanics › Calendar flows', '#/mechanics/cal', 'opex options expiration triple witching quad witching vix settlement month end', { h: 'Expirations & month end' }],
  ['Pension & 60/40 rebalance', 'Market mechanics › Calendar flows', '#/mechanics/cal', 'pension rebalance 60 40 balanced fund quarter end flows', { h: 'Pension & balanced-fund rebalance' }],
  ['Turn-of-month effect', 'Market mechanics › Calendar flows', '#/mechanics/cal', 'turn of month seasonality calendar effect', { h: 'Turn-of-month effect' }],
  ['SPY opening gaps & gap fills', 'Market mechanics › Overnight & gaps', '#/mechanics/gap', 'gap up gap down gap fill opening gap overnight session es nq', {}],
  // ---- Markets
  ['U.S. indexes & benchmarks', 'Markets', '#/markets', 'dow s&p nasdaq russell indexes indices benchmarks', { h: 'U.S. indexes' }],
  ['International indexes', 'Markets', '#/markets', 'global world europe asia international indexes ftse dax nikkei', { h: 'International indexes' }],
  ['Movers: gainers, losers, most active', 'Markets', '#/markets', 'top gainers losers most active movers', { h: 'Movers' }],
  ['Sector performance', 'Markets', '#/markets', 'sectors sector returns spdr xlk xlf rotation', { h: 'Sectors' }],
  ['Daily sector breadth', 'Markets', '#/markets', 'sector breadth average move sector heat', { h: 'Daily sector breadth' }],
  ['Industries', 'Markets', '#/markets', 'industry groups industries performance', { h: 'Industries' }],
  ['Commodities', 'Markets', '#/markets', 'oil gold silver copper natural gas commodities', { h: 'Commodities' }],
  ['Currencies (FX)', 'Markets', '#/markets', 'fx forex dollar dxy euro yen currencies', { h: 'Currencies' }],
  ['Crypto', 'Markets', '#/markets', 'bitcoin ethereum crypto btc eth', { h: 'Crypto' }],
  // ---- Overnight
  ['Futures board', 'Overnight & 24/7', '#/overnight', 'futures es nq ym rty overnight treasury futures zn', { h: 'Futures' }],
  ['Pre-market & after-hours movers', 'Overnight & 24/7', '#/overnight', 'premarket pre market after hours extended hours overnight 23/5 movers', { h: 'Pre-market' }],
  ['24/7 stocks & commodities (Hyperliquid)', 'Overnight & 24/7', '#/overnight', 'hyperliquid 24 7 weekend trading', { h: '24/7 stocks' }],
  // ---- Economy
  ['Treasury yield curve', 'Economy', '#/economy', 'yield curve treasuries rates inversion 2s10s', { h: 'Treasury yield curve' }],
  ['Curve spreads (10Y−2Y, 10Y−3M)', 'Economy', '#/economy', '2s10s 10y 2y 3m spread inversion recession', { h: 'Curve spreads' }],
  ['Yields by maturity', 'Economy', '#/economy', 'treasury yields tenor maturity 10 year 2 year rates', { h: 'Yields by maturity' }],
  ['Treasury yield history as a ticker (US10Y, US2Y … US30Y, UST = all)', 'Historical prices', '#/history', 'us10y us2y us5y us30y us3m us1y ust tnx tyx fvx irx 10 year yield history treasury yield ticker zfusd ztusd znusd zbusd actual yield', { ls: { 'dmwp:htab': 'Price history' } }],
  ['Historical yields by maturity (back to 1962)', 'Economy', '#/economy', 'treasury yield history historical rates on a date curve 1962 1980s 2008 10 year 2 year 5 year 30 year past yields zfusd ztusd znusd zbusd', { h: 'Historical yields by maturity' }],
  ['Fed funds rate decisions (FOMC hikes, cuts, holds) vs price moves', 'Economy › Fed funds rate', '#/economy', 'fomc fed decision decisions rate hike cut hold meeting powell warsh dot plot federal funds target range rate changes reaction spy after fed', { h: 'Fed funds rate decisions', ls: { 'dmwp:eck': 'federalFunds', 'dmwp:fed': { open: true } } }],
  ['Equity risk premium', 'Economy', '#/economy', 'erp equity risk premium damodaran', { h: 'Equity risk premium' }],
  ['CPI, year over year (inflation rate)', 'Economy › Inflation', '#/economy', 'cpi yoy inflation rate consumer prices', { ls: { 'dmwp:eck': 'CPIyoy' } }],
  ['Economic calendar', 'Economy · Calendars', '#/calendar', 'economic releases cpi jobs report fomc fed calendar data releases', { ls: { 'dmwp:caltab': 'eco' } }],
  // ---- Calendars
  ['Earnings calendar', 'Calendars', '#/calendar', 'earnings dates reports upcoming earnings season', { ls: { 'dmwp:caltab': 'earn' } }],
  ['Dividend calendar (ex-dates)', 'Calendars', '#/calendar', 'dividends ex dividend ex date payable', { ls: { 'dmwp:caltab': 'div' } }],
  ['IPO calendar', 'Calendars', '#/calendar', 'ipo new issues listings', { ls: { 'dmwp:caltab': 'ipo' } }],
  ['Stock splits calendar', 'Calendars', '#/calendar', 'splits reverse split', { ls: { 'dmwp:caltab': 'spl' } }],
  // ---- Smart money
  ['Insider buying & selling heat map', 'Smart money', '#/smart', 'insider buying selling heat map form 4 congress cluster', { ls: { 'dmwp:smart': { tab: 'heat' } } }],
  ['Insider trades (Form 4)', 'Smart money', '#/smart', 'insiders form 4 executives buying selling', { ls: { 'dmwp:smart': { tab: 'ins' } } }],
  ['Congress trades', 'Smart money', '#/smart', 'congress senators representatives stock act pelosi', { ls: { 'dmwp:smart': { tab: 'congress' } } }],
  ['Active ETF flows (what active managers bought)', 'Smart money', '#/smart', 'active etf flows blue horseshoe managers buying selling', { ls: { 'dmwp:smart': { tab: 'af' } } }],
  ['13F managers (hedge funds, Buffett…)', 'Smart money', '#/smart', '13f hedge funds managers institutional berkshire buffett', { ls: { 'dmwp:smart': { tab: 'mgr' } } }],
  ['Latest 13F filings', 'Smart money', '#/smart', '13f filings institutional', { ls: { 'dmwp:smart': { tab: 'f13' } } }],
  // ---- Screener
  ['Stock screener', 'Screener', '#/screener', 'screen filter stocks dividend yield beta market cap', { ls: { 'dmwp:scr': { u: 'stocks' } } }],
  ['ETF screener', 'Screener', '#/screener', 'etf screen filter', { ls: { 'dmwp:scr': { u: 'etf' } } }],
  ['S&P 500 members', 'Screener', '#/screener', 'sp500 constituents members list', { ls: { 'dmwp:scr': { u: 'sp500' } } }],
  ['Nasdaq-100 members', 'Screener', '#/screener', 'ndx qqq constituents members', { ls: { 'dmwp:scr': { u: 'nasdaq100' } } }],
  ['Dow 30 members', 'Screener', '#/screener', 'dow jones djia constituents members', { ls: { 'dmwp:scr': { u: 'dow30' } } }],
  // ---- Filings & events
  ['8-K filings by tracked companies', 'Filings & events', '#/events/filings', '8k sec filings material events', {}],
  ['13D / 13G stakes (5%+ holders)', 'Filings & events', '#/events/stakes', '13d 13g activist 5 percent stakes', {}],
  ['Mergers & acquisitions', 'Filings & events', '#/events/deals', 'm&a mergers acquisitions deals takeover', {}],
  ['Earnings-call transcripts (newest)', 'Filings & events', '#/events/transcripts', 'conference call transcripts', {}],
  ['Market news', 'Filings & events', '#/events/news', 'headlines news', {}],
  ['Index changes (S&P 500, Nasdaq-100, Dow adds/deletes)', 'Filings & events', '#/events/index', 'index additions deletions rebalance reconstitution', {}],
  ['Ticker changes & delistings', 'Filings & events', '#/events/tickers', 'symbol change delisted', {}],
  // ---- Funds, models, tools
  ['Which funds hold a stock?', 'Funds', '#/funds', 'fund ownership holders etf holding look up', { h: 'Which funds hold a stock' }],
  ['Holdings changes (fund buys & sells)', 'Holdings changes', '#/changes', 'fund holdings changes adds trims new positions', {}],
  ['Composite builder', 'Models', '#/models/composite', 'composite blend sleeves', {}],
  ['Compare models', 'Models', '#/models/compare', 'model comparison side by side control current baseline proposed buys sells trades', {}],
  ['Return attribution between models (what drove the difference)', 'Models › Compare › Side by side', '#/models/compare', 'attribution contribution driver gap why outperform underperform compare models', {}],
  ['Risk contribution by holding (compare models)', 'Models › Compare › Side by side', '#/models/compare', 'risk contribution share of risk diversification ratio concentration', {}],
  ['Rolling returns & drawdowns (compare models)', 'Models › Compare › Side by side', '#/models/compare', 'rolling 1 year 3 month consistency drawdown underwater recovery', {}],
  ['Model correlation, up/down months, characteristics & cost', 'Models › Compare › Side by side', '#/models/compare', 'correlation matrix up months down months batting average yield income cost per million pe style box regions', {}],
  ['What-if model (edit weights live, compare side by side)', 'Models › Compare › What-if', '#/models/compare', 'what if sandbox hypothetical proposed change weights test live', {}],
  ['Stock intersection / fund overlap matrix', 'Models › Compare › Side by side', '#/models/compare', 'overlap intersection duplicate holdings same stocks funds', {}],
  ['Risk vs. the S&P 500: total risk, beta, 95% six-month range', 'Models › Compare › Side by side', '#/models/compare', 'risk number score beta sp500 volatility range expected loss six month', {}],
  ['Factor exposures & factor scenarios (compare models)', 'Models › Compare › Side by side', '#/models/compare', 'factor regression beta size value momentum quality low volatility scenario shock', {}],
  ['Saved comparisons (snapshots)', 'Models › Compare › Saved comparisons', '#/models/compare', 'saved snapshot archive history since saved decision', {}],
  ['Watchlist of a model\'s top stocks (50% of its stocks, or over 1%) · top stocks over time', 'Models › model › Holdings', '#/models', 'watchlist stocks over 1% look through biggest positions market cap over time concentration share of portfolio', {}],
  ['Cheapest mix with less overlap (lower expense ratio, same stocks)', 'Models › model › Holdings', '#/models', 'cheapest expense ratio fee reduce overlap replicate index cheaper fiduciary optimizer', {}],
  ['Fund distributions: last dividend / interest / capital gain, short- vs long-term split', 'Fund page', '#/funds/VOO', 'distribution dividend interest capital gain short term long term cap gain ex-date payable per share nav yield year-end', {}],
  ['Custom assets: real estate, land, business, private funds, coins, collectibles, annuities, single bonds', 'Custom assets', '#/assets', 'custom asset house home rental property farmland land business private equity fund alternative coin gold silver collectible annuity myga bond cd appraisal valuation manual', {}],
  ['Model comparison report (holdings differences)', 'Models › Compare', '#/report/compare', 'click report compare models side by side holdings differences added removed overlap turnover print pdf', {}],
  ['Model version history (rate my past decisions)', 'Models › Version History', '#/models', 'version history versions past changes decisions what if never changed old allocation scorecard batting average rate', { ls: { 'dmwp:mtab': 'Version History' } }],
  ['Efficient frontier optimizer', 'Models › Efficient Frontier', '#/models', 'efficient frontier optimizer max sharpe min volatility mean variance', { ls: { 'dmwp:mtab': 'Efficient Frontier' } }],
  ['Model risk (volatility, drawdown, beta)', 'Models › Risk', '#/models', 'model risk drawdown volatility sharpe', { ls: { 'dmwp:mtab': 'Risk' } }],
  ['Model exposure (asset class, sector look-through)', 'Models › Exposure', '#/models', 'look through exposure allocation asset class sector', { ls: { 'dmwp:mtab': 'Exposure' } }],
  ['Bond / CD calculator', 'Bonds & CDs', '#/bonds', 'bond cd cusip yield to maturity calculator', {}],
  ['Historical prices', 'Historical prices', '#/history', 'price history old prices', { ls: { 'dmwp:htab': 'Price history' } }],
  ['Prices on specific dates', 'Historical prices', '#/history', 'price on date cost basis', { ls: { 'dmwp:htab': 'Prices on dates' } }],
  ['Date-of-death valuation', 'Date-of-death valuation', '#/dod', 'dod date of death step up estate valuation high low mean', {}],
  ['Alerts', 'Alerts', '#/alerts', 'price alerts notifications', {}],
  ['AI investment committee', 'AI investment committee', '#/committee', 'ai committee opinions', {}],
  ['Ask Jeeves (ask for any data point)', 'Ask Jeeves', '#/jeeves', 'ask question ai plain english', {}],
  ['How numbers are calculated', 'Methodology', '#/methodology', 'methodology formulas how calculated definitions', {}],
  ['Data status & sources', 'Settings', '#/settings', 'data status robot health keys sources', { h: 'Data status' }],
];
/* ticker + topic → company research tab (or chart / fund page) */
const FIND_CO = [['ov', 'Overview', 'overview profile about key numbers peers'], ['fin', 'Financials', 'financials income statement balance sheet cash flow revenue margins segments valuation'],
  ['an', 'Analysts', 'analysts ratings price target estimates upgrades downgrades'], ['ern', 'Earnings', 'earnings eps surprise transcript next report guidance'],
  ['own', 'Ownership', 'ownership institutional 13f insiders holders executives'], ['news', 'News & filings', 'news filings sec 10k 10q press releases']];

const FX = { econ: null, econTried: false };
const fNorm = s => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/÷/g, ' ').replace(/[^a-z0-9%]+/g, ' ').trim();
function fScore(q, title, page, kw) {
  const toks = fNorm(q).split(' ').filter(Boolean); if (!toks.length) return 0;
  const T = fNorm(title).split(' '), K = fNorm(kw).split(' '), P = fNorm(page).split(' ');
  let s = 0;
  for (const t of toks) {
    const hit = ws => ws.some(w => w === t) ? 2 : ws.some(w => w.startsWith(t)) ? 1 : 0;
    const a = hit(T) * 3, b = hit(K) * 2, c = hit(P);
    if (!a && !b && !c) return 0;
    s += Math.max(a, b, c);
  }
  const nq = fNorm(q); if (nq.length > 2 && fNorm(title).includes(nq)) s += 6; else if (nq.length > 2 && fNorm(kw).includes(nq)) s += 3;
  return s;
}
function findEntries() {
  const out = FIND.map(([t, p, go, k, o], n) => ({ t, p, go, k, o, n }));
  (WS.models || []).forEach(m => out.push({ t: m.name || 'Model', p: 'Model portfolio', go: '#/models/' + m.id, k: 'model portfolio', o: {} }));
  (WS.watchlists || []).forEach(w => out.push({ t: w.name || 'Watchlist', p: 'Watchlist', go: '#/watch', k: 'watchlist list', o: { ls: { 'dmwp:wl': w.id } } }));
  if (FX.econ) Object.entries(FX.econ).forEach(([key, s]) => out.push({ t: s.label || key, p: 'Economy › ' + (s.grp || 'indicators'), go: '#/economy', k: 'economic indicator ' + key + ' ' + (s.grp || ''), o: { ls: { 'dmwp:eck': key } } }));
  if (EDITION === 'free' && typeof FMPX !== 'undefined' && !FMPX.on()) return out.filter(e => !FREE_HIDE.some(v => e.go.startsWith('#/' + v)));
  return out;
}
async function findLoadEcon() {   // economic series labels (CPI, unemployment, retail sales…) so each is searchable
  if (FX.econTried) return; FX.econTried = true;
  try { const E = await dataFile('data/macro/econ.json'); if (E && E.series) FX.econ = E.series; } catch (e) { }
}
function findData(q, pool) {
  if (fNorm(q).length < 2) return [];
  let res = findEntries().map(e => ({ ...e, s: fScore(q, e.t, e.p, e.k) })).filter(e => e.s > 0);
  // "AAPL earnings": ticker first, then a company-page topic
  const m = q.trim().match(/^([A-Za-z.^=-]{1,10})\s+(.+)$/);
  if (m) {
    const T = m[1].toUpperCase();
    if (pool.includes(T) || D.meta[T]) {
      FIND_CO.forEach(([k, lab, kw]) => { const s = fScore(m[2], lab, '', kw); if (s) res.push({ t: `${T} · ${lab}`, p: 'Company research', go: '#/company/' + encodeURIComponent(T), o: { ls: { 'dmwp:cotab': k } }, s: s + 10 }); });
      if (fScore(m[2], 'chart', '', 'chart price graph candles') > 0) res.push({ t: `${T} · Chart`, p: 'Charts', go: '#/chart/' + encodeURIComponent(T), o: {}, s: 12 });
      if (fScore(m[2], 'holdings', '', 'holdings fund page sectors top 10 expense ratio') > 0) res.push({ t: `${T} · Fund page`, p: 'Funds', go: '#/funds/' + encodeURIComponent(T), o: {}, s: 11 });
    }
  }
  return res.sort((a, b) => b.s - a.s || (a.n ?? 999) - (b.n ?? 999)).slice(0, 7);   // ties: catalog order (most-used first)
}
/* open a found item: set the tab memory, go to the page, then scroll to the card and flash it */
async function findGo(e) {
  for (const [k, v] of Object.entries(e.o.ls || {})) LS.set(k, v && typeof v === 'object' && !Array.isArray(v) ? { ...LS.get(k, {}), ...v } : v);
  if (location.hash === e.go) await route(); else nav(e.go);
  if (!e.o.h) return;
  const want = fNorm(e.o.h);
  for (let i = 0; i < 40; i++) {   // pages draw after their data arrives; look for ~10 s
    await new Promise(r => setTimeout(r, 250));
    const el = $$('h1,h2,h3,summary,.tile b,.card b', main()).find(x => fNorm(x.textContent).startsWith(want));
    if (el) {
      const box = el.closest('.tile, .card') || el;
      box.scrollIntoView({ behavior: 'smooth', block: 'center' });
      box.classList.remove('fflash'); void box.offsetWidth; box.classList.add('fflash');
      return;
    }
  }
}
/* fallback when nothing matches: hand the question to Ask Jeeves */
async function findAsk(q) {
  nav('#/jeeves');
  for (let i = 0; i < 20; i++) { await new Promise(r => setTimeout(r, 150)); const inp = $('#jvQ'); if (inp) { inp.value = q; if (typeof jaGrow === 'function') jaGrow.fit(inp); const b = $('#jvGo'); if (b) b.click(); return; } }
}
