/* ===== Zweig Breadth Thrust: 10-day EMA of NYSE advancing ÷ (advancing + declining) issues, from below 0.40 to above 0.615
   within 10 trading days. Same rules as scripts/nyse_breadth.py (tests/test_zweig.js compares the two).
   Our NYSE counts are estimates, so a thrust is "possible" until the published counts are typed in. ===== */
const ZB = { LOW: 0.40, HIGH: 0.615, WIN: 10, BAND: 0.01, WARM: 30, RECORD: ['2025-04-24'] };
function zbCalc(h, pub = {}) {
  const ds = Object.keys(h).sort(), n = ds.length, z = []; let e = null;
  for (const d of ds) { const [a, b] = pub[d] || h[d], x = a / (a + b); e = e === null ? x : e + 2 / 11 * (x - e); z.push(e); }
  if (n <= ZB.WARM + ZB.WIN) return null;
  const r4 = v => Math.round(v * 1e4) / 1e4;
  const cross = (i, lo, hi) => { if (z[i] <= hi) return -1; let j = i - ZB.WIN; for (let k = j; k < i; k++) if (z[k] < z[j]) j = k; return z[j] < lo ? j : -1; };
  const ev = [];
  for (let i = ZB.WARM + ZB.WIN; i < n; i++) {
    let j = cross(i, ZB.LOW, ZB.HIGH); const est = j < 0;
    if (est) j = cross(i, ZB.LOW + ZB.BAND, ZB.HIGH - ZB.BAND);
    if (j < 0) continue;
    const ok = !est && (ZB.RECORD.includes(ds[i]) || (!!pub[ds[i]] && (z[j] < ZB.LOW - ZB.BAND || !!pub[ds[j]])));
    const x = { i, d: ds[i], z: r4(z[i]), low: ds[j], lowZ: r4(z[j]), st: ok ? 'confirmed' : 'possible', est }, last = ev[ev.length - 1];
    if (last && i - last.i <= 20) { if (last.st === 'possible' && (ok || (last.est && !est))) ev[ev.length - 1] = x; continue; }
    ev.push(x);
  }
  const rec = ev.find(x => x.st === 'confirmed' && x.i >= n - 15);
  const out = { asOf: ds[n - 1], z: r4(z[n - 1]), recent: rec ? rec.d : null, armed: null, s: { d: ds, z: z.map(r4) } };
  let j = -1; for (let k = n - 1; k > n - 1 - ZB.WIN; k--) if (z[k] < ZB.LOW) { j = k; break; }
  if (j >= 0 && !ev.some(x => x.i > j && !x.est)) {
    const left = j + ZB.WIN - (n - 1), iss = ds.slice(-10).reduce((t, d) => { const c = pub[d] || h[d]; return t + c[0] + c[1]; }, 0) / 10;
    const need = k => { const q = (9 / 11) ** k; return Math.round((2 * (ZB.HIGH - q * z[n - 1]) / (1 - q) - 1) * iss); };
    out.armed = { low: ds[j], lowZ: r4(z[j]), left, need1: need(1), needAll: need(left) };
  }
  out.openPossible = ev.filter(x => x.st === 'possible' && x.i >= n - 15 && !(pub[x.d] && (x.lowZ < ZB.LOW - ZB.BAND || pub[x.low]))).pop() || null;
  out.events = ev.map(({ i, ...x }) => x);
  return out;
}
const zbPub = () => Object.fromEntries((WS.nyse || []).filter(x => x.d && x.a + x.b > 0).map(x => [x.d, [x.a, x.b]]));
const zbHow = 'The Zweig Breadth Thrust: the 10-day EMA of NYSE advancing issues ÷ (advancing + declining) goes from below 0.40 to above 0.615 within 10 trading days.';
async function zbCard(el) {
  if (!el) return;
  const N = await dataFile('data/market/nyse_ad.json'); if (!el.isConnected) return;
  if (!N || !N.h) { el.innerHTML = `<h2>Zweig Breadth Thrust</h2><p class="small muted">${zbHow} ${EDITION === 'free' ? 'Needs an FMP key: the free sources have no NYSE advance/decline counts.' : 'Appears after the next robot run.'}</p>`; return; }
  const pub = zbPub(), R = zbCalc(N.h, pub); if (!R) { el.innerHTML = '<h2>Zweig Breadth Thrust</h2><p class="small muted">Not enough history yet.</p>'; return; }
  const n0 = v => Math.max(0, v).toLocaleString(), A = R.armed, P = R.openPossible, f3 = v => v.toFixed(3);
  const last = R.events.filter(x => x.st === 'confirmed').pop(), cnt = N.h[R.asOf], used = pub[R.asOf];
  const state = R.recent ? ['Thrust confirmed ' + dshort(R.recent), 'up', 'Published NYSE counts put it above 0.615.']
    : P ? ['Possible thrust: check it', '', `Our estimate reached ${f3(P.z)} on ${dshort(P.d)} from a low of ${f3(P.lowZ)} on ${dshort(P.low)}. That is too close to call from an estimate. Enter the published NYSE counts for ${dshort(P.d)}${P.lowZ >= ZB.LOW - ZB.BAND ? ' and ' + dshort(P.low) : ''}.`]
    : A && A.left > 0 ? ['No thrust. Window open', '', `The average was last below 0.40 on ${dshort(A.low)} (${f3(A.lowZ)}). ${A.left} session${A.left > 1 ? 's' : ''} left to get above 0.615. Needs about <b>${n0(A.need1)}</b> net advances next session${A.left > 1 ? `, or an average of about <b>${n0(A.needAll)}</b> over ${A.left}` : ''}.`]
    : ['No thrust', '', R.z < ZB.LOW ? 'Below 0.40: the 10-day window is open.' : 'No reading below 0.40 in the last 10 sessions, so no window is open.'];
  el.innerHTML = `<div class="row between"><h2>Zweig Breadth Thrust</h2><span class="tiny muted">NYSE · ${dshort(R.asOf)}</span></div>
    <div class="row" style="gap:14px;align-items:baseline;flex-wrap:wrap"><div class="p" style="font-size:28px">${f3(R.z)}</div><b class="${state[1]}">${state[0]}</b></div>
    <p class="small" style="margin:4px 0 8px">${state[2]}</p>
    <div class="chartbox" id="zbC" style="height:200px"></div>
    <div class="kv"><div>NYSE advancing / declining<b>${(used || cnt)[0].toLocaleString()} / ${(used || cnt)[1].toLocaleString()} <span class="tiny muted">${used ? 'published' : 'our count'}</span></b></div><div>Last confirmed thrust<b>${last ? dshort(last.d) : 'none on file'}</b></div></div>
    <details style="margin-top:8px"${P ? ' open' : ''}><summary class="small"><b>Enter published NYSE counts</b></summary>
      <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px;align-items:flex-end">
        <label class="small">Date<br><select id="zbD">${R.s.d.slice(-15).reverse().map(d => `<option value="${d}"${P && d === P.d ? ' selected' : ''}>${dshort(d)}${pub[d] ? ' ✓' : ''}</option>`).join('')}</select></label>
        <label class="small">Advancing<br><input id="zbA" inputmode="numeric" style="width:90px"></label><label class="small">Declining<br><input id="zbB" inputmode="numeric" style="width:90px"></label>
        <button class="btn sm" id="zbS">Save</button><button class="btn sm" id="zbX">Remove</button></div>
      <p class="tiny muted" id="zbM">NYSE issues at the close, for example from the WSJ Markets Diary. They replace our count for that day. A confirmed thrust adds +2 to the conditions score at the next robot run.</p></details>
    <p class="tiny muted">${zbHow} Our count covers every issue on FMP's NYSE list, adjusted for dividends. It is an estimate: December 2026 readings were within 0.01 of published ones, so nothing is called a thrust until published counts confirm it.</p>`;
  const s = R.s, k = s.d.length > 260 ? s.d.length - 260 : 0, x = s.d.slice(k);
  new Chart($('#zbC')).set({ x, series: [{ name: '10-day avg', y: s.z.slice(k), type: 'line', color: RPAL[0] }, { name: '0.615', y: x.map(() => ZB.HIGH), type: 'line', color: '#3B7D4F' }, { name: '0.40', y: x.map(() => ZB.LOW), type: 'line', color: '#B4483C' }], endLabels: true, yfmt: v => v.toFixed(3) });
  const D0 = $('#zbD'), fill = () => { const p = pub[D0.value]; $('#zbA').value = p ? p[0] : ''; $('#zbB').value = p ? p[1] : ''; }; D0.onchange = fill; fill();
  const msg = t => { $('#zbM').innerHTML = `<b>${t}</b>`; };
  $('#zbS').onclick = () => {
    const num = id => { const t = $(id).value.replace(/[,\s]/g, ''); return /^\d+$/.test(t) ? +t : NaN; }, a = num('#zbA'), b = num('#zbB'), d = D0.value, c = N.h[d];
    if (!(a >= 0 && b >= 0 && a + b >= 1500 && a + b <= 4500)) return msg('Enter both NYSE counts. Together they are normally 2,500 to 2,900.');
    if (Math.abs(a / (a + b) - c[0] / (c[0] + c[1])) > 0.08) return msg(`That doesn't match ${dshort(d)}: our count is ${c[0].toLocaleString()} / ${c[1].toLocaleString()}. Check the date, and that it is the NYSE, not the Nasdaq.`);
    WS.nyse = (WS.nyse || []).filter(q => q.d !== d); WS.nyse.push({ id: 'nyse-' + d, d, a, b }); saveWS(); zbCard(el);
  };
  $('#zbX').onclick = () => { WS.nyse = (WS.nyse || []).filter(q => q.d !== D0.value); saveWS(); zbCard(el); };
}
