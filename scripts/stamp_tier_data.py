#!/usr/bin/env python3
"""
stamp_tier_data.py — writes the TIER_STAMP GENERATED BLOCK in pokemon-mechanics.js: when the PvP tier tables were imported
(PVP_TIER_ASOF) and when the weekly pipeline last ran (TIER_CHECKED_ON, set even when no tier moved, so an empty
TIER_TRENDS.changes list is distinguishable from "the pipeline stopped"). The app shows a note in the PvP area when either is
over 21 days old or missing.

Run in the weekly refresh after record_tier_trends.py. Usage: python scripts/stamp_tier_data.py [today YYYY-MM-DD]
    --checked-only   only move TIER_CHECKED_ON (the tier tables were not re-imported)
"""
import datetime, re, sys

import gm_lib

MECH_PATH = "pokemon-mechanics.js"


def stamp(src, today, checked_only=False):
    m = re.search(r'const PVP_TIER_ASOF = "([^"]*)";', src)
    asof = m.group(1) if (checked_only and m) else today
    body = 'const PVP_TIER_ASOF = "%s";\nconst TIER_CHECKED_ON = "%s";' % (asof, today)
    return gm_lib.replace_block(src, "TIER_STAMP", gm_lib.block_text("TIER_STAMP", "stamp_tier_data.py", body), after="TIER_TRENDS")


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    today = args[0] if args else datetime.date.today().isoformat()
    datetime.date.fromisoformat(today)
    src = open(MECH_PATH, encoding="utf-8").read()
    out = stamp(src, today, "--checked-only" in sys.argv)   # built before the file is opened for writing: open(..., "w") empties it, and a failure here must not leave it empty
    open(MECH_PATH, "w", encoding="utf-8").write(out)
    print("tier data stamped: " + today)


if __name__ == "__main__":
    main()
