import { BLINK_VALUES, EVENT_TYPES, POPUP_VALUES, defaultNotifySettings, makeProfile, offCell } from '../events/presets.mjs';
import { normalizeGroupRules } from './groups.mjs';

export const DEFAULT_WATCHES = Object.freeze([
  Object.freeze({ id: 'mine', name: 'My PRs', query: 'mine', profile: 'p-mine', inBadge: true, enabled: true }),
]);

export function defaultProfiles() {
  return [makeProfile('own', 'p-mine', 'My PRs'), makeProfile('others', 'p-others', 'Others')];
}

function parseJsonValue(value, label, problems) {
  if (value === null || value === undefined) return { value: undefined, empty: true };
  if (typeof value !== 'string') return { value, empty: false };
  const text = value.trim();
  if (text === '') return { value: undefined, empty: true };
  try {
    return { value: JSON.parse(text), empty: false };
  } catch (e) {
    problems.push(`${label}: invalid JSON`);
    return { value: undefined, empty: false, invalid: true };
  }
}

function intIn(value, fallback, min, max) {
  const n = Number(value);
  if (value === null || value === undefined || value === '' || !Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function boolOr(value, fallback) {
  if (value === true || value === false) return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return fallback;
}

function stringList(value) {
  if (value === null || value === undefined) return [];
  let items;
  if (typeof value === 'string') items = value.split(/[\s,]+/);
  else if (Array.isArray(value)) items = value;
  else if (typeof value.length === 'number') items = Array.prototype.slice.call(value);
  else items = [];
  const out = [];
  for (const item of items) {
    const text = String(item ?? '').trim();
    if (text !== '' && out.indexOf(text) < 0) out.push(text);
  }
  return out;
}

export function normalizeCell(cell) {
  const out = offCell();
  if (!cell || typeof cell !== 'object') return out;
  if (BLINK_VALUES.indexOf(cell.blink) >= 0) out.blink = cell.blink;
  if (POPUP_VALUES.indexOf(cell.popup) >= 0) out.popup = cell.popup;
  if (typeof cell.sound === 'string' && cell.sound.trim() !== '' && cell.sound !== 'none') out.sound = cell.sound.trim();
  return out;
}

function normalizeProfile(profile, fallbackId) {
  const id = String(profile?.id ?? fallbackId ?? '').trim();
  if (!id) return null;
  const events = {};
  for (const type of EVENT_TYPES) events[type] = normalizeCell(profile?.events?.[type]);
  return { id, name: String(profile?.name ?? id), events };
}

function normalizeProfiles(value, problems) {
  const list = [];
  if (Array.isArray(value)) {
    for (const p of value) {
      const n = normalizeProfile(p);
      if (n) list.push(n);
    }
  } else if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      const n = normalizeProfile(value[key], key);
      if (n) list.push(n);
    }
  } else if (value !== undefined) {
    problems.push('profiles: expected an array of profiles');
  }
  const map = {};
  const ordered = [];
  for (const p of list) {
    if (map[p.id]) {
      problems.push(`profiles: duplicate id "${p.id}"`);
      continue;
    }
    map[p.id] = p;
    ordered.push(p);
  }
  return { map, list: ordered };
}

function normalizeWatches(value, problems) {
  if (!Array.isArray(value)) {
    if (value !== undefined) problems.push('watches: expected an array');
    return null;
  }
  const out = [];
  const ids = new Set();
  value.forEach((w, index) => {
    if (!w || typeof w !== 'object') {
      problems.push(`watches[${index}]: not an object`);
      return;
    }
    let id = String(w.id ?? '').trim();
    if (!id) id = `watch-${index + 1}`;
    if (ids.has(id)) {
      problems.push(`watches: duplicate id "${id}"`);
      return;
    }
    ids.add(id);
    out.push({
      id,
      name: String(w.name ?? id),
      query: String(w.query ?? ''),
      profile: String(w.profile ?? ''),
      inBadge: boolOr(w.inBadge, true),
      enabled: boolOr(w.enabled, true),
    });
  });
  return out;
}

function normalizeAliases(value, problems) {
  const out = {};
  if (value === undefined) return out;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    problems.push('aliases: expected an object');
    return out;
  }
  for (const key of Object.keys(value)) {
    if (typeof value[key] === 'string') out[key] = value[key];
  }
  return out;
}

const pick = (raw, a, b) => (raw[a] !== undefined ? raw[a] : raw[b]);

export function normalizeConfig(input) {
  const raw = input || {};
  const nested = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  const get = (key) => (raw[key] !== undefined ? raw[key] : nested[key]);
  const problems = [];
  const defaults = defaultNotifySettings();

  const watchesIn = parseJsonValue(pick(raw, 'watches', 'watchesJson'), 'watches', problems);
  let watches = watchesIn.empty ? null : normalizeWatches(watchesIn.value, problems);
  if (watches === null) watches = DEFAULT_WATCHES.map((w) => Object.assign({}, w));

  const profilesIn = parseJsonValue(pick(raw, 'profiles', 'profilesJson'), 'profiles', problems);
  let profiles = normalizeProfiles(profilesIn.value, problems);
  let profilesCreated = false;
  if (profiles.list.length === 0 && (profilesIn.empty || profilesIn.invalid)) {
    profiles = normalizeProfiles(defaultProfiles(), problems);
    profilesCreated = profilesIn.empty;
  }

  const aliasesIn = parseJsonValue(pick(raw, 'aliases', 'aliasesJson'), 'aliases', problems);
  const aliases = normalizeAliases(aliasesIn.value, problems);

  const groupsIn = parseJsonValue(pick(raw, 'groups', 'groupsJson'), 'groups', problems);
  const groups = normalizeGroupRules(groupsIn.value, problems);

  const errorIn = parseJsonValue(
    get('error') !== undefined ? get('error') : raw.errorChannelsJson,
    'errorChannels',
    problems,
  );
  const errorCell = errorIn.value && typeof errorIn.value === 'object' ? normalizeCell(errorIn.value) : defaults.error;

  const ignoredAuthors = stringList(get('ignoredAuthors'));

  for (const w of watches) {
    if (w.profile && !profiles.map[w.profile]) problems.push(`watch "${w.name}": unknown profile "${w.profile}"`);
  }

  return {
    watches,
    profiles: profiles.map,
    profileList: profiles.list,
    profilesCreated,
    aliases,
    groups,
    defaultOwner: String(get('defaultOwner') ?? '').trim(),
    resultLimit: intIn(get('resultLimit'), 50, 1, 100),
    finishedHours: intIn(get('finishedHours'), 24, 0, 24 * 365),
    draftsInBadge: boolOr(get('draftsInBadge'), false),
    draftsCollapsed: boolOr(get('draftsCollapsed'), true),
    ignoredAuthors,
    intervals: {
      intervalFastSec: intIn(get('intervalFastSec') ?? raw.intervals?.intervalFastSec, 60, 10, 86400),
      intervalIdleSec: intIn(get('intervalIdleSec') ?? raw.intervals?.intervalIdleSec, 180, 10, 86400),
    },
    settings: {
      soundVolume: intIn(get('soundVolume'), defaults.soundVolume, 0, 100),
      soundMinGapSec: intIn(get('soundMinGapSec'), defaults.soundMinGapSec, 0, 3600),
      soundsInDnd: boolOr(get('soundsInDnd'), defaults.soundsInDnd),
      blinkInDnd: boolOr(get('blinkInDnd'), defaults.blinkInDnd),
      blinkShortMs: intIn(get('blinkShortMs'), defaults.blinkShortMs, 100, 600000),
      startupSummarySound: boolOr(get('startupSummarySound'), defaults.startupSummarySound),
      coalesceThreshold: intIn(get('coalesceThreshold'), defaults.coalesceThreshold, 1, 1000),
      absenceSummary: boolOr(get('absenceSummary'), defaults.absenceSummary),
      error: errorCell,
      ignoredAuthors,
    },
    problems,
  };
}
