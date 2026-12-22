// The app's navigation as the tests see it, in one place. Each entry: the label the person sees (the tab bar's visible text, or the
// More-menu row's aria-label) and the state.tab value the app switches to. When a label or tab key changes in
// "Scout Dashboard.dc.html" (barDefs / moreDefs), change it here; go() waits for the tab key, so a stale entry fails loudly.
const BAR = {
  TODAY: { label: 'Today', tab: 'today' },
  ROSTER: { label: 'Box', tab: 'roster' },
  PVP: { label: 'Battle', tab: 'pvp' },
  MORE: { label: 'More', tab: 'more' }
};
// Screens behind a segmented control: tap the hub in the tab bar, then the segment.
const SEG = {
  BESTIV: { hub: 'Box', label: 'Best IV', tab: 'bestiv' },
  DITTO: { hub: 'Box', label: 'Ditto', tab: 'dittorank' },
  KEEP: { hub: 'Sort', label: 'Review', tab: 'keepreview' },
  RECS: { hub: 'Sort', label: 'Transfer', tab: 'recommend' },
  RAID: { hub: 'Battle', label: 'Raids & Max', tab: 'raid' },
  ATTACK: { hub: 'Battle', label: 'Attackers', tab: 'attackers' }
};
// Rows of the More screen.
const MORE = {
  HOME: { label: 'Settings', tab: 'home' },
  BULK: { label: 'Bulk update', tab: 'bulk' },
  INTEL: { label: 'Collection intel', tab: 'intel' },
  LOG: { label: 'Progress log', tab: 'progress' },
  TOOLS: { label: 'Rename & search', tab: 'tools' }
};
// The nine screens the per-screen suites (accessibility, UI quality, smoke) walk.
const SCREENS = ['TODAY', 'ROSTER', 'PVP', 'RAID', 'HOME', 'RECS', 'INTEL', 'ATTACK', 'LOG'];

module.exports = { BAR, SEG, MORE, SCREENS };
