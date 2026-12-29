"""Prove the local gate and AI path without altering or publishing the real results."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import os
import subprocess
import sys
import xml.etree.ElementTree as ET

root = Path(__file__).resolve().parent
# Keep test-only results away from GitHub outputs and the monitoring artifact.
env = {k: v for k, v in os.environ.items() if not k.startswith(("GITHUB_", "RUNPARITY_"))}
with TemporaryDirectory() as work:
    folder = Path(work)
    report = ET.parse("rp-reports/results.xml")
    cases = [t for t in report.iter("testcase") if t.find("skipped") is None]
    case = max(cases, key=lambda t: len(t.get("name", "")))
    case.set("name", case.get("name") + " after rename")
    report.write(folder / "changed.xml", encoding="utf-8")
    subprocess.run([sys.executable, "-B", root / "monitor.py", "capture",
                    "rp-reports/results.xml", "--baseline", folder / "baseline.json"],
                   check=True, env=env, capture_output=True)
    check = subprocess.run([sys.executable, "-B", root / "monitor.py", "check",
                            "changed.xml", "--baseline", "baseline.json"],
                           cwd=folder, env=env, capture_output=True)
    result = json.loads((folder / "runparity-result.json").read_text(encoding="utf-8"))
    if check.returncode != 1 or result["counts"] != {"Missing": 1, "Added": 1, "Failed": 0, "Skipped": 0}:
        raise RuntimeError("Simulated test removal was not caught")
    notes = subprocess.run(["node", root / "review.mjs"], env=env, cwd=folder,
                           check=True, capture_output=True, encoding="utf-8").stdout
    if "Possible rename" not in notes or case.get("name") not in notes:
        raise RuntimeError("Expected a MiniLM rename suggestion for the isolated simulation")
    message = ("AI self-check passed. A simulated rename preserved the pass count, "
               "triggered one missing and one new test, and produced a MiniLM rename suggestion. "
               "The simulation was excluded from published results.")
    print(message)
    if "GITHUB_STEP_SUMMARY" in os.environ:
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as summary:
            print("### Simulated rename\n\n" + message, file=summary)
