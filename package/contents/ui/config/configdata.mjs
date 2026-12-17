import { EVENT_TYPES, BLINK_VALUES, POPUP_VALUES, TEMPLATES, makeProfile, offCell } from '../../core/events/presets.mjs';
import { compile } from '../../core/dsl/index.mjs';
import { PATTERN_BY, compileGroupRule, normalizeGroupRule } from '../../core/engine/groups.mjs';

export const EVENT_ROWS = Object.freeze([
  { id: 'ciFailed', label: 'CI failed' },
  { id: 'ciPassed', label: 'CI passed' },
  { id: 'conflict', label: 'Merge conflict' },
  { id: 'conflictResolved', label: 'Conflict resolved' },
  { id: 'approved', label: 'Approved' },
  { id: 'changesRequested', label: 'Changes requested' },
  { id: 'comment', label: 'New comments' },
  { id: 'readyToMerge', label: 'Ready to merge' },
  { id: 'merged', label: 'Merged' },
  { id: 'closed', label: 'Closed' },
  { id: 'newPr', label: 'New PR in watch' },
  { id: 'queueRemoved', label: 'Removed from queue' },
  { id: 'behind', label: 'Branch out of date' },
]);

export const BLINK_OPTIONS = Object.freeze([
  { value: 'off', text: 'Off' },
  { value: 'short', text: 'Short' },
  { value: 'untilSeen', text: 'Until seen' },
]);

export const POPUP_OPTIONS = Object.freeze([
  { value: 'off', text: 'Off' },
  { value: 'transient', text: 'Transient' },
  { value: 'persistent', text: 'Persistent' },
]);

export const TEMPLATE_OPTIONS = Object.freeze(Object.keys(TEMPLATES).map((id) => ({ id, name: TEMPLATES[id].name })));

export const DEFAULT_ERROR_CELL = Object.freeze({ blink: 'off', popup: 'persistent', sound: 'builtin:error' });

export const NO_SOUND = '';
export const CHOOSE_FILE = '__choose_file__';

export const ALIAS_NAME_RE = /^[a-z][a-z0-9_-]*$/;

const ALIAS_INTRINSIC_CODES = new Set(['E-ALIAS', 'E-SYNTAX', 'E-VALUE', 'E-REGEX']);

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const asString = (v, d = '') => (typeof v === 'string' ? v : d);
const asBool = (v, d) => (typeof v === 'boolean' ? v : d);

export function parseJson(text, fallback) {
  if (typeof text !== 'string' || text.trim() === '') return fallback;
  try {
    return JSON.parse(text);
  } catch (e) {
    return fallback;
  }
}

function readJson(text) {
  if (typeof text !== 'string' || text.trim() === '') return { empty: true, value: null, error: null };
  try {
    return { empty: false, value: JSON.parse(text), error: null };
  } catch (e) {
    return { empty: false, value: null, error: String(e && e.message ? e.message : e) };
  }
}

export function clampInt(value, min, max, fallback) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function uniqueId(prefix, existingIds, seed) {
  const taken = new Set(existingIds || []);
  const base = `${prefix}${seed != null ? seed : Date.now().toString(36)}`;
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

export function uniqueName(base, existingNames) {
  const taken = new Set((existingNames || []).map((n) => String(n).toLowerCase()));
  if (!taken.has(String(base).toLowerCase())) return base;
  let n = 2;
  while (taken.has(`${base} ${n}`.toLowerCase())) n += 1;
  return `${base} ${n}`;
}

export function parseLoginList(text) {
  const out = [];
  for (const part of String(text ?? '').split(/[\s,;]+/)) {
    const login = part.replace(/^@/, '').trim();
    if (login && !out.some((x) => x.toLowerCase() === login.toLowerCase())) out.push(login);
  }
  return out;
}

export function toList(value) {
  if (value == null || typeof value === 'string') return value ? [value] : [];
  if (Array.isArray(value)) return value.slice();
  if (typeof value.length === 'number') return Array.from(value);
  return [];
}

export function loginListText(list) {
  return toList(list).map(String).join(', ');
}

export function normalizeWatch(raw, index) {
  const w = isObject(raw) ? raw : {};
  return Object.assign({}, w, {
    id: asString(w.id) || `w-${index + 1}`,
    name: asString(w.name) || `Watch ${index + 1}`,
    query: asString(w.query),
    profile: asString(w.profile),
    inBadge: asBool(w.inBadge, true),
    enabled: asBool(w.enabled, true),
  });
}

export function parseWatches(text) {
  const read = readJson(text);
  if (read.error) return { watches: [], error: `Stored watches are not valid JSON (${read.error}); saving will replace them.` };
  if (read.empty) return { watches: [], error: null };
  if (!Array.isArray(read.value)) return { watches: [], error: 'Stored watches are not a list; saving will replace them.' };
  const seen = new Set();
  const watches = [];
  read.value.forEach((raw, i) => {
    if (!isObject(raw)) return;
    const w = normalizeWatch(raw, i);
    if (seen.has(w.id)) w.id = uniqueId(`${w.id}-`, Array.from(seen), watches.length + 1);
    seen.add(w.id);
    watches.push(w);
  });
  return { watches, error: null };
}

export function serializeWatches(watches) {
  return JSON.stringify((watches || []).map((w, i) => normalizeWatch(w, i)));
}

export function moveItem(list, from, to) {
  const out = (list || []).slice();
  if (from < 0 || from >= out.length || to < 0 || to >= out.length || from === to) return out;
  const item = out.splice(from, 1)[0];
  out.splice(to, 0, item);
  return out;
}

export function normalizeCell(raw, fallback) {
  const c = isObject(raw) ? raw : {};
  const f = isObject(fallback) ? fallback : offCell();
  const sound = c.sound === null ? null : typeof c.sound === 'string' && c.sound !== '' ? c.sound : c.sound === undefined ? f.sound ?? null : null;
  return {
    blink: BLINK_VALUES.indexOf(c.blink) >= 0 ? c.blink : BLINK_VALUES.indexOf(f.blink) >= 0 ? f.blink : 'off',
    popup: POPUP_VALUES.indexOf(c.popup) >= 0 ? c.popup : POPUP_VALUES.indexOf(f.popup) >= 0 ? f.popup : 'off',
    sound,
  };
}

export function parseCell(text, fallback) {
  const read = readJson(text);
  if (read.empty || read.error || !isObject(read.value)) return normalizeCell(fallback, offCell());
  return normalizeCell(read.value, offCell());
}

export function serializeCell(cell) {
  const c = normalizeCell(cell, offCell());
  return JSON.stringify({ blink: c.blink, popup: c.popup, sound: c.sound });
}

export function isCellActive(cell) {
  const c = normalizeCell(cell, offCell());
  return c.blink !== 'off' || c.popup !== 'off' || c.sound !== null;
}

export function defaultProfiles() {
  return [makeProfile('own', 'p-mine', 'My PRs'), makeProfile('others', 'p-others', 'Others')];
}

export function normalizeProfile(raw, fallbackId) {
  const p = isObject(raw) ? raw : {};
  const events = {};
  const src = isObject(p.events) ? p.events : {};
  for (const type of EVENT_TYPES) events[type] = normalizeCell(src[type], offCell());
  return Object.assign({}, p, {
    id: asString(p.id) || fallbackId,
    name: asString(p.name) || asString(p.id) || fallbackId,
    events,
  });
}

export function parseProfiles(text) {
  const read = readJson(text);
  if (read.empty) return { profiles: defaultProfiles(), fromDefaults: true, error: null };
  if (read.error) {
    return { profiles: defaultProfiles(), fromDefaults: true, error: `Stored profiles are not valid JSON (${read.error}); showing the default profiles.` };
  }
  const entries = Array.isArray(read.value)
    ? read.value.map((p, i) => [isObject(p) && asString(p.id) ? p.id : `p-${i + 1}`, p])
    : isObject(read.value)
      ? Object.keys(read.value).map((k) => [isObject(read.value[k]) && asString(read.value[k].id) ? read.value[k].id : k, read.value[k]])
      : null;
  if (!entries) return { profiles: defaultProfiles(), fromDefaults: true, error: 'Stored profiles have an unknown format; showing the default profiles.' };
  const seen = new Set();
  const profiles = [];
  for (const entry of entries) {
    if (!isObject(entry[1]) || seen.has(entry[0])) continue;
    seen.add(entry[0]);
    profiles.push(normalizeProfile(entry[1], entry[0]));
  }
  if (!profiles.length) return { profiles: defaultProfiles(), fromDefaults: true, error: null };
  return { profiles, fromDefaults: false, error: null };
}

export function serializeProfiles(profiles) {
  const out = {};
  for (const p of profiles || []) {
    const n = normalizeProfile(p, p && p.id ? p.id : 'p');
    out[n.id] = n;
  }
  return JSON.stringify(out);
}

export function profileIndex(profiles, id) {
  return (profiles || []).findIndex((p) => p.id === id);
}

export function defaultProfileForNewWatch(profiles) {
  const list = profiles || [];
  const others = list.find((p) => p.id === 'p-others') || list.find((p) => p.id !== 'p-mine') || list[0];
  return others ? others.id : '';
}

export function watchesUsingProfile(watches, profileId) {
  return (watches || []).filter((w) => w.profile === profileId);
}

export function createProfile(kind, profiles, source, seed) {
  const list = profiles || [];
  const ids = list.map((p) => p.id);
  const names = list.map((p) => p.name);
  const id = uniqueId('p-', ids, seed);
  if (kind === 'copy' && source) {
    const copy = normalizeProfile(JSON.parse(JSON.stringify(source)), id);
    copy.id = id;
    copy.name = uniqueName(`${source.name} (copy)`, names);
    return copy;
  }
  if (Object.prototype.hasOwnProperty.call(TEMPLATES, kind)) {
    return makeProfile(kind, id, uniqueName(TEMPLATES[kind].name, names));
  }
  return makeProfile(null, id, uniqueName('New profile', names));
}

export function resetProfile(profile, templateId) {
  const fresh = makeProfile(templateId, profile.id, profile.name);
  return Object.assign({}, profile, { events: fresh.events });
}

export function clearAllCells(profile) {
  const fresh = makeProfile(null, profile.id, profile.name);
  return Object.assign({}, profile, { events: fresh.events });
}

export function withCell(profile, eventId, cell) {
  const events = Object.assign({}, profile.events);
  events[eventId] = normalizeCell(cell, offCell());
  return Object.assign({}, profile, { events });
}

export function parseAliases(text) {
  const read = readJson(text);
  if (read.empty) return { rows: [], error: null };
  if (read.error) return { rows: [], error: `Stored aliases are not valid JSON (${read.error}); saving will replace them.` };
  if (!isObject(read.value)) return { rows: [], error: 'Stored aliases are not an object; saving will replace them.' };
  return {
    rows: Object.keys(read.value).map((name) => ({ name, text: typeof read.value[name] === 'string' ? read.value[name] : '' })),
    error: null,
  };
}

export function aliasTable(rows) {
  const table = {};
  for (const row of rows || []) {
    const name = String(row.name ?? '').trim();
    if (!ALIAS_NAME_RE.test(name) || Object.prototype.hasOwnProperty.call(table, name)) continue;
    if (!String(row.text ?? '').trim()) continue;
    table[name] = String(row.text ?? '');
  }
  return table;
}

export function serializeAliases(rows) {
  return JSON.stringify(aliasTable(rows));
}

function mentions(text, name) {
  return new RegExp(`\\$${name}(?![a-z0-9_-])`).test(String(text ?? ''));
}

export function validateAliases(rows, ctx, watches) {
  const list = rows || [];
  const table = aliasTable(list);
  const context = Object.assign({}, ctx || {}, { aliases: table });
  const firstIndex = {};
  list.forEach((row, i) => {
    const name = String(row.name ?? '').trim();
    if (!Object.prototype.hasOwnProperty.call(firstIndex, name)) firstIndex[name] = i;
  });
  return list.map((row, i) => {
    const name = String(row.name ?? '').trim();
    const errors = [];
    if (!name) errors.push('Name is required');
    else if (!ALIAS_NAME_RE.test(name)) errors.push('Name must start with a lowercase letter and use only a-z, 0-9, - and _');
    else if (firstIndex[name] !== i) errors.push(`Duplicate name $${name}`);
    if (!String(row.text ?? '').trim()) errors.push('Text is empty');
    if (!errors.length) {
      const r = compile(`$${name}`, context);
      for (const e of r.errors) if (ALIAS_INTRINSIC_CODES.has(e.code)) errors.push(`${e.code}: ${e.message}`);
    }
    const usedBy = [];
    if (name && ALIAS_NAME_RE.test(name)) {
      for (const w of watches || []) if (mentions(w.query, name)) usedBy.push(w.name);
      for (const other of list) if (other !== row && mentions(other.text, name)) usedBy.push(`$${other.name}`);
    }
    return { name, errors, saved: !errors.some((e) => /^Name|^Duplicate|^Text is empty/.test(e)), usedBy };
  });
}

export function makeCtx(options) {
  const o = options || {};
  return {
    viewer: o.viewer || '',
    now: typeof o.now === 'number' ? o.now : Date.now(),
    defaultOwner: String(o.defaultOwner ?? '').trim(),
    aliases: isObject(o.aliases) ? o.aliases : parseJson(o.aliasesJson, {}) || {},
    ignoredAuthors: toList(o.ignoredAuthors).map(String),
  };
}

export function compileQuery(query, ctx) {
  try {
    return compile(String(query ?? ''), ctx);
  } catch (e) {
    return {
      ok: false,
      errors: [{ code: 'E-INTERNAL', message: String(e && e.message ? e.message : e), start: 0, end: String(query ?? '').length }],
      warnings: [],
      canonical: '',
      server: '',
      local: null,
      localText: '',
      needs: { details: false, mergeState: false },
    };
  }
}

export function errorSegments(text, error) {
  const src = String(text ?? '');
  if (!error) return { before: src, mark: '', after: '', atEnd: false };
  const start = Math.max(0, Math.min(src.length, Number(error.start) || 0));
  const end = Math.max(start, Math.min(src.length, Number(error.end) || start));
  if (end === start) return { before: src.slice(0, start), mark: '', after: src.slice(start), atEnd: true };
  return { before: src.slice(0, start), mark: src.slice(start, end), after: src.slice(end), atEnd: false };
}

export function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/ /g, '&nbsp;');
}

export function soundLabel(id) {
  const text = String(id ?? '');
  if (!text) return 'None';
  if (text.indexOf('builtin:') === 0) return `Built-in: ${text.slice(8)}`;
  if (text.indexOf('theme:') === 0) {
    const rest = text.slice(6);
    const slash = rest.indexOf('/');
    return slash > 0 ? `${rest.slice(0, slash)}: ${rest.slice(slash + 1)}` : rest;
  }
  if (text.indexOf('file:') === 0) {
    const path = text.slice(5);
    return `File: ${path.slice(path.lastIndexOf('/') + 1)}`;
  }
  return text;
}

export function soundOptions(builtins, themes, current, withChooser) {
  const options = [{ id: NO_SOUND, text: 'None' }];
  for (const s of builtins || []) options.push({ id: s.id, text: soundLabel(s.id) });
  for (const s of themes || []) options.push({ id: s.id, text: soundLabel(s.id) });
  const extra = [];
  for (const id of current || []) {
    if (id && !options.some((o) => o.id === id) && !extra.some((o) => o.id === id)) {
      extra.push({ id, text: id.indexOf('file:') === 0 ? soundLabel(id) : `Unavailable: ${soundLabel(id)}` });
    }
  }
  const all = options.concat(extra);
  if (withChooser) all.push({ id: CHOOSE_FILE, text: 'Choose file…' });
  return all;
}

export function optionIndex(options, id) {
  const key = id == null ? NO_SOUND : String(id);
  const i = (options || []).findIndex((o) => o.id === key);
  return i < 0 ? 0 : i;
}

export function valueIndex(options, value) {
  const i = (options || []).findIndex((o) => o.value === value);
  return i < 0 ? 0 : i;
}

export function fileSoundId(url) {
  let text = String(url ?? '');
  if (!text) return '';
  if (text.indexOf('file://') === 0) text = decodeURIComponent(text.slice(7));
  return text.charAt(0) === '/' ? `file:${text}` : '';
}

export function notifySettings(o) {
  return {
    soundVolume: clampInt(o.soundVolume, 0, 100, 70),
    soundMinGapSec: clampInt(o.soundMinGapSec, 0, 3600, 3),
    soundsInDnd: Boolean(o.soundsInDnd),
    blinkInDnd: Boolean(o.blinkInDnd),
    startupSummarySound: Boolean(o.startupSummarySound),
    coalesceThreshold: clampInt(o.coalesceThreshold, 1, 1000, 5),
    absenceSummary: Boolean(o.absenceSummary),
    error: normalizeCell(o.error, DEFAULT_ERROR_CELL),
    ignoredAuthors: toList(o.ignoredAuthors).map(String),
  };
}

export function describeSignals(signals) {
  const parts = [];
  const mode = signals && signals.blink ? signals.blink.mode : 'none';
  if (mode === 'short') parts.push('short blink');
  else if (mode === 'untilSeen') parts.push('blink until seen');
  for (const p of (signals && signals.popups) || []) parts.push(`${p.persistent ? 'persistent' : 'transient'} popup “${p.title}”`);
  if (signals && signals.sound) parts.push(`sound ${soundLabel(signals.sound)}`);
  return parts.length ? parts.join(', ') : 'all channels are off';
}

export function formatEpoch(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return '–';
  const d = new Date(n);
  const pad = (x) => `0${x}`.slice(-2);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function formatAny(value) {
  if (value == null) return '–';
  if (typeof value === 'number' && value > 1e12 && value < 1e13) return formatEpoch(value);
  if (typeof value === 'string' && /^\d{4}-\d\d-\d\dT/.test(value)) {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? formatEpoch(ms) : value;
  }
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.length > 120 ? `${text.slice(0, 117)}…` : text;
}

export const GROUP_BY_OPTIONS = Object.freeze([
  { value: 'none', text: 'Nothing: one group named after the rule' },
  { value: 'title', text: 'Text matched in the title' },
  { value: 'branch', text: 'Text matched in the branch name' },
  { value: 'repo', text: 'Repository' },
  { value: 'author', text: 'Author' },
  { value: 'base', text: 'Base branch' },
]);

export function usesPattern(by) {
  return PATTERN_BY.indexOf(by) >= 0;
}

export function parseGroups(text) {
  const read = readJson(text);
  if (read.error) return { groups: [], error: `Stored groups are not valid JSON (${read.error}); saving will replace them.` };
  if (read.empty) return { groups: [], error: null };
  if (!Array.isArray(read.value)) return { groups: [], error: 'Stored groups are not a list; saving will replace them.' };
  const seen = new Set();
  const groups = [];
  read.value.forEach((raw, i) => {
    if (!isObject(raw)) return;
    const g = normalizeGroupRule(raw, i);
    if (seen.has(g.id)) g.id = uniqueId(`${g.id}-`, Array.from(seen), groups.length + 1);
    seen.add(g.id);
    groups.push(g);
  });
  return { groups, error: null };
}

export function serializeGroups(groups) {
  return JSON.stringify((groups || []).map((g, i) => normalizeGroupRule(g, i)));
}

export function checkGroup(rule, ctx) {
  let compiled;
  try {
    compiled = compileGroupRule(rule, ctx);
  } catch (e) {
    const error = { field: 'filter', code: 'E-INTERNAL', message: String(e && e.message ? e.message : e), start: 0, end: 0 };
    return { ok: false, filterError: error, patternError: null, warnings: [], error: `${error.code}: ${error.message}` };
  }
  const filterError = compiled.errors.find((e) => e.field === 'filter') || null;
  const pattern = compiled.errors.find((e) => e.field === 'pattern') || null;
  const first = filterError || pattern;
  return {
    ok: compiled.ok,
    filterError,
    patternError: pattern ? pattern.message : null,
    warnings: compiled.warnings.map((w) => `${w.code}: ${w.message}`),
    error: first ? (first === pattern ? `Pattern: ${first.message}` : `${first.code}: ${first.message}`) : '',
  };
}

export function groupSummary(rule) {
  const r = normalizeGroupRule(rule, 0);
  const by = usesPattern(r.by) ? `${r.by} /${r.pattern}/` : r.by === 'none' ? 'one group' : r.by;
  const parts = [`by ${by}`];
  if (r.minSize > 1) parts.push(`min ${r.minSize}`);
  if (r.filter.trim()) parts.push(`filter ${r.filter.trim()}`);
  return parts.join(' · ');
}

export function groupHeaderHint(rule) {
  const r = normalizeGroupRule(rule, 0);
  switch (r.by) {
    case 'none':
      return `One group “${r.name}” with every matching pull request.`;
    case 'title':
      return 'One group per text matched in the title, e.g. ACME-123; the header shows that text.';
    case 'branch':
      return 'One group per text matched in the branch name; the header shows that text.';
    case 'repo':
      return 'One group per repository; the header shows the repository.';
    case 'author':
      return 'One group per author; the header shows the login.';
    default:
      return 'One group per base branch; the header shows the branch.';
  }
}
