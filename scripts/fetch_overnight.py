"""Futures board for the Overnight & 24/7 page. FMP continuous contracts first (real-time), Yahoo for anything FMP lacks.
  data/overnight.json {at, fut:[{t, name, grp, p, pc, ts, spark:[...] }]}
"""
import datetime as dt
import time
from zoneinfo import ZoneInfo

from common import DATA, load_json, save_json, now_iso
import fmp

FUTURES = [
    ("ES=F", "S&P 500 E-mini", "Equity index"), ("NQ=F", "Nasdaq-100 E-mini", "Equity index"), ("YM=F", "Dow E-mini", "Equity index"),
    ("RTY=F", "Russell 2000 E-mini", "Equity index"), ("ZN=F", "10-Year T-Note", "Rates"), ("ZB=F", "30-Year T-Bond", "Rates"),
    ("ZT=F", "2-Year T-Note", "Rates"), ("CL=F", "Crude oil (WTI)", "Energy"), ("NG=F", "Natural gas", "Energy"),
    ("GC=F", "Gold", "Metals"), ("SI=F", "Silver", "Metals"), ("HG=F", "Copper", "Metals"),
    ("DX-Y.NYB", "U.S. Dollar Index", "Currency"), ("6E=F", "Euro FX", "Currency"), ("6J=F", "Japanese yen", "Currency"),
    ("BTC=F", "Bitcoin (CME)", "Crypto"), ("ETH=F", "Ether (CME)", "Crypto"),
    # international stock-index future that trades in U.S. hours (FMP lists none; Yahoo has CME's Nikkei only —
    # MSCI EAFE/EM futures MFS=F / MME=F are not on Yahoo, checked Dec 1, 2026)
    ("NKD=F", "Nikkei 225 (CME, dollar)", "International"),
]


# CME settlement time (New York) of each contract, for the "change vs prior settle" when FMP blanks it
SETTLE_ET = {"ES=F": (16, 0), "NQ=F": (16, 0), "YM=F": (16, 0), "RTY=F": (16, 0), "ZN=F": (15, 0), "ZB=F": (15, 0), "ZT=F": (15, 0),
             "CL=F": (14, 30), "NG=F": (14, 30), "GC=F": (13, 30), "SI=F": (13, 25), "HG=F": (13, 0), "DX-Y.NYB": (15, 0),
             "6E=F": (15, 0), "6J=F": (15, 0), "BTC=F": (16, 0), "ETH=F": (16, 0), "NKD=F": (16, 0)}


def quote_flat(q):
    """FMP's weekend quote for some futures has no volume and previousClose overwritten by the last price (ES 7,372,
    RTY 2,707.4 and gold 3,677.9 all showed 0.00% on Dec 19, 2026, while their bars and the cash indexes rose on Dec 18).
    The price is the real last trade of the front contract (ES March: last bar 7,373); only the previous close is lost."""
    if not q or q.get("price") is None:
        return False
    return q.get("dayHigh") == q.get("dayLow") == q.get("price") == q.get("previousClose") and not (q.get("volume") or 0)


def quote_usable(q):
    return bool(q and q.get("price") is not None)


def prior_settle(ts, closes, t):
    """The prior session's settlement from 15-minute bars (bar ts = bar start, New York time): the close of the bar that
    ends at the contract's settlement time on the trading day before the last bar's trading day. A bar after 18:00 New
    York belongs to the next trading day (CME's session starts at 18:00)."""
    ny = ZoneInfo("America/New_York")
    if not ts:
        return None, None
    hh, mm = SETTLE_ET.get(t, (16, 0))
    last = dt.datetime.fromtimestamp(ts[-1], ny)
    day = last.date() + (dt.timedelta(days=1) if last.hour >= 18 else dt.timedelta(0))
    prev = day - dt.timedelta(days=1)
    while prev.weekday() >= 5:
        prev -= dt.timedelta(days=1)
    target = int(dt.datetime(prev.year, prev.month, prev.day, hh, mm, tzinfo=ny).timestamp())
    best = None
    for x, c in zip(ts, closes):
        if x + 15 * 60 <= target:
            best = (x, c)
    if not best or target - (best[0] + 15 * 60) > 3 * 3600:
        return None, None
    return best[1], prev.isoformat()


NY = ZoneInfo("America/New_York")
STALE_S = 45 * 60          # same limit as futStale in src/core.js


def fut_open(t, now, hol):
    """Is this future trading at `now` (epoch s)? Same rules as futOpen in src/core.js. hol = {date: {closed, close}}."""
    n = dt.datetime.fromtimestamp(now, NY)
    m, eve = n.hour * 60 + n.minute, n.hour >= 18
    day = n.date() + dt.timedelta(days=1 if eve else 0)
    if day.weekday() >= 5 or (m >= 1020 and not eve):
        return False
    if t.endswith(".NYB") and eve and m < 1200 and day.weekday() != 0:      # ICE opens at 8 pm, 6 pm on Sunday
        return False
    h = hol.get(day.isoformat()) or {}
    if h.get("closed"):      # shut for New Year, Good Friday and Christmas; a morning session on the others
        return not (day.month in (3, 4) or (day.month, day.day) in {(1, 1), (1, 2), (12, 24), (12, 25), (12, 26), (12, 31)}) and (eve or m < 780)
    return eve or m < (h.get("close") or 1020)


def fut_stale(t, ts, now, hol):
    return fut_open(t, now, hol) and fut_open(t, now - STALE_S, hol) and not (ts and now - ts <= STALE_S)


def yahoo_quote(t):
    """{p, pc, ts} from Yahoo's chart header, about 10 minutes delayed. Its futures bars come back empty and yfinance then
    drops the time and the prior settle (checked from the robot, Dec 31, 2026), so the header is read directly."""
    import requests
    for host in ("query1", "query2"):
        try:
            r = requests.get(f"https://{host}.finance.yahoo.com/v8/finance/chart/{t}", params={"range": "1d", "interval": "15m"},
                             headers={"User-Agent": "Mozilla/5.0"}, timeout=15)
            r.raise_for_status()
            m = r.json()["chart"]["result"][0]["meta"]
            p, ts, pc = m.get("regularMarketPrice"), m.get("regularMarketTime"), m.get("previousClose") or m.get("chartPreviousClose")
            if p and ts:
                return {"p": round(float(p), 6), "pc": round(float(pc), 6) if pc else None, "ts": int(ts)}
        except Exception as e:  # noqa
            print("yahoo quote fail", host, t, repr(e)[:120])
    return None


def back_up(rows, now, hol, quote=yahoo_quote):
    """FMP's feed can stop while the market trades (Dec 30, 2026, 9:35 pm CT, most CME contracts). A stalled row takes Yahoo's
    price, prior settle and time together, if Yahoo's is newer and its prior settle says it is the same contract. The row keeps
    its FMP symbol and time (fmpTs), so the page goes back to FMP as soon as FMP does. Spot rows (euro, bitcoin, ether) stay."""
    n = 0
    for t, row in rows.items():
        if t in fmp.FUT_SPOT or not fut_stale(t, row.get("ts"), now, hol):
            continue
        y = quote(t)
        if not y or not y.get("pc") or y["ts"] <= (row.get("ts") or 0):
            continue
        if row.get("pc") and abs(y["pc"] / row["pc"] - 1) > 0.025:
            print(f"yahoo {t}: prior settle {y['pc']} vs FMP {row['pc']}, not used"); continue
        row.update(p=y["p"], pc=y["pc"], fmpTs=row.get("ts"), ts=y["ts"], src="Yahoo", bak=True)
        row.pop("pcNote", None); row.pop("pNote", None)
        n += 1
    return n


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
        if not quote_usable(q):
            continue
        row = {"t": t, "name": name + (f" ({fmp.FUT_SPOT[t]})" if t in fmp.FUT_SPOT else ""), "grp": grp, "p": q["price"], "pc": q.get("previousClose"),
               "ts": q.get("timestamp"), "src": "FMP", "fmp": s}
        b = bars.get(t)
        if quote_flat(q):
            pc, pdate = prior_settle(b["ts"], b["c"], t) if b and b["c"] else (None, None)
            row["pc"] = pc
            row["pcNote"] = f"FMP's quote has no previous close; prior settle taken from its {pdate} bars" if pc else "FMP's quote has no previous close"
            if b and b["ts"]:
                row["ts"] = b["ts"][-1] + 15 * 60
                # FMP's ES quote can stay frozen on the last trade while its bars keep coming (Sun Dec 20, 2026: 7,372
                # from Friday while the 15-min bars traded 7,380): the newest bar's close is the price
                if b["ts"][-1] + 15 * 60 > (q.get("timestamp") or 0) + 15 * 60:
                    row["p"] = round(float(b["c"][-1]), 6)
                    row["pNote"] = "FMP's quote is frozen; price from its latest 15-minute bar"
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
            hol = {h["d"]: h for h in (load_json(DATA / "market" / "holidays.json", {}) or {}).get("days", [])}
            n = back_up(got, time.time(), hol)
            if n:
                print(f"FMP futures feed stalled: {n} contracts from Yahoo")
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
        row.update(yahoo_quote(t) or {})
        try:
            sub = bars[t].dropna(subset=["Close"])
            if not sub.empty:
                row.setdefault("ts", int(sub.index[-1].timestamp()))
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
