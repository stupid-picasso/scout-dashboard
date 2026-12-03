#!/usr/bin/env python3
"""import_mega_levels.py writes the candy to unlock the second charged move (thirdMove.candyToUnlock) as the 5th field of each SPECIES_GM row:
"atk,def,sta|Types|buddyKm|stardust|candy". Runs the importer through the gm_lib golden harness on scripts/fixtures/import_candy_gm.json
(real-shaped templates: Riolu 10000/25, Lucario 75000/75, Leafeon 75000/50, Smeargle candy only, Ditto without a thirdMove)."""
import json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPTS = os.path.join(ROOT, 'scripts')
sys.path.insert(0, os.path.join(SCRIPTS, 'fixtures', 'gm'))
import harness

harness.GM_FILE = os.path.join(SCRIPTS, 'fixtures', 'import_candy_gm.json')
fails = []


def check(name, ok, detail=''):
    print(('ok   ' if ok else 'FAIL ') + name + ('' if ok else '  ' + str(detail)[:300]))
    if not ok:
        fails.append(name)


r = harness.run_one(SCRIPTS, 'mega_levels', ())
check('importer exits 0', r['exit'] == 0, r['stderr'])
m = re.search(r'const SPECIES_GM = (\{.*?\});\n', r['mechanics'])
rows = json.loads(m.group(1)) if m else {}
check('SPECIES_GM block written', len(rows) == 7, rows)
check('Riolu row ends |10000|25', rows.get('447') == '100,90,120|Fighting|3|10000|25', rows.get('447'))
check('Lucario row ends |75000|75', rows.get('448') == '100,90,120|Fighting|3|75000|75', rows.get('448'))
check('Leafeon: candy is the data, not the stardust tier (75000 stardust, 50 candy)', rows.get('470', '').endswith('|75000|50'), rows.get('470'))
check('Smeargle: candy only, stardust empty', rows.get('235', '').endswith('|3||9999999'), rows.get('235'))
check('Ditto without a thirdMove: both empty', rows.get('132', '').endswith('|3||'), rows.get('132'))
check('every row has exactly 5 fields', all(len(v.split('|')) == 5 for v in rows.values()), rows)
sys.exit(1 if fails else 0)
