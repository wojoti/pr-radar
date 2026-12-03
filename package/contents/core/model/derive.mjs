const FAILING = new Set(['FAILURE', 'ERROR']);
const PENDING = new Set(['PENDING', 'EXPECTED']);
const READY_MERGE_STATES = new Set(['CLEAN', 'HAS_HOOKS', 'UNSTABLE']);
const LEVEL_RANK = { action: 3, waiting: 2, ready: 1 };

export const sameLogin = (a, b) => String(a ?? '').toLowerCase() === String(b ?? '').toLowerCase();

export function isIgnoredAuthor(login, isBot, ctx = {}) {
  if (isBot) return true;
  return (ctx.ignoredAuthors ?? []).some((x) => sameLogin(x, login));
}

export function ciState(pr) {
  const s = pr?.ci?.state ?? null;
  if (FAILING.has(s)) return 'failing';
  if (PENDING.has(s)) return 'pending';
  if (s === 'SUCCESS') return 'passing';
  return 'none';
}

export function conflictState(pr) {
  if (pr?.mergeable === 'CONFLICTING') return 'yes';
  if (pr?.mergeable === 'MERGEABLE') return 'no';
  return 'unknown';
}

const reviewersWith = (pr, state) => (pr?.reviews ?? []).filter((r) => r.state === state).map((r) => r.author);

export const approvedBy = (pr) => reviewersWith(pr, 'APPROVED');
export const changesBy = (pr) => reviewersWith(pr, 'CHANGES_REQUESTED');
export const approvals = (pr) => approvedBy(pr).length;

export function reviewFlags(pr) {
  const decision = pr?.reviewDecision ?? null;
  const approvedCount = approvedBy(pr).length;
  const changesCount = changesBy(pr).length;
  return {
    approved: decision === 'APPROVED' || (decision === null && approvedCount > 0 && changesCount === 0),
    changes: decision === 'CHANGES_REQUESTED' || (decision === null && changesCount > 0),
    required: decision === 'REVIEW_REQUIRED',
    none: (pr?.reviews ?? []).length === 0,
  };
}

const openThreads = (pr) => (pr?.threads?.items ?? []).filter((t) => !t.isResolved && !t.isOutdated);

export const threadsUnresolved = (pr) => openThreads(pr).length;

export function unanswered(pr, ctx = {}) {
  return openThreads(pr).filter(
    (t) => t.lastAuthor && !sameLogin(t.lastAuthor, ctx.viewer) && !isIgnoredAuthor(t.lastAuthor, t.lastIsBot, ctx),
  ).length;
}

export function isReady(pr, ctx = {}) {
  if (pr?.state !== 'OPEN' || pr.isDraft) return false;
  if (conflictState(pr) !== 'no') return false;
  const ci = ciState(pr);
  if (ci !== 'passing' && ci !== 'none') return false;
  const flags = reviewFlags(pr);
  if (!(flags.approved || ((pr.reviewDecision ?? null) === null && !flags.changes))) return false;
  if (threadsUnresolved(pr) > 0) return false;
  const ms = pr.mergeState ?? null;
  return ms === null || ms === 'UNKNOWN' || READY_MERGE_STATES.has(ms);
}

export function attentionLevel(pr, ctx = {}) {
  if (pr?.state !== 'OPEN') return 'finished';
  if (
    ciState(pr) === 'failing' ||
    conflictState(pr) === 'yes' ||
    reviewFlags(pr).changes ||
    unanswered(pr, ctx) > 0 ||
    pr.mergeState === 'BEHIND'
  ) {
    return 'action';
  }
  return isReady(pr, ctx) ? 'ready' : 'waiting';
}

const listWithMore = (items, max = 3) =>
  items.length > max ? `${items.slice(0, max).join(', ')} (+${items.length - max})` : items.join(', ');

export function statusReasons(pr, ctx = {}) {
  const level = attentionLevel(pr, ctx);
  const reasons = [];
  if (level === 'action') {
    if (ciState(pr) === 'failing') {
      const names = (pr.ci?.failing ?? []).map((c) => c.name);
      reasons.push(names.length ? `CI: ${listWithMore(names)}` : 'CI failed');
    }
    if (conflictState(pr) === 'yes') reasons.push(`conflict with ${pr.base}`);
    if (reviewFlags(pr).changes) {
      const who = changesBy(pr);
      reasons.push(who.length ? `changes: ${listWithMore(who)}` : 'changes requested');
    }
    const waitingOnMe = unanswered(pr, ctx);
    if (waitingOnMe > 0) reasons.push(`${waitingOnMe} ${waitingOnMe === 1 ? 'thread waits' : 'threads wait'} on you`);
    if (pr.mergeState === 'BEHIND') reasons.push('branch out of date');
  } else if (level === 'ready') {
    reasons.push('ready to merge');
  }
  return reasons;
}

export function badge(prs, ctx = {}, { draftsInBadge = false } = {}) {
  let count = 0;
  let worst = null;
  for (const pr of prs) {
    if (pr?.state !== 'OPEN') continue;
    if (pr.isDraft && !draftsInBadge) continue;
    const level = attentionLevel(pr, ctx);
    if (level === 'action') count += 1;
    if (worst === null || LEVEL_RANK[level] > LEVEL_RANK[worst]) worst = level;
  }
  return { count, worst };
}

export function compareForList(a, b, ctx = {}) {
  const rank = (pr) => (pr.isDraft ? 0 : LEVEL_RANK[attentionLevel(pr, ctx)] ?? -1);
  const diff = rank(b) - rank(a);
  if (diff !== 0) return diff;
  return String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? ''));
}
