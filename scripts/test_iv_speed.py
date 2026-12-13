#!/usr/bin/env python3
"""test_iv_speed.py - the appraisal path's speed-ups must not change its output. SYNTHETIC frames; no ffmpeg, no Gemini. The "old" side of each
comparison is the plain serial code the speed-ups replaced (written out here), run on the same frames.
  S1 dedupe_similar_frames(threshold 0) keeps every frame without ever calling the frame hasher (the appraisal path's "dedup skipped" case); a
     positive threshold still hashes and collapses identical frames
  S2 _measure_all: pixel-identical consecutive frames are measured once and share the result (fewer measurer calls), every result equal to the
     plain per-frame loop's, copies not aliases; a frame that differs by ONE pixel is measured; an unreadable frame still gives None
  S3 _measure_all through the real process pool (more than 40 frames) equals the plain loop
  S4 run_appraisal_pipeline (real bar reader, stubbed identifier) gives the same items and Gemini calls with the pools as with a serial map
  S5 _rest_reference / _nearest_rest_order give the same answer from precomputed results as from computing them in place
USAGE: python3 scripts/test_iv_speed.py
"""
import contextlib, io, os, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.environ["GEMINI_API_KEY_1"] = "keyAAAAAA111"
os.environ.setdefault("POGO_DEBUG_DIR", tempfile.mkdtemp())
os.environ.setdefault("POGO_SETTLE_DEBUG_DIR", tempfile.mkdtemp())
os.environ["PREFLIGHT"] = "0"
os.environ["POGO_CARD_DEBUG_DIR"] = tempfile.mkdtemp()
import numpy as np
from PIL import Image
import pogo_extract as px

fails = []
def check(name, ok, detail=''):
    print(('ok   ' if ok else 'FAIL ') + name + ('' if ok else '  ' + str(detail)))
    if not ok: fails.append(name)

TMP = tempfile.mkdtemp()
SEQ = [0]
def save(img, tag='f'):
    SEQ[0] += 1
    p = os.path.join(TMP, '%05d_%s.png' % (SEQ[0], tag))
    img.save(p)
    return p

def screen(ivs, left=0.026, right=0.970, seed=0, W=300, H=650):
    """A noisy dim background, a white card from left..right, and three warm bars filled to `ivs` (0-15)."""
    a = np.random.default_rng(seed).integers(30, 90, (H, W, 3), dtype=np.uint8)
    a[int(H * .30):int(H * .75), int(left * W):int(right * W)] = 235
    a[int(H * .78):] = 255                                          # a white panel under the card, as the appraisal screen has
    bw, gap, x0 = 70, 5, 30
    for r, iv in enumerate(ivs):
        y = int(H * .80) + r * 28
        for s in range(3):
            a[y:y + 12, x0 + s * (bw + gap):x0 + s * (bw + gap) + bw] = 225
        fill = int((3 * bw + 2 * gap) * iv / 15)
        for s in range(3):
            xs = x0 + s * (bw + gap)
            e = min(xs + bw, x0 + fill)
            if e > xs: a[y:y + 12, xs:e] = (240, 170, 30)
    return Image.fromarray(a)

def serial_map(fn, items, chunksize=16):
    return [fn(x) for x in items]

# ---- S1
def s1():
    base = save(screen((14, 10, 9)), 'a')
    frames = [base] + [save(screen((14, 10, 9)), 'a') for _ in range(5)]
    hashed = []
    real = px._frame_stats
    px._frame_stats = lambda *a, **k: (hashed.append(a), real(*a, **k))[1]
    try:
        out0 = px.dedupe_similar_frames(frames, 0, 24)
        n0 = len(hashed)
        out4 = px.dedupe_similar_frames(frames, 4.0, 24)
    finally:
        px._frame_stats = real
    check('S1 threshold 0 keeps every frame, in order', out0 == frames, out0)
    check('S1 threshold 0 never calls the frame hasher', n0 == 0, n0)
    check('S1 a positive threshold still hashes and collapses identical frames', len(hashed) > 0 and len(out4) == 1, (len(hashed), out4))
s1()

# ---- S2 / S3
def shots(n_same, seq):
    out = []
    for i, ivs in enumerate(seq):
        im = screen(ivs, seed=i)
        out += [save(im, 's%d' % i) for _ in range(n_same)]
    return out

def plain(frames):
    return [px.measure_appraisal_bars_any(p) for p in frames]

def s2():
    frames = shots(4, [(14, 10, 9), (3, 15, 7), (0, 0, 0)])          # 12 frames, 3 distinct screens (below the pool threshold)
    one_px = np.array(Image.open(frames[4]).convert('RGB'))
    one_px[5, 5] = (255, 0, 0)                                      # differs from its predecessor by one pixel
    frames[5] = save(Image.fromarray(one_px), 'onepx')
    frames.append(os.path.join(TMP, 'missing.png'))
    frames.append(os.path.join(TMP, 'missing.png'))
    calls = []
    real = px.measure_appraisal_bars_any
    px.measure_appraisal_bars_any = lambda p: (calls.append(p), real(p))[1]
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            got = px._measure_all(frames)
    finally:
        px.measure_appraisal_bars_any = real
    check('S2 same results as measuring every frame', got == plain(frames), None)
    check('S2 identical frames were measured once (fewer measurer calls)', len(calls) < len(frames), (len(calls), len(frames)))
    check('S2 exactly the distinct runs were measured', len(calls) == 7, len(calls))        # 3 screens, the one-pixel frame and the frame after it, 2 unreadable (never reused)
    check('S2 the one-pixel change was measured, not reused', frames[5] in calls)
    check('S2 results are copies, not shared objects', got[1] is not got[0] and got[1] == got[0] and got[0] is not None)
    got[1]['atk'] = -1
    check('S2 changing one frame\'s result leaves its twin alone', got[0]['atk'] != -1)
    check('S2 an unreadable frame gives None', got[-1] is None and got[-2] is None)
s2()

def s3():
    frames = shots(15, [(14, 10, 9), (3, 15, 7), (0, 0, 0), (15, 15, 15)])   # 60 frames: goes through the process pool
    with contextlib.redirect_stdout(io.StringIO()):
        got = px._measure_all(frames)
    check('S3 pooled _measure_all equals the plain loop on 60 frames', got == plain(frames))
    check('S3 and found bars', sum(1 for m in got if m) > 0)
s3()

# ---- S4 / S5
def run_pipeline(paths, serial):
    calls = []
    def fake_identify(ps):
        calls.append(list(ps))
        return [dict(name='Turtwig', cp=300 + 40 * int(os.path.basename(q).split('_')[1][1:2] or 0), hp=60) for q in ps]
    old = px._identify_frames, px._parallel_map, px._measure_all
    px._identify_frames = fake_identify
    if serial:
        px._parallel_map = serial_map
        px._measure_all = plain          # the old _measure_all: every frame measured, in a plain or pooled map
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            items = px.run_appraisal_pipeline(paths)
    finally:
        px._identify_frames, px._parallel_map, px._measure_all = old
    return items, calls

def s4():
    seqs = [(14, 10, 9), (3, 15, 7), (15, 15, 15), (1, 2, 3)]
    frames = []
    for i, ivs in enumerate(seqs):
        # per sighting: some frames mid-swipe, some at rest, with exact repeats among them
        a, b = screen(ivs, 0.19, 1.0, seed=10 + i), screen(ivs, seed=20 + i)
        frames += [save(x, 'p%d' % i) for x in (a, a, a, b, b, b, b, a, a, a, b, b)]
    frames += [save(screen((3, 3, 3), 0.19, 1.0, seed=50 + i), 'm%d' % i) for i in range(1)]   # a sighting that is never at rest
    new_items, new_calls = run_pipeline(frames, serial=False)
    old_items, old_calls = run_pipeline(frames, serial=True)
    check('S4 produced sightings', len(new_items) >= 3, len(new_items))
    check('S4 items identical to the serial run', new_items == old_items, (new_items[:1], old_items[:1]))
    check('S4 Gemini gets the same frames in the same order', new_calls == old_calls, (new_calls[:1], old_calls[:1]))
s4()

def s5():
    imgs = [screen((5, 5, 5), 0.19, 1.0, seed=1), screen((5, 5, 5), 0.0, 0.76, seed=2), screen((5, 5, 5), seed=3), screen((5, 5, 5), 0.30, 1.0, seed=4), screen((5, 5, 5), seed=5)]
    grp = [(i, save(im, 'g'), {}) for i, im in enumerate(imgs)]
    flags = {g[1]: px._card_at_rest(g[1]) for g in grp}
    offs = {g[1]: px._card_offset(g[1]) for g in grp}
    check('S5 _rest_reference from precomputed flags equals computing in place', px._rest_reference(grp, flags) == px._rest_reference(grp))
    check('S5 and finds the at-rest frames', px._rest_reference(grp) is not None and len(px._rest_reference(grp)[2]) == 1)
    check('S5 _nearest_rest_order from precomputed offsets equals computing in place', px._nearest_rest_order(grp, offs) == px._nearest_rest_order(grp))
s5()

print('\n%d failed' % len(fails) if fails else '\nall passed')
sys.exit(1 if fails else 0)
