#!/usr/bin/env python3
"""import_purify_data.py reads the game master's own purification costs (pokemonSettings.shadow.purificationStardustNeeded / purificationCandyNeeded)
and uses kmBuddyDistance * 1000 / km only for a species that has none. The formula alone gave 1000/1 for Zigzagoon, Linoone, Taillow, Swellow (the game
says 3000/3), 5000/5 for Slakoth, Timburr (3000/3) and Throh, Sawk (5000/1), among 30+ others. Also checks the committed PURIFY_COST_TABLE carries them.
USAGE: python3 scripts/test_purify_master_fields.py"""
import os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import import_purify_data as ip

fails = []
def check(name, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + name + ("" if ok else "  " + str(detail)[:400]))
    if not ok: fails.append(name)

def tpl(tid, pid, km=None, shadow=None):
    ps = {"pokemonId": pid}
    if km is not None: ps["kmBuddyDistance"] = km
    if shadow: ps["shadow"] = {"purificationStardustNeeded": shadow[0], "purificationCandyNeeded": shadow[1]}
    return {"templateId": tid, "data": {"templateId": tid, "pokemonSettings": ps}}

gm = [tpl("V0263_POKEMON_ZIGZAGOON", "ZIGZAGOON", 1.0, (3000, 3)),
      tpl("V0263_POKEMON_ZIGZAGOON_NORMAL", "ZIGZAGOON", 1.0, (9999, 9)),     # a later template of the same species does not override the first
      tpl("V0287_POKEMON_SLAKOTH", "SLAKOTH", 5.0, (3000, 3)),
      tpl("V0538_POKEMON_THROH", "THROH", 5.0, (5000, 1)),
      tpl("V0129_POKEMON_MAGIKARP", "MAGIKARP", 1.0),                           # no shadow block: the km formula is the fallback
      tpl("V0129_POKEMON_MAGIKARP_COPY_2019", "MAGIKARP", 9.0, (7000, 7)),      # COPY templates are ignored
      tpl("V0150_POKEMON_MEWTWO", "MEWTWO", 20.0),
      tpl("V0001_POKEMON_BULBASAUR", "BULBASAUR", 3.0, (0, 0)),                 # a zero / missing explicit cost is not a cost: fallback
      tpl("V0999_POKEMON_NOKM", "NOKM", None)]
t = ip.extract_purify_costs(gm)
check("Zigzagoon: the explicit 3000/3, not km 1 -> 1000/1", t.get("zigzagoon") == {"stardust": 3000, "candy": 3}, t.get("zigzagoon"))
check("Slakoth: explicit 3000/3, not km 5 -> 5000/5", t.get("slakoth") == {"stardust": 3000, "candy": 3}, t.get("slakoth"))
check("Throh: explicit 5000/1, not 5000/5", t.get("throh") == {"stardust": 5000, "candy": 1}, t.get("throh"))
check("no shadow block: the formula is the fallback", t.get("magikarp") == {"stardust": 1000, "candy": 1} and t.get("mewtwo") == {"stardust": 20000, "candy": 20}, (t.get("magikarp"), t.get("mewtwo")))
check("a zero explicit cost falls back to the formula", t.get("bulbasaur") == {"stardust": 3000, "candy": 3}, t.get("bulbasaur"))
check("a species with neither is left out", "nokm" not in t)

src = open(os.path.join(ROOT, "pokemon-mechanics.js"), encoding="utf-8").read()
tbl = {n: (int(a), int(b)) for n, a, b in re.findall(r'^  "([^"]+)": \{ stardust: (\d+), candy: (\d+) \}', src, re.M)}
for name, want in (("zigzagoon", (3000, 3)), ("linoone", (3000, 3)), ("taillow", (3000, 3)), ("swellow", (3000, 3)),
                   ("slakoth", (3000, 3)), ("timburr", (3000, 3)), ("throh", (5000, 1)), ("sawk", (5000, 1))):
    check("committed PURIFY_COST_TABLE: %s is %s/%s" % (name, want[0], want[1]), tbl.get(name) == want, tbl.get(name))

lit = ip.to_js_literal({"abra": {"stardust": 3000, "candy": 3}})
out = ip.replace_table("a\nconst PURIFY_COST_TABLE = {\n  \"x\": { stardust: 1, candy: 1 },\n};\nb\n", lit)
check("replace_table swaps just the literal", out == "a\n" + lit + "\nb\n", out)
try:
    ip.replace_table("no table here", lit); check("replace_table raises when the table is missing", False)
except ValueError:
    check("replace_table raises when the table is missing", True)

print("\n%d failed" % len(fails) if fails else "\nall passed")
sys.exit(1 if fails else 0)
