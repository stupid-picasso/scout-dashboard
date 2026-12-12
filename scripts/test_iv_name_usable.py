#!/usr/bin/env python3
"""test_iv_name_usable.py - _name_usable accepts a species whose table key carries a form suffix ("Pumpkaboo" for "pumpkaboo-average") and an accented name
("Flabébé"), so a sighting with a fully read name/CP/HP is no longer skipped as "no usable name". Clipped reads (Drago, Alpin, Sandy, Gimmi) stay unusable.
Names are the real ones from the IV runs. No Gemini, no Firebase.
USAGE: python3 scripts/test_iv_name_usable.py
"""
import os, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.environ["GEMINI_API_KEY_1"] = "keyAAAAAA111"
os.environ.setdefault("POGO_DEBUG_DIR", tempfile.mkdtemp())
os.environ.setdefault("POGO_SETTLE_DEBUG_DIR", tempfile.mkdtemp())
os.environ.setdefault("POGO_CARD_DEBUG_DIR", tempfile.mkdtemp())
os.environ["PREFLIGHT"] = "0"
import pogo_extract as px

fails = []
def check(name, ok, detail=''):
    print(('ok   ' if ok else 'FAIL ') + name + ('' if ok else '  ' + str(detail)))
    if not ok:
        fails.append(name)

FORMS = ["Minior", "Oricorio", "Pumpkaboo", "Squawkabilly", "Mimikyu", "Morpeko", "Maushold", "Toxtricity", "Dudunsparce", "Gourgeist",
         "Lycanroc", "Indeedee", "Basculegion", "Oinkologne", "Tatsugiri", "Palafin", "Eiscue", "Wishiwashi", "Meowstic", "Aegislash",
         "Flabébé", "Flabebe", "pumpkaboo", "MINIOR"]
for n in FORMS:
    check("usable: " + n, px._name_usable(n))

for n in ["Pikachu", "Deoxys", "Zygarde", "Mr-mime", "Ho-oh", "Great Tusk", "Sandy Shocks", "Alolan Raichu"]:
    check("still usable: " + n, px._name_usable(n))

for n in ["drago", "Alpin", "Sandy", "Gimmi", "Great", "Iron", "Mr", "Tapu", "", None, "Pumpkab", "Mini"]:
    check("unusable: %r" % (n,), not px._name_usable(n))

# the name is kept as read
check("name not rewritten", px.canonical_name("Pumpkaboo") == ("Pumpkaboo", False), px.canonical_name("Pumpkaboo"))

# CP tables resolve the same names
for n in ["Pumpkaboo", "Minior", "Flabébé", "Squawkabilly"]:
    check("base stats for " + n, px._cp_hp_options(n, [(15, 15, 15)]) is not None)

print("\nFAILED: %s" % fails if fails else "\nall passed")
sys.exit(1 if fails else 0)
