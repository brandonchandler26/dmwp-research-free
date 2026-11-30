"""Futures board for the Overnight & 24/7 page. FMP continuous contracts first (real-time), Yahoo for anything FMP lacks.
  data/overnight.json {at, fut:[{t, name, grp, p, pc, ts, spark:[...] }]}
"""
from common import DATA, save_json, now_iso
import fmp

FUTURES = [
    ("ES=F", "S&P 500 E-mini", "Equity index"), ("NQ=F", "Nasdaq-100 E-mini", "Equity index"), ("YM=F", "Dow E-mini", "Equity index"),
    ("RTY=F", "Russell 2000 E-mini", "Equity index"), ("ZN=F", "10-Year T-Note", "Rates"), ("ZB=F", "30-Year T-Bond", "Rates"),
    ("ZT=F", "2-Year T-Note", "Rates"), ("CL=F", "Crude oil (WTI)", "Energy"), ("NG=F", "Natural gas", "Energy"),
    ("GC=F", "Gold", "Metals"), ("SI=F", "Silver", "Metals"), ("HG=F", "Copper", "Metals"),
    ("DX-Y.NYB", "U.S. Dollar Index", "Currency"), ("6E=F", "Euro FX", "Currency"), ("6J=F", "Japanese yen", "Currency"),
    ("BTC=F", "Bitcoin (CME)", "Crypto"), ("ETH=F", "Ether (CME)", "Crypto"),
]


def from_fmp():
    """{ticker: row} for every future FMP carries, plus the time of the last stock-market close (SPY's last regular bar)."""
    rows, close_ts = {}, None
    spy = fmp.intraday_bars("SPY", "15min", days=7)
    if spy and spy["ts"]:
        close_ts = spy["ts"][-1] + 15 * 60
    syms = {t: fmp.fut_symbol(t) for t, _, _ in FUTURES}
    syms = {t: s for t, s in syms.items() if s}
    quotes = {q["symbol"]: q for q in (fmp.get("batch-quote", symbols=",".join(syms.values())) or []) if q.get("symbol")}
    bars = fmp.pmap(lambda t: fmp.intraday_bars(syms[t], "15min", days=7), list(syms))
    for t, name, grp in FUTURES:
        s = syms.get(t); q = quotes.get(s or "")
        if not q or q.get("price") is None:
            continue
        row = {"t": t, "name": name + (f" ({fmp.FUT_SPOT[t]})" if t in fmp.FUT_SPOT else ""), "grp": grp, "p": q["price"], "pc": q.get("previousClose"),
               "ts": q.get("timestamp"), "src": "FMP", "fmp": s}
        b = bars.get(t)
        if b and b["c"]:
            row["spark"] = [round(float(x), 6) for x in b["c"][-96:]]
            if close_ts:
                before = [c for x, c in zip(b["ts"], b["c"]) if x + 15 * 60 <= close_ts]
                if before:
                    row["pStock"] = round(float(before[-1]), 6)
        rows[t] = row
    return rows, close_ts


def main():
    got, close_fmp = {}, None
    if fmp.on():
        try:
            got, close_fmp = from_fmp()
            print(f"FMP futures: {len(got)}/{len(FUTURES)}; not on FMP: {[f[0] for f in FUTURES if f[0] not in got]}")
        except Exception as e:  # noqa
            print("FMP futures fail", e)
    if len(got) == len(FUTURES):
        out = [got[f[0]] for f in FUTURES]
        save_json(DATA / "overnight.json", {"at": now_iso(), "stockClose": close_fmp, "fut": out}); print(f"futures: {len(out)}"); return
    import yfinance as yf
    tick = [f[0] for f in FUTURES if f[0] not in got]
    bars = yf.download(tick, period="5d", interval="15m", group_by="ticker", progress=False, threads=True)
    # time of the last regular-session stock close (from SPY's regular-hours bars)
    spy = yf.download("SPY", period="5d", interval="15m", progress=False, prepost=False)
    close_ts = int(spy.index[-1].timestamp()) + 15 * 60 if spy is not None and not spy.empty else None
    close_ts = close_fmp or close_ts
    out = []
    for t, name, grp in FUTURES:
        if t in got:
            out.append(got[t]); continue
        row = {"t": t, "name": name, "grp": grp, "src": "Yahoo"}
        try:
            fi = yf.Ticker(t).fast_info
            row["p"] = round(float(fi.get("lastPrice")), 6)
            row["pc"] = round(float(fi.get("previousClose")), 6)
        except Exception as e:  # noqa
            print("fast_info fail", t, e)
        try:
            sub = bars[t].dropna(subset=["Close"])
            if not sub.empty:
                row["ts"] = int(sub.index[-1].timestamp())
                row["spark"] = [round(float(x), 6) for x in sub["Close"].tolist()[-96:]]
                row.setdefault("p", round(float(sub["Close"].iloc[-1]), 6))
                if close_ts:
                    before = sub[[int(x.timestamp()) + 15 * 60 <= close_ts for x in sub.index]]
                    if not before.empty:
                        row["pStock"] = round(float(before["Close"].iloc[-1]), 6)
        except Exception as e:  # noqa
            print("bars fail", t, e)
        if row.get("p"):
            out.append(row)
    save_json(DATA / "overnight.json", {"at": now_iso(), "stockClose": close_ts, "fut": out})
    print(f"futures: {len(out)}")


if __name__ == "__main__":
    main()
