#!/usr/bin/env python3
"""test_iv_settled.py - the IV (appraisal) pipeline reads each Pokemon from the END of its settled run (picture still, spread unchanged), on
SYNTHETIC frames (noise screens; an animating bar block; a moving sprite). No Gemini, no ffmpeg: the bar measurement and the identifier are stubbed.
  S1 bars still filling in, then a still screen: the reference frame is a still one (drift 0), not the middle of the group
  S2 a sprite covering the CP in the middle frame: the clean settled frame is read, nothing to repair
  S3 a settled frame that still reads an impossible CP: the re-read frames offered are settled ones, and the vote fixes it
  S4 a recording with no stop: the middle frame as before (fallback), and the log says so
  S5 request numbers on a 24-sighting synthetic run: extra frames sent stay within 10% of the one-read-per-sighting baseline
  S7 the model area never stops moving but bars and text are still: settled (whole-frame stillness finds nothing)
  S8 the sprite over the CP strip for the whole sighting: fallback
  S6 a CP that fits the game but not the measured IVs is re-read from settled frames too (and kept ivSuspect when nothing fits)
USAGE: python3 scripts/test_iv_settled.py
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
SEQ = [0]

def screen(seed):
    return np.random.default_rng(seed).integers(40, 215, (160, 90), dtype=np.uint8)

def save(arr, tag):
    SEQ[0] += 1
    p = os.path.join(TMP, '%04d_%s.png' % (SEQ[0], tag))
    Image.fromarray(arr).save(p)
    return p

def sighting(seed, n_anim=0, n_sprite=0, n_still=4, tag='s', model=False):
    """Frames of one Pokemon on a 90x160 screen: bars filling in (the bar band changes), a sprite moving over the CP strip, then a still screen.
    model=True: the Pokemon model area (between the CP and name strips) shows new noise on EVERY frame, as the idle animation does.
    Returns [(path, kind)] with kind in anim/sprite/still."""
    base, out = screen(seed), []
    def put(a, kind, t):
        if model:
            SEQ[0] += 1
            a[40:70, :] = np.random.default_rng(SEQ[0] * 7919).integers(0, 255, (30, 90), dtype=np.uint8)
        out.append((save(a, tag + t), kind))
    for i in range(n_anim):
        a = base.copy(); a[100:128, 10:80] = (30 + 40 * (i + 1)) % 256
        put(a, 'anim', 'A')
    for i in range(n_sprite):
        a = base.copy(); c = 20 + 9 * i; a[6:22, c:c + 14] = 255 if i % 2 else 0
        put(a, 'sprite', 'P')
    for _ in range(n_still):
        put(base.copy(), 'still', 'S')
    return out

def moving(seed, n, tag='m'):
    """A recording that never stops: every frame is a different screen."""
    return [(save(screen(seed * 1000 + i), tag + 'M'), 'moving') for i in range(n)]

def run(seqs, reads, other=None):
    """run_appraisal_pipeline over the sightings (frames separated by a blank 'no bars' frame). `reads(path, kind, sighting)` is the
    identifier's answer per frame. Returns (items, identify_calls, log)."""
    frames, kinds, owner = [], {}, {}
    for si, seq in enumerate(seqs):
        for p, k in seq:
            frames.append(p); kinds[p] = k; owner[p] = si
        frames.append(save(np.zeros((160, 90), dtype=np.uint8), 'gap'))
    calls = []
    def fake_measure(fs):
        out = []
        for p in fs:
            if p not in kinds:
                out.append(None); continue
            iv = IVS[owner[p]]
            out.append(dict(atk=iv[0], **{'def': iv[1]}, sta=iv[2], raw=list(iv), maxDrift=0.30 if kinds[p] == 'anim' else 0.0,
                            rawSegment=list(iv), confidence='high', bands=dict(x0=9, width=72, barYs=[99, 112, 125]), candidates=[[iv[0]], [iv[1]], [iv[2]]], method='warm'))
        return out
    def fake_identify(paths):
        calls.append(list(paths))
        return [dict(reads(p, kinds.get(p), owner.get(p))) for p in paths]
    old = px._measure_all, px._identify_frames
    px._measure_all, px._identify_frames = fake_measure, fake_identify
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            items = px.run_appraisal_pipeline(frames)
    finally:
        px._measure_all, px._identify_frames = old
    return items, calls, buf.getvalue(), kinds

IVS = {}

def s1():
    IVS.clear(); IVS[0] = (10, 14, 14)
    seq = sighting(1, n_anim=6, n_still=4)          # 10 frames: the old middle frame (index 5) is still animating
    items, calls, log, kinds = run([seq], lambda p, k, s: dict(name='Turtwig', cp=648, hp=95))
    it = items[0] if items else {}
    check('S1 one sighting out', len(items) == 1, items)
    check('S1 the reference frame is a settled one, not mid-animation', len(calls) and kinds.get(calls[0][0]) == 'still', [kinds.get(p) for p in calls[0]] if calls else calls)
    check('S1 the IVs are those of the settled frame (drift 0, not the animating 0.30)', it.get('barDrift') == 0.0, it.get('barDrift'))

def s2():
    IVS.clear(); IVS[0] = (10, 14, 14)
    seq = sighting(2, n_sprite=6, n_still=4)        # the middle frame (5) has the sprite over the CP
    def reads(p, k, s):
        return dict(name='Turtwig', cp=64 if k == 'sprite' else 648, hp=95)
    items, calls, log, kinds = run([seq], reads)
    it = items[0] if items else {}
    check('S2 the clean frame is read: CP 648', it.get('cp') == 648, it)
    check('S2 nothing had to be repaired (no cpFixed/cpSuspect)', not it.get('cpFixed') and not it.get('cpSuspect') and not it.get('cpRead'), it)
    check('S2 one request for the one sighting', len(calls) == 1 and len(calls[0]) == 1, calls)

def s3():
    IVS.clear(); IVS[0] = (10, 14, 14)
    seq = sighting(3, n_sprite=4, n_still=4)
    still = [p for p, k in seq if k == 'still']
    # every frame but the second-to-last settled one reads a truncated CP; the vote needs a settled frame
    good = still[-2]
    def reads(p, k, s):
        return dict(name='Turtwig', cp=648 if p == good else 64, hp=95)
    items, calls, log, kinds = run([seq], reads)
    it = items[0] if items else {}
    check('S3 the re-read offered only settled frames', len(calls) == 2 and all(kinds.get(p) == 'still' for p in calls[1]) and 1 <= len(calls[1]) <= 2, calls)
    check('S3 the vote fixed the CP to 648 (cpFixed, by the re-read not the digit repair)', it.get('cp') == 648 and it.get('cpFixed') is True and 'cpRead' not in it, it)
    check('S3 the log counts the re-read and the fix', '1 needed a re-read' in log and '1 fixed' in log, log)

def s4():
    IVS.clear(); IVS[0] = (10, 14, 14)
    seq = moving(4, 9)
    items, calls, log, kinds = run([seq], lambda p, k, s: dict(name='Turtwig', cp=648, hp=95))
    check('S4 fallback: the middle frame is read', len(calls) == 1 and calls[0] == [seq[4][0]], calls)
    check('S4 the log reports the fallback', '0 read from a settled frame, 1 fell back' in log, log)
    check('S4 the sighting is still written', len(items) == 1 and items[0].get('cp') == 648, items)

def s5():
    n = 24
    NOSTOP = {3, 11, 19}
    IVS.clear()
    seqs = []
    for i in range(n):
        IVS[i] = (i % 16, (i * 5) % 16, (i * 7) % 16)
        seqs.append(moving(100 + i, 8, tag='q%d' % i) if i in NOSTOP else sighting(100 + i, n_anim=3, n_sprite=2, n_still=4, tag='q%d' % i, model=(i % 2 == 0)))
    IVS[5] = (10, 14, 14)
    last_still = [p for p, k in seqs[7] if k == 'still'][-1]   # sighting 7: the reference frame itself reads a truncated CP
    good = {i: sorted(px._cp_hp_options('Pidgey', [IVS[i]]))[10 + i] for i in range(n) if i != 5}
    def reads(p, k, s):
        if s == 5:
            return dict(name='Turtwig', cp=64 if k != 'still' else 648, hp=95)   # one sighting whose non-settled frames are truncated
        cp, hp = good[s]
        return dict(name='Pidgey', cp=int(str(cp)[:-1]) if p == last_still else cp, hp=hp)
    items, calls, log, kinds = run(seqs, reads)
    base = len(calls[0]) if calls else 0
    extra = sum(len(c) for c in calls[1:])
    print('     request numbers: %d sightings, %d frames sent for the first read, %d extra frames for re-reads (%.1f%%)' % (n, base, extra, 100.0 * extra / max(base, 1)))
    check('S5 one first-read frame per sighting', base == n, base)
    check('S5 extra frames within 10 percent of the baseline', extra <= 0.10 * base, (extra, base))
    nset = sum(1 for p in calls[0] if kinds.get(p) == 'still')
    print('     paths: %d sightings read from a settled frame, %d fell back (no-stop recordings), model moving on half of them' % (nset, n - nset))
    check('S5 every sighting with a stop is read from a settled frame, the no-stop ones fall back', nset == n - len(NOSTOP) and '%d read from a settled frame, %d fell back' % (n - len(NOSTOP), len(NOSTOP)) in log, (nset, log[-400:]))

def s7():
    IVS.clear(); IVS[0] = (10, 14, 14)
    seq = sighting(7, n_anim=6, n_still=4, model=True)
    whole = px.settled_runs([p for p, k in seq])
    check('S7 whole-frame stillness finds no run (the model keeps moving)', not whole, [len(r) for r in whole])
    items, calls, log, kinds = run([seq], lambda p, k, s: dict(name='Turtwig', cp=648, hp=95))
    check('S7 the reference is a settled frame despite the moving model', len(calls) == 1 and kinds.get(calls[0][0]) == 'still', [kinds.get(p) for p in calls[0]])
    check('S7 counted as settled', '1 read from a settled frame, 0 fell back' in log, log)

def s8():
    IVS.clear(); IVS[0] = (10, 14, 14)
    seq = sighting(8, n_sprite=8, n_still=0, model=True)
    items, calls, log, kinds = run([seq], lambda p, k, s: dict(name='Turtwig', cp=648, hp=95))
    check('S8 sprite over the CP strip the whole time: middle frame, fallback', len(calls) == 1 and calls[0] == [seq[4][0]] and '0 read from a settled frame, 1 fell back' in log, (calls, log))
    # two clear frames only (below APPRAISAL_SETTLE_MIN) after the sprite: also fallback
    seq = sighting(9, n_sprite=6, n_still=2)
    items, calls, log, kinds = run([seq], lambda p, k, s: dict(name='Turtwig', cp=648, hp=95))
    check('S8 fewer clear frames than the minimum run: fallback', '1 fell back' in log, log)

def s6():
    IVS.clear(); IVS[0] = (10, 13, 10)
    opts = px._cp_hp_options('Zapdos', [(10, 13, 10)])
    good = [c for c, h in opts if h == 129 and c == 1945]
    # a CP the game allows for this HP with other IVs but not with these
    alt = [c for c in range(1800, 2200) if px._cp_hp_possible('Zapdos', c, 129) and (c, 129) not in opts]
    if not good or not alt:
        check('S6 fixture CPs found', False, (good, alt[:3])); return
    seq = sighting(6, n_sprite=2, n_still=4)
    still = [p for p, k in seq if k == 'still']
    reads = lambda p, k, s: dict(name='Zapdos', cp=alt[0] if p != still[-2] else 1945, hp=129)
    items, calls, log, kinds = run([seq], reads)
    it = items[0] if items else {}
    check('S6 the conflicting CP is re-read from a settled frame and fixed', it.get('cp') == 1945 and it.get('cpFixed') is True and not it.get('ivSuspect')
          and len(calls) == 2 and all(kinds.get(p) == 'still' for p in calls[1]), (it, calls))
    items, calls, log, kinds = run([seq], lambda p, k, s: dict(name='Zapdos', cp=alt[0], hp=129))
    check('S6 nothing fits on any frame: kept, ivSuspect', items and items[0].get('cp') == alt[0] and items[0].get('ivSuspect') is True, items)

for name, fn in (('S1', s1), ('S2', s2), ('S3', s3), ('S4', s4), ('S5', s5), ('S6', s6), ('S7', s7), ('S8', s8)):
    try:
        fn()
    except Exception as e:
        import traceback; traceback.print_exc()
        check(name + ' ran without error', False, repr(e))
print('%d checks failed: %s' % (len(fails), ', '.join(fails)) if fails else 'all checks passed')
sys.exit(1 if fails else 0)
