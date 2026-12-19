#!/usr/bin/env python3
"""
import_purify_data.py — derives real per-species Purify costs from Niantic's
raw GAME_MASTER. Same source and approach as the other import_*.py scripts.

WHY THIS EXISTS
----------------
Scout has no Purify function at all yet. Purifying a Shadow Pokemon costs
Stardust and Candy that scale by species rarity, confirmed against multiple
independent sources: 1,000/1 for common species, 3,000/3 for
starters/uncommon, 5,000/5 for rare, up to 20,000/20 for Legendaries.

SCHEMA NOTE
------------
The game master states the cost itself: pokemonSettings.shadow.purificationStardustNeeded / purificationCandyNeeded. Those win. The
buddy-distance formula below is only the fallback for a species with no shadow block (it disagreed with the explicit fields for 31 species,
e.g. Zigzagoon 1000/1 vs the real 3000/3).

pokemonSettings.kmBuddyDistance (the walking distance to earn a candy as a
buddy) maps directly onto the purify cost tier: stardust = km * 1000,
candy = km. Verified against known examples before trusting the formula at
scale: Pidgey (1km) -> 1,000/1, Bulbasaur (3km) -> 3,000/3, Snorlax/Dratini
(5km) -> 5,000/5, Mewtwo/Raikou (20km, Legendary) -> 20,000/20 — all match
published purification costs exactly.

Species name matching follows the same NAME_OVERRIDES/pretty_name approach
as import_evolution_data.py and import_movepool_data.py, since the app keys
everything by lowercase OCR-derived display name.
"""
import json
import os
import re

import gm_lib


NAME_OVERRIDES = {
    "MR_MIME": "Mr. Mime",
    "MR_RIME": "Mr. Rime",
    "MIME_JR": "Mime Jr.",
    "FARFETCHD": "Farfetch'd",
    "SIRFETCHD": "Sirfetch'd",
    "HO_OH": "Ho-Oh",
    "PORYGON_Z": "Porygon-Z",
    "JANGMO_O": "Jangmo-o",
    "HAKAMO_O": "Hakamo-o",
    "KOMMO_O": "Kommo-o",
    "NIDORAN_FEMALE": "Nidoran\u2640",
    "NIDORAN_MALE": "Nidoran\u2642",
    "TYPE_NULL": "Type: Null",
    "FLABEBE": "Flab\u00e9b\u00e9",
    "WO_CHIEN": "Wo-Chien",
    "CHIEN_PAO": "Chien-Pao",
    "TING_LU": "Ting-Lu",
    "CHI_YU": "Chi-Yu",
}


def fetch_gamemaster(path=None):
    return gm_lib.game_master(path)


def pretty_name(pokemon_id):
    if pokemon_id in NAME_OVERRIDES:
        return NAME_OVERRIDES[pokemon_id]
    words = pokemon_id.replace("-", "_").split("_")
    return " ".join(w.capitalize() for w in words)


def explicit_cost(ps):
    """(stardust, candy) from pokemonSettings.shadow.purificationStardustNeeded / purificationCandyNeeded, or None when absent."""
    sh = ps.get("shadow") or {}
    sd, cd = sh.get("purificationStardustNeeded"), sh.get("purificationCandyNeeded")
    if isinstance(sd, (int, float)) and isinstance(cd, (int, float)) and sd > 0 and cd > 0:
        return int(sd), int(cd)
    return None


def extract_purify_costs(gamemaster):
    """name -> {stardust, candy}. The game master's own purification fields win; km * 1000 / km (the buddy-distance tier the costs
    mostly follow) is only the fallback for a species whose templates carry no shadow block. The first template of a species that
    has the explicit fields decides (the base template comes first); the fallback uses the first template with a buddy distance."""
    explicit, fallback, forms = {}, {}, {}
    for entry in gamemaster:
        template_id = entry.get("templateId", "")
        if "COPY" in template_id:
            continue
        ps = entry.get("data", {}).get("pokemonSettings")
        if not ps:
            continue
        pokemon_id = ps.get("pokemonId")
        if not pokemon_id:
            continue
        name = pretty_name(pokemon_id).lower()
        ex = explicit_cost(ps)
        # A form with its own cost (Apex Shadow Lugia / Ho-Oh: 5000/5, the plain shadow is 20000/20) is keyed "name|form" like the movepool table.
        form = ps.get("form")
        if ex and form and not form.endswith("_NORMAL"):
            suffix = form[len(pokemon_id) + 1:].lower() if form.startswith(pokemon_id + "_") else form.lower()
            forms.setdefault(name + "|" + suffix, {"stardust": ex[0], "candy": ex[1]})
        if ex and name not in explicit:
            explicit[name] = {"stardust": ex[0], "candy": ex[1]}
        km = ps.get("kmBuddyDistance")
        if km and name not in fallback:
            fallback[name] = {"stardust": int(km * 1000), "candy": int(km)}
    found = dict(fallback)
    found.update(explicit)
    for k, v in forms.items():
        if v != found.get(k.split("|")[0]):
            found[k] = v
    return found


def to_js_literal(table):
    lines = ["const PURIFY_COST_TABLE = {"]
    for name in sorted(table.keys()):
        rec = table[name]
        lines.append(
            "  %s: { stardust: %d, candy: %d }," % (json.dumps(name), rec["stardust"], rec["candy"])
        )
    lines.append("};")
    return "\n".join(lines)


def replace_table(src, literal):
    """Swap the `const PURIFY_COST_TABLE = {...};` literal in pokemon-mechanics.js. Raises when it is not there exactly once."""
    pat = re.compile(r"const PURIFY_COST_TABLE = \{.*?\n\};", re.S)
    if len(pat.findall(src)) != 1:
        raise ValueError("const PURIFY_COST_TABLE literal not found exactly once")
    return pat.sub(lambda _: literal, src, count=1)


if __name__ == "__main__":
    import sys
    args = [a for a in sys.argv[1:] if a != "--write"]
    local_path = args[0] if args else None
    gm = fetch_gamemaster(local_path)
    table = extract_purify_costs(gm)
    print("// Generated by scripts/import_purify_data.py from Niantic GAME_MASTER", file=sys.stderr)
    print("// %d species with purify cost data" % len(table), file=sys.stderr)
    if "--write" in sys.argv:
        path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "pokemon-mechanics.js")
        text = open(path, encoding="utf-8").read()
        open(path, "w", encoding="utf-8", newline="\n").write(replace_table(text, to_js_literal(table)))
    else:
        print(to_js_literal(table))
