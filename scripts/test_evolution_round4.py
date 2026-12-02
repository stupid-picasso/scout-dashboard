#!/usr/bin/env python3
"""Round 4 of the evolve audit for import_evolution_needs.py, on its own fixture (scripts/fixtures/evolution_round4_gm.json, no network):
a regional template with no `form` field (Hisuian Sliggoo) is keyed species|form from its template id, so it neither takes the plain
species' key nor makes the plain species look lure-gated; and the real block carries it that way."""
import json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import import_evolution_needs as ien

fails = []
def check(name, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + name + ("" if ok else "  " + str(detail)[:300]))
    if not ok:
        fails.append(name)

gm = json.load(open(os.path.join(HERE, "fixtures", "evolution_round4_gm.json"), encoding="utf-8"))
n = ien.needs_of(gm)
check("Hisuian Sliggoo (no form field, listed first) is keyed sliggoo|hisuian", n.get("sliggoo|hisuian") == "needs a Rainy Lure", n)
check("plain Sliggoo carries no need", "sliggoo" not in n, n)
check("a form that has the field still works (Hisuian Sneasel)", n.get("sneasel|hisuian") == "needs a special task", n)
check("a plain species is untouched (Feebas)", n.get("feebas") == "needs a 20 km buddy walk", n)

mech = open(os.path.join(os.path.dirname(HERE), "pokemon-mechanics.js"), encoding="utf-8").read()
real = json.loads(re.search(r"const EVOLUTION_NEEDS = (\{.*\});", mech).group(1))
check("the real block has sliggoo|hisuian and no plain sliggoo", real.get("sliggoo|hisuian") == "needs a Rainy Lure" and "sliggoo" not in real)
print("%d failed" % len(fails))
sys.exit(1 if fails else 0)
