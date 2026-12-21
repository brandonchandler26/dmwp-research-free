"""Alerts: evaluate your rules (set in the app, saved to config/workspace.json -> alerts) and notify.

Rule types  (each rule: {id, type, t, op, v, ma, on, note})
  price     t crosses above / below a price            (intraday + close)
  move      |today's % change| >= v                    (intraday + close; once per day)
  ma        close crosses above / below its 50- or 200-day average   (close)
  rsi       14-day RSI enters above v / below v        (close)
  offhigh   close is v% or more below its 52-week high (close; fires on entering the zone)
  holdings  a fund buys/sells: any NEW/EXIT, or a weight change >= v percentage points   (morning holdings run)
            t can be a fund ticker or "MODELS" = every fund held in your models

Notifications (any that are configured):
  * GitHub issue in this repo (emails you via GitHub notifications; always on)
  * ntfy.sh phone push           secret NTFY_TOPIC  (install the free ntfy app, subscribe to the same topic)
  * email via SMTP               secrets SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, ALERT_EMAIL

State (so an alert fires once per crossing, not every run): data/alerts/state.json
History shown in the app: data/alerts/log.json
"""
import datetime as dt
import json
import os
import smtplib
import sys
import urllib.request
from email.message import EmailMessage

from common import DATA, CONFIG, load_json, save_json, safe_name, now_iso

MODE = "intraday" if len(sys.argv) > 1 and sys.argv[1].lower() == "intraday" else "daily"


def sma(a, n):
    return sum(a[-n:]) / n if len(a) >= n else None


def rsi14(c):
    if len(c) < 30:
        return None
    g = l = 0.0
    for i in range(1, 15):
        d = c[i] - c[i - 1]
        g += max(d, 0); l += max(-d, 0)
    ag, al = g / 14, l / 14
    for i in range(15, len(c)):
        d = c[i] - c[i - 1]
        ag = (ag * 13 + max(d, 0)) / 14; al = (al * 13 + max(-d, 0)) / 14
    return 100.0 if al == 0 else 100 - 100 / (1 + ag / al)


def model_funds(ws, meta):
    out = set()
    for m in ws.get("models", []) or []:
        for h in (m.get("holdings") or []) + [x for v in (m.get("versions") or []) for x in (v.get("holdings") or [])]:
            t = str(h.get("t") or "").upper()
            if t and not t.startswith("@") and t != "CASH" and (meta.get(t) or {}).get("type") in ("ETF", "MUTUALFUND"):
                out.add(t)
    return sorted(out)


def evaluate(rules, quotes, meta, ws, state, today):
    fired = []
    q = quotes.get("q", {}) if quotes else {}
    for r in rules:
        if not r.get("on", True):
            continue
        rid, typ, t = r.get("id"), r.get("type"), str(r.get("t") or "").upper()
        st = state.setdefault(rid, {})
        note = f" — {r['note']}" if r.get("note") else ""
        try:
            s = load_json(DATA / "prices" / f"{safe_name(t)}.json", None) if typ != "holdings" else None
            c = list(s["c"]) if s else []
            live = q.get(t)
            if typ == "price":
                p = live["p"] if (live and MODE == "intraday") else (c[-1] if c else None)
                if p is None:
                    continue
                side = "above" if p >= float(r["v"]) else "below"
                if st.get("side") and st["side"] != side and side == r.get("op", "above"):
                    fired.append((rid, f"{t} is {side} {float(r['v']):,.2f} (now {p:,.2f}){note}"))
                st["side"] = side
            elif typ == "move":
                if live and MODE == "intraday" and live.get("pc"):
                    chg = live["p"] / live["pc"] - 1
                elif len(c) >= 2:
                    chg = c[-1] / c[-2] - 1
                else:
                    continue
                if abs(chg) * 100 >= float(r["v"]) and st.get("day") != today:
                    fired.append((rid, f"{t} {'up' if chg > 0 else 'down'} {chg * 100:+.2f}% today{note}"))
                    st["day"] = today
            elif typ == "ma" and MODE == "daily":
                n = int(r.get("ma") or 200)
                if len(c) < n + 2:
                    continue
                now_m, prev_m = sma(c, n), sma(c[:-1], n)
                now_a, prev_a = c[-1] >= now_m, c[-2] >= prev_m
                want = r.get("op", "cross")
                if now_a != prev_a and (want == "cross" or (want == "above") == now_a) and st.get("last") != s["d"][-1]:
                    fired.append((rid, f"{t} closed {'above' if now_a else 'below'} its {n}-day average ({c[-1]:,.2f} vs {now_m:,.2f}){note}"))
                    st["last"] = s["d"][-1]
            elif typ == "rsi" and MODE == "daily":
                v = rsi14(c[-300:])
                if v is None:
                    continue
                zone = (v >= float(r["v"])) if r.get("op", "above") == "above" else (v <= float(r["v"]))
                if zone and not st.get("in"):
                    fired.append((rid, f"{t} RSI(14) is {v:.1f} ({r.get('op', 'above')} {r['v']}){note}"))
                st["in"] = bool(zone)
            elif typ == "offhigh" and MODE == "daily":
                hi = max((s.get("h") or c)[-252:] or [0])
                off = (c[-1] / hi - 1) * 100 if hi else 0
                zone = off <= -abs(float(r["v"]))
                if zone and not st.get("in"):
                    fired.append((rid, f"{t} is {off:.1f}% below its 52-week high ({hi:,.2f}){note}"))
                st["in"] = bool(zone)
            elif typ == "holdings" and MODE == "daily":
                funds = model_funds(ws, meta) if t == "MODELS" else [t]
                thr = float(r.get("v") or 0.25)
                for f in funds:
                    ch = load_json(DATA / "holdings" / safe_name(f) / "changes.json", {}) or {}
                    days = ch.get("days") or []
                    if not days or days[-1]["d"] == st.get(f) or days[-1]["d"] < (dt.date.today() - dt.timedelta(days=4)).isoformat():
                        continue
                    d = days[-1]
                    big = [e for e in d["ev"] if e["type"] in ("NEW", "EXIT") or (e["type"] in ("ADD", "TRIM") and abs(e.get("dw", 0)) >= thr)]
                    st[f] = d["d"]
                    if big:
                        lines = ", ".join(f"{e['type']} {e.get('tk') or e.get('nm', '')[:20]} ({e.get('dw', 0):+.2f} pts)" for e in big[:8])
                        fired.append((rid, f"{f} holdings changed {d['d']}: {lines}{' …' if len(big) > 8 else ''}{note}"))
        except Exception as e:  # noqa — one bad rule never stops the rest
            print("rule", rid, "error:", e)
    return fired


def notify(fired):
    title = f"Research Terminal alerts — {len(fired)} triggered ({dt.date.today():%b %d})"
    body = "\n".join(f"• {m}" for _, m in fired)
    sent = []
    topic = os.environ.get("NTFY_TOPIC", "").strip()
    if topic:
        try:
            req = urllib.request.Request(f"https://ntfy.sh/{topic}", data=body.encode(), headers={"Title": title, "Tags": "bell"})
            urllib.request.urlopen(req, timeout=20); sent.append("ntfy")
        except Exception as e:  # noqa
            print("ntfy failed:", e)
    if os.environ.get("SMTP_HOST") and os.environ.get("ALERT_EMAIL"):
        try:
            msg = EmailMessage(); msg["Subject"] = title; msg["From"] = os.environ.get("SMTP_USER") or os.environ["ALERT_EMAIL"]; msg["To"] = os.environ["ALERT_EMAIL"]
            msg.set_content(body + "\n\n— Research Terminal")
            with smtplib.SMTP(os.environ["SMTP_HOST"], int(os.environ.get("SMTP_PORT") or 587), timeout=30) as sm:
                sm.starttls()
                if os.environ.get("SMTP_USER"):
                    sm.login(os.environ["SMTP_USER"], os.environ.get("SMTP_PASS", ""))
                sm.send_message(msg)
            sent.append("email")
        except Exception as e:  # noqa
            print("smtp failed:", e)
    repo, token = os.environ.get("GITHUB_REPOSITORY"), os.environ.get("GITHUB_TOKEN")
    if repo and token:
        try:
            def gh(method, path, payload):
                req = urllib.request.Request(f"https://api.github.com/repos/{repo}{path}", method=method, data=json.dumps(payload).encode(),
                                             headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"})
                with urllib.request.urlopen(req, timeout=30) as resp:
                    return json.loads(resp.read() or b"{}")
            iss = gh("POST", "/issues", {"title": title, "body": body + "\n\n_Closed automatically — the notification email is the alert. Manage rules in the app: Alerts._", "labels": ["alert"]})
            gh("PATCH", f"/issues/{iss['number']}", {"state": "closed"})
            sent.append("github")
        except Exception as e:  # noqa
            print("github issue failed:", e)
    return sent


def main():
    ws = load_json(CONFIG / "workspace.json", {}) or {}
    rules = [r for r in (ws.get("alerts") or []) if r.get("id")]
    if not rules:
        print("no alert rules"); return
    meta = load_json(DATA / "meta.json", {}) or {}
    quotes = load_json(DATA / "quotes.json", {}) or {}
    state = load_json(DATA / "alerts" / "state.json", {}) or {}
    today = dt.date.today().isoformat()
    fired = evaluate(rules, quotes, meta, ws, state, today)
    save_json(DATA / "alerts" / "state.json", state, compact=False)
    if not fired:
        print(f"{len(rules)} rules checked, none triggered"); return
    sent = notify(fired)
    log = load_json(DATA / "alerts" / "log.json", {"items": []}) or {"items": []}
    log["items"] = ([{"at": now_iso(), "id": rid, "msg": m, "via": sent} for rid, m in fired] + log["items"])[:300]
    save_json(DATA / "alerts" / "log.json", log, compact=False)
    print("fired:", *[m for _, m in fired], sep="\n  ")


if __name__ == "__main__":
    main()
