"""Daily ETF holdings: download, normalize, snapshot, and detect changes.

Adapters (config/universe.json -> holdings):
  ssga      State Street SPDR daily XLSX (SPY, XL* sectors, ...)
  invesco   Invesco daily CSV (QQQ, RSP, ...)
  vanguard  Vanguard JSON API (VOO, VTI, ...)          [verify on first run]
  ishares   iShares product page + CSV ajax endpoint   [needs product URL]
  url       Any CSV/XLSX download link you paste in
  fmp       Financial Modeling Prep full holdings (ETFs + mutual funds)   [needs FMP_API_KEY secret]
  top10     Yahoo top-10 holdings (works for every ETF and mutual fund)
  auto      Try by fund family, then FMP (if a key is set), then top10

Every ETF / mutual fund held in a model (config/workspace.json) is tracked automatically.
With FMP_API_KEY set, each fund also gets data/funds/<T>.json: country + sector weights.

Outputs per fund:
  data/holdings/<T>/latest.json           normalized snapshot
  data/holdings/<T>/hist/<YYYY-MM-DD>.json last 90 snapshots
  data/holdings/<T>/changes.json          rolling change log (last 400 events)
And across funds:
  data/holdings/index.json                which funds, as-of, source, counts
  data/holdings_changes.json              last 30 days of events, all funds
"""
import io
import os
import re
import sys
import datetime as dt

import requests

from common import DATA, CONFIG, load_json, save_json, safe_name, update_status, is_free
from holdings_diff import diff

UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36",
      "Accept": "*/*"}

COLS = {
    "tk": ["ticker", "holding ticker", "symbol", "ticker symbol", "issuer ticker"],
    "nm": ["name", "security name", "holding", "holding name", "description", "security description", "issuer name"],
    "w": ["weight", "weight (%)", "% of net assets", "% of funds", "percent of fund", "% weight", "weighting", "% of fund", "portfolio %", "market value weight", "% net assets", "percentweight"],
    "sh": ["shares", "shares held", "quantity", "shares/par value", "par value", "shares/par", "position", "shares or par"],
    "id": ["cusip", "identifier", "security identifier", "isin", "sedol"],
    "sec": ["sector", "gics sector", "industry sector", "asset class sector"],
    "ac": ["asset class", "security type", "class of shares", "type"],
    "mv": ["market value", "marketvalue", "notional value", "value"],
}


def _norm(s):
    return re.sub(r"\s+", " ", str(s or "").strip().lower())


def _num(x):
    if x is None:
        return None
    if isinstance(x, (int, float)):
        return float(x) if x == x else None
    s = str(x).replace(",", "").replace("%", "").replace("$", "").strip()
    if s in ("", "-", "--", "nan", "None"):
        return None
    try:
        return float(s)
    except ValueError:
        return None


def normalize_table(rows):
    """rows: list of lists (header somewhere near the top). Returns holdings list."""
    hdr_i, colmap = None, {}
    for i, r in enumerate(rows[:40]):
        cells = [_norm(c) for c in r]
        has_w = any(c in COLS["w"] for c in cells)
        has_n = any(c in COLS["nm"] + COLS["tk"] for c in cells)
        if has_w and has_n:
            hdr_i = i
            for j, c in enumerate(cells):
                for key, names in COLS.items():
                    if key not in colmap and c in names:
                        colmap[key] = j
            break
    if hdr_i is None:
        raise ValueError("could not find a header row with name/ticker + weight")
    out = []
    for r in rows[hdr_i + 1:]:
        def g(key):
            j = colmap.get(key)
            return r[j] if j is not None and j < len(r) else None
        w = _num(g("w"))
        nm = str(g("nm") or "").strip()
        tk = str(g("tk") or "").strip()
        if w is None or (not nm and not tk):
            continue
        if tk in ("-", "--", "nan"):
            tk = ""
        out.append({"tk": tk.upper(), "nm": nm, "w": w, "sh": _num(g("sh")), "id": str(g("id") or "").strip(),
                    "sec": str(g("sec") or "").strip(), "ac": str(g("ac") or "").strip(), "mv": _num(g("mv"))})
    # Some issuers give weights as fractions
    tot = sum(h["w"] for h in out)
    if 0.5 < tot < 1.5:
        for h in out:
            h["w"] *= 100
    return out


def rows_from_bytes(content, kind):
    import pandas as pd
    if kind == "xlsx":
        df = pd.read_excel(io.BytesIO(content), header=None, dtype=object)
    else:
        text = content.decode("utf-8-sig", errors="replace")
        lines = text.splitlines()
        import csv
        return list(csv.reader(lines))
    return df.where(df.notna(), None).values.tolist()


def get(url, accept=None, **kw):
    h = dict(UA)
    if accept:
        h["Accept"] = accept
    r = requests.get(url, headers=h, timeout=90, **kw)
    r.raise_for_status()
    return r


def a_ssga(t, cfg):
    url = f"https://www.ssga.com/us/en/intermediary/library-content/products/fund-data/etfs/us/holdings-daily-us-en-{t.lower()}.xlsx"
    return normalize_table(rows_from_bytes(get(url).content, "xlsx")), True


def a_invesco(t, cfg):
    url = ("https://www.invesco.com/us/financial-products/etfs/holdings/main/holdings/0"
           f"?audienceType=Investor&action=download&ticker={t}")
    return normalize_table(rows_from_bytes(get(url, accept="text/csv,application/octet-stream,*/*;q=0.8").content, "csv")), True


def a_invesco_api(t, cfg):
    url = f"https://dng-api.invesco.com/cache/v1/accounts/en_US/shareclasses/{t}/holdings/fund?idType=ticker"
    js = get(url, accept="application/json").json()
    rows = js.get("holdings") or []
    out = []
    for e in rows:
        w = _num(e.get("percentageOfTotalNetAssets") or e.get("weight"))
        if w is None:
            continue
        out.append({"tk": str(e.get("ticker") or "").upper(), "nm": e.get("issuerName") or e.get("name") or "",
                    "w": w, "sh": _num(e.get("units") or e.get("shares")), "id": e.get("cusip") or "",
                    "sec": e.get("gicsSectorDescription") or e.get("sector") or "", "mv": _num(e.get("marketValueBase"))})
    if not out:
        raise ValueError("invesco api returned no holdings")
    return out, True


def a_vanguard(t, cfg):
    ents, start = [], 1
    while True:  # paged, 500 per page
        url = f"https://investor.vanguard.com/vmf/api/{t}/portfolio-holding/stock.json?start={start}&count=500"
        js = get(url, accept="application/json").json()
        page = (js.get("fund") or {}).get("entity") or js.get("entity") or []
        ents += page
        size = js.get("size") or 0
        if not page or len(ents) >= size or len(page) < 500:
            break
        start += 500
    out = []
    for e in ents:
        w = _num(e.get("percentWeight"))
        if w is None:
            continue
        out.append({"tk": str(e.get("ticker") or "").upper(), "nm": e.get("longName") or e.get("shortName") or "",
                    "w": w, "sh": _num(e.get("sharesHeld")), "id": e.get("cusip") or "", "sec": e.get("sectorName") or "",
                    "mv": _num(e.get("marketValue"))})
    if not out:
        raise ValueError("vanguard returned no entities")
    return out, len(out) > 50


def a_ishares(t, cfg):
    base = cfg.get("url", "").rstrip("/")
    if not base:
        raise ValueError("ishares adapter needs 'url' (product page)")
    m = re.search(r"/products/(\d+)", base)
    url = f"https://www.ishares.com/us/products/{m.group(1)}/x/latest-holdings.csv" if m else \
        f"{base}/1467271812596.ajax?fileType=csv&fileName={t}_holdings&dataType=fund"
    return normalize_table(rows_from_bytes(get(url).content, "csv")), True


def a_url(t, cfg):
    url = cfg["url"]
    r = get(url)
    kind = "xlsx" if (url.lower().endswith((".xlsx", ".xls")) or r.content[:2] == b"PK") else "csv"
    return normalize_table(rows_from_bytes(r.content, kind)), True


def a_top10(t, cfg):
    import yfinance as yf
    th = yf.Ticker(t).funds_data.top_holdings
    if th is None or th.empty:
        raise ValueError("no top holdings")
    return [{"tk": str(i).upper(), "nm": str(r.get("Name", "")), "w": float(r.get("Holding Percent", 0)) * 100,
             "sh": None, "id": "", "sec": ""} for i, r in th.iterrows()], False


FMP_KEY = os.environ.get("FMP_API_KEY", "").strip()


def fmp(path, **params):
    """GET a Financial Modeling Prep 'stable' endpoint; returns parsed JSON ([] / {} on empty)."""
    if not FMP_KEY:
        raise RuntimeError("no FMP_API_KEY")
    params["apikey"] = FMP_KEY
    r = requests.get(f"https://financialmodelingprep.com/stable/{path}", params=params, timeout=60)
    if r.status_code in (401, 403):
        raise RuntimeError(f"FMP {r.status_code}: plan does not include {path}")
    r.raise_for_status()
    js = r.json()
    if isinstance(js, dict) and js.get("Error Message"):
        raise RuntimeError("FMP: " + str(js["Error Message"])[:120])
    return js


def _pct(v):
    """FMP sends weights as 12.3, '12.3%', or 0.123 depending on endpoint."""
    if v is None:
        return None
    if isinstance(v, str):
        v = v.replace("%", "").replace(",", "").strip()
        if not v:
            return None
    try:
        return float(v)
    except ValueError:
        return None


def fmp_rows_to_holdings(rows):
    out = []
    for r in rows or []:
        w = _pct(r.get("weightPercentage", r.get("weight", r.get("pctVal"))))
        if w is None:
            continue
        # "symbol" is the FUND's own ticker: a holding with no ticker of its own (bonds, cash, futures, foreign or
        # private shares) must not inherit it, or every such line merges into one fake row named after the fund
        out.append({"tk": str(r.get("asset") or "").upper().strip(),
                    "nm": str(r.get("name") or r.get("securityName") or ""),
                    "w": w, "sh": r.get("sharesNumber") or r.get("balance") or r.get("shares"),
                    "id": str(r.get("securityCusip") or r.get("cusip") or r.get("isin") or ""),
                    "sec": "", "mv": r.get("marketValue")})
    # some endpoints give fractions (0.05 = 5%)
    tot = sum(h["w"] for h in out)
    if out and tot < 2:
        for h in out:
            h["w"] *= 100
    return out


def a_fmp(t, cfg):
    rows = fmp("etf/holdings", symbol=t)
    hs = fmp_rows_to_holdings(rows)
    if not hs:
        # mutual funds: latest quarterly portfolio disclosure (N-PORT)
        dates = fmp("funds/disclosure-dates", symbol=t) or []
        if dates:
            d = sorted(dates, key=lambda x: (int(x.get("year", 0)), int(x.get("quarter", 0))))[-1]
            hs = fmp_rows_to_holdings(fmp("funds/disclosure", symbol=t, year=d.get("year"), quarter=d.get("quarter")))
    if not hs:
        raise ValueError("FMP returned no holdings")
    tot = sum(h["w"] for h in hs)
    return hs, 80 <= tot <= 120


def fmp_profile(t):
    """Country + sector weights for one fund -> data/funds/<T>.json (needs FMP_API_KEY)."""
    out = {"t": t, "asOf": dt.date.today().isoformat(), "source": "FMP"}
    for key, path, field in (("country", "etf/country-weightings", "country"), ("sector", "etf/sector-weightings", "sector")):
        try:
            rows = fmp(path, symbol=t) or []
            m = {}
            for r in rows:
                v = _pct(r.get("weightPercentage", r.get("weight")))
                if v is not None and r.get(field):
                    m[str(r[field])] = round(v, 4)
            if m:
                tot = sum(m.values())
                if tot and tot < 2:
                    m = {k: v * 100 for k, v in m.items()}
                out[key] = m
        except Exception as e:  # noqa
            out.setdefault("err", []).append(f"{key}: {str(e)[:100]}")
    if out.get("country") or out.get("sector"):
        save_json(DATA / "funds" / f"{safe_name(t)}.json", out)
        return True
    return False


ADAPTERS = {"fmp": a_fmp, "ssga": a_ssga, "invesco": a_invesco, "invesco_api": a_invesco_api, "vanguard": a_vanguard, "ishares": a_ishares,
            "url": a_url, "top10": a_top10}

FAMILY_GUESS = [("state street", "ssga"), ("spdr", "ssga"), ("invesco", "invesco"), ("vanguard", "vanguard")]


def pick_adapters(t, cfg, meta):
    """FMP first when a key is set (one source for every fund family), then the issuer's own file, then Yahoo top 10."""
    a = cfg.get("adapter", "auto")
    head = ["fmp"] if FMP_KEY else []
    if a == "invesco":
        return head + ["invesco", "invesco_api", "top10"]
    if a not in ("auto", "fmp"):
        return head + [a] + ["top10"]
    fam = _norm((meta.get(t) or {}).get("family"))
    chain = [ad for key, ad in FAMILY_GUESS if key in fam]
    return head + chain[:1] + ["top10"]


def model_funds(ws, meta):
    """Every ETF / mutual fund held in any model (current and past allocations)."""
    out = set()
    for m in ws.get("models", []) or []:
        hs = list(m.get("holdings") or [])
        for v in m.get("versions") or []:
            hs += v.get("holdings") or []
        for h in hs:
            t = str(h.get("t") or "").upper()
            if not t or t.startswith("@") or t == "CASH":
                continue
            if (meta.get(t) or {}).get("type") in ("ETF", "MUTUALFUND"):
                out.add(t)
    return sorted(out)


SCHEMA = 2      # 2: no fund-ticker rows; weights re-priced to the latest closes


def reprice(holdings, fund, px):
    """Funds that publish holdings monthly (Vanguard and others) reach FMP with weights priced on an old date while the
    share counts are current: VOO's Apple weight read 8.15% against 7.70% for IVV and SPY on Dec 18, 2026. Re-weight the
    rows we can price (shares x latest close) inside the share of the fund they already make up; other rows
    (bonds, cash, foreign lines) keep the fund's own weight. Returns how many rows were re-priced."""
    pr = [h for h in holdings if h.get("tk") and h["tk"] != fund and h.get("sh") and (px.get(h["tk"]) or 0) > 0 and h.get("w", 0) > 0]
    if len(pr) < 2:
        return 0
    wp = sum(h["w"] for h in pr)
    mv = [h["sh"] * px[h["tk"]] for h in pr]
    tot = sum(mv)
    if tot <= 0:
        return 0
    for h, m in zip(pr, mv):
        h["w"] = wp * m / tot
    return len(pr)


def screener_px():
    s = load_json(DATA / "market" / "screener.json", {}) or {}
    cols = s.get("cols") or []
    if "t" not in cols or "px" not in cols:
        return {}, None
    it, ip = cols.index("t"), cols.index("px")
    return {r[it]: r[ip] for r in s.get("rows") or [] if len(r) > ip and isinstance(r[ip], (int, float))}, (s.get("at") or "")[:10]


def key_of(h):
    return (h.get("tk") or h.get("id") or h.get("nm") or "").upper()[:60]


def main():
    cfg_all = load_json(CONFIG / "universe.json", {})
    ws = load_json(CONFIG / "workspace.json", {}) or {}
    th = cfg_all.get("change_thresholds", {})
    funds = {k: v for k, v in cfg_all.get("holdings", {}).items() if not k.startswith("_")}
    meta = load_json(DATA / "meta.json", {}) or {}
    for t in ws.get("holdingsTrack", []) + model_funds(ws, meta):
        funds.setdefault(t.upper(), {"adapter": "auto"})
    # active ETFs for the active-manager flow tracker (daily full holdings; short snapshot history to keep the repo small)
    active = load_json(CONFIG / "active_etfs.json", {}) or {}
    if is_free() and not FMP_KEY:
        active = {}      # the active-manager tracker needs daily full holdings, which only FMP has for these funds
    act_set = {t.upper() for k, v in active.items() if not k.startswith("_") for t in v}
    for t in act_set:
        funds.setdefault(t, {"adapter": "fmp" if FMP_KEY else "auto", "keep": 5})
    # low-cost building blocks for the cheapest-mix optimizer (short history is enough)
    for t in cfg_all.get("lowcost", []):
        funds.setdefault(t.upper(), {"adapter": "fmp" if FMP_KEY else "auto", "keep": 5})
    today = dt.date.today().isoformat()
    index = load_json(DATA / "holdings" / "index.json", {}) or {}
    only = [a.upper() for a in sys.argv[1:] if not a.startswith("-")]
    log = []

    PX, PX_AT = screener_px()
    for t, cfg in funds.items():
        if only and t not in only:
            continue
        holdings, complete, used, err = None, False, None, []
        for ad in pick_adapters(t, cfg, meta):
            try:
                holdings, complete = ADAPTERS[ad](t, cfg)
                used = ad
                if holdings:
                    break
            except Exception as e:  # noqa
                err.append(f"{ad}: {str(e)[:120]}")
        if not holdings:
            print(f"{t}: FAILED {err}")
            log.append({"t": t, "ok": False, "err": err})
            continue
        for h in holdings:
            h["k"] = key_of(h)
        # merge duplicate keys (e.g., multiple cash lines)
        merged = {}
        for h in holdings:
            if h["k"] in merged:
                m = merged[h["k"]]
                m["w"] += h["w"]
                if h.get("sh") and m.get("sh"):
                    m["sh"] += h["sh"]
            else:
                merged[h["k"]] = dict(h)
        holdings = list(merged.values())
        nre = reprice(holdings, t, PX)
        holdings = sorted(holdings, key=lambda h: -h["w"])
        snap = {"etf": t, "asOf": today, "source": used, "complete": complete, "n": len(holdings), "v": SCHEMA,
                "priced": {"n": nre, "at": PX_AT} if nre else None,
                "holdings": [{k: v for k, v in h.items() if v not in (None, "")} for h in holdings]}

        folder = DATA / "holdings" / safe_name(t)
        prev = load_json(folder / "latest.json")
        # sanity gate: a half-loaded or garbled file must not replace good holdings (and fake a wave of sells)
        wsum = sum(h["w"] for h in holdings)
        bad = None
        if complete and not (80 <= wsum <= 120):
            bad = f"weights sum to {wsum:.1f}%"
        elif prev and prev.get("complete") and complete and len(holdings) < 0.6 * prev.get("n", 0):
            bad = f"only {len(holdings)} holdings vs {prev.get('n')} last time"
        if bad:
            print(f"{t}: REJECTED snapshot ({bad}); kept {prev.get('asOf') if prev else 'nothing'}")
            log.append({"t": t, "ok": False, "err": err + [f"rejected: {bad}; kept previous holdings"]})
            continue
        if prev and prev.get("asOf") == today:
            # re-run on same day: diff against the previous day's snapshot instead
            hist = sorted((folder / "hist").glob("*.json"))
            older = [p for p in hist if p.stem < today]
            prev = load_json(older[-1]) if older else None
        if prev and prev.get("v") != SCHEMA:
            prev = None          # first snapshot in the corrected format: a new baseline, not a wave of fake trades
        events, flow = diff(prev, snap, th.get("weight_pct_pts", 0.10), th.get("share_change_pct", 1.0))
        save_json(folder / "latest.json", snap)
        save_json(folder / "hist" / f"{today}.json", snap)
        for old in sorted((folder / "hist").glob("*.json"))[:-(cfg.get("keep") or 90)]:
            old.unlink()
        save_json(folder / "hist_index.json", {"dates": sorted(p.stem for p in (folder / "hist").glob("*.json"))})
        ch = load_json(folder / "changes.json", {"etf": t, "days": []})
        ch["days"] = [d for d in ch["days"] if d["d"] != today]
        if prev:
            ch["days"].append({"d": today, "from": prev.get("asOf"), "flow": flow, "ev": events})
        ch["days"] = ch["days"][-120:]
        save_json(folder / "changes.json", ch)
        index[t] = {"asOf": today, "source": used, "complete": complete, "n": len(holdings),
                    "events": len(events), "flow": flow}
        log.append({"t": t, "ok": True, "src": used, "n": len(holdings), "events": len(events), "err": err})
        print(f"{t}: {used} n={len(holdings)} complete={complete} events={len(events)} flow={flow} {('ERR ' + ' | '.join(err)) if err else ''}")

    save_json(DATA / "holdings" / "index.json", index)
    # reverse lookup: which tracked funds hold each stock, and how much
    by = {}
    for t in index:
        snap = load_json(DATA / "holdings" / safe_name(t) / "latest.json", {}) or {}
        for h in snap.get("holdings", []):
            k = (h.get("tk") or "").upper()
            if k and h.get("w", 0) > 0 and len(k) <= 12:
                by.setdefault(k, []).append([t, round(h["w"], 4)])
    for k in by:
        by[k].sort(key=lambda x: -x[1])
    save_json(DATA / "holdings" / "by_stock.json", {"at": today, "funds": len(index), "map": by})
    # country / sector weights from FMP (when a key is set)
    if FMP_KEY:
        got = 0
        for t in funds:
            if only and t not in only:
                continue
            try:
                got += bool(fmp_profile(t))
            except Exception as e:  # noqa
                print(f"{t}: FMP profile failed: {e}")
        print(f"FMP country/sector profiles: {got}/{len(funds)}")
    # Aggregate feed (last 30 days)
    cutoff = (dt.date.today() - dt.timedelta(days=30)).isoformat()
    feed = []
    own = {k.upper() for k in cfg_all.get("holdings", {}) if not k.startswith("_")} | {t.upper() for t in ws.get("holdingsTrack", []) + model_funds(ws, meta)}
    for t in index:
        if t in act_set and t not in own:
            continue            # active-tracker-only funds have their own page (Active ETF flows)
        ch = load_json(DATA / "holdings" / safe_name(t) / "changes.json", {}) or {}
        for d in ch.get("days", []):
            if d["d"] >= cutoff:
                for e in d["ev"]:
                    feed.append({"etf": t, "d": d["d"], "flow": d.get("flow"), **e})
    feed.sort(key=lambda e: (e["d"], abs(e["dw"])), reverse=True)
    save_json(DATA / "holdings_changes.json", {"at": today, "ev": feed[:3000]})
    update_status("holdings", {"log": log})


if __name__ == "__main__":
    main()
