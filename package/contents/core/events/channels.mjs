import { EVENT_TYPES, offCell } from './presets.mjs';
import { formatPopup, formatSummary } from './format.mjs';

const BLINK_RANK = { off: 0, short: 1, untilSeen: 2 };
const POPUP_RANK = { off: 0, transient: 1, persistent: 2 };
const CI_EVENTS = new Set(['ciFailed', 'ciPassed']);
const PREV_MEMBERSHIP_EVENTS = new Set(['merged', 'closed']);

const typeRank = (type) => {
  const i = EVENT_TYPES.indexOf(type);
  return i < 0 ? EVENT_TYPES.length : i;
};

const asSet = (value) => (value instanceof Set ? value : new Set(value ?? []));

const stronger = (ranks, a, b) => ((ranks[b] ?? 0) > (ranks[a] ?? 0) ? b : a);

function normalizeCell(cell) {
  return {
    blink: cell && BLINK_RANK[cell.blink] !== undefined ? cell.blink : 'off',
    popup: cell && POPUP_RANK[cell.popup] !== undefined ? cell.popup : 'off',
    sound: cell && cell.sound ? cell.sound : null,
  };
}

const isActive = (cell) => cell.blink !== 'off' || cell.popup !== 'off' || cell.sound !== null;

function memberWatches(watches, membership, prId) {
  return watches.filter((w) => asSet(membership?.[w.id]).has(prId));
}

function watchesForEvent(event, watches, membershipPrev, membershipCurr) {
  if (event.type === 'newPr' && event.data?.watchId != null) {
    return watches.filter((w) => w.id === event.data.watchId);
  }
  if (PREV_MEMBERSHIP_EVENTS.has(event.type)) {
    const before = memberWatches(watches, membershipPrev, event.prId);
    return before.length ? before : memberWatches(watches, membershipCurr, event.prId);
  }
  return memberWatches(watches, membershipCurr, event.prId);
}

function mergeCells(cells) {
  const out = offCell();
  for (const cell of cells) {
    out.blink = stronger(BLINK_RANK, out.blink, cell.blink);
    out.popup = stronger(POPUP_RANK, out.popup, cell.popup);
    if (out.sound === null && cell.sound) out.sound = cell.sound;
  }
  return out;
}

function combine(items) {
  let blink = 'off';
  let popup = 'off';
  let sound = null;
  let soundRank = Infinity;
  for (const item of items) {
    blink = stronger(BLINK_RANK, blink, item.cell.blink);
    popup = stronger(POPUP_RANK, popup, item.cell.popup);
    if (item.cell.sound && item.rank < soundRank) {
      sound = item.cell.sound;
      soundRank = item.rank;
    }
  }
  return { blink, popup, sound, soundRank };
}

function prPopup(signal, snapshots, watches, ctx) {
  const withPopup = signal.items.filter((i) => i.cell.popup !== 'off');
  if (!withPopup.length) return null;
  const head = withPopup[0];
  const ordered = [head.event].concat(signal.items.filter((i) => i !== head).map((i) => i.event));
  const snapshot = snapshots?.[signal.prId] ?? null;
  const newPr = ordered.find((e) => e.type === 'newPr');
  const watch = newPr ? watches.find((w) => w.id === newPr.data?.watchId) : null;
  const formatted = formatPopup(ordered, snapshot, ctx, watch ? watch.name : null);
  const url = snapshot?.url ?? null;
  const hasCi = ordered.some((e) => CI_EVENTS.has(e.type));
  return {
    eventId: formatted.eventId,
    prId: signal.prId,
    title: formatted.title,
    text: formatted.text,
    persistent: signal.popup === 'persistent',
    url: head.event.type === 'comment' ? head.event.data?.url ?? url : url,
    checksUrl: url ? `${url}/checks` : null,
    actions: hasCi ? ['openChecks', 'mutePr'] : ['mutePr'],
    rank: head.rank,
  };
}

export function resolveSignals({
  events = [],
  snapshots = {},
  watches = [],
  profiles = {},
  membershipPrev = {},
  membershipCurr = {},
  muted,
  settings = {},
  dnd = {},
  lastSoundAt = null,
  now = 0,
  startupSummary = false,
  startedAt = null,
  ctx = {},
}) {
  const enabledWatches = (watches ?? []).filter((w) => w && w.enabled !== false);
  const mutedSet = asSet(muted);
  const errorCell = normalizeCell(settings.error);
  const unseen = {};
  const groups = [];
  const errorItems = [];

  for (const event of events ?? []) {
    if (!event) continue;
    if (event.prId == null) {
      if (isActive(errorCell)) errorItems.push({ event, cell: errorCell, rank: -1 });
      continue;
    }
    const cells = watchesForEvent(event, enabledWatches, membershipPrev, membershipCurr).map(
      (w) => normalizeCell(profiles?.[w.profile]?.events?.[event.type]),
    );
    const cell = mergeCells(cells);
    if (!isActive(cell)) continue;
    const marks = unseen[event.prId] ?? (unseen[event.prId] = []);
    if (!marks.includes(event.type)) marks.push(event.type);
    if (mutedSet.has(event.prId)) continue;
    let group = groups.find((g) => g.prId === event.prId);
    if (!group) {
      group = { prId: event.prId, items: [] };
      groups.push(group);
    }
    group.items.push({ event, cell, rank: typeRank(event.type) });
  }
  for (const prId of Object.keys(unseen)) unseen[prId].sort((a, b) => typeRank(a) - typeRank(b));

  const signals = groups.map((g) => {
    g.items.sort((a, b) => a.rank - b.rank);
    return Object.assign({ prId: g.prId, items: g.items }, combine(g.items));
  });

  const startupMode = !!startupSummary && settings.absenceSummary !== false;
  const threshold = settings.coalesceThreshold ?? 5;
  const summaryMode = signals.length > 0 && (startupMode || signals.length > threshold);

  let popups = [];
  let blinkSources = [];
  let soundCandidates = [];

  for (const item of errorItems) {
    if (item.cell.popup !== 'off') {
      const formatted = formatPopup([item.event], null, ctx, null);
      popups.push({
        eventId: formatted.eventId,
        prId: null,
        title: formatted.title,
        text: formatted.text,
        persistent: item.cell.popup === 'persistent',
        url: null,
        checksUrl: null,
        actions: [],
      });
    }
    blinkSources.push({ prId: null, blink: item.cell.blink });
    if (item.cell.sound) soundCandidates.push({ sound: item.cell.sound, rank: -1 });
  }

  if (summaryMode) {
    const all = combine(signals.map((s) => ({ cell: s, rank: s.soundRank })));
    if (all.popup !== 'off') {
      const formatted = formatSummary(
        signals.reduce((acc, s) => acc.concat(s.items.map((i) => i.event)), []),
        startupMode ? startedAt : null,
      );
      popups.push({
        eventId: 'summary',
        prId: null,
        title: formatted.title,
        text: formatted.text,
        persistent: all.popup === 'persistent',
        url: null,
        checksUrl: null,
        actions: ['show'],
      });
    }
    blinkSources = blinkSources.concat(signals.map((s) => ({ prId: s.prId, blink: s.blink })));
    if (all.sound && (!startupMode || settings.startupSummarySound)) {
      soundCandidates.push({ sound: all.sound, rank: all.soundRank });
    }
  } else {
    const prPopups = signals.map((s) => prPopup(s, snapshots, enabledWatches, ctx)).filter(Boolean);
    prPopups.sort((a, b) => a.rank - b.rank);
    for (const p of prPopups) {
      delete p.rank;
      popups.push(p);
    }
    for (const s of signals) {
      blinkSources.push({ prId: s.prId, blink: s.blink });
      if (s.sound) soundCandidates.push({ sound: s.sound, rank: s.soundRank });
    }
  }

  let blinkMode = 'off';
  for (const b of blinkSources) blinkMode = stronger(BLINK_RANK, blinkMode, b.blink);
  if (dnd?.inhibited && settings.blinkInDnd === false) blinkMode = 'off';
  const blink =
    blinkMode === 'off'
      ? { mode: 'none', prIds: [] }
      : { mode: blinkMode, prIds: blinkSources.filter((b) => b.blink === blinkMode && b.prId != null).map((b) => b.prId) };

  let sound = null;
  for (const c of soundCandidates) {
    if (sound === null || c.rank < sound.rank) sound = c;
  }
  const gapMs = (settings.soundMinGapSec ?? 0) * 1000;
  if (
    sound &&
    (dnd?.soundsInhibited ||
      (dnd?.inhibited && !settings.soundsInDnd) ||
      (lastSoundAt != null && now - lastSoundAt < gapMs))
  ) {
    sound = null;
  }

  if (dnd?.inhibited) popups = [];

  return {
    popups,
    sound: sound ? sound.sound : null,
    soundAt: sound ? now : null,
    blink,
    unseen,
  };
}
