/* ===== Scrollable tab bars (.ktabs) =====
   When the window is narrow or zoomed in, tabs that don't fit scroll sideways: drag the bar with the mouse,
   use the mouse wheel / trackpad, tap the ‹ › arrows at the edges, or drag the thin scrollbar. Touch swipes natively.
   The selected tab is scrolled into view. Applied automatically to every .ktabs as it appears. */
function tabScroll(el) {
  if (!el || el.dataset.ts) return; el.dataset.ts = 1;
  const wrap = document.createElement('div'); wrap.className = 'ktwrap';
  el.parentNode.insertBefore(wrap, el); wrap.appendChild(el);
  const mk = (cls, txt, dir) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'ktarr ' + cls; b.textContent = txt; b.setAttribute('aria-label', dir < 0 ? 'Scroll tabs left' : 'Scroll tabs right');
    b.onclick = e => { e.stopPropagation(); el.scrollBy({ left: dir * Math.max(160, el.clientWidth * 0.7), behavior: 'smooth' }); }; wrap.appendChild(b); return b; };
  const L = mk('l', '‹', -1), R = mk('r', '›', 1);
  const upd = () => { const max = el.scrollWidth - el.clientWidth; L.style.display = el.scrollLeft > 2 ? '' : 'none'; R.style.display = el.scrollLeft < max - 2 ? '' : 'none'; wrap.classList.toggle('over', max > 2); };
  el.addEventListener('scroll', upd, { passive: true });
  new ResizeObserver(upd).observe(el);
  // vertical wheel → sideways, only when the bar actually overflows
  el.addEventListener('wheel', e => { if (el.scrollWidth <= el.clientWidth + 2 || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; e.preventDefault(); el.scrollLeft += e.deltaY; }, { passive: false });
  // mouse drag (touch already scrolls); a drag doesn't count as a click on a tab
  let d = null, moved = false;
  el.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse' || e.button !== 0) return; d = { x: e.clientX, s: el.scrollLeft }; moved = false; });
  window.addEventListener('pointermove', e => { if (!d) return; const dx = e.clientX - d.x; if (!moved && Math.abs(dx) > 5) { moved = true; el.classList.add('dragging'); } if (moved) { el.scrollLeft = d.s - dx; e.preventDefault(); } });
  window.addEventListener('pointerup', () => { if (!d) return; d = null; el.classList.remove('dragging'); if (moved) setTimeout(() => moved = false, 0); });
  el.addEventListener('click', e => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
  el.addEventListener('dragstart', e => e.preventDefault());
  // keep the selected tab visible (on load and whenever a tab is picked)
  const show = () => { const on = el.querySelector('.on'); if (!on) return; const a = on.offsetLeft - el.offsetLeft, b = a + on.offsetWidth; if (a < el.scrollLeft) el.scrollLeft = a - 24; else if (b > el.scrollLeft + el.clientWidth) el.scrollLeft = b - el.clientWidth + 24; upd(); };
  el.addEventListener('click', () => setTimeout(show, 0));
  requestAnimationFrame(show);
}
if (typeof document !== 'undefined' && document.documentElement && typeof MutationObserver !== 'undefined') {
  const scan = n => { if (n.nodeType !== 1) return; if (n.matches && n.matches('.ktabs')) tabScroll(n); n.querySelectorAll && n.querySelectorAll('.ktabs').forEach(tabScroll); };
  new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(scan))).observe(document.documentElement, { childList: true, subtree: true });
  if (document.body) scan(document.body);
}
