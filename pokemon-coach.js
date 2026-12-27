// The weekly coach, the coach tools and the box tools. Source only: scripts/build_bundles.py appends this file to pokemon-lazy.js,
// so the browser never loads it by name. Kept out of pokemon-mechanics.js to keep that file under its size budget.

// LAZY-CODE-BEGIN (weekly coach: the app's own rules pick and count; the AI only chooses among their ids, orders and explains)
if (typeof window !== 'undefined' && typeof document !== 'undefined') window.ScoutCoach = (function () {
  const KEY = 'scout.coach.v1', WEEKS = 8;
  const FOCUS = { great: 'Great League', ultra: 'Ultra League', raids: 'Raids', collection: 'Collection', mix: 'A mix' };
  const MINUTES = [30, 60, 120, 300, 600];
  // Which kinds of action come first for each focus.
  const ORDER = {
    great: ['pwGreat', 'move', 'evolve', 'pwUltra', 'transfer', 'mega', 'buddy', 'raidpower', 'gap'],
    ultra: ['pwUltra', 'move', 'evolve', 'pwGreat', 'transfer', 'mega', 'buddy', 'raidpower', 'gap'],
    raids: ['raidpower', 'gap', 'mega', 'evolve', 'transfer', 'move', 'pwUltra', 'pwGreat', 'buddy'],
    collection: ['evolve', 'buddy', 'transfer', 'move', 'pwGreat', 'pwUltra', 'mega', 'raidpower', 'gap'],
    mix: ['pwGreat', 'raidpower', 'evolve', 'move', 'transfer', 'mega', 'pwUltra', 'gap', 'buddy']
  };
  const read = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); return v && Array.isArray(v.weeks) ? v : { weeks: [] }; } catch (e) { return { weeks: [] }; } };
  const write = v => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) {} };
  // ISO week, "2026-W52".
  const weekOf = day => {
    const d = new Date(day + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
    const first = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    return d.getUTCFullYear() + '-W' + String(Math.ceil(((d - first) / 864e5 + 1) / 7)).padStart(2, '0');
  };
  const nameOf = p => p.name + (p.form && !/^normal$/i.test(p.form) ? ' (' + p.form + ')' : '');
  const tag = p => nameOf(p) + (p.cp ? ' CP ' + p.cp : '');
  const num = n => Number(n || 0).toLocaleString('en-US');
  const price = (dust, candy, xl) => num(dust) + ' stardust, ' + (candy || 0) + ' candy' + (xl ? ', ' + xl + ' XL candy' : '');
  const rosterOf = c => (c.effectiveRosterForMatch() || []).filter(p => p && !(c.state.completedIds || []).includes(p.idx));

  // The copies the app itself would let go, under the keep rule in force (keepFull, through keepReasons). Only these may ever be
  // named for transfer.
  function safeTransfers(c, roster) {
    const ctx = c.keepContext(roster);
    return c.buildOptimizePlan(roster).transferSafe.filter(p => !(p.maybe || []).length && !c.needsAppraisal(p) && !c.keepReasons(p, ctx).length && c.boxVerdict(p, ctx) === 'Transfer');
  }

  // Raid types with fewer than a team of six attackers: the best one you have of each is the one to build.
  function raidGaps(c, roster) {
    const m = c.mechanics, by = {};
    if (!m || !m.powerUpCostBetween) return [];
    roster.forEach(p => {
      const type = c.primaryTypeLabel(p), prof = type && c.raidProfile(p);
      if (!type || !prof || !prof.ceil) return;
      (by[type] = by[type] || []).push({ p, rating: prof.ceil.rating });
    });
    const out = [];
    Object.keys(by).sort((a, b) => by[a].length - by[b].length || a.localeCompare(b)).forEach(type => {
      if (by[type].length >= 6) return;
      for (const x of by[type].sort((a, b) => b.rating - a.rating)) {
        const lv = c.evalLevelOf(x.p), ceiling = c.levelCeiling();
        if (lv.level == null || lv.level >= ceiling || !c.keepReasons(x.p, c.keepContext(roster)).length) continue;
        const cost = m.powerUpCostBetween(lv.level, ceiling, { lucky: !!x.p.lucky, shadow: c.isShadow(x.p), purified: c.isPurified(x.p) });
        if (cost && cost.steps) { out.push({ p: x.p, type, count: by[type].length, level: ceiling, cost }); break; }
      }
    });
    return out;
  }

  // Everything the coach may talk about, with a stable id per candidate. Reads only; changes nothing.
  function snapshot(c, roster, state) {
    const plan = c.buildOptimizePlan(roster), alloc = c.dustAllocator(), list = [], seen = new Set();
    const add = (kind, p, data) => {
      const id = data.id || kind + ':' + p.idx;
      if (!p || seen.has(id) || !roster.some(x => x.idx === p.idx)) return;
      seen.add(id);
      list.push(Object.assign({ id, kind, idx: p.idx, pokemon: nameOf(p), cp: p.cp || null }, data));
    };
    (alloc.pvp.rows || []).slice(0, 8).forEach(r => {
      const lg = c.mechanics.leagueOf(r.lk).name;
      add(r.lk === 'ultra' ? 'pwUltra' : 'pwGreat', r.p, { do: 'Power up ' + tag(r.p) + ' to level ' + r.target, why: 'Your ' + lg + ' build: IV rank ' + Math.floor(r.a.rank) + '%.',
        cost: price(r.cost.dust, r.cost.candy, r.cost.xlCandy), payoff: 'Ready for ' + lg, src: 'Dust plan, PvP builds', dust: r.cost.dust });
    });
    (alloc.raid.rows || []).slice(0, 5).forEach(r => add('raidpower', r.p, { do: 'Power up ' + tag(r.p) + ' to level ' + r.ceiling, why: 'Best raid value for the stardust left' + (r.evolveTo ? '; evolve to ' + r.evolveTo + ' first' : '') + '.',
      cost: price(r.now.dust, r.now.candy, r.now.xlCandy), payoff: 'A stronger raid attacker', src: 'Dust plan, raid attackers', dust: r.now.dust }));
    plan.evolveSoon.forEach(p => {
      const e = c.evoInfoFor(p) || {}, to = e.to || c.evolvesToName(p);
      if (to) add('evolve', p, { do: 'Evolve ' + tag(p) + ' into ' + to, why: 'The evolve list picks this copy.', cost: e.need != null ? e.need + ' candy' + (e.have != null ? ' (you have ' + e.have + ')' : ' (yours not scanned)') : 'Candy: shown in the game', payoff: to, src: 'Evolve list' });
    });
    plan.needsSecondMove.forEach(p => add('move', p, { do: 'Unlock a second charge move for ' + tag(p), why: 'Ranks ' + Math.floor(c.bestRank(p)) + '% and has one charge move.', cost: 'Stardust and candy: shown in the game', payoff: 'Two attacks in battle', src: 'Keep check and league rank' }));
    safeTransfers(c, roster).slice(0, 5).forEach(p => add('transfer', p, { do: 'Transfer ' + tag(p), why: (c.queueVerdict(p).reason || 'No league, raid or rarity value') + '.', cost: 'Cannot be undone in the game', payoff: 'Frees a storage slot, plus 1 candy', src: 'Safe transfer list' }));
    (c.megaWorth(5) || []).filter(x => x.ready).slice(0, 2).forEach(x => add('mega', x.p, { do: 'Mega evolve ' + tag(x.p), why: 'Your best Mega by raid strength.', cost: x.cost != null ? x.cost + ' Mega Energy' : 'Mega Energy: shown in the game', payoff: '+' + Math.round(x.gain * 100) + '% raid rating', src: 'Megas worth evolving' }));
    c.buddyPlan().slice(0, 2).forEach(x => add('buddy', x.p, { do: 'Walk ' + tag(x.p) + ' as buddy', why: x.reasons.join('; ') + '.', cost: Math.round(x.km) + ' km', payoff: x.short + ' candy', src: 'Buddy plan' }));
    raidGaps(c, roster).slice(0, 3).forEach(g => add('gap', g.p, { id: 'gap:' + g.type, do: 'Build ' + tag(g.p) + ' for ' + g.type + ' raids', why: 'You have ' + g.count + ' ' + g.type + ' attacker' + (g.count === 1 ? '' : 's') + '; a raid team is 6.',
      cost: price(g.cost.dust, g.cost.candy, g.cost.xlCandy), payoff: 'Fills a ' + g.type + ' gap', src: 'Raid attackers you own', dust: g.cost.dust }));
    const res = state.resources || {};
    const events = c.feedEvents().slice(0, 5).map(e => ({ name: e.title, when: e.when, bonus: e.bonus || '', species: (e.species || []).map(s => s.name + ': ' + s.verdict) }));
    const prev = previous(state.week || weekOf(c.todayKey())), now = roster.map(p => String(p.idx));
    const changes = prev && prev.base ? { added: now.filter(i => !prev.base.ids.includes(i)).length, removed: prev.base.ids.filter(i => !now.includes(i)).length,
      dust: (Number(state.stardustBalance) || 0) - (prev.base.dust || 0) } : null;
    return { week: state.week || weekOf(c.todayKey()), focus: FOCUS[state.coachFocus] || FOCUS.mix, minutesPerWeek: state.coachMinutes || null,
      dust: { balance: state.stardustBalance, reserve: state.dustReserve, budget: alloc.budget }, candy: { rare: res.rareCandy, rareXL: res.rareCandyXL }, events, candidates: list, changes };
  }
  const previous = week => read().weeks.filter(w => w.week < week).sort((a, b) => (a.week < b.week ? 1 : -1))[0];

  const item = c => ({ id: c.id, kind: c.kind, idx: c.idx, pokemon: c.pokemon, action: c.do, why: c.why, cost: c.cost, payoff: c.payoff, src: c.src });
  // The list with no AI: round the kinds in the focus's order, one action per Pokemon, never more dust than the budget.
  function pick(snap, focus, n, taken) {
    const out = [], used = new Set((taken || []).map(x => String(x.idx)));
    let dust = 0;
    const order = ORDER[focus] || ORDER.mix, queues = order.map(k => snap.candidates.filter(x => x.kind === k));
    for (let round = 0; out.length < n && round < 8; round++) {
      queues.forEach(q => {
        if (out.length >= n) return;
        const x = q.find(y => !used.has(String(y.idx)) && !(y.dust && snap.dust.budget > 0 && dust + y.dust > snap.dust.budget));
        if (!x) return;
        used.add(String(x.idx)); dust += x.dust || 0; out.push(item(x));
      });
    }
    return out;
  }

  const numbers = s => (String(s).match(/\d+(?:[.,]\d+)*/g) || []).map(x => x.replace(/,/g, ''));
  // The model's answer, checked. An item is kept only whole: a made-up id or Pokemon, a number that is not in the facts, another
  // Pokemon's name, or release talk about anything but a safe transfer drops it. Nothing is repaired.
  // ctx: { safe: Set of idx strings, names: every species name in the roster }.
  function validate(answer, snap, roster, ctx) {
    const byId = new Map(snap.candidates.map(x => [x.id, x])), live = new Set(roster.map(p => String(p.idx)));
    const facts = new Set(numbers(JSON.stringify(snap))), ids = new Set(), idxs = new Set(), ok = [];
    const list = Array.isArray(answer) ? answer : [];
    let dropped = 0;
    list.forEach(a => {
      const c = a && byId.get(a.id);
      const text = a ? [a.action, a.why].filter(x => typeof x === 'string').join(' ') : '';
      const own = c ? JSON.stringify(c).toLowerCase() : '';
      const bad = !c || String(a.pokemon || '').toLowerCase() !== c.pokemon.toLowerCase() || ids.has(c.id) || (c.idx != null && (!live.has(String(c.idx)) || idxs.has(String(c.idx)))) ||
        typeof a.action !== 'string' || typeof a.why !== 'string' || !a.action.trim() || a.action.length > 160 || a.why.length > 300 ||
        (c.kind === 'transfer' ? !ctx.safe.has(String(c.idx)) : /\b(transfer|release|delete|get rid|dump)/i.test(text)) ||
        numbers(text).some(x => !facts.has(x)) ||
        ctx.names.some(n => own.indexOf(n) < 0 && new RegExp('(^|[^a-z])' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^a-z])', 'i').test(text));
      if (bad || ok.length >= 5) { dropped++; return; }
      ids.add(c.id); idxs.add(String(c.idx));
      ok.push(Object.assign(item(c), { action: a.action.trim(), why: a.why.trim(), ai: true }));
    });
    return { items: ok, dropped };
  }
  const namesOf = roster => [...new Set(roster.map(p => String(p.name || '').toLowerCase()).filter(n => n.length > 2))];

  // One request through the app's own Gemini code and keys. -> the parsed JSON, or a throw.
  async function ask(c, system, payload, max) {
    const text = await c.completeWithRetry({ max_tokens: max || 900, system, messages: [{ role: 'user', content: JSON.stringify(payload) }] });
    const s = String(text || ''), a = s.search(/[[{]/), b = Math.max(s.lastIndexOf(']'), s.lastIndexOf('}'));
    return JSON.parse(s.slice(a, b + 1));
  }
  const SYSTEM = 'You are a Pokemon GO coach. Pick exactly 5 actions for this week for the given focus and play time. Use ONLY ids from "candidates"; never invent a Pokemon, an id or a number, and state no game rule that is not in the data. ' +
    'Prefer skippedLastWeek when still sensible. Answer with a JSON array only, 5 objects: {"id","action","pokemon","why","cost","payoff"}. "pokemon" is copied exactly from the candidate. "action" and "why" are one short plain sentence each. Never suggest a transfer unless that candidate\'s kind is "transfer".';

  // The goal stays on this device with the plans: a new synced setting would also need the database rules changed.
  const goal = () => read().goal || {};
  const appState = c => Object.assign({}, c.state, { week: weekOf(c.todayKey()), coachFocus: goal().focus, coachMinutes: goal().minutes });
  const current = c => read().weeks.find(w => w.week === weekOf(c.todayKey())) || null;
  const save = plan => { const v = read(); v.weeks = [plan, ...v.weeks.filter(w => w.week !== plan.week)].sort((a, b) => (a.week < b.week ? 1 : -1)).slice(0, WEEKS); write(v); };

  // The week's plan from the app's rules, keeping the ticks of an earlier one for the same ids.
  function rebuild(c) {
    const roster = rosterOf(c);
    const { focus, minutes } = goal();
    if (!roster.length || !focus) return null;
    const snap = snapshot(c, roster, appState(c)), old = current(c), done = new Map(((old && old.items) || []).filter(x => x.done).map(x => [x.id, x]));
    const kept = [...done.values()].slice(0, 5);
    const plan = { week: snap.week, focus, minutes: minutes || null, items: [...kept, ...pick(snap, focus, 5 - kept.length, kept)],
      ai: false, aiTried: !!(old && old.aiTried), dropped: 0, base: { ids: roster.map(p => String(p.idx)), dust: Number(c.state.stardustBalance) || 0 } };
    save(plan);
    return plan;
  }

  let busy = false, note = '';
  async function askCoach(c) {
    const plan = current(c) || rebuild(c);
    if (!plan || busy || !c.state.geminiKey) return plan;
    busy = true; note = ''; plan.aiTried = true; save(plan); draw();
    try {
      const roster = rosterOf(c), snap = snapshot(c, roster, appState(c)), prev = previous(snap.week);
      const skipped = ((prev && prev.items) || []).filter(x => !x.done).map(x => x.action);
      const answer = await ask(c, SYSTEM, Object.assign({ skippedLastWeek: skipped }, snap));
      const res = validate(answer, snap, roster, { safe: new Set(safeTransfers(c, roster).map(p => String(p.idx))), names: namesOf(roster) });
      const now = current(c) || plan, done = (now.items || []).filter(x => x.done).slice(0, 5);
      const fresh = res.items.filter(x => !done.some(d => d.id === x.id || String(d.idx) === String(x.idx))).slice(0, 5 - done.length);
      if (!fresh.length) throw new Error('no usable answer');
      const items = [...done, ...fresh];
      items.push(...pick(snap, goal().focus, 5 - items.length, items));
      save(Object.assign(now, { items, ai: true, dropped: res.dropped }));
      if (res.dropped) console.debug('coach: dropped ' + res.dropped + ' AI item(s)');
    } catch (e) { note = 'The AI did not answer usefully, so this list comes from the app rules.'; }
    busy = false; draw();
    return current(c);
  }

  // For the chat: the same facts the plan is built from.
  function chatLine(c) {
    try {
      const roster = rosterOf(c);
      if (!roster.length) return '';
      const snap = snapshot(c, roster, appState(c)), plan = current(c);
      return 'THIS WEEK (computed by the app; answer "why not X" from these facts): ' + JSON.stringify({ focus: snap.focus, dust: snap.dust, events: snap.events,
        plan: ((plan && plan.items) || []).map(x => ({ action: x.action, done: !!x.done })), candidates: snap.candidates.map(x => [x.pokemon, x.do, x.why, x.cost]) });
    } catch (e) { return ''; }
  }

  // ---- The card on Today ----
  const el = (tag, css, text) => { const e = document.createElement(tag); if (css) e.style.cssText = css; if (text != null) e.textContent = text; return e; };
  const SMALL = 'font:400 13px var(--font-body);color:var(--text-2)';
  const button = (label, onTap, cls) => { const b = el('button', 'min-height:44px', label); b.type = 'button'; b.className = 'om-press ' + (cls || 'ui-btn-tint'); b.onclick = onTap; return b; };
  const card = el('section', 'background:var(--surface-card);border-radius:14px;padding:16px;display:flex;flex-direction:column;gap:12px;color:var(--text);font:400 15px var(--font-body)');
  card.setAttribute('aria-label', 'This week');
  card.setAttribute('data-coach', '');
  let editing = false, form = null, drawn = '';

  function goals(c) {
    form = form || { focus: goal().focus || 'mix', minutes: goal().minutes || 120 };
    const chips = el('div', 'display:flex;flex-wrap:wrap;gap:8px');
    Object.keys(FOCUS).forEach(k => { const b = button(FOCUS[k], () => { form.focus = k; drawn = ''; draw(); }, form.focus === k ? 'ui-btn-fill' : 'ui-btn-tint'); b.setAttribute('aria-pressed', String(form.focus === k)); chips.appendChild(b); });
    const label = el('label', 'display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px', 'Play time a week');
    const select = el('select', 'min-height:44px');
    MINUTES.forEach(n => { const o = el('option', '', n < 60 ? n + ' minutes' : n / 60 + (n === 60 ? ' hour' : ' hours')); o.value = n; o.selected = n === form.minutes; select.appendChild(o); });
    select.onchange = () => { form.minutes = Number(select.value); };
    label.appendChild(select);
    const saveBtn = button('Make my week', () => {
      const f = form; form = null; editing = false;
      write(Object.assign(read(), { goal: f }));
      rebuild(c); drawn = ''; draw(); if (c.state.geminiKey) askCoach(c);
    }, 'ui-btn-fill');
    card.append(el('div', 'font:600 17px var(--font-display)', 'This week'), el('div', SMALL, 'What is your focus?'), chips, label, saveBtn);
  }

  // A stored transfer is shown only while it is still safe today.
  function shown(c, plan) {
    const roster = rosterOf(c), live = new Set(roster.map(p => String(p.idx)));
    const safe = plan.items.some(x => x.kind === 'transfer' && !x.done) ? new Set(safeTransfers(c, roster).map(p => String(p.idx))) : new Set();
    return plan.items.filter(x => x.done || (live.has(String(x.idx)) && (x.kind !== 'transfer' || safe.has(String(x.idx)))));
  }

  function draw() {
    const c = window.ScoutApp;
    if (!c || !card.parentNode) return;
    const plan = goal().focus && !editing ? (current(c) || rebuild(c)) : null;
    const items = plan ? shown(c, plan) : [];
    const sig = JSON.stringify([editing, form, goal(), plan, items.length, busy, note, !!c.state.geminiKey, rosterOf(c).length]);
    if (sig === drawn) return;
    drawn = sig;
    card.replaceChildren();
    if (!goal().focus || editing) return goals(c);
    if (!plan) return card.append(el('div', 'font:600 17px var(--font-display)', 'This week'), el('div', SMALL, 'Import your Pokemon to get a plan.'));
    const done = items.filter(x => x.done).length;
    card.append(el('div', 'font:600 17px var(--font-display)', 'This week'),
      el('div', SMALL, FOCUS[plan.focus] + ' · ' + (plan.minutes || '?') + ' minutes a week · ' + done + ' of ' + items.length + ' done · ' + (plan.ai ? 'ordered and explained by AI' : 'from the app rules')));
    items.forEach(x => {
      const row = el('div', 'display:flex;gap:8px;align-items:flex-start;border-top:1px solid var(--line-200);padding-top:8px');
      row.setAttribute('data-coach-item', x.id);
      const tickBox = el('label', 'display:flex;align-items:center;justify-content:center;min-width:44px;min-height:44px');
      const tick = el('input', 'width:24px;height:24px'); tick.type = 'checkbox'; tick.checked = !!x.done; tick.setAttribute('aria-label', 'Done: ' + x.action);
      tick.onchange = () => { const p = current(c); if (!p) return; p.items.forEach(y => { if (y.id === x.id) y.done = tick.checked; }); save(p); drawn = ''; draw(); };
      tickBox.appendChild(tick);
      const open = el('button', 'flex:1;min-width:0;min-height:44px;text-align:left;display:flex;flex-direction:column;gap:4px;color:var(--text)' + (x.done ? ';opacity:.6' : ''));
      open.type = 'button'; open.className = 'om-press';
      open.onclick = () => { const p = c.effectiveRosterForMatch().find(y => String(y.idx) === String(x.idx)); if (p) c.openDetail(p); };
      open.append(el('span', 'font:600 15px var(--font-body)', x.action), el('span', SMALL, x.why), el('span', SMALL, 'Cost: ' + x.cost), el('span', SMALL, 'Gain: ' + x.payoff), el('span', SMALL, 'From: ' + x.src));
      row.append(tickBox, open);
      card.appendChild(row);
    });
    if (!items.length) card.appendChild(el('div', SMALL, 'Nothing to do right now: no action passes the app rules.'));
    if (note) card.appendChild(el('div', SMALL, note));
    if (plan.dropped && (() => { try { return localStorage.getItem('scout.debug') === '1'; } catch (e) { return false; } })()) card.appendChild(el('div', SMALL, 'Debug: ' + plan.dropped + ' AI items dropped'));
    const bar = el('div', 'display:flex;flex-wrap:wrap;gap:8px');
    const fresh = button(busy ? 'Thinking…' : 'Refresh', () => { note = ''; rebuild(c); drawn = ''; draw(); if (c.state.geminiKey) askCoach(c); });
    fresh.disabled = busy;
    bar.append(fresh, button('Change goal', () => { editing = true; form = null; drawn = ''; draw(); }));
    card.appendChild(bar);
  }

  const place = () => {
    const slot = document.querySelector('[data-coach-slot]'), c = window.ScoutApp;
    if (!slot || !c) { card.remove(); return; }
    if (card.parentNode !== slot) { slot.appendChild(card); drawn = ''; }
    draw();
    // Once a week, by itself: ask the AI for this week's order, if there is a key.
    const plan = goal().focus && current(c);
    if (plan && !plan.aiTried && plan.items.length && c.state.geminiKey && !busy) askCoach(c);
  };
  let queued = false;
  const later = () => { if (!queued) { queued = true; setTimeout(() => { queued = false; try { place(); } catch (e) { console.error(e); } }, 150); } };
  new MutationObserver(later).observe(document.body, { childList: true, subtree: true, characterData: true });
  later();

  return { snapshot, validate, pick, rebuild, ask, askCoach, chatLine, safeTransfers, raidGaps, current, weekOf, rosterOf, namesOf, draw };
})();
// LAZY-CODE-END

// LAZY-CODE-BEGIN (coach tools: event prep, battle review, raid prep, plain-words search, why, trades, stardust, free space.
// The app's rules make every list and number; the AI is asked only on a tap, and only to choose among their ids or put
// their own reasons in plain words. Everything works without a key.)
if (typeof window !== 'undefined' && typeof document !== 'undefined') window.ScoutTools = (function () {
  const C = () => window.ScoutCoach;
  const el = (tag, css, text) => { const e = document.createElement(tag); if (css) e.style.cssText = css; if (text != null) e.textContent = text; return e; };
  const SMALL = 'font:400 13px var(--font-body);color:var(--text-2)';
  const button = (label, onTap, cls) => { const b = el('button', 'min-height:44px', label); b.type = 'button'; b.className = 'om-press ' + (cls || 'ui-btn-tint'); b.onclick = onTap; return b; };
  const field = (type, label, value) => { const i = el('input', 'min-height:44px;flex:1;min-width:0;padding:0 12px;border:0;border-radius:10px;background:var(--ios-fill);color:var(--text);font:400 16px var(--font-body)'); i.type = type; i.value = value || ''; i.placeholder = label; i.setAttribute('aria-label', label); return i; };
  const num = n => Number(n || 0).toLocaleString('en-US');
  const nameOf = p => p.name + (p.form && !/^normal$/i.test(p.form) ? ' (' + p.form + ')' : '');
  const tag = p => nameOf(p) + (p.cp ? ' CP ' + p.cp : '');
  const roster = c => C().rosterOf(c);

  // One line per thing. With an idx it opens that Pokemon.
  function row(c, x) {
    const open = x.idx != null;
    const e = el(open ? 'button' : 'div', 'display:flex;flex-direction:column;gap:4px;text-align:left;min-height:44px;justify-content:center;width:100%;color:var(--text);border-top:1px solid var(--line-200);padding:8px 0');
    if (open) { e.type = 'button'; e.className = 'om-press'; e.onclick = () => { const p = c.effectiveRosterForMatch().find(y => String(y.idx) === String(x.idx)); if (p) c.openDetail(p); }; }
    e.setAttribute('data-tool-row', '');
    e.appendChild(el('span', 'font:600 15px var(--font-body)', x.do || x.pokemon));
    if (x.why) e.appendChild(el('span', SMALL, x.why));
    if (x.cost) e.appendChild(el('span', SMALL, 'Cost: ' + x.cost));
    return e;
  }
  const rows = (c, box, list, none) => { if (!list.length) box.appendChild(el('div', SMALL, none)); list.forEach(x => box.appendChild(row(c, x))); };

  const ORDER_PROMPT = 'You are a Pokemon GO coach. From "candidates" choose and order up to 5 for the task. Use ONLY those ids; never invent a Pokemon, an id or a number, and state no game rule that is not in the data. ' +
    'Answer with a JSON array only: {"id","pokemon","action","why"}; "pokemon" copied exactly; "action" and "why" one short plain sentence each. Never suggest a transfer unless that candidate\'s kind is "transfer".';
  // "Ask the coach": the same candidates, ordered and explained. A bad answer leaves the app's own list.
  function askButton(c, box, task, list, extra) {
    if (!c.state.geminiKey || list.length < 2) return;
    const out = el('div');
    const b = button('Ask the coach', async () => {
      b.disabled = true; b.textContent = 'Thinking…'; out.replaceChildren();
      try {
        const snap = Object.assign({ task, candidates: list }, extra), mine = roster(c);
        const answer = await C().ask(c, ORDER_PROMPT, snap);
        const res = C().validate(answer, snap, mine, { safe: new Set(C().safeTransfers(c, mine).map(p => String(p.idx))), names: C().namesOf(mine) });
        if (!res.items.length) throw new Error('nothing usable');
        out.appendChild(el('div', 'font:600 13px var(--font-body);padding-top:8px', 'Coach'));
        res.items.forEach(x => out.appendChild(row(c, { idx: x.idx, do: x.action, why: x.why, cost: x.cost })));
      } catch (e) { out.appendChild(el('div', SMALL, 'The AI did not answer usefully. The list above comes from the app rules.')); }
      b.disabled = false; b.textContent = 'Ask the coach';
    });
    box.append(b, out);
  }
  const cand = (id, p, what, why, more) => Object.assign({ id, kind: id.split(':')[0], idx: p ? p.idx : null, pokemon: p ? nameOf(p) : more.pokemon, do: what, why }, more);

  // ---- A + I: before an event ----
  function eventLists(c) {
    const e = c.feedEvents().find(x => (x.species || []).length);
    if (!e) return null;
    const mine = roster(c), ctx = c.keepContext(mine), catches = [], evolve = [], keep = [];
    e.species.forEach(s => {
      const own = mine.filter(p => String(p.name).toLowerCase() === String(s.name).toLowerCase());
      if (s.verdict === 'HUNT') catches.push(cand('catch:' + s.name, null, 'Catch ' + s.name, s.lines.filter(t => !/^Elite/.test(t)).slice(0, 2).join('. '), { pokemon: s.name }));
      own.forEach(p => {
        const evo = c.evoInfoFor(p);
        if (evo && evo.to && ['Keep', 'Build'].includes(c.boxVerdict(p, ctx))) evolve.push(cand('evolve:' + p.idx, p, 'Evolve ' + tag(p) + ' into ' + evo.to, c.keepReasons(p, ctx).slice(0, 2).join('; '), { cost: evo.need != null ? evo.need + ' candy' : 'Candy: shown in the game' }));
        else if (['Keep', 'Build'].includes(c.boxVerdict(p, ctx))) keep.push(cand('save:' + p.idx, p, 'Save ' + tag(p), c.keepReasons(p, ctx).slice(0, 2).join('; ') || 'The app keeps it'));
      });
    });
    return { event: e, catches, evolve: evolve.slice(0, 5), keep: keep.slice(0, 5) };
  }
  function eventTool(c, box) {
    const d = eventLists(c);
    if (!d) return box.appendChild(el('div', SMALL, 'No event with named Pokemon in the next two weeks, or the event feed is not loaded.'));
    box.append(el('div', 'font:600 15px var(--font-body)', d.event.title), el('div', SMALL, d.event.when + (d.event.bonus ? ' · ' + d.event.bonus : '')));
    [['Catch', d.catches, 'Nothing here your box needs.'], ['Evolve', d.evolve, 'No copy of these to evolve.'], ['Save', d.keep, 'No copy of these to set aside.']].forEach(([title, list, none]) => {
      box.appendChild(el('div', 'font:600 13px var(--font-body);padding-top:8px', title));
      rows(c, box, list, none);
    });
    askButton(c, box, 'Prepare for the event', [...d.catches, ...d.evolve, ...d.keep], { event: { name: d.event.title, when: d.event.when, bonus: d.event.bonus } });
  }

  // ---- G: a stardust budget ----
  function dustList(c, budget) {
    const snap = C().snapshot(c, roster(c), c.state);
    let left = budget;
    return snap.candidates.filter(x => x.dust > 0).filter(x => { if (x.dust > left) return false; left -= x.dust; return true; });
  }
  function dustTool(c, box) {
    const line = el('div', 'display:flex;gap:8px'), input = field('number', 'Stardust to spend', ''), out = el('div');
    input.inputMode = 'numeric';
    const run = () => {
      const n = Math.max(0, Math.round(Number(input.value) || 0));
      out.replaceChildren();
      if (!n) return out.appendChild(el('div', SMALL, 'Type how much stardust you want to spend.'));
      const list = dustList(c, n), used = list.reduce((a, x) => a + x.dust, 0);
      rows(c, out, list, 'No power-up the app would make fits in ' + num(n) + ' stardust.');
      if (list.length) out.appendChild(el('div', SMALL, 'In this order: ' + num(used) + ' of ' + num(n) + ' stardust. From the dust plan and your raid gaps.'));
      askButton(c, out, 'What to power up first with ' + n + ' stardust', list, { stardust: n });
    };
    input.onkeydown = e => { if (e.key === 'Enter') run(); };
    line.append(input, button('What first', run, 'ui-btn-fill'));
    box.append(line, out);
  }

  // ---- B + J: the battle log and the team ----
  const losses = teams => {
    const by = new Map();
    teams.forEach(t => (t.log || []).forEach(e => { if (e && e.r === 'l' && e.opp) by.set(e.opp, (by.get(e.opp) || 0) + 1); }));
    return [...by].sort((a, b) => b[1] - a[1]);
  };
  // The team that lost most, who beats it, and the one swap that handles more of the pool.
  function teamReview(c) {
    const m = c.mechanics, teams = (c.state.savedTeams || []).filter(t => (t.members || []).length === 3);
    const list = roster(c), lost = t => (t.log || []).filter(e => e && e.r === 'l').length;
    const t = teams.slice().sort((a, b) => lost(b) - lost(a))[0];
    if (!t) return { teams: 0 };
    const out = { teams: teams.length, name: t.name, wins: (t.log || []).filter(e => e && e.r === 'w').length, losses: lost(t), leads: losses([t]).slice(0, 5).map(([id, n]) => c.pvpIdName(id) + ' (' + n + ')') };
    const found = t.members.map(x => c.teamMemberRows(x, list)[0] || null), lg = m && m.leagueOf(t.league);
    if (!found.every(Boolean) || !lg || !(lg.sim || []).length || (t.cup && t.cup !== lg.name)) return Object.assign(out, { note: 'The simulator covers a league team whose three members are all in your box.' });
    const sim = p => c.pvpSimRowsAt({ p, evolves: String(c.pvpFormName(p, t.league) || p.name).toLowerCase() !== String(p.name).toLowerCase() }, t.league, 1);
    const base = found.map(sim);
    if (!base.every(Boolean)) return Object.assign(out, { note: 'The simulator has no data for one of these members.' });
    const pool = m.pvpSimPool(t.league).slice(0, 60).map(o => o.id), tune = typeof c.logTune === 'function' ? (c.logTune(t.league) || {}).mult : null;
    out.threats = c.pvpSimThreats(base, pool, tune).slice(0, 5).map(x => c.pvpIdName(x.id));
    const have = c.pvpSimCover(base, tune), cap = lg.cap || m.LEAGUE_CAPS[t.league];
    const others = list.filter(p => !found.some(f => f.idx === p.idx) && p.cp && p.cp <= cap && !found.some(f => f.name === p.name))
      .map(p => ({ p, rank: (c.pvpBest(p) || {}).rank || 0 })).filter(x => x.rank >= 90).sort((a, b) => b.p.cp - a.p.cp).slice(0, 30);
    let best = null;
    others.forEach(x => {
      const rows3 = sim(x.p);
      if (!rows3) return;
      for (let i = 0; i < 3; i++) {
        if (found.some((f, k) => k !== i && f.name === x.p.name)) continue;
        const cover = c.pvpSimCover(base.map((r, k) => (k === i ? rows3 : r)), tune);
        if (cover > have + 0.02 && (!best || cover > best.cover)) best = { cover, i, p: x.p };
      }
    });
    if (best) out.swap = { idx: best.p.idx, out: tag(found[best.i]), in: tag(best.p), from: Math.round(have * 100), to: Math.round(best.cover * 100) };
    return out;
  }
  function teamTool(c, box) {
    const r = teamReview(c);
    if (!r.teams) return box.appendChild(el('div', SMALL, 'Save a team of three, then log wins and losses (with the opponent\'s lead) to see who beats it.'));
    box.appendChild(el('div', 'font:600 15px var(--font-body)', r.name + ': ' + r.wins + ' won, ' + r.losses + ' lost'));
    box.appendChild(el('div', SMALL, r.leads.length ? 'Opponent leads in your losses: ' + r.leads.join(', ') : 'No opponent leads logged for this team yet.'));
    if (r.threats) box.appendChild(el('div', SMALL, r.threats.length ? 'Simulated: these beat two of your three: ' + r.threats.join(', ') : 'Simulated: nothing in the top 60 beats two of your three.'));
    if (r.swap) box.appendChild(row(c, { idx: r.swap.idx, do: 'Try ' + r.swap.in + ' instead of ' + r.swap.out, why: 'Covers ' + r.swap.to + '% of the simulated pool, now ' + r.swap.from + '%.' }));
    else if (r.threats) box.appendChild(el('div', SMALL, 'No single swap from your box covers clearly more.'));
    if (r.note) box.appendChild(el('div', SMALL, r.note));
    explain(c, box, 'Explain', { team: r }, 'Say in at most three short sentences what is beating this team and what to change.');
  }

  // ---- C: raid prep ----
  function raidList(c) {
    return C().raidGaps(c, roster(c)).slice(0, 3).map(g => cand('gap:' + g.type, g.p, 'Build ' + tag(g.p) + ' for ' + g.type + ' raids',
      'You have ' + g.count + ' ' + g.type + ' attacker' + (g.count === 1 ? '' : 's') + '; a raid team is 6.', { cost: num(g.cost.dust) + ' stardust, ' + g.cost.candy + ' candy' + (g.cost.xlCandy ? ', ' + g.cost.xlCandy + ' XL candy' : '') }));
  }
  function raidTool(c, box) {
    const list = raidList(c);
    rows(c, box, list, 'No attacker type is short of six with a copy worth powering up.');
    askButton(c, box, 'Which raid gap to fill first', list);
  }

  // ---- D: plain words to a filter ----
  const TYPES = ['normal', 'fire', 'water', 'grass', 'electric', 'ice', 'fighting', 'poison', 'ground', 'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy'];
  const FLAGS = ['shiny', 'lucky', 'shadow', 'purified', 'favorite', 'legendary', 'mythical', 'xxl', 'xxs'];
  // Only known fields and values survive, whoever wrote them.
  function cleanFilter(f, names) {
    const out = { names: [], types: [], flags: {}, stars: [], cpMin: null, cpMax: null };
    f = f || {};
    out.names = [].concat(f.names || []).map(n => String(n).toLowerCase()).filter(n => names.includes(n));
    out.types = [].concat(f.types || []).map(t => String(t).toLowerCase()).filter(t => TYPES.includes(t));
    FLAGS.forEach(k => { const v = (f.flags || {})[k]; if (v === true || v === 1) out.flags[k] = 1; else if (v === false || v === -1) out.flags[k] = -1; });
    out.stars = [].concat(f.stars || []).map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 4);
    ['cpMin', 'cpMax'].forEach(k => { const n = Number(f[k]); if (f[k] != null && f[k] !== '' && n >= 0 && n < 100000) out[k] = Math.round(n); });
    return out;
  }
  // The words the app knows by itself, so that search works with no key.
  function wordsFilter(text, names) {
    const s = ' ' + String(text).toLowerCase().replace(/favourite/g, 'favorite') + ' ', f = { names: [], types: [], flags: {}, stars: [] };
    names.forEach(n => { if (s.includes(' ' + n + ' ') || s.includes(' ' + n + 's ')) f.names.push(n); });
    TYPES.forEach(t => { if (new RegExp('\\b' + t + '\\b').test(s)) f.types.push(t); });
    FLAGS.forEach(k => { const m = s.match(new RegExp('(not |no |non[- ]?)?\\b' + k + 's?\\b')); if (m) f.flags[k] = m[1] ? -1 : 1; });
    const star = s.match(/\b([0-4])\s*(\*|star)/); if (star) f.stars = [Number(star[1])];
    const over = s.match(/\b(?:over|above|at least|more than)\s+(?:cp\s*)?(\d{2,5})/); if (over) f.cpMin = Number(over[1]);
    const under = s.match(/\b(?:under|below|at most|less than)\s+(?:cp\s*)?(\d{2,5})/); if (under) f.cpMax = Number(under[1]);
    return cleanFilter(f, names);
  }
  const emptyFilter = f => !f.names.length && !f.types.length && !Object.keys(f.flags).length && !f.stars.length && f.cpMin == null && f.cpMax == null;
  const filterText = f => [f.names.join(' or '), f.types.join(' or '), Object.keys(f.flags).map(k => (f.flags[k] < 0 ? 'not ' : '') + k).join(', '),
    f.stars.length ? f.stars.join(' or ') + ' stars' : '', f.cpMin != null ? 'CP ' + f.cpMin + ' or more' : '', f.cpMax != null ? 'CP ' + f.cpMax + ' or less' : ''].filter(Boolean).join(' · ');
  function applyFilter(c, f) {
    const has = (p, k) => (k === 'shadow' ? c.isShadow(p) : k === 'purified' ? c.isPurified(p) : k === 'xxl' ? c.sizeTagOf(p) === 'XXL' : k === 'xxs' ? c.sizeTagOf(p) === 'XXS' :
      k === 'legendary' ? c.mechanics.speciesClassFor(p.dex) === 'L' : k === 'mythical' ? c.mechanics.speciesClassFor(p.dex) === 'M' : !!p[k]);
    return roster(c).filter(p => (!f.names.length || f.names.includes(String(p.name).toLowerCase())) &&
      (!f.types.length || c.typesOf(p).some(t => f.types.includes(String(t).toLowerCase()))) &&
      Object.keys(f.flags).every(k => has(p, k) === (f.flags[k] > 0)) && (!f.stars.length || f.stars.includes(c.starsOf(p))) &&
      (f.cpMin == null || p.cp >= f.cpMin) && (f.cpMax == null || (p.cp != null && p.cp <= f.cpMax)));
  }
  const FILTER_PROMPT = 'Turn the request into a filter over a Pokemon box. Answer with JSON only: {"names":[],"types":[],"flags":{},"stars":[],"cpMin":null,"cpMax":null}. "names" only from the given list. ' +
    '"types": Pokemon types. "flags" keys only: ' + FLAGS.join(', ') + ' (true = must have, false = must not). "stars": appraisal stars 0-4. Leave empty what the request does not say.';
  async function search(c, text) {
    const names = [...new Set(roster(c).map(p => String(p.name).toLowerCase()))];
    let f = wordsFilter(text, names), by = 'the app';
    if (c.state.geminiKey) {
      try { const got = cleanFilter(await C().ask(c, FILTER_PROMPT, { request: text, names }), names); if (!emptyFilter(got)) { f = got; by = 'AI'; } } catch (e) { /* the words stand */ }
    }
    return { filter: f, by, list: emptyFilter(f) ? [] : applyFilter(c, f) };
  }
  function searchTool(c, box) {
    const line = el('div', 'display:flex;gap:8px'), input = field('text', 'e.g. shiny fire over 1500', ''), out = el('div');
    const run = async () => {
      if (!input.value.trim()) return;
      out.replaceChildren(el('div', SMALL, 'Looking…'));
      const r = await search(c, input.value.trim());
      out.replaceChildren();
      if (emptyFilter(r.filter)) return out.appendChild(el('div', SMALL, 'No filter in those words. Try a type, a name, shiny, lucky, shadow, 3 star, over 1500.'));
      out.appendChild(el('div', SMALL, 'Filter used (' + r.by + '): ' + filterText(r.filter) + ' · ' + r.list.length + ' found'));
      rows(c, out, r.list.slice(0, 40).map(p => ({ idx: p.idx, do: tag(p) })), 'None in your box.');
    };
    input.onkeydown = e => { if (e.key === 'Enter') run(); };
    line.append(input, button('Find', run, 'ui-btn-fill'));
    box.append(line, out);
  }

  // ---- F: which spare copies to trade ----
  function tradeList(c) {
    const mine = roster(c), ctx = c.keepContext(mine), by = new Map();
    mine.forEach(p => { const k = nameOf(p); (by.get(k) || by.set(k, []).get(k)).push(p); });
    const out = [];
    by.forEach((list, name) => {
      if (list.length < 2) return;
      const stays = list.filter(p => ['Keep', 'Build'].includes(c.boxVerdict(p, ctx))).sort((a, b) => (b.ivAvg || 0) - (a.ivAvg || 0));
      if (!stays.length) return;
      list.filter(p => ['Trade', 'Transfer'].includes(c.boxVerdict(p, ctx)) && !p.favorite && !p.shiny && !(p.maybe || []).length && !c.needsAppraisal(p))
        .forEach(p => out.push(cand('trade:' + p.idx, p, 'Trade ' + tag(p), 'You keep ' + tag(stays[0]) + '. ' + (p.forTrade ? 'Marked for trade.' : 'This one is spare.'))));
    });
    return out;
  }
  function searchStrings(c, box, list) {
    if (!list.length) return;
    const r = c.isolationStrings(list, new Set(list.map(p => String(p.idx))));
    r.batches.forEach((b, i) => {
      box.appendChild(el('div', 'font:400 13px ui-monospace,monospace;word-break:break-all;user-select:all;padding:8px 0', b.text));
      box.appendChild(button('Copy search ' + (r.batches.length > 1 ? i + 1 : '') + ' (' + b.n + ')', e => { navigator.clipboard.writeText(b.text).then(() => { e.target.textContent = 'Copied'; }, () => {}); }));
    });
    if (r.manual.length) box.appendChild(el('div', SMALL, 'No safe search for: ' + r.manual.map(tag).join(', ') + '. Find these by hand.'));
  }
  function tradeTool(c, box) {
    const list = tradeList(c);
    rows(c, box, list.slice(0, 20), 'No spare copy the app would let go.');
    searchStrings(c, box, list.slice(0, 20).map(x => roster(c).find(p => p.idx === x.idx)));
    askButton(c, box, 'Which spare copies to trade first', list.slice(0, 20));
  }

  // ---- H: free some space ----
  function freeList(c, n) { return C().safeTransfers(c, roster(c)).slice(0, n); }
  function freeTool(c, box) {
    const line = el('div', 'display:flex;gap:8px'), input = field('number', 'Slots to free', ''), out = el('div');
    input.inputMode = 'numeric';
    const run = () => {
      const n = Math.max(0, Math.round(Number(input.value) || 0));
      out.replaceChildren();
      if (!n) return out.appendChild(el('div', SMALL, 'Type how many slots you want.'));
      const list = freeList(c, n);
      out.appendChild(el('div', SMALL, !list.length ? 'By the app rules:' : list.length < n ? 'Only ' + list.length + ' are safe to transfer by the app rules.' : list.length + ' safe to transfer.'));
      rows(c, out, list.map(p => ({ idx: p.idx, do: tag(p), why: c.queueVerdict(p).reason })), 'Nothing is safe to transfer right now.');
      searchStrings(c, out, list);
      if (list.length) out.appendChild(el('div', SMALL, 'Check the list in the game before you transfer: it cannot be undone.'));
    };
    input.onkeydown = e => { if (e.key === 'Enter') run(); };
    line.append(input, button('Show', run, 'ui-btn-fill'));
    box.append(line, out);
  }

  // Plain words from the app's own facts. A number or a species that is not in them means the answer is not shown.
  function textOk(text, facts, mine) {
    const src = JSON.stringify(facts), low = src.toLowerCase(), nums = s => (String(s).match(/\d+(?:[.,]\d+)*/g) || []).map(x => x.replace(/,/g, ''));
    const known = new Set(nums(src));
    const species = Object.values((window.PokemonMechanics || {}).DEX_NAMES || {}).concat(C().namesOf(mine));
    const said = ' ' + String(text).toLowerCase().replace(/[^a-z0-9.'♀♂-]+/g, ' ').replace(/\.(?= )/g, '') + ' ';
    return !!text && text.length <= 500 && !nums(text).some(n => !known.has(n)) &&
      !species.some(n => { const k = String(n).toLowerCase(); return k.length > 2 && said.includes(' ' + k + ' ') && !low.includes(k); }) &&
      (/transfer/i.test(low) || !/\b(transfer|release|delete|get rid)/i.test(text));
  }
  function explain(c, box, label, facts, task) {
    if (!c.state.geminiKey) return;
    const out = el('div', SMALL);
    const b = button(label, async () => {
      b.disabled = true; out.textContent = 'Thinking…';
      try {
        const a = await C().ask(c, task + ' Use only the facts given; add no number, no Pokemon and no game rule of your own. Answer with JSON only: {"text":""}.', facts, 300);
        out.textContent = textOk(a && a.text, facts, roster(c)) ? a.text : 'The AI answer did not match the app facts, so it is not shown.';
      } catch (e) { out.textContent = 'The AI did not answer.'; }
      b.disabled = false;
    });
    box.append(b, out);
  }

  // ---- E: why this verdict ----
  function reasons(c, p) {
    const mine = roster(c), ctx = c.keepContext(mine), q = mine.find(x => x.idx === p.idx) || p;
    const keeps = c.keepReasons(q, ctx), v = c.queueVerdict(q);
    return { pokemon: nameOf(q), cp: q.cp, verdict: v.word, reasons: keeps.length ? keeps : [v.reason || 'No league, raid or rarity value'] };
  }
  function whyTool(c, box, p) {
    const r = reasons(c, p), out = el('div', 'display:none');
    const b = button('Why ' + r.verdict + '?', () => { out.style.display = out.style.display === 'none' ? 'block' : 'none'; b.setAttribute('aria-expanded', String(out.style.display !== 'none')); });
    b.setAttribute('aria-expanded', 'false');
    r.reasons.forEach(t => out.appendChild(el('div', SMALL, '• ' + t)));
    explain(c, out, 'In plain words', r, 'Explain this verdict to a player in at most two short sentences.');
    box.append(b, out);
  }

  // ---- where each tool lives ----
  const TOOLS = [
    { key: 'event', tab: 'today', title: 'Before the next event', build: eventTool },
    { key: 'dust', tab: 'today', title: 'Spend stardust', build: dustTool },
    { key: 'team', tab: 'pvp', title: 'Battle log and team check', build: teamTool },
    { key: 'raid', tab: 'raid', title: 'Raid prep: what to build', build: raidTool },
    { key: 'search', tab: 'roster', title: 'Search in plain words', build: searchTool },
    { key: 'trade', tab: 'keepreview', end: true, title: 'Spare copies to trade', build: tradeTool },
    { key: 'free', tab: 'recommend', end: true, title: 'Free storage space', build: freeTool }
  ];
  const made = new Map();
  // A closed card computes nothing; opening it computes from the box as it is now.
  function cardFor(c, t) {
    let d = made.get(t.key);
    if (d) return d;
    d = el('details', 'background:var(--surface-card);border-radius:14px;padding:4px 16px;margin:8px 0;flex-shrink:0;border:1px solid var(--line-200);color:var(--text);font:400 15px var(--font-body)');
    d.setAttribute('data-tool', t.key);
    d.appendChild(el('summary', 'min-height:44px;display:flex;align-items:center;cursor:pointer;font:600 17px var(--font-display)', t.title));
    const body = el('div', 'display:flex;flex-direction:column;gap:8px;padding-bottom:12px');
    d.appendChild(body);
    d.ontoggle = () => {
      body.replaceChildren();
      if (!d.open) return;
      if (!t.empty && !roster(window.ScoutApp).length) return body.appendChild(el('div', SMALL, 'Import your Pokemon first.'));
      try { t.build(window.ScoutApp, body); } catch (e) { console.error(e); body.appendChild(el('div', SMALL, 'This could not be worked out.')); }
    };
    made.set(t.key, d);
    return d;
  }
  let why = null, whyFor = '';
  function place() {
    const c = window.ScoutApp;
    if (!c || !C()) return;
    watchers.forEach(w => w(c));
    const tab = c.state.tab === 'home' || !c.state.tab ? '' : c.state.tab;
    const slot = document.querySelector('[data-coach-slot]');
    const main = [...document.querySelectorAll('[role=main]')].find(m => m.offsetParent !== null || m.getClientRects().length);
    TOOLS.forEach(t => {
      const here = t.tab === 'today' ? !!slot : (t.tabs || [t.tab]).includes(tab) && !!main;
      const d = made.get(t.key);
      if (!here) { if (d) d.remove(); return; }
      const card = cardFor(c, t);
      if (t.tab === 'today') { if (card.parentNode !== slot) { slot.style.cssText = 'display:flex;flex-direction:column;gap:16px'; slot.appendChild(card); } }
      // Under the screen's own list where it has its own controls (they stay first).
      else if (card.parentNode !== main) main.insertBefore(card, t.end ? null : main.children[1] || null);
    });
    // The verdict on the detail sheet.
    const badge = c.state.detailPoke && document.querySelector('[role=dialog][aria-label="Pokemon details"] .fx-verdict');
    const key = badge ? String(c.state.detailPoke.idx) : '';
    if (why && (!badge || key !== whyFor || !why.isConnected)) { why.remove(); why = null; }
    if (badge && !why) {
      why = el('div', 'display:flex;flex-direction:column;align-items:flex-start;gap:8px');
      why.setAttribute('data-why', ''); whyFor = key;
      whyTool(c, why, c.state.detailPoke);
      badge.parentNode.insertBefore(why, badge.nextSibling);
    }
  }
  let queued = false;
  const later = () => { if (!queued) { queued = true; setTimeout(() => { queued = false; try { place(); } catch (e) { console.error(e); } }, 150); } };
  new MutationObserver(later).observe(document.body, { childList: true, subtree: true });
  later();

  const watchers = [];
  const add = (more, watch) => { TOOLS.push(...more); if (watch) watchers.push(watch); later(); };

  return { add, ui: { el, SMALL, button, field, row, tag, nameOf }, eventLists, dustList, teamReview, raidList, cleanFilter, wordsFilter, applyFilter, search, tradeList, freeList, textOk, reasons, place };
})();
// LAZY-CODE-END

// LAZY-CODE-BEGIN (box tools: scan health, gone Pokemon, import history, storage meter, collection album, move spend order,
// team card. Everything stays on this device; nothing is removed without a tap, and every removal can be undone.)
if (typeof window !== 'undefined' && typeof document !== 'undefined') window.ScoutBox = (function () {
  const T = () => window.ScoutTools.ui;
  const HIST = 'scout.history.v1', RESCAN = 'scout.rescan.v1', LIMIT = 'scout.storageLimit';
  const get = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
  const roster = c => window.ScoutCoach.rosterOf(c);
  const push = c => { try { c.queueCloudPush ? c.queueCloudPush() : c.pushNow(); } catch (e) {} };

  // ---- what each import added and changed (the newest first) ----
  const history = () => get(HIST, []);
  const snap = x => JSON.stringify(x || null);
  function record(patch) {
    const li = patch.lastImport;
    if (!li || !li.rows || !li.rows.length) return;
    const addedBy = new Map((patch.addedPokemon || []).map(p => [p.idx, p]));
    const items = li.rows.map(r => {
      const prev = (li.revert || {})[r.idx];
      return { idx: r.idx, kind: r.kind, name: r.name, cp: r.cp, prev: prev && prev.kind === 'update' ? prev.prev : null,
        after: snap([(patch.ivOverrides || {})[r.idx], r.kind === 'new' ? addedBy.get(r.idx) : null]) };
    });
    const list = [{ id: 'h' + li.at, at: li.at, items }, ...history()].slice(0, 20);
    while (list.length > 1 && !put(HIST, list)) list.pop();   // a full store drops the oldest
    if (list.length === 1) put(HIST, list);
    const r = get(RESCAN, null);
    if (r) { r.seen = [...new Set([...r.seen, ...li.rows.map(x => x.idx)])]; put(RESCAN, r); }
  }
  // Undo only what nothing has touched since: a later import or an edit of yours wins.
  function undoPlan(c, id) {
    const list = history(), i = list.findIndex(h => h.id === id);
    if (i < 0) return null;
    const later = new Set([].concat(...list.slice(0, i).filter(h => !h.undone).map(h => h.items.map(x => x.idx))));
    const added = new Map((c.state.addedPokemon || []).map(p => [p.idx, p]));
    const ok = [], kept = [];
    list[i].items.forEach(x => {
      const now = snap([(c.state.ivOverrides || {})[x.idx], x.kind === 'new' ? added.get(x.idx) : null]);
      (!later.has(x.idx) && now === x.after ? ok : kept).push(x);
    });
    return { list, i, ok, kept };
  }
  function undo(c, id) {
    const p = undoPlan(c, id);
    if (!p || p.list[p.i].undone) return null;
    const overrides = { ...(c.state.ivOverrides || {}) };
    const drop = new Set(p.ok.filter(x => x.kind === 'new').map(x => x.idx));
    p.ok.forEach(x => { if (x.kind === 'new' || !x.prev) delete overrides[x.idx]; else overrides[x.idx] = x.prev; });
    c.setState({ addedPokemon: (c.state.addedPokemon || []).filter(x => !drop.has(x.idx)), ivOverrides: overrides, lastImport: null, importSheetOpen: false }, () => push(c));
    p.list[p.i].undone = true;
    put(HIST, p.list);
    return { undone: p.ok.length, kept: p.kept.length };
  }
  function historyTool(c, box) {
    const list = history();
    if (!list.length) return box.appendChild(T().el('div', T().SMALL, 'No scans or screenshot imports recorded on this device yet.'));
    box.appendChild(T().el('div', T().SMALL, 'Undo puts back only what nothing has changed since. Candy counts are not changed back.'));
    list.forEach(h => {
      const n = h.items.filter(x => x.kind === 'new').length;
      const line = T().el('div', 'border-top:1px solid var(--line-200);padding:8px 0;display:flex;flex-direction:column;gap:4px');
      line.setAttribute('data-history', h.id);
      line.appendChild(T().el('div', 'font:600 15px var(--font-body)', new Date(h.at).toLocaleString() + (h.undone ? ' · undone' : '')));
      line.appendChild(T().el('div', T().SMALL, n + ' added, ' + (h.items.length - n) + ' updated: ' + h.items.slice(0, 6).map(x => x.name + (x.cp ? ' CP ' + x.cp : '')).join(', ') + (h.items.length > 6 ? '…' : '')));
      if (!h.undone) line.appendChild(T().button('Undo this import', () => {
        const r = undo(c, h.id);
        if (r) { box.replaceChildren(); historyTool(c, box); box.prepend(T().el('div', 'font:600 13px var(--font-body)', 'Undone: ' + r.undone + (r.kept ? '. Left alone because changed since: ' + r.kept : ''))); }
      }));
      box.appendChild(line);
    });
  }

  // ---- rows with something missing ----
  function health(c) {
    return roster(c).map(p => {
      const missing = [];
      if (p.cp == null || p.cpCheck) missing.push('CP');
      if (!p.quickMove || !p.chargeMove) missing.push('moves');
      if (!p.catchDate) missing.push('date');
      if (c.needsAppraisal(p)) missing.push('IV');
      return { p, missing };
    }).filter(x => x.missing.length);
  }
  function healthTool(c, box) {
    const list = health(c);
    if (!list.length) return box.appendChild(T().el('div', T().SMALL, 'Every Pokemon has CP, moves, a catch date and IVs.'));
    const count = k => list.filter(x => x.missing.includes(k)).length;
    box.appendChild(T().el('div', T().SMALL, list.length + ' to rescan. Missing CP ' + count('CP') + ' · moves ' + count('moves') + ' · date ' + count('date') + ' · IV ' + count('IV')));
    let filter = null;
    const out = T().el('div'), chips = T().el('div', 'display:flex;flex-wrap:wrap;gap:8px');
    const draw = () => {
      const rows = list.filter(x => !filter || x.missing.includes(filter));
      out.replaceChildren(...rows.slice(0, 50).map(x => T().row(c, { idx: x.p.idx, do: T().tag(x.p), why: 'Missing: ' + x.missing.join(', ') })));
      if (rows.length > 50) out.appendChild(T().el('div', T().SMALL, 'and ' + (rows.length - 50) + ' more'));
    };
    [['All', null], ['CP', 'CP'], ['Moves', 'moves'], ['Date', 'date'], ['IV', 'IV']].forEach(([label, k]) => chips.appendChild(T().button(label, () => { filter = k; draw(); })));
    draw();
    box.append(chips, out);
  }

  // ---- gone Pokemon: only after a full rescan the owner declares ----
  const rescan = () => get(RESCAN, null);
  function unseen(c) {
    const r = rescan();
    if (!r) return [];
    const seen = new Set(r.seen.map(String)), before = new Set(r.before.map(String));
    return roster(c).filter(p => before.has(String(p.idx)) && !seen.has(String(p.idx)));
  }
  function goneTool(c, box) {
    const redraw = () => { box.replaceChildren(); goneTool(c, box); };
    const last = get('scout.gone.last', null);
    if (last) box.appendChild(T().button('Undo: bring back ' + last.length, () => {
      const back = new Set(last);
      c.setState({ removedIds: (c.state.removedIds || []).filter(i => !back.has(i)) }, () => push(c));
      localStorage.removeItem('scout.gone.last'); setTimeout(redraw, 300);
    }));
    const r = rescan();
    if (!r) {
      box.appendChild(T().el('div', T().SMALL, 'Start this, then scan or import your whole storage. Afterwards you see the Pokemon that were not read, and you pick which to remove.'));
      return box.appendChild(T().button('Start a full rescan', () => { put(RESCAN, { at: Date.now(), before: roster(c).map(p => p.idx), seen: [] }); redraw(); }, 'ui-btn-fill'));
    }
    const list = unseen(c), read = r.seen.length;
    box.appendChild(T().el('div', 'font:600 15px var(--font-body)', 'Rescan since ' + new Date(r.at).toLocaleString() + ': ' + read + ' read, ' + list.length + ' not seen'));
    box.appendChild(T().button('Stop this rescan', () => { localStorage.removeItem(RESCAN); redraw(); }));
    if (!read) return box.appendChild(T().el('div', T().SMALL, 'Nothing read yet. Scan or import, then come back.'));
    const whole = T().el('label', 'display:flex;gap:8px;align-items:center;min-height:44px'), sure = T().el('input');
    sure.type = 'checkbox';
    whole.append(sure, 'This was my whole storage');
    box.appendChild(whole);
    const out = T().el('div'); box.appendChild(out);
    sure.onchange = () => {
      out.replaceChildren();
      if (!sure.checked) return;
      if ((c.state.importHold || []).length) out.appendChild(T().el('div', T().SMALL, 'Some reads are waiting in Confirm maybes. Settle them first, or they may show here as not seen.'));
      out.appendChild(T().el('div', T().SMALL, 'Identical copies can be read as one, and a CP you powered up can read as a new Pokemon. Check each before you pick it.'));
      const picked = new Set();
      const remove = T().button('Remove 0 picked', () => {
        if (!picked.size) return;
        const ids = [...picked];
        put('scout.gone.last', ids); localStorage.removeItem(RESCAN);
        c.setState({ removedIds: [...new Set([...(c.state.removedIds || []), ...ids])] }, () => push(c));
        setTimeout(redraw, 300);
      }, 'ui-btn-fill');
      list.slice(0, 200).forEach(p => {
        const line = T().el('label', 'display:flex;gap:8px;align-items:center;min-height:44px;border-top:1px solid var(--line-200)'), tick = T().el('input');
        tick.type = 'checkbox';
        tick.onchange = () => { if (tick.checked) picked.add(p.idx); else picked.delete(p.idx); remove.textContent = 'Remove ' + picked.size + ' picked'; };
        line.append(tick, T().el('span', '', T().tag(p) + (p.favorite ? ' · favourite' : '')));
        out.appendChild(line);
      });
      if (list.length) out.appendChild(remove); else out.appendChild(T().el('div', T().SMALL, 'Every Pokemon you had was read.'));
    };
  }

  // ---- how full the storage is ----
  const storage = c => { const limit = Number(get(LIMIT, 0)) || 0, used = roster(c).length; return { limit, used, free: limit ? limit - used : null }; };
  function storageTool(c, box) {
    const line = T().el('div', 'display:flex;gap:8px'), input = T().field('number', 'Your storage limit in the game', String(storage(c).limit || '')), out = T().el('div');
    input.inputMode = 'numeric';
    const draw = () => {
      const s = storage(c);
      out.replaceChildren();
      if (!s.limit) return out.appendChild(T().el('div', T().SMALL, 'Type your storage limit (the game shows it over your Pokemon list).'));
      out.appendChild(T().el('div', 'font:600 17px var(--font-body)', s.used + ' of ' + s.limit + ' · ' + Math.round(s.used * 100 / s.limit) + '% full'));
      const bar = T().el('div', 'height:8px;border-radius:6px;background:var(--line-200);overflow:hidden');
      bar.appendChild(T().el('div', 'height:100%;background:var(--accent-fill);width:' + Math.min(100, s.used * 100 / s.limit) + '%'));
      out.append(bar, T().el('div', T().SMALL, s.free >= 0 ? s.free + ' free, counting the Pokemon this app has read.' : 'The app holds more than the limit: some rows may be gone from the game (see Gone Pokemon).'));
      const e = c.feedEvents().find(x => (x.species || []).length);
      if (e) out.appendChild(T().el('div', T().SMALL, 'Next event: ' + e.title + ' · ' + e.when));
      const safe = window.ScoutCoach.safeTransfers(c, roster(c)).length;
      out.appendChild(T().el('div', T().SMALL, safe + ' are safe to transfer by the app rules.'));
      if (safe) out.appendChild(T().button('Show what to clear', () => { c.setState({ tab: 'recommend' }); }));
    };
    const save = () => { put(LIMIT, Math.max(0, Math.round(Number(input.value) || 0))); draw(); };
    input.onkeydown = e => { if (e.key === 'Enter') save(); };
    line.append(input, T().button('Save', save, 'ui-btn-fill'));
    box.append(line, out); draw();
  }

  // ---- collection album ----
  function album(c) {
    const list = roster(c), of = f => list.filter(f);
    const owned = new Set(list.map(p => Number(p.dex)));
    return {
      groups: [['Shiny', of(p => p.shiny && p.shinyState !== 'suspected')], ['Costume', of(p => p.costume)], ['Special background', of(p => p.background)], ['Lucky', of(p => p.lucky)]],
      owned: c.bestIvList().filter(x => owned.has(x.dex)).length,
      missing: c.bestIvList().filter(x => !owned.has(x.dex))
    };
  }
  function albumTool(c, box) {
    const a = album(c);
    const section = (title, items, make) => {
      const d = T().el('details'), body = T().el('div');
      d.appendChild(T().el('summary', 'min-height:44px;display:flex;align-items:center;cursor:pointer;font:600 15px var(--font-body)', title + ' · ' + items.length));
      d.appendChild(body);
      d.ontoggle = () => { body.replaceChildren(); if (d.open) make(body, items); };
      box.appendChild(d);
    };
    a.groups.forEach(([title, items]) => section(title, items, (body, l) => { l.slice(0, 100).forEach(p => body.appendChild(T().row(c, { idx: p.idx, do: T().tag(p) }))); if (!l.length) body.appendChild(T().el('div', T().SMALL, 'None read yet.')); }));
    box.appendChild(T().el('div', T().SMALL, a.owned + ' species in your box, ' + a.missing.length + ' not, from the app\'s species list (it includes species not released yet).'));
    section('Species missing', a.missing, (body, l) => body.appendChild(T().el('div', T().SMALL, l.map(x => '#' + x.dex + ' ' + x.name).join(', '))));
  }

  // ---- where an Elite TM or a second move helps most ----
  function moveOrder(c) {
    const m = c.mechanics, rule = 80, out = [];
    roster(c).forEach(p => {
      const best = c.pvpBest(p);
      if (!best || !(best.rank >= rule) || !best.tier || best.tier === 'C') return;
      const lk = String(best.league || best.key || 'great').toLowerCase().replace(/\s.*$/, '');
      const set = m.pvpMovesetFor(p.name, c.isShadow(p), lk, p.form), pool = m.movepoolFor(p.name, p.form);
      const has = [p.quickMove, p.chargeMove, p.chargeMove2].filter(Boolean).map(x => String(x).toLowerCase());
      if (set && pool && p.quickMove && p.chargeMove) {
        const legacy = [...(pool.fastLegacy || []), ...(pool.chargeLegacy || [])].map(x => x.toLowerCase());
        const need = [set.fast, ...set.charged].filter(x => legacy.includes(String(x).toLowerCase()) && !has.includes(String(x).toLowerCase()));
        if (need.length) out.push({ kind: 'Elite TM', p, best, lk, move: need[0] });
      }
      if (p.chargeMove && !p.chargeMove2) out.push({ kind: 'Second move', p, best, lk });
    });
    const order = x => [(m.TIER_RANK || {})[x.best.tier] || 0, -x.best.rank];
    return out.sort((a, b) => order(a)[0] - order(b)[0] || order(a)[1] - order(b)[1]);
  }
  const title = w => String(w).replace(/\b[a-z]/g, x => x.toUpperCase());
  function moveTool(c, box) {
    const list = moveOrder(c);
    if (!list.length) return box.appendChild(T().el('div', T().SMALL, 'No ranked copy needs an Elite TM move or a second move by the app\'s tables.'));
    [['Elite TM', 'Spend Elite TMs here first'], ['Second move', 'Unlock a second move here first']].forEach(([kind, head]) => {
      const rows = list.filter(x => x.kind === kind).slice(0, 8);
      if (!rows.length) return;
      box.appendChild(T().el('div', 'font:600 13px var(--font-body);padding-top:8px', head));
      rows.forEach(x => box.appendChild(T().row(c, { idx: x.p.idx, do: T().tag(x.p) + (x.move ? ': ' + title(x.move) : ''), why: title(x.lk) + ' League ' + x.best.tier + ' tier, IV rank ' + Math.round(x.best.rank) + '%' })));
    });
  }

  // ---- a team as a picture, with nothing about you on it ----
  function teamRows(c, t) { const list = roster(c); return (t.members || []).map(x => c.teamMemberRows(x, list)[0] || { name: x.name, cp: x.cp }); }
  const picture = dex => new Promise(done => {
    if (!dex) return done(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => done(img);
    img.onerror = () => done(null);
    img.src = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/home/' + dex + '.png';
    setTimeout(() => done(null), 4000);
  });
  async function teamCard(c, t) {
    const rows = teamRows(c, t), canvas = document.createElement('canvas');
    canvas.width = 1080; canvas.height = 1350;
    const g = canvas.getContext('2d');
    g.fillStyle = '#141a24'; g.fillRect(0, 0, 1080, 1350);
    g.fillStyle = '#fff'; g.textAlign = 'center';
    const lg = c.mechanics.leagueOf(t.league);
    g.font = '600 56px -apple-system, system-ui, sans-serif';
    g.fillText(t.cup || (lg ? lg.name + (/league/i.test(lg.name) ? '' : ' League') : 'Team'), 540, 110);
    const art = await Promise.all(rows.map(p => picture(p.dex)));
    rows.slice(0, 3).forEach((p, i) => {
      const y = 170 + i * 380;
      g.fillStyle = '#212a38'; g.fillRect(60, y, 960, 350);
      if (art[i]) g.drawImage(art[i], 90, y + 20, 310, 310);
      g.fillStyle = '#fff'; g.textAlign = 'left';
      g.font = '600 60px -apple-system, system-ui, sans-serif'; g.fillText(T().nameOf(p), 430, y + 120, 560);
      g.font = '400 44px -apple-system, system-ui, sans-serif'; g.fillStyle = '#c3ccda';
      if (p.cp) g.fillText('CP ' + p.cp, 430, y + 190);
      g.fillText([p.quickMove, p.chargeMove, p.chargeMove2].filter(Boolean).join(' · '), 430, y + 260, 560);
    });
    return new Promise(done => canvas.toBlob(done, 'image/png'));
  }
  async function share(c, t, box) {
    const out = box.querySelector('[data-team-picture]') || box.appendChild(T().el('div'));
    out.setAttribute('data-team-picture', '');
    out.replaceChildren(T().el('div', T().SMALL, 'Drawing…'));
    const blob = await teamCard(c, t), file = new File([blob], 'team.png', { type: 'image/png' });
    const img = T().el('img', 'width:100%;border-radius:10px');
    img.alt = 'Team card'; img.src = URL.createObjectURL(blob);
    out.replaceChildren(img);
    if (navigator.canShare && navigator.canShare({ files: [file] })) out.appendChild(T().button('Share picture', () => { navigator.share({ files: [file] }).catch(() => {}); }, 'ui-btn-fill'));
    else out.appendChild(T().el('div', T().SMALL, 'Press and hold the picture to save or share it.'));
  }
  function shareTool(c, box) {
    const teams = (c.state.savedTeams || []).filter(t => (t.members || []).length);
    if (!teams.length) return box.appendChild(T().el('div', T().SMALL, 'Save a team first (Battle, Teams).'));
    teams.forEach(t => box.appendChild(T().button(t.name, () => share(c, t, box))));
  }

  // Every import that goes through the app is written down here.
  function watch(c) {
    if (c.__boxWatch) return;
    c.__boxWatch = true;
    const commit = c.commitImport;
    c.commitImport = function (patch, dust) { try { record(patch); } catch (e) { console.error(e); } return commit.call(this, patch, dust); };
    const csv = c.applyCsvImport;   // a CSV renumbers every row: an old history and rescan no longer point at the same Pokemon
    c.applyCsvImport = function () { localStorage.removeItem(HIST); localStorage.removeItem(RESCAN); localStorage.removeItem('scout.gone.last'); return csv.apply(this, arguments); };
  }

  window.ScoutTools.add([
    { key: 'health', tabs: ['scan', 'media', 'bulk'], end: true, title: 'Scan health', build: healthTool },
    { key: 'gone', tabs: ['scan', 'media', 'files'], end: true, title: 'Gone Pokemon', build: goneTool, empty: true },
    { key: 'history', tabs: ['media', 'files'], end: true, title: 'Import history', build: historyTool, empty: true },
    { key: 'storage', tabs: ['recommend', 'scan'], end: true, title: 'Storage meter', build: storageTool },
    { key: 'album', tabs: ['roster'], end: true, title: 'Collection album', build: albumTool },
    { key: 'moves', tabs: ['tools', 'keepreview'], end: true, title: 'Elite TM and second moves', build: moveTool },
    { key: 'share', tabs: ['pvp'], end: true, title: 'Share a team card', build: shareTool }
  ], watch);

  return { history, undo, undoPlan, record, health, unseen, rescan, storage, album, moveOrder, teamCard, watch };
})();
// LAZY-CODE-END
