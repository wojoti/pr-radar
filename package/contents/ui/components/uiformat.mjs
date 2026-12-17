const EVENT_LABELS = {
  ciFailed: 'CI failed',
  ciPassed: 'CI passed',
  conflict: 'Merge conflict',
  conflictResolved: 'Conflict resolved',
  approved: 'Approved',
  changesRequested: 'Changes requested',
  comment: 'New comments',
  readyToMerge: 'Ready to merge',
  merged: 'Merged',
  closed: 'Closed',
  newPr: 'New PR in watch',
  queueRemoved: 'Removed from merge queue',
  behind: 'Branch out of date',
};

const LEVEL_LABELS = {
  action: 'Needs your action',
  waiting: 'Waiting for others or CI',
  ready: 'Ready to merge',
  finished: 'Finished',
};

const MINUTE = 60000;

export function toArray(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === 'object' && typeof value.length === 'number') return Array.prototype.slice.call(value);
  return [];
}
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function toEpoch(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value instanceof Date) return value.getTime();
  const parsed = Date.parse(String(value));
  return Number.isNaN(parsed) ? null : parsed;
}

export function shortAge(value, now) {
  const ts = toEpoch(value);
  if (ts === null) return '';
  const diff = Math.max(0, now - ts);
  if (diff < MINUTE) return 'now';
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)}m`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)}h`;
  if (diff < 60 * DAY) return `${Math.floor(diff / DAY)}d`;
  return `${Math.floor(diff / (30 * DAY))}mo`;
}

export function agoText(value, now) {
  const age = shortAge(value, now);
  if (age === '') return '';
  return age === 'now' ? 'just now' : `${age} ago`;
}

export function eventLabel(id) {
  return EVENT_LABELS[id] ?? String(id);
}

export function levelLabel(level) {
  return LEVEL_LABELS[level] ?? '';
}

export function normalizeCi(ci) {
  const raw = ci && typeof ci === 'object' ? ci.state : ci;
  switch (raw) {
    case 'failing':
    case 'FAILURE':
    case 'ERROR':
      return 'failing';
    case 'pending':
    case 'PENDING':
    case 'EXPECTED':
      return 'pending';
    case 'passing':
    case 'SUCCESS':
      return 'passing';
    default:
      return 'none';
  }
}

export function ciText(state) {
  switch (state) {
    case 'failing': return 'CI failing';
    case 'pending': return 'CI running';
    case 'passing': return 'CI passing';
    default: return 'No required checks';
  }
}

const OPTIONAL_SHOWN = 8;

export function optionalFailingText(names) {
  const list = toArray(names).map(String).filter((n) => n !== '');
  if (!list.length) return '';
  const shown = list.slice(0, OPTIONAL_SHOWN).join(', ');
  const more = list.length > OPTIONAL_SHOWN ? ` (+${list.length - OPTIONAL_SHOWN})` : '';
  return `Optional failing: ${shown}${more}`;
}

export function normalizeConflict(conflict) {
  if (conflict === 'yes' || conflict === 'CONFLICTING' || conflict === true) return 'yes';
  if (conflict === 'no' || conflict === 'MERGEABLE' || conflict === false) return 'no';
  return 'unknown';
}

export function normalizeReview(review) {
  const r = review && typeof review === 'object' ? review : {};
  return {
    approved: !!r.approved,
    changes: !!r.changes,
    required: !!r.required,
    approvals: Number(r.approvals ?? 0) || 0,
  };
}

export function reviewKind(review) {
  const r = normalizeReview(review);
  if (r.changes) return 'changes';
  if (r.approved || r.approvals > 0) return 'approved';
  if (r.required) return 'required';
  return 'none';
}

export function reviewText(review) {
  const r = normalizeReview(review);
  switch (reviewKind(r)) {
    case 'changes': return 'Changes requested';
    case 'approved': return r.approvals > 0 ? `Approved by ${r.approvals} ${r.approvals === 1 ? 'person' : 'people'}` : 'Approved';
    case 'required': return 'Review required, none yet';
    default: return 'No review requirement';
  }
}

export function threadsText(threads) {
  const unresolved = Number(threads?.unresolved ?? 0) || 0;
  const unanswered = Number(threads?.unanswered ?? 0) || 0;
  if (unresolved === 0) return 'No unresolved threads';
  const base = `${unresolved} unresolved ${unresolved === 1 ? 'thread' : 'threads'}`;
  return unanswered > 0 ? `${base} (${unanswered} waiting on you)` : base;
}

export function queueText(queue) {
  if (!queue) return '';
  const pos = queue.position ?? null;
  const state = queue.state ? String(queue.state).toLowerCase().replace(/_/g, ' ') : '';
  const parts = ['In merge queue'];
  if (pos !== null) parts.push(`position ${pos}`);
  if (state) parts.push(state);
  return parts.join(', ');
}

export function unseenText(unseen) {
  const list = toArray(unseen);
  if (list.length === 0) return '';
  const labels = [];
  for (const id of list) {
    const label = eventLabel(id);
    if (!labels.includes(label)) labels.push(label);
  }
  return `New: ${labels.join(', ')}`;
}

export function rowMatches(row, filterText) {
  const needle = String(filterText ?? '').trim().toLowerCase();
  if (needle === '') return true;
  const hay = [row?.title, row?.repo, row?.repoShort, row?.head, row?.author, row?.number != null ? `#${row.number}` : '']
    .filter((x) => x !== null && x !== undefined && x !== '')
    .join('\n')
    .toLowerCase();
  return needle.split(/\s+/).every((word) => hay.includes(word));
}

export function rowKey(watchId, row) {
  return `${watchId ?? ''}|${row?.prId ?? row?.url ?? ''}`;
}

function channel(c) {
  const v = c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  return v;
}

export function luminance(color) {
  if (!color) return 0;
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

export function contrastRatio(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export function pickContrast(background, candidates) {
  let best = candidates[0];
  let bestRatio = -1;
  for (const c of candidates) {
    const ratio = contrastRatio(background, c);
    if (ratio > bestRatio) {
      best = c;
      bestRatio = ratio;
    }
  }
  return best;
}

export function badgeText(count) {
  const n = Number(count) || 0;
  return n > 99 ? '99+' : String(n);
}

export function summaryParts(counts) {
  const c = counts ?? {};
  const parts = [];
  if (c.action) parts.push({ kind: 'action', text: `${c.action} action` });
  if (c.waiting) parts.push({ kind: 'waiting', text: `${c.waiting} waiting` });
  if (c.ready) parts.push({ kind: 'ready', text: `${c.ready} ready` });
  return parts;
}

export function rateLowText(rateLow) {
  if (typeof rateLow === 'string' && rateLow !== '') return rateLow;
  if (rateLow && typeof rateLow === 'object') {
    if (rateLow.message) return String(rateLow.message);
    const min = rateLow.intervalMin ?? (rateLow.intervalSec ? Math.round(rateLow.intervalSec / 60) : null);
    if (min) return `Rate limit low, refreshing every ${min} min`;
  }
  return 'GitHub API rate limit low, refreshing less often';
}

export function pausedText(paused) {
  if (typeof paused === 'string' && paused !== '') return `Refreshing paused: ${paused}`;
  return 'Refreshing paused';
}

export function partOpen(map, watchId, part, fallback, filterActive) {
  if (filterActive) return true;
  const value = map ? map[`${watchId ?? ''}|${part}`] : undefined;
  return value === undefined ? !!fallback : !!value;
}

export function partDefault(part, draftsCollapsed) {
  if (part === 'drafts') return !draftsCollapsed;
  if (part === 'finished') return false;
  return true;
}

export function filterRows(rows, filterText) {
  return toArray(rows).filter((r) => rowMatches(r, filterText));
}

export function groupedItems(rows, groups) {
  const meta = {};
  for (const g of toArray(groups)) if (g && g.key) meta[g.key] = g;
  const items = [];
  const byKey = {};
  for (const row of toArray(rows)) {
    const g = row && row.group ? meta[row.group] : null;
    if (!g) {
      items.push({ kind: 'row', row });
      continue;
    }
    let item = byKey[g.key];
    if (!item) {
      item = { kind: 'group', key: g.key, label: String(g.label ?? ''), rule: String(g.rule ?? ''), rows: [], counts: { action: 0, waiting: 0, ready: 0 } };
      byKey[g.key] = item;
      items.push(item);
    }
    item.rows.push(row);
    if (item.counts[row.level] !== undefined) item.counts[row.level] += 1;
  }
  return items;
}

export function groupPart(key) {
  return `group:${key}`;
}

export function visibleRows(sections, filterText, map, draftsCollapsed) {
  const out = [];
  const active = String(filterText ?? '').trim() !== '';
  for (const s of toArray(sections)) {
    const id = s?.watchId ?? '';
    if (!partOpen(map, id, 'section', true, active)) continue;
    const parts = [
      ['rows', true],
      ['drafts', partOpen(map, id, 'drafts', partDefault('drafts', draftsCollapsed), active)],
      ['finished', partOpen(map, id, 'finished', partDefault('finished', draftsCollapsed), active)],
    ];
    for (const [name, open] of parts) {
      if (!open) continue;
      for (const item of groupedItems(filterRows(s?.[name], filterText), s?.groups)) {
        if (item.kind === 'row') out.push({ key: rowKey(id, item.row), row: item.row });
        else if (partOpen(map, id, groupPart(item.key), true, active)) {
          for (const row of item.rows) out.push({ key: rowKey(id, row), row });
        }
      }
    }
  }
  return out;
}

export function sectionsHaveRows(sections) {
  return toArray(sections).some(
    (s) => (s?.rows?.length ?? 0) + (s?.drafts?.length ?? 0) + (s?.finished?.length ?? 0) > 0,
  );
}
