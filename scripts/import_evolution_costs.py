#!/usr/bin/env python3
"""
import_evolution_costs.py — the two evolution costs the candy table and the branch table do not carry, from the game master,
written as the EVOLUTION_COSTS GENERATED BLOCK in pokemon-mechanics.js:
    EVOLUTION_COSTS = {"purified": {"magikarp": 360, "dratini": 22, ...}, "item": {"gimmighoul": 999}}

  purified  candyCostPurified, only where it differs from the normal cost. Keys follow REAL_EVOLUTION_TABLE (species, or
            species|form) and describe the same step (the table's one target). A branch's own Purified cost sits on its
            EVOLUTION_BRANCHES row (candyP).
  item      evolutionItemRequirementCost (how many of the evolution item one evolution uses) where it is not 1, for the
            species whose single step needs it (Gimmighoul: 999 coins). Applin's per-branch 20 is on its branch rows (itemCost).

Usage: python scripts/import_evolution_costs.py [path-to-latest.json]   (downloads it when no path is given)
"""
import json, sys

sys.path.insert(0, __file__.rsplit("/", 1)[0] if "/" in __file__ else ".")
import gm_lib
from import_evolution_data import extract_evolutions, pretty_name

MECH_PATH = "pokemon-mechanics.js"
MIN_PURIFIED = 50   # fewer Purified discounts than this means the game master changed shape


def costs_of(gm):
    purified = {k: r["candyPurified"] for k, r in extract_evolutions(gm).items() if r.get("candyPurified") is not None}
    item = {}
    for entry in gm:
        if "COPY" in entry.get("templateId", ""):
            continue
        ps = (entry.get("data") or {}).get("pokemonSettings")
        if not ps or not ps.get("pokemonId"):
            continue
        key = pretty_name(ps["pokemonId"]).lower()
        costs = {b["evolutionItemRequirementCost"] for b in ps.get("evolutionBranch", [])
                 if b.get("evolution") and not b.get("temporaryEvolution") and (b.get("evolutionItemRequirementCost") or 1) != 1}
        if len(costs) == 1 and len({b.get("evolution") for b in ps["evolutionBranch"]}) == 1 and key != "zygarde":
            item.setdefault(key, costs.pop())   # Zygarde's cells are not a bag item
    return {"purified": dict(sorted(purified.items())), "item": dict(sorted(item.items()))}


def main():
    gm = gm_lib.game_master(sys.argv[1] if len(sys.argv) > 1 else None)
    table = costs_of(gm)
    if len(table["purified"]) < MIN_PURIFIED or "magikarp" not in table["purified"]:
        sys.exit("game master shape changed (%d Purified discounts); keeping old data" % len(table["purified"]))
    body = "const EVOLUTION_COSTS = " + json.dumps(table, separators=(",", ":"), ensure_ascii=False) + ";"
    block = gm_lib.block_text("EVOLUTION_COSTS", "import_evolution_costs.py", body)
    src = gm_lib.replace_block(open(MECH_PATH, encoding="utf-8").read(), "EVOLUTION_COSTS", block, after="EVOLUTION_NEEDS")
    open(MECH_PATH, "w", encoding="utf-8").write(src)
    print("Purified discounts:", len(table["purified"]), "; item counts:", table["item"])


if __name__ == "__main__":
    main()
