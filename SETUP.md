# Research Terminal — setup guide

About 15 minutes, once. The app walks you through every step on its **Start here** screen; this page is the same
guide in print. The app shows no data at all until your own keys are in.

**App:** https://brandonchandler26.github.io/dmwp-research-free/

## 1. Create your free accounts

| Account | What it powers | Sign up | Your key |
|---|---|---|---|
| **GitHub** | Your private copy of the app and the robot that collects your data | https://github.com/signup | — |
| **Tiingo** | Daily prices and total returns for stocks, ETFs and mutual funds | https://www.tiingo.com | https://www.tiingo.com/account/api/token |
| **Finnhub** | Real-time quotes, ticker search, earnings calendar | https://finnhub.io/register | https://finnhub.io/dashboard |
| **Tradytics** (optional) | Options flow (sweeps, bought vs. sold, opening orders) and dealer gamma | https://tradytics.com | https://tradytics.com/developer/keys |

All have free plans. When you create the Tradytics key, give it the **options** scope; its free plan covers 50 requests a day
with the previous session's data. You can add it later. Economy, yields, futures positioning and put/call data come from public sources and need no key.

## 2. Make your private copy

Signed in to GitHub, open https://github.com/brandonchandler26/dmwp-research-free/generate
Name: `research-terminal` · Visibility: **Private** · **Create repository**.

## 3. Create an access token for the app

Open https://github.com/settings/personal-access-tokens/new and set:

* Token name: `Research Terminal` · Expiration: **1 year**
* Repository access: **Only select repositories** → your `research-terminal` copy
* Repository permissions → **Read and write** for: **Actions**, **Contents**, **Secrets**, **Workflows**
* **Generate token** and copy it (starts with `github_pat_`)

## 4. Paste your keys into the app

Open the app link. On **Start here → step 4** enter your GitHub username, the repo name, the token, your Tiingo
token, your Finnhub key and (optional) your Tradytics key, then tap **Save keys & start**. The app:

1. checks your copy exists and is private, and that your Finnhub and Tradytics keys work;
2. encrypts your Tiingo and Finnhub keys in your browser and saves them as secrets in **your** copy;
3. starts your robot, and shows its progress until your first data is in (about 10–20 minutes).

The app opens automatically when your data is ready.

## Your phone and your other computer

Open the app link on the other device and tap **Start here** → fill in step 4 again, ticking **"I already finished
setup on another device"** (no Tiingo key needed). Enter the Tradytics key on each device; it is never saved to GitHub. Your models and watchlists sync through your copy.

## Updating your robot

When a newer version exists, the app shows a short message and **Menu → Setup & keys** has an **Update my robot** button. It
replaces the robot's own files in your copy (scripts and schedules) in one commit and starts a data run. Your models,
watchlists, keys, data and added tickers stay as they are.

Made your copy before December 21, 2026? Add one permission to your token first: GitHub → Settings → Developer settings →
Fine-grained tokens → your token → Edit → Repository permissions → **Workflows: Read and write**. The token itself stays the
same. This update also repairs the world indexes, futures, currencies and movers on the Markets page, which did not load
in earlier copies.

## Troubleshooting

| What you see | Fix |
|---|---|
| "can't find your repo with this token" | Check the username and repo name, and that the token was given access to that repo (step 3). |
| "your copy is public" | In your repo: Settings → General → Danger zone → Change visibility → Private. |
| "couldn't start your robot" | Open your repo's Actions tab, enable workflows if GitHub asks, then tap Save again. The token needs Actions: Read and write. |
| "Finnhub didn't accept that key" | Copy the key again from your Finnhub dashboard. |
| "Tradytics didn't accept that key" | Copy it again and check it has the **options** scope, or clear the box and add it later. |
| The daily run fails | Usually a mistyped Tiingo token. Menu → Setup & keys → Change keys, re-enter, save. |
| "your token can't save the update" | The token needs Workflows and Contents: Read and write (see Updating your robot). |
| Some prices missing | Tiingo's free plan covers 500 different tickers a month; the robot uses Yahoo for the rest. |

Free data plans are licensed for your own personal use. Use your own keys and don't share them or your data.
