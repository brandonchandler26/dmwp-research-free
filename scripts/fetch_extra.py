"""Data added Dec 1, 2026 from the "FMP data not yet wired in" list (project doc 06). Runs in the daily pipeline.

  market/holidays.json   NYSE holidays and early closes (holidays-by-exchange) — the app's session/close logic reads it
  market/pe_hist.json    sector P/E history (daily for 2 years, month-end before that, back to 2006) per exchange, plus
                         each industry's P/E vs. its own 10-year range (historical-sector-pe / historical-industry-pe)
  market/revisions.json  analyst rating counts over time (grades-historical) for the stocks the robot researches and the
                         largest holdings of tracked funds: share of Buy/Strong Buy now vs. ~1 and ~3 months ago
  market/surprises.json  earnings beats/misses (earnings-surprises-bulk) for the last ~120 days, U.S. tickers
  market/events.json     filings & events: 8-Ks and 13D/13G stakes in tracked names, M&A, ticker changes, delistings,
                         newest call transcripts, general market news, Nasdaq-100 / Dow membership changes
Each part fails independently and never blocks the others.
"""
import csv
import datetime as dt
import io
import sys
from collections import defaultdict
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fmp  # noqa: E402
from common import DATA, load_json, now_iso, save_json, universe, update_status  # noqa: E402

TODAY = dt.date.today()


def tracked():
    """Tickers the app tracks (universe) plus equity holdings of tracked funds (top 25 by weight)."""
    u = set(universe())
    for f in (DATA / "holdings").glob("*/latest.json"):
        h = load_json(f, {}) or {}
        rows = h.get("rows") or h.get("holdings") or []
        for r in sorted([r for r in rows if isinstance(r, dict)], key=lambda r: -(r.get("w") or r.get("weight") or 0))[:25]:
            t = r.get("tk") or r.get("t") or r.get("ticker") or r.get("symbol")
            if t and isinstance(t, str) and t.isupper() and len(t) <= 6:
                u.add(t)
    return u


def _easter(y):
    a, b, c = y % 19, y // 100, y % 100
    d, e = b // 4, b % 4
    f = (b + 8) // 25; g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    return dt.date(y, (h + l - 7 * m + 114) // 31, (h + l - 7 * m + 114) % 31 + 1)


def nyse_rules(y):
    """Standard NYSE calendar for a year, used for dates FMP doesn't list yet (its feed covers the trailing year)."""
    D = dt.date
    def nth(month, wd, n):   # n-th weekday (0=Mon) of month; n=-1 last
        if n > 0:
            d = D(y, month, 1); d += dt.timedelta(days=(wd - d.weekday()) % 7); return d + dt.timedelta(weeks=n - 1)
        d = D(y, month + 1, 1) - dt.timedelta(days=1) if month < 12 else D(y, 12, 31); return d - dt.timedelta(days=(d.weekday() - wd) % 7)
    def obs(d):              # Saturday -> Friday, Sunday -> Monday
        return d - dt.timedelta(days=1) if d.weekday() == 5 else d + dt.timedelta(days=1) if d.weekday() == 6 else d
    closed = {obs(D(y, 1, 1)): "New Year's Day", nth(1, 0, 3): "Martin Luther King Jr. Day", nth(2, 0, 3): "Presidents' Day",
              _easter(y) - dt.timedelta(days=2): "Good Friday", nth(5, 0, -1): "Memorial Day", obs(D(y, 6, 19)): "Juneteenth",
              obs(D(y, 7, 4)): "Independence Day", nth(9, 0, 1): "Labor Day", nth(11, 3, 4): "Thanksgiving Day", obs(D(y, 12, 25)): "Christmas Day"}
    out = [{"d": d.isoformat(), "name": n, "closed": True, "close": None} for d, n in closed.items() if d.year == y]
    early = [(D(y, 7, 3), "Independence Day (early close)"), (nth(11, 3, 4) + dt.timedelta(days=1), "Day after Thanksgiving (early close)"), (D(y, 12, 24), "Christmas Eve (early close)")]
    out += [{"d": d.isoformat(), "name": n, "closed": False, "close": 780} for d, n in early if d.weekday() < 5 and d not in closed]
    return out


def holidays():
    rows = fmp.get("holidays-by-exchange", exchange="NYSE") or []
    out = []
    for r in rows:
        d = str(r.get("date") or "")[:10]
        if not d:
            continue
        closed = bool(r.get("isFullyClosed")) or (r.get("isClosed") is True and not r.get("adjCloseTime"))
        close = None
        if not closed and r.get("adjCloseTime"):
            hh, mm = str(r["adjCloseTime"]).split(":")[:2]
            close = int(hh) * 60 + int(mm)
        out.append({"d": d, "name": r.get("name"), "closed": closed, "close": close})
    out.sort(key=lambda r: r["d"])
    if not out:
        raise RuntimeError("no holidays returned")
    old = (load_json(DATA / "market" / "holidays.json", {}) or {}).get("days") or []
    keep = {r["d"]: r for r in old}
    for y in (TODAY.year, TODAY.year + 1):         # rule-based calendar for dates FMP hasn't published yet
        for r in nyse_rules(y):
            if r["d"] > max([x["d"] for x in out] or [""]):
                keep.setdefault(r["d"], {**r, "src": "rule"})
    keep.update({r["d"]: r for r in out})          # FMP wins; past years FMP no longer lists are kept
    save_json(DATA / "market" / "holidays.json", {"at": now_iso(), "src": "FMP holidays-by-exchange (NYSE)", "days": sorted(keep.values(), key=lambda r: r["d"])})
    return f"{len(out)} days"


def _thin(pts, daily_days=730):
    """daily points for the last ~2 years, month-end before that"""
    cut = (TODAY - dt.timedelta(days=daily_days)).isoformat()
    out, last_m = [], {}
    for d, v in pts:
        if d >= cut:
            out.append([d, v])
        else:
            last_m[d[:7]] = [d, v]
    return sorted(list(last_m.values()) + out)


def pe_hist():
    sx = load_json(DATA / "market" / "sectors.json", {}) or {}
    sectors = [r["sector"] for r in sx.get("snapshot") or []] or ["Technology"]
    inds = list((sx.get("industryPe") or {}).keys())
    start = "2006-01-01"

    def series(kind, name):
        rows = []
        for ex in ("NYSE", "NASDAQ"):
            try:
                rows += fmp.ranged(f"historical-{kind}-pe", start, TODAY.isoformat(), **{kind: name, "exchange": ex})
            except Exception as e:  # noqa
                print(f"  {kind} pe {name} {ex}: {e}")
        by = defaultdict(list)
        for r in rows:
            if r.get("pe") is not None and r.get("date") and 0 < float(r["pe"]) < 500:
                by[r.get("exchange") or "ALL"].append([str(r["date"])[:10], round(float(r["pe"]), 3)])
        return {ex: sorted(v) for ex, v in by.items()}

    out = {"at": now_iso(), "src": "FMP historical-sector-pe / historical-industry-pe", "sectors": {}, "industries": {}}
    for sec, s in fmp.pmap(lambda n: series("sector", n), sectors).items():
        if s:
            out["sectors"][sec] = {ex: _thin(v) for ex, v in s.items()}
    ten = (TODAY - dt.timedelta(days=3653)).isoformat()
    def ind(name):
        rows = fmp.ranged("historical-industry-pe", ten, TODAY.isoformat(), industry=name)
        by = defaultdict(list)
        for r in rows:
            if r.get("pe") is not None and r.get("date") and 0 < float(r["pe"]) < 500:
                by[r.get("exchange") or "ALL"].append((str(r["date"])[:10], float(r["pe"])))
        res = {}
        for ex, v in by.items():
            v.sort(); vals = sorted(x[1] for x in v)
            now = v[-1][1]
            res[ex] = {"pe": round(now, 2), "d": v[-1][0], "pct": round(sum(1 for x in vals if x <= now) / len(vals) * 100), "med": round(vals[len(vals) // 2], 2),
                       "lo": round(vals[0], 2), "hi": round(vals[-1], 2), "since": v[0][0]}
        return res
    for name, s in fmp.pmap(ind, inds, workers=6).items():
        if s:
            out["industries"][name] = s
    save_json(DATA / "market" / "pe_hist.json", out)
    return f"{len(out['sectors'])} sectors, {len(out['industries'])} industries"


def revisions():
    """Analyst rating counts over time. share = (Strong Buy + Buy) / all ratings."""
    research = [f.stem.replace("_", "^") for f in (DATA / "research").glob("*.json")]
    meta = load_json(DATA / "meta.json", {}) or {}
    names = sorted({t for t in set(research) | tracked() if (meta.get(t) or {}).get("type") in (None, "EQUITY") and not any(c in t for c in "^=.")})

    def one(t):
        rows = fmp.get("grades-historical", symbol=t, limit=120) or []
        pts = []
        for r in rows:
            n = sum((r.get(k) or 0) for k in ("analystRatingsStrongBuy", "analystRatingsBuy", "analystRatingsHold", "analystRatingsSell", "analystRatingsStrongSell"))
            if n:
                pts.append([str(r["date"])[:10], n, round(((r.get("analystRatingsStrongBuy") or 0) + (r.get("analystRatingsBuy") or 0)) / n, 4),
                            round(((r.get("analystRatingsSell") or 0) + (r.get("analystRatingsStrongSell") or 0)) / n, 4)])
        return sorted(pts)[-120:]

    out = {"at": now_iso(), "src": "FMP grades-historical", "cols": ["date", "analysts", "buyShare", "sellShare"], "t": {}}
    for t, pts in fmp.pmap(one, names).items():
        if pts:
            out["t"][t] = pts
    save_json(DATA / "market" / "revisions.json", out)
    return f"{len(out['t'])} stocks"


def surprises():
    rows = []
    for y in sorted({TODAY.year, (TODAY - dt.timedelta(days=120)).year}):
        r = requests.get(fmp.BASE + "earnings-surprises-bulk", params={"year": y, "apikey": fmp.KEY}, timeout=300)
        r.raise_for_status()
        rows += list(csv.DictReader(io.StringIO(r.text)))
    cut = (TODAY - dt.timedelta(days=120)).isoformat()
    out = {}
    for r in rows:
        s, d = r.get("symbol") or "", (r.get("date") or "")[:10]
        if not s or "." in s or d < cut or d > TODAY.isoformat():
            continue
        try:
            a, e = float(r["epsActual"]), float(r["epsEstimated"])
        except (TypeError, ValueError, KeyError):
            continue
        out[s] = [d, a, e] if s not in out or d > out[s][0] else out[s]
    save_json(DATA / "market" / "surprises.json", {"at": now_iso(), "src": "FMP earnings-surprises-bulk", "cols": ["date", "epsActual", "epsEstimated"], "t": out})
    return f"{len(out)} U.S. reports since {cut}"


def events():
    T = tracked()
    frm, to = (TODAY - dt.timedelta(days=21)).isoformat(), TODAY.isoformat()
    out = {"at": now_iso(), "src": "FMP", "tracked": len(T)}

    def safe(fn):
        try:
            return fn()
        except Exception as e:  # noqa
            print("events part fail:", e); return []

    def eightk():
        rows = []
        for page in range(6):
            got = fmp.get("sec-filings-8k", **{"from": frm, "to": to, "page": page, "limit": 100}) or []
            rows += got
            if len(got) < 100:
                break
        return [{"t": r["symbol"], "d": str(r.get("acceptedDate") or r.get("filingDate"))[:16], "url": r.get("finalLink") or r.get("link"), "fin": r.get("hasFinancials")}
                for r in rows if r.get("symbol") in T]
    out["eightK"] = sorted(safe(eightk), key=lambda r: r["d"], reverse=True)[:150]

    def stakes():
        res = []
        for form in ("SC 13D", "SC 13D/A", "SC 13G", "SC 13G/A"):
            for r in fmp.get("sec-filings-search/form-type", formType=form, **{"from": frm, "to": to, "limit": 100}) or []:
                res.append({"t": r.get("symbol"), "form": r.get("formType"), "d": str(r.get("acceptedDate") or "")[:16], "url": r.get("finalLink") or r.get("link"), "tracked": r.get("symbol") in T})
        return res
    out["stakes"] = sorted([r for r in safe(stakes) if r["t"] and r["t"] != "None"], key=lambda r: r["d"], reverse=True)[:150]

    out["mna"] = [{"t": r.get("symbol"), "name": r.get("companyName"), "target": r.get("targetedCompanyName"), "targetT": r.get("targetedSymbol"), "d": r.get("transactionDate"), "url": r.get("link"),
                   "tracked": r.get("symbol") in T or r.get("targetedSymbol") in T} for r in safe(lambda: fmp.get("mergers-acquisitions-latest", page=0, limit=60) or [])]
    sc = safe(lambda: fmp.get("symbol-change", limit=200) or [])
    out["symbolChanges"] = [{"d": r.get("date"), "old": r.get("oldSymbol"), "new": r.get("newSymbol"), "name": r.get("companyName"), "tracked": r.get("oldSymbol") in T} for r in sc][:200]
    dl = safe(lambda: fmp.get("delisted-companies", page=0, limit=100) or [])
    out["delisted"] = [{"t": r.get("symbol"), "name": r.get("companyName"), "ex": r.get("exchange"), "d": r.get("delistedDate"), "tracked": r.get("symbol") in T} for r in dl if "." not in (r.get("symbol") or ".")]
    tr = safe(lambda: fmp.get("earning-call-transcript-latest", page=0, limit=100) or [])
    out["transcripts"] = [{"t": r.get("symbol"), "p": f"{r.get('period')} {r.get('fiscalYear')}", "d": r.get("date"), "tracked": r.get("symbol") in T} for r in tr if "." not in (r.get("symbol") or ".")]
    nw = safe(lambda: fmp.get("news/general-latest", page=0, limit=30) or [])
    out["news"] = [{"title": r.get("title"), "site": r.get("site") or r.get("publisher"), "d": str(r.get("publishedDate") or "")[:16], "url": r.get("url")} for r in nw]
    for k, ep in (("nasdaq100Changes", "historical-nasdaq-constituent"), ("dow30Changes", "historical-dowjones-constituent")):
        rows = safe(lambda ep=ep: fmp.get(ep) or [])
        out[k] = sorted([{f: r.get(f) for f in ("date", "addedTicker", "addedSecurity", "removedTicker", "removedSecurity", "reason")} for r in rows if r.get("date")],
                        key=lambda r: r["date"], reverse=True)[:200]
    recent = (TODAY - dt.timedelta(days=30)).isoformat()
    out["trackedChanged"] = [r for r in out["symbolChanges"] if r["tracked"] and str(r["d"]) >= recent] + [r for r in out["delisted"] if r["tracked"] and str(r["d"]) >= recent]
    save_json(DATA / "market" / "events.json", out)
    return f"{len(out['eightK'])} 8-Ks, {len(out['stakes'])} 13D/G, {len(out['mna'])} M&A, {len(out['trackedChanged'])} tracked ticker changes"


PARTS = {"holidays": holidays, "pe_hist": pe_hist, "revisions": revisions, "surprises": surprises, "events": events}

if __name__ == "__main__":
    if not fmp.on():
        print("no FMP key; skipping"); sys.exit(0)
    want = sys.argv[1:] or list(PARTS)
    done = {}
    for k in want:
        try:
            msg = PARTS[k](); done[k] = True; print(f"{k}: {msg}")
        except Exception as e:  # noqa
            done[k] = False; print(f"{k} FAILED: {e}")
    update_status("extra", {"ok": sum(done.values()), **done})
