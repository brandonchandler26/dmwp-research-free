"""Alert rules fire once per crossing, with synthetic data."""
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))
import alerts  # noqa: E402


def setup(tmp_path, monkeypatch, closes, changes=None):
    (tmp_path / "prices").mkdir()
    (tmp_path / "prices" / "XYZ.json").write_text(json.dumps({"d": [f"2026-01-{i + 1:02d}" for i in range(len(closes))] if len(closes) < 32 else [f"d{i:04d}" for i in range(len(closes))], "c": closes, "h": closes}))
    if changes:
        (tmp_path / "holdings" / "FND").mkdir(parents=True)
        (tmp_path / "holdings" / "FND" / "changes.json").write_text(json.dumps(changes))
    monkeypatch.setattr(alerts, "DATA", tmp_path)


def test_ma_cross_fires_once(tmp_path, monkeypatch):
    c = [100.0] * 210 + [90.0] * 5 + [120.0]          # closes back above the 200-day average on the last day
    setup(tmp_path, monkeypatch, c)
    rules = [{"id": "r1", "type": "ma", "t": "XYZ", "ma": 200, "op": "above"}]
    st = {}
    assert len(alerts.evaluate(rules, {}, {}, {}, st, "2026-11-30")) == 1
    assert alerts.evaluate(rules, {}, {}, {}, st, "2026-11-30") == []   # same bar: no repeat


def test_price_needs_a_crossing(tmp_path, monkeypatch):
    setup(tmp_path, monkeypatch, [10.0, 11.0])
    rules = [{"id": "p", "type": "price", "t": "XYZ", "op": "above", "v": 12}]
    st = {}
    assert alerts.evaluate(rules, {}, {}, {}, st, "t") == []                    # starts below
    q = {"q": {"XYZ": {"p": 12.5, "pc": 11.0}}}
    alerts.MODE = "intraday"
    try:
        out = alerts.evaluate(rules, q, {}, {}, st, "t")
        assert len(out) == 1 and "above" in out[0][1]
        assert alerts.evaluate(rules, q, {}, {}, st, "t") == []                 # stays above: silent
    finally:
        alerts.MODE = "daily"


def test_move_and_holdings(tmp_path, monkeypatch):
    import datetime as dt
    d = dt.date.today().isoformat()
    setup(tmp_path, monkeypatch, [100.0, 104.0], {"days": [{"d": d, "ev": [{"type": "NEW", "tk": "NVDA", "dw": 1.2}, {"type": "ADD", "tk": "AAPL", "dw": 0.05}]}]})
    st = {}
    out = alerts.evaluate([{"id": "m", "type": "move", "t": "XYZ", "v": 3}, {"id": "h", "type": "holdings", "t": "FND", "v": 0.25}], {}, {}, {}, st, d)
    assert len(out) == 2 and "NEW NVDA" in out[1][1] and "AAPL" not in out[1][1]
    assert alerts.evaluate([{"id": "h", "type": "holdings", "t": "FND", "v": 0.25}], {}, {}, {}, st, d) == []
