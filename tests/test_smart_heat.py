import datetime as dt
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import smart_heat as sh  # noqa: E402


def test_amount_mid():
    assert sh.amount_mid("$1,001 - $15,000") == 8000.5
    assert sh.amount_mid("Over $50,000,000") == 50e6
    assert sh.amount_mid("") == 0


def test_roles():
    assert sh.role_tag("director, officer: CEO") == ["C-suite", "Director"]
    assert sh.role_tag("10 percent owner") == ["Insider"] or "10% owner" in sh.role_tag("10% owner")


def test_aggregate():
    today = dt.date(2026, 11, 29)
    scr = {"ABC": {"nm": "Abc Co", "sec": "Tech", "avgVol": 100000, "px": 10, "mcap": 1e9}}
    ins = [{"symbol": "ABC", "transactionDate": "2026-11-25", "reportingName": "A", "typeOfOwner": "officer: CEO", "transactionType": "P-Purchase", "securitiesTransacted": 20000, "price": 10},
           {"symbol": "ABC", "transactionDate": "2026-11-20", "reportingName": "B", "typeOfOwner": "director", "transactionType": "P-Purchase", "securitiesTransacted": 5000, "price": 10},
           {"symbol": "ABC", "transactionDate": "2026-11-18", "reportingName": "C", "typeOfOwner": "director", "transactionType": "P-Purchase", "securitiesTransacted": 5000, "price": 10},
           {"symbol": "ABC", "transactionDate": "2026-10-01", "reportingName": "D", "typeOfOwner": "officer: CFO", "transactionType": "S-Sale", "securitiesTransacted": 1000, "price": 12},
           {"symbol": "ABC", "transactionDate": "2026-11-25", "reportingName": "E", "typeOfOwner": "director", "transactionType": "A-Award", "securitiesTransacted": 9999, "price": 0}]
    cong = [{"symbol": "ABC", "transactionDate": "2026-11-10", "firstName": "Jo", "lastName": "Doe", "type": "Purchase", "amount": "$1,001 - $15,000"},
            {"symbol": "ABC", "transactionDate": "2026-11-12", "firstName": "Al", "lastName": "Roe", "type": "Sale (Full)", "amount": "$15,001 - $50,000"}]
    out = sh.aggregate(ins, cong, scr, today)
    r7 = dict(zip(sh.INS_COLS, out["w"]["d7"]["ins"][0]))
    assert r7["nB"] == 1 and r7["bSh"] == 20000 and r7["advPct"] == 20.0          # only the CEO buy is within 7 days
    r30 = dict(zip(sh.INS_COLS, out["w"]["d30"]["ins"][0]))
    assert r30["nB"] == 3 and r30["cluster"] == 1 and r30["bUsd"] == 300000 and r30["sSh"] == 0
    r90 = dict(zip(sh.INS_COLS, out["w"]["d90"]["ins"][0]))
    assert r90["sSh"] == 1000 and r90["net"] == 300000 - 12000 and r90["outPct"] == round(29000 / 1e8 * 100, 4)
    assert r30["score"] > 0 and "C-suite" in r30["roles"]
    c = dict(zip(sh.CONG_COLS, out["w"]["d30"]["cong"][0]))
    assert c["nB"] == 1 and c["nS"] == 1 and c["net"] == round(8000.5 - 32500.5)
    assert len(out["trades"]) == 4 and out["unusual"][0][1] == "ABC"              # 20% of ADV flagged
