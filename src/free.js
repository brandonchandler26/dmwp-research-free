/* ===== Free edition: setup guide (#/setup) =====
   Each person runs their own copy: their own private GitHub repo, their own free API keys (stored as that repo's
   secrets), their own data robot. This page walks through it and checks each step live. */
const FREE_TEMPLATE = 'brandonchandler26/dmwp-research-free';
/* What each figure is built from in the free edition (methodOf in method.js). Entries not listed here either have no feed
   named, or need FMP and say so. */
const METHOD_FREE = {
  'price.last': { src: 'Finnhub (live, with your key) · official close from the daily bars after the session', how: 'During the regular session (9:30–4:00 ET): Finnhub\'s latest trade for stocks and ETFs, or the robot\'s hourly Yahoo Finance quote. After the close: the closing price in the daily file, so it matches the chart.', inputs: 'Finnhub quote; Tiingo / Yahoo Finance daily bars' },
  'price.ext': { src: 'Yahoo Finance (robot, hourly in market hours)', how: 'Latest extended-hours price the robot saved. A trade older than the latest close is never shown. Change = extended price − regular-session price.', inputs: 'Yahoo Finance' },
  'price.series': { src: 'Tiingo (your key; up to 40 tickers a run, mutual funds first) · Yahoo Finance for the rest, indexes and futures', how: 'Split-adjusted daily open/high/low/close/volume, plus a total-return close with every distribution reinvested on its ex-date. For Tiingo tickers the total return is rebuilt from the closing price or NAV and the distributions Yahoo Finance records. Every series is then checked: bad bars, payouts recorded twice, on the wrong day or missing, and splits not restated are corrected, and the correction is listed in the report disclosures.', inputs: 'Tiingo; Yahoo Finance' },
  'ret.period': { src: 'Calculated', how: 'Return = latest price ÷ the close on or before the same calendar date back − 1 (1Y on Dec 1 starts from the Dec 1 close a year earlier, or the last close before it). Total return uses the total-return close; price return uses the plain close.', inputs: 'Daily closes (Tiingo / Yahoo Finance)', note: 'Same convention as Koyfin and Morningstar. Platforms that count trading days (252 per year) can differ by a day\'s move.' },
  'hi52.intra': { src: 'Calculated from daily bars', inputs: 'Daily high/low (Tiingo / Yahoo Finance)' },
  'avgvol': { inputs: 'Daily volume (Tiingo / Yahoo Finance)' },
  'sharpe': { inputs: 'Total-return closes; ^IRX (Yahoo Finance)' },
  'beta': { inputs: 'Total-return closes' },
  'fund.facts': { src: 'Yahoo Finance', how: 'As Yahoo Finance reports them; refreshed every Monday.', inputs: 'Yahoo Finance' },
  'fund.pe': { src: 'Yahoo Finance', how: 'The fund\'s average price ratios as Yahoo Finance reports them.', inputs: 'Yahoo Finance' },
  'fund.mix': { src: 'Yahoo Finance', how: 'Stock, bond and cash mix as Yahoo Finance reports it.', inputs: 'Yahoo Finance' },
  'mkt.sectors': { src: 'Calculated from SPDR sector ETFs', how: 'Every period, including 1D, is the return of the sector\'s SPDR ETF (XLK, XLU…).', inputs: 'Yahoo Finance; Tiingo' },
  'mkt.tiles': { src: 'Finnhub live quote (stocks and ETFs) or the robot\'s hourly quote; line from 5-minute bars', how: '% = latest price ÷ prior close − 1. The line is the session\'s 5-minute closes with a dotted line at the prior close.', inputs: 'Finnhub; Yahoo Finance' },
};
const freeSourceRows = () => [['Daily prices, NAVs', 'Tiingo (up to 40 tickers a run, mutual funds first) · Yahoo Finance for the rest, indexes, futures'], ['Dividends, capital gains, splits', 'Yahoo Finance · iShares table for short/long-term split'],
  ['Intraday 5-min bars, futures board, pre/after-market', 'Yahoo Finance, hourly in market hours'], ['Real-time quotes, search', 'Finnhub (your key, live in this browser)'], ['Fund facts, category, asset mix, bond quality', 'Yahoo Finance'],
  ['Fund holdings', 'State Street, Invesco, Vanguard files · Yahoo Finance top 10 for other funds'], ['Treasury yields (back to 1962), economy', 'FRED (public)'], ['Fed decisions', 'Federal Reserve history, then FRED target range'],
  ['Company research, screener, calendars, smart money, filings', 'Need your own FMP key']].map(([a, b]) => `<tr><td class="txt l">${esc(a)}</td><td class="txt l">${esc(b)}</td></tr>`).join('');
async function vSetup() {
  const g = WS.settings.gh || {};
  main().innerHTML = `<h1>Setup &amp; keys</h1>
    <div id="suStatus" class="notice" style="margin-bottom:12px">Checking your setup…</div>
    <div id="suRobot"></div>
    <div class="row" style="gap:8px;margin-bottom:12px"><button class="btn pri" id="suKeys">Change keys / re-run setup</button>${g.owner && g.repo ? `<a class="btn" href="https://github.com/${esc(g.owner)}/${esc(g.repo)}/actions" target="_blank" rel="noopener">Your robot on GitHub ↗</a>` : ''}</div>
    <div class="card wrapt"><h2>What this edition includes</h2>${tbl(['*Feature', '*Free source', '*Status'], [
      ['Prices, charts, total returns, calendar-year returns, risk stats', 'Tiingo (your key), Yahoo backup', 'Full, end of day'], ['Real-time quotes, search', 'Finnhub (your key)', 'Stocks & ETFs'],
      ['Models, composites, back-tests, benchmarks, model watchlists', 'Computed from prices', 'Full'], ['Watchlists, alerts, fund comparison', 'Computed', 'Full'],
      ['Compare models: what-if, overlap, risk score, factors, stress tests, cheaper mix, reports', 'Computed from prices and holdings', 'Full (look-through needs full holdings files)'],
      ['Version history, efficient frontier, custom assets, date-of-death valuation', 'Computed', 'Full'],
      ['Economy (GDP, jobs, inflation, rates, credit spreads)', 'FRED (public)', 'Full'], ['Treasury yield curve, yields by maturity back to 1962, Fed decisions', 'FRED / Federal Reserve (public)', 'Full'],
      ['Markets: world indexes, futures, FX, crypto, sectors', 'Yahoo Finance', 'Full, end of day'],
      ['Market mechanics: VIX curve, vol-control, CTA levels, breadth & drill-downs, put/call, COT, calendar flows, gaps', 'Yahoo, Cboe, CFTC (public), Finnhub', 'Full'],
      ['ETF holdings & daily changes', 'Issuer files where published', 'Partial'], ['Bonds & CDs by CUSIP', 'TreasuryDirect, OpenFIGI', 'Full'],
      ['Company research, screeners, calendars, Congress/13F/insiders, filings', '—', 'Add an FMP key in Settings to unlock'], ['Ask about this page, Ask Jeeves', 'Your own AI key (OpenRouter has free models)', 'On-screen data; company data needs an FMP key'], ['Dealer gamma & options flow', 'Tradytics (free key) or Massive (your key)', 'Optional']].map(r => tr(r.map((c, i) => i ? { l: 1, h: esc(c) } : esc(c)))))}</div>`;
  $('#suKeys').onclick = () => freeGate();
  ROBOT.card();
  // live checks
  const st = $('#suStatus'), out = [];
  const ok = (b, msg) => out.push(`<div>${b ? '<span class="up">✓</span>' : '<span class="down">✕</span>'} ${msg}</div>`);
  if (!g.owner || !g.repo || !g.token) { st.innerHTML = 'Not connected yet — start with step 1 (or step 6 if your copy is ready).'; return; }
  let repoOk = false;
  try { const r = await fetch(`https://api.github.com/repos/${g.owner}/${g.repo}`, { headers: { Authorization: `Bearer ${g.token}` } }); const j = await r.json(); repoOk = r.ok; ok(r.ok, r.ok ? `Connected to <b>${esc(j.full_name)}</b> (${j.private ? 'private' : '<span class="down">public — make it private in repo Settings</span>'})` : `Can't reach ${esc(g.owner)}/${esc(g.repo)} with this token (${r.status})`); } catch (e) { ok(false, 'GitHub not reachable'); }
  if (repoOk) {
    const keys = await getJSON('data/status/keys.json').catch(() => null);
    if (keys) { const k = keys.keys || keys; ok(!!k.tiingo, `Robot sees your Tiingo key${k.tiingo ? '' : ' — add <code>TIINGO_API_KEY</code> (step 3)'}`); ok(!!k.finnhub, `Robot sees your Finnhub key${k.finnhub ? '' : ' — add <code>FINNHUB_API_KEY</code> (step 3)'}`); }
    else ok(false, 'The robot hasn\'t run yet — step 4');
    const pr = await getJSON('data/status/prices.json').catch(() => null);
    ok(!!pr, pr ? `Prices updated ${esc(new Date(pr.at).toLocaleString())} (${pr.ok ?? '?'} tickers)` : 'No price data yet — the first Daily data run fills it in');
    ok(D.mode === 'live', D.mode === 'live' ? 'This page is reading your data' : 'This page is still in demo mode — reload after the first robot run');
  }
  ok(!!WS.settings.finnhub, WS.settings.finnhub ? 'Live quotes on in this browser' : 'Live quotes off in this browser (step 7)');
  if (TY.key()) ok(true, 'Tradytics key saved in this browser — <a href="#/mechanics/flow">options flow</a> and <a href="#/mechanics/gex">dealer gamma</a> are on');
  else out.push('<div><span class="muted">○</span> Optional: add a free Tradytics key for options flow and dealer gamma (<b>Change keys</b> above)</div>');
  st.innerHTML = out.join('');
}

/* ===== Robot updates =====
   The app page updates itself, but each person's data robot is the copy of scripts/ and the workflows made when they
   created their repo. The template publishes its robot files as robot.json {v, files:{path: text}, universe}; when a
   copy's config/robot_version.json is older, Setup & keys (and a bar in the app) offers an update. Nothing is changed until
   they press the button; then one commit goes to their own repo with their own token. Models, watchlists, data and
   tickers they added are never touched. */
const ROBOT = {
  async latest() { const r = await fetch('robot-version.json?t=' + Date.now(), { cache: 'no-store' }); return r.ok ? r.json() : null; },
  async mine() { const r = await ghApi('/contents/config/robot_version.json'); if (r.ok) return JSON.parse(atob(r.j.content.replace(/\s/g, ''))); if (r.status === 404) return { v: null }; throw new Error('GitHub answered ' + r.status); },
  async stale() { if (EDITION !== 'free' || !freeConfigured()) return null; const [a, b] = await Promise.all([ROBOT.latest(), ROBOT.mine()]); return a && a.v && a.v !== b.v ? a : null; },
  async update() {
    const b = await (await fetch('robot.json?t=' + Date.now(), { cache: 'no-store' })).json(), br = WS.settings.gh.branch || 'main';
    const files = { ...b.files };
    // add ticker groups the copy doesn't have yet; everything already in its universe.json stays as it is
    const u = await ghApi('/contents/config/universe.json?ref=' + br);
    if (u.ok) { const cur = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(u.j.content.replace(/\s/g, '')), c => c.charCodeAt(0)))); const add = Object.keys(b.universe).filter(k => !(k in cur)); if (add.length) { add.forEach(k => { cur[k] = b.universe[k]; }); files['config/universe.json'] = JSON.stringify(cur, null, 2) + '\n'; } }
    files['config/robot_version.json'] = JSON.stringify({ v: b.v }) + '\n';
    const need = (r, what) => { if (r.ok) return r.j; const e = new Error(r.status === 403 || r.status === 404 ? `your token can't ${what}. On GitHub → Settings → Developer settings → Fine-grained tokens, open this token and set Contents and Workflows to "Read and write", then try again.` : `GitHub couldn't ${what} (${r.status})`); e.status = r.status; throw e; };
    for (let i = 0; ; i++) {   // the robot may commit data at the same moment: start again from its newest commit
      const ref = need(await ghApi('/git/ref/heads/' + br), 'read your copy'), base = need(await ghApi('/git/commits/' + ref.object.sha), 'read your copy');
      const tree = need(await ghApi('/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: base.tree.sha, tree: Object.entries(files).map(([path, content]) => ({ path, mode: '100644', type: 'blob', content })) }) }), 'write the new robot files');
      const c = need(await ghApi('/git/commits', { method: 'POST', body: JSON.stringify({ message: 'Update the data robot to ' + b.v, tree: tree.sha, parents: [ref.object.sha] }) }), 'save the update');
      const r = await ghApi('/git/refs/heads/' + br, { method: 'PATCH', body: JSON.stringify({ sha: c.sha, force: false }) });
      if (r.ok) return b.v;
      if (r.status !== 422 || i >= 3) need(r, 'save the update');
      await new Promise(x => setTimeout(x, 1500 * (i + 1)));
    }
  },
  async card() {
    const el = $('#suRobot'); if (!el) return;
    let s = null; try { s = await ROBOT.stale(); } catch (e) { return; }
    if (!s || !$('#suRobot')) return;
    el.innerHTML = `<div class="notice warn" style="margin-bottom:12px"><b>Your data robot is out of date.</b> <span class="small">A newer version has data fixes and feeds that this app expects. Updating replaces the robot's own files in your GitHub copy (scripts and schedules) in one commit. Your models, watchlists, keys, data and added tickers stay as they are.</span><div class="row" style="margin-top:8px"><button class="btn pri" id="suRoGo">Update my robot</button></div><div class="small" id="suRoMsg" style="margin-top:6px"></div></div>`;
    $('#suRoGo').onclick = async () => {
      const m = $('#suRoMsg'); $('#suRoGo').disabled = true; m.textContent = 'Updating…';
      try { await ROBOT.update(); m.innerHTML = '<span class="up">✓</span> Updated. Starting a full data run…'; const r = await ghApi('/actions/workflows/daily.yml/dispatches', { method: 'POST', body: JSON.stringify({ ref: WS.settings.gh.branch || 'main' }) }); m.innerHTML = r.ok ? '<span class="up">✓</span> Updated. New data arrives in about 10–20 minutes.' : '<span class="up">✓</span> Updated. The next scheduled run uses it.'; }
      catch (e) { m.innerHTML = '<span class="down">✕</span> ' + esc(e.message); $('#suRoGo').disabled = false; }
    };
  },
  async bar() {   // one line at the top of the app, once a day at most
    try { if (LS.get('dmwp:robotbar', '') === ymd(new Date()) || !(await ROBOT.stale())) return; LS.set('dmwp:robotbar', ymd(new Date())); toast('Your data robot has an update — open Setup & keys to install it.', 9000); } catch (e) { }
  },
};

/* ===== Free edition gate: nothing (and no sample data) is shown until the user's own keys are in place =====
   The app saves the keys as encrypted GitHub Actions secrets in the user's own private copy (SEAL), starts their
   data robot, and waits until their first data is in. */
const GATE_REPO_DEFAULT = 'research-terminal';
function freeConfigured() { const g = WS.settings.gh || {}; return !!(g.owner && g.repo && g.token && WS.settings.finnhub); }
async function ghApi(path, opts = {}) {
  const g = WS.settings.gh;
  const r = await fetch(`https://api.github.com/repos/${g.owner}/${g.repo}${path}`, { ...opts, headers: { Authorization: `Bearer ${g.token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', ...(opts.headers || {}) } });
  let j = null; try { j = r.status === 204 ? {} : await r.json(); } catch (e) { }
  return { ok: r.ok, status: r.status, j };
}
async function ghSecret(name, value) {
  const pk = await ghApi('/actions/secrets/public-key'); if (!pk.ok) throw new Error(`can't read your repo's encryption key (${pk.status}) — the token needs "Secrets: Read and write"`);
  const r = await ghApi(`/actions/secrets/${name}`, { method: 'PUT', body: JSON.stringify({ encrypted_value: SEAL.box(value, pk.j.key), key_id: pk.j.key_id }) });
  if (!r.ok) throw new Error(`couldn't save ${name} (${r.status})`);
}
function freeGate(mode) {
  document.body.classList.add('gated');
  let o = $('#gate'); if (!o) { o = document.createElement('div'); o.id = 'gate'; document.body.appendChild(o); }
  o.style.cssText = 'position:fixed;inset:0;z-index:9999;background:var(--bg);overflow:auto;-webkit-overflow-scrolling:touch';
  const g = WS.settings.gh || {};
  if (mode === 'wait') return gateWait(o);
  const btn = (u, l) => `<a class="btn sm" href="${u}" target="_blank" rel="noopener">${l} ↗</a>`;
  const sec = (n, title, body) => `<div class="card"><div class="row" style="gap:10px;align-items:flex-start"><div style="min-width:28px;height:28px;border-radius:14px;background:var(--accent);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700">${n}</div><div style="flex:1;min-width:0"><h2 style="margin:3px 0 8px">${title}</h2>${body}</div></div></div>`;
  const acct = (name, what, links) => `<div style="padding:8px 0;border-bottom:1px solid var(--line)"><div class="row between" style="flex-wrap:wrap;gap:6px"><b>${name}</b><div class="row" style="gap:6px">${links}</div></div><div class="tiny muted">${what}</div></div>`;
  o.innerHTML = `<div style="max-width:760px;margin:0 auto;padding:18px 14px 60px">
    <h1 style="margin:0 0 4px">Start here</h1>
    <p class="small">This research terminal runs on <b>your own</b> free data accounts. Set them up once (about 15 minutes) and the app opens with your real data. There is no sample data — nothing appears until your keys are in.</p>
    ${sec(1, 'Create your free accounts', `${acct('GitHub', 'Holds your private copy of the app and the robot that collects your data.', btn('https://github.com/signup', 'Create account'))}
      ${acct('Tiingo', 'Daily prices and total returns for stocks, ETFs and mutual funds. After signing up, open "API → Token" and copy the token.', btn('https://www.tiingo.com/', 'Create account') + btn('https://www.tiingo.com/account/api/token', 'Copy my key'))}
      ${acct('Finnhub', 'Real-time quotes, ticker search and the earnings calendar. Your key is on the dashboard after signing up.', btn('https://finnhub.io/register', 'Create account') + btn('https://finnhub.io/dashboard', 'Copy my key'))}
      ${acct('Tradytics <span class="tiny muted">optional</span>', 'Options flow (sweeps, bought vs. sold, opening orders) and dealer gamma. After signing up, create an API key and give it the <b>options</b> scope. The free plan covers 50 requests a day with the previous session\'s data.', btn('https://tradytics.com/', 'Create account') + btn('https://tradytics.com/developer/keys', 'Copy my key'))}
      <p class="tiny muted" style="margin-top:8px">All of these have free plans. Tradytics can be added later. Economy, yields, futures positioning and put/call data come from public sources and need no key.</p>`)}
    ${sec(2, 'Make your private copy', `<p class="small">Signed in to GitHub, tap the button. Name it <code>${GATE_REPO_DEFAULT}</code>, choose <b>Private</b>, then <b>Create repository</b>.</p>${btn(`https://github.com/${FREE_TEMPLATE}/generate`, 'Create my copy')}`)}
    ${sec(3, 'Create an access token for this app', `<p class="small">${btn('https://github.com/settings/personal-access-tokens/new', 'Create token')} then set:</p>
      <ul class="small" style="margin:6px 0"><li>Token name: <i>Research Terminal</i> · Expiration: <b>1 year</b></li><li>Repository access: <b>Only select repositories</b> → your <code>${GATE_REPO_DEFAULT}</code> copy</li>
      <li>Repository permissions → set to <b>Read and write</b>: <b>Actions</b>, <b>Contents</b>, <b>Secrets</b>, <b>Workflows</b></li><li><b>Generate token</b> and copy it (starts with <code>github_pat_</code>)</li></ul>`)}
    ${sec(4, 'Paste your keys here', `<div class="grid g2"><label class="small">GitHub username<input class="in" id="gtOwner" value="${esc(g.owner || '')}" autocapitalize="off" autocorrect="off" spellcheck="false" style="width:100%"></label>
        <label class="small">Repository name<input class="in" id="gtRepo" value="${esc(g.repo || GATE_REPO_DEFAULT)}" autocapitalize="off" autocorrect="off" spellcheck="false" style="width:100%"></label></div>
      <label class="small" style="display:block;margin-top:8px">GitHub token (step 3)<input class="in" id="gtTok" type="password" value="${esc(g.token || '')}" placeholder="github_pat_…" autocapitalize="off" autocorrect="off" spellcheck="false" style="width:100%"></label>
      <div id="gtTiW"><label class="small" style="display:block;margin-top:8px">Tiingo token<input class="in" id="gtTi" type="password" placeholder="from tiingo.com → API → Token" autocapitalize="off" autocorrect="off" spellcheck="false" style="width:100%"></label></div>
      <label class="small" style="display:block;margin-top:8px">Finnhub key<input class="in" id="gtFh" type="password" value="${esc(WS.settings.finnhub || '')}" placeholder="from finnhub.io dashboard" autocapitalize="off" autocorrect="off" spellcheck="false" style="width:100%"></label>
      <label class="small" style="display:block;margin-top:8px">Tradytics key <span class="muted">(optional — options flow and dealer gamma)</span><input class="in" id="gtTy" type="password" value="${esc(WS.settings.tradytics || '')}" placeholder="tdy_… from tradytics.com → Developer → API keys" autocapitalize="off" autocorrect="off" spellcheck="false" style="width:100%"></label>
      <label class="small" style="display:flex;gap:6px;align-items:center;margin-top:10px"><input type="checkbox" id="gtOther"> I already finished setup on another device (no need to re-enter Tiingo)</label>
      <div class="row" style="margin-top:12px"><button class="btn pri" id="gtGo" disabled>Save keys &amp; start</button></div>
      <div id="gtMsg" class="small" style="margin-top:10px"></div>
      <p class="tiny muted">Your GitHub token, Finnhub key and Tradytics key are stored in this browser. Your Tiingo and Finnhub keys are also encrypted here and saved as secrets in <b>your</b> private copy, where only your robot can use them. The Tradytics key is never saved to GitHub, so enter it on each device. Free data plans are for your own personal use — don't share your keys.</p>`)}
  </div>`;
  const val = () => { const other = $('#gtOther').checked; $('#gtTiW').style.display = other ? 'none' : '';
    const okv = ['#gtOwner', '#gtRepo', '#gtTok', '#gtFh', ...(other ? [] : ['#gtTi'])].every(id => $(id).value.trim().length >= (id === '#gtTok' ? 20 : 2));
    $('#gtGo').disabled = !okv; };
  $$('#gate input').forEach(i => i.oninput = i.onchange = val); val();
  $('#gtGo').onclick = async () => {
    const msg = $('#gtMsg'), lines = [], say = (ok, t) => { lines.push(`<div>${ok === null ? '…' : ok ? '<span class="up">✓</span>' : '<span class="down">✕</span>'} ${t}</div>`); msg.innerHTML = lines.join(''); };
    $('#gtGo').disabled = true;
    const other = $('#gtOther').checked;
    WS.settings.gh = Object.assign(WS.settings.gh || {}, { owner: $('#gtOwner').value.trim().replace(/^@/, '').toLowerCase(), repo: $('#gtRepo').value.trim().toLowerCase(), token: $('#gtTok').value.trim(), branch: 'main', auto: true });
    const fh = $('#gtFh').value.trim(), ti = $('#gtTi').value.trim(), ty = $('#gtTy').value.trim();
    try {
      const rp = await ghApi('');
      if (!rp.ok) throw new Error(rp.status === 404 || rp.status === 401 ? `can't find <b>${esc(WS.settings.gh.owner)}/${esc(WS.settings.gh.repo)}</b> with this token — check the username, repo name, and that the token was given access to this repo (step 3)` : `GitHub answered ${rp.status}`);
      if (!rp.j.private) throw new Error('your copy is <b>public</b>. Make it private first: in the repo, Settings → General → Danger zone → Change visibility → Private. (Your data plans are for personal use, so your data must not be public.)');
      say(true, `Found your private copy ${esc(rp.j.full_name)}`);
      const ed = await ghApi('/contents/config/edition.json'); if (!ed.ok) throw new Error('this repo doesn\'t look like a copy of the research terminal — make it with "Create my copy" (step 2)');
      const q = await fetch(`https://finnhub.io/api/v1/quote?symbol=SPY&token=${encodeURIComponent(fh)}`).then(r => r.ok ? r.json() : null).catch(() => null);
      if (!q || !isNum(q.c) || !q.c) throw new Error('Finnhub didn\'t accept that key — copy it again from your Finnhub dashboard');
      say(true, 'Finnhub key works');
      const tyWas = WS.settings.tradytics || ''; WS.settings.tradytics = ty;
      if (ty) {   // optional: a refused key stops here so it can be fixed or cleared; a used-up quota or a network problem doesn't
        try { await TY.get('/options/exposure', { symbol: 'SPY', greek: 'gamma', by: 'strike', limit: 1 }, 0); say(true, 'Tradytics key works — options flow and dealer gamma are on'); }
        catch (e) {
          if (String(e.message).startsWith('AUTH:')) { WS.settings.tradytics = tyWas; throw new Error('Tradytics didn\'t accept that key — copy it again and check it has the <b>options</b> scope, or clear the box to go on without it'); }
          say(null, 'Tradytics key saved, but it couldn\'t be tested right now. You can test it later in Settings.');
        }
      }
      if (!other) {
        await ghSecret('TIINGO_API_KEY', ti); say(true, 'Tiingo key saved (encrypted) in your copy');
        await ghSecret('FINNHUB_API_KEY', fh); say(true, 'Finnhub key saved (encrypted) in your copy');
        let started = 0;
        for (const wf of ['daily.yml', 'mechanics.yml']) { const r = await ghApi(`/actions/workflows/${wf}/dispatches`, { method: 'POST', body: JSON.stringify({ ref: 'main' }) }); if (r.ok) started++; }
        if (!started) throw new Error(`couldn't start your robot. Open your repo's <a href="https://github.com/${esc(WS.settings.gh.owner)}/${esc(WS.settings.gh.repo)}/actions" target="_blank" rel="noopener">Actions tab</a>, enable workflows if GitHub asks, then tap Save again. (The token also needs "Actions: Read and write".)`);
        say(true, 'Robot started — collecting your data');
      }
      WS.settings.finnhub = fh; saveWS(false);
      setTimeout(() => freeGate('wait'), 900);
    } catch (e) { say(false, e.message); $('#gtGo').disabled = false; }
  };
}
async function gateWait(o) {
  const g = WS.settings.gh;
  o.innerHTML = `<div style="max-width:640px;margin:0 auto;padding:24px 14px 60px"><h1 style="margin:0 0 6px">Collecting your data</h1>
    <p class="small">Your robot is downloading prices, economic data and market statistics with your own keys. The first run takes about <b>10–20 minutes</b>; after that it updates by itself every weekday. You can leave this page open — it opens the app automatically when your data is in.</p>
    <div class="card"><div id="gwRuns" class="small">Checking…</div><p class="tiny muted" style="margin-top:8px"><a href="https://github.com/${esc(g.owner)}/${esc(g.repo)}/actions" target="_blank" rel="noopener">Watch it on GitHub ↗</a></p></div>
    <div class="row" style="gap:8px"><button class="btn pri" id="gwOpen" disabled>Open the app</button><button class="btn" id="gwBack">Change keys</button></div></div>`;
  $('#gwBack').onclick = () => freeGate();
  $('#gwOpen').onclick = () => location.reload();
  const tick = async () => {
    if (!$('#gwRuns')) return;
    const runs = await ghApi('/actions/runs?per_page=6').catch(() => null);
    const R = (runs && runs.ok && runs.j.workflow_runs) || [];
    const st = r => r.status !== 'completed' ? `<span class="muted">${r.status === 'queued' ? 'queued' : 'running…'}</span>` : r.conclusion === 'success' ? '<span class="up">✓ done</span>' : `<span class="down">✕ ${esc(r.conclusion || '')}</span> — <a href="${esc(r.html_url)}" target="_blank" rel="noopener">see why</a>`;
    const pr = await getJSON('data/status/prices.json').catch(() => null), u = await getJSON('data/universe.json').catch(() => null);
    const ready = !!(pr && u);
    $('#gwRuns').innerHTML = (R.length ? R.map(r => `<div class="row between" style="padding:4px 0;border-bottom:1px solid var(--line)"><span>${esc(r.name)}</span><span>${st(r)}</span></div>`).join('') : '<div class="muted">Waiting for GitHub to start your robot…</div>') +
      `<div style="margin-top:8px">${ready ? `<b class="up">✓ Your data is in (${pr.ok ?? '?'} tickers).</b>` : 'Waiting for your first prices…'}</div>`;
    if (R.some(r => r.status === 'completed' && r.conclusion === 'failure' && /Daily/i.test(r.name)) && !ready) $('#gwRuns').insertAdjacentHTML('beforeend', '<div class="notice warn" style="margin-top:8px">The daily run failed — most often a mistyped Tiingo key. Tap <b>Change keys</b>, re-enter it, and save again.</div>');
    if (ready) { $('#gwOpen').disabled = false; setTimeout(() => location.reload(), 2500); return; }
    setTimeout(tick, 20000);
  };
  tick();
}
