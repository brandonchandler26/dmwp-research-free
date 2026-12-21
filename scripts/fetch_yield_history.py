"""Treasury yields by maturity, every day back to the start of each series (1962 for 1Y/3Y/5Y/10Y/20Y).
  data/macro/yields_hist.json {tenors, first:{tenor: first date}, src, rows:[[date, 1M, 3M, ... 30Y], ...]}

Source of record: FRED's H.15 constant-maturity series (DGS1MO ... DGS30), full history, no key needed.
The last ~3 years are overlaid with data/macro/yields.json (FMP treasury-rates, the same Treasury par curve) so this
table agrees exactly with the "Yields by maturity" card. If FRED can't be reached, FMP treasury-rates back to 1990
is the fallback, and an existing file is only ever extended, never shortened.

No forward-filling: a tenor Treasury wasn't publishing (30Y Feb-2002 to Feb-2006, 20Y 1987-1993, 1M before
Jul-2001) stays empty. One row per line so git stores daily changes as small deltas.
"""
import io
import json
import os
import tempfile
import datetime as dt

import requests

from common import DATA, update_status
import vault
import fmp

OUT = DATA / "macro" / "yields_hist.json"
SERIES = [("1M", "DGS1MO"), ("3M", "DGS3MO"), ("6M", "DGS6MO"), ("1Y", "DGS1"), ("2Y", "DGS2"),
          ("3Y", "DGS3"), ("5Y", "DGS5"), ("7Y", "DGS7"), ("10Y", "DGS10"), ("20Y", "DGS20"), ("30Y", "DGS30")]
TENORS = [t for t, _ in SERIES]
FMP_COLS = {"1M": "month1", "3M": "month3", "6M": "month6", "1Y": "year1", "2Y": "year2", "3Y": "year3", "5Y": "year5",
            "7Y": "year7", "10Y": "year10", "20Y": "year20", "30Y": "year30"}


def num(v):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return round(f, 3) if f == f else None


def from_fred():
    """{date: {tenor: value}} from FRED's public CSV download, full history."""
    import pandas as pd
    out, ok = {}, 0
    for tenor, sid in SERIES:
        try:
            r = requests.get("https://fred.stlouisfed.org/graph/fredgraph.csv", params={"id": sid}, timeout=90)
            r.raise_for_status()
            df = pd.read_csv(io.StringIO(r.text))
            df.columns = ["date", "v"]
            df["v"] = pd.to_numeric(df["v"], errors="coerce")
            df = df.dropna()
            for d, v in zip(df["date"], df["v"]):
                out.setdefault(str(d)[:10], {})[tenor] = round(float(v), 3)
            ok += 1
        except Exception as e:  # noqa
            print(f"  FRED fail {sid}: {e}")
    return out if ok >= 9 else {}


def from_fmp(start="1990-01-01"):
    out = {}
    if not fmp.on():
        return out
    try:
        rows = fmp.ranged("treasury-rates", start, dt.date.today())
    except Exception as e:  # noqa
        print(f"  FMP treasury fail: {e}")
        return out
    for r in rows:
        d = str(r.get("date", ""))[:10]
        if d:
            out[d] = {t: num(r.get(c)) for t, c in FMP_COLS.items() if num(r.get(c)) is not None}
    return out


def from_recent():
    """data/macro/yields.json (written by fetch_macro.py just before this) -> {date: {tenor: value}}."""
    try:
        y = json.loads(vault.read_bytes(DATA / "macro" / "yields.json"))
    except Exception:  # noqa
        return {}, None
    out = {}
    for t in y.get("tenors", []):
        for d, v in zip(y["d"], y["s"].get(t, [])):
            if num(v) is not None:
                out.setdefault(d, {})[t] = num(v)
    return out, y.get("src")


def load_existing():
    try:
        h = json.loads(vault.read_bytes(OUT))
        return {r[0]: {t: v for t, v in zip(h["tenors"], r[1:]) if v is not None} for r in h["rows"]}
    except Exception:  # noqa
        return {}


def merge(*layers):
    """Later layers win, tenor by tenor."""
    out = {}
    for layer in layers:
        for d, vals in layer.items():
            out.setdefault(d, {}).update({t: v for t, v in vals.items() if v is not None})
    return {d: v for d, v in out.items() if v}


def write(table, src):
    dates = sorted(table)
    first = {t: next((d for d in dates if t in table[d]), None) for t in TENORS}
    head = json.dumps({"tenors": TENORS, "first": first, "src": src, "n": len(dates),
                       "from": dates[0], "to": dates[-1]}, separators=(",", ":"))[:-1]
    lines = [json.dumps([d] + [table[d].get(t) for t in TENORS], separators=(",", ":")) for d in dates]
    text = head + ',"rows":[\n' + ",\n".join(lines) + "\n]}\n"
    OUT.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=OUT.parent, suffix=".tmp")
    with os.fdopen(fd, "wb") as f:
        f.write(vault.seal_bytes(text.encode()))
    os.chmod(tmp, 0o644)
    os.replace(tmp, OUT)


def main():
    old = load_existing()
    recent, rsrc = from_recent()
    fred = from_fred()
    base, src = fred, "FRED (H.15)"
    if not fred:
        got = from_fmp() if len(old) < 5000 else {}
        base, src = (got, "FMP") if got else ({}, "kept")
    table = merge(old, base, recent)
    if len(table) < max(200, len(old)):
        print(f"yield history: not enough data ({len(table)} days vs {len(old)} on file) — file left as is")
        update_status("yields_hist", {"ok": 0, "days": len(old)})
        return
    label = src if src != "kept" else "on file"
    if rsrc:
        label += f" · last 3 yrs {rsrc}"
    write(table, label)
    update_status("yields_hist", {"ok": 1, "days": len(table), "src": label})
    print(f"yield history: {len(table)} days, {min(table)} → {max(table)} ({label})")


if __name__ == "__main__":
    main()
