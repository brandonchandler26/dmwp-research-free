/* ===== Historical prices · Prices on dates · Date-of-death valuation ===== */
const actionsOf = t => cachedJSON(`data/actions/${safeT(t)}.json`);
/* Days whose close the data robot replaced (data/status/adjfix.json: "…excursion that reverted…" lines), so a value
   that rests on one is disclosed instead of looking like a real trade (audit Dec 20, 2026). */
let _fixLog = null;
async function fixLog() { if (_fixLog) return _fixLog; try { _fixLog = await getJSON('data/status/adjfix.json') || {}; } catch (e) { _fixLog = {}; } return _fixLog; }
function fixedOn(log, t, d) {
  for (const n of (log && log[t]) || []) {
    const m = /^(\d{4}-\d{2}-\d{2})(?: to (\d{4}-\d{2}-\d{2}))?: (?:close|c) .*excursion/.exec(n);
    if (m && d >= m[1] && d <= (m[2] || m[1])) return n;
  }
  return null;
}
const HTABS = ['Price history', 'Prices on dates'];   // the date-of-death worksheet is its own page (#/dod) so it never sits next to the AI box
const p2 = v => isNum(v) ? v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 }) : '—';
const usd = v => isNum(v) ? v.toLocaleString('en-US', { style: 'currency', currency: 'USD' }) : '—';
const fmtD = ds => ds ? new Date(ds + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '';
const parseTickers = txt => [...new Set(String(txt || '').toUpperCase().split(/[\s,;]+/).map(x => x.trim()).filter(x => /^[\^A-Z0-9.\-]{1,12}$/.test(x)))];
const parseDates = txt => [...new Set(String(txt || '').split(/[\s,;]+/).map(x => { x = x.trim(); if (!x) return null; let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(x); if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`; m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(x); if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; } return null; }).filter(Boolean))].sort();
async function ensureLoaded(ts, el, retry) { const miss = ts.filter(pending); if (miss.length) { loadPanel(el, miss, retry); return false; } return true; }

async function vHistory(arg) {
  const tab = HTABS.includes(LS.get('dmwp:htab', HTABS[0])) ? LS.get('dmwp:htab', HTABS[0]) : HTABS[0];
  main().innerHTML = `<div class="row between"><h1>Historical prices</h1></div>
    <div class="row" style="gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:12px"><div class="ktabs" id="hTabs">${HTABS.map(x => `<button class="${x === tab ? 'on' : ''}">${x}</button>`).join('')}</div><a class="small" href="#/dod">Date-of-death valuation →</a></div><div id="hOut"></div>`;
  $$('#hTabs button').forEach(b => b.onclick = () => { LS.set('dmwp:htab', b.textContent); vHistory(); });
  const out = $('#hOut');
  if (tab === 'Price history') return histOne(out, arg);
  return histDates(out);
}
/* Date-of-death valuation: its own page, local-only, and never offered to the AI (data-noai="page") */
async function vDOD() {
  main().innerHTML = `<div data-noai="page"><div class="row between"><h1>Date-of-death valuation</h1><a class="small" href="#/history">← Historical prices</a></div>
    <p class="tiny muted" style="margin-top:-4px">Saved on this device only and never synced. The AI box is turned off on this page.</p><div id="hOut"></div></div>`;
  return histDOD($('#hOut'));
}

/* ---------- one ticker, every day ---------- */
async function histOne(out, arg) {
  const st = LS.get('dmwp:hone', { t: 'SPY', from: '', to: '', freq: 'Daily', traded: true });
  if (arg) st.t = decodeURIComponent(arg).toUpperCase();
  out.innerHTML = `<div class="card"><div class="row" style="gap:10px;align-items:flex-end;flex-wrap:wrap">
    <label class="small muted">Ticker<br><input class="in" id="hoT" value="${esc(st.t)}" style="width:110px;text-transform:uppercase"></label>
    <label class="small muted">From<br><input class="in" type="date" id="hoF" value="${esc(st.from)}"></label>
    <label class="small muted">To<br><input class="in" type="date" id="hoTo" value="${esc(st.to)}"></label>
    <label class="small muted">Frequency<br><select class="in" id="hoQ">${['Daily', 'Weekly', 'Monthly', 'Yearly'].map(x => `<option ${x === st.freq ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
    <label class="small" title="As traded = the actual prices on each day. Split-adjusted = divided by later stock splits, like charts show."><input type="checkbox" id="hoTr" ${st.traded ? 'checked' : ''}> As traded (undo later splits)</label>
    <button class="btn pri" id="hoGo">Show</button><span class="spacer"></span><button class="btn sm" id="hoCsv">⤓ CSV (all rows)</button></div>
    <p class="tiny muted" style="margin:8px 0 0">${esc(YIELD_HELP)} <a href="#" id="hoUST">Show all Treasury yields</a></p></div><div id="hoRes"></div>`;
  $('#hoUST').onclick = e => { e.preventDefault(); $('#hoT').value = 'UST'; go(); };
  const go = async () => {
    if (!$('#hoT')) return;
    Object.assign(st, { t: $('#hoT').value.trim().toUpperCase() || 'SPY', from: $('#hoF').value, to: $('#hoTo').value, freq: $('#hoQ').value, traded: $('#hoTr').checked }); LS.set('dmwp:hone', st);
    const res = $('#hoRes'); if (!res) return; res.innerHTML = '<p class="muted">Loading…</p>';
    if (yieldTenor(st.t)) return histYield(res, st);
    if (!(await ensureLoaded([st.t], res, go))) return;
    const s = await prices(st.t); if (!$('#hoRes')) return; if (!s) { res.innerHTML = `<p class="muted">No price data for ${esc(st.t)}.</p>`; return; }
    const acts = await actionsOf(st.t);
    let idx = s.d.map((d, i) => i).filter(i => (!st.from || s.d[i] >= st.from) && (!st.to || s.d[i] <= st.to));
    // aggregate to periods: open = first open, high = max, low = min, close = last close
    const key = d => st.freq === 'Weekly' ? (() => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() - (t.getUTCDay() + 6) % 7); return t.toISOString().slice(0, 10); })() : st.freq === 'Monthly' ? d.slice(0, 7) : st.freq === 'Yearly' ? d.slice(0, 4) : d;
    const groups = []; idx.forEach(i => { const k = key(s.d[i]); const g = groups[groups.length - 1]; if (g && g.k === k) g.i.push(i); else groups.push({ k, i: [i] }); });
    const rows = groups.map(g => { const B = g.i.map(i => barAt(s, i, acts, st.traded)); const first = B[0], last = B[B.length - 1];
      return { d: last.d, from: first.d, ca: s.c[g.i[g.i.length - 1]], o: first.o, h: Math.max(...B.map(b => b.h ?? b.c)), l: Math.min(...B.map(b => b.l ?? b.c)), c: last.c, ac: last.ac, v: B.reduce((a, b) => a + (b.v || 0), 0) }; });
    rows.forEach((r, k) => { r.chg = k ? r.ca / rows[k - 1].ca - 1 : null; /* split-adjusted, so a split is not a price move */ r.tr = k ? r.ac / rows[k - 1].ac - 1 : null; });
    const sp = (acts && acts.splits) || [], dv = (acts && acts.divs) || [], FL = await fixLog();
    const shown = rows.slice().reverse().slice(0, 1500);
    res.innerHTML = (YIELD_FUT[st.t] ? `<div class="notice">${esc(st.t)} is a Treasury <b>futures price</b>. For the actual yield, type <a href="#" class="yhGoT" data-t="${YIELD_FUT[st.t]}"><b>${YIELD_FUT[st.t]}</b></a> (or <a href="#" class="yhGoT" data-t="UST"><b>UST</b></a> for every tenor).</div>` : '') + `<div class="card"><div class="row between"><h2 style="margin:0">${esc(st.t)} <span class="muted small">${esc(nameOf(st.t) || '')}</span></h2><span class="tiny muted">${rows.length.toLocaleString()} ${st.freq.toLowerCase()} rows · ${esc(s.d[0])} → ${esc(s.d[s.d.length - 1])} · source ${esc(s.src || '')}</span></div>
      ${sp.length ? `<p class="tiny muted">Stock splits: ${sp.map(([d, r]) => `${esc(d)} (${fmtN(r)}-for-1)`).join(', ')}. ${st.traded ? 'Prices are shown as they actually traded.' : 'Prices are split-adjusted (divided by later splits).'}</p>` : ''}
      <div class="tbl-wrap" style="max-height:70vh"><table class="t" id="hoTbl"><tr><th class="l">${st.freq === 'Daily' ? 'Date' : 'Period ending'}</th><th>Open</th><th>High</th><th>Low</th><th>Close</th><th>Mean (H+L)/2</th><th title="Price change, split-adjusted (a split is not counted as a move)">Change</th><th title="Includes dividends">Total return</th><th>Volume</th></tr>
      ${shown.map(r => { const div = dv.filter(([d]) => d >= r.from && d <= r.d); return `<tr><td class="txt l">${esc(st.freq === 'Daily' ? fmtD(r.d) : r.d)}${(() => { const n = st.freq === 'Daily' ? fixedOn(FL, st.t, r.d) : null; return n ? ` <span class="tag" title="${esc(n)}">⚠ corrected</span>` : ''; })()}${div.length ? ` <span class="tag" title="Ex-dividend">div ${div.map(([, a]) => '$' + (a * (st.traded ? splitFactorAfter(acts, r.d) : 1)).toFixed(4)).join(', ')}</span>` : ''}</td><td>${p2(r.o)}</td><td>${p2(r.h)}</td><td>${p2(r.l)}</td><td><b>${p2(r.c)}</b></td><td>${p2(isNum(r.h) && isNum(r.l) ? (r.h + r.l) / 2 : null)}</td><td class="${cls(r.chg)}">${isNum(r.chg) ? fmt.pct(r.chg, 2) : ''}</td><td class="${cls(r.tr)}">${isNum(r.tr) ? fmt.pct(r.tr, 2) : ''}</td><td>${r.v ? fmt.big(r.v) : '—'}</td></tr>`; }).join('')}</table></div>
      ${rows.length > shown.length ? `<p class="tiny muted">Showing the latest ${shown.length.toLocaleString()} rows — narrow the dates or download the CSV for everything.</p>` : ''}
      <p class="tiny muted">Mutual funds have one price a day (NAV), so open, high, low and close are the same. Data: ${esc(s.src || 'Yahoo')}; verify anything used for tax filings against an official source.</p></div>`;
    $$('#hoRes .yhGoT').forEach(a => a.onclick = e => { e.preventDefault(); $('#hoT').value = a.dataset.t; go(); });
    $('#hoCsv').onclick = () => dlCsv(`${st.t} ${st.freq} prices.csv`, [['Date', 'Open', 'High', 'Low', 'Close', 'Mean H-L', 'Adj close (total return)', 'Volume']].concat(rows.map(r => [r.d, r.o, r.h, r.l, r.c, isNum(r.h) && isNum(r.l) ? ((r.h + r.l) / 2).toFixed(4) : '', r.ac, r.v])));
  };
  $('#hoGo').onclick = go; $('#hoT').onkeydown = e => { if (e.key === 'Enter') go(); };
  go();
}
/* ---------- Treasury yields as a "ticker": US10Y etc. (percent, from data/macro/yields_hist.json); UST = all tenors ---------- */
async function histYield(res, st) {
  const H = await yieldHist(); if (!$('#hoRes')) return;
  if (!H) { res.innerHTML = '<p class="muted">Treasury yield data isn\'t available yet.</p>'; return; }
  const ten = yieldTenor(st.t), T = ten === '*' ? H.tenors : [ten], J = T.map(t => H.tenors.indexOf(t) + 1);
  const key = d => st.freq === 'Weekly' ? (() => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() - (t.getUTCDay() + 6) % 7); return ymd(t); })() : st.freq === 'Monthly' ? d.slice(0, 7) : st.freq === 'Yearly' ? d.slice(0, 4) : d;
  const groups = []; H.rows.forEach((r, i) => { const d = r[0]; if ((st.from && d < st.from) || (st.to && d > st.to)) return; if (J.every(j => !isNum(r[j]))) return; const k = key(d), g = groups[groups.length - 1]; if (g && g.k === k) g.i.push(i); else groups.push({ k, i: [i] }); });
  const rows = groups.map(g => { const r = H.rows[g.i[g.i.length - 1]], vs = J.map(j => r[j]);
    return { d: r[0], v: vs, hi: J.map(j => { const a = g.i.map(i => H.rows[i][j]).filter(isNum); return a.length ? Math.max(...a) : null; }), lo: J.map(j => { const a = g.i.map(i => H.rows[i][j]).filter(isNum); return a.length ? Math.min(...a) : null; }), avg: J.map(j => { const a = g.i.map(i => H.rows[i][j]).filter(isNum); return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; }) }; });
  rows.forEach((r, k) => { r.ch = k ? r.v.map((v, q) => isNum(v) && isNum(rows[k - 1].v[q]) ? v - rows[k - 1].v[q] : null) : r.v.map(() => null); });
  const y2 = v => isNum(v) ? v.toFixed(2) : '—', bpc = v => isNum(v) ? `<span class="${cls(v)}">${v > 0 ? '+' : ''}${Math.round(v * 100)}</span>` : '—';
  const shown = rows.slice().reverse().slice(0, 1500), lab = st.freq === 'Daily' ? 'Date' : 'Period ending', one = T.length === 1;
  const name = one ? `${T[0].replace('M', '-month').replace('Y', '-year')} Treasury yield` : 'Treasury yields by maturity';
  res.innerHTML = `<div class="card"><div class="row between"><h2 style="margin:0">${esc(st.t)} <span class="muted small">${esc(name)} (%)</span></h2><span class="tiny muted">${rows.length.toLocaleString()} ${st.freq.toLowerCase()} rows · since ${esc(one ? H.first[T[0]] || H.from : H.from)}</span></div>
    <div class="tbl-wrap" style="max-height:70vh;margin-top:8px"><table class="t"><tr><th class="l">${lab}</th>${one ? `<th>Yield</th><th>Change (bp)</th>${st.freq !== 'Daily' ? '<th>High</th><th>Low</th><th>Average</th>' : ''}` : T.map(t => `<th>${t}</th>`).join('') + '<th>10Y − 2Y</th>'}</tr>
    ${shown.map(r => `<tr><td class="txt l">${esc(st.freq === 'Daily' ? fmtD(r.d) : r.d)}</td>${one ? `<td><b>${y2(r.v[0])}</b></td><td>${bpc(r.ch[0])}</td>${st.freq !== 'Daily' ? `<td>${y2(r.hi[0])}</td><td>${y2(r.lo[0])}</td><td>${y2(r.avg[0])}</td>` : ''}` : r.v.map(v => `<td>${y2(v)}</td>`).join('') + `<td>${(() => { const a = r.v[T.indexOf('10Y')], b = r.v[T.indexOf('2Y')]; return isNum(a) && isNum(b) ? bpc(a - b) + ' bp' : '—'; })()}</td>`}</tr>`).join('')}</table></div>
    ${rows.length > shown.length ? `<p class="tiny muted">Showing the latest ${shown.length.toLocaleString()} rows — narrow the dates or download the CSV for everything.</p>` : ''}
    <p class="tiny muted">Constant-maturity Treasury yields in percent (bond-equivalent), one value per trading day; weekly/monthly/yearly rows show the last trading day of the period. ${esc(H.src || '')}. <a href="#/economy">Compare dates and chart tenors on Economy →</a></p></div>`;
  $('#hoCsv').onclick = () => dlCsv(`${st.t} ${st.freq} yields.csv`, [[lab, ...(one ? [T[0] + ' yield (%)', 'Change (bp)', ...(st.freq !== 'Daily' ? ['High', 'Low', 'Average'] : [])] : T.map(t => t + ' (%)'))]].concat(rows.map(r => [r.d, ...(one ? [r.v[0], isNum(r.ch[0]) ? Math.round(r.ch[0] * 100) : '', ...(st.freq !== 'Daily' ? [r.hi[0], r.lo[0], isNum(r.avg[0]) ? +r.avg[0].toFixed(3) : ''] : [])] : r.v)])));
}
function dlCsv(name, rows) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([rows.map(r => r.map(x => { const s = x === null || x === undefined ? '' : String(x); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\n')], { type: 'text/csv' })); a.download = name; a.click(); }

/* ---------- many tickers × specific dates ---------- */
async function histDates(out) {
  const st = LS.get('dmwp:hdates', { t: 'SPY, QQQ, VTI', d: '', traded: true });
  out.innerHTML = `<div class="card"><div class="grid g2">
    <label class="small muted">Tickers (comma, space or one per line; US10Y etc. for Treasury yields, UST for all)<textarea class="in" id="hdT" style="width:100%;min-height:90px;text-transform:uppercase">${esc(st.t)}</textarea></label>
    <label class="small muted">Dates (YYYY-MM-DD or MM/DD/YYYY, one per line)<textarea class="in" id="hdD" style="width:100%;min-height:90px" placeholder="12/31/2025&#10;2026-06-30">${esc(st.d)}</textarea></label></div>
    <div class="row" style="margin-top:8px;gap:10px"><label class="small"><input type="checkbox" id="hdTr" ${st.traded ? 'checked' : ''}> As traded (undo later splits)</label><button class="btn pri" id="hdGo">Look up</button><span class="spacer"></span><button class="btn sm" id="hdCsv">⤓ CSV</button></div>
    <p class="tiny muted">When a date isn't a trading day, the table shows the nearest trading day before and after it.</p></div><div id="hdRes"></div>`;
  let last = [];
  const go = async () => {
    if (!$('#hdT')) return;
    Object.assign(st, { t: $('#hdT').value, d: $('#hdD').value, traded: $('#hdTr').checked }); LS.set('dmwp:hdates', st);
    const ts = parseTickers(st.t), ds = parseDates(st.d), res = $('#hdRes'); if (!res) return;
    if (!ts.length || !ds.length) { res.innerHTML = '<p class="muted small">Enter at least one ticker and one date.</p>'; return; }
    const yts = ts.filter(yieldTenor), pts = ts.filter(t => !yieldTenor(t));
    if (pts.length && !(await ensureLoaded(pts, res, go))) return;
    const rows = [], YH = yts.length ? await yieldHist() : null;
    for (const t of yts) {   // Treasury yields: the value goes in Close (percent); UST expands to every tenor
      const tens = yieldTenor(t) === '*' ? (YH ? YH.tenors : []) : [yieldTenor(t)];
      for (const ten of tens) { const lab = 'US' + ten, j = YH ? YH.tenors.indexOf(ten) + 1 : 0;
        for (const d of ds) {
          if (!YH || !j) { rows.push({ t: lab, req: d, note: 'No yield data' }); continue; }
          let k = _onOrBefore(YH.d, d); while (k >= 0 && !isNum(YH.rows[k][j])) k--;
          if (k < 0) { rows.push({ t: lab, req: d, note: `${ten} yield starts ${YH.first[ten] || YH.from}` }); continue; }
          const v = YH.rows[k][j]; rows.push({ t: lab, req: d, yld: true, b: { d: YH.d[k], o: null, h: null, l: null, c: v, f: 1 }, note: (YH.d[k] === d ? '' : 'Not a trading day — prior trading day · ') + 'Yield, %' });
        } }
    }
    for (const t of pts) {
      const s = await prices(t), acts = await actionsOf(t);
      for (const d of ds) {
        if (!s || d < s.d[0] || d > s.d[s.d.length - 1]) { rows.push({ t, req: d, note: !s ? 'No data' : d < s.d[0] ? `History starts ${s.d[0]}` : `Latest price ${s.d[s.d.length - 1]}` }); continue; }
        const i = _idx(s.d, d);
        if (i >= 0) rows.push({ t, req: d, b: barAt(s, i, acts, st.traded) });
        else { const j = _onOrBefore(s.d, d); rows.push({ t, req: d, b: barAt(s, j, acts, st.traded), note: 'Not a trading day — prior trading day' }); if (j + 1 < s.d.length) rows.push({ t, req: d, b: barAt(s, j + 1, acts, st.traded), note: 'Next trading day' }); }
      }
    }
    const FL = await fixLog();
    rows.forEach(r => { const n = r.b && !r.yld ? fixedOn(FL, r.t, r.b.d) : null; if (n) r.note = (r.note ? r.note + ' · ' : '') + '⚠ Robot-corrected price, not a real trade: ' + n; });
    last = rows; if (!$('#hdRes')) return;
    res.innerHTML = `<div class="card"><div class="tbl-wrap"><table class="t"><tr><th class="l">Ticker</th><th class="l">Date asked</th><th class="l">Trading day</th><th>Open</th><th>High</th><th>Low</th><th>Close</th><th>Mean (H+L)/2</th><th class="l">Note</th></tr>
      ${rows.map(r => `<tr><td>${r.yld ? `<b>${esc(r.t)}</b>` : tkLink(r.t)}</td><td class="txt l">${esc(r.req)}</td><td class="txt l">${r.b ? esc(fmtD(r.b.d)) : ''}</td><td>${r.b ? p2(r.b.o) : ''}</td><td>${r.b ? p2(r.b.h) : ''}</td><td>${r.b ? p2(r.b.l) : ''}</td><td><b>${r.b ? p2(r.b.c) : ''}</b></td><td>${r.b && isNum(r.b.h) && isNum(r.b.l) ? p2((r.b.h + r.b.l) / 2) : ''}</td><td class="txt l tiny muted">${esc(r.note || '')}${r.b && r.b.f !== 1 ? ` (×${fmtN(r.b.f)} for later splits)` : ''}</td></tr>`).join('')}</table></div></div>`;
  };
  $('#hdGo').onclick = go;
  $('#hdCsv').onclick = () => dlCsv('prices on dates.csv', [['Ticker', 'Date asked', 'Trading day', 'Open', 'High', 'Low', 'Close', 'Mean H-L', 'Note']].concat(last.map(r => [r.t, r.req, r.b ? r.b.d : '', r.b ? r.b.o : '', r.b ? r.b.h : '', r.b ? r.b.l : '', r.b ? r.b.c : '', r.b && isNum(r.b.h) ? ((r.b.h + r.b.l) / 2).toFixed(4) : '', r.note || ''])));
  if (parseDates(st.d).length) go();
}

/* ---------- date-of-death valuation (kept on this device only — never synced) ---------- */
async function histDOD(out) {
  const st = LS.get('dmwp:dod', { label: '', dod: '', avd: false, lines: '' });
  out.innerHTML = `<div class="card"><h2>Date-of-death valuation <span class="tiny muted">step-up in cost basis, IRC §1014</span></h2>
    <div class="row" style="gap:10px;align-items:flex-end;flex-wrap:wrap">
      <label class="small muted">Estate / label (optional)<br><input class="in" id="ddL" value="${esc(st.label)}" placeholder="e.g. Estate of J. Smith" style="width:220px"></label>
      <label class="small muted">Date of death<br><input class="in" type="date" id="ddD" value="${esc(st.dod)}"></label>
      <label class="small muted">Cash $ (optional)<br><input class="in" id="ddC" inputmode="decimal" value="${esc(st.cash || '')}" placeholder="0.00" style="width:130px"></label>
      <label class="small"><input type="checkbox" id="ddA" ${st.avd ? 'checked' : ''}> Also value the alternate valuation date (6 months later, §2032)</label></div>
    <label class="small muted" style="display:block;margin-top:10px">Holdings — one per line: <b>ticker, shares</b> (paste straight from Excel or a statement; shares as of the date of death)
      <textarea class="in" id="ddH" style="width:100%;min-height:150px;font-family:var(--mono);text-transform:uppercase" placeholder="AAPL 150&#10;VTI, 420.5&#10;FXAIX	1203.112">${esc(st.lines)}</textarea></label>
    <div class="row" style="margin-top:8px;gap:8px"><button class="btn pri" id="ddGo">Value holdings</button><span class="spacer"></span><button class="btn sm" id="ddCsv">⤓ CSV</button><button class="btn sm" onclick="window.print()">🖨 Print</button></div>
    <p class="tiny muted">🔒 This worksheet stays on this device only — it is never synced to GitHub.</p></div><div id="ddRes"></div>`;
  let lastRows = [];
  st.ov = st.ov || {};   // official figures typed from an estate valuation report: { 'date|ticker': {h, l, p, acc, sh} }, this device only
  const okey = t => `${st.dod}|${t}`;
  const go = async () => {
    if (!$('#ddL')) return;
    Object.assign(st, { label: $('#ddL').value.trim(), dod: $('#ddD').value, avd: $('#ddA').checked, cash: $('#ddC').value.trim(), lines: $('#ddH').value }); LS.set('dmwp:dod', st);
    const res = $('#ddRes'); if (!res) return;
    if (!st.dod) { res.innerHTML = '<p class="muted small">Enter the date of death.</p>'; return; }
    const H = st.lines.split(/\n/).map(l => l.trim()).filter(Boolean).map(l => { const m = /^([\^A-Za-z0-9.\-]{1,12})[\s,;\t]+\$?([\d,]*\.?\d+)/.exec(l); return m ? { t: m[1].toUpperCase(), sh: +m[2].replace(/,/g, '') } : (/^[\^A-Za-z0-9.\-]{1,12}$/.test(l) ? { t: l.toUpperCase(), sh: null } : null); }).filter(Boolean);
    // cash: the Cash box, or a CASH line in the list; if both are filled only the box counts, and the report says so
    const cashBox = st.cash ? +st.cash.replace(/[$,\s]/g, '') : 0, cashLine = H.some(h => h.t === 'CASH');
    if (!isNum(cashBox) || cashBox < 0) { res.innerHTML = '<p class="down small">The Cash box needs a dollar amount, like 4,654.73.</p>'; return; }
    if (cashBox > 0) { for (let i = H.length - 1; i >= 0; i--) if (H[i].t === 'CASH') H.splice(i, 1); H.push({ t: 'CASH', sh: cashBox, dup: cashLine }); }
    if (!H.length) { res.innerHTML = '<p class="muted small">Enter holdings as “ticker, shares”, one per line.</p>'; return; }
    if (!(await ensureLoaded([...new Set(H.map(h => h.t).filter(t => t !== 'CASH')), 'SPY'], res, go))) return;
    const cal = (await prices('SPY')).d, avd = st.avd ? avdDate(st.dod) : null, FL = await fixLog();
    const rows = [];
    const accUsed = new Set();
    for (const h of H) {
      if (h.t === 'CASH') { const v = { fmv: 1, method: 'Cash at face value', used: [] }; rows.push({ ...h, kind: 'cash', tp: 'CASH', v, va: avd ? v : null, later: [], f: 1, divs: [], fixes: [], recv: 0, val: isNum(h.sh) ? cents(h.sh) : null, vala: avd && isNum(h.sh) ? cents(h.sh) : null }); continue; }
      const s = await prices(h.t), acts = await actionsOf(h.t), tp = typeOf(h.t), kind = tp === 'MUTUALFUND' || (h.t.length === 5 && h.t.endsWith('X') && tp !== 'ETF' && tp !== 'EQUITY') ? 'nav' : 'mean';
      const ov = st.ov[okey(h.t)] || null, v0 = irsValue(s, acts, cal, st.dod, kind), v = officialValue(v0, ov), va = avd ? irsValue(s, acts, cal, avd, kind, st.dod) : null;   // alt-date price per date-of-death share
      const later = ((acts && acts.splits) || []).filter(([d]) => d > st.dod), f = later.reduce((a, [, r]) => a * r, 1);
      const accr = kind === 'nav' ? fundAccrual(acts, st.dod) : null;
      // a month-end payer's earlier payouts are already in the account; the open item is the current month's accrual
      const divs = exDividendsNear(acts, st.dod).map(d => accr && d.status === 'check' ? { ...d, status: 'paid', monthEnd: true } : d);
      // a typed accrual (dollars, for this many shares) replaces our receivables for the ticker, once if it is listed twice
      const offAcc = ov && isNum(ov.acc) && ov.sh === h.sh && !accUsed.has(h.t) ? ov.acc : null; if (offAcc !== null) accUsed.add(h.t);
      const staleAcc = !!(ov && isNum(ov.acc) && ov.sh !== h.sh);
      const recv = offAcc !== null ? offAcc : isNum(h.sh) ? cents(divs.filter(d => d.status === 'receivable').reduce((x, d) => x + d.amt, 0) * h.sh) : 0;
      const fixes = [...(v.used || []), ...((va && va.used) || [])].map(u => fixedOn(FL, h.t, u.d)).filter(Boolean);
      rows.push({ ...h, kind, tp, v, v0, ov, va, later, f, divs, accr, offAcc, staleAcc, recv, fixes, val: isNum(v.fmv) && isNum(h.sh) ? cents(v.fmv * h.sh) : null, vala: va && isNum(va.fmv) && isNum(h.sh) ? cents(va.fmv * h.sh) : null });
    }
    lastRows = rows; if (!$('#ddRes')) return;
    const tot = rows.reduce((a, r) => a + (r.val || 0), 0), totA = rows.reduce((a, r) => a + (r.vala || 0), 0);
    // the alternate date is "not available" (not $0) while any holding has no price for it yet (audit Dec 20, 2026)
    const avdMiss = avd ? rows.find(r => isNum(r.sh) && !(r.va && isNum(r.va.fmv))) : null;
    const avdTxt = avdMiss ? `not available${avdMiss.va && avdMiss.va.err ? ' (' + esc(avdMiss.va.err.replace(/^Latest price on file is/, 'prices through')) + ')' : ''}` : null;
    const recv = rows.reduce((a, r) => a + r.recv, 0), left = rows.filter(r => !isNum(r.val));
    const hm = m => `${(Math.floor(m / 60) + 11) % 12 + 1}:${String(m % 60).padStart(2, '0')} ${m < 720 ? 'am' : 'pm'}`;
    const recvChk = rows.reduce((a, r) => a + (isNum(r.sh) && !isNum(r.offAcc) ? r.divs.filter(d => d.status === 'check').reduce((x, d) => x + d.amt, 0) * r.sh : 0), 0);
    res.innerHTML = `<div class="card dodprint"><div class="row between"><div><h2 style="margin:0">${esc(st.label || 'Date-of-death valuation')}</h2><div class="small muted">Date of death: <b>${esc(fmtD(st.dod))}</b>${avd ? ` · Alternate valuation date: <b>${esc(fmtD(avd))}</b>` : ''}</div></div><div class="txt" style="text-align:right"><div class="small muted">Total value at date of death</div><div style="font-size:24px;font-family:var(--mono)"><b>${usd(tot)}</b></div>${recv ? `<div class="small muted">With dividends and accruals: <b>${usd(tot + recv)}</b></div>` : ''}${left.length ? `<div class="small down"><b>Not in the total:</b> ${left.map(r => esc(r.t)).join(', ')}</div>` : ''}${avd ? `<div class="small muted">At alternate date: <b>${avdTxt || usd(totA)}</b></div>` : ''}</div></div>
      <div class="tbl-wrap" style="margin-top:10px"><table class="t" id="ddTbl"><tr><th class="l">Ticker</th><th class="l">Type</th><th>Shares</th><th>High</th><th>Low</th><th>Mean / NAV</th><th>FMV per share <span class="tiny muted">(new basis)</span></th><th>Value</th>${avd ? '<th>Alt. date FMV <span class="tiny muted">(per date-of-death share)</span></th><th>Alt. date value</th>' : ''}</tr>
      ${rows.map((r, i) => { const one = r.v.used && r.v.used.length === 1 ? r.v.used[0] : null;
        return `<tr><td>${r.kind === 'cash' ? '<b>CASH</b>' : `${tkLink(r.t)}<div class="tiny muted">${esc((nameOf(r.t) || '').slice(0, 32))}</div>`}</td><td class="txt l small">${r.kind === 'cash' ? 'Cash' : r.kind === 'nav' ? 'Mutual fund' : ({ ETF: 'ETF', EQUITY: 'Stock' })[r.tp] || 'Exchange-traded'}</td><td>${isNum(r.sh) ? r.sh.toLocaleString('en-US', { maximumFractionDigits: 4 }) : '<span class="muted">—</span>'}</td>
        <td>${one && r.kind !== 'nav' ? p2(one.h) : ''}</td><td>${one && r.kind !== 'nav' ? p2(one.l) : ''}</td><td>${one ? p2(one.mean) : ''}</td>
        <td><b>${r.v.err ? `<span class="down small">${esc(r.v.err)}</span>` : p2(r.v.fmv)}</b>${r.v.official ? '<div class="tiny muted">official</div>' : ''}</td><td><b>${usd(r.val)}</b></td>
        ${avd ? `<td>${r.va && r.va.err ? `<span class="small muted">${esc(r.va.err)}</span>` : p2(r.va && r.va.fmv)}</td><td>${usd(r.vala)}</td>` : ''}</tr>
        <tr class="dodnote"><td colspan="${avd ? 10 : 8}" class="txt l small" style="white-space:normal"><div class="dn">${esc(r.v.method || '')}${r.v.used && r.v.used.length === 2 ? `<div class="tiny muted">${r.v.used.map(u => `${esc(u.d)}: high ${p2(u.h)}, low ${p2(u.l)}, mean ${p2(u.mean)} × weight ${(u.w * 100).toFixed(1)}%`).join('<br>')}</div>` : ''}
          ${r.later.length ? `<div class="tiny"><b>Split after death:</b> ${r.later.map(([d, x]) => `${esc(d)} ${fmtN(x)}-for-1`).join(', ')}. Prices shown as they traded at the date of death. Basis per share today = <b>${p2(r.v.fmv / r.f)}</b> (shares today ${isNum(r.sh) ? (r.sh * r.f).toLocaleString('en-US', { maximumFractionDigits: 4 }) : '×' + fmtN(r.f)}).</div>` : ''}
          ${r.divs.filter(d => d.status !== 'paid').length ? `<div class="tiny">${r.divs.filter(d => d.status !== 'paid').map(d => d.status === 'receivable' ? `<b>Dividend receivable:</b> ex-date ${esc(d.d)}, paid ${esc(d.pay)} — after the date of death, so $${d.amt.toFixed(4)}/share${isNum(r.sh) ? ` = <b>${usd(d.amt * r.sh)}</b>` : ''} is added to the estate (Reg. §20.2031-2(i)).` : `<b>Ex-dividend ${esc(d.d)}</b> ($${d.amt.toFixed(4)}/share): payment date not on file — if it was paid after the date of death, add${isNum(r.sh) ? ` ${usd(d.amt * r.sh)}` : ' it'} as a receivable (Reg. §20.2031-2(i)).`).join('<br>')}</div>` : ''}
          ${r.divs.filter(d => d.status === 'paid').length ? `<div class="tiny muted">${r.divs.filter(d => d.status === 'paid').map(d => `${d.monthEnd ? `The ${esc(d.d)} month-end payout ($${d.amt.toFixed(4)}/share) belongs to an earlier month and is treated as already paid.` : `Dividend ex ${esc(d.d)} was paid ${esc(d.pay)}, on or before the date of death — already cash in the account, not a receivable.`}`).join(' ')}</div>` : ''}
          ${isNum(r.offAcc) ? `<div class="tiny"><b>Accrued dividend (official, typed in):</b> ${usd(r.offAcc)}, added below the total${r.divs.some(d => d.status !== 'paid') ? '; it replaces the dividend figures above' : ''}.</div>` : ''}
          ${r.staleAcc ? `<div class="tiny down">The accrual typed for ${esc(String(r.ov.sh))} shares isn't used: the share count changed. Enter it again.</div>` : ''}
          ${r.accr && !isNum(r.offAcc) ? `<div class="tiny"><b>Daily dividend accrual to confirm:</b> this fund pays monthly at month-end. If it accrues income daily (most bond funds do), about $${r.accr.amt.toFixed(4)}/share${isNum(r.sh) ? ` ≈ <b>${usd(r.accr.amt * r.sh)}</b>` : ''} was earned from the 1st through the date of death (${r.accr.days} days, estimated from the ${esc(r.accr.from)} payout). Not in the total; type the official figure to add it.</div>` : ''}
          ${r.v.official ? `<div class="tiny muted">Our feed: ${r.v.feed.used && r.v.feed.used.length === 1 && r.kind !== 'nav' ? `high ${p2(r.v.feed.used[0].h)}, low ${p2(r.v.feed.used[0].l)}, ` : ''}${isNum(r.v.feed.fmv) ? `${p2(r.v.feed.fmv)} per share${isNum(r.sh) ? `, ${usd(cents(r.v.feed.fmv * r.sh))}` : ''}` : 'no price'}.</div>` : ''}
          ${r.v.warn ? `<div class="tiny down">${esc(r.v.warn)}</div>` : ''}${r.dup ? '<div class="tiny down">Cash is in both the Cash box and the holdings list. Only the Cash box is counted.</div>' : ''}
          <div class="tiny down" data-stray="${i}"></div>${r.kind === 'cash' ? '' : `<div class="dodof"><button class="btn sm ghost" data-of="${i}">✎ ${r.ov ? 'Edit' : 'Enter'} official figures</button><div data-ofb="${i}"></div></div>`}
          ${r.fixes.length ? `<div class="tiny down"><b>⚠ Robot-corrected price used:</b> ${r.fixes.map(esc).join('; ')}. The vendor's bar for that day was judged bad data and replaced; confirm this value against the custodian.</div>` : ''}</div></td></tr>`; }).join('')}
      <tr class="tot"><td class="txt">Total</td><td></td><td></td><td></td><td></td><td></td><td></td><td><b>${usd(tot)}</b></td>${avd ? `<td></td><td><b>${avdTxt ? '—' : usd(totA)}</b></td>` : ''}</tr>${recv ? `<tr><td colspan="${avd ? 10 : 8}" class="txt l small">Plus dividends and accruals not yet paid at death: <b>${usd(recv)}</b> → total gross estate value of these holdings <b>${usd(tot + recv)}</b>.</td></tr>` : ''}${recvChk ? `<tr><td colspan="${avd ? 10 : 8}" class="txt l small">Possible further receivables to confirm (no payment date on file): ≈ <b>${usd(recvChk)}</b>.</td></tr>` : ''}</table></div>
      <div class="tiny muted" style="margin-top:10px;line-height:1.5"><b>Method.</b> Exchange-traded stocks and ETFs: the mean of the day's high and low; if the date of death wasn't a trading day, a weighted average of the means on the nearest trading days before and after, weighted inversely by trading days (Treas. Reg. §20.2031-2(b)). Mutual funds: the NAV (redemption price) for the date, or the last NAV before it (§20.2031-8(b)). The alternate valuation date may be used only if the estate elects it and it lowers both the gross estate and the estate tax (§2032).
      <br><b>Highs and lows:</b> ours can include trades from every venue. The regulation looks first to the exchange where the security mainly trades, so an official report can show a slightly narrower range; use “Enter official figures” to match it. ${FMPX.on() ? 'Each high and low is also checked against one-minute prices for stray prints.' : 'The stray-print check needs an FMP key.'}
      <br><b>Not covered:</b> individual bonds, CDs, options, private holdings and anything not traded on an exchange. <b>Data:</b> ${esc([...new Set(rows.map(r => (D.priceCache && D.priceCache[r.t] && D.priceCache[r.t].src) || ''))].filter(Boolean).join(', ') || 'Yahoo / Tiingo / FMP')} market data. This is an estimate for planning; for the estate return and the beneficiaries' cost-basis records, confirm against the custodian's official date-of-death valuation.</div></div>`;
    // official figures: a small form under each holding
    const num = v => { const x = parseFloat(String(v).replace(/[$,\s]/g, '')); return isNum(x) && x >= 0 ? x : null; };
    const save = (t, o) => { if (o) st.ov[okey(t)] = o; else delete st.ov[okey(t)]; LS.set('dmwp:dod', st); go(); };
    $$('[data-of]', res).forEach(b => b.onclick = () => {
      const i = +b.dataset.of, r = rows[i], box = $(`[data-ofb="${i}"]`, res), o = r.ov || {}, two = r.kind !== 'nav' && r.v0.used && r.v0.used.length === 1;
      if (box.innerHTML) { box.innerHTML = ''; return; }
      const f = (k, l) => `<label class="small muted">${l}<br><input class="in" inputmode="decimal" data-k="${k}" value="${isNum(o[k]) ? o[k] : ''}" style="width:130px"></label>`;
      box.innerHTML = `<div class="row" style="gap:10px;align-items:flex-end;flex-wrap:wrap;margin-top:6px">${two ? f('h', 'High') + f('l', 'Low') : f('p', r.kind === 'nav' ? 'NAV per share' : 'Price per share')}${f('acc', 'Dividend accrual, total $')}<button class="btn sm pri" data-s>Save</button>${r.ov ? '<button class="btn sm" data-x>Clear</button>' : ''}</div><div class="tiny muted">From the official valuation for ${esc(fmtD(st.dod))}. Leave a box blank to keep our figure.</div>`;
      const sv = () => { const n = {}; $$('[data-k]', box).forEach(x => { const v = num(x.value); if (v !== null && (v > 0 || x.dataset.k === 'acc')) n[x.dataset.k] = v; });
        if (isNum(n.h) && isNum(n.l) && n.h < n.l) return toast('The high must be at or above the low');
        if (isNum(n.acc)) n.sh = r.sh; save(r.t, Object.keys(n).length ? n : null); };
      $('[data-s]', box).onclick = sv; if ($('[data-x]', box)) $('[data-x]', box).onclick = () => save(r.t, null);
      $$('input', box).forEach(x => x.onkeydown = e => { if (e.key === 'Enter') sv(); }); $('input', box).focus();
    });
    // stray prints: one-minute prices for the exact day (live FMP only); flags, never changes a value
    if (FMPX.on()) rows.forEach(async (r, i) => {
      const u = r.v0 && r.v0.used; if (r.kind !== 'mean' || !u || u.length !== 1 || r.later.length || r.v.official) return;
      const sym = FMPX.sym(r.t); if (!sym) return;
      const bars = await FMPX.get('historical-chart/1min', { symbol: sym, from: u[0].d, to: u[0].d }, 6 * 3600e3).catch(() => null);
      const S = strayPrints(fmpBars(Array.isArray(bars) ? bars : []), u[0].d, u[0].h, u[0].l), el = $(`[data-stray="${i}"]`, res); if (!S.length || !el || lastRows !== rows) return;
      el.innerHTML = S.map(x => { const m = x.side === 'high' ? (x.next + u[0].l) / 2 : (u[0].h + x.next) / 2;
        return `<b>⚠ Check the ${x.side}:</b> ${p2(x.px)} appears only in the minute starting ${hm(x.min)} ET. The ${x.side === 'high' ? 'highest' : 'lowest'} price in any other minute was ${p2(x.next)}${isNum(r.sh) ? `, which would value this at ${usd(cents(m * r.sh))} instead of ${usd(r.val)}` : ''}. It may be a stray print; compare it with the official report.`; }).join('<br>');
    });
  };
  $('#ddGo').onclick = go;
  $('#ddCsv').onclick = () => dlCsv(`${st.label || 'date of death'} valuation ${st.dod}.csv`, [['Ticker', 'Name', 'Type', 'Shares', 'FMV per share (DOD)', 'Value (DOD)', 'Alt date FMV', 'Alt date value', 'Method', 'Price dates used', 'Splits after death', 'Ex-dividends before death', 'Price source', 'Dividends and accruals added']].concat(lastRows.map(r => [r.t, nameOf(r.t) || '', r.kind === 'nav' ? 'Mutual fund' : r.kind === 'cash' ? 'Cash' : r.tp, r.sh, isNum(r.v.fmv) ? r.v.fmv.toFixed(4) : r.v.err, isNum(r.val) ? r.val.toFixed(2) : '', r.va && isNum(r.va.fmv) ? r.va.fmv.toFixed(4) : '', isNum(r.vala) ? r.vala.toFixed(2) : '', r.v.method || '', (r.v.used || []).map(u => `${u.d} H ${p2(u.h)} L ${p2(u.l)} mean ${p2(u.mean)} w ${(u.w * 100).toFixed(1)}%`).join(' | '), r.later.map(([d, x]) => `${d} ${x}:1`).join('; '), r.divs.map(d => `${d.d} $${d.amt.toFixed(4)}`).join('; '), r.kind === 'cash' ? 'Face value' : r.v.official ? 'Official, typed in' : 'Our feed', r.recv ? r.recv.toFixed(2) : ''])));
  $('#ddC').onkeydown = e => { if (e.key === 'Enter') go(); };
  if (st.dod && (st.lines.trim() || st.cash)) go();
}
