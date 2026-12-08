#!/usr/bin/env python3
"""test_appraisal_nodedup.py - the IV (appraisal) path must NOT run the near-duplicate dedup: the settled-frame read needs 3+ consecutive
identical still frames per sighting, and the dedup collapses exactly those to one. SYNTHETIC frames; ffmpeg, the bar measurement and Gemini are stubbed.
  N1 main() --appraisal calls extract_frames with dedupe_threshold=0 (and native=True), and logs that the dedup was skipped
  N2 extract_frames(dedupe_threshold=0) keeps a group of identical frames; the default threshold collapses them (why the old call broke settling)
  N3 end to end (stub ffmpeg -> real extract_frames -> pipeline): the sightings settle, and Gemini still gets one frame per sighting
USAGE: python3 scripts/test_appraisal_nodedup.py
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

def save(arr, tag):
    SEQ[0] += 1
    p = os.path.join(TMP, '%04d_%s.png' % (SEQ[0], tag))
    Image.fromarray(arr).save(p)
    return p

def screen(seed):
    return np.random.default_rng(seed).integers(40, 215, (160, 90), dtype=np.uint8)

N_SIGHT, N_STILL = 5, 6
def video_frames():
    """What ffmpeg would extract: per sighting N_STILL identical frames, then a blank frame with no bars."""
    out = []
    for s in range(N_SIGHT):
        base = screen(100 + s)
        out += [save(base.copy(), 'S') for _ in range(N_STILL)]
        out.append(save(np.zeros((160, 90), dtype=np.uint8), 'gap'))
    return out

@contextlib.contextmanager
def stub_ffmpeg():
    saved = (px._run_ffmpeg_extract, px._probe_colour, px._probe_duration, px._warn_if_crushed)
    px._run_ffmpeg_extract = lambda *a, **k: video_frames()
    px._probe_colour, px._probe_duration, px._warn_if_crushed = (lambda v: []), (lambda v: 60.0), (lambda f: None)
    try:
        yield
    finally:
        (px._run_ffmpeg_extract, px._probe_colour, px._probe_duration, px._warn_if_crushed) = saved

def n1():
    seen = {}
    def fake_extract(video, tmpdir, fps, sd, st, **kw):
        seen.update(kw); return []          # no frames -> main() exits before the pipeline
    old = px.extract_frames, px.get_gemini_keys, sys.argv
    px.extract_frames, px.get_gemini_keys = fake_extract, (lambda: [])
    sys.argv = ['pogo_extract.py', '--appraisal', 'fake.mp4']
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            try: px.main()
            except SystemExit: pass
    finally:
        px.extract_frames, px.get_gemini_keys, sys.argv = old
    check('N1 appraisal calls extract_frames with dedupe_threshold=0', seen.get('dedupe_threshold') == 0, seen)
    check('N1 ... and still at native resolution', seen.get('native') is True, seen)
    check('N1 the log says the dedup was skipped', '[Extract] near-duplicate dedup skipped (appraisal: still frames are needed for the settle test)' in buf.getvalue(), buf.getvalue())

def n2():
    with stub_ffmpeg(), contextlib.redirect_stdout(io.StringIO()):
        raw = len(video_frames())
        kept0 = px.extract_frames('v.mp4', TMP, 6, False, 0.3, native=True, dedupe_threshold=0)
        kept_default = px.extract_frames('v.mp4', TMP, 6, False, 0.3, native=True)
    check('N2 threshold 0 keeps every frame', len(kept0) == raw, (len(kept0), raw))
    check('N2 the default threshold collapses the still groups (the bug)', len(kept_default) < raw, (len(kept_default), raw))

def n3():
    calls, owner = [], {}
    def fake_measure(fs):
        out = []
        for p in fs:
            if p.endswith('_gap.png') or p not in owner:
                out.append(None); continue
            iv = (10 + owner[p], 14, 14)
            out.append(dict(atk=iv[0], **{'def': iv[1]}, sta=iv[2], raw=list(iv), maxDrift=0.0, rawSegment=list(iv), confidence='high',
                            bands=dict(x0=9, width=72, barYs=[99, 112, 125]), candidates=[[iv[0]], [iv[1]], [iv[2]]], method='warm'))
        return out
    def fake_identify(paths):
        calls.append(list(paths))
        return [dict(name='Turtwig', cp=640 + 2 * owner.get(q, 0), hp=95) for q in paths]
    for mode, kw in (('no dedup', dict(dedupe_threshold=0)), ('old default dedup', {})):
        SEQ[0] += 1000
        calls.clear(); owner.clear()
        with stub_ffmpeg(), contextlib.redirect_stdout(io.StringIO()):
            frames = px.extract_frames('v.mp4', TMP, 6, False, 0.3, native=True, **kw)
        # which sighting a frame belongs to: its screen seed is recoverable from the pixels
        refs = [np.asarray(Image.open(save(screen(100 + s), 'ref'))) for s in range(N_SIGHT)]
        for p in frames:
            a = np.asarray(Image.open(p))
            for s, r in enumerate(refs):
                if a.shape == r.shape and (a == r).all(): owner[p] = s
        old = px._measure_all, px._identify_frames
        px._measure_all, px._identify_frames = fake_measure, fake_identify
        buf = io.StringIO()
        try:
            with contextlib.redirect_stdout(buf):
                items = px.run_appraisal_pipeline(frames)
        finally:
            px._measure_all, px._identify_frames = old
        log = buf.getvalue()
        if mode == 'no dedup':
            check('N3 all %d sightings settle (none fall back to the middle frame)' % N_SIGHT, ('%d sightings: %d read from a settled frame' % (N_SIGHT, N_SIGHT)) in log, log)
            check('N3 Gemini got ONE frame per sighting (not every frame)', len(calls) >= 1 and sum(len(c) for c in calls[:1]) == N_SIGHT, [len(c) for c in calls])
            check('N3 %d items out' % N_SIGHT, len(items) == N_SIGHT, len(items))
            check('N3 frames sent to Gemini (reads + re-reads) stay well under the frames measured', sum(len(c) for c in calls) < N_SIGHT * N_STILL, (sum(len(c) for c in calls), N_SIGHT * N_STILL))
        else:
            check('N3 with the old default dedup none settle (the bug this guards)', ('%d sightings: 0 read from a settled frame' % N_SIGHT) in log, log)

n1(); n2(); n3()
print()
print('FAILED: ' + ', '.join(fails) if fails else 'all passed')
sys.exit(1 if fails else 0)
