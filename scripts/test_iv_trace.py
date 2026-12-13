#!/usr/bin/env python3
"""test_iv_trace.py - the per-sighting trace of the IV extraction (data/debug_trace/sightings.jsonl + summary.json). SYNTHETIC frames, the bar measurement and
the identifier stubbed (as in test_iv_keep_incomplete.py): no Gemini, no Firebase.
  R1 one record per sighting, with frame range, frame count, atBest, the raw read and the measured bars; a gap record per run of frames with no bars
  R2 outcomes: written, written_incomplete, skipped_no_name, not_identified_batch_failed
  R3 outcomes: dropped_swipe_fragment, merged_duplicate_into:<key>, left_out_midswipe_duplicate
  R4 the raw read is kept as the identifier gave it (before repair); a repaired CP carries cpFixed / cpRead
  R5 files: sightings.jsonl (one JSON object per line) and summary.json (counts per outcome) in the trace dir
  R6 the reads are byte-identical with and without the trace (POGO_TRACE=0)
USAGE: python3 scripts/test_iv_trace.py
"""
import contextlib, io, json, os, sys, tempfile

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
TRACE = tempfile.mkdtemp()
SEQ = [0]

def frame(seed):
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

def fit(name, iv, n=0):
    opts = sorted(px._cp_hp_options(name, [iv]))
    return opts[(n * 7) % len(opts)]

def run(sightings, reads, moving=(), trace=True, gap=1):
    """sightings: [(spread, n_frames)] separated by `gap` bar-less frames (the first frame of a group in `moving` is not at rest: the whole
    group is). reads: the identifier's answers in sighting order (None = no read). Returns (items, log, paths per sighting)."""
    paths, spread_of, groups = [], {}, []
    for k, (iv, n) in enumerate(sightings):
        g = []
        for _ in range(n):
            p = frame(len(paths)); paths.append(p); spread_of[p] = iv; g.append(p)
        groups.append(g)
        for _ in range(gap):
            paths.append(frame(len(paths)))
    mv = {p for k in moving for p in groups[k]}
    old = px._measure_all, px._identify_frames, px._card_at_rest, px.TRACE_DIR
    px._measure_all = lambda fs: [bars(spread_of[p]) if p in spread_of else None for p in fs]
    calls = []
    def identify(ps):
        calls.append(len(ps))
        return [dict(r) if r else None for r in reads] if len(calls) == 1 else [None] * len(ps)   # the first call is the reference reads; a re-read finds nothing
    px._identify_frames = identify
    px._card_at_rest = lambda p: p not in mv
    px.TRACE_DIR = TRACE
    px._trace_set_fps(6)
    os.environ['POGO_TRACE'] = '1' if trace else '0'
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            items = px.run_appraisal_pipeline(paths)
    finally:
        px._measure_all, px._identify_frames, px._card_at_rest, px.TRACE_DIR = old
        os.environ['POGO_TRACE'] = '1'
    return items, buf.getvalue(), groups, paths

def recs():
    with open(os.path.join(TRACE, 'sightings.jsonl'), encoding='utf8') as f:
        return [json.loads(l) for l in f if l.strip()]

def sights():
    return [r for r in recs() if r['kind'] == 'sighting']

def good(name, iv, n=0):
    cp, hp = fit(name, iv, n)
    return dict(name=name, cp=cp, hp=hp)

def r1_r2():
    IV = [(10, 14, 14), (8, 13, 13), (11, 14, 4), (9, 9, 9)]
    reads = [good('Turtwig', IV[0]), dict(good('Psyduck', IV[1]), cp=None), dict(name='Zzzqx Qwv', cp=100, hp=50), None]
    items, log, groups, paths = run([(IV[0], 5), (IV[1], 4), (IV[2], 3), (IV[3], 2)], reads)
    s, allr = sights(), recs()
    check('R1 one record per sighting (4 sightings, 4 records)', len(s) == 4 and [r['sighting'] for r in s] == [0, 1, 2, 3], s)
    check('R1 frame range and count per sighting', [(r['firstFrame'], r['lastFrame'], r['frames']) for r in s] == [(0, 4, 5), (6, 9, 4), (11, 13, 3), (15, 16, 2)], [(r['firstFrame'], r['lastFrame'], r['frames']) for r in s])
    check('R1 seconds from the fps', s[0]['tFirst'] == 0.0 and s[0]['tLast'] == round(4 / 6, 2), s[0])
    check('R1 atBest true when a frame had the card at rest', all(r['atBest'] is True for r in s), s)
    check('R1 raw read and measured bars', s[0]['raw'] == reads[0] and s[0]['bars']['atk'] == 10 and s[0]['bars']['def'] == 14 and s[0]['bars']['sta'] == 14, s[0])
    gaps = [r for r in allr if r['kind'] == 'gap']
    check('R1 a record per run of frames with no bars', len(gaps) == 4 and all(g['outcome'] == 'dropped_no_bars' for g in gaps) and gaps[0]['firstFrame'] == 5, gaps)
    out = [r['outcome'] for r in s]
    check('R2 written / written_incomplete / skipped_no_name / not_identified_batch_failed', out == ['written', 'written_incomplete', 'skipped_no_name', 'not_identified_batch_failed'], out)
    check('R2 the reasons say why', 'cp' in s[1]['reason'] and 'Zzzqx' in s[2]['reason'], [r['reason'] for r in s])
    check('R2 only the written ones are in the reads', [i['name'] for i in items] == ['Turtwig', 'Psyduck'], items)

def r3():
    IV = [(10, 14, 14), (8, 13, 13), (11, 14, 4), (9, 9, 9), (6, 6, 6)]
    tw = good('Turtwig', IV[0])
    clipped = dict(tw, cp=int(str(tw['cp'])[:-1]))
    reads = [tw, clipped,                                  # 0: at rest, 1: a mid-swipe clipped copy of it
             good('Psyduck', IV[2]), good('Psyduck', IV[2]),   # 2, 3: the same Pokemon twice at rest
             good('Goomy', IV[3]), good('Goomy', IV[3])]       # 4 at rest, 5 mid-swipe, same read
    ivs = [IV[0], IV[1], IV[2], IV[2], IV[3], IV[3]]
    items, log, groups, paths = run([(iv, 3) for iv in ivs], reads, moving=(1, 5))
    out = [(r['sighting'], r['outcome']) for r in sights()]
    o = dict(out)
    check('R3 a clipped mid-swipe copy: dropped_swipe_fragment', o[1] == 'dropped_swipe_fragment', out)
    check('R3 a repeat of the same Pokemon: merged_duplicate_into:<merge key>', o[3].startswith('merged_duplicate_into:psyduck|') and o[2] == 'written', out)
    check('R3 a mid-swipe repeat of an at-rest read: left_out_midswipe_duplicate or dropped as its fragment', o[5] in ('left_out_midswipe_duplicate', 'dropped_swipe_fragment') and o[4] == 'written', out)
    check('R3 one record per sighting still', len(out) == 6, out)
    s = sights()
    check('R3 a moving sighting has atBest false', s[1]['atBest'] is False and s[0]['atBest'] is True, [r['atBest'] for r in s])
    check('R3 the reads hold one Turtwig, one Psyduck, one Goomy', sorted(i['name'] for i in items) == ['Goomy', 'Psyduck', 'Turtwig'], [i['name'] for i in items])

def r4():
    iv = (10, 14, 14)
    cp, hp = fit('Turtwig', iv)
    bad = dict(name='Turtwig', cp=cp + 1, hp=hp)           # a CP no spread could give: repaired from the bars
    items, log, groups, paths = run([(iv, 4)], [bad])
    s = sights()[0]
    check('R4 raw keeps the read as the identifier gave it', s['raw'] == bad, s['raw'])
    if items and items[0].get('cpFixed'):
        check('R4 a repaired read carries cpFixed and the final CP', s.get('cpFixed') is True and s['final']['cp'] == items[0]['cp'] and s['final']['cp'] != bad['cp'], s)
    else:
        check('R4 an unrepaired impossible read is flagged and keeps its CP', s['final']['cp'] == bad['cp'] and s['flags'], s)
    check('R4 the final read is in the record', s['final']['name'] == 'Turtwig', s)

def r5():
    iv = (10, 14, 14)
    run([(iv, 3), ((8, 13, 13), 3)], [good('Turtwig', iv), None])
    lines = open(os.path.join(TRACE, 'sightings.jsonl'), encoding='utf8').read().splitlines()
    check('R5 sightings.jsonl: one JSON object per line', len(lines) >= 2 and all(isinstance(json.loads(l), dict) for l in lines), lines[:2])
    summ = json.load(open(os.path.join(TRACE, 'summary.json')))
    check('R5 summary.json counts per outcome', summ['outcomes'].get('written') == 1 and summ['outcomes'].get('not_identified_batch_failed') == 1 and summ['sightings'] == 2, summ)
    check('R5 no image in the trace dir', not [n for n in os.listdir(TRACE) if n.lower().endswith(('.png', '.jpg'))], os.listdir(TRACE))

def r6():
    IV = [(10, 14, 14), (8, 13, 13), (11, 14, 4), (11, 14, 4), (9, 9, 9)]
    reads = [good('Turtwig', IV[0]), dict(good('Psyduck', IV[1]), hp=None), good('Goomy', IV[2]), good('Goomy', IV[2]), None]
    a, _, _, _ = run([(iv, 3) for iv in IV], reads, moving=(3,), trace=True)
    b, _, _, _ = run([(iv, 3) for iv in IV], reads, moving=(3,), trace=False)
    ja, jb = json.dumps(a, sort_keys=True), json.dumps(b, sort_keys=True)
    check('R6 reads byte-identical with and without the trace', ja == jb and len(a) >= 3, (ja[:200], jb[:200]))
    check('R6 no trace key leaks into a read', not any(k.startswith('_trace') or k == 'trace' for it in a for k in it), a)

for fn in (r1_r2, r3, r4, r5, r6):
    try:
        fn()
    except Exception as e:  # noqa: BLE001
        import traceback; traceback.print_exc()
        check(fn.__name__ + ' crashed', False, repr(e))
print('%d checks failed: %s' % (len(fails), ', '.join(fails)) if fails else 'all checks passed')
sys.exit(1 if fails else 0)
