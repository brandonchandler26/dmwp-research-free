"""NYSE advancing / declining issues counted from FMP, and the Zweig Breadth Thrust read from them.

THE definition: the 10-day EMA of NYSE advancing issues / (advancing + declining) goes from below 0.40 to above 0.615
within 10 trading days. No other universe (S&P 500, Nasdaq, "all US stocks") may be called a Zweig thrust.

FMP has no NYSE advance/decline series, so every issue on its NYSE list is counted (stocks, preferreds, closed-end funds),
using dividend-adjusted closes: an ex-dividend drop is not a decline. Back-test Dec 29, 2026: one thrust since 2024
(Apr 24, 2025, the real one); readings within 0.008 of the published ones. In Aug 2024 the low was 0.402, a near miss,
so our count is an ESTIMATE. A thrust is declared, and scores, only once the owner has typed in the published NYSE counts for
the day it crossed (and for the low, when that was within 0.01 of 0.40). src/zweig.js holds the same rules for the page."""
import datetime as dt
from zoneinfo import ZoneInfo

from common import DATA, load_json, now_iso, save_json

FILE = DATA / "market" / "nyse_ad.json"
LOW, HIGH, WIN, BAND = 0.40, 0.615, 10, 0.01
WARM = 30                              # sessions before the average no longer depends on where it started
RECORD = {"2025-04-24"}                # thrusts already on the public record


def count_days(H):
    """{symbol: [(date, adjusted close), ...]} -> {date: [advancing, declining, unchanged]}. The first bar only sets the base."""
    out = {}
    for rows in H.values():
        for (_, p), (d, c) in zip(rows, rows[1:]):
            x = round(c - p, 6)
            k = out.setdefault(d, [0, 0, 0])
            k[0 if x > 0 else 1 if x < 0 else 2] += 1
    return out


def update(fmp, today):
    """Bring the saved daily counts up to date. None without an FMP key (the NYSE list needs one)."""
    old = load_json(FILE, None) or {}
    h = dict(old.get("h") or {})
    syms = [r["symbol"] for r in (fmp.get("batch-exchange-quote", exchange="NYSE") or []) if r.get("symbol")]
    if len(syms) < 2000:
        print("NYSE list unavailable:", len(syms))
        return old if h else None
    start = (today - dt.timedelta(days=21)).isoformat() if len(h) > 200 else (today - dt.timedelta(days=1100)).isoformat()

    def hist(t):
        rows = fmp.get("historical-price-eod/dividend-adjusted", symbol=t, **{"from": start}) or []
        return sorted((r["date"][:10], float(r["adjClose"])) for r in rows if r.get("adjClose") and (r.get("volume") or 0) > 0)
    H = {t: v for t, v in fmp.pmap(hist, syms, workers=12).items() if v}
    if len(H) < 2000:                          # FMP's list also carries thousands of symbols that no longer trade
        raise RuntimeError(f"NYSE histories for only {len(H)} of {len(syms)}")
    new = count_days(H)
    et = dt.datetime.now(ZoneInfo("America/New_York"))
    if et.hour * 60 + et.minute < 16 * 60 + 30:      # today's bars are not final before the close
        new.pop(et.date().isoformat(), None)
    ds = sorted(new)[1:]                       # the first day has only the few stocks with an earlier bar inside the window
    for d in ds[3:] if len(h) > 200 else ds:   # so do the days right after it, for rarely traded issues
        if new[d][0] + new[d][1] >= 1500:      # stray weekend bars and half-loaded days are not sessions
            h[d] = new[d]
    h = {d: h[d] for d in sorted(h)[-760:]}
    out = {"at": now_iso(), "src": "counted from FMP's NYSE list, dividend-adjusted closes", "h": h}
    save_json(FILE, out)
    return out


def published(ws):
    """Published counts typed into the page (workspace item list `nyse`)."""
    out = {}
    for x in (ws or {}).get("nyse") or []:
        if x.get("d") and (x.get("a") or 0) + (x.get("b") or 0) > 0:
            out[x["d"]] = [x["a"], x["b"]]
    return out


def zweig(h, pub=None):
    """Where the Zweig Breadth Thrust stands. Published counts replace ours on the days they exist."""
    pub = pub or {}
    ds = sorted(h)
    z, e = [], None
    for d in ds:
        a, b = (pub.get(d) or h[d])[:2]
        x = a / (a + b)
        e = x if e is None else e + 2 / 11 * (x - e)
        z.append(e)
    n = len(ds)
    if n <= WARM + WIN:
        return None

    def crossing(i, lo, hi):
        """Index of the lowest reading below `lo` in the 10 sessions before i, if session i is above `hi`."""
        if z[i] <= hi:
            return None
        j = min(range(i - WIN, i), key=lambda k: z[k])
        return j if z[j] < lo else None
    ev = []
    for i in range(WARM + WIN, n):
        j = crossing(i, LOW, HIGH)
        est = j is None
        if est:
            j = crossing(i, LOW + BAND, HIGH - BAND)
        if j is None:
            continue
        ok = not est and (ds[i] in RECORD or (ds[i] in pub and (z[j] < LOW - BAND or ds[j] in pub)))
        st = "confirmed" if ok else "possible"
        last = ev[-1] if ev else None
        if last and i - last["i"] <= 20:                     # same episode: keep the first day of its strongest status
            if last["st"] == "possible" and (st == "confirmed" or (last["est"] and not est)):
                ev[-1] = {"i": i, "d": ds[i], "z": round(z[i], 4), "low": ds[j], "lowZ": round(z[j], 4), "st": st, "est": est}
            continue
        ev.append({"i": i, "d": ds[i], "z": round(z[i], 4), "low": ds[j], "lowZ": round(z[j], 4), "st": st, "est": est})
    out = {"asOf": ds[-1], "z": round(z[-1], 4), "events": [{k: v for k, v in x.items() if k != "i"} for x in ev],
           "recent": next((x["d"] for x in ev if x["st"] == "confirmed" and x["i"] >= n - 15), None),
           "armed": None}
    j = next((k for k in range(n - 1, n - 1 - WIN, -1) if z[k] < LOW), None)
    fired = [x for x in ev if x["i"] > (j if j is not None else n) and not x["est"]]
    if j is not None and not fired:
        left = j + WIN - (n - 1)
        iss = sum(sum((pub.get(d) or h[d])[:2]) for d in ds[-10:]) / 10

        def need(k):
            q = (9 / 11) ** k
            return round((2 * (HIGH - q * z[-1]) / (1 - q) - 1) * iss)
        out["armed"] = {"low": ds[j], "lowZ": round(z[j], 4), "left": left, "need1": need(1), "needAll": need(left)}
    return out
