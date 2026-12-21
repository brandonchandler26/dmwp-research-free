/* ===== Tradytics (tradytics.com) — options flow and modeled dealer exposure, called from this browser =====
   Key: Settings → "Tradytics" (WS.settings.tradytics). Like the FMP and Massive keys it stays in this browser's
   local storage and is never synced. Nothing from Tradytics is written to the public repo.
   API: https://tradytics.com/api/public/v1, key sent as the apiKey query parameter.
   Free plan: 50 answered calls a day, 5 a minute, previous session's data. So every answer is cached in local
   storage (15 min for dealer exposure, 5 min for flow) and calls are counted per UTC day. */
const TY = {
  base: 'https://tradytics.com/api/public/v1',
  FREE_DAY: 50,
  key() { return String(WS.settings.tradytics || '').trim(); },
  on() { return !!this.key() && D.mode === 'live'; },
  /* calls answered today (UTC day, the way Tradytics counts) */
  use() { const d = new Date().toISOString().slice(0, 10), u = LS.get('dmwp:tyuse', {}); return u.d === d ? u : { d, n: 0 }; },
  bump(hdr) {
    const u = this.use(); u.n++;
    if (hdr) { const lim = +hdr.get('X-RateLimit-Limit-Day'), left = +hdr.get('X-RateLimit-Remaining-Day'); if (lim > 0) u.lim = lim; if (isNum(left) && hdr.get('X-RateLimit-Remaining-Day') !== null) u.left = left; }
    try { LS.set('dmwp:tyuse', u); } catch (e) { }
  },
  useText() {
    const u = this.use(), lim = u.lim || this.FREE_DAY;
    return isNum(u.left) ? `${u.left.toLocaleString()} of ${lim.toLocaleString()} calls left today` : `${u.n.toLocaleString()} call${u.n === 1 ? '' : 's'} today from this browser (free plan: ${this.FREE_DAY}/day)`;
  },
  cacheKey(path, params) { return 'dmwp:tyc:' + path + '?' + Object.keys(params).sort().map(k => k + '=' + params[k]).join('&'); },
  /* GET with a local cache; ttl in minutes (0 = always ask) */
  async get(path, params = {}, ttl = 15) {
    const P = {}; Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') P[k] = v; });
    const ck = this.cacheKey(path, P), hit = ttl ? LS.get(ck, null) : null;
    if (hit && Date.now() - hit.at < ttl * 60e3) return { ...hit.j, _cached: hit.at };
    const qs = new URLSearchParams({ ...P, apiKey: this.key() }).toString();
    let r;
    try { r = await fetch(`${this.base}${path}?${qs}`, { headers: { Accept: 'application/json' } }); }
    catch (e) { throw new Error('NET:Couldn\'t reach Tradytics from this browser (offline, or the browser blocked the call).'); }
    if (r.ok) {
      const j = await r.json(); this.bump(r.headers);
      try { this.prune(); LS.set(ck, { at: Date.now(), j }); } catch (e) { }
      return j;
    }
    const b = await r.json().catch(() => ({})), er = b.error || {};
    const code = er.code || 'http_' + r.status, msg = er.message || r.statusText || 'error';
    if (r.status === 401 || r.status === 403) throw new Error(`AUTH:${msg} (${code})`);
    if (r.status === 429) { if (code === 'quota_exceeded') { const u = this.use(); u.left = 0; LS.set('dmwp:tyuse', u); } throw new Error(`LIMIT:${code === 'quota_exceeded' ? 'Daily Tradytics quota used up (resets 7 pm Eastern / 00:00 UTC).' : 'Over Tradytics\' per-minute limit — wait a minute and reload.'}`); }
    throw new Error(`${r.status} ${code}: ${msg}`);
  },
  /* keep the cache small: drop answers older than a day */
  prune() {
    const now = Date.now();
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i); if (!k || !k.includes('dmwp:tyc:')) continue;
      try { const v = JSON.parse(localStorage.getItem(k)); if (!v || now - v.at > 864e5) localStorage.removeItem(k); } catch (e) { localStorage.removeItem(k); }
    }
  },
  errHTML(e) {
    const m = String(e && e.message || e);
    if (m.startsWith('AUTH:')) return `Tradytics refused the key: ${esc(m.slice(5))}. Check it in <a href="#/settings">Settings</a> (the key needs the <b>options</b> scope).`;
    if (m.startsWith('LIMIT:') || m.startsWith('NET:')) return esc(m.slice(m.indexOf(':') + 1));
    return 'Tradytics: ' + esc(m);
  },
};

/* Pure: Tradytics /options/exposure (by strike), optional by-expiry answer and /options/exposure/profile -> the same
   shape gexCompute() returns, so the Dealer gamma tab draws either source. Tradytics models dealer side from flow
   tagged bought/sold (not the "customers long puts, short calls" assumption the Massive path uses). */
function tyGexMap(ex, byExp, prof, today) {
  const E = (ex && ex.data) || ex || {}, L = E.levels || {};
  const num = v => isNum(+v) && v !== null && v !== '' ? +v : null;
  // puts may come signed (dealer view, negative) or as magnitudes; show magnitudes either way
  const rows = (E.rows || []).filter(r => isNum(num(r.strike)));
  const signedPuts = rows.some(r => num(r.put) < 0);
  const byK = new Map();
  rows.forEach(r => {
    const k = num(r.strike), c = num(r.call) || 0, p = num(r.put) || 0, pm = signedPuts ? -p : p;
    const n = isNum(num(r.net)) ? num(r.net) : signedPuts ? c + p : c - p;
    const s = byK.get(k) || { k, call: 0, put: 0, net: 0, coi: null, poi: null };
    s.call += c; s.put += pm; s.net += n; byK.set(k, s);
  });
  const strikes = [...byK.values()].sort((a, b) => a.k - b.k);
  const net = isNum(num(E.total)) ? num(E.total) : strikes.reduce((a, s) => a + s.net, 0);
  const P = (prof && prof.data) || prof || {};
  const pts = (P.points || []).filter(p => isNum(num(p.price)) && isNum(num(p.all_expiries_usd)));
  const S = num(E.spot) || num(P.spot) || null;
  const lv = k => isNum(num(L[k])) ? { k: num(L[k]) } : null;
  const X = (byExp && byExp.data) || byExp || {};
  const ex2 = new Map();
  (X.rows || []).forEach(r => { if (!r.expiry) return; const v = Math.abs(num(r.call) || 0) + Math.abs(num(r.put) || 0) || Math.abs(num(r.net) || 0); ex2.set(r.expiry, (ex2.get(r.expiry) || 0) + v); });
  const exps = [...ex2.entries()].sort((a, b) => a[0] < b[0] ? -1 : 1), tot = exps.reduce((a, e) => a + e[1], 0) || 1;
  return {
    src: 'tradytics', S, net, callG: strikes.reduce((a, s) => a + Math.max(0, s.call), 0), putG: strikes.reduce((a, s) => a + Math.max(0, s.put), 0),
    callOI: null, putOI: null, pcOI: null, strikes,
    callWall: lv('call_wall'), putWall: lv('put_wall'), majorPos: lv('major_positive'), majorNeg: lv('major_negative'),
    flip: isNum(num(L.flip)) ? num(L.flip) : isNum(num(P.flip)) ? num(P.flip) : null, nearFlip: isNum(num(P.near_term_flip)) ? num(P.near_term_flip) : null,
    grid: pts.map(p => num(p.price)), prof: pts.map(p => num(p.all_expiries_usd)), profNear: pts.map(p => num(p.near_term_usd)),
    exps: exps.map(([d, v]) => ({ d, v, share: v / tot })), zeroDte: exps.length && exps[0][0] === today ? exps[0][1] / tot : 0,
    maxPain: lv('max_pain'), n: strikes.length, date: E.date || P.date || null, time: E.time || null, model: E.model || null,
  };
}

/* Dealer gamma from Tradytics: 3 calls (by strike, by expiry, profile), each cached 15 minutes */
async function tyGexLoad(sym, days) {
  const dte = days === '' || days === undefined ? undefined : +days;
  const base = { symbol: sym, greek: 'gamma' };
  const [ex, byE, prof] = await Promise.all([
    TY.get('/options/exposure', { ...base, by: 'strike', dte }),
    TY.get('/options/exposure', { ...base, by: 'expiry', dte }).catch(() => null),
    TY.get('/options/exposure/profile', { symbol: sym }).catch(() => null),
  ]);
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const G = tyGexMap(ex, byE, prof, today);
  if (!isNum(G.S)) { const U = (typeof GEX_UL !== 'undefined' && GEX_UL[sym]) || { q: sym }; const q = await Q.get(U.q).catch(() => null); if (q && isNum(q.p)) G.S = q.p; }
  return { G, at: ex && ex._cached || Date.now(), cached: !!(ex && ex._cached) };
}

/* ---------- Options flow (Tradytics /options/flow) ---------- */
const tySide = r => r.side === 'bought' ? '<b class="up">bought</b>' : r.side === 'sold' ? '<b class="down">sold</b>' : `<span class="muted">${esc(r.side || 'mid')}</span>`;
/* Pure: summary of flow rows (premium by call/put × bought/sold, opening share, top symbols) */
function tyFlowSum(R) {
  const s = { cb: 0, cs: 0, pb: 0, ps: 0, cm: 0, pm: 0, n: R.length, open: 0, sweeps: 0, bySym: {} };
  R.forEach(r => {
    const p = +r.premium_usd || 0, c = r.type === 'call';
    if (r.side === 'bought') c ? s.cb += p : s.pb += p; else if (r.side === 'sold') c ? s.cs += p : s.ps += p; else c ? s.cm += p : s.pm += p;
    if (r.opening) s.open++; if (r.kind === 'sweep') s.sweeps++;
    const b = s.bySym[r.symbol] || (s.bySym[r.symbol] = { sym: r.symbol, call: 0, put: 0, net: 0, n: 0 });
    b[c ? 'call' : 'put'] += p; b.n++; b.net += (r.side === 'bought' ? 1 : r.side === 'sold' ? -1 : 0) * (c ? p : -p);
  });
  s.net = (s.cb - s.cs) - (s.pb - s.ps);     // bullish premium: calls bought − sold, minus puts bought − sold
  s.top = Object.values(s.bySym).sort((a, b) => (b.call + b.put) - (a.call + a.put));
  return s;
}
function tyFlowTable(R, showSym) {
  return tbl(['Time', ...(showSym ? ['*Symbol'] : []), '*Type', 'Strike', 'Expiration', '*Side', '*Kind', 'Contracts', 'Premium', 'OTM %', '*Opening'],
    R.map(r => tr([new Date(r.time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), ...(showSym ? [{ l: 1, h: `<a href="#/company/${encodeURIComponent(r.symbol)}"><b>${esc(r.symbol)}</b></a>` }] : []),
      { l: 1, h: `<b class="${r.type === 'call' ? 'up' : 'down'}">${esc(r.type || '')}</b>` }, fmt.p(+r.strike, +r.strike % 1 ? 1 : 0), `${r.expiry ? dshort(r.expiry) : '—'}${isNum(r.dte) ? ` <span class="tiny muted">${r.dte}d</span>` : ''}`,
      { l: 1, h: tySide(r) }, { l: 1, h: `<span class="tiny">${esc(r.kind || '')}</span>` }, (+r.size || 0).toLocaleString(), `<b>${mxUsd(+r.premium_usd)}</b>`,
      isNum(r.otm_pct) ? mxPP(r.otm_pct, 1) : '—', { l: 1, h: r.opening ? '<span class="tiny up">✓ opening</span>' : '' }])));
}

/* The flow box used on the Dealer gamma tab (one symbol, $250k+ prints) */
async function tyFlowBox(sym, box) {
  box.innerHTML = '<p class="muted small">Loading options flow from Tradytics…</p>';
  try {
    const j = await TY.get('/options/flow', { symbol: sym, min_premium: 250000, limit: 100 }, 5);
    const R = j.data || [];
    if (!R.length) { box.innerHTML = `<p class="small muted">No $250k+ orders in ${esc(sym)} for the latest session Tradytics returned.</p>`; return; }
    const s = tyFlowSum(R), day = R[0].time ? new Date(R[0].time).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) : null;
    box.innerHTML = `<div class="kv">${day ? `<div>Session<b>${dshort(day)}</b></div>` : ''}<div>Calls bought / sold<b><span class="up">${mxUsd(s.cb)}</span> / <span class="down">${mxUsd(s.cs)}</span></b></div><div>Puts bought / sold<b><span class="down">${mxUsd(s.pb)}</span> / <span class="up">${mxUsd(s.ps)}</span></b></div><div>Net bullish premium<b class="${cls(s.net)}">${mxUsd(s.net)}</b></div><div>Orders / opening<b>${s.n} / ${s.open}</b></div></div>
      ${tyFlowTable(R.slice().sort((a, b) => b.premium_usd - a.premium_usd).slice(0, 30), false)}
      <p class="tiny muted">Tradytics options flow: sweeps and splits aggregated into orders, side inferred from where they filled against the quote. "Opening" = larger than the open interest, so new positions. <a href="#/mechanics/flow">Full options flow →</a></p>`;
  } catch (e) { box.innerHTML = `<p class="small muted">${TY.errHTML(e)}</p>`; }
}

/* Market mechanics → Options flow tab */
async function mxFlow(B) {
  const st = Object.assign({ sym: '', type: '', min: '100000', opening: '', side: '' }, LS.get('dmwp:tyflow', {}));
  if (!TY.on()) {
    B.innerHTML = `<div class="card"><h2>Options flow</h2><p class="small">Add your <b>Tradytics</b> API key in <a href="#/settings">Settings</a> (tradytics.com → Developer → API keys; the free plan works). You'll see large options orders — sweeps and splits — with whether they were bought or sold, opening vs closing, and the net bullish/bearish premium, for the whole market or any ticker.</p><p class="tiny muted">The key stays in this browser only and everything is fetched live here: nothing from Tradytics goes into the public repo.</p></div>`;
    return;
  }
  B.innerHTML = `<div class="card"><div class="row" style="gap:8px;flex-wrap:wrap;align-items:center">
      <input class="in" id="tfSym" placeholder="All tickers (or NVDA, SPY…)" value="${esc(st.sym)}" style="width:190px" autocapitalize="characters" autocorrect="off" spellcheck="false">
      ${segHTML('tfType', [['', 'Calls & puts'], ['call', 'Calls'], ['put', 'Puts']], st.type)}
      ${segHTML('tfSide', [['', 'Any side'], ['bought', 'Bought'], ['sold', 'Sold']], st.side)}
      <select class="in sm" id="tfMin">${[['25000', '$25k+'], ['100000', '$100k+'], ['250000', '$250k+'], ['1000000', '$1M+'], ['5000000', '$5M+']].map(([v, l]) => `<option value="${v}" ${st.min === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <label class="small"><input type="checkbox" id="tfOpen" ${st.opening ? 'checked' : ''}> Opening only</label>
      <button class="btn pri sm" id="tfGo">Load</button></div>
      <p class="tiny muted" id="tfUse" style="margin-top:6px">${esc(TY.useText())} · answers are kept 5 minutes so reloading doesn't use calls.</p></div>
    <div id="tfOut"><p class="muted small">Loading options flow…</p></div>`;
  let rows = [], cursor = null;
  const draw = (j, more) => {
    const out = $('#tfOut'); if (!out) return;
    rows = more ? rows.concat(j.data || []) : (j.data || []); cursor = j.next_cursor || null;
    const u = $('#tfUse'); if (u) u.textContent = TY.useText() + (j._cached ? ` · showing an answer from ${new Date(j._cached).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : '');
    if (!rows.length) { out.innerHTML = '<div class="notice">No orders matched. Try a lower premium floor or clear the filters. (The free plan serves the previous session.)</div>'; return; }
    const s = tyFlowSum(rows), one = !!st.sym && !st.sym.includes(',');
    const days = [...new Set(rows.map(r => r.time && new Date(r.time).toLocaleDateString('en-CA', { timeZone: 'America/New_York' })).filter(Boolean))].sort();
    const asOf = j.meta && j.meta.as_of ? new Date(j.meta.as_of).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : null;
    out.innerHTML = `<div class="grid g2"><div class="card"><h2>${one ? esc(st.sym) + ' ' : ''}options flow <span class="tiny muted">${days.length ? (days.length > 1 ? dshort(days[0]) + '–' + dshort(days[days.length - 1]) : dshort(days[0])) : ''}${asOf ? ' · as of ' + esc(asOf) : ''} · ${rows.length} orders</span></h2>
        <div class="p ${s.net >= 0 ? 'up' : 'down'}" style="font-size:22px;font-weight:700">${s.net >= 0 ? 'Bullish' : 'Bearish'} premium tilt ${mxUsd(s.net)}</div>
        <div class="kv" style="margin-top:8px"><div>Calls bought<b class="up">${mxUsd(s.cb)}</b></div><div>Calls sold<b class="down">${mxUsd(s.cs)}</b></div><div>Puts bought<b class="down">${mxUsd(s.pb)}</b></div><div>Puts sold<b class="up">${mxUsd(s.ps)}</b></div>
          <div>At the mid (side unclear)<b>${mxUsd(s.cm + s.pm)}</b></div><div>Opening orders<b>${s.open} of ${s.n}</b></div><div>Sweeps<b>${s.sweeps}</b></div></div>
        <p class="tiny muted">Net bullish premium = (calls bought − calls sold) − (puts bought − puts sold), on the orders loaded here. Bought put premium is often hedging, not a bearish bet; read it next to Dealer gamma and Put/call.</p></div>
      <div class="card"><h2>${one ? 'Busiest strikes' : 'Most premium by ticker'}</h2>${one
        ? tbl(['Strike', '*Type', 'Premium', 'Orders'], Object.values(rows.reduce((m, r) => { const k = r.strike + r.type; (m[k] = m[k] || { k: +r.strike, t: r.type, p: 0, n: 0 }).p += +r.premium_usd || 0; m[k].n++; return m; }, {})).sort((a, b) => b.p - a.p).slice(0, 12).map(x => tr([fmt.p(x.k, x.k % 1 ? 1 : 0), { l: 1, h: `<b class="${x.t === 'call' ? 'up' : 'down'}">${esc(x.t)}</b>` }, `<b>${mxUsd(x.p)}</b>`, x.n])))
        : tbl(['*Ticker', 'Call premium', 'Put premium', 'Net bullish', 'Orders'], s.top.slice(0, 15).map(x => tr([{ l: 1, h: `<a href="#" data-tfsym="${esc(x.sym)}"><b>${esc(x.sym)}</b></a>` }, mxUsd(x.call), mxUsd(x.put), `<b class="${cls(x.net)}">${mxUsd(x.net)}</b>`, x.n])))}</div></div>
      <div class="card"><h2>Orders <span class="tiny muted">newest first</span></h2>${tyFlowTable(rows, !one)}
        ${cursor ? '<div class="row" style="margin-top:8px"><button class="btn sm" id="tfMore">Load more (1 call)</button></div>' : ''}
        <p class="tiny muted">Source: Tradytics. Orders are sweeps and splits of $25k+ premium aggregated from fills; side (bought/sold) is inferred from the fill price against the bid/ask; premium is at the midpoint. Delayed / previous session on the free plan.</p></div>`;
    $$('#tfOut [data-tfsym]').forEach(a => a.onclick = ev => { ev.preventDefault(); st.sym = a.dataset.tfsym; $('#tfSym').value = st.sym; save(); go(); });
    const mb = $('#tfMore'); if (mb) mb.onclick = async () => { mb.disabled = true; mb.textContent = 'Loading…'; try { draw(await TY.get('/options/flow', { ...params(), cursor }, 5), true); } catch (e) { mb.outerHTML = `<p class="small muted">${TY.errHTML(e)}</p>`; } };
  };
  const params = () => ({ symbol: st.sym || undefined, type: st.type || undefined, side: st.side || undefined, min_premium: +st.min, opening: st.opening ? 'true' : undefined, limit: 200 });
  const save = () => LS.set('dmwp:tyflow', st);
  const go = async () => {
    const out = $('#tfOut'); if (!out) return;
    out.innerHTML = '<p class="muted small">Loading options flow…</p>';
    try { draw(await TY.get('/options/flow', params(), 5)); }
    catch (e) { const o = $('#tfOut'); if (o) o.innerHTML = `<div class="notice warn">${TY.errHTML(e)}</div>`; }
  };
  wireSeg('tfType', k => { st.type = k; save(); go(); });
  wireSeg('tfSide', k => { st.side = k; save(); go(); });
  $('#tfMin').onchange = () => { st.min = $('#tfMin').value; save(); go(); };
  $('#tfOpen').onchange = () => { st.opening = $('#tfOpen').checked ? '1' : ''; save(); go(); };
  const symGo = () => { st.sym = $('#tfSym').value.trim().toUpperCase().replace(/\s+/g, ''); $('#tfSym').value = st.sym; save(); go(); };
  $('#tfGo').onclick = symGo;
  $('#tfSym').onkeydown = ev => { if (ev.key === 'Enter') symGo(); };
  go();
}
