"""Free-edition stand-in for the FMP client (scripts/fmp.py).

When there is no FMP key, the robot scripts that support it (market mechanics, market pulse) use this module in
place of `fmp`. It answers the same calls from free sources, each fetched with the repo owner's own access:
  prices, indexes, futures, ETF facts  -> Yahoo Finance (yfinance)
  CFTC Commitments of Traders          -> CFTC public reporting API (public data)
  S&P 500 members                      -> github.com/datasets/s-and-p-500-companies (public list)
  earnings calendar                    -> Finnhub free plan (FINNHUB_API_KEY), optional
Unsupported endpoints return [] so callers degrade gracefully.
"""
import datetime as dt
import os
import time

import requests

import fmp as _fmp

FINNHUB = os.environ.get("FINNHUB_API_KEY", "").strip()
_CACHE = {}
pmap = _fmp.pmap

# FMP-style symbols -> Yahoo
YSYM = {"ESUSD": "ES=F", "NQUSD": "NQ=F", "YMUSD": "YM=F", "RTYUSD": "RTY=F", "^VIX1Y": "^VIX1Y"}
# CFTC legacy futures-only contract codes
COT = {"ES": ("13874A", "S&P 500 E-Mini (ES)"), "NQ": ("209742", "Nasdaq-100 E-Mini (NQ)"), "RTY": ("239742", "Russell 2000 E-Mini (RTY)"),
       "YM": ("124603", "Dow Jones E-Mini (YM)"), "VX": ("1170E1", "VIX Futures (VX)"), "ZN": ("043602", "10-Year T-Note (ZN)"),
       "ZT": ("042601", "2-Year T-Note (ZT)"), "DX": ("098662", "U.S. Dollar Index (DX)"), "GC": ("088691", "Gold (GC)"),
       "CL": ("067651", "Crude Oil WTI (CL)"), "BTC": ("133741", "Bitcoin (BTC)")}


def on():
    return True


def ysym(s):
    s = YSYM.get(s, s)
    return s.replace(".", "-") if not s.startswith("^") and "=" not in s and len(s) <= 6 else s


def _yf():
    import yfinance as yf
    return yf


def prefetch(symbols, start):
    """One bulk download for many tickers (breadth); later eod() calls read from the cache."""
    yf = _yf()
    syms = [ysym(s) for s in symbols]
    for i in range(0, len(syms), 200):
        chunk = syms[i:i + 200]
        try:
            df = yf.download(chunk, start=start, auto_adjust=False, actions=False, group_by="ticker", threads=True, progress=False)
        except Exception as e:  # noqa
            print("prefetch fail", e); continue
        for s in chunk:
            try:
                sub = df[s] if len(chunk) > 1 else df
                _CACHE[("eod", s, start)] = _rows(sub)
            except Exception:  # noqa
                pass


def _rows(df):
    out = []
    df = df.dropna(subset=["Close"])
    for ts, r in df.iterrows():
        out.append({"date": ts.strftime("%Y-%m-%d"), "open": _f(r.get("Open")), "high": _f(r.get("High")), "low": _f(r.get("Low")),
                    "close": _f(r["Close"]), "adjClose": _f(r.get("Adj Close", r["Close"])), "volume": int(r.get("Volume") or 0) if r.get("Volume") == r.get("Volume") else 0})
    return out


def _f(v):
    try:
        v = float(v)
        return None if v != v else round(v, 6)
    except (TypeError, ValueError):
        return None


def _eod(sym, start):
    s = ysym(sym)
    for k, v in _CACHE.items():
        if k[0] == "eod" and k[1] == s and k[2] <= start:
            return [r for r in v if r["date"] >= start]
    yf = _yf()
    for attempt in range(3):
        try:
            df = yf.download(s, start=start, auto_adjust=False, actions=False, progress=False, multi_level_index=False)
            rows = _rows(df)
            _CACHE[("eod", s, start)] = rows
            return rows
        except Exception as e:  # noqa
            time.sleep(1 + attempt)
    return []


def _info(sym):
    k = ("info", sym)
    if k not in _CACHE:
        try:
            _CACHE[k] = _yf().Ticker(ysym(sym)).info or {}
        except Exception:  # noqa
            _CACHE[k] = {}
    return _CACHE[k]


def _cot(sym, start, end):
    code = COT.get(sym, (None,))[0]
    if not code:
        return []
    r = requests.get("https://publicreporting.cftc.gov/resource/6dca-aqww.json", timeout=60, params={
        "$where": f"cftc_contract_market_code='{code}' AND report_date_as_yyyy_mm_dd >= '{start}T00:00:00' AND report_date_as_yyyy_mm_dd <= '{end}T23:59:59'",
        "$order": "report_date_as_yyyy_mm_dd", "$limit": 5000})
    r.raise_for_status()
    n = lambda x: int(float(x)) if x not in (None, "") else 0
    return [{"date": x["report_date_as_yyyy_mm_dd"][:10], "symbol": sym, "name": COT[sym][1], "openInterestAll": n(x.get("open_interest_all")),
             "noncommPositionsLongAll": n(x.get("noncomm_positions_long_all")), "noncommPositionsShortAll": n(x.get("noncomm_positions_short_all")),
             "commPositionsLongAll": n(x.get("comm_positions_long_all")), "commPositionsShortAll": n(x.get("comm_positions_short_all"))} for x in r.json()]


def _intraday(sym, frm, to):
    s = ysym(sym)
    k = ("5m", s)
    if k not in _CACHE:
        try:
            df = _yf().download(s, period="30d", interval="5m", progress=False, multi_level_index=False)
            if df.index.tz is not None:
                df.index = df.index.tz_convert("America/New_York").tz_localize(None)
            _CACHE[k] = [{"date": ts.strftime("%Y-%m-%d %H:%M:%S"), "open": _f(r["Open"]), "high": _f(r["High"]), "low": _f(r["Low"]), "close": _f(r["Close"]), "volume": int(r.get("Volume") or 0)}
                         for ts, r in df.dropna(subset=["Close"]).iterrows()]
        except Exception as e:  # noqa
            print("intraday fail", s, e); _CACHE[k] = []
    return [b for b in _CACHE[k] if frm <= b["date"][:10] <= to]


def get(path, retries=3, **p):
    frm = str(p.get("from") or "1980-01-01")[:10]
    to = str(p.get("to") or dt.date.today().isoformat())[:10]
    if path == "historical-price-eod/full":
        return [r for r in _eod(p["symbol"], frm) if r["date"] <= to]
    if path == "historical-price-eod/light":
        return [{"date": r["date"], "price": r["close"], "symbol": p["symbol"]} for r in _eod(p["symbol"], frm) if r["date"] <= to]
    if path == "batch-quote":
        out = []
        for s in str(p.get("symbols", "")).split(","):
            rows = _eod(s, (dt.date.today() - dt.timedelta(days=10)).isoformat())
            if len(rows) >= 2:
                out.append({"symbol": s, "price": rows[-1]["close"], "previousClose": rows[-2]["close"]})
        return out
    if path == "etf/info":
        i = _info(p["symbol"])
        return [{"symbol": p["symbol"], "name": i.get("longName") or i.get("shortName"), "assetsUnderManagement": i.get("totalAssets"), "nav": i.get("navPrice")}] if i else []
    if path == "shares-float":
        i = _info(p["symbol"])
        return [{"symbol": p["symbol"], "outstandingShares": i.get("sharesOutstanding")}] if i.get("sharesOutstanding") else []
    if path == "commitment-of-traders-list":
        return [{"symbol": k, "name": v[1]} for k, v in COT.items()]
    if path == "commitment-of-traders-report":
        return _cot(p.get("symbol"), frm, to)
    if path == "sp500-constituent":
        if "sp500" not in _CACHE:
            import csv, io
            r = requests.get("https://raw.githubusercontent.com/datasets/s-and-p-500-companies/main/data/constituents.csv", timeout=60)
            r.raise_for_status()
            _CACHE["sp500"] = [{"symbol": x["Symbol"].replace(".", "-"), "name": x.get("Security"), "sector": x.get("GICS Sector")} for x in csv.DictReader(io.StringIO(r.text))]
        return _CACHE["sp500"]
    if path == "earnings-calendar":
        if not FINNHUB:
            return []
        r = requests.get("https://finnhub.io/api/v1/calendar/earnings", params={"from": frm, "to": to, "token": FINNHUB}, timeout=60)
        if r.status_code != 200:
            return []
        return [{"symbol": x.get("symbol"), "date": x.get("date")} for x in (r.json().get("earningsCalendar") or [])]
    if path == "historical-chart/5min":
        return _intraday(p["symbol"], frm, to)
    return []


def one(path, **params):
    js = get(path, **params)
    return js[0] if isinstance(js, list) and js else (js if isinstance(js, dict) else None)


def ranged(path, start, end, key="date", depth=0, **params):
    return get(path, **{**params, "from": str(start)[:10], "to": str(end)[:10]})
