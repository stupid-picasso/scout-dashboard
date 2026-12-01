#!/usr/bin/env python3
"""Round 3 of the evolve audit, on a saved excerpt of the game master (scripts/fixtures/evolution_round3_gm.json, no network):
B2 the item count (Applin 20, Gimmighoul 999) on the branch rows and in EVOLUTION_COSTS, B3 the Purified discount only where it
differs, B5 the dusk and upside-down needs, and the EVOLUTION_COSTS block (written by import_evolution_costs.py, after EVOLUTION_NEEDS)."""
import json, os, re, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import gm_lib
import import_evolution_needs as ien
import import_evolution_branches as ieb
import import_evolution_costs as iec
import import_evolution_data as ied

fails = []
def check(name, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + name + ("" if ok else "  " + str(detail)[:300]))
    if not ok:
        fails.append(name)

gm = json.load(open(os.path.join(HERE, "fixtures", "evolution_round3_gm.json"), encoding="utf-8"))

# B5
n = ien.needs_of(gm)
check("B5 Dusk Rockruff needs dusk", n.get("rockruff|dusk") == "needs dusk", n)
check("B5 Inkay needs the phone held upside down", n.get("inkay") == "needs the phone held upside down", n)
check("B5 plain Rockruff (day/night forms) still has no single need", "rockruff" not in n)
check("B5 Cosmoem (a branch) is left to EVOLUTION_BRANCHES", "cosmoem" not in n)
check("B5 every need text is one of the app's phrases", all(re.match(r"^needs (a (special task|full moon|\d+ km buddy walk|(Magnetic|Mossy|Glacial|Rainy) Lure)|daytime|night|dusk|the phone held upside down)$", v) for v in n.values()), n)

# B2 / B3 on the branch rows
b = ieb.branches_of(gm)
app = {r["to"]: r for r in b["applin"]}
check("B2 each Applin branch carries its 20-item cost", app["Appletun"].get("itemCost") == 20 and app["Flapple"].get("itemCost") == 20, app)
glm = {r["to"]: r for r in b["gloom"]}
check("B2 an item cost of 1 is not carried", glm["Bellossom"].get("itemCost") is None and glm["Bellossom"]["itemKey"] == "sunStone", glm)
check("B3 a branch carries its Purified cost where it differs", glm["Vileplume"].get("candyP") == 90 and glm["Bellossom"].get("candyP") == 90, glm)
check("B3 a branch with no discount carries no candyP", app["Appletun"].get("candyP") is None and all(r.get("candyP") is None for r in b["cosmoem"]))

# B2 / B3 single-target costs
c = iec.costs_of(gm)
check("B3 Magikarp 360 and Dratini 22 (Purified)", c["purified"].get("magikarp") == 360 and c["purified"].get("dratini") == 22, c)
check("B3 a regional form keeps its own key", c["purified"].get("zigzagoon|galarian") == 22, c)
check("B3 a discount equal to the cost (Pidgey) is not carried", "pidgey" not in c["purified"], c)
check("B2 Gimmighoul needs 999 coins", c["item"].get("gimmighoul") == 999, c)
check("B2 Zygarde's cells and branching species are not item counts", "zygarde" not in c["item"] and "applin" not in c["item"], c)
check("B3 REAL_EVOLUTION_TABLE rows are unchanged (candyPurified is not written)", "candyPurified" not in ied.to_js_literal(ied.extract_evolutions(gm)))

# the block
d = tempfile.mkdtemp()
stub = "a\n" + gm_lib.block_text("EVOLUTION_NEEDS", "x.py", "const EVOLUTION_NEEDS = {};") + "\n\n" + gm_lib.block_text("PVPOKE_GM", "y.py", "const P = 1;") + "\n"
open(os.path.join(d, "m.js"), "w", encoding="utf-8").write(stub)
iec.MECH_PATH = os.path.join(d, "m.js")
iec.MIN_PURIFIED = 3
sys.argv = ["x", os.path.join(HERE, "fixtures", "evolution_round3_gm.json")]
iec.main()
out = open(iec.MECH_PATH, encoding="utf-8").read()
check("the block sits between EVOLUTION_NEEDS and PVPOKE_GM", gm_lib.block_names(out) == ["EVOLUTION_NEEDS", "EVOLUTION_COSTS", "PVPOKE_GM"], gm_lib.block_names(out))
body = json.loads(re.search(r"const EVOLUTION_COSTS = (\{.*\});", out).group(1))
check("the block body is the table", body == c, body)
check("EVOLUTION_COSTS is on gm_lib.BLOCK_ORDER, after EVOLUTION_NEEDS", gm_lib.BLOCK_ORDER.index("EVOLUTION_COSTS") == gm_lib.BLOCK_ORDER.index("EVOLUTION_NEEDS") + 1)

# the real file
mech = open(os.path.join(os.path.dirname(HERE), "pokemon-mechanics.js"), encoding="utf-8").read()
real = json.loads(re.search(r"const EVOLUTION_COSTS = (\{.*\});", mech).group(1))
check("pokemon-mechanics.js carries Magikarp 360, Dratini 22, Gimmighoul 999", real["purified"].get("magikarp") == 360 and real["purified"].get("dratini") == 22 and real["item"].get("gimmighoul") == 999, real["item"])
check("the real block stays under 6 KB", len(json.dumps(real, separators=(",", ":"))) < 6000, len(json.dumps(real)))
needs = json.loads(re.search(r"const EVOLUTION_NEEDS = (\{.*\});", mech).group(1))
check("the real needs carry Inkay and Dusk Rockruff", needs.get("inkay") == "needs the phone held upside down" and needs.get("rockruff|dusk") == "needs dusk", needs.get("inkay"))
br = json.loads(re.search(r"const EVOLUTION_BRANCHES = (\{.*\});", mech).group(1))
check("the real Applin rows carry the 20-item cost", [r.get("itemCost") for r in br["applin"]] == [20, 20, 20], br["applin"])
print("%d failed" % len(fails))
sys.exit(1 if fails else 0)
