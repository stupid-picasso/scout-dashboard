#!/usr/bin/env python3
"""update_event_moves.parse_page on get_text() output, where every tag is its own line (no network)."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import update_event_moves as u

SAMPLE = """Moves 
The following featured attacks will be available when evolving these Pokémon.
Ninetales
Evolve Vulpix to get a Ninetales that knows the Charged Attack 
Energy Ball
.
Vulpix
Alolan Ninetales
Evolve Alolan Vulpix to get an Alolan Ninetales that knows the Charged Attack 
Chilling Water
.
Alolan Vulpix
Empoleon
Evolve Prinplup (Piplup’s Evolution) to get an Empoleon that knows the Charged Attack 
Hydro Cannon
.
Piplup
Zoroark
Evolve Zorua to get a Zoroark that knows the Fast Attack 
Sucker Punch
.
Zorua
Mr. Mime
Evolve Mime Jr. to get a Mr. Mime that knows the Charged Attack 
Psyshock
.
Mime Jr.
Kingambit
Evolve Bisharp (Pawniard’s Evolution) to get a Kingambit that knows the Charged Attack 
Kowtow Cleave
.
Pawniard
"""
want = [
    ('Vulpix', 'Ninetales', 'Energy Ball', 'charged'),
    ('Alolan Vulpix', 'Alolan Ninetales', 'Chilling Water', 'charged'),
    ('Prinplup', 'Empoleon', 'Hydro Cannon', 'charged'),
    ('Zorua', 'Zoroark', 'Sucker Punch', 'fast'),
    ('Mime Jr.', 'Mr. Mime', 'Psyshock', 'charged'),
    ('Bisharp', 'Kingambit', 'Kowtow Cleave', 'charged'),
]
hits, un = u.parse_page(SAMPLE)
got = [(h['species'], h['to'], h['move'], h['kind']) for h in hits]
fail = 0
if got != want:
    fail += 1
    print('FAIL entries', got)
if un:
    fail += 1
    print('FAIL unparsed', un)
if not u.has_move_text(SAMPLE):
    fail += 1
    print('FAIL has_move_text')
if u.parse_page('Evolve Bisharp to learn something new\nCharged Attack unknown\n')[0]:
    fail += 1
    print('FAIL parsed junk')
print('%d failed' % fail)
sys.exit(1 if fail else 0)
