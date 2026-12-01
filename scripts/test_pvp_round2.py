#!/usr/bin/env python3
"""import_pvp_tier_data cup tables (PvP re-audit round 2, C3): beyond the top CUP_TOP species a cup keeps a {score, tier} row for every
species down to the A cut, with no moves / counters / matchups. No network."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import import_pvp_tier_data as imp

fails = []
def check(name, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + name + ("" if ok else "  " + str(detail)))
    if not ok: fails.append(name)

# A synthetic cup ranking of 1000 species, scores 100 down to 50, a few shadow rows.
rows = [{"speciesId": "sp%03d" % i, "score": 100 - i * 0.05, "moveset": ["a", "b", "c"],
         "counters": [{"opponent": "x", "rating": 100}], "matchups": [{"opponent": "y", "rating": 900}]} for i in range(1000)]
rows.append({"speciesId": "sp120_shadow", "score": 93.99, "moveset": ["a", "b"]})
rows.sort(key=lambda r: -r["score"])
cuts = imp.tier_cuts(rows)
t = imp.build_table(rows[:imp.CUP_TOP * 2], cuts)
best = lambda e: max(e.get("score", 0), e.get("shadowScore", 0))
keep = sorted(t, key=lambda k: -best(t[k]))[:imp.CUP_TOP]
base = {k: t[k] for k in keep}
check("fixture: the old table has exactly CUP_TOP species", len(base) == imp.CUP_TOP, len(base))
out = imp.add_tier_only_rows({k: dict(v) for k, v in base.items()}, rows, cuts)
a_cut = cuts[1]
above = {r["speciesId"] for r in rows if r["score"] >= a_cut and not r["speciesId"].endswith("_shadow")}
check("fixture: far more A-or-better species than CUP_TOP", len(above) > 2 * imp.CUP_TOP, len(above))
check("every species at or above the A cut has a row", all(s in out for s in above), sorted(above - set(out))[:5])
check("no row below the A cut is added", all(k in base or out[k]["score"] >= a_cut - 0.05 for k in out))
extra = [k for k in out if k not in base]
check("the added rows are exactly {score, tier}", extra and all(set(out[k]) == {"score", "tier"} for k in extra if k != "sp120"), [out[k] for k in extra[:2]])
check("the added rows are tier S or A", all(out[k]["tier"] in ("S", "A") for k in extra))
check("the top rows are unchanged (moves, matchups kept)", all(out[k] == base[k] for k in base if "shadowScore" not in out[k] or "shadowScore" in base[k]))
check("a kept species keeps its moves", "moves" in out[keep[0]] and "mu" in out[keep[0]])
check("a shadow row beyond the top gets shadowScore/shadowTier only", out["sp120"].get("shadowTier") in ("S", "A") and "shadowMoves" not in out["sp120"], out.get("sp120"))
check("idempotent", imp.add_tier_only_rows({k: dict(v) for k, v in out.items()}, rows, cuts) == out)
check("an empty ranking adds nothing", imp.add_tier_only_rows({}, [], imp.tier_cuts([])) == {})

sys.exit(1 if fails else 0)
