/* ===== Free edition: setup guide (#/setup) =====
   Each person runs their own copy: their own private GitHub repo, their own free API keys (stored as that repo's
   secrets), their own data robot. This page walks through it and checks each step live. */
const FREE_TEMPLATE = 'brandonchandler26/dmwp-research-free';
async function vSetup() {
  const g = WS.settings.gh || {};
  main().innerHTML = `<h1>Setup &amp; keys</h1>
    <div id="suStatus" class="notice" style="margin-bottom:12px">Checking your setup…</div>
    <div class="row" style="gap:8px;margin-bottom:12px"><button class="btn pri" id="suKeys">Change keys / re-run setup</button>${g.owner && g.repo ? `<a class="btn" href="https://github.com/${esc(g.owner)}/${esc(g.repo)}/actions" target="_blank" rel="noopener">Your robot on GitHub ↗</a>` : ''}</div>
    <div class="card wrapt"><h2>What this edition includes</h2>${tbl(['*Feature', '*Free source', '*Status'], [
      ['Prices, charts, total returns, calendar-year returns, risk stats', 'Tiingo (your key), Yahoo backup', 'Full, end of day'], ['Real-time quotes, search', 'Finnhub (your key)', 'Stocks & ETFs'],
      ['Models, composites, back-tests, benchmarks, model watchlists', 'Computed from prices', 'Full'], ['Watchlists, alerts, fund comparison', 'Computed', 'Full'],
      ['Economy (GDP, jobs, inflation, rates, credit spreads)', 'FRED (public)', 'Full'], ['Treasury yield curve, implied yields', 'FRED / Treasury (public)', 'Full'],
      ['Markets: world indexes, futures, FX, crypto, sectors', 'Yahoo Finance', 'Full, end of day'],
      ['Market mechanics: VIX curve, vol-control, CTA levels, breadth & drill-downs, put/call, COT, calendar flows, gaps', 'Yahoo, Cboe, CFTC (public), Finnhub', 'Full'],
      ['ETF holdings & daily changes', 'Issuer files where published', 'Partial'], ['Bonds & CDs by CUSIP', 'TreasuryDirect, OpenFIGI', 'Full'],
      ['Company research, screener, Congress/13F/insiders, transcripts', '—', 'Add an FMP key in Settings to unlock'], ['Dealer gamma (options)', 'Massive (your key)', 'Optional']].map(r => tr(r.map((c, i) => i ? { l: 1, h: esc(c) } : esc(c)))))}</div>`;
  $('#suKeys').onclick = () => freeGate();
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
  st.innerHTML = out.join('');
}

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
      <p class="tiny muted" style="margin-top:8px">All three are free. Economy, yields, futures positioning and put/call data come from public sources and need no key.</p>`)}
    ${sec(2, 'Make your private copy', `<p class="small">Signed in to GitHub, tap the button. Name it <code>${GATE_REPO_DEFAULT}</code>, choose <b>Private</b>, then <b>Create repository</b>.</p>${btn(`https://github.com/${FREE_TEMPLATE}/generate`, 'Create my copy')}`)}
    ${sec(3, 'Create an access token for this app', `<p class="small">${btn('https://github.com/settings/personal-access-tokens/new', 'Create token')} then set:</p>
      <ul class="small" style="margin:6px 0"><li>Token name: <i>Research Terminal</i> · Expiration: <b>1 year</b></li><li>Repository access: <b>Only select repositories</b> → your <code>${GATE_REPO_DEFAULT}</code> copy</li>
      <li>Repository permissions → set to <b>Read and write</b>: <b>Actions</b>, <b>Contents</b>, <b>Secrets</b></li><li><b>Generate token</b> and copy it (starts with <code>github_pat_</code>)</li></ul>`)}
    ${sec(4, 'Paste your keys here', `<div class="grid g2"><label class="small">GitHub username<input class="in" id="gtOwner" value="${esc(g.owner || '')}" autocapitalize="off" autocorrect="off" spellcheck="false" style="width:100%"></label>
        <label class="small">Repository name<input class="in" id="gtRepo" value="${esc(g.repo || GATE_REPO_DEFAULT)}" autocapitalize="off" autocorrect="off" spellcheck="false" style="width:100%"></label></div>
      <label class="small" style="display:block;margin-top:8px">GitHub token (step 3)<input class="in" id="gtTok" type="password" value="${esc(g.token || '')}" placeholder="github_pat_…" autocapitalize="off" autocorrect="off" spellcheck="false" style="width:100%"></label>
      <div id="gtTiW"><label class="small" style="display:block;margin-top:8px">Tiingo token<input class="in" id="gtTi" type="password" placeholder="from tiingo.com → API → Token" autocapitalize="off" autocorrect="off" spellcheck="false" style="width:100%"></label></div>
      <label class="small" style="display:block;margin-top:8px">Finnhub key<input class="in" id="gtFh" type="password" value="${esc(WS.settings.finnhub || '')}" placeholder="from finnhub.io dashboard" autocapitalize="off" autocorrect="off" spellcheck="false" style="width:100%"></label>
      <label class="small" style="display:flex;gap:6px;align-items:center;margin-top:10px"><input type="checkbox" id="gtOther"> I already finished setup on another device (no need to re-enter Tiingo)</label>
      <div class="row" style="margin-top:12px"><button class="btn pri" id="gtGo" disabled>Save keys &amp; start</button></div>
      <div id="gtMsg" class="small" style="margin-top:10px"></div>
      <p class="tiny muted">Your GitHub token and Finnhub key are stored only in this browser. Your Tiingo and Finnhub keys are encrypted in this browser and saved as secrets in <b>your</b> private copy, where only your robot can use them. Free data plans are for your own personal use — don't share your keys.</p>`)}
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
    const fh = $('#gtFh').value.trim(), ti = $('#gtTi').value.trim();
    try {
      const rp = await ghApi('');
      if (!rp.ok) throw new Error(rp.status === 404 || rp.status === 401 ? `can't find <b>${esc(WS.settings.gh.owner)}/${esc(WS.settings.gh.repo)}</b> with this token — check the username, repo name, and that the token was given access to this repo (step 3)` : `GitHub answered ${rp.status}`);
      if (!rp.j.private) throw new Error('your copy is <b>public</b>. Make it private first: in the repo, Settings → General → Danger zone → Change visibility → Private. (Your data plans are for personal use, so your data must not be public.)');
      say(true, `Found your private copy ${esc(rp.j.full_name)}`);
      const ed = await ghApi('/contents/config/edition.json'); if (!ed.ok) throw new Error('this repo doesn\'t look like a copy of the research terminal — make it with "Create my copy" (step 2)');
      const q = await fetch(`https://finnhub.io/api/v1/quote?symbol=SPY&token=${encodeURIComponent(fh)}`).then(r => r.ok ? r.json() : null).catch(() => null);
      if (!q || !isNum(q.c) || !q.c) throw new Error('Finnhub didn\'t accept that key — copy it again from your Finnhub dashboard');
      say(true, 'Finnhub key works');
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
