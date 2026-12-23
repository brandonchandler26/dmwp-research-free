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
| Dividends, capital gains, splits (used to check and rebuild total returns) | Yahoo Finance |
| World indexes, futures, FX, crypto, VIX family | Yahoo Finance |
| Fund holdings | State Street, Invesco and Vanguard files; Yahoo Finance top 10 for other funds |
| Fed decisions since 1995, Treasury yields back to 1962 | Federal Reserve, FRED |
| Futures positioning | CFTC Commitments of Traders (public) |
| Put/call ratios | Cboe daily market statistics |
| Bonds & CDs by CUSIP | TreasuryDirect, OpenFIGI |
| Options flow, dealer gamma (optional) | Tradytics (your free key, entered on the Start here screen) |

Optional, entered in the app's Settings: an AI key for *Ask about
this page* and Ask Jeeves (OpenRouter has free models), and two paid feeds: FMP (full fund holdings, company research,
screeners, calendars, 13F/insiders/Congress, filings) and Massive (options).

## Updates

The app page updates itself. Your data robot is the copy of `scripts/` and the schedules made when you created your
repo, so it updates when you say so: **Setup & keys → Update my robot** appears when a newer version exists. It replaces
only the robot's own files, in one commit. Your models, watchlists, keys and data are not touched.

Free data plans are for personal use: use your own keys and don't redistribute data.
