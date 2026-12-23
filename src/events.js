/* ===== Filings & events =====
   The robot's daily events file (FMP): 8-Ks and 13D/13G stakes in tracked names (watchlists, models, researched stocks,
   top holdings of tracked funds), M&A, newest earnings-call transcripts, market news, index membership changes, and
   ticker changes / delistings — with a warning when one of them hits something you track. */
async function vEvents(tab) {
  if (/^search\//.test(tab || '')) return evSearch(tab.slice(7).toUpperCase());
  tab = ['filings', 'stakes', 'deals', 'transcripts', 'news', 'index', 'tickers'].includes(tab) ? tab : 'filings';
  main().innerHTML = '<h1>Filings &amp; events</h1><p class="muted small">Loading…</p>';
  const [E, IX] = await Promise.all([dataFile('data/market/events.json'), dataFile('data/market/indexes.json')]);
  if (!E) { main().innerHTML = '<h1>Filings &amp; events</h1><div class="notice">The data robot hasn\'t built this yet — it runs with the daily data. Tap ↻ Fresh data after the close, or check back tomorrow.</div>'; return; }
  const tk = t => t ? `<a class="tk" href="#/company/${encodeURIComponent(t)}">${esc(t)}</a>` : '—';
  const lnk = (u, l) => u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(l)}</a>` : esc(l);
  const star = r => r.tracked ? ' <span class="badge" style="color:#8A5A00;background:#FBF0D9">tracked</span>' : '';
  const warn = (E.trackedChanged || []).length ? `<div class="notice warn"><b>Heads up:</b> ${E.trackedChanged.map(r => r.new ? `${esc(r.old)} changed its ticker to <b>${esc(r.new)}</b> (${esc(r.d)})` : `${esc(r.t)} delisted (${esc(r.d)})`).join('; ')}. Update any watchlist or model that uses the old symbol.</div>` : '';
  const tabs = [['filings', '8-K filings'], ['stakes', '13D / 13G stakes'], ['deals', 'M&A'], ['transcripts', 'Call transcripts'], ['news', 'Market news'], ['index', 'Index changes'], ['tickers', 'Ticker changes']];
  main().innerHTML = `<div class="row between"><h1>Filings &amp; events</h1><span class="small muted">FMP · updated ${esc(String(E.at || '').slice(0, 16).replace('T', ' '))} UTC · ${E.tracked || 0} tracked names</span></div>
    ${evSearchBox('')}${warn}<div class="row" style="margin:6px 0 10px;flex-wrap:wrap">${segHTML('evTab', tabs, tab)}</div><div id="evBody"></div>`;
  evSearchWire();
  const draw = k => {
    const B = $('#evBody');
    if (k === 'filings') B.innerHTML = `<div class="card"><h2>8-K filings by tracked companies <span class="tiny muted">last 3 weeks · material events: earnings, deals, executive changes</span></h2>${tbl(['Filed', '*Ticker', '*Filing', 'Financials'], (E.eightK || []).map(r => tr([esc(r.d), L(tk(r.t)), L(lnk(r.url, 'Open 8-K')), r.fin ? 'yes' : ''])), 'No 8-Ks from tracked companies in the last 3 weeks.')}</div>`;
    if (k === 'stakes') B.innerHTML = `<div class="card"><h2>5%+ ownership filings <span class="tiny muted">13D = activist intent · 13G = passive · last 3 weeks, market-wide</span></h2>${tbl(['Filed', '*Ticker', '*Form', '*Filing'], (E.stakes || []).map(r => tr([esc(r.d), L(tk(r.t) + star(r)), L(esc(r.form)), L(lnk(r.url, 'Open'))])), 'None.')}</div>`;
    if (k === 'deals') B.innerHTML = `<div class="card"><h2>Mergers &amp; acquisitions <span class="tiny muted">latest SEC deal filings</span></h2>${tbl(['Date', '*Acquirer', '*Target', '*Filing'], (E.mna || []).map(r => tr([esc(r.d || ''), L(tk(r.t) + ' ' + esc(r.name || '') + star(r)), L(r.targetT ? tk(r.targetT) + ' ' + esc(r.target || '') : esc(r.target || '')), L(lnk(r.url, 'Open'))])), 'None.')}</div>`;
    if (k === 'transcripts') B.innerHTML = `<div class="card"><h2>Newest earnings-call transcripts <span class="tiny muted">U.S. tickers; open a company to read it</span></h2>${tbl(['Date', '*Ticker', '*Quarter'], (E.transcripts || []).sort((a, b) => (b.tracked - a.tracked) || String(b.d).localeCompare(String(a.d))).map(r => tr([esc(r.d || ''), L(tk(r.t) + star(r)), L(esc(r.p))])), 'None.')}</div>`;
    if (k === 'news') B.innerHTML = `<div class="card"><h2>Market news</h2>${(E.news || []).map(n => `<div style="padding:7px 0;border-bottom:1px solid var(--line)">${lnk(n.url, n.title || '')}<div class="tiny muted">${esc(n.site || '')} · ${esc(n.d || '')}</div></div>`).join('') || '<p class="muted small">None.</p>'}</div>`;
    if (k === 'index') {
      const ch = (rows, n) => tbl(['Date', '*Added', '*Removed', '*Reason'], (rows || []).slice(0, n).map(r => tr([esc(r.date), L(r.addedTicker ? tk(r.addedTicker) + ' <span class="tiny muted">' + esc(r.addedSecurity || '') + '</span>' : '—'), L(r.removedTicker ? esc(r.removedTicker) + ' <span class="tiny muted">' + esc(r.removedSecurity || '') + '</span>' : '—'), L('<span class="tiny">' + esc(String(r.reason || '').slice(0, 160)) + '</span>')])), 'None.');
      B.innerHTML = `<div class="card"><h2>S&amp;P 500 changes</h2>${ch(IX && IX.sp500Changes, 40)}</div><div class="card"><h2>Nasdaq-100 changes</h2>${ch(E.nasdaq100Changes, 40)}</div><div class="card"><h2>Dow Jones changes</h2>${ch(E.dow30Changes, 40)}</div>`;
    }
    if (k === 'tickers') B.innerHTML = `<div class="grid g2"><div class="card"><h2>Ticker changes</h2>${tbl(['Date', '*Old', '*New', '*Company'], (E.symbolChanges || []).slice(0, 80).map(r => tr([esc(r.d || ''), L(esc(r.old) + star(r)), L(tk(r.new)), L(esc(r.name || ''))])), 'None.')}</div>
      <div class="card"><h2>Delistings</h2>${tbl(['Date', '*Ticker', '*Company', '*Exchange'], (E.delisted || []).slice(0, 80).map(r => tr([esc(r.d || ''), L(esc(r.t) + star(r)), L(esc(r.name || '')), L(esc(r.ex || ''))])), 'None.')}</div></div>`;
  };
  wireSeg('evTab', k => { history.replaceState(history.state, '', '#/events/' + k); draw(k); });
  draw(tab);
}

/* ---------- Search one ticker: every SEC filing, earnings releases, call transcripts ---------- */
const evSearchBox = t => `<div class="card" style="margin:8px 0 12px"><div class="row" style="gap:8px;flex-wrap:wrap"><b>Search a company</b>
  <input class="in" id="evQ" placeholder="Ticker, e.g. NVDA" value="${esc(t)}" autocapitalize="characters" autocomplete="off" style="width:180px">
  <button class="btn" id="evGo">Show all filings</button><span class="tiny muted">10-K, 10-Q, 8-K, earnings releases, call transcripts, proxies, insider and ownership forms</span></div></div>`;
function evSearchWire() {
  const go = () => { const t = ($('#evQ').value || '').trim().toUpperCase(); if (t) nav('#/events/search/' + encodeURIComponent(t)); };
  $('#evGo').onclick = go; $('#evQ').onkeydown = e => { if (e.key === 'Enter') go(); };
}
/* what each SEC form is, in plain words, and the filter group it belongs to */
const EV_FORMS = [
  [/^10-K/, 'Annual report', 'reports'], [/^10-Q/, 'Quarterly report', 'reports'], [/^20-F|^40-F/, 'Annual report (foreign issuer)', 'reports'], [/^6-K/, 'Current report (foreign issuer)', '8k'],
  [/^8-K/, 'Current report (material event)', '8k'], [/^DEF 14A|^DEFA14A|^PRE 14A|^DEFM14A|^PX14A6G/, 'Proxy statement', 'proxy'], [/^ARS/, 'Annual report to shareholders', 'reports'],
  [/^SC 13D|^SCHEDULE 13D/, '5%+ stake, activist (13D)', 'owners'], [/^SC 13G|^SCHEDULE 13G/, '5%+ stake, passive (13G)', 'owners'], [/^3$|^3\/A/, 'Initial insider holdings', 'insiders'],
  [/^4$|^4\/A/, 'Insider trade', 'insiders'], [/^5$|^5\/A/, 'Annual insider report', 'insiders'], [/^144/, 'Planned insider sale (Rule 144)', 'insiders'], [/^13F/, '13F holdings report', 'owners'],
  [/^S-1|^S-3|^S-4|^S-8|^F-1|^F-3|^424B|^FWP/, 'Registration / prospectus', 'other'], [/^11-K/, 'Employee plan annual report', 'other'], [/^SD/, 'Conflict-minerals disclosure', 'other'],
  [/^CORRESP|^UPLOAD/, 'SEC comment-letter correspondence', 'other'], [/^NT /, 'Late-filing notice', 'other'],
];
const evForm = f => { const m = EV_FORMS.find(([re]) => re.test(String(f || '').toUpperCase())); return m ? [m[1], m[2]] : ['Other filing', 'other']; };

async function evSearch(t) {
  main().innerHTML = `<div class="row between"><h1>Filings &amp; events</h1><a class="btn sm" href="#/events">← All events</a></div>${evSearchBox(t)}<div id="evRes"><p class="muted small">Loading everything filed by ${esc(t)}…</p></div>`;
  evSearchWire();
  const out = $('#evRes'); if (!t) return;
  const today = new Date().toISOString().slice(0, 10), from = addDays(today, -365 * 5);
  let filings = [], press = [], tdates = [], earn = [], src = 'FMP (live)', name = nameOf(t) || '';
  if (FMPX.on()) {
    const pages = await Promise.all([0, 1, 2].map(page => FMPX.get('sec-filings-search/symbol', { symbol: t, from, to: today, page, limit: 1000 }, 900e3).catch(() => null)));
    filings = pages.flat().filter(Boolean);
    [press, tdates, earn] = await Promise.all([FMPX.get('news/press-releases', { symbols: t, limit: 200 }, 900e3), FMPX.get('earning-call-transcript-dates', { symbol: t }, 3600e3), FMPX.get('earnings', { symbol: t, limit: 40 }, 3600e3)].map(p => p.catch(() => null)));
    if (!name) { const p = await FMPX.profile(t).catch(() => null); if (p) name = p.name; }
  } else {
    const R = await dataFile(`data/research/${safeT(t)}.json`);
    if (!R) { out.innerHTML = needKey(`No filings on file for ${esc(t)}.`); return; }
    filings = R.filings || []; press = R.press || []; tdates = R.tdates || []; earn = R.earnings || []; src = 'FMP (robot, last 12 months)'; name = name || (R.profile && R.profile.companyName) || '';
  }
  press = press || []; tdates = tdates || []; earn = earn || [];
  const seen = new Set(), rows = [];
  for (const f of filings) {
    const k = (f.link || f.finalLink || '') + f.formType; if (!f.formType || seen.has(k)) continue; seen.add(k);
    const [what, g] = evForm(f.formType);
    rows.push({ d: String(f.acceptedDate || f.filingDate || '').slice(0, 10), g, type: f.formType, what, url: f.finalLink || f.link, idx: f.link });
  }
  // earnings releases: the company's own results press releases (8-K exhibit 99.1 is the same document)
  const isEarn = n => /financial results|quarter(ly)? results|reports? (first|second|third|fourth)[- ]quarter|fiscal (year )?\d{4} results|results for the|earnings (release|results|call)|announces .*(quarter|fiscal).*(results|earnings)/i.test(n.title || '');
  for (const n of press) rows.push({ d: String(n.publishedDate || '').slice(0, 10), g: isEarn(n) ? 'earnings' : 'press', type: isEarn(n) ? 'Earnings release' : 'Press release', what: n.title || '', url: n.url });
  for (const d of tdates) rows.push({ d: String(d.date || '').slice(0, 10), g: 'calls', type: 'Call transcript', what: `Q${d.quarter} ${d.fiscalYear} earnings call`, tx: [d.fiscalYear, d.quarter] });
  const next = earn.filter(e => e.epsActual == null && String(e.date) >= today).sort((a, b) => String(a.date).localeCompare(String(b.date)))[0];
  rows.sort((a, b) => b.d.localeCompare(a.d));
  const groups = [['all', 'Everything'], ['reports', '10-K / 10-Q'], ['8k', '8-K'], ['earnings', 'Earnings releases'], ['calls', 'Call transcripts'], ['proxy', 'Proxy'], ['insiders', 'Insider forms'], ['owners', '13D / 13G / 13F'], ['press', 'Other press releases'], ['other', 'Other']];
  const count = g => g === 'all' ? rows.length : rows.filter(r => r.g === g).length;
  const S = { g: 'all', q: '' };
  out.innerHTML = `<div class="card"><div class="row between" style="flex-wrap:wrap;gap:8px"><h2 style="margin:0">${esc(t)} <span class="muted" style="font-weight:400">${esc(name)}</span></h2>
      <div class="row" style="gap:6px"><a class="btn sm" href="#/company/${encodeURIComponent(t)}">Company page</a><a class="btn sm" href="https://www.sec.gov/edgar/browse/?CIK=${encodeURIComponent(t)}" target="_blank" rel="noopener">SEC EDGAR ↗</a></div></div>
    ${next ? `<p class="small" style="margin:6px 0 0">Next earnings: <b>${dshort(next.date)}</b>${isNum(next.epsEstimated) ? ` · EPS estimate ${fmt.p(next.epsEstimated)}` : ''}</p>` : ''}
    <div class="row" style="margin:10px 0;flex-wrap:wrap;gap:8px">${segHTML('evG', groups.filter(([g]) => count(g)).map(([g, l]) => [g, `${l} (${count(g)})`]), 'all')}<input class="in" id="evF" placeholder="Filter by words or form" style="width:200px"></div>
    <div id="evList"></div><div id="evTx" style="margin-top:12px"></div><p class="tiny muted">${esc(src)} · SEC filings since ${esc(from)} · ${rows.length} items</p></div>`;
  const draw = () => {
    const q = S.q.toLowerCase(), list = rows.filter(r => (S.g === 'all' || r.g === S.g) && (!q || (r.type + ' ' + r.what).toLowerCase().includes(q)));
    $('#evList').innerHTML = tbl(['Date', '*Type', '*Description', '*Open'], list.slice(0, 400).map((r, i) => tr([esc(r.d), L(`<b>${esc(r.type)}</b>`), L(esc(r.what)),
      L(r.tx ? `<button class="btn sm" data-tx="${r.tx.join('-')}">Read</button>` : r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">Open ↗</a>${r.idx && r.idx !== r.url ? ` · <a class="tiny" href="${esc(r.idx)}" target="_blank" rel="noopener">all exhibits</a>` : ''}` : '—')])), 'Nothing matches.')
      + (list.length > 400 ? `<p class="tiny muted">Showing the newest 400 of ${list.length}. Narrow with the filters.</p>` : '');
    $$('#evList [data-tx]').forEach(b => b.onclick = () => evTranscript(t, ...b.dataset.tx.split('-').map(Number)));
  };
  wireSeg('evG', g => { S.g = g; draw(); });
  $('#evF').oninput = debounce(() => { S.q = $('#evF').value.trim(); draw(); }, 150);
  draw();
}
async function evTranscript(t, year, quarter) {
  const box = $('#evTx'); box.innerHTML = '<p class="muted small">Loading transcript…</p>'; box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  let tx = null;
  const f = await dataFile(`data/transcripts/${safeT(t)}.json`); if (f && f.year == year && f.quarter == quarter) tx = f;
  if (!tx && FMPX.on()) { const r = await FMPX.one('earning-call-transcript', { symbol: t, year, quarter }, 86400e3); if (r && r.content) tx = r; }
  if (!tx) { box.innerHTML = needKey('The robot keeps only the latest transcript.'); return; }
  const paras = String(tx.content).split(/\n+/).filter(Boolean);
  box.innerHTML = `<div class="row between"><h2 style="margin:0">Q${quarter} ${year} earnings call · ${dshort(tx.date)}</h2><input class="in" id="evTxF" placeholder="Find in transcript" style="width:200px"></div>
    <div id="evTxT" class="small" style="max-height:560px;overflow:auto;margin-top:8px;padding-right:6px;line-height:1.55">${paras.map(p => { const m = p.match(/^([^:]{2,60}):\s([\s\S]*)$/); return `<p>${m ? `<b>${esc(m[1])}:</b> ${esc(m[2])}` : esc(p)}</p>`; }).join('')}</div>`;
  $('#evTxF').oninput = debounce(() => { const q = $('#evTxF').value.trim().toLowerCase(); $$('#evTxT p').forEach(p => { p.style.display = !q || p.textContent.toLowerCase().includes(q) ? '' : 'none'; }); }, 200);
}
