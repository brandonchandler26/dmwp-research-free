"""Shared helpers for the Research Terminal data robot."""
import json
import math
import os
import datetime as dt
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
CONFIG = ROOT / "config"


def load_json(path, default=None):
    """Reads plain or sealed files (scripts/vault.py); a sealed file needs DATA_KEY."""
    import vault
    try:
        with open(path, "rb") as f:
            return json.loads(vault.open_bytes(f.read()).decode("utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def _clean(o):
    if isinstance(o, float):
        if math.isnan(o) or math.isinf(o):
            return None
        return round(o, 6)
    if isinstance(o, dict):
        return {k: _clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [_clean(v) for v in o]
    return o


def save_json(path, obj, compact=True):
    """Atomic write: a crash or full disk mid-write can never leave a half-written file behind."""
    import os
    import tempfile
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(_clean(obj), separators=(",", ":")) if compact else json.dumps(_clean(obj), indent=1)
    json.loads(text)  # must round-trip
    import vault
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".tmp-", suffix=".json")
    with os.fdopen(fd, "wb") as f:
        f.write(vault.seal_bytes(text.encode("utf-8")))     # sealed when DATA_KEY is set (licensed data stays private)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def check_series(s, ticker=None):
    """Return a list of problems with a price series (empty = good).
    Futures and rate indexes may legitimately print zero or negative (oil Apr-2020, T-bill yields 2020-21)."""
    import math
    if not s or not s.get("d"):
        return ["empty"]
    n = len(s["d"])
    if any(len(s.get(k, [])) != n for k in ("c", "ac")):
        return ["ragged columns"]
    if any(b <= a for a, b in zip(s["d"], s["d"][1:])):
        return ["dates out of order / duplicated"]
    t = ticker or s.get("t") or ""
    signed = t.startswith("^") or "=F" in t or t == "CLUSD"     # CLUSD = CL=F at FMP: WTI settled at -37.63 on 2020-04-20
    bad = [i for i, c in enumerate(s["c"]) if c is None or not math.isfinite(c) or (c <= 0 and not signed)]
    if bad:
        return [f"{len(bad)} invalid closes"]
    return []


def guard_series(new, old, ticker=None):
    """Decide what to save. Never lets a bad or shorter download replace good history.
    Returns (series_to_save, note) — note is None when the new download was simply accepted."""
    probs = check_series(new, ticker)
    if probs:
        return (old, "rejected new download: " + ", ".join(probs)) if old else (None, "bad download, nothing saved: " + ", ".join(probs))
    if not old or check_series(old, ticker):
        return new, None
    if new["d"][-1] < old["d"][-1]:
        return old, f"new download older than saved data ({new['d'][-1]} < {old['d'][-1]}); kept saved"
    if new["d"][0] <= old["d"][0] or len(new["d"]) >= 0.98 * len(old["d"]):
        return new, None
    # new download is truncated at the front: keep our older history, append only newer days.
    # Adjusted closes are re-based at the overlap so the splice is seamless.
    idx = {d: i for i, d in enumerate(old["d"])}
    first_new = new["d"][0]
    if first_new not in idx:
        return old, "truncated download with no overlap; kept saved"
    j = idx[first_new]
    k = 1.0
    if old["ac"][j] and new["ac"][0]:
        k = new["ac"][0] / old["ac"][j]
    out = {}
    for key in ("d", "o", "h", "l", "c", "ac", "v"):
        if key in new and key in old:
            head = old[key][:j]
            if key == "ac":
                head = [round(x * k, 6) if x is not None else None for x in head]
            out[key] = head + new[key]
    out["src"] = new.get("src")
    return out, f"download truncated (starts {first_new}); spliced onto saved history from {old['d'][0]}"


def safe_name(ticker):
    """File-safe ticker: ^VIX -> _VIX, BRK.B -> BRK.B"""
    return ticker.replace("^", "_").replace("/", "-")


def is_free():
    """True in a copy of the free edition (config/edition.json, written by tools/make_free.py)."""
    return (load_json(CONFIG / "edition.json", {}) or {}).get("edition") == "free"


def universe(skip=()):
    """All tickers to pull = config defaults + every ticker in synced models/watchlists. skip: config groups to leave out."""
    cfg = load_json(CONFIG / "universe.json", {})
    ws = load_json(CONFIG / "workspace.json", {}) or {}
    tickers = []
    for k in ("markets", "sectors", "extra", "futures", "factors", "lowcost"):
        if k not in skip:
            tickers += cfg.get(k, [])
    tickers += [t for t in cfg.get("holdings", {}) if not t.startswith("_")]
    for m in ws.get("models", []):
        tickers += [h.get("t") for h in m.get("holdings", [])]
        tickers += parse_blend(m.get("benchmark", ""))
    for wl in ws.get("watchlists", []):
        tickers += wl.get("tickers", [])
    tickers += ws.get("holdingsTrack", [])
    # tickers loaded on demand from the app stay in the daily universe
    for f in sorted((DATA / "ondemand").glob("*.json")):
        st = load_json(f, {}) or {}
        if st.get("ok"):
            tickers.append(st.get("t"))
    out, seen = [], set()
    for t in tickers:
        if not t or t.strip()[:1] in ("@", "#"):     # saved models and custom assets have no market price to download
            continue
        t = t.strip().upper()
        if t and t not in seen and t != "CASH":
            seen.add(t)
            out.append(t)
    return out


def parse_blend(s):
    out = []
    for part in (s or "").replace("\n", ",").split(","):
        bits = part.strip().split()
        if bits and bits[0][0] not in "@#":      # "@Equity benchmark 80" is one of the saved models, "#CODE" a custom asset
            out.append(bits[0].upper())
    return out


def now_iso():
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def update_status(key, info):
    """One small file per job (data/status/<key>.json) so parallel robot runs never collide on one file.
    DMWP_STATUS_DIR redirects the files (the test suite points it at a temporary folder so tests never touch data/)."""
    import os
    base = Path(os.environ["DMWP_STATUS_DIR"]) if os.environ.get("DMWP_STATUS_DIR") else DATA / "status"
    save_json(base / f"{key}.json", {"at": now_iso(), **info}, compact=False)


def repair_adjusted(s, dists=None, mkt=None, min_y=0.01):
    """Remove bogus steps from the adjusted-close column (Dec 2026: FMP's dividend-adjusted BAI and EWY series both
    carried a ~22% / ~8% 'distribution' on 2026-11-18 that never happened; Tiingo's FAGCX repeats each December
    capital gain in February). A day where ac/c jumps implies a payment y = 1 - 1/f of the prior close. It is kept
    when it is real: a recorded dividend/capital gain within 5 days covers at least half of it, or the raw close fell
    with it (the raw return is further from the market's move that day than the adjusted return is). Otherwise the
    step is replaced by whatever was actually recorded near that date (often nothing) and earlier ac values are
    rebuilt from the closes. dists: [(date, amount per share)], mkt: {date: market daily return}.
    Returns (series, notes)."""
    import datetime as dt
    D, C, A = s.get("d") or [], s.get("c") or [], s.get("ac") or []
    if len(D) < 3 or len(A) != len(D):
        return s, []
    dd = [(dt.date.fromisoformat(d), float(v)) for d, v in (dists or []) if d and v]
    n = len(D)
    fac, notes = [1.0] * n, []
    ok = [i > 0 and bool(A[i] and A[i - 1] and C[i] and C[i - 1]) for i in range(n)]
    for i in range(1, n):
        if ok[i]:
            fac[i] = (A[i] / C[i]) / (A[i - 1] / C[i - 1])
    mk = mkt or {}
    for i in range(1, n):
        if not ok[i]:
            continue
        f = fac[i]
        y = 1 - 1 / f
        if y < min_y:
            continue
        day = dt.date.fromisoformat(D[i])
        rec = sum(v for d, v in dd if abs((d - day).days) <= 5)
        ry = rec / C[i - 1]
        r = C[i] / C[i - 1] - 1
        b, _noise = beta_noise(C, D, mk, i)
        m = b * mk.get(D[i], 0.0)         # Dec 2026 audit H2: beta-scaled, so bond, inverse and 3x funds are judged fairly
        # Dec 2026 audit H3: a recorded payout of more than 15% of the price that the price never paid out is a wrong
        # record (SOXX 2003-09-15: $4.01 on a $6.19 share, close -1.6%); it does not count as support for the step.
        if ry > 0.15 and r - m > -0.5 * ry:
            notes.append(f"{D[i]}: recorded payout {ry * 100:.1f}% of the price is not borne out by the price (close {r * 100:+.2f}%); ignored")
            ry = 0.0
        if ry >= 0.5 * y:
            continue
        radj = (1 + r) * f - 1
        if abs(r - m) <= abs(radj - m):
            keep = 1 / (1 - ry) if 0 < ry < 0.9 else 1.0
            fac[i] = keep
            # Dec 2026 audit (EWY): the vendor may put a REAL payout on the wrong day (FMP applied EWY's 2026 capital
            # gain on Nov 18; the price actually fell on the Dec 15 ex-date). Before dropping the step, look up to 25
            # trading days either side for a day where the fund fell by about that much more than the market and the
            # series doesn't already account for it. If moving the step there explains the drop, move it instead.
            g, best, bj = f / keep, None, None
            for j in range(max(1, i - 25), min(n, i + 26)):
                if j == i or not ok[j]:
                    continue
                rj, mj = C[j] / C[j - 1] - 1, mk.get(D[j], 0.0)
                now = (1 + rj) * fac[j] - 1 - mj                  # unexplained move today
                moved = (1 + rj) * fac[j] * g - 1 - mj            # with the step placed here
                gain = abs(now) - abs(moved)
                if rj < -0.75 * y and now < -0.5 * y and gain > 0.75 * y and (best is None or gain > best):   # the price itself fell by it
                    best, bj = gain, j
            if bj is not None:
                fac[bj] *= g
                notes.append(f"{D[i]}: moved {y * 100:.2f}% adjustment to {D[bj]}, the day the price fell by it "
                             f"(close {(C[bj] / C[bj - 1] - 1) * 100:+.2f}% that day)")
            else:
                notes.append(f"{D[i]}: removed {y * 100:.2f}% adjustment with no matching payment (close {r * 100:+.2f}% that day"
                             + (f", recorded {ry * 100:.2f}% kept" if ry > 0 else "") + ")")
    if not notes:
        return s, []
    ac = list(A)
    for i in range(len(D) - 1, 0, -1):
        if ac[i] is None or not C[i] or not C[i - 1]:
            continue
        ac[i - 1] = round(C[i - 1] * (ac[i] / C[i]) / fac[i], 6)
    out = dict(s); out["ac"] = ac
    return out, notes


def dists_for(ticker, actions=None):
    """Recorded distributions per share: dividends (actions file) + capital gains file, in the SAME split basis as the
    price files (split-adjusted, column 1). Dec 2026 audit: the as-paid amount (column 5) was used before, so a stock
    with a later reverse split (MSI 2008) looked like it paid a quarter of its real dividend. A capital gain that the
    dividend list already contains (same ex-date ±4 days, at least as large) is not counted twice."""
    import datetime as dt
    sn = safe_name(ticker)
    a = actions if actions is not None else (load_json(DATA / "actions" / f"{sn}.json", None) or {})
    a = clean_actions(a) or {}
    out = [(x[0], float(x[1])) for x in a.get("divs", []) if x and x[0] and x[1]]
    g = load_json(DATA / "distributions" / f"{sn}.json", None) or {}
    day = lambda s: dt.date.fromisoformat(s[:10])
    for r in g.get("cg", []):
        if not (r and r[0] and r[1]):
            continue
        if any(abs((day(d) - day(r[0])).days) <= 4 and v >= 0.98 * float(r[1]) for d, v in out):
            continue
        out.append((r[0], float(r[1])))
    return sorted(out)


def feed_dists(ticker, actions=None):
    """Like dists_for, but a dividend row this robot already corrected as "recorded twice" gives the amount the feed sent
    (column 7 "feed"). The vendor's adjusted closes are built from the feed's amount, so duplicate_payouts has to see it
    on every run (audit Dec 20, 2026: once the actions row held the corrected amount, ESIIX's doubled Jan 2024 step was
    no longer found and its 2024 return went back to 7.30% instead of 6.65%)."""
    a = actions if actions is not None else (load_json(DATA / "actions" / f"{safe_name(ticker)}.json", None) or {})
    feed = {x[0]: float(x[6]["feed"]) for x in a.get("divs", [])
            if x and len(x) > 6 and isinstance(x[6], dict) and "recorded twice" in str(x[6].get("note", "")) and x[6].get("feed")}
    return [(d, feed.get(d, v)) for d, v in dists_for(ticker, actions)]


def duplicate_payouts(dists, s):
    """Payouts the feed recorded twice (Dec 2026 audit: FMP lists ESIIX's January 2024 dividend as $0.0794, double its
    steady $0.0397, and its adjusted closes include the doubled amount). A payout is a duplicate when the fund pays a
    steady amount (the 6+ nearest payouts all within 15% of their median), this one is 2-4x that median, and the price
    fell on the ex-date by about the usual amount, not the recorded one. Returns {date: (recorded, corrected)}."""
    import statistics, bisect
    rows = sorted((d, float(v)) for d, v in dists if v)
    D, C = (s or {}).get("d") or [], (s or {}).get("c") or []
    out = {}
    for k, (d, v) in enumerate(rows):
        nb = [x for _, x in rows[max(0, k - 6):k] + rows[k + 1:k + 7]]
        if len(nb) < 6:
            continue
        med = statistics.median(nb)
        if med <= 0 or any(abs(x / med - 1) > 0.15 for x in nb):
            continue
        mult = v / med
        if not (1.9 <= mult <= 4.1 and abs(mult - round(mult)) < 0.1):
            continue
        i = bisect.bisect_left(D, d)
        if i <= 0 or i >= len(D) or not C[i] or not C[i - 1]:
            continue
        r = C[i] / C[i - 1] - 1
        # only decide when the extra amount clearly stands out from the fund's ordinary daily moves (a bond fund's 0.6%
        # stands out; an equity ETF's 0.15% does not, so a large ETF payout is never second-guessed from its price)
        lo, hi = max(1, i - 30), min(len(D), i + 31)
        noise = statistics.median([abs(C[j] / C[j - 1] - 1) for j in range(lo, hi) if j != i and C[j] and C[j - 1]] or [1])
        if (v - med) / C[i - 1] < 3 * max(noise, 1e-4):
            continue
        if abs(r + med / C[i - 1]) < abs(r + v / C[i - 1]):    # the price fell by the usual payout, not the recorded one
            out[d] = (v, med)
    return out


def fix_duplicate_payouts(s, dists):
    """Undo the extra step a duplicated payout put into the adjusted closes. Returns (series, notes, {date: corrected})."""
    dup = duplicate_payouts(dists, s)
    if not dup:
        return s, [], {}
    D, C, A = s["d"], s["c"], list(s["ac"])
    fac = [1.0] + [(A[i] / C[i]) / (A[i - 1] / C[i - 1]) if A[i] and A[i - 1] and C[i] and C[i - 1] else 1.0 for i in range(1, len(D))]
    import bisect
    notes = []
    for d, (v, med) in dup.items():
        i = bisect.bisect_left(D, d)
        if 0 < i < len(D) and D[i] == d:
            p = C[i - 1]
            # only when the adjusted closes really carry the doubled amount (the step is nearer the recorded payout than
            # the steady one); a vendor series that already counts it once is left alone, so this never corrects twice
            if abs(fac[i] - 1 / (1 - v / p)) >= abs(fac[i] - 1 / (1 - med / p)):
                continue
            fac[i] *= (1 - v / p) / (1 - med / p)
            notes.append(f"{d}: payout recorded as {v:g} is {v / med:.0f}x the fund's steady {med:g} and the price fell by "
                         f"the usual amount; counted once")
    for i in range(len(D) - 1, 0, -1):
        if A[i] is None or not C[i] or not C[i - 1]:
            continue
        A[i - 1] = round(C[i - 1] * (A[i] / C[i]) / fac[i], 6)
    out = dict(s); out["ac"] = A
    return out, notes, {d: med for d, (v, med) in dup.items()}


def rebuild_from_payouts(s, dists, mkt=None, min_y=0.01):
    """Total-return series built from the closes (NAV) and the recorded distributions, reinvested at the ex-date close:
    ac[i] / ac[i-1] = (c[i] + payouts going ex on day i) / c[i-1]. A payout dated on a non-trading day counts on the
    next trading day. Before the first recorded payout the vendor's adjusted series is kept. Scaled so the last adjusted
    close equals the last close (the vendors' convention).
    Dec 2026 audit: Tiingo's adjusted NAVs skipped or misplaced mutual fund distributions (FAGCX 2017 +28.45% instead of
    +35.06%, PSDYX 2023 +4.76% instead of 6.02%); this rebuild matched the published figures to 0.05."""
    import bisect
    D, C = s["d"], s["c"]
    if len(D) < 2 or not dists:
        return s
    pay = [0.0] * len(D)
    for d, v in dists:
        i = bisect.bisect_left(D, d)
        if 0 < i < len(D):
            pay[i] += v
    # Vendor steps the records don't explain are kept only when the price clearly confirms them: the step is 3x the fund's
    # ordinary daily gap to beta x market, and the adjusted move is closer to beta x market by most of the step.
    #  - no record within 5 days (Dec 2026: MLRRX, MVCHX, REREX, RPTTX paid in December before the feeds listed it;
    #    dropping those steps showed losses of up to 16%)
    #  - a record smaller than the vendor's step (HABDX 2009-12-18: a bond fund fell 2.86% on a +0.57% day; the feed
    #    lists only the 1.82% income dividend, not the capital gain)
    # Steps the price did not confirm are left out (FAGCX's repeated "distributions" every February, on ordinary days).
    import datetime as dt, statistics
    A0, mk = s.get("ac") or C, mkt or {}
    dday = [dt.date.fromisoformat(d) for d, v in dists if v]
    R = [None] + [C[i] / C[i - 1] - 1 if C[i] and C[i - 1] else None for i in range(1, len(D))]
    M = [mk.get(d, 0.0) for d in D]

    def expected(i):
        """the fund's beta to the market over the 60 sessions either side (a bond fund barely follows SPY), and its
        ordinary daily gap from beta x market"""
        js = [j for j in range(max(1, i - 60), min(len(D), i + 61)) if j != i and R[j] is not None]
        if len(js) < 3:
            return 1.0, 0.0
        mr, mm = sum(R[j] for j in js) / len(js), sum(M[j] for j in js) / len(js)
        vm = sum((M[j] - mm) ** 2 for j in js)
        b = sum((R[j] - mr) * (M[j] - mm) for j in js) / vm if vm else 0.0
        return b, statistics.median(abs(R[j] - b * M[j]) for j in js)

    for i in range(1, len(D)):
        if not (A0[i] and A0[i - 1] and C[i] and C[i - 1]):
            continue
        f = (A0[i] / C[i]) / (A0[i - 1] / C[i - 1]); yv = 1 - 1 / f
        yr = pay[i] / C[i - 1]
        if yv < min_y or yv - yr < 0.5 * min_y:
            continue
        day = dt.date.fromisoformat(D[i])
        if not pay[i] and any(abs((x - day).days) <= 5 for x in dday):
            continue                                            # a record nearby: the vendor may only have the date wrong
        b, noise = expected(i)
        extra = yv - yr
        if extra < 3 * max(noise, 1e-4):
            continue
        r, m = R[i], b * M[i]
        with_rec = abs((1 + r) / (1 - yr) - 1 - m)
        with_vendor = abs((1 + r) * f - 1 - m)
        if with_rec - with_vendor > 0.75 * extra:
            pay[i] = yv * C[i - 1]
    # before the first recorded payout the records may simply not reach back (TMBFX's start in Aug 2017 although the
    # fund paid monthly long before): keep the vendor's own adjusted series there, the records from then on
    first = min((bisect.bisect_left(D, d) for d, v in dists if v), default=len(D))
    A = s.get("ac") or C
    tr = [1.0]
    for i in range(1, len(D)):
        if i < first and A[i] and A[i - 1]:
            tr.append(tr[-1] * A[i] / A[i - 1])
        else:
            tr.append(tr[-1] * ((C[i] + pay[i]) / C[i - 1] if C[i] and C[i - 1] else 1.0))
    k = C[-1] / tr[-1]
    out = dict(s); out["ac"] = [round(x * k, 6) for x in tr]
    return out


def market_returns(s):
    """{date: daily return} from a price series (SPY) for repair_adjusted."""
    if not s or not s.get("d"):
        return {}
    c = s.get("ac") or s.get("c")
    return {s["d"][i]: c[i] / c[i - 1] - 1 for i in range(1, len(c)) if c[i] and c[i - 1]}


def unadjusted_split_divs(a, s):
    """{ex_date: (amount, factor)} for dividends a later split never restated. FMP's split-adjusted amount for the
    Select Sector SPDRs (split Dec 5, 2025) and a few others is still the pre-split payout: XLU Sep 23, 2024 shows
    0.53949 while the adjusted close only stepped 0.685% (= 0.27 a split-adjusted share). A row is flagged only when its
    yield against the split-adjusted close is the split factor (within 20%) times the step the adjusted close took that
    day, for splits of 3-for-2 or more."""
    import bisect
    sp = [(x[0], float(x[1])) for x in (a or {}).get("splits") or [] if x and x[0] and x[1]]
    if not sp or not s or not s.get("d"):
        return {}
    d, c, ac = s["d"], s["c"], s["ac"]
    out = {}
    for x in a.get("divs") or []:
        if not x or not x[0] or not x[1]:
            continue
        F = 1.0
        for sd, f in sp:
            if sd > x[0]:
                F *= f
        if F < 1.5:
            continue
        i = bisect.bisect_left(d, x[0])
        if i <= 0 or i >= len(d) or not c[i - 1]:
            continue
        # the vendor's step can sit a session or two off the recorded ex-date (XLE Mar 17, 2017: step on the 16th), so
        # the largest step within 3 sessions is used (closeout Dec 20, 2026: 7 sector-SPDR rows were missed)
        from datetime import date as _dt
        x0 = _dt.fromisoformat(x[0])
        near = range(max(1, i - 3), min(len(d), i + 4)) if x[1] / c[i - 1] >= 0.004 else ([i] if d[i] == x[0] else [])
        steps = [(ac[k] / ac[k - 1]) / (c[k] / c[k - 1]) - 1 for k in near     # a small payout uses its own day only
                 if c[k] and c[k - 1] and ac[k] and ac[k - 1] and abs((_dt.fromisoformat(d[k]) - x0).days) <= 5]
        step = max(steps) if steps else 0
        if step < 0.001:      # below 0.1% the step is lost in rounding noise
            continue
        k = (x[1] / c[i - 1]) / step
        if abs(k / F - 1) < 0.2:
            out[x[0]] = (x[1], F)
    return out


def beta_noise(C, D, mk, i, span=60):
    """The fund's beta to the market over `span` sessions either side of i (a bond fund barely follows SPY, an inverse
    fund moves against it, a 3x fund triples it) and its ordinary daily gap from beta x market (median absolute)."""
    import statistics
    js = [j for j in range(max(1, i - span), min(len(D), i + span + 1)) if j != i and C[j] and C[j - 1]]
    if len(js) < 3:
        return 1.0, 0.0
    R = {j: C[j] / C[j - 1] - 1 for j in js}
    M = {j: (mk or {}).get(D[j], 0.0) for j in js}
    mr, mm = sum(R.values()) / len(js), sum(M.values()) / len(js)
    vm = sum((M[j] - mm) ** 2 for j in js)
    b = sum((R[j] - mr) * (M[j] - mm) for j in js) / vm if vm else 0.0
    return b, statistics.median(abs(R[j] - b * M[j]) for j in js)


SPLIT_RATIOS = (2, 3, 4, 5, 10, 1 / 2, 1 / 3, 1 / 4, 1 / 5, 1 / 10, 3 / 2, 2 / 3)


def is_level_series(t):
    """Index levels, rates, volatility, futures and FX: their real moves are big and often reverse within days (VIX
    +65% on Aug 5, 2024; ^IRX), so no bad-bar or split check is applied to them."""
    t = str(t or "")
    return t.startswith(("^", "_")) or "=" in t or t.endswith(("USD", ".NYB")) or "-USD" in t


def _beta(D, X, mk):
    """Beta of a series to the market over all shared days, daily returns capped at +/-10%, clamped to 0-3 (1 if short)."""
    xs, ys = [], []
    for i in range(1, len(D)):
        if X[i] and X[i - 1] and D[i] in mk:
            r = max(-0.1, min(0.1, X[i] / X[i - 1] - 1)); m = max(-0.1, min(0.1, mk[D[i]]))
            xs.append(m); ys.append(r)
    if len(xs) < 60:
        return 1.0
    mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
    v = sum((x - mx) ** 2 for x in xs)
    return max(0.0, min(3.0, sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / v)) if v else 1.0


def fix_bad_bars(s, mkt=None, run=6, ticker=None):
    """Bad bars in old vendor history (Dec 2026 audit H4, narrowed Dec 20, 2026 after it erased real history:
    Black Monday 1987, Lehman week 2008, March 2020 and ~380 VIX / ^IRX bars had been replaced by straight lines).
    - Index levels, rates, volatility, futures and FX are never touched (is_level_series).
    - An excursion: the close moves more than 15% beyond its beta-scaled market move and comes back to within 4% (plus
      the market's move) of where it started within `run` sessions, AND there is evidence the bars are not real trades:
      zero volume on every bar of the excursion while the ticker normally trades (IWR Jul-Aug 2001: 10.70 between real
      14.78 trades), or a move more than 35% beyond the market and 15x the ticker's ordinary daily move (a new,
      volatile stock's real +42% day, CRWV 2025-04-01, stays), or, for a fund with no exchange volume (mutual funds), more than
      40x its ordinary daily move (ESIIX, a bond fund, +37% on 2009-07-20 then back). A sharp real move that reverses (KO -23.6% on Oct 19, 1987; BAC -21%
      on Sep 15, 2008) has volume and none of the rest, so it stays. Replaced bars get the line between the good bars
      either side for c and ac (ac keeps its own adjustment ratio), and o = h = l = c, volume 0.
    - An adjusted-only excursion: ac/c jumps more than 15% and comes back within `run` sessions while the close did not
      (FSELX 1995/1997/2000, MLRRX 2018): the adjustment ratio is replaced by the line between the good bars.
    - An unadjusted split: a one-day move of more than 40% that holds, is 2, 3, 4, 5, 10 or their inverse within 3%,
      while the market moved less than 5%, and, where the ticker trades, volume moved inversely to the price (the share
      count changed). 3:2 is not accepted: real +50% days (AMD 2016-04-22, NBIS 2025-09-09, SHOP 2015-05-21) were
      mistaken for it. Earlier history is restated by the ratio (IJS 2003-12-12 +101.5%).
    mkt: {date: market daily return}, SPY then the S&P 500 index before 1993 (market_full). Returns (series, notes)."""
    import statistics
    t = ticker or s.get("t")
    D = s.get("d") or []
    n = len(D)
    if n < 4 or is_level_series(t):
        return s, []
    mk = mkt or {}
    out = dict(s)
    notes = []
    X = list(out.get("c") or [])
    A = list(out.get("ac") or [])
    V = list(out.get("v") or [])
    hasA, hasV = len(A) == n, len(V) == n
    if len(X) != n:
        return s, []
    for oc in ("o", "h", "l"):
        if len(out.get(oc) or []) == n:
            out[oc] = list(out[oc])
    beta = _beta(D, X, mk)
    absr = [abs(X[k] / X[k - 1] - 1) for k in range(1, n) if X[k] and X[k - 1]]

    def noise(i):
        w = [abs(X[k] / X[k - 1] - 1) for k in range(max(1, i - 60), min(n, i + 61)) if not (i - 1 <= k <= i + run) and X[k] and X[k - 1]]
        return statistics.median(w) if len(w) >= 10 else (statistics.median(absr) if absr else 0.01)

    def trades(i):
        if not hasV:
            return False
        w = [V[k] or 0 for k in range(max(0, i - 30), min(n, i + 31)) if not (i <= k <= i + run)]
        return bool(w) and statistics.median(w) > 0

    i = 1
    while i < n - 1:
        if not (X[i] and X[i - 1]):
            i += 1; continue
        m = mk.get(D[i], 0.0)
        r = X[i] / X[i - 1] - 1
        dev = abs(r - beta * m)
        if dev > 0.15:
            fixed = False
            for j in range(i, min(n - 1, i + run)):
                if not (X[j + 1] and abs(X[j + 1] / X[i - 1] - 1) < 0.04 + abs(beta * sum(mk.get(D[k], 0.0) for k in range(i, j + 2)))):
                    continue
                traded = trades(i)
                zero_vol = traded and all(not V[k] for k in range(i, j + 1))
                nz = max(noise(i), 1e-4)
                why = ("zero volume" if zero_vol else f"{dev * 100:.0f}% beyond the market, {dev / nz:.0f}x its ordinary daily move"
                       if dev > max(0.35, 15 * nz) else
                       f"{dev / nz:.0f}x its ordinary daily move, no exchange volume"
                       if not traded and dev > 40 * nz else None)
                if not why:
                    break          # a real move that reversed: keep it
                a0, b0 = X[i - 1], X[j + 1]
                qa = A[i - 1] / a0 if hasA and A[i - 1] else None
                qb = A[j + 1] / b0 if hasA and A[j + 1] else None
                for k in range(i, j + 1):
                    f = (k - i + 1) / (j - i + 2)
                    X[k] = round(a0 * (b0 / a0) ** f, 6)
                    if qa and qb:
                        A[k] = round(X[k] * qa * (qb / qa) ** f, 6)
                    for oc in ("o", "h", "l"):
                        if len(out.get(oc) or []) == n:
                            out[oc][k] = X[k]
                    if hasV:
                        V[k] = 0
                notes.append(f"{D[i]}{'' if j == i else ' to ' + D[j]}: close {r * 100:+.1f}% excursion that reverted ({why}); "
                             f"replaced by the line between {D[i - 1]} and {D[j + 1]}")
                i = j + 1; fixed = True; break
            if not fixed and abs(m) < 0.05 and abs(r) > 0.4:
                q = X[i] / X[i - 1]
                hit = next((k for k in SPLIT_RATIOS if k not in (3 / 2, 2 / 3) and abs(q / k - 1) < 0.03), None)
                holds = all(X[k] and abs(X[k] / X[i] - 1) < 0.25 for k in range(i, min(n, i + 10)))
                vol_ok = True
                if hit and hasV and trades(i):
                    vb = [V[k] for k in range(max(0, i - 20), i) if V[k]]
                    va = [V[k] for k in range(i + 1, min(n, i + 21)) if V[k]]
                    if vb and va:
                        vr = statistics.median(va) / statistics.median(vb)
                        vol_ok = 0.5 / hit <= vr <= 2.0 / hit
                if hit and holds and vol_ok:
                    for k in range(i):
                        if X[k]:
                            X[k] = round(X[k] * hit, 6)
                        if hasA and A[k]:
                            A[k] = round(A[k] * hit, 6)
                    for oc in ("o", "h", "l"):
                        Y = list(out.get(oc) or [])
                        if len(Y) == n:
                            for k in range(i):
                                if Y[k]:
                                    Y[k] = round(Y[k] * hit, 6)
                            out[oc] = Y
                    notes.append(f"{D[i]}: close {r * 100:+.1f}% while the market moved {m * 100:+.1f}%, a {hit:g}x ratio that held: unadjusted split, earlier history restated")
        i += 1
    # adjusted-only excursions: the adjustment ratio ac/c jumps and comes back while the close did not
    if hasA:
        i = 1
        while i < n - 1:
            if not (A[i] and A[i - 1] and X[i] and X[i - 1]):
                i += 1; continue
            q0, q1 = A[i - 1] / X[i - 1], A[i] / X[i]
            if abs(q1 / q0 - 1) > 0.15:
                for j in range(i, min(n - 1, i + run)):
                    if A[j + 1] and X[j + 1] and abs((A[j + 1] / X[j + 1]) / q0 - 1) < 0.04:
                        qb = A[j + 1] / X[j + 1]
                        for k in range(i, j + 1):
                            A[k] = round(X[k] * q0 * (qb / q0) ** ((k - i + 1) / (j - i + 2)), 6)
                        notes.append(f"{D[i]}{'' if j == i else ' to ' + D[j]}: adjusted close {(q1 / q0 - 1) * 100:+.1f}% beyond the close, "
                                     f"reverted; adjustment replaced by the line between {D[i - 1]} and {D[j + 1]}")
                        i = j; break
            i += 1
    if not notes:
        return s, []
    out["c"] = X
    if hasA:
        out["ac"] = A
    if hasV:
        out["v"] = V
    return out, notes


def market_full(spy=None, gspc=None):
    """{date: market daily return}: SPY's total return, and the S&P 500 index on days before SPY (1993) so 1987 is
    measured against the market, not against zero."""
    spy = spy if spy is not None else load_json(DATA / "prices" / "SPY.json", None)
    gspc = gspc if gspc is not None else load_json(DATA / "prices" / f"{safe_name('^GSPC')}.json", None)
    out = market_returns(gspc)
    out.update(market_returns(spy))
    return out


def ttm_dividends(divs, asof):
    """Sum of the distributions that went ex in the 12 months up to `asof` (the last price date), per share in the price
    file's basis. Audit Dec 20, 2026: the old window had no end, so dividends declared but not yet ex were counted (VOE
    2.46% instead of 1.92%, SMH 0.50% instead of 0.23%), and a 365-day window can catch the same quarter twice a year
    apart (FVAL Dec 19, 2025 and Dec 18, 2026). When the window holds more payment dates than the fund's usual count
    per year (from its last 5 payments) and the oldest sits within a quarter of a payment gap of the window's start, it
    is the previous year's payment and is dropped. Several payouts on one ex-date count as one payment date."""
    import datetime as dt, statistics
    day = lambda x: dt.date.fromisoformat(x[:10])
    a = day(asof)
    lo = (a - dt.timedelta(days=365)).isoformat()
    rows = sorted((x[0], float(x[1])) for x in divs or [] if x and x[0] and x[1] and x[0] <= asof)
    win = [(d, v) for d, v in rows if d > lo]
    dates = sorted({d for d, _ in rows})[-5:]
    if len(dates) >= 3:
        gap = statistics.median((day(b) - day(c)).days for c, b in zip(dates, dates[1:]))
        n = min((12, 4, 2, 1), key=lambda k: abs(365 / k - gap)) if gap > 0 else None
        wd = sorted({d for d, _ in win})
        if n and len(wd) > n and (day(wd[0]) - day(lo)).days < 0.25 * gap:
            win = [(d, v) for d, v in win if d != wd[0]]
    return sum(v for _, v in win)


def drop_weekend_bars(s):
    """Daily files hold one bar per trading day. FMP's futures and currency series add a Sunday bar (the Sunday-evening
    start of Monday's session; DXY had 28 since June 2026), so 'the last 63 bars' was not 3 months and returns measured
    across bars differed from every other ticker (audit M6, Dec 20, 2026). Saturday and Sunday bars are removed; the
    Monday close is unchanged, so returns between closes stay the same."""
    import datetime as dt
    D = (s or {}).get("d") or []
    keep = [i for i, d in enumerate(D) if dt.date.fromisoformat(d[:10]).weekday() < 5]
    if len(keep) == len(D):
        return s
    out = dict(s)
    for k, v in s.items():
        if isinstance(v, list) and len(v) == len(D):
            out[k] = [v[i] for i in keep]
    return out


def clean_actions(a):
    """Identical dividend rows the feed sends twice are kept once (SLVM 2023-10-02 $0.30), and a payment date before the
    ex-date (22 old mutual-fund rows: RFFTX, RFGTX, FSELX) is treated as unknown (audit Dec 20, 2026)."""
    if not a or not a.get("divs"):
        return a
    seen, out = set(), []
    for x in a["divs"]:
        k = (x[0], round(float(x[1] or 0), 8))
        if k in seen:
            continue
        seen.add(k)
        if len(x) > 2 and x[2] and x[2] < x[0]:
            x = list(x); x[2] = None
        out.append(x)
    return {**a, "divs": out}


def apply_missing_payouts(s, dists, mkt=None):
    """A recorded payout that the vendor's adjusted series leaves out (no step in adjusted / close within 4 sessions of the
    ex-date) is added (audit Dec 20, 2026: FSELX's Dec 1995 and Dec 2000 capital gains, ~20% each; VB 2004-07; SPMD,
    XLE, XLK, LLY, PG, TSM). Under 5% of the price it goes on the ex-date. 5% or more is trusted only where the close fell
    by 75%-150% of it beyond the market within 4 sessions, and goes on that day (FSELX fell on the 15th, the record says
    the 18th); otherwise it is left out (vendor amounts such as NEM 1987 52%, SOXX 2003 65%). Returns (series, notes)."""
    D, C, A = s.get("d") or [], s.get("c") or [], s.get("ac") or []
    n = len(D)
    if n < 3 or len(C) != n or len(A) != n:
        return s, []
    mk = mkt or {}
    A = list(A); notes = []
    q = lambda k: A[k] / C[k] if A[k] and C[k] else None
    for ex, amt in sorted(dists):
        if not amt or ex <= D[0] or ex > D[-1]:
            continue
        i = next(k for k in range(n) if D[k] >= ex)
        if not C[i - 1]:
            continue
        frac = amt / C[i - 1]
        if frac < 0.01:
            continue
        want = 1 / (1 - frac) - 1 if frac < 1 else 1
        lo, hi = max(1, i - 4), min(n - 1, i + 4)
        steps = [q(k) / q(k - 1) - 1 for k in range(lo, hi + 1) if q(k) and q(k - 1)]
        if steps and max(steps) >= 0.25 * want:
            continue                        # the vendor has a step: counted (a size mismatch is a record problem, e.g. XLE
                                            # 2017 rows not restated for the 2025 split, so it is left alone)
        at = i
        if frac >= 0.05:
            drops = [(C[k] / C[k - 1] - 1 - mk.get(D[k], 0.0), k) for k in range(lo, hi + 1) if C[k] and C[k - 1]]
            d, k = min(drops) if drops else (0, None)
            if k is None or not (0.75 * frac <= -d <= 1.5 * frac):
                continue                    # the price does not confirm a payout that large
            at = k
            frac = amt / C[at - 1]
        f = 1 - frac
        if not 0 < f < 1:
            continue
        for k in range(at):
            if A[k]:
                A[k] = round(A[k] * f, 6)
        notes.append(f"{ex}: recorded payout {amt:g} ({frac * 100:.2f}% of the price) was missing from the adjusted series; "
                     f"added on {D[at]}")
    if not notes:
        return s, []
    return {**s, "ac": A}, notes


def trim_broken_start(s, mkt=None, splits=(), min_hits=5):
    """A series whose early history is broken (5+ one-day moves of more than 60% beyond the market that are not splits:
    TTE.PA before 2006 ran 0.0078 -> 54) starts after the last such move (audit Dec 20, 2026). Returns (series, note)."""
    D, C = s.get("d") or [], s.get("c") or []
    if is_level_series(s.get("t")) or len(D) < 30:
        return s, None
    mk = mkt or {}; sp = {x[0] for x in splits or []}
    hits = [i for i in range(1, len(D)) if C[i] and C[i - 1] and D[i] not in sp and abs(C[i] / C[i - 1] - 1 - mk.get(D[i], 0.0)) > 0.6]
    if len(hits) < min_hits:
        return s, None
    k = hits[-1]
    out = {kk: (v[k:] if isinstance(v, list) and len(v) == len(D) else v) for kk, v in s.items()}
    return out, f"history before {D[k]} dropped: {len(hits)} one-day moves of more than 60% beyond the market that are not splits"
