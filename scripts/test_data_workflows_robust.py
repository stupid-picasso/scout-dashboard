#!/usr/bin/env python3
"""test_data_workflows_robust.py - the four scheduled data workflows cannot fail silently and their PRs get CI. Static text checks of
.github/workflows/update-{pvpoke-data,meta-list,pokemon-data,events-gbl}.yml (no YAML library, like test_update_*_workflow.py), plus the pure
rules of scripts/check_feed_guard.py.
  R1 no `|| echo` / `|| true` / `; true` hides a failure in the four workflows
  R2 each PR-opening workflow looks for an open PR on the branch (gh pr list --head) and updates it, and a failed open is ::error:: + exit 1
  R3 each PR-opening workflow dispatches test.yml and qa.yml on the branch, with actions: write in that job only, failing loudly on an API error
  R4 test.yml and qa.yml can be dispatched; update-events-gbl.yml has no PR and no actions: write
  R5 events: the feed guard runs before the commit, optional steps with continue-on-error are reported by a final failing step
  R6 the feed guard's rules; R7 no deprecated Node 20 action majors; R8 this test is wired into test.yml
USAGE: python3 scripts/test_data_workflows_robust.py
"""
import os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WF = os.path.join(ROOT, '.github', 'workflows')
fails = []


def check(name, ok, detail=''):
    print(('ok   ' if ok else 'FAIL ') + name + ('' if ok else '  ' + str(detail)[:300]))
    if not ok:
        fails.append(name)


def rd(n):
    return open(os.path.join(WF, n), encoding='utf-8').read()


def code(t):
    return '\n'.join(l for l in t.split('\n') if not l.lstrip().startswith('#'))


def step(t, name):
    """The text of the step whose name starts with `name` (up to the next step)."""
    parts = re.split(r'(?m)^      - ', code(t))
    for p in parts:
        if re.match(r'name: ' + re.escape(name), p):
            return p
    return ''


PR_FLOWS = {'update-pvpoke-data.yml': 'Open a PR if anything changed',
            'update-meta-list.yml': 'Open a pull request if the list changed',
            'update-pokemon-data.yml': 'Open PR for new Pokemon'}
ALL = list(PR_FLOWS) + ['update-events-gbl.yml']
T = {n: code(rd(n)) for n in ALL}

for n in ALL:
    check('R1 %s hides no failure behind || echo / || true / ; true' % n, not re.search(r'\|\|\s*(echo|true|:)\b|;\s*true\b', T[n]), re.findall(r'[^\n]*\|\|\s*(?:echo|true)[^\n]*', T[n]))

for n, title in PR_FLOWS.items():
    s = step(rd(n), title)
    check('R2 %s: the PR step exists and has an id' % n, bool(s) and re.search(r'^\s*id: pr\s*$', s, re.M) is not None)
    check('R2 %s: an already-open PR for the branch is looked up and updated, not an error' % n,
          ('gh pr list --head "$BRANCH"' in s and 'gh pr edit' in s) if n != 'update-meta-list.yml' else ('head=$OWNER:$BRANCH' in s and 'PATCH' in s))
    check('R2 %s: a failed PR open is an ::error:: line and exit 1' % n, re.search(r'::error::Could not open the (PR|pull request).*?\n\s*(cat[^\n]*\n\s*|if [^\n]*\n\s*)?exit 1', s, re.S) is not None)
    check('R2 %s: the branch is handed to the dispatch step' % n, 'echo "branch=$BRANCH" >> "$GITHUB_OUTPUT"' in s)
    check('R2 %s: the PR body says how checks are started and that they may not show' % n, 'does not start the Tests or QA workflows by itself' in s and 'Run workflow' in s and 'workflow_dispatch' in s)

    d = step(rd(n), 'Start Tests and QA on the PR branch')
    check('R3 %s: a dispatch step exists, runs only when a branch was opened' % n, bool(d) and "steps.pr.outputs.branch != ''" in d)
    check('R3 %s: it POSTs a dispatch of both test.yml and qa.yml on the branch' % n,
          'for wf in test.yml qa.yml' in d and 'actions/workflows/$wf/dispatches' in d and '--method POST' in d and '-f ref="$IN_PR_BRANCH"' in d and 'GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}' in d)
    check('R3 %s: an API error is an ::error:: line and a non-zero exit' % n, '::error::Could not start $wf' in d and 'failed=1' in d and 'exit "$failed"' in d and 'set -euo pipefail' in d)
    check('R3 %s: actions: write is granted in the one job, once' % n, len(re.findall(r'^\s*actions: write', T[n], re.M)) == 1 and re.search(r'^permissions:\n  contents: read\b', T[n], re.M) is not None)

check('R4 test.yml and qa.yml can be started by workflow_dispatch', all(re.search(r'^  workflow_dispatch:', rd(f), re.M) for f in ('test.yml', 'qa.yml')))
check('R4 update-events-gbl.yml opens no PR and gets no actions: write', 'actions: write' not in T['update-events-gbl.yml'] and 'pr create' not in T['update-events-gbl.yml'])

ev = rd('update-events-gbl.yml')
evc = T['update-events-gbl.yml']
check('R5 the feed guard runs after the refresh and before the commit',
      'scripts/check_feed_guard.py' in evc and evc.index('Refresh feed') < evc.index('check_feed_guard.py') < evc.index('Commit if changed'))
cc = len(re.findall(r'continue-on-error: true', evc))
ids = re.findall(r'id: (moves|promo|verify)\b', evc)
check('R5 every continue-on-error step has an id the last step reports', cc == 3 and sorted(ids) == ['moves', 'promo', 'verify'], (cc, ids))
last = evc[evc.rindex('      - name:'):]
check('R5 the last step reports all three optional steps', all("steps.%s.outcome == 'failure'" % k in last for k in ('moves', 'promo', 'verify')) and 'always()' in last)
check('R5 promo and cross-check failures only warn (summary line), exit 0', '::warning::Promo codes' in last and '::warning::Official cross-check' in last and last.count('GITHUB_STEP_SUMMARY') >= 3)
mv = last[last.index('"$IN_MOVES" = "failure"'):]
check('R5 only a failed event-moves step is an ::error:: and exit 1', '::error::' in mv and re.search(r'^\s*exit 1\s*$', mv, re.M) is not None and last.count('exit 1') == 1 and last.count('::error::') == 1)
check('R5 the refresh step is not continue-on-error', 'continue-on-error' not in step(ev, 'Refresh feed'))
check('R5 the commit step is not masked', not re.search(r'ci_push\.sh[^\n]*(\|\||;)', evc))

# R6: the guard's pure rules
sys.path.insert(0, os.path.join(ROOT, 'scripts'))
try:
    import check_feed_guard as g
except Exception as ex:
    g = None
    check('R6 scripts/check_feed_guard.py imports', False, ex)
if g:
    lg = lambda cup: {'name': 'x', 'cp': 1500, **({'cup': {'types': []}} if cup else {})}
    feed = lambda ne, ng, cup=True: {'events': [{}] * ne, 'gbl': [{'leagues': [lg(cup)]}] * ng}
    old = feed(20, 6)
    check('R6 an empty events list is refused', g.problems(feed(0, 6), old) and g.problems(feed(0, 6), None))
    check('R6 an empty GBL list or a missing key is refused', g.problems(feed(20, 0), old) and g.problems({'events': [{}]}, old))
    check('R6 a shrink of more than 50% is refused', g.problems(feed(9, 6), old) and g.problems(feed(20, 2), old))
    check('R6 exactly half, and growth, pass', not g.problems(feed(10, 3), old) and not g.problems(feed(25, 8), old))
    check('R6 allow_shrink lets a real clear-out through but not an empty list', not g.problems(feed(9, 6), old, True) and g.problems(feed(0, 6), old, True))
    check('R6 losing every game-master cup is refused', g.problems(feed(20, 6, cup=False), old) and not g.problems(feed(20, 6, cup=False), feed(20, 6, cup=False)))
    check('R6 a first feed with nothing to compare passes when not empty', not g.problems(feed(3, 1), None))

for n in ALL:
    check('R7 %s uses no Node 20 action majors (checkout@v4, setup-node@v4, setup-python@v5)' % n, not re.search(r'actions/(checkout@v4|setup-node@v4|setup-python@v5)\b', T[n]))

t = rd('test.yml')
check('R8 this test is run by test.yml', 'scripts/test_data_workflows_robust.py' in t)
print('%d failed' % len(fails))
sys.exit(1 if fails else 0)
