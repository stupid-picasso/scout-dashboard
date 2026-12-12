#!/usr/bin/env python3
"""test_iv_keep_incomplete.py - an appraisal sighting whose name/CP/HP read is incomplete is no longer thrown away with its measured bars.
Real runs 48935675347 / 48929198324 / 48974699581 dropped 117 sightings ("measured a/b/c but name/CP/HP incomplete - skipped"). SYNTHETIC frames,
the bar measurement and the identifier stubbed: no Gemini, no Firebase.
  K1 _missing_fields / _merge_identity / _name_usable
  K2 CP missing on the reference frame, present on another frame of the group: ONE extra batch for all incomplete groups, merged per field
  K3 nothing found anywhere: kept with cp null + cpMissing, hp null + hpMissing, the measured IVs and barConfidence; cpCandidates for a missing CP
  K4 no usable name: still skipped, logged with the measured IVs and the missing fields; the run log carries a count per missing-field combination
  K5 cpCandidates: sorted, <= 12, equal-HP CPs only; cp is never written (also with a single candidate)
  K6 _merge_key / _resolve_duplicate_sightings: a read without a CP never merges with another HP, species or spread
  K7 _drop_swipe_fragments with cp None on either side: no crash, nothing dropped
  K8 a fixture of 117 incomplete sightings: how many are kept / recovered
USAGE: python3 scripts/test_iv_keep_incomplete.py
"""
import contextlib, io, os, sys, tempfile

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
    print(('ok   ' if ok else 'FAIL ') + name + ('' if ok else '  ' + str(detail)))
    if not ok: fails.append(name)

TMP = tempfile.mkdtemp()
SEQ = [0]

def frame(seed):
    """A dim noisy background with a white card at its resting place (every frame is at rest)."""
    h, w = 650, 300
    a = np.random.default_rng(seed).integers(30, 90, (h, w), dtype=np.uint8)
    a[int(h * 0.30):int(h * 0.75), int(0.026 * w):int(0.970 * w)] = 235
    SEQ[0] += 1
    p = os.path.join(TMP, 'f%04d.png' % SEQ[0])
    Image.fromarray(a).save(p)
    return p

def bars(iv):
    return dict(atk=iv[0], **{'def': iv[1]}, sta=iv[2], raw=list(iv), maxDrift=0.0, rawSegment=list(iv), confidence='high',
                bands=dict(x0=30, width=240, barYs=[500, 530, 560]), candidates=[[iv[0]], [iv[1]], [iv[2]]], method='warm')

def pipeline(sightings, identify):
    """sightings: [(spread, n_frames)]; a frame with no bars separates them. identify(paths, call_no) -> reads. Returns (items, calls, log)."""
    paths, spread_of = [], {}
    for iv, n in sightings:
        for _ in range(n):
            p = frame(len(paths)); paths.append(p); spread_of[p] = iv
        p = frame(len(paths)); paths.append(p)               # a gap frame with no bars
    calls = []
    def fake_identify(ps):
        calls.append(list(ps))
        return identify(list(ps), len(calls))
    old = px._measure_all, px._identify_frames
    px._measure_all = lambda fs: [bars(spread_of[p]) if p in spread_of else None for p in fs]
    px._identify_frames = fake_identify
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            items = px.run_appraisal_pipeline(paths)
    finally:
        px._measure_all, px._identify_frames = old
    return items, calls, buf.getvalue()

TW = dict(name='Turtwig', cp=648, hp=95)
IV_TW = (10, 14, 14)

def fit(name, iv, n=0):
    """A (cp, hp) the game gives this species with this spread, the n-th of its levels: reads that pass the CP/HP check (no re-read)."""
    opts = sorted(px._cp_hp_options(name, [iv]))
    return opts[(n * 7) % len(opts)]

def k1():
    check('K1 missing fields in name/cp/hp order', px._missing_fields({'name': 'A', 'cp': None, 'hp': None}) == ('cp', 'hp')
          and px._missing_fields(None) == ('name', 'cp', 'hp') and px._missing_fields(dict(TW)) == ())
    check('K1 merge: the value most reads agree on, earliest wins a tie',
          px._merge_identity([dict(name='Turtwig', cp=55, hp=95), dict(name='turtwig', cp=552, hp=None), dict(name='Turtwig', cp=552, hp=95)])
          == dict(name='Turtwig', cp=552, hp=95))
    check('K1 merge: a field no read has stays None', px._merge_identity([dict(name='Turtwig', cp=None, hp=None), None]) == dict(name='Turtwig', cp=None, hp=None))
    check('K1 a species name (and a near miss) is usable, junk and empty are not',
          px._name_usable('Turtwig') and px._name_usable('Stuffful') and not px._name_usable('Zzzqx Qwv') and not px._name_usable(None) and not px._name_usable(''))

def k2():
    # three groups; the reference read of group 1 has no CP, group 2 no HP, group 3 is complete. Every other frame reads fine.
    ivs = [(10, 14, 14), (8, 13, 13), (11, 14, 4)]
    full = [dict(name=nm, cp=fit(nm, iv)[0], hp=fit(nm, iv)[1]) for nm, iv in zip(('Turtwig', 'Psyduck', 'Goomy'), ivs)]
    def identify(ps, n):
        if n == 1:
            return [dict(full[0], cp=None), dict(full[1], hp=None), dict(full[2])]
        return [dict(full[0])] * 2 + [dict(full[1])] * 2        # the retry batch: two other frames each of the two incomplete groups
    items, calls, log = pipeline([((10, 14, 14), 5), ((8, 13, 13), 5), ((11, 14, 4), 5)], identify)
    check('K2 two identification batches in all (reference reads, then ONE retry batch)', len(calls) == 2, [len(c) for c in calls])
    check('K2 the retry batch holds 2 other frames per incomplete group only', len(calls) == 2 and len(calls[1]) == 4 and not (set(calls[0]) & set(calls[1])), [len(c) for c in calls])
    by = {i['name']: i for i in items}
    check('K2 all three sightings written, complete', len(items) == 3 and all(not i.get('cpMissing') and not i.get('hpMissing') for i in items), items)
    check('K2 the merged CP and HP are the full ones', by['Turtwig']['cp'] == full[0]['cp'] and by['Psyduck']['hp'] == full[1]['hp'] and by['Goomy']['cp'] == full[2]['cp'], items)
    check('K2 the log says it re-read in one batch', 'in one batch' in log, log)

def k3():
    def identify(ps, n):
        return [dict(TW, cp=None, hp=None) for _ in ps]
    items, calls, log = pipeline([(IV_TW, 5)], identify)
    it = items[0] if items else {}
    check('K3 kept (was skipped)', len(items) == 1, log)
    check('K3 cp null + cpMissing, hp null + hpMissing', 'cp' in it and it['cp'] is None and it.get('cpMissing') is True and 'hp' in it and it['hp'] is None and it.get('hpMissing') is True, it)
    check('K3 name, IVs and barConfidence present', it.get('name') == 'Turtwig' and (it.get('atkIV'), it.get('defIV'), it.get('staIV')) == IV_TW and it.get('barConfidence') == 'high', it)
    check('K3 no HP: no cpCandidates (nothing to equal)', 'cpCandidates' not in it, it)
    # only the CP missing: cpCandidates from the HP
    items, calls, log = pipeline([(IV_TW, 5)], lambda ps, n: [dict(TW, cp=None) for _ in ps])
    it = items[0] if items else {}
    check('K3 CP missing, HP read: cpMissing, no hpMissing, cp stays null', it.get('cp') is None and it.get('cpMissing') is True and not it.get('hpMissing') and it.get('hp') == 95, it)
    check('K3 the true CP 648 is among cpCandidates', 648 in (it.get('cpCandidates') or []), it.get('cpCandidates'))
    items, calls, log = pipeline([(IV_TW, 5)], lambda ps, n: [dict(TW, hp=None) for _ in ps])
    it = items[0] if items else {}
    check('K3 HP missing, CP read: hpMissing, hp null, cp kept', it.get('hp') is None and it.get('hpMissing') is True and it.get('cp') == 648 and not it.get('cpMissing'), it)

def k4():
    def identify(ps, n):
        return [{'name': None, 'cp': 648, 'hp': 95} for _ in ps]
    items, calls, log = pipeline([(IV_TW, 5), ((8, 13, 13), 5)], identify)
    check('K4 no name anywhere: both sightings skipped', items == [], items)
    check('K4 the skip log carries the measured IVs and the missing field', 'measured 10/14/14' in log and 'missing name' in log, log)
    check('K4 the summary counts the combination', 'skipped 2 with no usable name (name: 2)' in log, log)
    items, calls, log = pipeline([(IV_TW, 5), ((8, 13, 13), 5), ((11, 14, 4), 5)],
                                 lambda ps, n: [dict(name='Turtwig', cp=None, hp=95), dict(name='Psyduck', cp=797, hp=None), dict(name='Zzzqx Qwv', cp=None, hp=None)][:len(ps)] if n == 1
                                 else [dict(name=None, cp=None, hp=None)] * len(ps))
    check('K4 junk name skipped, the two with a name kept', sorted(i['name'] for i in items) == ['Psyduck', 'Turtwig'], [i['name'] for i in items])
    check('K4 the summary counts kept per missing-field combination', 'kept 2 with the missing fields null (cp: 1, hp: 1)' in log and 'skipped 1 with no usable name (name+cp+hp: 1)' in log, log)

def k5():
    it = dict(name='Turtwig', hp=95, cp=None, atkIV=10, defIV=14, staIV=14, ivCandidateSets=[[10], [14], [14]])
    c = px._cp_candidates(it)
    exp = sorted({cp for cp, hp in px._cp_hp_options('Turtwig', [(10, 14, 14)]) if hp == 95})
    check('K5 every equal-HP CP, sorted', c == exp and c == sorted(c) and 648 in c, (c, exp))
    check('K5 at most CP_CANDIDATES_MAX', 0 < len(c) <= px.CP_CANDIDATES_MAX, c)
    check('K5 no HP / no IVs / unknown species: none', px._cp_candidates(dict(it, hp=None)) == [] and px._cp_candidates(dict(it, atkIV=None)) == []
          and px._cp_candidates(dict(it, name='Zzzqx')) == [])
    one = None
    for hp in range(10, 200):
        cc = px._cp_candidates(dict(it, hp=hp))
        if len(cc) == 1:
            one = (hp, cc); break
    check('K5 a HP with a single candidate exists to test with', one is not None)
    if one:
        items = [dict(it, hp=one[0])]
        px._attach_cp_candidates(items)
        check('K5 a single candidate is listed but cp is NOT written', items[0].get('cpCandidates') == one[1] and items[0].get('cp') is None, items)
    sus = dict(it, cp=64, cpSuspect=True)
    items = [sus, dict(it, cp=648)]
    px._attach_cp_candidates(items)
    check('K5 cpSuspect gets candidates, cp untouched; a good CP gets none', items[0].get('cpCandidates') == exp and items[0]['cp'] == 64 and 'cpCandidates' not in items[1], items)

def read(name, cp, hp, iv, **kw):
    return dict(name=name, cp=cp, hp=hp, atkIV=iv[0], defIV=iv[1], staIV=iv[2], barConfidence='high', barDrift=0.0, ivSource='bar-measure', **kw)

def k6():
    a = read('Turtwig', None, 95, (10, 14, 14))
    check('K6 merge key of a read with cp None works and differs from a CP read', px._merge_key(a) != px._merge_key(read('Turtwig', 648, 95, (10, 14, 14))))
    out = px._resolve_duplicate_sightings([a, read('Turtwig', None, 95, (10, 14, 14))], out_dir=tempfile.mkdtemp())
    check('K6 two cp-None reads with the same HP and bars are one', len(out) == 1, out)
    out = px._resolve_duplicate_sightings([a, read('Turtwig', None, 95, (3, 14, 14))], out_dir=tempfile.mkdtemp())
    check('K6 same name + HP, different bars: two Pokemon, no ivConflict merge', len(out) == 2 and not any(o.get('ivConflict') for o in out), out)
    out = px._resolve_duplicate_sightings([a, read('Turtwig', None, 96, (10, 14, 14)), read('Psyduck', None, 95, (10, 14, 14))], out_dir=tempfile.mkdtemp())
    check('K6 different HP or species never merge', len(out) == 3, out)
    out = px._resolve_duplicate_sightings([a, read('Turtwig', 648, 95, (10, 14, 14))], out_dir=tempfile.mkdtemp())
    check('K6 a cp-None read and a full read of the same bars stay separate (no silent fold)', len(out) == 2, out)
    both = dict(a, hp=None)
    out = px._resolve_duplicate_sightings([both, dict(both, atkIV=2)], out_dir=tempfile.mkdtemp())
    check('K6 cp and hp both None: bars still tell them apart', len(out) == 2, out)

def k7():
    full = read('Turtwig', 648, 95, (10, 14, 14))
    mov = dict(read('Turtwig', None, 95, (10, 14, 14)), cardMoving=True)
    check('K7 a cp-None mid-swipe read is not a fragment of the at-rest read', len(px._drop_swipe_fragments([full, mov])) == 2)
    check('K7 a full mid-swipe read next to a cp-None at-rest read is kept', len(px._drop_swipe_fragments([read('Turtwig', None, 95, (10, 14, 14)), dict(full, cp=64, cardMoving=True)])) == 2)
    check('K7 hp None: no crash, nothing dropped', len(px._drop_swipe_fragments([full, dict(mov, hp=None), dict(full, hp=None, cp=64, cardMoving=True)])) == 3)
    check('K7 the existing prefix rule still drops a real clipped copy', len(px._drop_swipe_fragments([full, dict(full, cp=64, cardMoving=True)])) == 1)

def k8():
    """117 sightings with a measured spread and an incomplete reference read, in the mix of the real runs' log (assumed): a CP lost to a sprite or
    circle on the reference frame (most), a lost HP, both, and no name. Other frames of the group read the missing field for the ones a different
    frame can show (a sprite moves; the owner guarantees every Pokemon is in the video)."""
    species = ['Turtwig', 'Psyduck', 'Goomy', 'Stufful']
    plan = []   # (missing fields on the reference frame, do the other frames show them)
    plan += [(('cp',), True)] * 52 + [(('cp',), False)] * 30      # 82 lost CPs, 52 readable on another frame
    plan += [(('hp',), True)] * 3 + [(('hp',), False)] * 2
    plan += [(('cp', 'hp'), True)] * 8 + [(('cp', 'hp'), False)] * 12
    plan += [(('name', 'cp', 'hp'), True)] * 6 + [(('name', 'cp', 'hp'), False)] * 4
    assert len(plan) == 117
    truth = {}
    sightings = []
    for n, (miss, other_ok) in enumerate(plan):
        nm = species[n % len(species)]
        iv = (n % 16, (n * 7 + 3) % 16, (n * 5 + 1) % 16)
        cp, hp = fit(nm, iv, n)
        sightings.append((iv, 3))
        truth[n] = (dict(name=nm, cp=cp, hp=hp), miss, other_ok)
    # map frames to groups after the paths exist: pipeline() builds the paths, so build a lookup from the call itself
    first_paths = []
    def identify2(ps, call):
        if call == 1:
            first_paths.extend(ps)
            return [{k: (None if k in truth[i][1] else v) for k, v in truth[i][0].items()} for i in range(len(ps))]
        # retry batch: ps are 2 other frames per incomplete group, in group order; find the group by the frames' sighting through its spread
        res = []
        for p in ps:
            res.append(group_read[p])
        return res
    # frames are numbered in creation order: 4 per sighting (3 with bars + 1 gap); recreate the numbering to know each frame's group
    group_read = {}
    base = SEQ[0]
    for n in range(len(plan)):
        for k in range(3):
            p = os.path.join(TMP, 'f%04d.png' % (base + n * 4 + k + 1))
            tr, miss, ok = truth[n]
            group_read[p] = dict(tr) if ok else {kk: (None if kk in miss else v) for kk, v in tr.items()}
    items, calls, log = pipeline(sightings, identify2)
    kept = len(items)
    complete = sum(1 for i in items if not i.get('cpMissing') and not i.get('hpMissing'))
    nameless = sum(1 for miss, ok in plan if 'name' in miss and not ok)
    cands = sum(1 for i in items if i.get('cpCandidates'))
    print(f"     fixture of 117: kept {kept} (old code kept 0), {complete} now complete after the re-read, {kept - complete} kept with a missing field, "
          f"{117 - kept} still skipped (no usable name), {cands} with cpCandidates, {len(calls)} identification batches")
    check('K8 every sighting with a name is kept (117 - nameless)', kept == 117 - nameless, kept)
    check('K8 batches: the reference batch plus one retry', len(calls) == 2, [len(c) for c in calls])
    check('K8 the recovered ones are complete', complete == 52 + 3 + 8 + 6, complete)
    check('K8 no cp was invented', all(i.get('cp') is None or (i['name'], i['cp']) in {(t[0]['name'], t[0]['cp']) for t in truth.values()} for i in items))

for f in (k1, k2, k3, k4, k5, k6, k7, k8):
    try:
        f()
    except Exception as e:  # noqa: BLE001 - one broken group of checks must not hide the others
        check(f.__name__ + ' raised', False, repr(e))
print('all checks passed' if not fails else 'FAILED: ' + ', '.join(fails))
sys.exit(1 if fails else 0)
