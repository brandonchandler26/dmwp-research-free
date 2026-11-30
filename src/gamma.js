/* ===== Dealer gamma from the Massive (formerly Polygon.io) option chain snapshot =====
   Runs entirely in this browser with the Massive key from Settings: nothing from Massive is saved to the public repo
   except nothing at all — summaries and open-interest history stay in this browser's local storage.
   Convention (the standard "naive" GEX used by SqueezeMetrics / SpotGamma's free charts): customers are net long puts
   and short calls against dealers' books, so call gamma counts + and put gamma counts − for dealers.
   GEX $ per 1% move = gamma × open interest × 100 × spot² × 0.01. */
const MV = {
  hosts: ['https://api.massive.com', 'https://api.polygon.io'], host: null,
  key() { return String(WS.settings.massive || '').trim(); },
  on() { return !!this.key() && D.mode === 'live'; },
  async fetchUrl(u) {
    const sep = u.includes('?') ? '&' : '?';
    const r = await fetch(u + sep + 'apiKey=' + encodeURIComponent(this.key()));
    if (r.status === 401 || r.status === 403) { const j = await r.json().catch(() => ({})); throw new Error('AUTH:' + (j.message || j.error || r.status)); }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  },
  async get(path, params = {}) {
    const qs = new URLSearchParams(params).toString();
    const hosts = this.host ? [this.host] : this.hosts;
    let err;
    for (const h of hosts) {
      try { const j = await this.fetchUrl(`${h}${path}${qs ? '?' + qs : ''}`); this.host = h; return j; }
      catch (e) { err = e; if (String(e.message).startsWith('AUTH')) throw e; }
    }
    throw err;
  },
  /* every page of a snapshot query (next_url is a cursor; the key must be re-appended) */
  async all(path, params, onPage) {
    let j = await this.get(path, params), out = [...(j.results || [])]; onPage && onPage(out.length);
    let guard = 0;
    while (j.next_url && guard++ < 200) { j = await this.fetchUrl(j.next_url); out.push(...(j.results || [])); onPage && onPage(out.length); }
    return out;
  },
};

const nPdf = x => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
function bsGamma(S, K, T, iv, r = 0.04) {
  if (!(S > 0 && K > 0 && T > 0 && iv > 0)) return 0;
  const sT = iv * Math.sqrt(T), d1 = (Math.log(S / K) + (r + iv * iv / 2) * T) / sT;
  return nPdf(d1) / (S * sT);
}
const gexYears = (exp, now = Date.now()) => Math.max(1 / (365 * 24), (Date.parse(exp + 'T16:00:00-05:00') - now) / (365 * 864e5));

/* Pure: contracts [{k, type:'call'|'put', exp, oi, g, iv, vol}] + spot -> exposures */
function gexCompute(C, S, now = Date.now()) {
  const sgn = c => c.type === 'call' ? 1 : -1;
  const unit = S * S * 0.01 * 100;          // × gamma × OI
  const byK = new Map(), byExp = new Map();
  let net = 0, callOI = 0, putOI = 0, callG = 0, putG = 0;
  for (const c of C) {
    if (!(c.oi > 0)) continue;
    const T = gexYears(c.exp, now);
    const g = isNum(c.g) && c.g > 0 ? c.g : bsGamma(S, c.k, T, c.iv);
    const v = g * c.oi * unit;
    const s = byK.get(c.k) || { k: c.k, call: 0, put: 0, coi: 0, poi: 0 };
    if (c.type === 'call') { s.call += v; s.coi += c.oi; callOI += c.oi; callG += v; } else { s.put += v; s.poi += c.oi; putOI += c.oi; putG += v; }
    byK.set(c.k, s);
    byExp.set(c.exp, (byExp.get(c.exp) || 0) + v);
    net += sgn(c) * v;
  }
  const strikes = [...byK.values()].sort((a, b) => a.k - b.k).map(s => ({ ...s, net: s.call - s.put }));
  // walls: the strike with the most call gamma at/above spot (resistance) and the most put gamma at/below spot (support)
  const callWall = strikes.filter(s => s.k >= S && s.call > 0).reduce((a, s) => !a || s.call > a.call ? s : a, null);
  const putWall = strikes.filter(s => s.k <= S && s.put > 0).reduce((a, s) => !a || s.put > a.put ? s : a, null);
  // gamma profile: total dealer gamma if the underlying moved to each price (same OI, IVs and time)
  const grid = [], prof = [];
  for (let i = 0; i <= 80; i++) {
    const x = S * (0.92 + 0.16 * i / 80); let tot = 0;
    for (const c of C) if (c.oi > 0 && c.iv > 0) tot += sgn(c) * bsGamma(x, c.k, gexYears(c.exp, now), c.iv) * c.oi * x * x * 0.01 * 100;
    grid.push(x); prof.push(tot);
  }
  let flip = null;
  for (let i = 1; i < grid.length; i++) {
    if ((prof[i - 1] <= 0) !== (prof[i] <= 0)) {
      const x = grid[i - 1] + (grid[i] - grid[i - 1]) * (0 - prof[i - 1]) / (prof[i] - prof[i - 1]);
      if (flip === null || Math.abs(x - S) < Math.abs(flip - S)) flip = x;
    }
  }
  const exps = [...byExp.entries()].sort((a, b) => a[0] < b[0] ? -1 : 1);
  const totAbs = exps.reduce((a, e) => a + e[1], 0) || 1;
  const today = new Date(now).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  // max pain for the nearest expiration
  let maxPain = null;
  if (exps.length) {
    const e0 = exps[0][0], cs = C.filter(c => c.exp === e0 && c.oi > 0), ks = [...new Set(cs.map(c => c.k))].sort((a, b) => a - b);
    let best = Infinity;
    for (const K of ks) { const pay = cs.reduce((a, c) => a + c.oi * (c.type === 'call' ? Math.max(0, K - c.k) : Math.max(0, c.k - K)), 0); if (pay < best) { best = pay; maxPain = { k: K, exp: e0 }; } }
  }
  return { S, net, callG, putG, callOI, putOI, pcOI: callOI ? putOI / callOI : null, strikes, callWall, putWall, flip, grid, prof,
    exps: exps.map(([d, v]) => ({ d, v, share: v / totAbs })), zeroDte: exps.length && exps[0][0] === today ? exps[0][1] / totAbs : 0, maxPain, n: C.length };
}

const GEX_UL = { SPY: { m: 'SPY', q: 'SPY', band: 0.10 }, QQQ: { m: 'QQQ', q: 'QQQ', band: 0.10 }, IWM: { m: 'IWM', q: 'IWM', band: 0.12 }, SPX: { m: 'I:SPX', q: '^GSPC', band: 0.06 } };
async function gexLoad(sym, days, onProg) {
  const U = GEX_UL[sym] || GEX_UL.SPY;
  const q = await Q.get(U.q).catch(() => null);
  let S = q && isNum(q.p) ? q.p : null;
  if (!S) throw new Error('No price for ' + sym);
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const end = ymd(new Date(Date.now() + days * 864e5));
  // split the expiration range so pages download in parallel (each window is its own cursor)
  const wins = []; let a = new Date(today + 'T12:00:00Z');
  const stop = new Date(end + 'T12:00:00Z'), step = days <= 1 ? 1 : days <= 7 ? 2 : 6;
  while (a <= stop) { const b = new Date(Math.min(stop, a.getTime() + (step - 1) * 864e5)); wins.push([ymd(a), ymd(b)]); a = new Date(b.getTime() + 864e5); }
  let got = 0;
  const pages = await Promise.all(wins.map(([f, t]) => MV.all(`/v3/snapshot/options/${encodeURIComponent(U.m)}`, {
    'expiration_date.gte': f, 'expiration_date.lte': t, 'strike_price.gte': (S * (1 - U.band)).toFixed(2), 'strike_price.lte': (S * (1 + U.band)).toFixed(2), limit: 250,
  }, n => { got = Math.max(got, n); onProg && onProg(n); }).catch(e => { if (String(e.message).startsWith('AUTH')) throw e; return []; })));
  const raw = pages.flat();
  const ua = raw.find(r => r.underlying_asset && isNum(r.underlying_asset.price));
  if (ua && sym !== 'SPX') S = ua.underlying_asset.price;
  const C = raw.filter(r => r.details).map(r => ({ k: r.details.strike_price, type: r.details.contract_type, exp: r.details.expiration_date, oi: r.open_interest || 0,
    g: r.greeks && r.greeks.gamma, iv: r.implied_volatility, vol: r.day && r.day.volume }));
  return { sym, S, C, at: Date.now(), days };
}

/* open interest by strike, kept per day in this browser, to see puts being closed (spread liquidation) or added */
function gexOiStore(sym, C) {
  const d = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const key = 'dmwp:gexoi:' + sym, H = LS.get(key, []);
  const agg = { d, c: {}, p: {} };
  C.forEach(c => { const m = c.type === 'call' ? agg.c : agg.p; m[c.k] = (m[c.k] || 0) + (c.oi || 0); });
  const rest = H.filter(h => h.d !== d);
  const prev = rest[rest.length - 1] || null;
  try { LS.set(key, [...rest.slice(-4), agg]); } catch (e) { }
  return { cur: agg, prev };
}

function gexBarsSVG(G) {
  const S = G.S, lo = S * 0.96, hi = S * 1.04;
  let rows = G.strikes.filter(s => s.k >= lo && s.k <= hi);
  if (rows.length > 60) {      // bucket wide chains (SPX) into ≤60 rows
    const w = Math.ceil((hi - lo) / 60), B = new Map();
    rows.forEach(s => { const b = Math.floor(s.k / w) * w; const x = B.get(b) || { k: b, net: 0, call: 0, put: 0 }; x.net += s.net; x.call += s.call; x.put += s.put; B.set(b, x); });
    rows = [...B.values()].sort((a, b) => a.k - b.k);
  }
  rows = rows.slice().reverse();          // high strikes on top
  const H = 11, W = 360, x0 = 190, half = 130, mx = Math.max(1, ...rows.map(r => Math.abs(r.net)));
  const y = k => { let i = rows.findIndex(r => r.k <= k); if (i < 0) i = rows.length - 1; return 6 + i * H + H / 2; };
  const bars = rows.map((r, i) => { const w = Math.abs(r.net) / mx * half; return `<text x="4" y="${6 + i * H + 8.5}" font-size="8.5" fill="#5B6474" font-family="var(--mono)">${fmt.p(r.k, r.k >= 1000 ? 0 : 0)}</text><rect x="${r.net >= 0 ? x0 : x0 - w}" y="${6 + i * H + 1.5}" width="${Math.max(0.5, w)}" height="${H - 3}" fill="${r.net >= 0 ? '#1F8A4C' : '#C0392B'}" opacity=".85"/>`; }).join('');
  const line = (k, col, lab) => k && k >= lo && k <= hi ? `<line x1="40" x2="${W}" y1="${y(k)}" y2="${y(k)}" stroke="${col}" stroke-dasharray="4 3"/><text x="${W - 2}" y="${y(k) - 2}" font-size="8.5" text-anchor="end" fill="${col}">${lab} ${fmt.p(k, 1)}</text>` : '';
  return `<svg viewBox="0 0 ${W} ${rows.length * H + 12}" width="100%" style="background:#fff;border-radius:8px"><line x1="${x0}" x2="${x0}" y1="0" y2="${rows.length * H + 12}" stroke="#ccc"/>${bars}${line(S, '#D4A017', 'Spot')}${line(G.flip, '#7A5AA6', 'Flip')}</svg>`;
}

function gexProfileSVG(G) {
  const W = 360, H = 170, p = G.prof, g = G.grid, mn = Math.min(0, ...p), mx = Math.max(0, ...p), X = i => 30 + i / (g.length - 1) * (W - 40), Y = v => 10 + (mx - v) / ((mx - mn) || 1) * (H - 30);
  const xs = x => 30 + (x - g[0]) / (g[g.length - 1] - g[0]) * (W - 40);
  const path = p.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join('');
  const ticks = [0, 20, 40, 60, 80].map(i => `<text x="${X(i)}" y="${H - 6}" font-size="9" text-anchor="middle" fill="#5B6474">${fmt.p(g[i], 0)}</text>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="background:#fff;border-radius:8px"><line x1="30" x2="${W - 10}" y1="${Y(0)}" y2="${Y(0)}" stroke="#999" stroke-dasharray="2 3"/>
    <path d="${path}" fill="none" stroke="#00205B" stroke-width="1.8"/><line x1="${xs(G.S)}" x2="${xs(G.S)}" y1="8" y2="${H - 18}" stroke="#D4A017" stroke-dasharray="4 3"/>
    ${G.flip ? `<line x1="${xs(G.flip)}" x2="${xs(G.flip)}" y1="8" y2="${H - 18}" stroke="#7A5AA6" stroke-dasharray="4 3"/>` : ''}${ticks}
    <text x="32" y="18" font-size="9" fill="#1F8A4C">dealers long gamma (dampening)</text><text x="32" y="${H - 22}" font-size="9" fill="#C0392B">dealers short gamma (amplifying)</text></svg>`;
}

const gexBn = v => isNum(v) ? (v < 0 ? '−$' : '$') + (Math.abs(v) / 1e9).toFixed(2) + 'B' : '—';
async function mxGex(B) {
  const st = Object.assign({ sym: 'SPY', days: '45' }, LS.get('dmwp:gex', {}));
  if (!MV.on()) {
    B.innerHTML = `<div class="card"><h2>Dealer gamma</h2><p class="small">Add your <b>Massive</b> options key in <a href="#/settings">Settings</a> (Options Starter or higher — the chain snapshot isn't on the free Basic plan). It stays in this browser only, like your FMP key, and everything is computed here: nothing from Massive goes into the public repo.</p></div>`;
    return;
  }
  B.innerHTML = `<div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:8px">${segHTML('gxSym', Object.keys(GEX_UL).map(k => [k, k]), st.sym)}${segHTML('gxDays', [['0', 'Today (0DTE)'], ['7', '1 week'], ['45', '45 days']], st.days)}<button class="btn sm" id="gxGo">↻ Reload</button></div>
    <div id="gxOut"><p class="muted small">Loading the option chain…</p></div>`;
  const go = async () => {
    const out = $('#gxOut'); if (!out) return;
    out.innerHTML = '<p class="muted small" id="gxProg">Loading the option chain…</p>';
    try {
      const R = await gexLoad(st.sym, +st.days, n => { const p = $('#gxProg'); if (p) p.textContent = `Loading the option chain… ${n.toLocaleString()} contracts`; });
      if (!$('#gxOut')) return;
      if (!R.C.length) { out.innerHTML = '<div class="notice">No contracts came back. Check that your Massive plan includes options snapshots.</div>'; return; }
      const G = gexCompute(R.C, R.S);
      const oi = st.days === '45' ? gexOiStore(st.sym, R.C) : null;
      LS.set('dmwp:gexsum', { at: R.at, sym: st.sym, net: G.net, flip: G.flip, S: G.S, cw: G.callWall && G.callWall.k, pw: G.putWall && G.putWall.k, days: st.days });
      const pos = G.net >= 0, dFlip = G.flip ? (G.flip / G.S - 1) * 100 : null;
      const oiRows = oi && oi.prev ? Object.keys({ ...oi.cur.p, ...oi.prev.p }).map(k => ({ k: +k, now: oi.cur.p[k] || 0, was: oi.prev.p[k] || 0 })).map(r => ({ ...r, ch: r.now - r.was })).filter(r => r.ch).sort((a, b) => Math.abs(b.ch) - Math.abs(a.ch)).slice(0, 12) : null;
      out.innerHTML = `<div class="grid g2"><div class="card"><h2>${esc(st.sym)} dealer gamma <span class="tiny muted">${new Date(R.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · ${G.n.toLocaleString()} contracts</span></h2>
          <div class="p ${pos ? 'up' : 'down'}" style="font-size:24px;font-weight:700">${pos ? 'Long gamma — moves dampened' : 'Short gamma — moves amplified'}</div>
          <div class="kv" style="margin-top:8px"><div>Spot<b>${fmt.p(G.S)}</b></div><div>Net gamma ($ per 1% move)<b class="${cls(G.net)}">${gexBn(G.net)}</b></div>
            <div>Gamma flip level<b>${G.flip ? fmt.p(G.flip) + ` <span class="tiny ${cls(-dFlip)}">${mxPP(dFlip, 1)}</span>` : 'outside ±8%'}</b></div>
            <div>Call wall (resistance)<b>${G.callWall ? fmt.p(G.callWall.k, 0) : '—'}</b></div><div>Put wall (support)<b>${G.putWall ? fmt.p(G.putWall.k, 0) : '—'}</b></div>
            <div>Put/call open interest<b>${mxNum(G.pcOI)}</b></div><div>Expiring today (0DTE) share<b>${mxNum(G.zeroDte * 100, 0)}%</b></div>
            <div>Max pain, ${G.maxPain ? dshort(G.maxPain.exp) : ''}<b>${G.maxPain ? fmt.p(G.maxPain.k, 0) : '—'}</b></div></div>
          <p class="tiny muted">Above the flip, dealers hedge against the move (sell rallies, buy dips) and the market tends to grind. Below it they hedge with the move (sell into drops, buy into rips) — the setup for air pockets <i>and</i> squeezes. Large put open interest near spot can turn into a squeeze fuel once those puts are closed. Assumes customers are long puts and short calls (standard GEX convention); real dealer positioning differs.</p></div>
        <div class="card"><h2>Gamma profile <span class="tiny muted">total dealer gamma if ${esc(st.sym)} moved</span></h2>${gexProfileSVG(G)}<p class="tiny muted">Gold = spot, purple = flip. Where the line crosses zero, hedging flips from dampening to amplifying.</p></div></div>
        <div class="grid g2"><div class="card"><h2>Net gamma by strike <span class="tiny muted">±4% of spot</span></h2>${gexBarsSVG(G)}<p class="tiny muted">Green = call-heavy strikes (dealers long gamma: price tends to stall/pin there). Red = put-heavy (dealers short gamma: moves accelerate through them).</p></div>
          <div class="card"><h2>Gamma by expiration</h2>${tbl(['*Expiration', 'Share of gamma', '$ per 1%'], G.exps.slice(0, 12).map(e => tr([dshort(e.d), `<b>${mxNum(e.share * 100, 0)}%</b>`, gexBn(e.v)])))}<p class="tiny muted">A big share in one expiration means the hedging support (or pressure) disappears after it — often why markets move freely the week after monthly expiration.</p></div></div>
        <div class="card"><h2>Biggest strikes</h2>${tbl(['Strike', 'Net gamma', 'Call gamma', 'Put gamma', 'Call OI', 'Put OI'], G.strikes.slice().sort((a, b) => Math.abs(b.net) - Math.abs(a.net)).slice(0, 20).map(s => tr([fmt.p(s.k, s.k % 1 ? 1 : 0), `<b class="${cls(s.net)}">${gexBn(s.net)}</b>`, gexBn(s.call), gexBn(-s.put), s.coi.toLocaleString(), s.poi.toLocaleString()])))}</div>
        <div class="card"><h2>Unusual options trades <span class="tiny muted">${esc(st.sym)}, latest session</span></h2><div id="gxFlow"></div></div>
        <div class="card"><h2>Put open interest change by strike <span class="tiny muted">vs your last load on an earlier day</span></h2>${st.days !== '45' ? '<p class="small muted">Switch to "45 days" to track open-interest changes.</p>' : oiRows ? tbl(['Strike', 'Put OI now', 'Before', 'Change'], oiRows.map(r => tr([fmt.p(r.k, 0), r.now.toLocaleString(), r.was.toLocaleString(), `<b class="${cls(r.ch)}">${(r.ch > 0 ? '+' : '') + r.ch.toLocaleString()}</b>`]))) + `<p class="tiny muted">Compared with ${dshort(oi.prev.d)}. Falling put open interest below spot = hedges and put spreads being closed (selling pressure fading); rising = new protection being bought.</p>` : `<p class="small muted">Recorded today's open interest (${dshort(oi.cur.d)}). Open interest updates once each morning, so load this page again on the next trading day to see which puts were added or closed.</p>`}</div>`;
      if ($('#gxFlow')) gexFlow(st.sym, $('#gxFlow'));
    } catch (e) {
      const o = $('#gxOut'); if (!o) return;
      o.innerHTML = String(e.message).startsWith('AUTH') ? `<div class="notice warn">Massive refused the key: ${esc(e.message.slice(5))}. The chain snapshot needs Options Starter or higher; check the key in Settings.</div>` : `<div class="notice warn">Couldn't load the chain: ${esc(e.message)}.</div>`;
    }
  };
  wireSeg('gxSym', k => { st.sym = k; LS.set('dmwp:gex', st); go(); });
  wireSeg('gxDays', k => { st.days = k; LS.set('dmwp:gex', st); go(); });
  $('#gxGo').onclick = go;
  go();
}

/* Unusual options trades (Massive Options Advanced): blocks ≥$100k premium, ≥1,000 contracts, or intermarket sweeps */
const GEX_ROOTS = { SPY: ['SPY'], QQQ: ['QQQ'], IWM: ['IWM'], SPX: ['SPX', 'SPXW'] };
function occParse(t) {   // O:SPY260123C00687000 -> {root, exp, type, k}
  const m = /^O:([A-Z.]+?)(\d{6})([CP])(\d{8})$/.exec(t || ''); if (!m) return null;
  return { root: m[1], exp: `20${m[2].slice(0, 2)}-${m[2].slice(2, 4)}-${m[2].slice(4, 6)}`, type: m[3] === 'C' ? 'call' : 'put', k: +m[4] / 1000 };
}
async function gexFlow(sym, box) {
  box.innerHTML = '<p class="muted small">Loading unusual trades…</p>';
  const since = new Date(Date.now() - 4 * 864e5).toISOString().slice(0, 10);
  try {
    const parts = await Promise.all((GEX_ROOTS[sym] || [sym]).map(r => MV.get('/options/v1/unusual-trades', { 'ticker.gte': `O:${r}2`, 'ticker.lt': `O:${r}3`, 'sip_timestamp.gte': since, limit: 5000 })));
    const T = parts.flatMap(j => j.results || []).map(x => ({ ...x, o: occParse(x.ticker), prem: (x.price || 0) * (x.size || 0) * 100 })).filter(x => x.o);
    if (!T.length) { box.innerHTML = '<p class="small muted">No unusual trades in the last few sessions.</p>'; return; }
    const lastDay = T.reduce((a, x) => { const d = new Date(x.sip_timestamp / 1e6).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }); return d > a ? d : a; }, '');
    const day = T.filter(x => new Date(x.sip_timestamp / 1e6).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) === lastDay);
    const sum = t => day.filter(x => x.o.type === t).reduce((a, x) => a + x.prem, 0);
    const cp = sum('call'), pp = sum('put'), sw = day.filter(x => (x.flags || []).includes('iso'));
    box.innerHTML = `<div class="kv"><div>Session<b>${dshort(lastDay)}</b></div><div>Call premium<b class="up">${mxUsd(cp)}</b></div><div>Put premium<b class="down">${mxUsd(pp)}</b></div><div>Trades / sweeps<b>${day.length.toLocaleString()} / ${sw.length.toLocaleString()}</b></div></div>
      ${tbl(['Time', 'Expiration', 'Strike', '*Type', 'Contracts', 'Price', 'Premium', '*Flags'], day.slice().sort((a, b) => b.prem - a.prem).slice(0, 40).map(x => tr([new Date(x.sip_timestamp / 1e6).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), dshort(x.o.exp), fmt.p(x.o.k, x.o.k % 1 ? 1 : 0), { l: 1, h: `<b class="${x.o.type === 'call' ? 'up' : 'down'}">${x.o.type}</b> <span class="tiny muted">${esc(x.root || x.o.root)}</span>` }, (x.size || 0).toLocaleString(), fmt.p(x.price), `<b>${mxUsd(x.prem)}</b>`, { l: 1, h: `<span class="tiny">${esc((x.flags || []).map(f => f === 'iso' ? 'sweep' : f === 'block_premium' ? '$100k+' : f === 'block_size' ? '1,000+ contracts' : f).join(' · '))}</span>` }])))}
      <p class="tiny muted">Largest trades by premium. A trade print doesn't say whether the buyer or seller started it, so read big put premium as "hedging activity", not necessarily bearish bets. Sweeps (orders split across exchanges for speed) signal urgency.</p>`;
  } catch (e) {
    box.innerHTML = String(e.message).startsWith('AUTH') ? '<p class="small muted">Unusual options trades need Massive\'s <b>Options Advanced</b> plan; your key doesn\'t include them. Everything else on this tab works on Options Starter.</p>' : `<p class="small muted">Couldn't load unusual trades: ${esc(e.message)}.</p>`;
  }
}
