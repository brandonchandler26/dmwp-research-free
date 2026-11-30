"""Hyperliquid snapshot for the Overnight & 24/7 page, so the page works on networks
that block crypto sites (or when the phone can't reach the API directly).
  data/hyperliquid.json {at, main:[meta, ctxs], dexs:{name:[meta, ctxs]}}
Public info API, no key needed.
"""
import json
import urllib.request
from common import DATA, save_json, now_iso

URL = "https://api.hyperliquid.xyz/info"


def post(body):
    req = urllib.request.Request(URL, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read())


def slim(resp):
    """Keep only the fields the page uses."""
    meta, ctxs = resp
    uni = [{"name": u["name"]} for u in meta["universe"]]
    keep = ("markPx", "prevDayPx", "funding", "openInterest", "dayNtlVlm")
    return [{"universe": uni}, [{k: c.get(k) for k in keep} for c in ctxs]]


def main():
    out = {"at": now_iso(), "main": slim(post({"type": "metaAndAssetCtxs"})), "dexs": {}}
    for d in post({"type": "perpDexs"}):
        if not d:
            continue
        try:
            out["dexs"][d["name"]] = slim(post({"type": "metaAndAssetCtxs", "dex": d["name"]}))
        except Exception as e:  # one bad venue shouldn't sink the snapshot
            print("dex", d.get("name"), "failed:", e)
    save_json(DATA / "hyperliquid.json", out)
    print("hyperliquid: main", len(out["main"][0]["universe"]), "dexs", list(out["dexs"]))


if __name__ == "__main__":
    main()
