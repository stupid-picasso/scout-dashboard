#!/usr/bin/env python3
"""test_iv_read_repair.py - the digit/prefix CP repair and the HP off-by-one repair of finalize_reads, on REAL misreads of the owner's
recordings (Turtwig 64/95 -> 648, Psyduck 79/102 -> 797, Goomy 69/91 -> 695, Zapdos HP 130 -> 129), offline (no Gemini, no frames).

What the CP/HP check could not do before: with every other frame reading the same impossible CP (one middle frame, same misread), the vote
failed and the sighting was only flagged cpSuspect, so it matched no roster row. Now the IVs measured off the bars decide:
  R1 a truncated CP (prefix of the true one) is extended when exactly one CP is possible for the IVs (+HP): cpFixed, read kept as cpRead
  R2 no unique candidate (Goomy with the bar IVs of the first run) -> cpSuspect, nothing guessed; no IVs -> cpSuspect
  R3 the HP one off from the only HP the CP + IVs allow is corrected (hpFixed, hpRead); two off is not touched (ivSuspect)
  R4 good reads and the output keys the app reads are unchanged
USAGE: python3 scripts/test_iv_read_repair.py
"""
import os, sys, tempfile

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

def bar(name, cp, hp, iv):
    """A read as the pipeline writes it: the measured IVs plus the candidate spreads the bars allowed."""
    return dict(name=name, cp=cp, hp=hp, atkIV=iv[0], defIV=iv[1], staIV=iv[2], ivCandidateSets=[[iv[0]], [iv[1]], [iv[2]]])

def run(read, other=None):
    """finalize_reads on one sighting whose other frames read the same thing (or `other`)."""
    it = dict(read, _framePath='mid.png', _groupPaths=['first.png', 'mid.png', 'last.png'])
    px.finalize_reads([it], reader=lambda paths: [dict(other or {'name': it['name'], 'cp': it['cp'], 'hp': it['hp']}) for _ in paths])
    return it

def r1():
    for name, cp, hp, iv, truth in (('Turtwig', 64, 95, (10, 14, 14), 648), ('Psyduck', 79, 102, (8, 13, 13), 797), ('Goomy', 69, 91, (11, 14, 4), 695)):
        it = run(bar(name, cp, hp, iv))
        check('R1 %s %d/%d -> %d (cpFixed, cpRead kept)' % (name, cp, hp, truth),
              it['cp'] == truth and it['hp'] == hp and it.get('cpFixed') is True and it.get('cpRead') == cp and not it.get('cpSuspect'), it)
    # an unsure read: the candidate spreads all agree on the one CP
    it = run(dict(name='Turtwig', cp=64, hp=95, atkIV=10, defIV=14, staIV=14, ivCandidateSets=[[10], [14], [14]]))
    check('R1 an unsure read with one candidate spread is repaired too', it['cp'] == 648 and it.get('cpFixed') is True, it)

def r2():
    it = run(bar('Goomy', 69, 91, (11, 14, 6)))
    check('R2 Goomy with IVs that allow no CP nearby: kept, cpSuspect', it['cp'] == 69 and it.get('cpSuspect') is True and not it.get('cpFixed'), it)
    it = run(dict(name='Turtwig', cp=64, hp=95, atkIV=9, defIV=14, staIV=14))
    check('R2 bare IVs with no candidate spreads (not off the bars): kept, cpSuspect', it['cp'] == 64 and it.get('cpSuspect') is True and not it.get('cpFixed'), it)
    it = run(dict(name='Turtwig', cp=64, hp=95))
    check('R2 no IVs read: kept, cpSuspect', it['cp'] == 64 and it.get('cpSuspect') is True and not it.get('cpFixed'), it)
    # two candidate spreads that give two different CPs near the read: not unique, not guessed
    a = px._cp_hp_options('Turtwig', [(10, 14, 14)]); b = px._cp_hp_options('Turtwig', [(9, 14, 14)])
    it = run(dict(name='Turtwig', cp=64, hp=95, atkIV=10, defIV=14, staIV=14, ivCandidateSets=[[9, 10], [14], [14]]))
    check('R2 an unsure read whose spreads give two nearby CPs: cpSuspect', it['cp'] == 64 and it.get('cpSuspect') is True and not it.get('cpFixed'),
          (it, sorted(c for c, h in a if h == 95 and 640 <= c < 650), sorted(c for c, h in b if h == 95 and 640 <= c < 650)))

def r3():
    it = run(bar('Zapdos', 1945, 130, (10, 13, 10)))
    check('R3 Zapdos HP 130 -> 129 (hpFixed, hpRead kept)', it['hp'] == 129 and it['cp'] == 1945 and it.get('hpFixed') is True and it.get('hpRead') == 130 and not it.get('ivSuspect'), it)
    it = run(bar('Zapdos', 1945, 131, (10, 13, 10)))
    check('R3 HP two off is not touched (ivSuspect)', it['hp'] == 131 and not it.get('hpFixed') and it.get('ivSuspect') is True, it)

def r4():
    good = bar('Zapdos', 1945, 129, (10, 13, 10))
    it = run(good)
    check('R4 a good read gets no repair flags', all(k not in it for k in ('cpFixed', 'hpFixed', 'cpSuspect', 'ivSuspect', 'cpRead', 'hpRead')), it)
    check('R4 check_read is ok for every repaired result', all(px.check_read(run(r)) == 'ok' for r in (
        bar('Turtwig', 64, 95, (10, 14, 14)), bar('Goomy', 69, 91, (11, 14, 4)), bar('Zapdos', 1945, 130, (10, 13, 10)))))

for name, fn in (('R1', r1), ('R2', r2), ('R3', r3), ('R4', r4)):
    try:
        fn()
    except Exception as e:
        check(name + ' ran without error', False, repr(e))
print('%d checks failed: %s' % (len(fails), ', '.join(fails)) if fails else 'all checks passed')
sys.exit(1 if fails else 0)
