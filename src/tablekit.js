/* ===== TableKit: every data table in the app becomes sortable (tap a header) and exportable (CSV / TSV / copy for Excel).
   Works on tables as they appear (MutationObserver on <main>), so new pages get it automatically.
   Rules: rows marked as details (expandable rows, notes) travel with the row above them; full-width rows split a table into
   sections that sort separately; total rows stay at the bottom; tables with their own sorting (th.sort) or with inputs are
   left alone for sorting but still get the export buttons. A sort survives the page re-drawing the same table. */
const TK = {
  state: {},   // table key -> {col, dir}
  num(txt) {
    const t = String(txt).trim();
    if (/^\d{4}-\d{2}(-\d{2})?/.test(t) || /^\d{1,2}:\d{2}/.test(t)) return null;          // dates and times sort as text (ISO order)
    // a cell counts as a number only if it starts like one: "+1.2%", "−$22.5M", "(3.1)", "$1,001 - $15,000", "Over $50,000,000"
    const m0 = t.match(/^(?:over|under|up to|about|approx\.?|~|<|>|≥|≤)?\s*([+\-\u2212(]?\s*[$€£]?\s*\d[\d,]*\.?\d*)\s*(%|bp|[KMBT](?![a-z]))?/i);
    if (!m0) return null;
    let v = +m0[1].replace(/[\s$€£,(]/g, '').replace('\u2212', '-'); const u = (m0[2] || '').toUpperCase();
    if (u === 'K') v *= 1e3; else if (u === 'M') v *= 1e6; else if (u === 'B') v *= 1e9; else if (u === 'T') v *= 1e12;
    if (/^\(/.test(t)) v = -Math.abs(v);
    return isFinite(v) ? v : null;
  },
  cellText(td) { return (td ? td.innerText : '').replace(/\s+/g, ' ').trim(); },
  headerRow(tbl) { const rows = [...tbl.rows]; return rows.find(r => r.cells.length && [...r.cells].every(c => c.tagName === 'TH')) || null; },
  isDetail(tr) { return /\b(afDet|dodnote|detail)\b/.test(tr.className); },
  key(tbl) {
    const card = tbl.closest('.card, .kpanel'), h = card && card.querySelector('h2, h3');
    const hr = TK.headerRow(tbl);
    return (location.hash.split('/')[1] || '') + '|' + (h ? h.textContent.trim().slice(0, 40) : '') + '|' + (hr ? hr.innerText.replace(/\s+/g, ' ').slice(0, 120) : '');
  },
  /* split body rows into sections of groups [main, ...details]; separators and totals stay put */
  layout(tbl, hr) {
    const rows = [...tbl.rows].filter(r => r !== hr && r.parentElement.closest('table') === tbl);
    const ncol = hr.cells.length, out = []; let sec = { groups: [], sep: null };
    for (const r of rows) {
      const full = r.cells.length === 1 && (r.cells[0].colSpan || 1) >= ncol - 1;
      if (TK.isDetail(r) && sec.groups.length) { sec.groups[sec.groups.length - 1].push(r); continue; }
      if (r.classList.contains('tot') || (full && !TK.isDetail(r))) { out.push(sec); sec = { groups: [], sep: r }; continue; }
      if ([...r.cells].every(c => c.tagName === 'TH')) { out.push(sec); sec = { groups: [], sep: r }; continue; }
      sec.groups.push([r]);
    }
    out.push(sec);
    return out;
  },
  sort(tbl, col, dir) {
    const hr = TK.headerRow(tbl); if (!hr) return;
    const secs = TK.layout(tbl, hr);
    for (const sec of secs) {
      if (sec.groups.length < 2) continue;
      const vals = sec.groups.map(g => TK.cellText(g[0].cells[col]));
      const nums = vals.map(TK.num), numeric = nums.filter(v => v !== null).length >= Math.max(1, vals.filter(v => v && v !== '—').length * 0.6);
      const order = sec.groups.map((g, i) => i).sort((a, b) => {
        const A = vals[a], B = vals[b], ea = !A || A === '—', eb = !B || B === '—';
        if (ea !== eb) return ea ? 1 : -1;                               // blanks always last
        if (numeric && nums[a] !== null && nums[b] !== null) return (nums[a] - nums[b]) * dir;
        return A.localeCompare(B, undefined, { numeric: true }) * dir;
      });
      const anchor = sec.groups[0][0];
      const parent = anchor.parentNode, frag = document.createDocumentFragment();
      order.forEach(i => sec.groups[i].forEach(r => frag.appendChild(r)));
      // put the sorted rows back where the section started (before the next separator / total)
      const after = secs[secs.indexOf(sec) + 1];
      const next = after && after.sep && after.sep.parentNode === parent ? after.sep : null;
      parent.insertBefore(frag, next);
    }
    [...hr.cells].forEach((th, i) => { th.dataset.tkDir = i === col ? (dir > 0 ? '▲' : '▼') : ''; });
  },
  rowsForExport(tbl) {
    const own = [...tbl.rows].filter(r => r.parentElement.closest('table') === tbl && !r.querySelector('table'));
    return own.map(r => [...r.cells].flatMap(c => { const t = TK.cellText(c).replace(/[▲▼]$/, '').trim(); return [t, ...Array(Math.max(0, (c.colSpan || 1) - 1)).fill('')]; }));
  },
  file(tbl, ext, txt) {
    const card = tbl.closest('.card, .kpanel'), h = card && card.querySelector('h2, h3');
    const name = [(document.querySelector('#main h1') || {}).textContent || 'Research-Terminal', h ? h.textContent : ''].join(' ').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([txt], { type: ext === 'csv' ? 'text/csv' : 'text/tab-separated-values' }));
    a.download = `${name || 'table'}-${ymd(new Date())}.${ext}`; document.body.appendChild(a); a.click(); a.remove();
  },
  csv(rows) { return rows.map(r => r.map(v => /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v).join(',')).join('\n'); },
  tsv(rows) { return rows.map(r => r.map(v => v.replace(/\t/g, ' ')).join('\t')).join('\n'); },
  enhance(tbl) {
    const hr = TK.headerRow(tbl);
    if (hr && hr.dataset.tk) return;
    const dataRows = [...tbl.rows].filter(r => r !== hr && r.parentElement.closest('table') === tbl && r.cells.length > 1);
    if (!hr || dataRows.length < 2 || tbl.querySelector('input:not([type=checkbox]), select, textarea')) return;
    // export toolbar (skip when the page already wired its own download button for this table)
    hr.dataset.tk = '1';
    const own = tbl.id && document.querySelector(`[data-dl="${CSS.escape(tbl.id)}"]`);
    const host0 = tbl.closest('.tbl-wrap') || tbl;
    if (!own && !(host0.previousElementSibling && host0.previousElementSibling.classList.contains('tkbar'))) {
      const bar = document.createElement('div'); bar.className = 'tkbar noprint';
      bar.innerHTML = `<button class="tkb" data-x="csv" title="Download as CSV">⤓ CSV</button><button class="tkb" data-x="tsv" title="Download as TSV (tab-separated)">⤓ TSV</button><button class="tkb" data-x="copy" title="Copy — paste straight into Excel">⧉ Copy</button>`;
      const host = tbl.closest('.tbl-wrap') || tbl;
      // in a grid or flex row the bar would become a column of its own (a tall empty strip beside the table):
      // keep bar and table together in one cell
      const pd = getComputedStyle(host.parentNode).display;
      if (/grid|flex/.test(pd)) { const cell = document.createElement('div'); cell.className = 'tkcell'; cell.style.minWidth = '0'; host.parentNode.insertBefore(cell, host); cell.appendChild(bar); cell.appendChild(host); }
      else host.parentNode.insertBefore(bar, host);
      bar.onclick = async e => {
        const b = e.target.closest('[data-x]'); if (!b) return;
        const rows = TK.rowsForExport(tbl);
        if (b.dataset.x === 'csv') TK.file(tbl, 'csv', TK.csv(rows));
        else if (b.dataset.x === 'tsv') TK.file(tbl, 'tsv', TK.tsv(rows));
        else { try { await navigator.clipboard.writeText(TK.tsv(rows)); toast(`Copied ${rows.length} rows — paste into Excel`); } catch (err) { TK.file(tbl, 'tsv', TK.tsv(rows)); } }
      };
    }
    // sorting (unless the page sorts this table itself)
    if (hr.querySelector('th.sort') || tbl.classList.contains('nosort')) return;
    const key = TK.key(tbl);
    [...hr.cells].forEach((th, i) => {
      th.classList.add('tksort');
      th.onclick = () => { const st = TK.state[key]; const dir = st && st.col === i ? -st.dir : (i === 0 ? 1 : -1); TK.state[key] = { col: i, dir }; TK.sort(tbl, i, dir); };
    });
    const st = TK.state[key]; if (st && st.col < hr.cells.length) TK.sort(tbl, st.col, st.dir);
  },
  scan(root = document) { root.querySelectorAll('#main table.t, .modal table.t').forEach(t => { try { TK.enhance(t); } catch (e) { console.warn('tablekit', e); } }); },
  start() {
    const go = debounce(() => TK.scan(), 60);
    new MutationObserver(go).observe(document.body, { childList: true, subtree: true });
    go();
  },
};
