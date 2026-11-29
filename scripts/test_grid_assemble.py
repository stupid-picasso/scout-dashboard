#!/usr/bin/env python3
"""Grid check on the server (pogo_extract.py, no network): the frames of a recording are lined up by NAME into one ordered list (a misread CP
or a repeated screen does not add tiles), every tile takes the name and CP read most often, a real gap starts a new segment; and for a recording
that stops after each swipe only the settled frames are read."""
import os, random, sys, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import pogo_extract as px
from PIL import Image, ImageDraw

fail = 0
def check(name, ok, detail=''):
    global fail
    if not ok:
        fail += 1
        print('FAIL', name, detail)

T = lambda n, c: {'name': n, 'cp': c}
rnd = random.Random(3)
SPECIES = ['Pawniard', 'Abra', 'Bidoof', 'Axew', 'Aggron', 'Gastly', 'Heatmor', 'Skarmory', 'Azumarill', 'Deino']
true = [T(SPECIES[rnd.randrange(len(SPECIES))], rnd.randrange(10, 3000)) for _ in range(60)]
true[10] = T('Abra', 17); true[11] = T('Abra', 17)          # twins side by side
page = lambda a, b: [dict(t) for t in true[a:b]]
fr = lambda tiles: {'n': tiles, 'head': {'count': 60, 'max': 100}}

# 12-tile screens that move 9 tiles each time (3 tiles overlap), every screen read twice (a settled screen gives two identical frames)
starts = [0, 9, 18, 27, 36, 45, 48]
frames = []
for s in starts:
    p = page(s, min(s + 12, 60))
    frames += [fr([dict(t) for t in p]), fr([dict(t) for t in p])]
out, st = px.assemble_grid(frames)
flat = [t for seg in out for t in seg['n']]
check('screens that overlap by a row come out as one list of the true length', st['segments'] == 1 and len(flat) == 60, st)
check('the names are exactly the true order', [t['name'] for t in flat] == [t['name'] for t in true])
check('the twins side by side both stay', flat[10] == T('Abra', 17) and flat[11] == T('Abra', 17), flat[8:13])
check('a repeated screen adds nothing', len(px.assemble_grid(frames + frames[-2:])[0][0]['n']) == 60)

# misreads: one frame of a tile has a wrong CP and a misspelled name; the other readings outvote it
noisy = [fr(page(0, 12)), fr(page(0, 12)), fr(page(0, 12)), fr(page(9, 21))]
noisy[1]['n'][4] = T(noisy[1]['n'][4]['name'], 9999)
noisy[2]['n'][5] = T(noisy[2]['n'][5]['name'][:-1] + 'x', noisy[2]['n'][5]['cp'])
out, st = px.assemble_grid(noisy)
flat = [t for seg in out for t in seg['n']]
check('a wrong CP and a misspelled name are outvoted', flat[4] == true[4] and flat[5] == true[5], (flat[4], true[4], flat[5], true[5]))

# a whole screen read with its CPs shifted by a row (3 tiles): the names still line it up
shifted = page(9, 21)
cps = [t['cp'] for t in shifted]
for i in range(len(shifted)):
    shifted[i]['cp'] = cps[i - 3] if i >= 3 else None
out, st = px.assemble_grid([fr(page(0, 12)), fr(page(0, 12)), fr(shifted), fr(page(9, 21)), fr(page(9, 21))])
flat = [t for seg in out for t in seg['n']]
check('a screen with its CPs shifted by a row is still lined up (no tiles added) and outvoted', len(flat) == 21 and [t['cp'] for t in flat] == [t['cp'] for t in true[:21]], (len(flat), st))

# a real gap: a screen was never shown, so the next one shares no tile with the list
out, st = px.assemble_grid([fr(page(0, 12)), fr(page(0, 12)), fr(page(30, 42)), fr(page(30, 42))])
check('a gap in the recording starts a new segment', st['segments'] == 2 and [len(s['n']) for s in out] == [12, 12], st)

# unread and empty frames
out, st = px.assemble_grid([None, fr([]), fr(page(0, 12)), None, fr(page(9, 21))])
check('unread and empty frames are skipped', len(out) == 1 and len(out[0]['n']) == 21, st)
check('nothing at all', px.assemble_grid([None, None]) == ([], {'tiles': 0, 'segments': 0, 'aligned': 0, 'unaligned': 0}))
check('the last header seen is kept', px.assemble_grid([fr(page(0, 12)), fr(page(9, 21))])[0][0]['head'] == {'count': 60, 'max': 100})

# ---- settled frames of a recording that stops after each swipe -----------------------------------------------------------------------
W, H = 90, 160
def screen(seed):
    r = random.Random(seed)
    im = Image.new('L', (W, H), 235)
    d = ImageDraw.Draw(im)
    for _ in range(14):
        x, y = r.randrange(0, W - 20), r.randrange(0, H - 20)
        d.rectangle([x, y, x + r.randrange(8, 20), y + r.randrange(8, 20)], fill=r.randrange(30, 150))
    return im
tmp = tempfile.mkdtemp()
files = []
def add(im):
    p = os.path.join(tmp, 'f%04d.png' % len(files))
    im.save(p)
    files.append(p)
    return p
def stop_and_go(n, stops):
    del files[:]
    for k in range(n):
        a, b = screen(k), screen(k + 1)
        for _ in range(stops):
            add(a)                                  # the screen is still
        add(Image.blend(a, b, 0.33)); add(Image.blend(a, b, 0.66))   # moving to the next one
    return list(files)
fl = stop_and_go(20, 3)
runs = px.settled_runs(fl)
check('every stop is a run of still frames', len(runs) == 20 and all(len(r) == 3 for r in runs), [len(r) for r in runs])
moving = {f for i, f in enumerate(fl) if i % 5 in (3, 4)}
picked = px.pick_settled_frames(fl)
check('one frame per stop is picked and never a moving one', len(picked) == 20 and not (set(picked) & moving), len(picked))
check('a continuous scroll (too few stops) picks nothing, so every frame is used', px.pick_settled_frames(stop_and_go(6, 3)) == [])
check('no frames', px.settled_runs([]) == [] and px.pick_settled_frames([]) == [])
if fail:
    sys.exit(1)
print('ok: grid assembly checks passed')
