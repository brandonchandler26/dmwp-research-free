"""Capital-gain distributions for every ETF and mutual fund the robot tracks.

FMP's dividend history (already in data/actions/<T>.json) doesn't say whether a payment was income or a capital
gain, and FMP has no capital-gain endpoint. This script adds:
  * capital-gain distributions per share by ex-date from Yahoo Finance (yfinance Ticker.capital_gains), which
    reports them separately from income dividends;
  * the short-term / long-term split where the fund company publishes it. iShares posts one table per year with
    short-term and long-term $/share, total, % of NAV, ex-date and pay date for every ETF that paid a gain
    (https://www.ishares.com/us/capital-gains-distributions).
Writes data/distributions/<T>.json: {"t", "cg": [[ex, amount, short, long, pay, pctNav, src], ...], "at"}.
Rows are merged with what's on file, so history kept from earlier runs is never lost. Outside capital-gain season
(Nov–Jan) a fund is re-checked at most every 5 days to keep the run short.
"""
import datetime as dt
import html
import re
import sys
import time

import requests

from common import DATA, load_json, save_json, safe_name, universe, update_status

OUT = DATA / "distributions"
UA = {"User-Agent": "Mozilla/5.0 (research robot; contact via GitHub repo)"}


def ishares_splits():
    """{ticker: {ex_iso: (short, long, total, pct, pay_iso)}} from the iShares capital-gain table."""
    out = {}
    try:
        r = requests.get("https://www.ishares.com/us/capital-gains-distributions", headers=UA, timeout=60)
        if r.status_code != 200:
            print(f"  iShares page: HTTP {r.status_code}")
            return out
        for row in re.findall(r"<tr[^>]*>(.*?)</tr>", r.text, flags=re.S | re.I):
            cells = [html.unescape(re.sub(r"<[^>]+>", " ", c)).strip() for c in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", row, flags=re.S | re.I)]
            cells = [re.sub(r"\s+", " ", c) for c in cells]
            if len(cells) < 7:
                continue
            m = re.search(r"\(([A-Z][A-Z0-9.]{0,6})\)\s*$", cells[0])
            if not m:
                continue
            num = lambda s: float(s.replace("$", "").replace(",", "").replace("%", "")) if re.match(r"^-?\$?[\d,.]+%?$", s.strip()) else 0.0
            ex, pay = to_iso(cells[5]), to_iso(cells[6])
            if not ex:
                continue
            out.setdefault(m.group(1), {})[ex] = (num(cells[1]), num(cells[2]), num(cells[3]), num(cells[4]), pay)
        print(f"  iShares capital-gain table: {sum(len(v) for v in out.values())} rows for {len(out)} ETFs")
    except Exception as e:  # noqa
        print(f"  iShares page failed: {e}")
    return out


def to_iso(s):
    s = (s or "").strip()
    for f in ("%m/%d/%y", "%m/%d/%Y", "%Y-%m-%d", "%b %d, %Y"):
        try:
            return dt.datetime.strptime(s, f).date().isoformat()
        except ValueError:
            pass
    return None


def yahoo_cg(t):
    import yfinance as yf
    s = yf.Ticker(t).capital_gains
    if s is None or len(s) == 0:
        return []
    return [[i.strftime("%Y-%m-%d"), round(float(v), 6)] for i, v in s.items() if v and float(v) > 0]


DATE_CELL = re.compile(r"^[A-Z][a-z]{2} \d{1,2}, \d{4}$|^\d{1,2}/\d{1,2}/\d{2,4}$")


def _cells(row):
    if "|" in row and "<t" not in row.lower():
        cells = [c.strip() for c in row.strip().strip("|").split("|")]
    else:
        cells = [html.unescape(re.sub(r"<[^>]+>", " ", c)) for c in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", row, flags=re.S | re.I)]
    return [re.sub(r"\s+", " ", c).strip() for c in cells]


def _money(s):
    s = s.replace("$", "").replace(",", "").strip()
    return float(s) if re.match(r"^-?\d+(\.\d+)?$", s) else None


def parse_issuer_dists(text):
    """Distribution rows from a fund company's product page (iShares: Ex-Date | Record Date | Payable Date | Total |
    Income | Short-Term Capital Gains | Long-Term Capital Gains | Return of Capital). A row is kept only when its parts
    add up to its total, so a misread column can't slip through. -> [(ex, pay, total, income, st, lt)]"""
    out = []
    rows = re.findall(r"<tr[^>]*>(.*?)</tr>", text, flags=re.S | re.I) or [l for l in text.splitlines() if l.count("|") >= 8]
    for row in rows:
        c = _cells(row)
        if len(c) < 8 or not all(DATE_CELL.match(x) for x in c[:3]):
            continue
        v = [_money(x) for x in c[3:8]]
        if any(x is None for x in v):
            continue
        tot, inc, st, lt, roc = v
        if tot <= 0 or abs(inc + st + lt + roc - tot) > max(0.0005, 0.001 * tot):
            continue
        d = sorted(filter(None, (to_iso(c[0]), to_iso(c[1]))))
        out.append((d[0], to_iso(c[2]), tot, inc, st, lt))
    return out


def price_gaps(t, days=500):
    """Payouts the corrected price file shows that the dividend list (FMP) doesn't cover. Dec 2026 audit: EWY paid
    $16.081677 on Dec 15 2026 ($5.981802 income + $10.099875 short-term gain, iShares), FMP listed only the $5.98 and
    no capital-gain feed had a single row, so the fund page said "no capital-gain distributions on record". On a day the
    adjustment factor f = ac/c steps up, the payout is close_before x (1 - f_before / f_after).
    -> [(ex, gap $/share, close before)]"""
    p = load_json(DATA / "prices" / f"{safe_name(t)}.json", None)
    a = load_json(DATA / "actions" / f"{safe_name(t)}.json", None) or {}
    if not p or not p.get("d") or len(p["d"]) < 3:
        return []
    d, c, ac = p["d"], p["c"], p["ac"]
    since = (dt.date.today() - dt.timedelta(days=days)).isoformat()
    divs = [(x[0], float(x[1])) for x in a.get("divs", []) if x and x[0] and x[1]]
    day = lambda s: dt.date.fromisoformat(s[:10])
    out = []
    for i in range(1, len(d)):
        if d[i] < since or not (c[i] and c[i - 1] and ac[i] and ac[i - 1]):
            continue
        f0, f1 = ac[i - 1] / c[i - 1], ac[i] / c[i]
        if f1 <= f0 * 1.0005:
            continue
        y = c[i - 1] * (1 - f0 / f1)
        rec = sum(v for x, v in divs if abs((day(x) - day(d[i])).days) <= 4)
        gap = y - rec
        if gap > max(0.01 * c[i - 1], 0.05):     # the size common.repair_adjusted vets (min_y); smaller steps aren't checked
            out.append((d[i], round(gap, 6), c[i - 1]))
    return out


def issuer_dists(t):
    """The fund company's own distribution table, via the product page FMP lists for the fund (iShares/BlackRock
    pages only; others have no table we can read). [] when there is no page or no FMP key."""
    try:
        import fmp
        if not fmp.KEY:
            return []
        info = fmp.get("etf/info", symbol=t) or []
        url = (info[0] if isinstance(info, list) and info else info or {}).get("website") or ""
        if not re.search(r"ishares\.com|blackrock\.com", url):
            return []
        r = requests.get(url, headers=UA, timeout=60)
        return parse_issuer_dists(r.text) if r.status_code == 200 else []
    except Exception as e:  # noqa
        print(f"  {t}: issuer page failed: {e}")
        return []


def add_gaps(t, rows, gaps, issuer):
    """Fill each price gap from the fund company's table when it lists that ex-date (±4 days), else record the gap as
    an estimate, plainly labelled. Never overwrites a row already on file for that date."""
    day = lambda s: dt.date.fromisoformat(s[:10])
    for ex, gap, before in gaps:
        near = [k for k in rows if abs((day(k) - day(ex)).days) <= 4]
        if near and not all(str(rows[k][6]).startswith("estimated") for k in near):
            continue
        hit = next((r for r in issuer if abs((day(r[0]) - day(ex)).days) <= 4 and r[4] + r[5] > 0), None)
        if near and not hit:
            continue
        for k in near:
            rows.pop(k)
        if hit:
            iex, pay, tot, inc, st, lt = hit
            rows[iex] = [iex, round(st + lt, 6), st, lt, pay, round((st + lt) / before * 100, 4), "fund company page"]
        else:
            rows[ex] = [ex, gap, None, None, None, round(gap / before * 100, 4),
                        "estimated from the price drop (not yet confirmed by the fund company)"]
    return rows


def main():
    meta = load_json(DATA / "meta.json", {}) or {}
    only = [a.upper() for a in sys.argv[1:] if not a.startswith("-")]
    funds = [t for t in universe() if (meta.get(t) or {}).get("type") in ("ETF", "MUTUALFUND")]
    if only:
        funds = [t for t in funds if t in only] or only
    today = dt.date.today()
    season = today.month in (11, 12, 1)
    ish = ishares_splits()
    n_new = n_cg = n_yahoo = n_est = 0
    yahoo_fail = 0
    for t in funds:
        path = OUT / f"{safe_name(t)}.json"
        old = load_json(path, {}) or {}
        last = old.get("at", "")[:10]
        fresh = last and (today - dt.date.fromisoformat(last)).days < 5
        rows = {r[0]: r for r in old.get("cg", [])}
        fetched = not (fresh and not season and t not in ish and not only)
        if fetched:
            try:
                for ex, amt in yahoo_cg(t):
                    n_yahoo += 1
                    r = rows.get(ex) or [ex, amt, None, None, None, None, "Yahoo"]
                    r[1] = amt
                    if str(r[6]).startswith("estimated"):
                        r[6] = "Yahoo"
                    rows[ex] = r
            except Exception as e:  # noqa
                yahoo_fail += 1
                print(f"  {t}: Yahoo capital gains failed: {e}")
            time.sleep(0.25)
        for ex, (st, lt, tot, pct, pay) in (ish.get(t) or {}).items():
            # match the Yahoo row on the same ex-date (or within 4 days); the issuer's figures win
            key = next((k for k in rows if abs((dt.date.fromisoformat(k) - dt.date.fromisoformat(ex)).days) <= 4), None)
            if key and key != ex:
                rows[ex] = rows.pop(key)
                rows[ex][0] = ex
            r = rows.get(ex) or [ex, tot, None, None, None, None, "iShares"]
            r[1], r[2], r[3], r[4], r[5], r[6] = tot or (st + lt), st, lt, pay, pct, "iShares"
            rows[ex] = r
        gaps = price_gaps(t)
        if gaps and any(not any(abs((dt.date.fromisoformat(k) - dt.date.fromisoformat(g[0])).days) <= 4
                                and not str(rows[k][6]).startswith("estimated") for k in rows) for g in gaps):
            rows = add_gaps(t, rows, gaps, issuer_dists(t))
        n_est += sum(1 for r in rows.values() if str(r[6]).startswith("estimated"))
        cg = sorted(rows.values(), key=lambda r: r[0])
        n_cg += bool(cg)
        if cg != old.get("cg") or fetched:
            n_new += cg != old.get("cg")
            # a file is written even with no gains, so the 5-day skip also covers funds that never pay one
            save_json(path, {"t": t, "cg": cg, "at": (dt.datetime.utcnow().isoformat(timespec="seconds") + "Z") if fetched else old.get("at")})
    # Dec 2026 audit: Yahoo and the iShares table had returned nothing for months with no warning
    update_status("distributions", {"ok": not (season and n_yahoo == 0 and not ish), "funds": len(funds), "yahooRows": n_yahoo,
                                    "yahooFailed": yahoo_fail, "isharesRows": sum(len(v) for v in ish.values()), "estimated": n_est})
    print(f"distributions: {len(funds)} funds checked, {n_cg} with capital gains on file, {n_new} files changed")


if __name__ == "__main__":
    main()
