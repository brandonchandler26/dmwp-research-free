"""Assemble the FREE edition repo (code only, no data, no keys, no personal models) from this repo.

    python tools/make_free.py /path/to/dmwp-research-free

Copies the shared code, switches the build to the free edition (config/edition.json), trims the robot schedule
to fit GitHub's free Actions minutes on a private repo, and writes the README / setup guide. Re-run it after
changes here to update the free edition; everything in the target except .git is replaced.
"""
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

SRC = Path(__file__).resolve().parent.parent
COPY_DIRS = ["src", "scripts", "tests", "vendor", "tools"]
COPY_FILES = ["build.py", "requirements.txt", ".gitignore"]
CONFIG_FILES = ["fmp_research.json", "active_etfs.json"]
DROP_SCRIPTS = ["fmp_probe.py", "discover_active.py"]
WORKFLOWS = ["daily.yml", "mechanics.yml", "ondemand.yml", "bonds.yml", "health.yml", "intraday.yml"]
DEFAULT_TICKERS = ["SPY", "QQQ", "IWM", "DIA", "VTI", "VOO", "RSP", "EFA", "EEM", "ACWI", "AGG", "BND", "TLT", "IEF", "SHY", "HYG", "LQD", "TIP", "GLD", "SLV",
                   "XLK", "XLF", "XLV", "XLY", "XLP", "XLE", "XLI", "XLB", "XLU", "XLRE", "XLC", "SCHG", "SCHD", "VEA", "IEMG", "FXAIX",
                   "^GSPC", "^DJI", "^IXIC", "^NDX", "^RUT", "^VIX", "^TNX", "^IRX", "ES=F", "NQ=F", "ZN=F", "ZB=F", "CL=F", "GC=F", "BTC=F"]


TEMPLATE_REPO = "brandonchandler26/dmwp-research-free"


def guard_jobs(text):
    """The public template repo never runs the robot (it must not hold or publish data); only people's own copies do."""
    out, in_jobs = [], False
    for line in text.splitlines(keepends=True):
        out.append(line)
        if line.startswith("jobs:"):
            in_jobs = True; continue
        if in_jobs and re.match(r"^  [A-Za-z0-9_-]+:\s*$", line):
            out.append(f"    if: github.repository != '{TEMPLATE_REPO}'\n")
    return "".join(out)


def patch_workflow(name, text):
    text = guard_jobs(text)
    if name == "intraday.yml":   # every 15 min would use up the 2,000 free private-repo minutes: hourly in U.S. trading hours instead
        text = re.sub(r'- cron: "\*/15 \* \* \* \*".*', '- cron: "35 14-21 * * 1-5"     # hourly during U.S. trading hours (free Actions minutes)', text)
        text = text.replace("Intraday + overnight (every 15 min)", "Intraday (hourly in market hours)")
    if name == "health.yml":
        text = text.replace('- cron: "7 * * * *"', '- cron: "7 13,22 * * 1-5"')
    if name == "mechanics.yml":
        text = text.replace("      - run: pip install requests\n", "      - run: pip install -r requirements.txt\n")
        text = text.replace("          FMP_API_KEY: ${{ secrets.FMP_API_KEY }}\n        run: python scripts/fetch_mechanics.py",
                            "          FMP_API_KEY: ${{ secrets.FMP_API_KEY }}\n          FINNHUB_API_KEY: ${{ secrets.FINNHUB_API_KEY }}\n        run: python scripts/fetch_mechanics.py")
    if name == "daily.yml":
        step = """      - name: Free market data (FRED economy, Yahoo indexes/futures/FX/crypto, sector moves)
        env:
          FMP_API_KEY: ${{ secrets.FMP_API_KEY }}
        run: python scripts/fetch_free.py
        continue-on-error: true
"""
        text = text.replace("      - name: Which keys are set (no values recorded)", step + "      - name: Which keys are set (no values recorded)")
    return text


def main(dst):
    dst = Path(dst)
    dst.mkdir(parents=True, exist_ok=True)
    for p in dst.iterdir():
        if p.name == ".git":
            continue
        shutil.rmtree(p) if p.is_dir() else p.unlink()
    for d in COPY_DIRS:
        if (SRC / d).exists():
            shutil.copytree(SRC / d, dst / d, ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
    for f in COPY_FILES:
        if (SRC / f).exists():
            shutil.copy2(SRC / f, dst / f)
    for f in DROP_SCRIPTS:
        (dst / "scripts" / f).unlink(missing_ok=True)
    (dst / "config").mkdir()
    for f in CONFIG_FILES:
        shutil.copy2(SRC / "config" / f, dst / "config" / f)
    (dst / "config" / "edition.json").write_text(json.dumps({"edition": "free"}, indent=1) + "\n")
    u = json.loads((SRC / "config" / "universe.json").read_text())
    u2 = {k: v for k, v in u.items() if k not in ("_rev", "extra")}
    u2["extra"] = [t for t in DEFAULT_TICKERS if t not in sum((u.get(k, []) for k in ("markets", "sectors", "futures")), [])]
    (dst / "config" / "universe.json").write_text(json.dumps(u2, indent=2) + "\n")
    (dst / "config" / "workspace.json").write_text(json.dumps({"models": [], "watchlists": [], "holdingsTrack": []}, indent=1) + "\n")
    wf = dst / ".github" / "workflows"
    wf.mkdir(parents=True)
    for w in WORKFLOWS:
        wf.joinpath(w).write_text(patch_workflow(w, (SRC / ".github" / "workflows" / w).read_text()))
    (dst / "data").mkdir()
    (dst / "data" / ".gitkeep").write_text("")
    for f in ("README.md", "SETUP.md"):
        shutil.copy2(SRC / "tools" / "free" / f, dst / f)
    subprocess.run([sys.executable, "build.py"], cwd=dst, check=True)
    print("free edition assembled in", dst)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "../dmwp-research-free")
