#!/usr/bin/env python3
"""Tracked grid path joined by NAMES (pogo_extract.py assemble_planned, no network, no Gemini): planned frames that overlap by ~9 tiles, read by a
fake reader that misreads names and CPs, blanks tiles and cuts edge tiles, assemble into ONE segment equal to the truth; a row no frame shows stays
a reported break (with the scroll position the tracker gives); one extra read of slow frames between the two sides of a break can close it."""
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

rnd = random.Random(int(os.environ.get('SEED', '4')))
ABC = 'abcdefghijklmnopqrstuvwxyz'
ROWS, COLS, PITCH, BODY, PHASE = 80, 3, 72, 322, 23
true = [{'name': ''.join(rnd.choice(ABC) for _ in range(8)).capitalize(), 'cp': 100 + 7 * i} for i in range(ROWS * COLS)]

def read(o, noisy=True):
    rows = [r for r in range(ROWS) if PHASE + r * PITCH >= o and PHASE + (r + 1) * PITCH <= o + BODY]
    tiles = []
    for r in rows:
        for c in range(COLS):
            t = dict(true[r * COLS + c])
            if noisy:
                x = rnd.random()
                if x < 0.05:
                    t['name'] = t['name'][:3] + rnd.choice(ABC) + t['name'][4:]
                elif x < 0.08:
                    t['cp'] += 10
                elif x < 0.10:
                    continue
            tiles.append(t)
    return {'n': tiles, 'head': {'count': 100, 'max': ROWS * COLS}}

LAST = PHASE + ROWS * PITCH - BODY
def planned_offsets(skip=None):
    out, o = [], 0.0
    while o <= LAST + 1:
        if not (skip and skip[0] <= o <= skip[1]):
            out.append(o)
        o += 90 + rnd.uniform(-12, 12)
    return out

def run(offs, **kw):
    # tracker frame index == position in `all_off`; here every planned frame is its own tracker frame
    n = len(offs)
    readings = [read(o, noisy=i > 0) for i, o in enumerate(offs)]
    return safe('assemble_planned', readings, list(range(n)), [o * 0.96 for o in offs], [0.0] * n, BODY, **kw)

offs = planned_offsets()
res = run(offs)
check('assemble_planned exists', isinstance(res, tuple) and len(res) == 2 and res[0] != 'ERR', res)
if isinstance(res, tuple) and res[0] != 'ERR':
    out, st = res
    got = out[0]['n'] if out else []
    check('one segment, zero breaks', len(out) == 1 and st['unaligned'] == 0 and not st['breaks'], (len(out), st.get('breaks')))
    names = [t['name'] for t in true]
    gn = [t['name'] for t in got]
    # in-order match against the truth (a lost tile shifts everything after it, so count the longest common subsequence, not equal positions)
    L = [[0] * (len(names) + 1) for _ in range(len(gn) + 1)]
    for i in range(len(gn) - 1, -1, -1):
        for j in range(len(names) - 1, -1, -1):
            L[i][j] = L[i + 1][j + 1] + 1 if gn[i] == names[j] else max(L[i + 1][j], L[i][j + 1])
    check('tiles equal to the truth, in order (a few misreads may win a tie)', L[0][0] >= 0.93 * len(names) and len(gn) <= len(names) + 3, (L[0][0], len(gn), len(names)))

# a row nobody shows: break stays and is described
lo, hi = PHASE + 30 * PITCH - (BODY - PITCH), PHASE + 30 * PITCH
offs2 = planned_offsets(skip=(lo, hi))
n2 = len(offs2)
res2 = run(offs2)
if isinstance(res2, tuple) and res2[0] != 'ERR':
    out2, st2 = res2
    check('the unseen row stays a break', len(st2['breaks']) == 1 and len(out2) == 2, (len(out2), st2.get('breaks')))
    d = safe('describe_breaks', st2['breaks'], [o * 0.96 for o in offs2], BODY)
    check('the break is reported with its scroll position', isinstance(d, list) and len(d) == 1 and d[0]['unseen_rows'] >= 0 and 'rows' in d[0] and d[0]['from_px'] is not None, d)

    # one extra read between the two sides (slow frames exist there) closes it
    all_off = list(offs2) + [x for x in range(int(lo), int(hi) + 1, 20)]
    speeds = [0.0] * len(all_off)
    readings = [read(o, noisy=i > 0) for i, o in enumerate(offs2)]
    calls = []
    def extract(idx):
        calls.append(list(idx))
        return [all_off[i] for i in idx]
    def reader(paths):
        return [read(o, noisy=False) for o in paths]
    res3 = safe('assemble_planned', readings, list(range(len(offs2))), [o * 0.96 for o in all_off], speeds, BODY, extract=extract, reader=reader)
    if isinstance(res3, tuple) and res3[0] != 'ERR':
        out3, st3 = res3
        check('the gap fill read frames between the break and closed it', len(calls) == 1 and 0 < len(calls[0]) <= 4 * 1 and not st3['breaks'] and len(out3) == 1, (calls, st3.get('breaks')))
        check('gap_fill stats present', st3.get('gap_fill', {}).get('breaks') == 1, st3.get('gap_fill'))
    else:
        check('gap fill result', False, res3)
else:
    check('unseen-row run returns a result', False, res2)

check('header max', safe('grid_header_max', [{'head': {'max': 1325}}, None, {'head': {'max': 1325}}, {'head': {'max': 9}}]) == 1325)
fr = safe('pick_break_frames', [0.0, 50.0, 100.0, 150.0, 200.0, 250.0, 300.0], [0, 10, 3, 40, 2, 5, 0], 0, 6)
check('break frames: the slowest in each part, none over the speed limit', isinstance(fr, list) and fr == [1, 2, 4, 5], fr)

print('FAILED' if fail else 'ok: grid name join', fail)
sys.exit(1 if fail else 0)
