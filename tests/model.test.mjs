import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../package/contents/core/model/derive.mjs';

const ctx = { viewer: 'me', ignoredAuthors: ['dependabot'], now: 0 };
const pr = (over = {}) => ({
  id: 'p1', repo: 'acme/app', number: 1, state: 'OPEN', isDraft: false, base: 'main',
  mergeable: 'MERGEABLE', mergeState: 'CLEAN', reviewDecision: 'APPROVED',
  ci: { state: 'SUCCESS', failing: [] }, reviews: [{ id: 'r', author: 'alice', state: 'APPROVED' }],
  threads: { total: 0, items: [] }, updatedAt: '2026-01-01T00:00:00Z', ...over,
});
const thread = (over = {}) => ({ id: 't', isResolved: false, isOutdated: false, lastAuthor: 'alice', lastIsBot: false, ...over });

test('sameLogin and isIgnoredAuthor', () => {
  assert.equal(D.sameLogin('Alice', 'alice'), true);
  assert.equal(D.sameLogin(null, 'alice'), false);
  assert.equal(D.isIgnoredAuthor('x', true, ctx), true);
  assert.equal(D.isIgnoredAuthor('Dependabot', false, ctx), true);
  assert.equal(D.isIgnoredAuthor('alice', false, ctx), false);
  assert.equal(D.isIgnoredAuthor('alice', false), false);
});

test('ciState', () => {
  const s = (state) => D.ciState({ ci: { state } });
  assert.equal(s('FAILURE'), 'failing');
  assert.equal(s('ERROR'), 'failing');
  assert.equal(s('PENDING'), 'pending');
  assert.equal(s('EXPECTED'), 'pending');
  assert.equal(s('SUCCESS'), 'passing');
  assert.equal(s(null), 'none');
  assert.equal(D.ciState({}), 'none');
});

test('conflictState', () => {
  assert.equal(D.conflictState({ mergeable: 'CONFLICTING' }), 'yes');
  assert.equal(D.conflictState({ mergeable: 'MERGEABLE' }), 'no');
  assert.equal(D.conflictState({ mergeable: 'UNKNOWN' }), 'unknown');
});

test('reviews: approvals, flags', () => {
  const reviews = [
    { author: 'alice', state: 'APPROVED' },
    { author: 'bob', state: 'CHANGES_REQUESTED' },
    { author: 'carol', state: 'APPROVED' },
  ];
  assert.deepEqual(D.approvedBy({ reviews }), ['alice', 'carol']);
  assert.deepEqual(D.changesBy({ reviews }), ['bob']);
  assert.equal(D.approvals({ reviews }), 2);
  assert.deepEqual(D.reviewFlags({ reviewDecision: 'APPROVED', reviews }), { approved: true, changes: false, required: false, none: false });
  assert.equal(D.reviewFlags({ reviewDecision: 'CHANGES_REQUESTED', reviews: [] }).changes, true);
  assert.equal(D.reviewFlags({ reviewDecision: 'REVIEW_REQUIRED', reviews: [] }).required, true);
  assert.equal(D.reviewFlags({ reviewDecision: null, reviews: [{ author: 'alice', state: 'APPROVED' }] }).approved, true);
  assert.equal(D.reviewFlags({ reviewDecision: null, reviews }).approved, false);
  assert.equal(D.reviewFlags({ reviewDecision: null, reviews }).changes, true);
  assert.equal(D.reviewFlags({ reviewDecision: null, reviews: [] }).none, true);
});

test('threadsUnresolved ignores resolved and outdated', () => {
  const p = { threads: { items: [thread(), thread({ isResolved: true }), thread({ isOutdated: true }), thread()] } };
  assert.equal(D.threadsUnresolved(p), 2);
  assert.equal(D.threadsUnresolved({}), 0);
});

test('unanswered excludes my replies, bots and ignored authors', () => {
  const p = {
    threads: {
      items: [
        thread({ lastAuthor: 'alice' }),
        thread({ lastAuthor: 'ME' }),
        thread({ lastAuthor: 'ci-bot', lastIsBot: true }),
        thread({ lastAuthor: 'dependabot' }),
        thread({ lastAuthor: null }),
        thread({ lastAuthor: 'bob', isResolved: true }),
        thread({ lastAuthor: 'bob', isOutdated: true }),
        thread({ lastAuthor: 'bob' }),
      ],
    },
  };
  assert.equal(D.unanswered(p, ctx), 2);
});

test('isReady: happy path and each blocker', () => {
  assert.equal(D.isReady(pr(), ctx), true);
  assert.equal(D.isReady(pr({ state: 'MERGED' }), ctx), false);
  assert.equal(D.isReady(pr({ isDraft: true }), ctx), false);
  assert.equal(D.isReady(pr({ mergeable: 'UNKNOWN' }), ctx), false);
  assert.equal(D.isReady(pr({ mergeable: 'CONFLICTING' }), ctx), false);
  assert.equal(D.isReady(pr({ ci: { state: 'PENDING' } }), ctx), false);
  assert.equal(D.isReady(pr({ ci: { state: 'FAILURE' } }), ctx), false);
  assert.equal(D.isReady(pr({ ci: { state: null } }), ctx), true);
  assert.equal(D.isReady(pr({ reviewDecision: 'REVIEW_REQUIRED', reviews: [] }), ctx), false);
  assert.equal(D.isReady(pr({ reviewDecision: null, reviews: [] }), ctx), true);
  assert.equal(D.isReady(pr({ reviewDecision: null, reviews: [{ author: 'bob', state: 'CHANGES_REQUESTED' }] }), ctx), false);
  assert.equal(D.isReady(pr({ threads: { items: [thread()] } }), ctx), false);
  assert.equal(D.isReady(pr({ threads: { items: [thread({ isResolved: true })] } }), ctx), true);
  for (const ms of ['BLOCKED', 'BEHIND', 'DIRTY']) assert.equal(D.isReady(pr({ mergeState: ms }), ctx), false);
  for (const ms of ['CLEAN', 'HAS_HOOKS', 'UNSTABLE', 'UNKNOWN', null]) assert.equal(D.isReady(pr({ mergeState: ms }), ctx), true);
});

test('attentionLevel', () => {
  assert.equal(D.attentionLevel(pr(), ctx), 'ready');
  assert.equal(D.attentionLevel(pr({ state: 'CLOSED' }), ctx), 'finished');
  assert.equal(D.attentionLevel(pr({ state: 'MERGED' }), ctx), 'finished');
  assert.equal(D.attentionLevel(pr({ ci: { state: 'FAILURE' } }), ctx), 'action');
  assert.equal(D.attentionLevel(pr({ mergeable: 'CONFLICTING' }), ctx), 'action');
  assert.equal(D.attentionLevel(pr({ reviewDecision: 'CHANGES_REQUESTED' }), ctx), 'action');
  assert.equal(D.attentionLevel(pr({ threads: { items: [thread()] } }), ctx), 'action');
  assert.equal(D.attentionLevel(pr({ threads: { items: [thread({ lastAuthor: 'me' })] } }), ctx), 'waiting');
  assert.equal(D.attentionLevel(pr({ mergeState: 'BEHIND' }), ctx), 'action');
  assert.equal(D.attentionLevel(pr({ ci: { state: 'PENDING' } }), ctx), 'waiting');
  assert.equal(D.attentionLevel(pr({ reviewDecision: 'REVIEW_REQUIRED', reviews: [] }), ctx), 'waiting');
  assert.equal(D.attentionLevel(pr({ mergeState: 'BLOCKED' }), ctx), 'waiting');
});

test('statusReasons', () => {
  assert.deepEqual(D.statusReasons(pr(), ctx), ['ready to merge']);
  assert.deepEqual(D.statusReasons(pr({ ci: { state: 'PENDING' } }), ctx), []);
  assert.deepEqual(D.statusReasons(pr({ state: 'MERGED' }), ctx), []);
  assert.deepEqual(D.statusReasons(pr({ ci: { state: 'FAILURE', failing: [] } }), ctx), ['CI failed']);
  const failing = ['a', 'b', 'c', 'd'].map((name) => ({ name, url: null }));
  assert.deepEqual(D.statusReasons(pr({ ci: { state: 'FAILURE', failing } }), ctx), ['CI: a, b, c (+1)']);
  const all = pr({
    ci: { state: 'FAILURE', failing: [{ name: 'build', url: null }] },
    mergeable: 'CONFLICTING',
    reviewDecision: 'CHANGES_REQUESTED',
    reviews: [{ author: 'bob', state: 'CHANGES_REQUESTED' }],
    threads: { items: [thread(), thread()] },
    mergeState: 'BEHIND',
  });
  assert.deepEqual(D.statusReasons(all, ctx), [
    'CI: build', 'conflict with main', 'changes: bob', '2 threads wait on you', 'branch out of date',
  ]);
  assert.deepEqual(D.statusReasons(pr({ reviewDecision: 'CHANGES_REQUESTED', reviews: [] }), ctx), ['changes requested']);
  assert.deepEqual(D.statusReasons(pr({ threads: { items: [thread()] } }), ctx), ['1 thread waits on you']);
});

test('badge counts action PRs, skips drafts and finished', () => {
  const prs = [
    pr({ ci: { state: 'FAILURE' } }),
    pr({ mergeable: 'CONFLICTING', isDraft: true }),
    pr({ state: 'MERGED' }),
    pr({ ci: { state: 'PENDING' } }),
    pr(),
  ];
  assert.deepEqual(D.badge(prs, ctx), { count: 1, worst: 'action' });
  assert.deepEqual(D.badge(prs, ctx, { draftsInBadge: true }), { count: 2, worst: 'action' });
  assert.deepEqual(D.badge([pr(), pr({ ci: { state: 'PENDING' } })], ctx), { count: 0, worst: 'waiting' });
  assert.deepEqual(D.badge([pr()], ctx), { count: 0, worst: 'ready' });
  assert.deepEqual(D.badge([], ctx), { count: 0, worst: null });
  assert.deepEqual(D.badge([pr({ state: 'CLOSED' })], ctx), { count: 0, worst: null });
});

test('compareForList: level rank, drafts last, then newest updated', () => {
  const action = pr({ id: 'a', ci: { state: 'FAILURE' } });
  const waiting = pr({ id: 'w', ci: { state: 'PENDING' } });
  const ready = pr({ id: 'r' });
  const draft = pr({ id: 'd', isDraft: true, ci: { state: 'FAILURE' } });
  const finished = pr({ id: 'f', state: 'MERGED' });
  const sorted = [draft, ready, finished, waiting, action].sort((a, b) => D.compareForList(a, b, ctx)).map((p) => p.id);
  assert.deepEqual(sorted, ['a', 'w', 'r', 'd', 'f']);
  const older = pr({ id: 'o', updatedAt: '2025-01-01T00:00:00Z' });
  assert.deepEqual([older, ready].sort((a, b) => D.compareForList(a, b, ctx)).map((p) => p.id), ['r', 'o']);
});
