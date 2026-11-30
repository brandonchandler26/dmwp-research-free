/* ===== Model import: drag & drop / choose / paste an Excel or CSV file, or a screenshot (OCR on this device) ===== */
const IMP = {
  /* ---- tiny .xlsx reader: zip (central directory) + DecompressionStream('deflate-raw') + DOMParser ---- */
  async unzip(buf) {
    const dv = new DataView(buf), u8 = new Uint8Array(buf), files = {};
    let e = -1; for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('Not a zip / .xlsx file');
    let p = dv.getUint32(e + 16, true); const n = dv.getUint16(e + 10, true);
    const td = new TextDecoder();
    for (let k = 0; k < n; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
      const name = td.decode(u8.subarray(p + 46, p + 46 + nlen));
      files[name] = { method, csize, off };
      p += 46 + nlen + xlen + clen;
    }
    const read = async name => {
      const f = files[name]; if (!f) return null;
      const start = f.off + 30 + dv.getUint16(f.off + 26, true) + dv.getUint16(f.off + 28, true), raw = u8.subarray(start, start + f.csize);
      if (f.method === 0) return td.decode(raw);
      if (f.method !== 8 || typeof DecompressionStream === 'undefined') throw new Error('This browser can\'t unpack .xlsx — save the file as CSV');
      return await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    };
    return { names: Object.keys(files), read };
  },
  async xlsx(buf) {
    const z = await IMP.unzip(buf), X = s => new DOMParser().parseFromString(s, 'application/xml');
    const ss = []; const sx = await z.read('xl/sharedStrings.xml');
    if (sx) X(sx).querySelectorAll('si').forEach(si => ss.push([...si.querySelectorAll('t')].map(t => t.textContent).join('')));
    // sheets in workbook order
    const wb = X(await z.read('xl/workbook.xml') || '<x/>'), rels = X(await z.read('xl/_rels/workbook.xml.rels') || '<x/>');
    const target = {}; rels.querySelectorAll('Relationship').forEach(r => target[r.getAttribute('Id')] = r.getAttribute('Target'));
    let paths = [...wb.querySelectorAll('sheet')].map(s => { const id = s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'); const t = target[id] || ''; return { name: s.getAttribute('name'), path: t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\.\//, '') }; });
    if (!paths.length) paths = z.names.filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).map(n => ({ name: n, path: n }));
    // styles: which number formats are percentages (so 0.25 shown as 25% is read as 25)
    const pctStyle = new Set(); const st = await z.read('xl/styles.xml');
    if (st) { const S = X(st), custom = {}; S.querySelectorAll('numFmts numFmt').forEach(f => custom[f.getAttribute('numFmtId')] = f.getAttribute('formatCode') || '');
      [...S.querySelectorAll('cellXfs xf')].forEach((xf, i) => { const id = xf.getAttribute('numFmtId'); if (id === '9' || id === '10' || /%/.test(custom[id] || '')) pctStyle.add(String(i)); }); }
    const sheets = [];
    for (const sh of paths) {
      const xml = await z.read(sh.path); if (!xml) continue;
      const grid = [];
      X(xml).querySelectorAll('sheetData row').forEach(row => {
        const r = []; row.querySelectorAll('c').forEach(c => {
          const ref = c.getAttribute('r') || '', col = ref.replace(/\d+/g, '').split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
          const t = c.getAttribute('t'), v = c.querySelector('v'), is = c.querySelector('is');
          let val = t === 's' ? ss[+(v && v.textContent)] : t === 'inlineStr' ? (is ? is.textContent : '') : v ? v.textContent : '';
          if (!t && v && pctStyle.has(c.getAttribute('s') || '0') && isFinite(+val)) val = (+val * 100) + '%';
          r[col >= 0 ? col : r.length] = val;
        });
        grid.push([...r].map(x => x ?? ''));
      });
      sheets.push({ name: sh.name, grid });
    }
    return sheets;
  },
  csv(txt) {
    const rows = [], delim = (txt.split('\n')[0].match(/\t/g) || []).length > (txt.split('\n')[0].match(/,/g) || []).length ? '\t' : txt.split('\n')[0].includes(';') && !txt.split('\n')[0].includes(',') ? ';' : ',';
    let row = [], cell = '', q = false;
    for (let i = 0; i < txt.length; i++) {
      const ch = txt[i];
      if (q) { if (ch === '"' && txt[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
      else if (ch === '"') q = true; else if (ch === delim) { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && txt[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += ch;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return [{ name: 'CSV', grid: rows }];
  },
  /* ---- find the ticker column and the weight column in any grid ---- */
  num(v) {
    if (typeof v === 'number') return v;
    let s = String(v ?? '').trim(); if (!s) return null;
    s = s.replace(/[Oo](?=[\d.%])|(?<=[\d.])[Oo]/g, '0').replace(/(?<=\d)[lI]|[lI](?=\d)/g, '1').replace(/[$,\s]/g, '');   // common OCR slips
    const neg = /^\(.*\)$/.test(s); s = s.replace(/[()]/g, '');
    const m = s.match(/^(-?\d*\.?\d+)(%?)$/); if (!m) return null;
    return (neg ? -1 : 1) * +m[1];
  },
  STOP: new Set(['TICKER', 'SYMBOL', 'TOTAL', 'TOTALS', 'WEIGHT', 'TARGET', 'MODEL', 'NAME', 'ETF', 'FUND', 'INC', 'CORP', 'CO', 'USD', 'US', 'THE', 'AND', 'OF', 'CLASS', 'SHARES', 'TRUST', 'INDEX', 'PCT', 'DESCRIPTION', 'SECURITY', 'ASSET', 'ALLOCATION', 'SUBTOTAL', 'ACCOUNT', 'DRIFT', 'CURRENT', 'NEW', 'BUY', 'SELL', 'HOLD', 'QTY', 'PRICE', 'VALUE', 'AMOUNT', 'LTD', 'PLC', 'ADR', 'II', 'III', 'IV', 'SPDR', 'ISHARES', 'VANGUARD', 'SCHWAB', 'INVESCO', 'FIDELITY']),
  isTk(v) {
    const s = String(v ?? '').trim().replace(/^\$/, '');
    if (/^@/.test(s)) return true;
    if (!/^[\^A-Z][A-Z0-9]{0,5}([.\-\/][A-Z]{1,2})?$/.test(s) || IMP.STOP.has(s)) return false;
    return true;
  },
  known: t => t === 'CASH' || D.universe.has(t) || !!D.meta[t] || OD.known[t],
  detect(grid, forceCol = null) {
    grid = grid.filter(r => r && r.some(c => String(c ?? '').trim()));
    if (!grid.length) return null;
    const W = Math.max(...grid.map(r => r.length));
    const hdr = grid.findIndex(r => r.some(c => /^(ticker|symbol|security id)/i.test(String(c).trim())));
    let tc = -1, best = 0;
    for (let c = 0; c < W; c++) {
      const vals = grid.map(r => String(r[c] ?? '').trim().toUpperCase());
      const score = vals.filter(IMP.isTk).length + vals.filter(v => IMP.isTk(v) && IMP.known(v)).length * 2 + (hdr >= 0 && /^(ticker|symbol)/i.test(String(grid[hdr][c] || '')) ? 50 : 0);
      if (score > best) { best = score; tc = c; }
    }
    if (tc < 0 || !best) return null;
    const body = grid.map((r, i) => ({ r, i })).filter(({ r, i }) => i !== hdr && IMP.isTk(String(r[tc] ?? '').trim().toUpperCase()));
    let wc = -1, bestW = Infinity, scale = 1; const alts = [];
    for (let c = 0; c < W; c++) {
      if (c === tc) continue;
      const v = body.map(({ r }) => IMP.num(r[c])); const got = v.filter(x => x !== null && x >= 0);
      if (got.length < Math.max(1, body.length * 0.6)) continue;
      const sum = got.reduce((a, x) => a + x, 0);
      const h = hdr >= 0 ? String(grid[hdr][c] || '') : '';
      const bonus = /target|model|weight|alloc|proposed|new/i.test(h) ? -40 : /current|actual|drift|diff|var|old|price|share|qty|quant|value|\$|amount|market|cost|gain|return|yield/i.test(h) ? 40 : /%|pct|percent/i.test(h) ? -5 : 0;
      const sc = Math.abs(sum - 100) <= Math.abs(sum * 100 - 100) ? 1 : 100;
      alts.push({ col: c, label: h || `Column ${String.fromCharCode(65 + c)}`, sum: sum * sc, scale: sc });
      const d = (forceCol === c ? -1e9 : 0) + Math.abs(sum * sc - 100) + bonus; if (d < bestW) { bestW = d; wc = c; scale = sc; }
    }
    if (wc < 0) return null;
    const rows = body.map(({ r }) => { let t = String(r[tc]).trim().toUpperCase().replace(/^\$/, ''); if (/^(CASH|MONEY MARKET|MMF|SWEEP)/.test(t)) t = 'CASH'; const w = IMP.num(r[wc]); return { t, w: w === null ? null : +(w * scale).toFixed(4) }; })
      .filter(x => x.w !== null && x.w > 0);
    // a cash line labelled in words ("Cash & equivalents  2%")
    grid.forEach((r, i) => { if (i === hdr || body.some(b => b.i === i)) return; const lab = r.map(c => String(c ?? '')).join(' '); if (/\bcash\b|money market|sweep/i.test(lab)) { const w = IMP.num(r[wc]); if (w > 0 && !rows.some(x => x.t === 'CASH')) rows.push({ t: 'CASH', w: +(w * scale).toFixed(4) }); } });
    const merged = []; rows.forEach(x => { const y = merged.find(z => z.t === x.t); if (y) y.w = +(y.w + x.w).toFixed(4); else merged.push({ ...x }); });
    return { rows: merged, tickerCol: tc, weightCol: wc, alts, grid, header: hdr >= 0 ? grid[hdr] : null, sum: merged.reduce((a, x) => a + x.w, 0) };
  },
  /* OCR text -> grid: [ticker, number, number, ...] per line */
  textGrid(text) {
    return String(text || '').split(/\r?\n/).map(line => {
      const toks = line.replace(/[|“”"'`]/g, ' ').split(/\s+/).filter(Boolean);
      const tk = toks.map(x => x.replace(/[^A-Za-z0-9.\-\/^@$]/g, '').toUpperCase()).find(x => IMP.isTk(x) && IMP.known(x)) || toks.map(x => x.replace(/[^A-Za-z0-9.\-\/^@]/g, '')).find(x => IMP.isTk(x));
      const nums = toks.filter(x => IMP.num(x.replace(/[^\dOolI.%()\-]/g, '')) !== null && /\d/.test(x)).map(x => x.replace(/[^\dOolI.%()\-]/g, ''));
      const cashLine = /\bcash\b|money market|sweep/i.test(line);
      return tk || cashLine ? [cashLine && !tk ? 'CASH' : (tk || '').toUpperCase(), ...nums] : null;
    }).filter(Boolean);
  },
  /* ---- OCR (Tesseract, bundled with the site; first use downloads ~7 MB, then it's cached) ---- */
  _tess: null,
  async ocr(file, onProg) {
    if (!window.Tesseract) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/ocr/tesseract.min.js'; s.onload = res; s.onerror = () => rej(new Error('Could not load the OCR engine')); document.head.appendChild(s); });
    const base = new URL('vendor/ocr/', location.href).href;
    // enlarge + greyscale: small screenshot text reads far better at ~2x
    const img = await createImageBitmap(file), k = Math.min(3, Math.max(1, 2000 / img.width));
    const cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
    const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, cv.width, cv.height);
    const d = g.getImageData(0, 0, cv.width, cv.height), a = d.data;
    let lum = 0; for (let i = 0; i < a.length; i += 4) lum += 0.299 * a[i] + 0.587 * a[i + 1] + 0.114 * a[i + 2];
    const dark = lum / (a.length / 4) < 128;                         // dark-mode screenshot -> invert so text is dark on light
    for (let i = 0; i < a.length; i += 4) { let y = 0.299 * a[i] + 0.587 * a[i + 1] + 0.114 * a[i + 2]; if (dark) y = 255 - y; a[i] = a[i + 1] = a[i + 2] = y; }
    g.putImageData(d, 0, 0);
    const w = await Tesseract.createWorker('eng', 1, { workerPath: base + 'worker.min.js', corePath: base, langPath: base, gzip: true, logger: m => onProg && m.status && onProg(m.status + (m.progress ? ` ${Math.round(m.progress * 100)}%` : '')) });
    try { await w.setParameters({ preserve_interword_spaces: '1', tessedit_pageseg_mode: '6' }); const r = await w.recognize(cv); return r.data.text; } finally { await w.terminate(); }
  },
  /* ---- any file -> {rows, note} ---- */
  async parse(file, onProg = () => { }) {
    const nm = (file.name || '').toLowerCase(), type = file.type || '';
    if (type.startsWith('image/') || /\.(png|jpe?g|heic|webp|gif|bmp)$/.test(nm)) {
      onProg('Reading the screenshot…');
      const text = await IMP.ocr(file, onProg);
      const det = IMP.detect(IMP.textGrid(text));
      return det ? { ...det, src: 'screenshot', text } : { rows: [], src: 'screenshot', text, note: 'Couldn\'t find ticker / weight pairs in the image.' };
    }
    if (/\.xls$/.test(nm)) throw new Error('Old .xls format — open it in Excel and Save As .xlsx or .csv, then drop that.');
    const sheets = /\.(xlsx|xlsm)$/.test(nm) || /spreadsheetml/.test(type) ? await IMP.xlsx(await file.arrayBuffer()) : IMP.csv(await file.text());
    let best = null;
    for (const s of sheets) { const det = IMP.detect(s.grid); if (det && det.rows.length && (!best || Math.abs(det.sum - 100) < Math.abs(best.sum - 100) || det.rows.length > best.rows.length * 2)) best = { ...det, sheet: s.name }; }
    return best ? { ...best, src: /\.xlsx?m?$/.test(nm) ? 'Excel' : 'CSV' } : { rows: [], src: 'file', note: 'No ticker + weight columns found.' };
  },
  /* ---- review dialog: edit, tick/untick, then replace or add ---- */
  review(res0, fileName) {
    let res = res0;
    return new Promise(resolve => {
      let rows = res.rows.map(r => ({ ...r, on: true }));
      const o = document.createElement('div'); o.className = 'modal';
      const draw = () => {
        const tot = rows.filter(r => r.on).reduce((a, r) => a + (+r.w || 0), 0);
        o.innerHTML = `<div class="mbox" style="max-width:640px;width:96vw"><h3>Import ${esc(fileName || '')} <span class="tiny muted">${esc(res.src)}${res.sheet ? ' · sheet ' + esc(res.sheet) : ''}</span></h3>
          ${res.note && !rows.length ? `<div class="notice warn">${esc(res.note)}</div>` : ''}
          ${res.alts && res.alts.length > 1 ? `<p class="small">Weights from: <select class="in" id="imCol">${res.alts.map(a => `<option value="${a.col}" ${a.col === res.weightCol ? 'selected' : ''}>${esc(String(a.label).slice(0, 30))} (adds to ${a.sum.toFixed(2)}%)</option>`).join('')}</select></p>` : ''}
          ${res.src === 'screenshot' ? '<p class="tiny muted">Read by OCR — check every line against the screenshot. Unknown tickers are flagged.</p>' : ''}
          <div class="tbl-wrap" style="max-height:52vh;overflow:auto"><table class="t"><tr><th class="l"></th><th class="l">Ticker</th><th>Weight %</th><th class="l">Check</th><th></th></tr>
          ${rows.map((r, i) => `<tr data-i="${i}"><td class="l"><input type="checkbox" class="imOn" ${r.on ? 'checked' : ''}></td><td class="l"><input class="in imT" value="${esc(r.t)}" style="width:110px;text-transform:uppercase"></td><td><input class="in imW num" type="number" step="0.01" value="${esc(r.w)}" style="width:90px;text-align:right"></td><td class="txt l small">${r.t === 'CASH' || r.t.startsWith('@') || IMP.known(r.t) ? `<span class="up">✓</span> <span class="muted">${esc((nameOf(r.t) || '').slice(0, 26))}</span>` : r.chk === false ? '<span class="down">not found</span>' : r.chk ? `<span class="up">✓</span> <span class="muted">${esc(r.chk.slice(0, 26))}</span>` : '<span class="muted">new ticker — will load on save</span>'}</td><td><button class="btn sm imDel">✕</button></td></tr>`).join('')}</table></div>
          <div class="row between" style="margin-top:8px"><button class="btn sm" id="imAdd">+ Row</button><span class="small">Total <b class="num ${Math.abs(tot - 100) < 0.01 ? 'up' : 'down'}">${tot.toFixed(2)}%</b> ${Math.abs(tot - 100) >= 0.01 && tot > 0 ? '<button class="btn sm" id="imNorm">Scale to 100%</button>' : ''}</span></div>
          ${res.text ? `<details style="margin-top:8px"><summary class="tiny muted">Raw text read from the image</summary><pre class="tiny" style="white-space:pre-wrap;max-height:160px;overflow:auto">${esc(res.text)}</pre></details>` : ''}
          <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" id="imCancel">Cancel</button><button class="btn" id="imMerge" title="Keep current holdings; imported tickers overwrite matching ones">Add / update</button><button class="btn pri" id="imRep">Replace holdings</button></div></div>`;
        $$('tr[data-i]', o).forEach(trw => { const i = +trw.dataset.i;
          $('.imOn', trw).onchange = e => { rows[i].on = e.target.checked; draw(); };
          $('.imT', trw).onchange = e => { rows[i].t = e.target.value.trim().toUpperCase(); rows[i].chk = undefined; draw(); };
          $('.imW', trw).onchange = e => { rows[i].w = +e.target.value; draw(); };
          $('.imDel', trw).onclick = () => { rows.splice(i, 1); draw(); }; });
        $('#imAdd', o).onclick = () => { rows.push({ t: '', w: 0, on: true }); draw(); };
        if ($('#imCol', o)) $('#imCol', o).onchange = e => { const d2 = IMP.detect(res.grid, +e.target.value); if (d2) { res = { ...res, ...d2 }; rows = d2.rows.map(r => ({ ...r, on: true })); draw(); } };
        if ($('#imNorm', o)) $('#imNorm', o).onclick = () => { const s = rows.filter(r => r.on).reduce((a, r) => a + (+r.w || 0), 0); rows.forEach(r => { if (r.on) r.w = +((+r.w || 0) / s * 100).toFixed(4); }); draw(); };
        const done = mode => { o.remove(); resolve(mode ? { mode, rows: rows.filter(r => r.on && r.t && +r.w > 0).map(r => ({ t: r.t, w: +r.w })) } : null); };
        $('#imCancel', o).onclick = () => done(null); $('#imMerge', o).onclick = () => done('merge'); $('#imRep', o).onclick = () => done('replace');
      };
      draw(); document.body.appendChild(o);
      // look up tickers we don't know yet (FMP search, when this browser has a key)
      if (FMPX.on()) rows.forEach(async r => { if (r.t && r.t !== 'CASH' && !IMP.known(r.t)) { const p = await FMPX.profile(r.t); r.chk = p ? p.name : false; if (document.body.contains(o)) draw(); } });
    });
  },
  /* ---- wire a drop zone (also handles the file picker and ⌘/Ctrl+V of a screenshot) ---- */
  zone(el, apply) {
    const go = async file => {
      if (!file) return;
      const msg = $('.imMsg', el); const set = s => { if (msg) msg.textContent = s; };
      try { set('Reading ' + (file.name || 'image') + '…'); const res = await IMP.parse(file, set); set(''); const r = await IMP.review(res, file.name || 'pasted image'); if (r) apply(r); }
      catch (e) { set(''); toast(e.message || 'Could not read that file', 5000); }
    };
    el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('drag'); });
    el.addEventListener('dragleave', () => el.classList.remove('drag'));
    el.addEventListener('drop', e => { e.preventDefault(); el.classList.remove('drag'); go(e.dataTransfer.files[0]); });
    const inp = $('input[type=file]', el); if (inp) inp.onchange = () => { go(inp.files[0]); inp.value = ''; };
    const onPaste = e => { if (!document.body.contains(el)) return document.removeEventListener('paste', onPaste); const f = [...(e.clipboardData ? e.clipboardData.files : [])][0]; if (f && /^image\//.test(f.type)) { e.preventDefault(); go(f); } };
    document.addEventListener('paste', onPaste);
  },
  html: () => `<div class="imZone"><span>⤓ <b>Drop an Excel / CSV file or a screenshot here</b>, paste a screenshot (⌘/Ctrl+V), or</span> <label class="btn sm">Choose file<input type="file" accept=".xlsx,.xlsm,.csv,.txt,image/*" hidden></label> <span class="tiny muted imMsg"></span></div>`,
};
