"""Shared helpers for the DMWP Research data robot."""
import json
import math
import os
import datetime as dt
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
CONFIG = ROOT / "config"


def load_json(path, default=None):
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def _clean(o):
    if isinstance(o, float):
        if math.isnan(o) or math.isinf(o):
            return None
        return round(o, 6)
    if isinstance(o, dict):
        return {k: _clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [_clean(v) for v in o]
    return o


def save_json(path, obj, compact=True):
    """Atomic write: a crash or full disk mid-write can never leave a half-written file behind."""
    import os
    import tempfile
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(_clean(obj), separators=(",", ":")) if compact else json.dumps(_clean(obj), indent=1)
    json.loads(text)  # must round-trip
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".tmp-", suffix=".json")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(text)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def check_series(s, ticker=None):
    """Return a list of problems with a price series (empty = good).
    Futures and rate indexes may legitimately print zero or negative (oil Apr-2020, T-bill yields 2020-21)."""
    import math
    if not s or not s.get("d"):
        return ["empty"]
    n = len(s["d"])
    if any(len(s.get(k, [])) != n for k in ("c", "ac")):
        return ["ragged columns"]
    if any(b <= a for a, b in zip(s["d"], s["d"][1:])):
        return ["dates out of order / duplicated"]
    t = ticker or s.get("t") or ""
    signed = t.startswith("^") or "=F" in t
    bad = [i for i, c in enumerate(s["c"]) if c is None or not math.isfinite(c) or (c <= 0 and not signed)]
    if bad:
        return [f"{len(bad)} invalid closes"]
    return []


def guard_series(new, old, ticker=None):
    """Decide what to save. Never lets a bad or shorter download replace good history.
    Returns (series_to_save, note) — note is None when the new download was simply accepted."""
    probs = check_series(new, ticker)
    if probs:
        return (old, "rejected new download: " + ", ".join(probs)) if old else (None, "bad download, nothing saved: " + ", ".join(probs))
    if not old or check_series(old, ticker):
        return new, None
    if new["d"][-1] < old["d"][-1]:
        return old, f"new download older than saved data ({new['d'][-1]} < {old['d'][-1]}); kept saved"
    if new["d"][0] <= old["d"][0] or len(new["d"]) >= 0.98 * len(old["d"]):
        return new, None
    # new download is truncated at the front: keep our older history, append only newer days.
    # Adjusted closes are re-based at the overlap so the splice is seamless.
    idx = {d: i for i, d in enumerate(old["d"])}
    first_new = new["d"][0]
    if first_new not in idx:
        return old, "truncated download with no overlap; kept saved"
    j = idx[first_new]
    k = 1.0
    if old["ac"][j] and new["ac"][0]:
        k = new["ac"][0] / old["ac"][j]
    out = {}
    for key in ("d", "o", "h", "l", "c", "ac", "v"):
        if key in new and key in old:
            head = old[key][:j]
            if key == "ac":
                head = [round(x * k, 6) if x is not None else None for x in head]
            out[key] = head + new[key]
    out["src"] = new.get("src")
    return out, f"download truncated (starts {first_new}); spliced onto saved history from {old['d'][0]}"


def safe_name(ticker):
    """File-safe ticker: ^VIX -> _VIX, BRK.B -> BRK.B"""
    return ticker.replace("^", "_").replace("/", "-")


def universe():
    """All tickers to pull = config defaults + every ticker in synced models/watchlists."""
    cfg = load_json(CONFIG / "universe.json", {})
    ws = load_json(CONFIG / "workspace.json", {}) or {}
    tickers = []
    for k in ("markets", "sectors", "extra", "futures"):
        tickers += cfg.get(k, [])
    tickers += [t for t in cfg.get("holdings", {}) if not t.startswith("_")]
    for m in ws.get("models", []):
        tickers += [h.get("t") for h in m.get("holdings", [])]
        tickers += parse_blend(m.get("benchmark", ""))
    for wl in ws.get("watchlists", []):
        tickers += wl.get("tickers", [])
    tickers += ws.get("holdingsTrack", [])
    # tickers loaded on demand from the app stay in the daily universe
    for f in sorted((DATA / "ondemand").glob("*.json")):
        st = load_json(f, {}) or {}
        if st.get("ok"):
            tickers.append(st.get("t"))
    out, seen = [], set()
    for t in tickers:
        if not t:
            continue
        t = t.strip().upper()
        if t and t not in seen and t != "CASH":
            seen.add(t)
            out.append(t)
    return out


def parse_blend(s):
    out = []
    for part in (s or "").replace("\n", ",").split(","):
        bits = part.strip().split()
        if bits:
            out.append(bits[0].upper())
    return out


def now_iso():
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def update_status(key, info):
    """One small file per job (data/status/<key>.json) so parallel robot runs never collide on one file."""
    save_json(DATA / "status" / f"{key}.json", {"at": now_iso(), **info}, compact=False)
