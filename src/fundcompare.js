/* ===== Fund comparison (ETF.com-style): #/funds/compare/SCHG,QQQ,VUG ===== */
/* Any fund the robot doesn't track is loaded live from FMP (prices, facts, holdings) when this browser has a key. */
async function fcSeries(t) {
  if (OD.have(t)) { const s = await prices(t); if (s) return s; }
  if (!FMPX.on()) return null;
  const from = ymd(new Date(Date.now() - 19.5 * 365.25 * 864e5));       // FMP answers up to ~5,000 rows per call
  const [full, adj] = await Promise.all([FMPX.get('historical-price-eod/full', { symbol: t, from }, 3600e3), FMPX.get('historical-price-eod/dividend-adjusted', { symbol: t, from }, 3600e3)]);
  if (!Array.isArray(full) || full.length < 2) return null;
  const A = Object.fromEntries((adj || []).map(r => [r.date, r.adjClose]));
  const rows = full.slice().sort((a, b) => a.date.localeCompare(b.date)).filter(r => isNum(r.close));
  const s = { t, d: rows.map(r => r.date), o: rows.map(r => r.open), h: rows.map(r => r.high), l: rows.map(r => r.low), c: rows.map(r => r.close), ac: rows.map(r => isNum(A[r.date]) ? A[r.date] : null), v: rows.map(r => r.volume || 0), src: 'FMP (live)' };
  if (s.ac.some(x => x === null)) { let last = null; s.ac = s.ac.map((x, i) => x ?? (last = (last ?? s.c[i]))); }   // indexes etc. without an adjusted series
  D.cache[t] = prep(s); delete STATS[t]; return D.cache[t];
}
async function fcFacts(t) {
  const M = { ...metaOf(t) };
  const R = await researchOf(t, 'fund').catch(() => null);
  const i = (R && R.info) || {}, p = (R && R.profile) || {}, q = (R && R.quote) || {};
  const take = (k, v) => { if (M[k] == null && v != null && v !== '') M[k] = v; };
  take('name', i.name || p.companyName); take('family', i.etfCompany); take('erPct', i.expenseRatio); take('aum', i.assetsUnderManagement); take('incepDate', i.inceptionDate && i.inceptionDate.slice(0, 10));
  take('nHold', i.holdingsCount); take('assetClass', i.assetClass); take('nav', i.nav); take('avgVolFmp', i.avgVolume ?? p.averageVolume);
  if (!M.sectors && R && R.sectors) M.sectors = Object.fromEntries(R.sectors.map(x => [x.sector, fmp_pct(x.weightPercentage)]).filter(x => x[1]));
  M._countries = R && R.countries ? R.countries.map(x => [x.country, fmp_pct(x.weightPercentage)]).filter(x => x[1]) : null;
  if (!M._countries) { const fp = await fundProfile(t).catch(() => null); if (fp && fp.country) M._countries = Object.entries(fp.country).map(([k, v]) => [k, +v]); }
  if (!M._countries && M.countriesNP) { const dn = (() => { try { return new Intl.DisplayNames(['en'], { type: 'region' }); } catch (e) { return null; } })(); const agg = {}; Object.entries(M.countriesNP).forEach(([k, v]) => { let n = 'Other / unclassified'; if (/^[A-Z]{2}$/.test(k) && k !== 'XX') { try { n = dn ? dn.of(k) : k; } catch (e) { } } agg[n] = (agg[n] || 0) + +v; }); M._countries = Object.entries(agg); }
  M._price = q.price; M._desc = i.description || p.description;
  return M;
}
function fcRisk(s, bench, years = 3) {
  const n = s.d.length, start = wd.shift(s.d[n - 1], 0, years), i0 = Math.max(1, wd.onOrBefore(s.d, start) + 1);   // same calendar anchor as the return columns
  if (n - i0 < 200 || s.d[0] > start) return null;
  const r = []; for (let i = i0; i < n; i++) r.push(s.ac[i] / s.ac[i - 1] - 1);
  const mu = r.reduce((a, x) => a + x, 0) / r.length, vol = Math.sqrt(r.reduce((a, x) => a + (x - mu) ** 2, 0) / (r.length - 1) * 252);
  let peak = -Infinity, mdd = 0; for (let i = i0 - 1; i < n; i++) { peak = Math.max(peak, s.ac[i]); mdd = Math.min(mdd, s.ac[i] / peak - 1); }
  const ann = Math.pow(s.ac[n - 1] / s.ac[i0 - 1], 1 / years) - 1;
  const out = { vol, mdd, ann, sharpe: null, beta: null, up: null, down: null };
  if (bench) {
    const mo = x => { const o = {}; x.d.forEach((d, i) => o[d.slice(0, 7)] = x.ac[i]); const ks = Object.keys(o).sort(); return Object.fromEntries(ks.slice(1).map((k, j) => [k, o[k] / o[ks[j]] - 1])); };
    const A = mo(s), B = mo(bench), ks = Object.keys(A).filter(k => k in B && k >= start.slice(0, 7)).slice(0, -1);
    if (ks.length >= 24) {
      const x = ks.map(k => B[k]), y = ks.map(k => A[k]), mx = x.reduce((a, v) => a + v, 0) / x.length, my = y.reduce((a, v) => a + v, 0) / y.length;
      const vx = x.reduce((a, v) => a + (v - mx) ** 2, 0); out.beta = vx ? x.reduce((a, v, j) => a + (v - mx) * (y[j] - my), 0) / vx : null;
      const cap = sel => { const idx = ks.map((k, j) => j).filter(j => sel(x[j])); if (idx.length < 3) return null; const g = a => Math.pow(idx.reduce((p, j) => p * (1 + a[j]), 1), 1 / idx.length) - 1; return g(y) / g(x); };
      out.up = cap(v => v > 0); out.down = cap(v => v < 0);
    }
  }
  return out;
}
function fcCalendar(s) {
  const yEnd = {}; s.d.forEach((d, i) => yEnd[d.slice(0, 4)] = s.ac[i]);
  const ys = Object.keys(yEnd).sort(), out = {};
  ys.forEach((y, k) => { if (k > 0) out[y] = yEnd[y] / yEnd[ys[k - 1]] - 1; });
  if (ys.length && s.d[0].slice(0, 4) === ys[0]) delete out[ys[0]];
  return out;
}
async function vFundCompare(arg) {
  let list = String(arg || '').split(/[,\s]+/).map(x => x.trim().toUpperCase()).filter(Boolean);
  if (!list.length) list = LS.get('dmwp:fcmp', ['SCHG', 'VUG', 'QQQ']);
  list = [...new Set(list)].slice(0, 6); LS.set('dmwp:fcmp', list);
  main().innerHTML = `<a class="small muted" href="#/funds">← Funds</a><div class="row between"><h1>Compare funds</h1><span class="tiny muted">ETFs and mutual funds · up to 6</span></div>
  <div class="card"><div class="row" id="fcChips">${list.map(t => `<span class="chip on">${esc(t)}<span class="x" data-rm="${esc(t)}">✕</span></span>`).join('')}${list.length < 6 ? '<input class="in" id="fcAdd" placeholder="+ Add fund" style="width:130px;text-transform:uppercase">' : ''}</div>
  ${FMPX.on() ? '' : '<p class="tiny muted" style="margin-top:6px">Funds the robot doesn\'t track need the FMP key in Settings to load here.</p>'}</div><div id="fcBody"><p class="muted small">Loading ${list.map(esc).join(', ')}…</p></div>`;
  const go = l => nav('#/funds/compare/' + encodeURIComponent(l.join(',')));
  $$('#fcChips [data-rm]').forEach(x => x.onclick = () => go(list.filter(t => t !== x.dataset.rm)));
  if ($('#fcAdd')) { $('#fcAdd').onkeydown = e => { if (e.key === 'Enter' && e.target.value.trim()) go([...list, ...e.target.value.toUpperCase().split(/[\s,;]+/).filter(Boolean)]); };
    $('#fcAdd').oninput = debounce(async () => { const q = $('#fcAdd').value.trim(); if (q.length < 2 || !FMPX.on()) return; const r = await OD.search(q); const dl = document.getElementById('fcDl') || document.body.appendChild(Object.assign(document.createElement('datalist'), { id: 'fcDl' })); dl.innerHTML = r.map(x => `<option value="${esc(x.t)}">${esc(x.nm)}</option>`).join(''); $('#fcAdd').setAttribute('list', 'fcDl'); }, 300); }
  if (!list.length) { $('#fcBody').innerHTML = '<p class="muted small">Add funds to compare.</p>'; return; }
  QW.watch(list);
  const [S, F, H, spy] = await Promise.all([Promise.all(list.map(fcSeries)), Promise.all(list.map(fcFacts)), Promise.all(list.map(t => holdingsOf(t).catch(() => null))), fcSeries('SPY')]);
  if (!$('#fcBody')) return;
  const ST = await Promise.all(list.map((t, k) => S[k] ? (STATS[t] = null, tickerStats(t)) : null));
  const RK = list.map((t, k) => S[k] ? fcRisk(S[k], spy) : null), CAL = list.map((t, k) => S[k] ? fcCalendar(S[k]) : {});
  const col = k => RPAL[k % RPAL.length];
  const head = `<tr><th class="l"></th>${list.map((t, k) => `<th style="text-align:right"><span style="display:inline-block;width:9px;height:9px;border-radius:2px;background:${col(k)};margin-right:4px"></span><a href="#/funds/${encodeURIComponent(t)}" style="color:inherit">${esc(t)}</a></th>`).join('')}</tr>`;
  // best value in a row gets a subtle highlight: dir 1 = higher is better, -1 = lower is better
  const row = (label, vals, show, dir = 0, note = '') => { const nums = vals.map(v => isNum(v) ? v : null), ok = nums.filter(isNum); const best = dir && ok.length > 1 ? (dir > 0 ? Math.max(...ok) : Math.min(...ok)) : null;
    return `<tr><td class="txt l">${label}${note ? ` <span class="tiny muted">${note}</span>` : ''}</td>${vals.map(v => `<td style="${isNum(v) && v === best ? 'background:var(--panel2);font-weight:700' : ''}">${show(v)}</td>`).join('')}</tr>`; };
  const tbl2 = rows => `<div class="tbl-wrap"><table class="t fcT">${head}${rows.join('')}</table></div>`;
  const pc = (v, d = 2) => isNum(v) ? `<span class="${cls(v)}">${fmt.pct(v, d)}</span>` : '<span class="muted">—</span>';
  const txt = v => v == null || v === '' ? '<span class="muted">—</span>' : esc(v);
  const tp = t => ({ ETF: 'ETF', MUTUALFUND: 'Mutual fund', EQUITY: 'Stock', INDEX: 'Index' })[typeOf(t)] || typeOf(t);
  const prem = (M, k) => { const px = M._price ?? (ST[k] && ST[k].last); return isNum(M.nav) && isNum(px) && typeOf(list[k]) === 'ETF' ? px / M.nav - 1 : null; };
  const top10 = k => H[k] && H[k].holdings ? H[k].holdings.slice(0, 10).reduce((a, h) => a + (+h.w || 0), 0) : null;
  const yrs = [...new Set(CAL.flatMap(c => Object.keys(c)))].sort().reverse().slice(0, 10);
  const PER = [['m1', '1 month'], ['m3', '3 months'], ['m6', '6 months'], ['ytd', 'YTD'], ['y1', '1 year'], ['y3', '3 years (ann.)'], ['y5', '5 years (ann.)'], ['y10', '10 years (ann.)']];
  const missing = list.filter((t, k) => !S[k]);
  $('#fcBody').innerHTML = `${missing.length ? `<div class="notice warn">No price history for ${missing.map(esc).join(', ')}${FMPX.on() ? ' — check the symbols.' : ' — add your FMP key in Settings, or open the fund once so the robot loads it.'}</div>` : ''}
  <div class="card"><h2>Overview</h2>${tbl2([
    row('Name', F.map(M => M.name), v => `<span class="small" style="white-space:normal;display:inline-block;max-width:180px">${txt(v)}</span>`),
    row('Issuer', F.map(M => M.family), txt), row('Type', list.map(tp), txt), row('Inception', F.map(M => M.incepDate || (M.inception ? new Date(M.inception * 1000).toISOString().slice(0, 10) : null)), txt),
    row('Expense ratio', F.map(M => isNum(M.erPct) ? M.erPct : isNum(M.erNet) ? M.erNet : null), v => isNum(v) ? v.toFixed(2) + '%' : '—', -1),
    row('Assets (AUM)', F.map(M => M.aum ?? null), v => isNum(v) ? usdB(v) : '—', 1), row('Holdings', list.map((t, k) => (H[k] && H[k].complete ? H[k].n : null) ?? F[k].nHold ?? null), v => isNum(v) ? (+v).toLocaleString() : '—'),
    row('Asset class', F.map(M => M.assetClass), txt), row('Category', F.map(M => M.category), txt),
    row('Price', list.map((t, k) => ST[k] ? ST[k].last : F[k]._price), v => fmt.p(v)), row('NAV', F.map(M => M.nav ?? null), v => fmt.p(v)), row('Premium / discount to NAV', F.map(prem), v => pc(v, 2), 0, 'ETFs')])}</div>
  <div class="card chartcard"><div class="row between"><h2>Growth of $10,000 <span class="tiny muted">total return, common start</span></h2>${segHTML('fcRng', [['1Y', '1Y'], ['3Y', '3Y'], ['5Y', '5Y'], ['10Y', '10Y'], ['Max', 'Max']], LS.get('dmwp:fcrng', '5Y'))}</div><div id="fcCh" style="height:340px"></div><div class="tiny muted" id="fcChNote"></div></div>
  <div class="card"><h2>Performance <span class="tiny muted">total return (dividends reinvested)</span></h2>${tbl2(PER.map(([k, l]) => row(l, ST.map(s => s ? s[k] : null), v => pc(v), 1)))}
    <h3 style="margin-top:12px">Calendar years</h3>${tbl2(yrs.map(y => row(y, CAL.map(c => c[y] ?? null), v => pc(v, 1), 1)))}</div>
  <div class="card"><h2>Risk <span class="tiny muted">last 3 years · daily volatility, monthly beta &amp; capture vs SPY</span></h2>${tbl2([
    row('Return (ann.)', RK.map(r => r && r.ann), v => pc(v), 1), row('Volatility (ann.)', RK.map(r => r && r.vol), v => isNum(v) ? (v * 100).toFixed(1) + '%' : '—', -1), row('Max drawdown', RK.map(r => r && r.mdd), v => pc(v, 1), 1),
    row('Return / volatility', RK.map(r => r && r.vol ? r.ann / r.vol : null), v => fmt.x(v, 2), 1), row('Beta vs SPY', RK.map(r => r && r.beta), v => fmt.x(v, 2)),
    row('Upside capture', RK.map(r => r && r.up), v => isNum(v) ? (v * 100).toFixed(0) + '%' : '—', 1), row('Downside capture', RK.map(r => r && r.down), v => isNum(v) ? (v * 100).toFixed(0) + '%' : '—', -1)])}</div>
  <div class="card"><h2>Portfolio</h2>${tbl2([
    row('P/E', F.map(M => M.pe ?? null), v => fmt.x(v, 1)), row('P/B', F.map(M => M.pb ?? null), v => fmt.x(v, 2)), row('P/S', F.map(M => M.ps ?? null), v => fmt.x(v, 2)),
    row('Weighted mkt cap', F.map(M => M.wMcap ?? null), v => isNum(v) ? usdB(v) : '—'), row('Median mkt cap', F.map(M => M.medMcap ?? null), v => isNum(v) ? usdB(v) : '—'), row('ROE', F.map(M => M.roe ?? null), v => isNum(v) ? frac(v) : '—', 1),
    row('Yield (TTM)', F.map(M => M.yield ?? null), v => isNum(v) ? (v * 100).toFixed(2) + '%' : '—', 1), row('Top 10 concentration', list.map((t, k) => top10(k)), v => isNum(v) ? v.toFixed(1) + '%' : '—'),
    row('Stocks', F.map(M => M.assets ? M.assets.stockPosition ?? 0 : null), v => isNum(v) ? v.toFixed(1) + '%' : '—'), row('Bonds', F.map(M => M.assets ? M.assets.bondPosition ?? 0 : null), v => isNum(v) ? v.toFixed(1) + '%' : '—'),
    row('Cash', F.map(M => M.assets ? M.assets.cashPosition ?? 0 : null), v => isNum(v) ? v.toFixed(1) + '%' : '—'), row('3Y beta (robot)', F.map(M => M.beta3y ?? null), v => fmt.x(v, 2))])}</div>
  <div class="card"><h2>Trading</h2>${tbl2([
    row('Avg daily volume (3M, shares)', ST.map((s, k) => s && s.avgVol && typeOf(list[k]) !== 'MUTUALFUND' ? s.avgVol : null), v => isNum(v) ? (v >= 1000 ? fmt.big(v) : Math.round(v).toLocaleString()) + ' sh' : '—', 1), row('Avg daily $ volume (3M)', ST.map((s, k) => s && s.avgVol && typeOf(list[k]) !== 'MUTUALFUND' ? s.avgVol * s.last : null), v => isNum(v) ? usdB(v) + (v < 1e6 ? ' <span class="tiny down">thin</span>' : '') : '—', 1),
    row('52-week range', ST.map(s => s ? `${fmt.p(s.lo52)} – ${fmt.p(s.hi52)}` : null), txt), row('From 52-week high', ST.map(s => s ? s.last / s.hi52 - 1 : null), v => pc(v, 1)), row('History from', ST.map(s => s ? s.first : null), txt)])}
    <p class="tiny muted">Mutual funds trade once a day at NAV, so volume doesn't apply to them.</p></div>
  <div class="card"><h2>Holdings overlap <span class="tiny muted">sum of the smaller weight in each shared holding</span></h2><div id="fcOv"></div></div>
  <div class="card"><h2>Top 10 holdings</h2><div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(220px,1fr))">${list.map((t, k) => `<div><b><span style="color:${col(k)}">●</span> ${esc(t)}</b><span class="tiny muted"> · ${H[k] ? esc(H[k].source || '') : 'no holdings data'}</span>${H[k] && H[k].holdings ? H[k].holdings.slice(0, 10).map(h => `<div class="row between small" style="border-bottom:1px solid var(--line);padding:3px 0"><span>${h.tk ? coLink(h.tk) : ''} <span class="muted tiny">${esc(String(h.nm || '').slice(0, 22))}</span></span><span class="num">${(+h.w).toFixed(2)}%</span></div>`).join('') : ''}</div>`).join('')}</div></div>
  <div class="card"><h2>Sectors</h2><div id="fcSec"></div></div>
  <div class="card"><h2>Countries</h2><div id="fcCty"></div></div>
  <p class="tiny muted">Prices, dividends, fund facts and holdings: ${feed('FMP', 'Tiingo, Yahoo Finance and fund company files')}${list.some((t, k) => S[k] && S[k].src === 'FMP (live)') ? ' (live for funds the robot doesn\'t track)' : ''}. Fund P/E etc.: harmonic averages of the holdings. Past performance doesn't guarantee future results.</p>`;
  // growth chart
  const drawCh = rng => {
    LS.set('dmwp:fcrng', rng);
    const ok = list.map((t, k) => [t, S[k], k]).filter(x => x[1]); if (!ok.length) return;
    const start0 = ok.map(([, s]) => s.d[0]).sort().pop(), end = ok.map(([, s]) => s.d[s.d.length - 1]).sort()[0];
    const yrsN = { '1Y': 1, '3Y': 3, '5Y': 5, '10Y': 10 }[rng]; let start = start0; if (yrsN) { const d0 = ok[0][1].d, i = _onOrBefore(d0, _shiftD(end, yrsN * 12)); if (i >= 0 && d0[i] > start0) start = d0[i]; }   // base = close on/before the same date N years back
    const x = ok[0][1].d.filter(d => d >= start && d <= end);
    const series = ok.map(([t, s, k]) => { const m = new Map(s.d.map((d, i) => [d, s.ac[i]])); let b = null, last = null; return { name: t, color: col(k), type: 'line', y: x.map(d => { const v = m.get(d) ?? last; last = v; if (b === null && isNum(v)) b = v; return isNum(v) && b ? 10000 * v / b : null; }) }; });
    new Chart($('#fcCh')).set({ x, series, endLabels: true, log: rng === 'Max' || rng === '10Y', yfmt: v => '$' + Math.round(v).toLocaleString() });
    $('#fcChNote').textContent = start === start0 && yrsN && Date.parse(end) - Date.parse(start) < yrsN * 365 * 864e5 ? `Starts ${start}, when the youngest fund began.` : `${start} → ${end}`;
  };
  wireSeg('fcRng', drawCh); drawCh(LS.get('dmwp:fcrng', '5Y'));
  // overlap matrix
  const maps = H.map(h => { const o = {}; ((h && h.holdings) || []).forEach(x => { const k = x.tk || x.id || x.nm; if (k) o[k] = (o[k] || 0) + (+x.w || 0); }); return o; });
  const ov = (a, b) => Object.entries(a).reduce((s, [k, w]) => s + (b[k] ? Math.min(w, b[k]) : 0), 0);
  const shared = (a, b) => Object.keys(a).filter(k => b[k]).length;
  $('#fcOv').innerHTML = list.length < 2 ? '<p class="muted small">Add a second fund.</p>' : `<div class="tbl-wrap"><table class="t">${head}${list.map((t, i) => `<tr><td class="txt l"><b>${esc(t)}</b></td>${list.map((u, j) => i === j || !Object.keys(maps[i]).length || !Object.keys(maps[j]).length ? '<td class="muted">—</td>' : (() => { const v = ov(maps[i], maps[j]); return `<td style="${heat(v / 100, 1)}">${v.toFixed(1)}%<div class="tiny muted">${shared(maps[i], maps[j])} shared</div></td>`; })()).join('')}</tr>`).join('')}</table></div>`;
  // sectors & countries side by side
  const side = (getter, el) => {
    const per = list.map((t, k) => getter(k) || {}), keys = [...new Set(per.flatMap(o => Object.keys(o)))];
    const tot = k => keys.reduce((a, s) => a + (per[k][s] || 0), 0);
    keys.sort((a, b) => per.reduce((s, o) => s + (o[b] || 0), 0) - per.reduce((s, o) => s + (o[a] || 0), 0));
    $(el).innerHTML = keys.length ? tbl2(keys.slice(0, 20).map(s => row(esc(s), per.map((o, k) => isNum(o[s]) ? o[s] / (tot(k) || 1) * 100 : null), v => isNum(v) ? `<span style="${heat(v / 100, 0.6).replace(/rgba\(192,57,43/, 'rgba(31,138,76')}">${v.toFixed(1)}%</span>` : '<span class="muted">—</span>'))) : '<p class="muted small">Not reported.</p>';
  };
  side(k => { const s = F[k].sectors; return s ? Object.fromEntries(Object.entries(s).map(([a, v]) => [SECTOR_NM[a] || normSector(a), +v])) : null; }, '#fcSec');
  side(k => F[k]._countries ? Object.fromEntries(F[k]._countries) : null, '#fcCty');
}
