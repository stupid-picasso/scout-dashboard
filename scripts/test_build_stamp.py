#!/usr/bin/env python3
"""The build date next to the version in Home > About ("Professor v53.392 · built 2026-11-29"): the helper moves it, and the date is the
same in every generated file and is stored in the source (so --check does not depend on the day it runs)."""
import os, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'scripts'))
import build_bundles as b

fail = 0
def check(name, ok, detail=''):
    global fail
    if not ok:
        fail += 1
        print('FAIL', name, detail)

t, n = b.stamp_build_date('x Professor v53.9 &middot; built 2026-01-02{{ aboutBuild }} y', '2026-11-29')
check('the source form (entity) is stamped', n == 1 and 'built 2026-11-29{{' in t and t.startswith('x Professor v53.9 &middot;'), t)
t, n = b.stamp_build_date('Professor v53.9 · built 2026-01-02', '2027-02-03')
check('the built form (the dot as a character) is stamped', n == 1 and t.endswith('built 2027-02-03'), t)
t, n = b.stamp_build_date('Professor v53.9 \\u00b7 built 2026-01-02', '2027-02-03')
check('the bundle form (the dot as \\u00b7 in a script string) is stamped', n == 1 and t.endswith('built 2027-02-03'), t)
t, n = b.stamp_build_date('no stamp here', '2026-11-29')
check('text without the stamp is left alone', n == 0 and t == 'no stamp here')

dates = {}
for f in ('Scout Dashboard.dc.html', 'Scout Dashboard Standalone.dc.html', 'Scout Dashboard.html', 'index.html'):
    txt = open(os.path.join(ROOT, f), encoding='utf-8').read()
    m = re.findall(r'Professor (v\d+\.\d+) (?:·|&middot;|\\u00b7) built (\d{4}-\d{2}-\d{2})', txt)
    check(f + ' shows version and build date once', len(m) == 1, m)
    if m:
        dates[f] = m[0]
check('every generated file shows the same version and date', len(set(dates.values())) == 1, dates)
if fail:
    sys.exit(1)
print('ok: build date checks passed')
