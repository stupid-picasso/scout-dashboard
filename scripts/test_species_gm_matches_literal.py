#!/usr/bin/env python3
"""The base stats the app really uses (the BASE_STATS literal with the SPECIES_GM block written over it) agree with the literal table, which
is the pogoapi.net / PvPoke table update_pokemon_data.py checks. SPECIES_GM comes straight from Niantic's game master and overwrites the
literal, so a game-master row that differs from the game (Dugtrio: Def 134 there, 136 in the game and PvPoke) silently wins.

Species whose form-less game-master row is one specific forme (Aegislash, Pumpkaboo, Zygarde ...) legitimately differ from the literal Normal
row: they are listed below and must have per-forme rows in BASE_STATS_BY_FORM. Any other disagreement fails.

Also: the importer corrects the Dugtrio row at its source, and a roster row (Dugtrio 11/12/14 at level 15, CP 648) computes to 648.
USAGE: python3 scripts/test_species_gm_matches_literal.py"""
import math, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import update_pokemon_data as u

fails = []
def check(name, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + name + ("" if ok else "  " + str(detail)[:400]))
    if not ok: fails.append(name)

# form-less game-master row = one forme of several (dex: why)
FORME_SPECIES = {681: "Aegislash", 710: "Pumpkaboo", 711: "Gourgeist", 718: "Zygarde", 745: "Lycanroc", 746: "Wishiwashi",
                 774: "Minior", 876: "Indeedee", 888: "Zacian", 889: "Zamazenta", 964: "Palafin"}

src = open(os.path.join(ROOT, "pokemon-mechanics.js"), encoding="utf-8").read()
m = re.search(r"const BASE_STATS = \{(.*?)\n\};", src, re.S)
literal = {int(a): [int(b), int(c), int(d)] for a, b, c, d in re.findall(r"(\d+):\[(\d+),(\d+),(\d+)\]", m.group(1))}
final = u.final_base_stats(src)
check("the final table is the literal with SPECIES_GM rows written over it (Bulbasaur comes from SPECIES_GM)", final[1] == [118, 111, 128] and len(final) >= len(literal))

diff = sorted(d for d in final if d in literal and final[d] != literal[d])
unexplained = [d for d in diff if d not in FORME_SPECIES]
check("no species disagrees between SPECIES_GM and the literal table except the listed formes", not unexplained,
      [(d, literal[d], final[d]) for d in unexplained])
for d in sorted(FORME_SPECIES):
    keys = re.findall(r'"%d_[a-z_]+":' % d, src)
    check("%s (dex %d) has per-forme rows in BASE_STATS_BY_FORM" % (FORME_SPECIES[d], d), len(keys) >= 2, keys)
check("every listed forme species still differs (the list does not go stale)", all(d in diff for d in FORME_SPECIES), [d for d in FORME_SPECIES if d not in diff])

check("Dugtrio's final base stats are 167/136/111", final.get(51) == [167, 136, 111], final.get(51))
atk, df, sta = final[51]
cpm15 = float(re.search(r"\b15: ([0-9.]+)", src[src.index("const CPM = {"):]).group(1))
cp = math.floor((atk + 11) * math.sqrt(df + 12) * math.sqrt(sta + 14) * cpm15 ** 2 / 10)
check("roster row 672 (Dugtrio 11/12/14, level 15) computes CP 648 from the final stats", cp == 648, cp)

imp = open(os.path.join(HERE, "import_mega_levels.py"), encoding="utf-8").read()
check("the importer that writes SPECIES_GM corrects the Dugtrio row at its source", re.search(r'STAT_CORRECTIONS = \{"51": \(\(167, 134, 111\), \(167, 136, 111\)\)\}', imp) is not None)

print("%d failed" % len(fails))
sys.exit(1 if fails else 0)
