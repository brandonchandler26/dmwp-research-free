"""FOMC policy decisions: every fed funds target change since 1995 plus the no-change ("hold") meetings,
the upcoming meeting schedule, and a decision-day clock so the robot picks up a new decision the same afternoon.

  data/macro/fomc.json {
    at, src,
    decisions: [{d: announcement date (ET), lo, hi, chg: bp on the upper bound, uns: 1 if unscheduled, eff?, src}],
    upcoming:  [{d: last day of the meeting = decision day, sep: 1 if Summary of Economic Projections}],
    backfill:  {...}   # one-time FMP pass for 2009-2019 hold meetings
  }

Sources, in order: the history below (federalreserve.gov "Open Market Operations" table, the Fed's FOMC
statements and calendars), then FMP's economic calendar ("Fed Interest Rate Decision", actual = upper bound) for
new decisions and upcoming dates, then FRED DFEDTARU/DFEDTARL as an independent cross-check of every change
since the target range began (Dec 16, 2008). Nothing already on file is ever removed; mismatches go to the status file.

  python scripts/fetch_fomc.py           full run (daily.yml)
  python scripts/fetch_fomc.py --if-due  decision-day clock (intraday.yml, every 15 min): exits at once unless a
                                         meeting's 2:00 pm ET statement is out and its decision isn't on file yet
"""
import datetime as dt
import io
import sys
from zoneinfo import ZoneInfo

from common import DATA, load_json, now_iso, save_json, update_status

OUT = DATA / "macro" / "fomc.json"
ET = ZoneInfo("America/New_York")

# (announcement date, upper, lower, change in bp on the upper bound, unscheduled)
# Before Dec 16, 2008 the target was a single rate (lower = upper). Changes measured on the upper bound;
# Dec 16, 2008 went from 1% to a 0-0.25% range (the Fed lists it as a 75-100 bp cut).
H = [
    ("1995-02-01", 6.00, 6.00, 50, 0), ("1995-07-06", 5.75, 5.75, -25, 0), ("1995-12-19", 5.50, 5.50, -25, 0),
    ("1996-01-31", 5.25, 5.25, -25, 0), ("1997-03-25", 5.50, 5.50, 25, 0),
    ("1998-09-29", 5.25, 5.25, -25, 0), ("1998-10-15", 5.00, 5.00, -25, 1), ("1998-11-17", 4.75, 4.75, -25, 0),
    ("1999-06-30", 5.00, 5.00, 25, 0), ("1999-08-24", 5.25, 5.25, 25, 0), ("1999-11-16", 5.50, 5.50, 25, 0),
    ("2000-02-02", 5.75, 5.75, 25, 0), ("2000-03-21", 6.00, 6.00, 25, 0), ("2000-05-16", 6.50, 6.50, 50, 0),
    ("2000-06-28", 6.50, 6.50, 0, 0), ("2000-08-22", 6.50, 6.50, 0, 0), ("2000-10-03", 6.50, 6.50, 0, 0),
    ("2000-11-15", 6.50, 6.50, 0, 0), ("2000-12-19", 6.50, 6.50, 0, 0),
    ("2001-01-03", 6.00, 6.00, -50, 1), ("2001-01-31", 5.50, 5.50, -50, 0), ("2001-03-20", 5.00, 5.00, -50, 0),
    ("2001-04-18", 4.50, 4.50, -50, 1), ("2001-05-15", 4.00, 4.00, -50, 0), ("2001-06-27", 3.75, 3.75, -25, 0),
    ("2001-08-21", 3.50, 3.50, -25, 0), ("2001-09-17", 3.00, 3.00, -50, 1), ("2001-10-02", 2.50, 2.50, -50, 0),
    ("2001-11-06", 2.00, 2.00, -50, 0), ("2001-12-11", 1.75, 1.75, -25, 0),
    ("2002-01-30", 1.75, 1.75, 0, 0), ("2002-03-19", 1.75, 1.75, 0, 0), ("2002-05-07", 1.75, 1.75, 0, 0),
    ("2002-06-26", 1.75, 1.75, 0, 0), ("2002-08-13", 1.75, 1.75, 0, 0), ("2002-09-24", 1.75, 1.75, 0, 0),
    ("2002-11-06", 1.25, 1.25, -50, 0), ("2002-12-10", 1.25, 1.25, 0, 0),
    ("2003-01-29", 1.25, 1.25, 0, 0), ("2003-03-18", 1.25, 1.25, 0, 0), ("2003-05-06", 1.25, 1.25, 0, 0),
    ("2003-06-25", 1.00, 1.00, -25, 0), ("2003-08-12", 1.00, 1.00, 0, 0), ("2003-09-16", 1.00, 1.00, 0, 0),
    ("2003-10-28", 1.00, 1.00, 0, 0), ("2003-12-09", 1.00, 1.00, 0, 0),
    ("2004-01-28", 1.00, 1.00, 0, 0), ("2004-03-16", 1.00, 1.00, 0, 0), ("2004-05-04", 1.00, 1.00, 0, 0),
    ("2004-06-30", 1.25, 1.25, 25, 0), ("2004-08-10", 1.50, 1.50, 25, 0), ("2004-09-21", 1.75, 1.75, 25, 0),
    ("2004-11-10", 2.00, 2.00, 25, 0), ("2004-12-14", 2.25, 2.25, 25, 0),
    ("2005-02-02", 2.50, 2.50, 25, 0), ("2005-03-22", 2.75, 2.75, 25, 0), ("2005-05-03", 3.00, 3.00, 25, 0),
    ("2005-06-30", 3.25, 3.25, 25, 0), ("2005-08-09", 3.50, 3.50, 25, 0), ("2005-09-20", 3.75, 3.75, 25, 0),
    ("2005-11-01", 4.00, 4.00, 25, 0), ("2005-12-13", 4.25, 4.25, 25, 0),
    ("2006-01-31", 4.50, 4.50, 25, 0), ("2006-03-28", 4.75, 4.75, 25, 0), ("2006-05-10", 5.00, 5.00, 25, 0),
    ("2006-06-29", 5.25, 5.25, 25, 0), ("2006-08-08", 5.25, 5.25, 0, 0), ("2006-09-20", 5.25, 5.25, 0, 0),
    ("2006-10-25", 5.25, 5.25, 0, 0), ("2006-12-12", 5.25, 5.25, 0, 0),
    ("2007-01-31", 5.25, 5.25, 0, 0), ("2007-03-21", 5.25, 5.25, 0, 0), ("2007-05-09", 5.25, 5.25, 0, 0),
    ("2007-06-28", 5.25, 5.25, 0, 0), ("2007-08-07", 5.25, 5.25, 0, 0), ("2007-09-18", 4.75, 4.75, -50, 0),
    ("2007-10-31", 4.50, 4.50, -25, 0), ("2007-12-11", 4.25, 4.25, -25, 0),
    ("2008-01-22", 3.50, 3.50, -75, 1), ("2008-01-30", 3.00, 3.00, -50, 0), ("2008-03-18", 2.25, 2.25, -75, 0),
    ("2008-04-30", 2.00, 2.00, -25, 0), ("2008-06-25", 2.00, 2.00, 0, 0), ("2008-08-05", 2.00, 2.00, 0, 0),
    ("2008-09-16", 2.00, 2.00, 0, 0), ("2008-10-08", 1.50, 1.50, -50, 1), ("2008-10-29", 1.00, 1.00, -50, 0),
    ("2008-12-16", 0.25, 0.00, -75, 0),
    ("2015-12-16", 0.50, 0.25, 25, 0), ("2016-12-14", 0.75, 0.50, 25, 0),
    ("2017-03-15", 1.00, 0.75, 25, 0), ("2017-06-14", 1.25, 1.00, 25, 0), ("2017-12-13", 1.50, 1.25, 25, 0),
    ("2018-03-21", 1.75, 1.50, 25, 0), ("2018-06-13", 2.00, 1.75, 25, 0), ("2018-09-26", 2.25, 2.00, 25, 0),
    ("2018-12-19", 2.50, 2.25, 25, 0),
    ("2019-07-31", 2.25, 2.00, -25, 0), ("2019-09-18", 2.00, 1.75, -25, 0), ("2019-10-30", 1.75, 1.50, -25, 0),
    ("2020-03-03", 1.25, 1.00, -50, 1), ("2020-03-15", 0.25, 0.00, -100, 1),
    ("2020-04-29", 0.25, 0.00, 0, 0), ("2020-06-10", 0.25, 0.00, 0, 0), ("2020-07-29", 0.25, 0.00, 0, 0),
    ("2020-09-16", 0.25, 0.00, 0, 0), ("2020-11-05", 0.25, 0.00, 0, 0), ("2020-12-16", 0.25, 0.00, 0, 0),
    ("2021-01-27", 0.25, 0.00, 0, 0), ("2021-03-17", 0.25, 0.00, 0, 0), ("2021-04-28", 0.25, 0.00, 0, 0),
    ("2021-06-16", 0.25, 0.00, 0, 0), ("2021-07-28", 0.25, 0.00, 0, 0), ("2021-09-22", 0.25, 0.00, 0, 0),
    ("2021-11-03", 0.25, 0.00, 0, 0), ("2021-12-15", 0.25, 0.00, 0, 0),
    ("2022-01-26", 0.25, 0.00, 0, 0),
    ("2022-03-16", 0.50, 0.25, 25, 0), ("2022-05-04", 1.00, 0.75, 50, 0), ("2022-06-15", 1.75, 1.50, 75, 0),
    ("2022-07-27", 2.50, 2.25, 75, 0), ("2022-09-21", 3.25, 3.00, 75, 0), ("2022-11-02", 4.00, 3.75, 75, 0),
    ("2022-12-14", 4.50, 4.25, 50, 0),
    ("2023-02-01", 4.75, 4.50, 25, 0), ("2023-03-22", 5.00, 4.75, 25, 0), ("2023-05-03", 5.25, 5.00, 25, 0),
    ("2023-06-14", 5.25, 5.00, 0, 0), ("2023-07-26", 5.50, 5.25, 25, 0), ("2023-09-20", 5.50, 5.25, 0, 0),
    ("2023-11-01", 5.50, 5.25, 0, 0), ("2023-12-13", 5.50, 5.25, 0, 0),
    ("2024-01-31", 5.50, 5.25, 0, 0), ("2024-03-20", 5.50, 5.25, 0, 0), ("2024-05-01", 5.50, 5.25, 0, 0),
    ("2024-06-12", 5.50, 5.25, 0, 0), ("2024-07-31", 5.50, 5.25, 0, 0), ("2024-09-18", 5.00, 4.75, -50, 0),
    ("2024-11-07", 4.75, 4.50, -25, 0), ("2024-12-18", 4.50, 4.25, -25, 0),
    ("2025-01-29", 4.50, 4.25, 0, 0), ("2025-03-19", 4.50, 4.25, 0, 0), ("2025-05-07", 4.50, 4.25, 0, 0),
    ("2025-06-18", 4.50, 4.25, 0, 0), ("2025-07-30", 4.50, 4.25, 0, 0), ("2025-09-17", 4.25, 4.00, -25, 0),
    ("2025-10-29", 4.00, 3.75, -25, 0), ("2025-12-10", 3.75, 3.50, -25, 0),
    ("2026-01-28", 3.75, 3.50, 0, 0), ("2026-03-18", 3.75, 3.50, 0, 0), ("2026-04-29", 3.75, 3.50, 0, 0),
    ("2026-06-17", 3.75, 3.50, 0, 0), ("2026-07-29", 3.75, 3.50, 0, 0), ("2026-09-16", 4.00, 3.75, 25, 0),
    ("2026-10-28", 4.00, 3.75, 0, 0), ("2026-12-09", 4.25, 4.00, 25, 0),
]
# Scheduled meetings (last day = statement day, 2:00 pm ET), from federalreserve.gov/monetarypolicy/fomccalendars.htm.
# * = Summary of Economic Projections. FMP's calendar adds later years as the Fed publishes them.
SCHEDULE = [("2026-01-28", 0), ("2026-03-18", 1), ("2026-04-29", 0), ("2026-06-17", 1), ("2026-07-29", 0),
            ("2026-09-16", 1), ("2026-10-28", 0), ("2026-12-09", 1),
            ("2027-01-27", 0), ("2027-03-17", 1), ("2027-04-28", 0), ("2027-06-09", 1), ("2027-07-28", 0),
            ("2027-09-15", 1), ("2027-10-27", 0), ("2027-11-17", 1)]
STATEMENT_ET = (14, 0)   # statements come out at 2:00 pm ET


def et_now():
    return dt.datetime.now(ET)


def rnd(x):
    return None if x is None else round(float(x), 2)


def load():
    cur = load_json(OUT, {}) or {}
    by = {r["d"]: dict(r) for r in cur.get("decisions", []) if r.get("d")}
    for d, hi, lo, chg, uns in H:   # the history above is authoritative for its own dates
        by[d] = {**by.get(d, {}), "d": d, "hi": hi, "lo": lo, "chg": chg, **({"uns": 1} if uns else {}), "src": by.get(d, {}).get("src", "Fed")}
        if not uns:
            by[d].pop("uns", None)
    up = {d: s for d, s in SCHEDULE}
    for u in cur.get("upcoming", []):
        up.setdefault(u["d"], u.get("sep", 0))
    return cur, by, up


def due(by, up, now=None):
    """The decision-day clock: a meeting whose statement time has passed (within the last 10 days) and isn't on file."""
    now = now or et_now()
    today = now.date().isoformat()
    after = (now.hour, now.minute) >= STATEMENT_ET
    lo = (now.date() - dt.timedelta(days=10)).isoformat()
    return [d for d in sorted(up) if lo <= d <= today and (d < today or after) and d not in by]


def from_fmp(by, up, start, end, notes, holds_only=False):
    """FMP economic calendar: 'Fed Interest Rate Decision' (U.S.), actual = upper bound of the target range."""
    import fmp
    rows = fmp.get("economic-calendar", **{"from": start.isoformat(), "to": end.isoformat()}) or []
    n = 0
    for r in rows:
        if r.get("country") != "US" or "Fed Interest Rate Decision" not in str(r.get("event", "")):
            continue
        ts = str(r.get("date", ""))[:16].replace(" ", "T")
        try:   # FMP dates are UTC; the decision date is the ET calendar day
            d = dt.datetime.fromisoformat(ts).replace(tzinfo=dt.timezone.utc).astimezone(ET).date().isoformat()
        except ValueError:
            d = ts[:10]
        act, prev = r.get("actual"), r.get("previous")
        if act is None:
            if d >= et_now().date().isoformat():
                up.setdefault(d, 0)
            continue
        act = rnd(act)
        chg = round((act - rnd(prev)) * 100) if prev is not None else None
        if holds_only and chg != 0:
            continue
        if d in by:
            if abs(by[d]["hi"] - act) > 0.001:
                notes.append(f"FMP {d}: upper {act} vs file {by[d]['hi']}")
            continue
        if chg is None:
            notes.append(f"FMP {d}: no prior rate, skipped"); continue
        lo = 0.0 if act <= 0.25 else rnd(act - 0.25)
        by[d] = {"d": d, "hi": act, "lo": lo, "chg": chg, "src": "FMP"}
        if d not in up and not holds_only:
            by[d]["uns"] = 1
        n += 1
    return n


def fred(sid, start):
    import pandas as pd
    import requests
    r = requests.get("https://fred.stlouisfed.org/graph/fredgraph.csv", params={"id": sid, "cosd": start}, timeout=60)
    df = pd.read_csv(io.StringIO(r.text))
    df.columns = ["date", "v"]
    df["v"] = pd.to_numeric(df["v"], errors="coerce")
    return df.dropna()


def check_fred(by, notes):
    """FRED target range: every change since Dec 16, 2008. FRED stamps the effective date; since Dec 2015 that is the
    day after the statement (Mar 15, 2020 was a Sunday statement effective Monday)."""
    hi = fred("DFEDTARU", "2008-12-16")
    lo = dict(zip(*fred("DFEDTARL", "2008-12-16").values.T))
    prev, added = None, 0
    for d, v in zip(hi["date"], hi["v"]):
        v = rnd(v)
        if prev is not None and abs(v - prev) > 0.001:
            eff = dt.date.fromisoformat(d)
            ann = (eff - dt.timedelta(days=1)).isoformat() if d >= "2015-12-01" else d
            hit = by.get(ann)
            if hit is None:
                near = [k for k in by if abs((dt.date.fromisoformat(k) - eff).days) <= 3 and abs(by[k]["hi"] - v) < 0.001 and by[k]["chg"]]
                if near:
                    notes.append(f"FRED {d}: matched {near[0]} (date offset)")
                else:
                    by[ann] = {"d": ann, "eff": d, "hi": v, "lo": rnd(lo.get(d, v - 0.25)), "chg": round((v - prev) * 100), "src": "FRED"}
                    added += 1
                    notes.append(f"FRED {d}: change to {v} added as {ann}")
            else:
                hit["eff"] = d
                if abs(hit["hi"] - v) > 0.001:
                    notes.append(f"FRED {d}: upper {v} vs file {hit['hi']} on {ann}")
        prev = v
    return added + holds_from_fred(by, dict(zip(hi["date"], (rnd(v) for v in hi["v"]))), notes)


def holds_from_fred(by, hi, notes, sched=None):
    """A scheduled meeting that nothing else reported and that left FRED's daily target range unchanged two days later was a
    hold. Without an FMP key (free edition) this is the only source for no-change meetings."""
    n = 0
    last = max(hi) if hi else ""
    for d, _ in (sched if sched is not None else SCHEDULE):
        after = (dt.date.fromisoformat(d) + dt.timedelta(days=2)).isoformat()
        if d in by or after > last:
            continue
        a, b = hi.get(d), hi.get(after)
        if a is not None and b is not None and abs(a - b) < 0.001:
            by[d] = {"d": d, "hi": a, "lo": 0.0 if a <= 0.25 else rnd(a - 0.25), "chg": 0, "src": "FRED"}
            notes.append(f"FRED: target range unchanged after the {d} meeting, recorded as a hold"); n += 1
    return n


def main():
    if_due = "--if-due" in sys.argv
    cur, by, up = load()
    pending = due(by, up)
    if if_due and not pending:
        print("fomc: no decision due"); return
    notes, src, n_fmp, n_fred = [], ["Fed"], 0, 0
    today = et_now().date()
    try:
        import fmp
        if fmp.on():
            n_fmp = from_fmp(by, up, today - dt.timedelta(days=120), today + dt.timedelta(days=420), notes)
            src.append("FMP")
            bf = cur.get("backfill") or {}
            if not if_due and not bf.get("done"):   # one time: hold meetings 2009-2019 (the history above lists changes only)
                got = 0
                for y in range(2009, 2020):
                    for q in range(4):
                        a = dt.date(y, 3 * q + 1, 1)
                        b = (dt.date(y + (q == 3), (3 * q + 4) % 12 or 12, 1) - dt.timedelta(days=1))
                        try:
                            got += from_fmp(by, up, a, b, notes, holds_only=True)
                        except Exception as e:  # noqa
                            notes.append(f"backfill {a}: {e}")
                cur["backfill"] = {"done": 1, "holds": got, "at": now_iso()}
    except Exception as e:  # noqa
        notes.append(f"FMP fail: {e}")
    if not if_due:
        try:
            n_fred = check_fred(by, notes)
            src.append("FRED")
        except Exception as e:  # noqa
            notes.append(f"FRED fail: {e}")
    dec = sorted(by.values(), key=lambda r: r["d"])
    have = set(by)
    upcoming = [{"d": d, **({"sep": 1} if s else {})} for d, s in sorted(up.items()) if d >= today.isoformat() and d not in have]
    still = due(by, up)
    out = {"at": now_iso(), "src": " + ".join(src), "decisions": dec, "upcoming": upcoming,
           "checked": now_iso(), **({"waiting": still} if still else {}), **({"backfill": cur["backfill"]} if cur.get("backfill") else {})}
    old = {k: v for k, v in cur.items() if k not in ("at", "checked")}
    new = {k: v for k, v in out.items() if k not in ("at", "checked")}
    if new != old or not cur:
        save_json(OUT, out)
    update_status("fomc", {"ok": len(dec), "fmp_new": n_fmp, "fred_new": n_fred, "waiting": still, "notes": notes[-20:], "mode": "if-due" if if_due else "full"})
    print(f"fomc: {len(dec)} decisions, {len(upcoming)} upcoming, +{n_fmp} FMP, +{n_fred} FRED, waiting {still}")
    for x in notes:
        print("  ", x)


if __name__ == "__main__":
    main()
