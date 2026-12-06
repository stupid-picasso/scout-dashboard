#!/usr/bin/env python3
"""Grid scroll tracking (pogo_extract.py, no network, no Gemini, no ffmpeg): the scroll offset of every frame is recovered from the pixels of
synthetic frames (a tall random texture scrolled by known amounts, a flick of about a screen between stops, blurred frames); the planner picks
frames so every position is inside the clean window of one of them and neighbours overlap by a tile row; a real gap is reported; a recording
that cannot be tracked is refused so the caller keeps the old pipeline."""
import os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import numpy as np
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

rng = np.random.default_rng(5)
W, HF, PITCH = 60, 435, 72
TOP, BOT = int(HF * 0.18), int(HF * 0.92)
BODY = BOT - TOP
TEX = rng.random((9000, W), dtype=np.float32) * 255

def blur(a, k=25):
    ker = np.ones(k, dtype=np.float32) / k
    return np.apply_along_axis(lambda c: np.convolve(c, ker, mode='same'), 0, a)

def recording(stops, flick=284, pause=12, swipe=14, blur_fast=40):
    """Frames of a stop-and-go scroll: `pause` frames at each stop, then a swipe of `flick` px over `swipe` frames (eased). Returns frames and true offsets."""
    offs, o = [], 0
    for _ in range(stops):
        offs += [o] * pause
        ease = np.sin(np.linspace(0, np.pi / 2, swipe + 1)) ** 2
        offs += [o + int(round(flick * e)) for e in ease[1:-1]]
        o += flick
    offs += [o] * pause
    frames = []
    for i, off in enumerate(offs):
        f = TEX[off:off + HF].copy()
        speed = abs(off - offs[i - 1]) if i else 0
        if speed > blur_fast:
            f = blur(f)
        frames.append(f)
    return frames, offs

frames, true = recording(8)
tr = safe('track_scroll_offsets', iter(frames))
check('tracking returns a result', isinstance(tr, dict), tr)
if isinstance(tr, dict):
    check('tracking is trusted', tr['ok'], tr['reason'])
    err = [abs(o - t) for o, t in zip(tr['offsets'], true) if o is not None]
    check('offsets recovered within 3 px (flick of ~a screen between stops)', err and max(err) <= 3, max(err) if err else None)
    check('total scroll recovered', tr['offsets'][-1] is not None and abs(tr['offsets'][-1] - true[-1]) <= 3, (tr['offsets'][-1], true[-1]))
    check('body height is the 18%-92% band', tr['body'] == BODY, tr['body'])
    sp = [s for s in tr['speeds'] if s is not None]
    check('speeds are per-frame px', sp and max(sp) >= 30 and sp[0] == 0, max(sp) if sp else None)

    # planner: every position inside the clean window of a chosen frame, neighbours share >= 1 tile row
    plan = safe('plan_grid_frames', tr['offsets'], tr['speeds'], tr['body'], pitch=PITCH)
    check('planner returns a plan', isinstance(plan, dict), plan)
    if isinstance(plan, dict):
        ch = sorted(plan['frames'], key=lambda i: true[i])
        half = PITCH / 2
        cur, holes = true[ch[0]] + half, 0
        for a, b in zip(ch, ch[1:]):
            check('neighbours overlap by >= 1 tile row', true[b] - true[a] <= BODY - PITCH, (true[a], true[b]))
            if true[b] + half > true[a] + BODY - half:
                holes += 1
        check('clean windows touch everywhere', holes == 0, holes)
        check('last position is covered', true[ch[-1]] + BODY - half >= max(true) + BODY - half - 1, (true[ch[-1]], max(true)))
        check('no uncovered positions', plan['gaps'] == [] and plan['uncovered_rows'] == 0, plan['gaps'])
        check('chosen frames are sharp (stationary here)', all(tr['speeds'][i] <= 30 for i in plan['frames']))
        check('about one frame per 2.5 rows, far fewer than the recording', len(ch) < len(frames) / 3 and len(ch) >= (max(true) / (2.5 * PITCH)), (len(ch), len(frames)))
        check('times follow the frame index', all(abs(t - i / 30.0) < 1e-9 for t, i in zip(plan['times'], plan['frames'])))
        # the old stop-only reading (one frame per stop, 284 px apart) leaves the seams uncovered: stops would not touch
        check('a stop every 284 px would NOT cover the clean windows (why the planner exists)', 284 > BODY - PITCH)

# a real gap: no usable frame between two scroll positions (everything there is a fast blur), reported with its position
off2 = [0] * 10 + list(range(40, 1000, 40)) + [1000] * 10          # speed 40 > 30 in the middle: no candidate there
sp2 = [0] * 10 + [40] * len(range(40, 1000, 40)) + [0] * 10
plan2 = safe('plan_grid_frames', [float(o) for o in off2], [float(s) for s in sp2], BODY, pitch=PITCH)
if isinstance(plan2, dict):
    check('a real gap is reported', len(plan2['gaps']) == 1, plan2['gaps'])
    if plan2['gaps']:
        a, b = plan2['gaps'][0]
        check('gap starts where the first frame stops being clean', abs(a - (0 + BODY - PITCH / 2)) < 1e-6, a)
        check('gap ends where the next clean frame starts', abs(b - (1000 + PITCH / 2)) < 1e-6, b)
        check('uncovered rows match the gap', abs(plan2['uncovered_rows'] - round((b - a) / PITCH, 2)) < 1e-9, plan2['uncovered_rows'])
    check('frames either side of the gap are chosen', plan2['frames'][0] < 10 and plan2['frames'][-1] >= len(off2) - 10, plan2['frames'])
else:
    check('plan_grid_frames exists', False, plan2)

# untracked frames are skipped by the planner
plan3 = safe('plan_grid_frames', [0.0, None, 100.0, 100.0], [0.0, None, 0.0, 0.0], BODY, pitch=PITCH)
if isinstance(plan3, dict):
    check('an untracked frame is never chosen', 1 not in plan3['frames'], plan3['frames'])

# a blurred frame in the middle of a stop does not break the chain
fr4, tr4_true = recording(3)
fr4[5] = blur(fr4[5], 61) * 0 + rng.random(fr4[5].shape, dtype=np.float32) * 255      # one garbage frame
t4 = safe('track_scroll_offsets', iter(fr4))
if isinstance(t4, dict):
    check('one garbage frame is untracked, the chain goes on', t4['ok'] and t4['offsets'][5] is None and abs(t4['offsets'][-1] - tr4_true[-1]) <= 3, (t4['ok'], t4['offsets'][5], t4['offsets'][-1], tr4_true[-1]))
else:
    check('tracking returns a result (garbage frame)', False, t4)

# fallback: frames that are not a scrolling list cannot be tracked, so the caller keeps the old pipeline
noise = [rng.random((HF, W), dtype=np.float32) * 255 for _ in range(40)]
t5 = safe('track_scroll_offsets', iter(noise))
check('unrelated frames are not trusted', isinstance(t5, dict) and t5['ok'] is False and t5['reason'], t5)
blank = [np.zeros((HF, W), dtype=np.float32) for _ in range(5)]
t6 = safe('track_scroll_offsets', iter(blank))
check('blank frames are not trusted', isinstance(t6, dict) and t6['ok'] is False, t6)
check('fewer than 2 frames: no result', safe('track_scroll_offsets', iter([noise[0]])) is None)

# no numpy: no result (the caller falls back)
import builtins
real_import = builtins.__import__
def no_numpy(name, *a, **k):
    if name == 'numpy' or name.startswith('numpy.'):
        raise ImportError('numpy blocked')
    return real_import(name, *a, **k)
builtins.__import__ = no_numpy
try:
    t7 = safe('track_scroll_offsets', iter(frames[:3]))
finally:
    builtins.__import__ = real_import
check('without numpy tracking returns None', t7 is None, t7)

print('FAILED' if fail else 'ok: grid scroll tracking', fail)
sys.exit(1 if fail else 0)
