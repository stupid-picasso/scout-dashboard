#!/usr/bin/env python3
"""test_iv_read_check.py - the CP/HP check of the IV (appraisal) pipeline, on REAL misreads from the owner's recordings
(scripts/fixtures/iv_read_cases.json: IV runs 55-57 against detail runs 74-80, 2026-12-04), offline (no Gemini, no frames).

Why: the IV path identified every sighting from one frame with no check, so a truncated CP (64 for 648) or a misspelt species (Stuffful)
reached the app, matched no roster row there (exact name+CP+HP) and left the Pokemon without IVs.
  T1 every real impossible read is flagged bad_read; the real good reads are never flagged bad_read
  T2 finalize_reads re-reads a bad sighting from its other frames and votes: the possible reading wins (cpFixed)
  T3 nothing possible on the other frames -> the read is kept and flagged cpSuspect, never guessed
  T4 species names snap to the real species (Stuffful -> Stufful, Mr. Mime -> Mr Mime); Dudunsparce is not turned into Dunsparce
  T5 wiring: run_appraisal_pipeline calls finalize_reads before the duplicate resolver and drops the helper paths
USAGE: python3 scripts/test_iv_read_check.py
"""
import json, os, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.environ["GEMINI_API_KEY_1"] = "keyAAAAAA111"
os.environ.setdefault("POGO_DEBUG_DIR", tempfile.mkdtemp())
os.environ["PREFLIGHT"] = "0"
import pogo_extract as px

fails = []
def check(name, ok, detail=''):
    print(('ok   ' if ok else 'FAIL ') + name + ('' if ok else '  ' + str(detail)))
    if not ok: fails.append(name)

def guarded(name, fn):
    try:
        fn()
    except Exception as e:
        check(name + ' ran without error', False, repr(e))

CASES = json.load(open(os.path.join(ROOT, 'scripts', 'fixtures', 'iv_read_cases.json')))

def t1():
    bad = [b['read'] for b in CASES['bad']]
    missed = [r for r in bad if px.check_read(dict(r)) != 'bad_read']
    check('T1 all %d real impossible reads are flagged' % len(bad), not missed, missed[:3])
    false_alarm = [r for r in CASES['good'] if px.check_read(dict(r)) == 'bad_read']
    check('T1 none of %d real good reads is flagged bad_read' % len(CASES['good']), not false_alarm, false_alarm[:3])
    trunc = [b for b in CASES['bad'] if b['truth_cp'] and str(b['truth_cp']).startswith(str(b['read']['cp']))]
    check('T1 the fixture holds real truncated CPs (Turtwig 64 -> 648 and friends)', len(trunc) >= 20, len(trunc))

def t2():
    cases = [b for b in CASES['bad'] if b['truth_cp']]
    wrong = []
    for b in cases:
        it = dict(b['read'], _framePath='mid.png', _groupPaths=['first.png', 'mid.png', 'last.png'])
        truth = {'name': it['name'], 'cp': b['truth_cp'], 'hp': it['hp']}
        reader = lambda paths, t=truth: [dict(t) for _ in paths]
        px.finalize_reads([it], reader=reader)
        if it.get('cp') != b['truth_cp'] or it.get('cpFixed') is not True:
            wrong.append((b['read']['name'], b['read']['cp'], it.get('cp')))
    check('T2 a re-read of the other frames repairs all %d real cases' % len(cases), not wrong, wrong[:3])

def t3():
    b = next(b for b in CASES['bad'] if b['truth_cp'])
    it = dict(b['read'], _framePath='mid.png', _groupPaths=['first.png', 'mid.png', 'last.png'])
    px.finalize_reads([it], reader=lambda paths: [dict(name=it['name'], cp=it['cp'], hp=it['hp']) for _ in paths])
    check('T3 same impossible read on every frame: kept as read, cpSuspect', it['cp'] == b['read']['cp'] and it.get('cpSuspect') is True and not it.get('cpFixed'), it)
    it2 = dict(b['read'])
    px.finalize_reads([it2], reader=lambda paths: [])
    check('T3 no other frames: kept, cpSuspect', it2['cp'] == b['read']['cp'] and it2.get('cpSuspect') is True, it2)

def t4():
    for n in CASES['names']:
        it = dict(n['read'])
        px.finalize_reads([it], reader=lambda paths: [])
        check('T4 %s -> %s' % (n['read']['name'], n['species']), it['name'] == n['species'], it['name'])
    it = {'name': 'Dudunsparce', 'cp': 1500, 'hp': 150, 'atkIV': 10, 'defIV': 10, 'staIV': 10}
    px.finalize_reads([it], reader=lambda paths: [])
    check('T4 Dudunsparce is not turned into Dunsparce', it['name'] == 'Dudunsparce', it['name'])

def t5():
    src = open(os.path.join(ROOT, 'pogo_extract.py'), encoding='utf8').read()
    a = src.index('def run_appraisal_pipeline(')
    body = src[a:src.index('\ndef _identify_frames', a)]
    check('T5 finalize_reads runs before the duplicate resolver', 'finalize_reads(items)' in body and body.index('finalize_reads(items)') < body.index('_resolve_duplicate_sightings(items)'))
    check('T5 the group paths are dropped before the items go out', '_groupPaths' in body and 'pop("_groupPaths"' in body)

for name, fn in (('T1', t1), ('T2', t2), ('T3', t3), ('T4', t4), ('T5', t5)):
    guarded(name, fn)
print('%d checks failed: %s' % (len(fails), ', '.join(fails)) if fails else 'all checks passed')
sys.exit(1 if fails else 0)
