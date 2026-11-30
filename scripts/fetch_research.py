"""Company + fund research and calendars from FMP (needs FMP_API_KEY).

  data/research/<T>.json     everything listed in config/fmp_research.json (stocks: profile, ratios, scores, DCF,
                             10y/12q statements, growth, segments, estimates, ratings, price targets, earnings,
                             transcript dates, executives & pay, 13F owners, ETFs holding it, insiders, Congress,
                             news, press releases, SEC filings; funds: info, sectors, countries, news)
  data/transcripts/<T>.json  latest earnings-call transcript (stocks)
  data/calendar.json         earnings (yours + stocks inside your funds + all large caps), dividends,
                             US economic releases, IPOs, splits
Usage: fetch_research.py [TICKER ...]   (no args = whole universe)
"""
import datetime as dt
import json
import sys
import time
from pathlib import Path

import fmp
from common import DATA, universe, load_json, save_json, safe_name, now_iso


def pick(d, keys):
    return {k: d.get(k) for k in keys if d and d.get(k) is not None}


SPEC = json.loads((Path(__file__).resolve().parent.parent / "config" / "fmp_research.json").read_text())


def fill(v, ctx):
    if isinstance(v, str):
        for k, x in ctx.items():
            v = v.replace("{" + k + "}", str(x))
    return v


def run_spec(e, ctx):
    rows = fmp.get(e["ep"], **{k: fill(v, ctx) for k, v in e.get("p", {}).items()})
    if isinstance(rows, dict):
        rows = [rows]
    rows = [r for r in (rows or []) if isinstance(r, dict)]
    if e.get("sort"):
        rows.sort(key=lambda r: (r.get(e["sort"]) is not None, r.get(e["sort"]) or 0), reverse=True)
    if e.get("keep"):
        rows = [{k: r[k] for k in e["keep"] if r.get(k) is not None} for r in rows]
    for f, n in (e.get("trunc") or {}).items():
        for r in rows:
            if isinstance(r.get(f), str) and len(r[f]) > n:
                r[f] = r[f][:n].rsplit(" ", 1)[0] + "…"
    if e.get("m") == "one":
        return rows[0] if rows else None
    return rows[: e.get("n", 50)]


def research(t, kind):
    today = dt.date.today()
    y, q = fmp.last_13f_quarter(today)
    ctx = {"t": t, "y": y, "q": q, "d0": today.isoformat(), "d-365": (today - dt.timedelta(days=365)).isoformat()}
    spec = SPEC["stock"] if kind == "EQUITY" else SPEC["fund"]
    out = {"t": t, "at": now_iso(), "src": "FMP", "kind": "stock" if kind == "EQUITY" else "fund", "q13f": f"{y} Q{q}"}
    from concurrent.futures import ThreadPoolExecutor
    def one(e):
        try:
            return e["k"], run_spec(e, ctx), None
        except Exception as ex:  # noqa
            return e["k"], None, f"{e['k']}: {str(ex)[:80]}"
    with ThreadPoolExecutor(max_workers=8) as ex:
        for k, v, err in ex.map(one, spec):
            if v:
                out[k] = v
            if err:
                out.setdefault("err", []).append(err)
    if kind == "EQUITY":
        try:
            h, hh = inst_history(t, y, q)
            if h:
                out["instHist"] = h
            if hh:
                out["instHold"] = hh
        except Exception as ex:  # noqa
            out.setdefault("err", []).append(f"instHist: {str(ex)[:80]}")
    return out


def prev_quarters(y, q, n):
    out = []
    for _ in range(n):
        out.append((y, q))
        y, q = (y - 1, 4) if q == 1 else (y, q - 1)
    return out[::-1]          # oldest first


def inst_history(t, y, q, nq=8, nh=6):
    """13F share counts over the last nq quarters (whole market) and the share count of each large holder over the
    last nh quarters. Share counts, not dollar values: a value change mixes price moves with real buying/selling.
    The app adjusts older quarters for stock splits."""
    from concurrent.futures import ThreadPoolExecutor
    Q = prev_quarters(y, q, nq)
    def summ(yq):
        r = fmp.one("institutional-ownership/symbol-positions-summary", symbol=t, year=str(yq[0]), quarter=str(yq[1])) or {}
        if not r.get("numberOf13Fshares"):
            return None
        return {"p": f"{yq[0]}Q{yq[1]}", "d": str(r.get("date", ""))[:10], "sh": r.get("numberOf13Fshares"), "inv": r.get("investorsHolding"),
                "inc": r.get("increasedPositions"), "red": r.get("reducedPositions"), "nw": r.get("newPositions"), "cl": r.get("closedPositions"),
                "own": r.get("ownershipPercent"), "calls": r.get("totalCalls"), "puts": r.get("totalPuts")}
    def hold(yq):
        rows = fmp.get("institutional-ownership/extract-analytics/holder", symbol=t, year=str(yq[0]), quarter=str(yq[1]), limit=60) or []
        return {str(r.get("cik")): (r.get("investorName"), r.get("sharesNumber")) for r in rows if r.get("cik")}
    with ThreadPoolExecutor(max_workers=8) as ex:
        S = list(ex.map(summ, Q))
        HQ = Q[-nh:]
        H = list(ex.map(hold, HQ))
    hist = [x for x in S if x]
    if not H or not H[-1]:
        return hist, None
    top = sorted(H[-1].items(), key=lambda kv: -(kv[1][1] or 0))[:40]
    rows = [{"cik": c, "nm": nm, "sh": [(h.get(c) or (None, None))[1] for h in H]} for c, (nm, _) in top]
    return hist, {"qs": [f"{a}Q{b}" for a, b in HQ], "rows": rows}


def transcript(t, dates):
    """Latest earnings-call transcript, saved once per quarter (it never changes afterwards)."""
    if not dates:
        return
    d = dates[0]
    f = DATA / "transcripts" / f"{safe_name(t)}.json"
    old = load_json(f, None)
    if old and old.get("year") == d.get("fiscalYear") and old.get("quarter") == d.get("quarter"):
        return
    rows = fmp.get("earning-call-transcript", symbol=t, year=d.get("fiscalYear"), quarter=d.get("quarter")) or []
    if rows and rows[0].get("content"):
        save_json(f, {"t": t, "year": d.get("fiscalYear"), "quarter": d.get("quarter"), "date": rows[0].get("date"), "content": rows[0]["content"], "src": "FMP"})


def calendars(tickers, meta):
    today = dt.date.today()
    mine = set(tickers)
    # the stocks inside the funds you track count too (earnings that move your funds)
    by = (load_json(DATA / "holdings" / "by_stock.json", {}) or {}).get("map", {})
    inside = {k: v for k, v in by.items() if any(w >= 1.0 for _, w in v)}
    want = mine | set(inside)
    cal = {"at": now_iso(), "earnings": [], "dividends": [], "economic": []}
    try:
        rows = fmp.get("earnings-calendar", **{"from": today.isoformat(), "to": (today + dt.timedelta(days=45)).isoformat()}) or []
        cal["earnings"] = sorted([{**pick(r, ["symbol", "date", "epsEstimated", "revenueEstimated", "epsActual"]), "mine": r["symbol"] in mine,
                                   "via": [f"{f} {w:.1f}%" for f, w in inside.get(r["symbol"], [])[:4]]} for r in rows if r.get("symbol") in want], key=lambda r: r["date"])
    except Exception as e:  # noqa
        print("earnings calendar fail", e)
    try:
        rows = fmp.get("dividends-calendar", **{"from": (today - dt.timedelta(days=7)).isoformat(), "to": (today + dt.timedelta(days=45)).isoformat()}) or []
        cal["dividends"] = sorted([pick(r, ["symbol", "date", "recordDate", "paymentDate", "declarationDate", "dividend", "yield", "frequency"]) for r in rows if r.get("symbol") in mine], key=lambda r: r["date"])
    except Exception as e:  # noqa
        print("dividend calendar fail", e)
    try:
        rows = fmp.get("economic-calendar", **{"from": (today - dt.timedelta(days=3)).isoformat(), "to": (today + dt.timedelta(days=14)).isoformat()}) or []
        cal["economic"] = sorted([pick(r, ["date", "event", "impact", "previous", "estimate", "actual", "unit"]) for r in rows
                                  if r.get("country") == "US" and r.get("impact") in ("High", "Medium")], key=lambda r: r["date"])
    except Exception as e:  # noqa
        print("economic calendar fail", e)
    try:
        rows = fmp.get("ipos-calendar", **{"from": (today - dt.timedelta(days=14)).isoformat(), "to": (today + dt.timedelta(days=45)).isoformat()}) or []
        cal["ipos"] = sorted([pick(r, ["symbol", "date", "company", "exchange", "actions", "shares", "priceRange", "marketCap"]) for r in rows
                              if r.get("exchange") in ("NASDAQ", "NYSE", "AMEX", "NYSE American", "NYSE Arca")], key=lambda r: r["date"])
    except Exception as e:  # noqa
        print("ipo calendar fail", e)
    try:
        rows = fmp.get("splits-calendar", **{"from": (today - dt.timedelta(days=14)).isoformat(), "to": (today + dt.timedelta(days=60)).isoformat()}) or []
        cal["splits"] = sorted([{**pick(r, ["symbol", "date", "numerator", "denominator", "splitType"]), "mine": r.get("symbol") in want}
                                for r in rows if r.get("symbol") and "." not in r["symbol"]], key=lambda r: r["date"])
    except Exception as e:  # noqa
        print("split calendar fail", e)
    try:
        # whole-market earnings for the next 2 weeks (big names only) so the calendar isn't limited to your tickers
        rows = fmp.get("earnings-calendar", **{"from": today.isoformat(), "to": (today + dt.timedelta(days=14)).isoformat()}) or []
        scr = {r[0]: r[2] for r in ((load_json(DATA / "market" / "screener.json", {}) or {}).get("rows") or [])}
        cal["earningsAll"] = sorted([{**pick(r, ["symbol", "date", "epsEstimated", "revenueEstimated", "epsActual"]), "mcap": scr[r["symbol"]]}
                                     for r in rows if scr.get(r.get("symbol")) and scr[r["symbol"]] >= 10e9], key=lambda r: (r["date"], -r["mcap"]))
    except Exception as e:  # noqa
        print("earnings (all) fail", e)
    save_json(DATA / "calendar.json", cal, compact=False)
    print(f"calendar: {len(cal['earnings'])} earnings, {len(cal['dividends'])} dividends, {len(cal['economic'])} economic")


def main():
    if not fmp.on():
        print("no FMP key; skipping research"); return
    meta = load_json(DATA / "meta.json", {}) or {}
    import re
    only = [x for x in re.split(r"[\s,;]+", " ".join(sys.argv[1:]).upper()) if re.fullmatch(r"[A-Z0-9.\-]{1,12}", x)]
    tickers = only or [t for t in universe() if not t.startswith("^") and "=" not in t and not t.endswith(".NYB")]
    t0, n = time.time(), 0
    for t in tickers:
        if time.time() - t0 > 420:
            print("research: time budget reached"); break
        kind = (meta.get(t) or {}).get("type")
        try:
            r = research(t, "EQUITY" if kind == "EQUITY" else kind)
            f = DATA / "research" / f"{safe_name(t)}.json"
            old = load_json(f, None) or {}
            # only rewrite when something other than the timestamp changed (keeps the git history small)
            if {k: v for k, v in old.items() if k != "at"} != {k: v for k, v in json.loads(json.dumps(r)).items() if k != "at"}:
                save_json(f, r)
            n += 1
            if kind == "EQUITY":
                transcript(t, r.get("tdates"))
        except Exception as e:  # noqa
            print(f"research fail {t}: {e}")
    print(f"research saved for {n} tickers")
    if not only:
        calendars(tickers, meta)


if __name__ == "__main__":
    main()
