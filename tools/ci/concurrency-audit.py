#!/usr/bin/env python3
"""The concurrency rule, checked instead of described.

tools/ci/concurrency-rule.md states two rules about .github/workflows/*.yml. This reads those files
and says, per file, whether it follows them. It reads text only: no network, no runner, no YAML
library, so it runs anywhere python3 runs, including the ship's gate list and a bare checkout.

Why it exists: the rules were stated in three workflow files and a comment that cited a rules doc and
an audit that were not in the repository. Nothing could fail. A rule with no check is a wish, and the
next workflow added is the one that proves it.

What it cannot do, said out loud: it reads `cancel-in-progress` as a literal. A workflow that computes
it with an expression is reported as UNMEASURABLE (exit 3), not as a pass, because this check cannot
tell which polarity such a workflow has. It also reads the block form of `concurrency:` only; a flow
mapping on one line is UNMEASURABLE for the same reason.

Exit codes, one meaning each:
  0  every workflow follows the rule, and at least --min-workflows were found
  1  at least one workflow breaks it (the reason is printed against the file)
  2  the command line is wrong
  3  could not measure: the directory is missing, fewer files than the floor, a file that cannot be
     read, or a value this check cannot interpret. Not a pass, and never reported as one.
  78 is not used: this check reads only local files, so it has no "did not run" state.

Usage:
  python3 tools/ci/concurrency-audit.py --root . [--min-workflows 3]
  python3 tools/ci/concurrency-audit.py --self-test
"""

import argparse
import os
import re
import subprocess
import sys
import tempfile

EXIT_OK = 0
EXIT_VIOLATION = 1
EXIT_USAGE = 2
EXIT_UNMEASURABLE = 3

WORKFLOW_DIR = os.path.join(".github", "workflows")
DEFAULT_MIN_WORKFLOWS = 3

# What counts as "this workflow can put something durable outside the repository", which is what makes
# a cancelled predecessor dangerous: a cancelled publisher leaves a tag behind its files, and the next
# run starts from a world where that half-published state exists. A disposable artifact uploaded for a
# run's own logs is not in this list on purpose (see concurrency-rule.md, rule 2).
PUBLISHING_MARKERS = [
    (re.compile(r"\bgh release (create|upload)\b"), "gh release create/upload"),
    (re.compile(r"(softprops/action-gh-release|actions/upload-release-asset|actions/create-release)"),
     "a release action"),
    (re.compile(r"\bwrangler (pages )?deploy\b"), "wrangler deploy"),
    (re.compile(r"\b(npm|yarn|pnpm) publish\b"), "a package publish"),
    (re.compile(r"\bdocker push\b"), "docker push"),
    (re.compile(r"\btwine upload\b"), "twine upload"),
    (re.compile(r"\bgit push\b.*(--tags|--follow-tags)"), "git push --tags"),
    (re.compile(r"\binputs\.deploy\b"), "a dispatch input that deploys"),
    (re.compile(r"\bscripts/ship\.sh\b"), "the ship script, whose default path deploys"),
]

# A line that runs the ship script with --gates is the gates only; the deploy branch is not reached.
GATES_ONLY = re.compile(r"--gates\b")


def strip_comment(line):
    """Drop a YAML comment: a # at the start or after whitespace, outside quotes.

    This is what keeps a workflow that merely talks about deploying in a comment from being graded as
    if it deployed, and what makes a `# concurrency:` block in a comment not count as a block.
    """
    quote = None
    for i, ch in enumerate(line):
        if quote:
            if ch == quote:
                quote = None
            continue
        if ch in ("'", '"'):
            quote = ch
            continue
        if ch == "#" and (i == 0 or line[i - 1] in " \t"):
            return line[:i]
    return line


def parse_concurrency(text):
    """Return (found_block, group, cancel, problem) for the top-level concurrency key."""
    lines = [strip_comment(l) for l in text.splitlines()]
    starts = [i for i, l in enumerate(lines) if re.match(r"^concurrency\s*:", l)]
    if not starts:
        return False, None, None, None
    if len(starts) > 1:
        return True, None, None, "concurrency is declared %d times" % len(starts)
    first = lines[starts[0]]
    inline = first.split(":", 1)[1].strip()
    if inline and not inline.startswith("#"):
        return True, None, None, ("concurrency is written inline (%s); this check reads the block form"
                                  % inline[:40])
    group = cancel = None
    for line in lines[starts[0] + 1:]:
        if not line.strip():
            continue
        if not line[:1].isspace():
            break
        m = re.match(r"^\s+group\s*:\s*(.*)$", line)
        if m and group is None:
            group = m.group(1).strip().strip("'\"")
        m = re.match(r"^\s+cancel-in-progress\s*:\s*(.*)$", line)
        if m and cancel is None:
            cancel = m.group(1).strip().strip("'\"")
    return True, group, cancel, None


def publishing_reasons(stripped_lines):
    found = []
    for line in stripped_lines:
        low = line.lower()
        for rx, label in PUBLISHING_MARKERS:
            if not rx.search(low):
                continue
            if label == "the ship script, whose default path deploys" and GATES_ONLY.search(low):
                continue
            if label not in found:
                found.append(label)
    return found


def verdict(name, text):
    """Return (state, klass, detail) where state is 'ok', 'violation' or 'unmeasurable'."""
    stripped = [strip_comment(l) for l in text.splitlines()]
    found, group, cancel, problem = parse_concurrency(text)
    if not found:
        return ("violation", "unknown",
                "no concurrency block: a workflow with no group runs in parallel with itself and "
                "nothing in this repository would notice (rule 1)")
    if problem:
        return "unmeasurable", "unknown", problem
    if not group:
        return "violation", "unknown", "concurrency has no group (rule 1)"
    reasons = publishing_reasons(stripped)
    klass = "publishes" if reasons else "checks"
    if cancel is None:
        return ("violation", klass,
                "cancel-in-progress is not stated: GitHub's default is false, so this workflow "
                "serialises instead of superseding its predecessor (rule 2)")
    low = cancel.lower()
    if low not in ("true", "false"):
        return ("unmeasurable", klass,
                "cancel-in-progress is %r, not true or false; this check reads literals and cannot "
                "say which polarity this workflow has (rule 2)" % cancel[:40])
    if klass == "publishes" and low != "false":
        return ("violation", klass,
                "this workflow publishes (%s) and cancels its own predecessor: a cancelled publisher "
                "leaves a tag behind its files (rule 2)" % "; ".join(reasons))
    if klass == "checks" and low != "true":
        return ("violation", klass,
                "this workflow checks and reports and does not cancel its predecessor: a stale run "
                "keeps a runner busy reporting on a tree nobody has any more (rule 2)")
    return "ok", klass, "group=%s, cancel-in-progress=%s, %s" % (group, low, klass)


def audit(root, min_workflows):
    directory = os.path.join(root, WORKFLOW_DIR)
    if not os.path.isdir(directory):
        print("COULD NOT MEASURE: no %s under %s. A check with no subject is not a pass."
              % (WORKFLOW_DIR, os.path.abspath(root)), file=sys.stderr)
        return EXIT_UNMEASURABLE
    names = sorted(n for n in os.listdir(directory) if n.endswith((".yml", ".yaml")))
    print("concurrency audit: %d workflow(s) under %s (floor %d)"
          % (len(names), WORKFLOW_DIR, min_workflows))
    if len(names) < min_workflows:
        print("COULD NOT MEASURE: %d workflow file(s) found, below the floor of %d. A scan that has "
              "lost most of its subject is not a pass." % (len(names), min_workflows), file=sys.stderr)
        return EXIT_UNMEASURABLE
    violations = []
    unmeasurable = []
    follows = 0
    for name in names:
        path = os.path.join(directory, name)
        try:
            with open(path, "r", encoding="utf-8", errors="replace") as fh:
                text = fh.read()
        except OSError as exc:
            print("COULD NOT MEASURE: %s could not be read (%s)" % (path, exc), file=sys.stderr)
            unmeasurable.append(name)
            continue
        state, klass, detail = verdict(name, text)
        if state == "ok":
            follows += 1
            print("  OK            %-32s %s" % (name, detail))
        elif state == "violation":
            violations.append(name)
            print("  VIOLATION     %-32s %s" % (name, detail))
        else:
            unmeasurable.append(name)
            print("  UNMEASURABLE  %-32s %s" % (name, detail))
    print("concurrency audit: %d follow the rule, %d do not, %d could not be measured"
          % (follows, len(violations), len(unmeasurable)))
    if violations:
        print("FAIL: %d workflow(s) break the concurrency rule: %s (tools/ci/concurrency-rule.md)"
              % (len(violations), ", ".join(violations)))
        return EXIT_VIOLATION
    if unmeasurable:
        print("COULD NOT MEASURE: %d workflow(s) could not be graded: %s"
              % (len(unmeasurable), ", ".join(unmeasurable)), file=sys.stderr)
        return EXIT_UNMEASURABLE
    return EXIT_OK


CHECKING_OK = """name: a check
on:
  push:
    branches: [main]
concurrency:
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - run: echo checking
"""

PUBLISHING_OK = """name: a publisher
on:
  workflow_dispatch:
concurrency:
  group: publish
  cancel-in-progress: false
jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - run: gh release create v1.0.0 --notes shipped
"""

SELF_TEST_CASES = [
    ("a checking workflow that states group and cancel-in-progress passes",
     {"a.yml": CHECKING_OK}, 1, EXIT_OK, "1 follow the rule, 0 do not"),
    ("a workflow with no concurrency block is a violation",
     {"a.yml": CHECKING_OK, "b.yml": "name: b\non:\n  push:\n    branches: [main]\njobs:\n  j:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n"},
     1, EXIT_VIOLATION, "no concurrency block"),
    ("a concurrency block with no group is a violation",
     {"a.yml": "name: a\non:\n  push:\nconcurrency:\n  cancel-in-progress: true\njobs:\n  j:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n"},
     1, EXIT_VIOLATION, "concurrency has no group"),
    ("a group with no cancel-in-progress is a violation, not a default",
     {"a.yml": "name: a\non:\n  push:\nconcurrency:\n  group: a\njobs:\n  j:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n"},
     1, EXIT_VIOLATION, "cancel-in-progress is not stated"),
    ("a publishing workflow that cancels its own predecessor is a violation",
     {"a.yml": PUBLISHING_OK.replace("cancel-in-progress: false", "cancel-in-progress: true")},
     1, EXIT_VIOLATION, "publishes"),
    ("a checking workflow that does not cancel is a violation",
     {"a.yml": CHECKING_OK.replace("cancel-in-progress: true", "cancel-in-progress: false")},
     1, EXIT_VIOLATION, "checks and reports"),
    ("a concurrency block that exists only in a comment is not a block",
     {"a.yml": CHECKING_OK.replace("concurrency:\n  group: ${{ github.workflow }}-${{ github.ref }}\n  cancel-in-progress: true\n", "# concurrency:\n#   group: a\n#   cancel-in-progress: true\n")},
     1, EXIT_VIOLATION, "no concurrency block"),
    ("a deploy named only in a comment does not make a checking workflow a publisher",
     {"a.yml": CHECKING_OK.replace("      - run: echo checking",
                                   "      # this never deploys, and says so here\n      - run: echo checking")},
     1, EXIT_OK, "1 follow the rule, 0 do not"),
    ("a workflow that runs the ship with --gates is a checker, not a publisher",
     {"a.yml": CHECKING_OK.replace("      - run: echo checking",
                                   "      - run: bash scripts/ship.sh --gates")},
     1, EXIT_OK, "1 follow the rule, 0 do not"),
    ("a workflow that runs the ship without --gates is a publisher and must not cancel",
     {"a.yml": CHECKING_OK.replace("      - run: echo checking",
                                   "      - run: bash scripts/ship.sh")},
     1, EXIT_VIOLATION, "publishes"),
    ("an empty workflows directory is not a pass",
     {}, 1, EXIT_UNMEASURABLE, "below the floor"),
    ("a tree below the floor is not a pass",
     {"a.yml": CHECKING_OK}, 3, EXIT_UNMEASURABLE, "below the floor"),
    ("a cancel-in-progress written as an expression is unmeasurable, not a pass",
     {"a.yml": CHECKING_OK.replace("cancel-in-progress: true",
                                   "cancel-in-progress: ${{ github.event_name == 'push' }}")},
     1, EXIT_UNMEASURABLE, "not true or false"),
    ("a missing workflows directory is unmeasurable",
     None, 1, EXIT_UNMEASURABLE, "COULD NOT MEASURE"),
    ("the control: the fixture that passed turns red when one word changes",
     {"a.yml": CHECKING_OK.replace("cancel-in-progress: true", "cancel-in-progress: false")},
     1, EXIT_VIOLATION, "VIOLATION"),
]


def run_one(files, floor):
    root = tempfile.mkdtemp(prefix="concurrency-audit-")
    if files is not None:
        directory = os.path.join(root, WORKFLOW_DIR)
        os.makedirs(directory)
        for name, text in files.items():
            with open(os.path.join(directory, name), "w", encoding="utf-8") as fh:
                fh.write(text)
    proc = subprocess.run(
        [sys.executable, os.path.abspath(__file__), "--root", root, "--min-workflows", str(floor)],
        capture_output=True, text=True)
    return proc.returncode, proc.stdout + proc.stderr


def self_test():
    failures = 0
    for label, files, floor, want_rc, want_text in SELF_TEST_CASES:
        rc, out = run_one(files, floor)
        ok = rc == want_rc and want_text in out
        if ok:
            print("PASS self-test: %s" % label)
        else:
            failures += 1
            print("FAIL self-test: %s\n  wanted exit %d and %r\n  got exit %d and:\n%s"
                  % (label, want_rc, want_text, rc, out.rstrip()))
    # The control in the list above is only a control if the same fixture passes when it is untouched:
    # a check that is red on everything tells nothing apart either.
    rc, out = run_one({"a.yml": CHECKING_OK}, 1)
    if rc == EXIT_OK:
        print("PASS self-test: the control fixture is green when untouched, so the red above is the change")
    else:
        failures += 1
        print("FAIL self-test: the control fixture is not green when untouched (exit %d)\n%s"
              % (rc, out.rstrip()))
    total = len(SELF_TEST_CASES) + 1
    if failures:
        print("self-test: %d of %d cases FAILED" % (failures, total))
        return EXIT_VIOLATION
    print("self-test: %d cases, each state told apart from the others" % total)
    return EXIT_OK


def main(argv):
    parser = argparse.ArgumentParser(description="Check .github/workflows against tools/ci/concurrency-rule.md")
    parser.add_argument("--root", default=".", help="repository root (default: .)")
    parser.add_argument("--min-workflows", type=int, default=DEFAULT_MIN_WORKFLOWS,
                        help="refuse to pass when fewer than this many workflow files are found "
                             "(default: %d)" % DEFAULT_MIN_WORKFLOWS)
    parser.add_argument("--self-test", action="store_true", help="prove each verdict on planted fixtures")
    args = parser.parse_args(argv)
    if args.self_test:
        return self_test()
    if args.min_workflows < 1:
        print("usage: --min-workflows must be at least 1; a floor of 0 is a scan that can find "
              "nothing and still pass", file=sys.stderr)
        return EXIT_USAGE
    return audit(args.root, args.min_workflows)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
