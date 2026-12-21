"""Market-wide datasets from FMP (needs FMP_API_KEY).

  fast (every 15 min, with the intraday job):
    data/market/pulse.json      top gainers / losers / most active, today's sector moves,
                                commodities, currencies, crypto and world indexes
  daily:
    data/market/sectors.json    sector + industry performance (latest day and 1-year daily history), sector / industry P/E
    data/macro/econ.json        US economic indicators (GDP, CPI, jobs, claims, housing, sentiment, rates ...) + equity risk premium
    data/market/indexes.json    S&P 500 / Nasdaq-100 / Dow members and S&P 500 change history
    data/market/screener.json   every US stock (>$300M), ETF and mutual fund with size, sector, beta, price, dividend
    data/market/smart.json      latest Congress trades, insider trades and 13F filings
Usage: fetch_market.py fast | daily
"""
import datetime as dt
import json
import sys

import fmp
from common import DATA, load_json, save_json, now_iso, update_status

MOVER_KEYS = ["symbol", "name", "price", "change", "changesPercentage", "exchange"]
FX = ["EURUSD", "GBPUSD", "USDJPY", "USDCHF", "USDCAD", "AUDUSD", "NZDUSD", "USDCNY", "USDMXN", "USDINR", "USDKRW", "USDBRL", "EURJPY", "EURGBP"]
CRYPTO = ["BTCUSD", "ETHUSD", "SOLUSD", "XRPUSD", "BNBUSD", "DOGEUSD", "ADAUSD", "AVAXUSD", "LINKUSD", "LTCUSD", "DOTUSD", "BCHUSD"]
INDEXES = [("^GSPC", "Americas"), ("^DJI", "Americas"), ("^IXIC", "Americas"), ("^NDX", "Americas"), ("^RUT", "Americas"), ("^VIX", "Americas"),
           ("^GSPTSE", "Americas"), ("^BVSP", "Americas"), ("^MXX", "Americas"),
           ("^FTSE", "Europe"), ("^GDAXI", "Europe"), ("^FCHI", "Europe"), ("^STOXX50E", "Europe"), ("^IBEX", "Europe"), ("^FTSEMIB", "Europe"), ("^SSMI", "Europe"),
           ("^N225", "Asia-Pacific"), ("^HSI", "Asia-Pacific"), ("000001.SS", "Asia-Pacific"), ("^KS11", "Asia-Pacific"), ("^TWII", "Asia-Pacific"),
           ("^BSESN", "Asia-Pacific"), ("^NSEI", "Asia-Pacific"), ("^AXJO", "Asia-Pacific"), ("^STI", "Asia-Pacific")]
QKEYS = ["symbol", "name", "price", "change", "changePercentage", "previousClose", "dayLow", "dayHigh", "yearLow", "yearHigh", "priceAvg50", "priceAvg200", "timestamp"]
ECON = [  # FMP name, label, unit, group
    ("GDP", "GDP (nominal)", "$bn", "Growth"), ("realGDP", "Real GDP", "$bn", "Growth"), ("realGDPPerCapita", "Real GDP per person", "$", "Growth"),
    ("industrialProductionTotalIndex", "Industrial production", "index", "Growth"), ("durableGoods", "Durable goods orders", "$m", "Growth"),
    ("retailSales", "Retail sales", "$m", "Consumer"), ("consumerSentiment", "Consumer sentiment (UMich)", "index", "Consumer"),
    ("totalVehicleSales", "Vehicle sales", "m units", "Consumer"), ("retailMoneyFunds", "Retail money funds", "$bn", "Consumer"),
    ("unemploymentRate", "Unemployment rate", "%", "Jobs"), ("totalNonfarmPayroll", "Nonfarm payrolls", "thousands", "Jobs"), ("initialClaims", "Initial jobless claims", "claims", "Jobs"),
    ("CPI", "CPI", "index", "Inflation"), ("inflationRate", "10-year breakeven inflation (market-implied)", "%", "Inflation"),
    ("federalFunds", "Fed funds rate", "%", "Rates"), ("30YearFixedRateMortgageAverage", "30-yr mortgage", "%", "Rates"),
    ("15YearFixedRateMortgageAverage", "15-yr mortgage", "%", "Rates"), ("3MonthOr90DayRatesAndYieldsCertificatesOfDeposit", "3-month CD rate", "%", "Rates"),
    ("commercialBankInterestRateOnCreditCardPlansAllAccounts", "Credit card rate", "%", "Rates"),
    ("newPrivatelyOwnedHousingUnitsStartedTotalUnits", "Housing starts", "thousands", "Housing"),
    ("smoothedUSRecessionProbabilities", "Recession probability", "%", "Risk"),
]


def pick(d, keys):
    return {k: d.get(k) for k in keys if d.get(k) is not None}


def quotes(symbols):
    """batch-quote, falling back to one call per symbol for any the batch skipped."""
    got = {}
    for i in range(0, len(symbols), 100):
        try:
            for q in fmp.get("batch-quote", symbols=",".join(symbols[i:i + 100])) or []:
                if q.get("symbol") and q.get("price") is not None:
                    got[q["symbol"]] = pick(q, QKEYS)
        except Exception as e:  # noqa
            print("batch-quote fail", e)
    miss = [s for s in symbols if s not in got]
    for s, q in fmp.pmap(lambda s: fmp.one("quote", symbol=s), miss).items():
        if q and q.get("price") is not None:
            got[s] = pick(q, QKEYS)
    return got


def last_trading_snapshot(path):
    """Snapshot endpoints take a date; walk back from today to the latest day with data."""
    d = dt.date.today()
    for _ in range(7):
        rows = fmp.get(path, date=d.isoformat()) or []
        if rows:
            return d.isoformat(), rows
        d -= dt.timedelta(days=1)
    return None, []


def fast():
    out = {"at": now_iso(), "src": "FMP"}
    for k, ep in (("gainers", "biggest-gainers"), ("losers", "biggest-losers"), ("actives", "most-actives")):
        try:
            out[k] = [pick(r, MOVER_KEYS) for r in (fmp.get(ep) or [])]
        except Exception as e:  # noqa
            print(ep, "fail", e)
    try:
        d, rows = last_trading_snapshot("sector-performance-snapshot")
        out["sectorsDate"] = d
        out["sectors"] = sorted([{"sector": r["sector"], "chg": r.get("averageChange"), "exch": r.get("exchange")} for r in rows if r.get("sector")], key=lambda r: -(r["chg"] or 0))
    except Exception as e:  # noqa
        print("sector snapshot fail", e)
    try:
        names = {r["symbol"]: r.get("name") for r in (fmp.get("commodities-list") or []) if r.get("symbol")}
        q = quotes(sorted(names))
        out["commodities"] = [{**q[s], "name": q[s].get("name") or names[s]} for s in sorted(q, key=lambda s: names.get(s) or s)]
    except Exception as e:  # noqa
        print("commodities fail", e)
    q = quotes(FX + CRYPTO + [s for s, _ in INDEXES])
    out["fx"] = [q[s] for s in FX if s in q]
    out["crypto"] = [q[s] for s in CRYPTO if s in q]
    out["indexes"] = [{**q[s], "region": r} for s, r in INDEXES if s in q]
    save_json(DATA / "market" / "pulse.json", out)
    n = {k: len(out.get(k) or []) for k in ("gainers", "losers", "actives", "sectors", "commodities", "fx", "crypto", "indexes")}
    update_status("pulse", {"ok": sum(n.values()), **n})
    print("pulse:", n)


def sectors():
    out = {"at": now_iso(), "src": "FMP"}
    d, rows = last_trading_snapshot("sector-performance-snapshot")
    out["date"] = d
    out["snapshot"] = [{"sector": r["sector"], "chg": r.get("averageChange")} for r in rows if r.get("sector")]
    _, rows = last_trading_snapshot("industry-performance-snapshot")
    out["industries"] = sorted([{"industry": r["industry"], "chg": r.get("averageChange")} for r in rows if r.get("industry")], key=lambda r: -(r["chg"] or 0))
    for k, ep, f in (("pe", "sector-pe-snapshot", "sector"), ("industryPe", "industry-pe-snapshot", "industry")):
        try:
            _, rows = last_trading_snapshot(ep)
            out[k] = {r[f]: r.get("pe") for r in rows if r.get(f)}
        except Exception as e:  # noqa
            print(ep, "fail", e)
    start = (dt.date.today() - dt.timedelta(days=380)).isoformat()
    def hist(sec):
        rows = fmp.get("historical-sector-performance", sector=sec, **{"from": start}) or []
        return sorted([[r["date"][:10], r.get("averageChange")] for r in rows if r.get("date") and r.get("averageChange") is not None])
    out["hist"] = {k: v for k, v in fmp.pmap(hist, [r["sector"] for r in out["snapshot"]]).items() if v}
    save_json(DATA / "market" / "sectors.json", out)
    print(f"sectors: {len(out['snapshot'])} sectors, {len(out['industries'])} industries, {len(out['hist'])} histories")


def econ():
    f = DATA / "macro" / "econ.json"
    old = load_json(f, {}) or {}
    series = old.get("series") or {}
    today = dt.date.today()
    def one(name):
        have = series.get(name) or {}
        start = (dt.date.fromisoformat(have["d"][-1]) - dt.timedelta(days=400)) if have.get("d") and len(have["d"]) > 20 else dt.date(1995, 1, 1)
        rows = fmp.ranged("economic-indicators", start, today, name=name)
        pts = {r["date"][:10]: r["value"] for r in rows if r.get("date") and r.get("value") is not None}
        for d, v in zip(have.get("d", []), have.get("v", [])):
            pts.setdefault(d, v)
        ds = sorted(pts)
        return {"d": ds, "v": [pts[d] for d in ds]}
    got = fmp.pmap(one, [e[0] for e in ECON], workers=6)
    for (name, label, unit, grp) in ECON:
        s = got.get(name)
        if s and s["d"]:
            series[name] = {**s, "label": label, "unit": unit, "grp": grp}
    out = {"at": now_iso(), "src": "FMP", "series": series}
    try:
        us = [r for r in (fmp.get("market-risk-premium") or []) if r.get("country") == "United States"]
        if us:
            out["erp"] = us[0]
    except Exception as e:  # noqa
        print("risk premium fail", e)
    save_json(f, out)
    print("econ:", {k: len(v["d"]) for k, v in series.items()})


def indexes():
    out = {"at": now_iso(), "src": "FMP"}
    for k, ep in (("sp500", "sp500-constituent"), ("nasdaq100", "nasdaq-constituent"), ("dow30", "dowjones-constituent")):
        try:
            out[k] = sorted([[r["symbol"], r.get("name"), r.get("sector"), r.get("subSector"), r.get("dateFirstAdded"), r.get("headQuarter")]
                             for r in (fmp.get(ep) or []) if r.get("symbol")])
        except Exception as e:  # noqa
            print(ep, "fail", e)
    try:
        rows = fmp.get("historical-sp500-constituent") or []
        out["sp500Changes"] = sorted([pick(r, ["date", "addedTicker", "addedSecurity", "removedTicker", "removedSecurity", "reason"]) for r in rows if r.get("date")],
                                     key=lambda r: r["date"], reverse=True)[:400]
    except Exception as e:  # noqa
        print("sp500 history fail", e)
    save_json(DATA / "market" / "indexes.json", out)
    print("indexes:", {k: len(v) for k, v in out.items() if isinstance(v, list)})


US_EX = {"NYSE", "NASDAQ", "AMEX", "CBOE", "BATS", "NYSEARCA"}   # many ETFs (ARK, T. Rowe, …) list on Cboe


def screener():
    cols = ["t", "nm", "mcap", "sector", "industry", "beta", "px", "div", "avgVol", "ex", "type", "country"]
    rows, seen = [], set()
    for typ, params in (("S", {"isEtf": "false", "isFund": "false", "marketCapMoreThan": 300_000_000}),
                        ("E", {"isEtf": "true"}), ("E", {"isEtf": "true", "exchange": "CBOE"}), ("E", {"isEtf": "true", "exchange": "BATS"}),
                        ("F", {"isFund": "true"})):
        try:
            got = fmp.get("company-screener", isActivelyTrading="true", limit=10000, **params) or []
        except Exception as e:  # noqa
            print("screener fail", typ, e); continue
        n = 0
        for r in got:
            t = r.get("symbol")
            if not t or t in seen or r.get("exchangeShortName") not in US_EX:
                continue
            seen.add(t); n += 1
            rows.append([t, r.get("companyName"), r.get("marketCap"), r.get("sector"), r.get("industry"), r.get("beta"), r.get("price"),
                         r.get("lastAnnualDividend"), r.get("avgVolume"), r.get("exchangeShortName"), typ, r.get("country")])
        print(f"screener {typ}: {n}")
    if rows:
        save_json(DATA / "market" / "screener.json", {"at": now_iso(), "src": "FMP", "cols": cols, "rows": rows})


def smart():
    out = {"at": now_iso(), "src": "FMP"}
    for k, ep, keys in (("senate", "senate-latest", ["symbol", "transactionDate", "disclosureDate", "firstName", "lastName", "office", "owner", "type", "amount", "assetType", "assetDescription", "link"]),
                        ("house", "house-latest", ["symbol", "transactionDate", "disclosureDate", "firstName", "lastName", "office", "district", "owner", "type", "amount", "assetType", "assetDescription", "link"]),
                        ("insiders", "insider-trading/latest", ["symbol", "transactionDate", "filingDate", "reportingName", "typeOfOwner", "transactionType", "acquisitionOrDisposition", "securitiesTransacted", "price", "securitiesOwned", "url"]),
                        ("filings13f", "institutional-ownership/latest", ["cik", "name", "date", "filingDate", "formType", "link"])):
        rows, seen = [], set()
        for page in range(8):                      # up to ~1,000 of the latest rows per feed
            try:
                got = fmp.get(ep, page=page, limit=250) or []
            except Exception as e:  # noqa
                print(ep, "fail", e); break
            new = [r for r in got if json.dumps(r, sort_keys=True) not in seen]
            if not new:
                break
            for r in new:
                seen.add(json.dumps(r, sort_keys=True)); rows.append(pick(r, keys))
            if len(rows) >= 1000 or len(got) < 100:
                break
        out[k] = rows[:1000]
    save_json(DATA / "market" / "smart.json", out)
    print("smart:", {k: len(v) for k, v in out.items() if isinstance(v, list)})


def _shift(d, months=0, days=0):
    import calendar
    if days:
        return d - dt.timedelta(days=days)
    m = d.year * 12 + d.month - 1 - months
    y, mo = divmod(m, 12)
    return dt.date(y, mo + 1, min(d.day, calendar.monthrange(y, mo + 1)[1]))


def base_closes(rows):
    """rows oldest-first [(date, close)] -> {last, asOf, w1, m1, m3, m6, ytd, y1, y3, y5, y10}: the close each period starts from
    (same calendar rules as the app: the close on or before the same date one week / month / year earlier; YTD = last close of the prior year)."""
    if not rows:
        return None
    ds = [r[0] for r in rows]
    import bisect
    def on_or_before(day):
        i = bisect.bisect_right(ds, day.isoformat()) - 1
        return rows[i][1] if i >= 0 else None
    last_d = dt.date.fromisoformat(ds[-1])
    out = {"last": rows[-1][1], "asOf": ds[-1]}
    for k, (mo, dy) in {"w1": (0, 7), "m1": (1, 0), "m3": (3, 0), "m6": (6, 0), "y1": (12, 0), "y3": (36, 0), "y5": (60, 0), "y10": (120, 0)}.items():
        day = _shift(last_d, mo, dy)
        if ds[0] <= day.isoformat():
            out[k] = on_or_before(day)
    ytd = dt.date(last_d.year - 1, 12, 31)
    if ds[0] <= ytd.isoformat():
        out["ytd"] = on_or_before(ytd)
    return out


def returns():
    """Starting closes for 1W…10Y returns of everything on the Market pulse page (world indexes, commodities, FX, crypto)."""
    pulse = load_json(DATA / "market" / "pulse.json", {}) or {}
    syms = sorted({x["symbol"] for k in ("indexes", "commodities", "fx", "crypto") for x in (pulse.get(k) or []) if x.get("symbol")} | {s for s, _ in INDEXES} | set(FX) | set(CRYPTO))
    start = (dt.date.today() - dt.timedelta(days=366 * 10 + 20)).isoformat()
    def one(sym):
        rows = fmp.get("historical-price-eod/light", symbol=sym, **{"from": start}) or []
        rows = sorted([(r["date"][:10], r["price"]) for r in rows if r.get("date") and r.get("price")])
        return base_closes(rows)
    got = {k: v for k, v in fmp.pmap(one, syms).items() if v}
    save_json(DATA / "market" / "returns.json", {"at": now_iso(), "src": "FMP", "base": got})
    print(f"returns: {len(got)}/{len(syms)} symbols")


# Well-known 13F filers (SEC CIKs). The robot builds a full profile for each; any other filer can be opened live in the app.
MANAGERS = [("0001067983", "Berkshire Hathaway (Buffett)"), ("0001649339", "Scion (Michael Burry)"), ("0001336528", "Pershing Square (Ackman)"),
            ("0001350694", "Bridgewater (Dalio)"), ("0001037389", "Renaissance Technologies"), ("0001061768", "Baupost (Klarman)"),
            ("0001656456", "Appaloosa (Tepper)"), ("0001167483", "Tiger Global"), ("0000921669", "Icahn"), ("0001040273", "Third Point (Loeb)"),
            ("0001079114", "Greenlight (Einhorn)"), ("0001536411", "Duquesne (Druckenmiller)"), ("0001697748", "ARK (Cathie Wood)"),
            ("0001135730", "Coatue"), ("0001061165", "Lone Pine"), ("0001103804", "Viking Global"), ("0001791786", "Elliott"),
            ("0001166559", "Gates Foundation Trust"), ("0000850529", "Fisher Investments"), ("0001423053", "Citadel")]


def manager(cik, label=None, top=150):
    """One 13F filer: latest quarter's positions vs. the prior quarter, industry mix, and the quarterly history FMP computes."""
    dates = fmp.get("institutional-ownership/dates", cik=cik) or []
    dates = sorted([(r["year"], r["quarter"], r["date"]) for r in dates if r.get("year")], reverse=True)
    if not dates:
        return None
    def extract(y, q):
        rows, seen = [], set()
        for page in range(12):
            got = fmp.get("institutional-ownership/extract", cik=cik, year=y, quarter=q, page=page) or []
            new = [r for r in got if (r.get("securityCusip"), r.get("putCallShare"), r.get("shares")) not in seen]
            if not new:
                break
            for r in new:
                seen.add((r.get("securityCusip"), r.get("putCallShare"), r.get("shares")))
            rows += new
            if len(got) < 100:
                break
        agg = {}
        for r in rows:
            k = (r.get("securityCusip") or r.get("nameOfIssuer"), r.get("putCallShare") or "")
            a = agg.setdefault(k, {"t": r.get("symbol") or "", "nm": r.get("nameOfIssuer") or "", "pc": r.get("putCallShare") or "", "sh": 0, "v": 0})
            a["sh"] += r.get("shares") or 0; a["v"] += r.get("value") or 0
        return agg, (rows[0] if rows else {})
    (y, q, d), prev = dates[0], (dates[1] if len(dates) > 1 else None)
    cur, head = extract(y, q)
    old = extract(prev[0], prev[1])[0] if prev else {}
    tot = sum(a["v"] for a in cur.values()) or 1
    hold = []
    for k, a in cur.items():
        o = old.get(k)
        st = "NEW" if not o else "ADD" if a["sh"] > o["sh"] * 1.001 else "TRIM" if a["sh"] < o["sh"] * 0.999 else "SAME"
        hold.append({**a, "w": round(a["v"] / tot * 100, 3), "psh": o["sh"] if o else 0, "pv": o["v"] if o else 0, "st": st})
    hold.sort(key=lambda h: -h["v"])
    sold = sorted([{**o, "st": "SOLD"} for k, o in old.items() if k not in cur], key=lambda h: -h["v"])
    perf = []
    for r in (fmp.get("institutional-ownership/holder-performance-summary", cik=cik) or [])[:24]:
        perf.append({k2: r.get(k1) for k1, k2 in (("date", "d"), ("marketValue", "mv"), ("portfolioSize", "n"), ("securitiesAdded", "added"), ("securitiesRemoved", "removed"),
                                                   ("turnover", "turn"), ("performancePercentage", "perf"), ("averageHoldingPeriod", "hold"), ("averageHoldingPeriodTop10", "hold10"),
                                                   ("investorName", "name"))})
    ind = [{"ind": r.get("industryTitle"), "w": r.get("weight"), "lw": r.get("lastWeight")} for r in (fmp.get("institutional-ownership/holder-industry-breakdown", cik=cik, year=y, quarter=q) or [])]
    name = (perf[0].get("name") if perf else None) or label or cik
    return {"cik": cik, "label": label or name, "name": name, "q": d, "prevQ": prev[2] if prev else None, "filingDate": head.get("filingDate"), "link": head.get("link"),
            "total": tot, "n": len(cur), "holdings": hold[:top], "sold": sold[:60], "perf": perf, "ind": sorted(ind, key=lambda r: -(r["w"] or 0))[:25],
            "counts": {s: sum(1 for h in hold if h["st"] == s) for s in ("NEW", "ADD", "TRIM", "SAME")} | {"SOLD": len(sold)}}


def managers():
    got = fmp.pmap(lambda m: manager(m[0], m[1]), MANAGERS, workers=5)
    out = [v for v in got.values() if v]
    save_json(DATA / "market" / "managers.json", {"at": now_iso(), "src": "FMP", "managers": sorted(out, key=lambda m: -m["total"])})
    print("managers:", [(m["label"], m["name"], m["n"], m["q"]) for m in out])


def smart_heat():
    import smart_heat as sh
    sh.build(fmp)


def daily():
    done = {}
    for name, fn in (("returns", returns), ("sectors", sectors), ("econ", econ), ("indexes", indexes), ("screener", screener), ("smart", smart), ("smart_heat", smart_heat), ("managers", managers)):
        try:
            fn(); done[name] = True
        except Exception as e:  # noqa
            print(f"{name} fail: {e}"); done[name] = False
    update_status("market", {"ok": sum(done.values()), **done})


if __name__ == "__main__":
    if not fmp.on():
        print("no FMP key; skipping"); sys.exit(0)
    (fast if "fast" in sys.argv[1:] else daily)()
