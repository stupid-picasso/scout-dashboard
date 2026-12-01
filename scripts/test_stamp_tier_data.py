#!/usr/bin/env python3
"""stamp_tier_data: TIER_STAMP block is created after TIER_TRENDS, rewritten in place, and --checked-only keeps the import date."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import stamp_tier_data as s

base = "// GENERATED BLOCK: TIER_TRENDS (x) — do not hand-edit\nconst TIER_TRENDS = {};\n// END GENERATED BLOCK: TIER_TRENDS\nrest\n"
a = s.stamp(base, "2026-11-01")
assert 'PVP_TIER_ASOF = "2026-11-01"' in a and 'TIER_CHECKED_ON = "2026-11-01"' in a and a.endswith("rest\n"), a
assert a.index("TIER_STAMP") > a.index("END GENERATED BLOCK: TIER_TRENDS")
b = s.stamp(a, "2026-11-08", checked_only=True)
assert 'PVP_TIER_ASOF = "2026-11-01"' in b and 'TIER_CHECKED_ON = "2026-11-08"' in b and b.count("GENERATED BLOCK: TIER_STAMP") == 2, b
c = s.stamp(b, "2026-11-15")
assert 'PVP_TIER_ASOF = "2026-11-15"' in c and c.count("const TIER_CHECKED_ON") == 1
print("ok: 3 checks passed")
