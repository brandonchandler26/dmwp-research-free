"""Active-manager flow tracker (in the spirit of Eric Balchunas' "Blue Horseshoe" idea).

Active ETFs publish full holdings every day. The holdings robot diffs each fund day over day, nets out
creations/redemptions (median share change) and estimates each trade's size in dollars. This step adds those
trades up across funds: which stocks several managers are buying or selling at the same time.

  data/market/active_flows.json
    {at, funds:[{t, issuer, name, asOf, n, days}], windows:{d1|d5|d20:{from, stocks:[{tk, nm, buy, sell, netUsd, buyUsd, sellUsd,
     f:[[fund, issuer, usd, type, relChg, date]]}], funds:{T:{buys:[[tk, usd, type]], sells:[...]}}}}}
"""
import datetime as dt

from common import DATA, CONFIG, load_json, save_json, safe_name, now_iso

TRADES = ("NEW", "ADD", "TRIM", "EXIT")
WINDOWS = {"d1": 4, "d5": 8, "d20": 31}      # calendar days back from each fund's latest change day / today


def main():
    cfg = load_json(CONFIG / "active_etfs.json", {}) or {}
    issuer = {t.upper(): k for k, v in cfg.items() if not k.startswith("_") for t in v}
    meta = load_json(DATA / "meta.json", {}) or {}
    today = dt.date.today()
    funds, changes = [], {}
    for t, iss in issuer.items():
        folder = DATA / "holdings" / safe_name(t)
        latest = load_json(folder / "latest.json", None)
        ch = load_json(folder / "changes.json", None) or {"days": []}
        if not latest:
            continue
        changes[t] = ch["days"]
        funds.append({"t": t, "issuer": iss, "name": (meta.get(t) or {}).get("name") or t, "asOf": latest.get("asOf"), "n": latest.get("n"),
                      "days": len(ch["days"]), "lastChange": ch["days"][-1]["d"] if ch["days"] else None})
    out = {"at": now_iso(), "src": "FMP daily holdings", "funds": sorted(funds, key=lambda f: (f["issuer"], f["t"])), "windows": {}}
    for w, back in WINDOWS.items():
        cut = (today - dt.timedelta(days=back)).isoformat()
        stocks, per_fund = {}, {}
        for t, days in changes.items():
            # latest day only for d1 (each fund's most recent comparison); all days in range otherwise
            use = [d for d in days if d["d"] >= cut]
            if w == "d1":      # each fund's most recent day WITH trades (a weekend run records an empty day)
                use = [d for d in use if any(e.get("type") in TRADES and e.get("tk") for e in d.get("ev", []))][-1:]
            agg = {}
            for d in use:
                for e in d.get("ev", []):
                    if e.get("type") not in TRADES or not e.get("tk"):
                        continue
                    k = e["tk"].upper()
                    a = agg.setdefault(k, {"usd": 0, "nm": e.get("nm"), "types": [], "rel": [], "d": d["d"]})
                    a["usd"] += e.get("tradeUsd") or 0
                    a["types"].append(e["type"]); a["d"] = d["d"]
                    if e.get("relChg") is not None:
                        a["rel"].append(e["relChg"])
                    elif e["type"] == "EXIT":
                        a["rel"].append(-100.0)
            pf = {"buys": [], "sells": []}
            for k, a in agg.items():
                buy = a["usd"] > 0 or (a["usd"] == 0 and any(x in ("NEW", "ADD") for x in a["types"]))
                # the label follows the net trade over the window, not the last day's type
                if buy:
                    typ = "NEW" if "NEW" in a["types"] else "ADD"
                else:
                    typ = "EXIT" if a["types"][-1] == "EXIT" else "TRIM"
                rel = None
                if a["rel"] and "NEW" not in a["types"]:          # share changes compound; they do not add
                    g = 1.0
                    for r in a["rel"]:
                        g *= 1 + r / 100
                    rel = round((g - 1) * 100, 2)
                s = stocks.setdefault(k, {"tk": k, "nm": a["nm"], "buy": 0, "sell": 0, "netUsd": 0, "buyUsd": 0, "sellUsd": 0, "f": []})
                s["buy" if buy else "sell"] += 1
                s["netUsd"] += a["usd"]
                s["buyUsd" if buy else "sellUsd"] += a["usd"]
                s["f"].append([t, issuer[t], round(a["usd"]), typ, rel, a["d"]])
                pf["buys" if buy else "sells"].append([k, round(a["usd"]), typ])
            pf["buys"].sort(key=lambda x: -x[1]); pf["sells"].sort(key=lambda x: x[1])
            per_fund[t] = {"buys": pf["buys"][:15], "sells": pf["sells"][:15]}
        lst = sorted(stocks.values(), key=lambda s: (-(s["buy"] - s["sell"]), -s["netUsd"]))
        for s in lst:
            s["f"].sort(key=lambda x: -abs(x[2]))
            s["netUsd"], s["buyUsd"], s["sellUsd"] = round(s["netUsd"]), round(s["buyUsd"]), round(s["sellUsd"])
        out["windows"][w] = {"from": cut, "stocks": lst[:600], "funds": per_fund}
    save_json(DATA / "market" / "active_flows.json", out)
    print("active flows:", {w: len(v["stocks"]) for w, v in out["windows"].items()}, f"{len(funds)} funds")


if __name__ == "__main__":
    main()
