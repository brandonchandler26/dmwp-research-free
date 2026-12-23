/* Keeps the bottom bar and the header on the edges of what you can actually see.
   iOS places position:fixed / sticky against the "layout viewport". After the keyboard closes, on a fold/rotate, or while zoomed,
   that can stay out of step with the visible screen, so the bar floats mid-page over the data and the header is gone.
   Hidden zero-height markers show where iOS really puts "top" and "bottom"; the bars are moved by the difference.
   When the two agree (the normal case) nothing is touched. */
const NAVPIN = {
  /* pure: vv = visual viewport, top/bottom = where the markers landed, layH = layout height, typing = a text box has focus */
  calc({ vv, top, bottom, layH, typing }) {
    const s = vv.scale || 1, zoomed = Math.abs(s - 1) > 0.01;
    if (!zoomed && typing && vv.height < layH - 120) return { kb: true, nav: null, hdr: null };   // keyboard is up: leave the bars alone
    const dy = vv.offsetTop + vv.height - bottom, dt = vv.offsetTop - top, r = n => Math.round(n * 100) / 100;
    if (zoomed) return { nav: { x: r(vv.offsetLeft), y: r(dy), k: 1 / s, w: vv.width * s }, hdr: null };
    return { nav: Math.abs(dy) > 1 ? { x: 0, y: r(dy), k: 1, w: 0 } : null, hdr: Math.abs(dt) > 1 ? r(dt) : null };
  },
  typing() { const a = document.activeElement; return !!a && (a.isContentEditable || a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|file|range|color)$/.test(a.type))); },
  init() {
    const vv = window.visualViewport, nav = document.querySelector('nav.bottom'), hdr = document.querySelector('header.top');
    if (!vv || !nav || !hdr) return;
    const mk = edge => { const i = document.createElement('i'); i.setAttribute('aria-hidden', 'true'); i.className = 'noprint'; i.style.cssText = `position:fixed;left:0;${edge}:0;width:1px;height:0;visibility:hidden;pointer-events:none`; document.body.appendChild(i); return i; };
    const mT = mk('top'), mB = mk('bottom');
    let raf = 0, timers = [], on = false;
    const pin = () => { raf = 0;
      const root = document.documentElement;
      const c = NAVPIN.calc({ vv, top: mT.getBoundingClientRect().top, bottom: mB.getBoundingClientRect().bottom, layH: root.clientHeight, typing: NAVPIN.typing() });
      if (!c.nav && c.hdr == null && !on) return;
      on = !!c.nav || c.hdr != null;
      const n = c.nav;
      nav.style.transformOrigin = n ? '0 100%' : ''; nav.style.transform = n ? `translate(${n.x}px, ${n.y}px) scale(${n.k})` : '';
      nav.style.width = n && n.w ? n.w + 'px' : ''; nav.style.right = n && n.w ? 'auto' : '';
      hdr.style.transform = c.hdr != null ? `translateY(${c.hdr}px)` : '';
    };
    const req = () => { if (!raf) raf = requestAnimationFrame(pin); };
    // iOS finishes keyboard, fold and rotate animations without a final event, so look again until it has settled
    const settle = () => { timers.forEach(clearTimeout); timers = [60, 200, 400, 800, 1500].map(ms => setTimeout(pin, ms)); req(); };
    vv.addEventListener('resize', settle); vv.addEventListener('scroll', req);
    window.addEventListener('scroll', req, { passive: true }); document.addEventListener('touchend', settle, { passive: true });
    ['resize', 'orientationchange', 'pageshow', 'hashchange'].forEach(ev => window.addEventListener(ev, settle));
    ['focusin', 'focusout', 'visibilitychange'].forEach(ev => document.addEventListener(ev, settle));
    settle();
  },
};
if (typeof document !== 'undefined' && document.querySelector) NAVPIN.init();
