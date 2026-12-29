"""Compare two local JUnit runs per repository, each a file or a shard directory."""
import argparse
from collections import Counter
import csv
import hashlib
import json
from pathlib import Path
import stat
import sys
from tempfile import TemporaryDirectory
import xml.etree.ElementTree as ET

FIELDS = ["repository", "baseline_revision", "candidate_revision", "baseline", "candidate"]
KINDS = ["Passed", "Missing", "Skipped", "Failed", "Added", "Inactive"]
RAN = {"Passed", "Failed"}
ISSUES = {"Failed", "Missing", "Skipped"}
MAX_FILES = 100
MAX_FILE_BYTES = 8_000_000
MAX_RUN_BYTES = 32_000_000
MAX_CASES = 30_000


def parse(raw):
    xml = raw.decode("utf-8-sig")
    if "\0" in xml or "<!DOCTYPE" in xml.upper():
        raise ValueError("Expected UTF-8 XML without DOCTYPE")
    root = ET.fromstring(xml)
    if root.tag not in {"testsuite", "testsuites"}:
        raise ValueError("Expected a testsuite or testsuites root")
    cases = {}
    stack = [(root, "")]
    while stack:
        node, suite = stack.pop()
        if node.tag.startswith("{"):
            raise ValueError("Namespaced reports are unsupported")
        if node.tag == "testsuite":
            suite = node.get("name", "")
        if node.tag == "testcase":
            name = node.get("name", "")
            if not name.strip():
                raise ValueError("Missing test name")
            key = (node.get("classname") or suite, name)
            if key in cases:
                raise ValueError(f"Duplicate test identity {key!r}")
            status = node.get("status", "").lower()
            if status not in {"", "run", "passed", "failed", "error", "skipped", "disabled", "notrun"}:
                raise ValueError(f"Unsupported status {status!r}")
            tags = {child.tag for child in node.iter() if child is not node}
            if "testcase" in tags:
                raise ValueError("Nested test cases are unsupported")
            if tags & {"failure", "error"} or status in {"failed", "error"}:
                cases[key] = "Failed"
            elif "skipped" in tags or status in {"skipped", "disabled", "notrun"}:
                cases[key] = "Skipped"
            else:
                cases[key] = "Passed"
            if len(cases) > MAX_CASES:
                raise ValueError("More than 30,000 test cases")
        stack.extend((child, suite) for child in reversed(node))
    if not cases:
        raise ValueError("No test cases")
    return cases


def report_paths(base, value):
    """Expand one relative XML file or a flat, nonempty directory of shards."""
    relative = Path(value)
    if relative.anchor or ".." in relative.parts:
        raise ValueError(f"Use a relative path under the manifest directory: {value}")
    path = (base / relative).resolve(strict=True)
    if not path.is_relative_to(base):
        raise ValueError(f"Report path outside the manifest directory: {value}")
    if not path.is_dir():
        if path.suffix.lower() != ".xml":
            raise ValueError(f"Expected an XML file or a shard directory: {value}")
        return [path], False
    files = []
    for child in path.iterdir():
        if child.is_dir():
            raise ValueError(f"Use a flat shard directory. Found subdirectory {child}")
        if child.suffix.lower() == ".xml":
            if not child.resolve(strict=True).is_relative_to(path):
                raise ValueError(f"Shard outside its directory: {child}")
            files.append(child)
            if len(files) > MAX_FILES:
                raise ValueError(f"{path}: more than 100 XML files in one run")
    if not files:
        raise ValueError(f"No XML reports found in {path}")
    return sorted(files, key=lambda f: f.name), True


def load_run(base, value, used):
    """Read shards one at a time. File identities are shared across this pair."""
    files, directory = report_paths(base, value)
    cases, sources, evidence = {}, {}, []
    total = 0
    for path in files:
        info = path.stat()
        if not stat.S_ISREG(info.st_mode):
            raise ValueError(f"Expected a regular XML file: {path}")
        identity = info.st_dev, info.st_ino
        if identity in used:
            raise ValueError(f"Report used twice: {used[identity]} and {path}")
        used[identity] = path
        with path.open("rb") as stream:
            raw = stream.read(min(MAX_FILE_BYTES, MAX_RUN_BYTES - total) + 1)
        total += len(raw)
        if len(raw) > MAX_FILE_BYTES:
            raise ValueError(f"{path}: report exceeds 8 MB")
        if total > MAX_RUN_BYTES:
            raise ValueError(f"{value}: reports exceed 32 MB combined")
        try:
            shard = parse(raw)
        except (ValueError, ET.ParseError) as error:
            raise ValueError(f"{path}: {error}") from error
        if len(cases) + len(shard) > MAX_CASES:
            raise ValueError(f"{value}: more than 30,000 test cases across shards")
        for key, state in shard.items():
            if key in sources:
                raise ValueError(f"Duplicate test identity {key!r} in {sources[key]} and {path.name}")
            sources[key] = path.name
            cases[key] = state
        evidence.append({"file": path.name, "sha256": hashlib.sha256(raw).hexdigest()})
    if not directory:
        return cases, evidence[0]["sha256"], None
    encoded = json.dumps(evidence, separators=(",", ":")).encode("ascii")
    return cases, hashlib.sha256(encoded).hexdigest(), evidence


def classify(old, new):
    if new == "Failed":
        return "Failed"
    if old not in RAN:
        return "Added" if new in RAN else "Inactive"
    return "Missing" if new == "Absent" else new


def safe(value):
    return "'" + value if value.lstrip().startswith(("=", "+", "-", "@")) else value


def compare(repo, revision, base, baseline, candidate, writer):
    used = {}
    try:
        before, old_hash, old_shards = load_run(base, baseline, used)
        after, new_hash, new_shards = load_run(base, candidate, used)
    except (ValueError, OSError, RuntimeError) as error:
        raise ValueError(f"{repo}: {error}") from error
    counts = Counter()
    observations = hashlib.sha256()
    written = set()
    executed = retained = 0
    for key in dict.fromkeys([*before, *after]):
        old, new = before.get(key, "Absent"), after.get(key, "Absent")
        kind = classify(old, new)
        counts[kind] += 1
        if old in RAN:
            executed += 1
            retained += new in RAN
        fields = [safe(value) for value in (repo, revision, *key, old, new, kind)]
        identity = fields[2], fields[3]
        if identity in written:
            raise ValueError(f"{repo}: duplicate test identity after CSV escaping: {identity!r}")
        written.add(identity)
        # Bind the observations to their summary, leaving review fields editable.
        record = json.dumps(fields, ensure_ascii=False, separators=(",", ":"))
        observations.update((record + "\n").encode("utf-8"))
        writer.writerow([*fields, ""])
    result = {
        "repository": repo, "revision": revision,
        "baseline_sha256": old_hash, "candidate_sha256": new_hash,
        "observations_sha256": observations.hexdigest(),
        "baseline_executed": executed, "still_running": retained,
        "findings": {kind: counts[kind] for kind in KINDS},
        "issues": sum(counts[kind] for kind in ISSUES),
    }
    if old_shards:
        result["baseline_shards"] = old_shards
    if new_shards:
        result["candidate_shards"] = new_shards
    return result


def audit(manifest, out):
    if out.exists():
        raise ValueError(f"{out} already exists. Choose a fresh output directory.")
    repos = []
    seen = set()
    out.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=out.parent) as tmp:
        stage = Path(tmp)
        with manifest.open(encoding="utf-8-sig", newline="") as source, (
            stage / "findings.csv"
        ).open("w", encoding="utf-8", newline="") as target:
            rows = csv.reader(source, strict=True)
            if next(rows, None) != FIELDS:
                raise ValueError("Expected header " + ",".join(FIELDS))
            writer = csv.writer(target, quoting=csv.QUOTE_ALL)
            writer.writerow(["Repository", "Revision", "Class", "Test", "Baseline",
                             "Candidate", "Finding", "Review note"])
            base = manifest.resolve().parent
            for row in rows:
                if len(row) != len(FIELDS) or not all(x.strip() for x in row):
                    raise ValueError(f"Invalid manifest row ending at line {rows.line_num}")
                repo, old, new, a, b = (x.strip() for x in row)
                if safe(repo) in seen:
                    raise ValueError(f"Duplicate repository {repo!r}")
                if old != new:
                    raise ValueError(f"Mismatched revisions for {repo!r}")
                seen.add(safe(repo))
                repos.append(compare(repo, old, base, a, b, writer))
        if not repos:
            raise ValueError("Empty manifest")
        totals = {k: sum(r[k] for r in repos) for k in ("baseline_executed", "still_running", "issues")}
        totals["no_executed_baseline"] = sum(not r["baseline_executed"] for r in repos)
        summary = {"schema": "runparity.v1", "totals": totals, "repositories": repos}
        (stage / "summary.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
        stage.rename(out)
    return totals


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--out", required=True, type=Path, help="New output directory")
    parser.add_argument("--check", action="store_true", help="Exit 1 for issues or no executed baseline")
    args = parser.parse_args(argv)
    try:
        totals = audit(args.manifest, args.out)
    except (ValueError, OSError, csv.Error) as error:
        print(f"Runparity: {error}", file=sys.stderr)
        return 2
    print(f"{totals['still_running']}/{totals['baseline_executed']} still running, "
          f"{totals['issues']} to review, {totals['no_executed_baseline']} repositories without an executed baseline")
    return 1 if args.check and (totals["issues"] or totals["no_executed_baseline"]) else 0


if __name__ == "__main__":
    sys.exit(main())
