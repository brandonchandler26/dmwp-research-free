"""Build index.html from src/ (single self-contained file, no CDNs).
Usage: python build.py
"""
from pathlib import Path

src = Path(__file__).parent / "src"
html = (src / "template.html").read_text()
css = (src / "style.css").read_text()
js = "\n".join((src / f).read_text() for f in ["core.js", "fmpx.js", "chart.js", "views.js", "watch.js", "models2.js", "extras.js", "history.js", "research.js", "importer.js", "composite.js", "fundcompare.js", "fundpage.js", "gamma.js", "mechanics.js", "optim.js", "free.js", "tablekit.js", "main.js"])
import json
ed_file = Path(__file__).parent / "config" / "edition.json"
EDITION = json.loads(ed_file.read_text()).get("edition", "full") if ed_file.exists() else "full"
js = js.replace("/*EDITION*/'full'", json.dumps(EDITION))
if EDITION == "free":
    js = (src / "seal.js").read_text() + "\n" + js            # encrypts the user's keys into their own repo's Actions secrets
    # generic branding: same colors, no firm name, no tagline
    for a, b in [('<b class="bfull">Defining Moments</b><b class="bshort">DMWP</b><span class="bsub">Research</span>', '<b class="bfull">Research Terminal</b><b class="bshort">Research</b>'),
                 ('content="DMWP Research"', 'content="Research"'), ("<title>DMWP Research</title>", "<title>Research Terminal</title>")]:
        assert a in html, a
        html = html.replace(a, b)
    import re as _re
    html = _re.sub(r'<div class="tiny muted" style="padding:16px 12px;line-height:1.5">Defining Moments Wealth Planners.*?</div>', '', html, flags=_re.S)
    for a, b in [("cfg.prepared ?? 'Defining Moments Wealth Planners'", "cfg.prepared ?? ''"),
                 ("""<div style="font-family:var(--serif);font-size:26px">Defining Moments</div><div style="letter-spacing:.18em;font-size:11px;color:${A};text-transform:uppercase">Wealth Planners · Walking with you through life's defining moments</div>""",
                  """<div style="font-family:var(--serif);font-size:26px">Model portfolio report</div>"""),
                 ("for client-facing material follow RBC compliance on approved data sources", "follow your own firm's policies on approved data sources"),
                 ("tpl: 'DMWP {E}/{F}'", "tpl: '{E}/{F}'"), ("textContent || 'DMWP'", "textContent || 'export'")]:
        assert a in js, a[:60]
        js = js.replace(a, b)
    js = js.replace("DMWP Research —", "Research Terminal —")
spec = json.loads((Path(__file__).parent / "config" / "fmp_research.json").read_text())
js = js.replace("/*FMPSPEC*/null", json.dumps(spec, separators=(",", ":")))
html = html.replace("/*CSS*/", css).replace("/*JS*/", js)
(Path(__file__).parent / "index.html").write_text(html)
print(f"index.html ({EDITION} edition): {len(html) / 1024:.0f} KB")
