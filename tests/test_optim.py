"""Independent checks of the in-browser portfolio optimizer (src/optim.js).

Each random problem is solved by the JavaScript code (through Node) and by separate reference tools:
  - quadprog (Goldfarb–Idnani dual method) for every quadratic program,
  - SciPy SLSQP with many starting points for the maximum-Sharpe and target-volatility portfolios,
  - scikit-learn for Ledoit–Wolf shrinkage.
Run: python3 -m pytest tests/test_optim.py -q
"""
import json, subprocess, tempfile, os
import numpy as np
import pytest

quadprog = pytest.importorskip("quadprog")
scipy_opt = pytest.importorskip("scipy.optimize")
skcov = pytest.importorskip("sklearn.covariance")

HERE = os.path.dirname(__file__)
RUNNER = """
const fs=require('fs'),vm=require('vm');const ctx={console,Math};vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[4],'utf8')+';this.OPT=OPT;',ctx);
const P=JSON.parse(fs.readFileSync(process.argv[2]));const O=ctx.OPT;
const out=P.map(p=>{const r={};
 if(p.kind==='qp'){const s=O.qp(p.Q,p.c,p.A,p.b,p.C,p.d);r.x=s.x;r.ok=s.ok;r.kkt=s.kkt;r.reason=s.reason;}
 if(p.kind==='port'){const cons={lo:p.lo,hi:p.hi,groups:p.groups};
  const mv=O.minVar(p.S,cons);r.mv=mv.x;r.mvok=mv.ok;
  const F=O.frontier(p.mu,p.S,cons,p.rf,10);
  const ms=O.maxSharpe(p.mu,p.S,cons,p.rf,F.pts?F:null);r.ms=ms.w;r.msok=ms.ok;r.mserr=ms.err;
  if(F.pts){r.r0=F.r0;r.r1=F.r1;r.fok=F.pts.length===11&&F.pts.every(q=>q.kkt&&q.kkt.stat<1e-8&&q.kkt.primal<1e-8);
   const g=O.maxSharpeSearch(p.mu,p.S,cons,p.rf,F);r.gs=g.sharpe;
   r.tr=(F.r0+F.r1)/2;r.tgt=O.onFrontier(p.mu,p.S,cons,F,r.tr).x;
   r.tv=O.targetVol(p.mu,p.S,cons,p.rf,F,p.tv).w;}}
 if(p.kind==='lw'){r.lw=O.ledoitWolf(p.R);}
 if(p.kind==='mo'){r.mo=O.moments(p.R);}
 return r;});
fs.writeFileSync(process.argv[3],JSON.stringify(out));
"""


def run_js(problems):
    with tempfile.TemporaryDirectory() as d:
        pi, po, pr = (os.path.join(d, f) for f in ("in.json", "out.json", "run.js"))
        open(pi, "w").write(json.dumps(problems))
        open(pr, "w").write(RUNNER)
        subprocess.run(["node", pr, pi, po, os.path.join(HERE, "..", "src", "optim.js")], check=True)
        return json.load(open(po))


def qp_ref(Q, c, A, b, C, d):
    """quadprog: min ½xᵀGx − aᵀx  s.t.  Mᵀx ≥ v (first meq rows are equalities)."""
    Q, c = np.array(Q, float), np.array(c, float)
    rows = [np.array(r, float) for r in A] + [-np.array(r, float) for r in C]
    rhs = list(b) + [-v for v in d]
    return quadprog.solve_qp(Q, -c, np.array(rows).T, np.array(rhs, float), meq=len(A))[0]


def rand_cov(rng, n):
    k = max(1, n // 3)
    B = rng.normal(0, 0.15, (n, k))
    return B @ B.T + np.diag(rng.uniform(0.01, 0.06, n) ** 2) + 1e-4 * np.eye(n)


def rand_port(rng):
    n = int(rng.integers(3, 13))
    S = rand_cov(rng, n)
    mu = rng.uniform(-0.02, 0.14, n)
    lo = np.where(rng.random(n) < 0.3, rng.uniform(0, 0.08, n), 0.0)
    hi = np.where(rng.random(n) < 0.5, rng.uniform(0.15, 0.6, n), 1.0)
    lo = np.minimum(lo, hi)
    if lo.sum() > 0.9:
        lo *= 0.5 / lo.sum()
    if hi.sum() < 1.2:
        hi = np.minimum(1.0, hi * 1.5 / hi.sum())
    groups = []
    if n >= 5 and rng.random() < 0.7:
        idx = sorted(rng.choice(n, size=int(rng.integers(2, n - 1)), replace=False).tolist())
        glo = min(0.25, float(hi[idx].sum()) * 0.5)
        glo = max(glo, float(lo[idx].sum()))
        rest = [i for i in range(n) if i not in idx]
        ghi = max(glo + 0.1, min(0.8, 1 - float(lo[rest].sum())))
        if ghi <= float(hi[idx].sum()) and 1 - ghi <= float(hi[rest].sum()):
            groups.append({"idx": idx, "lo": glo, "hi": ghi, "name": "G"})
    return {"kind": "port", "S": S.tolist(), "mu": mu.tolist(), "lo": lo.tolist(), "hi": hi.tolist(),
            "groups": groups, "rf": 0.03, "tv": float(np.sqrt(np.diag(S)).mean() * 0.7)}


def cons_ref(p):
    n = len(p["mu"])
    A = [np.ones(n)]; b = [1.0]
    C, d = [], []
    for i in range(n):
        e = np.zeros(n); e[i] = 1; C.append(e); d.append(p["hi"][i])
        C.append(-e); d.append(-p["lo"][i])
    for g in p["groups"]:
        e = np.zeros(n); e[g["idx"]] = 1
        C.append(e); d.append(g["hi"]); C.append(-e); d.append(-g["lo"])
    return A, b, C, d


def slsqp_best(p, objective, extra=()):
    n = len(p["mu"]); rng = np.random.default_rng(7)
    A, b, C, d = cons_ref(p)
    cons = [{"type": "eq", "fun": lambda w: w.sum() - 1}] + [
        {"type": "ineq", "fun": (lambda w, c=c, dd=dd: dd - c @ w)} for c, dd in zip(C, d)] + list(extra)
    best = None
    for _ in range(25):
        w0 = rng.dirichlet(np.ones(n))
        r = scipy_opt.minimize(objective, w0, method="SLSQP", constraints=cons,
                               options={"ftol": 1e-15, "maxiter": 2000})
        viol = max([0] + [-(c["fun"](r.x)) for c in cons if c["type"] == "ineq"] + [abs(r.x.sum() - 1)])
        if viol < 1e-8 and (best is None or r.fun < best.fun):
            best = r
    return best


def test_generic_qps_match_quadprog():
    rng = np.random.default_rng(1)
    probs = []
    for _ in range(60):
        n = int(rng.integers(2, 15))
        M = rng.normal(size=(n, n)); Q = M @ M.T + 0.1 * np.eye(n)
        c = rng.normal(size=n)
        A = [np.ones(n).tolist()]; b = [1.0]
        C = np.vstack([np.eye(n), -np.eye(n), rng.normal(size=(3, n))])
        x0 = 0.5 * rng.dirichlet(np.ones(n)) + 0.5 / n     # inside the 0..0.6 box for n >= 2
        d = np.concatenate([np.full(n, 0.6), np.zeros(n), C[2 * n:] @ x0 + rng.uniform(0, 0.2, 3)])
        probs.append({"kind": "qp", "Q": Q.tolist(), "c": c.tolist(), "A": A, "b": b, "C": C.tolist(), "d": d.tolist()})
    out = run_js(probs)
    for p, r in zip(probs, out):
        ref = qp_ref(p["Q"], p["c"], p["A"], p["b"], p["C"], p["d"])
        assert r["ok"], r
        assert np.max(np.abs(np.array(r["x"]) - ref)) < 1e-7


def test_portfolios_against_references():
    rng = np.random.default_rng(2)
    probs = [rand_port(rng) for _ in range(40)]
    out = run_js(probs)
    for p, r in zip(probs, out):
        S, mu = np.array(p["S"]), np.array(p["mu"])
        A, b, C, d = cons_ref(p)
        # minimum variance
        ref = qp_ref(2 * S, np.zeros(len(mu)), A, b, C, d)
        assert r["mvok"]
        assert np.max(np.abs(np.array(r["mv"]) - ref)) < 1e-6
        # frontier point at a target return
        ref_t = qp_ref(2 * S, np.zeros(len(mu)), A + [mu], b + [r["tr"]], C, d)
        assert np.max(np.abs(np.array(r["tgt"]) - ref_t)) < 1e-6
        assert r["fok"], "every frontier point must pass the KKT check"
        # max return endpoint: compare with SLSQP on the linear program
        lp = slsqp_best(p, lambda w: -(mu @ w))
        assert r["r1"] >= -lp.fun - 1e-7
        # maximum Sharpe
        sh = lambda w: (mu @ w - p["rf"]) / np.sqrt(w @ S @ w)
        if r.get("mserr"):
            assert max(mu) <= p["rf"] or r["r1"] <= p["rf"] + 1e-9
            continue
        w = np.array(r["ms"])
        assert r["msok"], "max-Sharpe KKT check"
        assert abs(w.sum() - 1) < 1e-9 and np.all(np.array(C) @ w <= np.array(d) + 1e-8)
        ref_s = slsqp_best(p, lambda w: -sh(w))
        # SLSQP may overstep a limit by ~1e-8, which can buy it ~1e-7 of Sharpe; ours is exactly feasible
        assert sh(w) >= -ref_s.fun * (1 - 2e-7) - 1e-9, (sh(w), -ref_s.fun)
        assert abs(sh(w) - r["gs"]) < 1e-6, "exact and golden-section max Sharpe must agree"
        # target volatility: highest return with vol <= target
        tw = np.array(r["tv"])
        vol = np.sqrt(tw @ S @ tw)
        lowest = np.sqrt(np.array(r["mv"]) @ S @ np.array(r["mv"]))
        if p["tv"] > lowest + 1e-9:
            assert vol <= p["tv"] + 1e-9
            ref_v = slsqp_best(p, lambda w: -(mu @ w), [{"type": "ineq", "fun": lambda w: p["tv"] ** 2 - w @ S @ w}])
            assert mu @ tw >= -ref_v.fun - 1e-6, (mu @ tw, -ref_v.fun)


def test_ledoit_wolf_and_moments():
    rng = np.random.default_rng(3)
    probs = []
    for _ in range(10):
        p, T = int(rng.integers(2, 12)), int(rng.integers(24, 180))
        X = rng.normal(0, 0.04, (T, p)) @ rng.normal(size=(p, p)) * 0.5
        probs.append({"kind": "lw", "R": X.T.tolist()})
        probs.append({"kind": "mo", "R": X.T.tolist()})
    out = run_js(probs)
    for i in range(0, len(probs), 2):
        X = np.array(probs[i]["R"]).T
        cov, sh = skcov.ledoit_wolf(X)
        assert abs(out[i]["lw"]["shrink"] - sh) < 1e-10
        assert np.max(np.abs(np.array(out[i]["lw"]["S"]) - 12 * cov)) < 1e-12
        mo = out[i + 1]["mo"]
        assert np.max(np.abs(np.array(mo["mu"]) - 12 * X.mean(0))) < 1e-14
        assert np.max(np.abs(np.array(mo["S"]) - 12 * np.cov(X.T, ddof=1))) < 1e-14


def test_infeasible_limits_explained():
    out = run_js([{"kind": "port", "S": [[0.04, 0], [0, 0.09]], "mu": [0.05, 0.08], "lo": [0.6, 0.6], "hi": [1, 1], "groups": [], "rf": 0.03, "tv": 0.2}])
    assert out[0].get("mv") is None
