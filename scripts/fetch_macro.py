"""Treasury yield curve: FMP treasury-rates (primary), FRED's public CSV download as the fallback.
  data/macro/yields.json {tenors:[...], d:[dates], s:{tenor:[values]}}
"""
import io
import datetime as dt

import requests

from common import DATA, save_json, update_status
import fmp

FMP_COLS = {"1M": "month1", "3M": "month3", "6M": "month6", "1Y": "year1", "2Y": "year2", "3Y": "year3", "5Y": "year5",
            "7Y": "year7", "10Y": "year10", "20Y": "year20", "30Y": "year30"}


def from_fmp(start):
    import pandas as pd
    rows = fmp.ranged("treasury-rates", start, dt.date.today())
    if len(rows) < 200:
        return None
    df = pd.DataFrame(rows).drop_duplicates("date").sort_values("date").set_index("date")
    return {t: pd.to_numeric(df[c], errors="coerce").dropna() for t, c in FMP_COLS.items() if c in df}

SERIES = [("1M", "DGS1MO"), ("3M", "DGS3MO"), ("6M", "DGS6MO"), ("1Y", "DGS1"), ("2Y", "DGS2"),
          ("3Y", "DGS3"), ("5Y", "DGS5"), ("7Y", "DGS7"), ("10Y", "DGS10"), ("20Y", "DGS20"), ("30Y", "DGS30")]


def main():
    import pandas as pd
    start = (dt.date.today() - dt.timedelta(days=365 * 3)).isoformat()
    frames, src = {}, "FRED"
    if fmp.on():
        try:
            got = from_fmp(start)
            if got and len(got) >= 9:
                frames, src = got, "FMP"
        except Exception as e:  # noqa
            print(f"  FMP treasury fail: {e}")
    for tenor, sid in ([] if frames else SERIES):
        try:
            r = requests.get("https://fred.stlouisfed.org/graph/fredgraph.csv",
                             params={"id": sid, "cosd": start}, timeout=60)
            df = pd.read_csv(io.StringIO(r.text))
            df.columns = ["date", "v"]
            df["v"] = pd.to_numeric(df["v"], errors="coerce")
            frames[tenor] = df.dropna().set_index("date")["v"]
        except Exception as e:  # noqa
            print(f"  FRED fail {sid}: {e}")
    if not frames:
        return
    all_df = pd.DataFrame(frames).dropna(how="all").ffill()
    save_json(DATA / "macro" / "yields.json", {
        "tenors": list(frames.keys()),
        "d": list(all_df.index),
        "s": {k: all_df[k].round(3).tolist() for k in frames},
        "src": src,
    })
    update_status("macro", {"ok": len(frames), "src": src})
    print(f"yields: {len(all_df)} days from {src}")


if __name__ == "__main__":
    main()
