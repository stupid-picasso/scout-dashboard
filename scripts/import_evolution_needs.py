#!/usr/bin/env python3
"""
import_evolution_needs.py — every single-target evolution the game gates on something no candy or item count covers, from the
game master, written as the EVOLUTION_NEEDS GENERATED BLOCK in pokemon-mechanics.js:
    EVOLUTION_NEEDS["feebas"] = "needs a 20 km buddy walk"          (key: species, or species|form; a regional template with no form field is read from its template id)

Classes (strongest first): a lure (Magnetic / Mossy / Glacial / Rainy), a buddy walk (kmBuddyDistanceRequirement, with or
without its task), a special task (questDisplay), a time of day only (onlyDaytime / onlyNighttime / onlyDuskPeriod), the phone held upside down (Inkay), a full moon only.
A species whose next step branches into DIFFERENT species is left to EVOLUTION_BRANCHES (import_evolution_branches.py), and a
species whose forms of one target have different gates (Rockruff: day for Midday, night for Midnight) has no single need.

Usage: python scripts/import_evolution_needs.py [path-to-latest.json]   (downloads it when no path is given)
"""
import json, sys

sys.path.insert(0, __file__.rsplit("/", 1)[0] if "/" in __file__ else ".")
import gm_lib
from import_evolution_data import pretty_name  # same species-name and key conventions as REAL_EVOLUTION_TABLE

MECH_PATH = "pokemon-mechanics.js"
MIN_NEEDS = 20   # fewer gated evolutions than this means the game master changed shape
LURES = (("MAGNETIC", "a Magnetic Lure"), ("MOSSY", "a Mossy Lure"), ("GLACIAL", "a Glacial Lure"), ("RAINY", "a Rainy Lure"))


def need_of(b):
    """The one-line need of an evolution branch, or None when candy (and an item) is all it takes."""
    lure = b.get("lureItemRequirement") or ""
    for key, label in LURES:
        if key in lure:
            return "needs " + label
    km = b.get("kmBuddyDistanceRequirement")
    if km:
        return "needs a %g km buddy walk" % km
    if b.get("questDisplay"):
        return "needs a special task"
    if b.get("onlyDaytime"):
        return "needs daytime"
    if b.get("onlyNighttime"):
        return "needs night"
    if b.get("onlyDuskPeriod"):
        return "needs dusk"
    if b.get("onlyUpsideDown"):
        return "needs the phone held upside down"
    if b.get("onlyFullMoon"):
        return "needs a full moon"
    return None


REGIONAL = ("HISUIAN", "GALARIAN", "ALOLA", "PALDEA")


def regional_suffix(entry, ps):
    """A regional template that carries no `form` field (Hisuian Sliggoo: V0705_POKEMON_SLIGGOO_HISUIAN, pokemonId SLIGGOO) is still
    its own form: without this it took the plain species' key and its Rainy Lure need was read as the plain Sliggoo's."""
    tid = entry.get("templateId", "")
    for r in REGIONAL:
        if tid.endswith("_POKEMON_%s_%s" % (ps["pokemonId"], r)):
            return r.lower()
    return None


def needs_of(gm):
    out, skip = {}, set()
    for entry in gm:
        if "COPY" in entry.get("templateId", ""):
            continue
        ps = (entry.get("data") or {}).get("pokemonSettings")
        if not ps or not ps.get("pokemonId"):
            continue
        raw = [b for b in ps.get("evolutionBranch", []) if b.get("evolution") and not b.get("temporaryEvolution") and b.get("candyCost") is not None]
        if not raw:
            continue
        form = ps.get("form")
        suffix = None
        if form and not form.endswith("_NORMAL"):
            suffix = form[len(ps["pokemonId"]) + 1:].lower() if form.startswith(ps["pokemonId"] + "_") else form.lower()
        else:
            suffix = regional_suffix(entry, ps)
        key = pretty_name(ps["pokemonId"]).lower() + ("|" + suffix if suffix else "")
        if key in out or key in skip:
            continue
        if len({b["evolution"] for b in raw}) > 1:
            skip.add(key)   # a real branch: EVOLUTION_BRANCHES carries each target's own requirement
            continue
        texts = {need_of(b) for b in raw}
        if len(texts) == 1 and None not in texts:
            out[key] = texts.pop()
        else:
            skip.add(key)
    return out


def main():
    gm = gm_lib.game_master(sys.argv[1] if len(sys.argv) > 1 else None)
    table = needs_of(gm)
    if len(table) < MIN_NEEDS or "feebas" not in table:
        sys.exit("game master shape changed (%d gated evolutions); keeping old data" % len(table))
    body = "const EVOLUTION_NEEDS = " + json.dumps(dict(sorted(table.items())), separators=(",", ":"), ensure_ascii=False) + ";"
    block = gm_lib.block_text("EVOLUTION_NEEDS", "import_evolution_needs.py", body)
    src = gm_lib.replace_block(open(MECH_PATH, encoding="utf-8").read(), "EVOLUTION_NEEDS", block, after="PVP_TIER")
    open(MECH_PATH, "w", encoding="utf-8").write(src)
    print("gated evolutions:", len(table))


if __name__ == "__main__":
    main()
