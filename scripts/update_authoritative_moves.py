#!/usr/bin/env python3
"""
update_authoritative_moves.py — writes the AUTHORITATIVE_MOVES GENERATED BLOCK in pokemon-mechanics.js from Niantic's game master.

The table used to be pasted in by hand from scripts/import_move_data.py's snippet file, so a new move (or a rebalance) only reached
the app when somebody remembered to. This script does the paste: it converts the game master with import_move_data.convert (Gym & Raid
`moveSettings`, never PvP `combatMove`), drops what is not a real move, and replaces the block between its markers. The weekly
data workflow (update-pvpoke-data.yml) runs it on the game master it already downloads.

Left out on purpose
  - "temp evolution ..." rows: templates whose movementId is a bare number and whose id is a Mega Evolution animation, not a move.
  - HELD_BACK: moves the game master now holds but the app's tests still list as unresolved
    (scripts/test_tier_data_integrity.js KNOWN_UNRESOLVED_MOVES says an entry that resolves fails the test). Delete a name here in the
    same change that removes it from that list; or run with --include-held-back to write them.

Safety: it refuses to write when the game master gave fewer than MIN_MOVES moves, or when a move the file already has is missing from
the result (a changed game master shape must not quietly shrink the table). It prints what it added, changed and removed.

Usage: python3 scripts/update_authoritative_moves.py [path-to-latest.json] [--include-held-back]
"""
import json, os, re, sys

import gm_lib
import import_move_data

MECH_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "pokemon-mechanics.js")
MIN_MOVES = 300
HELD_BACK = {"dive", "glaive rush", "plasma fists", "snipe shot"}
BLOCK = "AUTHORITATIVE_MOVES"
LITERAL = re.compile(r"const AUTHORITATIVE_MOVES = \{\n.*?\n\};", re.S)
ROW = re.compile(r'\s*("[^"]+"): \{ type: "(\w+)", power: (\d+), energy: (\d+), durationMs: (\d+), kind: "(\w+)"')


def moves_from_gm(gm, include_held_back=False):
    moves, _skipped = import_move_data.convert(gm)
    out = {}
    for k, v in moves.items():
        if k.startswith("temp evolution"):
            continue
        if k in HELD_BACK and not include_held_back:
            continue
        out[k] = v
    return out


def parse_literal(text):
    m = LITERAL.search(text)
    cur = {}
    if m:
        for line in m.group(0).split("\n"):
            r = ROW.match(line)
            if r:
                cur[json.loads(r.group(1))] = dict(type=r.group(2), power=int(r.group(3)), energy=int(r.group(4)), durationMs=int(r.group(5)), kind=r.group(6))
    return cur


def apply(text, moves):
    cur = parse_literal(text)
    gone = sorted(k for k in cur if k not in moves)
    if len(moves) < MIN_MOVES:
        raise SystemExit("update_authoritative_moves: only %d moves came out of the game master (need %d+); not writing" % (len(moves), MIN_MOVES))
    if gone:
        raise SystemExit("update_authoritative_moves: %d move(s) the file has are missing from the game master (%s); not writing" % (len(gone), ", ".join(gone[:8])))
    block = gm_lib.block_text(BLOCK, "update_authoritative_moves.py", import_move_data.to_js_object_literal(moves))
    if gm_lib.block_pattern(BLOCK).search(text):
        new = gm_lib.replace_block(text, BLOCK, block)
    elif LITERAL.search(text):
        new = LITERAL.sub(lambda _: block, text, count=1)
    else:
        raise SystemExit("update_authoritative_moves: no AUTHORITATIVE_MOVES table in the file")
    added = sorted(k for k in moves if k not in cur)
    changed = sorted(k for k in moves if k in cur and cur[k] != moves[k])
    return new, added, changed


def main(argv):
    args = [a for a in argv if not a.startswith("--")]
    held = "--include-held-back" in argv
    moves = moves_from_gm(gm_lib.game_master(args[0] if args else None), held)
    with open(MECH_PATH, encoding="utf-8") as f:
        text = f.read()
    new, added, changed = apply(text, moves)
    if new != text:
        with open(MECH_PATH, "w", encoding="utf-8") as f:
            f.write(new)
    print("AUTHORITATIVE_MOVES: %d moves; added %d%s; changed %d%s" % (len(moves), len(added), " (%s)" % ", ".join(added[:10]) if added else "", len(changed), " (%s)" % ", ".join(changed[:10]) if changed else ""))


if __name__ == "__main__":
    main(sys.argv[1:])
