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
/* 4:00 pm New York on the expiry date, in daylight time too (EDT is UTC-4, EST UTC-5) */
const nyClose = exp => { const m = /GMT([+-]\d+)/.exec(new Date(exp + 'T16:00:00Z').toLocaleString('en-US', { timeZone: 'America/New_York', timeZoneName: 'shortOffset' })); const h = m ? -(+m[1]) : 5; return Date.parse(exp + 'T16:00:00Z') + h * 36e5; };
const gexYears = (exp, now = Date.now()) => Math.max(1 / (365 * 24), (nyClose(exp) - now) / (365 * 864e5));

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
  // walls: the strike with the most call gamma at/above spot and the most put gamma at/below spot. Whether a wall slows or
  // speeds up a move depends on the dealers' side there (gexSide), so it is never labelled plain support/resistance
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

/* where a profile crosses zero (linear between grid points), nearest to spot first */
function gexCrossings(grid, prof, S) {
  const out = [];
  for (let i = 1; i < grid.length; i++) if (isNum(prof[i - 1]) && isNum(prof[i]) && (prof[i - 1] <= 0) !== (prof[i] <= 0)) out.push(grid[i - 1] + (grid[i] - grid[i - 1]) * (0 - prof[i - 1]) / (prof[i] - prof[i - 1]));
  return out.sort((a, b) => Math.abs(a - S) - Math.abs(b - S));
}
/* Gamma profile: dealers' total gamma ($ per 1% move) if the index moved to each price. Above the zero line dealers are
   long gamma (they sell rallies and buy dips: moves dampened); below it they are short gamma (they sell into drops and
   buy into rips: moves amplified). The flip is where the line crosses zero. Each region, the zero line, spot and every
   crossing are labelled on the chart, and the headline flip is checked against the line drawn (Dec 2026: the labels
   floated in the corners with no axis, and a near-term flip from the summary had no line on this chart). */
function gexProfileSVG(G) {
  const W = 640, H = 270, L = 62, R = 14, T = 22, B = 34, g = G.grid, p = G.prof, pn = (G.profNear || []).some(isNum) ? G.profNear : null;
  const vals = [...p, ...(pn || [])].filter(isNum), lo = Math.min(0, ...vals), hi = Math.max(0, ...vals), span = (hi - lo) || 1;
  const mn = lo - span * 0.12, mx = hi + span * 0.12;      // room both sides of zero so each region shows
  const X = x => L + (x - g[0]) / (g[g.length - 1] - g[0]) * (W - L - R), Y = v => T + (mx - v) / (mx - mn) * (H - T - B), y0 = Y(0);
  const path = arr => arr.map((v, i) => isNum(v) ? `${i && isNum(arr[i - 1]) ? 'L' : 'M'}${X(g[i]).toFixed(1)},${Y(v).toFixed(1)}` : '').join('');
  const bn = v => (v < 0 ? '−$' : '$') + (Math.abs(v) / 1e9).toFixed(Math.abs(v) >= 1e10 ? 0 : 1) + 'B';
  const yt = [mx - (mx - mn) * 0.04, 0, mn + (mx - mn) * 0.04].map(v => `<text x="${L - 6}" y="${Y(v) + 3}" font-size="10" text-anchor="end" fill="#5B6474">${v === 0 ? '0' : bn(v)}</text>`).join('');
  const xt = [0, .25, .5, .75, 1].map(f => g[0] + f * (g[g.length - 1] - g[0])).map(x => `<text x="${X(x)}" y="${H - 14}" font-size="10" text-anchor="middle" fill="#5B6474">${fmt.p(x, 0)}</text>`).join('');
  const inR = x => isNum(x) && x >= g[0] && x <= g[g.length - 1];
  const crossA = gexCrossings(g, p, G.S), crossN = pn ? gexCrossings(g, pn, G.S) : [];
  const vline = (x, c, lab, row) => inR(x) ? `<line x1="${X(x)}" x2="${X(x)}" y1="${T - 4}" y2="${H - B}" stroke="${c}" stroke-width="1.5" stroke-dasharray="5 3"/><text x="${Math.min(W - R - 2, Math.max(L + 2, X(x)))}" y="${T - 8 + row * 11}" font-size="10" font-weight="700" text-anchor="${X(x) > W - 90 ? 'end' : X(x) < L + 60 ? 'start' : 'middle'}" fill="${c}">${lab}</text>` : '';
  const dot = (x, c) => `<circle cx="${X(x)}" cy="${y0}" r="4" fill="#fff" stroke="${c}" stroke-width="2"/>`;
  const flipShown = isNum(G.flip) && inR(G.flip);
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="background:#fff;border-radius:8px;font-family:inherit">
    <rect x="${L}" y="${T}" width="${W - L - R}" height="${Math.max(0, y0 - T)}" fill="#1F8A4C" opacity=".06"/><rect x="${L}" y="${y0}" width="${W - L - R}" height="${Math.max(0, H - B - y0)}" fill="#C0392B" opacity=".06"/>
    <text x="${L + 8}" y="${T + 14}" font-size="11" font-weight="700" fill="#1F8A4C">▲ Above 0: dealers long gamma</text><text x="${L + 8}" y="${T + 27}" font-size="10" fill="#1F8A4C">they sell rallies, buy dips → moves dampened</text>
    <text x="${L + 8}" y="${H - B - 18}" font-size="11" font-weight="700" fill="#C0392B">▼ Below 0: dealers short gamma</text><text x="${L + 8}" y="${H - B - 5}" font-size="10" fill="#C0392B">they sell drops, buy rips → moves amplified</text>
    <line x1="${L}" x2="${W - R}" y1="${y0}" y2="${y0}" stroke="#5B6474" stroke-width="1"/><line x1="${L}" x2="${L}" y1="${T}" y2="${H - B}" stroke="#ccc"/>
    ${yt}${xt}<text x="12" y="${(T + H - B) / 2}" font-size="10" fill="#5B6474" transform="rotate(-90 12 ${(T + H - B) / 2})" text-anchor="middle">dealer gamma, $ per 1% move</text>
    ${pn ? `<path d="${path(pn)}" fill="none" stroke="#2E8B8B" stroke-width="1.8" stroke-dasharray="6 3"/>` : ''}<path d="${path(p)}" fill="none" stroke="#00205B" stroke-width="2.2"/>
    ${crossA.map(x => dot(x, '#00205B')).join('')}${crossN.map(x => dot(x, '#2E8B8B')).join('')}
    ${vline(G.S, '#B8860B', 'Spot ' + fmt.p(G.S, 0), 0)}${flipShown ? vline(G.flip, '#7A5AA6', 'Flip ' + fmt.p(G.flip, 0), 1) : ''}${isNum(G.nearFlip) && inR(G.nearFlip) && Math.abs(G.nearFlip - (G.flip || 0)) > 1 ? vline(G.nearFlip, '#2E8B8B', 'Next-6-day flip ' + fmt.p(G.nearFlip, 0), 2) : ''}
  </svg>${gexProfileNote(G, crossA, crossN, pn)}`;
}
function gexProfileNote(G, crossA, crossN, pn) {
  const f = x => fmt.p(x, 0), inR = x => isNum(x) && x >= G.grid[0] && x <= G.grid[G.grid.length - 1];
  const legend = `<span style="color:#00205B">━ all expirations</span>${pn ? ' · <span style="color:#2E8B8B">╍ next 6 days only</span>' : ''} · <span style="color:#B8860B">┆ spot</span> · <span style="color:#7A5AA6">┆ flip</span>`;
  const parts = [];
  if (crossA.length) parts.push(`The all-expirations line crosses zero at <b>${crossA.map(f).join(', ')}</b>: ${G.S > crossA[0] ? 'above' : 'below'} that level dealers are ${G.S > crossA[0] ? 'long' : 'short'} gamma.`);
  else parts.push(`The all-expirations line stays ${G.prof.filter(isNum).every(v => v > 0) ? 'above' : 'below'} zero across the whole range shown: no flip within it for all expirations together.`);
  if (pn) parts.push(crossN.length ? `Counting only options expiring in the next 6 days, it crosses at <b>${crossN.map(f).join(', ')}</b>.` : 'Counting only the next 6 days of expirations, it does not cross zero here either.');
  if (isNum(G.flip)) { const near = [...crossA, ...crossN].some(x => Math.abs(x - G.flip) / G.flip < 0.002); parts.push(`The flip level in the summary (${f(G.flip)}) ${!inR(G.flip) ? 'is outside this range' : near ? 'is the crossing marked here' : `comes from the strike-by-strike data for the expirations selected above, which is a different set of options from this ±5% profile, so it need not sit on this line`}.`); }
  return `<p class="tiny" style="margin:6px 0 2px">${legend}</p><p class="tiny muted">${parts.join(' ')}</p>`;
}

/* Which side dealers are on at one strike: 'long' (they hedge against the move), 'short' (they hedge with it), 'even'
   (calls and puts nearly cancel, under 10% of the gross) or null when the source has no row for that strike. */
function gexSide(G, k) {
  const s = isNum(k) ? G.strikes.find(x => x.k === k) : null;
  if (!s || !isNum(s.net)) return null;
  const gross = Math.abs(s.call) + Math.abs(s.put);
  if (!(gross > 0) || Math.abs(s.net) < 0.1 * gross) return 'even';
  return s.net > 0 ? 'long' : 'short';
}
const GEX_WALL_TXT = {
  put: { long: 'dealers long: tends to cushion a drop', short: 'dealers short: a break below can speed up selling', even: 'dealers near even: little effect either way' },
  call: { long: 'dealers long: tends to slow a rally', short: 'dealers short: a break above can speed up buying', even: 'dealers near even: little effect either way' },
};
function gexWallHTML(G, kind) {
  const w = kind === 'put' ? G.putWall : G.callWall, side = w ? gexSide(G, w.k) : null;
  return `<div>${kind === 'put' ? 'Put' : 'Call'} wall<b>${w ? fmt.p(w.k, 0) : '—'}</b>${w ? `<span class="tiny ${side === 'long' ? 'up' : side === 'short' ? 'down' : 'muted'}">${side ? GEX_WALL_TXT[kind][side] : 'dealer side not provided'}</span>` : ''}</div>`;
}
/* The flip: the source's own level, else the nearest zero crossing of the profile. With no crossing, say how far the
   profile was checked; with no profile, say it is missing (it used to read "outside ±5%" in that case too). */
function gexFlipInfo(G) {
  if (isNum(G.flip) && G.flip > 0) return { k: G.flip, src: 'level' };
  const pts = (G.grid || []).map((x, i) => [x, G.prof[i]]).filter(p => isNum(p[0]) && isNum(p[1]));
  if (pts.length < 3 || !(G.S > 0) || !pts.some(p => p[1] !== 0)) return { k: null, src: 'missing' };
  const c = gexCrossings(pts.map(p => p[0]), pts.map(p => p[1]), G.S);
  if (c.length) return { k: c[0], src: 'profile' };
  return { k: null, src: 'none', lo: pts[0][0], hi: pts[pts.length - 1][0], side: pts.some(p => p[1] > 0) ? 'long' : 'short' };
}
function gexFlipHTML(G) {
  const F = gexFlipInfo(G), d = F.k && G.S ? (F.k / G.S - 1) * 100 : null;
  const sub = F.src === 'profile' ? 'read from the profile, all expirations' : F.src === 'none' ? `net ${F.side} from ${fmt.p(F.lo, 0)} to ${fmt.p(F.hi, 0)}, all strikes together` : F.src === 'missing' ? 'the source sent no flip or profile' : '';
  return `<div>Gamma flip level<b>${F.k ? fmt.p(F.k) + (isNum(d) ? ` <span class="tiny ${cls(-d)}">${mxPP(d, 1)}</span>` : '') : F.src === 'none' ? 'none in range' : 'not provided'}</b>${sub ? `<span class="tiny muted">${sub}</span>` : ''}</div>`;
}
/* Large short-gamma strikes near the price: within 2% of spot, at least a quarter the size of the biggest strike;
   the two largest on each side. */
function gexNearShort(G) {
  if (!(G.S > 0)) return [];
  const mx = Math.max(0, ...G.strikes.map(s => Math.abs(s.net)));
  const near = G.strikes.filter(s => s.net < 0 && gexSide(G, s.k) === 'short' && Math.abs(s.k / G.S - 1) <= 0.02 && -s.net >= mx * 0.25).sort((a, b) => a.net - b.net);
  return [...near.filter(s => s.k <= G.S).slice(0, 2), ...near.filter(s => s.k > G.S).slice(0, 2)].sort((a, b) => a.k - b.k);
}
function gexShortNote(G, days) {
  const N = gexNearShort(G); if (!N.length) return '';
  const one = s => `<b>${fmt.p(s.k, s.k % 1 ? 1 : 0)}</b> (${gexBn(s.net)}, ${Math.abs((s.k / G.S - 1) * 100).toFixed(1)}% ${s.k <= G.S ? 'below' : 'above'} spot)`;
  const lo = N.some(s => s.k <= G.S), hi = N.some(s => s.k > G.S);
  const what = lo && hi ? 'A break through either one can speed up the move' : lo ? 'A drop through can speed up the selling' : 'A rally through can speed up the buying';
  const exp = days === '0' ? ' These options expire today: gamma at a strike jumps if price gets close late in the day, then is gone after the close.'
    : G.zeroDte >= 0.1 ? ` ${mxNum(G.zeroDte * 100, 0)}% of all gamma expires today, so these can change fast. Tap "Today (0DTE)" to see only what expires today.` : '';
  return `<div class="notice warn" id="gxShort" style="margin-top:8px"><b>Short-gamma strike${N.length > 1 ? 's' : ''} close by:</b> ${N.map(one).join(', ')}. ${what}${G.net >= 0 ? ', even though total gamma is long' : ''}.${exp}</div>`;
}
/* Headline: the total for the expirations chosen, never a statement about any one strike */
function gexHeadHTML(G, days, asOf) {
  const pos = G.net >= 0, scope = days === '0' ? 'options expiring today' : days === '7' ? 'expirations in the next week' : days === '45' ? 'expirations in the next 45 days' : 'all expirations';
  return `<div class="p ${pos ? 'up' : 'down'}" style="font-size:24px;font-weight:700">${pos ? 'Net long gamma — moves dampened overall' : 'Net short gamma — moves amplified overall'}</div><p class="tiny muted" style="margin:2px 0 0">All strikes added together, ${scope}${asOf ? ', as of ' + esc(asOf) : ''}. One strike can still go the other way.</p>`;
}
const GEX_HOW = 'The flip is the price where dealers\' <b>total</b> gamma changes sign. Above it they hedge against the move (sell rallies, buy dips) and the market tends to grind; below it they hedge with the move (sell drops, buy rallies), the setup for air pockets <i>and</i> squeezes. A wall is just the strike with the most put or call gamma; whether it slows or speeds up a move depends on the dealers\' side at that strike.';
const gexSum = G => ({ net: G.net, flip: gexFlipInfo(G).k, S: G.S, cw: G.callWall && G.callWall.k, pw: G.putWall && G.putWall.k, cwS: G.callWall ? gexSide(G, G.callWall.k) : null, pwS: G.putWall ? gexSide(G, G.putWall.k) : null });

const gexBn = v => isNum(v) ? (v < 0 ? '−$' : '$') + (Math.abs(v) / 1e9).toFixed(2) + 'B' : '—';
async function mxGex(B) {
  const st = Object.assign({ sym: 'SPY', days: '45', src: '' }, LS.get('dmwp:gex', {}));
  const mv = MV.on(), ty = typeof TY !== 'undefined' && TY.on();
  if (!mv && !ty) {
    B.innerHTML = `<div class="card"><h2>Dealer gamma</h2><p class="small">Add an options key in <a href="#/settings">Settings</a>: <b>Tradytics</b> (free plan works — ready-made dealer gamma, walls and flip for about 2,500 tickers, plus options flow) or <b>Massive</b> (Options Starter or higher — the app computes gamma from the raw option chain). Keys stay in this browser only, like your FMP key: nothing from either goes into the public repo.</p></div>`;
    return;
  }
  if ((st.src === 'massive' && !mv) || (st.src === 'tradytics' && !ty) || !st.src) st.src = mv ? 'massive' : 'tradytics';
  if (st.src === 'massive' && !GEX_UL[st.sym]) st.sym = 'SPY';
  const isTy = st.src === 'tradytics', custom = isTy && !GEX_UL[st.sym];
  B.innerHTML = `<div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:8px;align-items:center">${mv && ty ? `<span class="tiny muted">Source</span>${segHTML('gxSrc', [['massive', 'Massive'], ['tradytics', 'Tradytics']], st.src)}` : ''}${segHTML('gxSym', Object.keys(GEX_UL).map(k => [k, k]), custom ? '' : st.sym)}${isTy ? `<input class="in sm" id="gxTk" placeholder="Any ticker" value="${custom ? esc(st.sym) : ''}" style="width:96px" autocapitalize="characters" autocorrect="off" spellcheck="false">` : ''}${segHTML('gxDays', [['0', 'Today (0DTE)'], ['7', '1 week'], ['45', '45 days']], st.days)}<button class="btn sm" id="gxGo">↻ Reload</button></div>
    <div id="gxOut"><p class="muted small">Loading…</p></div>`;
  const go = async () => {
    const out = $('#gxOut'); if (!out) return;
    if (st.src === 'tradytics') return tyGexDraw(st, out);
    out.innerHTML = '<p class="muted small" id="gxProg">Loading the option chain…</p>';
    try {
      const R = await gexLoad(st.sym, +st.days, n => { const p = $('#gxProg'); if (p) p.textContent = `Loading the option chain… ${n.toLocaleString()} contracts`; });
      if (!$('#gxOut')) return;
      if (!R.C.length) { out.innerHTML = '<div class="notice">No contracts came back. Check that your Massive plan includes options snapshots.</div>'; return; }
      const G = gexCompute(R.C, R.S);
      const oi = st.days === '45' ? gexOiStore(st.sym, R.C) : null;
      LS.set('dmwp:gexsum', { at: R.at, sym: st.sym, ...gexSum(G), days: st.days, src: 'Massive' });
      const oiRows = oi && oi.prev ? Object.keys({ ...oi.cur.p, ...oi.prev.p }).map(k => ({ k: +k, now: oi.cur.p[k] || 0, was: oi.prev.p[k] || 0 })).map(r => ({ ...r, ch: r.now - r.was })).filter(r => r.ch).sort((a, b) => Math.abs(b.ch) - Math.abs(a.ch)).slice(0, 12) : null;
      out.innerHTML = `<div class="grid g2"><div class="card"><h2>${esc(st.sym)} dealer gamma <span class="tiny muted">${new Date(R.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · ${G.n.toLocaleString()} contracts</span></h2>
          ${gexHeadHTML(G, st.days, new Date(R.at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }))}
          <div class="kv" style="margin-top:8px"><div>Spot<b>${fmt.p(G.S)}</b></div><div>Net gamma ($ per 1% move)<b class="${cls(G.net)}">${gexBn(G.net)}</b></div>
            ${gexFlipHTML(G)}
            ${gexWallHTML(G, 'call')}${gexWallHTML(G, 'put')}
            <div>Put/call open interest<b>${mxNum(G.pcOI)}</b></div><div>Expiring today (0DTE) share<b>${mxNum(G.zeroDte * 100, 0)}%</b></div>
            <div>Max pain, ${G.maxPain ? dshort(G.maxPain.exp) : ''}<b>${G.maxPain ? fmt.p(G.maxPain.k, 0) : '—'}</b></div></div>${gexShortNote(G, st.days)}
          <p class="tiny muted">${GEX_HOW} Large put open interest near spot can turn into a squeeze fuel once those puts are closed. Assumes customers are long puts and short calls (standard GEX convention); real dealer positioning differs.</p></div>
        <div class="card"><h2>Gamma profile <span class="tiny muted">total dealer gamma if ${esc(st.sym)} moved</span></h2>${gexProfileSVG(G)}</div></div>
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
  wireSeg('gxSym', k => { st.sym = k; LS.set('dmwp:gex', st); const t = $('#gxTk'); if (t) t.value = ''; go(); });
  wireSeg('gxSrc', k => { st.src = k; LS.set('dmwp:gex', st); mxGex(B); });
  const tk = $('#gxTk'); if (tk) tk.onkeydown = ev => { if (ev.key !== 'Enter') return; const v = tk.value.trim().toUpperCase(); if (!/^[A-Z.^]{1,8}$/.test(v)) return; st.sym = v; LS.set('dmwp:gex', st); $$('#gxSym button').forEach(b => b.classList.toggle('on', b.dataset.k === v)); go(); };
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
    if (String(e.message).startsWith('AUTH') && typeof TY !== 'undefined' && TY.on()) return tyFlowBox(sym, box);
    box.innerHTML = String(e.message).startsWith('AUTH') ? '<p class="small muted">Unusual options trades need Massive\'s <b>Options Advanced</b> plan; your key doesn\'t include them. Everything else on this tab works on Options Starter.</p>' : `<p class="small muted">Couldn't load unusual trades: ${esc(e.message)}.</p>`;
  }
}

/* Dealer gamma tab, Tradytics source: modeled dealer gamma (side inferred from 66 sessions of bought/sold flow) */
async function tyGexDraw(st, out) {
  out.innerHTML = '<p class="muted small">Loading dealer gamma from Tradytics…</p>';
  const sym = st.sym;
  try {
    const { G, at, cached } = await tyGexLoad(sym, st.days);
    if (!$('#gxOut') || st.sym !== sym) return;
    if (!G.strikes.length) { out.innerHTML = `<div class="notice">Tradytics returned no strikes for ${esc(sym)}${st.days === '0' ? ' expiring today (try "1 week")' : ''}.</div>`; return; }
    LS.set('dmwp:gexsum', { at, sym, ...gexSum(G), days: st.days, src: 'Tradytics', date: G.date });
    const asOf = [G.date ? new Date(G.date + 'T12:00:00').toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) : '', G.time ? new Date(G.time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''].filter(Boolean).join(', ');
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const sess = G.date ? `session ${dshort(G.date)}` : '';
    const wd = new Date().toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short' }), stale = G.date && G.date < today && !['Sat', 'Sun'].includes(wd) && (typeof isHoliday !== 'function' || !isHoliday(today));
    out.innerHTML = `<div class="grid g2"><div class="card"><h2>${esc(sym)} dealer gamma <span class="tiny muted">Tradytics · ${esc(sess)}${G.time ? ' · model run ' + esc(new Date(G.time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })) : ''} · ${G.n.toLocaleString()} strikes</span></h2>
        ${gexHeadHTML(G, st.days, asOf)}
        <div class="kv" style="margin-top:8px"><div>Spot<b>${G.S ? fmt.p(G.S) : '—'}</b></div><div>Net gamma ($ per 1% move)<b class="${cls(G.net)}">${gexBn(G.net)}</b></div>
          ${gexFlipHTML(G)}
          ${G.nearFlip ? `<div>Flip, next 6 days only<b>${fmt.p(G.nearFlip)}</b></div>` : ''}
          ${gexWallHTML(G, 'call')}${gexWallHTML(G, 'put')}
          <div>Biggest + gamma strike<b>${G.majorPos ? fmt.p(G.majorPos.k, 0) : '—'}</b></div><div>Biggest − gamma strike<b>${G.majorNeg ? fmt.p(G.majorNeg.k, 0) : '—'}</b></div>
          <div>Expiring today (0DTE) share<b>${mxNum(G.zeroDte * 100, 0)}%</b></div><div>Max pain<b>${G.maxPain ? fmt.p(G.maxPain.k, 0) : '—'}</b></div></div>${gexShortNote(G, st.days)}
        ${stale ? `<p class="tiny" style="color:#B7791F">Latest session Tradytics served is ${dshort(G.date)} — the free plan gives the previous session; Plus/Pro refresh every 5 minutes.</p>` : ''}
        <p class="tiny muted">${GEX_HOW} Tradytics models dealer positions from trades tagged bought or sold over 66 sessions, rather than assuming customers are long puts and short calls (the Massive tab's convention), so the two sources can disagree. ${cached ? `Answer from ${new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} (kept 15 minutes). ` : ''}${esc(TY.useText())}.</p></div>
      <div class="card"><h2>Gamma profile <span class="tiny muted">total dealer gamma if ${esc(sym)} moved ±5%</span></h2>${G.prof.length > 2 ? gexProfileSVG(G) : '<p class="small muted">No profile came back for this ticker.</p>'}</div></div>
      <div class="grid g2"><div class="card"><h2>Net gamma by strike <span class="tiny muted">±4% of spot</span></h2>${G.S ? gexBarsSVG(G) : ''}<p class="tiny muted">Green = dealers long gamma at that strike (price tends to stall/pin there). Red = dealers short gamma (moves accelerate through them).</p></div>
        <div class="card"><h2>Gamma by expiration</h2>${G.exps.length ? tbl(['*Expiration', 'Share of gamma', '$ per 1%'], G.exps.slice(0, 12).map(e => tr([dshort(e.d), `<b>${mxNum(e.share * 100, 0)}%</b>`, gexBn(e.v)]))) : '<p class="small muted">No expiry breakdown came back.</p>'}<p class="tiny muted">A big share in one expiration means the hedging support (or pressure) disappears after it.</p></div></div>
      <div class="card"><h2>Biggest strikes</h2>${tbl(['Strike', 'Net gamma', 'Call gamma', 'Put gamma'], G.strikes.slice().sort((a, b) => Math.abs(b.net) - Math.abs(a.net)).slice(0, 20).map(s => tr([fmt.p(s.k, s.k % 1 ? 1 : 0), `<b class="${cls(s.net)}">${gexBn(s.net)}</b>`, gexBn(s.call), gexBn(s.put)])))}</div>
      <div class="card"><h2>Options flow <span class="tiny muted">${esc(sym)}, $250k+ orders</span></h2><div id="gxFlow"></div></div>`;
    if ($('#gxFlow')) tyFlowBox(sym === 'SPX' ? 'SPX' : sym, $('#gxFlow'));
  } catch (e) {
    const o = $('#gxOut'); if (o) o.innerHTML = `<div class="notice warn">${TY.errHTML(e)}</div>`;
  }
}
