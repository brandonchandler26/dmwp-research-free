"""Build index.html from src/ (single self-contained file, no CDNs).
Usage: python build.py
"""
from pathlib import Path

src = Path(__file__).parent / "src"
html = (src / "template.html").read_text()
css = (src / "style.css").read_text()
js = "\n".join((src / f).read_text() for f in ["core.js", "method.js", "fmpx.js", "chart.js", "views.js", "watch.js", "models2.js", "extras.js", "versions.js", "cmpreport.js", "topstocks.js", "cheapmix.js", "assets.js", "history.js", "research.js", "etfscreen.js", "fed.js", "importer.js", "composite.js", "fundcompare.js", "fundpage.js", "tradytics.js", "gamma.js", "zweig.js", "mechanics.js", "committee.js", "events.js", "jeeves.js", "agent.js", "pageask.js", "optim.js", "free.js", "tablekit.js", "finder.js", "tabscroll.js", "navpin.js", "navback.js", "main.js"])
import json
ed_file = Path(__file__).parent / "config" / "edition.json"
EDITION = json.loads(ed_file.read_text()).get("edition", "full") if ed_file.exists() else "full"
js = js.replace("/*EDITION*/'full'", json.dumps(EDITION))
if EDITION == "free":
    js = (src / "seal.js").read_text() + "\n" + js            # encrypts the user's keys into their own repo's Actions secrets
    # generic branding is applied to the source by tools/make_free.py, which also refuses to publish if any personal name is left
spec = json.loads((Path(__file__).parent / "config" / "fmp_research.json").read_text())
js = js.replace("/*FMPSPEC*/null", json.dumps(spec, separators=(",", ":")))
# Ask Jeeves: catalog of FMP endpoints this plan answers (from the robot's probe), for the AI planner
def jeeves_catalog():
    root = Path(__file__).parent
    saved = root / "config" / "jeeves_catalog.json"     # used when the probe file is sealed or absent (always in the free edition)
    f = root / "data" / "status" / "fmp_probe.json"
    probe = json.loads(f.read_text()) if f.exists() else {}
    if not probe.get("results"):
        return json.loads(saved.read_text()) if saved.exists() else {}
    skip = ("bulk", "batch-", "-list", "historical-chart/1min", "stock-list", "etf-list", "eod-", "fmp-articles", "commodities-list")
    cat = {}
    for r in probe["results"]:
        ep = r.get("endpoint", "")
        if not r.get("ok") or ep in cat or any(k in ep for k in skip) or ep.startswith("tipranks"):
            continue
        cat[ep] = {"p": {k: v for k, v in (r.get("params") or {}).items()}, "f": [f for f in (r.get("fields") or []) if isinstance(f, str)][:70]}
    text = json.dumps(cat, separators=(",", ":")) + "\n"
    if not saved.exists() or saved.read_text() != text:
        saved.write_text(text)
    return cat
js = js.replace("/*JVCAT*/null", json.dumps(jeeves_catalog(), separators=(",", ":")))
html = html.replace("/*CSS*/", css).replace("/*JS*/", js)
# build id: the page compares it with version.json to offer "New version — tap to update" (home-screen apps keep old copies)
import hashlib
BUILD = hashlib.sha1(html.encode()).hexdigest()[:10]
assert "/*BUILD*/''" in html
html = html.replace("/*BUILD*/''", json.dumps(BUILD))
(Path(__file__).parent / "version.json").write_text(json.dumps({"build": BUILD}) + "\n")
(Path(__file__).parent / "index.html").write_text(html)
print(f"index.html ({EDITION} edition, build {BUILD}): {len(html) / 1024:.0f} KB")
