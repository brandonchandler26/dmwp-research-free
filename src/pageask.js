/* ===== "Ask about this page" =====
   A pill above the bottom bar on every page (except the ones that can hold personal data). It opens a sheet with a
   question box; the question goes to the same research agent as Ask Jeeves, with everything on screen preloaded:
   every visible table (p1…), every chart's series (read from the Chart objects, not the pixels), the model being viewed,
   and the page's visible text. The AI answers from that first and pulls more from FMP only when the screen isn't enough.
   Every question is kept on this device with its answer and data (PXH below), questions in a row form a conversation whose
   follow-ups carry the earlier answers and data, and the History tab searches, reopens, re-asks and exports them.
   Only on devices with an AI key; the work computer (AI off) never shows it. */

const PX = {
  // pages that never go to an AI: settings (keys, tokens), the date-of-death worksheet (names, estates), Jeeves (own box), free-edition setup, the More menu.
  // Any page can opt out with data-noai="page"; any section, column or cell with data-noai is left out of what's sent.
  BLOCK: ['settings', 'dod', 'jeeves', 'setup', 'more'],
  route: null, liveId: null, pending: null,
  view() { return (location.hash.replace(/^#\/?/, '').split('/')[0]) || 'markets'; },
  allowed() { const c = jvAiCfg(); return !c.off && jvAiOn().length > 0 && !PX.BLOCK.includes(PX.view()) && !document.querySelector('main [data-noai="page"]'); },

  /* ---------- what's on screen ---------- */
  visible(el) { if (!el || !el.isConnected || el.closest('[data-noai]')) return false; if (el.closest('details:not([open])') && !el.closest('summary')) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; },
  titleOf(el) {
    let n = el;
    for (let i = 0; i < 6 && n; i++) { n = n.parentElement; if (!n) break; const h = n.querySelector(':scope > h2, :scope > h3, :scope > .row h2, :scope > .row h3, :scope > b, :scope > summary'); if (h && h.textContent.trim()) return h.textContent.trim().replace(/\s+/g, ' ').slice(0, 80); }
    let p = el.previousElementSibling; for (let i = 0; i < 3 && p; i++, p = p.previousElementSibling) if (/^(H\d|B|P)$/.test(p.tagName) && p.textContent.trim()) return p.textContent.trim().replace(/\s+/g, ' ').slice(0, 80);
    return '';
  },
  table(tbl) {
    const rows = [...tbl.rows].filter(r => r.closest('table') === tbl && r.offsetParent !== null);
    const hr = rows.find(r => r.cells.length && [...r.cells].every(c => c.tagName === 'TH'));
    const txt = c => (c ? c.innerText : '').replace(/\s+/g, ' ').trim();
    let heads = hr ? [...hr.cells].map((c, i) => txt(c) || 'col' + (i + 1)) : null;
    const body = rows.filter(r => r !== hr && !(r.cells.length && [...r.cells].every(c => c.tagName === 'TH')));
    if (!heads) { const n = Math.max(0, ...body.map(r => r.cells.length)); heads = Array.from({ length: n }, (_, i) => 'col' + (i + 1)); }
    const seen = {}; heads = heads.map(h => { seen[h] = (seen[h] || 0) + 1; return seen[h] > 1 ? h + ' ' + seen[h] : h; });
    const skip = new Set(heads.map((h, i) => /^(my )?notes?$/i.test(h) ? i : -1).filter(i => i >= 0));   // your own free-text notes never go to an AI
    return body.map(r => { const o = {}; [...r.cells].forEach((c, i) => { if (skip.has(i) || c.closest('[data-noai]')) return; const v = txt(c); if (v !== '' && heads[i] != null) o[heads[i]] = v; }); return o; }).filter(o => Object.keys(o).length);
  },
  chart(box) {
    const ch = box.__chart, cfg = ch && ch.cfg; if (!cfg || !Array.isArray(cfg.x) || !cfg.x.length) return null;
    const series = [...(cfg.series || []), ...(cfg.overlays || [])].filter(s => s && (Array.isArray(s.y) || Array.isArray(s.c)));
    if (!series.length) return null;
    const n = cfg.x.length, keep = new Set();
    // thin long histories: ~240 evenly spaced points + the last 30 in full + each series' high and low
    const step = Math.max(1, Math.ceil(n / 240)); for (let i = 0; i < n; i += step) keep.add(i); for (let i = Math.max(0, n - 30); i < n; i++) keep.add(i); keep.add(0);
    series.forEach(s => { const y = s.y || s.c; let hi = -1, lo = -1; y.forEach((v, i) => { if (!isNum(v)) return; if (hi < 0 || v > y[hi]) hi = i; if (lo < 0 || v < y[lo]) lo = i; }); if (hi >= 0) keep.add(hi); if (lo >= 0) keep.add(lo); });
    const idx = [...keep].sort((a, b) => a - b);
    const names = series.map((s, j) => String(s.name || 'series ' + (j + 1)));
    const rows = idx.map(i => { const o = { x: cfg.x[i] }; series.forEach((s, j) => { const y = s.y || s.c; if (isNum(y[i])) o[names[j]] = +(+y[i]).toPrecision(8); if (s.o && isNum(s.o[i])) { o[names[j] + ' open'] = s.o[i]; o[names[j] + ' high'] = s.h[i]; o[names[j] + ' low'] = s.l[i]; } }); return o; });
    return { rows, note: `${n} points${idx.length < n ? `, thinned to ${idx.length} (even spacing + last 30 + highs/lows)` : ''}${cfg.log ? ', log scale' : ''}`, names };
  },
  collect() {
    const m = main(), ds = []; let k = 0;
    $$('[id^="px-p"]', m).forEach(e => e.removeAttribute('id'));
    const add = (label, rows, el, note) => { if (!rows || !rows.length) return; const id = 'p' + (++k); if (el) el.id = 'px-' + id; ds.push({ id, label: label || id, rows: rows.slice(0, 600), via: 'on screen' + (note ? ' · ' + note : ''), src: el ? 'px-' + id : null }); };
    // the thing being viewed, from app state (inputs aren't in the page text)
    const v = PX.view(), arg = decodeURIComponent(location.hash.replace(/^#\/?/, '').split('/').slice(1).join('/'));
    if (v === 'models' && !/^(compare|composite|test\/)/.test(arg)) {
      const mod = WS.models.find(x => x.id === (arg || LS.get('dmwp:lastM'))) || WS.models[0];
      if (mod) add(`Model being viewed: ${mod.name}`, (mod.holdings || (typeof compositeFlatten === 'function' && mod.comp ? compositeFlatten(mod.comp) : [])).map(h => ({ ticker: h.t, weightPct: h.w, name: nameOf(h.t) || '' })), null, `benchmark ${mod.benchmark || '—'}${mod.rebalance ? ', rebalance ' + mod.rebalance : ''}`);
    }
    for (const box of $$('.chartbox', m)) if (PX.visible(box)) { const c = PX.chart(box); if (c) add(`Chart: ${PX.titleOf(box) || c.names.join(' vs ')}`, c.rows, box, c.note); }
    for (const t of $$('table', m)) if (PX.visible(t) && !t.parentElement.closest('table')) add(`Table: ${PX.titleOf(t) || 'table'}`, PX.table(t), t);
    // bar lists (sector weights, rankings drawn as bars)
    for (const grp of $$('.bar-row', m).map(r => r.parentElement).filter((p, i, a) => a.indexOf(p) === i)) if (PX.visible(grp) && !grp.closest('table')) {
      const rows = $$(':scope > .bar-row', grp).map(r => { const sp = [...r.children].map(c => c.innerText.trim()).filter(Boolean); return { item: sp[0], value: sp[sp.length - 1] }; }).filter(r => r.item);
      if (rows.length > 1) add(`Bars: ${PX.titleOf(grp) || 'list'}`, rows, grp);
    }
    // key-value stat blocks
    const kvs = $$('.kv', m).filter(PX.visible).flatMap(b => [...b.children].map(d => { const val = d.querySelector('b'); return val ? { stat: d.innerText.replace(val.innerText, '').trim(), value: val.innerText.trim(), section: PX.titleOf(b) } : null; }).filter(Boolean));
    if (kvs.length) add('Key stats on screen', kvs, null);
    // visible text, without tables/charts (already above), inputs or the sheet itself
    const cl = m.cloneNode(true); cl.querySelectorAll('[data-noai], table, .chartbox, script, style, input, textarea, select, button, .tkbar, details:not([open]) > :not(summary)').forEach(n => n.remove());
    let text = cl.innerText.replace(/\n{3,}/g, '\n\n').replace(/[ \t]+/g, ' ').trim();
    if (text.length > 12000) text = text.slice(0, 12000) + ' …(page text cut)';
    const h1 = m.querySelector('h1'), name = (h1 ? h1.innerText.trim() : v) + (arg && !/^(compare|composite)$/.test(arg) ? ` — ${arg}` : '');
    const intro = `ON-SCREEN DATA — page "${name}" (${location.hash || '#/markets'}), captured ${new Date().toLocaleString()}.\nPreloaded datasets: ${ds.map(d => `[${d.id}] ${d.label} (${d.rows.length} rows${d.via !== 'on screen' ? '; ' + d.via.replace('on screen · ', '') : ''})`).join('; ') || 'none'}.\n${ds.map(d => jaObsData({ ...d, ep: 'on screen', p: {}, errs: [], each: null })).join('\n\n').slice(0, 60000)}\n\nVISIBLE PAGE TEXT:\n${text}`;
    return { name, route: location.hash, datasets: ds, intro };
  },

  /* ---------- UI ---------- */
  mount() {
    if ($('#pxPill')) return;
    document.body.insertAdjacentHTML('beforeend', `<div id="pxLayer" class="pxLayer"><button id="pxPill" class="pxPill" type="button" aria-label="Ask about this page" title="Ask about this page"><span aria-hidden="true">✦</span><em> Ask about this page</em></button>
      <div id="pxSheet" class="pxSheet" role="dialog" aria-label="Ask about this page" hidden>
        <div class="pxHead"><b style="white-space:nowrap">Ask about this page</b><span class="tiny muted" id="pxWhat" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"></span><button class="btn sm" id="pxMin" type="button" title="Shrink">▾</button><button class="btn sm" id="pxClose" type="button" title="Close">✕</button></div>
        <div class="pxBody">
          <div class="pxTabs"><button class="chip pxTab on" type="button" data-t="ask">Ask</button><button class="chip pxTab" type="button" data-t="hist">History <span class="tiny muted" id="pxHn"></span></button><span style="flex:1"></span><span class="tiny muted" id="pxThr"></span><button class="btn sm" id="pxRep" type="button" hidden title="Turn this conversation into a printable report (Save as PDF)">📄 Report</button><button class="btn sm" id="pxNew" type="button" hidden title="Start a new conversation on this page">＋ New</button></div>
          <div id="pxAskP">
            <div class="row" style="gap:8px;align-items:flex-start"><textarea class="in jaGrow" id="pxQ" rows="1" enterkeyhint="send" placeholder="What do you want to know about your data?" style="flex:1;font-size:16px"></textarea><button class="btn pri" id="pxGo" type="button">Ask</button></div>
            <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px" id="pxSug"></div>
            <div id="pxOut" style="margin-top:8px"><div id="pxPrev"></div><div id="pxCur" data-pxturn data-pxlive></div></div>
          </div>
          <div id="pxHistP" hidden>
            <div class="row" style="gap:6px;flex-wrap:wrap;align-items:center"><input class="in" id="pxHq" type="search" placeholder="Search questions, answers, tickers, datasets" style="flex:1;min-width:150px;font-size:16px">
              <span class="row" style="gap:4px"><button class="chip pxHf on" type="button" data-f="all">All pages</button><button class="chip pxHf" type="button" data-f="page">This page</button><button class="chip pxHf" type="button" data-f="pin">📌 Pinned</button></span></div>
            <div id="pxHlist" style="margin-top:8px"></div>
            <div id="pxHdet" hidden></div>
            <div class="row tiny muted" style="gap:10px;flex-wrap:wrap;margin-top:10px;border-top:1px solid var(--line);padding-top:8px" id="pxHfoot"><span id="pxHuse"></span><span style="flex:1"></span><a href="#" id="pxHexp">⤓ Export all</a><a href="#" id="pxHimp">⤒ Import</a><a href="#" id="pxHclr" class="down">Clear all</a><input type="file" id="pxHfile" accept=".json,application/json" hidden></div>
          </div>
        </div></div></div>`);
    PX.pinInit();
    const sheet = $('#pxSheet');
    $('#pxPill').onclick = () => PX.open();
    $('#pxClose').onclick = () => PX.close();
    $('#pxMin').onclick = () => { sheet.classList.toggle('min'); $('#pxMin').textContent = sheet.classList.contains('min') ? '▴' : '▾'; };
    $('.pxHead', sheet).addEventListener('click', e => { if (sheet.classList.contains('min') && !e.target.closest('button')) $('#pxMin').click(); });
    jaGrow($('#pxQ'), () => PX.ask());
    $('#pxGo').onclick = () => PX.ask();
    $('#pxNew').onclick = () => PX.newThread();
    $('#pxRep').onclick = () => { const th = PX.threadFor(location.hash); if (th) PX.reportMenu(th); };
    $$('.pxTab', sheet).forEach(b => b.onclick = () => PX.tab(b.dataset.t));
    $$('.pxHf', sheet).forEach(b => b.onclick = () => { $$('.pxHf', sheet).forEach(x => x.classList.toggle('on', x === b)); PXH.ui.f = b.dataset.f; PX.histList(); });
    $('#pxHq').addEventListener('input', debounce(() => PX.histList(), 200));
    $('#pxHexp').onclick = e => { e.preventDefault(); PX.exportAll(); };
    $('#pxHimp').onclick = e => { e.preventDefault(); $('#pxHfile').click(); };
    $('#pxHfile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) PX.importFile(f); };
    $('#pxHclr').onclick = async e => { e.preventDefault(); if (!(await sure('Delete every saved question, answer and dataset on this device? This can\'t be undone.'))) return; await PXH.clear(); PX.setThread(location.hash, null); PX.renderThread(null); PX.histList(); PX.histCount(); toast('History cleared'); };
    const follow = q => { PX.tab('ask'); $('#pxQ').value = q; jaGrow.fit($('#pxQ')); PX.ask(); };
    jaWire($('#pxOut'), follow);
    jaWire($('#pxHdet'), q => { const th = PXH.ui.th; if (th) PX.setThread(location.hash, th); follow(q); });
    $('#pxHlist').addEventListener('click', e => { const it = e.target.closest('[data-th]'); if (it) PX.histOpen(it.dataset.th); });
    $('#pxHdet').addEventListener('click', e => PX.histAct(e, true));
    $('#pxOut').addEventListener('click', e => PX.histAct(e, false));
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !sheet.hidden) PX.close(); });
    PX.histCount();
  },
  /* Keep the pill and sheet glued to what you can actually see. iOS pins position:fixed to the layout viewport, so when the
     page is pinch-zoomed (or zoomed to fit something wide) "fixed" things slide around as you scroll. The layer follows the
     visual viewport instead (and lifts above the keyboard). */
  pinInit() {
    const vv = window.visualViewport, layer = $('#pxLayer'); if (!vv || !layer) return;
    let raf = 0;
    const pin = () => { raf = 0; const s = vv.scale || 1;
      // offsets only count while zoomed or with the keyboard up; otherwise the frame can't move and iOS can report a wrong one
      const still = SCROLL.app && Math.abs(s - 1) <= 0.01 && vv.height > document.body.clientHeight - 120, ox = still ? 0 : vv.offsetLeft, oy = still ? 0 : vv.offsetTop;
      layer.style.width = (vv.width * s) + 'px'; layer.style.height = (vv.height * s) + 'px';
      layer.style.transform = `translate(${ox}px, ${oy}px) scale(${1 / s})`; };
    const req = () => { if (!raf) raf = requestAnimationFrame(pin); };
    vv.addEventListener('resize', req); vv.addEventListener('scroll', req); SCROLL.on(req); window.addEventListener('orientationchange', () => setTimeout(pin, 300));
    pin();
    // the pill shrinks to a small ✦ once you scroll, so it covers less of the page
    const mini = () => $('#pxPill') && $('#pxPill').classList.toggle('mini', SCROLL.y() > 120);
    SCROLL.on(mini); mini();
  },
  sync() {   // after every route
    PX.mount();
    const ok = PX.allowed(), sheet = $('#pxSheet');
    $('#pxPill').hidden = !ok || !sheet.hidden;
    if (!ok && !sheet.hidden) PX.close();
    if (!sheet.hidden && PX.route !== location.hash) { PX.route = location.hash; if (!JA.busy) PX.renderThread(PX.threadFor(location.hash)); PX.hint(); if (PXH.ui.f === 'page') PX.histList(); }
    if (PX.pending && ok) { const p = PX.pending; PX.pending = null; PX.runPending(p); }
  },
  hint() {
    const v = PX.view(), S = {
      markets: ['What stands out today?', 'Which sectors are leading and lagging, and why?'],
      chart: ['Summarize the trend and key levels', 'How does this compare with its sector this year?'],
      models: ['What drove this model\'s return?', 'Where is the risk concentrated?'],
      funds: ['What are the biggest bets vs. the benchmark?', 'Any recent changes worth noting?'],
      smart: ['Any clusters of insider buying?', 'Which names have both insiders and Congress buying?'],
      watch: ['Which names look stretched?', 'Rank these by momentum and valuation'],
      mechanics: ['What does positioning say about the next few weeks?'],
      economy: ['What is the macro picture saying?'],
    }[v] || ['Summarize what I\'m looking at', 'What stands out here?'];
    const th = PX.threadFor(location.hash);
    $('#pxSug').innerHTML = th ? '' : S.map(x => `<button class="chip pxS" type="button">${esc(x)}</button>`).join('');
    $$('.pxS').forEach(b => b.onclick = () => { $('#pxQ').value = b.textContent; jaGrow.fit($('#pxQ')); PX.ask(); });
    $('#pxQ').placeholder = th ? 'Ask a follow-up (earlier answers and their data come along)' : 'What do you want to know about your data?';
    const ais = jvAiOn(); $('#pxWhat').textContent = ais.length ? ' · ' + ais.map(jaName).join(', ') : '';
  },
  open() {
    if (!PX.allowed()) return;
    const sheet = $('#pxSheet'); sheet.hidden = false; sheet.classList.remove('min'); $('#pxMin').textContent = '▾';
    $('#pxPill').hidden = true; document.body.classList.add('px-on');
    if (PX.route !== location.hash && !JA.busy) { PX.route = location.hash; PX.renderThread(PX.threadFor(location.hash)); }
    PX.hint(); PX.histCount(); if (PXH.ui.tab === 'hist') PX.histList(); else setTimeout(() => $('#pxQ').focus(), 50);
  },
  close() { const sheet = $('#pxSheet'); if (!sheet) return; sheet.hidden = true; document.body.classList.remove('px-on'); $('#pxPill').hidden = !PX.allowed(); },
  show(el) { const sheet = $('#pxSheet'); sheet.classList.add('min'); $('#pxMin').textContent = '▴'; const d = el.closest('details'); if (d) d.open = true; el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.style.outline = '2px solid var(--accent)'; el.style.outlineOffset = '2px'; setTimeout(() => { el.style.outline = ''; }, 2200); },
  tab(t) {
    PXH.ui.tab = t; $$('.pxTab').forEach(b => b.classList.toggle('on', b.dataset.t === t));
    $('#pxAskP').hidden = t !== 'ask'; $('#pxHistP').hidden = t !== 'hist';
    if (t === 'hist') { $('#pxHdet').hidden = true; $('#pxHlist').hidden = false; PX.histList(); } else setTimeout(() => $('#pxQ').focus(), 50);
  },

  /* ---------- conversations: each page keeps its current thread; follow-ups carry the earlier answers + data ---------- */
  threadFor(route) { const m = LS.get('dmwp:pxthr', {}), x = m[route]; return x && Date.now() - x.at < 12 * 3600e3 ? x.id : null; },
  setThread(route, id) { const m = LS.get('dmwp:pxthr', {}); if (id) m[route] = { id, at: Date.now() }; else delete m[route]; for (const k of Object.keys(m)) if (Date.now() - m[k].at > 12 * 3600e3) delete m[k]; LS.set('dmwp:pxthr', m); },
  newThread() { PX.setThread(location.hash, null); PX.renderThread(null); PX.hint(); $('#pxQ').value = ''; jaGrow.fit($('#pxQ')); setTimeout(() => $('#pxQ').focus(), 50); },
  async renderThread(th) {
    const prev = $('#pxPrev'), cur = $('#pxCur'); if (!prev) return;
    cur.innerHTML = '';
    const turns = th ? await PXH.thread(th).catch(() => []) : [];
    prev.innerHTML = await PX.turnsHTML(turns, { live: true });
    $('#pxThr').textContent = turns.length ? `Conversation · ${turns.length} question${turns.length === 1 ? '' : 's'}` : '';
    $('#pxNew').hidden = !turns.length; $('#pxRep').hidden = !turns.length;
  },
  async turnsHTML(turns, o = {}) {
    if (!turns.length) return '';
    const bodies = await Promise.all(turns.map(m => PXH.body(m.id).catch(() => null)));
    return turns.map((m, i) => {
      const last = i === turns.length - 1, b = bodies[i], live = o.live && last && m.id === PX.liveId && m.route === location.hash;
      return `<details class="pxTurn" data-pxturn data-pxhist ${live ? 'data-pxlive' : ''} data-id="${esc(m.id)}" ${last ? 'open' : ''}><summary><span class="pxQn">Q${m.turn}</span> <b>${esc(m.q)}</b> <span class="tiny muted">· ${esc(PXH.when(m.at))}${m.route !== location.hash || o.hist ? ` · ${esc(m.page)}` : ''}</span></summary>
        ${b && b.html ? b.html : `<p class="small muted">${esc(b ? 'No saved answer.' : 'Answer not found on this device.')}</p>`}
        ${PX.cacheHTML(m)}</details>`;
    }).join('');
  },
  cacheHTML(m) {
    const L = m.dsl || [], rows = L.reduce((a, d) => a + (d.kept || 0), 0);
    const src = { screen: 'On screen', fmp: 'FMP', calc: 'Calculation' };
    return `<details class="pxCache"><summary class="tiny muted">Cached data for this question · ${L.length} dataset${L.length === 1 ? '' : 's'}, ${rows.toLocaleString()} rows saved on this device</summary>
      ${L.length ? `<div class="tbl-wrap"><table class="t"><tr><th class="l">Id</th><th class="l">Dataset</th><th class="l">Source</th><th>Rows</th><th></th></tr>${L.map(d => `<tr><td class="l"><code>${esc(d.id)}</code></td><td class="l">${esc(d.label)}${d.ai ? ` <span class="tiny muted">· ${esc(d.ai)}</span>` : ''}</td><td class="l">${esc(src[d.src] || d.src)}</td><td>${(d.kept || 0).toLocaleString()}${d.n > d.kept ? `<span class="tiny muted"> of ${d.n.toLocaleString()}</span>` : ''}</td><td>${d.kept ? `<button class="btn sm" type="button" data-pxcsv="${esc(m.id)}" data-ds="${esc(d.key || d.id)}">CSV</button>` : ''}</td></tr>`).join('')}</table></div>` : ''}
      <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:6px">${m.kind === 'report' ? `<a class="btn sm pri" href="#/report/ask/${esc(m.thread)}/${esc(m.id)}">📄 Open report</a>` : ''}<button class="btn sm" type="button" data-pxjson="${esc(m.id)}">⤓ This question as JSON</button><button class="btn sm" type="button" data-pxdel="${esc(m.id)}">Delete this question</button></div></details>`;
  },

  /* ---------- asking ---------- */
  async ask(qIn, o = {}) {
    const q = String(qIn != null ? qIn : $('#pxQ').value).trim(); if (!q || JA.busy) return;
    if (!PX.allowed()) { toast('Not available on this page'); return; }
    if (PXH.ui.tab !== 'ask') PX.tab('ask');
    const ais = jvAiOn(), route = location.hash, cur = $('#pxCur');
    JA.busy = true; $('#pxGo').disabled = true;
    try {
      let th = o.fresh ? null : (o.thread || PX.threadFor(route));
      const before = th ? await PXH.thread(th).catch(() => []) : [];
      if (th && !before.length) th = null;
      th = th || uid() + uid();
      // a report works from the conversation's saved data, not from whatever page you happen to be on
      const page = o.report ? { name: before.length ? before[before.length - 1].page : 'report', route, datasets: [], intro: 'REPORT REQUEST — no new screen capture; everything to report on is in the earlier questions below.', sys: JA_REPORT_SYS } : PX.collect();
      if (before.length) { const pr = await PXH.prior(before, o.report ? 8 : 4).catch(e => { console.error(e); return null; }); if (pr && pr.datasets.length + pr.n) { page.datasets.push(...pr.datasets); page.intro += '\n\n' + pr.text; } }
      PX.setThread(route, th);
      if (PX.route !== route || !$('#pxPrev').children.length && before.length) { PX.route = route; await PX.renderThread(th); }
      $$('#pxPrev > details.pxTurn').forEach(d => { d.open = false; d.removeAttribute('data-pxlive'); });
      $('#pxThr').textContent = `Conversation · ${before.length + 1} question${before.length ? 's' : ''}`; $('#pxNew').hidden = false; $('#pxRep').hidden = false;
      $('#pxSug').innerHTML = ''; $('#pxQ').value = ''; jaGrow.fit($('#pxQ'));
      const res = await jaAsk(q, ais, { out: cur, page });
      if (res) {
        const id = await PXH.save(res, { thread: th, turn: before.length + 1, route, page, kind: o.report ? 'report' : '' }).catch(e => { console.error(e); toast('Answer shown, but it could not be saved to history: ' + e.message, 4000); return null; });
        if (id) { PX.liveId = id; if (location.hash === route) await PX.renderThread(th); PX.histCount(); }
        if (id && o.report && res.agents.some(A => A.final)) { PX.close(); location.hash = `#/report/ask/${th}/${id}`; }
      }
      PX.hint();
    } catch (e) { console.error(e); cur.innerHTML = `<div class="notice warn">Something went wrong: ${esc(e.message)}</div>`; }
    finally { JA.busy = false; $('#pxGo').disabled = false; }
  },
  // "Ask again on today's screen": go to the page, wait for it to settle, then ask
  async runPending(p) {
    let last = -1, same = 0;
    for (let i = 0; i < 24 && same < 2; i++) { await new Promise(r => setTimeout(r, 500)); const n = main().innerHTML.length; same = n === last ? same + 1 : 0; last = n; }
    if (!PX.allowed()) { toast('AI isn\'t available on that page'); return; }
    PX.open(); PX.tab('ask');
    if (p.thread) PX.setThread(location.hash, p.thread); else PX.setThread(location.hash, null);
    await PX.renderThread(p.thread || null);
    PX.ask(p.q, { thread: p.thread, fresh: !p.thread });
  },

  /* ---------- history tab ---------- */
  async histCount() { const el = $('#pxHn'); if (!el) return; const M = await PXH.metas().catch(() => []); const n = new Set(M.map(m => m.thread)).size; el.textContent = n ? `(${n})` : ''; },
  async histList() {
    const box = $('#pxHlist'); if (!box) return;
    $('#pxHdet').hidden = true; box.hidden = false;
    const M = await PXH.metas().catch(e => { box.innerHTML = `<p class="small down">History unavailable: ${esc(e.message)}</p>`; return null; }); if (!M) return;
    const words = $('#pxHq').value.toLowerCase().split(/\s+/).filter(Boolean), f = PXH.ui.f || 'all';
    const T = PXH.threads(M).filter(t => (f !== 'page' || t.turns.some(m => m.route === location.hash)) && (f !== 'pin' || t.pin) && (!words.length || words.every(w => t.turns.some(m => m.search.includes(w)))));
    box.innerHTML = T.length ? T.slice(0, 300).map(t => { const a = t.turns[0], z = t.turns[t.turns.length - 1], nd = t.turns.reduce((s, m) => s + (m.dsl || []).length, 0);
      return `<div class="pxHi" data-th="${esc(t.id)}" role="button" tabindex="0"><div class="row between" style="gap:8px;align-items:flex-start"><b class="small">${t.pin ? '📌 ' : ''}${t.turns.some(m => m.kind === 'report') ? '📄 ' : ''}${esc(a.q)}</b><span class="tiny muted" style="white-space:nowrap">${esc(PXH.when(z.at))}</span></div>
        <div class="tiny muted">${t.turns.length > 1 ? `${t.turns.length} questions · ` : ''}${esc([...new Set(t.turns.map(m => m.page))].join(', '))} · ${esc([...new Set(t.turns.flatMap(m => m.ais || []))].join(', '))} · ${nd} dataset${nd === 1 ? '' : 's'}</div>
        ${z.snip ? `<div class="tiny pxSnip">${esc(z.snip)}</div>` : ''}</div>`; }).join('')
      : `<p class="small muted">${M.length ? 'Nothing matches.' : 'No questions yet. Every question you ask here is saved on this device with its answer and the data behind it (what was on screen, what the AI pulled from FMP, and its calculations), so you can reopen it, download the data, or pick the conversation back up.'}</p>`;
    PXH.usage().then(u => { const el = $('#pxHuse'); if (el) el.textContent = `${new Set(M.map(m => m.thread)).size} conversations · ${M.length} questions · ${u}${PXH.backend === 'mem' ? ' · this browser blocks storage: history lasts until you close the tab' : ''}`; });
  },
  async histOpen(th) {
    PXH.ui.th = th;
    const turns = await PXH.thread(th), det = $('#pxHdet'); if (!turns.length) { PX.histList(); return; }
    const a = turns[0], z = turns[turns.length - 1], pin = turns.some(m => m.pin), onIt = z.route === location.hash;
    $('#pxHlist').hidden = true; det.hidden = false;
    det.innerHTML = `<div class="row" style="gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:8px"><button class="btn sm" type="button" data-pxback>‹ History</button><span class="tiny muted" style="flex:1">${turns.length} question${turns.length === 1 ? '' : 's'} · started ${esc(PXH.when(a.at))} on ${esc(a.page)}</span></div>
      <div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:10px">
        <button class="btn sm pri" type="button" data-pxcont="${esc(th)}" title="Ask a follow-up; the earlier answers and their data come along">Continue conversation</button>
        <button class="btn sm" type="button" data-pxagain="${esc(th)}" title="${onIt ? '' : 'Opens ' + esc(z.page) + ', then '}asks the last question again on today's screen and compares with the earlier answer">Ask again &amp; compare</button>
        <button class="btn sm" type="button" data-pxfresh="${esc(th)}" title="Same question, today's screen, no earlier context">Ask again fresh</button>
        ${onIt ? '' : `<button class="btn sm" type="button" data-pxgo="${esc(z.route)}">Go to ${esc(z.page)}</button>`}
        <button class="btn sm" type="button" data-pxrep="${esc(th)}" title="Turn this conversation into a printable report (Save as PDF)">📄 Create report &amp; export</button>
        <button class="btn sm" type="button" data-pxtjson="${esc(th)}">⤓ JSON</button>
        <button class="btn sm" type="button" data-pxpin="${esc(th)}">${pin ? 'Unpin' : '📌 Pin'}</button>
        <button class="btn sm" type="button" data-pxtdel="${esc(th)}">Delete</button></div>
      ${await PX.turnsHTML(turns, { hist: true })}`;
    $('#pxHdet').scrollIntoView({ block: 'nearest' });
  },
  async histAct(e, inHist) {
    const t = e.target.closest('button,[data-pxback]'); if (!t) return;
    const d = t.dataset;
    if ('pxback' in d) { PX.histList(); return; }
    if (d.pxcsv) { const ds = (await PXH.data(d.pxcsv)) || []; const x = ds.find(z => (z.key || z.id) === d.ds); if (!x) { toast('Data not found'); return; } const cols = [...new Set(x.rows.slice(0, 500).flatMap(r => Object.keys(r)))]; dlCsv(`ask-${(x.label || x.id).replace(/[^\w]+/g, '-').slice(0, 40)}-${x.id}.csv`, [cols, ...x.rows.map(r => cols.map(c => { const v = r[c]; return v != null && typeof v === 'object' ? JSON.stringify(v) : v; }))]); return; }
    if (d.pxjson) { const m = (await PXH.metas()).find(z => z.id === d.pxjson); if (m) PX.dlJSON(`ask-${PXH.slug(m.q)}.json`, await PXH.exportRuns([m])); return; }
    if (d.pxtjson) { const T = await PXH.thread(d.pxtjson); PX.dlJSON(`ask-${PXH.slug(T[0].q)}.json`, await PXH.exportRuns(T)); return; }
    if (d.pxdel) { if (!(await sure('Delete this question, its answer and its cached data?'))) return; const m = (await PXH.metas()).find(z => z.id === d.pxdel); await PXH.del([d.pxdel]); PX.histCount(); if (inHist && m) PX.histOpen(m.thread); else PX.renderThread(PX.threadFor(location.hash)); return; }
    if (d.pxtdel) { if (!(await sure('Delete this whole conversation and its cached data?'))) return; const T = await PXH.thread(d.pxtdel); await PXH.del(T.map(m => m.id)); if (PX.threadFor(location.hash) === d.pxtdel) { PX.setThread(location.hash, null); PX.renderThread(null); } PX.histCount(); PX.histList(); return; }
    if (d.pxpin) { const T = await PXH.thread(d.pxpin), v = !T.some(m => m.pin); for (const m of T) { m.pin = v; await PXH.putMeta(m); } PX.histOpen(d.pxpin); return; }
    if (d.pxgo) { location.hash = d.pxgo; return; }
    if (d.pxcont) { const T = await PXH.thread(d.pxcont); PX.setThread(location.hash, d.pxcont); PX.liveId = null; PX.route = location.hash; PX.tab('ask'); await PX.renderThread(d.pxcont); PX.hint(); if (T.length && T[T.length - 1].route !== location.hash) toast(`Continuing here; the earlier data from ${T[T.length - 1].page} comes along`, 3500); return; }
    if (d.pxrep) { PX.reportMenu(d.pxrep); return; }
    if (d.pxagain || d.pxfresh) {
      const th = d.pxagain || d.pxfresh, T = await PXH.thread(th), z = T[T.length - 1];
      const q = d.pxagain ? `${z.q.replace(/\n\n\(Again on today's screen[\s\S]*$/, '')}\n\n(Again on today's screen — compare with the answer from ${PXH.when(z.at)}: what changed and why?)` : z.q;
      const p = { q, thread: d.pxagain ? th : null };
      if (z.route === location.hash) { PX.tab('ask'); PX.setThread(location.hash, p.thread); await PX.renderThread(p.thread); PX.ask(q, { thread: p.thread, fresh: !p.thread }); }
      else { PX.pending = p; location.hash = z.route; }
    }
  },
  dlJSON(name, obj) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(obj)], { type: 'application/json' })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); },
  async exportAll() { const M = await PXH.metas(); if (!M.length) { toast('Nothing to export yet'); return; } PX.dlJSON(`ask-history-${new Date().toISOString().slice(0, 10)}.json`, await PXH.exportRuns(M)); },
  async importFile(f) {
    try { const j = JSON.parse(await f.text()); const n = await PXH.importRuns(j); toast(`Imported ${n} question${n === 1 ? '' : 's'}`); PX.histList(); PX.histCount(); }
    catch (e) { toast('Not an Ask-about-this-page history file: ' + e.message, 4000); }
  },
};

/* ===== Ask-about-this-page history (PXH) =====
   Every page question is saved ON THIS DEVICE ONLY (IndexedDB, never synced: the repo is public) with:
   - the question, page, time, models, and the rendered answer (tables, charts, citations, "Data & calculations"),
   - every dataset behind it: what was on screen (p#), what each AI pulled from FMP (d#), and each calculation (c#) with its code,
     up to 5,000 rows each (fewer only if one answer's data passes ~12 MB; the cached-data list says so).
   Questions asked one after another on a page form a conversation: a follow-up gets the earlier questions, answers and
   their data preloaded (ids h1_d3 = question 1's d3), so the AI can build on or compare with what it found before.
   Three stores keep the list fast: meta (small rows for the list/search), body (answer html), data (datasets). */
const PXH = {
  ui: { tab: 'ask', f: 'all', th: null },
  MAX_RUNS: 500, MAX_BYTES: 400e6, ROWS: 5000, ENTRY_BYTES: 12e6,
  backend: null, dbp: null, mem: { meta: new Map(), body: new Map(), data: new Map() },
  open() {
    if (PXH.dbp) return PXH.dbp;
    PXH.dbp = new Promise(res => {
      const fail = () => { PXH.backend = 'mem'; res(null); };
      try {
        if (!window.indexedDB) return fail();
        const r = indexedDB.open(LSK('dmwp:pxhist'), 1);
        r.onupgradeneeded = () => { const db = r.result; const m = db.createObjectStore('meta', { keyPath: 'id' }); m.createIndex('thread', 'thread'); db.createObjectStore('body', { keyPath: 'id' }); db.createObjectStore('data', { keyPath: 'id' }); };
        r.onsuccess = () => { PXH.backend = 'idb'; res(r.result); try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) { } };
        r.onerror = fail; r.onblocked = fail;
      } catch (e) { fail(); }
    });
    return PXH.dbp;
  },
  _metas: null,
  async metas() {
    if (PXH._metas) return PXH._metas;
    const db = await PXH.open();
    PXH._metas = db ? await new Promise((res, rej) => { const r = db.transaction('meta', 'readonly').objectStore('meta').getAll(); r.onsuccess = () => res(r.result || []); r.onerror = () => rej(r.error); }) : [...PXH.mem.meta.values()];
    PXH._metas.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return PXH._metas;
  },
  async put(store, v) { const db = await PXH.open(); if (!db) { PXH.mem[store].set(v.id, v); return; } await new Promise((res, rej) => { const t = db.transaction(store, 'readwrite'); t.objectStore(store).put(v); t.oncomplete = res; t.onerror = t.onabort = () => rej(t.error || new Error('storage error')); }); },
  async putMeta(m) { await PXH.put('meta', m); PXH._metas = null; },
  async body(id) { const db = await PXH.open(); if (!db) return PXH.mem.body.get(id) || null; return new Promise((res, rej) => { const r = db.transaction('body', 'readonly').objectStore('body').get(id); r.onsuccess = () => res(r.result || null); r.onerror = () => rej(r.error); }); },
  async data(id) { const db = await PXH.open(); if (!db) { const x = PXH.mem.data.get(id); return x ? x.ds : null; } return new Promise((res, rej) => { const r = db.transaction('data', 'readonly').objectStore('data').get(id); r.onsuccess = () => res(r.result ? r.result.ds : null); r.onerror = () => rej(r.error); }); },
  async del(ids) {
    const db = await PXH.open(); PXH._metas = null;
    if (!db) { ids.forEach(id => ['meta', 'body', 'data'].forEach(s => PXH.mem[s].delete(id))); return; }
    await new Promise((res, rej) => { const t = db.transaction(['meta', 'body', 'data'], 'readwrite'); ids.forEach(id => ['meta', 'body', 'data'].forEach(s => t.objectStore(s).delete(id))); t.oncomplete = res; t.onerror = t.onabort = () => rej(t.error); });
  },
  async clear() { const M = await PXH.metas(); await PXH.del(M.map(m => m.id)); },
  async thread(th) { return (await PXH.metas()).filter(m => m.thread === th).sort((a, b) => a.turn - b.turn || String(a.at).localeCompare(String(b.at))); },
  threads(M) {
    const g = new Map(); for (const m of M) { if (!g.has(m.thread)) g.set(m.thread, []); g.get(m.thread).push(m); }
    return [...g.entries()].map(([id, T]) => { T.sort((a, b) => a.turn - b.turn); return { id, turns: T, pin: T.some(m => m.pin), at: T[T.length - 1].at }; }).sort((a, b) => (b.pin - a.pin) || String(b.at).localeCompare(String(a.at)));
  },
  when(at) { try { return new Date(at).toLocaleString('en-US', { timeZone: TZ(), month: 'short', day: 'numeric', year: new Date(at).getFullYear() === new Date().getFullYear() ? undefined : 'numeric', hour: 'numeric', minute: '2-digit' }); } catch (e) { return String(at).slice(0, 16); } },
  slug: q => String(q || 'question').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'question',
  async usage() {
    const M = await PXH.metas(), b = M.reduce((s, m) => s + (m.bytes || 0), 0), mb = x => x >= 1e6 ? (x / 1e6).toFixed(x >= 1e8 ? 0 : 1) + ' MB' : Math.max(1, Math.round(x / 1e3)) + ' KB';
    return M.length ? `about ${mb(b)} on this device` : '';
  },
  // rows from a calculation result (array of rows, an object of rows, or one value)
  calcRows(v) { const R = jaRows(v); return R.length ? R : v == null ? [] : [{ value: v }]; },
  /* save one answered question: rendered answer + every dataset behind it */
  async save(res, ctx) {
    const { S, agents, notes } = res, page = ctx.page, multi = agents.length > 1;
    const pageIds = new Set(page.datasets.map(d => d.id));
    const ds = page.datasets.filter(d => !d.prior).map(d => ({ id: d.id, src: 'screen', label: d.label, via: d.via, rows: d.rows }));
    agents.forEach(A => {
      const ai = multi ? jaName(A.k) : '';
      Object.values(A.data || {}).filter(d => !pageIds.has(d.id)).forEach(d => ds.push({ id: d.id, ai, src: 'fmp', label: d.label, ep: d.ep, p: d.p, each: d.each ? d.each.length : 0, via: d.via || '', errs: (d.errs || []).slice(0, 6), rows: d.rows || [] }));
      Object.values(A.comp || {}).forEach(c => ds.push({ id: c.id, ai, src: 'calc', label: 'Calculation', code: c.code, ok: c.ok, err: c.err || '', rows: c.ok ? PXH.calcRows(c.v) : [] }));
    });
    ds.forEach((d, i) => { d.key = (d.ai ? d.ai + ':' : '') + d.id + (ds.findIndex(x => (x.ai ? x.ai + ':' : '') + x.id === (d.ai ? d.ai + ':' : '') + d.id) < i ? ':' + i : ''); d.n = d.rows.length; });
    // keep size sane: 5,000 rows a dataset; if this one answer still passes ~12 MB, cut to 1,000, then 200
    let cap = PXH.ROWS, size;
    for (const c of [PXH.ROWS, 1000, 200]) { cap = c; size = ds.reduce((s, d) => s + JSON.stringify(d.rows.slice(0, c)).length, 0); if (size <= PXH.ENTRY_BYTES) break; }
    ds.forEach(d => { d.rows = d.rows.slice(0, cap); d.kept = d.rows.length; });
    const html = res.html.length > 3e6 ? res.html.replace(/<details class="jaData"[\s\S]*?<\/details>/g, '<p class="tiny muted">(Data section left out of the saved copy for size; the cached data below has the datasets.)</p>') : res.html;
    const answers = agents.map(A => ({ ai: jaName(A.k), model: jaModel(A.k), title: A.final ? A.final.title || '' : '', text: A.final ? String(A.final.answer || '') : '', err: A.final ? '' : A.err || 'No answer', rounds: A.rounds || 0, followups: A.final && Array.isArray(A.final.followups) ? A.final.followups.slice(0, 4) : [], tables: A.final && Array.isArray(A.final.tables) ? A.final.tables.slice(0, 8) : [], charts: A.final && Array.isArray(A.final.charts) ? A.final.charts.slice(0, 6) : [] }));
    const syms = new Set(); ds.forEach(d => d.rows.slice(0, 600).forEach(r => ['symbol', '_sym', 'ticker', 'Ticker', 'Symbol', 'item'].forEach(k => { if (typeof r[k] === 'string' && r[k].length <= 12) syms.add(r[k]); })));
    const id = uid() + uid(), at = new Date().toISOString(), lead = answers.find(a => a.text) || answers[0] || {};
    const meta = { id, kind: ctx.kind || '', thread: ctx.thread, turn: ctx.turn, q: S.q, at, route: ctx.route, view: (ctx.route.replace(/^#\/?/, '').split('/')[0]) || 'markets', page: page.name, ais: answers.map(a => a.ai),
      titles: answers.map(a => a.title).filter(Boolean), snip: (lead.title ? lead.title + ' — ' : '') + String(lead.text || lead.err || '').replace(/\[[\w:]+\]|[#*]/g, '').replace(/\s+/g, ' ').slice(0, 240),
      search: [S.q, page.name, ...answers.map(a => a.title + ' ' + a.text), notes || '', ...ds.map(d => d.label + ' ' + (d.ep || '')), ...syms].join(' ').toLowerCase().slice(0, 60000),
      dsl: ds.map(d => ({ id: d.id, key: d.key, label: d.label, src: d.src, ai: d.ai, n: d.n, kept: d.kept })), bytes: size + html.length, pin: false };
    const body = { id, html, answers, notes: notes || '', intro: page.intro.slice(0, 200000), mem: (S.mem || []).map(m => m.id), memNew: S.memNew || [] };
    const write = async () => { await PXH.put('data', { id, ds }); await PXH.put('body', body); await PXH.putMeta(meta); };
    try { await write(); }
    catch (e) { if (!/quota/i.test(String(e && (e.name + e.message)))) throw e; await PXH.prune(meta.bytes * 2); await write(); }
    PXH.prune(0).catch(() => { });
    return id;
  },
  // forget the oldest unpinned questions past 500 questions / ~400 MB (or to free `need` bytes)
  async prune(need) {
    const M = [...await PXH.metas()].sort((a, b) => String(a.at).localeCompare(String(b.at)));
    let bytes = M.reduce((s, m) => s + (m.bytes || 0), 0), n = M.length; const kill = [];
    for (const m of M) { if (n <= PXH.MAX_RUNS && bytes + need <= PXH.MAX_BYTES) break; if (m.pin) continue; kill.push(m.id); n--; bytes -= m.bytes || 0; if (need) need = Math.max(0, need - (m.bytes || 0)); }
    if (kill.length) await PXH.del(kill);
    return kill.length;
  },
  /* the context a follow-up carries: earlier questions + answers, and their datasets preloaded as h<turn>_<id> */
  async prior(turns, max = 4) {
    const T = turns.slice(-max), out = [], seen = new Set(); let text = '', budget = 45000;
    const head = `EARLIER IN THIS CONVERSATION — this is a follow-up. The advisor's earlier questions, the answers given and the data behind them are below (oldest first). That data is preloaded in DATA for compute with ids like h1_d3 (= question 1's d3); cite it the same way, e.g. [h1_c2]. It is as of when each question was asked; the screen above was captured just now, so prefer it for anything current and say so when numbers changed.${turns.length > T.length ? ` (${turns.length - T.length} older question${turns.length - T.length === 1 ? '' : 's'} not shown.)` : ''}`;
    for (const m of T) {
      const [b, ds] = await Promise.all([PXH.body(m.id), PXH.data(m.id)]);
      let s = `\n\nQ${m.turn} (${PXH.when(m.at)}, page "${m.page}"): ${m.q}`;
      for (const a of (b && b.answers) || []) s += `\nANSWER${b.answers.length > 1 ? ' from ' + a.ai : ''}: ${(a.text || a.err || '').slice(0, 3500)}`;
      if (b && b.notes) s += `\nCOMMITTEE NOTES: ${b.notes.slice(0, 1200)}`;
      const lines = [];
      for (const d of (ds || []).filter(x => x.rows && x.rows.length).slice(0, 25)) {
        let id = `h${m.turn}_${d.id}`; if (d.ai) id += '_' + d.ai.replace(/[^\w]/g, '').slice(0, 6); while (seen.has(id)) id += 'x'; seen.add(id);
        const label = `${d.label}${d.src === 'calc' ? ' ' + d.id : ''} (from Q${m.turn}${d.ai ? ', ' + d.ai : ''})`;
        out.push({ id, label, rows: d.rows.slice(), via: `earlier question Q${m.turn} · ${PXH.when(m.at)}`, src: null, prior: true });
        const fields = [...new Set(d.rows.slice(0, 30).flatMap(r => Object.keys(r)))].slice(0, 24);
        lines.push(`[${id}] ${label} → ${d.rows.length} rows${d.ep && d.src === 'fmp' ? ` (FMP ${d.ep} ${JSON.stringify(d.p || {})})` : ''}; fields: ${fields.join(', ')}${budget > 8000 ? '\n' + jaPreview(d.rows, 1200) : ''}`);
      }
      if (lines.length) s += `\nDATA FROM Q${m.turn}:\n` + lines.join('\n');
      if (s.length > budget) s = s.slice(0, Math.max(800, budget)) + ' …(trimmed)';
      text += s; budget -= s.length;
    }
    return { text: head + text, datasets: out, n: T.length };
  },
  async exportRuns(M) {
    const runs = [];
    for (const m of M) runs.push({ meta: m, body: await PXH.body(m.id), data: await PXH.data(m.id) });
    return { kind: 'research-terminal-ask-history', v: 1, exported: new Date().toISOString(), runs };
  },
  async importRuns(j) {
    if (!j || j.kind !== 'research-terminal-ask-history' || !Array.isArray(j.runs)) throw new Error('unrecognized file');
    const have = new Set((await PXH.metas()).map(m => m.id)); let n = 0;
    for (const r of j.runs) {
      const m = r && r.meta; if (!m || !m.id || !m.thread || have.has(m.id)) continue;
      await PXH.put('data', { id: m.id, ds: Array.isArray(r.data) ? r.data : [] });
      await PXH.put('body', Object.assign({ html: '' }, r.body || {}, { id: m.id }));
      await PXH.putMeta(m); n++;
    }
    return n;
  },
};

/* ===== Reports from a conversation ("📄 Report" / "Create report & export") =====
   Two ways, both open #/report/ask/<thread>/<run|all>, laid out like the model reports and printed through the same
   paginator (Print → Save as PDF):
   - AI report: one more AI run in the conversation, told to write a full report from every earlier question's cached data
     (up to 8 questions; it may fetch/compute more). Saved like any question (kind 'report'), so it can be reopened later.
   - As written: no AI call; each question and its answer, tables and charts, rebuilt from the cache.
   Every figure keeps its source id; the Sources appendix lists what each id is (FMP endpoint + params, on-screen table,
   calculation) and when it was captured. */
const JA_REPORT_SYS = `

THE ADVISOR WANTS A WRITTEN REPORT OF THIS CONVERSATION, to print as a PDF for internal research use. Everything to report on is in the earlier questions below; their data is preloaded in DATA (ids like h1_d3, h2_c1). Fetch or compute more only where it makes the report complete or corrects something; say when you do. Then reply with final only:
- "title": a specific report title (not "Report").
- "answer": the report body in this order: "## Executive summary" (3-6 bullets with the key figures), then "## " sections in a logical order (by theme, not necessarily by question), each explaining what the data shows with figures and their source ids after every figure, then "## Method and data" (which data, as-of dates, how figures were calculated, which methods are approximate or hypothetical), then "## Limitations". Roughly 600-1,500 words. Plain, professional English for an internal reader. No investment advice or recommendations, no filler, no mention of "the conversation" or "the AI".
- "tables": up to 6 of the most useful tables (limit 25 rows each, clear column labels and fmt). "charts": up to 4. Cite each table/chart's id in the section it belongs to so it is placed there.
- "followups": []. "memory": only lessons that are genuinely new.`;

PX.reportMenu = async th => {
  const T = await PXH.thread(th); if (!T.length) return;
  const qs = T.filter(m => m.kind !== 'report'), last = [...T].reverse().find(m => m.kind === 'report');
  const ai = jvAiOn().length && PX.allowed();
  const v = await dlg(`<h3 style="margin-top:0">📄 Report from this conversation</h3>
    <p class="small" style="margin:6px 0">${qs.length} question${qs.length === 1 ? '' : 's'} · started ${esc(PXH.when(T[0].at))} on ${esc(T[0].page)}</p>
    <p class="small" style="margin:6px 0"><b>AI report</b>: ${esc(ai ? jvAiOn().map(jaName).join(', ') : 'AI')} writes a full report (summary, sections, tables, charts, method, limitations) from all the data saved with these questions. Takes about as long as a question.${ai ? '' : ' <span class="down">Not available here (no AI on this device or page).</span>'}</p>
    <p class="small" style="margin:6px 0"><b>As written</b>: each question with its answer, tables and charts, instantly, no AI.</p>
    <p class="tiny muted" style="margin:6px 0">Both open a printable page: Print → Save as PDF.</p>`,
    [{ l: 'Cancel', v: null }, ...(last ? [{ l: 'Open last', v: 'last' }] : []), { l: 'As written', v: 'all' }, ...(ai ? [{ l: 'AI report', pri: 1, v: 'ai' }] : [])]);
  if (v === 'last') { PX.close(); location.hash = `#/report/ask/${th}/${last.id}`; }
  else if (v === 'all') { PX.close(); location.hash = `#/report/ask/${th}/all`; }
  else if (v === 'ai') {
    if (JA.busy) { toast('Wait for the current question to finish'); return; }
    PX.open(); PX.tab('ask'); PX.setThread(location.hash, th); PX.route = location.hash; PX.liveId = null; await PX.renderThread(th);
    PX.ask('📄 Write a full report of this conversation', { thread: th, report: true });
  }
};

async function vAskReport(arg) {
  const [th, rid = 'all'] = String(arg || '').split('/');
  main().innerHTML = '<p class="muted">Loading report…</p>';
  const T = await PXH.thread(th).catch(() => []);
  if (!T.length) { main().innerHTML = `<h1>Report</h1><div class="card"><p class="small">This conversation isn't saved on this device (history is kept per device and per browser). Open it where you asked it, or import its JSON from the History tab.</p></div>`; return; }
  const run = rid !== 'all' ? T.find(m => m.id === rid) : null;
  const qs = T.filter(m => m.kind !== 'report' && (!run || m.turn < run.turn));
  const DS = {}, B = {};
  await Promise.all(T.map(async m => { DS[m.id] = (await PXH.data(m.id).catch(() => null)) || []; B[m.id] = await PXH.body(m.id).catch(() => null); }));
  // h<turn>_<id> aliases, named exactly as PXH.prior named them for the AI
  const hAlias = {};
  for (const m of T) for (const d of DS[m.id]) { let id = `h${m.turn}_${d.id}`; if (d.ai) id += '_' + d.ai.replace(/[^\w]/g, '').slice(0, 6); if (!hAlias[id]) hAlias[id] = { d, m }; }
  const Aof = (m, ai) => {
    const A = { k: 'rep', data: {}, comp: {} };
    for (const [id, x] of Object.entries(hAlias)) A.data[id] = { id, rows: x.d.rows };
    for (const d of DS[m.id]) { if (ai && d.ai && d.ai !== ai) continue; if (d.src === 'calc') A.comp[d.id] = { id: d.id, ok: d.ok !== false, v: d.rows }; else A.data[d.id] = { id: d.id, rows: d.rows }; }
    return A;
  };
  const CITE = /\[((?:d|c)\w*?|(?:p|h)\d\w*?)\]/g;
  const plainCites = h => h.replace(/<a href="#" class="jaCite[^>]*data-id="([^"]*)"[^>]*>[^<]*<\/a>/g, '<span class="rcite">[$1]</span>');
  const cfg = Object.assign({ q: true, src: true, data: false, code: false, disc: true }, LS.get('dmwp:askrep', {}));
  const rcfg = LS.get('dmwp:report', {}); let prepared = rcfg.prepared ?? '';
  const lead = run && B[run.id] ? (B[run.id].answers || []).find(a => a.text) || (B[run.id].answers || [])[0] : null;
  let title = lead && lead.title ? lead.title : run ? 'Research report' : (qs[0] ? qs[0].q.slice(0, 90) : 'Research report');
  const cited = [];   // [{m, id}] in order of first use
  const noteCite = (m, id) => { if (!cited.some(c => c.m === m && c.id === id)) cited.push({ m, id }); };
  let exN = 0;
  const exhibit = (A, sp, kind) => { const s = { ...sp, title: `Exhibit ${++exN}${sp.title ? ': ' + sp.title : ''}` }; return kind === 'table' ? jaTable(A, s) : jaChart(A, s); };
  const sec = (h, body) => `<section class="rsec">${h ? `<h2 style="color:#00205B;border-bottom:2px solid #D4AF37;padding-bottom:4px">${esc(h)}</h2>` : ''}${body}</section>`;
  // an answer split into report sections at its "## " headings; each table/chart goes into the section that cites it
  const answerSecs = (m, a, A) => {
    const text = String(a.text || a.err || ''), chunks = []; let cur = { h: '', lines: [] };
    for (const l of text.split('\n')) { const h = /^#{1,2}\s+(.+)/.exec(l); if (h) { if (cur.h || cur.lines.some(x => x.trim())) chunks.push(cur); cur = { h: h[1].trim(), lines: [] }; } else cur.lines.push(l); }
    chunks.push(cur);
    const specs = [...(a.tables || []).map(s => ['table', s]), ...(a.charts || []).map(s => ['chart', s])], placed = chunks.map(() => []), left = [];
    for (const sp of specs) { const i = chunks.findIndex(c => c.lines.join('\n').includes(`[${sp[1].from}]`)); (i >= 0 ? placed[i] : left).push(sp); noteCite(m, sp[1].from); }
    for (const x of text.matchAll(CITE)) noteCite(m, x[1]);
    return chunks.map((c, i) => sec(c.h, jaMd(c.lines.join('\n'), 'rep') + placed[i].map(([k, s]) => exhibit(A, s, k)).join(''))).join('') + (left.length ? sec('Exhibits', left.map(([k, s]) => exhibit(A, s, k)).join('')) : '');
  };
  // an answer from before tables/charts were saved separately: reuse its saved html, without buttons and feedback
  const legacy = (m, b) => { const box = document.createElement('div'); box.innerHTML = b.html || ''; box.querySelectorAll('.jaFb, .jaFollow, button, details.jaData, .jaLog').forEach(e => e.remove()); box.querySelectorAll('.card').forEach(c => { c.classList.remove('card'); c.style.borderTop = '0'; }); for (const x of (b.html || '').matchAll(/data-id="([^"]+)"/g)) noteCite(m, x[1]); return box.innerHTML; };
  const srcOf = (m, id) => {
    const h = hAlias[id]; if (h && /^h\d/.test(id)) return { d: h.d, m: h.m, from: `from Q${h.m.turn}` };
    const d = DS[m.id].find(x => x.id === id); return d ? { d, m } : null;
  };
  const srcText = x => { const d = x.d; return d.src === 'fmp' ? `FMP ${d.ep}${d.p && Object.keys(d.p).length ? ' ' + JSON.stringify(d.p) : ''}${d.each ? ` × ${d.each} symbols` : ''}${d.via && !/^FMP/i.test(d.via) ? ' · ' + d.via : ''}` : d.src === 'screen' ? `On screen in Research Terminal: ${x.m.page}` : 'Calculation run on the data above'; };
  const build = () => {
    exN = 0; cited.length = 0;
    let body = '', by = '';
    if (run) {
      const b = B[run.id] || {}, A = Aof(run, (b.answers || []).length > 1 && lead ? lead.ai : '');
      body = lead && lead.text ? answerSecs(run, lead, A) : sec('', `<p class="small down">${esc(lead ? lead.err : 'No saved answer.')}</p>`);
      by = lead ? lead.ai : '';
      if (b.notes) body += sec('Committee notes', jaMd(b.notes, 'rep'));
    } else {
      body = qs.map((m, i) => { const b = B[m.id] || {}, ans = b.answers || [];
        const inner = ans.length && ans.some(a => Array.isArray(a.tables)) ? ans.map(a => { const A = Aof(m, ans.length > 1 ? a.ai : ''); for (const x of String(a.text || '').matchAll(CITE)) noteCite(m, x[1]); (a.tables || []).concat(a.charts || []).forEach(s => noteCite(m, s.from));
            return `${ans.length > 1 ? `<h4 style="margin:10px 0 4px">${esc(a.ai)}</h4>` : ''}${a.title ? `<p style="margin:4px 0 8px"><b>${esc(a.title)}</b></p>` : ''}${a.text ? jaMd(a.text, 'rep') : `<p class="small down">${esc(a.err || 'No answer')}</p>`}${(a.tables || []).map(s => exhibit(A, s, 'table')).join('')}${(a.charts || []).map(s => exhibit(A, s, 'chart')).join('')}`; }).join('')
          : legacy(m, b);
        return sec(`Q${i + 1}. ${m.q}`, `<p class="tiny muted" style="margin:0 0 6px">${esc(PXH.when(m.at))} · ${esc(m.page)} · ${esc((m.ais || []).join(', '))}</p>${inner}${b.notes ? `<p class="small"><b>Committee notes.</b> ${esc(b.notes)}</p>` : ''}`); }).join('');
      by = [...new Set(qs.flatMap(m => m.ais || []))].join(', ');
    }
    const qList = cfg.q && run ? sec('Questions behind this report', `<table class="t"><tr><th class="l">#</th><th class="l">Question</th><th class="l">Asked</th><th class="l">Page</th></tr>${qs.map(m => `<tr><td class="txt l">Q${m.turn}</td><td class="txt l">${esc(m.q)}</td><td class="txt l">${esc(PXH.when(m.at))}</td><td class="txt l">${esc(m.page)}</td></tr>`).join('')}</table>`) : '';
    const C = cited.map(c => ({ ...c, x: srcOf(c.m, c.id) })).filter(c => c.x);
    const srcs = cfg.src && C.length ? sec('Sources', `<p class="small" style="margin:0 0 6px">Each figure in this report carries one of these ids.</p><table class="t"><tr><th class="l">Id</th><th class="l">Dataset</th><th class="l">Source</th><th>Rows</th><th class="l">Captured</th></tr>${C.map(c => `<tr><td class="txt l"><code>${esc(c.id)}</code></td><td class="txt l">${esc(c.x.d.label || '')}${c.x.from ? ` <span class="muted">(${esc(c.x.from)})</span>` : ''}</td><td class="txt l">${esc(srcText(c.x))}</td><td>${(c.x.d.n || c.x.d.rows.length).toLocaleString()}</td><td class="txt l">${esc(PXH.when(c.x.m.at))}</td></tr>`).join('')}</table>`) : '';
    const dataApp = cfg.data ? C.filter(c => c.x.d.src !== 'calc' && c.x.d.rows.length).map(c => { const R = c.x.d.rows.slice(0, 25), cols = [...new Set(R.flatMap(r => Object.keys(r)))].filter(k => !['_src', 'cik', 'link', 'finalLink'].includes(k)).slice(0, 8);
        return sec(`Data: [${c.id}] ${c.x.d.label || ''}`, tbl(cols.map((k, j) => (j ? '' : '*') + esc(jvLbl(k))), R.map(r => tr(cols.map((k, j) => j === 0 || typeof r[k] === 'string' ? L(jvFmt(k, r[k])) : jvFmt(k, r[k]))))) + (c.x.d.rows.length > 25 ? `<p class="tiny muted">First 25 of ${c.x.d.rows.length.toLocaleString()} rows.</p>` : '')); }).join('') : '';
    const codeApp = cfg.code ? C.filter(c => c.x.d.src === 'calc' && c.x.d.code).map(c => sec(`Calculation [${c.id}]`, `<pre class="tiny" style="white-space:pre-wrap;background:#F1F3F6;padding:8px;border-radius:6px">${esc(c.x.d.code)}</pre>`)).join('') : '';
    const P = (h, t) => `<p class="small" style="line-height:1.5;margin:6px 0"><b>${h}.</b> ${t}</p>`;
    const disc = cfg.disc ? sec('Important disclosures', P('About this report', 'Made with Research Terminal, a personal research tool, using sources believed to be accurate but not guaranteed. For personal research. Not for redistribution.')
      + P('AI-generated research', `The text${run ? '' : ' of each answer'} was written by an AI model${by ? ' (' + esc(by) + ')' : ''} from market data it was given or retrieved. Figures cite the dataset or calculation they come from (see Sources). AI can misread data or make mistakes; verify figures before relying on them.`)
      + P('As-of dates', `Data reflects the time each question was asked (${esc(PXH.when(qs.length ? qs[0].at : T[0].at))}${qs.length > 1 ? ' to ' + esc(PXH.when(qs[qs.length - 1].at)) : ''}), not the date this report was printed.`)
      + P('Not advice', 'For internal research only. Not investment advice, not a recommendation to buy or sell any security, and not for client distribution. Any hypothetical or back-tested figures are labeled as such and do not reflect actual trading.')
      + P('Data', 'Market data comes from what the app showed on screen at the time and, with an FMP key, from Financial Modeling Prep (FMP); third-party data can contain errors or lag.')) : '';
    const pages = [...new Set(qs.map(m => m.page))];
    $('#arDoc').innerHTML = `<div class="rhead" style="background:#00205B;color:#fff;padding:18px 22px;border-bottom:4px solid #D4AF37"><div style="font-family:var(--serif);font-size:26px">Research Terminal</div></div>
      <div class="rbanner">${REPORT_BANNER}</div><div style="padding:16px 22px"><div class="row between" style="align-items:flex-start;gap:12px"><div><div class="small muted">${run ? 'Research report' : 'Research notes'}</div><h1 style="margin:2px 0">${esc(title)}</h1>
        <div class="small muted">Based on ${qs.length} question${qs.length === 1 ? '' : 's'} · ${esc(pages.join(', '))}</div></div><div class="small" style="text-align:right">Prepared by <b>${esc(prepared)}</b><br>${esc(new Date().toLocaleDateString('en-US', { timeZone: TZ(), year: 'numeric', month: 'long', day: 'numeric' }))}</div></div>
        ${plainCites(body)}${qList}${srcs}${plainCites(dataApp)}${codeApp}${disc}</div>`;
    const doc = $('#arDoc'); doc._charts = [];
  };
  const chips = [['q', 'Questions list'], ['src', 'Sources'], ['data', 'Data tables'], ['code', 'Calculation code'], ['disc', 'Disclosures']];
  main().innerHTML = `<div class="noprint"><a class="small muted" href="#" id="arBack">← Back</a><h1 style="margin:4px 0 10px">${run ? 'AI report' : 'Report: as written'}</h1>
    <div class="card"><div class="grid g2"><label class="small muted">Title<br><input class="in" id="arTitle" value="${esc(title)}" style="width:100%"></label><label class="small muted">Prepared by<br><input class="in" id="arPrep" value="${esc(prepared)}" style="width:100%"></label></div>
      <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:10px"><span class="small muted">Include:</span>${chips.filter(([k]) => k !== 'q' || run).map(([k, l]) => `<button class="chip arC ${cfg[k] ? 'on' : ''}" type="button" data-k="${k}">${l}</button>`).join('')}</div>
      <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:12px"><button class="btn pri" id="arPrint" type="button">🖨 Print / Save as PDF</button><button class="btn" id="arConv" type="button">Open conversation</button>${jvAiOn().length ? `<button class="btn" id="arAI" type="button">${run ? '↻ Rewrite with AI' : '✦ AI report instead'}</button>` : ''}${run ? `<a class="btn" href="#/report/ask/${esc(th)}/all">As written</a>` : ''}</div>
      <p class="tiny muted" style="margin:8px 0 0">On iPhone: Print → pinch out on the preview (or Share) → Save to Files. Tables split between pages with their headers repeated.</p></div></div>
    <div class="report" id="arDoc"></div>`;
  build();
  $('#arBack').onclick = e => { e.preventDefault(); NAVBACK.cur > 0 ? NAVBACK.back() : nav('#/markets'); };
  $('#arTitle').oninput = debounce(() => { title = $('#arTitle').value.trim() || title; build(); }, 300);
  $('#arPrep').oninput = debounce(() => { prepared = $('#arPrep').value.trim(); rcfg.prepared = prepared; LS.set('dmwp:report', rcfg); build(); }, 300);
  $$('.arC').forEach(b => b.onclick = () => { cfg[b.dataset.k] = !cfg[b.dataset.k]; b.classList.toggle('on', cfg[b.dataset.k]); LS.set('dmwp:askrep', cfg); build(); });
  $('#arPrint').onclick = () => reportPrint();
  $('#arConv').onclick = () => { if (!PX.allowed()) { toast('Ask about this page is off on this device'); return; } PX.open(); PX.tab('hist'); PX.histOpen(th); };
  if ($('#arAI')) $('#arAI').onclick = () => PX.reportMenu(th);
}
