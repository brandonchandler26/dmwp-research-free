/* ===== Data transparency: where every number comes from and how it's calculated =====
   METHOD[key] = { t: name, src: 'FMP …' | 'Calculated' | 'Robot', how: formula / rule, inputs, note }.
   mi(key) renders a small ⓘ; tapping it opens a popover with the entry. #/methodology lists everything.
   Standard: if the tool computes a number, say so and give the formula; if it shows FMP's own number, name the
   FMP endpoint and field. Where two sources legitimately differ (closing vs intraday highs), show both, labeled. */
const METHOD = {
  // ---- prices
  'price.last': { g: 'Prices', t: 'Last price', src: 'FMP batch-quote (live) · official close from FMP daily bars after the session', how: 'During the regular session (9:30–4:00 ET): the latest trade from FMP. After the close: the exchange\'s official closing price (the daily bar), so it matches the chart and statements. Pre-market / after-hours trades are shown separately.', inputs: 'FMP batch-quote; FMP historical-price-eod/full' },
  'price.ext': { g: 'Prices', t: 'Pre-market / after-hours / overnight', src: 'FMP batch-aftermarket-trade', how: 'Latest extended-hours trade. Shown from 4:00 am to 9:30 am ET (pre) and from the close until 4:00 am the next weekday, weekends and holidays. A trade made 9:00 pm–4:00 am ET (the 23/5 overnight session on Nasdaq / NYSE Arca, from Dec 6, 2026) is labeled Overnight; 4–8 pm is After hours. A trade older than the latest close is never shown. Change = extended price − regular-session price.', inputs: 'FMP batch-aftermarket-trade' },
  'price.series': { g: 'Prices', t: 'Daily price history', src: 'FMP historical-price-eod/full and /dividend-adjusted (robot, nightly; live for untracked tickers)', how: 'Split-adjusted daily open/high/low/close/volume, plus a dividend-adjusted close (every dividend reinvested on its ex-date). A bar for a session that hasn\'t closed is never used as a close.', inputs: 'FMP' },
  // ---- returns
  'ret.period': { g: 'Returns', t: 'Period returns (1M, 3M, 6M, 1Y…)', src: 'Calculated', how: 'Return = latest price ÷ the close on or before the same calendar date back − 1 (1Y on Dec 1 starts from the Dec 1 close a year earlier, or the last close before it). Total return uses the dividend-adjusted close; price return uses the plain close. During the session the latest price is the live FMP price.', inputs: 'Daily closes (FMP)', note: 'Same convention as Koyfin and Morningstar. Platforms that count trading days (252 per year) can differ by a day\'s move.' },
  'ret.todate': { g: 'Returns', t: 'MTD / QTD / YTD', src: 'Calculated', how: 'Measured from the last close of the prior month / quarter / year (YTD from the Dec 31 close).', inputs: 'Daily closes (FMP)' },
  'ret.ann': { g: 'Returns', t: 'Annualized returns (CAGR)', src: 'Calculated', how: 'Annualized = (1 + cumulative return over the period)^(1 ÷ years) − 1. Applied to periods of 2 years and longer. Example: +219.7% over 3 years = 3.197^(1/3) − 1 = 47.3% a year.', inputs: 'Cumulative period return (above)' },
  'ret.cal': { g: 'Returns', t: 'Calendar-year returns', src: 'Calculated', how: 'Dec 31 close of the year ÷ Dec 31 close of the prior year − 1.', inputs: 'Daily closes (FMP)' },
  'ret.si': { g: 'Returns', t: 'Since inception', src: 'Calculated', how: 'From the first close on file; annualized when longer than one year.', inputs: 'Daily closes (FMP)' },
  'ret.measure': { g: 'Returns', t: 'Chart press-and-drag', src: 'Calculated', how: '% change between the two closes you select (price or total return, matching the chart\'s switch).', inputs: 'Daily closes (FMP)' },
  'ret.fmp': { g: 'Returns', t: 'FMP stock-price-change (not used for returns)', src: 'FMP stock-price-change', how: 'FMP\'s own 1D–10Y figures are cumulative price returns (not annualized, no dividends). The app no longer shows them as returns, so every page agrees with the chart.', inputs: '—' },
  // ---- technicals
  'sma': { g: 'Technicals', t: '50- / 200-day moving average', src: 'Calculated', how: 'Simple average of the last 50 (or 200) daily closes. "vs SMA" = latest price ÷ SMA − 1, using the live price during the session.', inputs: 'Daily closes (FMP)', note: 'FMP\'s quote also carries priceAvg50/200; values can differ by a day because FMP may include today\'s price.' },
  'ema': { g: 'Technicals', t: 'EMA 20', src: 'Calculated', how: 'Exponential moving average, k = 2 ÷ (n + 1), seeded with the simple average of the first n closes.', inputs: 'Daily closes' },
  'rsi': { g: 'Technicals', t: 'RSI 14', src: 'Calculated', how: 'Wilder\'s RSI: average gain and average loss over 14 days, smoothed as (prior × 13 + today) ÷ 14; RSI = 100 − 100 ÷ (1 + avg gain ÷ avg loss). Run over the full history, so it converges to the value other platforms show.', inputs: 'Daily closes' },
  'macd': { g: 'Technicals', t: 'MACD 12, 26, 9', src: 'Calculated', how: 'MACD = EMA12 − EMA26 of closes; signal = EMA9 of MACD; histogram = MACD − signal.', inputs: 'Daily closes' },
  'boll': { g: 'Technicals', t: 'Bollinger bands 20, 2', src: 'Calculated', how: '20-day simple average ± 2 standard deviations of the last 20 closes (population standard deviation).', inputs: 'Daily closes' },
  'hi52.intra': { g: 'Technicals', t: '52-week high / low', src: 'Calculated from FMP daily bars', how: 'Highest daily high and lowest daily low over the sessions after the close on/before the same date last year (intraday range — the convention FactSet and brokerages use). "From 52-wk high" = latest price ÷ that high − 1. The same rule on every page (chart, watchlists, company page, Ask Jeeves).', inputs: 'FMP daily high/low', note: 'FMP\'s quote also reports yearHigh/yearLow; Ask Jeeves shows it beside ours as a cross-check.' },
  'hi52.close': { g: 'Technicals', t: '52-week closing range', src: 'Calculated', how: 'Highest and lowest daily close over the same 52-week window — narrower than the intraday range because it ignores intraday spikes.', inputs: 'Daily closes' },
  'avgvol': { g: 'Technicals', t: 'Average volume (3 months)', src: 'Calculated', how: 'Mean daily share volume over the last 63 sessions; dollar volume = shares × latest price. Under $1M/day is flagged as thinly traded.', inputs: 'FMP daily volume' },
  // ---- risk
  'vol': { g: 'Risk', t: 'Volatility (1Y / 3Y / 5Y)', src: 'Calculated', how: 'Standard deviation of daily total returns over the window (sample, n − 1) × √252.', inputs: 'Dividend-adjusted closes' },
  'sharpe': { g: 'Risk', t: 'Sharpe ratio', src: 'Calculated', how: '(Annualized total return − average 13-week T-bill yield over the window) ÷ annualized volatility.', inputs: 'Dividend-adjusted closes; ^IRX (FMP)' },
  'sortino': { g: 'Risk', t: 'Sortino ratio', src: 'Calculated', how: '(Annualized return − T-bill) ÷ downside deviation (daily returns below the daily T-bill rate, × √252).', inputs: 'Dividend-adjusted closes; ^IRX' },
  'mdd': { g: 'Risk', t: 'Max drawdown', src: 'Calculated', how: 'Largest peak-to-trough fall in the dividend-adjusted price over the window.', inputs: 'Dividend-adjusted closes' },
  'risk.spx': { g: 'Risk', t: 'Risk vs. the S&P 500 (Compare models)', src: 'Calculated', how: 'Total risk = the model\'s daily volatility ÷ SPY\'s over the same days (100% = as bumpy as the S&P 500). Beta = covariance ÷ SPY\'s variance, which equals total risk × correlation. 95% six-month range = half the period\'s average T-bill yield ± 1.96 × daily volatility × √126, assuming normal returns. Replaced a 1–99 score on Dec 22, 2026.', inputs: 'Model back-test returns, SPY dividend-adjusted closes, 13-week T-bill' },
  'beta': { g: 'Risk', t: 'Beta / correlation / capture', src: 'Calculated', how: 'Beta = covariance ÷ variance of the benchmark\'s returns over 3 years. Fund pages use 36 monthly total returns vs SPY; watchlists use aligned daily returns vs the chosen benchmark. Up/down capture = average fund return ÷ average benchmark return in up / down months.', inputs: 'Dividend-adjusted closes' },
  'calmar': { g: 'Risk', t: 'Calmar 3Y', src: 'Calculated', how: '3-year annualized return ÷ |3-year max drawdown|.', inputs: 'Dividend-adjusted closes' },
  // ---- fundamentals
  'fmp.ratios': { g: 'Fundamentals', t: 'Valuation & quality ratios (P/E, P/B, P/S, margins, ROE…)', src: 'FMP ratios-ttm / key-metrics-ttm', how: 'FMP\'s trailing-twelve-month figures, shown as FMP reports them: P/E = price ÷ TTM diluted EPS; margins = TTM profit ÷ TTM revenue; ROE = TTM net income ÷ average equity; EV = market cap + debt − cash.', inputs: 'FMP', note: 'Other providers can differ on adjustments (non-GAAP EPS, share counts, fiscal periods).' },
  'fmp.mcap': { g: 'Fundamentals', t: 'Market cap', src: 'FMP quote / profile', how: 'Shares outstanding × price, as FMP reports it.', inputs: 'FMP' },
  'fmp.statements': { g: 'Fundamentals', t: 'Financial statements', src: 'FMP income-statement / balance-sheet-statement / cash-flow-statement', how: 'As FMP standardizes them from the 10-K / 10-Q. Ask Jeeves links each row to the filing submitted that day.', inputs: 'SEC filings via FMP' },
  'fpe': { g: 'Fundamentals', t: 'Forward P/E', src: 'Calculated', how: 'Latest price ÷ consensus EPS for the next fiscal year not yet reported (FMP analyst-estimates, average estimate).', inputs: 'Price; FMP analyst-estimates' },
  'fwd.ntm': { g: 'Fundamentals', t: 'Forward P/E, EPS growth and PEG (next 12 months)', src: 'Calculated', how: 'NTM EPS = time-weighted blend of consensus EPS for the current and next fiscal years (weight on the current year = share of it still ahead), the way Koyfin and most terminals show it. Fwd P/E = latest price ÷ NTM EPS. EPS growth = NTM EPS ÷ LTM EPS − 1, where LTM is the same blend one year back (prior and current fiscal year), so both sides are on the analysts\' adjusted basis and a year that has ended but not been reported doesn\'t distort it; if the prior year is missing, LTM = the last 4 reported quarters. PEG = Fwd P/E ÷ EPS growth in %. n/m when EPS or growth is zero or negative, or when estimates are in a different currency from the price (foreign ADRs).', inputs: 'FMP analyst-estimates (annual, average estimate), FMP earnings, latest price', note: 'PEG here uses one year of expected growth, so it swings more than a 3–5 year PEG. FMP\'s own PEG and Fwd PEG are shown separately on the company page.' },
  'fmp.estimates': { g: 'Fundamentals', t: 'Estimates, targets, ratings', src: 'FMP analyst-estimates / price-target-consensus / grades-consensus / grades-historical', how: 'Shown as FMP reports them. Ratings over time are FMP\'s monthly counts of Strong Buy … Strong Sell.', inputs: 'FMP' },
  'fmp.dcf': { g: 'Fundamentals', t: 'DCF value; Altman Z; Piotroski F', src: 'FMP discounted-cash-flow / financial-scores', how: 'FMP\'s own model outputs, shown unchanged.', inputs: 'FMP' },
  'emp': { g: 'Fundamentals', t: 'Employees', src: 'FMP historical-employee-count', how: 'Headcount reported in each 10-K; change vs the prior filing.', inputs: 'SEC 10-K via FMP' },
  // ---- funds
  'fund.facts': { g: 'Funds', t: 'Expense ratio, AUM, NAV, holdings count', src: 'FMP etf/info (robot copies into meta.json)', how: 'As the issuer reports through FMP.', inputs: 'FMP' },
  'fund.pe': { g: 'Funds', t: 'Fund P/E, P/B, P/S, P/CF', src: 'Calculated (robot)', how: 'Weighted harmonic mean of the holdings: 1 ÷ Σ(weight × earnings yield), Morningstar\'s method. Holdings from FMP etf/holdings or SEC N-PORT; per-stock TTM ratios from FMP bulk files. Published only when ≥ 50% of the fund matches. Market caps over $8T are dropped as bad data.', inputs: 'FMP holdings + ratios-ttm-bulk' },
  'fund.mix': { g: 'Funds', t: 'Asset, bond-issuer and country mix', src: 'SEC N-PORT via FMP funds/disclosure', how: 'Latest N-PORT filing; cash = 100% − listed securities.', inputs: 'SEC N-PORT' },
  // ---- market pages
  'mkt.sectors': { g: 'Market pages', t: 'Sector returns', src: 'Calculated from SPDR sector ETFs; FMP sector-performance for 1D', how: '1D and the 10-day heat table use FMP\'s equal-weighted sector average. 1W–1Y use the sector ETFs (XLK, XLU…), because compounding an equal-weighted average over months gives misleading results.', inputs: 'FMP' },
  'mkt.tiles': { g: 'Market pages', t: 'Markets tiles', src: 'FMP live quote; line from FMP 5-minute bars', how: '% = live price ÷ prior close − 1. The line is today\'s 5-minute closes across the full session with a dotted line at the prior close; green when up on the day, red when down.', inputs: 'FMP batch-quote, historical-chart/5min' },
  'mkt.sectorpe': { g: 'Market pages', t: 'Sector P/E vs its own history', src: 'FMP historical-sector-pe (robot)', how: 'Percentile = share of the last 10 years of readings at or below today\'s P/E.', inputs: 'FMP' },
  'mkt.revisions': { g: 'Market pages', t: 'Rating revisions breadth', src: 'Calculated from FMP grades-historical', how: 'For each stock: (Strong Buy + Buy) ÷ all ratings now vs ~3 months ago. Breadth = rising ÷ (rising + falling), counting moves over 1 point. Fund rows weight each holding by its fund weight.', inputs: 'FMP monthly rating counts; robot holdings' },
};
/* the free edition names its own feeds (METHOD_FREE in free.js); entries that need FMP say so */
function methodOf(key) {
  const m = METHOD[key]; if (!m || !freeFeed()) return m;
  const f = METHOD_FREE[key];
  if (f) return { ...m, note: undefined, ...f };
  const yf = x => x && x.replace(/ \((live )?FMP\)/g, '').replace(/Calculated from FMP daily bars/, 'Calculated').replace(/^FMP daily/, 'Daily').replace(/\bFMP\b(?! )/g, 'Tiingo / Yahoo Finance');
  if (/^Calculated/.test(m.src) && !/FMP/.test(yf(m.src) + yf(m.how) + yf(m.inputs))) return { ...m, src: yf(m.src), inputs: yf(m.inputs), note: /FMP/.test(m.note || '') ? undefined : m.note };
  return { ...m, src: m.src + ' — needs your own FMP key' };
}
function mi(key, label) {
  const m = methodOf(key); if (!m) return '';
  return `<button type="button" class="mi" data-mi="${esc(key)}" title="${esc(m.src)}" aria-label="How ${esc(label || m.t)} is calculated">ⓘ</button>`;
}
function miHTML(key) {
  const m = methodOf(key); if (!m) return '';
  const calc = /^Calculated/.test(m.src);
  return `<div class="row between" style="gap:8px"><b>${esc(m.t)}</b><span class="badge" style="${calc ? 'color:#1F4E8C;background:#E2ECF8' : 'color:#1F7A44;background:#E3F2E8'}">${calc ? 'Calculated by the tool' : 'Shown as reported'}</span></div>
    <div class="small" style="margin-top:6px"><b>Source:</b> ${esc(m.src)}</div>
    <div class="small" style="margin-top:4px"><b>How:</b> ${esc(m.how)}</div>
    ${m.inputs ? `<div class="tiny muted" style="margin-top:4px">Inputs: ${esc(m.inputs)}</div>` : ''}${m.note ? `<div class="tiny muted" style="margin-top:4px">Note: ${esc(m.note)}</div>` : ''}
    <div class="tiny" style="margin-top:6px"><a href="#/methodology">All calculation methods →</a></div>`;
}
/* one popover for the whole app */
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('.mi');
  const pop = document.getElementById('miPop');
  if (!b) { if (pop && !e.target.closest('#miPop')) pop.remove(); return; }
  e.preventDefault(); e.stopPropagation();
  if (pop && pop.dataset.k === b.dataset.mi) { pop.remove(); return; }
  if (pop) pop.remove();
  const p = document.createElement('div'); p.id = 'miPop'; p.dataset.k = b.dataset.mi; p.className = 'mipop'; p.innerHTML = miHTML(b.dataset.mi);
  const host = SCROLL.app ? SCROLL.box() : document.body, o = SCROLL.app ? host.getBoundingClientRect() : { left: 0, top: 0 };   // inside what scrolls, so it moves with the number
  host.appendChild(p);
  const r = b.getBoundingClientRect(), w = Math.min(360, window.innerWidth - 16);
  p.style.width = w + 'px'; p.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left - o.left + SCROLL.el().scrollLeft - w / 2)) + 'px'; p.style.top = (r.bottom - o.top + SCROLL.y() + 6) + 'px';
}, true);
function vMethodology() {
  const shown = Object.entries(METHOD).filter(([k]) => !(freeFeed() && k === 'ret.fmp')), groups = [...new Set(shown.map(([, m]) => m.g))];
  main().innerHTML = `<h1>How numbers are calculated</h1>
    <p class="small">Full transparency: every figure in the app is either <b>shown as reported</b> by its source (named below${feed(' with the exact FMP endpoint', '')}) or <b>calculated by the tool</b> (formula below). Tap the ⓘ next to a number anywhere in the app to see its entry. ${feed('Raw prices and fundamentals come from Financial Modeling Prep; the robot copies them nightly and the browser pulls live with your FMP key.', 'Prices come from Tiingo and Yahoo Finance, dividends from Yahoo Finance, the economy and yields from FRED; your robot collects them nightly with your own keys.')}</p>
    <div class="notice small"><b>Checking a number against FactSet or a brokerage screen?</b> The usual reasons two correct numbers differ, in order: price vs. total return · calendar-date vs. trading-day periods · annualized vs. cumulative · closing vs. intraday highs/lows · GAAP vs. adjusted EPS · the moment the price was taken. The chart's press-and-drag measure and every table's CSV export let you recompute any figure.</div>
    ${groups.map(g => `<div class="card"><h2>${esc(g)}</h2>${shown.filter(([, m]) => m.g === g).map(([k, m]) => `<div id="m-${esc(k)}" style="padding:8px 0;border-bottom:1px solid var(--line)">${miHTML(k).replace(/<div class="tiny" style="margin-top:6px"><a href="#\/methodology">.*?<\/a><\/div>/, '')}</div>`).join('')}</div>`).join('')}
    ${EDITION === 'free' ? '' : '<p class="tiny muted">Full detail for models, back-tests, the optimizer, fund statistics and market mechanics: project doc "03-methodology".</p>'}`;
}
