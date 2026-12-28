/* ===== Hand-rolled canvas chart (no libraries, works offline) =====
cfg = {
  x: [labels],                      // dates 'YYYY-MM-DD' or epoch seconds (intraday)
  intraday: bool, pct: bool,        // pct: plot % change from first visible point
  series: [{name, y, o,h,l,c, type:'candle'|'line'|'area', color}],
  overlays: [{name, y, color, dash, width}], bands: [{up, lo, color}],
  vol: {v, up:[bool]}, panes: [{kind:'rsi', y} | {kind:'macd', macd, signal, hist} | {kind:'dd', y}],
  yfmt: v => string
}
*/
function cssv(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
/* lowest and highest price a chart has to show. Candles and OHLC bars need their highs and lows, not just closes
   (Dec 27, 2026: OHLC bars were scaled on closes, so highs ran off the top). fit = ignore averages and bands. */
function priceRange(S, O, B, fit) {
  let mn = Infinity, mx = -Infinity;
  const scan = a => a && a.forEach(v => { if (v !== null && v !== undefined && isFinite(v)) { if (v < mn) mn = v; if (v > mx) mx = v; } });
  S.forEach(s => { if ((s.type === 'candle' || s.type === 'ohlc') && s.h) { scan(s.h); scan(s.l); } else scan(s.y); });
  if (!fit) { O.forEach(o => scan(o.y)); B.forEach(b => { scan(b.up); scan(b.lo); }); }
  return [mn, mx];
}
class Chart {
  constructor(el) {
    this.el = el; el.__chart = this; el.classList.add('chartbox', 'chartcard');   // __chart: lets "Ask about this page" read the series behind the drawing   // every chart draws on the white chart card, in either theme
    el.innerHTML = '<div class="tip"></div><div class="cv"><canvas></canvas><canvas></canvas></div>';
    [this.cb, this.co] = el.querySelectorAll('canvas'); this.tip = el.querySelector('.tip'); this.cv = el.querySelector('.cv');
    /* Measure a move between two dates (like Apple Stocks):
       mouse: click and drag, release to keep the result · touch: press and hold ~⅓s, then slide · or two fingers.
       The result stays on screen until the next tap/click. */
    const co = this.co; co.style.touchAction = 'pan-y';
    const pos = e => { const r = co.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const idxAt = x => { const L = this.L; return L ? Math.max(0, Math.min(L.n - 1, Math.floor((x - L.padL) / L.step))) : 0; };
    const pts = new Map(); let down = null, mode = null, lp = null;
    const two = () => { const [p1, p2] = [...pts.values()]; this.M = { a: idxAt(p1.x), b: idxAt(p2.x) }; this.cross(null); };
    co.addEventListener('pointerdown', e => {
      const p = pos(e); pts.set(e.pointerId, p);
      if (pts.size === 2) { clearTimeout(lp); mode = 'measure'; two(); return; }
      this.M = null; down = { ...p, touch: e.pointerType !== 'mouse' }; mode = null;
      if (e.pointerType === 'mouse') co.setPointerCapture(e.pointerId);
      this.cross(p.x, p.y);
      if (down.touch) lp = setTimeout(() => { mode = 'measure'; this.M = { a: idxAt(down.x), b: idxAt(down.x) }; try { navigator.vibrate && navigator.vibrate(8); } catch (x) { } this.cross(null); }, 320);
    });
    co.addEventListener('pointermove', e => {
      const p = pos(e); if (pts.has(e.pointerId)) pts.set(e.pointerId, p);
      if (this.M && this.M.done) return;   // finished measurement stays put until the next tap/click
      if (pts.size === 2 && mode === 'measure') { two(); return; }
      if (mode === 'measure' && this.M) { e.preventDefault(); this.M.b = idxAt(p.x); this.cross(null); return; }
      if (down && !down.touch && e.buttons === 1 && Math.abs(p.x - down.x) > 4) { mode = 'measure'; this.M = { a: idxAt(down.x), b: idxAt(p.x) }; this.cross(null); return; }
      if (down && down.touch && Math.hypot(p.x - down.x, p.y - down.y) > 8) clearTimeout(lp);   // a scrub, not a hold
      this.cross(p.x, p.y);
    });
    const end = e => { pts.delete(e.pointerId); clearTimeout(lp); if (this.M && mode === 'measure') { this.M.done = true; if (this.M.a === this.M.b) this.M = null; this.cross(null); } if (!pts.size) { mode = null; down = null; } };
    co.addEventListener('pointerup', end); co.addEventListener('pointercancel', end);
    co.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && !this.M) this.cross(null); });
    co.addEventListener('contextmenu', e => e.preventDefault());
    this.ro = new ResizeObserver(() => this.cfg && this.draw()); this.ro.observe(this.cv);
    // full-screen toggle on every chart
    const fb = document.createElement('button'); fb.className = 'fsbtn'; fb.type = 'button'; fb.title = 'Full screen'; fb.setAttribute('aria-label', 'Full screen'); fb.innerHTML = '⤢';
    fb.onclick = e => { e.stopPropagation(); this.fullscreen(!this.fs); };
    this.cv.appendChild(fb); this.fb = fb;
  }
  /* Full screen: the chart's card (controls, legend and chart) fills the screen.
     Uses the browser's real full-screen mode where available (desktop, iPad) and a full-window overlay on iPhone. */
  fullscreen(on) {
    const box = this.el.closest('.chartcard, .pcbox') || this.el;
    if (on === !!this.fs) return;
    this.fs = on;
    if (on) {
      this._h = this.el.style.height; this._box = box;
      box.classList.add('fs-on'); document.body.classList.add('fs-lock');
      this.fb.innerHTML = '✕'; this.fb.title = 'Exit full screen'; this.fb.classList.add('on');
      const fit = () => { if (!this.fs) return; const top = this.el.getBoundingClientRect().top - box.getBoundingClientRect().top; this.el.style.height = Math.max(240, box.clientHeight - top - 12) + 'px'; };
      this._fit = fit; this._key = e => { if (e.key === 'Escape') this.fullscreen(false); };
      this._fsc = () => { if (!document.fullscreenElement && !document.webkitFullscreenElement && this.fs) this.fullscreen(false); };
      addEventListener('resize', fit); addEventListener('orientationchange', fit); addEventListener('keydown', this._key);
      document.addEventListener('fullscreenchange', this._fsc); document.addEventListener('webkitfullscreenchange', this._fsc);
      const req = box.requestFullscreen || box.webkitRequestFullscreen;
      try { const p = req && req.call(box); if (p && p.catch) p.catch(() => { }); } catch (e) { }
      requestAnimationFrame(() => { fit(); setTimeout(fit, 250); });
    } else {
      const box2 = this._box || box;
      box2.classList.remove('fs-on'); document.body.classList.remove('fs-lock');
      this.fb.innerHTML = '⤢'; this.fb.title = 'Full screen'; this.fb.classList.remove('on');
      this.el.style.height = this._h || '';
      removeEventListener('resize', this._fit); removeEventListener('orientationchange', this._fit); removeEventListener('keydown', this._key);
      document.removeEventListener('fullscreenchange', this._fsc); document.removeEventListener('webkitfullscreenchange', this._fsc);
      if (document.fullscreenElement || document.webkitFullscreenElement) { try { (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch (e) { } }
    }
  }
  set(cfg) {
    if (this.fb) this.fb.style.display = cfg && cfg.fixed ? 'none' : ''; this.tip.style.display = cfg && cfg.fixed ? 'none' : ''; this.cfg = Object.assign({ bg: '#FFFFFF' }, cfg); this.M = null; this.draw(); }
  draw() {
    const cssv = n => getComputedStyle(this.el).getPropertyValue(n).trim();
    const cfg = this.cfg, el = this.el, dpr = window.devicePixelRatio || 1;
    const W = this.cv.clientWidth, H = this.cv.clientHeight; if (!W || !H) return;
    for (const c of [this.cb, this.co]) { c.width = W * dpr; c.height = H * dpr; c.style.width = W + 'px'; c.style.height = H + 'px'; c.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0); }
    const g = this.cb.getContext('2d');
    const col = { ink: cssv('--ink'), muted: cssv('--muted'), grid: cssv('--grid'), up: (cfg.colors && cfg.colors.up) || cssv('--up'), down: (cfg.colors && cfg.colors.down) || cssv('--down'), line: cssv('--line'), panel: cssv('--panel') };
    const n = cfg.x.length;
    const panes = cfg.panes || [];
    const axisH = 20, padL = 6, padT = 10;
    // right margin: wide enough for the last-price tag (28,122.75 needs more than the usual 58px)
    let padR = 58;
    if (!cfg.pct && !cfg.endLabels) { g.font = '11px ' + cssv('--mono'); cfg.series.forEach(s => { const lv = lastVal(s.y || s.c); if (lv === null || !isFinite(lv)) return; const tx = cfg.yfmt ? cfg.yfmt(lv) : Math.abs(lv) >= 1e5 ? fmt.big(lv) : lv.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); padR = Math.max(padR, Math.ceil(g.measureText(tx).width) + 14); }); }
    const subH = panes.length ? Math.min(110, Math.max(70, H * 0.2)) : 0;
    const mainH = H - axisH - padT - subH * panes.length;
    const plotW = W - padL - padR, step = plotW / Math.max(1, n);
    const X = i => padL + step * (i + 0.5);
    // transform for pct mode
    // % mode: linear plots % change; log plots growth ratios (labels still read as %)
    const logPct = cfg.log && cfg.pct;
    const tf = (arr) => {
      if (!cfg.pct || !arr) return arr;
      const b = cfg.pctBase || arr.find(v => v !== null && v !== undefined); return arr.map(v => v === null || v === undefined ? null : logPct ? v / b : (v / b - 1) * 100);
    };
    const asPct = v => logPct ? (v - 1) * 100 : v;
    const S = cfg.series.map(s => ({ ...s, y: tf(s.y || s.c), o: cfg.pct ? null : s.o, h: cfg.pct ? null : s.h, l: cfg.pct ? null : s.l, c: cfg.pct ? null : s.c }));
    const O = (cfg.overlays || []).map(o => ({ ...o, y: cfg.pct ? tf(o.y) : o.y }));
    const B = cfg.pct ? [] : (cfg.bands || []);
    let [mn, mx] = priceRange(S, O, B, cfg.fitPrice);
    if (!isFinite(mn)) { mn = 0; mx = 1; }
    const pad = (mx - mn) * 0.06 || Math.abs(mx) * 0.02 || 1; mn -= pad; mx += pad;
    const volH = cfg.vol ? mainH * 0.18 : 0, volGap = cfg.fitPrice ? volH + 4 : volH * 0.6;   // close-ups keep the price bars clear of the volume bars
    const useLog = cfg.log && mn + pad > 0;
    if (useLog) { const a = Math.log(mn + pad), b = Math.log(mx - pad), p2 = (b - a) * 0.06 || 0.02; mn = Math.exp(a - p2); mx = Math.exp(b + p2); }
    const lmn = Math.log(Math.max(mn, 1e-9)), lmx = Math.log(mx);
    const Y = useLog ? (v => padT + (lmx - Math.log(v)) / (lmx - lmn) * (mainH - (cfg.vol ? volGap : 0))) : (v => padT + (mx - v) / (mx - mn) * (mainH - (cfg.vol ? volGap : 0)));
    this.L = { n, X, Y, step, padL, padR, padT, mainH, W, H, axisH, subH, mn, mx, plotW, S, O, panes, asPct };
    g.clearRect(0, 0, W, H);
    if (cfg.bg) { g.fillStyle = cfg.bg; g.fillRect(0, 0, W, H); }
    g.font = '11px ' + cssv('--mono'); g.textBaseline = 'middle';
    // grid + y labels
    // dense, readable y labels: aim for one every ~30px; on log scale use round linear steps when the range is
    // narrow (looks like Koyfin/Yahoo) and 1-2-5 style steps when it spans multiples, then drop any that crowd together
    const plotH = mainH - (cfg.vol ? volGap : 0), want = Math.max(5, Math.floor(plotH / 24));
    let ticks = logPct ? niceTicks((mn - 1) * 100, (mx - 1) * 100, want).map(p => 1 + p / 100).filter(r => r > 0)
      : useLog ? (mx / mn < 3 ? niceTicks(mn, mx, want) : logTicks(mn, mx, want)) : niceTicks(mn, mx, want);
    { const kept = []; let lastY = Infinity; ticks.slice().sort((a, b) => a - b).forEach(t => { const y = Y(t); if (lastY - y >= 16) { kept.push(t); lastY = y; } }); ticks = kept; }
    const stepV = ticks.length > 1 ? Math.min(...ticks.slice(1).map((t, i) => t - ticks[i])) : mx - mn;
    const dec = stepV >= 1 ? 0 : stepV >= 0.1 ? (Math.abs(stepV * 10 - Math.round(stepV * 10)) < 1e-6 ? 1 : 2) : stepV >= 0.01 ? 2 : 3;
    const pctSpan = Math.abs(asPct(mx) - asPct(mn));
    const yf = cfg.yfmt || (v => cfg.pct ? (asPct(v) > 0 ? '+' : '') + asPct(v).toFixed(pctSpan < 5 ? 1 : 0) + '%' : Math.abs(v) >= 1e5 ? fmt.big(v) : v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }));
    g.strokeStyle = col.grid; g.fillStyle = col.muted; g.lineWidth = 1;
    const tagYs = cfg.pct ? [] : S.map(s => lastVal(s.y)).filter(v => v !== null && v > 0 || (!useLog && v !== null)).map(v => Y(v));
    ticks.forEach(t => { const y = Y(t); if (y < padT || y > padT + mainH) return; g.beginPath(); g.moveTo(padL, y); g.lineTo(W - padR, y); g.stroke(); if (!tagYs.some(ty => Math.abs(ty - y) < 13)) g.fillText(yf(t), W - padR + 6, y); });
    if (cfg.pct) { const z = Y(logPct ? 1 : 0); g.strokeStyle = col.muted; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(padL, z); g.lineTo(W - padR, z); g.stroke(); g.setLineDash([]); }
    // x labels
    const xl = Math.min(cfg.fitPrice ? n : Infinity, Math.max(2, Math.floor(plotW / 90))); const xs = n / xl;
    g.fillStyle = col.muted; g.textAlign = 'center';
    for (let k = 0; k < xl; k++) { const i = Math.min(n - 1, Math.round(xs * k + xs / 2)); g.fillText(xLabel(cfg.x[i], cfg, n), X(i), H - axisH / 2); }
    g.textAlign = 'left';
    // volume
    if (cfg.vol) {
      const vmax = Math.max(...cfg.vol.v.filter(isFinite), 1); const base = padT + mainH;
      for (let i = 0; i < n; i++) { const v = cfg.vol.v[i]; if (!v) continue; const h = v / vmax * volH; g.fillStyle = cfg.vol.up[i] ? col.up : col.down; g.globalAlpha = 0.28; g.fillRect(X(i) - Math.max(0.5, step * 0.35), base - h, Math.max(1, step * 0.7), h); }
      g.globalAlpha = 1;
    }
    // vertical event markers: cfg.marks = [{i, label, color}]
    (cfg.marks || []).forEach(mk => { if (!(mk.i >= 0 && mk.i < n)) return; const x = Math.round(X(mk.i)) + 0.5; g.strokeStyle = mk.color || col.muted; g.globalAlpha = 0.55; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(x, padT); g.lineTo(x, padT + mainH); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
      if (mk.label) { g.font = '600 10px ' + cssv('--sans'); const tw = g.measureText(mk.label).width + 8; g.fillStyle = mk.color || col.muted; g.fillRect(x - tw / 2, padT, tw, 15); g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(mk.label, x, padT + 8); g.textAlign = 'left'; g.font = '11px ' + cssv('--mono'); } });
    // fitPrice: the scale follows the candles only, so averages and bands are clipped to the price area
    const clip = f => { if (!cfg.fitPrice) return f(); g.save(); g.beginPath(); g.rect(padL, padT, plotW, mainH); g.clip(); f(); g.restore(); };
    // bands
    clip(() => B.forEach(b => {
      g.fillStyle = b.color; g.globalAlpha = 0.08; g.beginPath(); let started = false;
      for (let i = 0; i < n; i++) if (b.up[i] !== null) { started ? g.lineTo(X(i), Y(b.up[i])) : g.moveTo(X(i), Y(b.up[i])); started = true; }
      for (let i = n - 1; i >= 0; i--) if (b.lo[i] !== null) g.lineTo(X(i), Y(b.lo[i]));
      g.closePath(); g.fill(); g.globalAlpha = 1;
      line(g, b.up, X, Y, b.color, 1, [4, 3]); line(g, b.lo, X, Y, b.color, 1, [4, 3]);
    }));
    // series
    S.forEach((s, si) => {
      const c = s.color || cssv('--c' + (si + 1));
      if (s.type === 'ohlc' && s.o) {
        // Koyfin-style OHLC bars: high-low line, open tick left, close tick right
        const tk = Math.max(1.5, Math.min(5, step * 0.35));
        g.lineWidth = step > 4 ? 1.4 : 1;
        for (let i = 0; i < n; i++) {
          if (s.c[i] === null) continue; const up = s.c[i] >= s.o[i]; g.strokeStyle = up ? col.up : col.down; const xx = Math.round(X(i)) + 0.5;
          g.beginPath(); g.moveTo(xx, Y(s.h[i])); g.lineTo(xx, Y(s.l[i]));
          g.moveTo(xx - tk, Y(s.o[i])); g.lineTo(xx, Y(s.o[i])); g.moveTo(xx, Y(s.c[i])); g.lineTo(xx + tk, Y(s.c[i])); g.stroke();
        }
        g.lineWidth = 1;
      } else if (s.type === 'candle' && s.o && n <= plotW / 1.6) {
        const bw = Math.min(cfg.maxBody || Infinity, Math.max(1, step * 0.62)); if (cfg.maxBody) g.lineWidth = 1.6;
        for (let i = 0; i < n; i++) {
          if (s.c[i] === null) continue; const up = s.c[i] >= s.o[i]; g.strokeStyle = g.fillStyle = up ? col.up : col.down;
          g.beginPath(); g.moveTo(X(i), Y(s.h[i])); g.lineTo(X(i), Y(s.l[i])); g.stroke();
          const y1 = Y(Math.max(s.o[i], s.c[i])), y2 = Y(Math.min(s.o[i], s.c[i])); g.fillRect(X(i) - bw / 2, y1, bw, Math.max(1, y2 - y1));
        }
        g.lineWidth = 1;
      } else if (s.type === 'area' || (s.type === 'candle')) {
        const grd = g.createLinearGradient(0, padT, 0, padT + mainH); grd.addColorStop(0, hexA(c, .22)); grd.addColorStop(1, hexA(c, 0));
        g.beginPath(); let f = -1, last = -1;
        for (let i = 0; i < n; i++) if (s.y[i] !== null) { if (f < 0) { g.moveTo(X(i), Y(s.y[i])); f = i; } else g.lineTo(X(i), Y(s.y[i])); last = i; }
        const base = cfg.zero && !useLog ? Y(0) : padT + mainH;
        if (f >= 0) { g.lineTo(X(last), base); g.lineTo(X(f), base); g.closePath(); g.fillStyle = cfg.zero ? hexA(c, .30) : grd; g.fill(); }
        line(g, s.y, X, Y, c, 1.6);
      } else if (Number.isFinite(s.dashFrom)) {
        // solid up to dashFrom (e.g. while a model version was live), dashed after (the road not taken)
        const k = s.dashFrom, w = s.width || 1.5;
        line(g, s.y.map((v, i) => i <= k ? v : null), X, Y, c, w); line(g, s.y.map((v, i) => i >= k ? v : null), X, Y, c, w, s.dash || [5, 4]);
      } else line(g, s.y, X, Y, c, s.width || (si === 0 ? 1.8 : 1.5), s.dash);
    });
    clip(() => O.forEach(o => line(g, o.y, X, Y, o.color, o.width || 1.3, o.dash)));
    // last value tags
    if (cfg.zero && !useLog && mn < 0 && mx > 0) { g.strokeStyle = col.muted; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(padL, Y(0)); g.lineTo(W - padR, Y(0)); g.stroke(); g.setLineDash([]); }
    const valTxt = lv => cfg.pct || cfg.yfmt ? yf(lv) : (Math.abs(lv) >= 1e5 ? fmt.big(lv) : lv.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
    if (cfg.endLabels) {
      // name + value tags pinned to the right edge (Koyfin style), nudged apart so they never overlap
      const tags = S.map((s, si) => { const lv = lastVal(s.y); return lv === null ? null : { y: Y(lv), txt: `${s.name.length > 26 ? s.name.slice(0, 25) + '…' : s.name}  ${cfg.pct ? (asPct(lv) > 0 ? '+' : '') + asPct(lv).toFixed(2) + '%' : valTxt(lv)}`, c: s.color || cssv('--c' + (si + 1)) }; }).filter(Boolean).sort((a, b) => a.y - b.y);
      for (let k = 1; k < tags.length; k++) if (tags[k].y - tags[k - 1].y < 19) tags[k].y = tags[k - 1].y + 19;
      g.font = '600 11px ' + cssv('--sans'); g.textBaseline = 'middle';
      tags.forEach(t => { const w = g.measureText(t.txt).width + 12; g.fillStyle = t.c; g.fillRect(W - w - 1, t.y - 9, w, 18); g.fillStyle = '#fff'; g.fillText(t.txt, W - w + 5, t.y); });
      g.font = '11px ' + cssv('--mono');
    } else S.forEach((s, si) => { const lv = lastVal(s.y); if (lv === null) return; tag(g, W - padR, Y(lv), valTxt(lv), s.color || cssv('--c' + (si + 1)), '#fff'); });
    // sub panes
    panes.forEach((p, pi) => {
      const top = padT + mainH + pi * subH + 6, h = subH - 10;
      g.strokeStyle = col.line; g.beginPath(); g.moveTo(padL, top - 3); g.lineTo(W - padR, top - 3); g.stroke();
      let a, b2;
      if (p.kind === 'rsi') { a = 0; b2 = 100; }
      else if (p.kind === 'dd') { a = Math.min(...p.y.filter(v => v !== null), -0.01); b2 = 0; }
      else { const vals = [...p.macd, ...p.signal, ...p.hist].filter(v => v !== null && isFinite(v)); const m = Math.max(...vals.map(Math.abs), 1e-9); a = -m * 1.1; b2 = m * 1.1; }
      const PY = v => top + (b2 - v) / (b2 - a) * h;
      p._PY = PY; p._top = top; p._h = h;
      g.fillStyle = col.muted; g.fillText(p.kind === 'rsi' ? 'RSI 14' : p.kind === 'dd' ? 'Drawdown' : 'MACD 12,26,9', padL + 4, top + 7);
      if (p.kind === 'rsi') {
        [30, 70].forEach(lv => { g.strokeStyle = col.grid; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(padL, PY(lv)); g.lineTo(W - padR, PY(lv)); g.stroke(); g.setLineDash([]); g.fillStyle = col.muted; g.fillText(lv, W - padR + 6, PY(lv)); });
        line(g, p.y, X, PY, p.color || cssv('--c5') || '#7A5AA6', 1.4);
      } else if (p.kind === 'dd') {
        g.fillStyle = hexA(p.color || col.down, .25); g.beginPath(); g.moveTo(X(0), PY(0));
        for (let i = 0; i < n; i++) if (p.y[i] !== null) g.lineTo(X(i), PY(p.y[i])); g.lineTo(X(n - 1), PY(0)); g.closePath(); g.fill();
        if (p.y2) line(g, p.y2, X, PY, p.color2 || cssv('--c2'), 1.2, [4, 3]);
        g.fillStyle = col.muted; g.fillText((a * 100).toFixed(0) + '%', W - padR + 6, PY(a) - 6);
      } else {
        for (let i = 0; i < n; i++) { const v = p.hist[i]; if (v === null) continue; g.fillStyle = v >= 0 ? hexA(col.up, .5) : hexA(col.down, .5); const y0 = PY(0), y1 = PY(v); g.fillRect(X(i) - Math.max(.5, step * .35), Math.min(y0, y1), Math.max(1, step * .7), Math.abs(y1 - y0)); }
        line(g, p.macd, X, PY, (p.colors && p.colors[0]) || cssv('--c1'), 1.3); line(g, p.signal, X, PY, (p.colors && p.colors[1]) || cssv('--c2'), 1.3);
      }
    });
    this.cross(null);
  }
  cross(px, py) {
    const cssv = n => getComputedStyle(this.el).getPropertyValue(n).trim();
    const L = this.L, cfg = this.cfg; if (!L) return;
    if (cfg.fixed) { px = null; this.M = null; }   // report charts: readout always shows the ending values, no crosshair
    const g = this.co.getContext('2d'); g.clearRect(0, 0, L.W, L.H);
    // last bar with data (1D charts carry blank slots out to the close; never point the readout at an empty one)
    let lastReal = L.n - 1; { const y0 = L.S && L.S[0] && L.S[0].y; if (y0) while (lastReal > 0 && (y0[lastReal] === null || y0[lastReal] === undefined)) lastReal--; }
    let i = lastReal;
    if (px !== null && px !== undefined) {
      i = Math.max(0, Math.min(lastReal, Math.floor((px - L.padL) / L.step)));
      const x = L.X(i);
      g.strokeStyle = cssv('--muted'); g.globalAlpha = .6; g.setLineDash([3, 3]);
      g.beginPath(); g.moveTo(x, L.padT); g.lineTo(x, L.H - L.axisH); g.stroke();
      if (py > L.padT && py < L.padT + L.mainH) { g.beginPath(); g.moveTo(L.padL, py); g.lineTo(L.W - L.padR, py); g.stroke(); }
      g.setLineDash([]); g.globalAlpha = 1;
      g.font = '11px ' + cssv('--mono'); g.textBaseline = 'middle';
      const lab = xLabel(cfg.x[i], cfg, L.n, true); const tw = g.measureText(lab).width + 10;
      g.fillStyle = cssv('--navy'); g.fillRect(Math.min(L.W - L.padR - tw, Math.max(0, x - tw / 2)), L.H - L.axisH + 1, tw, L.axisH - 2);
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(lab, Math.min(L.W - L.padR - tw / 2, Math.max(tw / 2, x)), L.H - L.axisH / 2); g.textAlign = 'left';
      L.S.forEach((s, si) => { const v = s.y[i]; if (v === null || v === undefined) return; g.fillStyle = s.color || cssv('--c' + (si + 1)); g.beginPath(); g.arc(x, L.Y(v), 3.5, 0, 7); g.fill(); });
    }
    if (this.M) return this.measure(g);
    // tooltip / legend
    const parts = [];
    const lbl = xLabel(cfg.x[i], cfg, L.n, true);
    parts.push(cfg.fixed ? `<b>Ending value · ${esc(lbl)}</b>` : `<b>${esc(lbl)}</b>`);
    cfg.series.forEach((s, si) => {
      const c = s.color || cssv('--c' + (si + 1));
      if (!cfg.pct && s.o && s.c[i] !== null && si === 0) parts.push(`<span style="color:${c}">●</span> ${esc(s.name)} O ${fmt.p(s.o[i])} H ${fmt.p(s.h[i])} L ${fmt.p(s.l[i])} C <b>${fmt.p(s.c[i])}</b>`);
      else { let v = L.S[si].y[i]; if (cfg.pct && v !== null && v !== undefined) v = L.asPct(v); parts.push(`<span style="color:${c}">●</span> ${esc(s.name)} <b>${v === null || v === undefined ? '—' : cfg.pct ? (v > 0 ? '+' : '') + v.toFixed(2) + '%' : cfg.tipfmt ? cfg.tipfmt(v) : fmt.p(v)}</b>`); }
    });
    (cfg.overlays || []).forEach((o, k) => { const v = L.O[k].y[i]; if (v !== null && v !== undefined) parts.push(`<span style="color:${o.color}">—</span> ${esc(o.name)} ${cfg.pct ? L.asPct(v).toFixed(2) + '%' : fmt.p(v)}`); });
    if (cfg.vol && cfg.vol.v[i]) parts.push(`Vol ${fmt.vol(cfg.vol.v[i])}`);
    (cfg.panes || []).forEach(p => {
      if (p.kind === 'rsi' && p.y[i] !== null) parts.push(`RSI ${p.y[i].toFixed(1)}`);
      if (p.kind === 'macd' && p.macd[i] !== null) parts.push(`MACD ${p.macd[i].toFixed(2)} / ${p.signal[i] !== null ? p.signal[i].toFixed(2) : '—'}`);
      if (p.kind === 'dd' && p.y[i] !== null) parts.push(`DD ${(p.y[i] * 100).toFixed(1)}%`);
    });
    this.tip.innerHTML = parts.join(' &nbsp; '); this.tip.classList.remove('meas');
  }
  measure(g) {
    const cssv = n => getComputedStyle(this.el).getPropertyValue(n).trim();
    const L = this.L, cfg = this.cfg; let a = Math.min(this.M.a, this.M.b), b = Math.max(this.M.a, this.M.b);
    const xa = L.X(a), xb = L.X(b), top = L.padT, bot = L.H - L.axisH;
    const raw = (s, k) => (k === 'tr' ? s.mt : s.mp) || s.y || s.c;
    const m0 = raw(cfg.series[0], 'p'), up = m0 && m0[b] >= m0[a];
    const tone = up ? (cfg.colors && cfg.colors.up) || cssv('--up') : (cfg.colors && cfg.colors.down) || cssv('--down');
    g.fillStyle = hexA(tone, .10); g.fillRect(xa, top, xb - xa, bot - top);
    g.strokeStyle = tone; g.lineWidth = 1.2; [xa, xb].forEach(x => { g.beginPath(); g.moveTo(x, top); g.lineTo(x, bot); g.stroke(); });
    L.S.forEach((s, si) => [a, b].forEach(i => { const v = s.y[i]; if (v === null || v === undefined) return; g.fillStyle = s.color || cssv('--c' + (si + 1)); g.beginPath(); g.arc(L.X(i), L.Y(v), 4, 0, 7); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke(); }));
    // date tags on the axis
    g.font = '11px ' + cssv('--mono'); g.textBaseline = 'middle'; g.textAlign = 'center';
    [[a, xa], [b, xb]].forEach(([i, x]) => { const lab = xLabel(cfg.x[i], cfg, L.n, true).replace('Week of ', ''); const tw = g.measureText(lab).width + 10; const cx = Math.min(L.W - L.padR - tw / 2, Math.max(tw / 2, x)); g.fillStyle = tone; g.fillRect(cx - tw / 2, bot + 1, tw, L.axisH - 2); g.fillStyle = '#fff'; g.fillText(lab, cx, bot + L.axisH / 2); });
    g.textAlign = 'left';
    const pctS = v => (v > 0 ? '+' : '') + (v * 100).toFixed(2) + '%';
    const d0 = xLabel(cfg.x[a], cfg, L.n, true).replace('Week of ', ''), d1 = xLabel(cfg.x[b], cfg, L.n, true).replace('Week of ', '');
    const days = cfg.intraday ? null : Math.round((Date.parse(cfg.x[b]) - Date.parse(cfg.x[a])) / 864e5);
    const rows = cfg.series.map((s, si) => {
      const c = s.color || cssv('--c' + (si + 1)); const p = raw(s, 'p'), t = s.mt;
      if (!p || p[a] === null || p[b] === null || p[a] === undefined || p[b] === undefined) return '';
      const pr = p[b] / p[a] - 1, tr = t && t[a] && t[b] ? t[b] / t[a] - 1 : null;
      const yrs = days ? days / 365.25 : 0;
      const ann = yrs > 1.05 ? ` <span class="muted">(${pctS(Math.pow(1 + (tr ?? pr), 1 / yrs) - 1)}/yr)</span>` : '';
      const dollars = si === 0 && s.mp ? `<b class="${pr >= 0 ? 'up' : 'down'}">${pr >= 0 ? '+' : ''}${fmt.p(p[b] - p[a])}</b> ` : '';
      return `<span style="color:${c}">●</span> ${esc(s.name)} ${dollars}<b class="${pr >= 0 ? 'up' : 'down'}">${pctS(pr)}</b> <span class="muted">${s.mpLabel || (s.mp ? 'price' : 'change')}</span>${tr !== null && Math.abs(tr - pr) > 5e-5 ? ` · <b class="${tr >= 0 ? 'up' : 'down'}">${pctS(tr)}</b> <span class="muted">total return</span>` : ''}${ann}`;
    }).filter(Boolean);
    this.tip.innerHTML = `<b>${esc(d0)} → ${esc(d1)}</b>${days ? ` <span class="muted">(${days} days)</span>` : ''} &nbsp; ${rows.join(' &nbsp;&nbsp; ')} <span class="muted tiny">· tap chart to clear</span>`;
    this.tip.classList.add('meas');
  }
}
function line(g, a, X, Y, color, w = 1.4, dash) {
  if (!a) return; g.strokeStyle = color; g.lineWidth = w; g.setLineDash(dash || []); g.beginPath(); let pen = false;
  for (let i = 0; i < a.length; i++) { const v = a[i]; if (v === null || v === undefined || !isFinite(v)) { pen = false; continue; } pen ? g.lineTo(X(i), Y(v)) : g.moveTo(X(i), Y(v)); pen = true; }
  g.stroke(); g.setLineDash([]); g.lineWidth = 1;
}
function lastVal(a) { if (!a) return null; for (let i = a.length - 1; i >= 0; i--) if (a[i] !== null && a[i] !== undefined) return a[i]; return null; }
function tag(g, x, y, text, bg, fg) { const w = g.measureText(text).width + 10; g.fillStyle = bg; g.fillRect(x + 2, y - 9, w, 18); g.fillStyle = fg; g.fillText(text, x + 7, y); }
function hexA(c, a) {
  c = c.trim(); if (c.startsWith('#')) { let h = c.slice(1); if (h.length === 3) h = h.split('').map(x => x + x).join(''); const n = parseInt(h, 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; }
  return c.replace('rgb(', 'rgba(').replace(')', `,${a})`);
}
function logTicks(mn, mx, count) {
  for (const steps of [[1, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9], [1, 1.5, 2, 3, 4, 5, 6, 8], [1, 2, 3, 5], [1, 2, 5], [1, 5], [1]]) {
    const out = [];
    for (let e = Math.floor(Math.log10(mn)) - 1; e <= Math.ceil(Math.log10(mx)); e++) steps.forEach(s => { const v = s * Math.pow(10, e); if (v >= mn && v <= mx) out.push(+v.toPrecision(6)); });
    if (out.length <= count * 1.4) return out.length >= 2 ? out : niceTicks(mn, mx, count);
  }
  return niceTicks(mn, mx, count);
}
function niceTicks(mn, mx, count) {
  const span = mx - mn, raw = span / count, mag = Math.pow(10, Math.floor(Math.log10(raw))), nrm = raw / mag;
  const st = (nrm < 1.5 ? 1 : nrm < 3 ? 2 : nrm < 7 ? 5 : 10) * mag; const out = [];
  for (let v = Math.ceil(mn / st) * st; v <= mx; v += st) out.push(+v.toFixed(10)); return out;
}
function fmtAxis(v, span) { const d = span < 2 ? 2 : span < 20 ? 1 : 0; return Math.abs(v) >= 1e4 ? fmt.big(v) : v.toFixed(d); }
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function xLabel(x, cfg, n, full) {
  if (x === undefined) return '';
  if (cfg.intraday) {
    const d = new Date(x * 1000); const t = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TZ() });
    const day = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: TZ() });
    return full ? `${day} ${t}` : (cfg.days > 1 ? day : t);
  }
  const [y, m, d] = x.split('-'); const mo = MON[+m - 1];
  if (full) return (cfg.agg === 'W' ? 'Week of ' : cfg.agg === 'M' ? '' : '') + (cfg.agg === 'M' ? `${mo} ${y}` : `${mo} ${+d}, ${y}`);
  const spanDays = (Date.parse(cfg.x[cfg.x.length - 1]) - Date.parse(cfg.x[0])) / 864e5;
  return spanDays > 400 ? `${mo} '${y.slice(2)}` : `${mo} ${+d}`;
}
