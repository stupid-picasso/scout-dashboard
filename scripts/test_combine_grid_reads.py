#!/usr/bin/env python3
"""scripts/combine_grid_reads.py: merge of several --grid recordings into one data/grid_import.json. Link order, a Pokemon seen in
two recordings counted once (same key as the app's gridMerge: accent/case/punctuation-insensitive name + CP), real repeats inside
one recording kept, partial overlaps extended at either end, a frame that lines up nowhere kept as its own stretch, missing /
unreadable / frameless parts skipped, always a clean file in the layout pogo_extract.write_grid_import writes.
USAGE: python3 scripts/test_combine_grid_reads.py
"""
import json, os, subprocess, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPT = os.path.join(ROOT, 'scripts', 'combine_grid_reads.py')
fails = []


def check(name, ok, detail=''):
    print(('ok   ' if ok else 'FAIL ') + name + ('' if ok else '  ' + str(detail)[:500]))
    if not ok:
        fails.append(name)


def tiles(*pairs):
    return [{"name": n, "cp": c} for n, c in pairs]


def grid(frames, source="clip.mp4"):
    return {"frames": [{"i": i, "n": n, "head": {"count": 9, "max": 99} if n is not None else None} for i, n in enumerate(frames)],
            "source": source, "extractedAt": "2020-01-01T00:00:00Z"}


def run(d, parts, existing=None):
    out = os.path.join(d, 'out', 'grid_import.json')
    if os.path.exists(out):
        os.remove(out)
    if existing is not None:
        os.makedirs(os.path.dirname(out), exist_ok=True)
        open(out, 'w').write(json.dumps(existing))
    paths = []
    for i, p in enumerate(parts):
        f = os.path.join(d, 'p%d.json' % i)
        if os.path.exists(f):
            os.remove(f)
        if p is not None:
            open(f, 'w', encoding='utf-8').write(p if isinstance(p, str) else json.dumps(p))
        paths.append(f)
    pr = subprocess.run([sys.executable, SCRIPT, '--out', out] + paths, capture_output=True, text=True)
    res = json.load(open(out, encoding='utf-8')) if os.path.exists(out) else None
    return pr.returncode, res, pr.stdout + pr.stderr


def flat(res):
    return [(t["name"], t["cp"]) for fr in res["frames"] for t in fr["n"]]


A = [("Pidgey", 100), ("Rattata", 200), ("Zubat", 300), ("Oddish", 400), ("Lotad", 500), ("Bidoof", 600)]

with tempfile.TemporaryDirectory() as d:
    # G1: disjoint recordings: both kept, in link order, renumbered
    p1, p2 = grid([tiles(*A[:3])]), grid([tiles(*A[3:])])
    rc, res, _ = run(d, [p1, p2])
    check('G1 two disjoint parts: all tiles, link order', rc == 0 and flat(res) == A, (rc, res))
    check('G1 frames renumbered 0.. and each keeps its list', [f["i"] for f in res["frames"]] == [0, 1] and res["frames"][0]["head"] == {"count": 9, "max": 99}, res)
    rc, res2, _ = run(d, [p2, p1])
    check('G1 link order decides the order', flat(res2) == A[3:] + A[:3], flat(res2))

    # G2: the same list recorded twice: every Pokemon once
    rc, res, out = run(d, [grid([tiles(*A)]), grid([tiles(*A)])])
    check('G2 identical recordings: each Pokemon once', rc == 0 and flat(res) == A and len(res["frames"]) == 1, (flat(res), out))

    # G3: overlap at the tail / head / inside
    rc, res, _ = run(d, [grid([tiles(*A[:5])]), grid([tiles(*A[2:])])])
    check('G3 second recording continues the first: overlap counted once', flat(res) == A, flat(res))
    rc, res, _ = run(d, [grid([tiles(*A[2:])]), grid([tiles(*A[:5])])])
    check('G3 second recording starts earlier: its head is put before', flat(res) == A, flat(res))
    rc, res, _ = run(d, [grid([tiles(*A)]), grid([tiles(*A[1:4])])])
    check('G3 second recording lies inside the first: nothing added', flat(res) == A, flat(res))

    # G4: key is the app's: case, accents and punctuation do not matter; the first read wins
    rc, res, _ = run(d, [grid([tiles(("Flabébé", 252), ("Mr. Mime", 300), ("Farfetch'd", 400))]), grid([tiles(("FLABEBE", 252), ("mr mime", 300), ("farfetchd", 400), ("Zubat", 5))])])
    check('G4 name key ignores accents, case and punctuation; earlier read kept; new tile added',
          flat(res) == [("Flabébé", 252), ("Mr. Mime", 300), ("Farfetch'd", 400), ("Zubat", 5)], flat(res))

    # G5: the CP is part of the key: same name, other CP = another Pokemon
    rc, res, _ = run(d, [grid([tiles(("Lotad", 201), ("Lotad", 252), ("Snorlax", 2467))]), grid([tiles(("Lotad", 201), ("Lotad", 252), ("Snorlax", 2467), ("Lotad", 999), ("Oddish", 7))])])
    check('G5 same name with another CP is a different tile', flat(res) == [("Lotad", 201), ("Lotad", 252), ("Snorlax", 2467), ("Lotad", 999), ("Oddish", 7)], flat(res))

    lots = [("Lotad", 201), ("Lotad", 252), ("Lotad", 300)]
    lots2 = [("Lotad", 999), ("Lotad", 998), ("Lotad", 997)]
    rc, res, _ = run(d, [grid([tiles(*lots)]), grid([tiles(*lots2)])])
    check('G5 the CP alone tells two recordings apart: all six Lotad kept', flat(res) == lots + lots2, flat(res))

    # G6: real repeats inside one recording are kept (the reconcile counts a multiset)
    rep = [("Pidgey", 100), ("Pidgey", 100), ("Rattata", 200), ("Zubat", 300)]
    rc, res, _ = run(d, [grid([tiles(*rep)]), grid([tiles(*rep)])])
    check('G6 two identical tiles in one recording stay two; the second recording adds none', flat(res) == rep, flat(res))
    rc, res, _ = run(d, [grid([tiles(*A[:3])]), grid([tiles(*A[3:5]), None, tiles(*A[3:5])])])
    check('G6 repeats inside the later recording itself are not collapsed against each other', flat(res) == A[:3] + A[3:5] + A[3:5], flat(res))

    # G7: one misread tile inside the overlap is tolerated (70% rule); a frame that lines up nowhere becomes its own stretch
    mis = list(A); mis[3] = ("Oddish", 999)
    rc, res, _ = run(d, [grid([tiles(*A[:5])]), grid([tiles(*mis[1:])])])
    check('G7 a misread tile in the overlap does not duplicate the rest', flat(res) == A and len(res["frames"]) == 1, flat(res))
    other = [("Eevee", 11), ("Ditto", 12), ("Mew", 13)]
    rc, res, _ = run(d, [grid([tiles(*A)]), grid([tiles(*other)])])
    check('G7 a frame that lines up nowhere is a stretch of its own', len(res["frames"]) == 2 and flat(res) == A + other, res)

    # G8: unreadable frames and tiles
    rc, res, _ = run(d, [grid([None, tiles(*A[:4]), []]), grid([tiles(*A[1:])])])
    check('G8 unread (null) and empty frames are ignored', rc == 0 and flat(res) == A and len(res["frames"]) == 1, res)

    # G9: three parts
    rc, res, _ = run(d, [grid([tiles(*A[:3])]), grid([tiles(*A[:5])]), grid([tiles(*A[2:])])])
    check('G9 three parts chain together', flat(res) == A, flat(res))

    # G10: missing / unreadable / frameless parts are skipped
    rc, res, out = run(d, [grid([tiles(*A)]), None, '{not json', {"frames": "x"}, [1, 2]])
    check('G10 missing, broken and frameless parts are skipped, the good one is written', rc == 0 and flat(res) == A and out.count('skipping') == 4, (rc, out))
    rc, res, out = run(d, [None, grid([tiles(*A)])])
    check('G10 a missing first part: the second is the base', rc == 0 and flat(res) == A, (rc, out))
    rc, res, out = run(d, [None, '{not json'])
    check('G10 no readable part: exit 1 and no file', rc == 1 and res is None, (rc, out))
    rc, res, out = run(d, [grid([None, []])])
    check('G10 readable part without one tile: exit 1 and no file', rc == 1 and res is None, (rc, out))

    # G11: always clean, and the layout the app and write_grid_import use
    rc, res, _ = run(d, [grid([tiles(*A[:2])], "a.mp4"), grid([tiles(*A[2:3])], "b.mp4")], existing=grid([tiles(("Old", 1))]))
    check('G11 an existing output file is never read or kept', flat(res) == A[:3], flat(res))
    check('G11 source lists the parts, extractedAt is fresh', res["source"] == "a.mp4 + b.mp4" and res["extractedAt"] > "2024", res)
    raw = open(os.path.join(d, 'out', 'grid_import.json'), encoding='utf-8').read()
    check('G11 same layout as write_grid_import (frames first, one line per frame)', raw.startswith('{"frames": [\n{"i":0,"n":[{"name":"Pidgey","cp":100}') and raw.rstrip().endswith('}'), raw[:120])

print('%d checks failed: %s' % (len(fails), ', '.join(fails)) if fails else 'all checks passed')
sys.exit(1 if fails else 0)
