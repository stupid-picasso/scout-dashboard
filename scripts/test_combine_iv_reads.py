#!/usr/bin/env python3
"""scripts/combine_iv_reads.py: link order, fresh vs append, the same merge key/rule as pogo_extract.py's appraisal appender
(the extractor's key line is asserted to be unchanged), and
empty / missing / broken inputs."""
import json, os, re, subprocess, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPT = os.path.join(ROOT, 'scripts', 'combine_iv_reads.py')
fails = []


def check(name, ok, detail=''):
    print(('ok   ' if ok else 'FAIL ') + name + ('' if ok else '  ' + str(detail)[:400]))
    if not ok:
        fails.append(name)


def r(name, cp, hp, **kw):
    return dict(name=name, cp=cp, hp=hp, **kw)


def run(d, parts, fresh=None, existing=None):
    out = os.path.join(d, 'out', 'appraisal_import.json')
    if existing is not None:
        os.makedirs(os.path.dirname(out), exist_ok=True)
        open(out, 'w').write(existing if isinstance(existing, str) else json.dumps(existing))
    paths = []
    for i, p in enumerate(parts):
        f = os.path.join(d, 'p%d.json' % i)
        if p is not None:
            open(f, 'w').write(p if isinstance(p, str) else json.dumps(p))
        paths.append(f)
    cmd = [sys.executable, SCRIPT, '--out', out] + (['--fresh', fresh] if fresh else []) + paths
    pr = subprocess.run(cmd, capture_output=True, text=True)
    res = json.load(open(out)) if os.path.exists(out) else None
    return pr.returncode, res


with tempfile.TemporaryDirectory() as d:
    a, b, c = [r('Pidgey', 10, 20, atkIV=1)], [r('Rattata', 11, 21)], [r('Zubat', 12, 22)]
    rc, res = run(d, [a, b, c])
    check('link order kept', rc == 0 and [x['name'] for x in res] == ['Pidgey', 'Rattata', 'Zubat'], res)

with tempfile.TemporaryDirectory() as d:
    old = [r('Pidgey', 10, 20, atkIV=0)]
    rc, res = run(d, [[r('Rattata', 1, 2)]], existing=old)
    check('fresh (default) ignores the file on disk', res == [r('Rattata', 1, 2)], res)

with tempfile.TemporaryDirectory() as d:
    old = [r('Pidgey', 10, 20, atkIV=0), r('Zubat', 5, 6)]
    rc, res = run(d, [[r('Rattata', 1, 2)]], fresh='false', existing=old)
    check('fresh=false appends after the file on disk', res == old + [r('Rattata', 1, 2)], res)

with tempfile.TemporaryDirectory() as d:
    # same key: later read replaces in place, keeping the first position; key is case/space-insensitive on name
    old = [r('Pidgey', 10, 20, atkIV=0), r('Zubat', 5, 6)]
    new = [[r(' pidgey ', 10, 20, atkIV=9)], [r('PIDGEY', 10, 20, atkIV=15), r('Pidgey', 10, 21)]]
    rc, res = run(d, new, fresh='false', existing=old)
    check('same key replaces in place, last write wins', res == [r('PIDGEY', 10, 20, atkIV=15), r('Zubat', 5, 6), r('Pidgey', 10, 21)], res)

with tempfile.TemporaryDirectory() as d:
    # a duplicate inside the file on disk keeps its first occurrence (the appender's rule); None cp/hp are part of the key
    old = [r('A', None, 1, v=1), r('A', None, 1, v=2), r('A', None, 2, v=3)]
    rc, res = run(d, [[r('A', None, 1, v=4)]], fresh='false', existing=old)
    check('existing de-duplicated first-wins, then replaced', res == [r('A', None, 1, v=4), r('A', None, 2, v=3)], res)

with tempfile.TemporaryDirectory() as d:
    rc, res = run(d, [[], [r('Zubat', 1, 1)], []])
    check('empty parts are fine', rc == 0 and res == [r('Zubat', 1, 1)], res)
    rc, res = run(d, [[], []])
    check('all parts empty writes an empty list', rc == 0 and res == [], res)

with tempfile.TemporaryDirectory() as d:
    rc, res = run(d, [[r('Pidgey', 1, 1)], None, 'not json', {'a': 1}, [r('Zubat', 2, 2)]])
    check('missing / broken parts skipped', rc == 0 and [x['name'] for x in res] == ['Pidgey', 'Zubat'], (rc, res))

with tempfile.TemporaryDirectory() as d:
    rc, res = run(d, [None, 'oops'], existing=[r('Keep', 1, 1)])
    check('no readable part: exit 1 and the file is left alone', rc == 1 and res == [r('Keep', 1, 1)], (rc, res))

with tempfile.TemporaryDirectory() as d:
    rc, res = run(d, [[r('Pidgey', 1, 1)]], fresh='false', existing='garbage')
    check('unreadable existing file treated as empty', rc == 0 and res == [r('Pidgey', 1, 1)], (rc, res))

# the merge key must stay the extractor's own
src = open(os.path.join(ROOT, 'pogo_extract.py')).read()
check('extractor appender key unchanged',
      'return (str(rec.get("name") or "").strip().lower(), rec.get("cp"), rec.get("hp"))' in src)

print('%d failed' % len(fails))
sys.exit(1 if fails else 0)
