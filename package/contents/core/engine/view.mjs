import {
  approvals,
  attentionLevel,
  badge as badgeOf,
  ciState,
  compareForList,
  conflictState,
  reviewFlags,
  sameLogin,
  statusReasons,
  threadsUnresolved,
  unanswered,
} from '../model/derive.mjs';
import { repoLabel } from '../events/format.mjs';
import { assignGroups } from './groups.mjs';

const PASSED = ['SUCCESS', 'NEUTRAL'];
const FAILED = ['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE'];
const RUNNING = ['PENDING', 'EXPECTED', 'QUEUED', 'IN_PROGRESS', 'WAITING', 'REQUESTED'];

const EVENT_LABELS = {
  ciFailed: 'CI failed',
  ciPassed: 'CI passed',
  conflict: 'merge conflict',
  conflictResolved: 'conflict resolved',
  approved: 'approved',
  changesRequested: 'changes requested',
  comment: 'new comments',
  readyToMerge: 'ready to merge',
  merged: 'merged',
  closed: 'closed',
  newPr: 'new PR',
  queueRemoved: 'removed from merge queue',
  behind: 'branch out of date',
};

const pad2 = (n) => `0${n}`.slice(-2);

export function formatClock(epochMs) {
  const d = new Date(epochMs);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

const sumOf = (counts, keys) => keys.reduce((acc, k) => acc + (Number(counts?.[k]) || 0), 0);

export function endedAt(pr) {
  const t = Date.parse(pr?.mergedAt || pr?.closedAt || '');
  return Number.isFinite(t) ? t : null;
}

export function isWithinFinished(pr, now, finishedHours) {
  if (!pr || pr.state === 'OPEN') return false;
  const t = endedAt(pr);
  if (t === null) return false;
  return now - t <= finishedHours * 3600e3;
}

function checksLine(pr) {
  const counts = pr.ci?.counts;
  if (!counts) {
    const state = ciState(pr);
    return state === 'none' ? null : `Checks: ${state}`;
  }
  const parts = [];
  const passed = sumOf(counts, PASSED);
  const failed = sumOf(counts, FAILED);
  const running = sumOf(counts, RUNNING);
  const skipped = sumOf(counts, ['SKIPPED']);
  if (passed) parts.push(`${passed} passed`);
  if (failed) parts.push(`${failed} failed`);
  if (running) parts.push(`${running} running`);
  if (skipped) parts.push(`${skipped} skipped`);
  return parts.length ? `Checks: ${parts.join(', ')}` : null;
}

function optionalFailingNames(pr) {
  const names = [];
  for (const c of pr.ci?.optionalFailing ?? []) {
    if (c?.name && names.indexOf(c.name) < 0) names.push(c.name);
  }
  return names;
}

function reviewsLine(pr) {
  const parts = [];
  for (const r of pr.reviews ?? []) {
    if (r.state === 'APPROVED') parts.push(`${r.author} ✓`);
    else if (r.state === 'CHANGES_REQUESTED') parts.push(`${r.author} ✎`);
  }
  for (const who of pr.requested ?? []) parts.push(`${who} requested`);
  return parts.length ? `Reviews: ${parts.join(', ')}` : null;
}

export function rowTooltip(pr, ctx, unseen) {
  const lines = [];
  if (pr.base || pr.head) lines.push(`${pr.base ?? '?'} ← ${pr.head ?? '?'}`);
  const checks = checksLine(pr);
  if (checks) lines.push(checks);
  const reviews = reviewsLine(pr);
  if (reviews) lines.push(reviews);
  const open = threadsUnresolved(pr);
  if (open > 0) {
    const waiting = unanswered(pr, ctx);
    lines.push(`Threads: ${open} unresolved${waiting ? ` (${waiting} waiting on you)` : ''}`);
  }
  if ((pr.labels ?? []).length) lines.push(`Labels: ${pr.labels.join(', ')}`);
  if (pr.queue) lines.push(`Merge queue: ${pr.queue.position != null ? `position ${pr.queue.position}` : pr.queue.state}`);
  if (unseen && unseen.length) lines.push(`New: ${unseen.map((e) => EVENT_LABELS[e] ?? e).join(', ')}`);
  return lines.join('\n');
}

export function buildRow(pr, ctx, extra) {
  const info = extra || {};
  const unseen = info.unseen ? info.unseen.slice() : [];
  const url = pr.url || '';
  const reasons = statusReasons(pr, ctx);
  if (info.unavailable) reasons.push('not accessible');
  return {
    prId: pr.id,
    url,
    checksUrl: url ? `${url}/checks` : '',
    filesUrl: url ? `${url}/files` : '',
    repo: pr.repo,
    repoShort: repoLabel(pr.repo, ctx.defaultOwner),
    number: pr.number,
    title: pr.title,
    author: pr.author,
    showAuthor: !sameLogin(pr.author, ctx.viewer),
    head: pr.head,
    base: pr.base,
    level: attentionLevel(pr, ctx),
    state: pr.state,
    isDraft: !!pr.isDraft,
    ci: ciState(pr),
    ciOptionalFailing: optionalFailingNames(pr),
    conflict: conflictState(pr),
    review: Object.assign(reviewFlags(pr), { approvals: approvals(pr) }),
    threads: { unresolved: threadsUnresolved(pr), unanswered: unanswered(pr, ctx) },
    queue: pr.queue ?? null,
    reasons,
    updatedAt: pr.updatedAt,
    group: info.group ?? null,
    muted: !!info.muted,
    unseen,
    tooltip: rowTooltip(pr, ctx, unseen),
  };
}

const byEndedDesc = (a, b) => (endedAt(b) ?? 0) - (endedAt(a) ?? 0);
const byUpdatedDesc = (a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? ''));

function isHidden(flags, pr) {
  const hidden = flags?.[pr.id]?.hidden;
  return !!hidden && Date.parse(pr.updatedAt ?? '') === hidden;
}

export function emptyStatus() {
  return {
    lastSync: null,
    refreshing: false,
    offlineSince: null,
    authMissing: false,
    rateLow: false,
    paused: false,
    lastError: null,
  };
}

function tooltipOf(counts, status, hasWatches) {
  const lines = [];
  if (!hasWatches) lines.push('No watches. Add one in settings.');
  else if (counts.total === 0) lines.push('No open pull requests');
  else lines.push(`${counts.action} need action · ${counts.waiting} waiting · ${counts.ready} ready`);
  if (status.authMissing) lines.push('GitHub CLI is not logged in. Run gh auth login.');
  if (status.offlineSince != null) lines.push(`Offline since ${formatClock(status.offlineSince)}`);
  if (status.paused) lines.push('Rate limit exhausted, refresh paused');
  else if (status.rateLow) lines.push('Rate limit low, refreshing less often');
  lines.push(status.lastSync != null ? `Updated ${formatClock(status.lastSync)}` : 'Not updated yet');
  return { main: 'PR Radar', sub: lines.join('\n') };
}

export function buildViewModel(input) {
  const {
    watches = [],
    sections: sectionInfo = {},
    snapshots = {},
    membership = {},
    flags = {},
    unseen = {},
    unavailable,
    groups: groupRules = [],
    blink = { mode: 'none', prIds: [] },
    status: statusIn,
    finishedHours = 24,
    draftsInBadge = false,
    ctx = {},
    now = Date.now(),
  } = input || {};
  const status = Object.assign(emptyStatus(), statusIn || {});
  const missing = unavailable instanceof Set ? unavailable : new Set(unavailable ?? []);
  const enabled = watches.filter((w) => w && w.enabled !== false);
  const sections = [];
  const badgePrs = new Map();
  const allOpen = new Map();

  for (const w of enabled) {
    const info = sectionInfo[w.id] || {};
    const members = Object.keys(membership[w.id] || {})
      .map((id) => snapshots[id])
      .filter((pr) => pr && !isHidden(flags, pr));
    const open = members.filter((pr) => pr.state === 'OPEN');
    const listed = open.filter((pr) => !pr.isDraft).sort((a, b) => compareForList(a, b, ctx));
    const drafts = open.filter((pr) => pr.isDraft).sort(byUpdatedDesc);
    const finished = members.filter((pr) => isWithinFinished(pr, now, finishedHours)).sort(byEndedDesc);
    const groupings = [
      assignGroups(listed, groupRules, ctx, ''),
      assignGroups(drafts, groupRules, ctx, 'drafts'),
      assignGroups(finished, groupRules, ctx, 'finished'),
    ];
    const groupOf = Object.assign({}, groupings[0].byPr, groupings[1].byPr, groupings[2].byPr);
    const toRow = (pr) =>
      buildRow(pr, ctx, {
        muted: flags[pr.id]?.muted,
        unseen: unseen[pr.id],
        unavailable: missing.has(pr.id),
        group: groupOf[pr.id],
      });
    const rows = listed.map(toRow);
    const counts = { total: open.length, action: 0, waiting: 0, ready: 0, drafts: drafts.length, finished: finished.length };
    for (const row of rows) {
      if (row.level === 'action' || row.level === 'waiting' || row.level === 'ready') counts[row.level] += 1;
    }
    for (const pr of open) {
      allOpen.set(pr.id, pr);
      if (w.inBadge !== false) badgePrs.set(pr.id, pr);
    }
    sections.push({
      watchId: w.id,
      name: w.name,
      error: info.error ?? null,
      warnings: (info.warnings ?? []).slice(),
      limitHit: !!info.limitHit,
      counts,
      rows,
      groups: groupings[0].groups
        .concat(groupings[1].groups, groupings[2].groups)
        .map((g) => ({ key: g.key, label: g.label, rule: g.rule, by: g.by, prIds: g.prIds.slice() })),
      drafts: drafts.map(toRow),
      finished: finished.map(toRow),
    });
  }

  const badge = badgeOf(Array.from(badgePrs.values()), ctx, { draftsInBadge });
  const anyInBadge = enabled.some((w) => w.inBadge !== false);
  const tallySource = anyInBadge ? badgePrs : allOpen;
  const tally = { total: tallySource.size, action: 0, waiting: 0, ready: 0 };
  for (const pr of tallySource.values()) {
    if (pr.isDraft && !draftsInBadge) continue;
    const level = attentionLevel(pr, ctx);
    if (tally[level] !== undefined) tally[level] += 1;
  }

  return {
    sections,
    badge,
    status,
    blink: { mode: blink.mode || 'none', prIds: (blink.prIds || []).slice() },
    tooltip: tooltipOf(tally, status, enabled.length > 0),
  };
}

export function trayStatus(viewModel) {
  const vm = viewModel || {};
  if ((vm.blink?.mode ?? 'none') !== 'none') return 'needsAttention';
  const status = vm.status || {};
  const sections = vm.sections || [];
  const problem = status.authMissing || status.offlineSince != null || sections.some((s) => s.error);
  const anything =
    (vm.badge?.count ?? 0) > 0 || sections.some((s) => (s.counts?.total ?? 0) > 0 || (s.counts?.finished ?? 0) > 0);
  return problem || anything ? 'active' : 'passive';
}

export function emptyViewModel() {
  return buildViewModel({ watches: [], status: emptyStatus() });
}
