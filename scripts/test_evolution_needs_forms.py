#!/usr/bin/env python3
"""A refresh of EVOLUTION_NEEDS must keep the Rainy Lure on `sliggoo|hisuian` and never emit plain `sliggoo`.
The game master has no Hisuian Sliggoo template (fixtures/evolution_needs_forms_gm.json mirrors that: only the plain templates, which
carry the lure branch), so the importer re-keys it with --form-only, which the weekly workflow always passes. Also pins that the
workflow passes it, and that the real block matches."""
import json, os, re, subprocess, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import gm_lib

fails = []
def check(name, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + name + ("" if ok else "  " + str(detail)[:300]))
    if not ok:
        fails.append(name)

fixture = os.path.join(HERE, "fixtures", "evolution_needs_forms_gm.json")

def run(*flags):
    d = tempfile.mkdtemp()
    stub = "a\n" + gm_lib.block_text("PVP_TIER", "x.py", "const PVP_TIER_GREAT = {};") + "\nconst EVOLUTION_NEEDS = {};\n\n" + gm_lib.block_text("PVPOKE_GM", "y.py", "const P = 1;") + "\n"
    open(os.path.join(d, "pokemon-mechanics.js"), "w", encoding="utf-8").write(stub)
    code = "import sys; sys.path.insert(0, %r); import import_evolution_needs as m; m.MIN_NEEDS = 2; m.needs_of_orig = m.needs_of; " \
           "m.needs_of = lambda gm: dict(m.needs_of_orig(gm), feebas='needs a 20 km buddy walk'); sys.argv = ['x'] + %r; m.main()" % (HERE, list(flags) + [fixture])
    r = subprocess.run([sys.executable, "-c", code], cwd=d, capture_output=True, text=True)
    out = open(os.path.join(d, "pokemon-mechanics.js"), encoding="utf-8").read()
    m = re.search(r"const EVOLUTION_NEEDS = (\{.*\});", out)
    return json.loads(m.group(1)) if m and r.returncode == 0 else {"_error": r.stderr[-300:]}

t = run("--form-only")
check("the lure is kept on sliggoo|hisuian", t.get("sliggoo|hisuian") == "needs a Rainy Lure", t)
check("plain sliggoo is not emitted", "sliggoo" not in t, t)
check("other species are untouched", t.get("feebas") == "needs a 20 km buddy walk", t)

wf = open(os.path.join(ROOT, ".github", "workflows", "update-pvpoke-data.yml"), encoding="utf-8").read()
check("the weekly workflow runs the importer with --form-only", re.search(r"^\s*retry python scripts/import_evolution_needs\.py --form-only\s*$", wf, re.M) is not None)

mech = open(os.path.join(ROOT, "pokemon-mechanics.js"), encoding="utf-8").read()
real = json.loads(re.search(r"const EVOLUTION_NEEDS = (\{.*\});", mech).group(1))
check("the real block has sliggoo|hisuian and no plain sliggoo", real.get("sliggoo|hisuian") == "needs a Rainy Lure" and "sliggoo" not in real)
print("%d failed" % len(fails))
sys.exit(1 if fails else 0)
