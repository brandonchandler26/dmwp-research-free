/* ===== Version History ("rate my past decisions") — Models › Version History =====
   Every save of a model is in m.log with the holdings after the save. Composites log their own auto-update whenever a
   sleeve changes, so a change to the Equity model shows up as a new version of every composite built on it.
   versionsOf() turns the log into numbered versions. Each version is back-tested on its own from the day it was created,
   as if it had never been changed again; the actual record is the chain of versions, each one live from its creation
   until the next change. A change "added value" when the new version beat the version it replaced over the same days. */

const VER_META = /^(Benchmark|Rebalancing|Advisory fee|Fee collection|Accrue unbilled fee|Name):/;
const verKey = hs => JSON.stringify((hs || []).filter(h => h && h.t && +h.w > 0).map(h => [h.t, +(+h.w).toFixed(6)]).sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
/* market-day of a save (exchange time zone), so a 7 pm save counts for that day's close */
function verDay(iso) {
  const d = new Date(iso); if (isNaN(d)) return null;
  try { return d.toLocaleDateString('en-CA', { timeZone: (typeof TZ === 'function' && TZ()) || 'America/New_York' }); } catch (e) { return d.toISOString().slice(0, 10); }
}
/* holdings before a logged save, rebuilt from its change lines: "Added X 5%", "X 5% → 7%", "Removed X (was 5%)" */
function verUnapply(hs, changes) {
  const A = new Map((hs || []).map(h => [h.t, { ...h }]));
  for (const c of changes || []) {
    if (VER_META.test(c)) continue; let r;
    if ((r = /^Added (.+) (-?[\d.e+-]+)%$/.exec(c))) A.delete(r[1]);
    else if ((r = /^Removed (.+) \(was (-?[\d.e+-]+)%\)$/.exec(c))) A.set(r[1], { t: r[1], w: +r[2] });
    else if ((r = /^(.+) (-?[\d.e+-]+)% → (-?[\d.e+-]+)%$/.exec(c))) A.set(r[1], { ...(A.get(r[1]) || { t: r[1] }), w: +r[2] });
  }
  return [...A.values()].filter(h => +h.w > 0).sort((a, b) => b.w - a.w);
}
/* [{n, day (null = original), holdings, notes[], logAts[], merged, changes[]}] oldest first */
function versionsOf(m) {
  const L = (m.log || []).filter(x => x && Array.isArray(x.holdings)).slice().reverse();
  const V = [];
  const add = o => {
    let last = V[V.length - 1];
    if (last && verKey(last.holdings) === verKey(o.holdings)) {           // name / fee / note-only save: same allocation
      if (o.notes[0] && !last.original && !last.notes.includes(o.notes[0])) last.notes.push(o.notes[0]);
      return;
    }
    // several saves on one market day: daily prices can't tell them apart, so the day's last save is the version
    if (last && !last.original && last.day && o.day && o.day <= last.day) {
      V.pop(); o.merged = (last.merged || 1) + (o.merged || 1); o.notes = [...last.notes, ...o.notes]; o.logAts = [...last.logAts, ...o.logAts];
      o.day = last.day > o.day ? o.day : last.day; last = V[V.length - 1];
      if (last && verKey(last.holdings) === verKey(o.holdings)) return;     // changed and changed back the same day
    }
    V.push(o);
  };
  if (L.length) {
    const before = verUnapply(L[0].holdings, L[0].changes);
    if (before.length && verKey(before) !== verKey(L[0].holdings)) V.push({ day: null, original: true, holdings: before, notes: [], logAts: [] });
    for (const x of L) add({ day: x.eff || verDay(x.at), holdings: JSON.parse(JSON.stringify(x.holdings)), notes: x.note ? [x.note] : [], logAts: [x.at] });
    if (V.length) V[0].original = true;     // the first version is the "never changed" baseline however it was made
  }
  if (!V.length) V.push({ day: null, original: true, holdings: JSON.parse(JSON.stringify(m.holdings || [])), notes: [], logAts: [] });
  const cur = (m.holdings || []).filter(h => +h.w > 0);
  if (cur.length && verKey(V[V.length - 1].holdings) !== verKey(cur)) add({ day: verDay(new Date().toISOString()), holdings: JSON.parse(JSON.stringify(cur)), notes: ['(change made outside the editor log)'], logAts: [], unlogged: true });
  const vn = m.verNotes || {};
  V.forEach((v, i) => {
    v.n = i + 1;
    v.changes = i ? modelDiffH(V[i - 1].holdings, v.holdings) : [];
    if (v.original && vn.orig) v.notes = [vn.orig, ...v.notes];
  });
  return V;
}
const modelDiffH = (a, b) => typeof modelDiff === 'function' ? modelDiff({ holdings: a }, { holdings: b }).filter(c => !VER_META.test(c)) : [];

/* ---------- engine (pure, tested in tests/test_versions.js) ---------- */
const verAt = (r, d) => { if (!r || !r.dates.length) return null; const j = _onOrBefore(r.dates, d); return j < 0 ? null : r.val[j]; };
/* return of a run between two days; null when the run doesn't reach back to d0 */
function verRet(r, d0, d1) {
  if (!r || !r.dates.length || r.dates[0] > d0 || d1 < d0) return null;
  const a = verAt(r, d0), b = verAt(r, d1); return isNum(a) && isNum(b) && a ? b / a - 1 : null;
}
/* axis: dates; runs[k] = {dates, val} for version k, run from the close of its creation day (V1 from its first price);
   starts[k] = creation day (ignored for k = 0). Returns, on the axis from s0 to s1 (growth units, 1 at s0):
   L = the actual record (chain of versions), lines[k] = {y, st, liveTo} version k from max(created, s0), branching off L. */
function verChain(axis, runs, starts, s0 = 0, s1 = axis.length - 1) {
  const look = runs.map(r => {
    if (!r || !r.dates.length) return null;
    const mp = new Map(r.dates.map((d, i) => [d, r.val[i]])), a = new Array(axis.length).fill(null), d0 = r.dates[0], d1 = r.dates[r.dates.length - 1];
    let last = null; for (let j = 0; j < axis.length; j++) { const v = mp.get(axis[j]); if (v !== undefined) last = v; if (axis[j] >= d0 && axis[j] <= d1) a[j] = last; }
    return a;
  });
  while (s0 < s1 && look[0] && look[0][s0] === null) s0++;
  const raw = starts.map((d, k) => k === 0 || !d ? -1 : _onOrBefore(axis, d));
  const L = new Array(axis.length).fill(null); L[s0] = 1;
  for (let j = s0 + 1; j <= s1; j++) {
    let a = null;
    for (let q = runs.length - 1; q >= 0; q--) if (raw[q] < j && look[q] && look[q][j] !== null && look[q][j - 1] !== null) { a = look[q]; break; }
    L[j] = a ? L[j - 1] * a[j] / a[j - 1] : L[j - 1];
  }
  const lines = runs.map((r, k) => {
    const a = look[k]; if (!a) return null;
    let st = k === 0 ? s0 : Math.max(s0, raw[k]); while (st <= s1 && a[st] === null) st++;
    if (st > s1) return null;
    const base = L[st] / a[st], y = axis.map((_, j) => j >= st && j <= s1 && a[j] !== null ? a[j] * base : null);
    const nxt = k + 1 < runs.length ? raw[k + 1] : Infinity;
    return { y, st, liveTo: nxt === Infinity || nxt >= s1 ? null : Math.max(st, nxt) };
  });
  return { L: L.map((v, j) => j >= s0 && j <= s1 ? v : null), lines, raw, s0 };
}
/* one version as a stand-alone model: back-tested from the close of `startDay` (V1: from its first common price) */
async function verRun(m, holdings, startDay) {
  const pm = { holdings: holdings.filter(h => h.t && +h.w > 0), rebalance: m.rebalance || 'Q' };
  if (!pm.holdings.length) return null;
  const al = await alignSeries(tickersOf(pm), proxiesOf([pm]));
  if (al.dates.length < 2) return null;
  const i1 = al.dates.length - 1; let i0 = 0;
  if (startDay) { i0 = _onOrBefore(al.dates, startDay); if (i0 < 0) i0 = 0; }
  if (i0 >= i1) return { dates: [al.dates[i1]], val: [1], al };
  const bt = backtest(scheduleOf(pm), al, i0, i1, pm.rebalance);   // before fees: verNet takes the fee off on one shared calendar
  return { dates: bt.dates, val: bt.val, al };
}
/* The advisory fee follows the account's billing calendar, not the version: saving a change mid-quarter must not
   start a new fee period (Dec 2026 audit H6: billed quarterly in advance, each version used to be charged its own
   pro-rata quarter on the day it was saved). One fee schedule is built on the shared date axis, starting from the
   first version, and taken off every version's returns on the same dates. */
function verNet(m, axis, runs) {
  if (!+m.fee || axis.length < 2) return runs;
  const flat = { dates: axis, r: new Array(axis.length - 1).fill(0), val: new Array(axis.length).fill(1) };
  const f = applyFee(flat, m.fee, m.feeFreq, m.feeAccrue), keep = new Map(axis.slice(1).map((d, i) => [d, 1 + f.r[i]]));
  return runs.map(r => {
    if (!r || r.dates.length < 2) return r;
    const val = [r.val[0]];
    for (let i = 1; i < r.dates.length; i++) val.push(val[i - 1] * (r.val[i] / r.val[i - 1]) * (keep.get(r.dates[i]) ?? 1));
    return { ...r, val };
  });
}
async function verBench(m) {
  const bl = parseBlend(m.benchmark || 'SPY'); if (!bl.length) return null;
  const al = await alignSeries(bl.map(b => b.t), {}, { gross: benchGross(bl, []) }); if (al.dates.length < 2) return null;   // a model benchmark carries no advisory fee
  const bg = {}; bl.forEach(b => bg[b.t] = (bg[b.t] || 0) + b.w);
  const bt = backtest(bg, al, 0, al.dates.length - 1, 'M'); return { dates: bt.dates, val: bt.val };
}
/* grade change k (k >= 1) against a baseline run from the change day to `to` */
function verGrade(runs, starts, k, baseRun, endDay, judge) {
  const d0 = starts[k], nextD = k + 1 < starts.length ? starts[k + 1] : null;
  const dLive = nextD && nextD < endDay ? nextD : endDay, dTo = judge === 'today' ? endDay : dLive;
  const r = runs[k], nw = verRet(r, d0, dTo), old = verRet(baseRun, d0, dTo);
  const i0 = r ? _onOrBefore(r.dates, d0) : -1, iLive = r ? _onOrBefore(r.dates, dLive) : -1;
  const days = i0 >= 0 && iLive >= i0 ? iLive - i0 : 0;
  const hz = {}; [['1M', 21], ['3M', 63], ['6M', 126], ['1Y', 252]].forEach(([lab, N]) => {
    if (!r || i0 < 0 || i0 + N >= r.dates.length || r.dates[i0 + N] > endDay) { hz[lab] = null; return; }
    const d = r.dates[i0 + N], a = verRet(r, d0, d), b = verRet(baseRun, d0, d); hz[lab] = isNum(a) && isNum(b) ? a - b : null;
  });
  const delta = isNum(nw) && isNum(old) ? nw - old : null;
  const iTo = r ? _onOrBefore(r.dates, dTo) : -1, n = i0 >= 0 && iTo >= i0 ? iTo - i0 : 0;
  const verdict = !isNum(delta) ? 'n/a' : n < 5 ? 'early' : delta > 0.0005 ? 'add' : delta < -0.0005 ? 'sub' : 'wash';
  return { nw, old, delta, days, n, hz, verdict, live: !nextD || nextD >= endDay };
}

/* ---------- the tab ---------- */
const VCOL = ['#0A6CFF', '#F26B21', '#16A34A', '#7C3AED', '#D4A017', '#0E9F9F', '#C2185B', '#5D4037', '#E11D48', '#65A30D', '#0891B2', '#A16207', '#4338CA', '#94A3B8'];
const verColor = k => k < VCOL.length ? VCOL[k] : `hsl(${(k * 47) % 360} 62% 44%)`;
const verLbl = v => !v.day ? 'Original' : new Date(v.day + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const verSign = v => isNum(v) ? `${v > 0 ? '+' : ''}${(v * 100).toFixed(2)}%` : '—';
async function tabVersions(m, out) {
  const V = versionsOf(m);
  const tick = [...new Set([...V.flatMap(v => allTickersDeep({ id: '~v' + v.n, holdings: v.holdings })), ...parseBlend(m.benchmark || 'SPY').map(b => b.t).filter(t => !t.startsWith('@'))])];
  const miss = tick.filter(pending); if (miss.length) return loadPanel(out, miss, () => analyze(m));
  const starts = V.map(v => v.day);
  const runs = []; for (let k = 0; k < V.length; k++) runs.push(await verRun(m, V[k].holdings, k ? V[k].day : null));
  const bench = await verBench(m);
  const axis = [...new Set(runs.filter(Boolean).flatMap(r => r.dates))].sort();
  runs.splice(0, runs.length, ...verNet(m, axis, runs));
  if (!runs[0] || axis.length < 3) { out.innerHTML = '<p class="muted">Not enough price history for the first version yet.</p>'; return; }
  const P = mPerNow(), i1 = P.to ? Math.max(1, _onOrBefore(axis, P.to)) : axis.length - 1, endDay = axis[i1];
  const st = Object.assign({ show: 'auto', judge: 'live', base: 'prev', mode: 'Percent', bench: true, win: 'first' }, LS.get('dmwp:vh', {}));
  const save = () => LS.set('dmwp:vh', { show: st.show, judge: st.judge, base: st.base, mode: st.mode, bench: st.bench, win: st.win });
  // default window: a month before the first change to today, so the decisions fill the chart; any period button switches to it
  const byFirst = st.win === 'first' && V.length > 1 && starts[1];
  let s0 = Math.min(i1 - 1, periodStart(axis, P.p, i1));
  if (byFirst) { const d = new Date(starts[1] + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 1); s0 = Math.min(i1 - 1, Math.max(0, _onOrBefore(axis, d.toISOString().slice(0, 10)))); }
  const pw = $('#mPer'); if (pw && !pw.dataset.vh) { pw.dataset.vh = 1; pw.addEventListener('click', () => { const o = LS.get('dmwp:vh', {}); o.win = 'period'; LS.set('dmwp:vh', o); }, true); }
  $$('#mPer button').forEach(b => b.classList.toggle('on', !byFirst && b.textContent === LS.get('dmwp:mper', '1Y')));
  const C = verChain(axis, runs, starts, s0, i1), F = verChain(axis, runs, starts, 0, i1);

  const hideKey = 'dmwp:vhhide:' + m.id, hidden = new Set(LS.get(hideKey, []));
  let focus = null;   // scorecard row picked: show only that change and its baseline

  // grades
  const baseOf = k => st.base === 'v1' ? runs[0] : st.base === 'bench' ? bench : runs[k - 1];
  const G = V.map((v, k) => k ? verGrade(runs, starts, k, baseOf(k), endDay, st.judge) : null);
  const graded = G.filter(g => g && ['add', 'sub', 'wash'].includes(g.verdict));
  const hits = graded.filter(g => g.verdict === 'add').length;
  const best = G.map((g, k) => ({ g, k })).filter(x => x.g && isNum(x.g.delta) && x.g.verdict !== 'early').sort((a, b) => b.g.delta - a.g.delta);
  // actual record vs never-changed since the first change
  let since = null;
  if (V.length > 1 && starts[1] && starts[1] <= endDay) {
    const j = Math.max(0, _onOrBefore(axis, starts[1]));
    const act = F.L[i1] && F.L[j] ? F.L[i1] / F.L[j] - 1 : null, v1 = verRet(runs[0], starts[1], endDay);
    const yrs = (Date.parse(endDay) - Date.parse(axis[j])) / (365.25 * 864e5);
    since = { act, v1, d: isNum(act) && isNum(v1) ? act - v1 : null, yrs, from: axis[j] };
  }
  const bavg = graded.length ? (hits / graded.length).toFixed(3).replace(/^0/, '') : '—';
  const cardsHtml = `<div class="kv">${[
    ['Versions', `${V.length}${V.length > 1 ? ` <span class="tiny muted">since ${esc(verLbl(V[1]))}</span>` : ''}`],
    ['Decision batting avg', graded.length ? `${bavg} <span class="tiny muted">${hits}-for-${graded.length}</span>` : '—'],
    ['Actual record since 1st change', since ? `<span class="${cls(since.act)}">${verSign(since.act)}</span>` : '—'],
    ['If never changed (V1)', since ? `<span class="${cls(since.v1)}">${verSign(since.v1)}</span>` : '—'],
    ['Your changes added', since && isNum(since.d) ? `<span class="${cls(since.d)}">${verSign(since.d)}</span>${since.yrs > 1 ? ` <span class="tiny muted">${verSign(Math.pow(1 + since.act, 1 / since.yrs) - Math.pow(1 + since.v1, 1 / since.yrs))}/yr</span>` : ''}` : '—'],
    ['Best call', best.length ? `V${best[0].k + 1} <span class="up">${verSign(best[0].g.delta)}</span>` : '—'],
    ['Worst call', best.length > 1 ? `V${best[best.length - 1].k + 1} <span class="${cls(best[best.length - 1].g.delta)}">${verSign(best[best.length - 1].g.delta)}</span>` : '—'],
  ].map(([k, v]) => `<div>${esc(k)}<b>${v}</b></div>`).join('')}</div>`;

  const seg = (id, opts, cur) => `<div class="seg sm" id="${id}">${opts.map(([v, l]) => `<button data-v="${v}" class="${v === cur ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const baseLbl = { prev: 'the version it replaced', v1: 'V1 (never changed)', bench: benchName(m) }[st.base];
  const isC = isComp(m), feeds = !isC && typeof usedBy === 'function' ? usedBy(m) : [];
  out.innerHTML = `
    <div class="notice">${V.length < 2 ? `<b>Only one version so far.</b> From now on every save that changes the allocation${isC ? ' (including any change to a sleeve model)' : ''} becomes a new version here, and you'll see each one plotted from the day you made it against the versions before it.` : `Each line is one version of <b>${esc(m.name)}</b> back-tested from the day it was made, as if you'd never changed it again. <b>Solid</b> = while it was the live model; <b>dashed</b> = the road not taken after you changed it. The thick navy line is the actual record.`}${isC ? ' This is a composite: a change to any sleeve model is a new version here too.' : ''}${feeds.length ? ` Changes here also create a new version of ${feeds.map(x => `<a href="#/models/${esc(x.id)}">${esc(x.name)}</a>`).join(', ')}.` : ''} <span class="tiny muted">Hypothetical, back-tested${m.fee ? `, net of ${(+m.fee).toFixed(2)}% fee` : ''}; same rebalancing (${esc(({ M: 'monthly', Q: 'quarterly', A: 'annual', N: 'none' })[m.rebalance || 'Q'])}) for every version.</span></div>
    ${cardsHtml}
    <div class="row" style="margin:10px 0 6px;gap:10px;flex-wrap:wrap;align-items:center">
      <span class="small muted">Show</span>${seg('vhShow', [['auto', 'Smart'], ['all', 'All'], ['pair', 'Actual vs V1']], st.show)}
      ${seg('vhMode', [['Percent', '%'], ['Growth', 'Growth of $' + fmt.big(+m.initial || 10000)]], st.mode)}
      <label class="small"><input type="checkbox" id="vhBench" ${st.bench ? 'checked' : ''}> ${esc(benchName(m))}</label>
      ${V.length > 1 ? seg('vhWin', [['first', 'Since 1st change'], ['period', 'Period buttons']], st.win) : ''}${csvBtn('vhData')}</div>
    <div class="chartcard pcbox"><div id="vhLeg" class="row" style="gap:6px;margin-bottom:6px;flex-wrap:wrap"></div><div id="vhChart" style="height:${innerWidth < 700 ? 340 : 480}px"></div></div><div id="vhData" style="display:none"></div>
    <div class="tiny muted">Tap a chip to hide/show a version. Click-and-drag (or press-hold-slide) on the chart to measure any stretch. Window: ${esc(axis[C.s0])} → ${esc(endDay)}${byFirst ? ' (a month before your first change; tap a period button above for another range)' : ''}.</div>
    ${V.length > 1 ? panel('Decision scorecard', `<div class="row" style="margin:0 0 8px;gap:10px;flex-wrap:wrap;align-items:center"><span class="small muted">Judge each change</span>${seg('vhJudge', [['live', 'While it was live'], ['today', 'Through today']], st.judge)}<span class="small muted">against</span>${seg('vhBase', [['prev', 'Version it replaced'], ['v1', 'V1'], ['bench', 'Benchmark']], st.base)}</div>
      <div class="tbl-wrap"><table class="t" id="vhScore"><tr><th class="l">Version</th><th class="l">Made</th><th class="l hide-sm">What changed</th><th title="Trading days the version was (or has been) the live model">Days live</th><th>New</th><th>${esc(st.base === 'bench' ? benchName(m) : st.base === 'v1' ? 'V1' : 'Replaced')}</th><th>Added</th><th class="hide-sm">1M</th><th class="hide-sm">3M</th><th class="hide-sm">6M</th><th class="hide-sm">1Y</th><th class="l">Verdict</th></tr>
      ${V.map((v, k) => k ? (() => { const g = G[k]; const vd = { add: '<b class="up">✓ Added value</b>', sub: '<b class="down">✗ Cost you</b>', wash: '<span class="muted">≈ Wash</span>', early: '<span class="muted">Too early</span>', 'n/a': '<span class="muted">—</span>' }[g.verdict];
        return `<tr class="vhRow" data-k="${k}" style="cursor:pointer"><td class="txt l"><span class="sw" style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${verColor(k)}"></span> <b>V${v.n}</b>${g.live ? ' <span class="tiny muted">live</span>' : ''}</td><td class="txt l small">${esc(verLbl(v))}</td><td class="txt l small hide-sm" style="white-space:normal;max-width:320px">${esc(v.changes.slice(0, 3).join(' · '))}${v.changes.length > 3 ? ` <span class="muted">+${v.changes.length - 3} more</span>` : ''}</td><td>${g.days}</td><td class="${cls(g.nw)}">${verSign(g.nw)}</td><td class="${cls(g.old)}">${verSign(g.old)}</td><td class="${cls(g.delta)}"><b>${bps(g.delta)}</b></td>${['1M', '3M', '6M', '1Y'].map(h => `<td class="hide-sm ${cls(g.hz[h])}">${bps(g.hz[h])}</td>`).join('')}<td class="txt l small">${vd}</td></tr>`; })() : '').join('')}</table></div>
      <div class="tiny muted" style="margin-top:6px">Each change is judged against ${esc(baseLbl)} from the close of the day it was made${st.judge === 'live' ? ' until the next change (today for the live version)' : ' through ' + esc(endDay)}. 1M–3M–6M–1Y = the same comparison over that many trading days after the change. Under 5 trading days = too early to call; within ±5 bps = wash. Tap a row to plot just that decision.</div>`, csvBtn('vhScore')) : ''}
    ${panel('Versions', `<div class="tbl-wrap" style="max-height:520px"><table class="t" id="vhList"><tr><th class="l">Version</th><th class="l">Made</th><th class="l">Allocation</th><th class="l">Note</th><th></th></tr>
      ${V.slice().reverse().map(v => { const k = v.n - 1, via = isC ? verVia(m, v) : '';
        return `<tr><td class="txt l"><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${verColor(k)}"></span> <b>V${v.n}</b>${k === V.length - 1 ? ' <span class="tiny muted">current</span>' : ''}${v.merged > 1 ? ` <span class="tiny muted" title="Several saves on the same day count as one version">(${v.merged} saves)</span>` : ''}</td><td class="txt l small">${esc(verLbl(v))}</td>
        <td class="txt l small" style="white-space:normal;max-width:420px"><details><summary>${v.holdings.length} holdings${v.changes.length ? ` · ${v.changes.length} change${v.changes.length > 1 ? 's' : ''}` : ''}</summary>${v.changes.length ? `<div style="margin:4px 0"><b>Changes:</b> ${v.changes.map(esc).join('<br>')}</div>` : ''}<div>${v.holdings.map(h => `${esc(h.t)} ${+(+h.w).toFixed(4)}%`).join(' · ')}</div></details></td>
        <td class="txt l small" style="white-space:normal;max-width:300px">${esc(v.notes.filter(n => n && !/^Auto-updated from/.test(n)).join(' · '))}${via ? `<div class="tiny muted">${via}</div>` : ''}${(v.logAts.length || v.original) ? ` <button class="btn sm ghost vhNote" data-k="${k}" title="Add or edit why you made this change">✎</button>` : ''}</td>
        <td>${!isC && k < V.length - 1 ? `<button class="btn sm ghost vhRevert" data-k="${k}" title="Make this allocation the current model again (saved as a new version)">↺</button>` : ''}</td></tr>`; }).join('')}</table></div>
      <div class="tiny muted" style="margin-top:6px">${V[0].original && V[0].logAts.length === 0 && (m.log || []).length ? 'V1 = the allocation before your first logged save, rebuilt from the change log. ' : ''}Versions come from the model's change log (Notes &amp; Log tab); a save that only renames or edits a note isn't a new version, and same-day saves count once.${isC ? ' Composite versions are created automatically when a sleeve model changes.' : ' Use "Record this change as a new allocation effective…" in Edit portfolio to start a version on an earlier date.'}</div>`, csvBtn('vhList'))}`;

  const ch = new Chart($('#vhChart')), init = +m.initial || 10000;
  const benchY = (() => { if (!bench) return null; const a = axis.map(d => verAt(bench, d)); const b0 = a[C.s0]; return b0 ? a.map((v, j) => j >= C.s0 && j <= i1 && isNum(v) ? v / b0 : null) : null; })();
  const visible = k => {
    if (focus !== null) return k === focus || k === (st.base === 'v1' ? 0 : st.base === 'bench' ? -9 : focus - 1);
    if (hidden.has(k)) return false;
    if (st.show === 'pair') return k === 0;
    if (st.show === 'auto' && V.length > 8) return k === 0 || k >= V.length - 6;
    return true;
  };
  const draw = () => {
    const pct = st.mode === 'Percent', sc = v => v === null ? null : pct ? v : v * init, cut = a => a.slice(C.s0, i1 + 1);
    const series = [{ name: 'Actual record', y: cut(C.L).map(sc), mp: cut(C.L), color: '#00205B', width: 3.2 }];
    V.forEach((v, k) => { const ln = C.lines[k]; if (!ln || !visible(k)) return;
      series.push({ name: `V${v.n}${k === 0 ? ' never changed' : ' · ' + verLbl(v)}`, y: cut(ln.y).map(sc), mp: cut(ln.y), color: verColor(k), width: 1.6, dashFrom: ln.liveTo === null ? undefined : ln.liveTo - C.s0 }); });
    if (st.bench && benchY && (focus === null || st.base === 'bench')) series.push({ name: benchName(m), y: cut(benchY).map(sc), mp: cut(benchY), color: '#64748B', width: 1.3, dash: [2, 3] });
    const marks = V.map((v, k) => k && C.raw[k] >= C.s0 && C.raw[k] <= i1 && visible(k) ? { i: C.raw[k] - C.s0, label: 'V' + v.n, color: verColor(k) } : null).filter(Boolean);
    ch.set({ bg: '#FFFFFF', x: axis.slice(C.s0, i1 + 1), series, marks, pct, pctBase: pct ? 1 : undefined, log: !pct, endLabels: series.length <= 9, yfmt: pct ? null : usdK });
    $('#vhLeg').innerHTML = (focus !== null ? `<button class="btn sm" id="vhAll">← All versions</button>` : '') + V.map((v, k) => C.lines[k] ? `<span class="chip ${visible(k) ? 'on' : ''}" data-k="${k}"><span class="sw" style="background:${verColor(k)};height:10px;width:10px"></span>V${v.n}</span>` : '').join('');
    $$('#vhLeg .chip').forEach(c => c.onclick = () => { const k = +c.dataset.k; if (focus !== null) focus = null; if (st.show !== 'all') { /* switch to manual picking, starting from what's on screen */ V.forEach((_, q) => { if (!visible(q)) hidden.add(q); else hidden.delete(q); }); st.show = 'all'; save(); $$('#vhShow button').forEach(b => b.classList.toggle('on', b.dataset.v === 'all')); }
      hidden.has(k) ? hidden.delete(k) : hidden.add(k); LS.set(hideKey, [...hidden]); draw(); });
    if ($('#vhAll')) $('#vhAll').onclick = () => { focus = null; draw(); };
    $$('.vhRow').forEach(r => r.style.background = focus !== null && +r.dataset.k === focus ? 'var(--panel2)' : '');
  };
  $('#vhData').dataset.csv = [['Date', 'Actual record', ...V.map(v => 'V' + v.n), benchName(m)].join(',')].concat(axis.slice(C.s0, i1 + 1).map((d, q) => { const j = q + C.s0, f = v => isNum(v) ? ((v - 1) * 100).toFixed(4) : ''; return [d, f(C.L[j]), ...V.map((_, k) => f(C.lines[k] && C.lines[k].y[j])), f(benchY && benchY[j])].join(','); })).join('\n');
  draw();
  const wireSeg = (id, key, redo) => $$(`#${id} button`).forEach(b => b.onclick = () => { st[key] = b.dataset.v; save(); if (key === 'show') { hidden.clear(); LS.set(hideKey, []); focus = null; } redo ? analyze(m) : ($$(`#${id} button`).forEach(x => x.classList.toggle('on', x === b)), draw()); });
  wireSeg('vhShow', 'show'); wireSeg('vhMode', 'mode'); wireSeg('vhJudge', 'judge', true); wireSeg('vhBase', 'base', true);
  $('#vhBench').onchange = e => { st.bench = e.target.checked; save(); draw(); };
  if ($('#vhWin')) wireSeg('vhWin', 'win', true);
  $$('.vhRow').forEach(r => r.onclick = () => { const k = +r.dataset.k; focus = focus === k ? null : k; draw(); $('#vhChart').scrollIntoView({ behavior: 'smooth', block: 'center' }); });
  $$('.vhNote').forEach(b => b.onclick = async () => {
    const v = V[+b.dataset.k], cur = v.notes.filter(n => !/^Auto-updated from/.test(n)).join(' · ');
    const t = await ask(`Why did you make V${v.n}? (saved with the change log)`, cur); if (t === null || t === undefined) return;
    if (v.logAts.length) { const e = (m.log || []).find(x => x.at === v.logAts[v.logAts.length - 1]); if (e) e.note = t.trim(); }
    else { m.verNotes = { ...(m.verNotes || {}), orig: t.trim() }; }
    saveWS(); analyze(m);
  });
  $$('.vhRevert').forEach(b => b.onclick = async () => {
    const v = V[+b.dataset.k]; if (!(await sure(`Make V${v.n} (${verLbl(v)}) the current allocation again? It's saved as a new version, and any composites built on this model update too.`))) return;
    const before = JSON.parse(JSON.stringify({ ...m, log: undefined })), nh = JSON.parse(JSON.stringify(v.holdings));
    if (m.versions && m.versions.length) { const last = m.versions.slice().sort((a, b) => a.from < b.from ? 1 : -1)[0]; last.holdings = nh; }
    m.holdings = nh; logModelChange(m, before, `Reverted to V${v.n} (${verLbl(v)})`); saveWS(); toast(`Reverted to V${v.n}`); vModels(m.id);
  });
}
/* composites: which sleeve save created this version (sleeve log entries within 3 minutes) */
function verVia(m, v) {
  if (!v.logAts.length) return '';
  const t = Date.parse(v.logAts[v.logAts.length - 1]), out = [];
  for (const p of m.comp || []) {
    const s = compPart(p.ref); if (!s) continue;
    const e = (s.log || []).find(x => Math.abs(Date.parse(x.at) - t) < 180e3 && x.changes && x.changes.some(c => !VER_META.test(c)));
    if (e) out.push(`via ${esc(s.name)}${e.note ? ': ' + esc(e.note) : ''}`);
  }
  return out.join(' · ');
}
