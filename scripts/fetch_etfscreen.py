"""ETF screener data (needs FMP_API_KEY). Every U.S.-listed ETF in data/market/screener.json.

  full  (weekly, Saturday): fund facts, classification, holdings cap mix and style, sector / region mix,
        distributions, returns (1W … 10Y, calendar years) and risk statistics over 3, 5 and 10 years
        -> data/market/etf_screen.json
  daily (weekday evenings): short-period returns and technicals -> data/market/etf_perf.json,
        estimated flows from daily AUM changes -> data/market/etf_flowlog.json

Methods (also shown on the page):
- Cap mix: each holding's market cap (FMP profile-bulk, matched by ticker, then ISIN, then CUSIP) bucketed
  mega >= $200B, large $10-200B, mid $2-10B, small $300M-2B, micro < $300M; % of the matched stock weight.
  "AUM in bucket" = AUM x that %. Shown only when >= 50% of the fund matches stocks.
- Size class (Large / Mid / Small): the fund's asset-weighted median holding vs breakpoints from all U.S. stocks
  over $300M sorted by market cap: large = the biggest stocks making up 70% of total cap, mid = the next 20%.
- Style score (0-100, higher = more value): each stock's percentile rank of earnings yield and book yield among U.S.
  stocks over $300M, averaged; the fund's score is the holdings-weighted average. Value / Blend / Growth relative to
  the cap-weighted market score.
- Risk: monthly total returns (dividend-adjusted closes), completed months only. Risk-free = BIL's monthly return.
  Benchmark: AGG for bond funds, ACWX for non-U.S. equity, SPY otherwise. Skewness and excess kurtosis are sample
  (bias-adjusted) estimates. VaR/CVaR 95% are historical monthly. Max drawdown uses daily closes.
"""
import csv
import datetime as dt
import io
import json
import math
import re
import sys
import time
from bisect import bisect_left, bisect_right

import requests

import fmp
from common import DATA, ROOT, load_json, save_json, now_iso, update_status, safe_name, dists_for, repair_adjusted, market_full

OUT = DATA / "market"
RULES = json.loads((ROOT / "scripts" / "etf_rules.json").read_text())
RX = {}
for k, v in RULES.items():
    if k.startswith("_"):
        continue
    RX[k] = re.compile(v, re.I) if isinstance(v, str) else [(lab, re.compile(p, re.I)) for lab, p in v]

SECTORS = ["Technology", "Healthcare", "Financial Services", "Consumer Cyclical", "Communication Services", "Industrials",
           "Consumer Defensive", "Energy", "Utilities", "Real Estate", "Basic Materials"]
SEC_ALIAS = {"Information Technology": "Technology", "Health Care": "Healthcare", "Financials": "Financial Services",
             "Consumer Discretionary": "Consumer Cyclical", "Consumer Staples": "Consumer Defensive", "Materials": "Basic Materials",
             "Telecommunication Services": "Communication Services", "Communication": "Communication Services"}
# MSCI market classification (2025), by FMP country name
DEVELOPED = {"United States", "Canada", "Japan", "United Kingdom", "France", "Germany", "Switzerland", "Netherlands", "Sweden",
             "Denmark", "Spain", "Italy", "Australia", "Hong Kong", "Singapore", "Finland", "Belgium", "Norway", "Ireland", "Israel",
             "Austria", "New Zealand", "Portugal", "Luxembourg", "Jersey", "Guernsey", "Isle of Man", "Bermuda", "Cayman Islands"}
EMERGING = {"China", "India", "Taiwan", "Korea", "South Korea", "Korea, Republic of", "Brazil", "Saudi Arabia", "South Africa", "Mexico",
            "Indonesia", "Thailand", "Malaysia", "United Arab Emirates", "Qatar", "Kuwait", "Poland", "Turkey", "Chile", "Greece",
            "Philippines", "Peru", "Hungary", "Colombia", "Czech Republic", "Egypt"}
CAPB = [("mega", 200e9), ("large", 10e9), ("mid", 2e9), ("small", 300e6), ("micro", 0)]
BENCH = ["SPY", "AGG", "ACWX", "BIL"]
TODAY = dt.date.today()


def num(v):
    try:
        x = float(v)
        return x if math.isfinite(x) else None
    except (TypeError, ValueError):
        return None


def r2(v, d=2):
    return None if v is None or not math.isfinite(v) else round(v, d)


def bulk_csv(path, **params):
    """FMP bulk CSV endpoints (rate-limited separately: wait and retry on 429)."""
    for k in range(4):
        r = requests.get(fmp.BASE + path, params={**params, "apikey": fmp.KEY}, timeout=300)
        if r.status_code == 429 and k < 3:
            time.sleep(20 * (k + 1)); continue
        r.raise_for_status()
        return list(csv.DictReader(io.StringIO(r.text)))
    return []


# ---------------------------------------------------------------- prices
def fix_steps(t, out, rows, start):
    """FMP's dividend-adjusted series sometimes carries a 'distribution' that never happened (Dec 2026: BAI -22%,
    EWY -8% on 2026-11-18): every earlier price is scaled down, which shows up as an overnight jump between the
    previous adjusted close and the next adjusted open. Where that jump is over 5%, fetch the plain closes and let
    common.repair_adjusted keep the step only if the real close actually fell by it."""
    op = {r["date"][:10]: num(r.get("adjOpen")) for r in rows if r.get("date")}
    if not any(op.get(out[i][0]) and op[out[i][0]] / out[i - 1][1] > 1.05 for i in range(1, len(out))):
        return out
    try:
        raw = {r["date"][:10]: float(r["price"]) for r in (fmp.get("historical-price-eod/light", symbol=t, **{"from": start}) or []) if num(r.get("price"))}
        ds = [d for d, _ in out if d in raw]
        if len(ds) < len(out) * 0.95:
            return out
        A = dict(out)
        ser = {"d": ds, "c": [raw[d] for d in ds], "ac": [A[d] for d in ds]}
        fixed, notes = repair_adjusted(ser, dists_for(t), MKT_RET)   # the fund's recorded payouts, not an empty list (audit H2)
        if notes:
            print(f"  adj fix {t}: {notes}"); ADJFIX[t] = notes
            return list(zip(fixed["d"], fixed["ac"]))
    except Exception as e:  # noqa
        print(f"  adj check fail {t}: {e}")
    return out


ADJFIX, MKT_RET = {}, {}


def stored(t, start, covers=None):
    """The robot's own price file, already corrected (common.repair_adjusted and friends), as [(date, adjusted close)]
    from `start`. Dec 2026 audit H5: the screener kept its own uncorrected FMP copy, so BAI showed +49% here and +17% on
    every other page. None when there is no file or it doesn't reach back to `start` — unless it reaches back as far as
    the FMP history does (`covers`, FMP's first date): a fund younger than the window (BAI, Oct 2024) still uses the
    corrected file. Dec 2026 audit: that case fell through to FMP's raw series and BAI showed +49% YTD again."""
    s = load_json(DATA / "prices" / f"{safe_name(t)}.json", None)
    if not s or not s.get("d"):
        return None
    if s["d"][0] > start and not (covers and s["d"][0] <= (dt.date.fromisoformat(covers) + dt.timedelta(days=7)).isoformat()):
        return None
    return [(d, a) for d, a in zip(s["d"], s["ac"]) if d >= start and a and a > 0]


def history(t, years=11):
    start = (TODAY - dt.timedelta(days=int(365.25 * years) + 40)).isoformat()
    rows = fmp.get("historical-price-eod/dividend-adjusted", symbol=t, **{"from": start}) or []
    out = sorted((r["date"][:10], float(r["adjClose"])) for r in rows if r.get("date") and num(r.get("adjClose")))
    out = [x for x in out if x[1] > 0]
    mine = stored(t, start, out[0][0] if out else None)
    if mine and len(mine) > 1:
        # corrected history from the price file; FMP's newer days (if the file is a day behind) are chained onto it
        last, A = mine[-1][0], dict(out)
        k = next((i for i, (d, _) in enumerate(out) if d == last), None)
        if k is not None:
            base = mine[-1][1] / A[last]
            mine += [(d, v * base) for d, v in out[k + 1:]]
        return mine
    out = fix_steps(t, out, rows, start)
    # a one-day jump past 2.5x / 0.4x is an unadjusted split or a bad print: keep only the clean stretch after the last one
    cut = 0
    for i in range(1, len(out)):
        r = out[i][1] / out[i - 1][1]
        if r > 2.5 or r < 0.4:
            cut = i
    return out[cut:]


def month_ends(series, as_of):
    """{YYYY-MM: last close} for completed months (strictly before as_of's month)."""
    cut = as_of[:7]
    m = {}
    for d, c in series:
        if d[:7] < cut:
            m[d[:7]] = c
    return m


def mret(me):
    ks = sorted(me)
    return {ks[i]: me[ks[i]] / me[ks[i - 1]] - 1 for i in range(1, len(ks))}


def shift(d, months=0, days=0):
    import calendar
    if days:
        return d - dt.timedelta(days=days)
    m = d.year * 12 + d.month - 1 - months
    y, mo = divmod(m, 12)
    return dt.date(y, mo + 1, min(d.day, calendar.monthrange(y, mo + 1)[1]))


def on_or_before(ds, cs, day):
    i = bisect_right(ds, day) - 1
    return cs[i] if i >= 0 else None


def short_perf(series):
    """1D … 1Y returns (%), 52-week high/low distance, price vs 50/200-day averages, from adjusted closes."""
    if len(series) < 2:
        return None
    ds, cs = [x[0] for x in series], [x[1] for x in series]
    last_d, last = dt.date.fromisoformat(ds[-1]), cs[-1]
    o = {"asOf": ds[-1], "r1d": (last / cs[-2] - 1) * 100}
    for k, (mo, dy) in {"r1w": (0, 7), "r1m": (1, 0), "r3m": (3, 0), "r6m": (6, 0), "r1y": (12, 0)}.items():
        day = shift(last_d, mo, dy).isoformat()
        if ds[0] <= day:
            b = on_or_before(ds, cs, day)
            o[k] = (last / b - 1) * 100 if b else None
    ytd = dt.date(last_d.year - 1, 12, 31).isoformat()
    if ds[0] <= ytd:
        b = on_or_before(ds, cs, ytd)
        o["ytd"] = (last / b - 1) * 100 if b else None
    yr = [c for d, c in series if d >= shift(last_d, 12).isoformat()]
    if len(yr) > 20:
        o["hi52"] = (last / max(yr) - 1) * 100
        o["lo52"] = (last / min(yr) - 1) * 100
    for n, k in ((50, "s50"), (200, "s200")):
        if len(cs) >= n:
            o[k] = (last / (sum(cs[-n:]) / n) - 1) * 100
    return o


def long_perf(series):
    ds, cs = [x[0] for x in series], [x[1] for x in series]
    last_d, last = dt.date.fromisoformat(ds[-1]), cs[-1]
    o = {}
    for k, yrs in (("r3y", 3), ("r5y", 5), ("r10y", 10)):
        day = shift(last_d, 12 * yrs).isoformat()
        if ds[0] <= day:
            b = on_or_before(ds, cs, day)
            if b:
                o[k] = ((last / b) ** (1 / yrs) - 1) * 100
    # calendar years: the last 5 completed years
    cy = []
    for y in range(last_d.year - 5, last_d.year):
        a, b = f"{y - 1}-12-31", f"{y}-12-31"
        if ds[0] <= a:
            ca, cb = on_or_before(ds, cs, a), on_or_before(ds, cs, b)
            cy.append(r2((cb / ca - 1) * 100) if ca and cb else None)
        else:
            cy.append(None)
    o["cy"] = cy
    return o


# ---------------------------------------------------------------- risk statistics
def mean(x):
    return sum(x) / len(x)


def sd(x):
    m = mean(x)
    return math.sqrt(sum((v - m) ** 2 for v in x) / (len(x) - 1))


def cov(x, y):
    mx, my = mean(x), mean(y)
    return sum((a - mx) * (b - my) for a, b in zip(x, y)) / (len(x) - 1)


def corr(x, y):
    s1, s2 = sd(x), sd(y)
    return cov(x, y) / (s1 * s2) if s1 and s2 else None


def skew_kurt(x):
    n = len(x)
    if n < 8:
        return None, None
    m, s = mean(x), sd(x)
    if not s:
        return None, None
    z3 = sum(((v - m) / s) ** 3 for v in x)
    z4 = sum(((v - m) / s) ** 4 for v in x)
    sk = n / ((n - 1) * (n - 2)) * z3
    ku = n * (n + 1) / ((n - 1) * (n - 2) * (n - 3)) * z4 - 3 * (n - 1) ** 2 / ((n - 2) * (n - 3))
    return sk, ku


def pctl(x, p):
    s = sorted(x)
    k = (len(s) - 1) * p
    f, c = math.floor(k), math.ceil(k)
    return s[f] + (s[c] - s[f]) * (k - f)


def geo(x):
    p = 1.0
    for v in x:
        p *= 1 + v
    return p ** (1 / len(x)) - 1


def drawdown(closes):
    """-> (max drawdown %, trading days from trough back to the prior peak or -1 if not yet recovered)."""
    peak, peak_i, mdd, trough_i, mdd_peak = closes[0], 0, 0.0, 0, closes[0]
    for i, c in enumerate(closes):
        if c > peak:
            peak, peak_i = c, i
        dd = c / peak - 1
        if dd < mdd:
            mdd, trough_i, mdd_peak = dd, i, peak
    rec = -1
    if mdd < 0:
        for j in range(trough_i, len(closes)):
            if closes[j] >= mdd_peak:
                rec = j - trough_i
                break
    else:
        rec = 0
    return mdd * 100, rec


RISK_LONG = ["ann", "sd", "sharpe", "sortino", "alpha", "beta", "r2", "upc", "dnc", "mdd", "skew", "kurt"]   # 5Y / 10Y keep these
RISK_KEYS = ["ann", "sd", "dd", "sharpe", "sortino", "treynor", "alpha", "beta", "r2", "te", "ir", "upc", "dnc",
             "mdd", "rec", "calmar", "skew", "kurt", "var", "cvar", "cspy", "cagg"]


def risk(series, rm, bm_m, spy_m, agg_m, rf_m, years):
    n = 12 * years
    keys = sorted(rm)[-n:]
    if len(keys) < n or len(rm) < n:
        return None
    if any(k not in bm_m or k not in rf_m for k in keys):
        return None
    r = [rm[k] for k in keys]
    b = [bm_m[k] for k in keys]
    f = [rf_m[k] for k in keys]
    ex = [a - c for a, c in zip(r, f)]
    bex = [a - c for a, c in zip(b, f)]
    s = sd(r)
    o = {"ann": ((1 + geo(r)) ** 12 - 1) * 100, "sd": s * math.sqrt(12) * 100}
    dneg = math.sqrt(sum(min(v, 0) ** 2 for v in ex) / len(ex)) * math.sqrt(12)
    o["dd"] = dneg * 100
    sex = sd(ex)
    o["sharpe"] = mean(ex) * 12 / (sex * math.sqrt(12)) if sex else None
    o["sortino"] = mean(ex) * 12 / dneg if dneg else None
    vb = sd(b) ** 2
    beta = cov(r, b) / vb if vb else None
    o["beta"] = beta
    cr = corr(r, b)
    o["r2"] = cr * cr * 100 if cr is not None else None
    if beta is not None:
        o["alpha"] = (mean(ex) - beta * mean(bex)) * 12 * 100
        o["treynor"] = mean(ex) * 12 * 100 / beta if abs(beta) > 0.05 else None
    act = [a - c for a, c in zip(r, b)]
    te = sd(act) * math.sqrt(12)
    o["te"] = te * 100
    o["ir"] = mean(act) * 12 / te if te else None
    up = [(a, c) for a, c in zip(r, b) if c > 0]
    dn = [(a, c) for a, c in zip(r, b) if c < 0]
    if len(up) >= 3:
        gb = geo([c for _, c in up])
        o["upc"] = geo([a for a, _ in up]) / gb * 100 if gb else None
    if len(dn) >= 3:
        gb = geo([c for _, c in dn])
        o["dnc"] = geo([a for a, _ in dn]) / gb * 100 if gb else None
    start = keys[0]   # first return month; the window starts at the prior month-end
    prev = (dt.date.fromisoformat(start + "-01") - dt.timedelta(days=1)).isoformat()
    daily = [c for d, c in series if d >= prev and d[:7] <= keys[-1]]
    if len(daily) > 20:
        o["mdd"], o["rec"] = drawdown(daily)
        o["calmar"] = o["ann"] / abs(o["mdd"]) if o["mdd"] < 0 else None
    o["skew"], o["kurt"] = skew_kurt(r)
    v = pctl(r, 0.05)
    o["var"] = v * 100
    tail = [x for x in r if x <= v]
    o["cvar"] = mean(tail) * 100 if tail else None
    for k, mm in (("cspy", spy_m), ("cagg", agg_m)):
        if all(x in mm for x in keys):
            o[k] = corr(r, [mm[x] for x in keys])
    return o


# ---------------------------------------------------------------- classification
def first(rules, text):
    for lab, rx in rules:
        if rx.search(text):
            return lab
    return None


def asset_class(raw, name):
    """FMP's assetClass is a mix of broad classes and categories ('Large Cap Equity', 'Core Investment Grade Bond',
    'Leveraged/Inverse' ...): map it to one broad class; the name decides when FMP's label doesn't."""
    r, nl = (raw or "").lower(), (name or "").lower()
    if re.search(r"bitcoin|ether(eum)?\b|crypto|solana|\bxrp\b|digital asset", nl) or re.search(r"crypto|digital", r):
        return "Crypto"
    by_name = ("Fixed Income" if re.search(r"\bbond|treasur|muni|fixed income|t-bill|credit|\bincome etf|loan|mortgage|\btips\b|aggregate", nl)
               else "Commodity" if re.search(r"gold|silver|\boil\b|crude|commodit|natural gas|copper|platinum|palladium|agricultur", nl)
               else "Currency" if re.search(r"currency|\bdollar\b|\byen\b|\beuro\b|franc", nl) else None)
    if not r or r in ("other", "n/a", "none") or "leveraged" in r or "inverse" in r:
        return by_name or "Equity"
    if re.search(r"bond|fixed|treasur|muni|credit|loan|mortgage|preferred|inflation|government|corporate|high yield|ultrashort|money market|cash", r):
        return "Fixed Income"
    if "commodit" in r or "precious" in r or "energy commod" in r:
        return "Commodity"
    if "currenc" in r:
        return "Currency"
    if re.search(r"allocation|multi|balanced|target|conservative|moderate|aggressive", r):
        return "Multi-asset"
    if re.search(r"alternative|hedge|volatil|trading|market neutral|managed futures|long-short|long/short|options", r):
        return "Alternative"
    if re.search(r"equity|stock|cap|real estate|sector|dividend|growth|value", r):
        return "Equity"
    return by_name or raw


def leverage(name, desc, raw):
    """-> daily leverage factor (2, 3, -1, -2 …) or None. Name first; the description only for funds FMP calls
    leveraged/inverse or whose name already says so (risk sections of ordinary funds mention 'leveraged')."""
    nl, dl = (name or "").lower(), (desc or "").lower()
    fixed_inc = re.search(r"fixed income|bond|treasur|muni|income etf|duration|maturity", nl)
    inv = (bool(re.search(r"\b(bear|inverse|short (qqq|s&p|dow|russell|20\+|7-10|high yield|msci|ftse|financials|oil|real estate|smallcap|midcap))\b|-\d(\.\d+)?x\b", nl))
           or "UltraShort" in (name or "")) and not re.search(r"\bbull\b", nl)
    if fixed_inc and not inv:
        return None
    m = re.search(r"\b(\d(\.\d+)?)x\b", nl)
    f = float(m.group(1)) if m else 3.0 if re.search(r"ultra ?pro", nl) else 2.0 if (re.search(r"\bultra\b(?![- ]?short)", nl) or "UltraShort" in (name or "")) else None
    flagged = "leveraged" in (raw or "").lower() or "inverse" in (raw or "").lower() or f or inv or re.search(r"\bleveraged\b|\bbull\b", nl)
    if not flagged:
        return None
    if f is None:
        m2 = re.search(r"\b(\d(\.\d+)?)x\b|(two|three) times|(200|300)%", dl)
        if m2:
            f = float(m2.group(1)) if m2.group(1) else 2.0 if (m2.group(3) == "two" or m2.group(4) == "200") else 3.0
    if not inv and not re.search(r"\bbull\b", nl) and re.search(r"seeks[^.]*inverse|-\d(\.\d+)?x|opposite of", dl):
        inv = True
    if f is None and not inv:
        return None
    f = f or 1.0
    return -f if inv else f


def classify(nm, desc, info_cls):
    name = nm or ""
    full = f"{name} {desc or ''}"
    o = {"cat": info_cls or None}
    ac = asset_class(info_cls, name)
    o["ac"] = ac
    o["lev"] = leverage(name, desc, info_cls)
    lev = inv = bool(o["lev"])
    o["buf"] = 1 if RX["buffer"].search(full) else 0
    o["opt"] = 1 if RX["optionIncome"].search(full) else 0
    o["act"] = "Semi-transparent active" if RX["semiTransparent"].search(full) else "Active" if RX["active"].search(full) else "Passive"
    o["etn"] = 1 if RX["etn"].search(full) else 0
    o["hdg"] = 1 if RX["hedged"].search(name) else 0
    o["idx"] = first(RX["indexProvider"], desc or "") if o["act"] == "Passive" else None
    if ac == "Equity":
        o["wt"] = first(RX["weighting"], name) or ("Market cap" if o["act"] == "Passive" and not (lev or inv or o["buf"] or o["opt"]) else None)
        o["fac"] = first(RX["factor"], name)
    o["theme"] = first(RX["theme"], name)
    if ac == "Fixed Income":
        o["btype"] = first(RX["bondType"], name) or first(RX["bondType"], desc or "")
        o["bcred"] = first(RX["bondCredit"], name) or first(RX["bondCredit"], desc or "") or "Mixed"
        o["bmat"] = first(RX["bondMaturity"], name) or first(RX["bondMaturity"], desc or "") or "Broad"
    if ac == "Commodity":
        o["comm"] = first(RX["commodity"], name) or "Broad commodities"
    return o


def region(countries, name):
    """countries: {name: %} -> (class, us%, dev ex-US %, EM %, top country, its %)."""
    tot = sum(countries.values())
    if tot < 50:
        nl = (name or "").lower()
        if re.search(r"emerging", nl):
            return "Emerging markets", None, None, None, None, None
        if re.search(r"international|developed|ex-u\.?s|eafe|world ex|foreign", nl):
            return "Developed intl", None, None, None, None, None
        return None, None, None, None, None, None
    us = countries.get("United States", 0) / tot * 100
    dev = sum(v for k, v in countries.items() if k in DEVELOPED and k != "United States") / tot * 100
    em = sum(v for k, v in countries.items() if k in EMERGING) / tot * 100
    top, tw = max(countries.items(), key=lambda kv: kv[1])
    tw = tw / tot * 100
    if us >= 85:
        c = "U.S."
    elif top != "United States" and tw >= 75:
        c = "Single country"
    elif em >= 60:
        c = "Emerging markets"
    elif dev >= 60:
        c = "Developed intl"
    elif us < 40:
        c = "Global ex-U.S."
    else:
        c = "Global"
    return c, us, dev, em, top, tw


# ---------------------------------------------------------------- reference data
def profiles():
    """FMP profile-bulk -> lookup maps for market cap: by symbol, ISIN, CUSIP (stocks only)."""
    by_s, by_i, by_c = {}, {}, {}
    for part in range(12):
        try:
            rows = bulk_csv("profile-bulk", part=part)
        except Exception as e:  # noqa
            print("profile-bulk stop", part, str(e)[:100]); break
        if not rows:
            break
        for r in rows:
            if str(r.get("isEtf", "")).lower() == "true" or str(r.get("isFund", "")).lower() == "true":
                continue
            mc = num(r.get("marketCap"))
            if not mc or mc <= 0:
                continue
            rec = (mc, r.get("country") or "", r.get("sector") or "")
            s = r.get("symbol")
            if s:
                by_s[s] = rec
            if r.get("isin"):
                by_i[r["isin"]] = rec
            if r.get("cusip"):
                by_c[r["cusip"]] = rec
        print(f"profile-bulk part {part}: {len(rows)} rows")
        time.sleep(1)
    return by_s, by_i, by_c


def style_ref(screener_rows):
    """Percentile tables of earnings yield and book yield over U.S. stocks > $300M; cap-weighted market score."""
    try:
        rat = {r["symbol"]: r for r in bulk_csv("ratios-ttm-bulk")}
    except Exception as e:  # noqa
        print("ratios bulk fail", e); return None
    def ys(sym):
        r = rat.get(sym)
        if not r:
            return None
        pe, pb = num(r.get("priceToEarningsRatioTTM")), num(r.get("priceToBookRatioTTM"))
        if pe is None or pb is None or pe == 0:
            return None
        return 1 / pe, (1 / pb if pb > 0 else -1.0)
    ref = []
    for r in screener_rows:
        if r[10] != "S" or not r[2]:
            continue
        y = ys(r[0])
        if y:
            ref.append((r[0], r[2], y[0], y[1]))
    tot = sum(x[1] for x in ref)
    # size breakpoints: the biggest stocks making up 70% of total cap = large, the next 20% = mid
    caps = sorted((x[1] for x in ref), reverse=True)
    acc, lbp, mbp = 0, None, None
    for c in caps:
        acc += c
        if lbp is None and acc >= 0.70 * tot:
            lbp = c
        if mbp is None and acc >= 0.90 * tot:
            mbp = c; break
    cls_of = lambda mc: "L" if mc >= lbp else "M" if mc >= mbp else "S"
    # value scores are ranked within each size class (small and foreign stocks are cheaper as a group; Morningstar
    # also scores style within size), then centred on that class's cap-weighted average
    tabs = {}
    for c in "LMS":
        grp = [x for x in ref if cls_of(x[1]) == c]
        tabs[c] = (sorted(x[2] for x in grp), sorted(x[3] for x in grp))
    def raw(y, c):
        eys, bys = tabs[c]
        return ((bisect_left(eys, y[0]) + bisect_right(eys, y[0])) / 2 / len(eys) + (bisect_left(bys, y[1]) + bisect_right(bys, y[1])) / 2 / len(bys)) / 2 * 100
    centre = {}
    for c in "LMS":
        grp = [x for x in ref if cls_of(x[1]) == c]
        w = sum(x[1] for x in grp)
        centre[c] = sum(raw((x[2], x[3]), c) * x[1] for x in grp) / w
    def dev(y, mc):
        c = cls_of(mc)
        return raw(y, c) - centre[c]
    print(f"style ref: {len(ref)} stocks, class centres {({k: round(v, 1) for k, v in centre.items()})}, size breakpoints large >= ${lbp/1e9:.1f}B, mid >= ${mbp/1e9:.1f}B")
    return {"ys": ys, "dev": dev, "M": 50.0, "lbp": lbp, "mbp": mbp}


# ---------------------------------------------------------------- one fund (full)
def one_full(t, ctx):
    info = fmp.one("etf/info", symbol=t) or {}
    hold = fmp.get("etf/holdings", symbol=t) or []
    secs = fmp.get("etf/sector-weightings", symbol=t) or []
    ctry = fmp.get("etf/country-weightings", symbol=t) or []
    divs = fmp.get("dividends", symbol=t) or []
    ser = history(t)
    o = {"t": t}
    nm = info.get("name")
    o["nm"] = nm
    o["iss"] = info.get("etfCompany") or None
    o["er"] = num(info.get("expenseRatio"))
    o["aum"] = num(info.get("assetsUnderManagement"))
    o["inc"] = (info.get("inceptionDate") or "")[:10] or None
    o["nh"] = int(info["holdingsCount"]) if num(info.get("holdingsCount")) else (len(hold) or None)
    o.update(classify(nm, info.get("description"), info.get("assetClass")))
    # sectors
    sw = [0.0] * len(SECTORS)
    for s in secs:
        k = SEC_ALIAS.get(s.get("sector"), s.get("sector"))
        if k in SECTORS:
            sw[SECTORS.index(k)] += fmp.pct(s.get("weightPercentage")) or 0
    o["sec"] = [r2(v, 1) for v in sw] if sum(sw) > 1 else None
    # region
    cw = {}
    for c in ctry:
        w = fmp.pct(c.get("weightPercentage"))
        if c.get("country") and w:
            cw[c["country"]] = cw.get(c["country"], 0) + w
    o["reg"], o["us"], o["dev"], o["em"], o["ctry"], o["ctryw"] = region(cw, nm)
    # holdings: concentration, cap mix, size, style
    hs = [(h.get("asset"), h.get("isin"), h.get("securityCusip"), fmp.pct(h.get("weightPercentage")) or 0) for h in hold]
    hs = [h for h in hs if h[3] > 0]
    if hs:
        ws = sorted((h[3] for h in hs), reverse=True)
        tw = sum(ws)
        o["top10"] = sum(ws[:10]) / tw * 100 if tw > 150 else sum(ws[:10])   # some files list weights that don't add to 100
        o["topT"] = " ".join(h[0] for h in sorted(hs, key=lambda h: -h[3])[:5] if h[0])
    by_s, by_i, by_c = ctx["prof"]
    cov_w, buck, caps = 0.0, dict.fromkeys([b for b, _ in CAPB], 0.0), []
    sty_w, sty = 0.0, 0.0
    for a, isin, cus, w in hs:
        rec = by_s.get(a) or (by_i.get(isin) if isin else None) or (by_c.get(cus) if cus else None)
        if not rec:
            continue
        mc = rec[0]
        cov_w += w
        for b, lo in CAPB:
            if mc >= lo:
                buck[b] += w; break
        caps.append((mc, w))
        if ctx["style"] and a:
            y = ctx["style"]["ys"](a)
            if y:
                sty += ctx["style"]["dev"](y, mc) * w; sty_w += w
    tot_w = sum(h[3] for h in hs) or 0
    o["capCov"] = cov_w / tot_w * 100 if tot_w else None
    if cov_w >= 50 and tot_w:
        for b in buck:
            o["cm_" + b] = buck[b] / cov_w * 100
        caps.sort(reverse=True)
        acc = 0
        for mc, w in caps:
            acc += w
            if acc >= cov_w / 2:
                o["wmed"] = mc; break
        if ctx["style"]:
            lbp, mbp = ctx["style"]["lbp"], ctx["style"]["mbp"]
            o["size"] = "Large" if o["wmed"] >= lbp else "Mid" if o["wmed"] >= mbp else "Small"
        if sty_w >= cov_w * 0.5:
            o["vs"] = 50 + sty / sty_w
    # distributions (TTM)
    yr_ago = (TODAY - dt.timedelta(days=365)).isoformat()
    two_ago = (TODAY - dt.timedelta(days=730)).isoformat()
    d1 = [num(d.get("dividend")) or 0 for d in divs if (d.get("date") or "") > yr_ago]
    d0 = [num(d.get("dividend")) or 0 for d in divs if two_ago < (d.get("date") or "") <= yr_ago]
    o["dttm"] = sum(d1) if d1 else 0
    n = len(d1)
    o["freq"] = None if not n else "Monthly" if n >= 11 else "Quarterly" if n >= 3 else "Semiannual" if n == 2 else "Annual"
    if d0 and sum(d0) > 0 and d1:
        o["dg"] = (sum(d1) / sum(d0) - 1) * 100
    # performance + risk
    if len(ser) > 5:
        o.update(short_perf(ser) or {})
        o.update(long_perf(ser))
        rm = mret(month_ends(ser, ser[-1][0]))
        bm = ctx["bench"]
        bkey = "AGG" if o["ac"] == "Fixed Income" else "ACWX" if o["ac"] == "Equity" and o.get("reg") not in (None, "U.S.") else "SPY"
        o["bm"] = bkey
        for yrs in (3, 5, 10):
            rk = risk(ser, rm, bm[bkey], bm["SPY"], bm["AGG"], bm["BIL"], yrs)
            if rk and (rk.get("sd") or 0) < 400:
                for k in (RISK_KEYS if yrs == 3 else RISK_LONG):
                    o[f"{k}{yrs}"] = rk.get(k)
        # premium / discount on the NAV date FMP reports
    o["nav"], o["navd"] = num(info.get("nav")), (info.get("updatedAt") or "")[:10] or None
    return o


# ---------------------------------------------------------------- outputs
FULL_COLS = (["t", "nm", "cat", "iss", "er", "aum", "inc", "nh", "ac", "lev", "buf", "opt", "act", "etn", "hdg", "idx", "wt", "fac", "theme",
              "btype", "bcred", "bmat", "comm", "reg", "us", "dev", "em", "ctry", "ctryw", "sec", "top10", "topT", "capCov",
              "cm_mega", "cm_large", "cm_mid", "cm_small", "cm_micro", "wmed", "size", "vs", "sty", "dttm", "freq", "dg",
              "nav", "navd", "asOf", "r1d", "r1w", "r1m", "r3m", "r6m", "ytd", "r1y", "r3y", "r5y", "r10y", "cy", "hi52", "lo52", "s50", "s200", "bm"]
             + [f"{k}3" for k in RISK_KEYS] + [f"{k}{y}" for y in (5, 10) for k in RISK_LONG])
PERF_COLS = ["t", "asOf", "r1d", "r1w", "r1m", "r3m", "r6m", "ytd", "r1y", "hi52", "lo52", "s50", "s200"]
INT_KEYS = {"rec3", "rec5", "rec10", "nh", "buf", "opt", "etn", "hdg"}


def rnd(k, v):
    if isinstance(v, float):
        if k in ("aum", "wmed", "dttm"):
            return round(v, 4) if k == "dttm" else round(v)
        if k in INT_KEYS:
            return int(v)
        if k in ("er",):
            return round(v, 4)
        if k.startswith(("beta", "sharpe", "sortino", "ir", "cspy", "cagg", "skew", "kurt", "calmar", "treynor")):
            return round(v, 2)
        if k in ("vs", "us", "dev", "em", "ctryw", "top10", "capCov") or k.startswith(("cm_", "sd", "dd", "te", "upc", "dnc", "mdd", "var", "cvar", "r2", "hi52", "lo52", "s50", "s200", "dg")):
            return round(v, 1)
        return round(v, 2)
    return v


def universe():
    S = load_json(OUT / "screener.json")
    if not S:
        raise SystemExit("no screener.json yet")
    return S, [r for r in S["rows"] if r[10] == "E"]


def full():
    t0 = time.time()
    S, etfs = universe()
    tick = [r[0] for r in etfs]
    if len(sys.argv) > 2:
        tick = tick[:int(sys.argv[2])]           # test runs: first N funds
    print(f"universe: {len(tick)} ETFs")
    bench = {}
    for b in BENCH:
        ser = history(b)
        bench[b] = mret(month_ends(ser, ser[-1][0])) if ser else {}
    ctx = {"prof": profiles(), "style": style_ref(S["rows"]), "bench": bench}
    print(f"reference data ready in {time.time() - t0:.0f}s")
    got = fmp.pmap(lambda t: one_full(t, ctx), tick, workers=16)
    rows = [o for o in got.values() if o]
    if ctx["style"]:
        M = ctx["style"]["M"]
        for o in rows:
            if o.get("vs") is not None:
                d = o["vs"] - M
                o["sty"] = "Value" if d >= STYLE_BAND else "Growth" if d <= -STYLE_BAND else "Blend"
    for t in ("VUG", "VTV", "VOO", "IWF", "IWD", "VB", "VO", "IJR", "VEA", "VWO", "SCHG", "SCHD"):
        o = got.get(t)
        if o:
            print("check", t, {k: o.get(k) for k in ("size", "sty", "vs", "wmed", "reg", "ac", "capCov", "sd3", "skew3", "kurt3")})
    out = {"at": now_iso(), "src": "FMP", "cols": FULL_COLS, "sectors": SECTORS,
           "ref": {"styleM": r2(ctx["style"]["M"]) if ctx["style"] else None, "band": STYLE_BAND,
                   "lbp": ctx["style"]["lbp"] if ctx["style"] else None, "mbp": ctx["style"]["mbp"] if ctx["style"] else None},
           "rows": [[rnd(k, o.get(k)) for k in FULL_COLS] for o in sorted(rows, key=lambda o: -(o.get("aum") or 0))]}
    save_json(OUT / "etf_screen.json", out)
    # the daily file gets the same numbers, so the two never disagree over a weekend (Dec 2026 audit: etf_perf.json
    # kept Thursday's returns while etf_screen.json had Friday's)
    save_json(OUT / "etf_perf.json", {"at": now_iso(), "src": "FMP", "cols": PERF_COLS,
                                      "rows": [[rnd(k, o.get(k)) for k in PERF_COLS] for o in rows if o.get("asOf")]})
    update_status("etfscreen", {"ok": True, "mode": "full", "n": len(rows), "secs": round(time.time() - t0), "adjfix": ADJFIX})
    print(f"etf_screen.json: {len(rows)} funds, {time.time() - t0:.0f}s")


STYLE_BAND = 4.0


def flows(S):
    """Estimated daily flow = AUM today - AUM yesterday x (price today / price yesterday). Keeps the last 21 days and a
    running total (with month-end snapshots) so 1W / 1M / 3M / 1Y totals can be read off."""
    log = load_json(OUT / "etf_flowlog.json", {}) or {}
    last = log.get("last") or {}
    today = {r[0]: (r[2], r[6]) for r in S["rows"] if r[10] == "E" and r[2] and r[6]}
    d = S["at"][:10]
    if last.get("d") == d:
        return
    days = log.get("days") or []          # [[date, {t: flow $M}]]
    cum = log.get("cum") or {}
    if last.get("v"):
        f = {}
        for t, (aum, px) in today.items():
            p = last["v"].get(t)
            if not p or not p[1]:
                continue
            ratio = px / p[1]
            if not 0.75 < ratio < 1.33:     # splits / bad prints
                continue
            fl = (aum - p[0] * ratio) / 1e6
            if abs(fl) > 0.5 * p[0] / 1e6 and p[0] > 50e6:     # implausible: more than half the fund in one day
                continue
            f[t] = round(fl, 1)
            cum[t] = round(cum.get(t, 0) + fl, 1)
        days.append([d, f])
    days = days[-21:]
    snaps = log.get("snaps") or []
    if not snaps or snaps[-1]["d"][:7] != d[:7]:
        snaps.append({"d": d, "cum": dict(cum)})
    snaps = snaps[-14:]
    save_json(OUT / "etf_flowlog.json", {"at": now_iso(), "start": log.get("start") or d, "last": {"d": d, "v": today},
                                          "days": days, "cum": cum, "snaps": snaps})


def daily():
    t0 = time.time()
    S, etfs = universe()
    tick = [r[0] for r in etfs]
    got = fmp.pmap(lambda t: short_perf(history(t, years=1.2)), tick, workers=16)
    rows = []
    for t, o in got.items():
        if o:
            o["t"] = t
            rows.append([rnd(k, o.get(k)) for k in PERF_COLS])
    save_json(OUT / "etf_perf.json", {"at": now_iso(), "src": "FMP", "cols": PERF_COLS, "rows": rows})
    try:
        flows(S)
    except Exception as e:  # noqa
        print("flows fail", e)
    update_status("etfperf", {"ok": True, "mode": "daily", "n": len(rows), "secs": round(time.time() - t0), "adjfix": ADJFIX})
    print(f"etf_perf.json: {len(rows)} funds, {time.time() - t0:.0f}s")


if __name__ == "__main__":
    MKT_RET.update(market_full())
    if not fmp.on():
        raise SystemExit("FMP_API_KEY missing")
    mode = (sys.argv[1] if len(sys.argv) > 1 else "daily").strip().lower()
    full() if mode == "full" else daily()
