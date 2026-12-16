#!/usr/bin/env python3
"""test_update_meta_list_workflow.py - structure of .github/workflows/update-meta-list.yml: a weekly cron plus a manual run, its own
concurrency group, write access only inside the one job, a pull request opened through the REST API that FAILS the run when it cannot be
opened (the older update-pvpoke-data.yml only prints a warning), and never an auto-merge. Static text checks, no YAML library.
USAGE: python3 scripts/test_update_meta_list_workflow.py
"""
import os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
text = open(os.path.join(ROOT, '.github', 'workflows', 'update-meta-list.yml'), encoding='utf8').read()
fails = []
def check(name, ok, detail=''):
    print(('ok   ' if ok else 'FAIL ') + name + ('' if ok else '  ' + str(detail)[:400]))
    if not ok: fails.append(name)

code = '\n'.join(l for l in text.split('\n') if not l.lstrip().startswith('#'))
check('M1 weekly cron (once a week, day-of-week field set) and a manual run',
      re.search(r"^  schedule:\n    - cron: '(\d+) (\d+) \* \* (\d)'", code, re.M) and re.search(r'^  workflow_dispatch:', code, re.M), code[:400])
check('M2 own concurrency group, a running job is not cancelled', re.search(r'^concurrency:\n  group: update-meta-list\n  cancel-in-progress: false', code, re.M))
check('M3 read-only by default, write only in the one job', re.search(r'^permissions:\n  contents: read', code, re.M) and code.count('contents: write') == 1 and code.count('pull-requests: write') == 1)
check('M4 downloads retried 3 times', 'for attempt in 1 2 3' in code and 'scripts/build_meta_list.js --urls' in code)
check('M5 builds with the script and writes the PR report', re.search(r'node scripts/build_meta_list\.js --src .* --report ', code))
check('M6 runs the builder test and this test before the PR', 'node scripts/test_meta_list_builder.js' in code and 'test_update_meta_list_workflow.py' in code
      and code.index('test_meta_list_builder.js') < code.index('Open a pull request'))
check('M7 commits to a dated branch meta-list-YYYYMMDD and force-adds only the one data file',
      'BRANCH="meta-list-$(date -u +%Y%m%d)"' in code and 'git add -f data/meta_signals.json' in code and not re.search(r'git add (-A|\.|-u)', code))
check('M8 opens the PR through the REST API with the GITHUB_TOKEN', 'api.github.com/repos/$GITHUB_REPOSITORY' in code and '/pulls"' in code and 'secrets.GITHUB_TOKEN' in code and 'gh pr create' not in code)
tail = code.split('Could not open the pull request')[1] if 'Could not open the pull request' in code else ''
check('M9 failing to open the PR is an error and a non-zero exit, not a warning',
      '::error::Could not open the pull request' in code and re.search(r'^\s*exit 1\s*$', tail, re.M) and '::warning::Could not open' not in code and '|| echo' not in code)
check('M10 never merges or auto-merges', not re.search(r'gh pr merge|--auto|enable_auto_merge|auto-merge: true|/merge"|pulls/\$NUM/merge|automerge', code, re.I))
check('M11 uses set -euo pipefail in every run block', code.count('set -euo pipefail') >= 4, code.count('set -euo pipefail'))
if fails:
    print('%d check(s) failed' % len(fails)); sys.exit(1)
print('ok: update-meta-list workflow checks passed')
