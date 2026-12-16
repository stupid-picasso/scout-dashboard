#!/usr/bin/env python3
"""
import_evolution_needs.py — every single-target evolution the game gates on something no candy or item count covers, from the
game master, written as the EVOLUTION_NEEDS GENERATED BLOCK in pokemon-mechanics.js:
    EVOLUTION_NEEDS["feebas"] = "needs a 20 km buddy walk"          (key: species, or species|form; a regional template with no form field is read from its template id)

Classes (strongest first): a lure (Magnetic / Mossy / Glacial / Rainy), a buddy walk (kmBuddyDistanceRequirement, with or
without its task), a special task (questDisplay), a time of day only (onlyDaytime / onlyNighttime / onlyDuskPeriod), the phone held upside down (Inkay), a full moon only.
A species whose next step branches into DIFFERENT species is left to EVOLUTION_BRANCHES (import_evolution_branches.py), and a
species whose forms of one target have different gates (Rockruff: day for Midday, night for Midnight) has no single need.

Usage: python scripts/import_evolution_needs.py [--form-only] [path-to-latest.json]   (downloads it when no path is given)
  --form-only  re-key the needs the game master files under a plain species but that are one form's (FORM_ONLY_NEEDS: the Rainy
               Lure on Sliggoo is Hisuian Sliggoo's). The weekly workflow always passes it.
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


# The game master has NO Hisuian Sliggoo template: the plain Sliggoo template carries the Rainy Lure branch to Goodra, which in the
# game is the Hisuian form's only (plain Sliggoo evolves on candy alone). A need read off one of these species' plain template is
# therefore the named form's: it is re-keyed species|form, so a refresh never shows plain Sliggoo a lure requirement.
FORM_ONLY_NEEDS = {"sliggoo": "hisuian"}


def keep_form_only(table):
    out = {}
    for key, text in table.items():
        form = FORM_ONLY_NEEDS.get(key)
        out.setdefault(key + "|" + form if form else key, text)
    return out


def main():
    args = [a for a in sys.argv[1:] if a != "--form-only"]
    gm = gm_lib.game_master(args[0] if args else None)
    table = needs_of(gm)
    if "--form-only" in sys.argv[1:]:   # the weekly workflow passes this; see FORM_ONLY_NEEDS
        table = keep_form_only(table)
    if len(table) < MIN_NEEDS or "feebas" not in table:
        sys.exit("game master shape changed (%d gated evolutions); keeping old data" % len(table))
    body = "const EVOLUTION_NEEDS = " + json.dumps(dict(sorted(table.items())), separators=(",", ":"), ensure_ascii=False) + ";"
    block = gm_lib.block_text("EVOLUTION_NEEDS", "import_evolution_needs.py", body)
    src = gm_lib.replace_block(open(MECH_PATH, encoding="utf-8").read(), "EVOLUTION_NEEDS", block, after="PVP_TIER")
    open(MECH_PATH, "w", encoding="utf-8").write(src)
    print("gated evolutions:", len(table))


if __name__ == "__main__":
    main()
