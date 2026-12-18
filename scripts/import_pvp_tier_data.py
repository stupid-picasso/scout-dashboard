#!/usr/bin/env python3
"""
import_pvp_tier_data.py — species-level PVP meta tier (Great League / Ultra
League), sourced from PvPoke's public "overall" rankings.

WHY THIS EXISTS
----------------
The app's existing "Rank %" (bestRank / IV rank) is a per-species IV
percentile: how good THIS individual's IVs are relative to the best possible
IVs for its OWN species under the CP cap. It says nothing about whether the
species itself is any good in the meta — a perfect-IV Pikachu can show
100.0% and still be worthless in Great League. This script pulls a genuine
species-level competitiveness signal (PvPoke's 0-100 "score", which already
accounts for matchup spread across the meta) so the PVP list can sort by
real viability first, IV rank as tiebreak within tier.

SOURCE
------
https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/rankings/all/overall/rankings-1500.json
https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/rankings/all/overall/rankings-2500.json
(1500 = Great League cap, 2500 = Ultra League cap — same CP caps the app
already uses for its own league buckets.)

TIER BUCKETS
------------
Rank-based by default (--fixed-bars: the old bars S>=90 A>=75 B>=55): rank-based, per league (PvPoke's absolute scores drift between seasons, so fixed
score bars make tiers meaningless): species are ordered by score and
  S: top 4%     A: next 11%     B: next 20%     C: the rest
The cut-off scores come from the whole ranking file (tier_cuts), also when only
the top rows of a cup table are stored.

SHADOW HANDLING
---------------
PvPoke lists Shadow forms as separate entries (e.g. "ninetales_shadow").
The app tracks Shadow as a boolean flag on the individual (isShadow(p)),
not baked into the species name, so both the plain-form and shadow-form
scores are kept under the same species key: { score, tier, shadowScore,
shadowTier }. Lookup at call time picks the right one based on isShadow(p).

USAGE
-----
    python3 scripts/import_pvp_tier_data.py

Also stores PvPoke's recommended moveset per species ("moves" / "shadowMoves") and,
for tier B or better, its simulated best matchups ("mu") and worst matchups ("cn").

Writes/updates the PVP_TIER_GREAT / PVP_TIER_ULTRA blocks in
pokemon-mechanics.js (same GENERATED BLOCK convention as the other
import_*.py scripts in this repo).
"""
import json
import re
import sys

import gm_lib

GREAT_URL = "https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/rankings/all/overall/rankings-1500.json"
ULTRA_URL = "https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/rankings/all/overall/rankings-2500.json"
MECH_PATH = "pokemon-mechanics.js"
MIN_RANKED = 100   # fewer species than this in the Great or Ultra table means the ranking file is empty or changed shape (live: about 790 / 600)
MIN_EXTRA = 20     # same for the Little / Master / Mega tables (kept to the best 80)
_B = "https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/rankings/"
# Smaller tables: only the top species per format (the rest is never fielded).
EXTRA = [
    ("LITTLE", _B + "little/overall/rankings-500.json"),
    ("MASTER", _B + "all/overall/rankings-10000.json"),
    ("MEGA", _B + "mega/overall/rankings-10000.json"),
]
EXTRA_TOP = 80
# Cup / Mega ranking files PvPoke publishes (id, CP cap). Stored as PVP_CUP_TABLES["id@cp"]
# and used by the GBL card for the matching weekly cup. Smaller than the open tables.
CUP_FILES = [
    ("mega", 1500), ("mega", 2500), ("mega", 10000),
    ("colormega", 1500), ("laic2027", 1500), ("willpower", 1500), ("catch", 1500),
    ("fantasy", 2500), ("retro", 1500),
    ("premier", 10000),
]
CUP_TOP = 40
FEED_PATH = "data/feed.json"


def live_cup_files(feed_path=None, known=None):
    """Cups the live GBL feed names (a league's `pvpoke` key "id@cp", set by update_events_gbl.py) that CUP_FILES does not list, e.g. the
    Holiday Cup: such a cup keeps its ranking table through the weekly refresh while it is on, and drops out once the feed no longer has it.
    No feed file or a bad one adds nothing."""
    known = set(CUP_FILES if known is None else known)
    try:
        with open(feed_path or FEED_PATH, encoding="utf-8") as f:
            weeks = json.load(f).get("gbl") or []
    except (OSError, ValueError, AttributeError):
        return []
    out = []
    for w in weeks:
        for lg in (w.get("leagues") or []) if isinstance(w, dict) else []:
            m = re.match(r"^([a-z0-9_]+)@(\d+)$", (lg.get("pvpoke") or "") if isinstance(lg, dict) else "")
            if m and (m.group(1), int(m.group(2))) not in known:
                known.add((m.group(1), int(m.group(2))))
                out.append((m.group(1), int(m.group(2))))
    return out


def fetch(url):
    return gm_lib.fetch_json(url, timeout=30)


TIER_SHARES = (0.04, 0.11, 0.20)   # S, A, B as shares of the species in a league; the rest is C
# Moves PvPoke spells per type/form, mapped to the app's AUTHORITATIVE_MOVES names; "none" is a placeholder and is dropped.
MOVE_FIXES = {"aegislash charge psycho cut": "psycho cut", "techno blast douse": "techno blast water"}


def norm_move(name):
    m = name.lower().replace("_", " ").strip()
    if m == "none" or not m: return None
    if m.startswith("hidden power"): return "hidden power"
    return MOVE_FIXES.get(m, m)


def norm_moveset(moves):
    out = []
    for x in moves or []:
        m = norm_move(x)
        if m and m not in out: out.append(m)
    return "|".join(out) if len(out) >= 2 else None


def tier_cuts(rankings):
    """Score cut-offs (S, A, B) for a league: the lowest score still inside each top share of its species."""
    best = {}
    for r in rankings:
        if r.get("score") is None: continue
        sid = r.get("speciesId", "")
        base = sid[:-len("_shadow")] if sid.endswith("_shadow") else sid
        best[base] = max(best.get(base, 0), r["score"])
    scores = sorted(best.values(), reverse=True)
    n, cuts, acc = len(scores), [], 0.0
    if not n: return (float("inf"),) * 3
    for share in TIER_SHARES:
        acc += share
        cuts.append(scores[max(1, int(n * acc + 0.5)) - 1])
    return tuple(cuts)


# Rank-based tiers are the default; --fixed-bars restores the old fixed score bars (S>=90, A>=75, B>=55).
RANK_TIERS = "--fixed-bars" not in sys.argv


def tier_for(score, cuts=None):
    if cuts is None:
        cuts = (90, 75, 55)
    if score >= cuts[0]: return "S"
    if score >= cuts[1]: return "A"
    if score >= cuts[2]: return "B"
    return "C"


def build_table(rankings, cuts=None, rank_tiers=None):
    """cuts: tier_cuts of the full ranking when `rankings` is only its top rows."""
    cuts = (cuts or tier_cuts(rankings)) if (RANK_TIERS if rank_tiers is None else rank_tiers) else None
    table = {}
    for row in rankings:
        sid = row.get("speciesId", "")
        score = row.get("score")
        if score is None:
            continue
        is_shadow = sid.endswith("_shadow")
        base = sid[:-len("_shadow")] if is_shadow else sid
        # Alt forms (e.g. "castform_sunny", "necrozma_dusk_mane") stay under
        # their own distinct key rather than collapsing into the base
        # species — they're mechanically different Pokemon, same as the
        # movepool/evolution import scripts treat them.
        entry = table.setdefault(base, {})
        # PvPoke's simulated best moveset: [fast, charged1, charged2]. Stored as
        # one compact "fast|charged1|charged2" string in the app's own move
        # naming (lowercase, spaces) to keep the generated block small.
        moveset = row.get("moveset") or []
        mv = norm_moveset(moveset)
        # PvPoke's simulated matchups: the 5 species this one beats best ("mu")
        # and the 5 that beat it ("cn"), as "id:rating|id:rating". Rating is
        # 0-1000, above 500 is a win. Kept only for species worth fielding
        # (tier B or better) so the generated block stays small.
        def pack(rows):
            return "|".join(f"{r['opponent']}:{int(r['rating'])}" for r in (rows or [])[:5])
        keep_matchups = tier_for(score, cuts) != "C"
        if is_shadow:
            entry["shadowScore"] = round(score, 1)
            entry["shadowTier"] = tier_for(score, cuts)
            if mv: entry["shadowMoves"] = mv
            if keep_matchups:
                entry["shadowCn"] = pack(row.get("counters"))
                entry["shadowMu"] = pack(row.get("matchups"))
        else:
            entry["score"] = round(score, 1)
            entry["tier"] = tier_for(score, cuts)
            if mv: entry["moves"] = mv
            if keep_matchups:
                entry["cn"] = pack(row.get("counters"))
                entry["mu"] = pack(row.get("matchups"))
    return table


def add_tier_only_rows(table, rows, cuts):
    """Beyond a cup's top rows, add every species scoring at or above the A cut as {score, tier} only (no moves, counters or matchups),
    so a cup's tier cuts (taken from the full ranking) have a row for each A-tier species. Species already in `table` are left alone."""
    if not cuts or cuts[1] == float("inf"): return table
    for row in rows:
        score, sid = row.get("score"), row.get("speciesId", "")
        if score is None or score < cuts[1]: continue
        shadow = sid.endswith("_shadow")
        base = sid[:-len("_shadow")] if shadow else sid
        e = table.get(base)
        if e is None: e = table[base] = {}
        elif ("shadowScore" if shadow else "score") in e: continue
        if shadow: e["shadowScore"], e["shadowTier"] = round(score, 1), tier_for(score, cuts)
        else: e["score"], e["tier"] = round(score, 1), tier_for(score, cuts)
    return table


def main():
    great = build_table(fetch(GREAT_URL))
    ultra = build_table(fetch(ULTRA_URL))
    if len(great) < MIN_RANKED or len(ultra) < MIN_RANKED:
        sys.exit(f"PvPoke rankings changed shape ({len(great)} Great, {len(ultra)} Ultra species); keeping old data")
    extra = {}
    for key, url in EXTRA:
        rows = sorted((r for r in fetch(url) if r.get("score") is not None), key=lambda r: -r["score"])
        extra[key] = build_table(rows[:EXTRA_TOP * 2], tier_cuts(rows))
        # build_table merges shadow + plain rows; trim to the best EXTRA_TOP keys
        best = lambda e: max(e.get("score", 0), e.get("shadowScore", 0))
        keep = sorted(extra[key], key=lambda k: -best(extra[key][k]))[:EXTRA_TOP]
        extra[key] = {k: extra[key][k] for k in keep}
        print(f"{key}: {len(extra[key])} species")
        if len(extra[key]) < MIN_EXTRA:
            sys.exit(f"PvPoke {key} ranking changed shape ({len(extra[key])} species); keeping old data")
    cups = {}
    for cid, cp in CUP_FILES + live_cup_files():
        try:
            rows = sorted((r for r in fetch(_B + f"{cid}/overall/rankings-{cp}.json") if r.get("score") is not None), key=lambda r: -r["score"])
        except Exception as ex:
            print(f"cup {cid}@{cp} unavailable ({ex}); skipped")
            continue
        cuts = tier_cuts(rows)
        t = build_table(rows[:CUP_TOP * 2], cuts)
        best = lambda e: max(e.get("score", 0), e.get("shadowScore", 0))
        keep = sorted(t, key=lambda k: -best(t[k]))[:CUP_TOP]
        cups[f"{cid}@{cp}"] = add_tier_only_rows({k: t[k] for k in keep}, rows, cuts)
    print(f"Cup tables: {sorted(cups)}")
    print(f"Great League: {len(great)} species")
    print(f"Ultra League: {len(ultra)} species")

    for name, sample in [("bulbasaur", great.get("bulbasaur")), ("azumarill", great.get("azumarill"))]:
        print(f"  spot-check {name}: {sample}")

    with open(MECH_PATH, "r", encoding="utf-8") as f:
        src = f.read()

    block = (
        "// GENERATED BLOCK: PVP_TIER (import_pvp_tier_data.py) — do not hand-edit\n"
        "const PVP_TIER_GREAT = " + json.dumps(great, separators=(",", ":")) + ";\n"
        "const PVP_TIER_ULTRA = " + json.dumps(ultra, separators=(",", ":")) + ";\n"
        + "".join("const PVP_TIER_%s = %s;\n" % (k, json.dumps(v, separators=(",", ":"))) for k, v in extra.items())
        + "const PVP_CUP_TABLES = " + json.dumps(cups, separators=(",", ":")) + ";\n" +
        "// END GENERATED BLOCK: PVP_TIER"
    )

    existed = bool(gm_lib.block_pattern("PVP_TIER").search(src))
    # A new block must land BEFORE pvpTierFor()/the window.PokemonMechanics export: both reference PVP_TIER_GREAT/PVP_TIER_ULTRA
    # by value at parse time (not just inside a function body), so appending at the end of the file would leave them referenced
    # before their `const` is initialized (TDZ ReferenceError on load).
    src = gm_lib.replace_block(src, "PVP_TIER", block, before="function pvpTierFor(name, isShadow, leagueKey) {")
    print("Updated existing PVP_TIER block." if existed else "Inserted new PVP_TIER block before pvpTierFor().")

    with open(MECH_PATH, "w", encoding="utf-8") as f:
        f.write(src)


if __name__ == "__main__":
    main()
