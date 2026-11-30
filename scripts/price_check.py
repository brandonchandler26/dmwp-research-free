"""Diagnostic: compare our stored last price with Tiingo, Yahoo and Finnhub for every ticker."""
import os, json, time, sys
import requests
sys.path.insert(0, os.path.dirname(__file__))
from common import DATA, universe, load_json, safe_name

TI = os.environ.get("TIINGO_API_KEY", "").strip()
FH = os.environ.get("FINNHUB_API_KEY", "").strip()
rows = []
import yfinance as yf
for i, t in enumerate([t for t in universe() if not t.startswith("^")]):
    s = load_json(DATA / "prices" / f"{safe_name(t)}.json", {}) or {}
    r = {"t": t, "src": s.get("src"), "d": (s.get("d") or [None])[-1], "c": (s.get("c") or [None])[-1],
         "c_prev": (s.get("c") or [None, None])[-2], "ac": (s.get("ac") or [None])[-1]}
    try:
        info = yf.Ticker(t).info
        for k in ("regularMarketPrice", "regularMarketPreviousClose", "previousClose", "postMarketPrice", "regularMarketTime", "navPrice", "quoteType"):
            r["y_" + k] = info.get(k)
    except Exception as e:
        r["y_err"] = str(e)[:80]
    if FH:
        try:
            j = requests.get("https://finnhub.io/api/v1/quote", params={"symbol": t, "token": FH}, timeout=20).json()
            r.update({"fh_c": j.get("c"), "fh_pc": j.get("pc"), "fh_t": j.get("t")})
        except Exception as e:
            r["fh_err"] = str(e)[:80]
        time.sleep(1.05)
    if TI and i < 25:
        try:
            j = requests.get(f"https://api.tiingo.com/tiingo/daily/{t}/prices", params={"token": TI}, timeout=20)
            if j.status_code == 200 and j.json():
                x = j.json()[-1]; r.update({"ti_date": x["date"][:10], "ti_close": x["close"], "ti_adj": x["adjClose"]})
            else:
                r["ti_status"] = j.status_code
        except Exception as e:
            r["ti_err"] = str(e)[:80]
    rows.append(r)
    print(json.dumps(r))
