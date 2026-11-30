import datetime as dt
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import fetch_mechanics as fm  # noqa: E402


def test_sma_ema():
    assert fm.sma([1, 2, 3, 4], 2) == [None, 1.5, 2.5, 3.5]
    e = fm.ema([10, 10, 10], 5)
    assert e == [10, 10, 10]


def test_realized_vol_constant_moves():
    # +1% / -1% alternating -> daily stdev ~1% -> annualized ~15.9%
    c = [100.0]
    for k in range(60):
        c.append(c[-1] * (1.01 if k % 2 == 0 else 0.99))
    rv = fm.realized_vol(c, 21)[-1]
    assert 15 < rv < 17
    assert fm.realized_vol(c, 21)[5] is None


def test_vol_target_and_projection():
    assert fm.vol_target_exposure(20) == 0.5
    assert fm.vol_target_exposure(5) == 1.5          # capped
    c = [100.0]
    for k in range(60):
        c.append(c[-1] * (1.03 if k % 2 == 0 else 0.97))
    hi = fm.realized_vol(c, 21)[-1]
    assert fm.project_rv(c, 21, 5, 0.5) < hi         # calm days pull realized vol down


def test_cta_model_flip_levels():
    c = list(range(1, 301))                           # steady uptrend: all long
    m = fm.cta_model([float(x) for x in c])
    assert m["agg"] == 1 and m["buyAbove"] is None
    assert m["sellBelow"]["lb"] == 20                 # nearest MA below price is the 20-day
    down = [float(x) for x in range(300, 0, -1)]
    assert fm.cta_model(down)["agg"] == -1


def test_lev_rebalance_signs():
    # 3x long and 3x short both SELL on a down day, BUY on an up day
    assert fm.lev_rebalance(1e9, 3, -0.02) < 0
    assert fm.lev_rebalance(1e9, -3, -0.02) < 0
    assert fm.lev_rebalance(1e9, 3, 0.02) > 0
    assert math.isclose(fm.lev_rebalance(1e9, 3, -0.02), -120e6)
    assert fm.lev_rebalance(1e9, 1, 0.05) == 0


def test_calendar():
    assert fm.third_friday(2026, 12) == dt.date(2026, 12, 18)
    o = fm.opex_dates(dt.date(2026, 11, 29), 3)
    assert o[0] == {"d": "2026-12-18", "kind": "Quarterly (triple witching)"}
    assert o[1]["d"] == "2027-01-15"
    v = fm.vix_expirations(dt.date(2026, 11, 29), 2)
    assert v[0] == "2026-12-16"                       # 30 days before Jan 15, 2027
    assert fm.last_weekday_of_month(2026, 11) == dt.date(2026, 11, 30)
    assert fm.last_weekday_of_month(2026, 5) == dt.date(2026, 5, 29)


def test_pension_drift():
    assert fm.pension_drift(0.0, 0.0) == 0
    assert fm.pension_drift(0.05, 0.0) > 0            # stocks up -> overweight -> sell stocks
    assert fm.pension_drift(-0.05, 0.01) < 0


def test_blackout():
    e = dt.date(2027, 1, 28)
    assert fm.in_blackout(dt.date(2027, 1, 10), None, e)
    assert not fm.in_blackout(dt.date(2026, 12, 1), None, e)
    assert fm.in_blackout(dt.date(2027, 1, 29), e, None)
    assert not fm.in_blackout(dt.date(2027, 2, 5), e, dt.date(2027, 4, 28))


def test_parse_cboe():
    js = {"ratios": [{"name": "TOTAL PUT/CALL RATIO", "value": "0.83"}, {"name": "EQUITY PUT/CALL RATIO", "value": "0.58"},
                     {"name": "SPX + SPXW + SPXO PUT/CALL RATIO", "value": "1.09"}, {"name": "CBOE VOLATILITY INDEX (VIX) PUT/CALL RATIO", "value": "0.90"},
                     {"name": "XSP PUT/CALL RATIO", "value": "1.10"}]}
    p = fm.parse_cboe(js)
    assert p == {"total": 0.83, "equity": 0.58, "spx": 1.09, "vix": 0.90}
    assert fm.parse_cboe(None) == {}


def test_gap_stats():
    rows = [{"o": 100, "h": 101, "l": 99, "c": 100}, {"o": 101.5, "h": 102, "l": 99.5, "c": 101},   # gap up 1.5%, filled
            {"o": 100.5, "h": 100.8, "l": 100.2, "c": 100.4}]                                       # gap down ~0.5%, not filled (high 100.8 < 101)
    g = {r["b"]: r for r in fm.gap_stats(rows)}
    assert g["Up more than 1%"]["n"] == 1 and g["Up more than 1%"]["fill"] == 100
    assert g["Down 0.2–0.5%"]["n"] == 1 and g["Down 0.2–0.5%"]["fill"] == 0 and g["Down 0.5–1%"]["n"] == 0


def test_fwd_stats_and_pctile():
    c = [100, 101, 102, 103, 104, 105, 106]
    s = fm.fwd_stats(c, [0], (5,))
    assert s["5"]["n"] == 1 and s["5"]["pos"] == 100
    assert fm.pctile([1, 2, 3, 4], 4) == 100
    assert fm.pctile([], 1) is None


def test_score_and_verdict():
    m = {"vol": {"ratio": 1.08, "vrp": -3, "vixPct": 95, "renormal": False}, "putcall": {"eq10": 0.75, "eq10Pct": 95},
         "breadth": {"pct50": 15}, "cal": {"blackoutNow": 70}}
    parts = fm.score_parts(m)
    tot = sum(p["s"] for p in parts)
    assert {p["k"] for p in parts} >= {"Volatility curve", "Implied vs realized", "Put/call (equity, 10-day)", "Breadth", "Buyback window"}
    assert tot == -2 - 2 + 2 + 1 - 1
    assert fm.verdict(3) == "Supportive" and fm.verdict(-3) == "Fragile" and fm.verdict(0) == "Neutral"
    m2 = {"vol": {"ratio": 0.92, "renormal": True}}
    assert fm.score_parts(m2)[0]["s"] == 2


def test_risk_stats():
    c = [100, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107]
    r = fm.risk_stats(c, [0], h=5, thr=-2.0, dd_h=10)
    assert r["bigDown"] == 100 and r["dd10"] == -3.0
    r2 = fm.risk_stats(c, [1], h=5)
    assert r2["bigDown"] == 0


def test_member_snapshot():
    rows = [{"d": f"d{i:03d}", "c": 100.0 + i, "v": 10} for i in range(260)]
    H = {"AAA": rows, "OLD": rows[:-1]}
    snap = fm.member_snapshot(H, {"AAA": ("Aaa Inc", "Tech")}, "d259")
    assert [r[0] for r in snap["rows"]] == ["AAA"]           # stale member left out
    r = dict(zip(snap["cols"], snap["rows"][0]))
    assert r["nm"] == "Aaa Inc" and r["sec"] == "Tech" and r["nh"] == 1 and r["nl"] == 0
    assert r["d50"] > 0 and r["offHi"] == 0 and r["chg"] > 0 and r["dv"] == round(10 * 359.0)
