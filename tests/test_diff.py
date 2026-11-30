import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "scripts"))
from holdings_diff import diff
from fetch_holdings import normalize_table


def snap(rows, complete=True, d="2026-11-25"):
    return {"asOf": d, "complete": complete,
            "holdings": [{"k": k, "tk": k, "nm": k, "w": w, "sh": sh} for k, w, sh in rows]}


def test_creation_is_not_a_trade():
    # Every share count +5% (new money). One holding +12% -> real add. One new, one exit.
    prev = snap([("AAPL", 7.0, 1000), ("MSFT", 6.5, 800), ("NVDA", 6.0, 900), ("AMZN", 4.0, 500), ("XOM", 1.0, 300), ("OLD", 0.5, 100)])
    cur = snap([("AAPL", 7.1, 1050), ("MSFT", 6.4, 840), ("NVDA", 6.6, 1008), ("AMZN", 4.0, 525), ("XOM", 1.0, 315), ("NEWCO", 0.4, 60)], d="2026-11-26")
    ev, flow = diff(prev, cur)
    types = {e["k"]: e["type"] for e in ev}
    assert abs(flow - 5.0) < 1e-6, flow
    assert types["NVDA"] == "ADD", types           # 1008/900 = +12% vs +5% flow -> +6.7% relative
    assert types["NEWCO"] == "NEW" and types["OLD"] == "EXIT"
    assert "AAPL" not in types or types["AAPL"] == "DRIFT"   # +5% shares = flow -> drift only
    assert types.get("MSFT") in (None, "DRIFT")
    assert "AMZN" not in types and "XOM" not in types


def test_top10_only():
    prev = snap([("A", 8, None), ("B", 7, None), ("C", 3.0, None)], complete=False)
    cur = snap([("A", 8.3, None), ("B", 7, None), ("D", 3.1, None)], complete=False)
    ev, flow = diff(prev, cur)
    types = {e["k"]: e["type"] for e in ev}
    assert flow is None
    assert types == {"D": "ENTER_TOP", "C": "LEAVE_TOP", "A": "WEIGHT"}, types


def test_normalize_ssga_like():
    rows = [["Fund Name:", "SPDR S&P 500"], ["Ticker Symbol:", "SPY"], ["Holdings:", "As of 26-Nov-2026"], [],
            ["Name", "Ticker", "Identifier", "SEDOL", "Weight", "Sector", "Shares Held", "Local Currency"],
            ["NVIDIA CORP", "NVDA", "67066G104", "2379504", "7.51", "Information Technology", "1,234,567", "USD"],
            ["APPLE INC", "AAPL", "037833100", "2046251", "6.80", "Information Technology", "900,000", "USD"],
            ["Past performance is no guarantee"]]
    h = normalize_table(rows)
    assert len(h) == 2 and h[0]["tk"] == "NVDA" and h[0]["w"] == 7.51 and h[0]["sh"] == 1234567


def test_normalize_fraction_weights():
    rows = [["Holding Ticker", "Name", "Weight", "Shares/Par Value"], ["AAPL", "Apple", "0.6", "10"], ["MSFT", "Microsoft", "0.4", "5"]]
    h = normalize_table(rows)
    assert abs(h[0]["w"] - 60) < 1e-9


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn(); print("PASS", name)
