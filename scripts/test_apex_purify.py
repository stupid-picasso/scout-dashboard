#!/usr/bin/env python3
"""Apex Shadow Lugia / Ho-Oh purify for 5000/5 in the game master (templates ..._S), while the plain shadow is 20000/20. The importer keys a
form with its own cost "name|form" and purifyCostFor(name, form) prefers it. Checks the importer on a fixture and the committed table.
USAGE: python3 scripts/test_apex_purify.py"""
import os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import import_purify_data as ip
fails = []
def check(name, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + name + ("" if ok else "  " + str(detail)[:300]))
    if not ok: fails.append(name)
def tpl(tid, pid, form, cost):
    ps = {"pokemonId": pid, "kmBuddyDistance": 20.0, "shadow": {"purificationStardustNeeded": cost[0], "purificationCandyNeeded": cost[1]}}
    if form: ps["form"] = form
    return {"templateId": tid, "data": {"templateId": tid, "pokemonSettings": ps}}
gm = [tpl("V0249_POKEMON_LUGIA", "LUGIA", None, (20000, 20)),
      tpl("V0249_POKEMON_LUGIA_NORMAL", "LUGIA", "LUGIA_NORMAL", (20000, 20)),
      tpl("V0249_POKEMON_LUGIA_S", "LUGIA", "LUGIA_S", (5000, 5)),
      tpl("V0250_POKEMON_HO_OH", "HO_OH", None, (20000, 20)),
      tpl("V0250_POKEMON_HO_OH_S", "HO_OH", "HO_OH_S", (5000, 5))]
t = ip.extract_purify_costs(gm)
check("plain Lugia stays 20000/20", t.get("lugia") == {"stardust": 20000, "candy": 20}, t.get("lugia"))
check("Apex Shadow Lugia is keyed lugia|s at 5000/5", t.get("lugia|s") == {"stardust": 5000, "candy": 5}, t.get("lugia|s"))
check("Apex Shadow Ho-Oh is keyed ho-oh|s at 5000/5", t.get("ho-oh|s") == {"stardust": 5000, "candy": 5}, t.get("ho-oh|s"))
check("the _NORMAL form adds no duplicate row", "lugia|normal" not in t, list(t))
src = open(os.path.join(ROOT, "pokemon-mechanics.js"), encoding="utf-8").read()
check("committed table carries lugia|s", re.search(r'"lugia\|s": \{ stardust: 5000, candy: 5 \}', src) is not None)
check("committed table carries ho-oh|s", re.search(r'"ho-oh\|s": \{ stardust: 5000, candy: 5 \}', src) is not None)
check("purifyCostFor takes a form", "function purifyCostFor(name, form)" in src)
print("ok" if not fails else "%d failed" % len(fails)); sys.exit(1 if fails else 0)
