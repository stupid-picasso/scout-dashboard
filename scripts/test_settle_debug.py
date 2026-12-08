#!/usr/bin/env python3
"""test_settle_debug.py - the IV pipeline writes ONE annotated image of the regions the settle check watches, on SYNTHETIC frames.
No Gemini, no ffmpeg: the bar measurement and the identifier are stubbed (as in test_iv_settled.py).
  D1 an IV run writes regions.png, <= 900 px wide, PNG, under 300 KB
  D2 the three rectangles are drawn (bar band red, CP strip green, name/HP strip blue): pixel colours on each top edge
  D3 the [Settled] log line carries the frame size and the three rectangles in pixels
  D4 a run with no still run also writes the fallback image (regions_fallback.png), the settled one keeps its own
  D5 a directory that cannot be created/written does not raise, is logged, and the items returned are the same
USAGE: python3 scripts/test_settle_debug.py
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
W, H = 1080, 1920
BANDS = dict(x0=100, width=880, barYs=[1300, 1400, 1500])
SEQ = [0]

def save(arr, tag):
    SEQ[0] += 1
    p = os.path.join(TMP, '%04d_%s.png' % (SEQ[0], tag))
    Image.fromarray(arr).save(p)
    return p

def grey():
    return np.full((H, W), 128, dtype=np.uint8)

def still(n):
    return [save(grey(), 'still') for _ in range(n)]

def moving(n):
    return [save(np.random.default_rng(SEQ[0] + i).integers(0, 255, (H, W), dtype=np.uint8), 'mov') for i in range(n)]

def run(seqs, out_dir):
    frames, owner = [], {}
    for si, seq in enumerate(seqs):
        for p in seq:
            frames.append(p); owner[p] = si
        frames.append(save(np.zeros((H, W), dtype=np.uint8), 'gap'))
    def fake_measure(fs):
        return [dict(atk=10, **{'def': 14}, sta=14, raw=[10, 14, 14], maxDrift=0.0, rawSegment=[10, 14, 14], confidence='high',
                     bands=BANDS, candidates=[[10], [14], [14]], method='warm') if p in owner else None for p in fs]
    def fake_identify(paths):
        return [dict(name='Turtwig', cp=648, hp=95) for _ in paths]
    old = px._measure_all, px._identify_frames, getattr(px, 'SETTLE_DEBUG_DIR', None)
    px._measure_all, px._identify_frames = fake_measure, fake_identify
    px.SETTLE_DEBUG_DIR = out_dir
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            items = px.run_appraisal_pipeline(frames)
    finally:
        px._measure_all, px._identify_frames = old[0], old[1]
        if old[2] is None:
            try: del px.SETTLE_DEBUG_DIR
            except AttributeError: pass
        else:
            px.SETTLE_DEBUG_DIR = old[2]
    return items, buf.getvalue()

def near(px_, col, tol=2):
    return all(abs(int(a) - int(b)) <= tol for a, b in zip(px_[:3], col))

def d1_d2_d3():
    out = os.path.join(tempfile.mkdtemp(), 'debug_settle')
    items, log = run([still(5)], out)
    f = os.path.join(out, 'regions.png')
    check('D1 regions.png written', os.path.isfile(f), os.listdir(out) if os.path.isdir(out) else 'no dir')
    line = [l for l in log.splitlines() if l.startswith('[Settled]') and ('%dx%d' % (W, H)) in l]
    exp = dict(cp=(270, 57, 810, 307), namehp=(108, 864, 972, 1190), bars=(100, 1280, 980, 1576))   # the current strip guesses, in px
    check('D3 the [Settled] line names the frame size', bool(line), log[-300:])
    check('D3 ... and the three rectangles in pixels', bool(line) and all(('%s=%s' % (k, v)) in line[0] for k, v in exp.items()), line)
    if not os.path.isfile(f):
        check('D2 rectangles drawn (needs the image)', False, 'no image')
        return
    im = Image.open(f)
    check('D1 PNG, <= 900 px wide, aspect kept', im.format == 'PNG' and im.size[0] <= 900 and abs(im.size[0] / im.size[1] - W / H) < 0.01, (im.format, im.size))
    check('D1 well under 300 KB', os.path.getsize(f) < 300_000, os.path.getsize(f))
    rgb, sc = im.convert('RGB'), im.size[0] / float(W)
    named = dict(px._appraisal_named_boxes(dict(bands=BANDS), W, H)) if hasattr(px, '_appraisal_named_boxes') else {}
    want = dict(bars=(255, 0, 0), cp=(0, 255, 0), namehp=(0, 128, 255))
    for k, col in want.items():
        x0, y0, x1, y1 = named[k]
        got = rgb.getpixel((int((x0 + 0.75 * (x1 - x0)) * sc), int(y0 * sc) + 1))
        check('D2 %s rectangle top edge is drawn in its colour %s' % (k, col), near(got, col), got)
        inside = rgb.getpixel((int((x0 + 0.75 * (x1 - x0)) * sc), int(y0 * sc) + 12))
        check('D2 %s: inside the rectangle is the plain frame, not filled' % k, near(inside, (128, 128, 128), 6), inside)
    check('D1 the items are still read', len(items) == 1 and items[0].get('cp') == 648, items)

def d4():
    out = os.path.join(tempfile.mkdtemp(), 'debug_settle')
    items, log = run([still(5), moving(5)], out)
    check('D4 settled image kept as regions.png', os.path.isfile(os.path.join(out, 'regions.png')), os.listdir(out) if os.path.isdir(out) else 'no dir')
    check('D4 fallback sighting gets regions_fallback.png', os.path.isfile(os.path.join(out, 'regions_fallback.png')), os.listdir(out) if os.path.isdir(out) else 'no dir')

def d5():
    base = tempfile.mkdtemp()
    blocker = os.path.join(base, 'file')
    open(blocker, 'w').write('x')
    ref, _ = run([still(5)], os.path.join(base, 'ok'))
    try:
        items, log = run([still(5)], os.path.join(blocker, 'debug_settle'))   # a path under a plain file: cannot be created, even as root
        raised = None
    except Exception as exc:  # noqa: BLE001
        items, log, raised = [], '', exc
    check('D5 a write failure does not raise', raised is None, raised)
    check('D5 the failure is logged and the run goes on', 'debug image not written' in log, log[-300:])
    check('D5 the returned items are unchanged', items == ref and len(items) == 1, (items, ref))

d1_d2_d3(); d4(); d5()
print('\n%s' % ('ALL OK' if not fails else 'FAILED: ' + ', '.join(fails)))
sys.exit(1 if fails else 0)
