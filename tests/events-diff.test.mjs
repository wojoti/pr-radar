import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffEvents } from '../package/contents/core/events/diff.mjs';

const CTX = { viewer: 'me', ignoredAuthors: ['carol'], now: 0, defaultOwner: 'acme', aliases: {} };

function makePr(o = {}) {
  const repo = o.repo ?? 'acme/api';
  const number = o.number ?? 1;
  const headOid = o.headOid ?? 'oid1';
  return {
    id: `${repo}#${number}`,
    repo,
    number,
    title: `Change ${number}`,
    url: `https://github.com/${repo}/pull/${number}`,
    author: 'me',
    state: 'OPEN',
    isDraft: false,
    createdAt: '2026-12-01T08:00:00Z',
    updatedAt: '2026-12-01T08:00:00Z',
    mergedAt: null,
    closedAt: null,
    mergedBy: null,
    base: 'main',
    head: `feature-${number}`,
    headOid,
    mergeable: 'MERGEABLE',
    lastKnownMergeable: 'MERGEABLE',
    mergeState: null,
    mergeStateAt: null,
    reviewDecision: null,
    ci: { state: 'PENDING', oid: headOid, counts: null, failing: [] },
    reviews: [],
    requested: [],
    threads: { total: 0, items: [] },
    comments: [],
    labels: [],
    queue: null,
    fetchedAt: 1,
    detailsAt: 1,
    ...o,
  };
}

const ci = (state, oid = 'oid1', failing = []) => ({ state, oid, counts: null, failing: failing.map((name) => ({ name, url: `https://ci/${name}` })) });
const review = (id, author, state, at = '2026-12-01T09:00:00Z') => ({ id, author, state, submittedAt: at });
const comment = (id, author, at, isBot = false) => ({ id, author, isBot, createdAt: at, url: `https://github.com/acme/api/pull/1#${id}` });
const thread = (id, lastCommentId, lastAuthor, lastAt, extra = {}) => ({
  id, path: 'src/a.php', isResolved: false, isOutdated: false, lastCommentId, lastAuthor, lastIsBot: false, lastAt,
  url: `https://github.com/acme/api/pull/1#${lastCommentId}`, ...extra,
});

function session() {
  return { prev: {}, seen: new Set(), membership: {}, baselined: new Set() };
}

function cycle(s, prs, opts = {}) {
  const curr = {};
  for (const pr of prs) curr[pr.id] = pr;
  const ids = Object.keys(curr);
  const membershipCurr = opts.membership ?? s.membership;
  const result = diffEvents({
    prev: s.prev,
    curr,
    seen: s.seen,
    membershipPrev: s.membership,
    membershipCurr,
    baselinedWatches: s.baselined,
    freshStatus: new Set(opts.freshStatus ?? ids),
    freshDetails: new Set(opts.freshDetails ?? ids),
    ctx: opts.ctx ?? CTX,
  });
  for (const key of result.seenAdd) s.seen.add(key);
  s.prev = { ...s.prev, ...curr };
  s.membership = membershipCurr;
  for (const w of Object.keys(membershipCurr)) s.baselined.add(w);
  return result;
}

const types = (result) => result.events.map((e) => e.type);

test('first snapshot of a PR is a baseline: no state events, existing items marked seen', () => {
  const s = session();
  const pr = makePr({
    ci: ci('FAILURE', 'oid1', ['phpunit']),
    mergeable: 'CONFLICTING',
    lastKnownMergeable: 'CONFLICTING',
    reviews: [review('R1', 'alice', 'APPROVED')],
    comments: [comment('C1', 'bob', '2026-12-01T09:00:00Z')],
    threads: { total: 1, items: [thread('T1', 'TC1', 'carol', '2026-12-01T09:00:00Z')] },
  });
  const r = cycle(s, [pr]);
  assert.deepEqual(r.events, []);
  assert.deepEqual(new Set(r.seenAdd), new Set([`${pr.id}|review|R1`, `${pr.id}|comment|C1`, `${pr.id}|comment|TC1`]));
  assert.deepEqual(cycle(s, [pr]).events, []);
});

test('items are baselined when details arrive for the first time', () => {
  const s = session();
  cycle(s, [makePr({ detailsAt: null })], { freshDetails: [] });
  const withDetails = makePr({ reviews: [review('R1', 'alice', 'CHANGES_REQUESTED')], comments: [comment('C1', 'bob', '2026-12-01T09:00:00Z')] });
  const r = cycle(s, [withDetails]);
  assert.deepEqual(r.events, []);
  assert.equal(r.seenAdd.length, 2);
});

test('ciFailed: transition to failing and failing on a new oid', () => {
  const s = session();
  cycle(s, [makePr({ ci: ci('SUCCESS') })]);
  assert.deepEqual(types(cycle(s, [makePr({ ci: ci('PENDING') })])), []);
  const failed = cycle(s, [makePr({ ci: ci('FAILURE', 'oid1', ['phpunit', 'psalm']) })]);
  assert.deepEqual(failed.events, [{ type: 'ciFailed', prId: 'acme/api#1', data: { failing: ['phpunit', 'psalm'] } }]);
  assert.deepEqual(types(cycle(s, [makePr({ ci: ci('ERROR', 'oid1', ['phpunit']) })])), []);
  assert.deepEqual(types(cycle(s, [makePr({ headOid: 'oid2', ci: ci('FAILURE', 'oid2', ['psalm']) })])), ['ciFailed']);
  assert.deepEqual(types(cycle(s, [makePr({ headOid: 'oid2', ci: ci('FAILURE', 'oid2', ['psalm']) })])), []);
});

test('ciPassed: from pending or failing, or on a new oid; not repeated for the same oid', () => {
  const pr = (o) => makePr({ reviewDecision: 'REVIEW_REQUIRED', ...o });
  const s = session();
  cycle(s, [pr({ ci: ci('PENDING') })]);
  assert.deepEqual(types(cycle(s, [pr({ ci: ci('SUCCESS') })])), ['ciPassed']);
  assert.deepEqual(types(cycle(s, [pr({ ci: ci('SUCCESS') })])), []);
  assert.deepEqual(types(cycle(s, [pr({ headOid: 'oid2', ci: ci('SUCCESS', 'oid2') })])), ['ciPassed']);
  cycle(s, [pr({ headOid: 'oid2', ci: ci('FAILURE', 'oid2', ['lint']) })]);
  assert.deepEqual(types(cycle(s, [pr({ headOid: 'oid2', ci: ci('SUCCESS', 'oid2') })])), ['ciPassed']);

  const t = session();
  cycle(t, [pr({ ci: ci(null) })]);
  assert.deepEqual(types(cycle(t, [pr({ ci: ci('SUCCESS') })])), []);
});

test('CI events are not raised for PRs that are no longer open', () => {
  const s = session();
  cycle(s, [makePr({ ci: ci('PENDING') })]);
  const merged = cycle(s, [makePr({ state: 'MERGED', mergedBy: 'bob', ci: ci('FAILURE', 'oid1', ['x']) })]);
  assert.deepEqual(types(merged), ['merged']);
});

test('conflict and conflictResolved follow lastKnownMergeable; UNKNOWN never looks like a change', () => {
  const s = session();
  cycle(s, [makePr()]);
  assert.deepEqual(types(cycle(s, [makePr({ mergeable: 'UNKNOWN', lastKnownMergeable: 'MERGEABLE' })])), []);
  assert.deepEqual(types(cycle(s, [makePr({ mergeable: 'CONFLICTING', lastKnownMergeable: 'CONFLICTING' })])), ['conflict']);
  assert.deepEqual(types(cycle(s, [makePr({ mergeable: 'UNKNOWN', lastKnownMergeable: 'CONFLICTING' })])), []);
  assert.deepEqual(types(cycle(s, [makePr({ mergeable: 'CONFLICTING', lastKnownMergeable: 'CONFLICTING' })])), []);
  assert.deepEqual(types(cycle(s, [makePr({ mergeable: 'MERGEABLE', lastKnownMergeable: 'MERGEABLE' })])), ['conflictResolved']);

  const t = session();
  cycle(t, [makePr()]);
  assert.deepEqual(types(cycle(t, [makePr({ mergeable: 'UNKNOWN', lastKnownMergeable: null })])), []);
  assert.deepEqual(types(cycle(t, [makePr({ mergeable: 'MERGEABLE', lastKnownMergeable: 'MERGEABLE' })])), []);
});

test('readyToMerge on false to true, not repeated across an UNKNOWN mergeable flap', () => {
  const s = session();
  const approved = { reviewDecision: 'APPROVED', reviews: [review('R1', 'alice', 'APPROVED')] };
  cycle(s, [makePr({ ...approved, ci: ci('PENDING') })]);
  assert.deepEqual(types(cycle(s, [makePr({ ...approved, ci: ci('SUCCESS') })])), ['readyToMerge', 'ciPassed']);
  assert.deepEqual(types(cycle(s, [makePr({ ...approved, ci: ci('SUCCESS'), mergeable: 'UNKNOWN', lastKnownMergeable: 'MERGEABLE' })])), []);
  assert.deepEqual(types(cycle(s, [makePr({ ...approved, ci: ci('SUCCESS') })])), []);
  cycle(s, [makePr({ ...approved, ci: ci('SUCCESS'), threads: { total: 1, items: [thread('T1', 'TC1', 'me', '2026-12-01T10:00:00Z')] } })]);
  assert.deepEqual(types(cycle(s, [makePr({ ...approved, ci: ci('SUCCESS'), threads: { total: 1, items: [thread('T1', 'TC1', 'me', '2026-12-01T10:00:00Z', { isResolved: true })] } })])), ['readyToMerge']);
});

test('draft marked ready for review gives readyToMerge', () => {
  const s = session();
  cycle(s, [makePr({ isDraft: true, ci: ci('SUCCESS') })]);
  assert.deepEqual(types(cycle(s, [makePr({ isDraft: false, ci: ci('SUCCESS') })])), ['readyToMerge']);
});

test('merged by someone else notifies, merged by the viewer does not; closed always does', () => {
  const s = session();
  const a = makePr({ number: 1 });
  const b = makePr({ number: 2 });
  const c = makePr({ number: 3 });
  cycle(s, [a, b, c]);
  const r = cycle(s, [
    { ...a, state: 'MERGED', mergedBy: 'bob' },
    { ...b, state: 'MERGED', mergedBy: 'ME' },
    { ...c, state: 'CLOSED' },
  ]);
  assert.deepEqual(r.events, [
    { type: 'merged', prId: a.id, data: { by: 'bob' } },
    { type: 'closed', prId: c.id, data: {} },
  ]);
  assert.deepEqual(cycle(s, [{ ...a, state: 'MERGED', mergedBy: 'bob' }]).events, []);
});

test('queueRemoved only while the PR stays open', () => {
  const s = session();
  const a = makePr({ number: 1, queue: { state: 'QUEUED', position: 2 } });
  const b = makePr({ number: 2, queue: { state: 'QUEUED', position: 3 } });
  cycle(s, [a, b]);
  const r = cycle(s, [{ ...a, queue: null }, { ...b, queue: null, state: 'MERGED', mergedBy: 'github-merge-queue' }]);
  assert.deepEqual(r.events.map((e) => [e.prId, e.type]), [[a.id, 'queueRemoved'], [b.id, 'merged']]);
});

test('behind when mergeState becomes BEHIND', () => {
  const s = session();
  cycle(s, [makePr({ mergeState: 'CLEAN' })]);
  assert.deepEqual(types(cycle(s, [makePr({ mergeState: 'BEHIND' })])), ['behind']);
  assert.deepEqual(types(cycle(s, [makePr({ mergeState: 'BEHIND' })])), []);
});

test('reviews: approvals and change requests from others, own reviews ignored, no duplicates', () => {
  const s = session();
  cycle(s, [makePr({ reviewDecision: 'REVIEW_REQUIRED' })]);
  const r = cycle(s, [makePr({
    reviewDecision: 'APPROVED',
    reviews: [review('R1', 'alice', 'APPROVED'), review('R2', 'me', 'APPROVED'), review('R3', 'bob', 'COMMENTED')],
  })]);
  assert.deepEqual(r.events, [{ type: 'approved', prId: 'acme/api#1', data: { login: 'alice', decisionApproved: true } }]);
  assert.equal(r.seenAdd.length, 3);
  const again = cycle(s, [makePr({ reviewDecision: 'APPROVED', reviews: [review('R1', 'alice', 'APPROVED'), review('R2', 'me', 'APPROVED')] })]);
  assert.deepEqual(again.events, []);
  const changes = cycle(s, [makePr({
    reviewDecision: 'CHANGES_REQUESTED',
    reviews: [review('R1', 'alice', 'APPROVED'), review('R4', 'bob', 'CHANGES_REQUESTED')],
  })]);
  assert.deepEqual(changes.events, [{ type: 'changesRequested', prId: 'acme/api#1', data: { login: 'bob' } }]);
  const second = cycle(s, [makePr({
    reviewDecision: 'APPROVED',
    reviews: [review('R1', 'alice', 'APPROVED'), review('R5', 'bob', 'APPROVED')],
  })]);
  assert.deepEqual(second.events, [{ type: 'approved', prId: 'acme/api#1', data: { login: 'bob', decisionApproved: true } }]);
  const third = cycle(s, [makePr({
    reviewDecision: 'APPROVED',
    reviews: [review('R1', 'alice', 'APPROVED'), review('R5', 'bob', 'APPROVED'), review('R6', 'carol', 'APPROVED')],
  })]);
  assert.deepEqual(third.events, [{ type: 'approved', prId: 'acme/api#1', data: { login: 'carol', decisionApproved: false } }]);
});

test('comments: grouped per PR with authors and count; own, bot and ignored authors skipped', () => {
  const s = session();
  cycle(s, [makePr({ threads: { total: 1, items: [thread('T1', 'TC1', 'me', '2026-12-01T09:00:00Z')] } })]);
  const r = cycle(s, [makePr({
    comments: [
      comment('C1', 'bob', '2026-12-01T10:05:00Z'),
      comment('C2', 'me', '2026-12-01T10:06:00Z'),
      comment('C3', 'ci-bot', '2026-12-01T10:07:00Z', true),
      comment('C4', 'Carol', '2026-12-01T10:08:00Z'),
      comment('C5', 'bob', '2026-12-01T10:09:00Z'),
    ],
    threads: { total: 2, items: [
      thread('T1', 'TC2', 'alice', '2026-12-01T10:00:00Z'),
      thread('T2', 'TC3', 'scanner', '2026-12-01T10:10:00Z', { lastIsBot: true }),
    ] },
  })]);
  assert.deepEqual(r.events, [{
    type: 'comment',
    prId: 'acme/api#1',
    data: { authors: ['alice', 'bob'], count: 3, url: 'https://github.com/acme/api/pull/1#C5' },
  }]);
  assert.equal(r.seenAdd.length, 7);
});

test('a reply by the viewer in a thread gives no event', () => {
  const s = session();
  cycle(s, [makePr({ threads: { total: 1, items: [thread('T1', 'TC1', 'alice', '2026-12-01T10:00:00Z')] } })]);
  assert.deepEqual(cycle(s, [makePr({ threads: { total: 1, items: [thread('T1', 'TC2', 'me', '2026-12-01T10:05:00Z')] } })]).events, []);
});

test('ctx.ignoredAuthors is respected even when the author is not a bot', () => {
  const s = session();
  cycle(s, [makePr()]);
  const r = cycle(s, [makePr({ comments: [comment('C1', 'alice', '2026-12-01T10:00:00Z')] })], { ctx: { ...CTX, ignoredAuthors: ['ALICE'] } });
  assert.deepEqual(r.events, []);
  assert.deepEqual(r.seenAdd, ['acme/api#1|comment|C1']);
});

test('item events only for PRs with fresh details; nothing is marked seen otherwise', () => {
  const s = session();
  cycle(s, [makePr()]);
  const withReview = makePr({ reviews: [review('R1', 'alice', 'APPROVED')] });
  const stale = cycle(s, [withReview], { freshDetails: [] });
  assert.deepEqual(stale, { events: [], seenAdd: [] });
  assert.deepEqual(types(cycle(s, [withReview])), ['approved']);
});

test('state events only for PRs with a fresh status', () => {
  const s = session();
  cycle(s, [makePr({ ci: ci('PENDING') })]);
  assert.deepEqual(types(cycle(s, [makePr({ ci: ci('FAILURE', 'oid1', ['x']) })], { freshStatus: [] })), []);
  const t = session();
  cycle(t, [makePr({ ci: ci('PENDING') })]);
  assert.deepEqual(types(cycle(t, [makePr({ ci: ci('FAILURE', 'oid1', ['x']) })])), ['ciFailed']);
});

test('newPr: watch baseline without events, then only PRs entering the watch for the first time', () => {
  const s = session();
  const a = makePr({ number: 1, author: 'alice' });
  const b = makePr({ number: 2, author: 'bob' });
  const c = makePr({ number: 3, author: 'carol' });
  const mine = makePr({ number: 4, author: 'me' });
  const base = cycle(s, [a], { membership: { team: new Set([a.id]) } });
  assert.deepEqual(base.events, []);
  assert.deepEqual(base.seenAdd, [`${a.id}|member|team`]);

  const r = cycle(s, [a, b, mine], { membership: { team: new Set([a.id, b.id, mine.id]) } });
  assert.deepEqual(r.events, [{ type: 'newPr', prId: b.id, data: { watchId: 'team' } }]);

  cycle(s, [a, b, mine], { membership: { team: new Set([a.id]) } });
  assert.deepEqual(cycle(s, [a, b, mine], { membership: { team: new Set([a.id, b.id]) } }).events, []);

  const twoWatches = cycle(s, [a, b, c], { membership: { team: new Set([a.id, b.id, c.id]), reviews: new Set([c.id]) } });
  assert.deepEqual(twoWatches.events, [{ type: 'newPr', prId: c.id, data: { watchId: 'team' } }]);
  const d = makePr({ number: 5, author: 'alice' });
  const both = cycle(s, [a, b, c, d], { membership: { team: new Set([a.id, b.id, c.id, d.id]), reviews: new Set([c.id, d.id]) } });
  assert.deepEqual(both.events.map((e) => e.data.watchId).sort(), ['reviews', 'team']);
});

test('newPr is not raised for PRs that are already finished', () => {
  const s = session();
  cycle(s, [], { membership: { team: new Set() } });
  const done = makePr({ number: 7, author: 'alice', state: 'MERGED', mergedBy: 'alice' });
  assert.deepEqual(cycle(s, [done], { membership: { team: new Set([done.id]) } }).events, []);
});

test('restart: state restored from storage gives no duplicate events', () => {
  const s = session();
  const a = makePr({ number: 1, ci: ci('PENDING') });
  const b = makePr({ number: 2, author: 'alice' });
  cycle(s, [a, b], { membership: { mine: new Set([a.id]), team: new Set([b.id]) } });
  const changedA = { ...a, ci: ci('FAILURE', 'oid1', ['phpunit']), reviews: [review('R1', 'bob', 'CHANGES_REQUESTED')], comments: [comment('C1', 'bob', '2026-12-01T10:00:00Z')] };
  const c = makePr({ number: 3, author: 'bob' });
  const live = cycle(s, [changedA, b, c], { membership: { mine: new Set([a.id]), team: new Set([b.id, c.id]) } });
  assert.deepEqual(types(live).sort(), ['changesRequested', 'ciFailed', 'comment', 'newPr']);

  const stored = JSON.parse(JSON.stringify({
    prev: s.prev,
    seen: [...s.seen],
    membership: { mine: [...s.membership.mine], team: [...s.membership.team] },
    baselined: [...s.baselined],
  }));
  const restored = {
    prev: stored.prev,
    seen: new Set(stored.seen),
    membership: { mine: new Set(stored.membership.mine), team: new Set(stored.membership.team) },
    baselined: new Set(stored.baselined),
  };
  const fetched = JSON.parse(JSON.stringify([changedA, b, c]));
  assert.deepEqual(cycle(restored, fetched, { membership: { mine: new Set([a.id]), team: new Set([b.id, c.id]) } }), { events: [], seenAdd: [] });

  const duringDowntime = { ...fetched[0], state: 'MERGED', mergedBy: 'alice' };
  const after = cycle(restored, [duringDowntime, fetched[1], fetched[2]], { membership: { mine: new Set(), team: new Set([b.id, c.id]) } });
  assert.deepEqual(after.events, [{ type: 'merged', prId: a.id, data: { by: 'alice' } }]);
});

test('events are ordered per PR by importance', () => {
  const s = session();
  const approvedSetup = { reviewDecision: null, reviews: [] };
  cycle(s, [makePr({ ...approvedSetup, ci: ci('PENDING') })]);
  const r = cycle(s, [makePr({
    ci: ci('SUCCESS'),
    reviewDecision: 'APPROVED',
    reviews: [review('R1', 'alice', 'APPROVED')],
    comments: [comment('C1', 'alice', '2026-12-01T10:00:00Z')],
  })]);
  assert.deepEqual(types(r), ['comment', 'approved', 'readyToMerge', 'ciPassed']);
});

test('diffEvents accepts arrays in place of sets', () => {
  const r = diffEvents({
    prev: { x: makePr({ ci: ci('PENDING') }) },
    curr: { x: makePr({ ci: ci('FAILURE', 'oid1', ['a']) }) },
    seen: [],
    membershipPrev: { w: [] },
    membershipCurr: { w: ['x'] },
    baselinedWatches: ['w'],
    freshStatus: ['x'],
    freshDetails: ['x'],
    ctx: CTX,
  });
  assert.deepEqual(r.events.map((e) => e.type), ['ciFailed']);
  assert.deepEqual(r.seenAdd, ['x|member|w']);
});
