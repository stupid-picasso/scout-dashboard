#!/usr/bin/env python3
"""test_extract_multi_commit_flag.py - extract-iv-multi.yml has a `commit` input (boolean, default true): false combines and keeps the combined file
as a build artifact but skips the commit step; the default behaves as before. Static text checks, no YAML library.
USAGE: python3 scripts/test_extract_multi_commit_flag.py
"""
import os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
text = open(os.path.join(ROOT, '.github', 'workflows', 'extract-iv-multi.yml'), encoding='utf8').read()
fails = []
def check(name, ok, detail=''):
    print(('ok   ' if ok else 'FAIL ') + name + ('' if ok else '  ' + str(detail)))
    if not ok: fails.append(name)

m = re.search(r'^      commit:\n((?:        .*\n)+)', text, re.M)
block = m.group(1) if m else ''
check('C1 a `commit` dispatch input exists', bool(m))
check('C1 it is a boolean that defaults to true', 'type: boolean' in block and re.search(r'default:\s*true\s*$', block, re.M), block)

def step(name):
    parts = re.split(r'^      - name: ', text, flags=re.M)
    return next((p for p in parts if p.startswith(name)), '')

commit = step('Commit combined data')
check('C2 the commit step exists and still pushes the combined file', 'scripts/ci_push.sh' in commit and 'data/appraisal_import_latest.json' in commit, commit)
cond = re.search(r'^        if: (.*)$', commit, re.M)
check('C2 the commit step is conditional on the commit input', bool(cond) and 'inputs.commit' in cond.group(1), commit)
check('C2 only an explicit false skips it (the default and true commit)', bool(cond) and "!= false" in cond.group(1), cond and cond.group(1))
check('C3 the combined file is uploaded as a build artifact, unconditionally', 'upload-artifact' in step('Keep the combined reads') and 'if:' not in step('Keep the combined reads').split('uses:')[0]
      and 'data/appraisal_import_latest.json' in step('Keep the combined reads'), step('Keep the combined reads'))
order = [text.index('- name: Combine the reads'), text.index('- name: Keep the combined reads'), text.index('- name: Commit combined data')]
check('C3 combine, then the artifact, then the (conditional) commit', order == sorted(order), order)
check('C4 the combine step does not depend on the flag', 'if:' not in step('Combine the reads').split('run:')[0])
check('C5 the trace dir is in the per-video debug artifact', 'data/debug_trace' in step('Keep the debug images'))
print('%d checks failed: %s' % (len(fails), ', '.join(fails)) if fails else 'all checks passed')
sys.exit(1 if fails else 0)
