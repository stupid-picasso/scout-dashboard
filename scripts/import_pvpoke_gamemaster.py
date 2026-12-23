#!/usr/bin/env python3
"""
import_pvpoke_gamemaster.py — species info and PvP fast-move numbers from
PvPoke's open-source game master, written into pokemon-mechanics.js.

WHAT IT STORES
--------------
PVP_FAST_MOVES   fast move id -> [type, power, turns, energyGain]  (PvP numbers,
                 which differ from the raid numbers in AUTHORITATIVE_MOVES)
SPECIES_META     species id -> "type1/type2|buddyKm|secondChargedMoveStardust"
                 for every released species. Types here mean the app no longer
                 needs the AI type lookup to know a Pokemon's typing.
PVP_CHARGED_MOVES charged move id -> [type, power, energy, buffs, buffTarget, chance]  (PvP numbers; buffs is
                 [attackStages, defenseStages] or 0, buffTarget "self"/"opponent", chance 0-1). Used by the
                 1v1 battle simulator.
PVP_SIM_GREAT / PVP_SIM_ULTRA
                 the 150 best-ranked species per league as [id, atk, def, hp, fast, charged1, charged2] (PvPoke's
                 default spread and moveset): the opponent pool the simulator fights.
PVP_SIM_LITTLE / PVP_SIM_MASTER
                 the same for Little Cup and Master League, 60 species each.
PVP_META_GREAT / PVP_META_ULTRA
                 the 25 best-ranked species in each league as
                 [id, atk, def, hp, fastMoveId] using PvPoke's default spread.
                 These are the opponents the IV breakpoint analysis measures
                 damage against.

SOURCES
-------
https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/gamemaster/moves.json
https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/gamemaster/pokemon.json
https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/rankings/all/overall/rankings-1500.json
https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/rankings/all/overall/rankings-2500.json
https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/rankings/little/overall/rankings-500.json
https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/rankings/all/overall/rankings-10000.json

USAGE
-----
    python3 scripts/import_pvpoke_gamemaster.py

Rewrites the PVPOKE_GM GENERATED BLOCK in pokemon-mechanics.js (same convention
as the other import_*.py scripts).
"""
import json

import gm_lib

BASE = "https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/"
MOVES_URL = BASE + "gamemaster/moves.json"
POKEMON_URL = BASE + "gamemaster/pokemon.json"
GREAT_URL = BASE + "rankings/all/overall/rankings-1500.json"
ULTRA_URL = BASE + "rankings/all/overall/rankings-2500.json"
LITTLE_URL = BASE + "rankings/little/overall/rankings-500.json"
MASTER_URL = BASE + "rankings/all/overall/rankings-10000.json"
MECH_PATH = "pokemon-mechanics.js"
META_SIZE = 25
# Fewer entries than these (live: 99 / 256 / 1624 / 150 / 25) mean a file is empty or changed shape: nothing is written.
MIN_FAST = 30
MIN_CHARGED = 80
MIN_SPECIES = 500
MIN_SIM = 100
MIN_META = 20
MIN_SIM_SMALL = 50          # Little and Master pools (60 rows each)


def fetch(url):
    return gm_lib.fetch_json(url, timeout=60)


def fast_moves(moves):
    out = {}
    for m in moves:
        # Fast moves gain energy and cost none.
        if m.get("energyGain", 0) > 0 and not m.get("energy"):
            turns = m.get("turns") or max(1, round(m.get("cooldown", 500) / 500))
            out[m["moveId"].lower()] = [m["type"].capitalize(), m["power"], turns, m["energyGain"]]
    return out


def charged_moves(moves):
    out = {}
    for m in moves:
        if m.get("energy", 0) > 0:
            buffs = m.get("buffs")
            b = [buffs[0], buffs[1]] if buffs and any(buffs) else 0
            chance = float(m.get("buffApplyChance", 1) or 1) if b else 0
            out[m["moveId"].lower()] = [m["type"].capitalize(), m["power"], m["energy"], b, (m.get("buffTarget") or "self") if b else "", chance]
    return out


def sim_list(rankings, n=150):
    rows = []
    for row in rankings:
        st = row.get("stats") or {}
        ms = row.get("moveset") or []
        if len(ms) < 2 or "atk" not in st:
            continue
        rows.append([row["speciesId"].lower(), round(st["atk"], 2), round(st["def"], 2), round(st["hp"]), ms[0].lower(), ms[1].lower(), (ms[2] if len(ms) > 2 else "").lower()])
        if len(rows) >= n:
            break
    return rows


def species_meta(pokemon):
    out = {}
    for p in pokemon:
        if p.get("released") is False:
            continue
        types = [t for t in p.get("types", []) if t and t != "none"]
        if not types:
            continue
        sid = p["speciesId"].lower()
        out[sid] = "%s|%s|%s" % ("/".join(types), p.get("buddyDistance", ""), p.get("thirdMoveCost", ""))
    return out


def meta_list(rankings):
    rows = []
    for row in rankings:
        st = row.get("stats") or {}
        moveset = row.get("moveset") or []
        if not moveset or "atk" not in st:
            continue
        rows.append([row["speciesId"].lower(), round(st["atk"], 2), round(st["def"], 2), round(st["hp"]), moveset[0].lower()])
        if len(rows) >= META_SIZE:
            break
    return rows


def main():
    fm = fast_moves(fetch(MOVES_URL))
    sm = species_meta(fetch(POKEMON_URL))
    mv = fetch(MOVES_URL)
    cm = charged_moves(mv)
    great_rank, ultra_rank = fetch(GREAT_URL), fetch(ULTRA_URL)
    great, ultra = meta_list(great_rank), meta_list(ultra_rank)
    sim_g, sim_u = sim_list(great_rank), sim_list(ultra_rank)
    sim_l, sim_m = sim_list(fetch(LITTLE_URL), n=60), sim_list(fetch(MASTER_URL), n=60)
    if len(fm) < MIN_FAST or len(cm) < MIN_CHARGED or len(sm) < MIN_SPECIES or min(len(sim_g), len(sim_u)) < MIN_SIM or min(len(great), len(ultra)) < MIN_META or min(len(sim_l), len(sim_m)) < MIN_SIM_SMALL:
        raise SystemExit("PvPoke game master changed shape (%d fast moves, %d charged, %d species, sim pool %d/%d, meta %d/%d); keeping old data"
                         % (len(fm), len(cm), len(sm), len(sim_g), len(sim_u), len(great), len(ultra)))
    print(f"charged moves: {len(cm)}, sim pool great/ultra: {len(sim_g)}/{len(sim_u)}, little/master: {len(sim_l)}/{len(sim_m)}")
    print(f"fast moves: {len(fm)}, species: {len(sm)}, meta great/ultra: {len(great)}/{len(ultra)}")
    print("  spot-check bulbasaur:", sm.get("bulbasaur"), "| acid:", fm.get("acid"), "| top great:", great[0])

    block = (
        "// GENERATED BLOCK: PVPOKE_GM (import_pvpoke_gamemaster.py) — do not hand-edit\n"
        "const PVP_FAST_MOVES = " + json.dumps(fm, separators=(",", ":")) + ";\n"
        "const SPECIES_META = " + json.dumps(sm, separators=(",", ":")) + ";\n"
        "const PVP_CHARGED_MOVES = " + json.dumps(cm, separators=(",", ":")) + ";\n"
        "const PVP_SIM_GREAT = " + json.dumps(sim_g, separators=(",", ":")) + ";\n"
        "const PVP_SIM_ULTRA = " + json.dumps(sim_u, separators=(",", ":")) + ";\n"
        "const PVP_SIM_LITTLE = " + json.dumps(sim_l, separators=(",", ":")) + ";\n"
        "const PVP_SIM_MASTER = " + json.dumps(sim_m, separators=(",", ":")) + ";\n"
        "const PVP_META_GREAT = " + json.dumps(great, separators=(",", ":")) + ";\n"
        "const PVP_META_ULTRA = " + json.dumps(ultra, separators=(",", ":")) + ";\n"
        "// END GENERATED BLOCK: PVPOKE_GM"
    )
    with open(MECH_PATH, "r", encoding="utf-8") as f:
        src = f.read()
    existed = bool(gm_lib.block_pattern("PVPOKE_GM").search(src))
    src = gm_lib.replace_block(src, "PVPOKE_GM", block, before="function pvpTierFor(name, isShadow, leagueKey) {")
    print("Updated existing PVPOKE_GM block." if existed else "Inserted new PVPOKE_GM block before pvpTierFor().")
    with open(MECH_PATH, "w", encoding="utf-8") as f:
        f.write(src)


if __name__ == "__main__":
    main()
