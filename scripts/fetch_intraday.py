"""Intraday 5-minute bars (last ~10 sessions, FMP; Yahoo fallback) + the quote board (FMP real-time).

Runs every 15 minutes during market hours. Quotes here are ~15 min delayed;
add a free Finnhub key in the app for real-time quotes on stocks/ETFs.
  data/intraday/<T>.json  {t, ts:[epoch s], o,h,l,c,v}
  data/quotes.json        {T: {p, pc, ts}}
"""
import os
import time

import requests

from common import DATA, universe, save_json, safe_name, update_status, now_iso, load_json
import fmp

FINNHUB = os.environ.get("FINNHUB_API_KEY", "").strip()


def extended(tickers, quotes):
    """Pre-market / after-hours last trade from Yahoo (Finnhub's free quote has regular session only)."""
    import yfinance as yf
    n = 0
    for t in tickers:
        if t.startswith("^") or (len(t) == 5 and t.endswith("X")):
            continue
        try:
            info = yf.Ticker(t).info
            for kind, pk, tk in (("post", "postMarketPrice", "postMarketTime"), ("pre", "preMarketPrice", "preMarketTime")):
                px, ts = info.get(pk), info.get(tk)
                reg_ts = info.get("regularMarketTime") or 0
                if px and ts and ts > reg_ts:
                    q = quotes.setdefault(t, {})
                    q["ext"] = {"kind": kind, "p": round(float(px), 4), "ts": int(ts), "base": info.get("regularMarketPrice")}
                    n += 1
                    break
        except Exception as e:  # noqa
            print(f"  ext fail {t}: {e}")
    print(f"Extended-hours quotes: {n}")


def fmp_quotes(tickers, quotes):
    """Real-time quotes for everything (stocks, ETFs, mutual-fund NAVs, indexes) in a few batch calls,
    plus pre-market / after-hours last trades outside regular hours."""
    import datetime as dt
    from zoneinfo import ZoneInfo
    n = 0
    back = {}                      # FMP symbol -> our ticker (futures map to FMP's continuous contracts)
    for t in tickers:
        f = fmp.fut_symbol(t)
        if f:
            back[f] = t
    syms = [t for t in tickers if "=" not in t and not t.endswith(".NYB")]
    fsyms = list(back)
    for i in range(0, len(fsyms), 100):
        try:
            for q in fmp.get("batch-quote", symbols=",".join(fsyms[i:i + 100])) or []:
                t = back.get(q.get("symbol"))
                if not t or q.get("price") is None:
                    continue
                quotes[t] = {**quotes.get(t, {}), "p": q["price"], "pc": q.get("previousClose"), "ts": q.get("timestamp"),
                             "o": q.get("open"), "h": q.get("dayHigh"), "l": q.get("dayLow"), "v": q.get("volume"), "src": "FMP"}
                n += 1
        except Exception as e:  # noqa
            print(f"  fmp batch-quote fail: {e}")
    now = dt.datetime.now(ZoneInfo("America/New_York")); hm = now.hour * 100 + now.minute
    kind = "pre" if 400 <= hm < 930 else "post" if 1600 <= hm < 2000 else None
    ne = 0
    if kind and now.isoweekday() <= 5:
        meta = load_json(DATA / "meta.json", {}) or {}
        want = [t for t in syms if not t.startswith("^") and meta.get(t, {}).get("type") not in ("MUTUALFUND", "FUTURE") and t in quotes]
        for t, a in fmp.pmap(lambda t: fmp.one("aftermarket-trade", symbol=t), want).items():
            if a and a.get("price"):
                ts = int(a["timestamp"] / 1000) if a.get("timestamp", 0) > 1e11 else a.get("timestamp")
                quotes[t]["ext"] = {"kind": kind, "p": a["price"], "ts": ts, "base": quotes[t]["p"] if kind == "post" else quotes[t].get("pc")}
                ne += 1
    print(f"FMP quotes: {n}, extended-hours: {ne}")
    return n


def finnhub_quotes(tickers, quotes):
    """Overwrite stock/ETF quotes with Finnhub's (free tier: 60 calls/min)."""
    meta = load_json(DATA / "meta.json", {}) or {}
    n = 0
    for t in tickers:
        if t.startswith("^") or meta.get(t, {}).get("type") == "MUTUALFUND" or (len(t) == 5 and t.endswith("X")):
            continue
        try:
            j = requests.get("https://finnhub.io/api/v1/quote", params={"symbol": t, "token": FINNHUB}, timeout=20).json()
            if j and j.get("c"):
                quotes[t] = {**quotes.get(t, {}), "p": j["c"], "pc": j.get("pc"), "ts": j.get("t"), "src": "finnhub"}
                n += 1
        except Exception as e:  # noqa
            print(f"  finnhub fail {t}: {e}")
        time.sleep(1.05)
    print(f"Finnhub quotes: {n}")


def save_bars(t, b, quotes):
    import datetime as dt
    from zoneinfo import ZoneInfo
    ny = ZoneInfo("America/New_York")
    save_json(DATA / "intraday" / f"{safe_name(t)}.json", {"t": t, **b})
    day = [dt.datetime.fromtimestamp(x, ny).date() for x in b["ts"]]
    last = day[-1]
    i0 = day.index(last)
    quotes[t] = {"p": round(float(b["c"][-1]), 4), "pc": round(float(b["c"][i0 - 1]), 4) if i0 > 0 else None, "ts": int(b["ts"][-1])}


def yahoo_bars(chunk, quotes):
    import yfinance as yf
    df = yf.download(chunk, period="10d", interval="5m", auto_adjust=False,
                     group_by="ticker", threads=True, progress=False, prepost=False)
    n = 0
    for t in chunk:
        try:
            sub = (df[t] if (hasattr(df.columns, 'levels') and t in df.columns.get_level_values(0)) else df).dropna(subset=["Close"])
            if sub.empty:
                continue
            save_bars(t, {"ts": [int(x.timestamp()) for x in sub.index], "o": sub["Open"].round(4).tolist(), "h": sub["High"].round(4).tolist(),
                          "l": sub["Low"].round(4).tolist(), "c": sub["Close"].round(4).tolist(),
                          "v": sub["Volume"].fillna(0).astype("int64").tolist(), "src": "Yahoo"}, quotes)
            n += 1
        except Exception as e:  # noqa
            print(f"  intraday fail {t}: {e}")
    return n


def main():
    tickers = [t for t in universe()]
    quotes = {}
    done = set()
    if fmp.on():
        # 5-minute bars from FMP (regular session for stocks/ETFs; futures trade nearly around the clock)
        def bars(t):
            sym = fmp.fut_symbol(t)
            if not sym or (len(t) == 5 and t.endswith("X")):      # mutual funds have no intraday bars
                return None
            return fmp.intraday_bars(sym)
        for t, b in fmp.pmap(bars, tickers).items():
            if b and b["ts"]:
                try:
                    save_bars(t, {**b, "src": "FMP"}, quotes); done.add(t)
                except Exception as e:  # noqa
                    print(f"  save fail {t}: {e}")
        print(f"FMP intraday bars: {len(done)}/{len(tickers)}")
    rest = [t for t in tickers if t not in done and not (len(t) == 5 and t.endswith("X"))]
    for i in range(0, len(rest), 40):
        try:
            print(f"Yahoo intraday fallback: {yahoo_bars(rest[i:i + 40], quotes)}")
        except Exception as e:  # noqa
            print(f"  yahoo fallback fail: {e}")
    if fmp.on() and fmp_quotes(tickers, quotes) > 0:
        pass   # FMP covers real-time + extended hours; skip the slower Finnhub / Yahoo passes
    else:
        if FINNHUB:
            finnhub_quotes(tickers, quotes)
        extended(tickers, quotes)
    save_json(DATA / "quotes.json", {"at": now_iso(), "q": quotes})
    update_status("intraday", {"ok": len(quotes), "fmpBars": len(done), "yahooBars": len([t for t in rest if t in quotes])})
    print(f"Intraday saved for {len(quotes)} tickers")


if __name__ == "__main__":
    main()
