/* ===== FMP in the browser: live quotes, search, research for any ticker (key stays in this browser only) ===== */
const FMP_SPEC = /*FMPSPEC*/null;
const FMPX = {
  _c: new Map(), _inflight: new Map(),
  key() { return String(WS.settings.fmp || '').trim(); },
  on() { return !!this.key() && D.mode === 'live'; },
  health: null,   // last call: {ok, at, why}
  /* one plain sentence on where live quotes are coming from in this browser */
  status() {
    if (!this.key()) return { ok: false, msg: 'No FMP key in this browser — prices come from the data robot\'s file and can be stale. Add your FMP key in Settings (keys are saved per device and browser).' };
    if (this.health && !this.health.ok) return { ok: false, msg: this.health.why + ' — showing the data robot\'s prices, which can be stale.' };
    return { ok: true, msg: 'Live FMP prices, refreshed every 20 seconds and folded into today\'s WTD/MTD/QTD/YTD.' };
  },
  async get(ep, params = {}, ttl = 300e3) {
    const k = this.key(); if (!k) return null;
    const id = ep + '?' + new URLSearchParams(params);
    const c = this._c.get(id); if (c && Date.now() - c.at < ttl) return c.v;
    if (this._inflight.has(id)) return this._inflight.get(id);
    const p = (async () => {
      try {
        const r = await fetch(`https://financialmodelingprep.com/stable/${ep}?${new URLSearchParams({ ...params, apikey: k })}`);
        if (!r.ok) { this.health = { ok: false, at: Date.now(), why: r.status === 401 || r.status === 403 ? 'FMP rejected the key (' + r.status + ') — check it in Settings' : r.status === 429 ? 'FMP rate limit reached (429)' : 'FMP error ' + r.status }; return null; }
        const j = await r.json();
        if (j && !Array.isArray(j) && (j['Error Message'] || j.error)) { this.health = { ok: false, at: Date.now(), why: 'FMP: ' + String(j['Error Message'] || j.error).slice(0, 120) }; return null; }
        this.health = { ok: true, at: Date.now() };
        this._c.set(id, { at: Date.now(), v: j }); return j;
      } catch (e) { this.health = { ok: false, at: Date.now(), why: "Can't reach financialmodelingprep.com from this network (a work firewall may block it)" }; return null; } finally { this._inflight.delete(id); }
    })();
    this._inflight.set(id, p); return p;
  },
  async one(ep, params, ttl) { const j = await this.get(ep, params, ttl); return Array.isArray(j) ? j[0] || null : j; },
  q13f(today = new Date()) { const d = new Date(today.getTime() - 46 * 864e5), q = Math.floor(d.getUTCMonth() / 3), y = d.getUTCFullYear(); return q === 0 ? [y - 1, 4] : [y, q]; },
  /* runs config/fmp_research.json exactly like the robot does */
  async research(t, kind) {
    const spec = FMP_SPEC && FMP_SPEC[kind === 'stock' ? 'stock' : 'fund']; if (!spec) return null;
    const [y, q] = this.q13f(), now = new Date();
    const ctx = { t, y, q, d0: ymd(now), 'd-365': ymd(new Date(now - 365 * 864e5)) };
    const fill = v => typeof v === 'string' ? Object.entries(ctx).reduce((s, [k, x]) => s.split('{' + k + '}').join(String(x)), v) : v;
    const out = { t, at: new Date().toISOString(), src: 'FMP (live)', kind: kind === 'stock' ? 'stock' : 'fund', q13f: `${y} Q${q}` };
    const run = async e => {
      let rows = await this.get(e.ep, Object.fromEntries(Object.entries(e.p || {}).map(([k, v]) => [k, fill(v)])), 600e3);
      if (rows && !Array.isArray(rows)) rows = [rows];
      rows = (rows || []).filter(r => r && typeof r === 'object');
      if (e.sort) rows = rows.slice().sort((a, b) => { const x = a[e.sort], y = b[e.sort]; return x == null ? 1 : y == null ? -1 : typeof x === 'string' || typeof y === 'string' ? String(y).localeCompare(String(x)) : y - x; });
      if (e.keep) rows = rows.map(r => Object.fromEntries(e.keep.filter(k => r[k] != null).map(k => [k, r[k]])));
      for (const [f, n] of Object.entries(e.trunc || {})) rows = rows.map(r => typeof r[f] === 'string' && r[f].length > n ? { ...r, [f]: r[f].slice(0, n).replace(/\s\S*$/, '') + '…' } : r);
      const v = e.m === 'one' ? rows[0] || null : rows.slice(0, e.n || 50);
      if (v && (!Array.isArray(v) || v.length)) out[e.k] = v;
    };
    // 6 at a time keeps the browser responsive; the plan allows far more
    const queue = spec.slice(); await Promise.all(Array.from({ length: 6 }, async () => { while (queue.length) await run(queue.shift()); }));
    if (kind === 'stock') { try { Object.assign(out, await this.instHist(t, y, q)); } catch (e) { } }
    return out;
  },
  /* 13F share counts over 8 quarters + each large holder's shares over 6 quarters (same as the robot's inst_history) */
  async instHist(t, y, q, nq = 8, nh = 6) {
    const Q = []; let a = y, b = q; for (let i = 0; i < nq; i++) { Q.unshift([a, b]); [a, b] = b === 1 ? [a - 1, 4] : [a, b - 1]; }
    const S = await Promise.all(Q.map(async ([yy, qq]) => { const r = await this.one('institutional-ownership/symbol-positions-summary', { symbol: t, year: yy, quarter: qq }, 6 * 3600e3); return r && r.numberOf13Fshares ? { p: `${yy}Q${qq}`, d: String(r.date || '').slice(0, 10), sh: r.numberOf13Fshares, inv: r.investorsHolding, inc: r.increasedPositions, red: r.reducedPositions, nw: r.newPositions, cl: r.closedPositions, own: r.ownershipPercent, calls: r.totalCalls, puts: r.totalPuts } : null; }));
    const HQ = Q.slice(-nh);
    const H = await Promise.all(HQ.map(async ([yy, qq]) => { const rows = await this.get('institutional-ownership/extract-analytics/holder', { symbol: t, year: yy, quarter: qq, limit: 60 }, 6 * 3600e3) || []; return Object.fromEntries(rows.filter(r => r && r.cik).map(r => [String(r.cik), [r.investorName, r.sharesNumber]])); }));
    const out = {}; const hist = S.filter(Boolean); if (hist.length) out.instHist = hist;
    const last = H[H.length - 1] || {};
    const top = Object.entries(last).sort((x, z) => (z[1][1] || 0) - (x[1][1] || 0)).slice(0, 40);
    if (top.length) out.instHold = { qs: HQ.map(([yy, qq]) => `${yy}Q${qq}`), rows: top.map(([c, [nm]]) => ({ cik: c, nm, sh: H.map(h => (h[c] || [])[1] ?? null) })) };
    return out;
  },
  async search(q) {
    if (!this.key() || q.length < 1) return [];
    const [a, b] = await Promise.all([this.get('search-symbol', { query: q, limit: 12 }, 3600e3), q.length >= 3 ? this.get('search-name', { query: q, limit: 12 }, 3600e3) : null]);
    const US = /^(NASDAQ|NYSE|AMEX|CBOE|OTC|NMFQS|INDEX)/i;
    const seen = new Set(), out = [];
    [...(a || []), ...(b || [])].filter(x => x && x.symbol && (US.test(x.exchange || '') || x.symbol.startsWith('^')) && !/\.[A-Z]{1,3}$/.test(x.symbol)).forEach(x => { if (!seen.has(x.symbol)) { seen.add(x.symbol); out.push({ t: x.symbol, nm: x.name }); } });
    return out.slice(0, 12);
  },
  async profile(t) {
    const p = await this.one('profile', { symbol: t }, 3600e3); if (!p || !p.companyName) return null;
    return { name: p.companyName, sector: p.sector, industry: p.industry, mcap: p.marketCap, exch: p.exchange, beta: p.beta, type: p.isEtf ? 'ETF' : p.isFund ? 'MUTUALFUND' : 'EQUITY', desc: p.description, factsSrc: 'FMP' };
  },
  /* quote batching: every Q.get within ~60 ms rides one batch-quote call */
  _qWait: null, _qWant: new Map(),
  quote(t) {
    const sym = this.sym(t); if (!sym) return Promise.resolve(null);
    return new Promise(res => {
      (this._qWant.get(sym) || this._qWant.set(sym, []).get(sym)).push({ t, res });
      clearTimeout(this._qWait); this._qWait = setTimeout(() => this._flush(), 60);
    });
  },
  async _flush() {
    const want = this._qWant; this._qWant = new Map();
    const syms = [...want.keys()];
    for (let i = 0; i < syms.length; i += 100) {
      const chunk = syms.slice(i, i + 100);
      const rows = await this.get('batch-quote', { symbols: chunk.join(',') }, 15e3) || [];
      const by = Object.fromEntries(rows.filter(r => r && r.symbol).map(r => [r.symbol, r]));
      chunk.forEach(s => { const r = by[s]; want.get(s).forEach(w => w.res(r && isNum(r.price) ? this._fixFlat(w.t, { p: r.price, pc: r.previousClose, ts: r.timestamp, o: r.open, h: r.dayHigh, l: r.dayLow, v: r.volume, src: 'real-time (FMP)' }) : null)); });
    }
  },
  _eWait: null, _eWant: new Map(),
  async _eFlush(ttl) {
    const want = this._eWant; this._eWant = new Map();
    const syms = [...want.keys()];
    for (let i = 0; i < syms.length; i += 100) {
      const chunk = syms.slice(i, i + 100);
      let rows = []; try { rows = await this.get('batch-aftermarket-trade', { symbols: chunk.join(',') }, ttl) || []; } catch (e) { }
      const by = Object.fromEntries((Array.isArray(rows) ? rows : []).filter(r => r && r.symbol).map(r => [r.symbol, r]));
      chunk.forEach(s => want.get(s).forEach(res => res(by[s] || null)));
    }
  },
  async ext(t) {
    // pre-market 4:00–9:30 am ET; after-hours from the 4 pm close until 4 am the next weekday (the last after-hours
    // trade stays up overnight and over the weekend, like other quote apps). Q.get drops a trade older than that window.
    const kind = extKind(); if (!kind) return null;
    const a = await new Promise(res => {   // batched: every ext() within ~60 ms rides one batch-aftermarket-trade call
      (this._eWant.get(t) || this._eWant.set(t, []).get(t)).push(res);
      clearTimeout(this._eWait); this._eWait = setTimeout(() => this._eFlush(kind === 'post' && extClosed() ? 300e3 : 30e3), 60);
    });
    if (!a || !isNum(a.price)) return null;
    return { kind, p: a.price, ts: a.timestamp > 1e11 ? Math.round(a.timestamp / 1000) : a.timestamp };
  },
  /* futures use FMP's continuous contracts; the robot records which symbol it verified for each */
  _fut: null,
  sym(t) {
    if (!/=F$|\.NYB$/.test(t)) return t;
    const f = (this._fut || {})[t]; return f || null;
  },
  // one shared load: callers that arrive while it is in flight wait for it (audit Dec 20, 2026: a second caller returned at
  // once with empty rows, so a flat weekend futures quote kept its 0.00% change)
  loadFut() { if (!this._futP || Date.now() - this._futAt > 3e5) this._futAt = Date.now(), this._futP = (async () => { const f = {}, rw = {}; try { const o = await getJSON('data/overnight.json'); (o.fut || []).forEach(r => { if (r.fmp) f[r.t] = r.fmp; rw[r.t] = r; }); } catch (e) { } this._fut = f; this._futRow = rw; })(); return this._futP; },
  /* Over a weekend FMP's quote for some futures has no volume and its previous close overwritten by the last price
     (ES 7,372 = 0.00% on Dec 19, 2026, after a +1.4% day). The robot rebuilds the prior settle from FMP's bars
     (data/overnight.json); every page then shows the same change: Markets tiles, Overnight, watchlists, charts. */
  _fixFlat(t, q) {
    const row = (this._futRow || {})[t];
    if (!row || !/=F$|\.NYB$/.test(t)) return q;
    // FMP's feed stalled while the market trades: the robot's newer Yahoo quote, price and prior settle together
    if (row.bak && isNum(row.p) && futStale(t, q.ts) && (row.ts || 0) > (q.ts || 0)) return { ...q, p: row.p, pc: row.pc, ts: row.ts, src: 'Yahoo, delayed (FMP futures feed stalled)' };
    if (!q.v && q.h === q.l && q.p === q.pc) {
      // a frozen quote (no volume, no range, price = previous close): the robot's newer bar price wins when it has one
      const newer = row.pNote && isNum(row.p) && (row.ts || 0) > (q.ts || 0);
      return { ...q, p: newer ? row.p : q.p, pc: isNum(row.pc) ? row.pc : null, ts: newer ? row.ts : (row.ts || q.ts), src: newer ? 'FMP (latest 15-min bar; prior settle from bars)' : 'FMP (last trade; prior settle from bars)' };
    }
    return q;
  },
};

/* Robot-made research file, or live from FMP when this browser has a key */
async function researchOf(t, kind, fresh = false) {
  t = t.toUpperCase();
  if (FMPX.on()) { const r = await FMPX.research(t, kind); if (r && Object.keys(r).length > 6) return r; }
  if (D.mode === 'live') { try { const r = await getJSON(`data/research/${safeT(t)}.json`); if (r) return { ...r, src: 'FMP (robot, ' + String(r.at || '').slice(0, 10) + ')' }; } catch (e) { } }
  return null;
}
async function dataFile(path) { if (D.mode !== 'live') return null; try { return await getJSON(path); } catch (e) { return null; } }
