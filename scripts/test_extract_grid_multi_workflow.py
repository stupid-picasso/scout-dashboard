#!/usr/bin/env python3
"""test_extract_grid_multi_workflow.py - structure of .github/workflows/extract-grid-multi.yml: up to three links in parallel, one
extract leg per link that writes nothing to git, a final combine job that is the only one that commits, in the pogo-data-commit
group, only data/grid_import.json, behind a boolean `commit` input (default true). Static text checks, no YAML library.
USAGE: python3 scripts/test_extract_grid_multi_workflow.py
"""
import os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
text = open(os.path.join(ROOT, '.github', 'workflows', 'extract-grid-multi.yml'), encoding='utf8').read()
fails = []
def check(name, ok, detail=''):
    print(('ok   ' if ok else 'FAIL ') + name + ('' if ok else '  ' + str(detail)[:400]))
    if not ok: fails.append(name)

def inp(name):
    m = re.search(r'^      %s:\n((?:        .*\n)+)' % name, text, re.M)
    return m.group(1) if m else None

check('W1 workflow_dispatch only', re.search(r'^on:\n  workflow_dispatch:', text, re.M) and not re.search(r'^  (push|schedule|pull_request):', text, re.M))
check('W1 link1 is required, link2 and link3 optional', inp('link1') and 'required: true' in inp('link1') and all(inp(n) and 'required: false' in inp(n) for n in ('link2', 'link3')))
d = {n: inp(n) for n in ('fps', 'scene_detect', 'scene_threshold')}
check('W1 fps 2, scene detection off, threshold 0.3 by default', all(d.values()) and "default: '2'" in d['fps'] and "default: 'false'" in d['scene_detect'] and "default: '0.3'" in d['scene_threshold'], d)
c = inp('commit')
check('W2 commit is a boolean defaulting to true', bool(c) and 'type: boolean' in c and re.search(r'default:\s*true\s*$', c, re.M), c)

body = text.split('\njobs:\n')[1]
ext, comb = body.split('\n  combine:\n')
check('W3 one extract leg per link, 3 legs, a failed leg does not cancel the others',
      re.findall(r'idx: (\d)', ext) == ['1', '2', '3'] and all('link: ${{ inputs.link%d }}' % i in ext for i in (1, 2, 3)) and 'fail-fast: false' in ext)
steps = re.split(r'^      - name: ', ext, flags=re.M)[1:]
check('W3 every leg step is skipped for an empty link', len(steps) >= 7 and all(re.search(r"^        if: .*matrix\.link != ''", s, re.M) for s in steps),
      [s.split('\n')[0] for s in steps if not re.search(r"^        if: .*matrix\.link != ''", s, re.M)])
check('W3 the leg runs the grid extractor on the downloaded clip with the fps/scene inputs',
      'python pogo_extract.py --grid /tmp/drive_video/clip.mp4' in ext and '--fps "$IN_FPS"' in ext and '--scene-threshold "$IN_SCENE_THRESHOLD"' in ext)
check('W3 the leg starts from no data/grid_import.json and uploads it as grid-reads-<idx>',
      'rm -f data/grid_import.json' in ext and 'name: grid-reads-${{ matrix.idx }}' in ext and 'path: data/grid_import.json' in ext)
check('W4 extract legs never commit or push and stay read-only', not re.search(r'ci_push|git (push|add|commit)|contents: write|concurrency', ext), ext)
check('W4 default permission is read-only; combine alone gets write', re.search(r'^permissions:\n  contents: read', text, re.M) and re.search(r'permissions:\n      contents: write', comb) and text.count('contents: write') == 1)
check('W5 combine waits for the legs and takes the pogo-data-commit group without cancelling', 'needs: extract' in comb and 'group: pogo-data-commit' in comb and 'cancel-in-progress: false' in comb)
check('W6 combine downloads grid-reads-* and runs combine_grid_reads.py on parts 1, 2, 3 in order, writing data/grid_import.json',
      'pattern: grid-reads-*' in comb and re.search(r'combine_grid_reads\.py --out data/grid_import\.json[^\n]*\\\n\s*grid-parts/grid-reads-1/grid_import\.json[^\n]*\\\n\s*grid-parts/grid-reads-2/grid_import\.json[^\n]*\\\n\s*grid-parts/grid-reads-3/grid_import\.json', comb), comb)
check('W6 the combine step does not depend on the commit flag', 'if:' not in comb.split('- name: Combine the reads')[1].split('run:')[0])
m = re.search(r'- name: Commit combined data\n(.*)', comb, re.S)
commit = m.group(1) if m else ''
cond = re.search(r'^        if: (.*)$', commit, re.M)
check('W7 the commit step is conditional on the commit input; only an explicit false skips it', bool(cond) and 'inputs.commit' in cond.group(1) and '!= false' in cond.group(1), cond and cond.group(1))
check('W7 it force-adds (data/*.json is git-ignored) and pushes through ci_push.sh', 'git add -f data/grid_import.json' in commit and 'scripts/ci_push.sh' in commit and 'CI_PUSH_BRANCH: ${{ github.ref_name }}' in commit, commit)
check('W7 the only path committed is data/grid_import.json', re.findall(r'data/[\w./*-]+', commit.split('\n      - name:')[0]) == ['data/grid_import.json'] * 2 and not re.search(r'\bdata/\s|data/\*|git add (-A|\.)', commit), commit)
check('W7 no private push/pull loop', not re.search(r'\bgit (push|pull)\b', commit))
order = [comb.index('- name: Combine the reads'), comb.index('- name: Keep the combined reads'), comb.index('- name: Commit combined data')]
check('W8 combine, then the unconditional artifact, then the commit', order == sorted(order) and 'if:' not in comb.split('- name: Keep the combined reads')[1].split('uses:')[0] and 'name: grid-combined' in comb)
check('W9 secrets: only the two Gemini keys, on the extract step only', set(re.findall(r'secrets\.(\w+)', text)) == {'GEMINI_API_KEY_ONE', 'GEMINI_API_KEY_TWO', 'GITHUB_TOKEN'} and 'secrets.GEMINI' not in comb)
print('%d checks failed: %s' % (len(fails), ', '.join(fails)) if fails else 'all checks passed')
sys.exit(1 if fails else 0)
