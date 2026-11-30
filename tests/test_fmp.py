"""FMP adapter parsing, with the network mocked (no key needed)."""
import importlib
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))


class R:
    def __init__(self, js, code=200):
        self._js, self.status_code = js, code

    def json(self):
        return self._js

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(self.status_code)


def load(monkeypatch, responses):
    monkeypatch.setenv("FMP_API_KEY", "x")
    import fetch_holdings as fh
    fh = importlib.reload(fh)
    monkeypatch.setattr(fh.requests, "get", lambda url, params=None, timeout=None: R(responses[url.rsplit("/stable/", 1)[1]]))
    return fh


def test_etf_holdings(monkeypatch):
    fh = load(monkeypatch, {"etf/holdings": [{"asset": "AAPL", "name": "Apple", "weightPercentage": 60.0, "sharesNumber": 10, "securityCusip": "037833100"},
                                             {"asset": "MSFT", "name": "Microsoft", "weightPercentage": "40%", "sharesNumber": 5}]})
    hs, complete = fh.a_fmp("TEST", {})
    assert complete and [h["tk"] for h in hs] == ["AAPL", "MSFT"] and hs[1]["w"] == 40.0


def test_mutual_fund_disclosure_fallback(monkeypatch):
    fh = load(monkeypatch, {"etf/holdings": [], "funds/disclosure-dates": [{"year": "2026", "quarter": "2"}, {"year": "2026", "quarter": "3"}],
                            "funds/disclosure": [{"symbol": "NVDA", "name": "NVIDIA", "pctVal": 0.7}, {"symbol": "AAPL", "name": "Apple", "pctVal": 0.3}]})
    hs, complete = fh.a_fmp("FAGCX", {})
    assert complete and abs(sum(h["w"] for h in hs) - 100) < 1e-9


def test_profile_and_adapter_order(monkeypatch, tmp_path):
    fh = load(monkeypatch, {"etf/country-weightings": [{"country": "United States", "weightPercentage": "95.5%"}, {"country": "Japan", "weightPercentage": "4.5%"}],
                            "etf/sector-weightings": [{"sector": "Technology", "weightPercentage": 30}]})
    monkeypatch.setattr(fh, "DATA", tmp_path)
    assert fh.fmp_profile("VXUS")
    import json
    js = json.loads((tmp_path / "funds" / "VXUS.json").read_text())
    assert js["country"]["United States"] == 95.5 and js["sector"]["Technology"] == 30
    assert fh.pick_adapters("SCHG", {"adapter": "auto"}, {}) == ["fmp", "top10"]
    assert fh.pick_adapters("VOO", {"adapter": "auto"}, {"VOO": {"family": "Vanguard"}}) == ["fmp", "vanguard", "top10"]


def test_model_funds():
    import fetch_holdings as fh
    ws = {"models": [{"holdings": [{"t": "SCHG"}, {"t": "AAPL"}, {"t": "@Other"}, {"t": "CASH"}], "versions": [{"holdings": [{"t": "FAGCX"}]}]}]}
    meta = {"SCHG": {"type": "ETF"}, "AAPL": {"type": "EQUITY"}, "FAGCX": {"type": "MUTUALFUND"}}
    assert fh.model_funds(ws, meta) == ["FAGCX", "SCHG"]


def test_fmp_prices_and_crosscheck(monkeypatch):
    monkeypatch.setenv("FMP_API_KEY", "x")
    import fetch_prices as fp
    fp = importlib.reload(fp)
    days = [f"2026-01-{i:02d}" for i in range(1, 31)]
    full = [{"date": d, "open": 100 + i, "high": 101 + i, "low": 99 + i, "close": 100 + i, "volume": 1000} for i, d in enumerate(days)]
    adj = [{"date": d, "adjClose": (100 + i) * 0.98} for i, d in enumerate(days)]
    monkeypatch.setattr(fp.requests, "get", lambda url, params=None, timeout=None: R(full if url.endswith("full") else adj))
    r = fp.from_fmp("VTI")
    assert r["src"] == "FMP" and len(r["d"]) == 30 and abs(r["ac"][0] - 98) < 1e-9
    same = {"d": days, "c": [100 + i for i in range(30)], "ac": [(100 + i) * 0.5 for i in range(30)]}   # same returns, different scale
    assert fp.agrees(r, same)[0]
    off = {"d": days, "c": [(100 + i) * 1.03 for i in range(30)], "ac": same["ac"]}                    # 3% different closes
    assert not fp.agrees(r, off)[0]
    divgap = {"d": days, "c": same["c"], "ac": [(100 + i) * (1 + (0.01 if i == 15 else 0)) for i in range(30)]}
    assert fp.agrees(r, divgap)[0]   # one odd day doesn't fail the median test
    # no dividend-adjusted series -> refuse (fallback to Tiingo/Yahoo) except for indexes
    monkeypatch.setattr(fp.requests, "get", lambda url, params=None, timeout=None: R(full if url.endswith("full") else []))
    assert fp.from_fmp("VTI") is None and fp.from_fmp("^GSPC")["src"] == "FMP"


def test_tiingo_split_adjust(monkeypatch):
    monkeypatch.setenv("TIINGO_API_KEY", "x")
    import fetch_prices as fp
    fp = importlib.reload(fp)
    rows = [{"date": "2020-08-27", "open": 500, "high": 510, "low": 490, "close": 500, "adjClose": 124, "volume": 100, "splitFactor": 1.0},
            {"date": "2020-08-28", "open": 504, "high": 506, "low": 498, "close": 500, "adjClose": 125, "volume": 100, "splitFactor": 1.0},
            {"date": "2020-08-31", "open": 127, "high": 131, "low": 126, "close": 129, "adjClose": 129, "volume": 400, "splitFactor": 4.0}]
    monkeypatch.setattr(fp.requests, "get", lambda url, params=None, timeout=None: R(rows))
    r = fp.from_tiingo("AAPL")
    assert r["c"] == [125.0, 125.0, 129.0] and r["h"][0] == 127.5 and r["v"] == [400, 400, 400]
