"""Insider + Congress activity heat map: who is buying and selling, how much, and how big that is for the stock.

  data/market/smart_heat.json
    {at, src, cols:{ins:[...], cong:[...]}, w:{d7|d30|d90:{ins:[[...]], cong:[[...]]}}, trades:[[...]], unusual:[[...]]}

Insiders: SEC Form 4 open-market purchases (P) and sales (S) from FMP, last ~90 days (awards, gifts and option
exercises are left out — they're routine compensation, not a view on the stock). Size is judged against the
stock's normal trading: shares traded by insiders as % of the 3-month average daily volume, and as % of shares
outstanding (FMP screener: average volume, market cap, price).
Congress: STOCK Act disclosures (Senate + House); dollar amounts are reported as ranges, so the midpoint is used.
"""
import datetime as dt
import re

from common import DATA, load_json, save_json, now_iso

INS_COLS = ["t", "nm", "sec", "bUsd", "sUsd", "net", "nB", "nS", "bSh", "sSh", "advPct", "outPct", "maxTradeAdv", "cluster", "roles", "last", "score"]
CONG_COLS = ["t", "nm", "sec", "nB", "nS", "bUsd", "sUsd", "net", "members", "last"]
TRADE_COLS = ["d", "t", "who", "role", "side", "sh", "px", "usd", "advPct"]
WINDOWS = {"d7": 7, "d30": 30, "d90": 90}
TOP_ROLES = re.compile(r"\b(CEO|CFO|COO|President|Chair|Chief)\b", re.I)


def amount_mid(s):
    """'$1,001 - $15,000' -> 8000.5; 'Over $50,000,000' -> 50e6; '$15,001 -' -> 15001."""
    nums = [float(x.replace(",", "")) for x in re.findall(r"\$?([\d,]+(?:\.\d+)?)", str(s or ""))]
    if not nums:
        return 0.0
    return (nums[0] + nums[1]) / 2 if len(nums) >= 2 else nums[0]


def role_tag(t):
    t = str(t or "")
    tags = []
    if TOP_ROLES.search(t):
        tags.append("C-suite")
    if re.search(r"director", t, re.I):
        tags.append("Director")
    if re.search(r"10\s*(%|percent)|ten percent", t, re.I):
        tags.append("10% owner")
    return tags or ["Insider"]


def screener_map():
    scr = load_json(DATA / "market" / "screener.json", {}) or {}
    cols = scr.get("cols") or []
    out = {}
    if "t" not in cols:
        return out
    ix = {c: i for i, c in enumerate(cols)}
    for r in scr.get("rows") or []:
        g = lambda k: r[ix[k]] if k in ix and len(r) > ix[k] else None
        out[g("t")] = {"nm": g("nm"), "sec": g("sector"), "avgVol": g("avgVol"), "px": g("px"), "mcap": g("mcap")}
    return out


def aggregate(insiders, congress, scr, today):
    """Pure: raw insider rows (FMP fields) + congress rows + screener map -> heat map dataset."""
    def d_of(x, k):
        try:
            return dt.date.fromisoformat(str(x.get(k) or "")[:10])
        except ValueError:
            return None
    ins, seen = [], set()
    for x in insiders:
        # the searched trades and the latest-trades feed overlap: count each Form 4 line once
        k = (x.get("symbol"), x.get("reportingName"), x.get("transactionDate"), x.get("securitiesTransacted"), x.get("price"), x.get("transactionType"))
        if k in seen:
            continue
        seen.add(k)
        tt = str(x.get("transactionType") or "")
        side = "B" if tt.startswith("P") else "S" if tt.startswith("S") else None
        d = d_of(x, "transactionDate")
        sh, px = x.get("securitiesTransacted") or 0, x.get("price") or 0
        if not side or not d or d > today or not x.get("symbol") or sh <= 0:      # a future trade date is a filing typo
            continue
        s = scr.get(x["symbol"]) or {}
        adv = s.get("avgVol") or 0
        ins.append({"d": d, "t": x["symbol"], "who": x.get("reportingName") or "", "role": x.get("typeOfOwner") or "", "side": side, "sh": sh, "px": px,
                    "usd": sh * px, "advPct": (sh / adv * 100) if adv else None})
    out = {"at": now_iso(), "src": "FMP (SEC Form 4, STOCK Act disclosures)", "cols": {"ins": INS_COLS, "cong": CONG_COLS, "trade": TRADE_COLS}, "w": {}}
    for wk, days in WINDOWS.items():
        cut = today - dt.timedelta(days=days)
        A = {}
        for r in ins:
            if r["d"] < cut:
                continue
            a = A.setdefault(r["t"], {"bUsd": 0, "sUsd": 0, "bSh": 0, "sSh": 0, "B": set(), "S": set(), "roles": set(), "last": r["d"], "maxAdv": 0})
            if r["side"] == "B":
                a["bUsd"] += r["usd"]; a["bSh"] += r["sh"]; a["B"].add(r["who"])
            else:
                a["sUsd"] += r["usd"]; a["sSh"] += r["sh"]; a["S"].add(r["who"])
            a["roles"].update(role_tag(r["role"]))
            a["last"] = max(a["last"], r["d"])
            if r["advPct"]:
                a["maxAdv"] = max(a["maxAdv"], r["advPct"])
        rows = []
        for t, a in A.items():
            s = scr.get(t) or {}
            adv, px, mcap = s.get("avgVol") or 0, s.get("px") or 0, s.get("mcap") or 0
            netSh = a["bSh"] - a["sSh"]
            advPct = round(netSh / adv * 100, 2) if adv else None
            out_sh = mcap / px if mcap and px else 0
            outPct = round(netSh / out_sh * 100, 4) if out_sh else None
            # score: direction × (size vs normal trading + breadth of insiders + C-suite involvement); buys weigh more (sales are often planned/tax)
            nB, nS = len(a["B"]), len(a["S"])
            mag = min(5, abs(advPct or 0) / 10) + min(3, (nB if netSh > 0 else nS) - 1) + (1 if "C-suite" in a["roles"] else 0)
            score = round((1 if netSh > 0 else -0.5) * mag, 2)
            rows.append([t, s.get("nm"), s.get("sec"), round(a["bUsd"]), round(a["sUsd"]), round(a["bUsd"] - a["sUsd"]), nB, nS, a["bSh"], a["sSh"], advPct, outPct,
                         round(a["maxAdv"], 2), int(nB >= 3), sorted(a["roles"]), a["last"].isoformat(), score])
        rows.sort(key=lambda r: -abs(r[5]))
        C = {}
        for x in congress:
            d = d_of(x, "transactionDate")
            t = x.get("symbol")
            if not d or d < cut or not t:
                continue
            typ = str(x.get("type") or "")
            side = "B" if re.search(r"purchase", typ, re.I) else "S" if re.search(r"sale", typ, re.I) else None
            if not side:
                continue
            c = C.setdefault(t, {"B": set(), "S": set(), "bUsd": 0.0, "sUsd": 0.0, "last": d})
            who = (f"{x.get('firstName') or ''} {x.get('lastName') or ''}".strip() or x.get("office") or "")
            c[side].add(who)
            c["bUsd" if side == "B" else "sUsd"] += amount_mid(x.get("amount"))
            c["last"] = max(c["last"], d)
        crow = [[t, (scr.get(t) or {}).get("nm"), (scr.get(t) or {}).get("sec"), len(c["B"]), len(c["S"]), round(c["bUsd"]), round(c["sUsd"]), round(c["bUsd"] - c["sUsd"]),
                 sorted(c["B"] | c["S"])[:8], c["last"].isoformat()] for t, c in C.items()]
        crow.sort(key=lambda r: -abs(r[7]))
        out["w"][wk] = {"ins": rows, "cong": crow}
    recent = sorted([r for r in ins if r["d"] >= today - dt.timedelta(days=90)], key=lambda r: (r["d"], r["usd"]), reverse=True)
    pack = lambda r: [r["d"].isoformat(), r["t"], r["who"], r["role"], r["side"], r["sh"], r["px"], round(r["usd"]), round(r["advPct"], 2) if r["advPct"] else None]
    out["trades"] = [pack(r) for r in recent[:4000]]
    out["unusual"] = [pack(r) for r in sorted([r for r in recent if (r["advPct"] or 0) >= 5 or r["usd"] >= 1e6], key=lambda r: -(r["advPct"] or 0))[:300]]
    return out


def fetch_insiders(fmp, today, days=95):
    """Open-market purchases and sales, newest first, until the window is covered."""
    cut = (today - dt.timedelta(days=days)).isoformat()
    rows, seen = [], set()
    for tt, pages in (("P-Purchase", 60), ("S-Sale", 160)):
        for p in range(pages):
            try:
                got = fmp.get("insider-trading/search", transactionType=tt, page=p, limit=100) or []
            except Exception as e:  # noqa
                print("insider", tt, p, e); break
            if not got:
                break
            for r in got:
                k = (r.get("symbol"), r.get("reportingName"), r.get("transactionDate"), r.get("securitiesTransacted"), r.get("price"), r.get("transactionType"))
                if k not in seen:
                    seen.add(k); rows.append(r)
            if min(str(r.get("transactionDate") or "9") for r in got) < cut:
                break
    return rows


def build(fmp):
    today = dt.date.today()
    insiders = fetch_insiders(fmp, today)
    sm = load_json(DATA / "market" / "smart.json", {}) or {}
    insiders += [r for r in (sm.get("insiders") or [])]            # latest feed fills any gap
    congress = (sm.get("senate") or []) + (sm.get("house") or [])
    out = aggregate(insiders, congress, screener_map(), today)
    save_json(DATA / "market" / "smart_heat.json", out)
    print("smart_heat:", {k: (len(v["ins"]), len(v["cong"])) for k, v in out["w"].items()}, "trades", len(out["trades"]))
