# Research Terminal

A personal investment-research terminal (markets, charts, models, watchlists, fund analysis, economy, market
mechanics) that runs on **free data sources**, each fetched with **your own** keys into **your own** private copy.

**App:** https://brandonchandler26.github.io/dmwp-research-free/ — open it and follow **Start here** (about 15 minutes).
Printed guide: [SETUP.md](SETUP.md).

## How it works

* **The app** is one web page (`index.html`) served from this repo. It holds no data and no keys.
* **Your copy** of this repo (made with *Use this template*, kept private) runs a data robot on GitHub Actions with
  your own free API keys, stored as your repo's encrypted secrets, and saves the results in your repo.
* The app reads **your** data with **your** GitHub token, stored only in your browser. Until your keys are in,
  the app shows no data.

## Free data sources

| Data | Source |
|---|---|
| Daily prices, total returns, mutual fund NAVs | Tiingo (your free key), Yahoo Finance as backup |
| Real-time quotes, search, earnings calendar | Finnhub (your free key) |
| Economic indicators, credit spreads, Treasury yields | FRED / U.S. Treasury (public) |
| World indexes, futures, FX, crypto, VIX family | Yahoo Finance |
| Futures positioning | CFTC Commitments of Traders (public) |
| Put/call ratios | Cboe daily market statistics |
| Bonds & CDs by CUSIP | TreasuryDirect, OpenFIGI |

Optional paid upgrades, entered in the app's Settings: FMP (fund holdings, company research, screener,
13F/insiders/Congress) and Massive (options / dealer gamma).

Free data plans are for personal use: use your own keys and don't redistribute data.
