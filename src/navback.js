/* ‹ Back (header): the previous page, at the spot you had scrolled to. Uses the browser's own history, so swipe-back, Alt+← and
   this button agree. Each history entry carries its position (state.bn); 0 = the first page of this visit, nothing to go back to.
   Code that swaps the address without a new step must keep the entry's state: history.replaceState(history.state, …), or call
   NAVBACK.replace(url) in place of location.replace(url). */
const NAVBACK = {
  cur: 0, moving: false, pages: {}, y: {}, swap: false, tok: 0,
  name(h) {
    const [v, a, b] = String(h || '').replace(/^#\/?/, '').split('/'), dec = s => { try { return decodeURIComponent(s); } catch (e) { return s; } };
    if (/^(chart|company|funds)$/.test(v) && a && a !== 'compare') return dec(a) + (v === 'chart' ? ' chart' : '');
    if (v === 'models' && a) { const m = (typeof WS !== 'undefined' && WS.models || []).find(m => m.id === dec(b || a) || m.id === dec(a)); if (m) return m.name; }
    const l = document.querySelector(`nav.side a[data-v="${/^[a-z]+$/.test(v) ? v : 'markets'}"]`);
    return l ? [...l.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim() : 'the previous page';
  },
  put(n) { try { history.replaceState({ ...(history.state || {}), bn: n }, '', location.href); } catch (e) { } },
  /* on every address change, before the page is drawn; returns the scroll position to restore, or null for a new page */
  step() {
    const N = NAVBACK, s = history.state, known = s && Number.isInteger(s.bn); let y = null;
    if (N.swap) { N.swap = false; N.put(N.cur); }
    else if (known) { N.cur = s.bn; y = N.y[N.cur] ?? null; }
    else { N.cur++; N.put(N.cur); }
    N.pages[N.cur] = location.hash; N.tok++;
    N.draw(); return y;
  },
  draw() {
    const b = document.getElementById('backBtn'); if (!b) return;
    b.disabled = NAVBACK.cur <= 0;
    const p = NAVBACK.pages[NAVBACK.cur - 1], t = b.disabled ? 'Nothing to go back to yet' : p === undefined ? 'Back' : 'Back to ' + NAVBACK.name(p);
    b.title = t; b.setAttribute('aria-label', t);
  },
  back() { if (NAVBACK.cur > 0) history.back(); },
  replace(url) { const h = location.hash; NAVBACK.swap = true; location.replace(url); if (location.hash === h) NAVBACK.swap = false; },
  /* pages fill in as data arrives: keep trying until the page is tall enough, and stop the moment you touch it */
  restore(y) {
    if (!y) return;
    const tok = NAVBACK.tok, end = Date.now() + 5000, evs = ['touchstart', 'wheel', 'keydown', 'mousedown']; let stop = false;
    const off = () => { stop = true; evs.forEach(e => removeEventListener(e, off)); };
    evs.forEach(e => addEventListener(e, off, { passive: true }));
    const go = () => {
      if (stop || tok !== NAVBACK.tok) return off();
      if (document.documentElement.scrollHeight - window.innerHeight >= y - 2) { window.scrollTo(0, y); if (Math.abs(window.scrollY - y) < 3 && Date.now() > end - 4400) return off(); }
      if (Date.now() > end) { window.scrollTo(0, y); return off(); }
      setTimeout(go, 100);
    };
    go();
  },
  init() {
    const N = NAVBACK, s = history.state; try { history.scrollRestoration = 'manual'; } catch (e) { }
    N.cur = s && Number.isInteger(s.bn) ? s.bn : 0; N.put(N.cur); N.pages[N.cur] = location.hash || '#/markets';
    addEventListener('scroll', () => { if (!N.moving) N.y[N.cur] = window.scrollY; }, { passive: true });
    const b = document.getElementById('backBtn'); if (b) b.onclick = N.back;
    addEventListener('hashchange', async () => { N.moving = true; const y = N.step(), tok = N.tok; setTimeout(() => { if (tok === N.tok) N.moving = false; }, 150); N.restore(y); await route(); if (tok === N.tok) N.draw(); });
    N.draw();
  },
};
