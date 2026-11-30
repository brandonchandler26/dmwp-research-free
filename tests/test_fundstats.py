"""Fund statistics from FMP (network mocked)."""
import importlib, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))


def test_harmonic_pe_and_coverage():
    import fetch_fundstats as fs
    ratios = {"A": {"priceToEarningsRatioTTM": "10", "priceToBookRatioTTM": "2", "priceToSalesRatioTTM": "1", "priceToOperatingCashFlowRatioTTM": "5", "dividendYieldTTM": "0.02", "netProfitMarginTTM": "0.1"},
              "B": {"priceToEarningsRatioTTM": "40", "priceToBookRatioTTM": "8", "priceToSalesRatioTTM": "4", "priceToOperatingCashFlowRatioTTM": "20", "dividendYieldTTM": "0", "netProfitMarginTTM": "0.3"}}
    metrics = {"A": {"marketCap": "100", "returnOnEquityTTM": "0.1"}, "B": {"marketCap": "900", "returnOnEquityTTM": "0.3"}}
    v = fs.valuation([{"tk": "A", "w": 50}, {"tk": "B", "w": 50}], ratios, metrics)
    assert v["pe"] == 16.0                    # 1 / (0.5/10 + 0.5/40) = 16, not the simple average 25
    assert v["pb"] == 3.2 and v["statsCov"] == 100.0 and v["wMcap"] == 500 and v["medMcap"] == 100
    assert fs.valuation([{"tk": "A", "w": 30}, {"tk": "ZZZ", "w": 70}], ratios, metrics) is None   # under half covered -> no number


def test_nport_mix(monkeypatch):
    monkeypatch.setenv("FMP_API_KEY", "x")
    import fmp; importlib.reload(fmp)
    import fetch_fundstats as fs; importlib.reload(fs)
    def fake(path, **p):
        if path == "funds/disclosure-dates":
            return [{"year": 2026, "quarter": 2, "date": "2026-05-31"}]
        return [{"assetCat": "DBT", "issuerCat": "UST", "pctVal": 45}, {"assetCat": "DBT", "issuerCat": "CORP", "pctVal": 25},
                {"assetCat": "ABS-MBS", "issuerCat": "USGSE", "pctVal": 25}, {"assetCat": "STIV", "issuerCat": "RF", "pctVal": 3}, {"assetCat": "STIV", "pctVal": 9, "isCashCollateral": "Y"}]
    monkeypatch.setattr(fs.fmp, "get", fake)
    r = fs.nport("AGG"); r.pop("_eq")
    assert r["assets"]["bondPosition"] == 95.0 and r["assets"]["cashPosition"] == 5.0   # 3 money-market + 2 residual cash; collateral ignored
    assert r["fiIssuers"]["U.S. Treasury"] == round(45 / 95 * 100, 2)


def test_beta():
    import fetch_fundstats as fs
    import datetime as dt
    d, ac, a2 = [], [], []
    x, y = 100.0, 100.0
    day = dt.date(2022, 1, 3)
    for k in range(48):
        r = 0.02 if k % 2 else -0.01
        x *= 1 + r; y *= 1 + 1.5 * r
        d.append((day.replace(day=1) if False else dt.date(2022 + (k // 12), k % 12 + 1, 15)).isoformat()); ac.append(x); a2.append(y)
    spy_m = fs.monthly({"d": d, "ac": ac})
    fs.load_json = lambda f, default=None: {"d": d, "ac": a2}
    assert abs(fs.beta3y("X", spy_m) - 1.5) < 1e-6
