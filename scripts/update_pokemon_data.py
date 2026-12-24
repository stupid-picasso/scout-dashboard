#!/usr/bin/env python3
"""
Weekly Pokemon data refresh.

Pulls the latest authoritative Pokemon GO base stats from pogoapi.net and
compares against this repo's pokemon-mechanics.js. Two kinds of changes are
possible:

  1. Stat corrections for Pokemon we already track (dex already in
     BASE_STATS/DEX_NAMES, atk/def/sta values differ). These are safe,
     mechanical, low-risk edits -> applied directly and auto-committed.

  2. Brand-new Pokemon (dex number not yet in DEX_NAMES at all, e.g. a new
     game update). These need a name, base stats, AND a sprite -> written to
     a separate file (new_pokemon.json) and left for the workflow to open as
     a PR instead of auto-committing, since a sprite needs fetching/review.

GITHUB_OUTPUT flags (base_stat_fixes, table_fixes, new_pokemon) tell the workflow what happened so it can decide whether
to commit-to-main, open a PR, both, or do nothing.
"""
import json
import math
import os
import re
import sys
import urllib.request

import gm_lib

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MECH_PATH = os.path.join(REPO_ROOT, "pokemon-mechanics.js")
NEW_POKEMON_PATH = os.path.join(REPO_ROOT, "data", "new_pokemon.json")
SPRITE_DIR = os.path.join(REPO_ROOT, "sprites")

POGOAPI_STATS_URL = "https://pogoapi.net/api/v1/pokemon_stats.json"
# The two tables the IV solver runs on. Both are derived from Niantic's own
# GAME_MASTER (PokeMiners mirrors the raw file; pogoapi.net republishes the
# relevant slices as clean JSON), which is the same source PokeGenie/CalcyIV
# ultimately read. Hand-typing either one is how the level 41+ Stardust tiers
# ended up wrong, so both are now regenerated from the API on every run
# (CPM, and _POWERUP_RUNS, the one Power-Up cost table the dust tiers derive from).
POGOAPI_CPM_URL = "https://pogoapi.net/api/v1/cp_multiplier.json"
POGOAPI_POWERUP_URL = "https://pogoapi.net/api/v1/pokemon_powerup_requirements.json"
# Public sprite source used only for brand-new dex numbers we don't have a
# local sprite for yet (existing 1025 sprites are untouched).
SPRITE_URL_TEMPLATE = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/{dex}.png"


def _request(url):
    return urllib.request.Request(url, headers={"User-Agent": gm_lib.USER_AGENT})


def fetch_json(url):
    return gm_lib.fetch_json(url, timeout=60)


def fetch_bytes(url):
    with urllib.request.urlopen(_request(url), timeout=60) as resp:
        return resp.read()


def load_current():
    content = open(MECH_PATH, encoding="utf-8").read()

    m = re.search(r"const BASE_STATS = \{(.*?)\n\};", content, re.S)
    base_stats = {}
    for match in re.finditer(r"(\d+):\[(\d+),(\d+),(\d+)\]", m.group(1)):
        base_stats[int(match.group(1))] = [
            int(match.group(2)), int(match.group(3)), int(match.group(4))
        ]

    m2 = re.search(r'const DEX_NAMES = \{(.*?)\n\};', content, re.S)
    dex_names = {}
    for match in re.finditer(r'(\d+):"([^"]+)"', m2.group(1)):
        dex_names[int(match.group(1))] = match.group(2)

    return content, base_stats, dex_names, max(dex_names)


def final_base_stats(content):
    """dex -> [atk,def,sta] as the app really sees BASE_STATS: the literal table, then the SPECIES_GM block's rows written over it
    (pokemon-mechanics.js runs `BASE_STATS[dex] = ...` for every SPECIES_GM row, so the literal loses wherever both have a dex)."""
    m = re.search(r"const BASE_STATS = \{(.*?)\n\};", content, re.S)
    final = {int(a): [int(b), int(c), int(d)] for a, b, c, d in re.findall(r"(\d+):\[(\d+),(\d+),(\d+)\]", m.group(1))}
    g = re.search(r"const SPECIES_GM = (\{.*?\});\n", content, re.S)
    if g:
        for dex, row in json.loads(g.group(1)).items():
            final[int(dex)] = [int(v) for v in row.split("|")[0].split(",")]
    return final


# Species whose form-less game-master row is ONE specific forme of several (pokemon-mechanics.js keeps the others in BASE_STATS_BY_FORM). For
# these the conflict check below accepts a row that equals ANY forme pogoapi.net lists; every other dex must equal the single primary row.
FORME_SPECIES = frozenset({681, 710, 711, 718, 745, 746, 774, 876, 888, 889, 964})
# Formes the game has but pogoapi.net does not list: Minior's Meteor forme (the form-less row) is 116/194/155; the API only has the Core colours.
EXTRA_FORME_STATS = {774: [[116, 194, 155]]}
# dex -> every distinct [atk,def,sta] pogoapi.net lists for it, filled by build_authoritative() (empty when that is stubbed out).
ALL_FORM_STATS = {}


def build_authoritative():
    """dex -> (name, [atk,def,sta]), preferring the Normal form entry. Also fills ALL_FORM_STATS (every forme's stats per dex)."""
    raw = fetch_json(POGOAPI_STATS_URL)
    by_dex = {}
    ALL_FORM_STATS.clear()
    for entry in raw:
        dex = entry["pokemon_id"]
        stats = [entry["base_attack"], entry["base_defense"], entry["base_stamina"]]
        if stats not in ALL_FORM_STATS.setdefault(dex, []):
            ALL_FORM_STATS[dex].append(stats)
        form = entry.get("form") or ""
        is_normal = form.lower() in ("normal", "")
        if dex not in by_dex or is_normal:
            by_dex[dex] = (entry["pokemon_name"], stats, is_normal)
    return {dex: (name, stats) for dex, (name, stats, _) in by_dex.items()}


def stats_agree(dex, in_use, primary):
    """True when the base stats in use for `dex` are what pogoapi.net says: the primary row, or (FORME_SPECIES only) any of its formes."""
    if in_use == primary:
        return True
    return dex in FORME_SPECIES and (in_use in ALL_FORM_STATS.get(dex, []) or in_use in EXTRA_FORME_STATS.get(dex, []))


def _max_level_search():
    """Reads MAX_LEVEL_SEARCH out of pokemon-mechanics.js so the CPM table is
    always generated at least as far as the solver actually searches."""
    try:
        content = open(MECH_PATH, encoding="utf-8").read()
        m = re.search(r"const MAX_LEVEL_SEARCH = ([0-9.]+)", content)
        if m:
            return float(m.group(1))
    except Exception:
        pass
    return 51.0


def build_cpm_block():
    """Rebuilds the CPM literal from the authoritative CP-multiplier table."""
    raw = fetch_json(POGOAPI_CPM_URL)

    def pick(entry, *names):
        for n in names:
            if n in entry:
                return entry[n]
        raise KeyError(f"none of {names} in cp_multiplier entry {entry!r}")

    rows = sorted(
        (
            (
                float(pick(e, "level", "pokemon_level")),
                float(pick(e, "multiplier", "cp_multiplier")),
            )
            for e in raw
        ),
        key=lambda r: r[0],
    )
    if not rows:
        raise ValueError("cp_multiplier.json returned no rows")

    def fmt_level(level):
        return str(int(level)) if level == int(level) else str(level)

    def fmt_mult(mult):
        text = f"{mult:.8f}".rstrip("0")
        return text + "0" if text.endswith(".") else text

    # The endpoint currently stops at level 45, but the app searches to
    # MAX_LEVEL_SEARCH. Replacing the table wholesale therefore DELETED levels
    # 45.5-51 and left every maxed Pokemon unsolvable. From level 40 up the
    # multiplier is exactly linear, so the constant final step is measured from
    # the returned data (never assumed) and extended to the app's max level.
    max_level = _max_level_search()
    if rows[-1][0] < max_level:
        step = round(rows[-1][1] - rows[-2][1], 8)
        prev_step = round(rows[-2][1] - rows[-3][1], 8)
        if step > 0 and step == prev_step:
            lvl, mult = rows[-1]
            while lvl < max_level:
                lvl += 0.5
                mult = round(mult + step, 8)
                rows.append((lvl, mult))
            print(f"Extended CPM to level {max_level} at the table's constant +{step} step")
        else:
            raise ValueError(
                f"CPM data stops at level {rows[-1][0]} and the final step is not constant ({prev_step} then {step}); "
                f"levels above it would be missing"
            )

    # The game's half-level multiplier is the root mean square of the two whole-level multipliers around it. Below level 40 the endpoint
    # already agrees; from 40.5 up its (and the extension's) straight +0.0025 steps do not, which moved some CPs by one or two
    # (Venusaur L40.5 IV 0/2/1 is CP 2377, HP 151 in game). Those half levels are recomputed from the whole levels, as PvPoke does.
    whole = {lvl: mult for lvl, mult in rows if lvl == int(lvl)}
    rows = [
        (lvl, round(math.sqrt((whole[lvl - 0.5] ** 2 + whole[lvl + 0.5] ** 2) / 2), 8)
         if lvl >= 40.5 and lvl != int(lvl) and (lvl - 0.5) in whole and (lvl + 0.5) in whole else mult)
        for lvl, mult in rows
    ]

    cells = [f"{fmt_level(lvl)}: {fmt_mult(mult)}" for lvl, mult in rows]
    lines = ["  " + ", ".join(cells[i:i + 6]) + "," for i in range(0, len(cells), 6)]
    lines[-1] = lines[-1].rstrip(",")
    return "const CPM = {\n" + "\n".join(lines) + "\n};", len(rows)


POWERUP_START_MARKER = "// GENERATED BLOCK: POWERUP_RUNS"
POWERUP_END_MARKER = "// END GENERATED BLOCK: POWERUP_RUNS"
POWERUP_HEADER = (
    "// GENERATED BLOCK: POWERUP_RUNS (update_pokemon_data.py) \u2014 do not hand-edit\n"
    "// The one Power-Up cost table: the Power Up cost curve run-length encoded as [firstLevelOfRun, stardust, candy, xlCandy], each run covering\n"
    "// consecutive half-levels until the next run starts. The cost listed at level L is the cost to go from L to L+0.5. Pulled from pogoapi.net's\n"
    "// pokemon_powerup_requirements endpoint (republished from Niantic's GAME_MASTER) by scripts/update_pokemon_data.py, which rewrites this block.\n"
    "// Level 40+ costs XL Candy instead of regular Candy, which is why xlCandy is a separate column rather than a conversion.\n"
    "// MAX_POKEMON_LEVEL is the level the last run ends at (the highest level reachable by Power Up); there is no run starting there.\n"
)


def powerup_block_from(raw):
    """Builds the whole POWERUP_RUNS generated block (markers included) from the pogoapi.net table.

    The API gives a cost per half-level. A run is a stretch of consecutive half-levels with the same
    (stardust, candy, XL candy) cost, so a change in any one column starts a new run. The table must
    be gap-free: a missing half-level would make every later cost wrong, so it raises instead.
    """
    rows = sorted(
        (
            float(v["current_level"]),
            float(v["level_after_powering"]),
            (int(v["stardust_to_upgrade"]), int(v["candy_to_upgrade"]), int(v["xl_candy_to_upgrade"])),
        )
        for v in raw.values()
    )
    if not rows:
        raise ValueError("pokemon_powerup_requirements.json returned no rows")
    runs = []
    prev_cost = None
    for i, (level, after, cost) in enumerate(rows):
        if i and level != rows[i - 1][0] + 0.5:
            raise ValueError(f"power-up table has a gap before level {level}")
        if after != level + 0.5:
            raise ValueError(f"power-up table level {level} does not end half a level higher ({after})")
        if cost != prev_cost:
            runs.append((level, cost))
            prev_cost = cost

    def fmt_level(level):
        return str(int(level)) if level == int(level) else str(level)

    cells = [f"[{fmt_level(level)}, {c[0]}, {c[1]}, {c[2]}]" for level, c in runs]
    lines = ["  " + ", ".join(cells[i:i + 5]) + "," for i in range(0, len(cells), 5)]
    lines[-1] = lines[-1].rstrip(",")
    top = rows[-1][1]
    return (
        POWERUP_HEADER
        + "const _POWERUP_RUNS = [\n" + "\n".join(lines) + "\n];\n"
        + f"const MAX_POKEMON_LEVEL = {fmt_level(top)};\n"
        + POWERUP_END_MARKER
    ), len(runs)


def build_powerup_block():
    return powerup_block_from(fetch_json(POGOAPI_POWERUP_URL))


def replace_block(content, start_marker, end_marker, new_block):
    """Swaps the text from start_marker through the FIRST following end_marker.

    Returns (content, changed). A missing marker raises ValueError (the caller fails the run
    and writes nothing, so the existing working table stays in place).
    """
    start = content.find(start_marker)
    if start == -1:
        raise ValueError(f"could not find {start_marker!r} to regenerate")
    end = content.find(end_marker, start + len(start_marker))
    if end == -1:
        raise ValueError(f"no {end_marker!r} after {start_marker!r}")
    end += len(end_marker)
    if content[start:end] == new_block:
        return content, False
    return content[:start] + new_block + content[end:], True


def main():
    content, base_stats, dex_names, last_dex = load_current()
    authoritative = build_authoritative()

    stat_fixes = {}  # dex -> new [atk,def,sta]
    new_pokemon = {}  # dex -> {name, stats}

    for dex, (name, stats) in authoritative.items():
        if dex in base_stats:
            if not stats_agree(dex, base_stats[dex], stats):
                stat_fixes[dex] = stats
        else:
            new_pokemon[dex] = {"name": name, "stats": stats}

    changed_mech = False
    failures = []  # anything here makes the run exit non-zero and write nothing

    # Base stats the app really uses (SPECIES_GM written over the literal table) against pogoapi.net. A dex they disagree on is a failure
    # even when the literal table agrees: patching the literal would change nothing, because SPECIES_GM overwrites it.
    final = final_base_stats(content)
    conflicts = sorted(dex for dex, (_, stats) in authoritative.items() if dex in final and not stats_agree(dex, final[dex], stats))
    for dex in conflicts:
        print(f"ERROR: dex {dex} base stats in use are {final[dex]} but pogoapi.net says {authoritative[dex][1]} "
              f"(fix the importer that wrote the SPECIES_GM row, scripts/import_mega_levels.py)", file=sys.stderr)

    # Mechanics tables first: these drive every IV / CP / level calculation, so drift here is worse than a missing species. A refresh that
    # fails fails the run: nothing is written, so the old tables stay exactly as they were and the workflow goes red instead of passing quietly.
    mech_table_fixes = 0
    new_content = content

    try:
        cpm_block, cpm_rows = build_cpm_block()
        new_content, did = replace_block(new_content, "const CPM = {", "\n};", cpm_block)
        if did:
            changed_mech = True
            mech_table_fixes += 1
            print(f"Regenerated CPM table from pogoapi.net ({cpm_rows} levels)")
    except Exception as e:
        failures.append(f"CPM refresh failed: {e}")

    try:
        powerup_block, powerup_runs = build_powerup_block()
        new_content, did = replace_block(new_content, POWERUP_START_MARKER, POWERUP_END_MARKER, powerup_block)
        if did:
            changed_mech = True
            mech_table_fixes += 1
            print(f"Regenerated the Power-Up cost table from pogoapi.net ({powerup_runs} runs)")
    except Exception as e:
        failures.append(f"Power-Up table refresh failed: {e}")

    if stat_fixes:
        for dex, stats in stat_fixes.items():
            pattern = re.compile(r"(?<!\d)" + str(dex) + r":\[\d+,\d+,\d+\]")
            replacement = f"{dex}:[{stats[0]},{stats[1]},{stats[2]}]"
            patched, count = pattern.subn(replacement, new_content, count=1)
            if count == 1:
                new_content = patched
                changed_mech = True
            else:
                failures.append(f"could not locate dex {dex} entry to patch")

    if failures:
        for f in failures:
            print(f"ERROR: {f}", file=sys.stderr)
        print("update_pokemon_data: failed; nothing written", file=sys.stderr)
        return 1
    content = new_content

    sprite_fetch_log = []
    if new_pokemon:
        os.makedirs(os.path.dirname(NEW_POKEMON_PATH), exist_ok=True)
        os.makedirs(SPRITE_DIR, exist_ok=True)

        # Append new entries into BASE_STATS and DEX_NAMES so the PR branch
        # is ready-to-merge (reviewer just eyeballs the sprite/name, no manual
        # data entry needed).
        base_stats_insert = ""
        dex_names_insert = ""
        for dex in sorted(new_pokemon):
            info = new_pokemon[dex]
            stats = info["stats"]
            base_stats_insert += f"  {dex}:[{stats[0]},{stats[1]},{stats[2]}],\n"
            dex_names_insert += f'  {dex}:"{info["name"]}",\n'

        content = re.sub(
            r"(const BASE_STATS = \{)",
            r"\1\n" + base_stats_insert.rstrip("\n"),
            content, count=1,
        )
        content = re.sub(
            r"(const DEX_NAMES = \{)",
            r"\1\n" + dex_names_insert.rstrip("\n"),
            content, count=1,
        )
        changed_mech = True

        payload = []
        for dex, info in sorted(new_pokemon.items()):
            sprite_path = os.path.join(SPRITE_DIR, f"{dex}.png")
            sprite_fetched = False
            if not os.path.exists(sprite_path):
                try:
                    img = fetch_bytes(SPRITE_URL_TEMPLATE.format(dex=dex))
                    with open(sprite_path, "wb") as sf:
                        sf.write(img)
                    sprite_fetched = True
                except Exception as e:
                    print(f"WARNING: could not fetch sprite for dex {dex}: {e}", file=sys.stderr)
            if os.path.exists(sprite_path):
                try:
                    from make_webp import make_webp  # needs Pillow; scripts/test_webp_sprites.js fails a PNG without its copy
                    make_webp(sprite_path)
                except Exception as e:
                    print(f"WARNING: could not write the WebP copy for dex {dex}: {e}", file=sys.stderr)
            entry = {
                "dex": dex, "name": info["name"], "stats": info["stats"],
                "sprite_fetched": sprite_fetched,
            }
            payload.append(entry)
            sprite_fetch_log.append(entry)
        with open(NEW_POKEMON_PATH, "w", encoding="utf-8") as f:
            json.dump(payload, f, indent=2)
        print(f"Found {len(new_pokemon)} new Pokemon not yet in DEX_NAMES/BASE_STATS -> added to pokemon-mechanics.js + wrote {NEW_POKEMON_PATH}")

    if changed_mech:
        with open(MECH_PATH, "w", encoding="utf-8", newline="\n") as f:
            f.write(content)
        if stat_fixes:
            print(f"Applied {len(stat_fixes)} base-stat correction(s) to pokemon-mechanics.js")

    gh_out = os.environ.get("GITHUB_OUTPUT")
    if gh_out:
        with open(gh_out, "a", encoding="utf-8") as f:
            # Two different kinds of change, counted separately: per-species base-stat corrections, and whole-table
            # refreshes (CPM, Power-Up costs). The workflow commits to main when either is non-zero.
            f.write(f"base_stat_fixes={len(stat_fixes)}\n")
            f.write(f"table_fixes={mech_table_fixes}\n")
            f.write(f"new_pokemon={len(new_pokemon)}\n")

    if conflicts:
        print(f"update_pokemon_data: {len(conflicts)} species disagree with pogoapi.net after SPECIES_GM; failing the run", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
