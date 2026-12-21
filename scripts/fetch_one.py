"""On-demand loader: fetch everything for tickers the app doesn't know yet.

Triggered from the app (repository_dispatch "fetch") so a new ticker typed into
search gets history, fund data, intraday bars and top holdings in about a minute.
Writes only per-ticker files so it never collides with the daily run:
  data/prices/<T>.json, data/intraday/<T>.json, data/ondemand/<T>.json (status + meta)
The daily run picks up every data/ondemand/*.json ticker from then on.
"""
import sys
import re

from common import DATA, save_json, safe_name, now_iso, load_json, guard_series
import fmp
from fetch_prices import from_tiingo, from_fmp, yf_batch, meta_for, actions_for, completed_only, correct_series, TIINGO, FMP
from common import market_full


def intraday(t):
    if fmp.on():
        try:
            sym = fmp.fut_symbol(t)
            b = fmp.intraday_bars(sym) if sym else None
            if b and b["ts"]:
                return {"t": t, **b, "src": "FMP"}
        except Exception as e:  # noqa
            print(f"fmp intraday fail {t}: {e}")
    import yfinance as yf
    df = yf.download(t, period="10d", interval="5m", auto_adjust=False, progress=False, prepost=False)
    if df is None or df.empty:
        return None
    if hasattr(df.columns, "levels"):
        df.columns = df.columns.get_level_values(0)
    df = df.dropna(subset=["Close"])
    return {"t": t, "ts": [int(x.timestamp()) for x in df.index], "o": df["Open"].round(4).tolist(),
            "h": df["High"].round(4).tolist(), "l": df["Low"].round(4).tolist(), "c": df["Close"].round(4).tolist(),
            "v": df["Volume"].fillna(0).astype("int64").tolist()}


def main(raw):
    tickers = [t for t in re.split(r"[\s,;]+", raw.upper()) if re.fullmatch(r"[\^A-Z0-9.\-]{1,12}", t)][:10]
    for t in tickers:
        status = {"t": t, "at": now_iso(), "ok": False}
        s = None
        if FMP:
            try:
                s = from_fmp(t)
            except Exception as e:  # noqa
                print(f"fmp fail {t}: {e}")
        if not s and TIINGO and not t.startswith("^"):
            try:
                s = from_tiingo(t)
            except Exception as e:  # noqa
                print(f"tiingo fail {t}: {e}")
        if not s:
            s = yf_batch([t]).get(t)
        if not s:
            status["msg"] = f"No price data found for {t}. Check the symbol."
            save_json(DATA / "ondemand" / f"{safe_name(t)}.json", status)
            print(status["msg"])
            continue
        pf = DATA / "prices" / f"{safe_name(t)}.json"
        old = completed_only(load_json(pf, None), t)
        keep, note = guard_series(s, old, t)
        if note:
            print(f"guard {t}: {note}")
        if keep is None:
            status["msg"] = f"Price data for {t} failed validation ({note})."
            save_json(DATA / "ondemand" / f"{safe_name(t)}.json", status)
            continue
        s = keep
        try:
            a = actions_for(t)
            if a is not None:
                from common import clean_actions
                save_json(DATA / "actions" / f"{safe_name(t)}.json", clean_actions(a))
        except Exception as e:  # noqa
            print(f"actions fail {t}: {e}")
        if keep is not old:      # the same corrections the daily run applies (Tiingo rebuild, double payouts, bad steps)
            try:
                s, fx = correct_series(t, s, market_full())
                if fx:
                    print(f"corrected {t}: {fx}")
            except Exception as e:  # noqa
                print(f"correct fail {t}: {e}")
            keep = s
        if keep is not old:
            save_json(pf, {"t": t, **{k: v for k, v in s.items() if k not in ("t", "at")}, "at": now_iso()})
        try:
            m = meta_for(t)
        except Exception as e:  # noqa
            m = {}
            print(f"meta fail {t}: {e}")
        if fmp.on():
            try:
                m.update(fmp.facts(t, m.get("type")))
            except Exception as e:  # noqa
                print(f"fmp facts fail {t}: {e}")
        m.update({"first": s["d"][0], "last": s["d"][-1], "src": s["src"]})
        try:
            i = intraday(t)
            if i:
                save_json(DATA / "intraday" / f"{safe_name(t)}.json", i)
        except Exception as e:  # noqa
            print(f"intraday fail {t}: {e}")
        status.update({"ok": True, "meta": m, "rows": len(s["d"])})
        save_json(DATA / "ondemand" / f"{safe_name(t)}.json", status)
        print(f"{t}: {len(s['d'])} rows from {s['src']}, type {m.get('type')}")


if __name__ == "__main__":
    main(" ".join(sys.argv[1:]))
