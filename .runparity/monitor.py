"""Protect a reviewed set of tests on every CI run. Python 3.10+, no dependencies."""
import argparse
from datetime import datetime, timezone
from html import escape
import json
import os
from pathlib import Path
import sys

from runparity import load_run, MAX_CASES

SCHEMA = "runparity.monitor.v1"
LIMIT = 32_000_000
KINDS = ("Missing", "Skipped", "Failed", "Added")


def snapshot(cases):
    if "Failed" in cases.values():
        raise ValueError("Fix failures before capturing a baseline.")
    tests = sorted(key for key, state in cases.items() if state == "Passed")
    if not tests:
        raise ValueError("Baseline needs at least one passing test.")
    return {"schema": "runparity.baseline.v1", "tests": tests}


def read_baseline(path):
    with path.open("rb") as f:
        raw = f.read(LIMIT + 1)
    if len(raw) > LIMIT:
        raise ValueError("Baseline exceeds 32 MB.")
    data = json.loads(raw.decode("utf-8-sig"))
    if not isinstance(data, dict) or data.get("schema") != "runparity.baseline.v1":
        raise ValueError("Expected a Runparity baseline.")
    rows = data.get("tests")
    if not isinstance(rows, list) or not 1 <= len(rows) <= MAX_CASES:
        raise ValueError("Expected 1 to 30,000 protected tests.")
    keys = set()
    for pair in rows:
        if (not isinstance(pair, list) or len(pair) != 2 or
                not all(isinstance(s, str) for s in pair) or not pair[1].strip()):
            raise ValueError("Invalid test identity in baseline.")
        keys.add(tuple(pair))
    if len(keys) != len(rows):
        raise ValueError("Duplicate test in baseline.")
    return keys


def inspect(expected, current):
    groups = {k: [] for k in KINDS}
    for key in sorted(expected | current.keys()):
        state = current.get(key)
        if state == "Failed":
            groups["Failed"].append(key)
        elif key in expected:
            if not state:
                groups["Missing"].append(key)
            elif state == "Skipped":
                groups["Skipped"].append(key)
        elif state == "Passed":
            groups["Added"].append(key)
    return groups


def result(groups, size, warn=False):
    counts = {k: len(groups[k]) for k in KINDS}
    status = "pass"
    if not size:
        status = "invalid"
    elif any(counts[k] for k in ("Missing", "Skipped", "Failed")):
        status = "warn" if warn else "fail"
    env = os.environ
    return {
        "schema": SCHEMA, "timestamp": datetime.now(timezone.utc).isoformat(timespec="milliseconds"),
        "repository": env.get("GITHUB_REPOSITORY") or Path.cwd().name or "local",
        "branch": env.get("GITHUB_HEAD_REF") or env.get("GITHUB_REF_NAME") or "local",
        "revision": env.get("GITHUB_SHA") or "local",
        "run": env.get("GITHUB_RUN_ID", ""), "attempt": env.get("GITHUB_RUN_ATTEMPT", "1"),
        "protected": size, "status": status, "counts": counts,
        # The JSON retains counts for all tests but caps names for large jobs.
        "examples": {k: [[a[:256], b[:256]] for a, b in groups[k][:100]] for k in KINDS},
    }


def publish(record):
    status = record["status"]
    values = record["counts"]
    n = record["protected"]
    if status == "invalid":
        message = "Could not verify this run. Check the reports and baseline."
    else:
        kept = n - values["Missing"] - values["Skipped"]
        message = f"{kept}/{n} protected tests ran. " + ", ".join(
            f"{values[k]} {k.lower()}" for k in KINDS) + "."
    print(f"Runparity [{status}] {message}")
    if os.environ.get("GITHUB_ACTIONS") != "true":
        return
    # Only fixed text and integers enter runner commands and output names.
    if status != "pass":
        level = "warning" if status == "warn" else "error"
        print(f"::{level} title=Runparity::{message}")
    attempt = int(record["attempt"])
    token = "-".join(str(x) for x in [status, n, *values.values(), attempt])
    if output := os.environ.get("GITHUB_OUTPUT"):
        with open(output, "a", encoding="utf-8") as file:
            print("artifact=rp1-" + token, file=file)
    if summary := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(summary, "a", encoding="utf-8") as file:
            print(f"## Runparity · {status.upper()}\n\n{message}\n", file=file)
            for kind, pairs in record["examples"].items():
                if pairs:
                    print(f"### {kind} · {values[kind]}\n\n<pre>", file=file)
                    for pair in pairs[:10]:
                        # Keep names inert even if a test embeds HTML, newlines or Markdown.
                        print(escape(json.dumps(pair, ensure_ascii=False)), file=file)
                    print("</pre>\n", file=file)
            print("Showing up to 10 examples per category. Open the result JSON in Runparity for more. "
                  "Check shard completeness and renames before updating the baseline.", file=file)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    for action in ("capture", "check"):
        command = commands.add_parser(action)
        command.add_argument("reports", help="JUnit XML file or flat directory under the working directory")
        command.add_argument("--baseline", type=Path, default=Path(".runparity/baseline.json"))
    command.add_argument("--out", type=Path, default=Path("runparity-result.json"))
    command.add_argument("--warn-only", action="store_true", help="Report regressions without failing the step")
    args = parser.parse_args(argv)
    try:
        current, _, _ = load_run(Path.cwd().resolve(), args.reports, {})
        if args.command == "capture":
            data = snapshot(current)
            body = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
            if len(body.encode("utf-8")) > LIMIT:
                raise ValueError("Baseline exceeds 32 MB.")
            args.baseline.parent.mkdir(parents=True, exist_ok=True)
            with args.baseline.open("x", encoding="utf-8", newline="\n") as target:
                target.write(body)
            print(f"Protected {len(data['tests'])} tests. Review and commit {args.baseline}.")
            return 0
        expected = read_baseline(args.baseline)
        record = result(inspect(expected, current), len(expected), args.warn_only)
    except (OSError, RuntimeError, ValueError) as error:
        print("Runparity input error:", ascii(str(error))[:500], file=sys.stderr)
        if args.command == "capture":
            return 2
        record = result({k: [] for k in KINDS}, 0)
    try:
        with args.out.open("x", encoding="utf-8") as target:
            json.dump(record, target, ensure_ascii=False, indent=2)
        publish(record)
    except (OSError, ValueError) as error:
        print("Runparity output error:", ascii(str(error))[:500], file=sys.stderr)
        return 2
    return {"pass": 0, "warn": 0, "fail": 1, "invalid": 2}[record["status"]]


if __name__ == "__main__":
    sys.exit(main())
