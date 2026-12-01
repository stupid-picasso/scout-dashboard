#!/usr/bin/env python3
"""import_pvp_tier_data: rank-based tiers (P2, opt-in via --rank-tiers) and PvPoke move-name normalisation (P4). No network."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import import_pvp_tier_data as imp

fails = []
def check(name, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + name + ("" if ok else "  " + str(detail)))
    if not ok: fails.append(name)

# A synthetic league of 200 species, scores 100 down to 1 (+ some shadow rows and a duplicate shadow of the top species).
rows = [{"speciesId": "sp%03d" % i, "score": 100 - i * 0.5, "moveset": ["a", "b", "c"]} for i in range(200)]
rows.append({"speciesId": "sp000_shadow", "score": 99.0, "moveset": ["a", "b"]})
rows.append({"speciesId": "onlyshadow_shadow", "score": 10.0, "moveset": ["a", "b"]})
t = imp.build_table(rows, rank_tiers=True)
n = len(t)                                  # species, the shadow row of sp000 does not count twice
tiers = [t["sp%03d" % i]["tier"] for i in range(200)]
count = lambda x: tiers.count(x)
check("species are counted once whatever their forms", n == 201, n)
check("S is the top 4% of species", count("S") == round(0.04 * n), count("S"))
check("A is the next 11%", count("A") == round(0.15 * n) - round(0.04 * n), count("A"))
check("B is the next 20%", count("B") == round(0.35 * n) - round(0.15 * n), count("B"))
check("the rest is C", count("C") == 200 - round(0.35 * n), count("C"))
check("tiers follow score order", tiers == sorted(tiers, key=lambda x: "SABC".index(x)), tiers[:20])
check("the shadow row is tiered on the same cut-offs", t["sp000"]["shadowTier"] == "S" and t["onlyshadow"]["shadowTier"] == "C")
check("matchups are kept only for S/A/B", all(("mu" in t["sp%03d" % i]) == (tiers[i] != "C") for i in range(200)))
cuts = imp.tier_cuts(rows)
check("cut-offs are descending scores", cuts[0] > cuts[1] > cuts[2], cuts)

# A truncated top list (cups) takes its cut-offs from the full ranking, so the top rows are not all "S".
top = rows[:40]
small = imp.build_table(top, imp.tier_cuts(rows), rank_tiers=True)
check("a truncated table uses the full league's cut-offs", sum(1 for e in small.values() if e.get("tier") == "S") == count("S"))
alone = imp.build_table(top, rank_tiers=True)
check("without the full ranking the same rows would be re-bucketed", sum(1 for e in alone.values() if e.get("tier") == "S") != count("S"))

# Default stays the fixed score bars (the gm golden is recorded against them).
old = imp.build_table([{"speciesId": "x", "score": 91}, {"speciesId": "y", "score": 76}, {"speciesId": "z", "score": 56}, {"speciesId": "w", "score": 10}], rank_tiers=False)
check("default tiers are the fixed score bars", [old[k]["tier"] for k in "xyzw"] == ["S", "A", "B", "C"], old)
check("tier_for with no cut-offs is the fixed bars", imp.tier_for(90) == "S" and imp.tier_for(74.9) == "B")

# P4 move names.
check("Hidden Power variants collapse", imp.norm_move("HIDDEN_POWER_ICE") == "hidden power" and imp.norm_move("hidden power fighting") == "hidden power")
check("Aegislash's charge move maps to Psycho Cut", imp.norm_move("AEGISLASH_CHARGE_PSYCHO_CUT") == "psycho cut")
check("Techno Blast Douse is Techno Blast Water", imp.norm_move("TECHNO_BLAST_DOUSE") == "techno blast water")
check("other Techno Blasts are kept", imp.norm_move("TECHNO_BLAST_BURN") == "techno blast burn")
check("none is dropped", imp.norm_move("none") is None)
check("a moveset drops the placeholder and duplicates", imp.norm_moveset(["DRAGON_BREATH", "HIDDEN_POWER_ICE", "hidden_power_fire", "none"]) == "dragon breath|hidden power")
check("a moveset with under two moves is not stored", imp.norm_moveset(["COUNTER", "none"]) is None and imp.norm_moveset([]) is None)
check("build_table writes normalised moves", imp.build_table([{"speciesId": "unown", "score": 40, "moveset": ["HIDDEN_POWER_PSYCHIC", "none", "none"]}])["unown"].get("moves") is None)

print("%d failed" % len(fails)); sys.exit(1 if fails else 0)
