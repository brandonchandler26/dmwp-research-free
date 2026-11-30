"""Classify day-over-day ETF holdings changes.

The key idea: a weight change is not a trade. Three things move an ETF's
holdings file from one day to the next:

  1. Real portfolio decisions  -> new positions, exits, share counts that
                                  rise or fall MORE than the fund as a whole
  2. Creations / redemptions   -> every share count moves by roughly the
                                  same % (new money in or out). Not a trade.
  3. Price drift               -> weights change while share counts don't.

We estimate the fund-level flow as the MEDIAN share-count change across
holdings held on both days, then measure each holding's share change
relative to that flow.
"""
from statistics import median

TYPES = {
    "NEW": "New position (buy)",
    "EXIT": "Position closed (sell)",
    "ADD": "Added shares",
    "TRIM": "Trimmed shares",
    "DRIFT": "Weight drift (no trade)",
    "ENTER_TOP": "Entered top holdings",
    "LEAVE_TOP": "Left top holdings",
    "WEIGHT": "Weight change",
}


def _idx(snap):
    return {h["k"]: h for h in (snap or {}).get("holdings", []) if h.get("k")}


def diff(prev, cur, weight_pct_pts=0.10, share_change_pct=1.0):
    """Return (events, flow_pct). Weights are in percent (5.2 = 5.2%)."""
    if not prev or not cur:
        return [], None
    p, c = _idx(prev), _idx(cur)
    complete = bool(prev.get("complete")) and bool(cur.get("complete"))

    # Fund-level flow from share counts held on both days
    ratios = []
    for k in set(p) & set(c):
        sp, sc = p[k].get("sh"), c[k].get("sh")
        if sp and sc and sp > 0 and sc > 0:
            ratios.append(sc / sp - 1.0)
    common = len(set(p) & set(c)) or 1
    have_shares = len(ratios) >= max(3, 0.5 * common)
    flow = median(ratios) if have_shares else None

    ev = []

    def base(k, h_prev, h_cur, typ):
        h = h_cur or h_prev
        wp = (h_prev or {}).get("w") or 0.0
        wc = (h_cur or {}).get("w") or 0.0
        return {
            "type": typ,
            "k": k,
            "tk": h.get("tk"),
            "nm": h.get("nm"),
            "sec": h.get("sec"),
            "w0": round(wp, 4),
            "w1": round(wc, 4),
            "dw": round(wc - wp, 4),
        }

    def px(h):
        """price per share implied by the holdings file (market value / shares)"""
        try:
            return h["mv"] / h["sh"] if h.get("mv") and h.get("sh") else None
        except (TypeError, ZeroDivisionError):
            return None

    def money(e, h, trade_sh):
        """estimated dollar size of the trade (flow-adjusted shares x price) - additive fields"""
        pr = px(h)
        if trade_sh is not None:
            e["tradeSh"] = round(trade_sh, 2)
            if pr:
                e["px"] = round(pr, 4)
                e["tradeUsd"] = round(trade_sh * pr)

    for k in c.keys() - p.keys():
        e = base(k, None, c[k], "NEW" if complete else "ENTER_TOP")
        if complete:
            money(e, c[k], c[k].get("sh"))
        ev.append(e)
    for k in p.keys() - c.keys():
        e = base(k, p[k], None, "EXIT" if complete else "LEAVE_TOP")
        if complete:
            money(e, p[k], -(p[k].get("sh") or 0) or None)
        ev.append(e)

    for k in p.keys() & c.keys():
        hp, hc = p[k], c[k]
        dw = (hc.get("w") or 0) - (hp.get("w") or 0)
        sp, sc = hp.get("sh"), hc.get("sh")
        if have_shares and sp and sc and sp > 0:
            raw = sc / sp - 1.0
            rel = (1 + raw) / (1 + flow) - 1.0
            if rel * 100 >= share_change_pct:
                e = base(k, hp, hc, "ADD")
            elif rel * 100 <= -share_change_pct:
                e = base(k, hp, hc, "TRIM")
            elif abs(dw) >= weight_pct_pts:
                e = base(k, hp, hc, "DRIFT")
            else:
                continue
            e["sh0"], e["sh1"] = sp, sc
            e["shChg"] = round(raw * 100, 3)
            e["relChg"] = round(rel * 100, 3)
            if e["type"] in ("ADD", "TRIM"):
                money(e, hc, sc - sp * (1 + flow))     # shares bought/sold beyond what the fund's own inflow/outflow explains
            ev.append(e)
        elif abs(dw) >= weight_pct_pts:
            ev.append(base(k, hp, hc, "WEIGHT"))

    order = {"NEW": 0, "EXIT": 1, "ADD": 2, "TRIM": 3, "ENTER_TOP": 4, "LEAVE_TOP": 5, "WEIGHT": 6, "DRIFT": 7}
    ev.sort(key=lambda e: (order[e["type"]], -abs(e["dw"])))
    return ev, (round(flow * 100, 3) if flow is not None else None)
