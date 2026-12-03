import { ciState, isIgnoredAuthor, isReady, sameLogin } from '../model/derive.mjs';
import { EVENT_TYPES } from './presets.mjs';

const KNOWN_MERGEABLE = new Set(['MERGEABLE', 'CONFLICTING']);

const asSet = (value) => (value instanceof Set ? value : new Set(value ?? []));

function knownMergeable(pr, fallback = null) {
  if (KNOWN_MERGEABLE.has(pr?.mergeable)) return pr.mergeable;
  return pr?.lastKnownMergeable ?? fallback;
}

function readyWithKnownMergeable(pr, known, ctx) {
  if (!pr) return false;
  const view = KNOWN_MERGEABLE.has(pr.mergeable) || !known ? pr : Object.assign({}, pr, { mergeable: known });
  return isReady(view, ctx);
}

const ciOid = (pr) => pr?.ci?.oid ?? pr?.headOid ?? null;

function stateEvents(prId, prev, curr, ctx) {
  const events = [];
  const add = (type, data = {}) => events.push({ type, prId, data });
  const open = curr.state === 'OPEN';
  const prevCi = ciState(prev);
  const currCi = ciState(curr);
  const oidChanged = ciOid(prev) !== ciOid(curr);

  if (open && currCi === 'failing' && (prevCi !== 'failing' || oidChanged)) {
    add('ciFailed', { failing: (curr.ci?.failing ?? []).map((c) => c.name) });
  }
  if (open && currCi === 'passing' && (prevCi === 'pending' || prevCi === 'failing' || oidChanged)) {
    add('ciPassed');
  }

  const prevKnown = knownMergeable(prev);
  const currKnown = knownMergeable(curr, prevKnown);
  if (open && prevKnown === 'MERGEABLE' && currKnown === 'CONFLICTING') add('conflict');
  if (open && prevKnown === 'CONFLICTING' && currKnown === 'MERGEABLE') add('conflictResolved');

  if (!readyWithKnownMergeable(prev, prevKnown, ctx) && readyWithKnownMergeable(curr, currKnown, ctx)) {
    add('readyToMerge');
  }

  if (prev.state === 'OPEN' && curr.state === 'MERGED' && !sameLogin(curr.mergedBy, ctx.viewer)) {
    add('merged', { by: curr.mergedBy ?? null });
  }
  if (prev.state === 'OPEN' && curr.state === 'CLOSED') add('closed');
  if (open && prev.queue && !curr.queue) add('queueRemoved');
  if (open && prev.mergeState !== 'BEHIND' && curr.mergeState === 'BEHIND') add('behind');
  return events;
}

function commentItems(pr) {
  const items = [];
  for (const c of pr.comments ?? []) {
    if (c?.id != null) items.push({ id: c.id, author: c.author, isBot: !!c.isBot, at: c.createdAt, url: c.url });
  }
  for (const t of pr.threads?.items ?? []) {
    if (t?.lastCommentId != null) {
      items.push({ id: t.lastCommentId, author: t.lastAuthor, isBot: !!t.lastIsBot, at: t.lastAt, url: t.url });
    }
  }
  return items;
}

function itemEvents(prId, prev, curr, isSeen, markSeen, ctx) {
  const events = [];
  const baseline = !prev || prev.detailsAt == null;
  const decisionApproved = (prev?.reviewDecision ?? null) !== 'APPROVED' && curr.reviewDecision === 'APPROVED';

  for (const r of curr.reviews ?? []) {
    if (r?.id == null) continue;
    const key = `${prId}|review|${r.id}`;
    if (isSeen(key)) continue;
    markSeen(key);
    if (baseline || sameLogin(r.author, ctx.viewer)) continue;
    if (r.state === 'APPROVED') events.push({ type: 'approved', prId, data: { login: r.author, decisionApproved } });
    else if (r.state === 'CHANGES_REQUESTED') events.push({ type: 'changesRequested', prId, data: { login: r.author } });
  }

  const fresh = [];
  for (const item of commentItems(curr)) {
    const key = `${prId}|comment|${item.id}`;
    if (isSeen(key)) continue;
    markSeen(key);
    if (baseline || sameLogin(item.author, ctx.viewer) || isIgnoredAuthor(item.author, item.isBot, ctx)) continue;
    fresh.push(item);
  }
  if (fresh.length) {
    const chronological = fresh.slice().sort((a, b) => String(a.at ?? '').localeCompare(String(b.at ?? '')));
    const authors = [];
    for (const item of chronological) {
      if (!authors.some((a) => sameLogin(a, item.author))) authors.push(item.author);
    }
    const newest = chronological[chronological.length - 1];
    events.push({
      type: 'comment',
      prId,
      data: { authors, count: fresh.length, url: newest.url ?? curr.url ?? null },
    });
  }
  return events;
}

function membershipEvents(curr, isSeen, markSeen, membershipPrev, membershipCurr, baselinedWatches, ctx) {
  const events = [];
  const baselined = asSet(baselinedWatches);
  for (const watchId of Object.keys(membershipCurr ?? {})) {
    const before = asSet(membershipPrev?.[watchId]);
    for (const prId of asSet(membershipCurr[watchId])) {
      const key = `${prId}|member|${watchId}`;
      if (isSeen(key)) continue;
      markSeen(key);
      const pr = curr[prId];
      if (!baselined.has(watchId) || before.has(prId) || !pr) continue;
      if (pr.state !== 'OPEN' || sameLogin(pr.author, ctx.viewer)) continue;
      events.push({ type: 'newPr', prId, data: { watchId } });
    }
  }
  return events;
}

export function diffEvents({
  prev = {},
  curr = {},
  seen,
  membershipPrev = {},
  membershipCurr = {},
  baselinedWatches,
  freshStatus,
  freshDetails,
  ctx = {},
}) {
  const seenSet = asSet(seen);
  const statusSet = asSet(freshStatus);
  const detailsSet = asSet(freshDetails);
  const added = new Set();
  const seenAdd = [];
  const isSeen = (key) => seenSet.has(key) || added.has(key);
  const markSeen = (key) => {
    added.add(key);
    seenAdd.push(key);
  };

  const events = [];
  for (const prId of Object.keys(curr)) {
    const c = curr[prId];
    const p = prev?.[prId];
    if (!c) continue;
    if (p && statusSet.has(prId)) events.push(...stateEvents(prId, p, c, ctx));
    if (detailsSet.has(prId)) events.push(...itemEvents(prId, p, c, isSeen, markSeen, ctx));
  }
  events.push(...membershipEvents(curr, isSeen, markSeen, membershipPrev, membershipCurr, baselinedWatches, ctx));

  const order = Object.keys(curr);
  const typeRank = (t) => EVENT_TYPES.indexOf(t);
  events.sort((a, b) => order.indexOf(a.prId) - order.indexOf(b.prId) || typeRank(a.type) - typeRank(b.type));
  return { events, seenAdd };
}
