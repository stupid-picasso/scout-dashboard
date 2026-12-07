#!/usr/bin/env python3
"""Grid hybrid read (pogo_extract.py find_stop_frames / plan_seam_frames / assemble_planned with weights; no network, no Gemini): the sharp frame of
every stop is the base read; the tracker finds the rows no stop shows whole and frames in motion are read for those only. Synthetic recording: stops
~284 px apart (about a screen), stop frames read exactly, seam frames read with 30 % CP misreads, blanks. The result must equal the
truth, a noisy read must never override a sharp one, rows only a seam frame shows must appear, a row nothing shows must stay a reported break."""
import os, random, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import pogo_extract as px

fail = 0
def check(name, ok, detail=''):
    global fail
    if not ok:
        fail += 1
        print('FAIL', name, detail)

def safe(name, *a, **k):
    try:
        return getattr(px, name)(*a, **k)
    except Exception as ex:   # old code: the new functions do not exist
        return ('ERR', repr(ex))

rnd = random.Random(int(os.environ.get('SEED', '3')))
ABC = 'abcdefghijklmnopqrstuvwxyz'
ROWS, COLS, PITCH, BODY, PHASE = 60, 3, 72, 322, 23
true = [{'name': ''.join(rnd.choice(ABC) for _ in range(8)).capitalize(), 'cp': 100 + 7 * i} for i in range(ROWS * COLS)]

def visible_rows(o):
    return [r for r in range(ROWS) if PHASE + r * PITCH >= o and PHASE + (r + 1) * PITCH <= o + BODY]

STOP_ROWS = set()   # rows some stop frame shows whole (set below)

def read(o, noisy):
    tiles = []
    for r in visible_rows(o):
        for c in range(COLS):
            t = dict(true[r * COLS + c])
            if noisy:
                x = rnd.random()
                if x < 0.30:
                    t['cp'] += rnd.choice([10, -10, 100, 1])        # blurred digits
                elif x < 0.33 and r in STOP_ROWS:
                    continue                                          # a tile the blurred frame did not report (only where a stop also shows it: a tile nothing else shows cannot be recovered)
            tiles.append(t)
    return {'n': tiles, 'head': {'count': 1, 'max': ROWS * COLS}}

# a recording: pause 10 frames, swipe 14 frames (eased) of 284 px, repeat
offs, o = [], 0
STEP, STOPS = 284, 0
while o + STEP < PHASE + ROWS * PITCH - BODY + 40:
    offs += [o] * 10
    STOPS += 1
    import math
    ease = [math.sin(k / 14 * math.pi / 2) ** 2 for k in range(1, 15)]
    offs += [o + int(round(STEP * e)) for e in ease[:-1]]
    o += STEP
offs += [o] * 10
STOPS += 1
speeds = [0.0] + [abs(b - a) for a, b in zip(offs, offs[1:])]
fo = [float(x) for x in offs]

stops = safe('find_stop_frames', fo)
if isinstance(stops, list):
    STOP_ROWS.update(r for i in stops for r in visible_rows(fo[i]))
check('stops found', isinstance(stops, list) and len(stops) == STOPS, (stops if not isinstance(stops, list) else len(stops), STOPS))
if isinstance(stops, list):
    plan = safe('plan_seam_frames', stops, fo, [float(s) for s in speeds], BODY, pitch=PITCH)
    check('seam planner returns a plan', isinstance(plan, dict), plan)
if isinstance(stops, list) and isinstance(plan, dict):
    check('the stops alone leave rows unseen (the seams)', plan['uncovered_by_stops_rows'] >= 5, plan['uncovered_by_stops_rows'])
    check('seam frames between the stops (two per gap at most), none is a stop', 0 < len(plan['seam']) <= 2 * STOPS and not set(plan['seam']) & set(stops), len(plan['seam']))
    check('nothing left unseen', plan['uncovered_rows'] == 0 and not plan['gaps'], plan['gaps'])
    order = sorted(stops + plan['seam'], key=lambda i: (fo[i], i))
    sset = set(stops)
    weights = [1.0 if i in sset else px.GRID_SEAM_WEIGHT for i in order] if hasattr(px, 'GRID_SEAM_WEIGHT') else None
    readings = [read(fo[i], i not in sset) for i in order]
    res = safe('assemble_planned', readings, order, fo, [float(s) for s in speeds], BODY, pitch=PITCH, weights=weights)
    check('assembly returns a result', isinstance(res, tuple) and res[0] != 'ERR', res)
    if isinstance(res, tuple) and res[0] != 'ERR':
        out, st = res
        got = [t for sg in out for t in sg['n']]
        true_idx = {t['name']: i for i, t in enumerate(true)}
        first = min(visible_rows(fo[i])[0] for i in order)
        last = max(visible_rows(fo[i])[-1] for i in order)
        want = true[first * COLS:(last + 1) * COLS]
        check('one segment, no break', len(out) == 1 and not st['breaks'], (len(out), st['breaks']))
        gn = [t['name'] for t in got]
        check('the tiles come back in the truth order (at most one lost or doubled)', abs(len(want) - len(got)) <= 1 and sum(1 for i in range(len(gn) - 1) if true_idx.get(gn[i], -1) >= true_idx.get(gn[i + 1], 1e9)) <= 1, (len(got), len(want)))
        seen_by_stop = {r for i in stops for r in visible_rows(fo[i])}
        base = [true[r * COLS + c] for r in seen_by_stop for c in range(COLS)]
        gcp = {t['name']: t['cp'] for t in got}
        wrong = [x['name'] for x in base if x['name'] in gcp and gcp[x['name']] != x['cp']]
        check('no noisy read overrides a sharp one: every CP of a tile a stop shows equals the truth', not wrong, wrong[:5])
        seen_by_stop = {r for i in stops for r in visible_rows(fo[i])}
        seam_only = [r for r in range(first, last + 1) if r not in seen_by_stop]
        bynm = {t['name']: t['cp'] for t in got}
        tiles = [true[r * COLS + c] for r in seam_only for c in range(COLS)]
        found = [x for x in tiles if x['name'] in bynm]
        check('there are rows only the seam frames show, and (nearly) all their tiles appear', seam_only and len(found) >= 0.95 * len(tiles), (len(found), len(tiles)))
        check('most CPs of those tiles are right (a lone 30 % misread cannot be outvoted by anything)', sum(1 for x in found if bynm[x['name']] == x['cp']) >= 0.5 * len(found), len(found))

    # a row nothing shows: no tracked frame between two stops, so no seam frame can be placed there and the two stops cannot be joined
    k = len(stops) // 2
    a, b = stops[k], stops[k + 1]
    cut = [None if (a < i < b) else x for i, x in enumerate(fo)]
    plan2 = safe('plan_seam_frames', stops, cut, [float(s) for s in speeds], BODY, pitch=PITCH)
    if isinstance(plan2, dict):
        check('the unseen stretch is reported', plan2['uncovered_rows'] > 0 and plan2['gaps'], plan2.get('gaps'))
        order2 = sorted(stops + plan2['seam'], key=lambda i: (fo[i], i))
        s2 = set(stops)
        res2 = safe('assemble_planned', [read(fo[i], i not in s2) for i in order2], order2, fo, [float(s) for s in speeds], BODY, pitch=PITCH,
                    weights=[1.0 if i in s2 else px.GRID_SEAM_WEIGHT for i in order2])
        if isinstance(res2, tuple) and res2[0] != 'ERR':
            check('the unseen stretch stays a reported break', len(res2[1]['breaks']) >= 1 and len(res2[0]) >= 2, (len(res2[0]), res2[1]['breaks']))
    else:
        check('plan with a hole', False, plan2)

# weights: a pile of blurred reads never outvotes one sharp read of the same tile, but a tile only blurred reads have is kept
t = lambda n, c: {'n': [{'name': n, 'cp': c}], 'head': None}
rows = [{'n': [{'name': 'Aaaa', 'cp': 100}, {'name': 'Bbbb', 'cp': 200}, {'name': 'Cccc', 'cp': 300}], 'head': None}]
blur = [{'n': [{'name': 'Aaaa', 'cp': 108}, {'name': 'Bbbb', 'cp': 200}, {'name': 'Cccc', 'cp': 300}], 'head': None} for _ in range(3)]
rd = rows + blur
o1 = safe('assemble_grid', rd, weights=[1.0, 0.2, 0.2, 0.2])
check('three blurred reads do not outvote a sharp one', isinstance(o1, tuple) and o1[0] != 'ERR' and o1[0][0]['n'][0]['cp'] == 100, o1)
o2 = safe('assemble_grid', [rows[0], {'n': [dict(x) for x in rows[0]['n']] + [{'name': 'Dddd', 'cp': 400}], 'head': None}], weights=[1.0, 0.2])
check('a tile only a blurred read shows is kept', isinstance(o2, tuple) and o2[0] != 'ERR' and [x['name'] for x in o2[0][0]['n']] == ['Aaaa', 'Bbbb', 'Cccc', 'Dddd'], o2)

print('FAILED' if fail else 'ok: grid hybrid', fail)
sys.exit(1 if fail else 0)
