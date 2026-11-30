import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import fetch_research as fr  # noqa: E402


def test_prev_quarters():
    assert fr.prev_quarters(2026, 3, 3) == [(2026, 1), (2026, 2), (2026, 3)]
    assert fr.prev_quarters(2026, 1, 2) == [(2025, 4), (2026, 1)]


def test_inst_history(monkeypatch):
    def one(path, **p):
        return {"date": f"{p['year']}-0{int(p['quarter']) * 3}-30", "numberOf13Fshares": 1000 + int(p["quarter"]), "investorsHolding": 10, "increasedPositions": 3, "reducedPositions": 2}
    def get(path, **p):
        return [{"cik": "1", "investorName": "Big Fund", "sharesNumber": 500 + int(p["quarter"])}, {"cik": "2", "investorName": "Small", "sharesNumber": 5}]
    monkeypatch.setattr(fr.fmp, "one", one)
    monkeypatch.setattr(fr.fmp, "get", get)
    h, hh = fr.inst_history("XYZ", 2026, 3, nq=4, nh=2)
    assert [x["p"] for x in h] == ["2025Q4", "2026Q1", "2026Q2", "2026Q3"] and h[-1]["sh"] == 1003
    assert hh["qs"] == ["2026Q2", "2026Q3"] and hh["rows"][0]["nm"] == "Big Fund" and hh["rows"][0]["sh"] == [502, 503]
