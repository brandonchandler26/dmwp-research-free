"""CUSIP lookup for bonds, Treasuries and brokered CDs (free sources).

  1. OpenFIGI (Bloomberg's open symbology): name, issuer, type, coupon/maturity from the ticker
  2. TreasuryDirect: official terms for US Treasuries (coupon, maturity, issue date, auction yield)
  3. Model price for Treasuries from today's FRED yield curve (interpolated to the bond's maturity)
Corporate, muni and CD *prices* aren't available free; the app's calculator takes your price.
Writes data/bonds/<CUSIP>.json
"""
import re
import sys
import json
import datetime as dt

import requests

from common import DATA, save_json, load_json, now_iso
import fmp

UA = {"User-Agent": "Research-Terminal/1.0 (research tool)", "Content-Type": "application/json"}


def check_digit_ok(c):
    if not re.fullmatch(r"[0-9A-Z*@#]{9}", c):
        return False
    s = 0
    for i, ch in enumerate(c[:8]):
        v = int(ch) if ch.isdigit() else (ord(ch) - 55 if ch.isalpha() else {"*": 36, "@": 37, "#": 38}[ch])
        if i % 2:
            v *= 2
        s += v // 10 + v % 10
    return (10 - s % 10) % 10 == int(c[8])


def parse_ticker(tk):
    """'AAPL 3.85 05/04/43' or 'T 4 1/4 11/15/34' -> coupon, maturity"""
    out = {}
    m = re.search(r"\s(\d+(?:\.\d+)?)(?:\s+(\d+)/(\d+))?\s+(\d{2})/(\d{2})/(\d{2,4})", tk or "")
    if m:
        cpn = float(m.group(1)) + (int(m.group(2)) / int(m.group(3)) if m.group(2) else 0)
        y = int(m.group(6)); y = y + 2000 if y < 100 and y < 70 else (y + 1900 if y < 100 else y)
        out = {"coupon": round(cpn, 4), "maturity": f"{y:04d}-{int(m.group(4)):02d}-{int(m.group(5)):02d}"}
    return out


def openfigi(cusip):
    r = requests.post("https://api.openfigi.com/v3/mapping", headers=UA,
                      data=json.dumps([{"idType": "ID_CUSIP", "idValue": cusip}]), timeout=30)
    r.raise_for_status()
    js = r.json()
    return (js[0].get("data") or []) if js else []


def treasury(cusip):
    r = requests.get("https://www.treasurydirect.gov/TA_WS/securities/search",
                     params={"cusip": cusip, "format": "json"}, headers=UA, timeout=30)
    if r.status_code != 200:
        return None
    rows = r.json() or []
    return rows[0] if rows else None


def curve_yield(years):
    y = load_json(DATA / "macro" / "yields.json")
    if not y:
        return None, None
    ten = {"1M": 1 / 12, "3M": .25, "6M": .5, "1Y": 1, "2Y": 2, "3Y": 3, "5Y": 5, "7Y": 7, "10Y": 10, "20Y": 20, "30Y": 30}
    pts = sorted((ten[t], y["s"][t][-1]) for t in y["tenors"] if t in ten and y["s"][t][-1] is not None)
    if not pts:
        return None, None
    if years <= pts[0][0]:
        return pts[0][1], y["d"][-1]
    for (a, ya), (b, yb) in zip(pts, pts[1:]):
        if a <= years <= b:
            return ya + (yb - ya) * (years - a) / (b - a), y["d"][-1]
    return pts[-1][1], y["d"][-1]


def price_from_yield(cpn, ytm, years, freq=2):
    n = max(1, round(years * freq)); c = cpn / freq; r = ytm / 100 / freq
    return sum(c / (1 + r) ** k for k in range(1, n + 1)) + 100 / (1 + r) ** n


def main(raw):
    for cusip in [c.strip().upper() for c in re.split(r"[\s,;]+", raw) if c.strip()][:10]:
        out = {"cusip": cusip, "at": now_iso(), "ok": False, "valid": check_digit_ok(cusip)}
        if fmp.on():
            # stocks / ETFs / funds by CUSIP (FMP covers equities; bonds and Treasuries fall through to the sources below)
            try:
                hits = [h for h in (fmp.get("search-cusip", cusip=cusip) or []) if h.get("symbol")]
                us = [h for h in hits if "." not in h["symbol"]] or hits
                if us:
                    out.update({"ok": True, "name": us[0].get("companyName"), "ticker": us[0]["symbol"], "equity": True, "src": "FMP"})
            except Exception as e:  # noqa
                out["fmpErr"] = str(e)[:160]
        try:
            figi = openfigi(cusip) if not out.get("equity") else None
            if figi:
                f = figi[0]
                out.update({"name": f.get("name"), "ticker": f.get("ticker"), "sector": f.get("marketSector"),
                            "type": f.get("securityType"), "type2": f.get("securityType2"), "figi": f.get("figi"),
                            "exch": f.get("exchCode")})
                out.update(parse_ticker(f.get("ticker")))
                out["ok"] = True
        except Exception as e:  # noqa
            out["figiErr"] = str(e)[:160]
        try:
            td = treasury(cusip)
            if td:
                out.update({"ok": True, "issuer": "U.S. Treasury", "name": out.get("name") or "UNITED STATES TREASURY",
                            "type": td.get("securityType"), "term": td.get("securityTerm"),
                            "coupon": float(td["interestRate"]) if td.get("interestRate") else out.get("coupon", 0.0),
                            "maturity": (td.get("maturityDate") or "")[:10] or out.get("maturity"),
                            "issueDate": (td.get("issueDate") or "")[:10], "auctionYield": td.get("highYield"),
                            "auctionPrice": td.get("pricePer100"), "treasury": True})
        except Exception as e:  # noqa
            out["tdErr"] = str(e)[:160]
        if out.get("maturity"):
            yrs = (dt.date.fromisoformat(out["maturity"]) - dt.date.today()).days / 365.25
            out["yearsToMaturity"] = round(yrs, 3)
            if yrs > 0:
                cy, cd = curve_yield(yrs)
                if cy is not None:
                    out["curveYield"] = round(cy, 3); out["curveDate"] = cd
                    if out.get("treasury"):
                        out["modelPrice"] = round(price_from_yield(out.get("coupon") or 0, cy, yrs), 3)
        if not out["ok"]:
            out["msg"] = "Not found in OpenFIGI or TreasuryDirect." + ("" if out["valid"] else " The check digit doesn't match — re-check the CUSIP.")
        save_json(DATA / "bonds" / f"{cusip}.json", out, compact=False)
        print(json.dumps(out))


if __name__ == "__main__":
    main(" ".join(sys.argv[1:]))
