#!/usr/bin/env python3
"""test_iv_card_rest.py - the IV (appraisal) pipeline reads each sighting from a frame whose detail card is AT REST, on SYNTHETIC images
(a dim background with a white card; no screenshots). No Gemini, no ffmpeg: the bar measurement and the identifier are stubbed.
The card slides sideways between Pokemon; a mid-swipe frame has its left edge near 19% of the width instead of 2.6%, and its CP is cut off.
  R1 _card_at_rest is True for the card at its resting x, at two different resolutions
  R2 _card_at_rest is False for mid-swipe cards (left edge 0.19, left edge 0.0 with the right edge at 0.76) and for a frame with no card
  R3 name text breaking the card row does not make a resting card look moving; the tolerance is a constant
  R4 pipeline: the middle frame is mid-swipe, another frame is at rest: the at-rest frame is the one read (full CP, no cardMoving)
  R5 pipeline: no frame at rest: the middle frame is kept, the item carries cardMoving and is still written
  R6 pipeline: an impossible CP is re-read from the OTHER AT-REST frames only (never a mid-swipe one) and voted (cpFixed)
  R7 check_cp: a possible CP is ok, a truncated one is bad_read
  R8 every item's name goes through canonical_name before it is written (Stuffful -> Stufful)
  R9 the log counts the frames at rest
USAGE: python3 scripts/test_iv_card_rest.py
"""
import contextlib, io, os, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.environ["GEMINI_API_KEY_1"] = "keyAAAAAA111"
os.environ.setdefault("POGO_DEBUG_DIR", tempfile.mkdtemp())
os.environ.setdefault("POGO_SETTLE_DEBUG_DIR", tempfile.mkdtemp())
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

def card_image(left, right, w=300, h=650, text=False, seed=0):
    """A dim noisy background with a white card spanning left..right (fractions of the width) from 0.30h to 0.75h."""
    a = np.random.default_rng(seed).integers(30, 90, (h, w), dtype=np.uint8)
    if left is not None:
        a[int(h * 0.30):int(h * 0.75), max(0, int(round(left * w))):min(w, int(round(right * w)))] = 235
        if text:   # a dark word in the middle of the card on the sampled rows
            a[int(h * 0.355):int(h * 0.415), int(w * 0.38):int(w * 0.52)] = 60
    return Image.fromarray(a)

def save(img, tag):
    SEQ[0] += 1
    p = os.path.join(TMP, '%04d_%s.png' % (SEQ[0], tag))
    img.save(p)
    return p

# ---- R1-R3 the check itself
check('R1 resting card at 300x650', px._card_at_rest(card_image(0.026, 0.970)))
check('R1 resting card at 603x1311 (resolution independent)', px._card_at_rest(card_image(0.026, 0.970, 603, 1311)))
check('R1 a path works as well as an image', px._card_at_rest(save(card_image(0.027, 0.969), 'rest')))
check('R2 mid-swipe, left edge 0.19, right edge off screen', not px._card_at_rest(card_image(0.19, 1.0)))
check('R2 mid-swipe, card pushed left (0.0 .. 0.76)', not px._card_at_rest(card_image(0.0, 0.76)))
check('R2 mid-swipe, left edge 0.29', not px._card_at_rest(card_image(0.29, 1.0)))
check('R2 no card at all', not px._card_at_rest(card_image(None, None)))
check('R2 a busy bright background (noise, no card) is not a card', not px._card_at_rest(Image.fromarray(np.random.default_rng(3).integers(40, 215, (650, 300), dtype=np.uint8))))
check('R2 an unreadable path is not at rest', not px._card_at_rest(os.path.join(TMP, 'missing.png')))
check('R3 a word of text across the card row does not move the card', px._card_at_rest(card_image(0.026, 0.970, text=True)))
check('R3 the tolerance constant exists and is a fraction', 0 < px.CARD_REST_TOL < 0.1, getattr(px, 'CARD_REST_TOL', None))
check('R3 an edge 0.01 off rests, 0.06 off does not', px._card_at_rest(card_image(0.036, 0.970)) and not px._card_at_rest(card_image(0.086, 0.970)))

# ---- pipeline harness
IVS = (10, 14, 14)

def run(images, reads):
    """run_appraisal_pipeline over ONE sighting made of `images` (one per frame, adjacent, same spread). `reads(path)` is the identifier's answer.
    Returns (items, calls, log, paths)."""
    paths = [save(im, 'f%d' % i) for i, im in enumerate(images)]
    calls = []
    def fake_measure(fs):
        return [dict(atk=IVS[0], **{'def': IVS[1]}, sta=IVS[2], raw=list(IVS), maxDrift=0.0, rawSegment=list(IVS), confidence='high',
                     bands=dict(x0=30, width=240, barYs=[500, 530, 560]), candidates=[[IVS[0]], [IVS[1]], [IVS[2]]], method='warm') for _ in fs]
    def fake_identify(ps):
        calls.append(list(ps))
        return [dict(reads(p)) for p in ps]
    old = px._measure_all, px._identify_frames
    px._measure_all, px._identify_frames = fake_measure, fake_identify
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            items = px.run_appraisal_pipeline(paths)
    finally:
        px._measure_all, px._identify_frames = old
    return items, calls, buf.getvalue(), paths

REST = lambda s: card_image(0.026, 0.970, seed=s)
MOVE = lambda s: card_image(0.19, 1.0, seed=s)

def r4():
    imgs = [MOVE(1), MOVE(2), MOVE(3), MOVE(4), REST(5)]            # 5 frames, middle (index 2) mid-swipe, the last at rest
    items, calls, log, ps = run(imgs, lambda p: dict(name='Turtwig', cp=648 if p.endswith('f4.png') else 64, hp=95))
    it = items[0] if items else {}
    check('R4 one sighting out', len(items) == 1, items)
    check('R4 the at-rest frame was the one identified', calls and calls[0] == [ps[4]], calls)
    check('R4 the full CP (648) was read, nothing repaired', it.get('cp') == 648 and not it.get('cpFixed') and not it.get('cpSuspect'), it)
    check('R4 no cardMoving flag', not it.get('cardMoving'), it)
    imgs = [MOVE(1), REST(2), MOVE(3), REST(4), MOVE(5)]
    items, calls, log, ps = run(imgs, lambda p: dict(name='Turtwig', cp=648, hp=95))
    check('R4 two at rest: the one nearest the middle (index 1 or 3, tie goes to the earlier)', calls[0] in ([ps[1]], [ps[3]]), calls)
    imgs = [REST(1), MOVE(2), MOVE(3), MOVE(4), MOVE(5)]
    items, calls, log, ps = run(imgs, lambda p: dict(name='Turtwig', cp=648, hp=95))
    check('R9 the log counts the frames at rest', '[Card] 1 sightings: 1 read from a frame with the card at rest' in log, log)

def r5():
    imgs = [MOVE(i) for i in range(1, 6)]
    items, calls, log, ps = run(imgs, lambda p: dict(name='Turtwig', cp=648, hp=95))
    check('R5 no frame at rest: the middle frame is read', calls and calls[0] == [ps[2]], calls)
    check('R5 the sighting is still written, flagged cardMoving', len(items) == 1 and items[0].get('cardMoving') is True, items)
    check('R9 the log counts the sightings with no frame at rest', '1 had no frame at rest' in log, log)

def r6():
    imgs = [MOVE(1), REST(2), MOVE(3), REST(4), MOVE(5), REST(6)]
    # the middle (index 3) frame at rest reads an impossible CP; one other at-rest frame reads the real one; mid-swipe frames read junk
    def reads(p):
        if p.endswith('f3.png'): return dict(name='Turtwig', cp=64, hp=95)
        if p.endswith('f1.png'): return dict(name='Turtwig', cp=648, hp=95)
        return dict(name='Turtwig', cp=12, hp=95)
    items, calls, log, ps = run(imgs, reads)
    it = items[0] if items else {}
    rest = {ps[1], ps[3], ps[5]}
    check('R6 the first read is the at-rest frame nearest the middle', calls and calls[0] == [ps[3]], calls)
    check('R6 the re-read offered only at-rest frames', len(calls) == 2 and set(calls[1]) <= rest and ps[3] not in calls[1], calls)
    check('R6 the vote fixed the CP to 648 (cpFixed)', it.get('cp') == 648 and it.get('cpFixed') is True, it)

def r7():
    ok = dict(name='Turtwig', cp=648, hp=95)
    check('R7 a possible CP/HP is ok', px.check_cp(ok) == 'ok', px.check_cp(ok))
    check('R7 a truncated CP is bad_read', px.check_cp(dict(ok, cp=64)) == 'bad_read', px.check_cp(dict(ok, cp=64)))

def r8():
    items, calls, log, ps = run([REST(1), REST(2), REST(3)], lambda p: dict(name='Stuffful', cp=500, hp=100))
    check('R8 the species name is snapped to a real one', items and items[0].get('name') == 'Stufful', items[0].get('name') if items else items)

for f in (r4, r5, r6, r7, r8):
    f()
print('all checks passed' if not fails else 'FAILED: ' + ', '.join(fails))
sys.exit(1 if fails else 0)
