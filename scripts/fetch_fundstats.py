"""Fund statistics computed from FMP data (replaces Yahoo's fund_data numbers).

  * Valuation of each fund's holdings: P/E, P/B, P/S, P/CF as weighted harmonic means (Morningstar's method:
    1 / sum(weight x earnings yield)), plus weighted / median market cap, ROE, net margin, dividend yield.
    Holdings = the full FMP holdings files the robot already keeps; ratios = FMP's all-company TTM bulk files.
  * Asset mix (stocks / bonds / cash / preferred / other) and bond issuer mix from the fund's latest SEC N-PORT
    filing (FMP funds/disclosure).
  * 3-year beta vs SPY from monthly total returns (FMP prices on file).
  * Forward P/E for stocks: price / next fiscal year's consensus EPS (FMP analyst estimates).
Merges into data/meta.json (fields: pe, pb, ps, pcf, wMcap, medMcap, roe, netMargin, hDivYield, statsCov, statsSrc,
assets, assetsSrc, assetsAsOf, fiIssuers, beta3y, betaSrc, fpe).
"""
import csv
import datetime as dt
import io
import time

import requests

import fmp
from common import DATA, load_json, save_json, safe_name, universe

ASSET = {"EC": "stockPosition", "EP": "preferredPosition", "DBT": "bondPosition", "LON": "bondPosition", "SN": "bondPosition",
         "ABS-MBS": "bondPosition", "ABS-ASBS": "bondPosition", "ABS-CBDO": "bondPosition", "ABS-O": "bondPosition", "STIV": "cashPosition"}
ISSUER = {"UST": "U.S. Treasury", "USGA": "U.S. agency", "USGSE": "U.S. agency (GSE)", "CORP": "Corporate", "MUN": "Municipal",
          "NUSS": "Non-U.S. government", "PF": "Private fund", "RF": "Registered fund", "OTHER": "Other"}


def bulk(path):
    r = requests.get(fmp.BASE + path, params={"apikey": fmp.KEY}, timeout=300)
    r.raise_for_status()
    out = {}
    for row in csv.DictReader(io.StringIO(r.text)):
        s = row.get("symbol")
        if s:
            out[s] = row
    return out


def num(v):
    try:
        x = float(v)
        return x if x == x else None
    except (TypeError, ValueError):
        return None


def valuation(hold, ratios, metrics):
    """hold: [{tk, w}] in % -> dict of fund-level stats over the covered stock weight.
    Each ratio is a weighted harmonic mean over the holdings that HAVE that ratio (its own coverage weight); a holding
    missing P/S must not count as zero sales yield, which would push the fund's P/S up."""
    acc = {k: 0.0 for k in ("ey", "by", "sy", "cy", "w", "wy", "wb", "ws", "wc", "dy", "roe", "wr", "nm", "mc", "mcw")}
    caps = []
    for h in hold:
        t, w = (h.get("tk") or "").upper(), (h.get("w") or 0) / 100
        r, m = ratios.get(t), metrics.get(t)
        if not r or w <= 0:
            continue
        pe, pb, ps, pcf = (num(r.get(k)) for k in ("priceToEarningsRatioTTM", "priceToBookRatioTTM", "priceToSalesRatioTTM", "priceToOperatingCashFlowRatioTTM"))
        if not pe and not pb:
            continue
        acc["w"] += w
        if pe:
            acc["ey"] += w / pe; acc["wy"] += w           # a loss-maker's negative earnings yield counts, as in the index
        if pb and pb > 0:
            acc["by"] += w / pb; acc["wb"] += w
        if ps and ps > 0:
            acc["sy"] += w / ps; acc["ws"] += w
        if pcf and pcf > 0:
            acc["cy"] += w / pcf; acc["wc"] += w
        acc["dy"] += w * (num(r.get("dividendYieldTTM")) or 0)
        acc["nm"] += w * (num(r.get("netProfitMarginTTM")) or 0)
        if m:
            roe = num(m.get("returnOnEquityTTM"))
            if roe is not None:
                acc["roe"] += w * roe; acc["wr"] += w
            mc = num(m.get("marketCap"))
            if mc and mc < 8e12:              # larger than any company on earth = a foreign-currency or bad value; skip it
                acc["mc"] += w * mc; acc["mcw"] += w; caps.append((mc, w))
    if acc["w"] < 0.5:       # under half the fund matched (bond fund, foreign listings): don't publish numbers
        return None
    W = acc["w"]
    med = None
    if caps:
        caps.sort(); half, run = sum(w for _, w in caps) / 2, 0
        for mc, w in caps:
            run += w
            if run >= half:
                med = mc; break
    inv = lambda y, cw: round(cw / y, 2) if y > 0 and cw > 0 else None
    return {"pe": inv(acc["ey"], acc["wy"]), "pb": inv(acc["by"], acc["wb"]), "ps": inv(acc["sy"], acc["ws"]), "pcf": inv(acc["cy"], acc["wc"]),
            "wMcap": round(acc["mc"] / acc["mcw"]) if acc["mcw"] else None, "medMcap": med,
            "roe": round(acc["roe"] / acc["wr"], 4) if acc["wr"] else None, "netMargin": round(acc["nm"] / W, 4), "hDivYield": round(acc["dy"] / W, 5),
            "statsCov": round(W * 100, 1), "statsSrc": "FMP holdings x TTM ratios"}


def nport(t):
    dates = fmp.get("funds/disclosure-dates", symbol=t) or []
    dates = sorted([(d["year"], d["quarter"], d["date"]) for d in dates if d.get("year")], reverse=True)
    for y, q, d in dates[:2]:
        rows = fmp.get("funds/disclosure", symbol=t, year=y, quarter=q) or []
        if not rows:
            continue
        mix, iss, tot, eq, cty = {}, {}, 0, {}, {}
        for r in rows:
            p = num(r.get("pctVal")) or 0
            if r.get("isCashCollateral") == "Y":
                continue
            k = ASSET.get(r.get("assetCat") or "", "otherPosition")
            mix[k] = mix.get(k, 0) + p; tot += p
            if r.get("invCountry") and k in ("stockPosition", "preferredPosition", "bondPosition"):
                cty[r["invCountry"]] = cty.get(r["invCountry"], 0) + p
            if k == "stockPosition" and r.get("symbol"):
                eq[r["symbol"]] = eq.get(r["symbol"], 0) + p
            if k == "bondPosition":
                ik = ISSUER.get(r.get("issuerCat") or "", "Other")
                iss[ik] = iss.get(ik, 0) + p
        if tot <= 0:
            continue
        cash = max(0.0, 100 - tot)        # N-PORT lists securities; what's left of net assets is cash & other
        mix["cashPosition"] = mix.get("cashPosition", 0) + cash
        s = sum(mix.values())
        mix = {k: round(v / s * 100, 2) for k, v in mix.items() if abs(v) > 0.005}
        bt = sum(iss.values())
        return {"assets": mix, "assetsSrc": "SEC N-PORT via FMP", "assetsAsOf": d,
                "fiIssuers": {k: round(v / bt * 100, 2) for k, v in sorted(iss.items(), key=lambda x: -x[1])} if bt > 0 and mix.get("bondPosition", 0) >= 1 else None,
                "_eq": [{"tk": k, "w": v} for k, v in eq.items()],
                "countriesNP": {k: round(v / sum(cty.values()) * 100, 2) for k, v in sorted(cty.items(), key=lambda x: -x[1]) if v > 0} if cty else None}
    return None


def monthly(s):
    out, last = {}, None
    for d, a in zip(s["d"], s["ac"]):
        out[d[:7]] = a
    ks = sorted(out)
    return {k: out[k] / out[p] - 1 for p, k in zip(ks, ks[1:]) if out[p]}


def beta3y(t, spy_m):
    s = load_json(DATA / "prices" / f"{safe_name(t)}.json", None)
    if not s or not s.get("ac"):
        return None
    m = monthly(s)
    ks = [k for k in sorted(m) if k in spy_m][-37:-1]     # 36 full months (drop the current partial month)
    if len(ks) < 30 or sum(1 for k in ks if m[k] != 0) < 30:   # too young (or flat pre-inception padding) for a 3-year beta
        return None
    x, y = [spy_m[k] for k in ks], [m[k] for k in ks]
    mx, my = sum(x) / len(x), sum(y) / len(y)
    var = sum((a - mx) ** 2 for a in x)
    return round(sum((a - mx) * (b - my) for a, b in zip(x, y)) / var, 3) if var else None


def ntm_eps(rows, today):
    """Next-twelve-months EPS from annual consensus: the rest of the fiscal year in progress plus the matching part of
    the next one (the usual forward P/E basis). The old code divided by the fiscal year in progress alone, so in
    December a calendar-year company's 'forward' P/E used EPS for the year just ending."""
    ests = sorted([(dt.date.fromisoformat(str(r.get("date"))[:10]), num(r.get("epsAvg"))) for r in rows
                   if r.get("date") and num(r.get("epsAvg")) is not None], key=lambda x: x[0])
    fut = [(d, e) for d, e in ests if d > today]
    if not fut:
        return None
    (d0, e0) = fut[0]
    left = min(1.0, max(0.0, (d0 - today).days / 365.25))      # share of the current fiscal year still ahead
    if left >= 0.999 or len(fut) < 2:
        return e0 if left >= 0.999 else None
    return left * e0 + (1 - left) * fut[1][1]


def fpe(t, price):
    rows = fmp.get("analyst-estimates", symbol=t, period="annual", limit=6) or []
    e = ntm_eps(rows, dt.date.today())
    if e and price and e > 0:
        return round(price / e, 2)
    return None


def main():
    if not fmp.on():
        print("no FMP key; skipping"); return
    t0 = time.time()
    meta = load_json(DATA / "meta.json", {}) or {}
    tickers = universe()
    funds = [t for t in tickers if (meta.get(t) or {}).get("type") in ("ETF", "MUTUALFUND")]
    ratios, metrics = {}, {}
    try:
        ratios, metrics = bulk("ratios-ttm-bulk"), bulk("key-metrics-ttm-bulk")
        print(f"bulk ratios: {len(ratios)} companies, {time.time() - t0:.0f}s")
    except Exception as e:  # noqa
        print("bulk ratios fail", e)
    np_, nport_eq = 0, {}
    for t, r in fmp.pmap(nport, funds, workers=4).items():
        if r:
            nport_eq[t] = r.pop("_eq", [])
            m = meta.setdefault(t, {})
            m.update({k: v for k, v in r.items() if v is not None})
            if r.get("fiIssuers") is None:
                m.pop("fiIssuers", None)
            np_ += 1
    print(f"N-PORT asset mix for {np_}/{len(funds)} funds")
    nv = 0
    for t in funds:
        m = meta.setdefault(t, {})
        for k in ("pe", "pb", "ps", "pcf", "wMcap", "medMcap", "roe", "netMargin", "hDivYield", "statsCov", "statsSrc"):
            m.pop(k, None)          # only FMP-computed valuation for funds (Yahoo's ETF "trailingPE" isn't a holdings P/E)
        if not ratios:
            continue
        h = load_json(DATA / "holdings" / safe_name(t) / "latest.json", None)
        hold = (h or {}).get("holdings") or nport_eq.get(t) or []
        v = valuation(hold, ratios, metrics) if hold else None
        if v:
            m.update(v); nv += 1
    print(f"valuation stats for {nv}/{len(funds)} funds")
    spy = load_json(DATA / "prices" / "SPY.json", None)
    nb = 0
    if spy:
        spy_m = monthly(spy)
        for t in tickers:
            if t.startswith("^") or "=" in t:
                continue
            b = beta3y(t, spy_m)
            if b is None:
                meta.get(t, {}).pop("beta3y", None); meta.get(t, {}).pop("betaSrc", None)
            else:
                meta.setdefault(t, {}).update({"beta3y": b, "betaSrc": "36 monthly total returns vs SPY (FMP prices)"}); nb += 1
    print(f"3Y beta for {nb} tickers")
    for t in [t for t in tickers if (meta.get(t) or {}).get("type") == "EQUITY"]:
        try:
            s = load_json(DATA / "prices" / f"{safe_name(t)}.json", None)
            f = fpe(t, s["c"][-1] if s else None)
            if f:
                meta[t]["fpe"] = f
        except Exception as e:  # noqa
            print("fpe fail", t, e)
    save_json(DATA / "meta.json", meta)
    print(f"fund stats done in {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
