#!/usr/bin/env python3
"""update_pokemon_data.py exits 0 on a clean main and still exits 1 on a real stat conflict (offline: a pogoapi.net fake in the real file shape).

The form-less SPECIES_GM row of a FORME species (Aegislash, Pumpkaboo, Zygarde, Minior ...) is ONE specific forme, while the old check compared it
with the single row the script keeps from pogoapi.net's list (the first Normal form, else the first listed). Eleven species therefore failed a clean
main. Now such a species passes when its row equals ANY forme pogoapi.net lists (plus Minior's Meteor forme, which the API lacks); every other
species must still equal the one row, and a forme species whose row matches no forme still fails.
USAGE: python3 scripts/test_updater_clean_main.py"""
import contextlib, io, os, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import update_pokemon_data as u

fails = []
def check(name, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + name + ("" if ok else "  " + str(detail)[:400]))
    if not ok: fails.append(name)

REAL = open(os.path.join(ROOT, "pokemon-mechanics.js"), encoding="utf-8", newline="").read()
FINAL = u.final_base_stats(REAL)
FORMES = {681, 710, 711, 718, 745, 746, 774, 876, 888, 889, 964}
OK_CPM = lambda: ("const CPM = {\n  1: 0.094\n};", 1)
OK_PU = lambda: (u.POWERUP_START_MARKER + "\nconst _POWERUP_RUNS = [[1, 1, 1, 0]];\n" + u.POWERUP_END_MARKER, 1)

def entry(dex, form, st):
    return {"pokemon_id": dex, "pokemon_name": "x%d" % dex, "form": form, "base_attack": st[0], "base_defense": st[1], "base_stamina": st[2]}

def fake_api(mutate=None):
    """pogoapi.net's pokemon_stats.json shape: one Normal row per species; a FORME species lists several formes, the first (the one the script keeps) NOT the
    form-less game-master row, the matching forme further down. Minior lists only Core colours (the game master's form-less row is Meteor)."""
    rows = []
    for dex, st in sorted(FINAL.items()):
        if dex == 774:
            rows += [entry(dex, "Red", [218, 131, 155]), entry(dex, "Blue", [218, 131, 155])]
        elif dex in FORMES:
            rows += [entry(dex, "Alpha", [st[0] + 9, st[1], st[2]]), entry(dex, "Beta", [st[0], st[1] + 9, st[2]]), entry(dex, "Gamma", list(st))]
        else:
            rows.append(entry(dex, "Normal", list(st)))
    if mutate: mutate(rows)
    return rows

def run(rows):
    """u.main() on a temp copy of the real pokemon-mechanics.js with pogoapi.net replaced by `rows`; returns (rc, stderr text, file unchanged)."""
    with tempfile.TemporaryDirectory() as d:
        mech = os.path.join(d, "pokemon-mechanics.js")
        open(mech, "w", encoding="utf-8", newline="").write(REAL)
        saved = (u.MECH_PATH, u.fetch_json, u.build_cpm_block, u.build_powerup_block)
        err = io.StringIO()
        try:
            u.MECH_PATH = mech
            u.fetch_json = lambda url: rows
            u.build_cpm_block, u.build_powerup_block = OK_CPM, OK_PU
            os.environ.pop("GITHUB_OUTPUT", None)
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(err):
                rc = u.main()
        finally:
            u.MECH_PATH, u.fetch_json, u.build_cpm_block, u.build_powerup_block = saved
        after = open(mech, encoding="utf-8", newline="").read()
        return rc, err.getvalue(), after

check("the fake covers every forme species the real table has a form-less row for", FORMES <= set(FINAL), sorted(FORMES - set(FINAL)))

rc, err, after = run(fake_api())
check("clean main: exit 0 and no ERROR line", rc == 0 and "ERROR" not in err, (rc, err))

# A real conflict still fails: a non-forme species whose game-master row differs from pogoapi.net
plain = next(d for d in sorted(FINAL) if d not in FORMES and d > 100)
def break_plain(rows):
    for r in rows:
        if r["pokemon_id"] == plain: r["base_attack"] += 1
rc, err, _ = run(fake_api(break_plain))
check("a real conflict on an ordinary species exits 1 and names it", rc == 1 and ("dex %d " % plain) in err, (rc, err))

# A forme species whose row matches none of the listed formes also fails
def break_forme(rows):
    for r in rows:
        if r["pokemon_id"] == 681:
            r["base_attack"], r["base_defense"], r["base_stamina"] = 1, 2, 3
rc, err, _ = run(fake_api(break_forme))
check("a forme species that matches no listed forme exits 1", rc == 1 and "dex 681 " in err, (rc, err))

# Minior: the form-less row is the Meteor forme, which pogoapi.net does not list, so the script knows it as an extra forme
mech_minior = FINAL[774]
check("Minior's form-less row is the Meteor forme the API lacks", mech_minior == [116, 194, 155], mech_minior)

print("\n%d failed" % len(fails) if fails else "\nall passed")
sys.exit(1 if fails else 0)
