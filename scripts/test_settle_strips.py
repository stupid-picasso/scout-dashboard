#!/usr/bin/env python3
"""test_settle_strips.py - the appraisal stillness strips are TIGHT and tolerate compression noise, on SYNTHETIC frames (no Gemini, no ffmpeg).
  T1 the tight CP / name+HP strips and the bar fallback exist, and none of them reaches the avatar, the moving arc or the weight/type row,
     while the OLD wide strips (hard-coded here) did
  T2 an animated avatar / arc / weight row on an otherwise still screen: still, settled (the old wide strips saw it move)
  T3 compression-like noise (gaussian sigma 2-3, clipped, new each frame) on a still screen: STILL, settled
  T4 real change is NOT still: bars filling in, a CP digit changing
  T5 the `[Settled] max change per strip` log line is emitted by the pipeline
USAGE: python3 scripts/test_settle_strips.py
"""
import contextlib, io, os, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.environ["GEMINI_API_KEY_1"] = "keyAAAAAA111"
os.environ.setdefault("POGO_DEBUG_DIR", tempfile.mkdtemp())
os.environ["PREFLIGHT"] = "0"
import numpy as np
from PIL import Image
import pogo_extract as px

fails = []
def check(name, ok, detail=''):
    print(('ok   ' if ok else 'FAIL ') + name + ('' if ok else '  ' + str(detail)))
    if not ok: fails.append(name)

TMP = tempfile.mkdtemp()
W, H = 540, 960
BANDS = dict(x0=60, width=440, barYs=[660, 710, 760])
M = dict(bands=BANDS)
SEQ = [0]
OLD_STRIPS = ((0.25, 0.03, 0.75, 0.16), (0.10, 0.45, 0.90, 0.62))   # origin/main's wide guesses
# moving things that are NOT read: trainer avatar (top right), the arc (between CP and name), the weight/type row (under the name)
AVATAR, ARC, ROW = (0.62, 0.04, 0.74, 0.15), (0.20, 0.20, 0.80, 0.30), (0.15, 0.52, 0.85, 0.60)

BASE = np.random.default_rng(7).integers(70, 190, (H, W)).astype(float)

def frac_box(f):
    return int(f[0] * W), int(f[1] * H), int(f[2] * W), int(f[3] * H)

def hit(a, b):
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]

def save(arr):
    SEQ[0] += 1
    p = os.path.join(TMP, '%04d.png' % SEQ[0])
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).save(p)
    return p

def group(frames):
    return [(i, p, M) for i, p in enumerate(frames)]

def run_max(frames):
    sigs = [px._region_signature(p, M) for p in frames]
    return max(px._region_distance(a, b) for a, b in zip(sigs, sigs[1:]))

def settled(frames):
    return px._settled_reference(group(frames))[2]

def thr():
    return getattr(px, 'APPRAISAL_STILL_DIFF', px.GRID_STILL_DIFF)

def t1():
    names = ('APPRAISAL_CP_STRIP', 'APPRAISAL_NAMEHP_STRIP', 'APPRAISAL_BAR_FALLBACK')
    check('T1 tight strip constants exist', all(hasattr(px, n) for n in names), [n for n in names if not hasattr(px, n)])
    cp, nh = frac_box(getattr(px, 'APPRAISAL_CP_STRIP', (0, 0, 1, 1))), frac_box(getattr(px, 'APPRAISAL_NAMEHP_STRIP', (0, 0, 1, 1)))
    bar = frac_box(getattr(px, 'APPRAISAL_BAR_FALLBACK', (0, 0, 1, 1)))
    for k, mv in (('avatar', AVATAR), ('arc', ARC), ('weight/type row', ROW)):
        b = frac_box(mv)
        check('T1 no new strip reaches the %s' % k, not any(hit(b, s) for s in (cp, nh, bar)), (b, cp, nh, bar))
    old = [frac_box(s) for s in OLD_STRIPS]
    check('T1 the old wide strips did reach the avatar and the weight/type row', hit(frac_box(AVATAR), old[0]) and hit(frac_box(ROW), old[1]))
    check('T1 the new strips are inside the old ones in height (tighter)', (cp[3] - cp[1]) < (old[0][3] - old[0][1]) and (nh[3] - nh[1]) < (old[1][3] - old[1][1]))
    boxes = px._appraisal_boxes(M, W, H)
    check('T1 the watched boxes (cp, namehp, bars) avoid the moving areas', not any(hit(frac_box(mv), b) for mv in (AVATAR, ARC, ROW) for b in boxes), boxes)

def t2():
    frames = []
    for i in range(6):
        a = BASE.copy()
        for mv in (AVATAR, ARC, ROW):
            x0, y0, x1, y1 = frac_box(mv)
            a[y0:y1, x0:x1] = np.random.default_rng(900 + i * 3 + len(frames)).integers(0, 255, (y1 - y0, x1 - x0))
        frames.append(save(a))
    check('T2 moving avatar/arc/row: strips see no change', run_max(frames) <= thr(), run_max(frames))
    check('T2 ... and the sighting is settled', settled(frames))

def t3():
    for sigma in (2, 3):
        worst, ok = 0.0, True
        for seed in range(6):
            frames = [save(np.clip(BASE + np.random.default_rng(1000 * sigma + 17 * seed + i).normal(0, sigma, (H, W)), 0, 255)) for i in range(6)]
            worst = max(worst, run_max(frames)); ok = ok and settled(frames)
        check('T3 noise sigma %d on a still screen: max strip change %.2f <= %.2f' % (sigma, worst, thr()), worst <= thr(), worst)
        check('T3 noise sigma %d: settled' % sigma, ok)

def t4():
    bx0, bw = BANDS['x0'], BANDS['width']
    frames = []
    for i in range(6):                                       # bars filling in: +18% of the bar width per frame
        a = BASE.copy(); n = int(bw * 0.18 * (i + 1))
        for y in BANDS['barYs']:
            a[y - 8:y + 8, bx0:bx0 + n] = 250
        frames.append(save(a))
    check('T4 bars growing: change %.2f above the threshold' % run_max(frames), run_max(frames) > thr() * 1.5, run_max(frames))
    check('T4 bars growing: not settled', not settled(frames))
    cp = frac_box(px.APPRAISAL_CP_STRIP if hasattr(px, 'APPRAISAL_CP_STRIP') else px.APPRAISAL_TEXT_STRIPS[0])
    frames = []
    for i in range(6):                                       # one CP digit (about 1/4 of the strip, bright block) changes every frame
        a = BASE.copy(); w = (cp[2] - cp[0]) // 4
        x = cp[0] + (i % 2) * w
        a[cp[1]:cp[3], x:x + w] = 250 if i % 2 else 5
        frames.append(save(a))
    check('T4 CP digit changing: change %.2f above the threshold' % run_max(frames), run_max(frames) > thr() * 1.5, run_max(frames))
    check('T4 CP digit changing: not settled', not settled(frames))

def t5():
    frames, owner = [], {}
    for p in [save(BASE) for _ in range(5)]:
        frames.append(p); owner[p] = 0
    def fake_measure(fs):
        return [dict(atk=10, **{'def': 14}, sta=14, raw=[10, 14, 14], maxDrift=0.0, rawSegment=[10, 14, 14], confidence='high',
                     bands=BANDS, candidates=[[10], [14], [14]], method='warm') if p in owner else None for p in fs]
    def fake_identify(paths):
        return [dict(name='Turtwig', cp=648, hp=95) for _ in paths]
    old = px._measure_all, px._identify_frames, px.SETTLE_DEBUG_DIR
    px._measure_all, px._identify_frames, px.SETTLE_DEBUG_DIR = fake_measure, fake_identify, os.path.join(TMP, 'dbg')
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            px.run_appraisal_pipeline(frames)
    finally:
        px._measure_all, px._identify_frames, px.SETTLE_DEBUG_DIR = old
    line = [l for l in buf.getvalue().splitlines() if l.startswith('[Settled] max change per strip')]
    check('T5 the "[Settled] max change per strip" line is emitted', bool(line), buf.getvalue()[-300:])
    check('T5 ... with three per-strip numbers', bool(line) and len(line[0].split(': ')[-1].split(' ')[0].split('/')) == 3, line)

for f in (t1, t2, t3, t4, t5):
    f()
print('\n%s' % ('ALL PASS' if not fails else 'FAILED: %s' % fails))
sys.exit(1 if fails else 0)
