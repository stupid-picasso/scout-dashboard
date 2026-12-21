#!/usr/bin/env python3
"""The CP multiplier generator writes half levels from 40.5 up as the root mean square of the two whole levels around them (what the
game and PvPoke use), also for the rows it extends past the endpoint's last level, and leaves every level below 40.5 as the endpoint gave it.
The pokemon-mechanics.js table agrees with it. Offline: the endpoint is faked with straight +0.0025 steps from level 40, like pogoapi.net.
USAGE: python3 scripts/test_cpm_half_levels.py"""
import math, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import update_pokemon_data as u

fails = []
def check(name, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + name + ("" if ok else "  " + str(detail)[:300]))
    if not ok: fails.append(name)

step = 0.0025
raw = [{"level": 1.0 + 0.5 * i, "multiplier": 0.094 + 0.005 * i} for i in range(0, 78) if 1.0 + 0.5 * i < 40]
raw += [{"level": 40 + 0.5 * i, "multiplier": round(0.7903 + step * i, 8)} for i in range(0, 11)]   # 40 .. 45, straight steps
u.fetch_json = lambda url: raw
block, n = u.build_cpm_block()
table = {float(k): float(v) for k, v in re.findall(r"(\d+(?:\.\d+)?): (\d*\.\d+)", block)}
whole = lambda L: table[float(L)]
rms = lambda L: math.sqrt((whole(L - 0.5) ** 2 + whole(L + 0.5) ** 2) / 2)
bad = [L for L in (40.5, 41.5, 44.5, 45.5, 48.5, 50.5) if abs(table[L] - rms(L)) > 2e-8]
check("generated half levels 40.5 .. 50.5 are the RMS of the whole levels around them", not bad, bad)
check("the straight step is no longer what 40.5 gets", abs(table[40.5] - (0.7903 + step)) > 1e-6, table[40.5])
check("whole levels keep the endpoint's values and its extension", abs(whole(41) - round(0.7903 + 2 * step, 8)) < 1e-8 and 51.0 in table, whole(41))
check("levels below 40.5 are the endpoint's", all(abs(table[r["level"]] - r["multiplier"]) < 1e-8 for r in raw if r["level"] < 40.5))

src = open(os.path.join(ROOT, "pokemon-mechanics.js"), encoding="utf-8").read()
mech = {float(k): float(v) for k, v in re.findall(r"(\d+(?:\.\d+)?):\s*(\d*\.\d+)", re.search(r"const CPM = \{.*?\n\};", src, re.S).group(0))}
bad = [L for L in sorted(mech) if L >= 40.5 and L != int(L) and abs(mech[L] - math.sqrt((mech[L - 0.5] ** 2 + mech[L + 0.5] ** 2) / 2)) > 2e-8]
check("pokemon-mechanics.js half levels from 40.5 up agree", not bad, bad)
print(f"{len(fails)} failed")
sys.exit(1 if fails else 0)
