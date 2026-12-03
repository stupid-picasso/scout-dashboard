#!/usr/bin/env python3
"""test_scene_fallback.py - the scene-detect fallback of pogo_extract.extract_frames, offline (ffmpeg, ffprobe and the dedup are stubs).

A screen recording of someone scrolling a list has almost no hard cuts, so the scene filter returns anything from 0 to a handful of frames
however long the video is. The fixed-fps fallback used to fire only at exactly 0 frames: a 464 MB video gave 2 frames and 4 Pokemon. Now the
scene pass is trusted only when it found at least one frame per 4 seconds of video (never fewer than 10).
"""
import os, sys, tempfile
from pathlib import Path

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.environ["GEMINI_API_KEY_1"] = "keyAAAAAA111"
os.environ.setdefault("POGO_DEBUG_DIR", tempfile.mkdtemp())
os.environ["PREFLIGHT"] = "0"
import pogo_extract as px

fails = []
def check(name, ok, detail=''):
    print(('ok   ' if ok else 'FAIL ') + name + ('' if ok else '  ' + str(detail)))
    if not ok: fails.append(name)

def run(scene_frames, duration):
    """Run extract_frames with a stubbed ffmpeg that yields `scene_frames` frames for the scene pass and 500 for fixed fps."""
    calls = []
    def fake_extract(video, outdir, vf, vfr_mode=False):
        calls.append(vf)
        n = scene_frames if 'select=gt(scene' in vf else 500
        return [Path('f%04d.png' % i) for i in range(n)]
    saved = (px._run_ffmpeg_extract, px._probe_colour, px._probe_duration, px.dedupe_similar_frames, px._warn_if_crushed)
    px._run_ffmpeg_extract = fake_extract
    px._probe_colour = lambda v: []
    px._probe_duration = lambda v: duration
    px.dedupe_similar_frames = lambda frames, *a, **k: frames
    px._warn_if_crushed = lambda frames: None
    try:
        with tempfile.TemporaryDirectory() as d:
            out = px.extract_frames('clip.mp4', d, fps=6, scene_detect=True, scene_threshold=0.3)
    finally:
        (px._run_ffmpeg_extract, px._probe_colour, px._probe_duration, px.dedupe_similar_frames, px._warn_if_crushed) = saved
    return len(out), any('select=gt(scene' in c for c in calls), any(c.startswith('fps=') for c in calls)

# (a) the real failure: 2 scene frames in a 400-second video
n, scene, fixed = run(2, 400)
check('a: 2 scene frames in a 400 s video fall back to fixed fps', fixed and n == 500, (n, scene, fixed))
# (b) 0 frames still falls back
n, scene, fixed = run(0, 400)
check('b: 0 scene frames fall back to fixed fps', fixed and n == 500, (n, scene, fixed))
# (c) enough frames: the scene path stays
n, scene, fixed = run(120, 400)
check('c: 120 scene frames in a 400 s video keep the scene path', n == 120 and not fixed, (n, scene, fixed))
check('c2: exactly the minimum (100 for 400 s) keeps the scene path', run(100, 400)[0] == 100 and not run(100, 400)[2])
check('c3: one below the minimum (99) falls back', run(99, 400)[2])
# (d) duration unknown: only the floor of 10 applies
check('d: unknown duration, 2 frames falls back', run(2, None)[2])
check('d2: unknown duration, 30 frames keeps the scene path', run(30, None)[0] == 30 and not run(30, None)[2])
# (e) a short video: the floor of 10 decides
check('e: 20 s video with 10 frames keeps the scene path', run(10, 20)[0] == 10 and not run(10, 20)[2])
check('e2: 20 s video with 9 frames falls back', run(9, 20)[2])
# helpers
check('needed: 400 s -> 100', px._scene_frames_needed(400) == 100)
check('needed: 20 s -> floor 10', px._scene_frames_needed(20) == 10)
check('needed: unknown -> floor 10', px._scene_frames_needed(None) == 10)
check('constants', px.SCENE_MIN_FRAMES == 10 and px.SCENE_SECONDS_PER_FRAME == 4)
print('%d failed' % len(fails))
sys.exit(1 if fails else 0)
