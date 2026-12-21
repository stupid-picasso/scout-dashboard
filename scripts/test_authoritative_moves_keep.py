#!/usr/bin/env python3
"""A move the game master dropped must not stop the weekly refresh (scripts/update_authoritative_moves.py main()):
the old row is kept, a ::warning:: is printed, and the new and changed moves still land. apply() itself still refuses by default.
No network: an inline game master and a temp copy of the stub file."""
import contextlib, io, json, os, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'scripts'))
import update_authoritative_moves as U

fails = []


def check(name, ok, detail=''):
    print(('ok   ' if ok else 'FAIL ') + name + ('' if ok else '  ' + str(detail)[:300]))
    if not ok:
        fails.append(name)


def ms(tid, mid, typ, power, energy, dur):
    return {'templateId': tid, 'data': {'moveSettings': {'movementId': mid, 'pokemonType': 'POKEMON_TYPE_' + typ, 'durationMs': dur, 'energyDelta': energy, 'power': power}}}


U.MIN_MOVES = 2
stub = ('a\nconst AUTHORITATIVE_MOVES = {\n  "tackle": { type: "Normal", power: 5, energy: 5, durationMs: 500, kind: "fast" },\n'
        '  "old move": { type: "Fire", power: 40, energy: 40, durationMs: 2000, kind: "charged" },\n};\nb\n')
gm = [ms('V0001_MOVE_TACKLE_FAST', 'TACKLE_FAST', 'NORMAL', 6, 5, 500), ms('V0002_MOVE_SLUDGE_BOMB', 'SLUDGE_BOMB', 'POISON', 80, -50, 2300)]

# apply(): strict by default, keeps the old row on request
try:
    U.apply(stub, U.moves_from_gm(gm))
    check('apply() still refuses a dropped move by default', False, 'no error')
except SystemExit as e:
    check('apply() still refuses a dropped move by default', 'missing' in str(e), e)
buf = io.StringIO()
with contextlib.redirect_stdout(buf):
    new, added, changed = U.apply(stub, U.moves_from_gm(gm), keep_dropped=True)
check('keep_dropped keeps the old row', '"old move"' in new and 'power: 40' in new)
check('keep_dropped still adds and changes', added == ['sludge bomb'] and changed == ['tackle'], (added, changed))
check('keep_dropped prints a ::warning:: naming the move', '::warning::' in buf.getvalue() and 'old move' in buf.getvalue(), buf.getvalue())

# main(): the whole run, on temp files
with tempfile.TemporaryDirectory() as d:
    mech = os.path.join(d, 'pokemon-mechanics.js')
    gmp = os.path.join(d, 'gm.json')
    open(mech, 'w', encoding='utf-8').write(stub)
    json.dump(gm, open(gmp, 'w'))
    U.MECH_PATH = mech
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            U.main([gmp])
        ran = True
    except SystemExit as e:
        ran = False
    out = open(mech, encoding='utf-8').read()
    check('main() does not exit when the game master drops a move', ran)
    check('main() wrote the new move, the changed move and kept the old one', ran and '"sludge bomb"' in out and 'power: 6' in out and '"old move"' in out, out)
    check('main() printed the warning', '::warning::' in buf.getvalue(), buf.getvalue())

print('%d failed' % len(fails))
sys.exit(1 if fails else 0)
