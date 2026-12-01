#!/usr/bin/env python3
"""Checks import_evolution_needs.needs_of on a saved excerpt of the game master (scripts/fixtures/evolution_needs_gm.json, no network):
one check per class of gate (task, buddy walk, lure, time of day, full moon), the species that must NOT get a need (branches,
mixed day/night forms, candy-only), the generated block in pokemon-mechanics.js, and the block's place in gm_lib.BLOCK_ORDER."""
import json, os, re, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import gm_lib
import import_evolution_needs as ien

fails = []
def check(name, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + name + ("" if ok else "  " + str(detail)[:300]))
    if not ok:
        fails.append(name)

gm = json.load(open(os.path.join(HERE, "fixtures", "evolution_needs_gm.json"), encoding="utf-8"))
t = ien.needs_of(gm)

TASK, LURE = "needs a special task", "needs a %s Lure"
for k in ("primeape", "bisharp", "floette", "floette|blue", "pancham", "spritzee", "swirlix", "poipole", "snom", "qwilfish|hisuian", "sneasel|hisuian", "kubfu"):
    check("task: %s needs a special task" % k, t.get(k) == TASK, t.get(k))
for k, km in (("feebas", 20), ("bonsly", 15), ("mime jr.", 15), ("happiny", 15), ("woobat", 1), ("pawmo", 25)):
    check("walk: %s needs a %d km buddy walk" % (k, km), t.get(k) == "needs a %d km buddy walk" % km, t.get(k))
for k, kind in (("magneton", "Magnetic"), ("charjabug", "Magnetic"), ("sliggoo", "Rainy"), ("crabrawler", "Glacial")):
    check("lure: %s needs a %s Lure" % (k, kind), t.get(k) == LURE % kind, t.get(k))
for k, txt in (("tyrunt", "needs daytime"), ("yungoos", "needs daytime"), ("fomantis", "needs daytime"), ("amaura", "needs night")):
    check("time of day: %s %s" % (k, txt), t.get(k) == txt, t.get(k))
check("full moon: Ursaring needs a full moon", t.get("ursaring") == "needs a full moon", t.get("ursaring"))
check("a species whose next step branches (Eevee) is left to EVOLUTION_BRANCHES", "eevee" not in t)
check("Rockruff (Midday by day, Midnight by night) has no single need", "rockruff" not in t)
check("a candy-only evolution (Pidgey) has no need", "pidgey" not in t)
check("a regional form keeps its own key and the plain species is not gated by it", "qwilfish" not in t and "sneasel" not in t)
check("every text is one of the app's phrases", all(re.match(r"^needs (a (special task|full moon|\d+ km buddy walk|(Magnetic|Mossy|Glacial|Rainy) Lure)|daytime|night)$", v) for v in t.values()), t)

# the script writes the block (stub mechanics file; the size guard lowered for the small fixture)
d = tempfile.mkdtemp()
stub = "a\n" + gm_lib.block_text("PVP_TIER", "x.py", "const PVP_TIER_GREAT = {};") + "\nconst EVOLUTION_NEEDS = {};\n\n" + gm_lib.block_text("PVPOKE_GM", "y.py", "const P = 1;") + "\n"
open(os.path.join(d, "m.js"), "w", encoding="utf-8").write(stub)
ien.MECH_PATH = os.path.join(d, "m.js")
ien.MIN_NEEDS = 5
sys.argv = ["x", os.path.join(HERE, "fixtures", "evolution_needs_gm.json")]
ien.main()
out = open(ien.MECH_PATH, encoding="utf-8").read()
names = gm_lib.block_names(out)
check("the block sits between PVP_TIER and PVPOKE_GM", names == ["PVP_TIER", "EVOLUTION_NEEDS", "PVPOKE_GM"], names)
body = re.search(r"const EVOLUTION_NEEDS = (\{.*\});", out).group(1)
check("the block body is the table, sorted", json.loads(body) == dict(sorted(t.items())) and list(json.loads(body)) == sorted(t))

# the real file
mech = open(os.path.join(os.path.dirname(HERE), "pokemon-mechanics.js"), encoding="utf-8").read()
real = json.loads(re.search(r"// GENERATED BLOCK: EVOLUTION_NEEDS .*\nconst EVOLUTION_NEEDS = (\{.*\});\n// END GENERATED BLOCK: EVOLUTION_NEEDS", mech).group(1))
check("pokemon-mechanics.js carries a generated EVOLUTION_NEEDS block", len(real) >= 30, len(real))
check("the old hand-written entries are all still there", all(k in real for k in ("magneton", "nosepass", "charjabug", "yamask|galarian", "farfetch'd|galarian", "dipplin")))
check("the new classes are in the real block", all(k in real for k in ("feebas", "primeape", "bisharp", "sliggoo|hisuian", "crabrawler", "tyrunt", "amaura", "ursaring", "pawmo")) and "sliggoo" not in real)
check("EVOLUTION_NEEDS is on gm_lib.BLOCK_ORDER", "EVOLUTION_NEEDS" in gm_lib.BLOCK_ORDER)
check("the generated block stays small", len(json.dumps(real, separators=(",", ":"))) < 6000)
print("%d failed" % len(fails))
sys.exit(1 if fails else 0)
