export const EVENT_TYPES = Object.freeze([
  'ciFailed',
  'conflict',
  'changesRequested',
  'queueRemoved',
  'comment',
  'approved',
  'readyToMerge',
  'merged',
  'closed',
  'ciPassed',
  'conflictResolved',
  'newPr',
  'behind',
]);

export const BLINK_VALUES = Object.freeze(['off', 'short', 'untilSeen']);
export const POPUP_VALUES = Object.freeze(['off', 'transient', 'persistent']);

export const FALLBACK_PULSE_CYCLE_MS = 2000;
// Ends inside the second pulse cycle; the tray animation (alwaysRunToEnd) then finishes exactly two pulses.
export const SHORT_BLINK_CYCLES = 1.1;

export function shortBlinkMs(pulseCycleMs) {
  const cycle = Number(pulseCycleMs) > 0 ? Number(pulseCycleMs) : FALLBACK_PULSE_CYCLE_MS;
  return Math.round(cycle * SHORT_BLINK_CYCLES);
}

export const DEFAULT_BLINK_SHORT_MS = shortBlinkMs(FALLBACK_PULSE_CYCLE_MS);

export const offCell = () => ({ blink: 'off', popup: 'off', sound: null });

const cell = (blink, popup, sound = null) => ({ blink, popup, sound: sound ? `builtin:${sound}` : null });

function buildEvents(rows) {
  const events = {};
  for (const type of EVENT_TYPES) events[type] = rows[type] ? Object.assign({}, rows[type]) : offCell();
  return events;
}

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) deepFreeze(value[key]);
    Object.freeze(value);
  }
  return value;
}

export const TEMPLATES = deepFreeze({
  own: {
    name: 'Own PRs',
    events: buildEvents({
      ciFailed: cell('short', 'persistent', 'ci-failed'),
      ciPassed: cell('short', 'transient'),
      conflict: cell('short', 'persistent', 'conflict'),
      conflictResolved: cell('short', 'transient'),
      approved: cell('short', 'transient', 'approved'),
      changesRequested: cell('short', 'persistent', 'changes-requested'),
      comment: cell('short', 'transient', 'comment'),
      readyToMerge: cell('short', 'transient', 'ready'),
      merged: cell('short', 'transient', 'merged'),
      closed: cell('short', 'transient'),
      queueRemoved: cell('short', 'persistent', 'ci-failed'),
      behind: cell('short', 'off'),
    }),
  },
  others: {
    name: 'Others: basic',
    events: buildEvents({
      ciFailed: cell('off', 'transient'),
      merged: cell('off', 'transient'),
      closed: cell('off', 'transient'),
      newPr: cell('short', 'transient', 'new-pr'),
    }),
  },
  silent: {
    name: 'Silent',
    events: buildEvents({}),
  },
});

function copyEvents(events) {
  const out = {};
  for (const type of EVENT_TYPES) out[type] = events && events[type] ? Object.assign({}, events[type]) : offCell();
  return out;
}

export function makeProfile(templateId, id, name) {
  const template = Object.prototype.hasOwnProperty.call(TEMPLATES, templateId) ? TEMPLATES[templateId] : null;
  return {
    id,
    name: name ?? (template ? template.name : ''),
    events: template ? copyEvents(template.events) : copyEvents(null),
  };
}

export function clearProfile(profile) {
  return Object.assign({}, profile, { events: copyEvents(null) });
}

export function defaultNotifySettings() {
  return {
    soundVolume: 70,
    soundMinGapSec: 3,
    soundsInDnd: false,
    blinkInDnd: true,
    blinkShortMs: DEFAULT_BLINK_SHORT_MS,
    startupSummarySound: false,
    coalesceThreshold: 5,
    absenceSummary: true,
    error: { blink: 'off', popup: 'persistent', sound: 'builtin:error' },
    ignoredAuthors: [],
  };
}
