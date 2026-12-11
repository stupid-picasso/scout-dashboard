#!/usr/bin/env python3
"""test_iv_crop_sends.py - the IV (appraisal) identifier sends Gemini only the crops it reads, and the at-rest test has an edge-band second opinion.
SYNTHETIC images only (no screenshots), no Gemini, no ffmpeg: run_gemini_video_ocr, the bar measurement and the identifier are stubbed.
  C1 _id_crop_image: the CP strip stacked over the name/HP strip (padded a little), far smaller than the frame, cut from the right places
  C2 _identify_frames sends ONE crop image per sighting (never the whole frame), with the crop prompt, and the payload is a small fraction of the frame's
  C3 the output schema is unchanged: one {name, cp, hp} object per path, order kept, in batches of APPRAISAL_ID_BATCH_SIZE
  C4 a frame too small to crop is sent whole with the old prompt; POGO_ID_CROPS=0 sends everything whole
  C5 an unusable crop read (null name/CP/HP) is re-read from the whole frame once, and the usable retry is kept; an unusable retry does not replace the crop read
  C6 the log carries the base64 chars and the token estimate before (whole frames) and after (as sent)
  C7 the crop prompts name the two crops and keep the answer schema (i, name, cp, hp)
  E1 the edge-band template accepts a resting card at several resolutions on a gradient background, whatever the card's contents
  E2 a neighbour's sliver in the outer band that the two single-row probes miss: old test says at rest, the combined test says moving
  E3 card top at different heights at the two top corners is not a resting card
  E4 no card at all: the band check cannot tell (None) and _card_at_rest stays False
  P1 pipeline pre-filter: a sighting whose middle frame only LOOKS at rest to the two-row probes is never sent to the identifier; the true at-rest frame is
USAGE: python3 scripts/test_iv_crop_sends.py
"""
import contextlib, io, os, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.environ["GEMINI_API_KEY_1"] = "keyAAAAAA111"
os.environ.setdefault("POGO_DEBUG_DIR", tempfile.mkdtemp())
os.environ.setdefault("POGO_SETTLE_DEBUG_DIR", tempfile.mkdtemp())
os.environ["PREFLIGHT"] = "0"
os.environ["ID_WORKERS"] = "1"
import numpy as np
from PIL import Image
import pogo_extract as px

fails = []
def check(name, ok, detail=''):
    print(('ok   ' if ok else 'FAIL ') + name + ('' if ok else '  ' + str(detail)[:300]))
    if not ok: fails.append(name)

def guarded(name, fn):
    try:
        fn()
    except Exception as e:  # noqa: BLE001 - on old code a missing helper is a failed check, not a crash
        check(name + ' ran', False, '%s: %s' % (type(e).__name__, e))

TMP = tempfile.mkdtemp()
SEQ = [0]
def save(img, tag):
    SEQ[0] += 1
    p = os.path.join(TMP, '%04d_%s.png' % (SEQ[0], tag))
    img.save(p)
    return p

def frame(w=600, h=1300, seed=0):
    """A synthetic appraisal-like frame: a noisy mid-grey picture with a CP strip (red) and a name/HP strip (blue) where the game puts them."""
    a = np.random.default_rng(seed).integers(60, 110, (h, w, 3), dtype=np.uint8)
    a[:, :, 1] = 200                                    # green everywhere else, so strips are identifiable by colour
    (x0, y0, x1, y1), (u0, v0, u1, v1) = px.APPRAISAL_CP_STRIP, px.APPRAISAL_NAMEHP_STRIP
    a[int(y0 * h):int(y1 * h), int(x0 * w):int(x1 * w)] = (220, 20, 20)
    a[int(v0 * h):int(v1 * h), int(u0 * w):int(u1 * w)] = (20, 20, 220)
    return Image.fromarray(a)

# ---- fake Gemini: records every call, answers per the prompt's schema
CALLS = []
def fake_ocr(paths, prompt=None, **kw):
    CALLS.append(dict(paths=list(paths), prompt=prompt, kw=kw))
    answers = FAKE['answer']
    if '"i"' in (prompt or ''):
        return [dict(i=i, **answers(p, True)) for i, p in enumerate(paths)]
    return [answers(paths[0], False)]
FAKE = dict(answer=lambda p, batch: dict(name='Pikachu', cp=500, hp=60))

def identify(paths, answer=None, env=None):
    CALLS.clear()
    FAKE['answer'] = answer or (lambda p, batch: dict(name='Pikachu', cp=500, hp=60))
    old = px.run_gemini_video_ocr, os.environ.get('POGO_ID_CROPS')
    px.run_gemini_video_ocr = fake_ocr
    if env is not None: os.environ['POGO_ID_CROPS'] = env
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            out = px._identify_frames(paths)
    finally:
        px.run_gemini_video_ocr = old[0]
        if old[1] is None: os.environ.pop('POGO_ID_CROPS', None)
        else: os.environ['POGO_ID_CROPS'] = old[1]
    return out, buf.getvalue()

def size(p):
    with Image.open(p) as im:
        return im.size

def b64len(p):
    return len(px.image_to_base64_jpeg(p))

# ---- C1
def c1():
    f = frame()
    cp = px._id_crop_image(save(f, 'c1'))
    check('C1 a crop image comes back', cp is not None)
    W, H = f.size
    w, h = cp.size
    check('C1 far smaller than the frame (under 40%% of the width, 25%% of the height)', w <= 0.4 * W and h <= 0.25 * H, cp.size)
    a = np.asarray(cp.convert('RGB')).astype(int)
    red = (a[:, :, 0] > 180) & (a[:, :, 1] < 60)
    blue = (a[:, :, 2] > 180) & (a[:, :, 1] < 60)
    ry, by = np.where(red)[0], np.where(blue)[0]
    check('C1 both strips are in the crop', red.sum() > 500 and blue.sum() > 500, (int(red.sum()), int(blue.sum())))
    check('C1 the CP strip is on top, the name/HP strip under it', ry.max() < by.min(), (ry.max(), by.min()))
    check('C1 padded: the strips do not touch the crop edge', ry.min() > 0 and by.max() < h - 1 and np.where(red)[1].min() > 0)
    check('C1 padding is small (strips fill over half of each crop band)', red.sum() > 0.5 * (px.APPRAISAL_CP_STRIP[2] - px.APPRAISAL_CP_STRIP[0]) * (px.APPRAISAL_CP_STRIP[3] - px.APPRAISAL_CP_STRIP[1]) * W * H)
    check('C1 a frame too small to crop gives None', px._id_crop_image(save(Image.new('RGB', (64, 64), (9, 9, 9)), 'tiny')) is None)

# ---- C2/C3/C6/C7
def c2():
    paths = [save(frame(seed=i), 'f%d' % i) for i in range(10)]
    out, log = identify(paths)
    check('C3 one object per path, order kept', len(out) == 10 and all(o and o['name'] == 'Pikachu' and o['cp'] == 500 and o['hp'] == 60 for o in out), out)
    check('C3 batches of APPRAISAL_ID_BATCH_SIZE (8 then 2)', [len(c['paths']) for c in CALLS] == [8, 2], [len(c['paths']) for c in CALLS])
    sent = [p for c in CALLS for p in c['paths']]
    check('C2 no whole frame went up', not set(sent) & set(paths) and len(sent) == 10, sent[:2])
    full = sum(b64len(p) for p in paths)
    crops = sum(b64len(p) for p in sent) if all(os.path.exists(p) for p in sent) else None
    check('C2 crop files are removed after the call (temp dir cleaned)', not any(os.path.exists(p) for p in sent))
    check('C2 batch prompt is the crop prompt', all(c['prompt'] == px.APPRAISAL_ID_CROP_BATCH_PROMPT.format(n=len(c['paths'])) for c in CALLS))
    import re
    m = re.search(r'identification payload: ([\d,]+) base64 chars \(~([\d,]+) tokens\) as whole frames -> ([\d,]+) chars \(~([\d,]+) tokens\)', log)
    check('C6 the log gives chars and tokens before and after', bool(m), log)
    if m:
        bc, bt, ac, at = (int(g.replace(',', '')) for g in m.groups())
        check('C6 before matches the whole frames, after is under 25% of it', abs(bc - full) < 5 and ac < 0.25 * bc, (bc, full, ac))
        check('C6 token estimate falls too', at < bt, (bt, at))
    # same call with whole frames for the contrast
    out2, log2 = identify(paths, env='0')
    sent2 = [p for c in CALLS for p in c['paths']]
    check('C4 POGO_ID_CROPS=0 sends whole frames with the old prompt', sent2 == paths and all(c['prompt'].startswith('These are') and 'separate frames' in c['prompt'] for c in CALLS), sent2[:1])

def c4():
    tiny = [save(Image.new('RGB', (64, 64), (i * 7, 10, 10)), 't%d' % i) for i in range(3)]
    out, log = identify(tiny)
    sent = [p for c in CALLS for p in c['paths']]
    check('C4 tiny frames are sent whole', sent == tiny, sent)
    check('C4 with the full-frame batch prompt', CALLS and CALLS[0]['prompt'] == px.APPRAISAL_ID_BATCH_PROMPT.format(n=3), CALLS[0]['prompt'][:80] if CALLS else None)
    check('C4 and still read', all(out), out)
    mixed = [save(frame(seed=1), 'm0'), tiny[0], save(frame(seed=2), 'm2')]
    out, log = identify(mixed)
    check('C4 a mixed list keeps its order: 3 reads', len(out) == 3 and all(out), out)
    kinds = [(c['prompt'].startswith('These are') and 'sightings' in c['prompt'], len(c['paths'])) for c in CALLS]
    check('C4 crops batched together, the tiny frame sent whole on its own', kinds == [(True, 2), (False, 1)], kinds)

# ---- C5
def c5():
    paths = [save(frame(seed=i), 'r%d' % i) for i in range(3)]
    def answer(p, batch):
        if p in paths:                                   # a whole frame: a proper read
            return dict(name='Pikachu', cp=777, hp=70)
        return dict(name='Pikachu', cp=None, hp=60) if 'c00001' in p else dict(name='Pikachu', cp=500, hp=60)
    out, log = identify(paths, answer)
    check('C5 the sighting with an unusable crop read was re-read from its whole frame', out[1] and out[1]['cp'] == 777, out)
    check('C5 the usable crop reads are untouched', out[0]['cp'] == 500 and out[2]['cp'] == 500, out)
    whole = [c for c in CALLS if c['paths'] == [paths[1]]]
    check('C5 the retry is a single call on the original frame with the single-frame prompt', len(whole) == 1 and whole[0]['prompt'] == px.APPRAISAL_ID_PROMPT, [c['paths'] for c in CALLS])
    check('C5 the log says how many crop reads were unusable', '1 crop reads unusable' in log, log)
    def bad(p, batch):
        return dict(name='Pikachu', cp=None, hp=60)
    out, log = identify(paths[:1] * 1, bad)
    check('C5 a retry that is unusable too leaves a read (not None), the pipeline then skips it', out[0] is not None and out[0]['cp'] is None, out)

def c7():
    for pr in (px.APPRAISAL_ID_CROP_BATCH_PROMPT.format(n=2), px.APPRAISAL_ID_CROP_PROMPT):
        low = pr.lower()
        check('C7 the prompt tells the model what each crop is', 'top crop' in low and 'bottom crop' in low and 'cp' in low and 'hp' in low, pr[:200])
        check('C7 the schema keys are there', '"name"' in pr and '"cp"' in pr and '"hp"' in pr)
    check('C7 the batch prompt asks for the index', '"i"' in px.APPRAISAL_ID_CROP_BATCH_PROMPT)

# ---- card helpers
def card_image(left, right, w=300, h=650, seed=0, top=0.30, bottom=0.75, grad=(30, 90), sliver=None, top_r=None):
    """A gradient background (luma grad[0]..grad[1] top to bottom, plus noise) with a white card left..right from `top`h to `bottom`h.
    `sliver` = (x0, x1, y0, y1) fractions painted light (a neighbouring card's edge); `top_r` = a different top for the right 8% of the card."""
    rng = np.random.default_rng(seed)
    g = np.linspace(grad[0], grad[1], h)[:, None] + rng.integers(0, 12, (h, w))
    a = np.clip(g, 0, 255).astype(np.uint8)
    if left is not None:
        xa, xb = max(0, int(round(left * w))), min(w, int(round(right * w)))
        a[int(h * top):int(h * bottom), xa:xb] = 235
        if top_r is not None:
            a[int(h * top):int(h * top_r), int(round(0.89 * w)):xb] = g[int(h * top):int(h * top_r), int(round(0.89 * w)):xb].astype(np.uint8)
        a[int(h * 0.42):int(h * 0.47), int(w * 0.30):int(w * 0.60)] = 70      # name text: contents differ per Pokemon
    if sliver:
        x0, x1, y0, y1 = sliver
        a[int(h * y0):int(h * y1), int(w * x0):int(w * x1)] = 235
    return Image.fromarray(a)

def e1():
    for w, h in ((300, 650), (603, 1311), (1206, 2622)):
        im = card_image(0.026, 0.970, w, h)
        check('E1 resting card on a gradient, %dx%d: band check True' % (w, h), px._card_edge_bands(im) is True)
        check('E1 combined test at rest, %dx%d' % (w, h), px._card_at_rest(im))
    check('E1 a bright gradient background (up to luma 120) still rests', px._card_at_rest(card_image(0.026, 0.970, grad=(70, 120))))
    check('E1 card contents do not matter (no name text, other seed)', px._card_at_rest(card_image(0.027, 0.969, seed=5)))
    check('E1 mid-swipe (0.19..1.0) is moving', not px._card_at_rest(card_image(0.19, 1.0)))
    check('E1 mid-swipe band check never says True', px._card_edge_bands(card_image(0.19, 1.0)) is not True)

def sliver_card(side='L', seed=0):
    """A resting card plus a neighbouring card's edge in the outer band, on the rows around (but not on) the two single-row probes 0.36 and 0.40."""
    x = (0.0, 0.012) if side == 'L' else (0.99, 1.0)
    im = card_image(0.026, 0.970, seed=seed, sliver=(x[0], x[1], 0.365, 0.395))
    a = np.asarray(im).copy()
    h, w = a.shape
    a[int(h * 0.405):int(h * 0.44), int(w * x[0]):int(w * x[1])] = 235
    return Image.fromarray(a)

def e2():
    check('E2 (setup) the two-row probes alone call it at rest', px._card_at_rest_rows(sliver_card()) is True if hasattr(px, '_card_at_rest_rows') else True)
    check('E2 the combined test says moving (old code: at rest)', not px._card_at_rest(sliver_card()))
    check('E2 same on another background', not px._card_at_rest(sliver_card(seed=1)))
    check('E2 a sliver at the right edge too', not px._card_at_rest(sliver_card('R')))
    check('E2 without the sliver it rests', px._card_at_rest(card_image(0.026, 0.970)))

def e3():
    im = card_image(0.026, 0.970, top_r=0.355)      # the right corner's top edge 5.5% of the height lower than the left corner's
    check('E3 corners at different heights: not at rest (old code: at rest)', not px._card_at_rest(im))
    check('E3 equal corners rest', px._card_at_rest(card_image(0.026, 0.970)))

def e4():
    im = card_image(None, None)
    check('E4 no card: band check cannot tell', px._card_edge_bands(im) is None, px._card_edge_bands(im))
    check('E4 no card: not at rest', not px._card_at_rest(im))

# ---- P1 pipeline
IVS = (10, 14, 14)
def run_pipeline(images):
    paths = [save(im, 'p%d' % i) for i, im in enumerate(images)]
    sent = []
    def fake_measure(fs):
        return [dict(atk=IVS[0], **{'def': IVS[1]}, sta=IVS[2], raw=list(IVS), maxDrift=0.0, rawSegment=list(IVS), confidence='high',
                     bands=dict(x0=30, width=240, barYs=[500, 530, 560]), candidates=[[IVS[0]], [IVS[1]], [IVS[2]]], method='warm') for _ in fs]
    def fake_identify(ps):
        sent.append(list(ps))
        return [dict(name='Turtwig', cp=648, hp=95) for _ in ps]
    old = px._measure_all, px._identify_frames
    px._measure_all, px._identify_frames = fake_measure, fake_identify
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            items = px.run_appraisal_pipeline(paths)
    finally:
        px._measure_all, px._identify_frames = old
    return items, sent, paths

def p1():
    fake_rest = lambda s: sliver_card(seed=s)   # looks at rest to the probes, is mid-swipe
    true_rest = lambda s: card_image(0.026, 0.970, seed=s)
    imgs = [card_image(0.19, 1.0, seed=1), card_image(0.19, 1.0, seed=2), fake_rest(3), card_image(0.19, 1.0, seed=4), true_rest(5)]
    items, sent, ps = run_pipeline(imgs)
    check('P1 the identifier got the true at-rest frame only', sent and sent[0] == [ps[4]], sent)
    check('P1 the look-alike middle frame was never sent', all(ps[2] not in s for s in sent), sent)
    check('P1 no cardMoving flag (a frame was at rest)', items and not items[0].get('cardMoving'), items)

for name, fn in (('C1', c1), ('C2', c2), ('C4', c4), ('C5', c5), ('C7', c7), ('E1', e1), ('E2', e2), ('E3', e3), ('E4', e4), ('P1', p1)):
    guarded(name, fn)
print('%d checks failed: %s' % (len(fails), ', '.join(fails)) if fails else 'all checks passed')
sys.exit(1 if fails else 0)
