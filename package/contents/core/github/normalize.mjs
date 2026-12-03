import { detailsAlias } from './queries.mjs';

const FAILING_CONCLUSIONS = new Set(['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE']);

export const CI_VERSION = 2;

export const ciCurrent = (ci) => !!ci && ci.requiredKnown === true && ci.version === CI_VERSION;
const FAILING_STATUSES = new Set(['FAILURE', 'ERROR']);
const PENDING_STATUSES = new Set(['PENDING', 'EXPECTED']);

const nodesOf = (conn) => (Array.isArray(conn?.nodes) ? conn.nodes.filter(Boolean) : []);
const loginOf = (actor) => actor?.login ?? null;
const isBot = (actor) => actor?.__typename === 'Bot';

function mergeCounts(contexts) {
  const lists = [contexts?.checkRunCountsByState, contexts?.statusContextCountsByState];
  if (!lists.some(Array.isArray)) return null;
  const counts = {};
  for (const list of lists) {
    for (const entry of list ?? []) {
      if (entry?.state) counts[entry.state] = (counts[entry.state] ?? 0) + (entry.count ?? 0);
    }
  }
  return counts;
}

export function ciSignature(contexts) {
  const runs = contexts?.checkRunCountsByState;
  const statuses = contexts?.statusContextCountsByState;
  if (!Array.isArray(runs) && !Array.isArray(statuses)) return null;
  const part = (prefix, list) =>
    (Array.isArray(list) ? list : [])
      .filter((e) => e?.state && Number(e.count) > 0)
      .map((e) => `${prefix}${e.state}=${Number(e.count)}`)
      .sort();
  return part('c:', runs).concat(part('s:', statuses)).join(',');
}

function contextInfo(n) {
  if (n.__typename === 'CheckRun') {
    const pending = n.status !== 'COMPLETED';
    return {
      key: `c:${n.name ?? ''}`,
      stamp: n.startedAt || n.completedAt || (pending ? '￿' : ''),
      name: n.name ?? '',
      url: n.detailsUrl ?? null,
      required: n.isRequired === true,
      failing: FAILING_CONCLUSIONS.has(n.conclusion),
      pending,
    };
  }
  if (n.__typename === 'StatusContext') {
    return {
      key: `s:${n.context ?? ''}`,
      stamp: '',
      name: n.context ?? '',
      url: n.targetUrl ?? null,
      required: n.isRequired === true,
      failing: FAILING_STATUSES.has(n.state),
      pending: PENDING_STATUSES.has(n.state),
    };
  }
  return null;
}

function latestContexts(contexts) {
  const byKey = new Map();
  for (const n of nodesOf(contexts)) {
    const c = contextInfo(n);
    if (!c) continue;
    const prev = byKey.get(c.key);
    if (!prev || c.stamp >= prev.stamp) byKey.set(c.key, c);
  }
  return Array.from(byKey.values());
}

function requiredCi(contexts) {
  const failing = [];
  const optionalFailing = [];
  let requiredCount = 0;
  let pending = false;
  for (const c of latestContexts(contexts)) {
    if (c.failing) (c.required ? failing : optionalFailing).push({ name: c.name, url: c.url });
    if (!c.required) continue;
    requiredCount += 1;
    if (!c.failing && c.pending) pending = true;
  }
  let state = null;
  if (failing.length) state = 'FAILURE';
  else if (pending) state = 'PENDING';
  else if (requiredCount > 0) state = 'SUCCESS';
  return { state, failing, optionalFailing, requiredCount };
}

function statusCi(prevCi, oid, rollup) {
  const sameOid = !!prevCi && prevCi.oid != null && prevCi.oid === oid;
  const base = {
    rollupState: rollup?.state ?? null,
    sig: rollup ? ciSignature(rollup.contexts) : null,
    oid,
    counts: rollup ? (mergeCounts(rollup.contexts) ?? (sameOid ? (prevCi.counts ?? null) : null)) : null,
  };
  if (!rollup) {
    return Object.assign(base, { state: null, failing: [], optionalFailing: [], requiredCount: 0, requiredKnown: true, version: CI_VERSION });
  }
  if (!sameOid) {
    return Object.assign(base, { state: 'PENDING', failing: [], optionalFailing: [], requiredCount: 0, requiredKnown: false, version: CI_VERSION });
  }
  const unchanged = prevCi.sig === base.sig && prevCi.rollupState === base.rollupState;
  return Object.assign(base, {
    state: prevCi.state ?? null,
    failing: prevCi.failing ?? [],
    optionalFailing: prevCi.optionalFailing ?? [],
    requiredCount: prevCi.requiredCount ?? 0,
    // A snapshot saved before required checks were tracked keeps a non-boolean requiredKnown until its first details.
    requiredKnown: typeof prevCi.requiredKnown === 'boolean' ? prevCi.requiredKnown && unchanged : prevCi.requiredKnown,
    version: prevCi.version,
  });
}

function requestedOf(conn) {
  const out = [];
  for (const n of nodesOf(conn)) {
    const r = n.requestedReviewer;
    if (!r) continue;
    if (r.login) out.push(r.login);
    else if (r.slug) out.push(r.organization?.login ? `team:${r.organization.login}/${r.slug}` : `team:${r.slug}`);
  }
  return out;
}

export function fromStatusNode(node, prev, now) {
  if (!node?.id) return null;
  const commit = nodesOf(node.commits)[0]?.commit ?? null;
  const oid = commit?.oid ?? node.headRefOid ?? null;
  const mergeable = node.mergeable ?? 'UNKNOWN';
  const lastKnownMergeable =
    mergeable === 'MERGEABLE' || mergeable === 'CONFLICTING' ? mergeable : (prev?.lastKnownMergeable ?? null);
  return {
    id: node.id,
    repo: node.repository?.nameWithOwner ?? prev?.repo ?? '',
    number: node.number,
    title: node.title ?? '',
    url: node.url ?? '',
    author: loginOf(node.author),
    state: node.state,
    isDraft: Boolean(node.isDraft),
    createdAt: node.createdAt ?? null,
    updatedAt: node.updatedAt ?? null,
    mergedAt: node.mergedAt ?? null,
    closedAt: node.closedAt ?? null,
    mergedBy: loginOf(node.mergedBy),
    base: node.baseRefName ?? null,
    head: node.headRefName ?? null,
    headOid: node.headRefOid ?? null,
    mergeable,
    lastKnownMergeable,
    mergeState: prev?.mergeState ?? null,
    mergeStateAt: prev?.mergeStateAt ?? null,
    reviewDecision: node.reviewDecision ?? null,
    ci: statusCi(prev?.ci ?? null, oid, commit?.statusCheckRollup ?? null),
    reviews: prev?.reviews ?? [],
    requested: prev?.requested ?? [],
    threads: prev?.threads ?? { total: 0, items: [] },
    comments: prev?.comments ?? [],
    labels: prev?.labels ?? [],
    queue: node.mergeQueueEntry ? { state: node.mergeQueueEntry.state, position: node.mergeQueueEntry.position ?? null } : null,
    fetchedAt: now,
    detailsAt: prev?.detailsAt ?? null,
  };
}

export function detailsNodes(data, count) {
  if (!data || typeof data !== 'object') return null;
  const out = [];
  for (let i = 0; i < count; i++) out.push(data[detailsAlias(i)] ?? null);
  return out;
}

export function withDetails(snapshot, node, now) {
  const next = Object.assign({}, snapshot, { ci: Object.assign({}, snapshot.ci) });
  if (node?.mergeStateStatus !== undefined) {
    next.mergeState = node.mergeStateStatus ?? null;
    next.mergeStateAt = now;
  }
  next.labels = nodesOf(node?.labels).map((l) => l.name);
  next.requested = requestedOf(node?.reviewRequests);
  next.reviews = nodesOf(node?.latestOpinionatedReviews).map((r) => ({
    id: r.id,
    author: loginOf(r.author),
    state: r.state,
    submittedAt: r.submittedAt ?? null,
  }));
  next.threads = {
    total: node?.reviewThreads?.totalCount ?? nodesOf(node?.reviewThreads).length,
    items: nodesOf(node?.reviewThreads).map((t) => {
      const last = nodesOf(t.comments)[0] ?? null;
      return {
        id: t.id,
        path: t.path ?? null,
        isResolved: Boolean(t.isResolved),
        isOutdated: Boolean(t.isOutdated),
        lastCommentId: last?.id ?? null,
        lastAuthor: loginOf(last?.author),
        lastIsBot: isBot(last?.author),
        lastAt: last?.createdAt ?? null,
        url: last?.url ?? null,
      };
    }),
  };
  next.comments = nodesOf(node?.comments).map((c) => ({
    id: c.id,
    author: loginOf(c.author),
    isBot: isBot(c.author),
    createdAt: c.createdAt ?? null,
    url: c.url ?? null,
  }));
  const commit = nodesOf(node?.commits)[0]?.commit;
  if (commit) {
    const rollup = commit.statusCheckRollup ?? null;
    const required = rollup ? requiredCi(rollup.contexts) : { state: null, failing: [], optionalFailing: [], requiredCount: 0 };
    next.ci = {
      state: required.state,
      rollupState: rollup?.state ?? null,
      sig: rollup ? (ciSignature(rollup.contexts) ?? snapshot.ci?.sig ?? null) : null,
      oid: commit.oid ?? snapshot.ci?.oid ?? null,
      counts: rollup ? mergeCounts(rollup.contexts) : null,
      failing: required.failing,
      optionalFailing: required.optionalFailing,
      requiredCount: required.requiredCount,
      requiredKnown: true,
      version: CI_VERSION,
    };
  }
  next.detailsAt = now;
  return next;
}

export function withMergeState(snapshot, node, now) {
  return Object.assign({}, snapshot, { mergeState: node?.mergeStateStatus ?? null, mergeStateAt: now });
}
