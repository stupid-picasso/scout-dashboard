#!/usr/bin/env python3
"""Static checks on update-pvpoke-data.yml's PR step (no network): a failed PR creation must fail the step loudly (not a warning that
passes green), the PR body must say the bot PR starts no checks and how to run them, and Tests must be runnable by hand."""
import os, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
rd = lambda n: open(os.path.join(ROOT, ".github", "workflows", n), encoding="utf-8").read()
wf, tests = rd("update-pvpoke-data.yml"), rd("test.yml")
fails = []
def check(name, ok):
    print(("ok   " if ok else "FAIL ") + name)
    if not ok:
        fails.append(name)

step = wf[wf.index("- name: Open a PR if anything changed"):]
check("gh pr create is not followed by an `|| echo` fallback", not re.search(r"gh pr create[^\n]*\n?[^\n]*\|\|\s*echo", step))
check("a failed gh pr create exits non-zero", re.search(r"if ! gh pr create.*?::error::.*?exit 1\s*\n\s*fi", step, re.S) is not None)
check("the PR step has no ::warning:: about PR creation", "::warning::Could not open the PR" not in wf)
check("the PR body says bot PRs start no Tests/QA and how to run them", "does not start the Tests or QA workflows" in step and "Run workflow" in step)
check("test.yml can be run by hand", re.search(r"^\s*workflow_dispatch:", tests, re.M) is not None)
print("%d failed" % len(fails))
sys.exit(1 if fails else 0)
