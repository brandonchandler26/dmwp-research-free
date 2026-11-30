"""FMP helpers for the newer datasets (network mocked)."""
import datetime as dt
import importlib
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))


def fresh(monkeypatch):
    monkeypatch.setenv("FMP_API_KEY", "x")
    import fmp
    return importlib.reload(fmp)


def test_13f_quarter():
    import fmp
    assert fmp.last_13f_quarter(dt.date(2026, 11, 29)) == (2026, 3)
    assert fmp.last_13f_quarter(dt.date(2026, 5, 10)) == (2025, 4)     # Q1 filings not due until May 15
    assert fmp.last_13f_quarter(dt.date(2026, 5, 20)) == (2026, 1)


def test_ranged_splits_until_covered(monkeypatch):
    fmp = fresh(monkeypatch)
    calls = []
    def fake(path, retries=3, **p):
        calls.append((p["from"], p["to"]))
        s, e = dt.date.fromisoformat(p["from"]), dt.date.fromisoformat(p["to"])
        start = max(s, e - dt.timedelta(days=89))            # endpoint only returns the last ~90 days of any window
        return [{"date": (start + dt.timedelta(days=i)).isoformat(), "v": 1} for i in range((e - start).days + 1)]
    monkeypatch.setattr(fmp, "get", fake)
    rows = fmp.ranged("treasury-rates", "2025-01-01", "2025-12-31")
    ds = sorted({r["date"] for r in rows})
    assert ds[0] == "2025-01-01" and ds[-1] == "2025-12-31" and len(ds) == 365
    assert len(calls) < 40


def test_fut_symbol(monkeypatch):
    fmp = fresh(monkeypatch)
    monkeypatch.setattr(fmp, "get", lambda path, **p: [{"symbol": "ESUSD"}, {"symbol": "GCUSD"}, {"symbol": "ZCUSX"}])
    assert fmp.fut_symbol("ES=F") == "ESUSD"
    assert fmp.fut_symbol("ZC=F") == "ZCUSX"
    assert fmp.fut_symbol("ZN=F") is None              # not carried -> Yahoo fallback
    assert fmp.fut_symbol("SPY") == "SPY"
    assert fmp.fut_symbol("6J=F") is None              # yen future isn't mapped to spot (different instrument)


def test_sector_key():
    import fmp
    assert fmp.sector_key("Financial Services") == "financial_services"
    assert fmp.sector_key("Real Estate") == "realestate"


def test_research_spec(monkeypatch):
    fresh(monkeypatch)
    import fetch_research as fr
    fr = importlib.reload(fr)
    seen = {}
    def fake(path, **p):
        seen[path] = p
        if path == "etf/asset-exposure":
            return [{"symbol": "A", "marketValue": 1}, {"symbol": "B", "marketValue": 9}, {"symbol": "C"}]
        if path == "news/stock":
            return [{"title": "x", "text": "word " * 200, "junk": 1}]
        return [{"symbol": "AAPL", "v": 1}]
    monkeypatch.setattr(fr.fmp, "get", fake)
    r = fr.research("AAPL", "EQUITY")
    assert [x["symbol"] for x in r["etfs"]] == ["B", "A", "C"]           # sorted by market value, missing last
    assert set(r["news"][0]) <= {"publishedDate", "publisher", "site", "title", "url", "text"}
    assert len(r["news"][0]["text"]) <= 302 and r["news"][0]["text"].endswith("…")
    assert seen["institutional-ownership/symbol-positions-summary"]["quarter"] in ("1", "2", "3", "4")
    assert seen["sec-filings-search/symbol"]["from"] < seen["sec-filings-search/symbol"]["to"]
    assert r["profile"]["symbol"] == "AAPL" and isinstance(r["incA"], list)
    f = fr.research("SPY", "ETF")
    assert "incA" not in f and "sectors" in f


def test_spec_is_valid():
    import json
    spec = json.load(open(os.path.join(os.path.dirname(__file__), "..", "config", "fmp_research.json")))
    for kind in ("stock", "fund"):
        keys = [e["k"] for e in spec[kind]]
        assert len(keys) == len(set(keys))
        for e in spec[kind]:
            assert e["m"] in ("one", "list") and e["ep"] and isinstance(e.get("p", {}), dict)
