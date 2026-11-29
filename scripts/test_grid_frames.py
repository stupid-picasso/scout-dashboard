#!/usr/bin/env python3
"""Frame selection for the grid check (pogo_extract.py, no network): a scroll through a repeating grid of tiles keeps its frames, a paused
screen collapses, and the number of frames is bounded. The 24 px / 4.0 appraisal settings collapsed a real 6 minute recording to 9 frames."""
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

W, H, TILE = 270, 600, 90       # 3 columns, tile height 90: a scroll of 12 px per frame shifts the whole grid
rows = 60                       # a long list, so every frame shows different tiles
rnd = random.Random(7)
glyphs = [[(rnd.randrange(8, 70), rnd.randrange(10, 40), rnd.randrange(4, 14), rnd.randrange(4, 12)) for _ in range(5)] for _ in range(rows * 3)]
def screen(offset):
    """The list scrolled by `offset` px: pale tiles on a pale background, each with a few small dark marks (CP and name)."""
    img = Image.new('L', (W, H), 236)
    d = ImageDraw.Draw(img)
    for r in range(rows):
        y = r * TILE - offset
        if y > H or y + TILE < 0:
            continue
        for c in range(3):
            x = c * 90
            d.rectangle([x + 4, y + 4, x + 86, y + 86], fill=244, outline=226)
            for (gx, gy, gw, gh) in glyphs[r * 3 + c]:
                d.rectangle([x + 4 + gx, y + 4 + gy, x + 4 + gx + gw, y + 4 + gy + gh], fill=60)
    return img

tmp = tempfile.mkdtemp()
def save(imgs, tag):
    out = []
    for i, im in enumerate(imgs):
        p = os.path.join(tmp, '%s%03d.png' % (tag, i))
        im.save(p)
        out.append(p)
    return out

scroll = save([screen(12 * k) for k in range(120)], 's')     # 120 frames, each a new part of the list
new = px.dedupe_similar_frames(scroll, px.GRID_DEDUPE_THRESHOLD, px.GRID_DEDUPE_SIZE)
check('the grid settings keep the scroll', len(new) >= 100, len(new))
slow = save([screen(3 * k) for k in range(120)], 'l')       # a slow scroll: 3 px per frame, 360 px in all (4 tile rows)
kept_slow = px.dedupe_similar_frames(slow, px.GRID_DEDUPE_THRESHOLD, px.GRID_DEDUPE_SIZE)
check('a slow scroll still yields a frame every few steps, not one for the whole run', len(kept_slow) >= 12, len(kept_slow))
paused = save([screen(300)] * 8, 'p')
check('a paused screen still collapses to one frame', len(px.dedupe_similar_frames(paused, px.GRID_DEDUPE_THRESHOLD, px.GRID_DEDUPE_SIZE)) == 1)
two = save([screen(0)] * 3 + [screen(540)] * 3, 't')
check('two different screens keep one frame each', len(px.dedupe_similar_frames(two, px.GRID_DEDUPE_THRESHOLD, px.GRID_DEDUPE_SIZE)) == 2)

fr = list(range(1000))
t = px.thin_frames(fr, 400)
check('thin keeps the limit, the first and the last', len(t) == 400 and t[0] == 0 and t[-1] == 999, (len(t), t[:2], t[-2:]))
check('thin is evenly spaced', max(b - a for a, b in zip(t, t[1:])) <= 3 and min(b - a for a, b in zip(t, t[1:])) >= 2)
check('thin leaves a short list alone', px.thin_frames(fr[:50], 400) == fr[:50])
check('thin with a tiny limit does not divide by zero', px.thin_frames(fr, 1) == fr)

# select_grid_frames: the safety net when the thumbnails cannot tell scroll positions apart
orig = px.dedupe_similar_frames
px.dedupe_similar_frames = lambda frames, thr=4.0, size=24: frames[:5]          # a dedup that collapses a long scroll to 5
check('too few after dedup: every frame is kept', px.select_grid_frames(scroll) == scroll, len(px.select_grid_frames(scroll)))
check('a short list is not second-guessed', len(px.select_grid_frames(scroll[:20])) == 5)
px.dedupe_similar_frames = orig
check('a normal scroll keeps its frames', len(px.select_grid_frames(scroll)) >= 100)
check('a recording over the limit is thinned', len(px.select_grid_frames(scroll * 4)) <= px.GRID_MAX_FRAMES)

# vote_grid_readings: one-off misreads are outvoted by the frames that saw the tile properly
T = lambda n, c: {'name': n, 'cp': c}
fr = lambda *ts: {'n': list(ts), 'head': {'count': 10, 'max': 20}}
reads = [fr(T('Heatmor', 2250), T('Aggron', 1119)), fr(T('Heatmor', 2250), T('Aggron', 1119)), fr(T('Heatmcr', 2250), T('Aggron', 1119)),
         fr(T('Heatmor', 2250), T('Aggron', 1118)), None, fr(T('Heatmor', 2250), T('Aggron', 1119))]
out, n = px.vote_grid_readings(reads)
check('a misread letter and a misread digit are corrected', n == 2 and out[2]['n'][0] == T('Heatmor', 2250) and out[3]['n'][1] == T('Aggron', 1119) and out[4] is None, (n, out[2]['n'], out[3]['n']))
check('the input is not modified', reads[2]['n'][0]['name'] == 'Heatmcr')
out, n = px.vote_grid_readings([fr(T('Axew', 424)), fr(T('Axew', 851))])
check('two different Pokemon seen once each stay as they are', n == 0 and out[0]['n'][0] == T('Axew', 424), n)
out, n = px.vote_grid_readings([fr(T('Axew', 424)), fr(T('Axew', 424)), fr(T('Axew', 425)), fr(T('Axew', 425))])
check('two variants seen equally often are both kept', n == 0, n)
out, n = px.vote_grid_readings([fr(T('Pikachu', 427)), fr(T('Pikachu', 427)), fr(T('Raichu', 427))])
check('a different Pokemon at the same CP is not a one-letter misread', n == 0, n)
check('no frames at all', px.vote_grid_readings([None, None]) == ([None, None], 0))
check('the frame limit is 700', px.GRID_MAX_FRAMES == 700)

# the second look: rare tiles are re-read by the stronger tier and replaced by position
mk = lambda *ts: {'n': list(ts), 'head': None}
base = [mk(T('Gastly', 442), T('Axew', 424)) for _ in range(5)]
base[2] = mk(T('Gastly', 464), T('Axew', 424))     # a rare tile (the CP read wrongly twice over, so no near variant outvotes it)
base[3] = mk(T('Gastly', 442), T('Axew', 424), T('Extra', 1))   # a frame with a different number of tiles
rare = px.rare_grid_keys(base)
check('rare keys are the ones seen in at most 2 frames', rare == {('gastly', 464), ('extra', 1)}, rare)
check('frames with rare tiles are picked, most first and capped', px.frames_to_verify(base) == [2, 3] and px.frames_to_verify(base, 1) == [2], px.frames_to_verify(base))
calls = []
def reader(paths):
    calls.append(list(paths))
    return [mk(T('Gastly', 442), T('Axew', 424)), mk(T('Gastly', 442), T('Axew', 424))]    # the stronger tier read both frames well
files = ['f%d' % i for i in range(5)]
out, n = px.verify_rare_tiles(files, base, reader)
check('the frame with the rare tile gets the stronger reading', out[2]['n'][0] == T('Gastly', 442), out[2]['n'])
check('a frame whose tile count differs is left as it was', out[3]['n'] == base[3]['n'])
check('only the frames with rare tiles are sent', calls == [['f2', 'f3']], calls)
check('the input is not modified by the second look', base[2]['n'][0] == T('Gastly', 464))
out, n = px.verify_rare_tiles(files, base, lambda paths: (_ for _ in ()).throw(RuntimeError('quota')))
check('a failed second look keeps the first reading', out == base and n == 0)
out, n = px.verify_rare_tiles(files, [mk(T('A', 1))] * 5, reader)
check('no rare tiles: no second look', n == 0 and len(calls) == 1)

# pairing when the two readings of a frame found a different number of tiles
a3 = [T('Heatmor', 2250), T('Aggron', 1119), T('Axew', 424), T('Gastly', 464)]
b3 = [T('Aggron', 1119), T('Axew', 424), T('Gastly', 442), T('Liepard', 99)]       # the first tile is not in the stronger reading, a new one at the end
check('tiles are paired by name, not by position', px._pair_tiles(a3, b3) == [(1, 0), (2, 1), (3, 2)], px._pair_tiles(a3, b3))
check('a misread letter is still paired', px._pair_tiles([T('Liepardo', 5)], [T('Liepard', 5)]) == [(0, 0)])
check('a different Pokemon in the same place is not paired', px._pair_tiles([T('Abra', 5)], [T('Zapdos', 5)]) == [])
rd = [mk(*a3)] * 3
rd[1] = mk(*a3)
many = [mk(T('Gastly', 442))] * 6 + [mk(*a3)]       # Gastly 464 is rare (one frame)
out, ch, sk = px.apply_verified_readings(many, [6], [mk(*b3)])
check('a frame with a different tile count still gets the stronger reading of its rare tile', ch == 1 and out[6]['n'][3] == T('Gastly', 442) and out[6]['n'][0] == T('Heatmor', 2250), (ch, out[6]['n']))
if fail:
    sys.exit(1)
print('ok: grid frame selection checks passed')
