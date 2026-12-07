#!/usr/bin/env python3
"""test_drop_log.py - the detail pipeline names every row it folds or drops, per run, in the run log (output schema unchanged).

Why: rows vanish between the per-frame reads and the written import (absorb_cpless, merge_frames pooling, drop_sparse, the batch duplicate
merge) and the log only gave counts, so the owner could not tell WHICH Pokemon were lost. Each step now prints a "[Dropped] <step>: <name>
CP .. HP .." line per row.
  T1 absorb_cpless names the CP-less row it folded and the row it went into; return value unchanged
  T2 drop_sparse names each dropped row; return value unchanged
  T3 merge_frames names the pooled group (species + CP); the merged records are unchanged
  T4 merge_duplicate_sightings names the folded sighting (name, CP, HP) and returns the same merged rows
  T5 nothing folded or dropped -> no [Dropped] line
  T6 wiring: run_gemini_video_ocr merges batch duplicates through merge_duplicate_sightings
USAGE: python3 scripts/test_drop_log.py
"""
import contextlib, io, os, sys, tempfile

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
    except Exception as e:  # old code: a missing helper fails the check instead of crashing the file
        check(name + ' ran without error', False, repr(e))

def run(fn, *a):
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        out = fn(*a)
    return out, [l for l in buf.getvalue().splitlines() if l.startswith('[Dropped]')]

def t1():
    recs = [{'name': 'Turtwig', 'cp': 648, 'hp': 95, 'weight': '10.2kg'}, {'name': 'Turtwig', 'cp': None, 'hp': 95, 'candy': 12}]
    (kept, n), lines = run(px.absorb_cpless, recs)
    check('T1 return unchanged', (len(kept), n) == (1, 1) and kept[0]['candy'] == 12, (kept, n))
    check('T1 the folded row is named with its target', len(lines) == 1 and 'absorb_cpless' in lines[0] and 'Turtwig HP 95' in lines[0] and 'Turtwig CP 648 HP 95' in lines[0], lines)
def t2():
    recs = [{'name': 'Ditto'}, {'name': 'Eevee', 'cp': 400, 'hp': 60}]
    (kept, dropped), lines = run(px.drop_sparse, recs)
    check('T2 return unchanged', ([r['name'] for r in kept], dropped) == (['Eevee'], ['Ditto']), (kept, dropped))
    check('T2 the dropped row is named', len(lines) == 1 and 'drop_sparse' in lines[0] and 'Ditto' in lines[0], lines)
def t3():
    seq = [(1, {'name': 'Psyduck', 'cp': 797, 'hp': 102, 'weight': '19.0kg'}), (2, {'name': 'Psyduck', 'cp': 797, 'hp': 102, 'weight': '19.0kg'}),
           (30, {'name': 'Psyduck', 'cp': 797, 'hp': 102, 'weight': '19.0kg'})]
    out, lines = run(px.merge_frames, seq)
    check('T3 records unchanged', len(out) == 1 and out[0]['cp'] == 797, out)
    check('T3 the pooled group is named', len(lines) == 1 and 'merge_frames' in lines[0] and 'psyduck' in lines[0].lower() and '797' in lines[0], lines)
def t4():
    items = [{'name': 'Goomy', 'cp': 695, 'hp': 70, 'weight': None}, {'name': 'Goomy', 'cp': 695, 'hp': 70, 'weight': '2.1kg'}, {'name': 'Eevee', 'cp': 10, 'hp': 20}]
    out, lines = run(px.merge_duplicate_sightings, items, lambda it: (str(it['name']).lower(), it.get('cp')))
    check('T4 merged rows unchanged', [r['name'] for r in out] == ['Goomy', 'Eevee'] and out[0]['weight'] == '2.1kg', out)
    check('T4 the folded sighting is named', len(lines) == 1 and 'Goomy CP 695 HP 70' in lines[0] and 'batch duplicate' in lines[0], lines)
def t5():
    _, l1 = run(px.absorb_cpless, [{'name': 'A', 'cp': 1, 'hp': 2}])
    _, l2 = run(px.drop_sparse, [{'name': 'A', 'cp': 1, 'hp': 2}])
    check('T5 nothing folded: no [Dropped] line', l1 == [] and l2 == [], (l1, l2))
def t6():
    src = open(os.path.join(ROOT, 'pogo_extract.py')).read()
    check('T6 run_gemini_video_ocr uses merge_duplicate_sightings', 'merged = merge_duplicate_sightings(collected, merge_key)' in src)

for n, f in (('T1', t1), ('T2', t2), ('T3', t3), ('T4', t4), ('T5', t5), ('T6', t6)):
    guarded(n, f)
print('FAILED: ' + ', '.join(fails) if fails else 'all checks passed')
sys.exit(1 if fails else 0)
