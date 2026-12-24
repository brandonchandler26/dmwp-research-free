/* Page frame. On touch screens the page itself never scrolls: the header and the bottom bar are fixed parts of a full-height
   frame and only #scroller, between them, moves. iOS misreports where the visible screen is (keyboard close, fold/rotate, and
   while scrolling), so nothing here measures the screen to place the header. An earlier version did, and iOS made it push the
   header down the page and off the screen (Dec 24, 2026). With a mouse the page scrolls as usual under a sticky header.
   Any code that reads or sets the scroll position goes through SCROLL, never window.scrollY / window.scrollTo. */
const SCROLL = {
  app: false,
  box() { return document.getElementById('scroller'); },
  el() { return SCROLL.app ? SCROLL.box() : document.scrollingElement || document.documentElement; },
  y() { return SCROLL.el().scrollTop; },
  room() { const e = SCROLL.el(); return e.scrollHeight - e.clientHeight; },
  to(top, behavior) { SCROLL.el().scrollTo({ top, left: 0, behavior: behavior || 'auto' }); },
  on(fn) { (SCROLL.app ? SCROLL.box() : window).addEventListener('scroll', fn, { passive: true }); },
  typing() { const a = document.activeElement; return !!a && (a.isContentEditable || a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|file|range|color)$/.test(a.type))); },
  /* iOS slides the whole frame up to show a text box above the keyboard and can leave it there: put it back */
  settle() {
    const vv = window.visualViewport;
    if (SCROLL.app && !SCROLL.typing() && !(vv && Math.abs(vv.scale - 1) > 0.01) && (window.scrollY || window.scrollX)) window.scrollTo(0, 0);
  },
  init() {
    if (!SCROLL.box() || !window.matchMedia || !matchMedia('(pointer:coarse)').matches) return;
    SCROLL.app = true; document.documentElement.classList.add('app');
    const later = () => [0, 100, 400, 900].forEach(ms => setTimeout(SCROLL.settle, ms));
    document.addEventListener('focusout', later); window.addEventListener('scroll', later, { passive: true });
    ['resize', 'orientationchange', 'pageshow'].forEach(ev => window.addEventListener(ev, later));
  },
};
/* While pinch-zoomed, the bottom bar stays at the bottom of what you see at its normal size. Not zoomed: never touched. */
const NAVPIN = {
  /* pure: vv = visual viewport, layH = height of the frame */
  calc({ vv, layH }) {
    const s = vv.scale || 1, r = n => Math.round(n * 100) / 100;
    if (Math.abs(s - 1) <= 0.01) return null;
    return { x: r(vv.offsetLeft), y: r(vv.offsetTop + vv.height - layH), k: 1 / s, w: vv.width * s };
  },
  init() {
    const vv = window.visualViewport, nav = document.querySelector('nav.bottom'); if (!vv || !nav) return;
    let raf = 0, on = false;
    const pin = () => { raf = 0;
      const n = NAVPIN.calc({ vv, layH: SCROLL.app ? document.body.clientHeight : document.documentElement.clientHeight });
      if (!n && !on) return;
      on = !!n;
      nav.style.transformOrigin = n ? '0 100%' : ''; nav.style.transform = n ? `translate(${n.x}px, ${n.y}px) scale(${n.k})` : '';
      nav.style.width = n ? n.w + 'px' : ''; nav.style.right = n ? 'auto' : '';
    };
    const req = () => { if (!raf) raf = requestAnimationFrame(pin); };
    vv.addEventListener('resize', req); vv.addEventListener('scroll', req); window.addEventListener('orientationchange', () => setTimeout(pin, 300));
    pin();
  },
};
if (typeof document !== 'undefined' && document.querySelector) { SCROLL.init(); NAVPIN.init(); }
