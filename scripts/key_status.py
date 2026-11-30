"""Record which optional keys/secrets are configured (never their values) so Settings can show it."""
import os
from common import DATA, save_json, now_iso

KEYS = {
    "tiingo": "TIINGO_API_KEY", "finnhub": "FINNHUB_API_KEY", "fmp": "FMP_API_KEY",
    "ntfy": "NTFY_TOPIC", "smtp": "SMTP_HOST",
}
out = {"at": now_iso(), **{k: bool(os.environ.get(v, "").strip()) for k, v in KEYS.items()},
       "tiingoMax": int(os.environ.get("TIINGO_MAX_PER_RUN") or 40)}
save_json(DATA / "status" / "keys.json", out, compact=False)
print({k: v for k, v in out.items() if k != "at"})
