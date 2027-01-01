/* ===== Research Terminal — core: utils, workspace, data layer, demo data, indicators, portfolio engine ===== */
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const EDITION = /*EDITION*/'full';
/* Free edition: name the feed the numbers really came from. feed(full, free) gives the second text unless that copy's
   robot is running on an FMP key of its own; the full edition always gets the first. */
const freeFeed = () => EDITION === 'free' && !((((D.status || {}).prices || {}).sources || {}).FMP > 0);
const feed = (full, free) => freeFeed() ? free : full;
/* Storage is per web address, and both editions are served from the same github.io address: the free edition keeps
   everything (keys, settings, models) under its own prefix so it never sees the full edition's keys or data. */
const LSK = k => EDITION === 'free' && k.startsWith('dmwp:') ? 'rt:' + k.slice(5) : k;
const LS = {
  get(k, d) { try { const v = localStorage.getItem(LSK(k)); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(LSK(k), JSON.stringify(v)); return true; } catch (e) { return false; } }
};
/* ---- time zone for displayed times (Settings → Time zone; default = this device's zone). Market logic stays on ET. ---- */
const TZ = () => { const z = LS.get('dmwp:tz', 'auto'); return z && z !== 'auto' ? z : (Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York'); };
function tzAbbr(d = new Date()) {
  const n = (new Intl.DateTimeFormat('en-US', { timeZone: TZ(), timeZoneName: 'short' }).formatToParts(d).find(p => p.type === 'timeZoneName') || {}).value || '';
  return /^[ECMPAH][SD]T$/.test(n) ? n[0] + 'T' : /^HST$|^AKST$|^AKDT$/.test(n) ? n.replace(/[SD]T$/, 'T') : n;   // CST/CDT → CT
}
const ETF_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function etParts(ts) { const o = {}; ETF_FMT.formatToParts(new Date(ts * 1000)).forEach(p => o[p.type] = p.value); return { date: `${o.year}-${o.month}-${o.day}`, min: +o.hour * 60 + +o.minute }; }
/* the instant (ms) of an ET wall-clock time: `min` minutes after midnight ET on `ymd` (default: today in ET) */
function etInstant(min, ymd) {
  ymd = ymd || etParts(Date.now() / 1000).date; const [y, m, d] = ymd.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, Math.floor(min / 60), min % 60), p = etParts(guess / 1000), [py, pm, pd] = p.date.split('-').map(Number);
  return guess + (guess - Date.UTC(py, pm - 1, pd, Math.floor(p.min / 60), p.min % 60));
}
/* an ET market time shown in the chosen zone, e.g. etClock(570) → "8:30 am CT" */
function etClock(min, zone = true) { const d = new Date(etInstant(min)); const s = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TZ() }).replace(/:00 /, ' ').replace(' AM', ' am').replace(' PM', ' pm'); return zone ? s + ' ' + tzAbbr(d) : s; }
/* a timestamp (ms) in the chosen zone */
/* times formatted without an explicit zone follow the setting too (only matters when it differs from the device) */
(() => { for (const k of ['toLocaleString', 'toLocaleTimeString']) { const f = Date.prototype[k]; Date.prototype[k] = function (loc, o) { if (LS.get('dmwp:tz', 'auto') !== 'auto' && !(o && o.timeZone)) o = Object.assign({}, o || {}, { timeZone: TZ() }); return f.call(this, loc, o); }; } })();
const fmtTZ = (ms, opts) => new Date(ms).toLocaleString('en-US', Object.assign({ timeZone: TZ() }, opts));

const isNum = v => typeof v === 'number' && isFinite(v);
const fmt = {
  p(v, d = 2) { return isNum(v) ? v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—'; },
  pct(v, d = 2, sign = true) { return isNum(v) ? (sign && v > 0 ? '+' : '') + (v * 100).toFixed(d) + '%' : '—'; },
  pp(v, d = 2) { return isNum(v) ? (v > 0 ? '+' : '') + v.toFixed(d) : '—'; },   // already in percent points
  w(v, d = 2) { return isNum(v) ? v.toFixed(d) + '%' : '—'; },
  /* share / contract counts: exact below a million (1,352 and 1,011 must not both read "1K"), then 2 decimals */
  vol(v) { if (!isNum(v)) return '—'; const a = Math.abs(v); return a >= 1e9 ? (v / 1e9).toFixed(2) + 'B' : a >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : Math.round(v).toLocaleString('en-US'); },
  big(v) { if (!isNum(v)) return '—'; const a = Math.abs(v); return a >= 1e12 ? (v / 1e12).toFixed(2) + 'T' : a >= 1e9 ? (v / 1e9).toFixed(2) + 'B' : a >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : a >= 1e3 ? (v / 1e3).toFixed(0) + 'K' : v.toFixed(0); },
  x(v, d = 2) { return isNum(v) ? v.toFixed(d) : '—'; },
};
const cls = v => !isNum(v) || v === 0 ? '' : v > 0 ? 'up' : 'down';
const heat = (v, scale = 0.1) => { if (!isNum(v)) return ''; const a = (Math.min(1, Math.abs(v) / scale) * 0.32).toFixed(3); return `background:${v >= 0 ? `rgba(31,138,76,${a})` : `rgba(192,57,43,${a})`};color:var(--ink)`; };
function toast(msg, ms = 2600) { const d = document.createElement('div'); d.className = 'toast'; d.textContent = msg; document.body.appendChild(d); setTimeout(() => d.remove(), ms); }
/* In-page dialogs (browser prompt/confirm are blocked in some embedded viewers) */
function dlg(html, buttons) {
  return new Promise(res => {
    const o = document.createElement('div'); o.className = 'modal';
    o.innerHTML = `<div class="mbox">${html}<div class="row" style="justify-content:flex-end;margin-top:14px">${buttons.map((b, i) => `<button class="btn ${b.pri ? 'pri' : ''}" data-i="${i}">${b.l}</button>`).join('')}</div></div>`;
    document.body.appendChild(o);
    const inp = o.querySelector('input,select'); if (inp) { inp.focus(); if (inp.select) inp.select(); }
    const done = i => { const v = inp ? inp.value : null; o.remove(); res(i === null ? null : buttons[i].v === undefined ? v : buttons[i].v); };
    o.querySelectorAll('button[data-i]').forEach(b => b.onclick = () => done(+b.dataset.i));
    o.onclick = e => { if (e.target === o) done(null); };
    o.addEventListener('keydown', e => { if (e.key === 'Enter') done(buttons.findIndex(b => b.pri)); if (e.key === 'Escape') done(null); });
  });
}
const ask = (title, def = '') => dlg(`<h3>${esc(title)}</h3><input class="in" style="width:100%" value="${esc(def)}">`, [{ l: 'Cancel', v: null }, { l: 'OK', pri: 1 }]);
const sure = msg => dlg(`<p style="margin:0">${esc(msg)}</p>`, [{ l: 'Cancel', v: false }, { l: 'Yes', pri: 1, v: true }]);
const choose = (title, opts) => dlg(`<h3>${esc(title)}</h3><select class="in" style="width:100%">${opts.map((o, i) => `<option value="${i}">${esc(o)}</option>`).join('')}</select>`, [{ l: 'Cancel', v: null }, { l: 'Add', pri: 1 }]);
const debounce = (f, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), ms); }; };
const safeT = t => t.replace('^', '_').replace('/', '-');
const nyNow = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
/* NYSE holidays / early closes from the robot (FMP holidays-by-exchange); D.hol = { 'YYYY-MM-DD': {closed, close} } */
const isHoliday = ymd => !!(D.hol && D.hol[ymd] && D.hol[ymd].closed);
function marketOpen() { const n = nyNow(), d = n.getDay(), m = n.getHours() * 60 + n.getMinutes(), e = etParts(Date.now() / 1000); return d >= 1 && d <= 5 && !isHoliday(e.date) && m >= 570 && m < (earlyCloseMin(e.date) || 960); }
/* A date-only value (UTC midnight, as Date.parse('YYYY-MM-DD') gives) prints as is; any other moment prints as the New
   York calendar date, so "today" no longer turns into tomorrow after 6 pm Central (audit M8, Dec 20, 2026). */
const ymd = d => (d.getUTCHours() || d.getUTCMinutes() || d.getUTCSeconds() || d.getUTCMilliseconds()) ? d.toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) : d.toISOString().slice(0, 10);
/* 13-week T-bill: ^IRX is quoted on a discount basis; as a yield it is 365·d / (360 − 91·d) (audit L1) */
const irxYield = pct => { const d = (+pct || 0) / 100; return d > 0 ? 365 * d / (360 - 91 * d) : d; };

/* ---------- Workspace (models, watchlists, settings) ---------- */
const DEFAULT_WS = {
  v: 1,
  models: [
    { id: 'm1', name: 'Growth Sleeve (sample)', benchmark: 'QQQ', rebalance: 'Q', holdings: [{ t: 'SCHG', w: 25 }, { t: 'QQQ', w: 25 }, { t: 'ILCG', w: 25 }, { t: 'FAGCX', w: 25 }], notes: '' },
    { id: 'm2', name: 'Value Sleeve (sample)', benchmark: 'SPY', rebalance: 'Q', holdings: [{ t: 'SCHV', w: 25 }, { t: 'DGRO', w: 25 }, { t: 'FVAL', w: 25 }, { t: 'SCHD', w: 25 }], notes: '' },
    { id: 'm3', name: 'Balanced 60/40 (sample)', benchmark: 'SPY 60, AGG 40', rebalance: 'Q', holdings: [{ t: 'VOO', w: 30 }, { t: 'SCHG', w: 10 }, { t: 'SCHD', w: 10 }, { t: 'VEA', w: 7 }, { t: 'IEMG', w: 3 }, { t: 'BND', w: 25 }, { t: 'BIV', w: 10 }, { t: 'CASH', w: 5 }], notes: '' },
  ],
  watchlists: [
    { id: 'w1', name: 'Core Sleeves', tickers: ['SCHG', 'QQQ', 'ILCG', 'WINN', 'FAGCX', 'SCHV', 'DGRO', 'FVAL', 'SCHD', 'DYNF', 'VOO'] },
    { id: 'w2', name: 'Sectors', tickers: ['XLK', 'XLC', 'XLY', 'XLF', 'XLV', 'XLI', 'XLP', 'XLE', 'XLB', 'XLU', 'XLRE'] },
    { id: 'w3', name: 'Macro', tickers: ['SPY', 'QQQ', 'IWM', 'EFA', 'EEM', 'AGG', 'TLT', 'HYG', 'GLD', 'USO', 'UUP', '^VIX', '^TNX'] },
  ],
  holdingsTrack: [],
  settings: { theme: 'auto', finnhub: '', fmp: '', gh: { owner: '', repo: '', branch: 'main', token: '', auto: true } }
};
let WS = LS.get('dmwp:ws', null) || JSON.parse(JSON.stringify(DEFAULT_WS));
WS.settings = Object.assign({}, DEFAULT_WS.settings, WS.settings || {});
WS.settings.gh = Object.assign({}, DEFAULT_WS.settings.gh, WS.settings.gh || {});
WS.holdingsTrack = WS.holdingsTrack || [];
WS.tomb = WS.tomb || {};
WS.cmpSnaps = WS.cmpSnaps || [];
WS.nyse = WS.nyse || [];   // published NYSE counts typed in to confirm a Zweig thrust: {id, d, a: advancing, b: declining}
WS.assets = WS.assets || [];
WS.distSplits = WS.distSplits || [];   // short/long-term capital-gain splits typed in from a fund company's notice: {id, t, ex, st, lt}   // custom assets (#CODE): valuation series for anything without a market feed
/* ---------- Workspace safety: change stamps, tombstones, version history ----------
   Every model/watchlist carries u = last-edit time; deleted ids leave a tombstone, so two devices can be
   merged without losing either side's work (newest edit wins per item; nothing is silently dropped). */
const WSX = {
  last: null,   // id -> JSON at last save (to detect which items changed)
  sig(x) { const { u, ...rest } = x; return JSON.stringify(rest); },
  stamp() {
    const now = Date.now(), cur = {};
    for (const x of [...WS.models, ...WS.watchlists, ...(WS.wlViews || []), ...(WS.alerts || []), ...(WS.jeeves || []), ...(WS.cmpSnaps || []), ...(WS.assets || []), ...(WS.distSplits || []), ...(WS.nyse || [])]) { if (!x.id) x.id = uid(); const s = WSX.sig(x); cur[x.id] = s; if (WSX.last && WSX.last[x.id] !== s) x.u = now; if (!x.u) x.u = WSX.last ? now : 1; }
    if (WSX.last) for (const id of Object.keys(WSX.last)) if (!(id in cur)) WS.tomb[id] = now;
    WSX.last = cur;
  },
  merge(remote) {
    // first sync from an older-format copy: GitHub's version wins unless this device has unsent edits
    if (!(remote.v >= 2) && !WS.dirty) for (const x of [...(remote.models || []), ...(remote.watchlists || [])]) x.u = Date.now();
    const tomb = { ...(remote.tomb || {}) }; for (const [k, v] of Object.entries(WS.tomb)) tomb[k] = Math.max(v, tomb[k] || 0);
    const pick = (a = [], b = []) => {
      const m = new Map(); for (const x of [...a, ...b]) { const y = m.get(x.id); if (!y || (x.u || 0) > (y.u || 0)) m.set(x.id, x); }
      const order = [...a, ...b].map(x => x.id).filter((id, i, arr) => arr.indexOf(id) === i);
      return order.map(id => m.get(id)).filter(x => !(tomb[x.id] > (x.u || 0)));
    };
    const before = JSON.stringify([WS.models, WS.watchlists, WS.holdingsTrack, WS.wlViews, WS.alerts, WS.jeeves, WS.cmpSnaps, WS.assets, WS.distSplits, WS.nyse]);
    WS.models = pick(WS.models, remote.models); WS.watchlists = pick(WS.watchlists, remote.watchlists); WS.wlViews = pick(WS.wlViews || [], remote.wlViews || []); WS.alerts = pick(WS.alerts || [], remote.alerts || []); WS.jeeves = pick(WS.jeeves || [], remote.jeeves || []); WS.cmpSnaps = pick(WS.cmpSnaps || [], remote.cmpSnaps || []); WS.assets = pick(WS.assets || [], remote.assets || []); WS.distSplits = pick(WS.distSplits || [], remote.distSplits || []); WS.nyse = pick(WS.nyse || [], remote.nyse || []);
    WS.holdingsTrack = [...new Set([...(WS.holdingsTrack || []), ...(remote.holdingsTrack || [])])];
    const cut = Date.now() - 365 * 864e5; for (const k of Object.keys(tomb)) if (tomb[k] < cut) delete tomb[k];
    WS.tomb = tomb; syncComposites(); WSX.last = null; WSX.stamp();
    return before !== JSON.stringify([WS.models, WS.watchlists, WS.holdingsTrack, WS.wlViews, WS.alerts, WS.jeeves, WS.cmpSnaps, WS.assets, WS.distSplits, WS.nyse]);
  },
  // rolling local history: last 40 versions, at most one every 5 minutes, plus one before any merge/restore
  snap(label, force) {
    const h = LS.get('dmwp:wshist', []), last = h[h.length - 1], now = Date.now();
    if (!force && last && now - last.at < 5 * 60e3) { last.at = now; last.data = GH.payload(); }
    else h.push({ at: now, label: label || 'Auto-save', data: GH.payload() });
    while (h.length > 40 || (h.length > 5 && !LS.set('dmwp:wshist', h))) h.shift();
    LS.set('dmwp:wshist', h);
  },
  restore(data) { WSX.snap('Before restore', true); WS.models = data.models || WS.models; WS.watchlists = data.watchlists || WS.watchlists; WS.holdingsTrack = data.holdingsTrack || WS.holdingsTrack; if (data.wlViews) WS.wlViews = data.wlViews; if (data.alerts) WS.alerts = data.alerts; if (data.jeeves) WS.jeeves = data.jeeves; if (data.cmpSnaps) WS.cmpSnaps = data.cmpSnaps; if (data.assets) WS.assets = data.assets; if (data.distSplits) WS.distSplits = data.distSplits; if (data.nyse) WS.nyse = data.nyse; WSX.last = null; WSX.stamp(); for (const x of [...WS.models, ...WS.watchlists, ...(WS.wlViews || []), ...(WS.alerts || []), ...(WS.jeeves || []), ...(WS.cmpSnaps || []), ...(WS.assets || []), ...(WS.distSplits || []), ...(WS.nyse || [])]) { x.u = Date.now(); delete WS.tomb[x.id]; } saveWS(); }
};
/* ---------- Composite models: e.g. 60/40 = 60% of the Equity model + 40% of the Fixed Income model, looked through to the funds.
   m.comp = [{ ref: <model id> | <ticker>, w: % }]; m.compBench !== false -> benchmark blended from the parts' benchmarks.
   Holdings (and dated allocation versions) are regenerated from the parts whenever anything is saved. */
function holdingsAt(m, date) {
  if (!date || !m.versions || !m.versions.length) return m.holdings || [];
  const v = m.versions.filter(x => x.from <= date).sort((a, b) => a.from < b.from ? 1 : -1)[0] || m.versions.slice().sort((a, b) => a.from < b.from ? -1 : 1)[0];
  return v.holdings || [];
}
const compPart = ref => WS.models.find(x => x.id === ref) || null;
function compositeFlatten(parts, date = null, depth = 0, seen = new Set()) {
  const acc = new Map(), add = (t, w, proxy) => { const o = acc.get(t) || { t, w: 0 }; o.w += w; if (proxy && !o.proxy) o.proxy = proxy; acc.set(t, o); };
  for (const p of parts || []) {
    const pw = +p.w || 0; if (!pw) continue;
    const m = compPart(p.ref);
    if (!m) { if (p.ref && !/^[a-z0-9]{7}$/.test(p.ref)) add(String(p.ref).toUpperCase(), pw, p.proxy); continue; }   // a plain ticker such as CASH or BIL
    if (seen.has(m.id) || depth > 4) continue;
    const hs = m.comp && m.comp.length ? compositeFlatten(m.comp, date, depth + 1, new Set([...seen, m.id])) : holdingsAt(m, date);
    const tot = hs.reduce((a, h) => a + (+h.w || 0), 0) || 1;
    hs.forEach(h => add(h.t, pw * (+h.w || 0) / tot, h.proxy));
  }
  return [...acc.values()].filter(h => h.w > 1e-9).map(h => ({ ...h, w: +h.w.toFixed(4) })).sort((a, b) => b.w - a.w);
}
function compositeDates(parts, depth = 0) {
  const ds = new Set();
  for (const p of parts || []) { const m = compPart(p.ref); if (!m || depth > 4) continue; (m.versions || []).forEach(v => ds.add(v.from)); if (m.comp) compositeDates(m.comp, depth + 1).forEach(d => ds.add(d)); }
  return [...ds].sort();
}
function compositeBench(parts) {
  // cash / ticker sleeves are benchmarked inside the last model sleeve, so 80 / 19.5 / 0.5 cash -> "ACWI 80, AGG 20"
  const ms = (parts || []).filter(p => compPart(p.ref)), extra = (parts || []).filter(p => !compPart(p.ref)).reduce((a, p) => a + (+p.w || 0), 0);
  if (ms.length) parts = ms.map((p, i) => i === ms.length - 1 ? { ...p, w: (+p.w || 0) + extra } : p);
  const acc = new Map();
  for (const p of parts || []) {
    const pw = +p.w || 0, m = compPart(p.ref); if (!pw) continue;
    const b = m ? parseBlend(m.benchmark || 'SPY') : [{ t: String(p.ref).toUpperCase(), w: 100 }];
    const tot = b.reduce((a, x) => a + x.w, 0) || 1; b.forEach(x => acc.set(x.t, (acc.get(x.t) || 0) + pw * x.w / tot));
  }
  return [...acc.entries()].filter(([, w]) => w > 1e-6).sort((a, b) => b[1] - a[1]).map(([t, w]) => `${t} ${+w.toFixed(2)}`).join(', ');
}
/* returns the composites whose holdings changed (each change is written to that model's change log) */
function syncComposites() {
  const changed = [];
  for (let pass = 0; pass < 3; pass++) {           // composites of composites settle within a few passes
    let any = false;
    for (const m of WS.models) {
      if (!m.comp || !m.comp.length) continue;
      const ds = compositeDates(m.comp);
      const holdings = compositeFlatten(m.comp);
      const versions = ds.length ? ds.map(d => ({ from: d, holdings: compositeFlatten(m.comp, d) })) : [];
      const bench = m.compBench === false ? m.benchmark : (compositeBench(m.comp) || m.benchmark);
      if (JSON.stringify([m.holdings, m.versions || [], m.benchmark]) === JSON.stringify([holdings, versions, bench])) continue;
      const before = JSON.parse(JSON.stringify({ ...m, log: undefined }));
      m.holdings = holdings; m.versions = versions; m.benchmark = bench;
      if (typeof logModelChange === 'function') logModelChange(m, before, 'Auto-updated from ' + m.comp.map(p => (compPart(p.ref) || { name: p.ref }).name).join(' + '));
      if (!changed.includes(m)) changed.push(m);
      any = true;
    }
    if (!any) break;
  }
  return changed;
}
const saveWS = (sync = true) => {
  const comp = syncComposites(); if (comp.length && typeof document !== 'undefined' && document.body) toast(`Updated ${comp.length} composite model${comp.length > 1 ? 's' : ''}`);
  WSX.stamp(); WS.dirty = sync ? Date.now() : WS.dirty;
  if (!LS.set('dmwp:ws', WS)) toast('⚠ Couldn\'t save on this device (storage full or blocked) — use Settings → Back up to file');
  WSX.snap();
  if (sync) GH.autoPush();
};
const uid = () => Math.random().toString(36).slice(2, 9);
WSX.stamp();
// ask the browser not to evict this site's storage (Safari/Chrome honor this for home-screen apps)
try { navigator.storage && navigator.storage.persist && navigator.storage.persist().then(ok => { WSX.persisted = ok; }); } catch (e) { }

function parseBlend(s) {
  const out = [];
  String(s || '').split(/[,\n;]+/).forEach(p => {
    const mm = p.trim().match(/^(@.+?)(?:\s+([\d.]+)\s*%?)?$/);
    if (mm) { out.push({ t: mm[1].trim().toUpperCase(), w: mm[2] ? +mm[2] : null }); return; }
    const m = p.trim().match(/^([\^A-Za-z0-9.\-\/]+)\s*[:=]?\s*([\d.]+)?\s*%?$/);
    if (m) out.push({ t: m[1].toUpperCase(), w: m[2] ? +m[2] : null });
  });
  if (out.length && out.every(x => x.w === null)) out.forEach(x => x.w = 100 / out.length);
  return out.filter(x => x.w !== null);
}
function parseHoldingsText(txt) {
  const rows = [];
  String(txt || '').split(/\n|,(?=\s*[\^A-Za-z])/).forEach(line => {
    const m = line.trim().match(/^([\^A-Za-z0-9.\-\/]+)[\s\t:=]+([\d.]+)\s*%?/);
    if (m) rows.push({ t: m[1].toUpperCase(), w: +m[2] });
  });
  return rows;
}

/* ---------- GitHub sync (models + watchlists live in config/workspace.json) ---------- */
const GH = {
  ok() { const g = WS.settings.gh; return g.owner && g.repo && g.token; },
  async req(path, opts = {}) {
    const g = WS.settings.gh;
    const url = `https://api.github.com/repos/${g.owner}/${g.repo}/contents/${path}` + (opts.method ? '' : `?ref=${g.branch || 'main'}`);
    const r = await fetch(url, { cache: 'no-store', ...opts, headers: { Authorization: `Bearer ${g.token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' } });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? GH.why(r.status) : `GitHub ${r.status}`);
    return r.json();
  },
  async raw(path) {
    const g = WS.settings.gh;
    const r = await fetch(`https://api.github.com/repos/${g.owner}/${g.repo}/contents/${path}?ref=${g.branch || 'main'}`, { cache: 'no-store', headers: { Authorization: `Bearer ${g.token}`, Accept: 'application/vnd.github.raw+json' } });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? GH.why(r.status) : `GitHub ${r.status}`);
    return VAULT.openJSON(await r.text());
  },
  /* plain-English reason for a GitHub error code */
  why(status) {
    return status === 401 ? 'GitHub 401 — the token saved in Settings → GitHub connection is wrong, expired, or was regenerated. Paste the current token there and Save.'
      : status === 403 ? 'GitHub 403 — the token works but lacks permission: it needs Repository access to this repo and Contents: Read and write.'
      : status === 404 ? 'GitHub 404 — check the username and repo name, and that the token was given access to this repo.'
      : 'GitHub ' + status;
  },
  /* real check of a token: read the repo, then try a write that GitHub rejects as stale (409/422) without changing anything */
  async test() {
    const g = WS.settings.gh, h = { Authorization: `Bearer ${g.token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' };
    const r = await fetch(`https://api.github.com/repos/${g.owner}/${g.repo}`, { headers: h });
    if (!r.ok) return { ok: false, msg: GH.why(r.status) };
    const u = `https://api.github.com/repos/${g.owner}/${g.repo}/contents/.token-check`;   // repo root: no workflow watches it
    const w = await fetch(u, { method: 'PUT', headers: h, body: JSON.stringify({ message: 'token check', content: '', sha: '0000000000000000000000000000000000000000', branch: g.branch || 'main' }) });
    if (w.status === 401 || w.status === 403) return { ok: false, msg: GH.why(w.status) };
    if (w.ok) { const j = await w.json().catch(() => null); const sha = j && j.content && j.content.sha; if (sha) await fetch(u, { method: 'DELETE', headers: h, body: JSON.stringify({ message: 'token check cleanup', sha, branch: g.branch || 'main' }) }).catch(() => { }); }
    return { ok: true, msg: 'Connected to GitHub ✓ — token can read and write' };
  },
  async dispatch(tickers) {
    const g = WS.settings.gh;
    const r = await fetch(`https://api.github.com/repos/${g.owner}/${g.repo}/dispatches`, { method: 'POST', headers: { Authorization: `Bearer ${g.token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' }, body: JSON.stringify({ event_type: 'fetch', client_payload: { tickers: tickers.join(',') } }) });
    if (!r.ok) throw new Error(GH.why(r.status));
  },
  /* ask the robot to run a workflow now (repository_dispatch; needs the same Contents: write the app already uses) */
  async event(type, payload = {}) {
    const g = WS.settings.gh;
    const r = await fetch(`https://api.github.com/repos/${g.owner}/${g.repo}/dispatches`, { method: 'POST', headers: { Authorization: `Bearer ${g.token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' }, body: JSON.stringify({ event_type: type, client_payload: payload }) });
    if (!r.ok) throw new Error(GH.why(r.status));
  },
  payload() { return { v: 2, savedAt: new Date().toISOString(), models: WS.models, watchlists: WS.watchlists, holdingsTrack: WS.holdingsTrack, wlViews: WS.wlViews || [], alerts: WS.alerts || [], jeeves: WS.jeeves || [], cmpSnaps: WS.cmpSnaps || [], assets: WS.assets || [], distSplits: WS.distSplits || [], nyse: WS.nyse || [], tomb: WS.tomb }; },
  decode(f) { return VAULT.openJSON(decodeURIComponent(escape(atob(f.content.replace(/\n/g, ''))))); },   // async: the file may be sealed
  async encode(obj) { return btoa(unescape(encodeURIComponent(await VAULT.seal(JSON.stringify(obj, null, 1))))); },
  // pull = MERGE (never overwrite): items edited on this device and not yet uploaded are kept
  async pull(silent) {
    if (!GH.ok()) return false;
    try {
      const f = await GH.req('config/workspace.json');
      if (!f) { if (!silent) toast('No workspace on GitHub yet — push first'); return false; }
      const js = await GH.decode(f); GH.sha = f.sha;
      WSX.snap('Before sync from GitHub', true);
      const changed = WSX.merge(js);
      LS.set('dmwp:ws', WS);
      WS.settings.gh.lastSync = Date.now();
      // local had edits GitHub didn't → send the merged copy back up
      if (WS.dirty && changed) GH.push(true); else if (!changed) WS.dirty = 0;
      LS.set('dmwp:ws', WS);
      if (!silent) toast('Synced models & watchlists with GitHub');
      return true;
    } catch (e) { if (!silent) toast('GitHub sync failed: ' + e.message); GH.lastErr = e.message; return false; }
  },
  // push = fetch latest, merge, then write with the exact version we merged against (retries on a race)
  async push(silent) {
    if (!GH.ok()) return;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const cur = await GH.req('config/workspace.json');
        if (cur && cur.sha !== GH.sha) { WSX.merge(await GH.decode(cur)); LS.set('dmwp:ws', WS); }
        const body = { message: 'workspace: update from app', branch: WS.settings.gh.branch || 'main', content: await GH.encode(GH.payload()) };
        if (cur) body.sha = cur.sha;
        const r = await GH.req('config/workspace.json', { method: 'PUT', body: JSON.stringify(body) });
        GH.sha = r && r.content && r.content.sha; WS.dirty = 0; WS.settings.gh.lastSync = Date.now(); LS.set('dmwp:ws', WS); GH.lastErr = null; syncDot();
        if (!silent) toast('Saved to GitHub');
        return true;
      } catch (e) {
        if (/409|422/.test(e.message) && attempt < 4) { await new Promise(r => setTimeout(r, 400 * (attempt + 1) + Math.random() * 400)); continue; }   // the branch moved in between (robot commit or other device) — re-read, re-merge, retry
        GH.lastErr = e.message; syncDot();
        toast('⚠ Not backed up to GitHub yet (' + e.message + ') — saved on this device; will retry');
        setTimeout(() => GH.autoPush(), 60e3);
        return false;
      }
    }
  },
};
// little status dot on the gear: green = backed up, amber = waiting to upload, red = last upload failed
function syncDot() { ['gearDot', 'gearDot2'].forEach(id => { const g = document.getElementById(id); if (!g) return; g.className = 'syncdot ' + (!GH.ok() ? 'off' : GH.lastErr ? 'bad' : WS.dirty ? 'wait' : 'ok'); g.title = !GH.ok() ? 'Not connected to GitHub — data lives only on this device' : GH.lastErr ? 'Last GitHub save failed: ' + GH.lastErr : WS.dirty ? 'Changes waiting to upload' : 'Backed up to GitHub';}); }
if (typeof window !== 'undefined') window.addEventListener('online', () => { if (WS.dirty) GH.autoPush(); });
GH.autoPush = debounce(() => { syncDot(); if (GH.ok() && WS.settings.gh.auto) GH.push(true); }, 4000);

/* ---------- Data layer ---------- */
const D = { mode: null, meta: {}, universe: new Set(), cache: {}, intra: {}, quotes: {}, qboard: null, hold: {}, chg: {}, feed: null, status: {}, yields: null, hindex: {} };
/* Free edition: each person's robot writes data into their OWN (private) GitHub repo with their own API keys, and the app
   reads it from there with their GitHub token. The shared app page carries no data at all. */
/* ---------- Sealed data files (scripts/vault.py): licensed data and the workspace are kept private in the public repo.
   {"sealed":"dmwp1","n":nonce,"c":AES-256-GCM(zlib(bytes), aad "dmwp1")}; the key lives only on the user's devices
   (Settings > Data protection) and in the robot's DATA_KEY secret — never in the synced workspace. ---------- */
const VAULT = {
  LKEY: 'dmwp:datakey',
  key() { try { return localStorage.getItem(LSK(VAULT.LKEY)) || ''; } catch (e) { return ''; } },
  setKey(k) { try { if (k) localStorage.setItem(LSK(VAULT.LKEY), k); else localStorage.removeItem(LSK(VAULT.LKEY)); } catch (e) { } VAULT._ck = null; },
  isSealed: t => typeof t === 'string' && t.startsWith('{"sealed":"dmwp1"'),
  b64: { enc: u8 => { let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode.apply(null, u8.subarray(i, i + 32768)); return btoa(s); }, dec: b => Uint8Array.from(atob(b), c => c.charCodeAt(0)) },
  async _keys() {
    const k = VAULT.key(); if (!k) return null;
    if (VAULT._ck && VAULT._ck.k === k) return VAULT._ck;
    const raw = VAULT.b64.dec(k); if (raw.length !== 32) throw new Error('The data key should be 44 characters (32 bytes, base64)');
    VAULT._ck = { k, aes: await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']), mac: await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']) };
    return VAULT._ck;
  },
  async _pipe(u8, stream) { return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(stream)).arrayBuffer()); },
  async open(text) {
    if (!VAULT.isSealed(text)) return text;
    const K = await VAULT._keys(); if (!K) { const e = new Error('This data is sealed — add your data key in Settings › Data protection'); e.sealed = true; throw e; }
    const env = JSON.parse(text);
    let p; try { p = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: VAULT.b64.dec(env.n), additionalData: new TextEncoder().encode('dmwp1') }, K.aes, VAULT.b64.dec(env.c))); }
    catch (e) { const x = new Error('The data key on this device does not open this data — check Settings › Data protection'); x.sealed = true; throw x; }
    return new TextDecoder().decode(await VAULT._pipe(p, new DecompressionStream('deflate')));
  },
  async openJSON(text) { return JSON.parse(await VAULT.open(text)); },
  async seal(text) {
    const K = await VAULT._keys(); if (!K) return text;
    const plain = new TextEncoder().encode(text);
    const n = new Uint8Array(await crypto.subtle.sign('HMAC', K.mac, new Uint8Array([...new TextEncoder().encode('nonce'), ...plain]))).slice(0, 12);
    const z = await VAULT._pipe(plain, new CompressionStream('deflate'));
    const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: n, additionalData: new TextEncoder().encode('dmwp1') }, K.aes, z));
    return JSON.stringify({ sealed: 'dmwp1', n: VAULT.b64.enc(n), c: VAULT.b64.enc(c) });
  },
  newKey() { return VAULT.b64.enc(crypto.getRandomValues(new Uint8Array(32))); },
};
const dataRepo = () => { const g = (WS.settings || {}).gh || {}; return EDITION === 'free' && g.owner && g.repo && g.token ? g : null; };
async function getJSON(url) {
  const g = dataRepo();
  if (g && /^data\//.test(url)) {
    const r = await fetch(`https://api.github.com/repos/${g.owner}/${g.repo}/contents/${url}?ref=${encodeURIComponent(g.branch || 'main')}`, { cache: 'no-cache', headers: { Authorization: `Bearer ${g.token}`, Accept: 'application/vnd.github.raw+json' } });
    if (!r.ok) throw new Error(r.status + ' ' + url); return VAULT.openJSON(await r.text());
  }
  const r = await fetch(url, { cache: 'no-cache' }); if (!r.ok) throw new Error(r.status + ' ' + url); return VAULT.openJSON(await r.text());
}

async function initData() {
  try {
    const u = await getJSON('data/universe.json');
    D.mode = 'live';
    (u.tickers || []).forEach(t => D.universe.add(t));
    const [meta, status, hidx] = await Promise.all([getJSON('data/meta.json').catch(() => ({})), Promise.all(['prices', 'intraday', 'holdings', 'macro', 'health'].map(k => getJSON('data/status/' + k + '.json').then(v => [k, v]).catch(() => null))).then(async parts => { const st = await getJSON('data/status.json').catch(() => ({})); for (const p of parts) if (p) st[p[0]] = p[1]; return st; }), getJSON('data/holdings/index.json').catch(() => ({}))]);
    D.meta = meta; D.status = status; D.hindex = hidx;
    getJSON('data/market/holidays.json').then(h => { D.hol = Object.fromEntries(((h && h.days) || []).map(r => [r.d, r])); }).catch(() => { });
  } catch (e) {
    // sealed data with no key (or the wrong key) on this device: say so, never fall back to made-up demo numbers
    if (e && e.sealed) { D.mode = 'locked'; D.lockMsg = e.message; return; }
    D.mode = 'demo';
    Demo.init();
  }
}
function prep(s) {
  if (!s || s._prep) return s;
  s.ac = s.ac || s.c; s._prep = true;
  // a daily bar for a session that hasn't closed (a robot run before/during market hours) is not a close: drop it so
  // live quotes fold in normally instead of freezing at the partial bar
  if (s.d && s.d.length > 1 && !/-USD$/.test(s.t || '')) {
    const e = etParts(Date.now() / 1000), cut = /=F$/.test(s.t || '') ? 1050 : 990, last = s.d[s.d.length - 1];
    // today's bar counts as the close only once the session is over AND the robot saved the file after that (s.at).
    // A bar saved mid-session is still a snapshot after 4:30 pm, until the evening run replaces it; without this the
    // app showed a 10 am price as "At close" between the bell and the evening robot commit.
    const savedAfter = !!s.at && Date.parse(s.at) >= etInstant(cut, last);
    if (last >= e.date && (e.min < cut || !savedAfter)) { const n = s.d.length; for (const k of Object.keys(s)) if (Array.isArray(s[k]) && s[k].length === n) s[k] = s[k].slice(0, -1); }
  }
  return s;
}
async function prices(t) {
  t = t.toUpperCase();
  if (t === 'CASH') return null;
  if (t.startsWith('@')) return modelSeries(t);
  if (t.startsWith('#')) return customSeries(t);
  if (t in D.cache) return D.cache[t];
  let s = null;
  if (D.mode === 'demo') s = Demo.prices(t);
  else {
    // a tracked ticker whose file fails to load is usually a network blip or a site redeploy: retry before giving up
    for (let i = 0; i < 3 && !s; i++) {
      if (i) await new Promise(r => setTimeout(r, 700 * i));
      try { s = await getJSON(`data/prices/${safeT(t)}.json`); } catch (e) { s = null; }
      if (!s && GH.ok() && (OD.known[t] || D.universe.has(t))) { try { s = await GH.raw(`data/prices/${safeT(t)}.json`); } catch (e) { s = null; } }
      if (!D.universe.has(t) && !OD.known[t]) break;   // unknown symbol: no point retrying
    }
  }
  const out = prep(s);
  if (out) D.cache[t] = out;   // never remember a failure — the next view tries again
  return out;
}
async function intraday(t) {
  t = t.toUpperCase();
  if (t in D.intra) return D.intra[t];
  let s = null;
  if (D.mode === 'demo') s = Demo.intraday(t);
  else {
    for (let i = 0; i < 3 && !(s && s.ts && s.ts.length); i++) {   // retry blips (site redeploys); never cache a failure
      if (i) await new Promise(r => setTimeout(r, 700 * i));
      try { s = await getJSON(`data/intraday/${safeT(t)}.json`); } catch (e) { s = null; }
      if (!s && GH.ok() && (OD.known[t] || D.universe.has(t))) { try { s = await GH.raw(`data/intraday/${safeT(t)}.json`); } catch (e) { s = null; } }
      if (!D.universe.has(t) && !OD.known[t]) break;
    }
    if (!(s && s.ts && s.ts.length) && FMPX.on()) s = await intradayFMP(t).catch(() => null);   // live 5-minute bars from FMP
  }
  if (s && s.ts && s.ts.length) D.intra[t] = s;
  return s && s.ts && s.ts.length ? s : null;
}
/* FMP bar rows (dates are Eastern wall-clock time) → {ts, o, h, l, c, v}, oldest first, one bar per time */
function fmpBars(r) {
  const by = new Map();
  (r || []).forEach(b => { if (!b || !b.date || !isNum(b.close)) return; const [dd, hm] = String(b.date).split(' '), [H, M] = (hm || '0:0').split(':').map(Number); by.set(Math.round(etInstant(H * 60 + M, dd) / 1000), b); });
  const rows = [...by].sort((a, z) => a[0] - z[0]);
  return { ts: rows.map(x => x[0]), o: rows.map(x => x[1].open), h: rows.map(x => x[1].high), l: rows.map(x => x[1].low), c: rows.map(x => x[1].close), v: rows.map(x => x[1].volume || 0), src: 'FMP live' };
}
/* FMP 1-minute bars around `endTs` (null = now). Asked one day at a time: a multi-day request comes back with only the newest
   day, or empty (checked Dec 27, 2026). Four calendar days back bridges a holiday weekend and warms up the averages. */
async function minuteFMP(t, endTs = null) {
  if (/=F$|\.NYB$/.test(t)) await FMPX.loadFut();
  const sym = FMPX.sym(t); if (!sym) return null;
  const today = etParts(Date.now() / 1000).date, end = endTs ? etParts(endTs).date : today, days = [];
  for (let k = -4; k <= 4; k++) { const d = addDays(end, k), wd = new Date(d + 'T12:00:00Z').getUTCDay(); if (d <= today && (wd !== 6 || /-USD$/.test(t))) days.push(d); }
  const parts = await Promise.all(days.map(d => FMPX.get('historical-chart/1min', { symbol: sym, from: d, to: d }, d === today ? 50e3 : 6 * 3600e3)));
  const s = fmpBars(parts.flatMap(p => Array.isArray(p) ? p : []));
  return s.ts.length ? s : null;
}
/* Stored 5-minute bars with FMP's live ones spliced on when the stored file is more than `maxAge` seconds behind */
async function freshBars(t, maxAge = 900) {
  const s = await intraday(t);
  if (!FMPX.on() || (s && s.ts.length && Date.now() / 1000 - s.ts[s.ts.length - 1] <= maxAge)) return s;
  const f = await intradayFMP(t).catch(() => null);
  if (!f || !f.ts.length || (s && s.ts.length && f.ts[f.ts.length - 1] <= s.ts[s.ts.length - 1])) return s;
  if (!s || !s.ts.length) return { ...f, live: true };
  const k = s.ts.findIndex(x => x >= f.ts[0]), cut = k < 0 ? s.ts.length : k, j = q => [...s[q].slice(0, cut), ...f[q]];
  return { ts: j('ts'), o: j('o'), h: j('h'), l: j('l'), c: j('c'), v: j('v'), live: true };
}
/* FMP 5-minute bars, same shape */
async function intradayFMP(t) {
  if (/=F$|\.NYB$/.test(t)) await FMPX.loadFut();
  const sym = FMPX.sym(t); if (!sym) return null;
  const to = new Date(Date.now() + 864e5).toISOString().slice(0, 10), from = new Date(Date.now() - 12 * 864e5).toISOString().slice(0, 10);
  const r = await FMPX.get('historical-chart/5min', { symbol: sym, from, to }, 55e3);
  if (!Array.isArray(r) || !r.length) return null;
  return fmpBars(r);
}
function metaOf(t) { return D.meta[t] || {}; }
/* list order for models and watchlists: names that start with numbers first, highest to lowest
   (100% … before 80/20 … before 60/40; 80/20 before 80/10), then A→Z; ties broken naturally (case-insensitive) */
function leadNums(s) { const m = String(s || '').trim().match(/^(\d+(?:\.\d+)?)((?:\s*[\/-]\s*\d+(?:\.\d+)?)*)\s*%?/); if (!m) return null; return { n: (m[1] + m[2]).split(/[\/-]/).map(x => parseFloat(x)), rest: String(s).trim().slice(m[0].length).trim() }; }
function byName(a, b) {
  const A = leadNums(a), B = leadNums(b);
  if (A && !B) return -1; if (!A && B) return 1;
  if (A && B) { for (let i = 0; i < Math.max(A.n.length, B.n.length); i++) { const x = A.n[i] ?? -1, y = B.n[i] ?? -1; if (x !== y) return y - x; } return A.rest.localeCompare(B.rest, undefined, { numeric: true, sensitivity: 'base' }); }
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}
const modelsSorted = () => [...(WS.models || [])].sort((a, b) => byName(a.name, b.name));
function nameOf(t) { if (t && t.startsWith('#')) { const a = assetByRef(t); return a ? a.name : 'Unknown custom asset'; } if (t && t.startsWith('@')) { const m = modelByRef(t); return m ? 'Model: ' + m.name : 'Unknown model'; } const m = metaOf(t); return m.name || m.short || (t === 'CASH' ? 'Cash' : ''); }
function typeOf(t) { if (t.startsWith('@')) return 'MODEL'; if (t.startsWith('#')) return 'CUSTOM'; const m = metaOf(t); if (t.startsWith('^')) return 'INDEX'; return m.type || (/^[A-Z]{4}X$/.test(t) ? 'MUTUALFUND' : 'ETF'); }
/* fill in name/type for tickers the robot's meta file doesn't cover yet (loaded on demand earlier, or brand new):
   1) the robot's on-demand file, 2) the screener snapshot (≈13k U.S. stocks, ETFs, funds), 3) a live profile lookup. Returns how many were filled. */
const META_TRIED = new Set();
async function metaFill(list) {
  const todo = [...new Set(list)].filter(t => t && !t.startsWith('@') && t !== 'CASH' && !t.startsWith('^') && !(D.meta[t] && D.meta[t].name) && !META_TRIED.has(t));
  if (!todo.length || D.mode !== 'live') return 0;
  todo.forEach(t => META_TRIED.add(t));
  let n = 0;
  await Promise.all(todo.map(async t => { try { const st = await getJSON(`data/ondemand/${safeT(t)}.json`); if (st && st.ok && st.meta && st.meta.name) { D.meta[t] = Object.assign({}, D.meta[t] || {}, st.meta); n++; } } catch (e) { } }));
  let rest = todo.filter(t => !(D.meta[t] && D.meta[t].name));
  if (rest.length) {
    if (!D.scr) { D.scr = new Map(); try { const S = await getJSON('data/market/screener.json'); const c = S.cols; (S.rows || []).forEach(r => D.scr.set(r[0], r)); D.scrCols = c; } catch (e) { } }
    const TY = { S: 'EQUITY', E: 'ETF', F: 'MUTUALFUND' }, ci = k => (D.scrCols || []).indexOf(k);
    rest.forEach(t => { const r = D.scr.get(t); if (!r) return; D.meta[t] = Object.assign({ name: r[ci('nm')], type: TY[r[ci('type')]], sector: r[ci('sector')] || undefined, industry: r[ci('industry')] || undefined, exch: r[ci('ex')] }, D.meta[t] || {}); n++; });
    rest = todo.filter(t => !(D.meta[t] && D.meta[t].name));
    if (rest.length) await Promise.all(rest.slice(0, 20).map(t => OD.profile(t).then(() => { if (D.meta[t] && D.meta[t].name) n++; }).catch(() => { })));
  }
  return n;
}

/* Quotes: Finnhub (real-time, free key) -> delayed board from intraday job -> last close */
/* Extended hours. Pre-market 4:00–9:30 am ET on weekdays; "post" runs from the 4 pm close until 4 am the next
   weekday, so the last after-hours trade stays on screen overnight and over the weekend; "night" is the 23/5
   overnight session (9 pm – 4 am). Any trade after the latest close counts; its label comes from its own time. */
/* 23/5 overnight session (Nasdaq / NYSE Arca, from Sun Dec 6, 2026): 9:00 pm – 4:00 am ET, Sunday night through
   Friday 4 am, on nights that lead into a trading day. 8–9 pm is the daily pause. */
const tradingDay = ymd => { const wd = new Date(ymd + 'T12:00:00Z').getUTCDay(); return wd >= 1 && wd <= 5 && !isHoliday(ymd); };
const isNightAt = (date, m) => (m >= 1260 && tradingDay(addDays(date, 1))) || (m < 240 && tradingDay(date));
/* which session a trade happened in, from its own timestamp */
function extKindAt(ts) {
  if (!ts) return null; const e = etParts(ts), m = e.min;
  if (isNightAt(e.date, m)) return 'night';
  if (m >= 240 && m < 570) return 'pre';
  if (m >= 960 || m < 240) return 'post';
  return null;
}
const extLabel = (k, short) => k === 'night' ? 'Overnight' : k === 'pre' ? (short ? 'Pre' : 'Pre-market') : k === 'post' ? (short ? 'After' : 'After hours') : 'Ext';
function extKind() {
  const e = etParts(Date.now() / 1000), d = new Date(e.date + 'T12:00:00Z').getUTCDay(), m = e.min, wk = d >= 1 && d <= 5 && !isHoliday(e.date);
  if (isNightAt(e.date, m)) return 'night';
  if (d >= 1 && d <= 5 && !wk) return 'post';   // market holiday: the last after-hours trade stays up
  if (wk && m >= 240 && m < 570) return 'pre';
  if ((wk && m >= 960) || (wk && d !== 1 && m < 240) || d === 6 || d === 0 || (d === 1 && m < 240)) return 'post';
  return null;
}
const extClosed = () => { if (extKind() === 'night') return false; const m = etParts(Date.now() / 1000).min; return m >= 1200 || m < 240; };   // no extended session trading right now (8–9 pm pause, weekends, holidays)
/* a pre/post trade only counts if it happened in the current window: pre-market today, or after the latest close */
function extFresh(e) {
  if (!e || !isNum(e.p) || !e.ts) return false;
  const k = extKind(); if (!k) return false;
  const now = Date.now() / 1000, today = etParts(now).date;
  if (k === 'pre') return e.ts * 1000 >= etInstant(240, today);
  // latest weekday close at or before now
  let day = today; for (let i = 0; i < 6; i++) { const ms = etInstant(earlyCloseMin(day) || 960, day), wd = new Date(day + 'T12:00:00Z').getUTCDay(); if (wd >= 1 && wd <= 5 && !isHoliday(day) && ms <= now * 1000) return e.ts * 1000 >= ms - 60e3; day = addDays(day, -1); }
  return false;
}
/* Is this future's market trading at `now` (seconds)? CME: Sun–Fri 6 pm – 5 pm ET; the dollar index (ICE) opens at 8 pm, 6 pm on
   Sunday. Closed all day on New Year's Day, Good Friday and Christmas; other exchange holidays and early-close days count as over at 1 pm. */
function futOpen(t, now = Date.now() / 1000) {
  const e = etParts(now), eve = e.min >= 1080, day = eve ? addDays(e.date, 1) : e.date, wd = new Date(day + 'T12:00:00Z').getUTCDay();
  if (wd === 0 || wd === 6 || (e.min >= 1020 && !eve)) return false;
  if (/\.NYB$/.test(t) && eve && e.min < 1200 && wd !== 1) return false;
  if (isHoliday(day)) return !/-(01-01|12-25|12-24|12-26|12-31|01-02|03-\d\d|04-\d\d)$/.test(day) && (eve || e.min < 780);
  return eve || e.min < (earlyCloseMin(day) || 1020);
}
/* A quote older than this while its market trades is not a live price (Dec 30, 2026: FMP's CME futures stopped at 9:35 pm CT
   and the board still said "16 of 18 live" ten hours later). No verdict in a session's first 45 minutes. */
const FUT_STALE = 45 * 60;
const futStale = (t, ts, now = Date.now() / 1000) => futOpen(t, now) && futOpen(t, now - FUT_STALE) && !(ts && now - ts <= FUT_STALE);
/* The futures board: the robot's rows with this browser's live FMP quotes (by symbol) laid over them. A stalled FMP quote
   gives way to the robot's newer Yahoo backup. stale = no current price; stalled = FMP itself has stopped for that contract. */
function futBoard(o, by, now = Date.now() / 1000) {
  const at = Date.parse(o.at) / 1000, fut = o.fut.map(f => {
    const r = f.fmp && by && by[f.fmp]; let x = f, fts = f.bak ? f.fmpTs : f.fmp ? f.ts : null, seen = at;
    if (r && (r.volume || r.dayHigh !== r.dayLow || r.price !== r.previousClose)) {   // flat with no trades = not a live price
      fts = r.timestamp; seen = now;
      if (!(f.bak && futStale(f.t, fts, now) && (f.ts || 0) > (fts || 0))) x = { ...f, p: r.price, pc: r.previousClose ?? f.pc, ts: r.timestamp || f.ts, live: true, bak: false, src: 'FMP' };
    }
    return { ...x, stale: futStale(f.t, x.ts, now), stalled: !!f.fmp && futStale(f.t, fts, seen), fts };
  });
  const st = fut.filter(f => f.stalled && f.fts);
  return { fut, live: fut.filter(f => f.live && !f.stale).length, bak: fut.filter(f => f.bak).length, stalled: fut.filter(f => f.stalled).length, since: st.length ? Math.max(...st.map(f => f.fts)) : null };
}
const Q = {
  queue: [], busy: false, last: {},
  async board() {
    if (D.mode === 'demo') return null;
    if (D.qboard && Date.now() - D.qboard._at < 60000) return D.qboard;
    if (this._bl) return this._bl;   // one load shared by every quote that asks at the same time
    this._bl = (async () => {
      let b; try { b = await getJSON('data/quotes.json'); } catch (e) { b = { q: {} }; }
      // a flat weekend futures quote gets the prior settle the robot rebuilt from bars, as the live-FMP path does (audit Dec 20, 2026)
      try { if (typeof FMPX !== 'undefined') { await FMPX.loadFut(); Object.keys(b.q || {}).forEach(t => { b.q[t] = FMPX._fixFlat(t, b.q[t]); }); } } catch (e) { }
      b._at = Date.now(); D.qboard = b; this._bl = null; return b;
    })();
    return this._bl;
  },
  async get(t) {
    t = t.toUpperCase();
    const c = D.quotes[t];
    if (c && Date.now() - c._at < 20000) return c;
    let q = null;
    const s = await prices(t);
    const lastC = s ? s.c[s.c.length - 1] : null, prevC = s ? s.c[s.c.length - 2] : null;
    if (D.mode === 'demo') {
      const j = (this.last[t] ?? 0) + (Math.random() - 0.5) * 0.0012; this.last[t] = Math.max(-0.01, Math.min(0.01, j));
      q = s ? { p: lastC * (1 + this.last[t]), pc: prevC, src: 'demo', ts: Date.now() / 1000 } : null;
    } else {
      const key = WS.settings.finnhub;
      const tp = typeOf(t);
      if (FMPX.on()) { await FMPX.loadFut(); q = await FMPX.quote(t); if (q && tp === 'MUTUALFUND') q.src = 'NAV (FMP)'; }
      if (!q && key && tp !== 'MUTUALFUND' && tp !== 'INDEX') q = await this.finnhub(t, key);
      if (!q) {
        const b = await this.board(); const bq = b && b.q && b.q[t];
        if (bq) {
          // A board quote from an earlier session is still the latest price; compare to its own prior close
          q = { p: bq.p, pc: bq.pc, src: feed('15-min delayed', 'hourly robot quote'), ts: bq.ts };
        }
      }
      if (!q && s) q = { p: lastC, pc: prevC, src: tp === 'MUTUALFUND' ? 'NAV (end of day)' : 'last close', ts: Date.parse(s.d[s.d.length - 1]) / 1000 };
    }
    // Outside the regular session, show the exchange's OFFICIAL close (the daily bar: what the issuer and the chart show),
    // not the last trade — for thinly traded funds the last print can differ from the official close by several cents.
    if (q && s && s.d.length > 1 && D.mode === 'live' && !marketOpen() && ['EQUITY', 'ETF', 'MUTUALFUND', 'INDEX'].includes(typeOf(t))) {
      const qd = q.ts ? new Date(q.ts * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) : null;
      if (!qd || s.d[s.d.length - 1] >= qd) q = { ...q, p: lastC, pc: prevC, last: q.p, src: 'official close', ts: Date.parse(s.d[s.d.length - 1] + 'T21:00:00Z') / 1000 };
    }
    if (q && D.mode === 'live') {
      let e = null;
      if (FMPX.on() && ['EQUITY', 'ETF'].includes(typeOf(t))) e = await FMPX.ext(t);
      if (!e) { const b = await this.board(); e = b && b.q && b.q[t] && b.q[t].ext; }
      if (e && extFresh(e)) q.ext = { ...e, kind: extKindAt(e.ts) || extKind() || e.kind };
    }
    if (q) { q._at = Date.now(); q.chg = q.p - q.pc; q.pct = q.pc ? q.p / q.pc - 1 : null; if (q.ext) { q.ext.chg = q.ext.p - q.p; q.ext.pct = q.ext.p / q.p - 1; } D.quotes[t] = q; }
    return q;
  },
  finnhub(t, key) {
    return new Promise(res => {
      this.queue.push({ t, key, res });
      this.pump();
    });
  },
  async pump() {
    if (this.busy) return; this.busy = true;
    while (this.queue.length) {
      const { t, key, res } = this.queue.shift();
      try {
        const r = await fetch(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(t)}&token=${encodeURIComponent(key)}`);
        const j = await r.json();
        res(j && j.c ? { p: j.c, pc: j.pc, src: 'real-time', ts: j.t } : null);
      } catch (e) { res(null); }
      await new Promise(r => setTimeout(r, 1100)); // stay under 60/min
    }
    this.busy = false;
  }
};

async function holdingsOf(t) {
  t = t.toUpperCase();
  if (t.startsWith('#') || t.startsWith('@')) return null;
  if (t in D.hold) return D.hold[t];
  let h = null;
  if (D.mode === 'demo') h = Demo.holdings(t);
  else {
    try { h = await getJSON(`data/holdings/${safeT(t)}/latest.json`); } catch (e) { h = null; }
    if (!h && typeof FMPX !== 'undefined' && FMPX.on()) {   // a fund the robot doesn't track: full holdings live from FMP
      const rows = await FMPX.get('etf/holdings', { symbol: t }, 3600e3);
      if (Array.isArray(rows) && rows.length) h = { etf: t, asOf: (rows[0].updatedAt || '').slice(0, 10), source: 'FMP (live)', complete: true, n: rows.length, holdings: rows.map(r => ({ tk: r.asset || '', k: r.asset || r.name, nm: r.name || r.asset, w: +r.weightPercentage || 0, sh: r.sharesNumber, mv: r.marketValue, id: r.securityCusip })).sort((a, b) => b.w - a.w) };
    }
    if (!h) { const m = metaOf(t); if (m.top && m.top.length) h = { etf: t, asOf: m.last, source: 'top10 (Yahoo)', complete: false, n: m.top.length, holdings: m.top.map(x => ({ ...x, k: x.tk })) }; }
  }
  return (D.hold[t] = h);
}
async function changesOf(t) {
  t = t.toUpperCase();
  if (t in D.chg) return D.chg[t];
  let c = null;
  if (D.mode === 'demo') c = Demo.changes(t);
  else { try { c = await getJSON(`data/holdings/${safeT(t)}/changes.json`); } catch (e) { c = null; } }
  return (D.chg[t] = c);
}
async function changeFeed() {
  if (D.feed) return D.feed;
  if (D.mode === 'demo') D.feed = Demo.feed();
  else { try { D.feed = await getJSON('data/holdings_changes.json'); } catch (e) { D.feed = { ev: [] }; } }
  return D.feed;
}
async function yields() {
  if (D.yields !== null) return D.yields;
  if (D.mode === 'demo') D.yields = Demo.yields();
  else { try { D.yields = await getJSON('data/macro/yields.json'); } catch (e) { D.yields = false; } }
  return D.yields;
}
/* ---------- Treasury futures -> implied yield ----------
   A futures price move converts to a yield move through its duration. The ratio (bp of yield per 1% of futures price)
   is calibrated by regression of daily changes over the last ~120 sessions where both series exist (ZN, ZB);
   otherwise a typical cheapest-to-deliver duration is used. Fed funds futures (ZQ) price as 100 − the implied rate. */
const RATE_FUT = { 'ZT=F': { ten: '2Y', D: 1.9, lab: '2-yr yield' }, 'ZTUSD': 'ZT=F', 'ZF=F': { ten: '5Y', D: 4.1, lab: '5-yr yield' }, 'ZFUSD': 'ZF=F',
  'ZN=F': { ten: '10Y', D: 6.5, lab: '10-yr yield' }, 'ZNUSD': 'ZN=F', 'ZB=F': { ten: '30Y', D: 11.5, lab: '30-yr yield' }, 'ZBUSD': 'ZB=F',
  'ZQ=F': { fed: true, lab: 'implied fed funds rate' }, 'ZQUSD': 'ZQ=F' };
const FY = { yc: null, beta: {}, ready: false };
function rateFutKey(sym) { const r = RATE_FUT[sym]; return typeof r === 'string' ? r : r ? sym : null; }
async function futYieldPrep() {
  if (FY.ready) return FY;
  FY.yc = await yields().catch(() => null) || null;
  for (const k of ['ZT=F', 'ZF=F', 'ZN=F', 'ZB=F']) {
    const R = RATE_FUT[k]; FY.beta[k] = { b: -100 / R.D, src: 'duration' };
    try {
      const s = await prices(k).catch(() => null);
      if (!s || !FY.yc || !FY.yc.s[R.ten]) continue;
      const yi = Object.fromEntries(FY.yc.d.map((d, i) => [d, FY.yc.s[R.ten][i]]));
      const pts = []; let prev = null;
      for (let i = 0; i < s.d.length; i++) { const y = yi[s.d[i]]; if (!isNum(y) || !s.c[i]) { prev = null; continue; } if (prev) pts.push([(s.c[i] / prev.c - 1) * 100, (y - prev.y) * 100]); prev = { c: s.c[i], y }; }
      const P = pts.slice(-120); if (P.length < 40) continue;
      const mx = P.reduce((a, p) => a + p[0], 0) / P.length, my = P.reduce((a, p) => a + p[1], 0) / P.length;
      const cov = P.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0), vr = P.reduce((a, p) => a + (p[0] - mx) ** 2, 0);
      const b = vr ? cov / vr : null;
      if (isNum(b) && b < -2 && b > -60) FY.beta[k] = { b, src: 'calibrated', n: P.length };
    } catch (e) { }
  }
  FY.ready = true; return FY;
}
/* sync once futYieldPrep() has run: {lab, y (%), bp (today's implied move), asOf, method} or null */
/* CME session a futures timestamp belongs to: trading after 6 pm ET counts toward the next weekday */
function futSession(ts) {
  if (!isNum(ts)) return null;
  const et = new Date(new Date(ts * 1000).toLocaleString('en-US', { timeZone: 'America/New_York' }));
  if (et.getHours() >= 18) et.setDate(et.getDate() + 1);
  while (et.getDay() === 0 || et.getDay() === 6) et.setDate(et.getDate() + 1);
  return `${et.getFullYear()}-${String(et.getMonth() + 1).padStart(2, '0')}-${String(et.getDate()).padStart(2, '0')}`;   // local getters: no UTC shift
}
function futYield(sym, p, pc, ts) {
  const k = rateFutKey(sym); if (!k || !isNum(p)) return null;
  const R = RATE_FUT[k];
  if (R.fed) return { lab: R.lab, y: 100 - p, bp: isNum(pc) ? -(p - pc) * 100 : null, method: '100 − price' };
  const yc = FY.yc; if (!yc || !yc.s[R.ten]) return null;
  const ys = yc.s[R.ten], n = ys.length; let i = n - 1; while (i > 0 && !isNum(ys[i])) i--;
  const be = FY.beta[k] || { b: -100 / R.D, src: 'duration' };
  const sess = futSession(ts);
  // quote from a session the Treasury close already covers -> show the actual close and its real daily change
  if (sess && sess <= yc.d[i]) { let j = i - 1; while (j > 0 && !isNum(ys[j])) j--; return { lab: R.lab, y: ys[i], base: ys[i], asOf: yc.d[i], bp: j >= 0 ? (ys[i] - ys[j]) * 100 : null, closed: true }; }
  const bp = isNum(pc) && pc ? be.b * (p / pc - 1) * 100 : null;
  return { lab: R.lab, y: ys[i] + (bp || 0) / 100, base: ys[i], asOf: yc.d[i], bp, method: be.src === 'calibrated' ? `calibrated on ${be.n} days: ${Math.abs(be.b).toFixed(1)} bp per 1% price` : `duration ≈ ${R.D}` };
}
function futYieldHTML(r, short = false) {
  if (!r) return '';
  const bp = isNum(r.bp) ? `<span class="${cls(r.bp)}">${r.bp > 0 ? '+' : ''}${r.bp.toFixed(1)} bp</span>` : '';
  if (r.closed) return short ? `<span class="tiny"><b>${r.y.toFixed(2)}%</b> ${bp}</span>` : `<b>${r.y.toFixed(2)}%</b> ${esc(r.lab)} ${bp ? `· ${bp} on the day` : ''} <span class="muted tiny">(Treasury close ${esc(r.asOf)})</span>`;
  return short ? `<span class="tiny">≈ <b>${r.y.toFixed(2)}%</b> ${bp}</span>` : `≈ <b>${r.y.toFixed(2)}%</b> ${esc(r.lab)} ${bp ? `· ${bp} today` : ''} <span class="muted tiny">(implied from futures; close ${r.base.toFixed(2)}% on ${esc(r.asOf)})</span>`;
}

function trackedFunds() {
  const set = new Set([...Object.keys(D.hindex || {}), ...WS.holdingsTrack]);
  return [...set];
}

/* ---------- On-demand loading of tickers the data set doesn't have yet ----------
   1) Finnhub (browser key) fills in the name + live price instantly.
   2) The app asks GitHub to run the on-demand job (repository_dispatch), which pulls
      25 years of history, fund data and intraday bars for just that ticker (~1 min).
   3) The app polls the job's status file through the GitHub API and redraws when ready. */
const OD = {
  known: {}, jobs: {}, listeners: new Set(),
  have(t) { return t === 'CASH' || t.startsWith('@') || t.startsWith('#') || D.mode !== 'live' || D.universe.has(t) || this.known[t]; },
  async profile(t) {
    if (D.meta[t] && D.meta[t].name) return;
    if (FMPX.on()) { const p = await FMPX.profile(t); if (p) { D.meta[t] = Object.assign(p, D.meta[t] || {}); return; } }
    const key = WS.settings.finnhub; if (!key) return;
    try {
      const j = await (await fetch(`https://finnhub.io/api/v1/stock/profile2?symbol=${encodeURIComponent(t)}&token=${encodeURIComponent(key)}`)).json();
      if (j && j.name) D.meta[t] = Object.assign({ name: j.name, sector: j.finnhubIndustry, mcap: j.marketCapitalization ? j.marketCapitalization * 1e6 : undefined, exch: j.exchange }, D.meta[t] || {});
    } catch (e) { }
  },
  async search(q) {
    if (FMPX.on()) { const r = await FMPX.search(q); if (r.length) return r; }
    const key = WS.settings.finnhub; if (!key || q.length < 2) return [];
    try { const j = await (await fetch(`https://finnhub.io/api/v1/search?q=${encodeURIComponent(q)}&exchange=US&token=${encodeURIComponent(key)}`)).json(); return (j.result || []).filter(x => !x.symbol.includes('.') || /\.[AB]$/.test(x.symbol)).slice(0, 8).map(x => ({ t: x.symbol, nm: x.description })); } catch (e) { return []; }
  },
  async status(t) { try { return await GH.raw(`data/ondemand/${safeT(t)}.json`); } catch (e) { return null; } },
  adopt(t, st) {
    this.known[t] = true; D.universe.add(t);
    if (st && st.meta) D.meta[t] = Object.assign({}, D.meta[t] || {}, st.meta);
    delete D.cache[t]; delete D.intra[t]; delete STATS[t];
  },
  /* returns a promise resolving to {ok, msg}; onStep(text) reports progress */
  ensure(list, onStep = () => { }) {
    list = [...new Set(list.map(t => t.toUpperCase()))].filter(t => !this.have(t));
    if (!list.length) return Promise.resolve({ ok: true });
    const key = list.join(',');
    if (this.jobs[key]) return this.jobs[key];
    // the finally below frees the slot however the job ends, so a failed lookup can be retried in the same session
    return (this.jobs[key] = (async () => {
      // loaded earlier and already on the website? (daily list not refreshed yet)
      for (const t of list) { try { const st = await getJSON(`data/ondemand/${safeT(t)}.json`); if (st && st.ok) this.adopt(t, st); } catch (e) { } }
      list = list.filter(t => !this.have(t));
      if (!list.length) return { ok: true };
      await Promise.all(list.map(t => this.profile(t)));
      if (!GH.ok()) return { ok: false, msg: 'nogh' };
      // already loaded by an earlier request?
      const pre = await Promise.all(list.map(t => this.status(t)));
      const todo = list.filter((t, i) => { const st = pre[i]; if (st && st.ok) { this.adopt(t, st); return false; } return true; });
      if (!todo.length) return { ok: true };
      onStep(`Requesting ${todo.join(', ')} from the data robot…`);
      try { await GH.dispatch(todo); } catch (e) { return { ok: false, msg: e.message }; }
      const t0 = Date.now(), started = new Date(t0 - 5000).toISOString();
      const left = new Set(todo); const bad = [];
      while (left.size && Date.now() - t0 < 240000) {
        await new Promise(r => setTimeout(r, 6000));
        const secs = Math.round((Date.now() - t0) / 1000);
        onStep(`Pulling 25 years of history for ${[...left].join(', ')}… ${secs}s (usually about a minute)`);
        for (const t of [...left]) {
          const st = await this.status(t);
          if (st && st.at >= started.slice(0, 19)) { left.delete(t); if (st.ok) this.adopt(t, st); else bad.push(st.msg || t); }
        }
      }
      delete this.jobs[key];
      if (left.size) return { ok: false, msg: `Still waiting on ${[...left].join(', ')} — check the repo's Actions tab.` };
      return bad.length ? { ok: false, msg: bad.join(' ') } : { ok: true };
    })().finally(() => { delete this.jobs[key]; }));
  }
};

/* ---------- JS port of scripts/holdings_diff.py (used for demo + checks) ---------- */
function diffHoldings(prev, cur, wpp = 0.10, shp = 1.0) {
  if (!prev || !cur) return { ev: [], flow: null };
  const idx = s => Object.fromEntries((s.holdings || []).map(h => [h.k, h]));
  const p = idx(prev), c = idx(cur), complete = prev.complete && cur.complete;
  const both = Object.keys(c).filter(k => k in p);
  const ratios = both.map(k => [p[k].sh, c[k].sh]).filter(([a, b]) => a > 0 && b > 0).map(([a, b]) => b / a - 1).sort((a, b) => a - b);
  const haveSh = ratios.length >= Math.max(3, 0.5 * (both.length || 1));
  const median = a => a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2;
  const flow = haveSh ? median(ratios) : null;
  const ev = [];
  const base = (k, hp, hc, type) => { const h = hc || hp; const w0 = hp ? hp.w || 0 : 0, w1 = hc ? hc.w || 0 : 0; return { type, k, tk: h.tk, nm: h.nm, sec: h.sec, w0, w1, dw: w1 - w0 }; };
  Object.keys(c).filter(k => !(k in p)).forEach(k => ev.push(base(k, null, c[k], complete ? 'NEW' : 'ENTER_TOP')));
  Object.keys(p).filter(k => !(k in c)).forEach(k => ev.push(base(k, p[k], null, complete ? 'EXIT' : 'LEAVE_TOP')));
  both.forEach(k => {
    const hp = p[k], hc = c[k], dw = (hc.w || 0) - (hp.w || 0);
    if (haveSh && hp.sh > 0 && hc.sh > 0) {
      const raw = hc.sh / hp.sh - 1, rel = (1 + raw) / (1 + flow) - 1;
      let e;
      if (rel * 100 >= shp) e = base(k, hp, hc, 'ADD'); else if (rel * 100 <= -shp) e = base(k, hp, hc, 'TRIM'); else if (Math.abs(dw) >= wpp) e = base(k, hp, hc, 'DRIFT'); else return;
      Object.assign(e, { sh0: hp.sh, sh1: hc.sh, shChg: raw * 100, relChg: rel * 100 }); ev.push(e);
    } else if (Math.abs(dw) >= wpp) ev.push(base(k, hp, hc, 'WEIGHT'));
  });
  const order = { NEW: 0, EXIT: 1, ADD: 2, TRIM: 3, ENTER_TOP: 4, LEAVE_TOP: 5, WEIGHT: 6, DRIFT: 7 };
  ev.sort((a, b) => order[a.type] - order[b.type] || Math.abs(b.dw) - Math.abs(a.dw));
  return { ev, flow: flow === null ? null : flow * 100 };
}
const CHG_LABEL = { NEW: 'New buy', EXIT: 'Sold out', ADD: 'Added', TRIM: 'Trimmed', DRIFT: 'Drift', ENTER_TOP: 'Entered top', LEAVE_TOP: 'Left top', WEIGHT: 'Weight Δ' };

/* ---------- Demo data (synthetic, clearly labeled) ---------- */
const Demo = (() => {
  const hash = s => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const gauss = r => { let u = 0, v = 0; while (!u) u = r(); while (!v) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const NAMES = {
    SPY: 'SPDR S&P 500 ETF Trust', VOO: 'Vanguard S&P 500 ETF', VTI: 'Vanguard Total Stock Market ETF', QQQ: 'Invesco QQQ Trust', IWM: 'iShares Russell 2000 ETF', DIA: 'SPDR Dow Jones Industrial Average ETF', VXUS: 'Vanguard Total International Stock ETF', EFA: 'iShares MSCI EAFE ETF', EEM: 'iShares MSCI Emerging Markets ETF', AGG: 'iShares Core U.S. Aggregate Bond ETF', BND: 'Vanguard Total Bond Market ETF', TLT: 'iShares 20+ Year Treasury Bond ETF', IEF: 'iShares 7-10 Year Treasury Bond ETF', SHY: 'iShares 1-3 Year Treasury Bond ETF', HYG: 'iShares iBoxx $ High Yield Corp Bond ETF', LQD: 'iShares iBoxx $ Inv Grade Corp Bond ETF', GLD: 'SPDR Gold Shares', SLV: 'iShares Silver Trust', USO: 'United States Oil Fund', UUP: 'Invesco DB US Dollar Index Bullish', '^VIX': 'CBOE Volatility Index', '^TNX': '10-Year Treasury Yield (x10)', '^IRX': '13-Week T-Bill Yield',
    XLK: 'Technology Select Sector SPDR', XLF: 'Financial Select Sector SPDR', XLV: 'Health Care Select Sector SPDR', XLY: 'Consumer Discretionary Select Sector SPDR', XLP: 'Consumer Staples Select Sector SPDR', XLE: 'Energy Select Sector SPDR', XLI: 'Industrial Select Sector SPDR', XLB: 'Materials Select Sector SPDR', XLU: 'Utilities Select Sector SPDR', XLRE: 'Real Estate Select Sector SPDR', XLC: 'Communication Services Select Sector SPDR',
    SCHG: 'Schwab U.S. Large-Cap Growth ETF', ILCG: 'iShares Morningstar Growth ETF', WINN: 'Harbor Long-Term Growers ETF', SCHV: 'Schwab U.S. Large-Cap Value ETF', DGRO: 'iShares Core Dividend Growth ETF', FVAL: 'Fidelity Value Factor ETF', SCHD: 'Schwab U.S. Dividend Equity ETF', FAGCX: 'Fidelity Advisor Growth Opportunities (MF)', IEMG: 'iShares Core MSCI Emerging Markets ETF', VEA: 'Vanguard FTSE Developed Markets ETF', BIV: 'Vanguard Intermediate-Term Bond ETF', FNDF: 'Schwab Fundamental Intl Equity ETF', FBND: 'Fidelity Total Bond ETF', DYNF: 'iShares U.S. Equity Factor Rotation Active ETF', RSP: 'Invesco S&P 500 Equal Weight ETF'
  };
  const STOCKS = [['NVDA', 'Technology'], ['AAPL', 'Technology'], ['MSFT', 'Technology'], ['AMZN', 'Consumer Disc.'], ['GOOGL', 'Communication'], ['META', 'Communication'], ['AVGO', 'Technology'], ['TSLA', 'Consumer Disc.'], ['BRK.B', 'Financials'], ['JPM', 'Financials'], ['LLY', 'Health Care'], ['V', 'Financials'], ['ORCL', 'Technology'], ['MA', 'Financials'], ['XOM', 'Energy'], ['NFLX', 'Communication'], ['COST', 'Consumer Staples'], ['WMT', 'Consumer Staples'], ['UNH', 'Health Care'], ['HD', 'Consumer Disc.'], ['PG', 'Consumer Staples'], ['JNJ', 'Health Care'], ['ABBV', 'Health Care'], ['BAC', 'Financials'], ['AMD', 'Technology'], ['CRM', 'Technology'], ['KO', 'Consumer Staples'], ['CVX', 'Energy'], ['MRK', 'Health Care'], ['CSCO', 'Technology'], ['PEP', 'Consumer Staples'], ['ADBE', 'Technology'], ['LIN', 'Materials'], ['TMO', 'Health Care'], ['ACN', 'Technology'], ['MCD', 'Consumer Disc.'], ['WFC', 'Financials'], ['ABT', 'Health Care'], ['GE', 'Industrials'], ['IBM', 'Technology'], ['CAT', 'Industrials'], ['INTU', 'Technology'], ['DIS', 'Communication'], ['QCOM', 'Technology'], ['TXN', 'Technology'], ['VZ', 'Communication'], ['GS', 'Financials'], ['AMGN', 'Health Care'], ['RTX', 'Industrials'], ['NEE', 'Utilities'], ['UNP', 'Industrials'], ['HON', 'Industrials'], ['SPGI', 'Financials'], ['LOW', 'Consumer Disc.'], ['BLK', 'Financials'], ['PLD', 'Real Estate'], ['AMT', 'Real Estate'], ['DUK', 'Utilities'], ['SO', 'Utilities'], ['SHW', 'Materials'], ['DE', 'Industrials'], ['COP', 'Energy'], ['SBUX', 'Consumer Disc.'], ['NKE', 'Consumer Disc.'], ['EQIX', 'Real Estate'], ['FCX', 'Materials'], ['EOG', 'Energy'], ['CMCSA', 'Communication'], ['PFE', 'Health Care'], ['MDLZ', 'Consumer Staples']];
  const SECTOR = Object.fromEntries(STOCKS);
  const P = {};
  const prof = (list, o) => list.split(' ').forEach(t => P[t] = o);
  prof('QQQ SCHG ILCG WINN FAGCX XLK XLC XLY', { mu: .13, vol: .24, beta: 1.2 });
  prof('SPY VOO VTI DIA DYNF RSP SCHV DGRO FVAL SCHD XLF XLV XLI XLB XLP XLU XLRE', { mu: .09, vol: .17, beta: 1 });
  prof('IWM', { mu: .08, vol: .23, beta: 1.15 }); prof('XLE', { mu: .06, vol: .28, beta: 1 });
  prof('VXUS EFA VEA FNDF', { mu: .06, vol: .17, beta: .85 }); prof('EEM IEMG', { mu: .05, vol: .22, beta: .9 });
  prof('AGG BND BIV FBND IEF', { mu: .03, vol: .055, beta: -.04 }); prof('TLT', { mu: .03, vol: .14, beta: -.15 }); prof('SHY', { mu: .025, vol: .015, beta: -.01 });
  prof('HYG', { mu: .05, vol: .08, beta: .35 }); prof('LQD', { mu: .04, vol: .08, beta: .1 });
  prof('GLD', { mu: .07, vol: .15, beta: .05 }); prof('SLV', { mu: .05, vol: .27, beta: .2 }); prof('USO', { mu: 0, vol: .35, beta: .4 }); prof('UUP', { mu: .01, vol: .07, beta: -.1 });
  let DATES = [], MKT = [];
  const cache = {};
  function init() {
    const end = new Date(); end.setHours(12, 0, 0, 0);
    while (end.getDay() === 0 || end.getDay() === 6) end.setDate(end.getDate() - 1);
    const d = new Date('2006-01-03T12:00:00');
    while (d <= end) { if (d.getDay() > 0 && d.getDay() < 6) DATES.push(ymd(d)); d.setDate(d.getDate() + 1); }
    const r = rng(42); MKT = DATES.map(() => 0.0003 + gauss(r) * 0.0108);
    for (const [t, s] of STOCKS) { NAMES[t] = NAMES[t] || t + ' (demo stock)'; }
    Object.keys(NAMES).forEach(t => D.universe.add(t));
    for (const t of D.universe) {
      const ty = t.startsWith('^') ? 'INDEX' : SECTOR[t] ? 'EQUITY' : t === 'FAGCX' ? 'MUTUALFUND' : 'ETF';
      const h = hash(t);
      D.meta[t] = { name: NAMES[t], type: ty, family: t.startsWith('SCH') ? 'Schwab' : t.startsWith('X') || t === 'SPY' || t === 'DIA' || t === 'GLD' ? 'State Street' : /^(QQQ|RSP|UUP)$/.test(t) ? 'Invesco' : /^(V|B)/.test(t) ? 'Vanguard' : 'iShares', erPct: ty === 'ETF' || ty === 'MUTUALFUND' ? (ty === 'MUTUALFUND' ? 0.78 : +(0.03 + (h % 50) / 100).toFixed(2)) : null, aum: ty === 'ETF' ? 1e9 * (5 + h % 400) : null, sector: SECTOR[t] || null, src: 'demo', category: P[t] && P[t].vol < .06 ? 'Intermediate Core Bond' : P[t] && P[t].mu > .1 ? 'Large Growth' : ty === 'ETF' ? 'Large Blend' : null };
    }
    D.hindex = {}; HOLD_FUNDS.forEach(t => D.hindex[t] = { asOf: DATES[DATES.length - 1], source: 'demo', complete: t !== 'FAGCX' });
  }
  function prices(t) {
    if (cache[t]) return cache[t];
    if (!DATES.length) init();
    const h = hash(t), r = rng(h);
    const pr = P[t] || (SECTOR[t] ? { mu: .08 + (h % 9) / 100, vol: .22 + (h % 15) / 100, beta: .8 + (h % 7) / 10 } : { mu: .07, vol: .2, beta: 1 });
    const start = t === 'WINN' ? 3900 : t === 'DYNF' ? 3600 : t === 'ILCG' ? 400 : 0;  // a few late inceptions to exercise common-start logic
    const d = [], o = [], hi = [], lo = [], c = [], v = [];
    let px = 20 + (h % 380);
    if (t === '^VIX') px = 18; if (t === '^TNX') px = 4.2; if (t === '^IRX') px = 3.0;
    const sm = 0.0108, idio = Math.sqrt(Math.max(pr.vol * pr.vol / 252 - pr.beta * pr.beta * sm * sm, 0.000004));
    for (let i = start; i < DATES.length; i++) {
      let ret;
      if (t === '^VIX') { const nxt = px + 0.04 * (18 - px) - MKT[i] * 60 + gauss(r) * 0.9; ret = Math.max(9, nxt) / px - 1; }
      else if (t === '^TNX' || t === '^IRX') { const tgt = t === '^TNX' ? 3.6 : 2.6; const nxt = Math.max(0.05, px + 0.002 * (tgt - px) + gauss(r) * 0.04); ret = nxt / px - 1; }
      else ret = (pr.mu - pr.beta * 0.075) / 252 + pr.beta * MKT[i] + idio * gauss(r);
      const prev = px; px = px * (1 + ret);
      const rangeP = Math.abs(gauss(r)) * pr.vol / Math.sqrt(252) * 0.8 + 0.002;
      const op = prev * (1 + gauss(r) * pr.vol / Math.sqrt(252) * 0.25);
      d.push(DATES[i]); o.push(+op.toFixed(4)); c.push(+px.toFixed(4));
      hi.push(+(Math.max(op, px) * (1 + rangeP / 2)).toFixed(4)); lo.push(+(Math.min(op, px) * (1 - rangeP / 2)).toFixed(4));
      v.push(t.startsWith('^') ? 0 : Math.round(Math.exp(15 + (h % 4) + gauss(r) * 0.35 + Math.abs(ret) * 25)));
    }
    return (cache[t] = { t, d, o, h: hi, l: lo, c, ac: c.slice(), v, src: 'demo' });
  }
  function intraday(t) {
    const s = prices(t); if (!s) return null; const r = rng(hash(t) + 7); const n = s.c.length;
    const ts = [], o = [], hi = [], lo = [], c = [], v = [];
    for (let k = 5; k >= 1; k--) {
      const day = s.d[n - k]; const c0 = s.c[n - k - 1], c1 = s.c[n - k];
      const base = Date.parse(day + 'T14:30:00Z') / 1000; let px = c0; const steps = 78;
      for (let j = 0; j < steps; j++) {
        const target = c0 + (c1 - c0) * (j + 1) / steps; const nxt = j === steps - 1 ? c1 : target + (px - target) * 0.85 + gauss(r) * c0 * 0.0009;
        ts.push(base + j * 300); o.push(px); c.push(nxt); hi.push(Math.max(px, nxt) * (1 + Math.abs(gauss(r)) * 0.0004)); lo.push(Math.min(px, nxt) * (1 - Math.abs(gauss(r)) * 0.0004)); v.push(Math.round(s.v[n - k] / steps * (0.5 + r() * (j < 6 || j > 70 ? 3 : 1))));
        px = nxt;
      }
    }
    return { t, ts, o, h: hi, l: lo, c, v };
  }
  const HOLD_FUNDS = ['SPY', 'QQQ', 'XLK', 'XLF', 'VOO', 'SCHG', 'ILCG', 'WINN', 'SCHV', 'DGRO', 'FVAL', 'SCHD', 'DYNF', 'RSP', 'VTI', 'FAGCX'];
  const STYLE = {
    growth: { 'Technology': 2.2, 'Communication': 1.6, 'Consumer Disc.': 1.4, 'Health Care': .7, 'Financials': .6, 'Industrials': .5, 'Consumer Staples': .2, 'Energy': .1, 'Utilities': .05, 'Real Estate': .2, 'Materials': .2 },
    value: { 'Technology': .35, 'Communication': .5, 'Consumer Disc.': .6, 'Health Care': 1.6, 'Financials': 1.8, 'Industrials': 1.4, 'Consumer Staples': 1.7, 'Energy': 1.8, 'Utilities': 1.5, 'Real Estate': 1.2, 'Materials': 1.3 },
    blend: {}
  };
  const fundStyle = t => /QQQ|SCHG|ILCG|WINN|FAGCX|XLK/.test(t) ? 'growth' : /SCHV|DGRO|FVAL|SCHD/.test(t) ? 'value' : 'blend';
  const hcache = {};
  function history(t) {
    if (hcache[t]) return hcache[t];
    if (!HOLD_FUNDS.includes(t)) return null;
    const r = rng(hash(t) + 99), st = STYLE[fundStyle(t)];
    const sectorOnly = t === 'XLK' ? 'Technology' : t === 'XLF' ? 'Financials' : null;
    let pool = STOCKS.filter(([s, sec]) => !sectorOnly || sec === sectorOnly);
    const nHold = sectorOnly ? pool.length : t === 'FAGCX' ? 10 : fundStyle(t) === 'blend' ? 55 : 38;
    const scored = pool.map(([s, sec], i) => ({ s, sec, sc: (1 / (i + 3)) * (st[sec] || 1) * (t === 'RSP' ? 0 : 1) + (t === 'RSP' ? 1 : 0) * (0.9 + r() * 0.2) * 0.02 + r() * 0.004 }));
    scored.sort((a, b) => b.sc - a.sc);
    let held = scored.slice(0, nHold), bench = scored.slice(nHold);
    const NAV = 1e9 * (20 + hash(t) % 300);
    const nd = DATES.length; const days = DATES.slice(nd - 7);
    const pxOf = (s, d) => { const ps = prices(s); const i = ps.d.lastIndexOf(d); return ps.c[i >= 0 ? i : ps.c.length - 1]; };
    const tot = held.reduce((a, x) => a + x.sc, 0);
    let sh = Object.fromEntries(held.map(x => [x.s, NAV * 0.99 * x.sc / tot / pxOf(x.s, days[0])]));
    const snaps = [];
    days.forEach((d, di) => {
      if (di > 0) {
        const flow = (r() - 0.45) * 0.03; Object.keys(sh).forEach(k => sh[k] *= 1 + flow);
        if (r() < 0.75 && !sectorOnly) { const keys = Object.keys(sh); const k = keys[Math.floor(r() * keys.length)]; sh[k] *= 1 + (r() < 0.5 ? -1 : 1) * (0.04 + r() * 0.12); }
        if (r() < 0.45 && bench.length && !sectorOnly && t !== 'FAGCX') { const add = bench.shift(); const v = NAV * (0.002 + r() * 0.006); sh[add.s] = v / pxOf(add.s, d); held.push(add); }
        if (r() < 0.35 && !sectorOnly && t !== 'FAGCX') { const keys = Object.keys(sh).sort((a, b) => sh[a] * pxOf(a, d) - sh[b] * pxOf(b, d)); const gone = keys[0]; delete sh[gone]; held = held.filter(x => x.s !== gone); bench.push(scored.find(x => x.s === gone)); }
      }
      const mv = Object.fromEntries(Object.keys(sh).map(k => [k, sh[k] * pxOf(k, d)]));
      const tmv = Object.values(mv).reduce((a, b) => a + b, 0) / 0.99;
      const hs = Object.keys(sh).map(k => ({ k, tk: k, nm: NAMES[k] || k, w: mv[k] / tmv * 100, sh: Math.round(sh[k]), sec: SECTOR[k] })).sort((a, b) => b.w - a.w);
      hs.push({ k: 'CASH_USD', tk: '', nm: 'Cash & equivalents', w: 1.0, sec: 'Cash' });
      const complete = t !== 'FAGCX';
      const shown = complete ? hs : hs.slice(0, 10).map(h => ({ ...h, sh: undefined }));
      snaps.push({ etf: t, asOf: d, source: 'demo', complete, n: shown.length, holdings: shown });
    });
    return (hcache[t] = snaps);
  }
  function holdingsFn(t) { const h = history(t); return h ? h[h.length - 1] : null; }
  function changes(t) {
    const h = history(t); if (!h) return null;
    const days = [];
    for (let i = 1; i < h.length; i++) { const { ev, flow } = diffHoldings(h[i - 1], h[i]); days.push({ d: h[i].asOf, from: h[i - 1].asOf, flow, ev }); }
    return { etf: t, days };
  }
  function feed() {
    const ev = [];
    HOLD_FUNDS.forEach(t => { const c = changes(t); c && c.days.forEach(d => d.ev.forEach(e => ev.push({ etf: t, d: d.d, flow: d.flow, ...e }))); });
    ev.sort((a, b) => a.d < b.d ? 1 : a.d > b.d ? -1 : Math.abs(b.dw) - Math.abs(a.dw));
    return { ev };
  }
  function yieldsFn() {
    const tenors = ['1M', '3M', '6M', '1Y', '2Y', '3Y', '5Y', '7Y', '10Y', '20Y', '30Y'];
    const base = [3.9, 3.85, 3.75, 3.6, 3.45, 3.45, 3.6, 3.8, 4.05, 4.55, 4.6];
    const n = 520, d = DATES.slice(DATES.length - n), r = rng(5); const s = {};
    tenors.forEach((t, i) => { let v = base[i] + 0.6; s[t] = d.map((_, j) => +(v += (base[i] - v) * 0.01 + gauss(r) * 0.025).toFixed(3)); });
    return { tenors, d, s };
  }
  return { init, prices, intraday, holdings: holdingsFn, changes, feed, yields: yieldsFn, SECTOR };
})();

/* ---------- Indicators (computed on full history, then sliced) ---------- */
const Ind = {
  sma(a, n) { const o = new Array(a.length).fill(null); let s = 0; for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= n) s -= a[i - n]; if (i >= n - 1) o[i] = s / n; } return o; },
  ema(a, n) { const o = new Array(a.length).fill(null), k = 2 / (n + 1); let e = null; for (let i = 0; i < a.length; i++) { if (i === n - 1) { let s = 0; for (let j = 0; j < n; j++) s += a[j]; e = s / n; } else if (i >= n) e = a[i] * k + e * (1 - k); if (i >= n - 1) o[i] = e; } return o; },
  boll(a, n = 20, k = 2) {
    const m = Ind.sma(a, n), up = new Array(a.length).fill(null), lo = new Array(a.length).fill(null);
    for (let i = n - 1; i < a.length; i++) { let s = 0; for (let j = i - n + 1; j <= i; j++) s += (a[j] - m[i]) ** 2; const sd = Math.sqrt(s / n); up[i] = m[i] + k * sd; lo[i] = m[i] - k * sd; }
    return { mid: m, up, lo };
  },
  rsi(a, n = 14) {  // Wilder smoothing
    const o = new Array(a.length).fill(null); if (a.length <= n) return o;
    let g = 0, l = 0;
    for (let i = 1; i <= n; i++) { const d = a[i] - a[i - 1]; if (d > 0) g += d; else l -= d; }
    g /= n; l /= n; o[n] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    for (let i = n + 1; i < a.length; i++) { const d = a[i] - a[i - 1]; g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n; o[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); }
    return o;
  },
  macd(a, f = 12, s = 26, sig = 9) {
    const ef = Ind.ema(a, f), es = Ind.ema(a, s); const m = a.map((_, i) => ef[i] !== null && es[i] !== null ? ef[i] - es[i] : null);
    const first = m.findIndex(v => v !== null); const sg = new Array(a.length).fill(null);
    if (first >= 0) { const e = Ind.ema(m.slice(first), sig); e.forEach((v, i) => sg[first + i] = v); }
    return { macd: m, signal: sg, hist: m.map((v, i) => v !== null && sg[i] !== null ? v - sg[i] : null) };
  },
};

/* ---------- Quick per-ticker stats for tables ---------- */
const STATS = {};
function retFrom(s, nBack) { const a = s.ac, n = a.length; if (n <= nBack) return null; return a[n - 1] / a[n - 1 - nBack] - 1; }
function retSince(s, dateStr) { const i = s.d.findIndex(d => d > dateStr); if (i <= 0) return null; return s.ac[s.ac.length - 1] / s.ac[i - 1] - 1; }
function annRet(s, years) { const r = retP(s, 'y' + years); return r === null ? null : Math.pow(1 + r, 1 / years) - 1; }
/* return over a calendar period ('m1', 'y3', …): from the close on/before the same date back, like the return tables; null without full history */
function retP(s, p) { const n = s.ac.length; if (n < 2 || !periodFull(s.d, p)) return null; const i = periodStart(s.d, p); return i < n - 1 ? s.ac[n - 1] / s.ac[i] - 1 : null; }
async function tickerStats(t) {
  if (STATS[t]) return STATS[t];
  const s = await prices(t); if (!s || s.c.length < 2) return (STATS[t] = null);
  const n = s.c.length, y = new Date().getFullYear();
  const s50 = Ind.sma(s.c, 50), s200 = Ind.sma(s.c, 200), rsi = Ind.rsi(s.c, 14);
  const last = s.c[n - 1];
  // 52 weeks = the sessions after the close on/before the same date last year. Range = intraday highs/lows (what
  // FactSet and brokerages show); the closing-price range is kept alongside (hi52c/lo52c).
  const y0 = Math.min(n - 1, periodStart(s.d, 'y1') + 1), yr = s.c.slice(y0);
  const hh = (s.h || s.c).slice(y0).map((v, i) => isNum(v) ? v : s.c[y0 + i]), ll = (s.l || s.c).slice(y0).map((v, i) => isNum(v) ? v : s.c[y0 + i]);
  return (STATS[t] = {
    last, prev: s.c[n - 2], d1: s.ac[n - 1] / s.ac[n - 2] - 1, w1: retFrom(s, 5), m1: retP(s, 'm1'), m3: retP(s, 'm3'), m6: retP(s, 'm6'),
    ytd: retSince(s, `${y - 1}-12-31`), y1: retP(s, 'y1'), y3: annRet(s, 3), y5: annRet(s, 5), y10: annRet(s, 10),
    sma50: s50[n - 1], sma200: s200[n - 1], rsi: rsi[n - 1], hi52: Math.max(...hh), lo52: Math.min(...ll), hi52c: Math.max(...yr), lo52c: Math.min(...yr),
    avgVol: s.v.slice(-63).reduce((a, b) => a + b, 0) / Math.min(63, n), first: s.d[0], lastDate: s.d[n - 1], spark: s.c.slice(periodStart(s.d, 'm3'))
  });
}
/* dir (optional): color by this move (e.g. today's % change) instead of the line's own first-to-last direction */
function sparkSVG(a, w = 90, h = 26, dir) {
  if (!a || a.length < 2) return '';
  const mn = Math.min(...a), mx = Math.max(...a), rg = mx - mn || 1;
  const pts = a.map((v, i) => `${(i / (a.length - 1) * w).toFixed(1)},${(h - 2 - (v - mn) / rg * (h - 4)).toFixed(1)}`).join(' ');
  const col = (isNum(dir) ? dir >= 0 : a[a.length - 1] >= a[0]) ? 'var(--up)' : 'var(--down)';
  return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><polyline fill="none" stroke="${col}" stroke-width="1.4" points="${pts}"/></svg>`;
}

/* ---------- Portfolio engine ---------- */
const PERIODS = [['5D', 5], ['MTD', 'mtd'], ['1M', 'm1'], ['QTD', 'qtd'], ['3M', 'm3'], ['6M', 'm6'], ['YTD', 'ytd'], ['1Y', 'y1'], ['3Y', 'y3'], ['5Y', 'y5'], ['10Y', 'y10'], ['20Y', 'y20'], ['Max', 'max']];
const perVal = label => { const p = PERIODS.find(x => x[0] === label); return p ? p[1] : 'y1'; };
const _shiftD = (ds, months) => { const [Y, M, D] = ds.split('-').map(Number); const mm = Y * 12 + (M - 1) - months, yy = Math.floor(mm / 12), m0 = mm - yy * 12; const last = new Date(Date.UTC(yy, m0 + 1, 0)).getUTCDate(); return `${yy}-${String(m0 + 1).padStart(2, '0')}-${String(Math.min(D, last)).padStart(2, '0')}`; };
const _onOrBefore = (d, ds) => { let lo = 0, hi = d.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (d[m] <= ds) { r = m; lo = m + 1; } else hi = m - 1; } return r; };
/* first index (the anchoring prior close) of a period ending at index `end` (default: last date).
   Calendar-based like Koyfin/Morningstar: 1Y = the close on/before the same date last year; MTD/QTD/YTD = prior period-end close.
   'c:YYYY-MM-DD' = custom start. */
function periodStart(dates, p, end) {
  const n = dates.length, e = end ?? n - 1, last = dates[e]; if (p === 'max') return 0;
  if (typeof p === 'string' && p.startsWith('from:')) { const k = _onOrBefore(dates, p.slice(5)); return Math.max(0, Math.min(e, k < 0 ? 0 : k)); }   // custom start: anchor on the close on/before the date
  if (typeof p === 'number') return Math.max(0, e - p);
  const before = ds => Math.max(0, _onOrBefore(dates, ds) === -1 ? 0 : (dates[_onOrBefore(dates, ds)] === ds ? _onOrBefore(dates, ds) - 1 : _onOrBefore(dates, ds)));
  if (p === 'ytd') return Math.max(0, _onOrBefore(dates, (+last.slice(0, 4) - 1) + '-12-31'));
  if (p === 'mtd') { const i = _onOrBefore(dates, last.slice(0, 8) + '01'); return Math.max(0, dates[i] === last.slice(0, 8) + '01' ? i - 1 : i); }
  if (p === 'qtd') { const m = +last.slice(5, 7), q0 = `${last.slice(0, 4)}-${String(m - (m - 1) % 3).padStart(2, '0')}-01`; const i = _onOrBefore(dates, q0); return Math.max(0, dates[i] === q0 ? i - 1 : i); }
  let mm = null; const k = /^([my])(\d+)$/.exec(p); if (k) mm = k[1] === 'm' ? +k[2] : +k[2] * 12;
  if (mm !== null) return Math.max(0, _onOrBefore(dates, _shiftD(last, mm)));
  if (typeof p === 'string' && p.startsWith('c:')) return Math.max(0, _onOrBefore(dates, p.slice(2)));
  return 0;
}
/* is there enough history for the full period? */
function periodFull(dates, p, end) { const e = end ?? dates.length - 1; if (p === 'max') return true; if (typeof p === 'number') return e - p >= 0; const k = /^([my])(\d+)$/.exec(p || ''); if (k) return dates[0] <= _shiftD(dates[e], k[1] === 'm' ? +k[2] : +k[2] * 12); if (p === 'ytd') return dates[0] <= (+dates[e].slice(0, 4) - 1) + '-12-31'; return true; }
/* Aligns adjusted-close series on a common calendar, starting where every holding has a price.
   proxies: {TICKER: PROXY} — before a holding's first trading day its returns come from the proxy
   (the proxy's price path is rescaled so the two series join on the holding's first day).
   opts.gross: Set of "@Model" tickers to load WITHOUT that model's advisory fee (benchmarks, see benchGross);
   opts.grossAll: every "@Model" ticker without its fee (used inside a benchmark model, so its sleeves are gross too). */
async function alignSeries(tickers, proxies = {}, opts = {}) {
  const ser = {}; const missing = []; const spliced = [], lowFreq = []; let lowDays = 0;
  const isGross = t => String(t).startsWith('@') && (opts.grossAll || (opts.gross && opts.gross.has(String(t).toUpperCase())));
  for (const t of tickers) {
    if (t === 'CASH') continue;
    const s = String(t).startsWith('@') ? await modelSeries(t, !!isGross(t), opts.basis) : await prices(t);
    if (!s || !s.ac.length) { missing.push(t); continue; }
    const p = proxies[t] && proxies[t] !== t ? await prices(proxies[t]) : null;
    if (p && p.d[0] < s.d[0]) {
      // join point: proxy's last price on/before the holding's first date
      let j = -1; for (let k = 0; k < p.d.length && p.d[k] <= s.d[0]; k++) j = k;
      if (j >= 0) {
        const f = s.ac[0] / p.ac[j];
        const d = [], ac = [];
        for (let k = 0; k < j; k++) { d.push(p.d[k]); ac.push(p.ac[k] * f); }
        ser[t] = { d: d.concat(s.d), ac: ac.concat(s.ac) };
        spliced.push({ t, proxy: proxies[t], from: p.d[0], until: s.d[0] });
        continue;
      }
    }
    ser[t] = s;
    if (s.src === 'custom' || s.lowFreq) { lowFreq.push(t); lowDays = Math.max(lowDays, s.obsDays || 31); }
  }
  // Dec 2026 audit H8: a file that stopped updating (a renamed or closed fund: SPLG became SPYM) used to be carried flat,
  // so the holding silently earned 0% from then on. A holding whose prices end more than 7 calendar days before the
  // newest holding's is treated like one with no data: left out, with a notice naming its last date. Only tickers in
  // opts.live (current holdings and benchmark) are checked: a fund held in an older version and since closed keeps its
  // real history for the time it was held.
  const stale = [];
  const ends = Object.keys(ser).map(t => ser[t].d[ser[t].d.length - 1]).sort();
  if (opts.live && ends.length > 1) {
    const newest = Date.parse(ends[ends.length - 1]);
    for (const t of Object.keys(ser).filter(t => opts.live.has(String(t).toUpperCase()))) {
      const last = ser[t].d[ser[t].d.length - 1];
      if ((newest - Date.parse(last)) / 864e5 > 7) { stale.push({ t, last }); missing.push(t); delete ser[t]; }
    }
  }
  const ts = Object.keys(ser);
  if (!ts.length) return { dates: [], px: {}, missing, stale, limiter: null, spliced };
  let start = '0000', limiter = null;
  ts.forEach(t => { if (ser[t].d[0] > start) { start = ser[t].d[0]; limiter = t; } });
  const set = new Set(); ts.forEach(t => ser[t].d.forEach(d => { if (d >= start) set.add(d); }));
  let dates = [...set].sort();
  // M1 (audit Dec 18): mutual funds publish a day after ETFs; rather than carry them flat on the newest day, a live run
  // ends on the last date every holding has, and says which holdings set it
  let lag = [];
  if (opts.live && ts.length > 1) {
    const ends2 = ts.map(t => [t, ser[t].d[ser[t].d.length - 1]]), common = ends2.reduce((a, [, d]) => d < a ? d : a, '9999');
    if (common < dates[dates.length - 1]) { lag = ends2.filter(([, d]) => d === common).map(([t]) => t); dates = dates.filter(d => d <= common); }
  }
  const px = {};
  ts.forEach(t => {
    const s = ser[t], out = new Array(dates.length); let j = 0, last = null;
    for (let i = 0; i < dates.length; i++) { while (j < s.d.length && s.d[j] <= dates[i]) { last = s.ac[j]; j++; } out[i] = last; }
    px[t] = out;
  });
  if (tickers.includes('CASH')) px.CASH = new Array(dates.length).fill(1);
  return { dates, px, missing, stale, lag, limiter: ts.length > 1 ? limiter : null, start, spliced, lowFreq, lowDays, firsts: Object.fromEntries(ts.map(t => [t, ser[t].d[0]])) };
}
/* Stand-ins by ticker. Dated allocations count too: a fund held only in an earlier allocation keeps the stand-in saved there, and
   one re-entered without its stand-in keeps the earlier one. The newest entry wins; today's holdings win over all. */
const proxiesOf = models => {
  const p = {}, take = hs => (hs || []).forEach(h => { if (h.proxy) p[h.t] = h.proxy.toUpperCase(); });
  models.forEach(m => (m.versions || []).slice().sort((a, b) => a.from < b.from ? -1 : 1).forEach(v => take(v.holdings)));
  models.forEach(m => take(m.holdings));
  return p;
};
const withProxies = m => { const p = proxiesOf([m]); return (m.holdings || []).map(h => p[h.t] ? { ...h, proxy: p[h.t] } : { ...h }); };
/* Saves a stand-in where it lasts. A composite's holdings are rebuilt from its sleeves on every save, so there it goes into the
   sleeve that holds the fund. proxy '' removes it. Returns the models written to. */
function setProxy(m, t, proxy, seen = new Set()) {
  if (!m || seen.has(m)) return []; seen.add(m);
  const put = h => { if (proxy) h.proxy = proxy; else delete h.proxy; };
  if (m.comp && m.comp.length) return [...new Set(m.comp.flatMap(c => {
    const s = compPart(c.ref); if (s) return setProxy(s, t, proxy, seen);
    if (String(c.ref).toUpperCase() !== t) return []; put(c); return [m];
  }))];
  const hit = [m.holdings, ...(m.versions || []).map(v => v.holdings)].flatMap(x => x || []).filter(h => h.t === t);
  hit.forEach(put); return hit.length ? [m] : [];
}
const periodKey = (d, f) => f === 'M' ? d.slice(0, 7) : f === 'Q' ? d.slice(0, 4) + 'Q' + Math.ceil(+d.slice(5, 7) / 3) : f === 'A' ? d.slice(0, 4) : null;
/* Daily backtest with drifting weights; rebalance to targets at the close of each period end.
   targets: {T: w}  or a schedule [{from:'YYYY-MM-DD', tg:{T: w}}, ...] (allocation changes take effect at the
   close of the first trading day on/after `from`). */
function backtest(targets, al, i0, i1, reb) {
  const sched = Array.isArray(targets) ? targets : [{ from: '0000', tg: targets }];
  const T = [...new Set(sched.flatMap(s => Object.keys(s.tg)))].filter(t => al.px[t]);
  const norm = tg => { const tot = T.reduce((a, t) => a + (tg[t] || 0), 0) || 1; return Object.fromEntries(T.map(t => [t, (tg[t] || 0) / tot])); };
  let si = 0; while (si + 1 < sched.length && sched[si + 1].from <= al.dates[i0]) si++;
  let tw = norm(sched[si].tg);
  let w = { ...tw };
  const r = [], c = Object.fromEntries(T.map(t => [t, []])), wsum = Object.fromEntries(T.map(t => [t, 0])), val = [1], dates = [al.dates[i0]];
  const hr = Object.fromEntries(T.map(t => [t, []])), wd = Object.fromEntries(T.map(t => [t, []]));
  const switches = [];
  for (let i = i0 + 1; i <= i1; i++) {
    let rp = 0;
    const ri = {};
    T.forEach(t => { const a = al.px[t][i - 1], b = al.px[t][i]; ri[t] = a && b ? b / a - 1 : 0; hr[t].push(ri[t]); wd[t].push(w[t]); rp += w[t] * ri[t]; c[t].push(w[t] * ri[t]); wsum[t] += w[t]; });
    r.push(rp); val.push(val[val.length - 1] * (1 + rp)); dates.push(al.dates[i]);
    T.forEach(t => w[t] = w[t] * (1 + ri[t]) / (1 + rp));
    let sw = false; while (si + 1 < sched.length && sched[si + 1].from <= al.dates[i]) { si++; sw = true; }
    if (sw) { tw = norm(sched[si].tg); w = { ...tw }; switches.push(al.dates[i]); }
    else if (reb !== 'N' && i < i1 && periodKey(al.dates[i], reb) !== periodKey(al.dates[i + 1], reb)) w = { ...tw };
  }
  const n = r.length || 1;
  return { r, c, val, dates, hr, wd, tw, ew: { ...w }, avgw: Object.fromEntries(T.map(t => [t, wsum[t] / n])), T, switches, lowFreq: T.filter(t => (al.lowFreq || []).includes(t)), lowDays: al.lowDays || 0 };
}
/* Advisory fee: deducted daily ((1 − fee)^(1/252) per trading day) */
/* Advisory fee, net of which the model is shown.
   method: 'D' daily accrual (fee/252 of value each day) · 'M' monthly, 'Q' quarterly, 'A' annually in arrears
   (fee/k of the period-end value, charged at the last close of each period) · 'QA' quarterly in advance
   (fee/4 of the value at the first close of each quarter). A period cut off by the start or end of the date range
   is charged pro rata by calendar days. In arrears, the current unfinished period is only charged when `accrue` is on
   (default off = fees taken on actual billing dates, like Koyfin and real account statements). */
/* the practice bills quarterly in advance: the default for new models and any model without a setting (Dec 20, 2026);
   every other method stays available in the model editor */
const FEE_DEFAULT = 'QA';
const FEE_METHODS = [['D', 'Daily accrual'], ['M', 'Monthly, in arrears'], ['Q', 'Quarterly, in arrears'], ['QA', 'Quarterly, in advance'], ['A', 'Annually, in arrears']];
function applyFee(bt, feePct, method = FEE_DEFAULT, accrue = false) {
  if (!feePct) return bt;
  const f = feePct / 100, n = bt.r.length, D = bt.dates;   // D[i+1] = date of return r[i]
  const charge = new Array(n).fill(0);
  if (!method) method = FEE_DEFAULT;   // blank setting = the practice's default (quarterly in advance), not daily
  if (method === 'D') charge.fill(f / 252);
  else {
    const fr = method === 'QA' ? 'Q' : method, k = fr === 'M' ? 12 : fr === 'Q' ? 4 : 1;
    const key = d => periodKey(d, fr);
    const bounds = d => { const y = +d.slice(0, 4), m = +d.slice(5, 7); const m0 = fr === 'M' ? m : fr === 'Q' ? m - (m - 1) % 3 : 1, len = fr === 'M' ? 1 : fr === 'Q' ? 3 : 12;
      return [Date.UTC(y, m0 - 1, 1), Date.UTC(y, m0 - 1 + len, 1)]; };
    const dayMs = d => Date.parse(d + 'T00:00:00Z');
    for (let i = 0; i < n; i++) {
      const d = D[i + 1], first = i === 0 || key(D[i]) !== key(d), last = i === n - 1 || key(D[i + 2]) !== key(d);
      const [p0, p1] = bounds(d), span = p1 - p0;
      if (method === 'QA') {
        if (first) { const from = i === 0 ? dayMs(D[0]) : p0; charge[i] = f / k * Math.min(1, (p1 - Math.max(from, p0)) / span); }
      } else if (last && (i < n - 1 || accrue)) {
        const from = Math.max(p0, dayMs(D[0])), to = i === n - 1 ? Math.min(p1, dayMs(d) + 864e5) : p1;
        charge[i] = f / k * Math.min(1, Math.max(0, (to - from) / span));
      }
    }
  }
  const r2 = bt.r.map((x, i) => (1 + x) * (1 - charge[i]) - 1), val = [1];
  r2.forEach(x => val.push(val[val.length - 1] * (1 + x)));
  return { ...bt, gross: bt.r, r: r2, val, feeDaily: r2.map((x, i) => x - bt.r[i]), feeMethod: method };
}
/* Take the window [k0 .. end] (k0 = index into bt.dates) out of a backtest that ran continuously from inception,
   so every date range sees the portfolio as it really was on its start date (drifted weights, fee billing schedule)
   instead of a fresh portfolio reset to target weights. */
function sliceBT(bt, k0) {
  if (!k0) return bt;
  const n = bt.r.length, sl = a => a ? a.slice(k0) : a, v0 = bt.val[k0];
  const T = bt.T, o = { ...bt, r: sl(bt.r), dates: bt.dates.slice(k0), val: bt.val.slice(k0).map(v => v / v0) };
  o.c = Object.fromEntries(T.map(t => [t, sl(bt.c[t])])); o.hr = Object.fromEntries(T.map(t => [t, sl(bt.hr[t])])); o.wd = Object.fromEntries(T.map(t => [t, sl(bt.wd[t])]));
  o.avgw = Object.fromEntries(T.map(t => [t, o.wd[t].reduce((a, x) => a + x, 0) / Math.max(1, n - k0)]));
  if (bt.gross) o.gross = sl(bt.gross); if (bt.feeDaily) o.feeDaily = sl(bt.feeDaily);
  o.switches = (bt.switches || []).filter(d => d > o.dates[0]);
  return o;
}
const tgOf = hs => { const g = {}; (hs || []).filter(h => h.t && h.w > 0).forEach(h => g[h.t] = (g[h.t] || 0) + h.w); return g; };
/* allocation schedule: past versions (effective dates) + current weights */
function scheduleOf(m) {
  if (m.versions && m.versions.length) return m.versions.slice().sort((a, b) => a.from < b.from ? -1 : 1).map(v => ({ from: v.from, tg: tgOf(v.holdings) }));
  return [{ from: '0000', tg: tgOf(m.holdings) }];
}
/* Which weights a back-test runs on (Dec 23, 2026):
     'dated' = the allocation recorded for each date, switching on the day the model changed (the engine's default)
     'today' = the model's current holdings for the whole period
   A comparison has to use one of them for every model. a 100/0 model on its recorded history (FVAL until Dec 22) against a
   new model with no history read as a 4.54-point gap between two models holding the same funds; like for like it is 0.08. */
const BASIS_LABEL = { today: "Today's weights", dated: 'Past allocations' };
const onBasis = (m, basis) => basis === 'today' && m.versions && m.versions.length ? { ...m, holdings: withProxies(m), versions: [] } : m;
/* recorded allocation changes that take effect after the window's first date, plus what was held at that date */
function datedChanges(m, d0) {
  const V = (m.versions || []).slice().sort((a, b) => a.from < b.from ? -1 : 1), ch = V.slice(1).filter(v => v.from > d0);
  if (!ch.length) return null;
  const was = V.filter(v => v.from <= d0).pop() || V[0], D = cmpHoldings([was.holdings, m.holdings], 0);
  return { dates: ch.map(v => v.from), sold: D.rows.filter(r => r.st[1] === 'REMOVED').map(r => ({ t: r.t, w: r.w[0] })), added: D.rows.filter(r => r.st[1] === 'ADDED').map(r => ({ t: r.t, w: r.w[1] })) };
}
/* The disclosure printed on every report and comparison. items = [{name, ch: datedChanges(), R, alt}], alt = the total
   return on the other basis. Plain text. */
function basisText(basis, items) {
  const many = items.length > 1, C = items.filter(x => x.ch), pc = x => (x >= 0 ? '+' : '−') + Math.abs(x * 100).toFixed(2) + '%';
  const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  if (!C.length) return `${many ? 'Every model runs' : 'The model runs'} at ${many ? 'its' : 'its'} current weights for the whole period; no allocation changes are recorded inside it.`;
  const hist = x => { const cut = (a, f) => list(a.length > 6 ? [...a.slice(0, 5).map(f), `${a.length - 5} more`] : a.map(f));
    const s = x.ch.sold.length ? `held ${cut(x.ch.sold, h => `${h.t} ${h.w.toFixed(1)}%`)}, since removed` : '', a = x.ch.added.length ? `did not hold ${cut(x.ch.added, h => h.t)}` : '';
    return `${x.name} changed on ${list(x.ch.dates)}; ${x.ch.dates.length > 1 ? 'at the start of the period' : 'before that'} it ${[s, a].filter(Boolean).join(', and ') || 'held the same funds at different weights'}.`; };
  if (basis === 'today') return `${many ? 'Every model runs at its current weights for the whole period, so differences between models come only from their holdings, weights and fees.' : 'The model runs at its current weights for the whole period.'} `
    + C.map(x => `${hist(x)}${isNum(x.alt) ? ` Following its past allocations, it returned ${pc(x.alt)} instead of ${pc(x.R)}.` : ''}`).join(' ')
    + ' A current mix was chosen with this period already known, so its back-test has the benefit of hindsight.';
  const still = items.filter(x => !x.ch);
  return `${many ? 'Each model runs' : 'The model runs'} on the allocation recorded for each date and switches on the day it changed, so these returns do not all come from the holdings listed. `
    + C.map(x => `${hist(x)}${isNum(x.alt) ? ` At today's weights for the whole period, it returned ${pc(x.alt)} instead of ${pc(x.R)}.` : ''}`).join(' ')
    + (many && still.length ? ` ${list(still.map(x => x.name))} ${still.length > 1 ? 'have' : 'has'} no recorded changes and ${still.length > 1 ? 'run' : 'runs'} at current weights throughout, so this is not a like-for-like comparison of the holdings.` : '')
    + ' The first recorded allocation is also used for dates before the model was set up.';
}
const tickersOf = m => [...new Set([...(m.holdings || []), ...((m.versions || []).flatMap(v => v.holdings))].map(h => h.t).filter(Boolean))];
/* A saved model used as a holding or benchmark ("@Model name") becomes a synthetic price series.
   As a holding (sleeve) it is net of its own advisory fee, as before. gross = true leaves the fee out: a model used
   as a BENCHMARK is never charged an advisory fee (the reports say "no advisory fee"), whatever fee the model itself
   carries. Dec 2026 audit: the Equity benchmark model's 1% fee was being taken off the benchmark's return. */
const MODEL_STACK = new Set();
function modelByRef(ref) { const n = String(ref).replace(/^@/, '').trim().toLowerCase(); return WS.models.find(m => m.name.toLowerCase() === n || m.id.toLowerCase() === n); }
/* which benchmark tickers are models to run without a fee: every "@Model" in the benchmark, unless the same model is
   also held as a sleeve by one of the models being measured (one price series can't be both; the sleeve wins) */
function benchGross(bench, models) {
  const held = new Set(models.flatMap(tickersOf).map(t => String(t).toUpperCase()));
  return new Set(bench.map(b => String(b.t).toUpperCase()).filter(t => t.startsWith('@') && !held.has(t)));
}
/* tickers that matter today: every model's current holdings plus the benchmark */
function liveTickers(models, bench) {
  return new Set([...models.flatMap(m => (m.holdings || []).filter(h => h.t && +h.w > 0).map(h => h.t)), ...(bench || []).map(b => b.t)].map(t => String(t).toUpperCase()));
}
async function modelSeries(ref, gross = false, basis = 'dated') {
  const m0 = modelByRef(ref); if (!m0 || MODEL_STACK.has(m0.id)) return null;
  const m = onBasis(m0, basis);
  MODEL_STACK.add(m.id);
  try {
    const al = await alignSeries(tickersOf(m), proxiesOf([m]), { grossAll: gross, basis });
    if (al.dates.length < 2) return null;
    const raw = backtest(scheduleOf(m), al, 0, al.dates.length - 1, m.rebalance || 'Q');
    const bt = gross ? raw : applyFee(raw, m.fee, m.feeFreq, m.feeAccrue);
    const ac = bt.val.map(v => v * 100);
    return { t: ref, d: bt.dates, o: ac, h: ac, l: ac, c: ac, ac, v: ac.map(() => 0), src: 'model', _prep: true };
  } finally { MODEL_STACK.delete(m.id); }
}
/* Carino linking: daily contributions -> period contributions that add up exactly to the compounded return */
function carino(daily, rTotal, rDaily) {
  const k = x => Math.abs(x) < 1e-12 ? 1 : Math.log(1 + x) / x;
  const K = k(rTotal);
  return daily.reduce((s, ct, i) => s + ct * k(rDaily[i]) / K, 0);
}
function carinoActive(dailyActive, Rp, Rb, rp, rb) {
  const kk = (a, b) => Math.abs(a - b) < 1e-12 ? 1 / (1 + a) : (Math.log(1 + a) - Math.log(1 + b)) / (a - b);
  const K = kk(Rp, Rb);
  return dailyActive.reduce((s, a, i) => s + a * kk(rp[i], rb[i]) / K, 0);
}
const mean = a => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const sd = a => { const m = mean(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / Math.max(1, a.length - 1)); };
function cov(a, b) { const ma = mean(a), mb = mean(b); let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - ma) * (b[i] - mb); return s / Math.max(1, a.length - 1); }
/* Monthly returns for complete calendar months only, keyed 'YYYY-MM' (dates[0] = the base close; r[i] lands on dates[i+1]).
   The first month counts only when the window starts on a month-end close; the last only when no weekday is left in it. */
function monthlyFull(r, dates) {
  const out = {}; if (!r.length) return out;
  const firstFull = dates[0].slice(0, 7) !== dates[1].slice(0, 7);
  const last = dates[dates.length - 1], [Y, M, D] = last.split('-').map(Number), dim = new Date(Date.UTC(Y, M, 0)).getUTCDate();
  let lastFull = true; for (let d = D + 1; d <= dim; d++) { const w = new Date(Date.UTC(Y, M - 1, d)).getUTCDay(); if (w > 0 && w < 6) { lastFull = false; break; } }
  let k = null, acc = 1;
  for (let i = 0; i < r.length; i++) { const m = dates[i + 1].slice(0, 7); if (k !== null && m !== k) { out[k] = acc - 1; acc = 1; } k = m; acc *= 1 + r[i]; }
  out[k] = acc - 1;
  const ks = Object.keys(out).sort();
  if (!firstFull) delete out[ks[0]]; if (!lastFull && ks.length) delete out[ks[ks.length - 1]];
  return out;
}
/* Up/down capture, Morningstar method: geometric average monthly return of the fund over the benchmark's up (or down)
   months, divided by the benchmark's; complete months only, at least 3 months each side (audit Dec 20, 2026: model
   pages used plain averages and fund pages paired a partial first month with a full one). */
function captureGeo(mf, mb) {
  const ks = Object.keys(mf).filter(k => isNum(mb[k])), up = ks.filter(k => mb[k] > 0), dn = ks.filter(k => mb[k] < 0);
  const geo = (K, M) => Math.pow(K.reduce((a, k) => a * (1 + M[k]), 1), 1 / K.length) - 1;
  return { upCap: up.length >= 3 ? geo(up, mf) / geo(up, mb) : null, dnCap: dn.length >= 3 ? geo(dn, mf) / geo(dn, mb) : null };
}
function monthly(r, dates) { const out = []; let k = null, acc = 1; for (let i = 0; i < r.length; i++) { const m = dates[i + 1].slice(0, 7); if (k !== null && m !== k) { out.push(acc - 1); acc = 1; } k = m; acc *= 1 + r[i]; } out.push(acc - 1); return out; }
/* Fee actually taken in a window vs the pro-rata share of the yearly fee (Dec 2026 audit H12): with billing-date fees a
   short or partial window can carry no fee at all (billed annually, or quarterly in advance with the bill just before the
   window starts), so net equals gross. Reports print both numbers. */
function feeWindow(bt, feePct) {
  if (!+feePct || !bt.gross || bt.val.length < 2) return null;
  const g = bt.gross.reduce((v, x) => v * (1 + x), 1), n = bt.val[bt.val.length - 1] / bt.val[0];
  const days = (Date.parse(bt.dates[bt.dates.length - 1]) - Date.parse(bt.dates[0])) / 864e5;
  return { charged: 1 - n / g, prorata: feePct / 100 * days / 365.25, days, before: g - 1, after: n - 1 };
}
/* charged is a share of the portfolio's value, not points of return: over 5 years 4.88% of value took the return from
   +75.53% to +66.96% (8.6 points). Both are printed (audit Dec 20, 2026: "took 4.88% off the return" read as points). */
function feeWindowNote(bt, feePct, short) {
  const w = feeWindow(bt, feePct); if (!w) return '';
  const pc = x => (x * 100).toFixed(2) + '%', sg = x => (x >= 0 ? '+' : '−') + Math.abs(x * 100).toFixed(2) + '%';
  const off = Math.abs(w.charged - w.prorata) > Math.max(0.0005, 0.25 * w.prorata);
  return short ? ` (fees took ${pc(w.charged)} of the value in this period: ${sg(w.before)} before fees, ${sg(w.after)} after${off ? `; pro rata would be ${pc(w.prorata)}` : ''})`
    : ` In this period the fee took ${pc(w.charged)} of the portfolio's value: the return was ${sg(w.before)} before the fee and ${sg(w.after)} after it${off ? `; a pro-rata share of the yearly fee would be ${pc(w.prorata)}, because fees come out on billing dates` : ''}.`;
}
/* returns per calendar period: P = 12 (months), 4 (quarters) or 1 (years). A custom asset valued quarterly is measured
   on quarterly returns: monthly returns of a quarterly series filled in between valuations still hide two-thirds of its swings. */
const PER_NAME = { 12: 'monthly', 4: 'quarterly', 1: 'annual' };
const lowPer = days => days > 200 ? 1 : days > 45 ? 4 : 12;
function periodRets(r, dates, P) {
  if (P === 12) return monthly(r, dates);
  const key = d => P === 4 ? d.slice(0, 4) + 'Q' + Math.floor((+d.slice(5, 7) - 1) / 3) : d.slice(0, 4);
  const out = []; let k = null, acc = 1;
  for (let i = 0; i < r.length; i++) { const kk = key(dates[i + 1]); if (k !== null && kk !== k) { out.push(acc - 1); acc = 1; } k = kk; acc *= 1 + r[i]; }
  if (k !== null) out.push(acc - 1); return out;
}
function perfStats(bt, bb, rfAnn) {
  const R = bt.val[bt.val.length - 1] - 1;
  // a window of 365+ calendar days is at least one year (Dec 2026 audit H9: an exact 1Y window is 365 days = 0.9993 of
  // 365.25, and used to print "n/a (under 1 yr)")
  const days = (Date.parse(bt.dates[bt.dates.length - 1]) - Date.parse(bt.dates[0])) / 864e5, yrs = days >= 365 ? Math.max(1, days / 365.25) : days / 365.25;
  // a standard window (3Y, 5Y...) spans a few days more or less than whole years; annualize it over the whole number,
  // exactly as the trailing-return tables do, so the same period reads the same on every tab
  const yN = Math.abs(yrs - Math.round(yrs)) * 365.25 <= 4 && Math.round(yrs) >= 1 ? Math.round(yrs) : yrs;
  const ann = yrs >= 1 ? Math.pow(1 + R, 1 / yN) - 1 : null;
  // Dec 2026 audit H7: a custom asset valued monthly or quarterly is filled in day by day along a smooth curve, so its
  // daily returns hide nearly all of its swings (13.4% a year became 1.97%). When a run holds one, risk figures come from
  // monthly returns instead of daily ones; s.freq says which.
  const low = !!((bt.lowFreq && bt.lowFreq.length) || (bb && bb.lowFreq && bb.lowFreq.length));
  const P = low ? lowPer(Math.max(bt.lowDays || 0, (bb && bb.lowDays) || 0)) : 252, rp = low ? periodRets(bt.r, bt.dates, P) : bt.r;
  const vol = sd(rp) * Math.sqrt(P);
  const rfD = Math.pow(1 + (rfAnn || 0), 1 / P) - 1;
  const sharpe = vol ? mean(rp.map(x => x - rfD)) * P / vol : null;
  let pk = 1, mdd = 0, ddArr = [];
  bt.val.forEach(v => { pk = Math.max(pk, v); const dd = v / pk - 1; ddArr.push(dd); mdd = Math.min(mdd, dd); });
  const s = { R, ann, vol, sharpe, mdd, dd: ddArr, yrs, freq: low ? PER_NAME[P] : 'daily' };
  if (bb) {
    const rb = low ? periodRets(bb.r, bb.dates, P) : bb.r;
    s.beta = cov(rp, rb) / (sd(rb) ** 2 || 1); s.corr = cov(rp, rb) / (sd(rp) * sd(rb) || 1);
    const act = rp.map((x, i) => x - rb[i]); s.te = sd(act) * Math.sqrt(P); s.ir = s.te ? mean(act) * P / s.te : null;
    Object.assign(s, captureGeo(monthlyFull(bt.r, bt.dates), monthlyFull(bb.r, bb.dates)));
  }
  return s;
}
function calendarYears(bt) {
  const out = {}; let y = null, acc = 1;
  for (let i = 0; i < bt.r.length; i++) { const yy = bt.dates[i + 1].slice(0, 4); if (y !== null && yy !== y) { out[y] = acc - 1; acc = 1; } y = yy; acc *= 1 + bt.r[i]; }
  if (y) out[y] = acc - 1; return out;
}
async function riskFree(al, i0, i1) {
  const s = await prices('^IRX'); if (!s) return { rf: 0, src: 'none (0%)' };
  const from = al.dates[i0], to = al.dates[i1]; const v = s.c.filter((_, i) => s.d[i] >= from && s.d[i] <= to);
  return v.length ? { rf: irxYield(mean(v)), src: '13-wk T-bill avg (bond-equivalent yield)' } : { rf: 0, src: 'none (0%)' };
}
async function runModel(model, period, toDate, opts = {}) {
  model = onBasis(model, opts.basis);
  const hold = model.holdings.filter(h => h.t && h.w > 0);
  const bench = parseBlend(model.benchmark || 'SPY');
  const all = [...new Set([...tickersOf(model), ...bench.map(b => b.t)])];
  // opts.asBenchmark: this run IS a benchmark (a model used as one is shown without its own advisory fee, as everywhere else)
  const al = await alignSeries(all, proxiesOf([model]), { gross: benchGross(bench, [model]), grossAll: !!opts.asBenchmark, live: liveTickers([model], bench), basis: opts.basis });
  if (al.dates.length < 3) return { error: 'Not enough price history yet for these tickers.', al };
  const i1 = toDate ? Math.max(1, _onOrBefore(al.dates, toDate)) : al.dates.length - 1, i0 = Math.min(i1 - 1, periodStart(al.dates, period, i1));
  // one continuous run from the earliest common date, then the requested window is cut out of it
  const bt = sliceBT(applyFee(backtest(scheduleOf(model), al, 0, i1, model.rebalance || 'Q'), model.fee, model.feeFreq, model.feeAccrue), i0);
  const bg = {}; bench.forEach(b => bg[b.t] = (bg[b.t] || 0) + b.w);
  const bb = sliceBT(backtest(bg, al, 0, i1, 'M'), i0);
  const { rf, src } = await riskFree(al, i0, i1);
  const sp = perfStats(bt, bb, rf), sb = perfStats(bb, null, rf);
  const Rp = sp.R, Rb = sb.R;
  // Contribution: daily w_i*r_i, Carino-linked so rows add up to the model's compounded return.
  // Active contribution vs benchmark: daily w_i*(r_i - r_bench); rows add up to model minus benchmark.
  const contrib = bt.T.map(t => {
    const ret = bt.hr[t].reduce((a, x) => a * (1 + x), 1) - 1;
    const ct = carino(bt.c[t], Rp, bt.r);
    const act = carinoActive(bt.hr[t].map((ri, i) => bt.wd[t][i] * (ri - bb.r[i])), Rp, Rb, bt.r, bb.r);
    return { t, target: bt.tw[t], avgw: bt.avgw[t], ret, ct, act };
  });
  if (bt.feeDaily) contrib.push({ t: 'FEE', target: 0, avgw: 0, ret: bt.feeDaily.reduce((a, x) => a * (1 + x), 1) - 1, ct: carino(bt.feeDaily, Rp, bt.r), act: carinoActive(bt.feeDaily, Rp, Rb, bt.r, bb.r) });
  return { bt, bb, sp, sb, contrib, al, i0, i1, rf, rfSrc: src, bench, full: periodFull(al.dates, period, i1), cal: calendarYears(bt), calB: calendarYears(bb) };
}
/* Several models on ONE common window (side-by-side comparison report). Every model and the benchmark run on the
   same aligned dates, so the first date is set by the latest-starting ticker across all of them. */
/* opts.basis: 'today' | 'dated' (see BASIS_LABEL), the same for every model. runs[].m is always the saved model. */
async function runModels(saved, period, benchStr, opts = {}) {
  const models = saved.map(m => onBasis(m, opts.basis));
  const bench = parseBlend(benchStr || (models[0] && models[0].benchmark) || 'SPY');
  const all = [...new Set([...models.flatMap(tickersOf), ...bench.map(b => b.t)])];
  const al = await alignSeries(all, proxiesOf(models), { gross: benchGross(bench, models), live: liveTickers(models, bench), basis: opts.basis });
  if (al.dates.length < 3) return { error: 'Not enough common price history yet for these models.', al };
  const i1 = al.dates.length - 1, i0 = Math.min(i1 - 1, periodStart(al.dates, period, i1));
  const bg = {}; bench.forEach(b => bg[b.t] = (bg[b.t] || 0) + b.w);
  const bb = sliceBT(backtest(bg, al, 0, i1, 'M'), i0);
  const { rf, src } = await riskFree(al, i0, i1);
  const runs = models.map((m, k) => { const bt = sliceBT(applyFee(backtest(scheduleOf(m), al, 0, i1, m.rebalance || 'Q'), m.fee, m.feeFreq, m.feeAccrue), i0); return { m: saved[k], bt, sp: perfStats(bt, bb, rf), cal: calendarYears(bt) }; });
  return { runs, bb, sb: perfStats(bb, null, rf), calB: calendarYears(bb), bench, al, i0, i1, rf, rfSrc: src, full: periodFull(al.dates, period, i1) };
}
/* Holdings side by side. lists = [[{t,w}...], ...] (weights in %, any total). Returns one row per ticker with each
   list's weight (normalized to 100), the change vs the base list, and a status vs base; plus overlap/turnover per list. */
function cmpHoldings(lists, base = 0, asIs = false) {   // asIs: weights are already % of the whole model; don't rescale them to 100
  const norm = l => { const g = {}; (l || []).filter(h => h.t && +h.w > 0).forEach(h => g[h.t] = (g[h.t] || 0) + +h.w); const s = asIs ? 100 : Object.values(g).reduce((a, b) => a + b, 0) || 1; Object.keys(g).forEach(k => g[k] = g[k] / s * 100); return g; };
  const W = lists.map(norm), B = W[base] || {};
  const keys = [...new Set(W.flatMap(Object.keys))];
  const rows = keys.map(t => {
    const w = W.map(g => g[t] || 0), d = w.map(x => x - (B[t] || 0));
    const st = w.map((x, i) => i === base ? '' : !B[t] && x ? 'ADDED' : B[t] && !x ? 'REMOVED' : Math.abs(d[i]) < 0.005 ? '' : d[i] > 0 ? 'UP' : 'DOWN');
    return { t, w, d, st, max: Math.max(...w) };
  }).sort((a, b) => (b.w[base] - a.w[base]) || (b.max - a.max) || (a.t < b.t ? -1 : 1));
  const sum = W.map((g, i) => {
    const ks = new Set([...Object.keys(g), ...Object.keys(B)]); let ov = 0, ch = 0;
    ks.forEach(k => { ov += Math.min(g[k] || 0, B[k] || 0); ch += Math.abs((g[k] || 0) - (B[k] || 0)); });
    return { n: Object.keys(g).length, overlap: ov, turnover: ch / 2, added: rows.filter(r => r.st[i] === 'ADDED').length, removed: rows.filter(r => r.st[i] === 'REMOVED').length, changed: rows.filter(r => r.st[i] === 'UP' || r.st[i] === 'DOWN').length };
  });
  return { rows, sum };
}
/* ---- comparison analytics (Compare models page + Click Report) ---- */
/* Each holding's contribution to the model's growth over the window, in growth-of-$1 terms: the sum over days of
   (weight × return × value before the day). Sums exactly to the gross (pre-fee) growth: val_end_gross − 1. */
function dollarContrib(bt) {
  const out = {}; let v = 1; const n = bt.dates.length - 1, g = bt.gross || bt.r;
  for (const t of bt.T) out[t] = 0;
  for (let i = 0; i < n; i++) { for (const t of bt.T) out[t] += (bt.c[t][i] || 0) * v; v *= 1 + g[i]; }
  return { by: out, gross: v - 1, net: bt.val[bt.val.length - 1] - 1, fee: bt.val[bt.val.length - 1] - v };
}
/* Risk contribution: share of portfolio variance from each holding at weights w ({t: weight}, any total), using the
   holdings' daily returns in bt.hr over the window. Returns annualized portfolio vol and each holding's share (sums to 1). */
function riskContrib(bt, w) {
  const T = bt.T.filter(t => (w[t] || 0) > 0 && bt.hr[t] && bt.hr[t].length > 20); if (!T.length) return null;
  const tot = T.reduce((a, t) => a + w[t], 0), W = T.map(t => w[t] / tot), n = bt.hr[T[0]].length;
  const mu = T.map(t => bt.hr[t].reduce((a, x) => a + x, 0) / n);
  const cov = T.map((a, i) => T.map((b, j) => { let s = 0; for (let k = 0; k < n; k++) s += (bt.hr[a][k] - mu[i]) * (bt.hr[b][k] - mu[j]); return s / (n - 1); }));
  const Sw = cov.map(row => row.reduce((a, x, j) => a + x * W[j], 0)), varp = W.reduce((a, x, i) => a + x * Sw[i], 0);
  const share = {}, vol = {}; T.forEach((t, i) => { share[t] = varp > 0 ? W[i] * Sw[i] / varp : 0; vol[t] = Math.sqrt(cov[i][i] * 252); });
  return { vol: Math.sqrt(varp * 252), share, hvol: vol, w: Object.fromEntries(T.map((t, i) => [t, W[i]])) };
}
/* rolling total return over `win` trading days, aligned to dates[win..] */
function rollingRet(val, win) { const o = []; for (let i = win; i < val.length; i++) o.push(val[i] / val[i - win] - 1); return o; }
function drawdownSeries(val) { let pk = -Infinity; return val.map(v => { pk = Math.max(pk, v); return v / pk - 1; }); }
/* the deepest separate drawdowns: [{peak, trough, rec (date or null), depth, days (peak→recovery or →end)}] */
function topDrawdowns(dates, val, k = 3) {
  const out = []; let pk = 0, tr = 0, inDD = false;
  for (let i = 1; i < val.length; i++) {
    if (val[i] >= val[pk]) { if (inDD) { out.push({ pi: pk, ti: tr, ri: i }); inDD = false; } pk = i; tr = i; }
    else { inDD = true; if (val[i] < val[tr]) tr = i; }
  }
  if (inDD) out.push({ pi: pk, ti: tr, ri: null });
  return out.map(d => ({ peak: dates[d.pi], trough: dates[d.ti], rec: d.ri === null ? null : dates[d.ri], depth: val[d.ti] / val[d.pi] - 1, days: (d.ri === null ? val.length - 1 : d.ri) - d.pi }))
    .sort((a, b) => a.depth - b.depth).slice(0, k);
}
function corrOf(a, b) { const n = Math.min(a.length, b.length); if (n < 3) return null; let ma = 0, mb = 0; for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; } ma /= n; mb /= n; let sab = 0, saa = 0, sbb = 0; for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; sab += x * y; saa += x * x; sbb += y * y; } return saa && sbb ? sab / Math.sqrt(saa * sbb) : null; }
/* month-end returns from a value series: [{m:'YYYY-MM', r}] (first month partial) */
/* Calendar-month returns. A month that holds only the window's starting close (e.g. a period starting Dec 31) has no
   returns in it and is not counted (it used to show up as a 13th month at 0%). */
function monthlyOf(dates, val) { const o = []; let prev = val[0], cur = null, last = null, nObs = 0; dates.forEach((d, i) => { const m = d.slice(0, 7); if (cur && m !== cur) { if (nObs) o.push({ m: cur, r: last / prev - 1 }); prev = last; nObs = 0; } cur = m; last = val[i]; if (i > 0) nObs++; }); if (cur && nObs) o.push({ m: cur, r: last / prev - 1 }); return o; }
/* ---- risk next to the S&P 500 (replaced the 1–99 score on Dec 22, 2026: its 30% ceiling was arbitrary, so all-stock models read 55–62) ----
   rel  = the model's volatility ÷ SPY's volatility over the SAME days (1 = as bumpy as the S&P 500). Counts all movement.
   beta = covariance ÷ SPY's variance = rel × correlation. Counts only the movement that lines up with the S&P 500.
   95% six-month range: centered on what T-bills earned (rf ÷ 2), not on the period's own average return, so a strong stretch
   doesn't make the range look safer: rf/2 ± 1.96 × daily σ × √126, assuming normal returns. Worst/best six months: rolling 126-day windows.
   spx = { date: SPY total-return close }; a day counts only when SPY has both that date and the one before it. */
function riskVsSpx(bt, spx, rf = 0) {
  const r = bt.r, n = r.length; if (n < 40) return null;
  const sdOf = a => { const m = mean(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)); };
  const sd = sdOf(r), vol = sd * Math.sqrt(252), mid = (rf || 0) / 2, half = 1.96 * sd * Math.sqrt(126);
  const roll = n >= 126 ? rollingRet(bt.val, 126) : [];
  const out = { vol, mid, lo: mid - half, hi: mid + half, worst6: roll.length ? Math.min(...roll) : null, best6: roll.length ? Math.max(...roll) : null, n6: roll.length, rel: null, beta: null, corr: null, volS: null, nS: 0 };
  const A = [], S = []; if (spx && bt.dates) for (let i = 0; i < n; i++) { const p0 = spx[bt.dates[i]], p1 = spx[bt.dates[i + 1]]; if (p0 > 0 && p1 > 0) { A.push(r[i]); S.push(p1 / p0 - 1); } }
  if (A.length >= 40) {
    const ma = mean(A), ms = mean(S), sa = sdOf(A), ss = sdOf(S);
    if (ss > 0) { const cov = A.reduce((x, a, i) => x + (a - ma) * (S[i] - ms), 0) / (A.length - 1); out.rel = sa / ss; out.beta = cov / (ss * ss); out.corr = sa > 0 ? cov / (sa * ss) : 0; out.volS = ss * Math.sqrt(252); out.nS = A.length; }
  }
  return out;
}
/* ordinary least squares with intercept: y (array), X (array of k columns, each an array). Returns alpha, betas,
   standard errors, t-stats and R². Solves the normal equations by Gauss-Jordan with partial pivoting. */
function olsMulti(y, X) {
  const n = y.length, k = X.length + 1; if (n <= k + 2) return null;
  const col = i => i === 0 ? null : X[i - 1], val = (i, r) => i === 0 ? 1 : X[i - 1][r];
  const A = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => { let s = 0; for (let r = 0; r < n; r++) s += val(i, r) * val(j, r); return s; }));
  const b = Array.from({ length: k }, (_, i) => { let s = 0; for (let r = 0; r < n; r++) s += val(i, r) * y[r]; return s; });
  // invert A
  const M = A.map((row, i) => [...row, ...Array.from({ length: k }, (_, j) => +(i === j))]);
  for (let c = 0; c < k; c++) { let p = c; for (let r = c + 1; r < k; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; if (Math.abs(M[p][c]) < 1e-14) return null; [M[c], M[p]] = [M[p], M[c]]; const d = M[c][c]; for (let j = 0; j < 2 * k; j++) M[c][j] /= d; for (let r = 0; r < k; r++) if (r !== c) { const f = M[r][c]; if (f) for (let j = 0; j < 2 * k; j++) M[r][j] -= f * M[c][j]; } }
  const inv = M.map(row => row.slice(k)), coef = inv.map(row => row.reduce((a, x, j) => a + x * b[j], 0));
  let ssr = 0, my = y.reduce((a, x) => a + x, 0) / n, sst = 0;
  for (let r = 0; r < n; r++) { let f = 0; for (let i = 0; i < k; i++) f += coef[i] * val(i, r); ssr += (y[r] - f) ** 2; sst += (y[r] - my) ** 2; }
  const s2 = ssr / (n - k), se = inv.map((row, i) => Math.sqrt(Math.max(0, row[i] * s2)));
  return { alpha: coef[0], beta: coef.slice(1), se: se.slice(1), seA: se[0], t: coef.slice(1).map((c, i) => se[i + 1] ? c / se[i + 1] : null), tA: se[0] ? coef[0] / se[0] : null, r2: sst ? 1 - ssr / sst : null, n };
}
/* weekly (Friday-close) returns from aligned dates/values, keyed by ISO week end date */
function weeklyOf(dates, val) { const o = {}; let prevV = val[0], lastV = null, lastD = null, wk = null; const wkey = d => { const t = Date.parse(d + 'T00:00:00Z'), day = new Date(t).getUTCDay(); return new Date(t + ((5 - day + 7) % 7) * 864e5).toISOString().slice(0, 10); };
  dates.forEach((d, i) => { const k = wkey(d); if (wk && k !== wk) { o[wk] = lastV / prevV - 1; prevV = lastV; } wk = k; lastV = val[i]; lastD = d; }); if (wk) o[wk] = lastV / prevV - 1; return o; }
/* ---- cheapest mix with less overlap ----
   Find fund weights w (≥ 0, sum 1) that keep a model's exposures while costing less and overlapping less. Minimizes
     A·Σ_k Wk·(H_k·w − h_k)²        holdings exposure gap (look-through stocks, asset classes, sectors, regions, style)
   + B·252·Var(R·w − r)             returns tracking: squared annual tracking error vs the model (daily returns)
   + λ·er·w                          weighted expense ratio (fraction)
   + μ·Σ_{i≠j} w_i·w_j·OV_ij          overlap between the funds chosen (OV = share of holdings in common)
   by projected gradient onto the simplex, then drops the smallest fund and re-solves until at most K funds are
   left, each at least minW. Inputs are plain arrays so the engine can be tested on its own. */
function projSimplex(v) { const u = v.slice().sort((a, b) => b - a); let css = 0, th = 0; for (let i = 0; i < u.length; i++) { css += u[i]; const t = (css - 1) / (i + 1); if (u[i] - t > 0) th = t; } return v.map(x => Math.max(0, x - th)); }
function cheapMix(o) {
  const n = o.er.length, K = o.K || n, minW = o.minW ?? 0.02, A = o.A ?? 1, B = o.B ?? 1, lam = o.lam ?? 0.05, mu = o.mu ?? 0;
  const nk = o.h.length, T = o.r ? o.r.length : 0;
  // quadratic form: f(w) = wᵀQw − 2cᵀw + gᵀw (+ constant)
  const Q = Array.from({ length: n }, () => new Array(n).fill(0)), c = new Array(n).fill(0), g = o.er.map(e => lam * e);
  for (let k = 0; k < nk; k++) { const wk = A * (o.Wk ? o.Wk[k] : 1); if (!wk) continue; for (let i = 0; i < n; i++) { const hi = o.H[i][k]; if (!hi) continue; c[i] += wk * hi * o.h[k]; for (let j = 0; j < n; j++) if (o.H[j][k]) Q[i][j] += wk * hi * o.H[j][k]; } }
  if (T > 2 && B) {
    const mr = o.R.map(x => x.reduce((a, b) => a + b, 0) / T), mt = o.r.reduce((a, b) => a + b, 0) / T, f = B * 252 / (T - 1);
    for (let i = 0; i < n; i++) { let sc = 0; for (let t = 0; t < T; t++) sc += (o.R[i][t] - mr[i]) * (o.r[t] - mt); c[i] += f * sc;
      for (let j = i; j < n; j++) { let s2 = 0; for (let t = 0; t < T; t++) s2 += (o.R[i][t] - mr[i]) * (o.R[j][t] - mr[j]); Q[i][j] += f * s2; if (j !== i) Q[j][i] += f * s2; } }
  }
  if (mu && o.OV) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j) Q[i][j] += mu * o.OV[i][j];
  const solve = act => {
    const idx = act.map((a, i) => a ? i : -1).filter(i => i >= 0), m = idx.length; if (!m) return new Array(n).fill(0);
    // Lipschitz constant of the gradient (2·largest eigenvalue of Q on the active set), by power iteration
    let v = new Array(m).fill(1 / Math.sqrt(m)), L = 1e-12;
    for (let it = 0; it < 60; it++) { const u = idx.map(i => idx.reduce((a, j, q) => a + Q[i][j] * v[q], 0)); const nu = Math.hypot(...u) || 1e-12; L = nu; v = u.map(x => x / nu); }
    const step = 1 / (2 * L + 1e-12);
    let w = new Array(m).fill(1 / m), y = w.slice(), tk = 1;
    for (let it = 0; it < 4000; it++) {   // FISTA (accelerated projected gradient)
      const grad = idx.map((i, p) => 2 * idx.reduce((a, j, q) => a + Q[i][j] * y[q], 0) - 2 * c[i] + g[i]);
      const wn = projSimplex(y.map((x, p) => x - step * grad[p])), tn = (1 + Math.sqrt(1 + 4 * tk * tk)) / 2;
      let diff = 0; y = wn.map((x, p) => { diff += Math.abs(x - w[p]); return x + (tk - 1) / tn * (x - w[p]); }); w = wn; tk = tn;
      if (diff < 1e-10) break;
    }
    const full = new Array(n).fill(0); idx.forEach((i, p) => full[i] = w[p]); return full;
  };
  const act = new Array(n).fill(true); (o.exclude || []).forEach(i => act[i] = false);
  let w = solve(act);
  for (let guard = 0; guard < n; guard++) {
    const on = w.map((x, i) => act[i] && x > 1e-6 ? i : -1).filter(i => i >= 0);
    act.forEach((a, i) => { if (a && !on.includes(i)) act[i] = false; });
    const small = on.filter(i => w[i] < minW);
    if (on.length <= K && !small.length) break;
    const drop = on.reduce((a, i) => w[i] < w[a] ? i : a, on[0]); act[drop] = false; w = solve(act);
  }
  const obj = wv => { let q = 0; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) q += wv[i] * Q[i][j] * wv[j]; return q - 2 * c.reduce((a, x, i) => a + x * wv[i], 0) + g.reduce((a, x, i) => a + x * wv[i], 0); };
  return { w: w.map(x => x < 1e-6 ? 0 : x), obj: obj(w) };
}
/* ---- custom assets (#CODE) ----
   An asset with no market feed (a house, farmland, a business, a coin, an annuity, a private fund, a single bond…)
   is a list of dated valuations plus optional yearly income. customSeriesFrom turns it into a daily total-return
   series on market trading dates so models, back-tests and comparisons treat it like any ticker:
   · between valuations the value moves geometrically (a constant daily rate); after the last one it stays flat
   · income minus costs (% a year: rent, cash rent, interest, an annuity's credited rate; upkeep, storage) accrues daily, reinvested
   · appraisal smoothing can be corrected (Geltner): period returns r* = (r − ρ·r₋₁) / (1 − ρ), ρ = lag-1
     autocorrelation of the valuation-to-valuation returns (estimated when there are 8+ of them, or typed in). */
const ASSET_KINDS = [['real', 'Real estate', 'Real estate'], ['land', 'Land / farmland', 'Real estate'], ['biz', 'Private business', 'Private equity'], ['pe', 'Private fund / alternative', 'Alternatives'], ['coll', 'Collectible', 'Collectibles'], ['metal', 'Precious metal (physical)', 'Precious metals'], ['annuity', 'Annuity', 'Annuities'], ['bond', 'Single bond / note', 'Bonds'], ['stock', 'Private or single stock', 'Stocks'], ['cash', 'Cash / CD', 'Cash'], ['other', 'Other', 'Other']];
const assetKind = k => ASSET_KINDS.find(x => x[0] === k) || ASSET_KINDS[ASSET_KINDS.length - 1];
function assetByRef(t) { const c = String(t || '').replace(/^#/, '').toUpperCase(); return (WS.assets || []).find(a => String(a.code || '').toUpperCase() === c) || null; }
function assetRho(pts) {
  const r = []; for (let i = 1; i < pts.length; i++) if (pts[i - 1][1] > 0) r.push(pts[i][1] / pts[i - 1][1] - 1);
  if (r.length < 8) return null; const m = r.reduce((a, b) => a + b, 0) / r.length; let num = 0, den = 0;
  for (let i = 0; i < r.length; i++) { den += (r[i] - m) ** 2; if (i) num += (r[i] - m) * (r[i - 1] - m); }
  return den ? Math.max(0, Math.min(0.9, num / den)) : null;
}
function customSeriesFrom(a, tdates) {
  let pts = (a.pts || []).filter(p => p && p[0] && isFinite(+p[1]) && +p[1] > 0).map(p => [String(p[0]).slice(0, 10), +p[1]]).sort((x, y) => x[0] < y[0] ? -1 : 1);
  pts = pts.filter((p, i) => !i || p[0] !== pts[i - 1][0]);
  if (!pts.length) return null;
  let rho = null; if (a.desmooth) { rho = a.rho !== undefined && a.rho !== null && a.rho !== '' ? +a.rho : assetRho(pts); if (!isFinite(rho) || rho <= 0) rho = null; else rho = Math.min(0.9, rho); }   // a typed ρ ≥ 1 divided by zero (audit Dec 20, 2026)
  if (rho && pts.length > 2) {   // de-smooth period returns, keep the first value and the dates
    const out = [pts[0]]; let prev = null;
    for (let i = 1; i < pts.length; i++) { const r = pts[i][1] / pts[i - 1][1] - 1, rs = prev === null ? r : (r - rho * prev) / (1 - rho); prev = r; out.push([pts[i][0], out[i - 1][1] * Math.max(0.01, 1 + rs)]); }
    pts = out;
  }
  const d0 = pts[0][0], dates = tdates.filter(d => d >= d0); if (!dates.length || dates[0] !== d0) dates.unshift(d0);
  const yd = ((+a.yld || 0) - (+a.cost || 0)) / 100, dayMs = 864e5, t = d => Date.parse(d + 'T00:00:00Z');
  const c = []; let j = 0;
  for (const d of dates) {
    while (j + 1 < pts.length && pts[j + 1][0] <= d) j++;
    let v;
    if (j + 1 < pts.length) { const [da, va] = pts[j], [db, vb] = pts[j + 1], f = (t(d) - t(da)) / (t(db) - t(da)); v = va * Math.pow(vb / va, f); }
    else v = pts[pts.length - 1][1];
    c.push(v);
  }
  // income: reinvested daily on calendar time
  const ac = c.slice(); let acc = 1;
  for (let i = 1; i < dates.length; i++) { acc *= Math.pow(1 + yd, (t(dates[i]) - t(dates[i - 1])) / dayMs / 365.25); ac[i] = c[i] * acc; }
  const gaps = pts.slice(1).map((p, i) => (t(p[0]) - t(pts[i][0])) / dayMs).sort((x, y) => x - y);
  return { d: dates, c, ac, rho, obsDays: gaps.length ? gaps[gaps.length >> 1] : null };
}
async function customSeries(ref) {
  const a = assetByRef(ref); if (!a) return null;
  const spy = await prices('SPY'); const td = spy && spy.d ? spy.d : [];
  const r = customSeriesFrom(a, td); if (!r) return null;
  const k = 100 / r.ac[0], ac = r.ac.map(v => v * k);
  return { t: ref.toUpperCase(), d: r.d, o: ac, h: ac, l: ac, c: r.c.map(v => v * k), ac, v: ac.map(() => 0), src: 'custom', rho: r.rho, obsDays: r.obsDays, _prep: true };
}
/* trailing return from a value series ending at its last date. key: '1D','1W','MTD','QTD','YTD','1M','3M','6M','1Y','3Y','5Y','10Y'
   returns null when the series doesn't reach back far enough; 3Y+ are annualized (CAGR) */
function trailing(bt, key) {
  const d = bt.dates, v = bt.val, e = d.length - 1; if (e < 1) return null;
  const P = { '1D': 1, '1W': 'w', 'MTD': 'mtd', 'QTD': 'qtd', 'YTD': 'ytd', '1M': 'm1', '3M': 'm3', '6M': 'm6', '1Y': 'y1', '3Y': 'y3', '5Y': 'y5', '10Y': 'y10', '20Y': 'y20' }[key];
  let i0;
  if (P === 'w') { const t = new Date(d[e] + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() - 7); const ds = t.toISOString().slice(0, 10); if (d[0] > ds) return null; i0 = _onOrBefore(d, ds); }
  else { if (!periodFull(d, P, e)) return null; i0 = periodStart(d, P, e); }
  const R = v[e] / v[i0] - 1, yrs = /^(\d+)Y$/.exec(key); const y = yrs ? +yrs[1] : 0;
  return y >= 2 ? Math.pow(1 + R, 1 / y) - 1 : R;
}
/* Brinson-Fachler attribution by a classification, computed daily on drifted weights and Carino-linked
   so allocation + selection (+ fees) add up exactly to the model's return minus the benchmark's.
   Selection includes interaction (Koyfin convention). A class missing from one side uses the other side's
   return for that day (so it is all allocation or all selection, never a fake loss). */
function attribution(r, classify) {
  const { bt, bb } = r, n = bt.r.length, Rp = r.sp.R, Rb = r.sb.R;
  const clsP = {}, clsB = {}; bt.T.forEach(t => clsP[t] = classify(t)); bb.T.forEach(t => clsB[t] = classify(t));
  const C = [...new Set([...Object.values(clsP), ...Object.values(clsB)])];
  const A = Object.fromEntries(C.map(c => [c, { alloc: [], sel: [], wp: 0, wb: 0, gp: 1, gb: 1, hold: {} }]));
  const gross = bt.gross || bt.r;
  for (let i = 0; i < n; i++) {
    const rbD = bb.r[i];
    for (const c of C) {
      let wp = 0, xp = 0, wb = 0, xb = 0;
      bt.T.forEach(t => { if (clsP[t] === c) { wp += bt.wd[t][i]; xp += bt.wd[t][i] * bt.hr[t][i]; } });
      bb.T.forEach(t => { if (clsB[t] === c) { wb += bb.wd[t][i]; xb += bb.wd[t][i] * bb.hr[t][i]; } });
      const rpc = wp > 1e-12 ? xp / wp : null, rbc = wb > 1e-12 ? xb / wb : null;
      const rbx = rbc ?? rbD, rpx = rpc ?? rbx;   // group missing from benchmark -> judged against the whole benchmark
      const a = A[c]; a.alloc.push((wp - wb) * (rbx - rbD)); a.sel.push(wp * (rpx - rbx));
      a.wp += wp; a.wb += wb; if (rpc !== null) a.gp *= 1 + rpc; if (rbc !== null) a.gb *= 1 + rbc;
      bt.T.forEach(t => { if (clsP[t] === c) { const h = a.hold[t] = a.hold[t] || { sel: [], w: 0 }; h.sel.push(bt.wd[t][i] * (bt.hr[t][i] - rbx)); h.w += bt.wd[t][i]; } else if (a.hold[t]) a.hold[t].sel.push(0); });
    }
  }
  const L = arr => carinoActive(arr, Rp, Rb, bt.r, bb.r);
  const rows = C.map(c => { const a = A[c]; const alloc = L(a.alloc), sel = L(a.sel); return { c, wp: a.wp / n, wb: a.wb / n, rp: a.wp ? a.gp - 1 : null, rb: a.wb ? a.gb - 1 : null, alloc, sel, tot: alloc + sel, hold: Object.entries(a.hold).map(([t, h]) => ({ t, w: h.w / n, sel: L(h.sel.concat(new Array(Math.max(0, n - h.sel.length)).fill(0))) })) }; });
  const fee = bt.feeDaily ? L(bt.feeDaily) : 0;
  return { rows, fee, Rp, Rb, active: Rp - Rb, alloc: rows.reduce((s, x) => s + x.alloc, 0), sel: rows.reduce((s, x) => s + x.sel, 0), grossCheck: gross };
}

/* ---------- Stress tests & factor coefficients ---------- */
const SCENARIOS = [
  ['Dot-com bust', '2000-03-24', '2002-10-09'],
  ['Global Financial Crisis', '2007-10-09', '2009-03-09'],
  ['GFC rebound', '2009-03-09', '2010-04-23'],
  ['2011 debt ceiling / Euro crisis', '2011-04-29', '2011-10-03'],
  ['2015–16 oil & China slowdown', '2015-05-21', '2016-02-11'],
  ['Q4 2018 Fed tightening', '2018-09-20', '2018-12-24'],
  ['COVID crash', '2020-02-19', '2020-03-23'],
  ['COVID rebound', '2020-03-23', '2020-08-18'],
  ['2022 inflation & rate shock', '2022-01-03', '2022-10-12'],
  ['2023 rate spike', '2023-07-31', '2023-10-27'],
  ['2025 tariff shock', '2025-02-19', '2025-04-08'],
];
/* Most recent S&P 500 pullback: highest close in the past year, then the low after it */
async function latestPullback() {
  const s = await prices('SPY'); if (!s) return null;
  const n = s.ac.length, i0 = Math.max(0, n - 252); let pk = i0;
  for (let i = i0; i < n; i++) if (s.ac[i] > s.ac[pk]) pk = i;
  let lo = pk; for (let i = pk; i < n; i++) if (s.ac[i] < s.ac[lo]) lo = i;
  if (lo === pk || s.ac[lo] / s.ac[pk] - 1 > -0.03) return null;
  return [`Latest pullback (S&P peak to low)`, s.d[pk], s.d[lo]];
}
/* Run each scenario window for a set of {name, targets, rebalance}; null when history doesn't reach back */
async function stressTable(entries, al) {
  const sc = [...SCENARIOS]; const lp = await latestPullback(); if (lp) sc.push(lp);
  return sc.map(([name, a, b]) => {
    if (!al.dates.length || al.dates[0] > a || al.dates[al.dates.length - 1] < b) return { name, a, b, res: entries.map(() => null) };
    let i0 = 0; while (i0 + 1 < al.dates.length && al.dates[i0 + 1] <= a) i0++;
    let i1 = i0; while (i1 + 1 < al.dates.length && al.dates[i1 + 1] <= b) i1++;
    return { name, a, b, res: entries.map(e => { const bt = applyFee(backtest(e.targets, al, i0, i1, e.rebalance || 'Q'), e.fee, e.feeFreq); let pk = 1, dd = 0; bt.val.forEach(v => { pk = Math.max(pk, v); dd = Math.min(dd, v / pk - 1); }); return { R: bt.val[bt.val.length - 1] - 1, dd }; }) };
  });
}
/* least squares y = a + b1*x1 + ... ; returns {b:[...], r2} */
function ols(y, X) {
  const n = y.length, k = X.length + 1;
  const rows = y.map((_, i) => [1, ...X.map(x => x[i])]);
  const A = Array.from({ length: k }, () => new Array(k).fill(0)), v = new Array(k).fill(0);
  rows.forEach((r, i) => { for (let p = 0; p < k; p++) { v[p] += r[p] * y[i]; for (let q = 0; q < k; q++) A[p][q] += r[p] * r[q]; } });
  for (let p = 0; p < k; p++) { let m = p; for (let q = p + 1; q < k; q++) if (Math.abs(A[q][p]) > Math.abs(A[m][p])) m = q; [A[p], A[m]] = [A[m], A[p]]; [v[p], v[m]] = [v[m], v[p]]; for (let q = p + 1; q < k; q++) { const f = A[q][p] / A[p][p]; for (let z = p; z < k; z++) A[q][z] -= f * A[p][z]; v[q] -= f * v[p]; } }
  const b = new Array(k).fill(0); for (let p = k - 1; p >= 0; p--) { let s = v[p]; for (let q = p + 1; q < k; q++) s -= A[p][q] * b[q]; b[p] = s / A[p][p]; }
  const fit = rows.map(r => r.reduce((s, x, j) => s + x * b[j], 0)), my = mean(y);
  const ssr = y.reduce((s, yi, i) => s + (yi - fit[i]) ** 2, 0), sst = y.reduce((s, yi) => s + (yi - my) ** 2, 0);
  return { b: b.slice(1), a: b[0], r2: sst ? 1 - ssr / sst : 0 };
}
const FACTORS = [['SPY', 'U.S. stocks'], ['IEF', 'Interest rates (7–10Y Treasuries)'], ['HYG', 'Credit (high yield)'], ['EFA', 'International stocks'], ['GLD', 'Gold'], ['UUP', 'U.S. dollar']];
/* Factor coefficients from the last ~3 years of daily returns, plus shock estimates */
async function factorProfile(bt) {
  const N = Math.min(756, bt.r.length); if (N < 120) return null;
  const dates = bt.dates.slice(-N - 1), y = bt.r.slice(-N);
  const fr = {};
  for (const [f] of FACTORS) {
    const s = await prices(f); if (!s) continue;
    const mp = new Map(s.d.map((d, i) => [d, s.ac[i]]));
    let last = null; const lv = dates.map(d => { if (mp.has(d)) last = mp.get(d); return last; });
    if (lv[0] === null) continue;
    fr[f] = lv.slice(1).map((v, i) => lv[i] ? v / lv[i] - 1 : 0);
  }
  const single = Object.keys(fr).map(f => { const o = ols(y, [fr[f]]); return { f, beta: o.b[0], corr: cov(y, fr[f]) / (sd(y) * sd(fr[f]) || 1), r2: o.r2 }; });
  let two = null;
  if (fr.SPY && fr.IEF) { const o = ols(y, [fr.SPY, fr.IEF]); two = { eq: o.b[0], rate: o.b[1], r2: o.r2, alphaAnn: o.a * 252 }; }
  const IEF_DUR = 7.0;  // approx. duration of 7–10Y Treasuries: +1% yield ≈ −7% price
  const shocks = two ? [
    ['Stocks −10%', two.eq * -0.10], ['Stocks −20%', two.eq * -0.20], ['Stocks −30%', two.eq * -0.30],
    ['Rates +1% (bonds fall)', two.rate * -IEF_DUR / 100], ['Rates −1% (bonds rally)', two.rate * IEF_DUR / 100],
    ['2022-style: stocks −20% & rates +2%', two.eq * -0.20 + two.rate * -2 * IEF_DUR / 100],
    ['Flight to safety: stocks −20% & rates −1%', two.eq * -0.20 + two.rate * IEF_DUR / 100],
  ] : [];
  return { single, two, shocks, from: dates[0], to: dates[dates.length - 1] };
}
/* Several models on one shared calendar (same start date, same proxies) */
async function runSet(models, benchStr, period) {
  const bench = parseBlend(benchStr || 'SPY');
  const all = [...new Set([...models.flatMap(m => tickersOf(m)), ...bench.map(b => b.t)])];
  const al = await alignSeries(all, proxiesOf(models), { gross: benchGross(bench, models), live: liveTickers(models, bench) });
  if (al.dates.length < 3) return { error: 'Not enough price history yet for these tickers.', al };
  const i1 = al.dates.length - 1, i0 = periodStart(al.dates, period);
  const { rf, src } = await riskFree(al, i0, i1);
  const bg = {}; bench.forEach(b => bg[b.t] = (bg[b.t] || 0) + b.w);
  const bb = sliceBT(backtest(bg, al, 0, i1, 'M'), i0);
  const res = models.map(m => { const tg = scheduleOf(m); const bt = sliceBT(applyFee(backtest(tg, al, 0, i1, m.rebalance || 'Q'), m.fee, m.feeFreq, m.feeAccrue), i0); return { m, tg, bt, s: perfStats(bt, bb, rf), cal: calendarYears(bt) }; });
  return { al, i0, i1, rf, rfSrc: src, bb, sb: perfStats(bb, null, rf), calB: calendarYears(bb), res, bench };
}
const PROXY_HINT = [[/tech/i, 'XLK'], [/large growth/i, 'QQQ'], [/large value/i, 'IWD'], [/large blend/i, 'SPY'], [/mid/i, 'IJH'], [/small/i, 'IWM'], [/foreign large|developed|eafe/i, 'EFA'], [/emerging/i, 'EEM'], [/high yield/i, 'HYG'], [/long gov|long-term/i, 'TLT'], [/short/i, 'SHY'], [/bond|core/i, 'AGG'], [/health/i, 'XLV'], [/financ/i, 'XLF'], [/energy|natural res/i, 'XLE'], [/real estate/i, 'VNQ'], [/utilit/i, 'XLU'], [/communica/i, 'VOX'], [/consumer cyc|discret/i, 'XLY'], [/consumer def|staples/i, 'XLP'], [/semicond/i, 'SMH'], [/industr/i, 'XLI'], [/dividend/i, 'DVY']];
function suggestProxy(t) { const m = metaOf(t); const txt = `${m.category || ''} ${m.name || nameOf(t)}`; for (const [re, p] of PROXY_HINT) if (re.test(txt) && p !== t) return p; return 'SPY'; }

/* ---------- Historical prices & IRS date-of-death valuation ----------
   Price files are split-adjusted; `acts` (data/actions/<T>.json) holds splits/dividends so any day can be shown
   "as traded" (the actual price that day) by multiplying back the splits that happened after it. */
const splitFactorAfter = (acts, ds) => ((acts && acts.splits) || []).filter(([d]) => d > ds).reduce((a, [, r]) => a * r, 1);
function barAt(s, i, acts, asTraded = true, basisDate = null) {
  // basisDate: express prices per share as held on that date (so bars on both sides of a split are comparable)
  const f = asTraded ? splitFactorAfter(acts, basisDate || s.d[i]) : 1, m = x => isNum(x) ? x * f : null;
  return { d: s.d[i], o: m(s.o && s.o[i]), h: m(s.h && s.h[i]), l: m(s.l && s.l[i]), c: m(s.c[i]), ac: s.ac[i], v: s.v ? (isNum(s.v[i]) ? s.v[i] / f : null) : null, f };
}
const _idx = (d, ds) => { let lo = 0, hi = d.length - 1; while (lo <= hi) { const m = (lo + hi) >> 1; if (d[m] === ds) return m; if (d[m] < ds) lo = m + 1; else hi = m - 1; } return -1; };
/* position of a date on the market calendar (SPY's trading days): a trading day gets its index; a weekend or
   holiday sits half-way between its neighbours, so a Saturday is "half a day" from both Friday and Monday. */
function calRank(cal, ds) { const i = _idx(cal, ds); if (i >= 0) return i; const j = _onOrBefore(cal, ds); return j + 0.5; }
/* Fair market value per share on a valuation date, per Treas. Reg. §20.2031-2(b) (exchange-traded: stocks, ETFs)
   or §20.2031-8(b) (mutual funds: NAV that day, else the last NAV before it). Returns the audit trail too. */
function irsValue(s, acts, cal, ds, kind, basis = null) {   // basis: price per share as held on this date (default: the valuation date)
  if (!s || !s.d || !s.d.length) return { err: 'No price history' };
  if (ds < s.d[0]) return { err: `Price history starts ${s.d[0]}` };
  if (ds > s.d[s.d.length - 1]) return { err: `Latest price on file is ${s.d[s.d.length - 1]}` };
  const i = _idx(s.d, ds);
  if (kind === 'nav') {
    const j = i >= 0 ? i : _onOrBefore(s.d, ds), b = barAt(s, j, acts, true, basis || ds);
    return { fmv: b.c, method: i >= 0 ? 'NAV (redemption price) on the date — Reg. §20.2031-8(b)' : `No NAV that day; last NAV before it (${b.d}) — Reg. §20.2031-8(b)`, used: [{ ...b, mean: b.c, w: 1 }], factor: b.f };
  }
  const hasHL = k => isNum(s.h && s.h[k]) && isNum(s.l && s.l[k]) && s.h[k] > 0 && s.l[k] > 0;
  if (i >= 0 && hasHL(i)) { const b = barAt(s, i, acts, true, basis || ds); return { fmv: (b.h + b.l) / 2, method: 'Mean of the high and low on the date — Reg. §20.2031-2(b)(1)', used: [{ ...b, mean: (b.h + b.l) / 2, w: 1 }], factor: b.f }; }
  // no sales that day: weighted average of the means on the nearest trading days before and after,
  // weighted inversely by the number of trading days from each to the valuation date
  let ib = (i >= 0 ? i : _onOrBefore(s.d, ds) + 1) - 1; while (ib >= 0 && !hasHL(ib)) ib--;
  let ia = i >= 0 ? i + 1 : _onOrBefore(s.d, ds) + 1; while (ia < s.d.length && !hasHL(ia)) ia++;
  const B = ib >= 0 ? barAt(s, ib, acts, true, basis || ds) : null, A = ia < s.d.length ? barAt(s, ia, acts, true, basis || ds) : null;
  if (!B && !A) return { err: 'No high/low prices near that date' };
  if (!A || !B) { const x = A || B; return { fmv: (x.h + x.l) / 2, method: `Only one side available — mean of high and low on ${x.d}`, used: [{ ...x, mean: (x.h + x.l) / 2, w: 1 }], factor: x.f, warn: 'The regulation calls for trading days on both sides; check this one.' }; }
  const C = cal && cal.length ? cal : s.d, r0 = calRank(C, ds);
  const a = r0 - calRank(C, B.d), b = calRank(C, A.d) - r0;           // trading days before / after
  const mB = (B.h + B.l) / 2, mA = (A.h + A.l) / 2;
  return { fmv: (b * mB + a * mA) / (a + b), method: `${_idx(C, ds) >= 0 ? 'No sales of this security that day' : 'Not a trading day'} — weighted average of the means on ${B.d} and ${A.d}, weighted inversely by trading days (${a === b ? 'equal weights' : `${fmtN(a)} before, ${fmtN(b)} after`}) — Reg. §20.2031-2(b)(1)`, used: [{ ...B, mean: mB, w: b / (a + b) }, { ...A, mean: mA, w: a / (a + b) }], factor: B.f };
}
const fmtN = x => Number.isInteger(x) ? String(x) : x.toFixed(1);
/* A line's value in whole cents (half a cent rounds up), so the total adds up the way an estate valuation report's does */
const cents = v => Math.round(v * 100 + 1e-6) / 100;
/* Official figures typed from an estate valuation report replace the feed's. o = {h, l} (mean) or {p} (price per share); blanks keep ours. */
function officialValue(v, o) {
  const has = x => isNum(x) && x > 0; if (!o || !(has(o.h) || has(o.l) || has(o.p))) return v;
  if (has(o.p)) return { ...v, err: null, fmv: o.p, official: true, method: 'Official price per share, typed in', used: [], feed: v };
  const u = v.used && v.used.length === 1 ? v.used[0] : {}, h = has(o.h) ? o.h : u.h, l = has(o.l) ? o.l : u.l;
  if (!has(h) || !has(l) || h < l) return { ...v, warn: 'The typed high and low do not work together (the high must be at or above the low), so they were ignored.' };
  const mean = (h + l) / 2;
  return { ...v, err: null, fmv: mean, official: true, used: [{ ...u, h, l, mean, w: 1 }], method: `Mean of the high and low — Reg. §20.2031-2(b)(1), using the official ${has(o.h) && has(o.l) ? 'high and low' : has(o.h) ? 'high (our low)' : 'low (our high)'} typed in`, feed: v };
}
/* Possible stray prints: a day's high (or low) made in a single minute, well away from every other minute of the regular session.
   Flags only, never changes a value. m = 1-minute bars {ts, h, l}; returns [{side, px, next, min}] where next = the most extreme price in any other minute. */
function strayPrints(m, day, hi, lo) {
  const B = []; ((m && m.ts) || []).forEach((ts, i) => { const e = etParts(ts); if (e.date === day && e.min >= 570 && e.min < 960 && isNum(m.h[i]) && isNum(m.l[i])) B.push({ min: e.min, h: m.h[i], l: m.l[i] }); });
  if (B.length < 60 || !isNum(hi) || !isNum(lo)) return [];
  const rg = B.map(b => b.h - b.l).sort((a, b) => a - b), med = rg[rg.length >> 1], out = [];
  const side = (k, px, sg) => {
    const s = [...B].sort((a, b) => sg * (b[k] - a[k])), top = s[0], nx = s[1][k], gap = sg * (px - nx);
    if (Math.abs(top[k] / px - 1) > .002) return;                      // the minute bars don't contain this price (split basis, other feed): nothing to say
    if (gap / px >= .004 && gap >= 4 * med) out.push({ side: k === 'h' ? 'high' : 'low', px, next: nx, min: top.min });
  };
  side('h', hi, 1); side('l', lo, -1);
  return out;
}
/* Bond and ultra-short mutual funds usually accrue income daily and pay it at month-end. For a fund whose payouts go ex at month-end,
   estimate the income earned from the 1st through the date of death: the payout that later covered that month if it is on file, else last month's daily rate. */
function fundAccrual(acts, ds) {
  const D0 = ((acts && acts.divs) || []).filter(([d, a]) => a > 0), dim = d => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 0)).getUTCDate();
  const ends = D0.filter(([d]) => +d.slice(8, 10) >= dim(d) - 3), mon = d => +d.slice(0, 4) * 12 + +d.slice(5, 7), M = mon(ds);
  const by = new Map(ends.map(([d, a]) => [mon(d), [d, a]]));
  if (![1, 2, 3, 4].every(k => by.has(M - k))) return null;             // not a monthly, month-end payer
  const own = by.get(M), day = +ds.slice(8, 10); if (own && own[0] <= ds) return null;   // that month's payout already went ex
  const src = own || by.get(M - 1), f = splitFactorAfter(acts, ds);
  return { amt: src[1] * f / dim(src[0]) * day, days: day, from: src[0], known: !!own };
}
/* alternate valuation date: six months after death (same day of the month, or the last day if that month is shorter) */
function avdDate(ds) { return _shiftD(ds, -6); }
/* dividends that went ex within the 45 days before death (possible receivable per Reg. §20.2031-2(i)), per share as held on the
   date of death (a split between the ex-date and death is undone; audit Dec 20, 2026: it used the ex-date's share basis) */
function exDividendsNear(acts, ds, days = 45) {
  const lo = new Date(Date.parse(ds) - days * 864e5).toISOString().slice(0, 10);
  // Reg. §20.2031-2(i): a dividend is a receivable when death falls on/after the ex-date but before payment.
  // FMP rows carry [ex, amount, pay, record, declared, paid]; older Yahoo rows have no pay date -> 'check'.
  return ((acts && acts.divs) || []).filter(([d]) => d > lo && d <= ds).map(([d, amt, pay, rec]) => ({ d, amt: amt * splitFactorAfter(acts, ds), pay: pay || null, rec: rec || null, status: !pay ? 'check' : pay > ds ? 'receivable' : 'paid' }));
}
