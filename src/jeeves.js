/* ===== Ask Jeeves: natural-language questions -> FMP data, with primary sources =====
   Three layers, one plan format:
   1. Learned rules: questions an AI answered successfully on another device, saved as templates and synced through the
      workspace (WS.jeeves) so the work computer can answer them without any AI.
   2. Built-in index (JV_METRICS + parsers below): tickers/company names, ~130 metric phrasings, periods, comparisons,
      transcript keyword search, macro and market questions. No AI, no outside calls beyond FMP / the robot's files.
   3. AI mode (only on a device with an AI key, and never when "Never use AI on this device" is on): Claude, ChatGPT
      and/or Gemini turn the question into a plan against the FMP catalog (JV_CAT, from the robot's probe); with more
      than one, each plans and answers from the same fetched data and the lead model writes committee notes.
   Every number shown comes from FMP's response (or the robot's copy of it); models only plan and summarize.
   Plan: { title, steps: [{ ep, p: {params}, fields: [..], label, filter: { year, quarter, keyword, last } }] } */
const JV_CAT = /*JVCAT*/null;

/* ---------- metric dictionary (built-in index) ---------- */
const JVS = (ep, field, o = {}) => ({ ep, field, ...o });
const JV_METRICS = [
  // quote
  ['price', /\b(stock |share )?price\b|\btrading at\b|\bquote\b|\bwhere is .* trading\b/, JVS('quote', ['price', 'change', 'changePercentage', 'previousClose', 'timestamp']), 'Price'],
  ['mcap', /\bmarket cap(italization)?\b|\bmkt cap\b|\bhow big is\b|\bvaluation\b(?! ratio)/, JVS('quote', ['marketCap']), 'Market cap'],
  ['range52', /52[- ]?(week|wk)|year(ly)? high|year(ly)? low|all[- ]time high/, JVS('tooltech', null), '52-week range & technicals'],
  ['volume', /\bvolume\b/, JVS('quote', ['volume', 'price']), 'Volume'],
  ['ma', /moving average|\b(50|200)[- ]?day\b|\bsma\b|\brsi\b|technicals?|overbought|oversold/, JVS('tooltech', null), 'Moving averages & technicals'],
  ['returns', /\breturns?\b|\bperformance\b|\bhow (much )?(has|is|did) .* (up|down|done|perform)|\bytd\b|year to date|\bup this year\b|\bdown this year\b|\bcagr\b|annualized/, JVS('toolret', null), 'Returns'],
  // valuation TTM
  ['pe', /\bp\/?e\b|price[- ]to[- ]earnings|\bpe ratio\b|earnings multiple/, JVS('ratios-ttm', ['priceToEarningsRatioTTM']), 'P/E (TTM)'],
  ['fpe', /forward (p\/?e|pe|earnings multiple)/, JVS('fpe', ['forwardPE']), 'Forward P/E'],
  ['peg', /\bpeg\b/, JVS('ratios-ttm', ['priceToEarningsGrowthRatioTTM', 'forwardPriceToEarningsGrowthRatioTTM']), 'PEG (TTM)'],
  ['pb', /\bp\/?b\b|price[- ]to[- ]book|book value/, JVS('ratios-ttm', ['priceToBookRatioTTM', 'bookValuePerShareTTM']), 'Price to book'],
  ['ps', /\bp\/?s\b|price[- ]to[- ]sales/, JVS('ratios-ttm', ['priceToSalesRatioTTM']), 'Price to sales'],
  ['pfcf', /p\/?fcf|price[- ]to[- ](free )?cash flow/, JVS('ratios-ttm', ['priceToFreeCashFlowRatioTTM']), 'Price to free cash flow'],
  ['evebitda', /ev ?\/ ?ebitda|enterprise value to ebitda|ev to ebitda/, JVS('key-metrics-ttm', ['evToEBITDATTM']), 'EV / EBITDA (TTM)'],
  ['evsales', /ev ?\/ ?sales|ev to sales/, JVS('key-metrics-ttm', ['evToSalesTTM']), 'EV / sales (TTM)'],
  ['ev', /enterprise value\b(?! to)/, JVS('key-metrics-ttm', ['enterpriseValueTTM']), 'Enterprise value'],
  ['eyield', /earnings yield/, JVS('key-metrics-ttm', ['earningsYieldTTM']), 'Earnings yield'],
  ['fcfyield', /(fcf|free cash flow) yield/, JVS('key-metrics-ttm', ['freeCashFlowYieldTTM']), 'Free cash flow yield'],
  ['divy', /dividend yield|\byield\b(?!.*(treasury|bond|10|2|30)[- ]?(year|yr))/, JVS('ratios-ttm', ['dividendYieldTTM', 'dividendPerShareTTM']), 'Dividend yield (TTM)'],
  ['payout', /payout ratio/, JVS('ratios-ttm', ['dividendPayoutRatioTTM']), 'Payout ratio'],
  ['gm', /gross margin/, JVS('ratios-ttm', ['grossProfitMarginTTM']), 'Gross margin (TTM)'],
  ['om', /operating margin|ebit margin/, JVS('ratios-ttm', ['operatingProfitMarginTTM']), 'Operating margin (TTM)'],
  ['nm', /net (profit )?margin|profit margin/, JVS('ratios-ttm', ['netProfitMarginTTM']), 'Net margin (TTM)'],
  ['roe', /\broe\b|return on equity/, JVS('key-metrics-ttm', ['returnOnEquityTTM']), 'ROE (TTM)'],
  ['roic', /\broic\b|return on (invested )?capital/, JVS('key-metrics-ttm', ['returnOnInvestedCapitalTTM']), 'ROIC (TTM)'],
  ['roa', /\broa\b|return on assets/, JVS('key-metrics-ttm', ['returnOnAssetsTTM']), 'ROA (TTM)'],
  ['de', /debt[- ]to[- ]equity|\bd\/e\b|leverage/, JVS('ratios-ttm', ['debtToEquityRatioTTM']), 'Debt / equity'],
  ['ndebitda', /net debt ?(to|\/) ?ebitda/, JVS('key-metrics-ttm', ['netDebtToEBITDATTM']), 'Net debt / EBITDA'],
  ['current', /current ratio|liquidity ratio/, JVS('ratios-ttm', ['currentRatioTTM', 'quickRatioTTM']), 'Current / quick ratio'],
  ['icov', /interest coverage/, JVS('ratios-ttm', ['interestCoverageRatioTTM']), 'Interest coverage'],
  ['sbc', /stock[- ]based (comp(ensation)?|dilution|pay)|\bsbc\b|\bdilution\b/, JVS('key-metrics-ttm', ['stockBasedCompensationToRevenueTTM']), 'Stock comp / revenue'],
  // statements (annual by default; "quarter"/Q3 switches to quarterly)
  ['rev', /\brevenues?\b|\bsales\b(?! (growth|estimate))|top line/, JVS('income-statement', ['revenue'], { st: 1 }), 'Revenue'],
  ['ni', /net income|\bprofits?\b|\bearnings\b(?! (date|call|report|release|estimate|surprise|beat|miss|yield|per share|history))|bottom line/, JVS('income-statement', ['netIncome'], { st: 1 }), 'Net income'],
  ['eps', /\beps\b|earnings per share/, JVS('income-statement', ['eps', 'epsDiluted'], { st: 1 }), 'EPS'],
  ['oi', /operating income|\bebit\b(?!da)/, JVS('income-statement', ['operatingIncome'], { st: 1 }), 'Operating income'],
  ['gp', /gross profit/, JVS('income-statement', ['grossProfit'], { st: 1 }), 'Gross profit'],
  ['ebitda', /\bebitda\b(?! margin)(?!.*\/)/, JVS('income-statement', ['ebitda'], { st: 1 }), 'EBITDA'],
  ['rd', /\br&d\b|research and development|research & development/, JVS('income-statement', ['researchAndDevelopmentExpenses'], { st: 1 }), 'R&D'],
  ['shares', /shares outstanding|share count|diluted shares|how many shares/, JVS('income-statement', ['weightedAverageShsOutDil'], { st: 1 }), 'Diluted shares'],
  ['fcf', /free cash flow|\bfcf\b(?! yield)/, JVS('cash-flow-statement', ['freeCashFlow'], { st: 1 }), 'Free cash flow'],
  ['ocf', /operating cash flow|cash from operations/, JVS('cash-flow-statement', ['operatingCashFlow'], { st: 1 }), 'Operating cash flow'],
  ['capex', /\bcapex\b|capital expenditure|capital spending/, JVS('cash-flow-statement', ['capitalExpenditure'], { st: 1 }), 'Capital expenditures'],
  ['buyback', /buy ?backs?|repurchas/, JVS('cash-flow-statement', ['commonStockRepurchased'], { st: 1 }), 'Share buybacks'],
  ['divpaid', /dividends paid|total dividends/, JVS('cash-flow-statement', ['commonDividendsPaid', 'netDividendsPaid'], { st: 1 }), 'Dividends paid'],
  ['cash', /\bcash( and equivalents| on hand| balance)?\b(?! flow)/, JVS('balance-sheet-statement', ['cashAndCashEquivalents', 'cashAndShortTermInvestments'], { st: 1 }), 'Cash'],
  ['debt', /\b(total |net )?debt\b(?! to)/, JVS('balance-sheet-statement', ['totalDebt', 'netDebt'], { st: 1 }), 'Debt'],
  ['assets', /total assets/, JVS('balance-sheet-statement', ['totalAssets'], { st: 1 }), 'Total assets'],
  ['equity', /shareholders'? equity|stockholders'? equity|book equity/, JVS('balance-sheet-statement', ['totalStockholdersEquity'], { st: 1 }), "Shareholders' equity"],
  ['growth', /growth rate|how fast .* grow|revenue growth|eps growth|earnings growth/, JVS('financial-growth', ['revenueGrowth', 'netIncomeGrowth', 'epsdilutedGrowth', 'freeCashFlowGrowth'], { st: 1 }), 'Growth (year over year)'],
  ['segp', /segment|by product|product (mix|line)|revenue breakdown|business mix/, JVS('revenue-product-segmentation', null, { seg: 1 }), 'Revenue by product'],
  ['segg', /by (region|geography|country)|geographic/, JVS('revenue-geographic-segmentation', null, { seg: 1 }), 'Revenue by region'],
  // estimates & analysts
  ['est', /estimates?\b|consensus (eps|revenue|estimate)|expected (eps|revenue|earnings)|forecast/, JVS('analyst-estimates', ['date', 'revenueAvg', 'epsAvg', 'ebitdaAvg', 'netIncomeAvg', 'numAnalystsEps'], { est: 1 }), 'Consensus estimates'],
  ['target', /price target|\bpt\b|analyst target|target price/, JVS('price-target-consensus', ['targetConsensus', 'targetMedian', 'targetHigh', 'targetLow']), 'Analyst price target'],
  ['rating', /analyst rating|\brating\b|buy or sell|recommendation|consensus rating|upgrades?|downgrades?/, JVS('grades-consensus', ['strongBuy', 'buy', 'hold', 'sell', 'strongSell', 'consensus']), 'Analyst ratings'],
  ['ratinghist', /ratings? (over time|history|trend)|revisions?/, JVS('grades-historical', ['date', 'analystRatingsStrongBuy', 'analystRatingsBuy', 'analystRatingsHold', 'analystRatingsSell', 'analystRatingsStrongSell'], { list: 12 }), 'Analyst ratings by month'],
  ['nextearn', /next earnings|earnings date|when (do|does|will) .* report|report (date|next)/, JVS('earnings', ['date', 'epsEstimated', 'revenueEstimated'], { next: 1 }), 'Next earnings'],
  ['surprise', /earnings (surprise|beat|miss|history)|beat (or|\/) miss|did .* beat|last (quarter'?s? )?earnings/, JVS('earnings', ['date', 'epsActual', 'epsEstimated', 'revenueActual', 'revenueEstimated'], { past: 8 }), 'Earnings: actual vs estimate'],
  // dividends & corporate actions
  ['divhist', /dividend (history|payments?|record)|dividends? (paid|per share)|ex[- ]dividend|when .* pay/, JVS('dividends', ['date', 'recordDate', 'paymentDate', 'dividend', 'frequency', 'yield'], { list: 12 }), 'Dividends'],
  ['splits', /\bsplits?\b/, JVS('splits', ['date', 'numerator', 'denominator'], { list: 10 }), 'Stock splits'],
  // profile & people
  ['ceo', /\bceo\b|who runs|chief executive/, JVS('profile', ['ceo', 'companyName']), 'CEO'],
  ['execs', /executives|management team|leadership/, JVS('key-executives', ['name', 'title', 'pay'], { list: 12 }), 'Executives'],
  ['pay', /executive (pay|comp)|ceo pay|compensation/, JVS('governance-executive-compensation', ['year', 'nameAndPosition', 'salary', 'bonus', 'stockAward', 'total'], { list: 10 }), 'Executive pay'],
  ['emp', /employees|headcount|how many (people|workers)/, JVS('historical-employee-count', ['periodOfReport', 'employeeCount', 'formType'], { list: 8 }), 'Employees'],
  ['sector', /\bsector\b|\bindustry\b|what does .* do|business description|about (the )?company/, JVS('profile', ['companyName', 'sector', 'industry', 'description', 'website']), 'Company profile'],
  ['beta', /\bbeta\b|volatility vs|how volatile/, JVS('profile', ['beta']), 'Beta'],
  ['ipo', /\bipo\b|went public|listed since/, JVS('profile', ['ipoDate', 'exchange']), 'IPO date'],
  ['peers', /\bpeers?\b|competitors?|comparable companies/, JVS('stock-peers', ['symbol', 'companyName', 'price', 'mktCap'], { list: 12 }), 'Peers'],
  // quality / valuation models
  ['dcf', /\bdcf\b|intrinsic value|fair value|discounted cash flow/, JVS('discounted-cash-flow', ['dcf', 'Stock Price', 'date']), 'DCF value'],
  ['scores', /altman|piotroski|z[- ]score|f[- ]score|financial health|bankruptcy risk/, JVS('financial-scores', ['altmanZScore', 'piotroskiScore']), 'Altman Z / Piotroski F'],
  ['esg', /\besg\b|sustainab/, JVS('esg-ratings', ['fiscalYear', 'ESGRiskRating', 'industryRank'], { list: 3, sortDesc: 'fiscalYear' }), 'ESG risk rating'],
  // ownership
  ['insiders', /insider (buy|sell|trad|activity|purchas)|insiders? (bought|sold|buying|selling)/, JVS('insider-trading/search', ['transactionDate', 'reportingName', 'typeOfOwner', 'transactionType', 'securitiesTransacted', 'price'], { list: 20, lim: 50 }), 'Insider trades'],
  ['insstats', /insider (statistics|summary|by quarter)/, JVS('insider-trading/statistics', ['year', 'quarter', 'totalPurchases', 'totalSales', 'acquiredDisposedRatio'], { list: 8 }), 'Insider activity by quarter'],
  ['stakes', /13d|13g|5% (holders?|owners?)|activist|largest (holders|owners|shareholders)|who owns/, JVS('acquisition-of-beneficial-ownership', ['filingDate', 'nameOfReportingPerson', 'percentOfClass', 'amountBeneficiallyOwned', 'url'], { list: 15, sortDesc: 'filingDate' }), '5%+ holders (13D/13G)'],
  ['congress', /congress|senators?|representatives?|pelosi|politicians?/, JVS('senate-trades', ['transactionDate', 'firstName', 'lastName', 'type', 'amount', 'link'], { list: 20 }), 'Senate trades'],
  ['float', /\bfloat\b|free float/, JVS('shares-float', ['floatShares', 'outstandingShares', 'freeFloat']), 'Float'],
  // funds
  ['er', /expense ratio|\bfees?\b|how much does .* cost/, JVS('etf/info', ['expenseRatio', 'assetsUnderManagement', 'holdingsCount', 'inceptionDate', 'etfCompany']), 'Fund facts'],
  ['aum', /\baum\b|assets under management|fund size|how much money/, JVS('etf/info', ['assetsUnderManagement', 'nav', 'expenseRatio']), 'Fund assets'],
  ['holdings', /holdings|what does .* (own|hold)|top (10 |ten )?positions|biggest positions/, JVS('etf/holdings', ['asset', 'name', 'weightPercentage', 'marketValue'], { list: 15 }), 'Top holdings'],
  ['secw', /sector (weights?|breakdown|allocation|exposure)/, JVS('etf/sector-weightings', ['sector', 'weightPercentage'], { list: 15 }), 'Sector weights'],
  ['ctryw', /country (weights?|breakdown|exposure|allocation)/, JVS('etf/country-weightings', ['country', 'weightPercentage'], { list: 15 }), 'Country weights'],
  ['etfsholding', /etfs? (that )?(hold|own)|which (etfs|funds) (hold|own)/, JVS('etf/asset-exposure', ['symbol', 'weightPercentage', 'marketValue', 'sharesNumber'], { list: 20, sortDesc: 'weightPercentage' }), 'ETFs holding it'],
  // filings & news
  ['filings', /\bfilings?\b|\b10-?k\b|\b10-?q\b|\b8-?k\b|annual report|quarterly report|proxy|sec (docs|documents)/, JVS('filings', null), 'SEC filings'],
  ['news', /\bnews\b|headlines|what'?s happening with/, JVS('news/stock', ['publishedDate', 'title', 'site', 'url'], { list: 12, lim: 12, multi: 'symbols' }), 'News'],
  ['press', /press releases?|announcements?/, JVS('news/press-releases', ['publishedDate', 'title', 'url'], { list: 12, lim: 12, multi: 'symbols' }), 'Press releases'],
  ['transcript', /transcript|(earnings )?call|what did .* say|management (said|commentary)|mention(ed|s)?|talk(ed)? about|commentary on/, JVS('transcript', null), 'Earnings call'],
];
/* market-wide questions (no ticker needed) */
const JV_MARKET = [
  [/treasury|yield curve|\b(2|5|10|30)[- ]?(year|yr|y)\b.*(yield|rate|treasury)|bond yields?|interest rates? on treasur/, { ep: 'treasury-rates', p: {}, fields: ['date', 'month3', 'year2', 'year5', 'year10', 'year30'], list: 10, label: 'Treasury yields (%)' }],
  [/breakeven|inflation expectation|expected inflation/, { ep: 'economic-indicators', p: { name: 'inflationRate' }, fields: ['date', 'value'], list: 12, label: '10-year breakeven inflation, market-implied (%)' }],
  [/\bcpi\b|inflation/, { ep: 'economic-indicators', p: { name: 'CPI' }, fields: ['date', 'value'], list: 13, label: 'CPI index level (BLS; compare a month with the same month a year earlier for the inflation rate)' }],
  [/unemployment|jobless rate/, { ep: 'economic-indicators', p: { name: 'unemploymentRate' }, fields: ['date', 'value'], list: 12, label: 'Unemployment rate (%)' }],
  [/fed funds|federal funds|fed rate/, { ep: 'economic-indicators', p: { name: 'federalFunds' }, fields: ['date', 'value'], list: 12, label: 'Fed funds rate (%)' }],
  [/jobless claims|initial claims/, { ep: 'economic-indicators', p: { name: 'initialClaims' }, fields: ['date', 'value'], list: 12, label: 'Initial jobless claims' }],
  [/\bgdp\b/, { ep: 'economic-indicators', p: { name: 'realGDP' }, fields: ['date', 'value'], list: 8, label: 'Real GDP' }],
  [/consumer sentiment/, { ep: 'economic-indicators', p: { name: 'consumerSentiment' }, fields: ['date', 'value'], list: 12, label: 'Consumer sentiment' }],
  [/retail sales/, { ep: 'economic-indicators', p: { name: 'retailSales' }, fields: ['date', 'value'], list: 12, label: 'Retail sales' }],
  [/mortgage rates?/, { ep: 'economic-indicators', p: { name: '30YearFixedRateMortgageAverage' }, fields: ['date', 'value'], list: 12, label: '30-year mortgage rate (%)' }],
  [/recession (odds|probability|risk)/, { ep: 'economic-indicators', p: { name: 'smoothedUSRecessionProbabilities' }, fields: ['date', 'value'], list: 12, label: 'Recession probability (%)' }],
  [/equity risk premium|\berp\b|market risk premium/, { ep: 'market-risk-premium', p: {}, fields: ['country', 'totalEquityRiskPremium', 'countryRiskPremium'], filter: { country: 'United States' }, list: 1, label: 'Equity risk premium' }],
  [/sector (p\/?e\b|valuations?)|valuations? by sector/, { ep: 'sector-pe-snapshot', p: { date: '{lastBizDay}' }, fields: ['sector', 'exchange', 'pe'], list: 30, label: 'Sector P/E' }],
  [/sector performance|best sectors?|worst sectors?|sectors? today/, { ep: 'sector-performance-snapshot', p: { date: '{lastBizDay}' }, fields: ['sector', 'exchange', 'averageChange'], list: 30, label: 'Sector performance today (%)' }],
  [/(top |biggest )?gainers|best performing stocks today/, { ep: 'biggest-gainers', p: {}, fields: ['symbol', 'name', 'price', 'changesPercentage'], list: 15, label: 'Biggest gainers' }],
  [/(top |biggest )?losers|worst performing stocks today/, { ep: 'biggest-losers', p: {}, fields: ['symbol', 'name', 'price', 'changesPercentage'], list: 15, label: 'Biggest losers' }],
  [/most active/, { ep: 'most-actives', p: {}, fields: ['symbol', 'name', 'price', 'changesPercentage'], list: 15, label: 'Most active' }],
  [/earnings (this|next) week|earnings calendar|who reports/, { ep: 'earnings-calendar', p: { from: '{today}', to: '{today+7}' }, fields: ['date', 'symbol', 'epsEstimated', 'revenueEstimated'], list: 60, label: 'Earnings calendar, next 7 days' }],
  [/economic calendar|data (releases|calendar) this week/, { ep: 'economic-calendar', p: { from: '{today}', to: '{today+7}' }, fields: ['date', 'event', 'country', 'estimate', 'previous', 'impact'], filter: { country: 'US' }, list: 40, label: 'Economic calendar (U.S.), next 7 days' }],
  [/\bvix\b|volatility index/, { ep: 'quote', p: { symbol: '^VIX' }, fields: ['price', 'change', 'changePercentage', 'yearHigh', 'yearLow'], label: 'VIX' }],
  [/s&p ?500|\bspx\b|the market (today|level)|how is the market/, { ep: 'quote', p: { symbol: '^GSPC' }, fields: ['price', 'change', 'changePercentage', 'yearHigh', 'yearLow'], label: 'S&P 500' }],
  [/nasdaq (composite|index)|\bnasdaq\b(?!-100)/, { ep: 'quote', p: { symbol: '^IXIC' }, fields: ['price', 'change', 'changePercentage'], label: 'Nasdaq Composite' }],
  [/\bdow\b|dow jones/, { ep: 'quote', p: { symbol: '^DJI' }, fields: ['price', 'change', 'changePercentage'], label: 'Dow Jones' }],
  [/ipos?( calendar| this week| coming)/, { ep: 'ipos-calendar', p: { from: '{today}', to: '{today+30}' }, fields: ['date', 'symbol', 'company', 'exchange', 'priceRange', 'shares'], list: 30, label: 'Upcoming IPOs' }],
  [/m&a|mergers|acquisitions|deals announced/, { ep: 'mergers-acquisitions-latest', p: { page: 0, limit: 30 }, fields: ['transactionDate', 'symbol', 'companyName', 'targetedCompanyName', 'link'], list: 30, label: 'Latest M&A filings' }],
];
const JV_STOP = new Set('the a an of for and or in on at to is are was were be what whats what\'s how much many does do did show me tell give get find pull list compare vs versus with from by about please its it\'s their his her this that these those latest current currently today now last next year years quarter quarters annual quarterly ttm trailing over past most recent since than per share'.split(' '));

/* ---------- ticker & company detection ---------- */
let JV_NAMES = null;
async function jvNames() {
  if (JV_NAMES) return JV_NAMES;
  const m = new Map();
  const add = (t, n) => { if (!t || !n) return; const w = String(n).toLowerCase().replace(/[,.]/g, '').replace(/\b(inc|corp|corporation|co|company|ltd|plc|holdings?|group|class [a-c]|common stock|the|n\.?v|sa|ag|incorporated|limited|etf|trust|fund)\b/g, ' ').trim().split(/\s+/).filter(Boolean);
    if (!w.length) return; const k1 = w[0], k2 = w.slice(0, 2).join(' ');
    if (k2.includes(' ') && !m.has(k2)) m.set(k2, t);
    if (k1.length >= 4 && !JV_COMMON.has(k1) && !m.has(k1)) m.set(k1, t); };
  const IX = await dataFile('data/market/indexes.json');
  for (const k of ['sp500', 'nasdaq100', 'dow30']) for (const r of ((IX && IX[k]) || [])) { add(r[0], r[1]); JV_SYMS.add(r[0]); }
  for (const [t, x] of Object.entries(D.meta || {})) add(t, x && x.name);
  Object.entries({ google: 'GOOGL', alphabet: 'GOOGL', facebook: 'META', amazon: 'AMZN', tesla: 'TSLA', nvidia: 'NVDA', apple: 'AAPL', microsoft: 'MSFT', netflix: 'NFLX', 'berkshire hathaway': 'BRK-B', berkshire: 'BRK-B', walmart: 'WMT', costco: 'COST', disney: 'DIS', 'coca cola': 'KO', 'coca-cola': 'KO', pepsi: 'PEP', mcdonalds: 'MCD', "mcdonald's": 'MCD', starbucks: 'SBUX', 'jp morgan': 'JPM', jpmorgan: 'JPM', 'goldman sachs': 'GS', boeing: 'BA', intel: 'INTC', broadcom: 'AVGO', oracle: 'ORCL', salesforce: 'CRM', palantir: 'PLTR', 'exxon': 'XOM', chevron: 'CVX', anthropic: 'ANT', spacex: 'SPCX', coreweave: 'CRWV', micron: 'MU', 'sk hynix': 'SKHY', 'royal bank': 'RY', rbc: 'RY' }).forEach(([k, t]) => m.set(k, t));
  return (JV_NAMES = m);
}
const JV_COMMON = new Set('target gap ball best dollar progressive public booking enterprise discover equity fair insight carrier match block cash price applied analog align arch expand fortune interactive intuitive realty sun live trade trading american general first united national international global energy capital financial health healthcare service services systems technologies technology data digital solutions industries resources royal real estate power medical bank home east west south north communications brands consumer market markets street long short value growth income dividend total index select equal core'.split(' '));
let JV_SYMS = new Set();
const JV_NOT_TICKERS = /^(I|A|CEO|CFO|COO|EPS|ETF|ETFS|AUM|PE|PB|PS|FCF|ROE|ROA|ROIC|EV|EBIT|EBITDA|TTM|YTD|FY|Q[1-4]|US|USA|SEC|IPO|IPOS|ESG|GDP|CPI|DCF|AI|THE|AND|OR|VS|SPX|NAV|SBC|DE|ER|PT|PEG|FOR|OF|IN|ON|IS|IT|MY|ME|WHO|HOW|WHAT|LAST|NEXT|YEAR|EST|TO|AT|BY|UP|ALL|NEW|CEO'S|K|Q|N|R&D|M&A|PNL|YOY|QOQ|ATH|LTM|FX|OK)$/;
async function jvTickers(q) {
  await jvNames();
  const out = [], seen = new Set(), push = t => { t = t.toUpperCase().replace(/^\$/, ''); if (t && !seen.has(t)) { seen.add(t); out.push(t); } };
  const known = t => D.universe.has(t) || !!(D.meta && D.meta[t]) || JV_SYMS.has(t);
  // $TSLA, or ALL-CAPS tokens (2–5 letters, or ones the app knows)
  // $-marked tickers (what the Ticker box sends) are explicit: use exactly those
  const marked = [...q.matchAll(/\$([A-Za-z^][A-Za-z.\-]{0,9})/g)].map(m => m[1].toUpperCase());
  if (marked.length) return [...new Set(marked)];
  const ALIAS = { VIX: '^VIX', SPX: '^GSPC', NDX: '^NDX', DJIA: '^DJI', RUT: '^RUT', TNX: '^TNX' };
  for (const m of q.matchAll(/(\$)?\b([A-Z]{1,5}(?:[.\-][A-Z])?)\b/g)) { const t = m[2], i = m.index + m[0].length; if (q[i] === '/' || q[m.index - 1] === '/' || q[i] === '&' || q[m.index - 1] === '&') continue; if (ALIAS[t]) { push(ALIAS[t]); continue; } if (m[1] || known(t) || (t.length >= 2 && !JV_NOT_TICKERS.test(t))) push(t); }
  // lower-case tickers the app knows ("nvda pe")
  for (const w of q.split(/[^A-Za-z.\-]+/)) if (w && w === w.toLowerCase() && w.length >= 2 && w.length <= 5 && known(w.toUpperCase()) && !JV_STOP.has(w) && !/^(pe|pb|ps|eps|roe|roa|cash|debt|ev|beta|esg|ipo|dcf|fcf|gdp|cpi|vix|nav|aum|sbc|er|pt|on|it|now|all|key|low|high|big|be|or|ttm|ytd|so|go|am|are|has|was|did|who|how|why|car|net|sell|buy|hold|tell|show|give|peg|ebit|fund|uber)$/.test(w) || (w === 'uber' && known('UBER'))) push(w);
  // company names
  const ql = q.toLowerCase();
  for (const [name, t] of JV_NAMES) if (ql.includes(name) && new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}('s)?\\b`).test(ql)) push(t);
  return out;
}

/* ---------- period parsing ---------- */
function jvPeriod(q) {
  const ql = q.toLowerCase(), r = {};
  const qm = ql.match(/\bq([1-4])\b(?:\s*(?:fy)?\s*'?(\d{2,4}))?|\b(first|second|third|fourth)[- ]quarter(?:\s*(?:of\s*)?(?:fy)?\s*(\d{4}))?/);
  if (qm) { r.quarter = qm[1] ? +qm[1] : ['first', 'second', 'third', 'fourth'].indexOf(qm[3]) + 1; const y = qm[2] || qm[4]; if (y) r.year = +(y.length === 2 ? '20' + y : y); r.per = 'quarter'; }
  const ym = ql.match(/\b(?:fy|fiscal(?: year)?\s*)?((?:19|20)\d{2})\b/); if (ym && !r.year) r.year = +ym[1];
  const lm = ql.match(/\blast (\d{1,2}) (years?|quarters?)\b|\bpast (\d{1,2}) (years?|quarters?)\b/); if (lm) { r.last = +(lm[1] || lm[3]); if (/quarter/.test(lm[2] || lm[4])) r.per = 'quarter'; }
  if (/quarterly|by quarter|each quarter|last quarter|latest quarter|this quarter/.test(ql)) r.per = 'quarter';
  if (/last quarter|latest quarter|most recent quarter/.test(ql)) r.last = r.last || 1;
  if (/(over|for) (the )?(last|past) decade|10 years/.test(ql)) r.last = 10;
  return r;
}

/* ---------- the built-in index: question -> plan ---------- */
async function jvIndexPlan(q) {
  const ql = q.toLowerCase(), T = await jvTickers(q), per = jvPeriod(q);
  // market-wide first when no company is named
  if (!T.length) { for (const [re, s] of JV_MARKET) if (re.test(ql)) return { title: s.label, src: 'index', steps: [{ ...s, p: { ...s.p } }] }; return null; }
  let hits = JV_METRICS.filter(([, re]) => re.test(ql));
  // keep the most specific phrase when two overlap (e.g. "forward pe" over "pe", "fcf yield" over "fcf")
  const drop = { target: ['price'], secw: ['sector'], ctryw: ['sector'], holdings: ['sector'], fpe: ['pe'], fcfyield: ['fcf', 'divy'], evebitda: ['ebitda', 'ev'], evsales: ['ev', 'rev'], eyield: ['divy', 'ni'], insstats: ['insiders'], ratinghist: ['rating'], surprise: ['ni', 'nextearn'], nextearn: ['ni'], ndebitda: ['debt', 'ebitda'], growth: ['rev', 'ni', 'eps'], segp: ['rev'], segg: ['rev'], divhist: ['divy', 'divpaid'], payout: ['divy'], est: ['rev', 'eps', 'ni'], pay: ['ceo'], transcript: ['surprise', 'ni', 'nextearn'], etfsholding: ['holdings'], er: [], press: ['news'] };
  const ks = new Set(hits.map(h => h[0])); for (const [k, v] of Object.entries(drop)) if (ks.has(k)) v.forEach(x => ks.delete(x));
  hits = hits.filter(h => ks.has(h[0]));
  // "what did X say about Y": the topic words are a transcript keyword, not separate data points
  if (ks.has('transcript') && /say|said|mention|talk|commentary|call/.test(ql)) hits = hits.filter(h => h[0] === 'transcript');
  const overview = () => {
    const fundish = T.every(t => /^\^/.test(t) || ['ETF', 'MUTUALFUND', 'INDEX'].includes(typeOf(t)));
    return JV_METRICS.filter(h => (T.some(t => /^\^/.test(t)) ? ['price', 'returns'] : fundish ? ['price', 'returns', 'er'] : ['price', 'mcap', 'pe', 'returns', 'target', 'nextearn']).includes(h[0]));
  };
  let fallback = false;
  if (!hits.length) {   // just a name or ticker ("META", "where's the S&P at") -> overview; a longer question we don't know -> overview only as a fallback
    const rest = jvNorm(q, T).filter(w => !/^\{/.test(w));
    hits = overview(); fallback = rest.length > 2 && !/overview|snapshot|summary|key (stats|numbers)|^\s*(how|where)('?s| is) .* (at|doing|trading)/.test(ql);
  }
  const steps = [];
  for (const [k, , s, label] of hits.slice(0, 6)) {
    if (s.ep === 'filings') { steps.push({ ep: 'filings', p: { symbol: T[0] }, label: 'SEC filings', kind: 'link' }); continue; }
    if (s.ep === 'transcript') { const kw = (ql.match(/(?:about|on|regarding|mention(?:ed|s)?|say(?:ing)?|said)\s+["']?([a-z0-9 &\-]{2,40}?)["']?(?:\?|$| in | on the| during| last| this)/) || [])[1]; steps.push({ ep: 'transcript', p: { symbol: T[0] }, filter: { keyword: kw ? kw.replace(/^(about|on|regarding|the)\s+/, '').trim() : null, year: per.year, quarter: per.quarter }, label: `${T[0]} earnings call`, kind: 'transcript' }); continue; }
    if (s.ep === 'toolret' || s.ep === 'tooltech') { for (const t of T) steps.push({ ep: s.ep, p: { symbol: t }, label: `${t} ${label.toLowerCase()}`, method: s.ep === 'toolret' ? 'ret.period' : 'sma' }); continue; }
    if (s.ep === 'fpe') { for (const t of T) steps.push({ ep: 'fpe', p: { symbol: t }, label: `${t} forward P/E`, fields: ['forwardPE', 'price', 'nextFyEps', 'fiscalYear'] }); continue; }
    if (s.st) {   // statements: one step per ticker
      const quarterly = per.per === 'quarter';
      for (const t of T) steps.push({ ep: s.ep, p: { symbol: t, period: quarterly ? 'quarter' : 'annual', limit: per.year ? (quarterly ? 40 : 20) : Math.max(per.last || (quarterly ? 8 : 5), 1) }, fields: ['date', 'fiscalYear', 'period', ...s.field], label: `${t} ${label}${quarterly ? ' (quarterly)' : ' (annual)'}`, filter: { year: per.year, quarter: per.quarter, last: per.last }, sources: 'filings' });
      continue;
    }
    if (s.seg) { for (const t of T) steps.push({ ep: s.ep, p: { symbol: t, period: 'annual', structure: 'flat' }, label: `${t} ${label}`, filter: { year: per.year, last: per.last || 3 }, kind: 'segments' }); continue; }
    if (s.multi) { steps.push({ ep: s.ep, p: { [s.multi]: T.join(','), limit: s.lim || 12 }, fields: s.field, label: `${T.join(', ')} ${label}`, list: s.list }); continue; }
    const perTicker = !(s.list || s.next || s.past || s.est);
    if (perTicker && T.length > 1) { steps.push({ ep: s.ep, p: { symbol: T.join(',') }, fields: ['symbol', ...s.field], label: `${label}: ${T.join(' vs ')}`, each: T }); continue; }
    for (const t of T) steps.push({ ep: s.ep, p: { symbol: t, ...(s.lim ? { limit: s.lim } : {}), ...(s.est ? { period: 'annual', limit: 6 } : {}) }, fields: s.field, label: `${t} ${label}`, list: s.list, next: s.next, past: s.past, sortDesc: s.sortDesc, est: s.est });
  }
  const merged = [];
  for (const st of steps) { const k = st.ep + JSON.stringify(st.p) + JSON.stringify(st.filter || {}); const m = merged.find(x => x._k === k); if (m && m.fields && st.fields) { m.fields = [...new Set([...m.fields, ...st.fields])]; m.label = m.label.replace(/ \(.*$/, '') + ' & ' + st.label.split(' ').slice(1).join(' '); } else if (!m) merged.push({ ...st, _k: k }); }
  merged.forEach(x => delete x._k);
  return { title: hits.map(h => h[3]).join(' · ') + ' — ' + T.join(', '), src: 'index', tickers: T, steps: merged, fallback };
}

/* ---------- learned rules (from AI successes, synced via the workspace) ---------- */
function jvNorm(q, T) {
  let s = ' ' + q.toLowerCase() + ' ';
  T.forEach((t, i) => { s = s.split(t.toLowerCase()).join(` {t${i + 1}} `); });
  for (const [name, t] of (JV_NAMES || new Map())) { const i = T.indexOf(t); if (i >= 0) s = s.replace(new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g'), ` {t${i + 1}} `); }
  s = s.replace(/\$/g, ' ').replace(/\b(19|20)\d{2}\b/g, ' {y} ').replace(/\bq[1-4]\b/g, ' {q} ').replace(/[^a-z0-9{}&/ ]+/g, ' ');
  return s.split(/\s+/).filter(w => w && !JV_STOP.has(w));
}
function jvTemplate(plan, T, per) {
  const swap = v => { if (typeof v !== 'string') return v; let x = v; T.forEach((t, i) => { x = x.replace(new RegExp(`(^|[^A-Za-z0-9^])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[^A-Za-z0-9])`, 'g'), `$1{T${i + 1}}`); }); if (per.year && x === String(per.year)) x = '{Y}'; return x; };
  const walk = o => Array.isArray(o) ? o.map(walk) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, k === 'year' && per.year && +v === per.year ? '{Y}' : walk(v)])) : swap(o);
  return walk(plan);
}
function jvFill(tpl, T, per) {
  const walk = o => Array.isArray(o) ? o.map(walk) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, walk(v)])) :
    typeof o === 'string' ? o.replace(/\{T(\d)\}/g, (_, i) => T[+i - 1] || '').replace(/\{Y\}/g, per.year || new Date().getFullYear()) : o;
  return walk(tpl);
}
async function jvLearned(q, min) {
  const rules = (WS.jeeves || []).filter(r => r.plan && r.pat); if (!rules.length) return null;
  await jvNames(); const T = await jvTickers(q), per = jvPeriod(q), toks = jvNorm(q, T);
  let best = null;
  for (const r of rules) {
    if ((r.nT || 0) !== T.length) continue;
    const a = new Set(toks), b = new Set(r.pat), inter = [...a].filter(x => b.has(x)).length, sim = inter / (new Set([...a, ...b]).size || 1);
    if (sim >= min && (!best || sim > best.sim)) best = { r, sim };
  }
  if (!best) return null;
  return { ...jvFill(best.r.plan, T, per), src: 'learned', rule: best.r, sim: best.sim, tickers: T };
}
function jvLearn(q, plan, by) {
  const T = plan.tickers && plan.tickers.length ? plan.tickers : [], per = jvPeriod(q);
  const steps = plan.steps.filter(s => s.ok).map(({ ok, rows, err, via, note, tx, ...s }) => s); if (!steps.length) return null;
  const tpl = jvTemplate({ title: plan.title, steps }, T, per), pat = jvNorm(q, T);
  WS.jeeves = WS.jeeves || [];
  const sig = JSON.stringify(tpl.steps);
  const dup = WS.jeeves.find(r => JSON.stringify(r.plan.steps) === sig && r.pat.join(' ') === pat.join(' '));
  if (dup) { dup.uses = (dup.uses || 0) + 1; dup.by = [...new Set([...(dup.by || []), ...by])]; saveWS(); return dup; }
  const r = { id: uid(), q, pat, nT: T.length, plan: tpl, by, at: new Date().toISOString(), uses: 0 };
  WS.jeeves.unshift(r); if (WS.jeeves.length > 500) WS.jeeves.length = 500;
  saveWS(); return r;
}

/* ---------- executor: plan -> rows from FMP (live) or the robot's copy, plus primary sources ---------- */
const JV_ROBOT = (() => { const m = {}; ((FMP_SPEC && FMP_SPEC.stock) || []).forEach(e => { const k = e.ep + (e.p && e.p.period === 'quarter' ? '|Q' : ''); if (!m[k]) m[k] = e.k; }); return m; })();
function jvFillDates(p) {
  const today = new Date().toISOString().slice(0, 10); let lb = today; for (let i = 0; i < 5; i++) { const d = addDays(today, -i), wd = new Date(d + 'T12:00:00Z').getUTCDay(); if (wd > 0 && wd < 6 && !(etParts(Date.now() / 1000).min < 1000 && i === 0)) { lb = d; break; } }
  return Object.fromEntries(Object.entries(p || {}).map(([k, v]) => [k, typeof v === 'string' ? v.replace('{today}', today).replace('{today+7}', addDays(today, 7)).replace('{today+30}', addDays(today, 30)).replace('{lastBizDay}', lb) : v]));
}
async function jvFetch(ep, p) {
  if (FMPX.on()) { const r = await FMPX.get(ep, p, 600e3); if (r) return { rows: Array.isArray(r) ? r : [r], via: 'FMP (live)' }; }
  // robot copy: company research file
  if (p.symbol && !String(p.symbol).includes(',')) {
    const k = JV_ROBOT[ep + (p.period === 'quarter' ? '|Q' : '')];
    if (k) { const R = await dataFile(`data/research/${safeT(p.symbol)}.json`); const v = R && R[k]; if (v) return { rows: (Array.isArray(v) ? v : [v]).slice(0, p.limit && !(p.from) ? +p.limit : 999), via: 'FMP via the robot (' + String((R && R.at) || '').slice(0, 10) + ')' }; }
    if (ep === 'quote') { const q = await Q.get(p.symbol); if (q) return { rows: [{ symbol: p.symbol, price: q.p, previousClose: q.pc, change: q.chg, changePercentage: isNum(q.pct) ? q.pct * 100 : null, timestamp: q.ts }], via: q.src }; }
  }
  return { rows: [], via: FMPX.on() ? 'FMP (no data)' : 'no FMP key in this browser and no robot copy' };
}
async function jvRun(plan) {
  for (const s of plan.steps) {
    try {
      if (s.ep === 'filings' || s.kind === 'link') { s.ok = true; s.rows = []; continue; }
      if (s.ep === 'transcript') { await jvTranscriptStep(s); continue; }
      if (s.ep === 'fpe') { await jvFpe(s); continue; }
      if (s.ep === 'toolret' || s.ep === 'tooltech') { await jvTool(s); continue; }
      const p = jvFillDates(s.p);
      let syms = s.each || null, all = [];
      if (syms) { for (const t of syms) { const r = await jvFetch(s.ep, { ...p, symbol: t }); all.push(...r.rows); s.via = r.via; } }
      else { const r = await jvFetch(s.ep, p); all = r.rows; s.via = r.via; }
      let rows = all.filter(r => r && typeof r === 'object');
      const f = s.filter || {};
      if (f.country) rows = rows.filter(r => !r.country || r.country === f.country);
      if (f.year) rows = rows.filter(r => +(r.fiscalYear || r.calendarYear || String(r.date || '').slice(0, 4)) === +f.year);
      if (f.quarter) rows = rows.filter(r => !r.period || r.period === 'Q' + f.quarter);
      if (s.sortDesc) rows.sort((a, b) => String(b[s.sortDesc]).localeCompare(String(a[s.sortDesc]), undefined, { numeric: true }));
      if (s.next) { const today = new Date().toISOString().slice(0, 10); rows = rows.filter(r => r.epsActual == null && String(r.date) >= today).sort((a, b) => String(a.date).localeCompare(String(b.date))).slice(0, 1); }
      if (s.past) rows = rows.filter(r => r.epsActual != null).slice(0, s.past);
      if (s.est) { const y = new Date().getFullYear(); rows = rows.filter(r => +String(r.date).slice(0, 4) >= y - 1).sort((a, b) => String(a.date).localeCompare(String(b.date))).slice(0, 4); }
      if (f.last && s.sources === 'filings') rows = rows.slice(0, f.last);
      if (s.list) rows = rows.slice(0, s.list);
      if (s.kind === 'segments') rows = jvSegRows(rows, f);
      if (s.fields && s.fields.length) { const keep = new Set([...s.fields, 'symbol', ...(s.sources === 'filings' ? ['filingDate', 'acceptedDate'] : [])]); rows = rows.map(r => Object.fromEntries(Object.entries(r).filter(([k]) => keep.has(k)))); }
      s.rows = rows.slice(0, 60); s.ok = rows.length > 0;
      if (s.ok && s.sources === 'filings') await jvAttachFilings(s);
    } catch (e) { s.ok = false; s.err = e.message; }
  }
  return plan;
}
function jvSegRows(rows, f) {   // FMP segmentation: [{date, fiscalYear, data:{segment:value}}] -> one row per segment
  const out = [];
  for (const r of rows.slice(0, f.year ? 20 : (f.last || 3))) { if (f.year && +r.fiscalYear !== +f.year) continue; for (const [k, v] of Object.entries(r.data || {})) out.push({ fiscalYear: r.fiscalYear, date: r.date, segment: k, revenue: v }); }
  return out;
}
/* returns and technicals from the same engine as the chart and watchlists (tool math on FMP daily closes) */
async function jvTool(s) {
  const t = s.p.symbol, ser = await fcSeries(t).catch(() => null);
  if (!ser) { s.ok = false; s.rows = []; s.err = FMPX.on() ? 'No price history for this ticker.' : 'Price history for tickers the robot doesn\'t track needs an FMP key in this browser.'; return; }
  const wc = await wlCalc(t, null), q = await Q.get(t).catch(() => null), L = wlLive(wc, q), d = ser.d, c = ser.c;
  s.via = 'Calculated by the tool from FMP daily closes' + (L.f !== 1 ? ' + live FMP price' : '');
  if (s.ep === 'toolret') {
    const y0 = L.asOf.slice(0, 4) + '-01-01', row = (period, tr, pr, i, ann) => ({ period, totalReturn: tr, priceReturn: pr, from: i >= 0 ? d[i] : null, startClose: i >= 0 ? c[i] : null, annualized: ann ? 'yes' : '' });
    const back = (m, y) => wd.onOrBefore(d, wd.shift(L.asOf, m, y));
    const n = d.length, i1 = L.asOf > wc.last ? n - 1 : n - 2;
    s.rows = [row('1D', q && isNum(q.pct) ? null : null, null, i1), row('1M', L.retBack(1, 0, true), L.retBack(1, 0, false), back(1, 0)), row('3M', L.retBack(3, 0, true), L.retBack(3, 0, false), back(3, 0)), row('6M', L.retBack(6, 0, true), L.retBack(6, 0, false), back(6, 0)),
      row('YTD', L.ret(y0, true), L.ret(y0, false), wd.before(d, y0)), row('1Y', L.retBack(0, 1, true), L.retBack(0, 1, false), back(0, 1)),
      row('3Y', L.ann(3, true), L.ann(3, false), back(0, 3), 1), row('5Y', L.ann(5, true), L.ann(5, false), back(0, 5), 1), row('10Y', L.ann(10, true), L.ann(10, false), back(0, 10), 1)];
    const r1 = s.rows[0]; r1.priceReturn = L.price / c[i1] - 1; r1.totalReturn = wc.s.ac[n - 1] * L.f / wc.s.ac[i1] - 1;
    s.rows = s.rows.filter(r => isNum(r.totalReturn) || isNum(r.priceReturn));
    s.fields = ['period', 'totalReturn', 'priceReturn', 'annualized', 'from', 'startClose'];
    s.note = `Latest price ${fmt.p(L.price)} as of ${L.asOf}. 3Y+ are annualized (CAGR).`;
  } else {
    const st = await tickerStats(t), fq = FMPX.on() ? await FMPX.one('quote', { symbol: t }, 60e3) : null;
    s.rows = [{ price: L.price, sma50: st.sma50, vsSma50: st.sma50 ? L.price / st.sma50 - 1 : null, sma200: st.sma200, vsSma200: st.sma200 ? L.price / st.sma200 - 1 : null, rsi14: st.rsi,
      high52w: st.hi52, low52w: st.lo52, fromHigh52w: L.price / st.hi52 - 1, high52wClose: st.hi52c, low52wClose: st.lo52c, ...(fq ? { high52wFMPquote: fq.yearHigh, low52wFMPquote: fq.yearLow } : {}) }];
    s.fields = Object.keys(s.rows[0]);
    s.note = 'SMA = simple average of daily closes; RSI = Wilder 14-day; 52-week high/low from daily intraday highs/lows (closing range alongside); FMP\'s own quote range shown as a cross-check.';
  }
  s.ok = s.rows.length > 0;
}
async function jvFpe(s) {
  const t = s.p.symbol, [qt, est] = await Promise.all([jvFetch('quote', { symbol: t }), jvFetch('analyst-estimates', { symbol: t, period: 'annual', limit: 6 })]);
  const px = (qt.rows[0] || {}).price, today = new Date().toISOString().slice(0, 10);
  const nx = est.rows.filter(r => String(r.date) > today).sort((a, b) => String(a.date).localeCompare(String(b.date)))[0];
  s.rows = isNum(px) && nx && nx.epsAvg ? [{ symbol: t, price: px, nextFyEps: nx.epsAvg, fiscalYear: String(nx.date).slice(0, 10), forwardPE: px / nx.epsAvg }] : [];
  s.ok = s.rows.length > 0; s.via = est.via; s.note = 'Price ÷ consensus EPS for the next fiscal year (FMP analyst-estimates).';
}
async function jvTranscriptStep(s) {
  const t = s.p.symbol, f = s.filter || {};
  let year = f.year, quarter = f.quarter, tx = null;
  if (FMPX.on()) {
    if (!year || !quarter) { const d = await FMPX.get('earning-call-transcript-dates', { symbol: t }, 3600e3); const pick = (d || []).filter(x => (!year || +x.fiscalYear === +year) && (!quarter || +x.quarter === +quarter))[0]; if (pick) { year = pick.fiscalYear; quarter = pick.quarter; } }
    if (year && quarter) { const r = await FMPX.one('earning-call-transcript', { symbol: t, year, quarter }, 86400e3); if (r && r.content) tx = r; }
  }
  if (!tx) { const r = await dataFile(`data/transcripts/${safeT(t)}.json`); if (r && r.content && (!year || +r.year === +year)) { tx = r; year = r.year; quarter = r.quarter; } }
  if (!tx) { s.ok = false; s.rows = []; s.err = FMPX.on() ? 'No transcript found.' : 'Transcripts need an FMP key in this browser (the robot keeps only the latest call for researched stocks).'; return; }
  const paras = String(tx.content).split(/\n+/).filter(Boolean);
  const kw = f.keyword ? f.keyword.toLowerCase().split(/\s+/).filter(w => w.length > 2) : null;
  const hit = kw ? paras.filter(p => kw.some(w => p.toLowerCase().includes(w))) : paras.slice(0, 8);
  s.rows = hit.slice(0, 25).map(p => { const m = p.match(/^([^:]{2,60}):\s([\s\S]*)$/); return { speaker: m ? m[1] : '', text: m ? m[2] : p }; });
  s.ok = s.rows.length > 0; s.via = 'FMP earnings-call transcript'; s.tx = { year, quarter, date: tx.date };
  s.label = `${t} Q${quarter} ${year} earnings call${f.keyword ? ` — passages mentioning "${f.keyword}"` : ' — opening remarks'}`;
  if (!s.ok) s.err = `The Q${quarter} ${year} call doesn't mention "${f.keyword}".`;
}
/* primary sources for statement rows: the 10-K / 10-Q filed the same day FMP says the numbers were filed */
async function jvAttachFilings(s) {
  const t = s.p.symbol, ds = s.rows.map(r => String(r.filingDate || '').slice(0, 10)).filter(Boolean).sort(); if (!ds.length || !FMPX.on()) return;
  const fl = await FMPX.get('sec-filings-search/symbol', { symbol: t, from: addDays(ds[0], -3), to: addDays(ds[ds.length - 1], 3), limit: 1000 }, 86400e3) || [];
  const by = {}; fl.filter(f => /^(10-K|10-Q|20-F|40-F|6-K)/.test(f.formType || '')).forEach(f => { const d = String(f.filingDate || '').slice(0, 10); (by[d] = by[d] || []).push(f); });
  s.rows.forEach(r => { const d = String(r.filingDate || '').slice(0, 10); const f = (by[d] || [])[0] || Object.entries(by).filter(([k]) => Math.abs(new Date(k) - new Date(d)) < 4 * 864e5).map(([, v]) => v[0])[0]; if (f) r._src = { form: f.formType, url: f.finalLink || f.link }; });
}

/* ---------- rendering ---------- */
const JV_PCT = /margin|yield|growth|return(on)?|roe|roic|roa|payout|ratio(?=TTM)?$/i;
function jvFmt(k, v) {
  if (v == null || v === '') return '—';
  if (typeof v === 'string') return /^https?:/.test(v) ? `<a href="${esc(v)}" target="_blank" rel="noopener">Open ↗</a>` : esc(v.length > 220 ? v.slice(0, 220) + '…' : v);
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  if (!isNum(v)) return esc(JSON.stringify(v).slice(0, 120));
  if (k === 'timestamp') return esc(new Date(v > 1e11 ? v : v * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }));
  if (/^(totalReturn|priceReturn|vsSma50|vsSma200|fromHigh52w)$/.test(k)) return `<span class="${cls(v)}">${fmt.pct(v, 2)}</span>`;
  if (k === 'rsi14') return v.toFixed(1);
  if (/^(changePercentage|changesPercentage|averageChange|weightPercentage|percentOfClass|value|freeFloat|1D|5D|1M|3M|6M|ytd|1Y|3Y|5Y|10Y|max|year\d+|month\d+)$/.test(k)) return (k.match(/^(1D|5D|1M|3M|6M|ytd|1Y|3Y|5Y|10Y|max|changePercentage|changesPercentage|averageChange)$/) ? `<span class="${cls(v)}">${v > 0 ? '+' : ''}${v.toFixed(2)}%</span>` : v.toFixed(2) + (k === 'value' ? '' : '%'));
  // these FMP fields are fractions whatever their size (audit Dec 20, 2026: a 600% growth, 6.0, printed as "6.00")
  if (/Margin|Yield|Growth|returnOn|ROE|payoutRatio|PayoutRatio|ToRevenue/i.test(k)) return (v * 100).toFixed(1) + '%';
  if (/price|Price|eps|Eps|dcf|target|Target|dividend|nav|PerShare/i.test(k) && Math.abs(v) < 1e5) return fmt.p(v);
  if (Math.abs(v) >= 1e5) return fmt.big(v);
  if (/Ratio|TTM|PE|beta|Score|ratio|forward/i.test(k)) return v.toFixed(2);
  return Number.isInteger(v) ? v.toLocaleString() : v.toFixed(2);
}
const jvLbl = k => ({ totalReturn: 'Total return', priceReturn: 'Price return', startClose: 'Start close', from: 'From (close on)', sma50: 'SMA 50', sma200: 'SMA 200', vsSma50: 'vs SMA 50', vsSma200: 'vs SMA 200', rsi14: 'RSI 14', high52w: '52-wk high', low52w: '52-wk low', high52wClose: '52-wk closing high', low52wClose: '52-wk closing low', fromHigh52w: 'From 52-wk high', high52wFMPquote: 'FMP quote 52-wk high (check)', low52wFMPquote: 'FMP quote 52-wk low (check)', priceToEarningsRatioTTM: 'P/E (TTM)', forwardPE: 'Forward P/E', nextFyEps: 'Next FY EPS (consensus)', changePercentage: 'Change %', changesPercentage: 'Change %', epsDiluted: 'EPS (diluted)', weightedAverageShsOutDil: 'Diluted shares', evToEBITDATTM: 'EV/EBITDA', targetConsensus: 'Consensus target', fiscalYear: 'Fiscal year', yearHigh: '52-wk high', yearLow: '52-wk low', priceAvg50: '50-day avg', priceAvg200: '200-day avg', ytd: 'YTD' })[k]
  || k.replace(/TTM$/, ' (TTM)').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase());
function jvStepHTML(s, i) {
  const head = `<h3 style="margin:0 0 6px">${esc(s.label || s.ep)}</h3>`;
  if (s.ep === 'filings') return `<div class="card">${head}<p class="small">All SEC filings, earnings releases and call transcripts for ${esc(s.p.symbol)}: <a href="#/events/search/${encodeURIComponent(s.p.symbol)}">open the filings search →</a></p></div>`;
  if (!s.ok) return `<div class="card">${head}<p class="muted small">${esc(s.err || 'FMP returned no data for this.')} <span class="tiny">(${esc(s.ep)} ${esc(JSON.stringify(s.p))})</span></p></div>`;
  if (s.ep === 'transcript') return `<div class="card">${head}<div class="small" style="max-height:420px;overflow:auto;line-height:1.55">${s.rows.map(r => `<p>${r.speaker ? `<b>${esc(r.speaker)}:</b> ` : ''}${esc(r.text)}</p>`).join('')}</div><p class="tiny muted">Source: ${esc(s.via)} · <a href="#/events/search/${encodeURIComponent(s.p.symbol)}">all ${esc(s.p.symbol)} transcripts</a></p></div>`;
  const cols = [...new Set(s.rows.flatMap(r => Object.keys(r)))].filter(k => !['_src', ...(s.sources === 'filings' ? ['filingDate', 'acceptedDate'] : []), 'cik', 'reportedCurrency', 'link', 'finalLink'].includes(k) && !(k === 'symbol' && !s.each && s.rows.every(r => r.symbol === s.rows[0].symbol)));
  const hasSrc = s.rows.some(r => r._src);
  const rows = s.rows.map(r => tr([...cols.map((k, j) => j === 0 ? jvFmt(k, r[k]) : typeof r[k] === 'string' && !/^https?:/.test(r[k]) ? L(jvFmt(k, r[k])) : jvFmt(k, r[k])), ...(hasSrc ? [r._src ? L(`<a href="${esc(r._src.url)}" target="_blank" rel="noopener">${esc(r._src.form)} ↗</a>`) : '—'] : [])]));
  const one = s.rows.length === 1 && cols.length <= 3;
  const MK = s.method || ({ 'ratios-ttm': 'fmp.ratios', 'key-metrics-ttm': 'fmp.ratios', 'key-metrics': 'fmp.ratios', 'income-statement': 'fmp.statements', 'balance-sheet-statement': 'fmp.statements', 'cash-flow-statement': 'fmp.statements', 'financial-growth': 'fmp.statements', 'analyst-estimates': 'fmp.estimates', 'price-target-consensus': 'fmp.estimates', 'grades-consensus': 'fmp.estimates', 'grades-historical': 'fmp.estimates', 'discounted-cash-flow': 'fmp.dcf', 'financial-scores': 'fmp.dcf', fpe: 'fpe', 'etf/info': 'fund.facts', quote: 'price.last', 'historical-employee-count': 'emp' })[s.ep];
  const src = [`Source: ${esc(s.via || 'FMP')} · <code>${esc(/^tool/.test(s.ep) ? 'calculated' : s.ep)}</code>${MK ? ' ' + mi(MK) : ''}`, s.note ? esc(s.note) : '', s.p && s.p.symbol && !String(s.p.symbol).includes(',') && !/^\^/.test(s.p.symbol) ? `<a href="#/events/search/${encodeURIComponent(s.p.symbol)}">${esc(s.p.symbol)} filings</a> · <a href="https://www.sec.gov/edgar/browse/?CIK=${encodeURIComponent(s.p.symbol)}" target="_blank" rel="noopener">EDGAR ↗</a>` : ''].filter(Boolean).join(' · ');
  return `<div class="card">${head}${one ? `<div class="kv">${cols.map(k => `<div>${esc(jvLbl(k))}<b>${jvFmt(k, s.rows[0][k])}</b></div>`).join('')}</div>` : tbl([...cols.map((k, j) => (j ? '' : '*') + esc(jvLbl(k))), ...(hasSrc ? ['*Primary source'] : [])], rows)}<p class="tiny muted" style="margin-top:6px">${src}</p></div>`;
}
/* deterministic one-line answer for simple results */
function jvHeadline(plan) {
  const ok = plan.steps.filter(s => s.ok && s.rows && s.rows.length && s.ep !== 'transcript');
  if (ok.length !== 1 || ok[0].rows.length !== 1) return '';
  const s = ok[0], r = s.rows[0], ks = (s.fields || Object.keys(r)).filter(k => k in r && !['symbol', 'date', 'timestamp'].includes(k)).slice(0, 3);
  return ks.length ? `${esc(s.label || '')}: ${ks.map(k => `${esc(jvLbl(k))} <b>${jvFmt(k, r[k])}</b>`).join(' · ')}` : '';
}

/* ---------- AI providers (keys live only in this browser: WS.settings.ai) ---------- */
const JV_AI = {
  claude: { nm: 'Claude', by: 'Anthropic', col: '#C2410C',
    async models(k) { const r = await fetch('https://api.anthropic.com/v1/models?limit=100', { headers: { 'x-api-key': k, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' } }); if (!r.ok) throw new Error('Anthropic ' + r.status); return (await r.json()).data.map(m => m.id); },
    async chat(k, model, sys, user, json) { const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': k, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true', 'content-type': 'application/json' }, body: JSON.stringify({ model, max_tokens: 8000, system: sys, messages: [{ role: 'user', content: user + (json ? '\n\nReply with the JSON object only.' : '') }] }) }); const j = await r.json(); if (!r.ok) throw new Error('Anthropic ' + r.status + ': ' + ((j.error && j.error.message) || '')); return (j.content || []).map(c => c.text || '').join(''); } },
  gpt: { nm: 'ChatGPT', by: 'OpenAI', col: '#10A37F',
    async models(k) { const r = await fetch('https://api.openai.com/v1/models', { headers: { Authorization: 'Bearer ' + k } }); if (!r.ok) throw new Error('OpenAI ' + r.status); return (await r.json()).data.map(m => m.id).filter(id => /^(gpt|o\d|chatgpt)/.test(id) && !/audio|realtime|image|tts|transcribe|search|embedding/.test(id)).sort().reverse(); },
    async chat(k, model, sys, user, json) { const r = await fetch('https://api.openai.com/v1/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + k, 'Content-Type': 'application/json' }, body: JSON.stringify({ model, messages: [{ role: 'system', content: sys }, { role: 'user', content: user }], ...(json ? { response_format: { type: 'json_object' } } : {}) }) }); const j = await r.json(); if (!r.ok) throw new Error('OpenAI ' + r.status + ': ' + ((j.error && j.error.message) || '')); return j.choices[0].message.content || ''; } },
  gemini: { nm: 'Gemini', by: 'Google', col: '#1A73E8',
    async models(k) { const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=' + encodeURIComponent(k)); if (!r.ok) throw new Error('Gemini ' + r.status); return (await r.json()).models.filter(m => (m.supportedGenerationMethods || []).includes('generateContent') && /gemini/.test(m.name)).map(m => m.name.replace(/^models\//, '')).sort().reverse(); },
    async chat(k, model, sys, user, json) { const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(k)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ systemInstruction: { parts: [{ text: sys }] }, contents: [{ role: 'user', parts: [{ text: user }] }], ...(json ? { generationConfig: { responseMimeType: 'application/json' } } : {}) }) }); const j = await r.json(); if (!r.ok) throw new Error('Gemini ' + r.status + ': ' + ((j.error && j.error.message) || '')); return ((((j.candidates || [])[0] || {}).content || {}).parts || []).map(p => p.text || '').join(''); } },
  /* OpenRouter: one key, hundreds of models. max_tokens is high because reasoning models (Nemotron, DeepSeek R*, o-series) spend part of it thinking.
      (Claude, GPT, Gemini, Llama, DeepSeek, Grok…), OpenAI-compatible.
     Slots 2 and 3 reuse the first slot's key, so one OpenRouter key can seat a whole committee. */
  openrouter: { nm: 'OpenRouter', by: 'OpenRouter', col: '#6467F2', or: 1 },
  openrouter2: { nm: 'OpenRouter #2', by: 'OpenRouter', col: '#9333EA', or: 2 },
  openrouter3: { nm: 'OpenRouter #3', by: 'OpenRouter', col: '#DB2777', or: 3 },
};
const JV_OR = {
  async models(k) { const r = await fetch('https://openrouter.ai/api/v1/models', { headers: k ? { Authorization: 'Bearer ' + k } : {} }); if (!r.ok) throw new Error('OpenRouter ' + r.status); return (await r.json()).data.filter(m => !m.architecture || (m.architecture.output_modalities || ['text']).includes('text')).map(m => m.id).sort(); },
  async chat(k, model, sys, user, json) {
    const r = await fetch('https://openrouter.ai/api/v1/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + k, 'Content-Type': 'application/json', 'HTTP-Referer': location.origin, 'X-Title': document.title || 'Research' },
      body: JSON.stringify({ model, max_tokens: 16000, messages: [{ role: 'system', content: sys }, { role: 'user', content: user + (json ? '\n\nReply with the JSON object only.' : '') }], ...(json ? { response_format: { type: 'json_object' } } : {}) }) });
    const j = await r.json().catch(() => ({})); if (!r.ok || j.error) throw new Error('OpenRouter ' + r.status + ': ' + ((j.error && j.error.message) || ''));
    const m = ((j.choices || [])[0] || {}).message || {}; return typeof m.content === 'string' ? m.content : (m.content || []).map(c => c.text || '').join(''); },
};
Object.values(JV_AI).forEach(a => { if (a.or) { a.models = JV_OR.models; a.chat = JV_OR.chat; } });
const jvAiCfg = () => { WS.settings.ai = WS.settings.ai || {}; return WS.settings.ai; };
/* OpenRouter #2/#3 fall back to the first OpenRouter key */
const jvKey = k => { const c = jvAiCfg(), x = c[k] || {}; return x.key || (JV_AI[k] && JV_AI[k].or > 1 && c.openrouter && c.openrouter.key) || ''; };
const jvAiOn = () => { const c = jvAiCfg(); return !c.off && Object.keys(JV_AI).filter(k => c[k] && jvKey(k) && c[k].model && c[k].use !== false); };
function jvJSON(t) { t = String(t || '').replace(/^```(?:json)?\s*|\s*```$/g, ''); const a = t.indexOf('{'), b = t.lastIndexOf('}'); return JSON.parse(a >= 0 ? t.slice(a, b + 1) : t); }
/* ---------- page ---------- */
const JV = { busy: false };
/* quick buttons: the data point is built in, the ticker is whatever's typed in the Ticker box (one or several) */
const JV_BTNS = [
  ['Price & valuation', [['Overview', ''], ['Price', 'price'], ['Returns 1D–10Y', 'returns'], ['Market cap', 'market cap'], ['P/E', 'P/E'], ['Forward P/E', 'forward P/E'], ['EV/EBITDA', 'EV/EBITDA'], ['FCF yield', 'FCF yield'], ['Dividend yield', 'dividend yield'], ['DCF value', 'DCF'], ['52-week range', '52-week range']]],
  ['Financials', [['Revenue, 5 yrs', 'revenue last 5 years'], ['Revenue, 8 qtrs', 'revenue last 8 quarters'], ['Net income', 'net income last 5 years'], ['EPS', 'EPS last 8 quarters'], ['Free cash flow', 'free cash flow last 5 years'], ['Capex', 'capex last 5 years'], ['Buybacks', 'buybacks last 5 years'], ['Diluted shares', 'shares outstanding last 5 years'], ['Margins', 'gross margin operating margin net margin'], ['ROE / ROIC', 'ROE ROIC'], ['Debt / equity', 'debt to equity'], ['Growth', 'growth rate'], ['Revenue by product', 'revenue by product'], ['Revenue by region', 'revenue by region']]],
  ['Analysts & earnings', [['Price target', 'price target'], ['Ratings', 'analyst rating'], ['Ratings over time', 'ratings over time'], ['Estimates', 'consensus estimates'], ['Next earnings', 'next earnings date'], ['Beat / miss history', 'earnings surprise history'], ['Last call: guidance', 'what did management say about guidance on the last call'], ['Last call: AI', 'what did management say about AI on the last call']]],
  ['Ownership & people', [['5%+ holders', 'who owns 5%'], ['Insider trades', 'insider trades'], ['Insider stats', 'insider statistics'], ['Congress trades', 'congress trades'], ['CEO', 'CEO'], ['Executive pay', 'executive pay'], ['Employees', 'employees'], ['Peers', 'peers'], ['ESG', 'ESG']]],
  ['Funds', [['Fund facts', 'expense ratio'], ['Top holdings', 'top holdings'], ['Sector weights', 'sector weights'], ['Country weights', 'country weights'], ['ETFs that hold it', 'which ETFs hold']]],
  ['Filings & news', [['All filings', 'filings'], ['News', 'news'], ['Press releases', 'press releases'], ['Dividend history', 'dividend history'], ['Splits', 'splits']]],
];
const JV_MKT_BTNS = [['Treasury yields', 'treasury yields'], ['Inflation', 'inflation rate'], ['Unemployment', 'unemployment rate'], ['Fed funds', 'fed funds rate'], ['Jobless claims', 'jobless claims'], ['Recession odds', 'recession probability'], ['Equity risk premium', 'equity risk premium'], ['Sector P/E', 'sector p/e'], ['Sectors today', 'sector performance'], ['Gainers', 'top gainers'], ['Losers', 'top losers'], ['Earnings this week', 'earnings this week'], ['Economic calendar', 'economic calendar'], ['IPOs', 'ipos coming'], ['VIX', 'VIX'], ['S&P 500', 'S&P 500']];
function vJeeves() {
  const on = jvAiOn(), c = jvAiCfg(), hist = LS.get('dmwp:jvhist', []), runs = LS.get('dmwp:jvruns', []);
  main().innerHTML = `<div class="row between"><h1>Ask Jeeves</h1><span class="small muted">${c.off ? '<b>Built-in index only</b> — AI is turned off on this device' : on.length ? `AI on this device: ${on.map(k => `<b style="color:${JV_AI[k].col}">${JV_AI[k].nm}</b>`).join(' · ')}` : '<b>Built-in index</b> (no AI keys on this device)'} · ${(WS.jeeves || []).length} learned rules</span></div>
  <p class="small muted" style="margin-top:4px">${on.length && !c.off ? 'Ask anything — the AI researches it in rounds: pulls FMP data, runs its own math on the full datasets, and writes it up with tables and charts. Every figure cites the data it came from. It learns as it goes (Jeeves memory).' : 'Ask for any market data point in plain English, or type a ticker and tap a button.'} ${feed('Numbers come straight from FMP', 'Company and market lookups need your own FMP key; economic data works without one. Numbers come straight from the source')}, with links to the 10-K/10-Q, transcript or release they came from. Market data only.</p>
  <div class="card"><div class="row" style="gap:8px;align-items:flex-start"><textarea class="in jaGrow" id="jvQ" rows="1" enterkeyhint="send" placeholder="${on.length && !c.off ? 'Ask anything, e.g. which stocks do the active large-cap growth ETFs share, and what\'s driving them this year?' : 'Ask anything, e.g. how has free cash flow trended vs. buybacks?'}" style="flex:1;font-size:16px" autocomplete="off" autocapitalize="sentences"></textarea><button class="btn pri" id="jvGo">Ask</button></div>
    ${on.length && !c.off ? `<div class="row small" style="gap:12px;margin-top:8px;flex-wrap:wrap"><label><input type="checkbox" id="jvIdx"> Built-in index only for this question</label><span class="muted">${on.length > 1 ? `${on.length} AIs research it side by side, then compare notes` : `${esc(jaName(on[0]))} researches it`} · up to ${jaCfg().rounds} rounds</span></div>` : ''}</div>
  <div id="jvOut"></div>
  <div class="card"><div class="row" style="gap:8px;flex-wrap:wrap;align-items:center"><b>Ticker</b><input class="in" id="jvT" placeholder="e.g. NVDA  or  NVDA, AMD, AVGO" value="${esc(LS.get('dmwp:jvT', ''))}" autocapitalize="characters" autocomplete="off" style="width:240px;font-size:16px"><span class="tiny muted">Tap any button to pull that data for the ticker(s) — or use the ticker in your own question above. Several tickers = a comparison.</span></div>
    ${JV_BTNS.map(([g, bs]) => `<div style="margin-top:10px"><div class="tiny muted" style="text-transform:uppercase;letter-spacing:.04em;margin-bottom:4px">${esc(g)}</div><div class="row" style="gap:6px;flex-wrap:wrap">${bs.map(([l, ph]) => `<button class="chip" data-ph="${esc(ph)}">${esc(l)}</button>`).join('')}</div></div>`).join('')}
    <div style="margin-top:12px"><div class="tiny muted" style="text-transform:uppercase;letter-spacing:.04em;margin-bottom:4px">Market-wide (no ticker needed)</div><div class="row" style="gap:6px;flex-wrap:wrap">${JV_MKT_BTNS.map(([l, ph]) => `<button class="chip" data-mq="${esc(ph)}">${esc(l)}</button>`).join('')}</div></div></div>
  ${runs.length ? `<details class="card"><summary class="small"><b>Saved analyses (${runs.length})</b> <span class="muted">— the last AI research results on this device, reopen without re-running</span></summary>${runs.map((r, i) => `<div class="small" style="padding:4px 0"><a href="#" data-run="${i}">${esc(r.q)}</a> <span class="tiny muted">${esc(String(r.at).slice(0, 16).replace('T', ' '))}</span></div>`).join('')}</details>` : ''}
  <details class="card" id="jaMem"><summary class="small"><b>Jeeves memory (<span id="jaMemN">${((JM.file || LS.get('dmwp:jvmem', null) || { entries: [] }).entries || []).length}</span> lessons)</b> <span class="muted">— what the AIs learned from earlier questions, plus your corrections; shared through GitHub with every device and every model</span></summary><p class="tiny muted">Stored in <code>memory/jeeves.json</code> in your repo, which is <b>public</b> — lessons are market methods only (no numbers as facts, nothing about people or clients; entries that look personal are blocked). Delete anything you don't want.</p><div id="jaMemList"></div></details>
  ${hist.length ? `<details class="card"><summary class="small"><b>Recent questions</b></summary>${hist.slice(0, 20).map(h => `<div class="small" style="padding:4px 0"><a href="#" data-hq="${esc(h.q)}">${esc(h.q)}</a> <span class="tiny muted">${esc(h.how)} · ${esc(String(h.at).slice(0, 16).replace('T', ' '))}</span></div>`).join('')}</details>` : ''}
  <details class="card" id="jvRules"><summary class="small"><b>Learned rules (${(WS.jeeves || []).length})</b> <span class="muted">— questions an AI answered on your personal computer, saved so the built-in index can answer them anywhere</span></summary><div id="jvRuleList"></div></details>`;
  const ask = () => { const q = $('#jvQ').value.trim(); if (q) jvAsk(q, { indexOnly: $('#jvIdx') && $('#jvIdx').checked }); };
  $('#jvGo').onclick = ask; jaGrow($('#jvQ'), ask);
  const tick = () => $('#jvT').value.toUpperCase().split(/[\s,;]+/).map(t => t.replace(/^\$/, '').trim()).filter(Boolean);
  $('#jvT').oninput = () => LS.set('dmwp:jvT', $('#jvT').value);
  $$('[data-ph]').forEach(b => b.onclick = () => {
    const T = tick(); if (!T.length) { $('#jvT').focus(); toast('Type a ticker first'); return; }
    const q = `${T.map(t => '$' + t).join(' ')} ${b.dataset.ph}`.trim(); $('#jvQ').value = q; jaGrow.fit($('#jvQ')); jvAsk(q, { quick: true });
  });
  $$('[data-mq]').forEach(b => b.onclick = () => { $('#jvQ').value = b.dataset.mq; jaGrow.fit($('#jvQ')); jvAsk(b.dataset.mq, { quick: true }); });
  $$('[data-hq]').forEach(a => a.onclick = e => { e.preventDefault(); $('#jvQ').value = a.dataset.hq; jaGrow.fit($('#jvQ')); ask(); });
  $('#jvRules').ontoggle = () => jvDrawRules();
  $('#jaMem').ontoggle = () => { if ($('#jaMem').open) { jaMemWire(); JM.load(true).then(() => { jaMemWire(); const n = $('#jaMemN'); if (n) n.textContent = JM.file.entries.length; }); } };
  $$('[data-run]').forEach(a => a.onclick = e => { e.preventDefault(); const r = runs[+a.dataset.run]; if (!r) return; $('#jvQ').value = r.q; jaGrow.fit($('#jvQ')); $('#jvOut').innerHTML = `<p class="tiny muted">Saved analysis from ${esc(String(r.at).slice(0, 16).replace('T', ' '))} — ask again for fresh data.</p>` + r.html; $('#jvOut').scrollIntoView({ behavior: 'smooth' }); });
  jaWire();
  if (on.length && !c.off) JM.load().then(() => { const n = $('#jaMemN'); if (n) n.textContent = JM.file.entries.length; }).catch(() => { });
}
function jvDrawRules() {
  const el = $('#jvRuleList'); if (!el) return;
  const R = WS.jeeves || [];
  el.innerHTML = R.length ? tbl(['*Question it learned from', '*Matches on', '*Taught by', 'Saved', ''], R.map(r => tr([L(esc(r.q)), L(`<span class="tiny">${esc(r.pat.join(' '))}</span>`), L(esc((r.by || []).map(k => (JV_AI[k] || {}).nm || k).join(', '))), esc(String(r.at).slice(0, 10)), `<button class="btn sm" data-del="${esc(r.id)}">Delete</button>`])))
    : '<p class="muted small">None yet. When an AI answers a question successfully on a device with an AI key, its plan is saved here and synced to your other devices.</p>';
  $$('[data-del]').forEach(b => b.onclick = () => { WS.jeeves = (WS.jeeves || []).filter(r => r.id !== b.dataset.del); saveWS(); jvDrawRules(); });
}
async function jvAsk(q, o = {}) {
  if (JV.busy) return; JV.busy = true;
  const out = $('#jvOut'); out.innerHTML = '<div class="card"><p class="muted small">Working on it…</p></div>';
  const ais = o.indexOnly ? [] : jvAiOn(); let plan = null, how = '';
  try {
    // 1) learned rule (strong match) -> 2) built-in index -> 3) AI -> 4) weaker learned match -> 5) overview fallback
    // with an AI on this device, every typed question goes to the research agent; buttons and "index only" stay instant and free
    if (ais.length && (o.forceAI || !o.quick)) return await jaAsk(q, ais);
    plan = await jvLearned(q, 0.8);
    if (plan) how = `learned rule (${Math.round(plan.sim * 100)}% match)`;
    // with an AI available, analytical or multi-part questions go to the AI; quick lookups stay on the free index
    let fb = null;
    if (!plan) { const p = await jvIndexPlan(q); if (p && p.steps.length) { if (p.fallback) fb = p; else { plan = p; how = 'built-in index'; } } }
    if (plan) { await jvRun(plan); if (!plan.steps.some(s => s.ok) && ais.length) plan = null; }   // understood but found nothing: let the AI try
    if (!plan && ais.length) return await jaAsk(q, ais);
    if (!plan) { plan = await jvLearned(q, 0.55); if (plan) { how = `learned rule (${Math.round(plan.sim * 100)}% match)`; await jvRun(plan); } }
    if (!plan && fb) { plan = fb; how = 'built-in index (overview — the specific data point wasn\'t recognized)'; await jvRun(plan); }
    if (!plan) {
      const T = await jvTickers(q);
      out.innerHTML = `<div class="card"><p><b>Jeeves didn't recognize that yet.</b> ${T.length ? `I found ${T.map(esc).join(', ')} but not which data point you want.` : 'Name a company or ticker, or ask about yields, inflation, sectors, earnings dates or index levels.'}</p><p class="small muted">Try wording like the examples above. ${jvAiCfg().off ? '' : 'On a device with an AI key, Jeeves can answer this and save it as a rule your work computer will use.'}</p></div>`;
      jvHist(q, 'not recognized'); return;
    }
    out.innerHTML = jvResultHTML(q, plan, how, null) + (ais.length ? `<p class="small"><button class="btn sm" id="jvAskAI">Research this with ${ais.map(jaName).join(' + ')}</button></p>` : '');
    if ($('#jvAskAI')) $('#jvAskAI').onclick = () => { JV.busy = false; jvAsk(q, { forceAI: true }); };
    jvHist(q, how);
  } catch (e) { console.error(e); out.innerHTML = `<div class="notice warn">Something went wrong: ${esc(e.message)}</div>`; }
  finally { JV.busy = false; }
}
function jvHist(q, how) { const h = LS.get('dmwp:jvhist', []).filter(x => x.q !== q); h.unshift({ q, how, at: new Date().toISOString() }); LS.set('dmwp:jvhist', h.slice(0, 40)); }
function jvResultHTML(q, plan, how, ai) {
  const head = jvHeadline(plan);
  const answers = ai && ai.answers ? `<div class="grid ${ai.answers.length > 1 ? 'g' + Math.min(3, ai.answers.length) : ''}">${ai.answers.map(a => `<div class="card" style="border-top:3px solid ${JV_AI[a.k].col}"><h3 style="margin:0 0 6px;color:${JV_AI[a.k].col}">${JV_AI[a.k].nm}${JV_AI[a.k].or ? ` <span class="tiny muted">${esc((jvAiCfg()[a.k] || {}).model || '')}</span>` : ''}</h3>${a.err ? `<p class="small down">${esc(a.err)}</p>` : `<div class="small" style="line-height:1.55">${esc(a.text).replace(/\n/g, '<br>')}</div>`}</div>`).join('')}</div>` : '';
  const notes = ai && ai.notes ? `<div class="card"><h3 style="margin:0 0 6px">Committee notes <span class="tiny muted">by ${esc(JV_AI[ai.lead].nm)}</span></h3><div class="small" style="line-height:1.55">${esc(ai.notes).replace(/\n/g, '<br>')}</div></div>` : '';
  const learned = ai && ai.rule ? `<p class="tiny muted">✓ Saved as a learned rule — your work computer can now answer questions like this without AI. <a href="#" id="jvUndo">Undo</a></p>` : '';
  const html = `<div class="card"><div class="row between" style="flex-wrap:wrap"><b>${esc(q)}</b><span class="tiny muted">Answered by: ${esc(how)}</span></div>${head ? `<p style="margin:8px 0 0;font-size:16px">${head}</p>` : ''}${learned}</div>${answers}${notes}
    ${plan.steps.map(jvStepHTML).join('')}
    <details class="card"><summary class="tiny muted">How Jeeves pulled this (the plan)</summary><pre class="tiny" style="white-space:pre-wrap">${esc(JSON.stringify({ title: plan.title, steps: plan.steps.map(({ rows, ok, err, via, tx, ...s }) => s) }, null, 1))}</pre></details>`;
  if (ai && ai.rule) setTimeout(() => { const u = $('#jvUndo'); if (u) u.onclick = e => { e.preventDefault(); WS.jeeves = (WS.jeeves || []).filter(r => r.id !== ai.rule.id); saveWS(); u.parentElement.textContent = 'Rule removed.'; }; }, 0);
  return html;
}
/* ---------- settings card (AI keys: this device only) ---------- */
function jvSettingsHTML() {
  const c = jvAiCfg();
  return `<div class="card"><h2>Ask Jeeves — AI keys <span class="tiny muted">this device only</span></h2>
    <p class="small">Optional. With a key, Jeeves uses that AI to plan any question the built-in index doesn't know, and saves what worked as a rule that syncs to your other devices (the rules sync; keys never do). Add more than one and they plan, answer and compare notes together. <b>OpenRouter</b> is one key for hundreds of models (e.g. <span class="tiny">anthropic/claude-…, openai/gpt-…, google/gemini-…, deepseek/…</span>) on one bill; fill #2 and #3 with different models to run a whole committee off that one key. Market data only.</p>
    <label class="small"><input type="checkbox" id="jvOff" ${c.off ? 'checked' : ''}> <b>Never use AI on this device</b> (e.g. the work computer) — built-in index and learned rules only</label>
    ${Object.entries(JV_AI).map(([k, a]) => { const x = c[k] || {}; return `<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--line)"><div class="row between"><b style="color:${a.col}">${a.nm} <span class="tiny muted">${a.by}</span></b><label class="tiny"><input type="checkbox" data-use="${k}" ${x.use !== false ? 'checked' : ''}> use</label></div>
      <div class="row" style="gap:6px;margin-top:4px;flex-wrap:wrap"><input class="in" type="password" data-key="${k}" placeholder="${a.or > 1 ? 'uses the OpenRouter key above (or paste another)' : a.by + ' API key'}" value="${esc(x.key || '')}" style="flex:1;min-width:180px">
      <select class="in" data-model="${k}" style="max-width:240px">${x.model ? `<option>${esc(x.model)}</option>` : '<option value="">— load models —</option>'}</select><button class="btn sm" data-load="${k}">Load models</button></div><p class="tiny muted" data-msg="${k}"></p></div>`; }).join('')}
    <div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--line)"><b>Research agent</b>
      <div class="row small" style="gap:10px;margin-top:6px;flex-wrap:wrap;align-items:center"><label>Max rounds per question <input class="in" type="number" id="jaRounds" min="1" max="20" step="1" value="${esc(String(jaCfg().rounds))}" style="width:70px"></label>
      <label><input type="checkbox" id="jaMemOn" ${jaCfg().mem ? 'checked' : ''}> Save what the AIs learn to GitHub (<code>memory/jeeves.json</code> — public repo, market methods only)</label></div>
      <p class="tiny muted">Each round the AI can pull data and run calculations. More rounds = deeper answers, more tokens. With memory on, every device and every model shares the lessons; with it off, lessons stay on this device.</p></div>
    <div class="row" style="margin-top:10px"><button class="btn pri" id="jvSave">Save AI settings</button></div></div>`;
}
function jvSettingsWire() {
  if (!$('#jvSave')) return;
  const c = jvAiCfg();
  $$('[data-load]').forEach(b => b.onclick = async () => {
    const k = b.dataset.load, key = $(`[data-key="${k}"]`).value.trim() || (JV_AI[k].or > 1 ? (($('[data-key="openrouter"]') || {}).value || '').trim() : ''), msg = $(`[data-msg="${k}"]`); if (!key) { msg.textContent = 'Paste a key first.'; return; }
    msg.textContent = 'Loading…';
    try { const ms = await JV_AI[k].models(key); const cur = $(`[data-model="${k}"]`).value; $(`[data-model="${k}"]`).innerHTML = ms.map(m => `<option ${m === cur ? 'selected' : ''}>${esc(m)}</option>`).join(''); msg.textContent = `${ms.length} models. Pick one (a fast, inexpensive model works well for planning), then Save.`; }
    catch (e) { msg.textContent = 'Couldn\'t load models: ' + e.message; }
  });
  $('#jvSave').onclick = () => {
    c.off = $('#jvOff').checked;
    for (const k of Object.keys(JV_AI)) c[k] = { key: $(`[data-key="${k}"]`).value.trim(), model: $(`[data-model="${k}"]`).value, use: $(`[data-use="${k}"]`).checked };
    c.agent = { rounds: Math.max(1, Math.min(20, Math.round(+$('#jaRounds').value || 8))), mem: $('#jaMemOn').checked };
    if (c.agent.mem && JM.file && JM.dirty) JM.save('jeeves memory: upload lessons saved on this device');
    saveWS(false); toast('AI settings saved on this device'); try { PX.sync(); } catch (e) { }
  };
}
