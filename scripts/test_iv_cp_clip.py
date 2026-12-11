#!/usr/bin/env python3
"""test_iv_cp_clip.py - clipped CPs of mid-swipe reads, on the REAL cases of run 48828224337 (link 2, 6 fps), offline (synthetic frames, no Gemini).

What the run showed: all 120 sightings with no at-rest frame were ONE-frame groups (the swipe changes the bars every frame), and 21 of them
survived the duplicate check with a CP cut by the screen edge or the white circle overlay (Feebas 11, Houndour 20, Pawniard 114, Deoxys 145,
Stantler 148, Gastly 5, Slakoth 3, Bellsprout 76 ...). Each had the full read of the same Pokemon one sighting away (same name, same HP:
Houndour 207, Feebas 115, Pawniard 1146, Deoxys 1454, Stantler 1463, Gastly 581, Slakoth 309, Bellsprout 765). The bars of such a frame are
still filling (Houndour atk 6 against 1 at rest), so the CPs "repaired" from them were wrong (Gastly 578, Slakoth 312, Bellsprout 767, Komala 108).
  K1 a mid-swipe read is never repaired from its own bars (cpFixed/hpFixed need an at-rest read): CP kept, cpSuspect
  K2 a mid-swipe fragment next to the at-rest read of the same Pokemon (name, HP, CP a clipped front of it) is left out; nothing else is
  K3 species the game names without a form suffix (Deoxys) are checkable
  K4 the card's offset is measured off the light card rows (rest, pushed right with a sliver, pushed left with a sliver)
  K5 the crop sent for a mid-swipe frame follows the card: the whole CP block and name/HP block are in it (the resting strips held the
     name/HP line whole on 10 of 177 real mid-swipe frames); a resting frame is cropped as before
  K6 a sighting with no frame at rest reads the frame nearest rest first
USAGE: python3 scripts/test_iv_cp_clip.py
"""
import os, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.environ["GEMINI_API_KEY_1"] = "keyAAAAAA111"
os.environ.setdefault("POGO_DEBUG_DIR", tempfile.mkdtemp())
os.environ.setdefault("POGO_SETTLE_DEBUG_DIR", tempfile.mkdtemp())
os.environ.setdefault("POGO_CARD_DEBUG_DIR", tempfile.mkdtemp())
os.environ["PREFLIGHT"] = "0"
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

# real fixtures: (name, clipped cp read, hp, IVs measured off the mid-swipe bars, cp of the at-rest read next to it, its hp)
REAL = [
    ('Feebas', 11, 51, (11, 12, 14), 115, 51),
    ('Houndour', 20, 49, (6, 4, 14), 207, 49),
    ('Pawniard', 114, 99, (10, 15, 10), 1146, 99),
    ('Deoxys', 145, 88, (15, 15, 15), 1454, 88),
    ('Stantler', 148, 124, (12, 13, 12), 1463, 124),
    ('Gastly', 5, 64, (10, 14, 15), 581, 64),
    ('Slakoth', 3, 77, (5, 15, 12), 309, 77),
    ('Bellsprout', 76, 102, (15, 15, 15), 765, 102),
]

def bar(name, cp, hp, iv, moving=False):
    """A read as the pipeline writes it: the measured IVs plus the candidate spreads the bars allowed."""
    it = dict(name=name, cp=cp, hp=hp, atkIV=iv[0], defIV=iv[1], staIV=iv[2], ivCandidateSets=[[iv[0]], [iv[1]], [iv[2]]])
    if moving:
        it['cardMoving'] = True
    return it

def k1():
    for name, cp, hp, iv, _, _ in REAL:
        it = bar(name, cp, hp, iv, moving=True)
        it['_framePath'] = 'm.png'
        it['_groupPaths'] = []
        px.finalize_reads([it], reader=lambda paths: [])
        check('K1 %s %d/%d read mid-swipe is not repaired from its bars' % (name, cp, hp),
              it['cp'] == cp and not it.get('cpFixed') and not it.get('hpFixed') and 'cpRead' not in it, it)
    # the same bars on a read at rest still repair (Turtwig 64/95 -> 648, the owner's real misread; the existing repair tests pin the rest)
    it = bar('Turtwig', 64, 95, (10, 14, 14))
    it['_framePath'] = 'm.png'
    it['_groupPaths'] = []
    px.finalize_reads([it], reader=lambda paths: [])
    check('K1 an at-rest read is still repaired from its bars', it['cp'] == 648 and it.get('cpFixed') is True, it)

def k2():
    for name, cp, hp, iv, full, full_hp in REAL:
        rest = bar(name, full, full_hp, iv)
        frag = bar(name, cp, hp, iv, moving=True)
        for label, seq in (('before', [frag, rest]), ('after', [rest, frag])):
            out = px._drop_swipe_fragments([dict(x) for x in seq])
            check('K2 %s %d/%d next to its at-rest read (%s) is left out' % (name, cp, hp, label), [o['cp'] for o in out] == [full], out)
    # a fragment whose CP was already (wrongly) repaired is compared by what was READ
    frag = bar('Gastly', 578, 64, (10, 14, 15), moving=True)
    frag.update(cpRead=5, cpFixed=True)
    out = px._drop_swipe_fragments([frag, bar('Gastly', 581, 64, (11, 14, 15))])
    check('K2 a fragment repaired earlier is judged by its cpRead', [o['cp'] for o in out] == [581], out)
    # negatives: nothing else goes
    rest = bar('Houndour', 207, 49, (1, 4, 14))
    cases = (
        ('another HP', [bar('Houndour', 20, 50, (6, 4, 14), True), rest]),
        ('another species', [bar('Poochyena', 20, 49, (6, 4, 14), True), rest]),
        ('not the front of the CP', [bar('Houndour', 31, 49, (6, 4, 14), True), rest]),
        ('two-digit read one digit off', [bar('Houndour', 21, 49, (6, 4, 14), True), rest]),
        ('three sightings away', [bar('Houndour', 20, 49, (6, 4, 14), True), bar('Mareep', 300, 60, (1, 1, 1)), bar('Mareep', 301, 61, (1, 1, 1)),
                                  bar('Mareep', 302, 62, (1, 1, 1)), rest]),
        ("same CP is the old duplicate check's job", [bar('Houndour', 207, 49, (6, 4, 14), True), rest]),
        ('the neighbour was mid-swipe too', [bar('Houndour', 20, 49, (6, 4, 14), True), bar('Houndour', 207, 49, (1, 4, 14), True)]),
    )
    for label, seq in cases:
        out = px._drop_swipe_fragments([dict(x) for x in seq])
        check('K2 kept: %s' % label, len(out) == len(seq), out)
    two = [bar('Houndour', 207, 49, (1, 4, 14)), bar('Houndour', 20, 49, (6, 4, 14))]
    check('K2 an at-rest read is never dropped', len(px._drop_swipe_fragments(two)) == 2, two)

def k3():
    it = bar('Deoxys', 145, 88, (15, 15, 15), moving=True)
    check('K3 Deoxys (table name Deoxys-normal) is checkable: 145/88 is impossible, not unknown', px.check_read(it) == 'bad_read', px.check_read(it))
    ok = bar('Pawniard', 1146, 99, (12, 15, 10))
    check('K3 a species with no form suffix is unchanged', px.check_read(ok) == 'ok', px.check_read(ok))

# ---- synthetic frames: dark page, a light card, a neighbour's sliver, a green CP block and a blue name/HP block that move with the card
def card_frame(dx, w=402, h=874):
    a = np.full((h, w, 3), 60, dtype=np.uint8)
    top, bot = int(0.30 * h), int(0.95 * h)
    lo, hi = px.CARD_REST_LEFT + dx, px.CARD_REST_RIGHT + dx
    a[top:bot, int(max(0, lo) * w):int(min(1, hi) * w)] = 235
    if dx > 0:                                          # the previous card's sliver at the left
        a[top:bot, 0:int(max(0, lo - 0.055) * w)] = 235
    elif dx < 0:                                        # the next card's sliver at the right
        a[top:bot, int(min(1, hi + 0.055) * w):w] = 235
    def block(x0, x1, y0, y1, colour):
        a[int(y0 * h):int(y1 * h), max(0, int((x0 + dx) * w)):min(w, int((x1 + dx) * w))] = colour
    block(0.337, 0.595, 0.055, 0.095, (20, 200, 20))    # a 4-digit CP line
    block(0.38, 0.66, 0.41, 0.47, (20, 20, 220))        # a long name and its HP line
    return Image.fromarray(a)

TMP = tempfile.mkdtemp()
SEQ = [0]
def save(img, tag):
    SEQ[0] += 1
    p = os.path.join(TMP, '%04d_%s.png' % (SEQ[0], tag))
    img.save(p)
    return p

def count(img, colour):
    a = np.asarray(img.convert('RGB'))
    return int((np.abs(a.astype(int) - np.array(colour)).sum(axis=2) < 30).sum())

def k4():
    for dx in (0.0, 0.133, -0.21, 0.09, -0.36):
        got = px._card_offset(card_frame(dx))
        check('K4 offset %+.3f measured as %s' % (dx, None if got is None else round(got, 3)), got is not None and abs(got - dx) < 0.012, got)
    check('K4 a frame with no card has no offset', px._card_offset(Image.fromarray(np.full((874, 402, 3), 60, dtype=np.uint8))) is None)

def k5():
    for dx in (0.0, 0.07, 0.133, -0.21, -0.36):
        img = card_frame(dx)
        crop = px._id_crop_image(save(img, 'k5'))
        check('K5 dx %+.2f: a crop comes back' % dx, crop is not None)
        if crop is None:
            continue
        for label, colour in (('CP block', (20, 200, 20)), ('name/HP block', (20, 20, 220))):
            have, want = count(crop, colour), count(img, colour)
            check('K5 dx %+.2f: the whole %s is in the crop (%d of %d px)' % (dx, label, have, want), want > 0 and have >= 0.99 * want, (have, want))
        W, H = img.size
        check('K5 dx %+.2f: the crop stays small (under 40%% of the width)' % dx, crop.size[0] <= 0.4 * W, crop.size)

def k6():
    f = [save(card_frame(dx), 'k6') for dx in (0.17, 0.06, -0.21)]          # the middle frame is NOT the nearest to rest
    grp = [(i, p, {}) for i, p in enumerate(f)]
    order = [g[1] for g in px._nearest_rest_order(grp)]
    check('K6 nearest-rest order: 0.06, then 0.17, then -0.21', order == [f[1], f[0], f[2]], [os.path.basename(p) for p in order])
    grp = [(0, f[0], {}), (1, save(Image.fromarray(np.full((874, 402, 3), 60, dtype=np.uint8)), 'k6none'), {}), (2, f[2], {})]
    check('K6 a frame whose offset cannot be told comes last', px._nearest_rest_order(grp)[-1][0] == 1)

for name, fn in (('K1', k1), ('K2', k2), ('K3', k3), ('K4', k4), ('K5', k5), ('K6', k6)):
    guarded(name, fn)
print('%d checks failed: %s' % (len(fails), ', '.join(fails)) if fails else 'all checks passed')
sys.exit(1 if fails else 0)
