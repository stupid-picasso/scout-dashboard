#!/usr/bin/env python3
"""test_feed_holiday_table.py - the Holiday Cup has its own PvPoke ranking table in the app: the importer lists it, the feed script maps the
cup's league name to it (the app picks a cup's table by the league's `pvpoke` key), and the generated table holds the cup-only species.
USAGE: python3 scripts/test_feed_holiday_table.py"""
import json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import import_pvp_tier_data as imp
import update_events_gbl as u

fail = 0
def check(name, ok, detail=''):
    global fail
    print(('ok   ' if ok else 'FAIL ') + name + ('' if ok else '  ' + str(detail)[:300]))
    if not ok: fail += 1

import tempfile
def feed_file(obj):
    f = tempfile.NamedTemporaryFile('w', suffix='.json', delete=False, encoding='utf8'); f.write(obj if isinstance(obj, str) else json.dumps(obj)); f.close(); return f.name
wk = lambda *keys: {'start': 'a', 'end': 'b', 'leagues': [{'name': 'x', 'pvpoke': k} if k else {'name': 'y'} for k in keys]}
check('importer: a cup the live feed names is fetched too (the Holiday Cup), once, after the fixed list',
      imp.live_cup_files(feed_file({'gbl': [wk('holiday@1500', 'mega@1500'), wk('holiday@1500', None)]})) == [('holiday', 1500)])
check('importer: cups already in CUP_FILES are not added twice', imp.live_cup_files(feed_file({'gbl': [wk('retro@1500', 'mega@2500')]})) == [])
check('importer: no feed, a bad feed or odd rows add nothing', imp.live_cup_files('/nonexistent.json') == [] and imp.live_cup_files(feed_file('not json')) == [] and imp.live_cup_files(feed_file({'gbl': ['x', {'leagues': [5, {'pvpoke': 'bad key'}]}]})) == [] and imp.live_cup_files(feed_file([1])) == [])
check('feed: Holiday Cup (Great League Edition) uses holiday@1500', u.pvpoke_table('Holiday Cup: Great League Edition', 1500, False) == 'holiday@1500')
check('feed: a Holiday Cup at another cap has no table', u.pvpoke_table('Holiday Cup: Ultra League Edition', 2500, False) is None)
check('feed: other cups keep their tables', u.pvpoke_table('Retro Cup', 1500, False) == 'retro@1500' and u.pvpoke_table('Great League: Mega Edition', 1500, True) == 'mega@1500')
src = open(os.path.join(os.path.dirname(HERE), 'pokemon-mechanics.js'), encoding='utf8').read()
m = re.search(r'const PVP_CUP_TABLES = (\{.*?\});\n', src)
tabs = json.loads(m.group(1))
h = tabs.get('holiday@1500') or {}
live = {lg.get('pvpoke') for wk_ in (json.load(open(os.path.join(os.path.dirname(HERE), 'data', 'feed.json'))).get('gbl') or []) for lg in (wk_.get('leagues') or [])}
if 'holiday@1500' in live:
    check('app: PVP_CUP_TABLES holds holiday@1500', len(h) >= 40, len(h))
    check('app: the Holiday table has cup-only species the open Great table lacks at that rank (lopunny, pyroar)', 'lopunny' in h and 'pyroar' in h and h['lopunny'].get('tier') and h['pyroar'].get('tier'))
else:
    print('note: the Holiday Cup is not in data/feed.json; its table is not required (' + str(len(h)) + ' species stored)')
if fail:
    sys.exit(1)
print('ok: Holiday Cup table checks passed')
