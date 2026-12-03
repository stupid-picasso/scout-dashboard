#!/usr/bin/env python3
"""Grid gap fill (pogo_extract.py, no network, no Gemini): the rows that scrolled past between two settled stops are read from the moving
frames at each break; no break means no extra read; a dead verify tier falls back to the bulk tier."""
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

T = lambda n, c: {'name': n, 'cp': c}
rnd = random.Random(7)
ABC = 'abcdefghijklmnopqrstuvwxyz'
true = [T(''.join(rnd.choice(ABC) for _ in range(9)), 100 + i) for i in range(60)]
page = lambda a, b: {'n': [dict(t) for t in true[a:b]], 'head': {'count': 60, 'max': 60}}

# a recording of 40 frames; settled stops at 0, 4, 8 (screens 0, 9, 18) then a jump to screen 36 at 20: rows 27..35 were never settled-read
all_frames = ['fr%02d' % i for i in range(40)]
sharp = {f: 1.0 for f in all_frames}
px._sharpness = lambda path, size=24: sharp[path]
settled_idx = [0, 4, 8, 20, 24]
screens = [0, 9, 18, 36, 45]
settled = [page(s, 60 if s == 45 else s + 12) for s in screens]
fills = {'fr%02d' % i: page(min(34, 18 + 2 * (i - 8)), min(34, 18 + 2 * (i - 8)) + 12) for i in range(9, 20)}   # the swipe between stops 8 and 20: every frame shows a screen
calls = []
def reader(paths):
    calls.append(list(paths))
    return [fills.get(p) for p in paths]

base_out, base_st = safe('assemble_grid', settled, indexes=settled_idx) if 'indexes' in px.assemble_grid.__code__.co_varnames else px.assemble_grid(settled)
check('assemble_grid reports the breaks with their recording positions', base_st.get('breaks') == [(8, 20)], base_st)
check('without indexes the stats keep their shape', px.assemble_grid(settled)[1].keys() == {'tiles', 'segments', 'aligned', 'unaligned'})
check('nothing at all still returns the old empty result', px.assemble_grid([None, None]) == ([], {'tiles': 0, 'segments': 0, 'aligned': 0, 'unaligned': 0}))

# (a) fill frames holding the lost rows close the break
r = safe('assemble_with_gap_fill', settled, settled_idx, all_frames, reader)
if r and r[0] == 'ERR':
    check('(a) gap fill runs', False, r)
else:
    out, st = r
    flat = [t for seg in out for t in seg['n']]
    check('(a) one segment with the missing tiles', st['segments'] == 1 and [t['name'] for t in flat] == [t['name'] for t in true], (st['segments'], len(flat)))
    check('(a) gap_fill stats', st.get('gap_fill') == {'breaks': 1, 'frames_read': 6, 'breaks_closed': 1}, st.get('gap_fill'))
    check('(a) the fill frames were read in ONE batch, all between the two stops', len(calls) == 1 and 0 < len(calls[0]) <= 6 and all('fr08' < c < 'fr20' for c in calls[0]), calls)

# (b) no breaks: no fill call, unchanged stats keys
calls.clear()
ok_settled = [page(0, 12), page(9, 21), page(18, 30)]
r = safe('assemble_with_gap_fill', ok_settled, [0, 4, 8], all_frames, reader)
if r and r[0] == 'ERR':
    check('(b) runs', False, r)
else:
    check('(b) no fill call and no gap_fill stat', calls == [] and 'gap_fill' not in r[1] and r[1]['segments'] == 1, (calls, r[1]))
    check('(b) stats keys are the old ones plus breaks', set(r[1]) == {'tiles', 'segments', 'aligned', 'unaligned', 'breaks'}, r[1])

# (c) fill frames that read nothing leave the first assembly intact
calls.clear()
r = safe('assemble_with_gap_fill', settled, settled_idx, all_frames, lambda paths: [None] * len(paths))
if r and r[0] == 'ERR':
    check('(c) runs', False, r)
else:
    out, st = r
    check('(c) first assembly kept', out == base_out and st['segments'] == 2 and st['tiles'] == base_st['tiles'], st)
    check('(c) the attempt is reported, nothing closed', st.get('gap_fill', {}).get('breaks_closed') == 0, st.get('gap_fill'))
r = safe('assemble_with_gap_fill', settled, settled_idx, all_frames, lambda paths: (_ for _ in ()).throw(RuntimeError('quota')))
check('(c) a failing reader keeps the first assembly', r[0] == base_out if r[0] != 'ERR' else False, r)

# (d) at most 6 frames per break, the sharpest of each equal part, spread evenly
sharp.update({f: 1.0 for f in all_frames})
for i in (3, 9, 13, 17, 22, 27, 31):   # one clearly sharpest frame in each 5-frame part of a span of 30 (positions 1..30)
    sharp['fr%02d' % i] = 9.0
pick = safe('pick_fill_frames', all_frames, 0, 31)
check('(d) six frames, the sharpest of each part, in order', pick == [3, 9, 13, 17, 22, 27], pick)
check('(d) a short span takes what exists', safe('pick_fill_frames', all_frames, 10, 14) == [11, 12, 13] and safe('pick_fill_frames', all_frames, 10, 11) == [])
check('(d) the limit is 6', getattr(px, 'GRID_FILL_PER_BREAK', None) == 6)
calls.clear()
long_settled = [page(0, 12), page(9, 21), page(36, 48)]
safe('assemble_with_gap_fill', long_settled, [0, 4, 39], all_frames, lambda paths: calls.append(list(paths)) or [None] * len(paths))
check('(d) one batch of 6 for a long break', len(calls) == 1 and len(calls[0]) == 6, calls)

# (e) dead verify tier falls back to the bulk tier
mk = lambda *ts: {'n': list(ts), 'head': None}
base = [mk(T('Gastly', 442), T('Axew', 424)) for _ in range(5)]
base[2] = mk(T('Gastly', 464), T('Axew', 424))
files = ['f%d' % i for i in range(5)]
dead_calls, bulk_calls = [], []
def dead(paths):
    dead_calls.append(list(paths))
    return [None] * len(paths)
def bulk(paths):
    bulk_calls.append(list(paths))
    return [mk(T('Gastly', 442), T('Axew', 424)) for _ in paths]
out, n = safe('verify_rare_tiles', files, base, dead, bulk)
if out == 'ERR':
    check('(e) runs', False, n)
else:
    check('(e) the rare-tile frames were re-read on the bulk tier', bulk_calls == [['f2']], bulk_calls)
    check('(e) and the rare tile was corrected', out[2]['n'][0] == T('Gastly', 442) and n >= 1, (out[2]['n'], n))
bulk_calls.clear()
out, n = px.verify_rare_tiles(files, base, lambda paths: [mk(T('Gastly', 442), T('Axew', 424)) for _ in paths], bulk)
check('(e) a working verify tier never touches the bulk tier', bulk_calls == [] and out[2]['n'][0] == T('Gastly', 442))

print('FAILED' if fail else 'all grid gap-fill checks passed', fail)
sys.exit(1 if fail else 0)
