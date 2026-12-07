#!/usr/bin/env python3
"""Grid assembly by scroll offsets (pogo_extract.py assemble_tracked, no network, no Gemini): a synthetic grid of known tiles is "read" at known
scroll offsets by a fake reader that misreads names, blanks and drops tiles and cuts edge tiles; the offsets given to the assembly are a few percent
short (as the tracker's are). Every tile must come back in order with no break, and a row that no frame shows must be reported as a gap."""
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
    except Exception as ex:   # old code: the new function does not exist
        return ('ERR', repr(ex))

rnd = random.Random(11)
ABC = 'abcdefghijklmnopqrstuvwxyz'
ROWS, COLS, PITCH, BODY, PHASE = 70, 3, 72, 322, 23
true = [{'name': ''.join(rnd.choice(ABC) for _ in range(8)).capitalize(), 'cp': 100 + 7 * i} for i in range(ROWS * COLS)]

def read(o, noisy=True):
    """What the model reports for the frame at offset o (px): the tiles of the rows fully inside the body, in reading order, with faults."""
    rows = [r for r in range(ROWS) if PHASE + r * PITCH >= o and PHASE + (r + 1) * PITCH <= o + BODY]
    tiles = []
    for r in rows:
        for c in range(COLS):
            t = dict(true[r * COLS + c])
            if noisy:
                x = rnd.random()
                if x < 0.08:
                    t['name'] = t['name'][:3] + rnd.choice(ABC) + t['name'][4:]      # one letter misread
                elif x < 0.12:
                    t['cp'] = (t['cp'] + 10) if t['cp'] else 1                         # CP misread
                elif x < 0.15:
                    continue                                                           # a tile cut off / blank: not reported
            tiles.append(t)
    return {'n': tiles, 'head': {'count': 100, 'max': ROWS * COLS}}

def run(offs, scale=0.96):
    readings = [read(o, noisy=i > 0) for i, o in enumerate(offs)]   # (a tile lost on the very first frame has nothing to be placed against)
    return safe('assemble_tracked', readings, [o * scale + rnd.uniform(-3, 3) for o in offs], BODY, pitch=PITCH)

# one pass down the list, a step of ~0.6 row (about 5 reads of every tile; with the planner's 1.5 rows a tile has 2-3 reads and a tie between two misreads is the verify tier's job), the offsets 4 % short
offs, o = [], 0.0
while o < PHASE + ROWS * PITCH - BODY + 20:
    offs.append(o)
    o += 45 + rnd.uniform(-10, 10)
res = run(offs)
check('assemble_tracked exists', isinstance(res, tuple) and len(res) == 2 and res[0] != 'ERR', res)
if isinstance(res, tuple) and res[0] != 'ERR':
    out, st = res
    check('one continuous segment, no break', len(out) == 1 and st['unaligned'] == 0 and not st['gaps'], (len(out), st.get('gaps')))
    got = out[0]['n'] if out else []
    check('starts at the first cell', st.get('first_cell') == 0, st.get('first_cell'))
    bad = [i for i in range(min(len(got), len(true))) if got[i]['name'] != true[i]['name'] or got[i]['cp'] != true[i]['cp']]
    check('every tile in order with its true name and CP (a few misreads in the thinly seen ends may win a tie; a shifted cell would be dozens)', len(bad) <= 4 and len(got) >= (ROWS - 3) * COLS, (len(bad), len(got), bad[:5]))
    check('header kept', out and out[0]['head'] == {'count': 100, 'max': ROWS * COLS})

# a row that no frame shows (every frame in which row 20 is fully visible is missing) is a gap of exactly its three cells
lo, hi = PHASE + 20 * PITCH - (BODY - PITCH), PHASE + 20 * PITCH
offs2 = [x for x in [i * 54.0 for i in range(0, 100)] if not (lo <= x <= hi)]
offs2 = [x for x in offs2 if x < PHASE + ROWS * PITCH - BODY]
res2 = safe('assemble_tracked', [read(x, False) for x in offs2], [x * 0.96 for x in offs2], BODY, pitch=PITCH)
if isinstance(res2, tuple) and res2[0] != 'ERR':
    out2, st2 = res2
    check('the unseen row splits the result in two segments', len(out2) == 2, len(out2))
    check('the gap is reported: exactly the three cells of row 20', st2['gaps'] == [(60, 62)], st2['gaps'])
    got2 = [t for sg in out2 for t in sg['n']]
    ok2 = [t['name'] for t in got2] == [t['name'] for i, t in enumerate(true) if i < 60 or 63 <= i < 63 + len(got2) - 60]
    check('the tiles on both sides of the gap are right', ok2 and len(out2[0]['n']) == 60, (len(out2[0]['n']) if out2 else None))
else:
    check('gap run returns a result', False, res2)

check('no frames: empty result', safe('assemble_tracked', [], [], BODY, pitch=PITCH) == ([], {'tiles': 0, 'segments': 0, 'aligned': 0, 'unaligned': 0, 'gaps': []}))
r5 = safe('assemble_tracked', [None, read(0.0, False)], [0.0, 50.0], BODY, pitch=PITCH)
check('unread frames are skipped', isinstance(r5, tuple) and r5[0] != 'ERR' and r5[1]['tiles'] > 0, r5)

# the planner's default step is smaller now: neighbours share more than a handful of tiles
plan = safe('plan_grid_frames', [float(i * 9) for i in range(400)], [0.0] * 400, BODY, pitch=PITCH)
if isinstance(plan, dict):
    steps = [b - a for a, b in zip(plan['offsets'], plan['offsets'][1:])]
    check('planner steps are about 1.5 rows (<= 130 px)', steps and max(steps) <= 130 and len(plan['offsets']) == len(plan['frames']), steps[:5])
else:
    check('plan result', False, plan)

print('FAILED' if fail else 'ok: grid assembly by scroll offsets', fail)
sys.exit(1 if fail else 0)
