"""Watchdog. Runs every hour. Checks that every dataset is present, valid and fresh, then:
  * writes data/status/health.json (the app turns its badge amber and lists problems in Settings)
  * re-runs the job that fell behind (self-healing) when a GitHub token is available
  * opens / updates / closes a GitHub issue "Data health alert" — GitHub notifies you by email and phone push.
Exit code is always 0; problems are reported, not crashed on.
"""
import datetime as dt
import json
import os
import urllib.request
from zoneinfo import ZoneInfo

import vault
from common import DATA, load_json, save_json, safe_name, check_series, now_iso, is_free, parse_blend

ET = ZoneInfo("America/New_York")
# NYSE full-day closures (update each December)
HOLIDAYS = {"2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19", "2026-07-03",
            "2026-09-07", "2026-11-26", "2026-12-25", "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26",
            "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24"}
# The free edition's robot runs hourly in U.S. trading hours only (GitHub's free minutes), so quotes, futures and
# Hyperliquid are checked only then, and against a longer limit.
FREE = is_free()
FAST_H = 3.0 if FREE else 1.0
SLOW_H = 3.0 if FREE else 4.0      # round-the-clock feeds: re-run after FAST_H, alert after SLOW_H (GitHub starts timed runs late)
REPO = os.environ.get("GITHUB_REPOSITORY")
TOKEN = os.environ.get("GITHUB_TOKEN")


def _hrs():
    return "an hour" if FAST_H == 1 else f"{FAST_H:g} hours"


def age_h(iso):
    if not iso:
        return 1e9
    t = dt.datetime.fromisoformat(iso.replace("Z", "+00:00"))
    return (dt.datetime.now(dt.timezone.utc) - t).total_seconds() / 3600


def gh(method, path, body=None):
    req = urllib.request.Request(f"https://api.github.com/repos/{REPO}{path}", method=method,
                                 data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Authorization": f"Bearer {TOKEN}", "Accept": "application/vnd.github+json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        txt = r.read()
        return json.loads(txt) if txt else None


def held_tickers():
    """Everything in a saved model (past allocations and stand-ins too), its benchmark, a watchlist or the tracked funds."""
    w = load_json(DATA.parent / "config" / "workspace.json", {}) or {}
    out = [t for x in w.get("watchlists", []) for t in x.get("tickers", [])] + list(w.get("holdingsTrack", []))
    for m in w.get("models", []):
        out += parse_blend(m.get("benchmark", ""))
        for hs in [m.get("holdings", [])] + [v.get("holdings", []) for v in m.get("versions") or []]:
            out += [x for r in hs for x in (r.get("t"), r.get("proxy"))]
    return {str(t).strip().upper() for t in out if t}


def futures_open(now):
    d, hm = now.isoweekday(), now.hour * 100 + now.minute
    return (d == 7 and hm >= 1830) or (1 <= d <= 4 and not (1700 <= hm < 1830)) or (d == 5 and hm < 1645)


def main():
    now = dt.datetime.now(ET)
    problems, rerun = [], set()

    # 1. daily prices: present, valid, and as fresh as the market allows
    uni = load_json(DATA / "universe.json", {}) or {}
    spy = load_json(DATA / "prices" / "SPY.json", None)
    mkt_last = spy["d"][-1] if spy and spy.get("d") else None
    if not mkt_last:
        problems.append("SPY price history missing")
        rerun.add("daily.yml")
    else:
        # markets close by ~4pm ET; the 4:40pm run should have today's bar by 6pm ET
        expect = now.date() if now.hour >= 18 else now.date() - dt.timedelta(days=1)
        while expect.weekday() >= 5 or expect.isoformat() in HOLIDAYS:
            expect -= dt.timedelta(days=1)
        if mkt_last < expect.isoformat():
            # GitHub often starts the evening run hours late: re-run at once, but alert only once the evening has passed
            if not (expect == now.date() and now.hour < 22):
                problems.append(f"Daily prices are behind (last bar {mkt_last}, expected {expect})")
            rerun.add("daily.yml")
        stale, invalid, ended, held = [], [], [], held_tickers()
        for t in uni.get("tickers", []):
            s = load_json(DATA / "prices" / f"{safe_name(t)}.json", None)
            if s is None or check_series(s, t):
                invalid.append(t)
                continue
            # mutual-fund NAVs can post a day late; anything two+ trading days behind the market is stale
            if s["d"][-1] < mkt_last and _tdays(s["d"][-1], mkt_last) >= 2 and not t.startswith("^"):
                # closed, merged or renamed: nothing to download any more. Only worth an alert if it is still in use
                (ended if _tdays(s["d"][-1], mkt_last) > 40 and t not in held else stale).append(t)
        if ended:
            print("no longer trading, not in any model or watchlist:", ", ".join(ended))
        if invalid:
            problems.append(f"Unreadable price files: {', '.join(invalid[:8])}")
            rerun.add("daily.yml")
        if stale:
            problems.append(f"Stale prices: {', '.join(stale[:10])}{' …' if len(stale) > 10 else ''}")
            rerun.add("daily.yml")
    miss = (load_json(DATA / "status" / "prices.json", {}) or {}).get("missing") or []
    if miss:
        problems.append(f"Tickers the last run could not download: {', '.join(miss[:10])}")

    # 2. holdings
    hl = (load_json(DATA / "status" / "holdings.json", {}) or {}).get("log", [])
    failed = [x["t"] for x in hl if not x.get("ok")]
    if FREE:      # bond and cash funds list no holdings on Yahoo; only a fund that has a holdings file and lost it counts
        failed = [t for t in failed if (DATA / "holdings" / safe_name(t) / "latest.json").exists()]
    if failed:
        problems.append(f"Holdings not refreshed: {', '.join(failed)}")

    # 3. intraday / overnight / hyperliquid freshness
    trading = now.isoweekday() <= 5 and 12 <= now.hour < 16 and now.date().isoformat() not in HOLIDAYS
    if futures_open(now) and (trading or not FREE):
        o = load_json(DATA / "overnight.json", {}) or {}
        if age_h(o.get("at")) > SLOW_H:
            problems.append(f"Futures board is more than {SLOW_H:g} hours old")
        if age_h(o.get("at")) > FAST_H:
            rerun.add("intraday.yml")
    hyp = load_json(DATA / "hyperliquid.json", {}) or {}
    if age_h(hyp.get("at")) > SLOW_H and (trading or not FREE):
        problems.append(f"Hyperliquid snapshot is more than {SLOW_H:g} hours old")
    if age_h(hyp.get("at")) > FAST_H and (trading or not FREE):
        rerun.add("intraday.yml")
    if now.isoweekday() <= 5 and 10 <= now.hour < 16:
        q = load_json(DATA / "quotes.json", {}) or {}
        if age_h(q.get("at")) > FAST_H and (trading or not FREE):
            problems.append(f"Intraday quotes are more than {_hrs()} old")
            rerun.add("intraday.yml")

    # 4. FMP datasets (only once the FMP robot has produced them)
    for f, label, hrs, job in (("market/sectors.json", "Sector performance", 30, "daily.yml"), ("macro/econ.json", "Economic data", 30, "daily.yml"),
                               ("market/screener.json", "Screener", 54, "daily.yml"), ("calendar.json", "Calendars", 30, "daily.yml")):
        j = load_json(DATA / f, None)
        if j is not None and age_h(j.get("at")) > hrs and now.isoweekday() <= 6:
            problems.append(f"{label} data is more than {hrs} hours old")
            rerun.add(job)
    if now.isoweekday() <= 5 and 10 <= now.hour < 16:
        p = load_json(DATA / "market" / "pulse.json", None)
        if p is not None and age_h(p.get("at")) > 1.0 and "free edition" not in str(p.get("src")):   # the free one is daily
            problems.append("Market pulse (movers, commodities, FX) is more than an hour old")
            rerun.add("intraday.yml")

    # 5. workspace file must parse (it is the GitHub copy of your models & watchlists)
    wsf = DATA.parent / "config" / "workspace.json"
    if wsf.exists():
        try:
            w = json.loads(vault.read_bytes(wsf))
            assert isinstance(w.get("models"), list) and isinstance(w.get("watchlists"), list)
        except Exception:  # noqa
            problems.append("config/workspace.json is unreadable — restore from its GitHub history or the app's version list")

    # 6. the nightly copy to the owner's private archive (history.yml) does nothing without its token, and used to say nothing
    if not FREE and os.environ.get("HISTORY_ON") == "false":
        problems.append("The private archive copy is off: add the HISTORY_TOKEN secret (Settings > Secrets and variables > Actions)")

    ok = not problems
    prev = load_json(DATA / "status" / "health.json", {}) or {}
    same = prev.get("problems") == problems
    # only rewrite when the verdict changes (keeps the commit history quiet)
    if not same or "at" not in prev:
        save_json(DATA / "status" / "health.json", {"at": now_iso(), "ok": ok, "problems": problems}, compact=False)
    print("OK" if ok else "PROBLEMS:\n  " + "\n  ".join(problems))

    if not (REPO and TOKEN):
        return
    # self-heal: re-run whichever job fell behind (at most once per 3 hours per job)
    healed = prev.get("healed", {}) if same else {}
    for wf in sorted(rerun):
        if age_h(healed.get(wf)) < 3:
            continue
        try:
            gh("POST", f"/actions/workflows/{wf}/dispatches", {"ref": os.environ.get("GITHUB_REF_NAME", "main")})
            healed[wf] = now_iso()
            print("re-ran", wf)
        except Exception as e:  # noqa
            print("could not re-run", wf, e)
    if rerun:
        cur = load_json(DATA / "status" / "health.json", {}) or {}
        cur["healed"] = healed
        save_json(DATA / "status" / "health.json", cur, compact=False)
    alert(problems, same)


def alert(problems, same):
    try:
        issues = gh("GET", "/issues?state=open&labels=data-health&per_page=5") or []
    except Exception as e:  # noqa
        print("issue lookup failed", e)
        return
    body = "The Research Terminal data watchdog found:\n\n" + "\n".join(f"- {p}" for p in problems) + \
        "\n\nIt has already re-run the affected job where it could. This issue closes itself when everything checks out."
    if problems and not issues:
        gh("POST", "/issues", {"title": "Data health alert", "body": body, "labels": ["data-health"]})
    elif problems and issues and not same:
        gh("PATCH", f"/issues/{issues[0]['number']}", {"body": body})
        gh("POST", f"/issues/{issues[0]['number']}/comments", {"body": "Update:\n" + "\n".join(f"- {p}" for p in problems)})
    elif not problems:
        for i in issues:
            gh("POST", f"/issues/{i['number']}/comments", {"body": "✅ All data checks pass again."})
            gh("PATCH", f"/issues/{i['number']}", {"state": "closed"})


def _tdays(a, b):
    """Weekdays strictly after a up to and including b."""
    d, n = dt.date.fromisoformat(a), 0
    end = dt.date.fromisoformat(b)
    while d < end:
        d += dt.timedelta(days=1)
        n += d.weekday() < 5 and d.isoformat() not in HOLIDAYS
    return n


if __name__ == "__main__":
    main()
