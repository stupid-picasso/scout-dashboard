#!/usr/bin/env python3
"""test_trace_lookup.py - scripts/trace_lookup.py reads the IV trace (sightings.jsonl) without changing it.
  L1 same species, accent/case/form-suffix tolerant; other species not listed
  L2 ranking: CP match, HP match, CP one digit off, CP prefix; each line shows outcome and reason
  L3 CP/HP may be null; a species with no sighting says so
  L4 --summary: counts per outcome and the species that are not written
  L5 read-only: the file is unchanged, the script imports stdlib only
USAGE: python3 scripts/test_trace_lookup.py
"""
import json, os, subprocess, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPT = os.path.join(ROOT, 'scripts', 'trace_lookup.py')
fails = []
def check(name, ok, detail=''):
    print(('ok   ' if ok else 'FAIL ') + name + ('' if ok else '  ' + str(detail)))
    if not ok: fails.append(name)

def rec(i, name, cp, hp, outcome, reason='', final=True):
    r = {'kind': 'sighting', 'sighting': i, 'firstFrame': i * 10, 'lastFrame': i * 10 + 4, 'frames': 5, 'tFirst': i * 1.5, 'atBest': True,
         'raw': {'name': name, 'cp': cp, 'hp': hp}, 'outcome': outcome, 'reason': reason}
    if final:
        r['final'] = {'name': name, 'cp': cp, 'hp': hp}
    return r

RECS = [rec(0, 'Flabébé', 123, 40, 'written'), rec(1, 'Pumpkaboo', 500, 60, 'written'), rec(2, 'pumpkaboo-average', 510, 61, 'merged_duplicate_into:pumpkaboo|510|61', 'same spread'),
        rec(3, 'Ledyba', 354, 61, 'skipped_no_name', 'name not usable', final=False), rec(4, 'Ledyba', 3, 99, 'dropped_swipe_fragment', 'clipped copy'),
        rec(5, 'Ledyba', 800, 61, 'written_incomplete', 'kept with cp missing'), rec(6, 'Ledyba', 9, 10, 'written'),
        rec(7, 'Zzzqx', 1, 1, 'skipped_no_name', 'junk')]
TMP = tempfile.mkdtemp()
PATH = os.path.join(TMP, 'sightings.jsonl')
with open(PATH, 'w', encoding='utf8') as f:
    for r in RECS:
        f.write(json.dumps(r, ensure_ascii=False) + '\n')
BEFORE = open(PATH, 'rb').read()

def run(*args):
    p = subprocess.run([sys.executable, SCRIPT, PATH] + list(args), capture_output=True, text=True)
    return p.returncode, p.stdout

rc, out = run('FLABEBE 123 40')
check('L1 accent/case-insensitive', rc == 0 and 'Flabébé' in out and 'Ledyba' not in out, out)
rc, out = run('Pumpkaboo null null')
check('L1 form suffix tolerant (pumpkaboo-average listed with Pumpkaboo)', out.count('#1 ') == 1 and out.count('#2 ') == 1, out)

rc, out = run('Ledyba 354 61')
lines = [l for l in out.splitlines() if l.startswith('  [')]
check('L2 four Ledyba sightings listed, no other species', len(lines) == 4 and 'Flabébé' not in out, out)
check('L2 exact CP first', lines[0].startswith('  [CP match]') and '#3 ' in lines[0], lines)
check('L2 then the HP match', lines[1].startswith('  [HP match]') and '#5 ' in lines[1], lines)
check('L2 then the CP prefix, then the rest', lines[2].startswith('  [CP 2 digits/prefix]') and '#4 ' in lines[2] and lines[3].startswith('  [same species]'), lines)
check('L2 outcome and reason on each line', 'skipped_no_name' in lines[0] and 'name not usable' in lines[0] and 'dropped_swipe_fragment' in lines[2], lines)
rc, out = run('Ledyba 355 98')
check('L2 CP one digit off ranks above a prefix', [l for l in out.splitlines() if l.startswith('  [')][0].startswith('  [CP 1 digit]'), out)

rc, out = run('Lapras null 130', 'Zzzqx 1 null')
check('L3 a species never seen says so, several queries in one call', 'no sighting of this species' in out and 'Zzzqx' in out and 'skipped_no_name' in out, out)
rc, out = run('Ledyba null 61')
check('L3 null CP: ranked on the HP', [l for l in out.splitlines() if l.startswith('  [')][0].startswith('  [HP match]'), out)

rc, out = run('--summary')
check('L4 counts per outcome', 'written ' in out and 'skipped_no_name' in out and 'merged_duplicate_into' in out and 'dropped_swipe_fragment' in out, out)
tail = out.split('not written:')[1] if 'not written:' in out else ''
check('L4 species with a record that is not written', 'ledyba' in tail and 'zzzqx' in tail and 'flabebe' not in tail, out)

check('L5 read-only: the file is unchanged', open(PATH, 'rb').read() == BEFORE)
src = open(SCRIPT, encoding='utf8').read()
mods = {l.split()[1].split(',')[0] for l in src.splitlines() if l.startswith('import ')}
check('L5 stdlib only', mods <= {'json', 're', 'sys', 'unicodedata'}, mods)
print('%d checks failed: %s' % (len(fails), ', '.join(fails)) if fails else 'all checks passed')
sys.exit(1 if fails else 0)
