"""Market mechanics: the flows and positioning that move markets with no change in fundamentals.

Writes data/market/mechanics.json (plus small state files it grows day by day):
  vol      VIX family term structure (1D, 9D, 30D, 3M, 6M, 1Y, VVIX, VXN, RVX), realized vs implied volatility,
           event study: what the S&P did after the VIX curve went back to normal after inverting
  volctl   estimated equity exposure of volatility-targeting funds (10% target) and where it goes if markets stay calm
  cta      simplified trend-follower model on S&P 500 / Nasdaq-100 / Russell 2000: signals and the price levels that flip them
  lev      leveraged / inverse ETFs: assets and leverage, so the app can estimate the end-of-day rebalance live
  cot      CFTC Commitments of Traders (weekly): speculator net positioning and its 3-year percentile
  flows    ETF shares outstanding day over day -> creations / redemptions (history builds from the first run)
  breadth  S&P 500 members: % above 20/50/200-day averages, new highs/lows, advance/decline line, McClellan,
           up/down volume, 90% days, 10-day average share advancing; RSP vs SPY; credit (HYG, LQD) vs SPY
  putcall  Cboe daily put/call ratios (free Cboe market statistics, ~1 year kept) with percentiles
  cal      options expirations, VIX expirations, month/quarter ends, estimated pension rebalance,
           buyback blackout share of the S&P 500 (today and the next 60 days), turn-of-month seasonality
  gaps     SPY opening-gap statistics by gap size (10 years): fill rate, open-to-close, follow-through
  overnight  E-mini S&P / Nasdaq overnight sessions (last 20): move, range and volume, for live comparison
  score    "deployment conditions" score from the parts above, and how the core score has done historically

Every number is an estimate built from public data (FMP, Cboe, CFTC). Usage: fetch_mechanics.py
"""
import datetime as dt
import math
import re
import time
from statistics import median

import requests

import fmp
import nyse_breadth
from common import DATA, load_json, save_json, now_iso, update_status

OUT = DATA / "market" / "mechanics.json"
PC_FILE = DATA / "market" / "putcall.json"
FLOW_FILE = DATA / "market" / "etf_flows.json"
CBOE = "https://cdn.cboe.com/data/us/options/market_statistics/daily/{d}_daily_options"
VOLS = [("^VIX1D", "1-day"), ("^VIX9D", "9-day"), ("^VIX", "VIX (30-day)"), ("^VIX3M", "3-month"), ("^VIX6M", "6-month"), ("^VIX1Y", "1-year"),
        ("^VVIX", "VVIX (vol of VIX)"), ("^VXN", "Nasdaq-100 VIX"), ("^RVX", "Russell 2000 VIX")]
LEV = [  # ticker, leverage, underlying proxy (for the live move), group
    ("TQQQ", 3, "QQQ", "Nasdaq-100"), ("SQQQ", -3, "QQQ", "Nasdaq-100"), ("QLD", 2, "QQQ", "Nasdaq-100"), ("QID", -2, "QQQ", "Nasdaq-100"), ("PSQ", -1, "QQQ", "Nasdaq-100"),
    ("UPRO", 3, "SPY", "S&P 500"), ("SPXL", 3, "SPY", "S&P 500"), ("SPXU", -3, "SPY", "S&P 500"), ("SPXS", -3, "SPY", "S&P 500"), ("SSO", 2, "SPY", "S&P 500"),
    ("SDS", -2, "SPY", "S&P 500"), ("SH", -1, "SPY", "S&P 500"),
    ("TNA", 3, "IWM", "Russell 2000"), ("TZA", -3, "IWM", "Russell 2000"), ("UWM", 2, "IWM", "Russell 2000"),
    ("SOXL", 3, "SOXX", "Semiconductors"), ("SOXS", -3, "SOXX", "Semiconductors"), ("TECL", 3, "XLK", "Technology"), ("FNGU", 3, "FNGS", "FANG+"),
    ("NVDL", 2, "NVDA", "NVIDIA"), ("NVDU", 2, "NVDA", "NVIDIA"), ("TSLL", 2, "TSLA", "Tesla"), ("MSTU", 2, "MSTR", "Strategy"), ("MSTX", 2, "MSTR", "Strategy"),
    ("CONL", 2, "COIN", "Coinbase"), ("AAPU", 2, "AAPL", "Apple"), ("AMZU", 2, "AMZN", "Amazon"), ("METU", 2, "META", "Meta"), ("GGLL", 2, "GOOGL", "Alphabet"),
    ("MSFU", 2, "MSFT", "Microsoft"), ("AVL", 2, "AVGO", "Broadcom"),
]
FLOW_ETFS = ["SPY", "IVV", "VOO", "VTI", "QQQ", "IWM", "DIA", "RSP", "MDY", "EFA", "EEM", "VEA", "TLT", "IEF", "SHY", "AGG", "BND", "HYG", "JNK", "LQD",
             "GLD", "SLV", "XLK", "XLF", "XLE", "XLV", "XLI", "XLY", "XLP", "XLU", "SMH", "ARKK", "TQQQ", "SQQQ", "SOXL", "SOXS", "JEPI", "JEPQ", "SGOV", "BIL"]
COT_PICK = [  # (label, substrings to match in FMP's COT list name, preferred symbol)
    ("S&P 500 E-mini", ["S&P 500 E-MINI", "E-MINI S&P 500"], "ES"), ("Nasdaq-100 E-mini", ["NASDAQ"], "NQ"), ("Russell 2000 E-mini", ["RUSSELL"], "RTY"),
    ("Dow E-mini", ["DOW JONES", "DJIA"], "YM"), ("VIX futures", ["VIX"], "VX"), ("10-year Treasury", ["10-YEAR", "10 YEAR"], "ZN"),
    ("2-year Treasury", ["2-YEAR", "2 YEAR"], "ZT"), ("U.S. dollar index", ["DOLLAR INDEX", "USD INDEX"], "DX"), ("Gold", ["GOLD"], "GC"),
    ("Crude oil (WTI)", ["CRUDE OIL", "WTI"], "CL"), ("Bitcoin", ["BITCOIN"], "BTC"),
]
TARGET_VOL = 10.0      # % — typical volatility-control fund target
CTA_LB = [20, 60, 120, 250]


# ---------------------------------------------------------------- small math helpers (pure, tested)
def sma(x, n):
    out, s = [None] * len(x), 0.0
    for i, v in enumerate(x):
        s += v
        if i >= n:
            s -= x[i - n]
        if i >= n - 1:
            out[i] = s / n
    return out


def ema(x, n):
    k, out, e = 2 / (n + 1), [], None
    for v in x:
        if v is None:
            out.append(e); continue
        e = v if e is None else e + k * (v - e)
        out.append(e)
    return out


def realized_vol(closes, n):
    """Annualized close-to-close volatility in %, rolling n days (None until enough data)."""
    r = [math.log(closes[i] / closes[i - 1]) if i and closes[i] and closes[i - 1] else 0.0 for i in range(len(closes))]
    out = [None] * len(closes)
    for i in range(n, len(closes)):
        w = r[i - n + 1:i + 1]
        m = sum(w) / n
        out[i] = math.sqrt(sum((v - m) ** 2 for v in w) / (n - 1) * 252) * 100
    return out


def pctile(hist, v):
    h = [x for x in hist if x is not None]
    if not h or v is None:
        return None
    return round(100 * sum(1 for x in h if x <= v) / len(h), 1)


def fwd_stats(closes, idx, horizons=(5, 10, 20)):
    """Average forward return (%) and % positive after each event index, per horizon."""
    out = {}
    for h in horizons:
        rs = [(closes[i + h] / closes[i] - 1) * 100 for i in idx if i + h < len(closes)]
        out[str(h)] = {"n": len(rs), "avg": round(sum(rs) / len(rs), 2) if rs else None,
                       "med": round(median(rs), 2) if rs else None, "pos": round(100 * sum(r > 0 for r in rs) / len(rs), 1) if rs else None}
    return out


def risk_stats(closes, idx, h=5, thr=-2.0, dd_h=10):
    """Downside after each event: % of times a day of thr% or worse came within h days, and the average worst
    drawdown from the event close over the next dd_h days."""
    hit, dds = [], []
    for i in idx:
        if i + h < len(closes):
            hit.append(any((closes[j] / closes[j - 1] - 1) * 100 <= thr for j in range(i + 1, i + h + 1)))
        if i + dd_h < len(closes):
            dds.append((min(closes[i + 1:i + dd_h + 1]) / closes[i] - 1) * 100)
    return {"bigDown": round(100 * sum(hit) / len(hit), 1) if hit else None, "dd10": round(sum(dds) / len(dds), 2) if dds else None, "n": len(hit)}


def vol_target_exposure(rv, target=TARGET_VOL, cap=1.5):
    return None if not rv else min(cap, target / rv)


def project_rv(closes, n=21, days=5, daily_move=0.5):
    """Realized vol n days from now if each of the next `days` sessions moves +/- daily_move % (alternating)."""
    c = list(closes)
    for k in range(days):
        c.append(c[-1] * (1 + (daily_move if k % 2 == 0 else -daily_move) / 100))
    return realized_vol(c[-(n + 2):], n)[-1]


def cta_model(closes):
    """Simplified trend follower: sign of price vs its 20/60/120/250-day average; aggregate = mean of signs (-1..+1).
    The flip level of each signal is that moving average (price crossing it flips the vote)."""
    p = closes[-1]
    sig = []
    for n in CTA_LB:
        if len(closes) < n:
            continue
        ma = sum(closes[-n:]) / n
        sig.append({"lb": n, "ma": round(ma, 2), "sig": 1 if p > ma else -1, "dist": round((ma / p - 1) * 100, 2)})
    agg = sum(s["sig"] for s in sig) / len(sig) if sig else None
    below = sorted([s for s in sig if s["ma"] < p], key=lambda s: -s["ma"])
    above = sorted([s for s in sig if s["ma"] >= p], key=lambda s: s["ma"])
    return {"px": round(p, 2), "agg": agg, "sig": sig, "sellBelow": below[0] if below else None, "buyAbove": above[0] if above else None}


def cta_series(closes):
    out = []
    for i in range(len(closes)):
        votes = [1 if closes[i] > sum(closes[i - n + 1:i + 1]) / n else -1 for n in CTA_LB if i >= n - 1]
        out.append(sum(votes) / len(votes) if votes else None)
    return out


def lev_rebalance(aum, lev, ret):
    """End-of-day hedge a daily-reset leveraged fund must trade: AUM * L * (L - 1) * r (+ = buy, - = sell)."""
    return aum * lev * (lev - 1) * ret


def third_friday(y, m):
    d = dt.date(y, m, 15)
    return d + dt.timedelta(days=(4 - d.weekday()) % 7)


def opex_dates(today, n=6):
    out, y, m = [], today.year, today.month
    while len(out) < n:
        f = third_friday(y, m)
        if f >= today:
            out.append({"d": f.isoformat(), "kind": "Quarterly (triple witching)" if m in (3, 6, 9, 12) else "Monthly"})
        m += 1
        if m > 12:
            y, m = y + 1, 1
    return out


def vix_expirations(today, n=4):
    """VIX settles on the Wednesday 30 days before the next month's third-Friday SPX expiration."""
    out, y, m = [], today.year, today.month
    while len(out) < n:
        ny, nm = (y + 1, 1) if m == 12 else (y, m + 1)
        e = third_friday(ny, nm) - dt.timedelta(days=30)
        if e >= today:
            out.append(e.isoformat())
        y, m = ny, nm
    return out


def last_weekday_of_month(y, m):
    d = dt.date(y + (m == 12), 1 if m == 12 else m + 1, 1) - dt.timedelta(days=1)
    while d.weekday() > 4:
        d -= dt.timedelta(days=1)
    return d


def pension_drift(stock_ret, bond_ret, w=0.6):
    """How far a 60/40 portfolio drifted from target this period (percentage points of equity). + = must sell stocks."""
    s, b = w * (1 + stock_ret), (1 - w) * (1 + bond_ret)
    return (s / (s + b) - w) * 100


def in_blackout(day, last_e, next_e, pre=35, post=2):
    """Typical buyback blackout: from ~5 weeks before earnings until 2 days after."""
    if next_e and next_e - dt.timedelta(days=pre) <= day <= next_e:
        return True
    if last_e and last_e <= day <= last_e + dt.timedelta(days=post):
        return True
    return False


def parse_cboe(js):
    """Cboe daily statistics JSON -> {key: ratio} for the ratios we keep."""
    keys = {"TOTAL PUT/CALL RATIO": "total", "INDEX PUT/CALL RATIO": "index", "EXCHANGE TRADED PRODUCTS PUT/CALL RATIO": "etp",
            "EQUITY PUT/CALL RATIO": "equity", "CBOE VOLATILITY INDEX (VIX) PUT/CALL RATIO": "vix"}
    out = {}
    for r in (js or {}).get("ratios", []) or []:
        n = str(r.get("name", "")).upper().strip()
        try:
            v = float(str(r.get("value", "")).replace(",", ""))
        except ValueError:
            continue
        if n in keys:
            out[keys[n]] = v
        elif n.startswith("SPX + SPXW"):
            out["spx"] = v
    return out


def gap_stats(rows):
    """rows: [{o,h,l,c}] oldest first. Buckets by opening gap vs prior close."""
    B = [(-99, -1.0, "Down more than 1%"), (-1.0, -0.5, "Down 0.5–1%"), (-0.5, -0.2, "Down 0.2–0.5%"), (-0.2, 0.2, "Flat (±0.2%)"),
         (0.2, 0.5, "Up 0.2–0.5%"), (0.5, 1.0, "Up 0.5–1%"), (1.0, 99, "Up more than 1%")]
    acc = {b[2]: [] for b in B}
    for i in range(1, len(rows)):
        pc, r = rows[i - 1]["c"], rows[i]
        if not pc or not r["o"]:
            continue
        g = (r["o"] / pc - 1) * 100
        for lo, hi, name in B:
            if lo <= g < hi:
                filled = (r["l"] <= pc) if g > 0 else (r["h"] >= pc)
                acc[name].append((g, filled, (r["c"] / r["o"] - 1) * 100, (r["c"] / pc - 1) * 100))
                break
    out = []
    for lo, hi, name in B:
        a = acc[name]
        if not a:
            out.append({"b": name, "lo": lo, "hi": hi, "n": 0}); continue
        out.append({"b": name, "lo": lo, "hi": hi, "n": len(a), "fill": round(100 * sum(x[1] for x in a) / len(a), 1),
                    "oc": round(sum(x[2] for x in a) / len(a), 3), "ocPos": round(100 * sum(x[2] > 0 for x in a) / len(a), 1),
                    "day": round(sum(x[3] for x in a) / len(a), 3)})
    return out


def score_parts(m):
    """Score each condition -2..+2 with a plain-English reason. m = the mechanics dict built so far."""
    parts = []
    def add(k, s, why):
        parts.append({"k": k, "s": s, "why": why})
    v = m.get("vol") or {}
    r = v.get("ratio")
    if r is not None:
        if v.get("renormal"):
            add("Volatility curve", 2, f"VIX/VIX3M just went back below 1 ({r:.3f}) after inverting: hedges are coming off, historically a tailwind.")
        elif r > 1.0:
            add("Volatility curve", -2, f"VIX above 3-month VIX ({r:.3f}): acute stress, near-term moves tend to be large both ways.")
        elif r > 0.95:
            add("Volatility curve", -1, f"VIX/VIX3M {r:.2f}: curve flattening, stress building.")
        else:
            add("Volatility curve", 1, f"VIX/VIX3M {r:.2f}: normal upward-sloping curve.")
    vrp = v.get("vrp")
    if vrp is not None:
        if vrp < -2:
            add("Implied vs realized", -2, f"Realized volatility is {abs(vrp):.1f} pts above VIX: markets moving more than options price, dealers/vol funds forced to chase.")
        elif vrp > 6 and (v.get("vixPct") or 0) >= 80:
            add("Implied vs realized", 1, f"VIX {vrp:.1f} pts above realized and in its {v['vixPct']:.0f}th percentile: hedges are rich and tend to be sold/unwound.")
        else:
            add("Implied vs realized", 0, f"VIX {vrp:+.1f} pts vs realized volatility: normal.")
    vc = m.get("volctl") or {}
    if vc.get("exp") is not None and vc.get("exp5") is not None:
        d = vc["exp"] - vc["exp5"]
        add("Vol-control funds", 1 if d > 0.05 else -1 if d < -0.05 else 0,
            f"Estimated exposure {vc['exp']*100:.0f}% vs {vc['exp5']*100:.0f}% a week ago" + (" — re-buying as volatility settles." if d > 0.05 else " — selling as volatility rises." if d < -0.05 else "."))
    c = (m.get("cta") or {}).get("^GSPC")
    if c and c.get("agg") is not None:
        a = c["agg"]
        add("Trend followers (S&P)", 1 if a >= 0.5 else -1 if a <= -0.5 else 0,
            f"Trend signals {a:+.2f} (−1 all short … +1 all long)" + (f"; next sell trigger {c['sellBelow']['ma']:,.0f} ({c['sellBelow']['dist']:+.1f}%)" if c.get("sellBelow") else "") + ".")
    b = m.get("breadth") or {}
    if (m.get("zweig") or {}).get("recent"):         # NYSE issues, confirmed with published counts (nyse_breadth.py)
        add("Breadth", 2, f"Zweig Breadth Thrust on {m['zweig']['recent']} (NYSE issues, confirmed with published counts): one of the strongest historical buy signals.")
    elif b.get("pct50") is not None:
        p = b["pct50"]
        if p < 20:
            add("Breadth", 1, f"Only {p:.0f}% of S&P 500 stocks above their 50-day average: washed out, usually near a low.")
        elif p < 40:
            add("Breadth", -1, f"{p:.0f}% of stocks above their 50-day average: weak participation.")
        else:
            add("Breadth", 1 if p > 60 else 0, f"{p:.0f}% of stocks above their 50-day average.")
    pc = m.get("putcall") or {}
    if pc.get("eq10Pct") is not None:
        q = pc["eq10Pct"]
        add("Put/call (equity, 10-day)", 2 if q >= 90 else 1 if q >= 75 else -1 if q <= 10 else 0,
            f"{pc['eq10']:.2f}, {q:.0f}th percentile of the past year" + (": heavy put buying, contrarian bullish." if q >= 75 else ": very few puts bought, complacent." if q <= 10 else "."))
    cal = m.get("cal") or {}
    if cal.get("blackoutNow") is not None:
        bo = cal["blackoutNow"]
        add("Buyback window", -1 if bo >= 55 else 1 if bo <= 20 else 0, f"~{bo:.0f}% of the S&P 500 (by market value) in its buyback blackout.")
    if cal.get("pension") and abs(cal["pension"]["drift"]) >= 0.75:
        d = cal["pension"]["drift"]
        add("Month-end rebalance", -1 if d > 0 else 1, f"Stocks {'beat' if d > 0 else 'lagged'} bonds this {cal['pension']['per']}: 60/40 funds likely {'sell' if d > 0 else 'buy'} stocks into {cal['pension']['date']}.")
    cr = b.get("credit")
    if cr and cr.get("div") is not None:
        add("Credit", -1 if cr["div"] < -1.5 else 1 if cr["div"] > 1.5 else 0, f"High yield vs stocks over 20 days: {cr['div']:+.1f}%" + (" — credit not confirming." if cr["div"] < -1.5 else "."))
    return parts


def verdict(total):
    return "Supportive" if total >= 3 else "Fragile" if total <= -3 else "Neutral"


# ---------------------------------------------------------------- data
def eod(sym, start):
    rows = fmp.get("historical-price-eod/full", symbol=sym, **{"from": start}) or []
    rows = [r for r in rows if r.get("close")]
    rows.sort(key=lambda r: r["date"])
    return [{"d": r["date"][:10], "o": r.get("open"), "h": r.get("high"), "l": r.get("low"), "c": r["close"], "v": r.get("volume") or 0,
             "ac": r.get("adjClose") or r["close"]} for r in rows]


def light(sym, start):
    rows = fmp.get("historical-price-eod/light", symbol=sym, **{"from": start}) or []
    return {r["date"][:10]: r["price"] for r in rows if r.get("price")}


def r2(v, n=2):
    return None if v is None else round(v, n)


def build_vol(spx, start):
    out = {"lvls": {}}
    H = fmp.pmap(lambda s: light(s, start), [s for s, _ in VOLS], workers=6)
    dates = [r["d"] for r in spx]
    c = [r["c"] for r in spx]
    vix, v3, v9 = H.get("^VIX") or {}, H.get("^VIX3M") or {}, H.get("^VIX9D") or {}
    rv21, rv10 = realized_vol(c, 21), realized_vol(c, 10)
    for s, lab in VOLS:
        h = H.get(s) or {}
        if h:
            ks = sorted(h)
            out["lvls"][s] = {"lab": lab, "v": h[ks[-1]], "d": ks[-1], "pct1y": pctile([h[k] for k in ks[-252:]], h[ks[-1]])}
    ratio = [(vix.get(d) / v3[d]) if vix.get(d) and v3.get(d) else None for d in dates]
    # event: ratio back below 1 after >= 3 of the prior 5 sessions above 1 (first such day in 10 sessions)
    ev, last = [], -99
    for i in range(6, len(ratio)):
        if ratio[i] is not None and ratio[i] < 1 and sum(1 for x in ratio[i - 5:i] if x and x > 1) >= 3 and i - last > 10:
            ev.append(i); last = i
    allidx = list(range(len(c)))
    back = [i for i in range(len(ratio)) if ratio[i] and ratio[i] > 1]
    out["event"] = {"name": "VIX curve back to normal after inverting", "dates": [dates[i] for i in ev][-15:],
                    "after": fwd_stats(c, ev), "base": fwd_stats(c, allidx),
                    "risk": {"after": risk_stats(c, ev), "inv": risk_stats(c, back), "base": risk_stats(c, allidx)}}
    out["invertedStats"] = {"name": "Any day the VIX curve is inverted", "after": fwd_stats(c, back)}
    n = 520
    out["s"] = {"d": dates[-n:], "vix": [vix.get(d) for d in dates[-n:]], "vix3m": [v3.get(d) for d in dates[-n:]], "vix9d": [v9.get(d) for d in dates[-n:]],
                "ratio": [r2(x, 3) for x in ratio[-n:]], "rv21": [r2(x) for x in rv21[-n:]], "rv10": [r2(x) for x in rv10[-n:]], "spx": c[-n:]}
    lr = next((x for x in reversed(ratio) if x is not None), None)
    out["ratio"] = r2(lr, 3)
    out["ratio9"] = r2((v9.get(dates[-1]) or 0) / vix[dates[-1]], 3) if vix.get(dates[-1]) and v9.get(dates[-1]) else None
    out["renormal"] = bool(ev and len(dates) - 1 - ev[-1] <= 3)
    out["rv21"], out["rv10"] = r2(rv21[-1]), r2(rv10[-1])
    out["vrp"] = r2(vix[dates[-1]] - rv21[-1]) if vix.get(dates[-1]) and rv21[-1] else None
    out["vixPct"] = pctile([vix.get(d) for d in dates[-252:]], vix.get(dates[-1]))
    return out, ratio, rv21


def build_volctl(spx, rv21):
    c = [r["c"] for r in spx]
    rv63 = realized_vol(c, 63)
    exp = [vol_target_exposure(max(a, b * 0.5) if a and b else a) for a, b in zip(rv21, rv63)]   # 1M vol, floored at half the 3M vol
    calm = project_rv(c, 21, 5, 0.5)
    rough = project_rv(c, 21, 5, 2.0)
    n = 520
    return {"target": TARGET_VOL, "exp": r2(exp[-1], 3), "exp5": r2(exp[-6], 3) if len(exp) > 6 else None, "exp20": r2(exp[-21], 3) if len(exp) > 21 else None,
            "calm5": r2(vol_target_exposure(calm), 3), "rough5": r2(vol_target_exposure(rough), 3), "rvCalm": r2(calm), "rvRough": r2(rough),
            "s": {"d": [r["d"] for r in spx[-n:]], "exp": [r2(x, 3) for x in exp[-n:]]}}


def build_cta(start):
    out = {}
    for sym, name in [("^GSPC", "S&P 500"), ("^NDX", "Nasdaq-100"), ("^RUT", "Russell 2000")]:
        try:
            rows = eod(sym, start)
            c = [r["c"] for r in rows]
            m = cta_model(c)
            m["name"] = name
            ser = cta_series(c)
            m["s"] = {"d": [r["d"] for r in rows[-260:]], "agg": ser[-260:], "px": c[-260:]}
            m["agg5"] = ser[-6] if len(ser) > 6 else None
            out[sym] = m
        except Exception as e:  # noqa
            print("cta", sym, e)
    return out


def build_lev():
    info = fmp.pmap(lambda t: fmp.one("etf/info", symbol=t), [x[0] for x in LEV], workers=8)
    us = sorted({x[2] for x in LEV})
    mv = {}
    try:
        for q in fmp.get("batch-quote", symbols=",".join(us)) or []:
            if q.get("symbol") and q.get("price") and q.get("previousClose"):
                mv[q["symbol"]] = round(q["price"] / q["previousClose"] - 1, 5)
    except Exception as e:  # noqa
        print("lev quotes", e)
    out = []
    for t, L, px, grp in LEV:
        i = info.get(t) or {}
        aum = i.get("assetsUnderManagement")
        if aum:
            out.append({"t": t, "L": L, "u": px, "g": grp, "aum": aum, "nm": i.get("name"), "r": mv.get(px)})
    return out


def build_cot(today):
    try:
        lst = fmp.get("commitment-of-traders-list") or []
    except Exception as e:  # noqa
        print("cot list", e); return None
    chosen = []
    for lab, keys, pref in COT_PICK:
        cand = [r for r in lst if r.get("symbol") == pref] or [r for r in lst if any(k in str(r.get("name", "")).upper() for k in keys)]
        if cand:
            chosen.append((lab, cand[0]["symbol"], cand[0].get("name")))
    start = (today - dt.timedelta(days=3 * 365 + 14)).isoformat()
    def one(sym):
        rows = fmp.ranged("commitment-of-traders-report", start, today.isoformat(), symbol=sym)
        rows = sorted([r for r in rows if r.get("date")], key=lambda r: r["date"])
        return rows
    H = fmp.pmap(one, [c[1] for c in chosen], workers=6)
    out = []
    for lab, sym, nm in chosen:
        rows = H.get(sym) or []
        if len(rows) < 10:
            continue
        net = [(r.get("noncommPositionsLongAll") or 0) - (r.get("noncommPositionsShortAll") or 0) for r in rows]
        com = [(r.get("commPositionsLongAll") or 0) - (r.get("commPositionsShortAll") or 0) for r in rows]
        oi = rows[-1].get("openInterestAll") or 0
        lo, hi = min(net), max(net)
        idx = round(100 * (net[-1] - lo) / (hi - lo), 1) if hi > lo else None
        out.append({"lab": lab, "sym": sym, "nm": nm, "d": rows[-1]["date"][:10], "net": net[-1], "chg": net[-1] - net[-2], "netPctOi": round(100 * net[-1] / oi, 1) if oi else None,
                    "comm": com[-1], "oi": oi, "idx3y": idx, "s": {"d": [r["date"][:10] for r in rows], "net": net}})
    return out


def trading_day(d):
    """the market day a run's figures belong to: a Saturday or Sunday run carries Friday's numbers"""
    d = dt.date.fromisoformat(d) if isinstance(d, str) else d
    return d - dt.timedelta(days=max(0, d.weekday() - 4))


def weekdays_back(d, k):
    d = dt.date.fromisoformat(d) if isinstance(d, str) else d
    while k > 0:
        d -= dt.timedelta(days=1)
        if d.weekday() < 5:
            k -= 1
    return d


FROZEN_DAYS = 21      # a share count that hasn't moved in 3 weeks while the fund trades is stale, not "no flow"


def flow_rows(H, today):
    """Creations/redemptions from FMP's share counts.
    - rows dated on a weekend run are folded into Friday (the market day their figures belong to);
    - the 1/5/20-day flows count share-count moves dated after the k-th weekday before the latest record, and
      'from' is the record they are measured against (FMP updates irregularly, so a 1-day move can span days);
    - a share count unchanged for FROZEN_DAYS (or for the whole history) is reported as frozen, never as a $0 flow;
    - a round-number asset figure (a multiple of $100bn) is FMP's placeholder and is dropped."""
    rows, since = [], None
    for t, raw in H.items():
        h = []
        for r in raw:
            d = trading_day(r[0]).isoformat()
            if h and h[-1][0] == d:
                h[-1] = [d] + list(r[1:])
            else:
                h.append([d] + list(r[1:]))
        if not h:
            continue
        since = min(since or h[0][0], h[0][0])
        aum = h[-1][3] if len(h[-1]) > 3 else None
        if isinstance(aum, (int, float)) and aum >= 1e11 and aum % 1e11 == 0:
            aum = None
        row = {"t": t, "aum": aum, "n": len(h), "since": h[0][0], "asOf": h[-1][0]}
        moves = [i for i in range(1, len(h)) if h[i][1] != h[i - 1][1]]
        last_move = h[moves[-1]][0] if moves else None
        span = (dt.date.fromisoformat(h[-1][0]) - dt.date.fromisoformat(h[0][0])).days
        if (not moves and span >= FROZEN_DAYS) or (last_move and (dt.date.fromisoformat(h[-1][0]) - dt.date.fromisoformat(last_move)).days >= FROZEN_DAYS):
            row["frozen"] = last_move or h[0][0]
            rows.append(row); continue
        if len(h) < 2:
            rows.append(row); continue
        for k in (1, 5, 20):
            cut = weekdays_back(h[-1][0], k).isoformat()
            idx = [i for i in range(1, len(h)) if h[i][0] > cut]
            if not idx:
                row[f"f{k}"] = 0.0; row[f"f{k}From"] = cut; continue
            row[f"f{k}"] = sum((h[i][1] - h[i - 1][1]) * h[i][2] for i in idx)
            row[f"f{k}From"] = h[idx[0] - 1][0]
        rows.append(row)
    return {"rows": rows, "since": since}


def nav_date(t, nav, fallback):
    """FMP's shares-float and NAV carry the time FMP fetched them, not the fund's own date. On Dec 19, 2026 FMP held
    SPY at 1,031,579,241 shares and NAV 718.75 - State Street's figures for Dec 17. The data date is taken as the recent
    close nearest the NAV (within 0.6%), so a flow is booked on the day it happened."""
    s = load_json(DATA / "prices" / f"{t}.json", None)
    if not s or not nav:
        return fallback
    best = None
    for d, c in list(zip(s.get("d") or [], s.get("c") or []))[-8:]:
        if c and d <= fallback:
            e = abs(c / nav - 1)
            if e < 0.006 and (best is None or e < best[0]):
                best = (e, d)
    return best[1] if best else fallback


DATE_RX = re.compile(r"(?:as of\s*)?(?P<d>(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}/\d{1,2}/\d{4})", re.I)


def parse_issuer_shares(html, ticker):
    """{d, sh} from a fund company's product page: the number after 'Shares Outstanding' and the date nearest it
    (e.g. State Street 'Fund Net Asset Value as of Dec 17 2026 ... Shares Outstanding 1,031.58 M'; iShares
    'Shares Outstanding as of Dec 18, 2026 1,172,300,000'). None unless the page names the ticker."""
    import html as H
    text = re.sub(r"<script.*?</script>|<style.*?</style>", " ", html or "", flags=re.S | re.I)
    text = H.unescape(re.sub(r"<[^>]+>", " ", text))
    text = re.sub(r"\s+", " ", text)
    if not re.search(rf"\b{re.escape(ticker)}\b", text):
        return None
    lab = re.search(r"shares\s+outstanding", text, re.I)
    if not lab:
        return None
    n = None
    for x in re.finditer(r"(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*([MBK]\b|million|billion)?", text[lab.end(): lab.end() + 220], re.I):
        v = float(x.group(1).replace(",", ""))
        u = (x.group(2) or "").lower()
        v *= 1e6 if u in ("m", "million") else 1e9 if u in ("b", "billion") else 1e3 if u == "k" else 1
        if v >= 1e5:            # skips the day and year of an "as of" date
            n = v; break
    if n is None:
        return None
    m = lab
    win = text[max(0, m.start() - 400): m.end() + 120]
    ds = [(abs((x.start() + max(0, m.start() - 400)) - m.start()), x.group("d")) for x in DATE_RX.finditer(win)]
    d = None
    for _, raw in sorted(ds):
        for f in ("%b %d %Y", "%B %d %Y", "%m/%d/%Y"):
            try:
                d = dt.datetime.strptime(raw.replace(",", "").replace(".", ""), f).date().isoformat(); break
            except ValueError:
                pass
        if d:
            break
    return {"d": d, "sh": round(n)} if d else None


def issuer_reading(t, url):
    if not url:
        return None
    try:
        r = requests.get(url, timeout=25, headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"})
        if r.status_code != 200:
            return None
        got = parse_issuer_shares(r.text, t)
        if got:
            got["src"] = re.sub(r"^https?://(www\.)?", "", url).split("/")[0]
        return got
    except Exception as e:  # noqa
        print("issuer", t, e)
        return None


def build_flows(today):
    st = load_json(FLOW_FILE, {}) or {}
    H, I = st.get("h") or {}, st.get("iss") or {}
    sh = fmp.pmap(lambda t: fmp.one("shares-float", symbol=t), FLOW_ETFS, workers=8)
    inf = fmp.pmap(lambda t: fmp.one("etf/info", symbol=t), FLOW_ETFS, workers=8)
    day = trading_day(today).isoformat()
    for t in FLOW_ETFS:
        s, i = sh.get(t) or {}, inf.get(t) or {}
        so, nav = s.get("outstandingShares"), i.get("nav")
        if not so or not nav:
            continue
        d = nav_date(t, nav, day)
        h = H.setdefault(t, [])
        if h and trading_day(h[-1][0]).isoformat() >= d:
            if h[-1][1] != so or h[-1][2] != nav:
                h[-1] = [max(trading_day(h[-1][0]).isoformat(), d), so, nav, i.get("assetsUnderManagement")]
        else:
            h.append([d, so, nav, i.get("assetsUnderManagement")])
        H[t] = h[-260:]
    # the fund companies' own share counts, from the product page FMP lists for each fund
    got = fmp.pmap(lambda t: issuer_reading(t, (inf.get(t) or {}).get("website")), FLOW_ETFS, workers=6)
    for t in FLOW_ETFS:
        g = got.get(t)
        if not g:
            continue
        px = nav_close(t, g["d"])
        rows = I.setdefault(t, [])
        if rows and rows[-1][0] == g["d"]:
            rows[-1] = [g["d"], g["sh"], px, g["src"]]
        elif not rows or rows[-1][0] < g["d"]:
            rows.append([g["d"], g["sh"], px, g["src"]])
        I[t] = rows[-260:]
    save_json(FLOW_FILE, {"at": now_iso(), "h": H, "iss": I})
    out = flow_rows(H, today)
    out["iss"] = issuer_rows(I)
    return out


def nav_close(t, d):
    s = load_json(DATA / "prices" / f"{t}.json", None) or {}
    for dd, c in zip(reversed(s.get("d") or []), reversed(s.get("c") or [])):
        if dd <= d:
            return c
    return None


def issuer_rows(I):
    """Flows from the fund companies' own share counts: change in shares between readings x the fund's closing price
    on the later date (a close stands in for NAV; they differ by a few basis points)."""
    out = {}
    for t, h in I.items():
        if not h:
            continue
        r = {"asOf": h[-1][0], "sh": h[-1][1], "src": h[-1][3], "n": len(h)}
        for k in (1, 5, 20):
            if len(h) < 2:
                break
            cut = weekdays_back(h[-1][0], k).isoformat()
            idx = [i for i in range(1, len(h)) if h[i][0] > cut and h[i][2]]
            if idx:
                r[f"f{k}"] = sum((h[i][1] - h[i - 1][1]) * h[i][2] for i in idx)
                r[f"f{k}From"] = h[idx[0] - 1][0]
        out[t] = r
    return out


MEMBER_COLS = ["t", "nm", "sec", "px", "chg", "vol", "dv", "d20", "d50", "d200", "offHi", "nh", "nl"]


def member_snapshot(H, info, last_day):
    """Per-stock readings behind the breadth numbers on the latest day: day change, volume, distance from the
    20/50/200-day averages (%; positive = above), % below the 52-week closing high, new high / new low flags."""
    rows = []
    for t, r in H.items():
        if r[-1]["d"] != last_day or len(r) < 2:
            continue
        c = [x["c"] for x in r]
        p = c[-1]
        dist = lambda n: round((p / (sum(c[-n:]) / n) - 1) * 100, 2) if len(c) >= n else None
        w = c[-252:]
        full = len(c) >= 252
        rows.append([t, info.get(t, ("", ""))[0], info.get(t, ("", ""))[1], round(p, 2), round((p / c[-2] - 1) * 100, 2), r[-1]["v"], round(r[-1]["v"] * p),
                     dist(20), dist(50), dist(200), round((p / max(w) - 1) * 100, 2), int(full and p >= max(w)), int(full and p <= min(w))])
    rows.sort(key=lambda x: x[0])
    return {"cols": MEMBER_COLS, "rows": rows}


def build_breadth(today):
    cons = [r for r in (fmp.get("sp500-constituent") or []) if r.get("symbol")]
    mem = [r["symbol"] for r in cons]
    info = {r["symbol"]: (r.get("name") or "", r.get("sector") or "") for r in cons}
    start = (today - dt.timedelta(days=int(365 * 2.6))).isoformat()
    if hasattr(fmp, "prefetch"):
        fmp.prefetch(mem, start)
    H = fmp.pmap(lambda t: eod(t, start), mem, workers=12)
    H = {t: v for t, v in H.items() if v and len(v) > 60}
    dates = sorted({r["d"] for v in H.values() for r in v})
    dates = dates[-int(252 * 2.5):]
    D = {d: i for i, d in enumerate(dates)}
    N = len(dates)
    adv, dec, upv, dnv = [0] * N, [0] * N, [0] * N, [0] * N
    a20, a50, a200, n20, n50, n200, nh, nl, nn = [0] * N, [0] * N, [0] * N, [0] * N, [0] * N, [0] * N, [0] * N, [0] * N, [0] * N
    for t, rows in H.items():
        c = [r["c"] for r in rows]
        m20, m50, m200 = sma(c, 20), sma(c, 50), sma(c, 200)
        for k in range(1, len(rows)):
            i = D.get(rows[k]["d"])
            if i is None:
                continue
            ch = c[k] - c[k - 1]
            if ch > 0:
                adv[i] += 1; upv[i] += rows[k]["v"]
            elif ch < 0:
                dec[i] += 1; dnv[i] += rows[k]["v"]
            for ma, A, Nn in ((m20, a20, n20), (m50, a50, n50), (m200, a200, n200)):
                if ma[k] is not None:
                    Nn[i] += 1
                    if c[k] > ma[k]:
                        A[i] += 1
            if k >= 251:
                w = c[k - 251:k + 1]
                nn[i] += 1
                if c[k] >= max(w):
                    nh[i] += 1
                if c[k] <= min(w):
                    nl[i] += 1
    stocks = member_snapshot(H, info, dates[-1])
    pc = lambda A, Nn: [round(100 * a / n, 1) if n else None for a, n in zip(A, Nn)]
    p20, p50, p200 = pc(a20, n20), pc(a50, n50), pc(a200, n200)
    net = [a - d for a, d in zip(adv, dec)]
    rana = [((a - d) / (a + d) * 1000) if a + d else 0 for a, d in zip(adv, dec)]    # ratio-adjusted (members change little)
    mcc = [x - y for x, y in zip(ema(rana, 19), ema(rana, 39))]
    ad = []
    s = 0
    for x in net:
        s += x; ad.append(s)
    br = [a / (a + d) if a + d else None for a, d in zip(adv, dec)]
    z = ema(br, 10)
    # S&P 500 members only, so this is NOT the Zweig Breadth Thrust (NYSE advancing / declining issues): no thrust signal
    # may be read from it. Used as one, it called false thrusts (2024-07-16, 2026-12-24) and missed the real one (2025-04-24).
    dn90 = [dates[i] for i in range(N) if upv[i] + dnv[i] and dnv[i] / (upv[i] + dnv[i]) >= 0.9]
    up90 = [dates[i] for i in range(N) if upv[i] + dnv[i] and upv[i] / (upv[i] + dnv[i]) >= 0.9]
    n = 260
    out = {"members": len(H), "asOf": dates[-1], "stocks": stocks, "pct20": p20[-1], "pct50": p50[-1], "pct200": p200[-1], "nh": nh[-1], "nl": nl[-1], "adv": adv[-1], "dec": dec[-1],
           "upvPct": round(100 * upv[-1] / (upv[-1] + dnv[-1]), 1) if upv[-1] + dnv[-1] else None, "mcc": r2(mcc[-1], 1), "adv10": r2(z[-1], 3),
           "dn90": dn90[-20:], "up90": up90[-20:],
           "s": {"d": dates[-n:], "p20": p20[-n:], "p50": p50[-n:], "p200": p200[-n:], "nh": nh[-n:], "nl": nl[-n:], "ad": ad[-n:], "mcc": [r2(x, 1) for x in mcc[-n:]],
                 "adv10": [r2(x, 3) for x in z[-n:]]}}
    # equal weight vs cap weight, credit vs stocks
    try:
        P = fmp.pmap(lambda t: eod(t, (today - dt.timedelta(days=400)).isoformat()), ["SPY", "RSP", "HYG", "LQD", "IEF"], workers=5)
        dd = sorted(set(r["d"] for r in P["SPY"]))[-252:]
        m = {t: {r["d"]: r["ac"] for r in P[t]} for t in P if P[t]}
        rel = lambda a, b: [round(m[a][d] / m[b][d], 5) if m[a].get(d) and m[b].get(d) else None for d in dd]
        out["ew"] = {"d": dd, "rsp_spy": rel("RSP", "SPY"), "hyg_ief": rel("HYG", "IEF"), "hyg_spy": rel("HYG", "SPY")}
        r20 = lambda t: (m[t][dd[-1]] / m[t][dd[-21]] - 1) * 100
        out["credit"] = {"hyg20": r2(r20("HYG")), "spy20": r2(r20("SPY")), "lqd20": r2(r20("LQD")), "div": r2(r20("HYG") - r20("SPY") * 0.4),   # HY ~0.4 beta to stocks
                         "rsp20": r2(r20("RSP")), "ew": r2(r20("RSP") - r20("SPY"))}
    except Exception as e:  # noqa
        print("ew/credit", e)
    return out


def cboe_day(d):
    try:
        r = requests.get(CBOE.format(d=d), timeout=20, headers={"User-Agent": "Mozilla/5.0 (Research Terminal robot)"})
        if r.status_code != 200 or not r.headers.get("content-type", "").startswith("application/json"):
            return None
        p = parse_cboe(r.json())
        return p or None
    except Exception:  # noqa
        return None


def build_putcall(today, trading_days):
    st = load_json(PC_FILE, {}) or {}
    H = st.get("h") or {}
    want = [d for d in trading_days[-260:] if d not in H]
    if want:
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(max_workers=6) as ex:
            for d, p in zip(want, ex.map(cboe_day, want)):
                if p:
                    H[d] = p
        time.sleep(0.2)
    keep = sorted(H)[-300:]
    H = {d: H[d] for d in keep}
    save_json(PC_FILE, {"at": now_iso(), "src": "Cboe daily market statistics", "h": H})
    if len(H) < 15:
        return {"n": len(H)}
    ds = sorted(H)
    ser = lambda k: [H[d].get(k) for d in ds]
    eq, tot, idx, spx = ser("equity"), ser("total"), ser("index"), ser("spx")
    def ma(x, n):
        return [round(sum(v for v in x[i - n + 1:i + 1] if v) / max(1, sum(1 for v in x[i - n + 1:i + 1] if v)), 3) if i >= n - 1 else None for i in range(len(x))]
    eq10, tot5 = ma(eq, 10), ma(tot, 5)
    return {"n": len(ds), "asOf": ds[-1], "last": H[ds[-1]], "eq10": eq10[-1], "tot5": tot5[-1], "eq10Pct": pctile(eq10[-252:], eq10[-1]),
            "tot5Pct": pctile(tot5[-252:], tot5[-1]), "eqPct": pctile(eq[-252:], eq[-1]),
            "s": {"d": ds, "equity": eq, "total": tot, "index": idx, "spx": spx, "eq10": eq10, "tot5": tot5}}


def build_cal(today, spx, mem_caps):
    out = {"opex": opex_dates(today), "vixExp": vix_expirations(today)}
    me = last_weekday_of_month(today.year, today.month)
    if me < today:
        y, m = (today.year + (today.month == 12), 1 if today.month == 12 else today.month + 1)
        me = last_weekday_of_month(y, m)
    qe = me.month in (3, 6, 9, 12)
    out["monthEnd"] = {"d": me.isoformat(), "quarter": qe}
    # pension drift: month (or quarter) to date, SPY vs AGG total return
    try:
        per_start = dt.date(me.year, ((me.month - 1) // 3) * 3 + 1 if qe else me.month, 1)
        P = fmp.pmap(lambda t: eod(t, (per_start - dt.timedelta(days=10)).isoformat()), ["SPY", "AGG"], workers=2)
        def ret(rows):
            base = [r for r in rows if r["d"] < per_start.isoformat()]
            return rows[-1]["ac"] / base[-1]["ac"] - 1 if base else None
        s, b = ret(P["SPY"]), ret(P["AGG"])
        if s is not None and b is not None:
            out["pension"] = {"per": "quarter" if qe else "month", "from": per_start.isoformat(), "date": me.isoformat(), "stocks": r2(s * 100), "bonds": r2(b * 100),
                              "drift": r2(pension_drift(s, b), 2)}
    except Exception as e:  # noqa
        print("pension", e)
    # buyback blackout (S&P 500, weighted by market value)
    try:
        wins = [(today + dt.timedelta(days=k), today + dt.timedelta(days=k + 6)) for k in range(-126, 126, 7)]
        got = fmp.pmap(lambda w: fmp.get("earnings-calendar", **{"from": w[0].isoformat(), "to": w[1].isoformat()}) or [], wins, workers=8)
        rows = [r for v in got.values() if v for r in v]
        E = {}
        for r in rows:
            t, d = r.get("symbol"), (r.get("date") or "")[:10]
            if t in mem_caps and d:
                E.setdefault(t, set()).add(dt.date.fromisoformat(d))
        if len(E) < 250:
            raise RuntimeError(f"earnings dates for only {len(E)} members")
        tot = sum(mem_caps[t] for t in E) or 1
        def share(day):
            w = 0
            for t, ds in E.items():
                ds = sorted(ds)
                last_e = max([x for x in ds if x <= day], default=None)
                next_e = min([x for x in ds if x >= day], default=None)
                if next_e is None and last_e:            # next report not scheduled yet: assume ~91 days after the last one
                    next_e = last_e + dt.timedelta(days=91)
                if in_blackout(day, last_e, next_e):
                    w += mem_caps[t]
            return round(100 * w / tot, 1)
        days = [today + dt.timedelta(days=k) for k in range(-30, 61)]
        days = [d for d in days if d.weekday() < 5]
        out["blackout"] = {"d": [d.isoformat() for d in days], "pct": [share(d) for d in days], "n": len(E)}
        out["blackoutNow"] = share(today)
    except Exception as e:  # noqa
        print("blackout", e)
    # turn of month: last trading day + first 3 of the next month vs all other days (S&P 500, 10 years)
    c, d = [r["c"] for r in spx], [r["d"] for r in spx]
    tom, other = [], []
    for i in range(1, len(c)):
        r = (c[i] / c[i - 1] - 1) * 100
        mo = d[i][:7]
        k_in = sum(1 for j in range(i, -1, -1) if d[j][:7] == mo)          # trading day number within the month
        last = i + 1 < len(d) and d[i + 1][:7] != mo
        (tom if (k_in <= 3 or last) else other).append(r)
    if tom and other:
        out["tom"] = {"tom": r2(sum(tom) / len(tom), 3), "tomPos": r2(100 * sum(x > 0 for x in tom) / len(tom), 1), "nTom": len(tom),
                      "other": r2(sum(other) / len(other), 3), "otherPos": r2(100 * sum(x > 0 for x in other) / len(other), 1), "nOther": len(other)}
    return out


def build_overnight(today):
    out = {}
    for t, sym, cash in [("ES=F", "ESUSD", "^GSPC"), ("NQ=F", "NQUSD", "^NDX")]:
        try:
            bars, seen = [], set()
            for k in range(5):      # one call returns ~1,500 five-minute bars, so fetch week by week
                a, b_ = today - dt.timedelta(days=7 * (k + 1)), today - dt.timedelta(days=7 * k)
                for b in fmp.get("historical-chart/5min", symbol=sym, **{"from": a.isoformat(), "to": b_.isoformat()}) or []:
                    if b.get("date") and b["date"] not in seen:
                        seen.add(b["date"]); bars.append(b)
            bars.sort(key=lambda b: b["date"])
            sess = {}
            for b in bars:   # FMP intraday times are U.S. Eastern; overnight = 18:00 previous day .. 09:30
                ts = dt.datetime.fromisoformat(b["date"])
                if ts.hour >= 18:
                    key = (ts.date() + dt.timedelta(days=1 if ts.weekday() != 4 else 3)).isoformat()
                elif ts.hour < 9 or (ts.hour == 9 and ts.minute < 30):
                    key = ts.date().isoformat()
                else:
                    continue
                s = sess.setdefault(key, {"o": b["open"], "h": b["high"], "l": b["low"], "c": b["close"], "v": 0})
                s["h"], s["l"], s["c"] = max(s["h"], b["high"]), min(s["l"], b["low"]), b["close"]
                s["v"] += b.get("volume") or 0
            ks = sorted(k for k in sess if dt.date.fromisoformat(k).weekday() < 5)[-21:]
            rows = [{"d": k, "ret": r2((sess[k]["c"] / sess[k]["o"] - 1) * 100), "rng": r2((sess[k]["h"] / sess[k]["l"] - 1) * 100), "v": sess[k]["v"]} for k in ks]
            if len(rows) >= 5:
                past = rows[:-1]
                out[t] = {"rows": rows, "avgRng": r2(sum(r["rng"] for r in past) / len(past)), "avgAbs": r2(sum(abs(r["ret"]) for r in past) / len(past)),
                          "avgV": int(sum(r["v"] for r in past) / len(past)), "absMoves": sorted(abs(r["ret"]) for r in past)}
        except Exception as e:  # noqa
            print("overnight", t, e)
    return out


def core_history(spx, ratio, rv21, vix_by_date):
    """Back-test of the parts that have long history (volatility curve, implied vs realized, vol-control trend, S&P trend).
    Shows what the S&P did over the next 5/20 days by regime."""
    c, d = [r["c"] for r in spx], [r["d"] for r in spx]
    rv63 = realized_vol(c, 63)
    exp = [vol_target_exposure(max(a, b * 0.5) if a and b else a) for a, b in zip(rv21, rv63)]
    ma200 = sma(c, 200)
    ma50 = sma(c, 50)
    reg = {"Supportive": [], "Neutral": [], "Fragile": []}
    for i in range(210, len(c)):
        s = 0
        r = ratio[i]
        if r is not None:
            s += -2 if r > 1 else -1 if r > 0.95 else 1
        vx = vix_by_date.get(d[i])
        if vx and rv21[i]:
            v = vx - rv21[i]
            s += -2 if v < -2 else 0
        if exp[i] is not None and exp[i - 5] is not None:
            s += 1 if exp[i] - exp[i - 5] > 0.05 else -1 if exp[i] - exp[i - 5] < -0.05 else 0
        tr = (1 if c[i] > ma50[i] else -1) + (1 if c[i] > ma200[i] else -1)
        s += 1 if tr == 2 else -1 if tr == -2 else 0
        reg["Supportive" if s >= 2 else "Fragile" if s <= -2 else "Neutral"].append(i)
    return {"from": d[210], "to": d[-1], "rule": "volatility curve + implied vs realized + vol-control trend + S&P trend; Supportive ≥ +2, Fragile ≤ −2",
            "reg": {k: {"days": len(v), "after": fwd_stats(c, v, (1, 5, 20)), "risk": risk_stats(c, v)} for k, v in reg.items()}}


def main():
    global fmp
    if not fmp.on():      # free edition: same calculations from free sources (Yahoo, CFTC, Finnhub free) via the stand-in client
        import free_shim
        fmp = free_shim
        print("no FMP key: using free sources")
    today = dt.date.today()
    t0 = time.time()
    M = {"at": now_iso()}
    spx = eod("^GSPC", (today - dt.timedelta(days=int(365.25 * 11))).isoformat())
    M["vol"], ratio, rv21 = build_vol(spx, (today - dt.timedelta(days=int(365.25 * 11))).isoformat())
    M["volctl"] = build_volctl(spx, rv21)
    M["cta"] = build_cta((today - dt.timedelta(days=500)).isoformat())
    for k, fn in [("lev", build_lev), ("cot", lambda: build_cot(today)), ("flows", lambda: build_flows(today))]:
        try:
            M[k] = fn()
        except Exception as e:  # noqa
            print(k, "failed", e)
    try:
        M["breadth"] = build_breadth(today)
    except Exception as e:  # noqa
        print("breadth failed", e)
    try:
        N = nyse_breadth.update(fmp, today)
        if N:
            ws = load_json(DATA.parent / "config" / "workspace.json", {}) or {}
            M["zweig"] = nyse_breadth.zweig(N["h"], nyse_breadth.published(ws))
    except Exception as e:  # noqa
        print("NYSE breadth failed", e)
    M["putcall"] = build_putcall(today, [r["d"] for r in spx])
    scr = load_json(DATA / "market" / "screener.json", {}) or {}
    caps = {}
    cols = scr.get("cols") or []
    if "t" in cols and "mcap" in cols:
        it, im = cols.index("t"), cols.index("mcap")
        for r in scr.get("rows") or []:
            if isinstance(r, list) and len(r) > im and r[im]:
                caps[r[it]] = r[im]
    mem = [r["symbol"] for r in (fmp.get("sp500-constituent") or []) if r.get("symbol")]
    mem_caps = {t: caps.get(t, 1e10) for t in mem}
    try:
        M["cal"] = build_cal(today, spx, mem_caps)
    except Exception as e:  # noqa
        print("cal failed", e)
    spy = eod("SPY", (today - dt.timedelta(days=int(365.25 * 10))).isoformat())
    M["gaps"] = {"from": spy[0]["d"], "rows": gap_stats(spy), "prevClose": spy[-1]["c"], "asOf": spy[-1]["d"]}
    M["overnight"] = build_overnight(today)
    vix_by = {}
    try:
        vix_by = light("^VIX", spx[0]["d"])
    except Exception:  # noqa
        pass
    M["coreHist"] = core_history(spx, ratio, rv21, vix_by)
    parts = score_parts(M)
    tot = sum(p["s"] for p in parts)
    dd = (spx[-1]["c"] / max(r["c"] for r in spx[-20:]) - 1) * 100
    stretched = dd <= -5 and ((M["vol"].get("ratio") or 0) > 1 or ((M.get("putcall") or {}).get("eq10Pct") or 0) >= 85 or ((M.get("breadth") or {}).get("pct50") or 100) < 25)
    M["score"] = {"total": tot, "max": 2 * len(parts), "verdict": verdict(tot), "parts": parts, "dd20": r2(dd), "stretched": bool(stretched)}
    save_json(OUT, M)
    update_status("mechanics", {"at": M["at"], "secs": int(time.time() - t0), "verdict": M["score"]["verdict"], "pc": (M.get("putcall") or {}).get("n")})
    print("mechanics:", M["score"]["verdict"], tot, "in", int(time.time() - t0), "s")


if __name__ == "__main__":
    main()
