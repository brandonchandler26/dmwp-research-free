/* ===== Portfolio optimizer: mean-variance efficient frontier with weight constraints =====
   Pure math first (tested against an independent solver in tests/test_optim.*), UI below.

   Problem:  minimize ½ xᵀQx + cᵀx   subject to  A x = b  (equalities)  and  C x ≤ d  (inequalities)
   Solver:   primal active-set method for convex QPs (Nocedal & Wright, Numerical Optimization, §16.5),
             started from a feasible point found by Dykstra's alternating projections. Each equality-constrained
             step solves the full KKT system by Gaussian elimination with partial pivoting. The result is checked
             against the KKT optimality conditions (stationarity, primal & dual feasibility, complementary slackness)
             and the residuals are reported with every answer.
   Max Sharpe: solved exactly as a convex QP via the homogenization of Cornuéjols & Tütüncü (Optimization Methods
             in Finance, §8.2): minimize yᵀΣy s.t. (μ−rf)ᵀy = 1, 1ᵀy = κ, l·κ ≤ y ≤ u·κ, group limits × κ, κ ≥ 0;
             weights = y / κ. Cross-checked by a golden-section search along the frontier. */
const OPT = (() => {
  const EPS = 1e-12;
  const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
  const matVec = (M, v) => M.map(r => dot(r, v));
  const norm1 = v => v.reduce((a, x) => Math.max(a, Math.abs(x)), 0);

  /* dense linear solve, Gaussian elimination with partial pivoting; returns null if singular */
  function solve(M, rhs) {
    const n = M.length, A = M.map((r, i) => [...r, rhs[i]]);
    for (let k = 0; k < n; k++) {
      let p = k, mx = Math.abs(A[k][k]);
      for (let i = k + 1; i < n; i++) if (Math.abs(A[i][k]) > mx) { mx = Math.abs(A[i][k]); p = i; }
      if (mx < 1e-14) return null;
      if (p !== k) [A[k], A[p]] = [A[p], A[k]];
      for (let i = k + 1; i < n; i++) { const f = A[i][k] / A[k][k]; if (!f) continue; for (let j = k; j <= n; j++) A[i][j] -= f * A[k][j]; }
    }
    const x = new Array(n).fill(0);
    for (let i = n - 1; i >= 0; i--) { let s = A[i][n]; for (let j = i + 1; j < n; j++) s -= A[i][j] * x[j]; x[i] = s / A[i][i]; }
    return x;
  }

  /* is row r linearly independent of the rows in R? (Gram–Schmidt residual) */
  function independent(R, r) {
    const basis = []; for (const row of R) { let v = [...row]; for (const q of basis) { const c = dot(v, q); v = v.map((x, i) => x - c * q[i]); } const nv = Math.sqrt(dot(v, v)); if (nv > 1e-10) basis.push(v.map(x => x / nv)); }
    let v = [...r]; for (const q of basis) { const c = dot(v, q); v = v.map((x, i) => x - c * q[i]); }
    return Math.sqrt(dot(v, v)) > 1e-9 * Math.max(1, Math.sqrt(dot(r, r)));
  }

  /* Dykstra's algorithm: projection of x0 onto {Ax=b} ∩ {Cx≤d}; used to get a feasible starting point */
  function feasible(n, A, b, C, d, x0) {
    const sets = [];
    if (A.length) {   // affine set: x − Aᵀ(AAᵀ)⁻¹(Ax − b)
      const AAt = A.map(r => A.map(s => dot(r, s)));
      sets.push(x => { const r = A.map((row, i) => dot(row, x) - b[i]); const y = solve(AAt, r); return y ? x.map((xi, j) => xi - A.reduce((s, row, i) => s + row[j] * y[i], 0)) : x; });
    }
    C.forEach((c, i) => { const cc = dot(c, c); sets.push(x => { const v = dot(c, x) - d[i]; return v > 0 ? x.map((xj, j) => xj - v * c[j] / cc) : x; }); });
    let x = [...x0]; const inc = sets.map(() => new Array(n).fill(0));
    for (let it = 0; it < 20000; it++) {
      const prev = x;
      sets.forEach((P, k) => { const y = x.map((xj, j) => xj + inc[k][j]); const z = P(y); inc[k] = y.map((yj, j) => yj - z[j]); x = z; });
      if (it % 20 === 0) { const viol = Math.max(A.length ? norm1(A.map((r, i) => dot(r, x) - b[i])) : 0, ...C.map((c, i) => dot(c, x) - d[i]), 0); const mv = norm1(x.map((v, j) => v - prev[j])); if (viol < 1e-13 && mv < 1e-15) break; }
    }
    return x;
  }

  /* convex QP, primal active set. Q must be positive definite on the feasible subspace (a tiny ridge is added by callers). */
  function qp(Q, c, A, b, C, d, x0) {
    const n = c.length, m = A.length;
    const viol0 = x0 ? Math.max(A.length ? norm1(A.map((r, i) => dot(r, x0) - b[i])) : 0, ...C.map((ci, i) => dot(ci, x0) - d[i]), 0) : Infinity;
    let x = viol0 < 1e-12 ? [...x0] : feasible(n, A, b, C, d, x0 || new Array(n).fill(1 / n));   // exact feasible start when the caller has one
    const infeas = Math.max(A.length ? norm1(A.map((r, i) => dot(r, x) - b[i])) : 0, ...C.map((ci, i) => dot(ci, x) - d[i]), 0);
    if (infeas > 1e-7) return { ok: false, reason: 'infeasible', viol: infeas };
    // snap tiny violations onto their bounds (keeps the active-set logic exact)
    let W = [];
    C.forEach((ci, i) => { if (Math.abs(dot(ci, x) - d[i]) <= 1e-10 && independent([...A, ...W.map(j => C[j])], ci)) W.push(i); });
    let lam = [], it = 0;
    for (; it < 1000; it++) {
      const rows = [...A, ...W.map(j => C[j])], k = rows.length;
      const g = matVec(Q, x).map((v, i) => v + c[i]);
      const K = []; for (let i = 0; i < n; i++) K.push([...Q[i], ...rows.map(r => r[i])]);
      for (let r = 0; r < k; r++) K.push([...rows[r], ...new Array(k).fill(0)]);
      const sol = solve(K, [...g.map(v => -v), ...new Array(k).fill(0)]);
      if (!sol) return { ok: false, reason: 'singular KKT system (assets may be duplicates)' };
      const p = sol.slice(0, n), mult = sol.slice(n);
      if (norm1(p) <= 1e-12 * (1 + norm1(x))) {
        lam = mult.slice(m);
        let worst = -1, wv = -1e-11;
        lam.forEach((l, j) => { if (l < wv) { wv = l; worst = j; } });
        if (worst < 0) break;
        W.splice(worst, 1);
        continue;
      }
      let alpha = 1, block = -1;
      C.forEach((ci, i) => { if (W.includes(i)) return; const cp = dot(ci, p); if (cp > 1e-14) { const a = (d[i] - dot(ci, x)) / cp; if (a < alpha) { alpha = Math.max(0, a); block = i; } } });
      x = x.map((xi, i) => xi + alpha * p[i]);
      if (block >= 0) W.push(block);
    }
    // KKT verification
    const lamFull = new Array(C.length).fill(0); W.forEach((j, k) => lamFull[j] = lam[k] || 0);
    const rowsA = A;
    const g = matVec(Q, x).map((v, i) => v + c[i]);
    // equality multipliers by least squares on the stationarity equations
    let mu = [];
    if (m) { const r = g.map((gi, i) => -(gi + C.reduce((s, ci, j) => s + ci[i] * lamFull[j], 0))); const AAt = rowsA.map(r1 => rowsA.map(r2 => dot(r1, r2))); mu = solve(AAt, rowsA.map(r1 => dot(r1, r))) || new Array(m).fill(0); }
    const stat = norm1(g.map((gi, i) => gi + rowsA.reduce((s, r, k) => s + r[i] * mu[k], 0) + C.reduce((s, ci, j) => s + ci[i] * lamFull[j], 0)));
    const primal = Math.max(m ? norm1(A.map((r, i) => dot(r, x) - b[i])) : 0, ...C.map((ci, i) => dot(ci, x) - d[i]), 0);
    const dual = Math.max(0, ...lamFull.map(l => -l));
    const comp = Math.max(0, ...C.map((ci, i) => Math.abs(lamFull[i] * (dot(ci, x) - d[i]))));
    const scale = 1 + norm1(g);
    return { ok: stat / scale < 1e-8 && primal < 1e-8 && dual < 1e-8 && comp < 1e-8, x, it, kkt: { stat: stat / scale, primal, dual, comp }, active: W, lam: lamFull, mu };
  }

  /* ---------- estimation ---------- */
  function monthEnds(S) { const out = []; for (let i = 0; i < S.d.length; i++) if (i === S.d.length - 1 || S.d[i + 1].slice(0, 7) !== S.d[i].slice(0, 7)) out.push(i); return out; }
  /* aligned monthly total returns for each asset over [from, to]; CASH = 0% each month (as in the back-tests) */
  function monthly(series, tickers, from, to) {
    const maps = tickers.map((t, k) => { if (t === 'CASH') return null; const S = series[k]; const m = {}; monthEnds(S).forEach(i => { if (S.d[i] <= to) m[S.d[i].slice(0, 7)] = S.ac[i]; }); return m; });
    const real = maps.filter(Boolean);
    let months = real.length ? Object.keys(real[0]).filter(mo => real.every(m => isFinite(m[mo]))).sort() : [];
    months = months.filter(mo => mo >= (from || '').slice(0, 7));
    // drop the latest month unless its last price is the month's final weekday (a partial month would be annualized as a full one)
    const last = real.length ? Math.max(...tickers.map((t, k) => t === 'CASH' ? '' : series[k].d.filter(x => x <= to).slice(-1)[0]).filter(Boolean).map(x => Date.parse(x + 'T12:00:00Z'))) : 0;
    if (months.length && last) {
      // a month is finished when its last price is on/after the month's last trading day: weekdays left in it count only
      // when they are not market holidays (audit L5: March 2024 ended on Good Friday, Mar 29, and was dropped)
      const lm = months[months.length - 1], cal = (series.find(S => S && S.d && S.d.length) || {}).d || [];
      let nx = new Date(last + 864e5), open = false;
      while (nx.toISOString().slice(0, 7) === lm) { const w = nx.getUTCDay(), ds = nx.toISOString().slice(0, 10); if (w > 0 && w < 6 && !isHoliday(ds) && !(cal.length && ds <= cal[cal.length - 1] && !cal.includes(ds))) { open = true; break; } nx = new Date(nx.getTime() + 864e5); }
      if (open) months.pop();
    }
    const R = tickers.map(() => []);
    for (let i = 1; i < months.length; i++) maps.forEach((m, k) => R[k].push(m ? m[months[i]] / m[months[i - 1]] - 1 : 0));
    return { months: months.slice(1), R };
  }
  function moments(R) {   // annualized arithmetic mean (×12) and sample covariance (×12, n−1)
    const n = R.length, T = R[0].length;
    const mean = R.map(r => r.reduce((a, x) => a + x, 0) / T);
    const cov = R.map((ri, i) => R.map((rj, j) => { let s = 0; for (let t = 0; t < T; t++) s += (ri[t] - mean[i]) * (rj[t] - mean[j]); return s / (T - 1); }));
    return { mu: mean.map(x => x * 12), S: cov.map(r => r.map(x => x * 12)), T, meanM: mean, covM: cov };
  }
  /* Ledoit & Wolf (2004), "A well-conditioned estimator for large-dimensional covariance matrices": shrink the sample
     covariance toward m·I. Uses their 1/T normalization; returns {S (annualized), shrink}. */
  function ledoitWolf(R) {
    const p = R.length, T = R[0].length;
    const mean = R.map(r => r.reduce((a, x) => a + x, 0) / T);
    const X = R.map((r, i) => r.map(x => x - mean[i]));
    const S = X.map(xi => X.map(xj => dot(xi, xj) / T));
    const nrm = M => M.reduce((a, r) => a + dot(r, r), 0) / p;            // ‖A‖² = tr(AAᵀ)/p
    const mI = S.reduce((a, r, i) => a + r[i], 0) / p;
    const D = S.map((r, i) => r.map((v, j) => v - (i === j ? mI : 0)));
    const d2 = nrm(D);
    let b2 = 0;
    for (let t = 0; t < T; t++) { let s = 0; for (let i = 0; i < p; i++) for (let j = 0; j < p; j++) { const e = X[i][t] * X[j][t] - S[i][j]; s += e * e; } b2 += s / p; }
    b2 = Math.min(b2 / (T * T), d2);
    const sh = d2 ? b2 / d2 : 0;
    const Sig = S.map((r, i) => r.map((v, j) => sh * (i === j ? mI : 0) + (1 - sh) * v));
    return { S: Sig.map(r => r.map(x => x * 12)), shrink: sh };
  }

  /* ---------- problem set-up ---------- */
  // cons: {lo:[], hi:[] (fractions), groups:[{idx:[], lo, hi}]}
  /* a group limit is Σ coefᵢ·wᵢ within [lo, hi]: coef = 1 for listed assets, or look-through exposure shares (0..1) */
  const gcoef = (g, n) => { if (g.coef) return g.coef; const k = new Array(n).fill(0); g.idx.forEach(i => k[i] = 1); return k; };
  function rowsFor(n, cons) {
    const C = [], d = [];
    for (let i = 0; i < n; i++) {
      const e = new Array(n).fill(0); e[i] = 1; C.push(e); d.push(cons.hi[i]);
      const f = new Array(n).fill(0); f[i] = -1; C.push(f); d.push(-cons.lo[i]);
    }
    (cons.groups || []).forEach(g => {
      const k = gcoef(g, n);
      if (isFinite(g.hi) && g.hi < Math.max(...k)) { C.push([...k]); d.push(g.hi); }
      if (isFinite(g.lo) && g.lo > Math.min(0, ...k)) { C.push(k.map(v => -v)); d.push(-g.lo); }
    });
    return { C, d };
  }
  const ridge = S => { const tr = S.reduce((a, r, i) => a + r[i], 0) / S.length; return S.map((r, i) => r.map((v, j) => v + (i === j ? 1e-10 * Math.max(tr, 1e-8) : 0))); };
  function check(n, cons) {   // quick feasibility diagnostics in plain words
    const sl = cons.lo.reduce((a, x) => a + x, 0), su = cons.hi.reduce((a, x) => a + x, 0);
    if (sl > 1 + 1e-9) return `Minimum weights add up to ${(sl * 100).toFixed(1)}% — more than 100%.`;
    if (su < 1 - 1e-9) return `Maximum weights add up to only ${(su * 100).toFixed(1)}% — they must allow 100%.`;
    for (let i = 0; i < n; i++) if (cons.lo[i] > cons.hi[i] + 1e-12) return `An asset's minimum is above its maximum.`;
    for (const g of cons.groups || []) {
      if (g.lo > g.hi + 1e-12) return `${g.name}: the minimum is above the maximum.`;
      if (g.coef) continue;   // look-through limits: feasibility is settled by the solver itself
      const gl = g.idx.reduce((a, i) => a + cons.lo[i], 0), gu = g.idx.reduce((a, i) => a + cons.hi[i], 0);
      if (g.lo > gu + 1e-9) return `${g.name}: the minimum of ${(g.lo * 100).toFixed(1)}% can't be reached with the asset maximums.`;
      if (g.hi < gl - 1e-9) return `${g.name}: the maximum of ${(g.hi * 100).toFixed(1)}% is below the assets' minimums.`;
    }
    return null;
  }
  const stats = (w, mu, S, rf) => { const r = dot(w, mu), v = Math.sqrt(Math.max(0, dot(w, matVec(S, w)))); return { ret: r, vol: v, sharpe: v ? (r - rf) / v : null }; };

  function minVar(S, cons, extraEq, x0) {      // minimum variance (optionally with an extra equality, e.g. target return)
    const n = S.length, { C, d } = rowsFor(n, cons);
    const A = [new Array(n).fill(1)], b = [1];
    if (extraEq) { A.push(extraEq.a); b.push(extraEq.b); }
    return qp(ridge(S).map(r => r.map(x => 2 * x)), new Array(n).fill(0), A, b, C, d, x0);
  }
  /* a blend of the min-variance and max-return portfolios is exactly feasible for any return between them */
  const blend = (F, r) => { if (!F.mr.x || F.r1 - F.r0 < 1e-15) return F.mv.x; const t = Math.min(1, Math.max(0, (r - F.r0) / (F.r1 - F.r0))); return F.mv.x.map((v, i) => (1 - t) * v + t * F.mr.x[i]); };
  const onFrontier = (mu, S, cons, F, r) => r <= F.r0 ? F.mv : r >= F.r1 && F.mr.x ? F.mr : minVar(S, cons, { a: mu, b: r }, blend(F, r));
  function maxRet(mu, S, cons) {           // linear program, solved as a QP with a vanishing quadratic term (ties → least variance)
    const n = mu.length, { C, d } = rowsFor(n, cons);
    const eps = 1e-9 * Math.max(1e-6, norm1(mu)) / Math.max(1e-12, S.reduce((a, r, i) => Math.max(a, r[i]), 0));
    return qp(ridge(S).map(r => r.map(x => 2 * eps * x)), mu.map(x => -x), [new Array(n).fill(1)], [1], C, d);
  }
  function frontier(mu, S, cons, rf, N = 60) {
    const err = check(mu.length, cons); if (err) return { err };
    const mv = minVar(S, cons); if (!mv.x) return { err: 'No portfolio satisfies these limits.' };
    const mr = maxRet(mu, S, cons);
    const r0 = dot(mv.x, mu), r1 = mr.x ? dot(mr.x, mu) : r0;
    const pts = [];
    for (let k = 0; k <= N; k++) {
      const r = r0 + (r1 - r0) * k / N;
      const sol = onFrontier(mu, S, cons, { mv, mr, r0, r1 }, r);   // ends use the solved endpoints: the single feasible point there makes the return-equality system degenerate
      if (sol.x) pts.push({ w: sol.x, ...stats(sol.x, mu, S, rf), kkt: sol.kkt });
    }
    return { mv, mr, r0, r1, pts };
  }
  /* exact maximum Sharpe ratio (homogenized convex QP) */
  function maxSharpe(mu, S, cons, rf, F) {
    const n = mu.length;
    if (Math.max(...mu) <= rf) return { err: 'No asset is expected to beat the risk-free rate, so there is no maximum-Sharpe portfolio.' };
    const N = n + 1;                       // variables y (n) and κ
    const Q = ridge(S).map(r => [...r.map(x => 2 * x), 0]); Q.push([...new Array(n).fill(0), 2e-12]);
    const A = [[...mu.map(m => m - rf), 0], [...new Array(n).fill(1), -1]], b = [1, 0];
    const C = [], d = [];
    for (let i = 0; i < n; i++) {
      const e = new Array(N).fill(0); e[i] = 1; e[n] = -cons.hi[i]; C.push(e); d.push(0);
      const f = new Array(N).fill(0); f[i] = -1; f[n] = cons.lo[i]; C.push(f); d.push(0);
    }
    (cons.groups || []).forEach(g => {
      const k = gcoef(g, n);
      if (isFinite(g.hi) && g.hi < Math.max(...k)) { C.push([...k, -g.hi]); d.push(0); }
      if (isFinite(g.lo) && g.lo > Math.min(0, ...k)) { C.push([...k.map(v => -v), g.lo]); d.push(0); }
    });
    { const e = new Array(N).fill(0); e[n] = -1; C.push(e); d.push(0); }
    // exact feasible start: any frontier portfolio w with excess return e > 0 maps to y = w/e, κ = 1/e
    let x0 = [...new Array(n).fill(1 / n), 1];
    if (F) for (const w of [F.mr.x, F.mv.x]) { if (!w) continue; const e = dot(w, mu) - rf; if (e > 1e-12) { x0 = [...w.map(v => v / e), 1 / e]; break; } }
    const sol = qp(Q, new Array(N).fill(0), A, b, C, d, x0);
    if (!sol.x || !(sol.x[n] > 1e-14)) return { err: 'Couldn\'t find a maximum-Sharpe portfolio within these limits (no feasible portfolio beats the risk-free rate).', sol };
    const w = sol.x.slice(0, n).map(v => v / sol.x[n]);
    return { w, kkt: sol.kkt, ok: sol.ok };
  }
  /* golden-section cross-check of max Sharpe along the frontier (Sharpe is quasi-concave in target return there) */
  function maxSharpeSearch(mu, S, cons, rf, F) {
    const r0 = F.r0, r1 = F.r1, sr = w => (dot(w, mu) - rf) / Math.sqrt(dot(w, matVec(S, w)));
    const f = r => { const s = onFrontier(mu, S, cons, F, r); return s.x ? sr(s.x) : -Infinity; };
    let a = r0, bb = r1; const g = (Math.sqrt(5) - 1) / 2;
    let x1 = bb - g * (bb - a), x2 = a + g * (bb - a), f1 = f(x1), f2 = f(x2);
    for (let i = 0; i < 80 && bb - a > 1e-11; i++) { if (f1 < f2) { a = x1; x1 = x2; f1 = f2; x2 = a + g * (bb - a); f2 = f(x2); } else { bb = x2; x2 = x1; f2 = f1; x1 = bb - g * (bb - a); f1 = f(x1); } }
    let best = { r: (a + bb) / 2, sharpe: Math.max(f1, f2) };
    for (const r of [r0, r1]) { const v = f(r); if (v > best.sharpe) best = { r, sharpe: v }; }   // optimum can sit on an end of the frontier
    return best;
  }
  /* highest return with volatility ≤ target (bisection on the frontier, where volatility rises with return) */
  function targetVol(mu, S, cons, rf, F, tv) {
    const vol = r => { const s = onFrontier(mu, S, cons, F, r); return s.x ? { s, v: Math.sqrt(dot(s.x, matVec(S, s.x))) } : null; };
    if (tv <= F.pts[0].vol + 1e-12) return { w: F.mv.x, kkt: F.mv.kkt, note: 'Target is at or below the minimum possible volatility — showing the minimum-volatility portfolio.' };
    const top = vol(F.r1); if (top && top.v <= tv) return { w: top.s.x, kkt: top.s.kkt, note: 'Even the highest-return portfolio is below the target volatility — showing it.' };
    let a = F.r0, b = F.r1, best = null;
    for (let i = 0; i < 100 && b - a > 1e-12; i++) { const mid = (a + b) / 2, z = vol(mid); if (z && z.v <= tv) { a = mid; best = z; } else b = mid; }
    return best ? { w: best.s.x, kkt: best.s.kkt } : { err: 'No solution' };
  }
  return { onFrontier, qp, solve, monthly, moments, ledoitWolf, frontier, minVar, maxRet, maxSharpe, maxSharpeSearch, targetVol, stats, check, rowsFor, dot, matVec };
})();

/* ===================== Model tab: Efficient Frontier ===================== */
const OPT_WIN = [['Max', 0], ['10Y', 120], ['5Y', 60], ['3Y', 36]];
const OPT_PICKS = [['sharpe', 'Max Sharpe'], ['minvol', 'Min volatility'], ['samerisk', 'Same risk, more return'], ['sameret', 'Same return, less risk'], ['tret', 'Target return'], ['tvol', 'Target volatility']];
const optKey = m => 'dmwp:opt:' + m.id;
const optNum = v => v === '' || v === null || v === undefined || !isFinite(+v) ? null : +v;
async function optLookThrough(t) {   // share of a holding in Stocks / Bonds / Cash / Other (look-through for funds and sleeves)
  if (t === 'CASH') return { Stocks: 0, Bonds: 0, Cash: 1, Other: 0 };
  const E = await exposures([{ t, w: 1 }]), A = E.asset, tot = Object.values(A).reduce((a, b) => a + b, 0) || 1;
  return { Stocks: (A.Stocks || 0) / tot, Bonds: (A.Bonds || 0) / tot, Cash: (A.Cash || 0) / tot, Other: (A.Other || 0) / tot };
}
async function tabOptimize(m, out) {
  const st = Object.assign({ win: 'Max', cov: 'Sample', rf: null, add: [], lo: {}, hi: {}, er: {}, maxAll: 100, grp: {}, pick: 'sharpe', tr: null, tv: null, pr: null }, LS.get(optKey(m), {}));
  const save = () => LS.set(optKey(m), st), redo = () => { save(); analyze(m); };
  const hold = m.holdings.filter(h => h.t && h.t !== 'FEE' && +h.w > 0);
  const T = [...new Set([...hold.map(h => h.t.startsWith('@') ? h.t : h.t.toUpperCase()), ...st.add])];
  const miss = st.add.filter(t => t !== 'CASH' && pending(t)); if (miss.length) return loadPanel(out, miss, () => analyze(m));
  const tw = hold.reduce((a, h) => a + +h.w, 0) || 1;
  const cw = T.map(t => hold.filter(h => (h.t.startsWith('@') ? h.t : h.t.toUpperCase()) === t).reduce((a, h) => a + +h.w, 0) / tw);
  const series = await Promise.all(T.map(t => t === 'CASH' ? null : prices(t)));
  const noData = T.filter((t, i) => t !== 'CASH' && !(series[i] && series[i].d && series[i].d.length > 30));
  if (noData.length) { out.innerHTML = `<div class="notice warn">No price history for ${esc(noData.join(', '))}, so it can't be optimized. Remove it from the candidates or check the symbol.</div>`; return; }
  if (T.length < 2) { out.innerHTML = '<p class="muted">Add at least two holdings or candidates to build a frontier.</p>'; return; }
  const today = new Date().toISOString().slice(0, 10);
  const all = OPT.monthly(series, T, '', today);
  const N = (OPT_WIN.find(w => w[0] === st.win) || OPT_WIN[0])[1];
  const keep = N && all.months.length > N ? all.months.length - N : 0;
  const months = all.months.slice(keep), Rr = all.R.map(r => r.slice(keep));
  const startOf = T.map((t, i) => t === 'CASH' ? '—' : series[i].d[0]), limiter = T[startOf.reduce((b, d, i) => d !== '—' && (startOf[b] === '—' || d > startOf[b]) ? i : b, 0)];
  if (months.length < 12) { out.innerHTML = `<div class="notice warn">Only ${months.length} complete months of common history (limited by ${esc(limiter)}). At least 12 are needed; 36+ is far better.</div>`; return; }
  // cash earns the 13-week T-bill: each month's average yield / 12
  const irx = await prices('^IRX').catch(() => null);
  const billM = months.map(mo => { if (!irx) return 0; const v = irx.c.filter((x, i) => irx.d[i].slice(0, 7) === mo && isNum(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length / 100 / 12 : 0; });
  T.forEach((t, i) => { if (t === 'CASH') Rr[i] = billM.slice(); });
  const rfHist = billM.reduce((a, b) => a + b, 0) / billM.length * 12;
  const rf = optNum(st.rf) !== null ? st.rf / 100 : rfHist;
  // estimates
  const mo = OPT.moments(Rr), lw = st.cov === 'Shrunk' ? OPT.ledoitWolf(Rr) : null;
  const S = lw ? lw.S : mo.S, muH = mo.mu, mu = T.map((t, i) => optNum(st.er[t]) !== null ? st.er[t] / 100 : muH[i]);
  const volA = T.map((_, i) => Math.sqrt(Math.max(0, S[i][i])));
  // constraints
  const maxAll = Math.min(100, Math.max(0, optNum(st.maxAll) ?? 100)) / 100;
  const lo = T.map(t => Math.max(0, optNum(st.lo[t]) ?? 0) / 100), hi = T.map(t => Math.min(1, (optNum(st.hi[t]) ?? maxAll * 100) / 100));
  const LT = await Promise.all(T.map(optLookThrough)), CLS = ['Stocks', 'Bonds', 'Cash', 'Other'].filter(c => LT.some(x => x[c] > 1e-6));
  const groups = CLS.map(c => ({ name: c, coef: LT.map(x => x[c]), lo: (optNum((st.grp[c] || {}).lo) ?? 0) / 100, hi: (optNum((st.grp[c] || {}).hi) ?? 100) / 100 }))
    .filter(g => g.lo > 0 || g.hi < 1);
  const cons = { lo, hi, groups };
  const fmtP = (v, d = 2) => isNum(v) ? (v * 100).toFixed(d) + '%' : '—';
  const head = `<div class="row" style="flex-wrap:wrap;gap:10px;margin:6px 0">
      <label class="small muted">History ${OPT_WIN.map(w => `<button class="btn sm ${st.win === w[0] ? '' : 'ghost'}" data-win="${w[0]}">${w[0]}</button>`).join('')}</label>
      <label class="small muted">Covariance <select class="in sm" id="oCov"><option ${st.cov === 'Sample' ? 'selected' : ''} value="Sample">Sample</option><option ${st.cov === 'Shrunk' ? 'selected' : ''} value="Shrunk">Ledoit-Wolf shrinkage</option></select></label>
      <label class="small muted">Risk-free % <input class="in sm" id="oRf" style="width:70px" placeholder="${(rfHist * 100).toFixed(2)}" value="${optNum(st.rf) ?? ''}"></label>
      <label class="small muted">Max per holding % <input class="in sm" id="oMax" style="width:60px" value="${maxAll * 100}"></label>
      <label class="small muted">Add candidate <input class="in sm" id="oAdd" style="width:90px" placeholder="Ticker"></label>
    </div>
    <div class="tiny muted">${months.length} monthly returns, ${esc(months[0])} → ${esc(months[months.length - 1])}${keep === 0 && N === 0 ? ` (longest common history, limited by ${esc(limiter)})` : ''}. Expected returns default to each asset's historical average (×12); volatility and correlations are ${lw ? `Ledoit-Wolf shrunk (intensity ${(lw.shrink * 100).toFixed(1)}%)` : 'the sample estimates (n−1)'}, annualized ×12. Cash earns the 13-week T-bill. Risk-free rate: ${optNum(st.rf) !== null ? 'your input' : `average T-bill over the window, ${(rfHist * 100).toFixed(2)}%`}.</div>`;
  const wireHead = () => {
    $$('[data-win]', out).forEach(b => b.onclick = () => { st.win = b.dataset.win; redo(); });
    $('#oCov').onchange = e => { st.cov = e.target.value; redo(); };
    $('#oRf').onchange = e => { st.rf = optNum(e.target.value); redo(); };
    $('#oMax').onchange = e => { st.maxAll = optNum(e.target.value) ?? 100; redo(); };
    $('#oAdd').onchange = e => { const t = e.target.value.trim().toUpperCase(); if (t && !T.includes(t)) st.add.push(t); redo(); };
  };
  if (T.length >= months.length - 1 && !lw) { out.innerHTML = head + `<div class="notice warn">${T.length} assets but only ${months.length} months: the sample covariance can't be estimated reliably. Switch Covariance to Ledoit-Wolf shrinkage or use a longer window.</div>`; wireHead(); return; }
  const F = OPT.frontier(mu, S, cons, rf, 60);
  if (F.err) { out.innerHTML = head + `<div class="notice warn">${esc(F.err)} Loosen the limits below.</div>` + optLimits(); wireHead(); wireLimits(); return; }
  const MS = OPT.maxSharpe(mu, S, cons, rf, F), cur = OPT.stats(cw, mu, S, rf);
  const curViol = cw.some((w, i) => w < lo[i] - 1e-9 || w > hi[i] + 1e-9) || groups.some(g => { const v = OPT.dot(g.coef, cw); return v < g.lo - 1e-9 || v > g.hi + 1e-9; });
  // the selected portfolio
  let pick = null, note = '';
  const atR = r => OPT.onFrontier(mu, S, cons, F, r);
  if (st.pick === 'point' && isNum(st.pr)) { const s = atR(Math.min(F.r1, Math.max(F.r0, st.pr))); pick = { w: s.x, kkt: s.kkt, label: 'Chosen frontier point' }; }
  else if (st.pick === 'minvol') pick = { w: F.mv.x, kkt: F.mv.kkt, label: 'Minimum volatility' };
  else if (st.pick === 'samerisk' || st.pick === 'tvol') {
    const tv = st.pick === 'tvol' ? (optNum(st.tv) ?? cur.vol * 100) / 100 : cur.vol, s = OPT.targetVol(mu, S, cons, rf, F, tv);
    pick = { w: s.w, kkt: s.kkt, label: st.pick === 'tvol' ? `Highest return at ≤ ${fmtP(tv)} volatility` : 'Same risk as current, highest return' }; note = s.note || '';
  } else if (st.pick === 'sameret' || st.pick === 'tret') {
    const tr = st.pick === 'tret' ? (optNum(st.tr) ?? cur.ret * 100) / 100 : cur.ret;
    if (tr > F.r1 + 1e-12) { pick = { w: F.mr.x, kkt: F.mr.kkt, label: 'Highest possible return' }; note = `No portfolio within these limits is expected to return ${fmtP(tr)}; showing the highest-return portfolio (${fmtP(F.r1)}).`; }
    else if (tr <= F.r0) { pick = { w: F.mv.x, kkt: F.mv.kkt, label: 'Minimum volatility' }; note = `The minimum-volatility portfolio already expects ${fmtP(F.r0)}, at or above ${fmtP(tr)}.`; }
    else { const s = atR(tr); pick = { w: s.x, kkt: s.kkt, label: st.pick === 'tret' ? `Lowest risk for ${fmtP(tr)} expected return` : 'Same return as current, lowest risk' }; }
  } else if (MS.w) pick = { w: MS.w, kkt: MS.kkt, label: 'Maximum Sharpe ratio' };
  else { pick = { w: F.mv.x, kkt: F.mv.kkt, label: 'Minimum volatility' }; note = MS.err; }
  const P = OPT.stats(pick.w, mu, S, rf), Sw = OPT.matVec(S, pick.w), varP = OPT.dot(pick.w, Sw);
  const rc = pick.w.map((w, i) => varP > 0 ? w * Sw[i] / varP : 0);
  const kk = pick.kkt ? Math.max(pick.kkt.stat, pick.kkt.primal, pick.kkt.dual, pick.kkt.comp) : null;
  // chart
  const narrow = (window.innerWidth || 1000) < 640, W = narrow ? 480 : 860, H = narrow ? 520 : 470, pl = 60, pr = 20, pt = 18, pb = 46;
  const ptsAll = [...F.pts.map(p => [p.vol, p.ret]), ...T.map((_, i) => [volA[i], mu[i]]), [cur.vol, cur.ret], [0, rf]];
  let x1 = Math.max(...ptsAll.map(p => p[0])) * 1.08 || 0.1, y0 = Math.min(...ptsAll.map(p => p[1])), y1 = Math.max(...ptsAll.map(p => p[1]));
  const py = (y1 - y0) * .08 || .01; y0 -= py; y1 += py;
  const X = v => pl + v / x1 * (W - pl - pr), Y = v => pt + (y1 - v) / (y1 - y0) * (H - pt - pb);
  const tx = niceTicks(0, x1, 7), ty = niceTicks(y0, y1, 7);
  const msS = MS.w ? OPT.stats(MS.w, mu, S, rf) : null;
  const cml = msS && msS.sharpe > 0 ? (() => { const xe = x1, ye = rf + msS.sharpe * xe, yc = Math.min(ye, y1), xc = (yc - rf) / msS.sharpe; return `<line x1="${X(0)}" y1="${Y(rf)}" x2="${X(xc)}" y2="${Y(yc)}" stroke="#94A3B8" stroke-dasharray="5 4"><title>Capital market line: mixes of the max-Sharpe portfolio and T-bills</title></line>`; })() : '';
  const dotP = (x, y, c, r, lab, ttl, shape) => `<g>${shape === 'star' ? `<path d="M${X(x)},${Y(y) - r}l${r * .3},${r * .65}l${r * .7},.1l-${r * .55},${r * .45}l${r * .2},${r * .7}l-${r * .65},-${r * .4}l-${r * .65},${r * .4}l${r * .2},-${r * .7}l-${r * .55},-${r * .45}l${r * .7},-.1z" fill="${c}" stroke="#fff" stroke-width="1.5">` : `<circle cx="${X(x)}" cy="${Y(y)}" r="${r}" fill="${c}" stroke="#fff" stroke-width="1.5">`}<title>${esc(ttl)}</title>${shape === 'star' ? '</path>' : '</circle>'}${lab ? `<text x="${X(x) + r + 4}" y="${Y(y) + 4}" font-size="12" font-weight="700" fill="#111827">${esc(lab)}</text>` : ''}</g>`;
  const svg = `<svg viewBox="0 0 ${W} ${H}" id="oSvg" style="width:100%;height:auto;background:#fff;border-radius:8px;cursor:crosshair">
    ${ty.map(v => `<line x1="${pl}" x2="${W - pr}" y1="${Y(v)}" y2="${Y(v)}" stroke="#EEF0F3"/><text x="${pl - 6}" y="${Y(v) + 4}" text-anchor="end" font-size="11" fill="#6B7280">${(v * 100).toFixed(1)}%</text>`).join('')}
    ${tx.map(v => `<line y1="${pt}" y2="${H - pb}" x1="${X(v)}" x2="${X(v)}" stroke="#EEF0F3"/><text y="${H - pb + 16}" x="${X(v)}" text-anchor="middle" font-size="11" fill="#6B7280">${(v * 100).toFixed(1)}%</text>`).join('')}
    <text x="${(pl + W - pr) / 2}" y="${H - 8}" text-anchor="middle" font-size="12" fill="#374151" font-weight="600">Volatility (annualized)</text>
    <text transform="translate(14,${(pt + H - pb) / 2}) rotate(-90)" text-anchor="middle" font-size="12" fill="#374151" font-weight="600">Expected return (annualized)</text>
    ${cml}
    <polyline fill="none" stroke="#0A6CFF" stroke-width="3" points="${F.pts.map(p => `${X(p.vol).toFixed(1)},${Y(p.ret).toFixed(1)}`).join(' ')}"><title>Efficient frontier within your limits</title></polyline>
    ${T.map((t, i) => `<g><circle cx="${X(volA[i])}" cy="${Y(mu[i])}" r="5" fill="#94A3B8" fill-opacity=".8"><title>${esc(t)}: ${fmtP(mu[i], 1)} return, ${fmtP(volA[i], 1)} volatility</title></circle><text x="${X(volA[i]) + 7}" y="${Y(mu[i]) + 4}" font-size="11" fill="#4B5563">${esc(t.replace(/^@/, '◧ '))}</text></g>`).join('')}
    ${dotP(F.pts[0].vol, F.pts[0].ret, '#16A34A', 6, 'Min vol', `Minimum volatility: ${fmtP(F.pts[0].ret)} / ${fmtP(F.pts[0].vol)}`)}
    ${msS ? dotP(msS.vol, msS.ret, '#7C3AED', 7, 'Max Sharpe', `Maximum Sharpe ${msS.sharpe.toFixed(3)}: ${fmtP(msS.ret)} / ${fmtP(msS.vol)}`) : ''}
    ${dotP(cur.vol, cur.ret, mColor('current', '#F26B21'), 8, 'Current', `Current model: ${fmtP(cur.ret)} / ${fmtP(cur.vol)}`)}
    ${dotP(P.vol, P.ret, '#D4A017', 13, '', `${pick.label}: ${fmtP(P.ret)} / ${fmtP(P.vol)}`, 'star')}
  </svg>`;
  const chg = (a, b) => { const d = (b - a) * 100; return Math.abs(d) < 0.005 ? '<span class="muted">—</span>' : `<span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : ''}${d.toFixed(2)}</span>`; };
  function optLimits() {
    return panel('Limits', `<div class="tiny muted" style="margin-bottom:6px">Blank = no limit beyond 0% and the max per holding. Asset-class limits use look-through exposure (a 60/40 fund counts 60% stocks, 40% bonds).</div>
      <div class="row" style="flex-wrap:wrap;gap:10px">${CLS.map(c => `<label class="small">${c} % <input class="in sm" style="width:52px" data-gl="${c}" placeholder="min" value="${optNum((st.grp[c] || {}).lo) ?? ''}"> – <input class="in sm" style="width:52px" data-gh="${c}" placeholder="max" value="${optNum((st.grp[c] || {}).hi) ?? ''}"></label>`).join('')}</div>`);
  }
  function wireLimits() {
    $$('[data-gl],[data-gh]', out).forEach(e => e.onchange = () => { const c = e.dataset.gl || e.dataset.gh; st.grp[c] = st.grp[c] || {}; st.grp[c][e.dataset.gl ? 'lo' : 'hi'] = optNum(e.value); redo(); });
    $$('[data-lo],[data-hi],[data-er]', out).forEach(e => e.onchange = () => { const k = e.dataset.lo ? 'lo' : e.dataset.hi ? 'hi' : 'er', t = e.dataset[k]; st[k][t] = optNum(e.value); if (st[k][t] === null) delete st[k][t]; redo(); });
    $$('[data-rm]', out).forEach(b => b.onclick = () => { st.add = st.add.filter(t => t !== b.dataset.rm); redo(); });
  }
  const rows = T.map((t, i) => `<tr><td class="txt l">${tkCell(t)}${st.add.includes(t) ? ` <button class="btn sm ghost" data-rm="${esc(t)}" title="Remove candidate">✕</button>` : ''}<div class="tiny muted">${esc(nm(t))}</div></td>
    <td>${fmtP(cw[i])}</td><td><b>${fmtP(Math.abs(pick.w[i]) < 5e-7 ? 0 : pick.w[i])}</b></td><td>${chg(cw[i], pick.w[i])}</td>
    <td><input class="in sm" style="width:50px" data-lo="${esc(t)}" placeholder="0" value="${optNum(st.lo[t]) ?? ''}"></td><td><input class="in sm" style="width:50px" data-hi="${esc(t)}" placeholder="${maxAll * 100}" value="${optNum(st.hi[t]) ?? ''}"></td>
    <td><input class="in sm" style="width:64px" data-er="${esc(t)}" placeholder="${(muH[i] * 100).toFixed(2)}" value="${optNum(st.er[t]) ?? ''}"></td><td>${fmtP(volA[i], 1)}</td><td>${fmtP(rc[i], 1)}</td></tr>`).join('');
  const csv = ['Ticker,Exp return,Volatility,Current,Optimized,Risk contribution', ...T.map((t, i) => [t, mu[i], volA[i], cw[i], pick.w[i], rc[i]].map(v => typeof v === 'number' ? v.toFixed(8) : v).join(','))].join('\n');
  out.innerHTML = head + `
    <div class="subtabs" style="margin:8px 0">${OPT_PICKS.map(([k, l]) => `<button class="${st.pick === k ? 'on' : ''}" data-pick="${k}">${l}</button>`).join('')}</div>
    ${st.pick === 'tret' ? `<label class="small muted">Target return % <input class="in sm" id="oTr" style="width:70px" value="${optNum(st.tr) ?? (cur.ret * 100).toFixed(2)}"></label> <span class="tiny muted">range ${fmtP(F.r0)} – ${fmtP(F.r1)}</span>` : ''}
    ${st.pick === 'tvol' ? `<label class="small muted">Target volatility % <input class="in sm" id="oTv" style="width:70px" value="${optNum(st.tv) ?? (cur.vol * 100).toFixed(2)}"></label> <span class="tiny muted">lowest possible ${fmtP(F.pts[0].vol)}</span>` : ''}
    ${note ? `<div class="notice">${esc(note)}</div>` : ''}
    ${curViol ? '<div class="notice warn">The current model breaks one or more of your limits, so it can sit off (even above) the frontier drawn here.</div>' : ''}
    <div class="chartcard pcbox">${svg}</div>
    <div class="tiny muted">Tap the blue line to pick any frontier portfolio. ★ = the portfolio in the table below. The dashed line mixes the max-Sharpe portfolio with T-bills.</div>
    <div class="kgrid" style="margin-top:10px">${panel(esc(pick.label), `<table class="t"><tr><th class="l"></th><th>Current</th><th>Optimized</th></tr>
      <tr><td class="txt l">Expected return</td><td>${fmtP(cur.ret)}</td><td><b>${fmtP(P.ret)}</b></td></tr>
      <tr><td class="txt l">Volatility</td><td>${fmtP(cur.vol)}</td><td><b>${fmtP(P.vol)}</b></td></tr>
      <tr><td class="txt l">Sharpe ratio</td><td>${isNum(cur.sharpe) ? cur.sharpe.toFixed(3) : '—'}</td><td><b>${isNum(P.sharpe) ? P.sharpe.toFixed(3) : '—'}</b></td></tr></table>
      <div class="tiny muted" style="margin-top:6px">${isNum(kk) ? (kk < 1e-8 ? `✓ Solver check: all optimality (KKT) conditions met, largest residual ${kk.toExponential(1)}.` : `⚠ Solver check residual ${kk.toExponential(1)} — treat these weights with caution.`) : ''} Current = today's target weights rebalanced monthly, measured with the same estimates, so it can differ from the back-test tabs.</div>`)}
      ${optLimits()}</div>
    ${panel('Weights', `<div class="tbl-wrap"><table class="t" id="oT"><tr><th class="l">Holding</th><th>Current</th><th>Optimized</th><th>Change (pts)</th><th>Min %</th><th>Max %</th><th>Exp. return %</th><th>Volatility</th><th>Risk share</th></tr>${rows}</table></div>
      <div class="tiny muted">Edit Exp. return to use your own capital-market assumptions (blank = historical average shown in grey). Risk share = each holding's contribution to portfolio variance.</div>
      <div class="row" style="gap:8px;margin-top:8px;flex-wrap:wrap"><button class="btn sm" id="oNew">Save as new model</button><button class="btn sm ghost" id="oApply">Apply to this model</button><button class="btn sm ghost" id="oCsv">⤓ Download</button><button class="btn sm ghost" id="oReset">Reset limits</button></div>`)}
    <p class="tiny muted">Mean-variance optimization from past returns. Results are only as good as the expected-return and risk estimates, and historical averages are noisy, so small changes in inputs can move weights a lot. Hypothetical, not a recommendation.</p>`;
  wireHead(); wireLimits();
  $$('[data-pick]', out).forEach(b => b.onclick = () => { st.pick = b.dataset.pick; redo(); });
  if ($('#oTr')) $('#oTr').onchange = e => { st.tr = optNum(e.target.value); redo(); };
  if ($('#oTv')) $('#oTv').onchange = e => { st.tv = optNum(e.target.value); redo(); };
  $('#oSvg').onclick = e => {
    const svgEl = $('#oSvg'), b = svgEl.getBoundingClientRect(), sx = (e.clientX - b.left) * W / b.width, sy = (e.clientY - b.top) * H / b.height;
    let best = null, bd = Infinity; F.pts.forEach(p => { const d = (X(p.vol) - sx) ** 2 + (Y(p.ret) - sy) ** 2; if (d < bd) { bd = d; best = p; } });
    if (best && bd < 40 ** 2) { st.pick = 'point'; st.pr = best.ret; redo(); }
  };
  const toHold = () => { const r = pick.w.map(w => Math.round(Math.max(0, w) * 1e4) / 100); const i = r.indexOf(Math.max(...r)); r[i] = Math.round((r[i] + 100 - r.reduce((a, b) => a + b, 0)) * 100) / 100; return T.map((t, k) => ({ t, w: r[k] })).filter(h => h.w > 0); };
  $('#oNew').onclick = async () => { const n = await ask('Name for the new model', `${m.name} (${pick.label})`); if (!n) return; const x = { id: uid(), name: n, benchmark: m.benchmark, rebalance: m.rebalance, holdings: toHold(), notes: `Optimized from "${m.name}": ${pick.label}, ${months[0]}–${months[months.length - 1]} monthly data.` }; WS.models.push(x); saveWS(); toast('Saved as new model'); nav('#/models/' + x.id); };
  $('#oApply').onclick = async () => { if (!(await sure(`Replace "${m.name}" holdings with the optimized weights?`))) return; m.holdings = toHold(); saveWS(); toast('Model updated'); analyze(m); };
  $('#oCsv').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `${m.name} - optimizer.csv`; a.click(); };
  $('#oReset').onclick = () => { st.lo = {}; st.hi = {}; st.grp = {}; st.maxAll = 100; redo(); };
}
