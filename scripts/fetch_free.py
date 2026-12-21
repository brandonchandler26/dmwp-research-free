"""Free-edition market datasets (no FMP key needed). Each user's robot fetches these with their own access.

  data/macro/econ.json      U.S. economic indicators from FRED's public CSV downloads (public data, no key)
  data/market/pulse.json    world indexes, futures/commodities, currencies, crypto, sector moves (Yahoo Finance)
  data/market/returns.json  starting closes for 1W…10Y returns of everything on the pulse (Yahoo Finance)
  data/market/holidays.json NYSE holidays and early closes from the exchange's standing rules
Usage: fetch_free.py            (skips itself when an FMP key is set: the full edition builds these from FMP)
"""
import datetime as dt
import io

import requests

import fmp
import free_shim as fs
from common import DATA, save_json, now_iso, update_status
from fetch_market import base_closes, INDEXES

ECON = [  # FRED series, our key (same keys as the FMP edition so the Economy page reads either), label, unit, group
    ("GDP", "GDP", "GDP (nominal)", "$bn", "Growth"), ("GDPC1", "realGDP", "Real GDP", "$bn", "Growth"),
    ("A939RX0Q048SBEA", "realGDPPerCapita", "Real GDP per person", "$", "Growth"), ("INDPRO", "industrialProductionTotalIndex", "Industrial production", "index", "Growth"),
    ("DGORDER", "durableGoods", "Durable goods orders", "$m", "Growth"), ("RSAFS", "retailSales", "Retail sales", "$m", "Consumer"),
    ("UMCSENT", "consumerSentiment", "Consumer sentiment (UMich)", "index", "Consumer"), ("TOTALSA", "totalVehicleSales", "Vehicle sales", "m units", "Consumer"),
    ("WRMFNS", "retailMoneyFunds", "Retail money funds", "$bn", "Consumer"), ("UNRATE", "unemploymentRate", "Unemployment rate", "%", "Jobs"),
    ("PAYEMS", "totalNonfarmPayroll", "Nonfarm payrolls", "thousands", "Jobs"), ("ICSA", "initialClaims", "Initial jobless claims", "claims", "Jobs"),
    ("CPIAUCSL", "CPI", "CPI", "index", "Inflation"), ("T10YIE", "inflationRate", "10-year breakeven inflation (market-implied)", "%", "Inflation"), ("PCEPILFE", "corePCE", "Core PCE price index", "index", "Inflation"),
    ("FEDFUNDS", "federalFunds", "Fed funds rate", "%", "Rates"), ("MORTGAGE30US", "30YearFixedRateMortgageAverage", "30-yr mortgage", "%", "Rates"),
    ("MORTGAGE15US", "15YearFixedRateMortgageAverage", "15-yr mortgage", "%", "Rates"), ("TERMCBCCALLNS", "commercialBankInterestRateOnCreditCardPlansAllAccounts", "Credit card rate", "%", "Rates"),
    ("HOUST", "newPrivatelyOwnedHousingUnitsStartedTotalUnits", "Housing starts", "thousands", "Housing"), ("CSUSHPINSA", "caseShiller", "Home prices (Case-Shiller)", "index", "Housing"),
    ("RECPROUSM156N", "smoothedUSRecessionProbabilities", "Recession probability", "%", "Risk"), ("BAMLH0A0HYM2", "hySpread", "High-yield credit spread", "%", "Risk"),
    ("T10Y2Y", "curve10y2y", "10Y − 2Y Treasury spread", "%", "Risk"), ("VIXCLS", "vix", "VIX", "index", "Risk"),
]
COMMOD = [("CL=F", "Crude Oil"), ("BZ=F", "Brent Crude Oil"), ("NG=F", "Natural Gas"), ("RB=F", "Gasoline RBOB"), ("HO=F", "Heating Oil"),
          ("GC=F", "Gold"), ("SI=F", "Silver"), ("HG=F", "Copper"), ("PL=F", "Platinum"), ("PA=F", "Palladium"),
          ("ZC=F", "Corn Futures"), ("ZS=F", "Soybean Futures"), ("ZW=F", "Wheat Futures"), ("KC=F", "Coffee"), ("CC=F", "Cocoa"), ("SB=F", "Sugar"), ("CT=F", "Cotton"),
          ("LE=F", "Live Cattle"), ("HE=F", "Lean Hogs"), ("ES=F", "S&P 500 E-Mini"), ("NQ=F", "Nasdaq 100 E-Mini"), ("YM=F", "Dow E-Mini"), ("RTY=F", "Russell 2000 E-Mini"),
          ("ZT=F", "2-Year T-Note Futures"), ("ZF=F", "5-Year T-Note Futures"), ("ZN=F", "10-Year T-Note Futures"), ("ZB=F", "30-Year T-Bond Futures"), ("DX-Y.NYB", "U.S. Dollar Index")]
FX = [("EURUSD=X", "EURUSD", "EUR/USD"), ("GBPUSD=X", "GBPUSD", "GBP/USD"), ("JPY=X", "USDJPY", "USD/JPY"), ("CHF=X", "USDCHF", "USD/CHF"), ("CAD=X", "USDCAD", "USD/CAD"),
      ("AUDUSD=X", "AUDUSD", "AUD/USD"), ("CNY=X", "USDCNY", "USD/CNY"), ("MXN=X", "USDMXN", "USD/MXN"), ("INR=X", "USDINR", "USD/INR")]
CRYPTO = [("BTC-USD", "BTCUSD", "Bitcoin USD"), ("ETH-USD", "ETHUSD", "Ethereum USD"), ("SOL-USD", "SOLUSD", "Solana USD"), ("XRP-USD", "XRPUSD", "XRP USD"), ("DOGE-USD", "DOGEUSD", "Dogecoin USD")]
SECTOR_ETF = [("XLK", "Technology"), ("XLF", "Financial Services"), ("XLV", "Healthcare"), ("XLY", "Consumer Cyclical"), ("XLP", "Consumer Defensive"), ("XLE", "Energy"),
              ("XLI", "Industrials"), ("XLB", "Basic Materials"), ("XLU", "Utilities"), ("XLRE", "Real Estate"), ("XLC", "Communication Services")]
NAMES = {"^GSPC": "S&P 500", "^DJI": "Dow Jones Industrial Average", "^IXIC": "Nasdaq Composite", "^NDX": "Nasdaq-100", "^RUT": "Russell 2000", "^VIX": "CBOE Volatility Index",
         "^GSPTSE": "S&P/TSX Composite", "^BVSP": "Bovespa", "^MXX": "IPC Mexico", "^FTSE": "FTSE 100", "^GDAXI": "DAX", "^FCHI": "CAC 40", "^STOXX50E": "Euro Stoxx 50",
         "^IBEX": "IBEX 35", "^FTSEMIB": "FTSE MIB", "^SSMI": "SMI", "^N225": "Nikkei 225", "^HSI": "Hang Seng", "000001.SS": "Shanghai Composite", "^KS11": "KOSPI",
         "^TWII": "Taiwan Weighted", "^BSESN": "BSE Sensex", "^NSEI": "Nifty 50", "^AXJO": "S&P/ASX 200", "^STI": "Straits Times"}
YIDX = {"^FTSEMIB": "FTSEMIB.MI"}


def fred(series_id, start):
    r = requests.get("https://fred.stlouisfed.org/graph/fredgraph.csv", params={"id": series_id, "cosd": start}, timeout=60)
    r.raise_for_status()
    d, v = [], []
    for line in r.text.splitlines()[1:]:
        a, _, b = line.partition(",")
        try:
            v.append(round(float(b), 4)); d.append(a)
        except ValueError:
            pass
    return d, v


def econ():
    start = (dt.date.today() - dt.timedelta(days=365 * 30)).isoformat()
    S = {}
    def one(x):
        sid, key, lab, unit, grp = x
        d, v = fred(sid, start)
        return key, ({"d": d, "v": v, "label": lab, "unit": unit, "grp": grp, "src": "FRED " + sid} if len(v) > 3 else None)
    for k, v in fmp.pmap(lambda x: one(x)[1], ECON, workers=6).items():
        if v:
            S[k[1]] = v
    save_json(DATA / "macro" / "econ.json", {"at": now_iso(), "src": "FRED (Federal Reserve Bank of St. Louis)", "series": S})
    print(f"econ: {len(S)}/{len(ECON)} series")
    return len(S)


def quote_row(ysym, sym, name, extra=None):
    rows = fs._eod(ysym, (dt.date.today() - dt.timedelta(days=380)).isoformat())
    if len(rows) < 2:
        return None, None
    c = [r["close"] for r in rows]
    last, prev = c[-1], c[-2]
    row = {"symbol": sym, "name": name, "price": last, "change": round(last - prev, 6), "changePercentage": round((last / prev - 1) * 100, 5), "previousClose": prev,
           "dayLow": rows[-1]["low"], "dayHigh": rows[-1]["high"], "yearLow": min(r["low"] or r["close"] for r in rows[-252:]), "yearHigh": max(r["high"] or r["close"] for r in rows[-252:]),
           "priceAvg50": round(sum(c[-50:]) / min(50, len(c)), 4), "priceAvg200": round(sum(c[-200:]) / min(200, len(c)), 4),
           "asOf": rows[-1]["date"], "timestamp": int(dt.datetime.fromisoformat(rows[-1]["date"] + "T21:00:00").timestamp()), **(extra or {})}
    return row, rows


def pulse():
    out = {"at": now_iso(), "src": "Yahoo Finance (free edition)", "indexes": [], "commodities": [], "fx": [], "crypto": [], "sectors": [], "gainers": [], "losers": [], "actives": []}
    base = {}
    start10 = (dt.date.today() - dt.timedelta(days=366 * 10 + 20)).isoformat()
    def hist(ysym):
        rows = fs._eod(ysym, start10)
        return base_closes([(r["date"], r["close"]) for r in rows]) if rows else None
    # jobs are dict keys in pmap, so every field has to be hashable (a dict here made the whole pulse fail until Dec 21, 2026)
    jobs = [("indexes", YIDX.get(s, s), s, NAMES.get(s, s), reg) for s, reg in INDEXES] + \
           [("commodities", y, y, n, None) for y, n in COMMOD] + [("fx", y, s, n, None) for y, s, n in FX] + [("crypto", y, s, n, None) for y, s, n in CRYPTO]
    got = fmp.pmap(lambda j: quote_row(j[1], j[2], j[3], {"region": j[4]} if j[4] else None)[0], jobs, workers=8)
    for j in jobs:
        r = got.get(j)
        if r:
            out[j[0]].append(r)
    bases = fmp.pmap(lambda j: hist(j[1]), jobs, workers=8)
    for j in jobs:
        if bases.get(j):
            base[j[2]] = bases[j]
    sec = fmp.pmap(lambda x: quote_row(x[0], x[0], x[1])[0], SECTOR_ETF, workers=6)
    out["sectors"] = [{"sector": n, "chg": round(sec[(t, n)]["changePercentage"], 4), "etf": t} for t, n in SECTOR_ETF if sec.get((t, n))]
    # the date of the moves themselves: the morning run still shows the prior session
    out["sectorsDate"] = max([r["asOf"] for r in sec.values() if r] or [None], key=lambda x: x or "")
    # movers: Yahoo's predefined screens (best effort)
    try:
        import yfinance as yf
        for key, scr in (("gainers", "day_gainers"), ("losers", "day_losers"), ("actives", "most_actives")):
            q = yf.screen(scr, count=25) or {}
            out[key] = [{"symbol": x.get("symbol"), "name": x.get("shortName") or x.get("longName"), "price": x.get("regularMarketPrice"), "change": x.get("regularMarketChange"),
                         "changesPercentage": x.get("regularMarketChangePercent"), "exchange": x.get("fullExchangeName")} for x in (q.get("quotes") or [])]
    except Exception as e:  # noqa
        print("movers skipped:", str(e)[:100])
    save_json(DATA / "market" / "pulse.json", out)
    save_json(DATA / "market" / "returns.json", {"at": now_iso(), "src": "Yahoo Finance (free edition)", "base": base})
    print(f"pulse: {sum(len(out[k]) for k in ('indexes', 'commodities', 'fx', 'crypto'))} quotes, {len(base)} return bases")
    return out


def holidays():
    from fetch_extra import nyse_rules
    y = dt.date.today().year
    days = sorted((r for k in (y - 1, y, y + 1) for r in nyse_rules(k)), key=lambda r: r["d"])
    save_json(DATA / "market" / "holidays.json", {"at": now_iso(), "src": "NYSE holiday rules", "days": [{**r, "src": "rule"} for r in days]})
    return len(days)


def main():
    if fmp.on():
        print("FMP key set: the full edition builds these datasets"); return
    n = 0
    try:
        n = econ()
    except Exception as e:  # noqa
        print("econ failed", e)
    try:
        pulse()
    except Exception as e:  # noqa
        print("pulse failed", e)
    try:
        holidays()
    except Exception as e:  # noqa
        print("holidays failed", e)
    update_status("free", {"econ": n})


if __name__ == "__main__":
    main()
