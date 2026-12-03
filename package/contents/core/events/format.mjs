import { sameLogin } from '../model/derive.mjs';
import { EVENT_TYPES } from './presets.mjs';

const typeRank = (type) => {
  const i = EVENT_TYPES.indexOf(type);
  return i < 0 ? EVENT_TYPES.length : i;
};

export const listWithMore = (items, max = 3) =>
  items.length > max ? `${items.slice(0, max).join(', ')} (+${items.length - max})` : items.join(', ');

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export function repoLabel(repo, defaultOwner) {
  const text = String(repo ?? '');
  const slash = text.indexOf('/');
  if (slash > 0 && defaultOwner && sameLogin(text.slice(0, slash), defaultOwner)) return text.slice(slash + 1);
  return text;
}

function groupByType(events) {
  const groups = [];
  for (const event of events) {
    const group = groups.find((g) => g.type === event.type);
    if (group) group.events.push(event);
    else groups.push({ type: event.type, events: [event] });
  }
  return groups;
}

function uniqueLogins(values) {
  const out = [];
  for (const v of values) {
    if (v != null && v !== '' && !out.some((x) => sameLogin(x, v))) out.push(v);
  }
  return out;
}

function groupFacts(group) {
  const data = group.events.map((e) => e.data ?? {});
  return {
    logins: uniqueLogins(data.map((d) => d.login)),
    failing: uniqueLogins(data.reduce((acc, d) => acc.concat(d.failing ?? []), [])),
    authors: uniqueLogins(data.reduce((acc, d) => acc.concat(d.authors ?? []), [])),
    count: data.reduce((sum, d) => sum + (d.count ?? 1), 0),
    decisionApproved: data.some((d) => d.decisionApproved),
    by: data.map((d) => d.by).find((b) => b) ?? null,
  };
}

function headline(type, facts, watchName) {
  switch (type) {
    case 'ciFailed': return 'CI failed';
    case 'ciPassed': return 'CI passed';
    case 'conflict': return 'Merge conflict';
    case 'conflictResolved': return 'Conflict resolved';
    case 'approved': return facts.logins.length ? `Approved by ${listWithMore(facts.logins)}` : 'Approved';
    case 'changesRequested':
      return facts.logins.length ? `Changes requested by ${listWithMore(facts.logins)}` : 'Changes requested';
    case 'comment': return 'New comments';
    case 'readyToMerge': return 'Ready to merge';
    case 'merged': return 'Merged';
    case 'closed': return 'Closed';
    case 'newPr': return watchName ? `New PR in ${watchName}` : 'New PR';
    case 'queueRemoved': return 'Removed from merge queue';
    case 'behind': return 'Branch out of date';
    default: return String(type);
  }
}

function detail(type, facts, snapshot) {
  switch (type) {
    case 'ciFailed': return facts.failing.length ? `Failed: ${listWithMore(facts.failing)}` : null;
    case 'conflict': return snapshot?.base ? `Conflicts with ${snapshot.base}` : null;
    case 'approved': return facts.decisionApproved ? 'Required reviews satisfied' : null;
    case 'comment':
      return facts.authors.length ? `${facts.count} new from ${listWithMore(facts.authors)}` : `${facts.count} new`;
    case 'merged': return facts.by ? `by ${facts.by}` : null;
    case 'newPr': return snapshot?.author ? `by ${snapshot.author}` : null;
    default: return null;
  }
}

function mention(type, facts, snapshot, watchName) {
  switch (type) {
    case 'ciFailed': return facts.failing.length ? `CI failed: ${listWithMore(facts.failing)}` : 'CI failed';
    case 'conflict': return snapshot?.base ? `Merge conflict with ${snapshot.base}` : 'Merge conflict';
    case 'approved':
      return facts.decisionApproved
        ? `${headline(type, facts, watchName)}, required reviews satisfied`
        : headline(type, facts, watchName);
    case 'comment': {
      const base = plural(facts.count, 'new comment', 'new comments');
      return facts.authors.length ? `${base} from ${listWithMore(facts.authors)}` : base;
    }
    case 'merged': return facts.by ? `Merged by ${facts.by}` : 'Merged';
    default: return headline(type, facts, watchName);
  }
}

export function formatPopup(eventsOfOnePr, snapshot, ctx = {}, watchName = null) {
  const events = (eventsOfOnePr ?? []).filter(Boolean);
  if (!events.length) return { eventId: null, title: '', text: '' };
  const head = events[0];
  if (head.type === 'error') return { eventId: 'error', title: 'PR Radar: GitHub login lost', text: 'Run gh auth login' };

  const groups = groupByType(events);
  const [headGroup, ...rest] = groups;
  rest.sort((a, b) => typeRank(a.type) - typeRank(b.type));
  const headFacts = groupFacts(headGroup);
  const where = snapshot ? ` · ${repoLabel(snapshot.repo, ctx.defaultOwner)} #${snapshot.number}` : '';
  const lines = [snapshot?.title, detail(head.type, headFacts, snapshot)];
  for (const group of rest) lines.push(mention(group.type, groupFacts(group), snapshot, watchName));
  return {
    eventId: head.type,
    title: `${headline(head.type, headFacts, watchName)}${where}`,
    text: lines.filter((l) => l != null && l !== '').join('\n'),
  };
}

const SUMMARY_LABELS = {
  ciFailed: ['CI failure', 'CI failures'],
  conflict: ['merge conflict', 'merge conflicts'],
  changesRequested: ['change request', 'change requests'],
  queueRemoved: ['removal from merge queue', 'removals from merge queue'],
  comment: ['new comment', 'new comments'],
  approved: ['approval', 'approvals'],
  readyToMerge: ['ready to merge', 'ready to merge'],
  merged: ['merged', 'merged'],
  closed: ['closed', 'closed'],
  ciPassed: ['CI passed', 'CI passed'],
  conflictResolved: ['conflict resolved', 'conflicts resolved'],
  newPr: ['new PR', 'new PRs'],
  behind: ['branch out of date', 'branches out of date'],
  error: ['error', 'errors'],
};

const pad2 = (n) => `0${n}`.slice(-2);

function formatTime(epochMs) {
  const d = new Date(epochMs);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function formatSummary(events, startedAt = null) {
  const list = (events ?? []).filter(Boolean);
  const prIds = new Set(list.filter((e) => e.prId != null).map((e) => e.prId));
  const counts = {};
  for (const e of list) {
    const n = e.type === 'comment' ? e.data?.count ?? 1 : 1;
    counts[e.type] = (counts[e.type] ?? 0) + n;
  }
  const types = Object.keys(counts).sort((a, b) => typeRank(a) - typeRank(b));
  const parts = types.map((t) => {
    const [one, many] = SUMMARY_LABELS[t] ?? [t, t];
    return plural(counts[t], one, many);
  });
  const lines = [parts.join(', ')];
  if (startedAt != null) lines.push(`Since ${formatTime(startedAt)}`);
  return {
    eventId: 'summary',
    title: `PR Radar: ${plural(list.length, 'change', 'changes')} in ${plural(prIds.size, 'PR', 'PRs')}`,
    text: lines.filter((l) => l !== '').join('\n'),
  };
}
