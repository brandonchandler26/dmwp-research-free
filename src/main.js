/* ===== Research Terminal — boot + router ===== */
const VIEWS = { open: vOpen, dod: vDOD, overnight: vOvernight, report: vReport, bonds: vBonds, markets: vMarkets, watch: vWatch, chart: vChart, models: vModels, funds: vFunds, changes: vChanges, settings: vSettings, alerts: vAlerts, history: vHistory, assets: vAssets, company: vCompany, pulse: vPulse, economy: vEconomy, calendar: vCalendar, screener: vScreener, smart: vSmart, mechanics: vMechanics, committee: vCommittee, events: vEvents, jeeves: vJeeves, methodology: vMethodology, setup: vSetup, more: vMore };
/* free edition: pages that have no free data source yet stay out of the menus (they return if this browser has an FMP key) */
const FREE_HIDE = ['screener', 'smart', 'company', 'calendar', 'events'];
function editionNav() {
  if (EDITION !== 'free') return;
  const hide = FMPX.on() ? [] : FREE_HIDE;
  $$('nav a[data-v]').forEach(a => { a.style.display = hide.includes(a.dataset.v) ? 'none' : ''; });
  if (!$('nav.side a[data-v="setup"]')) { const s = $('nav.side a[data-v="settings"]'); if (s) s.insertAdjacentHTML('beforebegin', '<a href="#/setup" data-v="setup"><span class="ic">✚</span>Setup &amp; keys</a>'); }
}
async function route() {
  editionNav();
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  const blocked = EDITION === 'free' && !FMPX.on() && FREE_HIDE.includes(parts[0]);
  if (blocked && parts[0] === 'company' && parts[1]) return NAVBACK.replace(location.pathname + location.search + '#/chart/' + parts[1]);   // old links and Research buttons: open the chart, not Markets
  const view = VIEWS[parts[0]] && !blocked ? parts[0] : 'markets';
  $$('nav a[data-v]').forEach(a => a.classList.toggle('on', a.dataset.v === (view === 'report' ? 'models' : view === 'pulse' ? 'markets' : view)));
  QW.clear();
  window.scrollTo(0, 0);
  if (D.mode === 'locked' && view !== 'settings') {
    main().innerHTML = `<div class="card"><h2>Data key needed</h2><p>${esc(D.lockMsg || 'This data is sealed.')}.</p><p class="small muted">The market data and your models are encrypted in the public repo. Paste your data key once on this device and everything opens. The key is in your password manager, or under Settings › Data protection › Show this device's key on a device that already has it.</p><p><a class="btn pri" href="#/settings">Open Settings</a></p></div>`;
    return;
  }
  const at = location.hash;
  try { await VIEWS[view](decodeURIComponent(parts.slice(1).join('/') || '')); }
  catch (e) { if (location.hash !== at) return;   // the page was left while it was still loading: don't draw its error over the new one
    console.error(e); main().innerHTML = `<div class="notice warn">Something went wrong drawing this page: ${esc(e.message)}</div>`; }
  try { PX.sync(); } catch (e) { console.error(e); }
}
/* "Get fresh data" (header ↻): drop every quote, bar and robot file cached in this browser and redraw from live FMP;
   then ask the robot (GitHub Actions, repository_dispatch "refresh") to pull a fresh round right away instead of waiting
   on GitHub's unreliable schedule. After the close, if today's closing prices aren't in yet, also start the daily run.
   When the robot's quotes file changes, the page redraws again. Outside market hours this brings the latest quote. */
const FRESH = { busy: false };
function flushData() {
  D.qboard = null; D.quotes = {}; D.intra = {}; for (const k of Object.keys(D.cache)) delete D.cache[k];
  for (const k of Object.keys(STATS)) delete STATS[k];
  FMPX._c.clear();
  if (typeof AIC_CACHE !== 'undefined') for (const k of Object.keys(AIC_CACHE)) delete AIC_CACHE[k];
}
async function robotAt() {
  try { const q = dataRepo() ? await GH.raw('data/quotes.json') : await VAULT.openJSON(await (await fetch('data/quotes.json?r=' + Date.now(), { cache: 'no-store' })).text()); return q && q.at; } catch (e) { return null; }
}
function needDaily() {
  const e = etParts(Date.now() / 1000), wd = new Date(e.date + 'T12:00:00Z').getUTCDay();
  if (wd < 1 || wd > 5 || e.min < 990) return false;
  const s = D.cache.SPY; return !s || !s.d || s.d[s.d.length - 1] < e.date;
}
async function freshData() {
  const btn = $('#freshBtn');
  if (FRESH.busy) return toast('Already getting fresh data — the robot is still running.');
  FRESH.busy = true; btn && btn.classList.add('spin');
  const daily = needDaily();   // read before the flush clears SPY
  try {
    flushData(); await route();
    if (D.mode !== 'live' || !GH.ok()) { toast((FMPX.on() ? 'Live quotes refreshed.' : 'Refreshed.') + (D.mode === 'live' ? ' Add a GitHub token in Settings to also restart the data robot.' : ''), 4500); return; }
    const before = await robotAt();
    await GH.event('refresh'); if (daily) await GH.event('refresh-daily');
    toast(`${FMPX.on() ? 'Live quotes refreshed. ' : ''}Data robot started${daily ? ' (quotes + today\'s closing prices)' : ''} — this page updates when it finishes, usually 2–5 minutes.`, 6000);
    for (let i = 0; i < 30; i++) {   // up to ~10 minutes
      await new Promise(r => setTimeout(r, 20000));
      const at = await robotAt();
      if (at && at !== before) { flushData(); await route(); toast('Robot data updated ✓', 3500); return; }
    }
    toast('The robot hasn\'t finished yet — check back in a few minutes.', 5000);
  } catch (e) { console.error(e); toast('Couldn\'t start the data robot: ' + e.message, 6000); }
  finally { FRESH.busy = false; btn && btn.classList.remove('spin'); }
}

function setupSearch() {
  const inp = $('#gsearch'), dd = $('#gdd');
  let rows = [], sel = 0;   // rows: {k:'t', t} ticker · {k:'d', e} data/page · {k:'a', q} ask Jeeves
  // a ticker opens its research page (fund page or company research); see openRoute in views.js
  const pick = t => { inp.value = ''; dd.classList.add('hide'); if (looksCusip(t)) return nav('#/bonds/' + t); openT(t); };
  const open = r => { if (!r) return; inp.value = ''; dd.classList.add('hide'); inp.blur(); if (r.k === 't') pick(r.t); else if (r.k === 'd') findGo(r.e); else findAsk(r.q); };
  const tkRow = (t, nm) => `<div data-i="${rows.push({ k: 't', t }) - 1}"><b>${esc(t)}</b><span class="muted small">${esc(nm || '')}</span></div>`;
  const wire = () => { $$('div[data-i]', dd).forEach(d => { d.onmousedown = e => { e.preventDefault(); open(rows[+d.dataset.i]); }; d.classList.toggle('on', +d.dataset.i === sel); }); };
  const draw = () => {
    const raw = inp.value.trim(), q = raw.toUpperCase(); if (!q) { dd.classList.add('hide'); return; }
    const pool = [...new Set([...D.universe, ...Object.keys(D.meta)])];
    const hits = pool.filter(t => t.includes(q) || (nameOf(t) || '').toUpperCase().includes(q)).sort((a, b) => (a.startsWith(q) ? 0 : 1) - (b.startsWith(q) ? 0 : 1) || a.length - b.length);
    const data = findData(raw, pool);
    // a ticker-shaped query (no spaces, ≤6 characters) lists tickers first; words list data first
    const tickerish = /^[A-Z0-9.^=-]{1,6}$/.test(q) && (pool.includes(q) || hits.some(t => t.startsWith(q)) || !data.length || data[0].s < 6);
    rows = []; sel = 0;
    const tk = (hits.includes(q) || !tickerish ? '' : tkRow(q, 'open')) + hits.slice(0, tickerish ? 8 : 4).map(t => tkRow(t, nameOf(t))).join('');
    const dt = data.map(e => `<div data-i="${rows.push({ k: 'd', e }) - 1}" class="ddd"><span><b>${esc(e.t)}</b><span class="tiny muted" style="display:block">${esc(e.p)}</span></span></div>`).join('');
    const ask = !data.length && /\s/.test(raw) && raw.length > 5 ? `<div data-i="${rows.push({ k: 'a', q: raw }) - 1}" class="ddd"><span><b>Ask Jeeves:</b> ${esc(raw)}<span class="tiny muted" style="display:block">nothing in the app matches those words — ask for the data point</span></span></div>` : '';
    const head = l => `<p class="ddh">${l}</p>`;
    const tkH = tk ? head('Tickers & funds') + tk : '', dtH = dt ? head('Data & pages') + dt : '';
    dd.innerHTML = tickerish ? tkH + dtH + ask : dtH + tkH + ask;
    // keep row numbers in display order so ↑/↓ and Enter follow what's on screen
    const order = $$('div[data-i]', dd).map(d => +d.dataset.i); rows = order.map(i => rows[i]); $$('div[data-i]', dd).forEach((d, j) => d.dataset.i = j);
    dd.classList.toggle('hide', !rows.length); wire();
    if (tickerish && hits.length < 3 && (WS.settings.finnhub || WS.settings.fmp)) remote(q);
  };
  inp.oninput = draw;
  inp.onfocus = () => { findLoadEcon(); if (inp.value.trim()) draw(); };
  const remote = debounce(async q => {
    const res = await OD.search(q); if (inp.value.trim().toUpperCase() !== q || !res.length) return;
    const have = new Set(rows.filter(r => r.k === 't').map(r => r.t));
    const add = res.filter(r => !have.has(r.t)); if (!add.length) return;
    const html = add.map(r => tkRow(r.t, r.nm)).join('');
    const lastTk = $$('div[data-i]', dd).filter(d => rows[+d.dataset.i].k === 't').pop();
    if (lastTk) lastTk.insertAdjacentHTML('afterend', html); else dd.insertAdjacentHTML('beforeend', html);
    const order = $$('div[data-i]', dd).map(d => +d.dataset.i); rows = order.map(i => rows[i]); $$('div[data-i]', dd).forEach((d, j) => d.dataset.i = j); wire();
  }, 350);
  inp.onkeydown = e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (!rows.length) return; e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length; wire(); const on = $('div.on', dd); on && on.scrollIntoView({ block: 'nearest' }); return; }
    if (e.key === 'Enter' && inp.value.trim()) { if (rows[sel] && !dd.classList.contains('hide')) open(rows[sel]); else pick(inp.value.trim().toUpperCase()); }
    if (e.key === 'Escape') { dd.classList.add('hide'); inp.blur(); }
  };
  inp.onblur = () => setTimeout(() => dd.classList.add('hide'), 150);
}
/* ---------- "New version — tap to update" ----------
   A home-screen (Add to Home Screen) copy of the site keeps its own cached page and has no pull-to-refresh, so after a
   deploy it can keep showing the old version. build.py stamps BUILD into the page and writes version.json; when they
   differ the bar offers a reload with ?v=<build>, which forces a fresh copy of the page. */
const BUILD = /*BUILD*/'';
const UPD = {
  shown: false, last: 0, latest: null,
  async check(force) {
    if (!BUILD || location.protocol === 'file:' || (!force && Date.now() - UPD.last < 60e3)) return null;
    UPD.last = Date.now();
    try {
      const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) return null;
      const v = await r.json(); UPD.latest = v.build || null;
      if (v.build && v.build !== BUILD) { UPD.show(v.build); return 'new'; }
      return 'same';
    } catch (e) { return null; }
  },
  go(b) { location.replace(location.pathname + '?v=' + encodeURIComponent(b || Date.now()) + location.hash); },
  show(b) {
    if (UPD.shown) return; UPD.shown = true;
    const d = document.createElement('div'); d.className = 'updbar'; d.id = 'updBar';
    d.innerHTML = '<span>A new version of this app is ready.</span><button class="btn sm pri" id="updGo">Tap to update</button><button class="btn sm" id="updX" aria-label="Later">✕</button>';
    document.body.appendChild(d);
    $('#updGo').onclick = () => { $('#updGo').textContent = 'Updating…'; UPD.go(b); };
    $('#updX').onclick = () => d.remove();
  },
};
// after an update, drop the ?v= from the address so bookmarks stay clean
if (/[?&]v=/.test(location.search)) try { history.replaceState(history.state, '', location.pathname + location.hash); } catch (e) { }

(async function boot() {
  applyTheme();
  setupSearch();
  await initData();
  if (EDITION === 'free' && (!freeConfigured() || D.mode !== 'live')) { freeGate(freeConfigured() ? 'wait' : undefined); return; }   // no sample data in the free edition
  if (GH.ok()) await GH.pull(true);
  syncDot();
  // re-sync when the app comes back to the foreground (picks up edits made on the other device)
  document.addEventListener('visibilitychange', () => { if (!document.hidden && GH.ok()) GH.pull(true).then(() => { syncDot(); }); });
  if (D.mode === 'live' && GH.ok()) {
    // tickers loaded on demand after the last Pages deploy
    try { const r = await fetch(`https://api.github.com/repos/${WS.settings.gh.owner}/${WS.settings.gh.repo}/contents/data/ondemand?ref=${WS.settings.gh.branch || 'main'}`, { cache: 'no-store', headers: { Authorization: `Bearer ${WS.settings.gh.token}` } }); if (r.ok) (await r.json()).forEach(f => { const t = f.name.replace(/\.json$/, '').replace(/^_/, '^'); if (!D.universe.has(t)) OD.known[t] = true; }); } catch (e) { }
  }
  const b = $('#modeBadge'); b.textContent = D.mode === 'demo' ? 'Demo data' : (WS.settings.fmp || WS.settings.finnhub ? 'Live' : 'Delayed'); b.classList.toggle('live', D.mode === 'live');
  { const h = (D.status || {}).health;
    // robot files this browser replaces with live data don't need a warning: quotes, futures and pulse come live from FMP
    // with a key here; the Hyperliquid page always loads live
    const live = p => /Hyperliquid/.test(p) || (FMPX.on() && /Intraday quotes|Futures board|Market pulse/.test(p));
    const probs = h && !h.ok ? (h.problems || []).filter(p => !live(p)) : [];
    if (probs.length) { b.textContent = 'Check data'; b.classList.remove('live'); b.classList.add('warn'); b.style.cursor = 'pointer'; b.title = probs.join('\n'); b.onclick = () => nav('#/settings'); } }
  NAVBACK.init();   // draws the page on every address change
  { const fb = $('#freshBtn'); if (fb) fb.onclick = freshData; }
  TK.start();
  route();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) QW.tick(); });
  // look for a newer deploy at launch, whenever the app comes back to the foreground, and every 20 minutes
  UPD.check(true);
  if (EDITION === 'free') ROBOT.bar();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) UPD.check(); });
  window.addEventListener('pageshow', e => { if (e.persisted) UPD.check(); });
  setInterval(() => { if (!document.hidden) UPD.check(); }, 20 * 60e3);
})();

/* 👁 show/hide on every key or token field (any input type=password), wherever it appears */
function addEyes(root) {
  (root.querySelectorAll ? root : document).querySelectorAll('input[type=password]:not([data-eye])').forEach(inp => {
    inp.dataset.eye = '1'; inp.setAttribute('autocapitalize', 'off'); inp.setAttribute('autocorrect', 'off'); inp.spellcheck = false;
    const w = document.createElement('span'); w.className = 'pwwrap'; inp.parentNode.insertBefore(w, inp); w.appendChild(inp);
    const b = document.createElement('button'); b.type = 'button'; b.className = 'pweye'; b.title = 'Show / hide'; b.setAttribute('aria-label', 'Show or hide what you typed');
    const icon = () => { b.textContent = inp.type === 'password' ? '👁' : '🙈'; }; icon();
    b.onclick = e => { e.preventDefault(); inp.type = inp.type === 'password' ? 'text' : 'password'; icon(); inp.focus(); };
    w.appendChild(b);
  });
}
new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1) addEyes(n.matches && n.matches('input[type=password]') ? n.parentNode : n); }))).observe(document.documentElement, { childList: true, subtree: true });

/* header buttons side (this device only) + "," opens Settings */
function hdrSide() {
  const pos = LS.get('dmwp:hdrpos', 'auto');
  const left = pos === 'left' || (pos === 'auto' && window.matchMedia && matchMedia('(pointer:coarse)').matches);
  document.body.classList.toggle('hdrL', !!left);
}
hdrSide();
document.addEventListener('keydown', e => {
  if (e.key !== ',') return;
  const t = e.target, typing = t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
  if (typing && !(e.metaKey || e.ctrlKey)) return;
  e.preventDefault(); location.hash = '#/settings';
});

/* narrow phones: ⌕ opens the search across the header; it closes when you leave the box empty or pick a result */
(() => {
  const btn = document.getElementById('sBtn'), hdr = document.querySelector('header.top'), inp = document.getElementById('gsearch');
  if (!btn || !hdr || !inp) return;
  btn.onclick = () => { hdr.classList.add('srch'); inp.focus(); };
  inp.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== inp) hdr.classList.remove('srch'); }, 150));
  inp.addEventListener('keydown', e => { if (e.key === 'Escape') { inp.value = ''; inp.blur(); } });
})();
