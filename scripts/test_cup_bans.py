#!/usr/bin/env python3
"""A cup's top-level `bannedPokemon` list in the game master must reach the cup rules, beside any POKEMON_BANLIST condition,
and the shipped feed must carry the Holiday Cup's bans."""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import update_events_gbl as u

fails = 0


def check(name, ok, detail=''):
    global fails
    fails += 0 if ok else 1
    print(('PASS ' if ok else 'FAIL ') + name + ('' if ok else '  ' + str(detail)))


def tpl(name, **extra):
    return {'templateId': 'COMBAT_LEAGUE_VS_SEEKER_' + name, 'data': {'combatLeague': dict({'pokemonCondition': []}, **extra)}}


cups = u.load_cups([
    tpl('GREAT_HOLIDAY', bannedPokemon=['DITTO', 'TAPU_KOKO', 'XERNEAS']),
    tpl('GREAT_BOTH', bannedPokemon=['DITTO'], pokemonCondition=[{'type': 'POKEMON_BANLIST', 'pokemonBanList': {'pokemon': [{'id': 'SHEDINJA'}, {'id': 'DITTO'}]}}]),
    tpl('GREAT_NONE'),
])
check('top-level bans are read', cups['GREAT_HOLIDAY']['ban'] == ['ditto', 'tapukoko', 'xerneas'], cups['GREAT_HOLIDAY']['ban'])
check('both lists merge without doubles', cups['GREAT_BOTH']['ban'] == ['ditto', 'shedinja'], cups['GREAT_BOTH']['ban'])
check('a cup with no bans has none', cups['GREAT_NONE']['ban'] == [])

feed = json.load(open(os.path.join(HERE, '..', 'data', 'feed.json')))
hol = [l['cup'] for g in feed.get('gbl', []) for l in g['leagues'] if l['name'] == 'Holiday Cup: Great League Edition' and l.get('cup')]
check('the shipped Holiday Cup, when listed, bans Xerneas and not Mimikyu', all('xerneas' in c.get('ban', []) and 'mimikyu' not in c['ban'] for c in hol), hol)
print('%d failed' % fails)
sys.exit(1 if fails else 0)
