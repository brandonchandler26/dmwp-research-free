"""Small Financial Modeling Prep client shared by the robot scripts (key from the FMP_API_KEY secret)."""
import os
import time

import requests

KEY = os.environ.get("FMP_API_KEY", "").strip()
BASE = "https://financialmodelingprep.com/stable/"


def on():
    return bool(KEY)


def get(path, retries=3, **params):
    """GET an FMP 'stable' endpoint -> parsed JSON (list/dict). Retries on rate limits / blips; raises on hard errors."""
    if not KEY:
        raise RuntimeError("no FMP_API_KEY")
    for k in range(retries):
        try:
            r = requests.get(BASE + path, params={**params, "apikey": KEY}, timeout=60)
            if r.status_code == 429 or r.status_code >= 500:
                time.sleep(1.5 * (k + 1)); continue
            if r.status_code in (401, 402, 403):
                raise RuntimeError(f"FMP {r.status_code} on {path}")
            r.raise_for_status()
            js = r.json()
            if isinstance(js, dict) and js.get("Error Message"):
                raise RuntimeError("FMP: " + str(js["Error Message"])[:150])
            return js
        except requests.RequestException:
            if k == retries - 1:
                raise
            time.sleep(1.5 * (k + 1))
    return []


def one(path, **params):
    js = get(path, **params)
    return js[0] if isinstance(js, list) and js else (js if isinstance(js, dict) else None)


def pct(v):
    """FMP sends percentages as 12.3, '12.3%' or occasionally strings."""
    if v is None:
        return None
    if isinstance(v, str):
        v = v.replace("%", "").replace(",", "").strip()
        if not v:
            return None
    try:
        return float(v)
    except ValueError:
        return None


def actions(t):
    """Splits + dividends with record/payment/declaration dates. Dividend amounts are split-adjusted (adjDividend)
    so they match our split-adjusted prices; 'paid' keeps the amount as actually paid per share at the time."""
    divs = get("dividends", symbol=t) or []
    spl = get("splits", symbol=t) or []
    out = {"t": t, "src": "FMP",
           "splits": sorted([[s["date"][:10], round(float(s["numerator"]) / float(s["denominator"]), 6)] for s in spl
                             if s.get("numerator") and s.get("denominator") and float(s["numerator"]) != float(s["denominator"])]),
           "divs": sorted([[d["date"][:10], round(float(d.get("adjDividend") or d.get("dividend") or 0), 6), (d.get("paymentDate") or "")[:10],
                            (d.get("recordDate") or "")[:10], (d.get("declarationDate") or "")[:10], round(float(d.get("dividend") or 0), 6)]
                           for d in divs if (d.get("adjDividend") or d.get("dividend"))])}
    return out


def facts(t, kind):
    """Fund / company facts to merge into meta.json (only keys we can stand behind)."""
    m = {}
    if kind in ("ETF", "MUTUALFUND"):
        i = one("etf/info", symbol=t)
        if i:
            if i.get("expenseRatio") is not None:
                m["erPct"] = float(i["expenseRatio"]); m["erSrc"] = "FMP"
            if i.get("assetsUnderManagement"):
                m["aum"] = i["assetsUnderManagement"]
            if i.get("inceptionDate"):
                m["incepDate"] = i["inceptionDate"][:10]
            for a, b in (("etfCompany", "family"), ("holdingsCount", "nHold"), ("assetClass", "assetClass"), ("nav", "nav"), ("description", "desc"), ("website", "web")):
                if i.get(a) not in (None, ""):
                    m[b] = i[a]
        try:
            sw = get("etf/sector-weightings", symbol=t) or []
            secs = {sector_key(r["sector"]): round(pct(r.get("weightPercentage")) or 0, 2) for r in sw if r.get("sector")}
            secs = {k: v for k, v in secs.items() if v}
            if secs:
                m["sectors"] = secs; m["sectorsSrc"] = "FMP"
        except Exception as e:  # noqa
            print(f"  fmp sectors fail {t}: {e}")
    if kind == "EQUITY":
        try:
            r = one("ratios-ttm", symbol=t) or {}
            if r.get("priceToEarningsRatioTTM"):
                m["pe"] = round(float(r["priceToEarningsRatioTTM"]), 2)
            if r.get("dividendYieldTTM") is not None:
                m["divYield"] = round(float(r["dividendYieldTTM"]), 5)
        except Exception as e:  # noqa
            print(f"  fmp ratios fail {t}: {e}")
    p = one("profile", symbol=t)
    if p:
        for a, b in (("companyName", "name"), ("sector", "sector"), ("industry", "industry"), ("country", "country"), ("beta", "beta"),
                     ("marketCap", "mcap"), ("ceo", "ceo"), ("fullTimeEmployees", "employees"), ("ipoDate", "ipoDate"), ("cusip", "cusip"),
                     ("isin", "isin"), ("lastDividend", "lastDiv"), ("exchange", "exch")):
            if p.get(a) not in (None, "", 0) and not (kind in ("ETF", "MUTUALFUND") and a in ("sector", "industry", "country", "ceo", "fullTimeEmployees")):
                m.setdefault(b, p[a])
        if kind not in ("ETF", "MUTUALFUND") and p.get("description"):
            m["desc"] = p["description"]
        if p.get("isFund") and kind not in ("ETF",):
            m["type"] = "MUTUALFUND"
    if m:
        m["factsSrc"] = "FMP"
    return m


# ---------- shared helpers for the newer datasets ----------
def pmap(fn, items, workers=8):
    """Run fn over items in parallel threads -> {item: result or None}. FMP Ultimate allows ~3,000 calls/min."""
    from concurrent.futures import ThreadPoolExecutor
    out = {}
    def run(x):
        try:
            return x, fn(x)
        except Exception as e:  # noqa
            print(f"  fmp {getattr(fn, '__name__', 'call')} fail {x}: {str(e)[:120]}")
            return x, None
    with ThreadPoolExecutor(max_workers=workers) as ex:
        for k, v in ex.map(run, list(items)):
            out[k] = v
    return out


def ranged(path, start, end, key="date", depth=0, **params):
    """Date-ranged endpoints cap how many rows one call returns (treasury-rates ~3 months, economic indicators
    similar). Fetch the window; if the answer doesn't reach back to the window start, split it in half and retry."""
    import datetime as dt
    s, e = dt.date.fromisoformat(str(start)[:10]), dt.date.fromisoformat(str(end)[:10])
    rows = get(path, **{**params, "from": s.isoformat(), "to": e.isoformat()}) or []
    if not isinstance(rows, list):
        return []
    dates = sorted(str(r.get(key, ""))[:10] for r in rows if r.get(key))
    short = dates and dates[0] > s.isoformat() and (e - s).days > 60   # windows of 60 days or less are accepted
    if (short or (not dates and (e - s).days > 400)) and depth < 7:
        mid = s + (e - s) / 2
        a = ranged(path, s, mid, key, depth + 1, **params)
        b = ranged(path, mid + dt.timedelta(days=1), e, key, depth + 1, **params)
        seen, out = set(), []
        for r in a + b + rows:
            d = str(r.get(key, ""))[:10]
            if d not in seen:
                seen.add(d); out.append(r)
        return out
    return rows


def last_13f_quarter(today=None):
    """Latest calendar quarter whose 13F filings are in (due 45 days after quarter end)."""
    import datetime as dt
    d = (today or dt.date.today()) - dt.timedelta(days=46)
    q = (d.month - 1) // 3          # quarters fully ended before d
    y = d.year
    if q == 0:
        return y - 1, 4
    return y, q


# Yahoo-style futures symbols -> FMP's continuous commodity / spot symbols (first candidate that FMP lists wins)
FUT_MAP = {
    "ES=F": ["ESUSD"], "NQ=F": ["NQUSD"], "YM=F": ["YMUSD"], "RTY=F": ["RTYUSD"],
    "ZN=F": ["ZNUSD", "ZNUSX"], "ZB=F": ["ZBUSD", "ZBUSX"], "ZT=F": ["ZTUSD", "ZTUSX"], "ZF=F": ["ZFUSD", "ZFUSX"],
    "CL=F": ["CLUSD"], "BZ=F": ["BZUSD"], "NG=F": ["NGUSD"], "RB=F": ["RBUSD"], "HO=F": ["HOUSD"],
    "GC=F": ["GCUSD"], "SI=F": ["SIUSD"], "HG=F": ["HGUSD"], "PL=F": ["PLUSD"], "PA=F": ["PAUSD"],
    "ZC=F": ["ZCUSX", "ZCUSD"], "ZS=F": ["ZSUSX", "ZSUSD"], "ZW=F": ["ZWUSX", "KEUSX"], "KC=F": ["KCUSX"],
    "DX-Y.NYB": ["DX-Y.NYB", "DXUSD"], "6E=F": ["EURUSD"], "BTC=F": ["BTCUSD"], "ETH=F": ["ETHUSD"],
}
# where the FMP symbol is spot rather than the futures contract, say so
FUT_SPOT = {"6E=F": "EUR/USD spot", "BTC=F": "Bitcoin spot", "ETH=F": "Ether spot"}
_FUT_CACHE = {}


SYM_ALIAS = {"^SP400": "^MID"}          # same index, different symbol at FMP (^SP600 has no FMP equivalent)


def fut_symbol(t):
    """FMP symbol for a Yahoo futures ticker (or an index FMP lists under another symbol), or None if FMP doesn't carry it."""
    if t in SYM_ALIAS:
        return SYM_ALIAS[t]
    if t not in FUT_MAP:
        return t if not ("=" in t) else None
    if "list" not in _FUT_CACHE:
        try:
            _FUT_CACHE["list"] = {r["symbol"] for r in (get("commodities-list") or []) if r.get("symbol")}
        except Exception:  # noqa
            _FUT_CACHE["list"] = set()
    for c in FUT_MAP[t]:
        if c in _FUT_CACHE["list"] or c in ("DX-Y.NYB", "EURUSD", "BTCUSD", "ETHUSD"):
            return c
    return None


def intraday_bars(sym, interval="5min", days=14):
    """FMP intraday bars -> {ts:[epoch s], o,h,l,c,v} oldest first. FMP stamps bars in New York time."""
    import datetime as dt
    from zoneinfo import ZoneInfo
    ny = ZoneInfo("America/New_York")
    today = dt.date.today()
    rows = get(f"historical-chart/{interval}", symbol=sym, **{"from": (today - dt.timedelta(days=days)).isoformat(), "to": today.isoformat()}) or []
    rows = sorted([r for r in rows if r.get("close") is not None and r.get("date")], key=lambda r: r["date"])
    if not rows:
        return None
    ts = [int(dt.datetime.strptime(r["date"][:19], "%Y-%m-%d %H:%M:%S").replace(tzinfo=ny).timestamp()) for r in rows]
    return {"ts": ts, "o": [r.get("open") for r in rows], "h": [r.get("high") for r in rows], "l": [r.get("low") for r in rows],
            "c": [r["close"] for r in rows], "v": [int(r.get("volume") or 0) for r in rows]}


SECTOR_KEY = {"Real Estate": "realestate"}


def sector_key(name):
    """FMP 'Financial Services' -> the app's Yahoo-style key 'financial_services'."""
    return SECTOR_KEY.get(name) or str(name).strip().lower().replace(" ", "_")
