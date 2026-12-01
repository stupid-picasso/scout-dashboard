#!/usr/bin/env python3
"""Round 4 extraction accuracy, offline and synthetic (no network, no model calls):
  - merge_frames carries the highest Max level / the Max move name seen in ANY frame of a Pokemon;
  - a weight/height implausible for the species is flagged sizeSuspect (value kept), plausible ones are not;
  - the grid drops a tile whose name is paired with the CP of the row below only when its own CP reads disagree across frames;
  - the app's recording hint mentions scrolling down to Max Moves.
PR4_PY=<path> points the test at another copy of pogo_extract.py (used to prove it fails on the old one)."""
import os, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PYDIR = os.path.dirname(os.path.abspath(os.environ['PR4_PY'])) if os.environ.get('PR4_PY') else ROOT
sys.path.insert(0, PYDIR)
os.environ.setdefault("POGO_DEBUG_DIR", tempfile.mkdtemp())
os.environ["PREFLIGHT"] = "0"
import pogo_extract as px

fails = []


def check(name, ok, detail=''):
    print(('ok   ' if ok else 'FAIL ') + name + ('' if ok else '  ' + str(detail)[:400]))
    if not ok:
        fails.append(name)


# ---- merge_frames: Max levels ----------------------------------------------------------------------------------------------------
base = {"name": "Charizard", "cp": 2100, "hp": 150}
seq = [(1, dict(base)),
       (2, dict(base, maxAttackLevel=2, maxGuardLevel=1, maxMoveName="Max Flare")),
       (3, dict(base, maxAttackLevel=3, maxGuardLevel=None)),
       (4, dict(base, maxAttackLevel=2, maxGuardLevel=1, maxSpiritLevel=None))]
rec = px.merge_frames(seq)
check('one record', len(rec) == 1, rec)
r = rec[0] if rec else {}
check('max attack level is the highest seen (not the most common)', r.get("maxAttackLevel") == 3, r)
check('max guard level carried from a frame that had it', r.get("maxGuardLevel") == 1, r)
check('max move name carried from a frame that had it', r.get("maxMoveName") == "Max Flare", r)
r2 = px.merge_frames([(1, dict(base, maxSpiritLevel=1)), (2, dict(base, maxSpiritLevel=5)), (3, dict(base, maxSpiritLevel=1)), (4, dict(base))])[0]
check('a level is never lowered by later frames', r2.get("maxSpiritLevel") == 5, r2)
r3 = px.merge_frames([(1, dict(base, maxAttackLevel=None)), (2, dict(base))])[0]
check('no level anywhere stays null', r3.get("maxAttackLevel") is None, r3)

# ---- the detail prompt asks for the look flags, and their frames merge like the other flags -------------------------------------
for k in ("shiny", "shinyIcon", "costume", "background"):
    check('VIDEO_IMPORT_PROMPT asks for %s' % k, '"%s": boolean' % k in px.VIDEO_IMPORT_PROMPT)
    check('VIDEO_FRAME_PROMPT asks for %s' % k, '"%s": boolean' % k in px.VIDEO_FRAME_PROMPT)
    check('%s is a flag key (a true sighting wins)' % k, k in px._FLAG_KEYS)
check('prompt keeps the unsure-means-false rule for costume/background', 'Answer false when unsure' in px.VIDEO_IMPORT_PROMPT)
rf = px.merge_frames([(1, dict(base, costume=False, background=False, shinyIcon=False)), (2, dict(base, costume=True, background=True, shinyIcon=True)),
                      (3, dict(base, costume=False, background=False, shinyIcon=False)), (4, dict(base, costume=False, background=False, shinyIcon=False))])[0]
check('costume/background/shinyIcon: a true flag wins the vote', rf.get("costume") is True and rf.get("background") is True and rf.get("shinyIcon") is True, rf)

# ---- size sanity -----------------------------------------------------------------------------------------------------------------
ok = {"name": "Charizard", "weight": "90.5 kg", "height": "1.70 m"}
check('plausible Charizard is not suspect', not px.size_suspect(ok) if hasattr(px, 'size_suspect') else False)
check('a 9 m Charizard is suspect', px.size_suspect({"name": "Charizard", "weight": "90.5 kg", "height": "9.10 m"}) if hasattr(px, 'size_suspect') else False)
check('a 900 kg Pidgey is suspect', px.size_suspect({"name": "Pidgey", "weight": "900 kg", "height": "0.30 m"}) if hasattr(px, 'size_suspect') else False)
check('a 0.05 kg Snorlax is suspect', px.size_suspect({"name": "Snorlax", "weight": "0.05 kg", "height": "2.1 m"}) if hasattr(px, 'size_suspect') else False)
check('an XXL-ish height is not suspect (derivation untouched)', not px.size_suspect({"name": "Pidgey", "weight": "3.0 kg", "height": "0.52 m"}) if hasattr(px, 'size_suspect') else False)
check('unknown species / missing values are never suspect', hasattr(px, 'size_suspect') and not px.size_suspect({"name": "Zzzmon", "weight": "900 kg"}) and not px.size_suspect({"name": "Pidgey"}))
check('regional form uses its own row (Alolan Raichu 21 kg ok)', hasattr(px, 'size_suspect') and not px.size_suspect({"name": "Alolan Raichu", "weight": "21.0 kg", "height": "0.7 m"}))
recs = [{"name": "Pidgey", "weight": "900 kg", "height": "0.30 m"}, {"name": "Pidgey", "weight": "1.8 kg", "height": "0.30 m"}]
n = px.flag_size_suspect(recs) if hasattr(px, 'flag_size_suspect') else -1
check('flag_size_suspect flags only the implausible record and keeps its values', n == 1 and recs[0].get("sizeSuspect") is True and recs[0]["weight"] == "900 kg" and "sizeSuspect" not in recs[1], recs)

# ---- grid: name paired with the CP of the row below -----------------------------------------------------------------------------
NAMES = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel", "India"]
CPS = [101, 202, 303, 404, 505, 606, 707, 808, 909]


def fr(tiles):
    return {"n": [{"name": n, "cp": c} for n, c in tiles], "head": None}


def tiles(cps):
    return list(zip(NAMES, cps))


def names_cps(out):
    return [(t["name"], t["cp"]) for t in out[0]["n"]]


# Alpha's own CP (101) reads right once; in 3 frames it is read as the CP of the row below (404): its reads disagree and 404 wins.
bad = [fr(tiles([404, 202, 303, 404, 505, 606, 707, 808, 909])) for _ in range(3)] + [fr(tiles(CPS))]
out, st = px.assemble_grid(bad)
got = names_cps(out)
check('cross-row misread tile is dropped', ("Alpha", 404) not in got and len(got) == 8, got)
check('the other tiles are kept', all(t in got for t in tiles(CPS)[1:]), got)
check('stats count the drop', st.get("cross_row_dropped") == 1, st)

# Consistent reads that happen to equal the CP of the row below (every frame agrees): nothing is dropped.
same = [fr(tiles([404, 202, 303, 404, 505, 606, 707, 808, 909])) for _ in range(4)]
out, st = px.assemble_grid(same)
check('agreeing reads are never dropped', len(names_cps(out)) == 9, names_cps(out))
# Disagreeing reads whose winner is not the row below's CP: kept (ordinary misread, the vote handles it).
other = [fr(tiles([101, 202, 303, 404, 505, 606, 707, 808, 909])) for _ in range(3)] + [fr(tiles([111, 202, 303, 404, 505, 606, 707, 808, 909]))]
out, st = px.assemble_grid(other)
check('ordinary misread (winner not the row below) is kept', len(names_cps(out)) == 9 and names_cps(out)[0] == ("Alpha", 101), names_cps(out))
# Same name as the tile below: a real duplicate, never dropped.
dup_names = ["Alpha", "Bravo", "Charlie", "Alpha", "Echo", "Foxtrot", "Golf", "Hotel", "India"]
dup = [fr(list(zip(dup_names, [404, 202, 303, 404, 505, 606, 707, 808, 909]))) for _ in range(3)] + [fr(list(zip(dup_names, CPS)))]
out, st = px.assemble_grid(dup)
check('a same-name tile below is never dropped', len(names_cps(out)) == 9, names_cps(out))

# ---- the app's recording hint ----------------------------------------------------------------------------------------------------
APP = open(os.path.join(ROOT, 'Scout Dashboard.dc.html'), encoding='utf-8').read()
check('app tells the user to scroll down to Max Moves', 'scroll down to its Max Moves' in APP)

print('%d failed' % len(fails))
sys.exit(1 if fails else 0)
