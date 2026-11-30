"""Called when a robot run fails: opens (or comments on) a 'Robot run failed' issue so you get notified."""
import json
import os
import urllib.request

REPO, TOKEN = os.environ["GITHUB_REPOSITORY"], os.environ["GITHUB_TOKEN"]
RUN = f"{os.environ.get('GITHUB_SERVER_URL', 'https://github.com')}/{REPO}/actions/runs/{os.environ.get('GITHUB_RUN_ID')}"
WF = os.environ.get("GITHUB_WORKFLOW", "robot")


def gh(method, path, body=None):
    req = urllib.request.Request(f"https://api.github.com/repos/{REPO}{path}", method=method,
                                 data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Authorization": f"Bearer {TOKEN}", "Accept": "application/vnd.github+json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        t = r.read()
        return json.loads(t) if t else None


open_ = gh("GET", "/issues?state=open&labels=robot-failure&per_page=5") or []
msg = f"**{WF}** failed: {RUN}\n\nYour existing data is untouched (failed runs never overwrite saved files). The hourly watchdog will retry."
if open_:
    gh("POST", f"/issues/{open_[0]['number']}/comments", {"body": msg})
else:
    gh("POST", "/issues", {"title": "Robot run failed", "body": msg, "labels": ["robot-failure"]})
