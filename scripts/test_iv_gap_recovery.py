#!/usr/bin/env python3
"""test_iv_gap_recovery.py - Pokemon the appraisal extractor lost: long runs of frames with no measured bars, and CPs misread by a digit.
SYNTHETIC frames only (a dim noisy background, a white card, three segmented bars with warm fill); the identifier is stubbed. No Gemini.
Real traces of three runs: 233 runs of frames with no bars, 74 of them 4 frames or longer, and no measured bar was ever 0 (1716 bars, lowest 1):
a bar at 0 has no fill, only two bands exist, and the three-band reader gives up on the frame. Also a Noivern (true cp2828 hp169, bars 14/13/13) that
came out cp2833 + ivSuspect because only two other frames were read once.
  G1 the normal readers find nothing on a frame whose bar is at 0 (the cause); the layout reader reads it as 0, low confidence
  G2 the layout reader refuses: no layout, other frame size, no bar at 0, two bars at 0, a bar that starts away from the left edge
  G3 _recover_gap_hits: runs of 4+ frames only; one agreeing frame is not a sighting; nothing is borrowed from the neighbouring frames
  G4 the relaxed warm reader reads a short-banded frame as low; the normal one does not
  G5 pipeline: the Pokemon with a bar at 0 is written (atk 0, barConfidence low, barMethod template), the others unchanged; the trace says recovered
  G6 pipeline: a 3-frame gap is left alone; with too few good frames for a layout nothing is invented
  V1 _tally_cp_votes: a fit wins by votes; a near-miss plurality picks the one CP one digit away; an ambiguous one picks nothing
  V2 vote_cp_reads: one batch; fixes cp (cpRead kept, flags lifted); leaves cpless / cardMoving / low-confidence reads alone
  V3 pipeline: cp None then a digit-off CP, voted to 2828; and when no vote settles it, ivSuspect stays with cpCandidates kept
USAGE: python3 scripts/test_iv_gap_recovery.py
"""
import contextlib, io, json, os, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.environ["GEMINI_API_KEY_1"] = "keyAAAAAA111"
os.environ.setdefault("POGO_DEBUG_DIR", tempfile.mkdtemp())
os.environ.setdefault("POGO_SETTLE_DEBUG_DIR", tempfile.mkdtemp())
os.environ.setdefault("POGO_CARD_DEBUG_DIR", tempfile.mkdtemp())
os.environ["POGO_TRACE_DIR"] = tempfile.mkdtemp()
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
W, H = 600, 1000
X0, SEG, GAP = 60, 110, 8
WIDTH = 3 * SEG + 2 * GAP
YS = (790, 840, 890)

def card(spread, seed=0, half=7, x0=X0, size=(W, H), bars=True):
    """The appraisal card: three bars of three segments each, filled warm up to spread[k]/15 of the width (a bar at 0 has no fill at all)."""
    w, h = size
    a = np.random.default_rng(seed).integers(30, 90, (h, w, 3), dtype=np.uint8)
    a[int(h * .30):int(h * .97), int(.026 * w):int(.97 * w)] = (240, 240, 240)
    if bars:
        for y, v in zip(YS, spread):
            for x in range(x0, x0 + int(round(v / 15 * WIDTH))):
                if (x - x0) % (SEG + GAP) < SEG:
                    a[y - half:y + half, x] = (232, 171, 60)
    return a

def save(a):
    SEQ[0] += 1
    p = os.path.join(TMP, 'f%05d.png' % SEQ[0])
    Image.fromarray(a).save(p)
    return p

def frame(spread, **kw):
    SEQ[0] += 1
    return save(card(spread, seed=SEQ[0], **kw))

def bare():
    SEQ[0] += 1
    return save(card((0, 0, 0), seed=SEQ[0], bars=False))

GOOD = [px.measure_appraisal_bars_any(frame((12, 10, 9))) for _ in range(6)]
TPL = px._bar_template(GOOD)

def g1():
    p = frame((0, 12, 9))
    check('G1 warm, colour and structural readers all find nothing on a frame whose attack bar is at 0',
          px.measure_appraisal_bars_warm(p) is None and px.measure_appraisal_bars_any(p) is None)
    check('G1 the layout of the good frames is found', TPL is not None and TPL['x0'] == X0 and TPL['width'] == WIDTH and TPL['size'] == [W, H], TPL)
    for sp in ((0, 12, 9), (12, 0, 9), (12, 9, 0)):
        m = px.measure_appraisal_bars_template(frame(sp), TPL)
        check('G1 layout reader %s' % (sp,), m and (m['atk'], m['def'], m['sta']) == sp and m['confidence'] == 'low' and m['method'] == 'template'
              and m['candidates'][sp.index(0)] == [0], m)

def g2():
    check('G2 no layout: nothing', px.measure_appraisal_bars_template(frame((0, 12, 9)), None) is None)
    check('G2 a frame of another size: nothing', px.measure_appraisal_bars_template(frame((0, 12, 9), size=(500, 900)), TPL) is None)
    check('G2 all three bars with fill (nothing empty): nothing', px.measure_appraisal_bars_template(frame((12, 10, 9)), TPL) is None)
    check('G2 two empty bars: nothing', px.measure_appraisal_bars_template(frame((0, 0, 12)), TPL) is None)
    check('G2 no card, no bars at all: nothing', px.measure_appraisal_bars_template(bare(), TPL) is None)
    check('G2 the bars shifted 40 px right (card sliding): nothing', px.measure_appraisal_bars_template(frame((0, 12, 9), x0=X0 + 40), TPL) is None)
    few = px._bar_template(GOOD[:4])
    check('G2 fewer than 5 good frames give no layout', few is None, few)

def g3():
    frames = [bare() for _ in range(30)]
    hits = [(i, frames[i], dict(GOOD[0])) for i in list(range(0, 5)) + list(range(25, 30))]    # frames 5..24 are one run of 20
    seen = []
    def measure(p):
        seen.append(p)
        i = frames.index(p)
        return dict(atk=0, **{'def': 12}, sta=9, raw=[0, 12, 9], maxDrift=0.0, rawSegment=[None] * 3, confidence='high', candidates=[[0], [12], [9]], method='template') if i in (8, 9, 10, 20) else None
    out, got = px._recover_gap_hits(frames, hits, measure=measure)
    check('G3 every frame of the long run is retried, none of the measured ones', sorted(frames.index(p) for p in seen) == list(range(5, 25)), seen)
    check('G3 frames 8-10 (3 agreeing) are recovered, the lone frame 20 is not', sorted(got) == [8, 9, 10], sorted(got))
    check('G3 recovered frames are low confidence whatever the retry said', all(m['confidence'] == 'low' for m in got.values()))
    check('G3 hits come back in frame order, with the new ones among them', [h[0] for h in out] == sorted(h[0] for h in out) and len(out) == len(hits) + 3)
    seen.clear()
    short = [(i, frames[i], dict(GOOD[0])) for i in list(range(0, 5)) + list(range(8, 30))]     # a gap of 3 frames
    out2, got2 = px._recover_gap_hits(frames, short, measure=measure)
    check('G3 a gap of 3 frames is not retried', not seen and not got2 and out2 == short)

def g4():
    p = frame((12, 10, 9), half=3)       # bands 6 rows high
    m = px.measure_appraisal_bars_warm(p, relaxed=True)
    check('G4 bands under 8 rows: the normal reader finds nothing', px.measure_appraisal_bars_warm(p) is None)
    check('G4 the relaxed reader reads them, low confidence, method warm-relaxed', m and (m['atk'], m['def'], m['sta']) == (12, 10, 9) and m['confidence'] == 'low' and m['method'] == 'warm-relaxed', m)
    check('G4 the relaxed reader leaves a normal frame as the normal one', px.measure_appraisal_bars_warm(frame((12, 10, 9)))['method'] == 'warm')

def identify_by_spread(table):
    """A stub identifier: the read of a frame is looked up by what its bars measure (a, b, c), so it follows the frame wherever the pipeline looks."""
    def f(paths):
        out = []
        for p in paths:
            m = px.measure_appraisal_bars_any(p) or px.measure_appraisal_bars_template(p, TPL)
            out.append(dict(table[(m['atk'], m['def'], m['sta'])]) if m else None)
        return out
    return f

def run(frames, identify):
    old = px._identify_frames
    px._identify_frames = identify
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            items = px.run_appraisal_pipeline(frames)
    finally:
        px._identify_frames = old
    return items, buf.getvalue()

def trace_records():
    with open(os.path.join(os.environ['POGO_TRACE_DIR'], 'sightings.jsonl'), encoding='utf-8') as f:
        return [json.loads(l) for l in f if l.strip()]

def fit(name, iv, n=0):
    opts = sorted(px._cp_hp_options(name, [iv]))
    return opts[(n * 7) % len(opts)]

def g5():
    a, b, c = (12, 10, 9), (0, 12, 9), (11, 13, 8)
    names = {a: ('Turtwig', a), b: ('Psyduck', b), c: ('Goomy', c)}
    table = {iv: dict(zip(('name', 'cp', 'hp'), (nm,) + fit(nm, iv))) for iv, (nm, _) in names.items()}
    frames = []
    for iv, n in ((a, 6), (b, 7), (c, 6), (a, 6)):
        frames += [frame(iv) for _ in range(n)] + [bare()]       # one frame with no bars between the Pokemon
    items, log = run(frames, identify_by_spread(table))
    by = {i['name']: i for i in items}
    check('G5 the Pokemon with a bar at 0 is written', 'Psyduck' in by, sorted(by))
    p = by.get('Psyduck', {})
    check('G5 its attack IV is 0, from the bars, low confidence, method template', (p.get('atkIV'), p.get('defIV'), p.get('staIV')) == (0, 12, 9) and p.get('ivSource') == 'bar-measure'
          and p.get('barConfidence') == 'low' and p.get('barMethod') == 'template', p)
    check('G5 it carries its name, CP and HP from its own frames', p.get('cp') == table[b]['cp'] and p.get('hp') == table[b]['hp'], p)
    check('G5 the others are untouched: high confidence, warm', all(by[n].get('barConfidence') == 'high' and by[n].get('barMethod') == 'warm' for n in ('Turtwig', 'Goomy')), items)
    check('G5 no private field leaks into the output', not any(k.startswith('_') for it in items for k in it), [k for it in items for k in it if k.startswith('_')])
    gaps = [r for r in trace_records() if r['kind'] == 'gap' and r['frames'] >= 4]
    check('G5 the trace marks the recovered run', len(gaps) == 1 and gaps[0]['outcome'] == 'recovered_low_confidence_bars' and gaps[0]['recoveredSpreads'] == ['0/12/9'], gaps)

def g6():
    b = (0, 12, 9)
    a = (12, 10, 9)
    table = {a: dict(name='Turtwig', cp=648, hp=95), b: dict(name='Psyduck', cp=fit('Psyduck', b)[0], hp=fit('Psyduck', b)[1])}
    frames = [frame(a) for _ in range(6)] + [frame(b) for _ in range(3)] + [frame(a) for _ in range(6)]     # 3 frames of no bars between the Turtwigs
    items, log = run(frames, identify_by_spread(table))
    check('G6 a gap of 3 frames is not retried: the bar-0 Pokemon stays lost (old behaviour)', {i['name'] for i in items} == {'Turtwig'}, items)
    frames = [frame(a) for _ in range(3)] + [bare()] + [frame(b) for _ in range(6)] + [bare()] + [frame(a) for _ in range(1)]
    items, log = run(frames, identify_by_spread(table))
    check('G6 only 4 good frames: no layout, nothing invented for the long gap', 'Psyduck' not in {i['name'] for i in items}, items)

def v1():
    nm, iv = 'Noivern', (14, 13, 13)
    it = dict(name=nm, cp=2833, hp=169, atkIV=14, defIV=13, staIV=13, ivCandidateSets=[[14], [13], [13]], ivSuspect=True)
    check('V1 setup: the candidates for hp169 are 2811 and 2828', sorted(c for c, h in px._cp_hp_options(nm, [iv]) if h == 169) == [2811, 2828])
    kind, pick, votes = px._tally_cp_votes(it, [dict(cp=2828, hp=169), dict(cp=2828, hp=169), dict(cp=2833, hp=169), dict(cp=2811, hp=169)])
    check('V1 a fit wins by votes', kind == 'fit' and pick == (2828, 169), (kind, pick, votes))
    kind, pick, votes = px._tally_cp_votes(it, [dict(cp=2820, hp=169), dict(cp=2820, hp=169), dict(cp=2820, hp=169), dict(cp=2833, hp=169)])
    check('V1 no read fits, three agree on 2820: the one CP one digit away (2828, not 2811) is picked', kind == 'near' and pick == (2828, 169), (kind, pick, votes))
    kind, pick, votes = px._tally_cp_votes(it, [dict(cp=2821, hp=169), dict(cp=2821, hp=169)])
    check('V1 2821 is one digit from both 2811 and 2828: nothing picked', kind is None and pick is None, (kind, pick))
    kind, pick, votes = px._tally_cp_votes(it, [dict(cp=2820, hp=169)])
    check('V1 a single vote is not a majority: nothing picked', kind is None, (kind, pick))
    kind, pick, votes = px._tally_cp_votes(dict(it, cardMoving=True), [dict(cp=2828, hp=169)] * 3)
    check('V1 a read with the card moving is not trusted to vote', kind is None, (kind, pick))

def v2():
    base = dict(name='Noivern', hp=169, atkIV=14, defIV=13, staIV=13, ivCandidateSets=[[14], [13], [13]], barConfidence='high')
    a = dict(base, cp=2833, ivSuspect=True, _framePath='r1', _allPaths=['r1', 'a1', 'a2', 'a3'])
    b = dict(base, cp=None, hp=169, cpMissing=True, _framePath='r2', _allPaths=['r2', 'b1', 'b2'])
    c = dict(base, cp=2833, ivSuspect=True, cardMoving=True, _framePath='r3', _allPaths=['r3', 'c1', 'c2'])
    d = dict(base, cp=2833, ivSuspect=True, barConfidence='low', _framePath='r4', _allPaths=['r4', 'd1', 'd2'])
    e = dict(base, cp=2828, _framePath='r5', _allPaths=['r5', 'e1', 'e2'])
    calls = []
    def reader(paths):
        calls.append(list(paths))
        return [dict(name='Noivern', cp=2828, hp=169) for _ in paths]
    n = px.vote_cp_reads([a, b, c, d, e], reader=reader)
    check('V2 one batch, only the frames of the one eligible read (a read with no CP at all is left to the retry batch)', len(calls) == 1 and sorted(calls[0]) == ['a1', 'a2', 'a3'], calls)
    check('V2 one settled', n == 1, n)
    check('V2 ivSuspect read: cp 2828, cpRead 2833 kept, cpFixed, ivSuspect lifted', a['cp'] == 2828 and a.get('cpRead') == 2833 and a.get('cpFixed') and 'ivSuspect' not in a, a)
    check('V2 a read with no CP is not voted', b['cp'] is None and b.get('cpMissing') and 'cpFixed' not in b, b)
    check('V2 cardMoving, low confidence and settled reads untouched', c['cp'] == 2833 and c.get('ivSuspect') and d['cp'] == 2833 and d.get('ivSuspect') and e['cp'] == 2828 and 'cpFixed' not in e)

def v3():
    iv = (14, 13, 13)
    reads = {'fresh': 0}
    table = {iv: dict(name='Noivern', cp=None, hp=169)}
    frames = [frame(iv) for _ in range(7)] + [bare()] + [frame((12, 10, 9)) for _ in range(6)] + [bare()]
    other = {(12, 10, 9): dict(name='Turtwig', cp=648, hp=95)}

    def make(vote_cp):
        n = [0]
        def identify(paths):
            n[0] += 1
            out = []
            for p in paths:
                m = px.measure_appraisal_bars_any(p)
                if (m['atk'], m['def'], m['sta']) == (12, 10, 9):
                    out.append(dict(other[(12, 10, 9)]))
                elif n[0] == 1:
                    out.append(dict(name='Noivern', cp=None, hp=169))
                else:
                    out.append(dict(name='Noivern', cp=vote_cp(n[0]), hp=169))
            return out
        return identify
    items, log = run(frames, make(lambda n: 2833 if n <= 3 else 2828))
    nv = [i for i in items if i['name'] == 'Noivern']
    check('V3 the vote settles the CP: 2828, cpFixed, no ivSuspect, no cpCandidates', len(nv) == 1 and nv[0]['cp'] == 2828 and nv[0].get('cpFixed') and not nv[0].get('ivSuspect') and 'cpCandidates' not in nv[0], nv)
    check('V3 the Turtwig is untouched', any(i['name'] == 'Turtwig' and i['cp'] == 648 for i in items), items)
    check('V3 the trace carries the votes', any(r.get('cpVotes') for r in trace_records() if r['kind'] == 'sighting'))
    items, log = run(frames, make(lambda n: 2833))
    nv = [i for i in items if i['name'] == 'Noivern']
    check('V3 nothing settles: cp stays 2833, ivSuspect stays, cpCandidates keeps the CPs the IVs allow', len(nv) == 1 and nv[0]['cp'] == 2833 and nv[0].get('ivSuspect') and nv[0].get('cpCandidates') == [2811, 2828], nv)

for t in (g1, g2, g3, g4, g5, g6, v1, v2, v3):
    t()
print('\n%s' % ('ALL OK' if not fails else 'FAILED: ' + ', '.join(fails)))
sys.exit(1 if fails else 0)
