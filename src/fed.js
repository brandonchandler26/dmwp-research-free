/* ======================= FED FUNDS RATE DECISIONS (Economy › Fed funds rate › "See Fed funds rate decisions") =======================
   data/macro/fomc.json (robot scripts/fetch_fomc.py): every target change since 1995 plus the no-change meetings,
   with the upcoming meeting schedule. For each decision the panel shows how a chosen ticker moved: the decision day
   (prior close → close of the first session that includes the 2:00 pm ET statement) and 1W/1M/3M/6M/1Y after,
   measured from that session's close, price only (split-adjusted closes, no dividends). Plus the 2Y and 10Y Treasury
   yield change that day in bp.
   Decision-day clock: if a meeting's statement time has passed and the decision isn't in the file yet, the page asks FMP's
   economic calendar for it live (browser key) and shows it as provisional; ↻ also restarts the robot, whose intraday run
   picks it up (fetch_fomc.py --if-due). */
const FED_HZ = [['w1', '1W', 7], ['m1', '1M', 30], ['m3', '3M', 91], ['m6', '6M', 182], ['y1', '1Y', 365]];
const FED = { F: null, live: {} };
const fedSt = () => LS.get('dmwp:fed', { open: false, f: 'all', per: 'all', t: 'SPY', marks: true });
const fedSave = st => LS.set('dmwp:fed', st);
const bpS = v => isNum(v) ? (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v) : '—';
const fedAct = r => !r.chg ? 'Hold' : (r.chg > 0 ? 'Hike ' : 'Cut ') + bpS(r.chg) + ' bp';
const fedRange = r => r.lo === r.hi ? r.hi.toFixed(2) + '%' : `${r.lo.toFixed(2)}–${r.hi.toFixed(2)}%`;
const fedDate = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

async function fomcData(force) {
  if (FED.F && !force) return FED.F;
  FED.F = await dataFile('data/macro/fomc.json');
  return FED.F;
}
/* decisions on file + any provisional ones found live today */
function fedDecisions() { const F = FED.F || {}; const m = new Map((F.decisions || []).map(r => [r.d, r])); Object.values(FED.live).forEach(r => { if (!m.has(r.d)) m.set(r.d, r); }); return [...m.values()].sort((a, b) => a.d.localeCompare(b.d)); }
/* meetings whose 2:00 pm ET statement is out but whose decision isn't on file (same rule as the robot's clock) */
function fedDue() {
  const F = FED.F || {}, e = etParts(Date.now() / 1000), have = new Set(fedDecisions().map(r => r.d));
  const lo = ymd(new Date(Date.now() - 10 * 864e5));
  return [...new Set([...(F.upcoming || []).map(u => u.d), ...(F.waiting || [])])].filter(d => d >= lo && d <= e.date && (d < e.date || e.min >= 840) && !have.has(d)).sort();
}
async function fedCheckLive() {
  const due = fedDue(); if (!due.length || !FMPX.on()) return false;
  let got = false;
  for (const d of due) {
    const rows = await FMPX.get('economic-calendar', { from: d, to: d }, 60e3);
    const r = (rows || []).find(x => x.country === 'US' && /Fed Interest Rate Decision/.test(x.event || '') && x.actual != null);
    if (!r) continue;
    const hi = +(+r.actual).toFixed(2), prev = r.previous != null ? +(+r.previous).toFixed(2) : null;
    if (!isNum(hi) || !isNum(prev)) continue;
    FED.live[d] = { d, hi, lo: hi <= 0.25 ? 0 : +(hi - 0.25).toFixed(2), chg: Math.round((hi - prev) * 100), src: 'FMP live', prov: 1 }; got = true;
  }
  return got;
}
function fedNext() { const F = FED.F || {}, today = etParts(Date.now() / 1000).date, have = new Set(fedDecisions().map(r => r.d)); return (F.upcoming || []).filter(u => u.d >= today && !have.has(u.d)).sort((a, b) => a.d.localeCompare(b.d))[0] || null; }

/* chart markers: one dashed line per rate change, on the month it happened (green = hike, red = cut) */
function fedMarks(x) {
  if (!FED.F || !fedSt().marks) return [];
  const col = { up: cssv('--up') || '#1a7f37', dn: cssv('--down') || '#c62828' };
  return fedDecisions().filter(r => r.chg).map(r => ({ i: x.findIndex(d => d.slice(0, 7) === r.d.slice(0, 7)), color: r.chg > 0 ? col.up : col.dn })).filter(m => m.i >= 0);
}

function fedBtnHTML() { const st = fedSt(); return `<button class="btn sm ${st.open ? '' : 'pri'}" id="fedBtn">${st.open ? 'Hide Fed funds rate decisions ▴' : 'See Fed funds rate decisions ▾'}</button> <label class="small" style="margin-left:8px"><input type="checkbox" id="fedMk" ${st.marks ? 'checked' : ''}> Mark rate changes on chart</label>`; }
function wireFedBtn(redraw) {
  if ($('#fedBtn')) $('#fedBtn').onclick = () => { const st = fedSt(); st.open = !st.open; fedSave(st); $('#ecFed').innerHTML = fedBtnHTML(); wireFedBtn(redraw); fedPanel(); if (st.open) setTimeout(() => $('#fedBox') && $('#fedBox').scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); };
  if ($('#fedMk')) $('#fedMk').onchange = () => { const st = fedSt(); st.marks = $('#fedMk').checked; fedSave(st); redraw(); };
}

/* reaction of ticker series s to a decision announced on date D */
function fedReact(s, D) {
  if (!s || !s.d || !s.d.length || D < s.d[0]) return null;
  const c = s.c, n = s.d.length; let k = 0; while (k < n && s.d[k] < D) k++;
  if (k >= n || k === 0) return { pend: k >= n };
  const out = { day: c[k] / c[k - 1] - 1, sess: s.d[k] };
  const base = new Date(s.d[k] + 'T12:00:00Z').getTime();
  FED_HZ.forEach(([key, , days]) => { const tgt = ymd(new Date(base + days * 864e5)); if (tgt > s.d[n - 1]) { out[key] = null; return; } let j = k; while (j + 1 < n && s.d[j + 1] <= tgt) j++; out[key] = c[j] / c[k] - 1; });
  return out;
}
function fedYld(Y, D) {   // 2Y and 10Y change (bp) on the decision session
  if (!Y || !Y.rows || !Y.rows.length) return null;
  const i2 = Y.tenors.indexOf('2Y') + 1, i10 = Y.tenors.indexOf('10Y') + 1, R = Y.rows;
  let lo = 0, hi = R.length; while (lo < hi) { const m = (lo + hi) >> 1; if (R[m][0] < D) lo = m + 1; else hi = m; }
  if (lo >= R.length || lo === 0) return null;
  const ch = j => j > 0 && isNum(R[lo][j]) && isNum(R[lo - 1][j]) ? Math.round((R[lo][j] - R[lo - 1][j]) * 100) : null;
  return { y2: ch(i2), y10: ch(i10) };
}

async function fedPanel() {
  const box = $('#fedBox'); if (!box) return;
  const st = fedSt();
  if (!st.open) { box.innerHTML = ''; return; }
  if (!FED.F) { box.innerHTML = '<div class="card"><p class="muted small">The Fed decision list appears after the next daily robot run (or tap ↻ Fresh data).</p></div>'; return; }
  const all = fedDecisions(), last = all[all.length - 1], lastChg = [...all].reverse().find(r => r.chg), nx = fedNext(), due = fedDue();
  const e = etParts(Date.now() / 1000), todayMtg = (FED.F.upcoming || []).find(u => u.d === e.date) || (last && last.d === e.date ? last : null);
  const localT = new Date(etInstant(840, e.date)).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TZ() });
  const days = nx ? Math.round((Date.parse(nx.d + 'T12:00:00Z') - Date.parse(e.date + 'T12:00:00Z')) / 864e5) : null;
  const banner = due.length ? `<div class="notice warn">FOMC decision of ${fedDate(due[0])} isn't in the robot's file yet. ${FMPX.on() ? 'Checked FMP just now — not posted yet.' : 'Add your FMP key in Settings to check it live.'} The robot checks every 15 minutes on decision days; ↻ restarts it now.</div>`
    : todayMtg && !all.some(r => r.d === e.date) ? `<div class="notice">FOMC decision today at 2:00 pm ET (${esc(localT)} your time). This page checks for it when you tap ↻.</div>` : '';
  const ytk = (st.t || 'SPY').toUpperCase();
  box.innerHTML = `<div class="card"><div class="row between" style="flex-wrap:wrap;gap:8px"><h2>Fed funds rate decisions</h2><button class="btn sm" id="fedCsv">⤓ CSV</button></div>
    ${banner}
    <div class="kv" style="margin:6px 0 10px"><div>Target range now<b>${last ? fedRange(last) : '—'}</b></div><div>Last decision<b>${last ? esc(fedDate(last.d)) + ' · ' + esc(fedAct(last)) : '—'}</b></div><div>Last change<b>${lastChg ? esc(fedDate(lastChg.d)) + ' · ' + esc(bpS(lastChg.chg)) + ' bp' : '—'}</b></div><div>Next meeting<b>${nx ? esc(fedDate(nx.d)) + (nx.sep ? ' *' : '') + (isNum(days) ? ` · ${days === 0 ? 'today' : days + ' days'}` : '') : '—'}</b></div></div>
    <div class="row" style="gap:10px;flex-wrap:wrap;align-items:flex-end">
      ${segHTML('fedF', [['all', 'All'], ['chg', 'Changes'], ['up', 'Hikes'], ['dn', 'Cuts'], ['hold', 'Holds']], st.f)}
      ${segHTML('fedP', [['5', '5Y'], ['10', '10Y'], ['20', '20Y'], ['all', 'All']], st.per)}
      <label class="small muted">Track ticker<br><input class="in" id="fedT" value="${esc(ytk)}" style="width:96px;text-transform:uppercase"></label><button class="btn sm" id="fedGo">Apply</button>
    </div>
    <div id="fedStats" style="margin-top:10px"></div><div id="fedTbl"><p class="muted small">Loading prices…</p></div>
    <p class="tiny muted">Dates are announcement days (statement at 2:00 pm ET; intermeeting moves marked ⚡). Change in bp on the top of the range. <b>Day</b> = prior close → close of the first session after the statement; 1W–1Y measured from that close, price only (no dividends). 2Y/10Y = Treasury yield change that session. * next to a meeting = new dot plot (SEP). Rate changes are complete since 1995; no-change meetings are listed from 2000 (2009–2019 filled from FMP's calendar by the robot). Source: ${esc(FED.F.src || 'Fed')} · checked ${esc(new Date(FED.F.checked || FED.F.at).toLocaleString())}.</p></div>`;
  wireSeg('fedF', k => { const s = fedSt(); s.f = k; fedSave(s); fedTable(); });
  wireSeg('fedP', k => { const s = fedSt(); s.per = k; fedSave(s); fedTable(); });
  const go = () => { const s = fedSt(); s.t = $('#fedT').value.trim().toUpperCase() || 'SPY'; fedSave(s); fedTable(); };
  $('#fedGo').onclick = go; $('#fedT').onkeydown = ev => { if (ev.key === 'Enter') go(); };
  fedTable();
}
async function fedTable() {
  const el = $('#fedTbl'); if (!el) return;
  const st = fedSt(), T = (st.t || 'SPY').toUpperCase();
  const from = st.per === 'all' ? '' : String(new Date().getFullYear() - +st.per) + ymd(new Date()).slice(4);
  const rows = fedDecisions().filter(r => r.d >= from && (st.f === 'all' || (st.f === 'chg' && r.chg) || (st.f === 'up' && r.chg > 0) || (st.f === 'dn' && r.chg < 0) || (st.f === 'hold' && !r.chg))).reverse();
  if (!(await ensureLoaded([T], el, fedTable))) return;
  const [s, Y] = await Promise.all([prices(T), yieldHist().catch(() => null)]);
  if (!$('#fedTbl')) return;
  const R = rows.map(r => ({ r, x: fedReact(s, r.d), y: fedYld(Y, r.d) }));
  const pc = v => isNum(v) ? `<span class="${cls(v)}">${fmt.pct(v, 1)}</span>` : '<span class="muted">—</span>';
  const bp = v => isNum(v) ? `<span class="${cls(v)}">${bpS(v)}</span>` : '<span class="muted">—</span>';
  // averages by action type for the rows shown
  const grp = [['Hikes', z => z.r.chg > 0], ['Cuts', z => z.r.chg < 0], ['Holds', z => !z.r.chg]].map(([n, f]) => {
    const g = R.filter(f).filter(z => z.x && isNum(z.x.day)); if (!g.length) return null;
    const avg = k => { const v = g.map(z => z.x[k]).filter(isNum); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    const up = k => { const v = g.map(z => z.x[k]).filter(isNum); return v.length ? v.filter(x => x > 0).length / v.length : null; };
    return tr([`${n} <span class="muted small">(${g.length})</span>`, pc(avg('day')), ...FED_HZ.map(([k]) => pc(avg(k))), isNum(up('m3')) ? Math.round(up('m3') * 100) + '%' : '—', isNum(up('y1')) ? Math.round(up('y1') * 100) + '%' : '—']);
  }).filter(Boolean);
  $('#fedStats').innerHTML = grp.length ? `<h3 style="margin:0 0 4px">Average ${esc(T)} move <span class="tiny muted">for the decisions listed below · past results, not a forecast</span></h3>${tbl(['*Action', 'Day', ...FED_HZ.map(h => h[1]), 'Up after 3M', 'Up after 1Y'], grp)}` : '';
  el.innerHTML = tbl(['*Date', '*Action', 'Target after', `${esc(T)} day`, ...FED_HZ.map(h => h[1]), '2Y Δ bp', '10Y Δ bp'], R.map(({ r, x, y }) => tr([
    `${esc(fedDate(r.d))}${r.uns ? ' <span title="Intermeeting / unscheduled">⚡</span>' : ''}${r.prov ? ' <span class="tiny muted">provisional</span>' : ''}`,
    L(`<b class="${cls(r.chg)}">${esc(fedAct(r))}</b>`), fedRange(r),
    x && x.pend ? '<span class="muted small">after close</span>' : pc(x && x.day), ...FED_HZ.map(([k]) => pc(x && x[k])), bp(y && y.y2), bp(y && y.y10)])), 'No decisions match.') +
    (s && s.d && rows.length && rows[rows.length - 1].d < s.d[0] ? `<p class="tiny muted">${esc(T)} price history starts ${esc(s.d[0])}; earlier decisions show —.</p>` : '');
  $('#fedCsv').onclick = () => dlCsv(`Fed funds decisions vs ${T}.csv`, [['Announced', 'Session', 'Action', 'Change (bp)', 'Target low', 'Target high', 'Unscheduled', `${T} day %`, ...FED_HZ.map(h => `${T} ${h[1]} %`), '2Y chg (bp)', '10Y chg (bp)']].concat(R.map(({ r, x, y }) => [r.d, x && x.sess || '', r.chg ? (r.chg > 0 ? 'Hike' : 'Cut') : 'Hold', r.chg, r.lo, r.hi, r.uns ? 'yes' : '', ...['day', ...FED_HZ.map(h => h[0])].map(k => x && isNum(x[k]) ? +(x[k] * 100).toFixed(2) : ''), y && isNum(y.y2) ? y.y2 : '', y && isNum(y.y10) ? y.y10 : ''])));
}
