#!/usr/bin/env python3
"""test_iv_card_debug.py - the card-moving debug aid and the duplicate rule, on SYNTHETIC images (a dim background with a white card; no screenshots).
No Gemini, no ffmpeg: the bar measurement and the identifier are stubbed.
  D1 a run writes <card debug dir>/summary.json: one row per sighting with its frame count, frames at rest, chosen frame and cardMoving
  D2 at most 12 small JPEG samples, only of sightings with no frame at rest, none wider than the sample width
  D3 a second run replaces the first run's files (no pile-up)
  D4 a debug dir that cannot be created never costs the extraction
  D5 duplicates: a mid-swipe read that disagrees with an at-rest read of the same Pokemon is left out (no conflict, the at-rest read wins, no cardMoving)
  D6 duplicates: only mid-swipe reads, or two disagreeing at-rest reads, still conflict (the mid-swipe ones add no candidates)
USAGE: python3 scripts/test_iv_card_debug.py
"""
import contextlib, io, json, os, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.environ["GEMINI_API_KEY_1"] = "keyAAAAAA111"
os.environ.setdefault("POGO_DEBUG_DIR", tempfile.mkdtemp())
os.environ.setdefault("POGO_SETTLE_DEBUG_DIR", tempfile.mkdtemp())
os.environ["POGO_CARD_DEBUG_DIR"] = tempfile.mkdtemp()
os.environ["PREFLIGHT"] = "0"
import numpy as np
from PIL import Image
import pogo_extract as px

fails = []
def check(name, ok, detail=''):
    print(('ok   ' if ok else 'FAIL ') + name + ('' if ok else '  ' + str(detail)))
    if not ok: fails.append(name)

TMP = tempfile.mkdtemp()
SEQ = [0]

def card_image(left, right, w=600, h=1300, seed=0):
    a = np.random.default_rng(seed).integers(30, 90, (h, w), dtype=np.uint8)
    a[int(h * 0.30):int(h * 0.75), int(round(left * w)):min(w, int(round(right * w)))] = 235
    return Image.fromarray(a).convert('RGB')

REST = lambda s: card_image(0.026, 0.970, seed=s)
MOVE = lambda s: card_image(0.19, 1.0, seed=s)

def save(img):
    SEQ[0] += 1
    p = os.path.join(TMP, '%04d.png' % SEQ[0])
    img.save(p)
    return p

def run(sightings, debug_dir):
    """run_appraisal_pipeline over several sightings; `sightings` = list of (spread, [images]). Frames are adjacent; the spread changes between sightings."""
    paths, spreads = [], []
    for spread, imgs in sightings:
        for im in imgs:
            paths.append(save(im)); spreads.append(spread)
    def fake_measure(fs):
        out = []
        for i in range(len(fs)):
            s = spreads[i]
            out.append(dict(atk=s[0], **{'def': s[1]}, sta=s[2], raw=list(s), maxDrift=0.0, rawSegment=list(s), confidence='high',
                            bands=dict(x0=30, width=240, barYs=[500, 530, 560]), candidates=[[s[0]], [s[1]], [s[2]]], method='warm'))
        return out
    def fake_identify(ps):
        return [dict(name='Turtwig%d' % i, cp=600 + i, hp=90) for i in range(len(ps))]
    old = px._measure_all, px._identify_frames, getattr(px, 'CARD_DEBUG_DIR', None)
    px._measure_all, px._identify_frames, px.CARD_DEBUG_DIR = fake_measure, fake_identify, debug_dir
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            items = px.run_appraisal_pipeline(paths)
    finally:
        px._measure_all, px._identify_frames, px.CARD_DEBUG_DIR = old
    return items, buf.getvalue()

# sighting 1: 5 frames, the last at rest; sighting 2: 3 frames, none at rest; sighting 3: 4 frames, two at rest
S = [((1, 2, 3), [MOVE(1), MOVE(2), MOVE(3), MOVE(4), REST(5)]),
     ((4, 5, 6), [MOVE(6), MOVE(7), MOVE(8)]),
     ((7, 8, 9), [REST(9), MOVE(10), REST(11), MOVE(12)])]
D = os.path.join(tempfile.mkdtemp(), 'debug_card')
items, log = run(S, D)
try:
    summ = json.load(open(os.path.join(D, 'summary.json')))
except Exception as e:  # noqa: BLE001
    summ = {}
rows = summ.get('rows', [])
check('D1 summary.json has one row per sighting', len(rows) == 3, summ)
if len(rows) == 3:
    check('D1 frame counts 5/3/4', [r['frames'] for r in rows] == [5, 3, 4], rows)
    check('D1 frames at rest 1/0/2', [r['atRestFrames'] for r in rows] == [1, 0, 2], rows)
    check('D1 cardMoving only for the sighting with no frame at rest', [r['cardMoving'] for r in rows] == [False, True, False], rows)
    check('D1 the chosen frame of sighting 1 is its at-rest frame (index 4), sighting 2 keeps its middle (6)', rows[0]['chosenFrame'] == 4 and rows[1]['chosenFrame'] == 6, rows)
    check('D1 totals', summ.get('sightings') == 3 and summ.get('cardMovingSightings') == 1 and summ.get('frames') == 12, summ)
    check('D1 frames-per-sighting histogram', summ.get('framesPerSighting', {}).get('cardMoving') == {'3': 1}, summ.get('framesPerSighting'))
check('D1 the log names the summary', '[Card] debug summary written' in log, log)

files = sorted(os.listdir(D)) if os.path.isdir(D) else []
jpgs = [f for f in files if f.endswith('.jpg')]
check('D2 one sample, of the sighting with no frame at rest (sighting 2)', len(jpgs) == 1 and jpgs[0].startswith('moving_002_'), files)
check('D2 samples are downscaled', bool(jpgs) and all(Image.open(os.path.join(D, f)).size[0] <= getattr(px, 'CARD_DEBUG_SAMPLE_W', 320) for f in jpgs), files)
many = [((i % 14 + 1, 1, 1) if i % 2 == 0 else (1, i % 14 + 1, 2), [MOVE(100 + i), MOVE(200 + i)]) for i in range(30)]
D2 = os.path.join(tempfile.mkdtemp(), 'debug_card')
run(many, D2)
n_s = len([f for f in os.listdir(D2) if f.endswith('.jpg')]) if os.path.isdir(D2) else 0
check('D2 at most 12 samples out of 30 mid-swipe sightings', n_s == 12, n_s)
run(S, D2)
check('D3 a second run replaces the first run files', bool(files) and os.path.isdir(D2) and sorted(os.listdir(D2)) == sorted(files), files)

blocker = os.path.join(tempfile.mkdtemp(), 'plainfile')
open(blocker, 'w').write('x')
try:
    items4, log4 = run(S, os.path.join(blocker, 'debug_card'))
    check('D4 an uncreatable debug dir: the extraction still finishes with all sightings', len(items4) == 3 and 'debug summary not written' in log4, (len(items4), log4))
except Exception as e:  # noqa: BLE001
    check('D4 an uncreatable debug dir: the extraction still finishes', False, e)

# ---- duplicates
def it(spread, moving, drift=0.1, cp=500):
    d = dict(name='Abra', cp=cp, hp=60, atkIV=spread[0], defIV=spread[1], staIV=spread[2], barDrift=drift, barConfidence='high', ivSource='bar-measure')
    if moving:
        d['cardMoving'] = True
    return d

def resolve(items):
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        out = px._resolve_duplicate_sightings(items, out_dir=tempfile.mkdtemp())
    return out, buf.getvalue()

out, log = resolve([it((1, 12, 13), True, 0.05), it((1, 13, 14), False, 0.20)])
check('D5 mid-swipe vs at-rest: one entry, no conflict', len(out) == 1 and not out[0].get('ivConflict'), out)
check('D5 the at-rest spread wins even with the higher drift', out and (out[0]['atkIV'], out[0]['defIV'], out[0]['staIV']) == (1, 13, 14), out)
check('D5 the merged entry is not flagged cardMoving', out and not out[0].get('cardMoving'), out)
out, log = resolve([it((5, 5, 5), True, 0.0), it((5, 5, 5), False, 0.15), it((9, 9, 9), True, 0.0)])
check('D5 an agreeing at-rest duplicate is taken over a cleaner mid-swipe one', len(out) == 1 and not out[0].get('cardMoving') and out[0]['atkIV'] == 5, out)

out, log = resolve([it((1, 12, 13), True), it((1, 13, 14), True)])
check('D6 only mid-swipe reads that disagree: still a conflict', len(out) == 1 and out[0].get('ivConflict') is True, out)
out, log = resolve([it((1, 12, 13), False), it((3, 12, 13), False), it((9, 9, 9), True)])
check('D6 two disagreeing at-rest reads: still a conflict', len(out) == 1 and out[0].get('ivConflict') is True, out)
check('D6 the mid-swipe read adds no candidate', out and out[0]['ivCandidateSets'][0] == [1, 3] and out[0]['ivCandidateSets'][1] == [12], out)

print('\nFAILED: ' + ', '.join(fails) if fails else '\nALL PASSED')
sys.exit(1 if fails else 0)
