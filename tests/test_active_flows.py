"""Active-manager flow aggregation + trade sizing (synthetic data, temp dirs)."""
import datetime as dt, importlib, json, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))


def test_diff_trade_dollars():
    from holdings_diff import diff
    prev = {"complete": True, "holdings": [{"k": k, "tk": k, "w": 10, "sh": 1000, "mv": 100000} for k in "ABCDEFGHIJ"]}
    cur = {"complete": True, "holdings": [{"k": k, "tk": k, "w": 10, "sh": 1020, "mv": 102000} for k in "ABCDEFGH"]}   # fund +2% inflow
    cur["holdings"].append({"k": "I", "tk": "I", "w": 10, "sh": 1530, "mv": 153000})   # bought 510 beyond the 2% flow -> +$51,000
    cur["holdings"].append({"k": "Z", "tk": "Z", "w": 5, "sh": 200, "mv": 50000})      # new position $50,000
    ev, flow = diff(prev, cur)
    e = {x["tk"]: x for x in ev}
    assert flow == 2.0
    assert e["I"]["type"] == "ADD" and e["I"]["tradeUsd"] == 51000
    assert e["Z"]["type"] == "NEW" and e["Z"]["tradeUsd"] == 50000
    assert e["J"]["type"] == "EXIT" and e["J"]["tradeUsd"] == -100000
    assert "A" not in e                                                                  # flow-only change is not a trade


def test_aggregate(tmp_path, monkeypatch):
    import common
    monkeypatch.setattr(common, "DATA", tmp_path / "data"); monkeypatch.setattr(common, "CONFIG", tmp_path / "config")
    (tmp_path / "config").mkdir(); (tmp_path / "data" / "market").mkdir(parents=True)
    json.dump({"JPMorgan": ["JEPI"], "Fidelity": ["FBCG", "FMAG"]}, open(tmp_path / "config" / "active_etfs.json", "w"))
    today = dt.date.today().isoformat()
    def fund(t, ev):
        d = tmp_path / "data" / "holdings" / t; d.mkdir(parents=True)
        json.dump({"asOf": today, "n": 50}, open(d / "latest.json", "w"))
        json.dump({"days": [{"d": today, "ev": ev}]}, open(d / "changes.json", "w"))
    fund("JEPI", [{"type": "ADD", "tk": "NVDA", "nm": "NVIDIA", "tradeUsd": 5e6, "relChg": 3}])
    fund("FBCG", [{"type": "NEW", "tk": "NVDA", "nm": "NVIDIA", "tradeUsd": 2e6}, {"type": "TRIM", "tk": "AAPL", "tradeUsd": -1e6}])
    fund("FMAG", [{"type": "ADD", "tk": "NVDA", "tradeUsd": 1e6}, {"type": "DRIFT", "tk": "MSFT"}])
    import active_flows as af; importlib.reload(af)
    monkeypatch.setattr(af, "DATA", tmp_path / "data"); monkeypatch.setattr(af, "CONFIG", tmp_path / "config")
    af.main()
    out = json.load(open(tmp_path / "data" / "market" / "active_flows.json"))
    top = out["windows"]["d1"]["stocks"][0]
    assert top["tk"] == "NVDA" and top["buy"] == 3 and top["netUsd"] == 8_000_000
    assert {f[1] for f in top["f"]} == {"JPMorgan", "Fidelity"}
    aapl = [s for s in out["windows"]["d1"]["stocks"] if s["tk"] == "AAPL"][0]
    assert aapl["sell"] == 1 and aapl["netUsd"] == -1_000_000
    assert not [s for s in out["windows"]["d1"]["stocks"] if s["tk"] == "MSFT"]          # drift is not a trade
