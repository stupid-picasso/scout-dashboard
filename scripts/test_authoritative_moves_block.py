#!/usr/bin/env python3
"""AUTHORITATIVE_MOVES is a generated block (scripts/update_authoritative_moves.py), refreshed by the weekly data workflow.
No network: a small inline game master stands in for the real one."""
import os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'scripts'))
import gm_lib
import update_authoritative_moves as U

fails = []


def check(name, ok, detail=''):
    print(('ok   ' if ok else 'FAIL ') + name + ('' if ok else '  ' + str(detail)[:300]))
    if not ok:
        fails.append(name)


def ms(tid, mid, typ, power, energy, dur):
    s = {'movementId': mid, 'pokemonType': 'POKEMON_TYPE_' + typ, 'durationMs': dur, 'energyDelta': energy}
    if power is not None:
        s['power'] = power
    return {'templateId': tid, 'data': {'moveSettings': s}}


GM = [ms('V0001_MOVE_TACKLE_FAST', 'TACKLE_FAST', 'NORMAL', 5, 5, 500), ms('V0002_MOVE_SLUDGE_BOMB', 'SLUDGE_BOMB', 'POISON', 80, -50, 2300),
      ms('V0593_MOVE_DIVE', 593, 'WATER', 70, -33, 3300),
      ms('V0870_MOVE_TEMP_EVOLUTION_MEGA_V0870_POKEMON_FALINKS', 870, 'NORMAL', 1, -100, 1000),
      ms('V0287_MOVE_YAWN_FAST', 'YAWN_FAST', 'NORMAL', None, 13, 1500),
      {'templateId': 'COMBAT_V0002_MOVE_SLUDGE_BOMB', 'data': {'combatMove': {'uniqueId': 'SLUDGE_BOMB', 'power': 90, 'energyDelta': -50}}}]
U.MIN_MOVES = 2

# the real file
mech = open(os.path.join(ROOT, 'pokemon-mechanics.js'), encoding='utf-8').read()
check('pokemon-mechanics.js has the AUTHORITATIVE_MOVES generated block', 'GENERATED BLOCK: AUTHORITATIVE_MOVES (update_authoritative_moves.py)' in mech and '// END GENERATED BLOCK: AUTHORITATIVE_MOVES' in mech)
check('the block is on gm_lib.BLOCK_ORDER', 'AUTHORITATIVE_MOVES' in gm_lib.BLOCK_ORDER)
cur = U.parse_literal(mech)
check('the table in the file parses (300+ moves)', len(cur) >= 300, len(cur))
check('rewriting the file from its own table changes nothing (the generator writes the file\'s exact format)', U.apply(mech, cur)[0] == mech)
check('the table holds Dive, Glaive Rush, Plasma Fists and Snipe Shot from the dump', all(k in cur for k in ('dive', 'glaive rush', 'plasma fists', 'snipe shot')))
wf = open(os.path.join(ROOT, '.github', 'workflows', 'update-pvpoke-data.yml'), encoding='utf-8').read()
check('the weekly data workflow runs the generator', 'python scripts/update_authoritative_moves.py' in wf)

# the generator
moves = U.moves_from_gm(GM)
check('Gym & Raid numbers are used, not the PvP combatMove ones', moves.get('sludge bomb', {}).get('power') == 80, moves)
check('a "temp evolution" animation row is not a move', not any(k.startswith('temp evolution') for k in moves), list(moves))
check('a move whose movementId is a bare number is named from its template id (Dive)', moves.get('dive', {}).get('power') == 70, list(moves))
check('a move with no power in the game master is skipped, not written as NaN', 'yawn' not in moves)
stub = 'a\n' + 'const AUTHORITATIVE_MOVES = {\n  "tackle": { type: "Normal", power: 5, energy: 5, durationMs: 500, kind: "fast" },\n};\nb\n'
new, added, changed = U.apply(stub, moves)
check('the first run wraps the literal in the markers and adds the new move', new.count('// GENERATED BLOCK: AUTHORITATIVE_MOVES') == 1 and new.count('// END GENERATED BLOCK: AUTHORITATIVE_MOVES') == 1 and added == ['dive', 'sludge bomb'] and changed == [], (added, changed))
new2, a2, c2 = U.apply(new, moves)
check('a second run changes nothing', new2 == new and not a2 and not c2)
try:
    U.apply(new, {'sludge bomb': moves['sludge bomb'], 'x': moves['sludge bomb']})
    check('a result that drops a move the file has is refused', False, 'no error')
except SystemExit as e:
    check('a result that drops a move the file has is refused', 'missing' in str(e), e)
U.MIN_MOVES = 300
try:
    U.apply(new, moves)
    check('a tiny game master is refused', False, 'no error')
except SystemExit as e:
    check('a tiny game master is refused', 'only 3 moves' in str(e), e)

print('%d failed' % len(fails))
sys.exit(1 if fails else 0)
