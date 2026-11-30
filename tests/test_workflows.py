"""Every workflow file must parse, and every run step must be a string (catches 'key: value' slips)."""
import glob
import yaml


def test_workflows_parse():
    for f in glob.glob(".github/workflows/*.yml"):
        wf = yaml.safe_load(open(f))
        for job in wf["jobs"].values():
            for st in job["steps"]:
                if "run" in st:
                    assert isinstance(st["run"], str), f"{f}: bad run step {st}"
