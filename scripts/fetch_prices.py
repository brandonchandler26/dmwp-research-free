"""Daily prices + fund/stock metadata.

Source order per ticker: FMP (if FMP_API_KEY is set) -> Tiingo (if TIINGO_API_KEY is set) -> Yahoo via yfinance (no key).
FMP prices are cross-checked against the prices already on file before they're accepted, so switching
providers can never silently change history.
Output (columnar, small):
  data/prices/<T>.json  {t, d:[dates], o,h,l,c,ac,v, src}
  data/meta.json        {T: {...name, type, expense ratio, sectors...}}
"""
import os
import sys
import time
import datetime as dt

import requests

from common import DATA, universe, save_json, load_json, safe_name, update_status, guard_series
import fmp

START = "1980-01-01"   # FMP returns each fund from its first trading day; earlier windows come back empty
TIINGO = os.environ.get("TIINGO_API_KEY", "").strip()
# Free Tiingo tier = 50 requests/hour. Cap per run (raise to 9999 on Power). Mutual funds go first
# because Yahoo is weakest on NAVs; everything over the cap falls back to Yahoo.
TIINGO_MAX = int(os.environ.get("TIINGO_MAX_PER_RUN", "40"))
FMP = os.environ.get("FMP_API_KEY", "").strip()
FMP_BASE = "https://financialmodelingprep.com/stable/historical-price-eod/"


def _fmp_rows(kind, t):
    """FMP caps one answer at ~5,000 rows (about 20 years), so ask in 10-year windows and stitch them together."""
    t = fmp.fut_symbol(t) or t
    start, today = dt.date.fromisoformat(START), dt.date.today()
    out, seen = [], set()
    a = start
    while a <= today:
        b = min(today, dt.date(a.year + 9, 12, 31))
        r = requests.get(FMP_BASE + kind, params={"symbol": t, "from": a.isoformat(), "to": b.isoformat(), "apikey": FMP}, timeout=90)
        if r.status_code != 200:
            if not out:
                a = b + dt.timedelta(days=1); continue      # no data that far back (before inception) is normal; a later window can still work
            return []
        js = r.json()
        if isinstance(js, dict):
            js = js.get("historical") or []
        for x in js or []:
            d = str(x.get("date", ""))[:10]
            if d and d not in seen:
                seen.add(d); out.append(x)
        a = b + dt.timedelta(days=1)
    return out


def from_fmp(t):
    """Split-adjusted OHLCV from FMP 'full' + dividend-adjusted close from FMP 'dividend-adjusted'.
    Without the dividend-adjusted series total returns would be wrong, so then we return None (fallback)."""
    if ("=" in t or t.endswith(".NYB")) and not fmp.fut_symbol(t):
        return None
    rows = sorted(_fmp_rows("full", t), key=lambda x: x["date"])
    if not rows:
        return None
    nodiv = t.startswith("^") or "=" in t or t.endswith(".NYB")
    adj = {} if nodiv else {x["date"][:10]: x.get("adjClose") for x in _fmp_rows("dividend-adjusted", t) if x.get("adjClose") is not None}
    if nodiv:                  # indexes / futures / currency: no dividends, total return = price
        adj = adj or {x["date"][:10]: x["close"] for x in rows}
    if not adj:
        return None
    rows = [x for x in rows if x["date"][:10] in adj and x.get("close")]
    return {"d": [x["date"][:10] for x in rows], "o": [x.get("open") for x in rows], "h": [x.get("high") for x in rows],
            "l": [x.get("low") for x in rows], "c": [x["close"] for x in rows], "ac": [adj[x["date"][:10]] for x in rows],
            "v": [x.get("volume") for x in rows], "src": "FMP"}


def actions_for(t):
    """Splits and dividends. FMP first (adds record / payment / declaration dates), Yahoo as fallback."""
    if t.startswith("^") or "=" in t or t.endswith(".NYB"):
        return None
    if fmp.on():
        try:
            a = fmp.actions(t)
            if a["divs"] or a["splits"]:
                return a
        except Exception as e:  # noqa
            print(f"  fmp actions fail {t}: {e}")
    import yfinance as yf
    a = yf.Ticker(t).actions
    out = {"t": t, "splits": [], "divs": []}
    if a is None or a.empty:
        return out
    if "Stock Splits" in a:
        out["splits"] = [[i.strftime("%Y-%m-%d"), float(v)] for i, v in a["Stock Splits"].items() if v and float(v) not in (0.0, 1.0)]
    if "Dividends" in a:
        out["divs"] = [[i.strftime("%Y-%m-%d"), round(float(v), 6)] for i, v in a["Dividends"].items() if v and float(v) > 0]
    return out


def agrees(new, old, tol=0.005, levels=True):
    """New provider's closes must match what's on file (median gap over the last 60 shared days under 0.5%)
    and its total-return path must match too (daily returns, so differently-scaled adjusted series still compare)."""
    if not old or not old.get("d"):
        return True, "no prior data"
    om = dict(zip(old["d"], zip(old["c"], old["ac"])))
    shared = [i for i, d in enumerate(new["d"]) if d in om][-61:]
    if len(shared) < 20:
        return True, "little overlap"
    gaps = sorted(abs(new["c"][i] / om[new["d"][i]][0] - 1) for i in shared)
    med = gaps[len(gaps) // 2]
    rgap = sorted(abs((new["ac"][b] / new["ac"][a]) - (om[new["d"][b]][1] / om[new["d"][a]][1])) for a, b in zip(shared, shared[1:]))
    rmed = rgap[len(rgap) // 2]
    # futures: continuous-contract providers roll on different days, so price levels differ a little; daily moves must still match
    ok = (med < tol or not levels) and rmed < 0.002
    return ok, f"median close gap {med * 100:.3f}%, return gap {rmed * 100:.3f}%"


def from_tiingo(t):
    if t.startswith("^") or "=" in t or t.endswith(".NYB"):
        return None
    url = f"https://api.tiingo.com/tiingo/daily/{t}/prices"
    r = requests.get(url, params={"startDate": START, "token": TIINGO}, timeout=60)
    if r.status_code != 200:
        return None
    rows = r.json()
    if not rows:
        return None
    # Tiingo's open/high/low/close are as traded (not split-adjusted). Convert to split-adjusted like every
    # other source, using Tiingo's own splitFactor: prices before a split are divided by that split's ratio.
    n, cum = len(rows), 1.0
    f = [1.0] * n
    for i in range(n - 1, -1, -1):
        f[i] = cum
        sf = rows[i].get("splitFactor") or 1.0
        if sf and abs(sf - 1.0) > 1e-9:
            cum *= sf
    adj = lambda k: [round(x[k] / f[i], 4) if x.get(k) is not None else None for i, x in enumerate(rows)]
    return {
        "d": [x["date"][:10] for x in rows],
        "o": adj("open"), "h": adj("high"), "l": adj("low"), "c": adj("close"),
        "ac": [x["adjClose"] for x in rows],
        "v": [int((x.get("volume") or 0) * f[i]) for i, x in enumerate(rows)],
        "src": "Tiingo",
    }


def yf_batch(tickers):
    import yfinance as yf
    out = {}
    df = yf.download(tickers, start=START, auto_adjust=False, actions=False,
                     group_by="ticker", threads=True, progress=False)
    for t in tickers:
        try:
            sub = df[t] if (hasattr(df.columns, 'levels') and t in df.columns.get_level_values(0)) else df
            sub = sub.dropna(subset=["Close"])
            if sub.empty:
                continue
            ac = sub["Adj Close"] if "Adj Close" in sub else sub["Close"]
            out[t] = {
                "d": [i.strftime("%Y-%m-%d") for i in sub.index],
                "o": sub["Open"].round(4).tolist(),
                "h": sub["High"].round(4).tolist(),
                "l": sub["Low"].round(4).tolist(),
                "c": sub["Close"].round(4).tolist(),
                "ac": ac.round(4).tolist(),
                "v": sub["Volume"].fillna(0).astype("int64").tolist(),
                "src": "Yahoo",
            }
        except Exception as e:  # noqa
            print(f"  yfinance parse fail {t}: {e}")
    return out


META_KEYS = {
    "longName": "name", "shortName": "short", "quoteType": "type", "fundFamily": "family",
    "category": "category", "netExpenseRatio": "erNet", "annualReportExpenseRatio": "erAnnual",
    "totalAssets": "aum", "yield": "yield", "trailingAnnualDividendYield": "divYield",
    "dividendYield": "divYield2", "beta3Year": "beta3y", "beta": "beta", "fundInceptionDate": "inception",
    "sector": "sector", "industry": "industry", "marketCap": "mcap", "trailingPE": "pe",
    "forwardPE": "fpe", "exchange": "exch", "currency": "ccy", "legalType": "legal",
}


def meta_for(t):
    import yfinance as yf
    m = {}
    tk = yf.Ticker(t)
    try:
        info = tk.info or {}
        for k, v in META_KEYS.items():
            if info.get(k) is not None:
                m[v] = info[k]
    except Exception as e:  # noqa
        print(f"  info fail {t}: {e}")
    if m.get("type") in ("ETF", "MUTUALFUND"):
        try:
            fd = tk.funds_data
            sw = fd.sector_weightings or {}
            m["sectors"] = {k: round(float(v) * 100, 2) for k, v in sw.items() if v}
            ac = fd.asset_classes or {}
            m["assets"] = {k: round(float(v) * 100, 2) for k, v in ac.items() if v}
            th = fd.top_holdings
            if th is not None and not th.empty:
                m["top"] = [{"tk": str(i), "nm": str(r.get("Name", "")), "w": round(float(r.get("Holding Percent", 0)) * 100, 3)}
                            for i, r in th.iterrows()]
            try:
                br = fd.bond_ratings or {}
                m["bondRatings"] = {k: round(float(v) * 100, 2) for k, v in br.items() if v}
            except Exception:  # noqa
                pass
            try:
                bh = fd.bond_holdings
                if bh is not None and not bh.empty:
                    col = bh.columns[0]
                    m["bond"] = {str(i): (float(bh.loc[i, col]) if bh.loc[i, col] == bh.loc[i, col] else None) for i in bh.index}
            except Exception:  # noqa
                pass
            try:
                eh = fd.equity_holdings
                if eh is not None and not eh.empty:
                    col = eh.columns[0]
                    m["eq"] = {str(i): (float(eh.loc[i, col]) if eh.loc[i, col] == eh.loc[i, col] else None) for i in eh.index}
            except Exception:  # noqa
                pass
            ov = fd.fund_overview or {}
            if ov.get("categoryName"):
                m["category"] = ov["categoryName"]
            ops = fd.fund_operations
            if ops is not None and not ops.empty and "Annual Report Expense Ratio" in ops.index:
                v = ops.loc["Annual Report Expense Ratio"].iloc[0]
                if v == v:
                    m["erPct"] = round(float(v) * 100, 4)   # fund_operations is a fraction
        except Exception as e:  # noqa
            print(f"  funds_data fail {t}: {e}")
        # Fallbacks. Yahoo's netExpenseRatio is already in percent; annualReportExpenseRatio is a fraction.
        if "erPct" not in m:
            if m.get("erNet") is not None:
                m["erPct"] = float(m["erNet"])
            elif m.get("erAnnual") is not None:
                m["erPct"] = float(m["erAnnual"]) * 100
    m["mv"] = 2
    return m


def bulk_fill(tickers, got):
    """Safety net: if every source failed for a ticker, append the latest day from FMP's all-market end-of-day file
    to the history already on file (one call covers every US ticker). The next normal run replaces it."""
    import csv, io
    want = {}
    for t in tickers:
        old = load_json(DATA / "prices" / f"{safe_name(t)}.json", None)
        if old and old.get("d"):
            want[fmp.fut_symbol(t) or t] = (t, old)
    if not want:
        return []
    d, rows = dt.date.today(), None
    for _ in range(6):
        if d.weekday() < 5:
            try:
                r = requests.get(fmp.BASE + "eod-bulk", params={"date": d.isoformat(), "apikey": fmp.KEY}, timeout=120)
                if r.status_code == 200 and r.text.count("\n") > 1000:
                    rows = list(csv.DictReader(io.StringIO(r.text))); break
            except Exception as e:  # noqa
                print("  eod-bulk fail", e)
        d -= dt.timedelta(days=1)
    filled = []
    for row in rows or []:
        sym = row.get("symbol")
        if sym not in want:
            continue
        t, old = want[sym]
        try:
            day, c = row["date"][:10], float(row["close"])
        except (KeyError, ValueError):
            continue
        if day <= old["d"][-1] or c <= 0:
            continue
        a = load_json(DATA / "actions" / f"{safe_name(t)}.json", {}) or {}
        div = sum(x[1] for x in a.get("divs", []) if x[0] == day)
        new = {k: list(old.get(k, [])) for k in ("d", "o", "h", "l", "c", "ac", "v")}
        new["d"].append(day); new["c"].append(c)
        for k, f in (("o", "open"), ("h", "high"), ("l", "low")):
            new[k].append(float(row.get(f) or c))
        new["v"].append(int(float(row.get("volume") or 0)))
        new["ac"].append(round(old["ac"][-1] * (c + div) / old["c"][-1], 6) if old.get("ac") else c)
        new["src"] = (old.get("src") or "") + "+FMP bulk"
        got[t] = new; filled.append(t)
    print(f"bulk end-of-day filled: {filled}")
    return filled


def completed_only(s, t):
    """Drop a bar for a session that hasn't closed yet. Sources (FMP, Yahoo) return today's partial bar during
    pre-market or the session; saved as a daily close it freezes live quotes in the app and misstates history.
    Cutoffs (ET): 4:30 pm for stocks/ETFs/indexes/funds, 5:30 pm for futures. Crypto (-USD) trades 24/7 and is left alone."""
    if not s or not s.get("d") or t.endswith("-USD"):
        return s
    from zoneinfo import ZoneInfo
    now = dt.datetime.now(ZoneInfo("America/New_York"))
    cutoff = (17, 30) if "=" in t else (16, 30)
    if s["d"][-1] >= now.date().isoformat() and (now.hour, now.minute) < cutoff:
        n = len(s["d"])
        s = {k: (v[:-1] if isinstance(v, list) and len(v) == n else v) for k, v in s.items()}
    return s


def _wrap_one(f):
    def g(t, *a, **k):
        return completed_only(f(t, *a, **k), t)
    return g


def _wrap_batch(f):
    def g(ts, *a, **k):
        out = f(ts, *a, **k) or {}
        return {t: completed_only(v, t) for t, v in out.items()}
    return g


from_fmp, from_tiingo, yf_batch = _wrap_one(from_fmp), _wrap_one(from_tiingo), _wrap_batch(yf_batch)


def main():
    tickers = universe()
    print(f"Universe: {len(tickers)} tickers")
    got = {}
    fmp_rejected = []
    if FMP:
        for t in tickers:
            try:
                r = from_fmp(t)
                if not r:
                    continue
                ok, why = agrees(r, load_json(DATA / "prices" / f"{safe_name(t)}.json", None), levels="=" not in t)
                if ok:
                    got[t] = r
                else:
                    fmp_rejected.append(f"{t}: {why}")
                    print(f"  FMP disagrees with saved data for {t} ({why}) - using fallback source")
            except Exception as e:  # noqa
                print(f"  fmp fail {t}: {e}")
            time.sleep(0.05)
        print(f"FMP: {len(got)}/{len(tickers)} tickers")
    if TIINGO:
        meta0 = load_json(DATA / "meta.json", {}) or {}
        order = sorted([t for t in tickers if not t.startswith("^") and "=" not in t and not t.endswith(".NYB")],
                       key=lambda t: 0 if (meta0.get(t, {}).get("type") == "MUTUALFUND" or (len(t) == 5 and t.endswith("X"))) else 1)
        order = [t for t in order if t not in got]
        for t in order[:TIINGO_MAX]:
            try:
                r = from_tiingo(t)
                if r:
                    got[t] = r
            except Exception as e:  # noqa
                print(f"  tiingo fail {t}: {e}")
            time.sleep(0.2)
    rest = [t for t in tickers if t not in got]
    for i in range(0, len(rest), 40):
        got.update(yf_batch(rest[i:i + 40]))
    # retry stragglers one at a time (yfinance's threaded cache can lock)
    for t in [t for t in tickers if t not in got]:
        try:
            import yfinance as yf
            got.update(yf_batch([t]))
        except Exception as e:  # noqa
            print(f"  retry fail {t}: {e}")
        time.sleep(1)
    bulk = bulk_fill([t for t in tickers if t not in got], got) if fmp.on() and any(t not in got for t in tickers) else []
    missing = [t for t in tickers if t not in got]
    guarded = []
    for t in list(got):
        f = DATA / "prices" / f"{safe_name(t)}.json"
        raw = load_json(f, None)
        old = completed_only(raw, t)   # a partial bar saved by an earlier run never outranks a fresh download
        keep, note = guard_series(got[t], old, t)
        if note:
            print(f"  guard {t}: {note}")
            guarded.append(f"{t}: {note}")
        if keep is None:
            got.pop(t); missing.append(t); continue
        got[t] = keep
        if keep is not old or old is not raw:
            save_json(f, {"t": t, **{k: v for k, v in keep.items() if k != "t"}})

    # Metadata: refresh fully on Mondays or when missing; otherwise keep
    meta = load_json(DATA / "meta.json", {}) or {}
    full = dt.date.today().weekday() == 0 or "--full-meta" in sys.argv
    for t in tickers:
        if full or t not in meta or meta.get(t, {}).get("mv") != 2:
            try:
                meta[t] = meta_for(t)
            except Exception as e:  # noqa
                print(f"  meta fail {t}: {e}")
            time.sleep(0.4)
        if t in got:
            meta.setdefault(t, {})
            meta[t]["first"] = got[t]["d"][0]
            meta[t]["last"] = got[t]["d"][-1]
            meta[t]["src"] = got[t]["src"]
    # FMP fund facts (expense ratio, AUM, inception, holdings count) and company profiles override Yahoo's
    if fmp.on():
        nf = 0
        for t in tickers:
            if t.startswith("^") or "=" in t or t.endswith(".NYB"):
                continue
            try:
                f = fmp.facts(t, (meta.get(t) or {}).get("type"))
                if f:
                    meta.setdefault(t, {}).update(f); nf += 1
            except Exception as e:  # noqa
                print(f"  fmp facts fail {t}: {e}")
        print(f"FMP facts merged for {nf} tickers")
    save_json(DATA / "meta.json", meta)
    # a ticker that failed today keeps its saved file and stays in the universe (flagged stale by the health check)
    prev = set((load_json(DATA / "universe.json", {}) or {}).get("tickers", []))
    kept = {t for t in prev if (DATA / "prices" / f"{safe_name(t)}.json").exists()}
    save_json(DATA / "universe.json", {"tickers": sorted(set(got) | kept), "missing": missing})
    # splits + dividends (for as-traded historical prices and date-of-death valuations)
    t0, n_act = time.time(), 0
    for t in sorted(got):
        if time.time() - t0 > 240:
            print("  actions: time budget reached; the rest refresh next run"); break
        try:
            a = actions_for(t)
            if a is not None:
                save_json(DATA / "actions" / f"{safe_name(t)}.json", a); n_act += 1
        except Exception as e:  # noqa
            print(f"  actions fail {t}: {e}")
    print(f"actions saved for {n_act} tickers")
    # trailing-12-month distribution yield from FMP's dividend history (replaces Yahoo's 'yield' where we have it)
    cut = (dt.date.today() - dt.timedelta(days=365)).isoformat()
    ny = 0
    for t in got:
        a = load_json(DATA / "actions" / f"{safe_name(t)}.json", None)
        if not a or a.get("src") != "FMP" or not got[t]["c"]:
            continue
        tot = sum(d[1] for d in a.get("divs", []) if d[0] > cut)
        m = meta.setdefault(t, {})
        if m.get("type") in ("ETF", "MUTUALFUND", "EQUITY"):
            m["yield"] = round(tot / got[t]["c"][-1], 5) if tot else 0
            m["yieldSrc"] = "TTM distributions / price (FMP)"; ny += 1
    if ny:
        save_json(DATA / "meta.json", meta)
    print(f"TTM yields computed for {ny} tickers")
    update_status("prices", {"ok": len(got), "missing": missing, "guarded": guarded, "fmpRejected": fmp_rejected, "bulkFilled": bulk,
                             "sources": {k: sum(1 for v in got.values() if v.get("src") == k) for k in ("FMP", "Tiingo", "Yahoo")}})
    print(f"Saved {len(got)}; missing {missing}")


if __name__ == "__main__":
    main()
