#!/usr/bin/env python3
"""
import_mega_levels.py — Mega Level rules from Niantic's game master (PokeMiners
mirror): per-level rest period, Mega Energy cost to skip the rest period, the
Mega Evolutions needed per level, and which species have a Super Max level.

HOW THE GAME USES THESE (templates MEGA_EVOLUTION_LEVEL_<n>[_V<dex>_POKEMON_<X>]
and MEGA_EVO_SETTINGS in the game master):
  - Level 0 = never Mega Evolved. `bypassCostInitial` is the first-time cost.
  - After a Mega Evolution the Pokemon rests for the level's `cooldown`. The
    energy cost to Mega Evolve during the rest is bypassCostInitial scaled by
    the rest left (verified against a 4-days-left Beedrill reading 11 energy:
    20 * 4/7 = 11.4). With no rest left it costs nothing.
  - Level 1/2/3 need 1 / 7 / 30 Mega Evolutions (pointsRequired, one point per
    Mega Evolution, at most one per rest period). Super Max (level 4) is
    unlocked by spending megaEnergyCostToUnlock energy.
  - A species with no template of its own uses the generic level template.

Writes the MEGA_LEVEL_DATA GENERATED BLOCK in pokemon-mechanics.js.
"""
import json, re, sys

import gm_lib

MECH_PATH = "pokemon-mechanics.js"
# Fewer than these (live: 1024 species, 1024 families, 31 species with their own levels, 56 species with Mega forms) means the game master lost
# its pokemonSettings or tempEvoOverrides: writing the blocks anyway would wipe BASE_STATS overrides, candy families and Mega forms.
MIN_SPECIES = 800
MIN_LEVELED = 10
MIN_FORMS = 20
# Game-master rows the game itself does not follow: dex -> (stats the game master gives, stats the game uses). The in-game CP of a
# Dugtrio (roster: 11/12/14 at level 15 is CP 648) and PvPoke both use Def 136; the game master's Def 134 gives CP 643. The fix applies only
# while the game master still carries the wrong stats, so it retires itself once Niantic corrects the row.
# Pumpkaboo and Gourgeist: the form-less game-master row is the Small forme (122/124/127, 171/219/146); PvPoke's default and the average-size
# Pumpkaboo / Gourgeist a player usually owns is Average (121/123/135, 175/213/163). The Small / Large / Super formes keep their own
# BASE_STATS_BY_FORM rows.
STAT_CORRECTIONS = {"51": ((167, 134, 111), (167, 136, 111))}
FORME_DEFAULT_CORRECTIONS = {"710": ((122, 124, 127), (121, 123, 135)),
                             "711": ((171, 219, 146), (175, 213, 163))}


def main():
    gm = gm_lib.game_master(sys.argv[1] if len(sys.argv) > 1 else None)
    levels = {}  # species ('*' = generic) -> {level: settings}
    evo = None
    for x in gm:
        d = x.get("data", {})
        if x["templateId"] == "MEGA_EVO_SETTINGS":
            evo = d.get("megaEvoSettings")
        if "megaEvoLevelSettings" in d:
            m = re.match(r"MEGA_EVOLUTION_LEVEL_(\d)(?:_V\d+_POKEMON_(.*))?$", x["templateId"])
            if m:
                sp = (m.group(2) or "*").lower()
                levels.setdefault(sp, {})[int(m.group(1))] = d["megaEvoLevelSettings"]
    gen = levels.get("*")
    if not gen or sorted(gen) != [0, 1, 2, 3] or not evo:
        sys.exit("game master shape changed; keeping old data")
    days = lambda s: round(int(s["cooldown"]["durationMs"]) / 86400000, 4)
    out = {
        "evolveHours": int(evo["evolutionLengthMs"]) / 3600000,
        # MEGA_EVO_SETTINGS.numMegaLevels: the number of Mega Level dots the game draws
        # for every species (Super Max is a dot too, even where it is not unlocked yet).
        "dots": evo["numMegaLevels"],
        "generic": {
            "cost": [gen[l]["cooldown"]["bypassCostInitial"] for l in range(4)],
            "restDays": [days(gen[l]) for l in range(4)],
            "evosNeeded": [0] + [gen[l]["progression"]["pointsRequired"] for l in (1, 2, 3)],
        },
        "species": {},
    }
    unlock = None
    for sp, lv in sorted(levels.items()):
        if sp == "*":
            continue
        n = max(lv)
        if 0 not in lv or n < 3:
            continue
        ent = {"cost": [lv[l]["cooldown"]["bypassCostInitial"] for l in range(n + 1)],
               "restDays": [days(lv[l]) for l in range(n + 1)]}
        if n == 4:
            unlock = lv[4].get("megaEnergyCostToUnlock", unlock)
        out["species"][sp] = ent
    out["superMaxUnlock"] = unlock
    # Mega forms: base stats and types, for raid / PvP ratings of the Mega Evolved Pokemon.
    # tempEvoId TEMP_EVOLUTION_MEGA[_X|_Y]; Primal Reversion is a different mechanic (no energy).
    forms = {}
    for x in gm:
        ps = x.get("data", {}).get("pokemonSettings")
        if not ps or not re.match(r"V\d+_POKEMON_", x["templateId"]) or not ps.get("tempEvoOverrides"):
            continue
        sp = ps["pokemonId"].lower()
        for t in ps["tempEvoOverrides"]:
            m = re.fullmatch(r"TEMP_EVOLUTION_MEGA(?:_([XY]))?", t.get("tempEvoId", ""))
            st = t.get("stats") or {}
            if not m or not st:
                continue
            types = [t[k].replace("POKEMON_TYPE_", "").title() for k in ("typeOverride1", "typeOverride2") if t.get(k)]
            if any(f["form"] == (m.group(1) or "").lower() for f in forms.get(sp, [])):
                continue  # the same Mega appears on several templates (e.g. form variants)
            forms.setdefault(sp, []).append({"form": (m.group(1) or "").lower(), "base": [st["baseAttack"], st["baseDefense"], st["baseStamina"]], "types": types})
    out["forms"] = forms
    # Base-form species data straight from the game master: stats, typing, buddy km and the
    # stardust and candy to unlock a second charged move. Applied over BASE_STATS and used as the
    # fallback for speciesInfo(), so a species PvPoke's file lacks (Ditto, Gen 9...) is not blank.
    sp_rows = {}
    for x in gm:
        mm = re.match(r"V(\d{4})_POKEMON_", x["templateId"])
        ps = x.get("data", {}).get("pokemonSettings")
        if not mm or not ps or ps.get("form") or not ps.get("stats"):
            continue
        st = ps["stats"]
        types = "/".join(t.replace("POKEMON_TYPE_", "").title() for t in (ps.get("type"), ps.get("type2")) if t)
        sp_rows[str(int(mm.group(1)))] = "%d,%d,%d|%s|%s|%s|%s" % (st["baseAttack"], st["baseDefense"], st["baseStamina"], types,
                                                                     int(ps.get("kmBuddyDistance", 0)), (ps.get("thirdMove") or {}).get("stardustToUnlock", ""),
                                                                     (ps.get("thirdMove") or {}).get("candyToUnlock", ""))
    for dex, (wrong, right) in {**STAT_CORRECTIONS, **FORME_DEFAULT_CORRECTIONS}.items():
        row = sp_rows.get(dex)
        if row and tuple(int(v) for v in row.split("|")[0].split(",")) == wrong:
            sp_rows[dex] = ",".join(str(v) for v in right) + "|" + row.split("|", 1)[1]
            print("corrected dex %s base stats %s -> %s (game master differs from the game)" % (dex, wrong, right))
    # Candy is shared by a whole evolution family (Pichu, Pikachu and Raichu all spend Pichu candy).
    # The game master names it: pokemonSettings.familyId. dex -> family key, lowercase, no prefix.
    fam = {}
    for x in gm:
        mm = re.match(r"V(\d{4})_POKEMON_", x["templateId"])
        ps = x.get("data", {}).get("pokemonSettings")
        if mm and ps and ps.get("familyId"):
            fam.setdefault(str(int(mm.group(1))), re.sub(r"^FAMILY_", "", ps["familyId"]).lower())
    if len(sp_rows) < MIN_SPECIES or len(fam) < MIN_SPECIES or len(out["species"]) < MIN_LEVELED or len(forms) < MIN_FORMS:
        sys.exit("game master shape changed (%d species, %d families, %d species with levels, %d with Mega forms); keeping old data"
                 % (len(sp_rows), len(fam), len(out["species"]), len(forms)))
    fam_block = gm_lib.block_text("SPECIES_FAMILY", "import_mega_levels.py", "const SPECIES_FAMILY = " + json.dumps(fam, separators=(",", ":")) + ";")
    gen_block = gm_lib.block_text("SPECIES_GM", "import_mega_levels.py",
                                  "const SPECIES_GM = " + json.dumps(sp_rows, separators=(",", ":")) + ";\n"
                                  "for (const _d in SPECIES_GM) { const _p = SPECIES_GM[_d].split('|')[0].split(',').map(Number); BASE_STATS[_d] = _p; }")
    block = gm_lib.block_text("MEGA_LEVEL_DATA", "import_mega_levels.py", "const MEGA_LEVEL_DATA = " + json.dumps(out, separators=(",", ":")) + ";")
    src = open(MECH_PATH, encoding="utf-8").read()
    # Order in the file: SPECIES_GM, SPECIES_FAMILY, MEGA_LEVEL_DATA. A missing block goes next to its neighbour, in that order.
    src = gm_lib.replace_block(src, "SPECIES_GM", gen_block, before="// GENERATED BLOCK: MEGA_LEVEL_DATA")
    src = gm_lib.replace_block(src, "SPECIES_FAMILY", fam_block, after="SPECIES_GM")
    src = gm_lib.replace_block(src, "MEGA_LEVEL_DATA", block, before="function megaEvolveCostFor(name, everMegaEvolved) {")
    open(MECH_PATH, "w", encoding="utf-8").write(src)
    print("species with own levels:", len(out["species"]), "superMaxUnlock:", unlock, "evolveHours:", out["evolveHours"])
    print(json.dumps(out["generic"]), json.dumps(out["species"].get("beedrill")), json.dumps(out["species"].get("mewtwo")))


if __name__ == "__main__":
    main()
