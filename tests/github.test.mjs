import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyResponse } from '../package/contents/core/github/http.mjs';
import { isGithubWebUrl } from '../package/contents/core/github/weburl.mjs';
import * as Q from '../package/contents/core/github/queries.mjs';
import { ciSignature, detailsNodes, fromStatusNode, withDetails, withMergeState } from '../package/contents/core/github/normalize.mjs';

const json = (o) => JSON.stringify(o);
const NOW = 1_700_000_000_000;

const statusNode = (over = {}) => ({
  id: 'PR_1', number: 7, title: 'Add widget', url: 'https://github.com/acme/app/pull/7', state: 'OPEN', isDraft: false,
  createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z', mergedAt: null, closedAt: null,
  mergedBy: null, author: { login: 'me' }, repository: { nameWithOwner: 'acme/app' },
  baseRefName: 'main', headRefName: 'feat', headRefOid: 'aaa', mergeable: 'MERGEABLE', reviewDecision: null,
  commits: { nodes: [{ commit: { oid: 'aaa', statusCheckRollup: { state: 'PENDING', contexts: {
    checkRunCountsByState: [{ state: 'SUCCESS', count: 2 }, { state: 'IN_PROGRESS', count: 1 }],
    statusContextCountsByState: [],
  } } } }] },
  mergeQueueEntry: null, ...over,
});

const rollupCommit = (oid, state, nodes, counts) => ({ nodes: [{ commit: { oid, statusCheckRollup: state === null ? null : {
  state,
  contexts: Object.assign({ checkRunCountsByState: counts ?? [], statusContextCountsByState: [] }, nodes ? { nodes } : {}),
} } }] });
const run = (name, required, conclusion, status = 'COMPLETED') =>
  ({ __typename: 'CheckRun', name, status, conclusion, detailsUrl: `https://ci/${name}`, isRequired: required });
const ctx = (name, required, state) => ({ __typename: 'StatusContext', context: name, state, targetUrl: `https://ci/${name}`, isRequired: required });

const detailsNode = (over = {}) => ({
  id: 'PR_1', mergeStateStatus: 'CLEAN',
  labels: { nodes: [{ name: 'bug' }] },
  reviewRequests: { nodes: [
    { requestedReviewer: { login: 'alice' } },
    { requestedReviewer: { slug: 'core', organization: { login: 'acme' } } },
    { requestedReviewer: {} },
  ] },
  latestOpinionatedReviews: { nodes: [{ id: 'R1', state: 'APPROVED', submittedAt: '2026-01-03T00:00:00Z', author: { login: 'bob' } }] },
  reviewThreads: { totalCount: 2, nodes: [
    { id: 'T1', isResolved: false, isOutdated: false, path: 'a.js', comments: { nodes: [{ id: 'C1', createdAt: 't1', url: 'u1', author: { __typename: 'Bot', login: 'ci-bot' } }] } },
    { id: 'T2', isResolved: true, isOutdated: true, path: 'b.js', comments: { nodes: [{ id: 'C2', createdAt: 't2', url: 'u2', author: null }] } },
  ] },
  comments: { nodes: [{ id: 'IC1', createdAt: 't3', url: 'u3', author: { __typename: 'User', login: 'carol' } }] },
  commits: { nodes: [{ commit: { oid: 'aaa', statusCheckRollup: { state: 'FAILURE', contexts: {
    checkRunCountsByState: [{ state: 'SUCCESS', count: 3 }, { state: 'FAILURE', count: 1 }],
    statusContextCountsByState: [{ state: 'SUCCESS', count: 1 }, { state: 'ERROR', count: 1 }],
    nodes: [
      { __typename: 'CheckRun', name: 'build', status: 'COMPLETED', conclusion: 'FAILURE', detailsUrl: 'https://ci/b', isRequired: true },
      { __typename: 'CheckRun', name: 'lint', status: 'COMPLETED', conclusion: 'SUCCESS', detailsUrl: 'https://ci/l', isRequired: true },
      { __typename: 'CheckRun', name: 'e2e', status: 'COMPLETED', conclusion: 'TIMED_OUT', detailsUrl: 'https://ci/e', isRequired: false },
      { __typename: 'CheckRun', name: 'skipme', status: 'COMPLETED', conclusion: 'SKIPPED', detailsUrl: 'x', isRequired: true },
      { __typename: 'CheckRun', name: 'running', status: 'IN_PROGRESS', conclusion: null, detailsUrl: 'x', isRequired: false },
      { __typename: 'StatusContext', context: 'legacy/ci', state: 'ERROR', targetUrl: 'https://ci/s', isRequired: true },
      { __typename: 'StatusContext', context: 'ok/ci', state: 'SUCCESS', targetUrl: 'y', isRequired: false },
    ] } } } }] },
  ...over,
});

test('queries: all request rateLimit and use expected shapes', () => {
  for (const q of [Q.VIEWER_QUERY, Q.DISCOVER_QUERY, Q.STATUS_QUERY, Q.detailsQuery(3), Q.MERGE_STATE_QUERY]) {
    assert.match(q, /rateLimit \{ cost remaining resetAt/);
  }
  assert.match(Q.DISCOVER_QUERY, /ISSUE_ADVANCED/);
  assert.doesNotMatch(Q.STATUS_QUERY, /mergeStateStatus/);
  assert.doesNotMatch(Q.STATUS_QUERY, /isRequired|nodes \{ __typename/);
  assert.match(Q.STATUS_QUERY, /statusCheckRollup \{ state contexts \{ checkRunCountsByState \{ state count \} statusContextCountsByState \{ state count \} \} \}/);
  const body = JSON.parse(Q.requestBody(Q.STATUS_QUERY, { ids: ['a'] }));
  assert.equal(body.query, Q.STATUS_QUERY);
  assert.deepEqual(body.variables, { ids: ['a'] });
});

test('details request: one alias per PR with isRequired bound to its id', () => {
  const req = Q.buildDetailsRequest(['PR_a', 'PR_b']);
  assert.deepEqual(req.variables, { id0: 'PR_a', id1: 'PR_b' });
  assert.match(req.query, /^query Details\(\$id0: ID!, \$id1: ID!\) \{/);
  assert.match(req.query, /p0: node\(id: \$id0\)/);
  assert.match(req.query, /p1: node\(id: \$id1\)/);
  assert.equal(req.query.match(/isRequired\(pullRequestId: \$id1\)/g).length, 2);
  assert.equal(req.query.match(/isRequired\(pullRequestId: \$id0\)/g).length, 2);
  assert.doesNotMatch(req.query, /PR_a|nodes\(ids/);
  assert.match(req.query, /mergeStateStatus/);
  assert.match(req.query, /organization \{ login \}/);
  assert.match(req.query, /contexts\(first: 100\) \{\s*checkRunCountsByState/);
  assert.equal(Q.detailsAlias(4), 'p4');
  assert.equal(Q.detailsQuery(10).match(/: node\(id: /g).length, 10);
});

test('detailsNodes: aliased response in request order', () => {
  const a = { id: 'PR_a' };
  assert.deepEqual(detailsNodes({ rateLimit: {}, p1: a, p0: null }, 3), [null, a, null]);
  assert.equal(detailsNodes(null, 2), null);
  assert.deepEqual(detailsNodes({}, 0), []);
});

test('classify: ok with rateLimit', () => {
  const r = classifyResponse({ status: 200, headers: {}, body: json({ data: { viewer: { login: 'me' }, rateLimit: { cost: 1, remaining: 4999, resetAt: 'x' } } }) });
  assert.equal(r.kind, 'ok');
  assert.equal(r.data.viewer.login, 'me');
  assert.equal(r.rateLimit.cost, 1);
  assert.equal(r.rateLimit.remaining, 4999);
  assert.equal(r.retryAfterSec, null);
});

test('classify: network, html, 5xx, auth', () => {
  assert.equal(classifyResponse({ status: 0, headers: {}, body: '' }).kind, 'network');
  assert.equal(classifyResponse({ status: 200, headers: {}, body: '<!DOCTYPE html><html></html>' }).kind, 'html');
  assert.equal(classifyResponse({ status: 200, headers: {}, body: '  <html>' }).kind, 'html');
  assert.equal(classifyResponse({ status: 200, headers: {}, body: 'not json' }).kind, 'html');
  assert.equal(classifyResponse({ status: 502, headers: {}, body: '<html>Bad gateway</html>' }).kind, 'server');
  assert.equal(classifyResponse({ status: 504, headers: {}, body: '' }).kind, 'server');
  assert.equal(classifyResponse({ status: 401, headers: {}, body: json({ message: 'Bad credentials' }) }).kind, 'auth');
});

test('classify: primary and secondary rate limits', () => {
  const primary = classifyResponse({
    status: 403,
    headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1700000600', 'x-ratelimit-limit': '5000' },
    body: json({ message: 'API rate limit exceeded for user ID 1.' }),
  });
  assert.equal(primary.kind, 'rateLimit');
  assert.equal(primary.rateLimit.remaining, 0);
  assert.equal(primary.rateLimit.resetAt, new Date(1700000600 * 1000).toISOString());

  const sec = classifyResponse({ status: 403, headers: { 'retry-after': '60' }, body: json({ message: 'You have exceeded a secondary rate limit.' }) });
  assert.equal(sec.kind, 'secondary');
  assert.equal(sec.retryAfterSec, 60);
  const tooMany = classifyResponse({ status: 429, headers: { 'retry-after': '30' }, body: '' });
  assert.equal(tooMany.kind, 'secondary');
  assert.equal(tooMany.retryAfterSec, 30);
  assert.equal(classifyResponse({ status: 403, headers: {}, body: json({ message: 'Resource protected by SAML enforcement' }) }).kind, 'auth');
});

test('classify: graphql errors with partial data and RATE_LIMITED', () => {
  const r = classifyResponse({
    status: 200,
    headers: {},
    body: json({
      data: { nodes: [{ id: 'A' }, null], rateLimit: { cost: 1, remaining: 10, resetAt: 'z' } },
      errors: [{ type: 'NOT_FOUND', path: ['nodes', 1], message: 'Could not resolve to a node' }],
    }),
  });
  assert.equal(r.kind, 'graphql');
  assert.equal(r.data.nodes.length, 2);
  assert.deepEqual(r.errors[0], { message: 'Could not resolve to a node', type: 'NOT_FOUND', path: ['nodes', 1] });
  assert.equal(r.rateLimit.remaining, 10);
  const rl = classifyResponse({ status: 200, headers: {}, body: json({ data: null, errors: [{ type: 'RATE_LIMITED', message: 'API rate limit exceeded' }] }) });
  assert.equal(rl.kind, 'rateLimit');
});

test('fromStatusNode: base mapping', () => {
  const s = fromStatusNode(statusNode(), undefined, NOW);
  assert.equal(s.repo, 'acme/app');
  assert.equal(s.author, 'me');
  assert.equal(s.head, 'feat');
  assert.equal(s.ci.state, 'PENDING');
  assert.equal(s.ci.rollupState, 'PENDING');
  assert.equal(s.ci.sig, 'c:IN_PROGRESS=1,c:SUCCESS=2');
  assert.equal(s.ci.requiredKnown, false);
  assert.equal(s.ci.oid, 'aaa');
  assert.deepEqual(s.ci.counts, { SUCCESS: 2, IN_PROGRESS: 1 });
  assert.deepEqual(s.ci.failing, []);
  assert.deepEqual(s.ci.optionalFailing, []);
  assert.equal(s.lastKnownMergeable, 'MERGEABLE');
  assert.equal(s.detailsAt, null);
  assert.equal(s.fetchedAt, NOW);
  assert.equal(s.queue, null);
  assert.deepEqual(s.threads, { total: 0, items: [] });
  assert.equal(fromStatusNode(null, undefined, NOW), null);
});

test('fromStatusNode: lastKnownMergeable never overwritten by UNKNOWN', () => {
  const a = fromStatusNode(statusNode({ mergeable: 'CONFLICTING' }), undefined, NOW);
  assert.equal(a.lastKnownMergeable, 'CONFLICTING');
  const b = fromStatusNode(statusNode({ mergeable: 'UNKNOWN' }), a, NOW + 1);
  assert.equal(b.mergeable, 'UNKNOWN');
  assert.equal(b.lastKnownMergeable, 'CONFLICTING');
  const c = fromStatusNode(statusNode({ mergeable: 'MERGEABLE' }), b, NOW + 2);
  assert.equal(c.lastKnownMergeable, 'MERGEABLE');
  assert.equal(fromStatusNode(statusNode({ mergeable: 'UNKNOWN' }), undefined, NOW).lastKnownMergeable, null);
});

test('fromStatusNode: queue and bots-free author, null author', () => {
  const s = fromStatusNode(statusNode({ mergeQueueEntry: { state: 'QUEUED', position: 2 }, author: null, mergedBy: { login: 'bob' } }), undefined, NOW);
  assert.deepEqual(s.queue, { state: 'QUEUED', position: 2 });
  assert.equal(s.author, null);
  assert.equal(s.mergedBy, 'bob');
});

test('withDetails: failing, counts, reviews, threads, comments, requested', () => {
  const base = fromStatusNode(statusNode(), undefined, NOW);
  const s = withDetails(base, detailsNode(), NOW + 10);
  assert.deepEqual(s.ci.failing, [
    { name: 'build', url: 'https://ci/b' },
    { name: 'legacy/ci', url: 'https://ci/s' },
  ]);
  assert.deepEqual(s.ci.optionalFailing, [{ name: 'e2e', url: 'https://ci/e' }]);
  assert.deepEqual(s.ci.counts, { SUCCESS: 4, FAILURE: 1, ERROR: 1 });
  assert.equal(s.ci.state, 'FAILURE');
  assert.equal(s.ci.rollupState, 'FAILURE');
  assert.equal(s.ci.sig, 'c:FAILURE=1,c:SUCCESS=3,s:ERROR=1,s:SUCCESS=1');
  assert.equal(s.ci.requiredCount, 4);
  assert.equal(s.ci.requiredKnown, true);
  assert.equal(s.detailsAt, NOW + 10);
  assert.equal(s.mergeState, 'CLEAN');
  assert.equal(s.mergeStateAt, NOW + 10);
  assert.deepEqual(s.labels, ['bug']);
  assert.deepEqual(s.requested, ['alice', 'team:acme/core']);
  assert.deepEqual(s.reviews, [{ id: 'R1', author: 'bob', state: 'APPROVED', submittedAt: '2026-01-03T00:00:00Z' }]);
  assert.equal(s.threads.total, 2);
  assert.equal(s.threads.items[0].lastIsBot, true);
  assert.equal(s.threads.items[0].lastAuthor, 'ci-bot');
  assert.equal(s.threads.items[1].lastAuthor, null);
  assert.equal(s.threads.items[1].lastIsBot, false);
  assert.equal(s.threads.items[1].isOutdated, true);
  assert.deepEqual(s.comments, [{ id: 'IC1', author: 'carol', isBot: false, createdAt: 't3', url: 'u3' }]);
  assert.equal(base.detailsAt, null);
});

test('withDetails: ci without rollup yields null counts and no failing', () => {
  const base = fromStatusNode(statusNode(), undefined, NOW);
  const s = withDetails(base, detailsNode({ commits: { nodes: [{ commit: { oid: 'aaa', statusCheckRollup: null } }] } }), NOW);
  assert.equal(s.ci.state, null);
  assert.equal(s.ci.rollupState, null);
  assert.equal(s.ci.sig, null);
  assert.equal(s.ci.counts, null);
  assert.deepEqual(s.ci.failing, []);
  assert.equal(s.ci.requiredKnown, true);
});

const detailedCi = (nodes, state = 'FAILURE') =>
  withDetails(fromStatusNode(statusNode(), undefined, NOW), detailsNode({ commits: rollupCommit('aaa', state, nodes) }), NOW).ci;

test('required checks: only required failures make CI failing', () => {
  const optionalOnly = detailedCi([run('unit', true, 'SUCCESS'), run('e2e', false, 'FAILURE'), ctx('lint', false, 'ERROR')]);
  assert.equal(optionalOnly.state, 'SUCCESS');
  assert.deepEqual(optionalOnly.failing, []);
  assert.deepEqual(optionalOnly.optionalFailing.map((c) => c.name), ['e2e', 'lint']);
  assert.equal(optionalOnly.requiredCount, 1);

  const required = detailedCi([run('unit', true, 'FAILURE'), run('e2e', false, 'FAILURE'), run('pkg', true, null, 'QUEUED')]);
  assert.equal(required.state, 'FAILURE', 'a required failure wins over a required pending check');
  assert.deepEqual(required.failing, [{ name: 'unit', url: 'https://ci/unit' }]);
  assert.deepEqual(required.optionalFailing, [{ name: 'e2e', url: 'https://ci/e2e' }]);

  for (const conclusion of ['ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE']) {
    assert.equal(detailedCi([run('x', true, conclusion)]).state, 'FAILURE', conclusion);
  }
  for (const conclusion of ['SUCCESS', 'NEUTRAL', 'SKIPPED']) {
    assert.equal(detailedCi([run('x', true, conclusion)], 'SUCCESS').state, 'SUCCESS', conclusion);
  }
});

test('required checks: only the latest run of a check counts (superseded runs are ignored)', () => {
  const at = (r, startedAt) => Object.assign(r, { startedAt });
  const rerun = detailedCi([
    at(run('build', true, 'CANCELLED'), '2026-12-03T10:00:00Z'),
    at(run('scan', false, 'CANCELLED'), '2026-12-03T10:00:00Z'),
    at(run('build', true, 'SUCCESS'), '2026-12-03T10:05:00Z'),
    at(run('scan', false, 'FAILURE'), '2026-12-03T10:05:00Z'),
  ]);
  assert.equal(rerun.state, 'SUCCESS');
  assert.deepEqual(rerun.failing, []);
  assert.equal(rerun.requiredCount, 1);
  assert.deepEqual(rerun.optionalFailing.map((c) => c.name), ['scan']);

  const regressed = detailedCi([
    at(run('build', true, 'SUCCESS'), '2026-12-03T10:00:00Z'),
    at(run('build', true, 'FAILURE'), '2026-12-03T10:05:00Z'),
  ]);
  assert.equal(regressed.state, 'FAILURE');

  const queuedRerun = detailedCi([at(run('build', true, 'FAILURE'), '2026-12-03T10:00:00Z'), run('build', true, null, 'QUEUED')], 'PENDING');
  assert.equal(queuedRerun.state, 'PENDING');
});

test('required checks: pending, EXPECTED status context and no required contexts', () => {
  assert.equal(detailedCi([run('unit', true, null, 'IN_PROGRESS'), run('e2e', false, 'FAILURE')]).state, 'PENDING');
  assert.equal(detailedCi([ctx('deploy', true, 'EXPECTED'), run('unit', true, 'SUCCESS')], 'PENDING').state, 'PENDING');
  assert.equal(detailedCi([ctx('deploy', true, 'PENDING')], 'PENDING').state, 'PENDING');
  assert.equal(detailedCi([ctx('deploy', true, 'FAILURE')]).state, 'FAILURE');
  const none = detailedCi([run('unit', false, 'FAILURE'), run('e2e', false, null, 'IN_PROGRESS')]);
  assert.equal(none.state, null);
  assert.equal(none.requiredCount, 0);
  assert.equal(none.requiredKnown, true);
  assert.deepEqual(none.optionalFailing.map((c) => c.name), ['unit']);
  assert.equal(detailedCi([run('unit', undefined, 'FAILURE')]).state, null, 'missing isRequired counts as optional');
});

test('ciSignature: canonical, order independent, zero counts skipped', () => {
  const a = ciSignature({ checkRunCountsByState: [{ state: 'SUCCESS', count: 3 }, { state: 'FAILURE', count: 1 }, { state: 'QUEUED', count: 0 }], statusContextCountsByState: [{ state: 'PENDING', count: 2 }] });
  const b = ciSignature({ statusContextCountsByState: [{ state: 'PENDING', count: 2 }], checkRunCountsByState: [{ state: 'FAILURE', count: 1 }, { state: 'SUCCESS', count: 3 }] });
  assert.equal(a, 'c:FAILURE=1,c:SUCCESS=3,s:PENDING=2');
  assert.equal(a, b);
  assert.equal(ciSignature({ checkRunCountsByState: [], statusContextCountsByState: [] }), '');
  assert.equal(ciSignature({}), null);
  assert.equal(ciSignature(undefined), null);
});

test('fromStatusNode keeps details from prev and resets ci details on new oid', () => {
  const detailed = withDetails(fromStatusNode(statusNode(), undefined, NOW), detailsNode(), NOW);
  const runCountsOnly = [{ state: 'FAILURE', count: 1 }, { state: 'SUCCESS', count: 3 }];
  const same = fromStatusNode(statusNode({ updatedAt: 'later', commits: rollupCommit('aaa', 'FAILURE', null, runCountsOnly) }), detailed, NOW + 5);
  assert.equal(same.detailsAt, NOW);
  assert.equal(same.mergeState, 'CLEAN');
  assert.deepEqual(same.reviews, detailed.reviews);
  assert.deepEqual(same.threads, detailed.threads);
  assert.equal(same.ci.state, 'FAILURE');
  assert.equal(same.ci.failing.length, 2);
  assert.equal(same.ci.optionalFailing.length, 1);
  assert.equal(same.ci.requiredKnown, false, 'status contexts counts differ from details, so the signature changed');
  const pushed = fromStatusNode(statusNode({ headRefOid: 'bbb', commits: rollupCommit('bbb', 'FAILURE', null, [{ state: 'FAILURE', count: 1 }]) }), detailed, NOW + 6);
  assert.equal(pushed.ci.state, 'PENDING');
  assert.equal(pushed.ci.requiredKnown, false);
  assert.deepEqual(pushed.ci.counts, { FAILURE: 1 });
  assert.deepEqual(pushed.ci.failing, []);
  assert.deepEqual(pushed.ci.optionalFailing, []);
  assert.equal(pushed.detailsAt, NOW);
});

test('fromStatusNode: effective CI is kept while the signature and rollup stay the same', () => {
  const nodes = [run('unit', true, 'SUCCESS'), run('e2e', false, 'FAILURE')];
  const counts = [{ state: 'SUCCESS', count: 1 }, { state: 'FAILURE', count: 1 }];
  const detailed = withDetails(fromStatusNode(statusNode(), undefined, NOW), detailsNode({ commits: rollupCommit('aaa', 'FAILURE', nodes, counts) }), NOW);
  assert.equal(detailed.ci.state, 'SUCCESS');
  const again = fromStatusNode(statusNode({ commits: rollupCommit('aaa', 'FAILURE', null, counts.slice().reverse()) }), detailed, NOW + 1);
  assert.equal(again.ci.state, 'SUCCESS');
  assert.equal(again.ci.rollupState, 'FAILURE');
  assert.equal(again.ci.requiredKnown, true);
  assert.deepEqual(again.ci.optionalFailing, [{ name: 'e2e', url: 'https://ci/e2e' }]);
  const changed = fromStatusNode(statusNode({ commits: rollupCommit('aaa', 'FAILURE', null, [{ state: 'FAILURE', count: 2 }]) }), detailed, NOW + 2);
  assert.equal(changed.ci.state, 'SUCCESS', 'the rollup never overwrites the effective state');
  assert.equal(changed.ci.requiredKnown, false);
  const noChecks = fromStatusNode(statusNode({ commits: rollupCommit('aaa', null) }), detailed, NOW + 3);
  assert.equal(noChecks.ci.state, null);
  assert.equal(noChecks.ci.requiredKnown, true);
});

test('fromStatusNode: a snapshot without required-check data stays marked until details', () => {
  const legacy = Object.assign(fromStatusNode(statusNode(), undefined, NOW), {
    ci: { state: 'FAILURE', oid: 'aaa', counts: { FAILURE: 1 }, failing: [{ name: 'e2e', url: null }] },
  });
  const s = fromStatusNode(statusNode(), legacy, NOW + 1);
  assert.equal(s.ci.state, 'FAILURE');
  assert.equal(typeof s.ci.requiredKnown, 'undefined');
  assert.equal(JSON.parse(JSON.stringify(s)).ci.requiredKnown, undefined);
  assert.equal(s.ci.rollupState, 'PENDING');
  const pushed = fromStatusNode(statusNode({ headRefOid: 'bbb', commits: rollupCommit('bbb', 'PENDING') }), legacy, NOW + 2);
  assert.equal(pushed.ci.requiredKnown, false);
});

test('withMergeState', () => {
  const base = fromStatusNode(statusNode(), undefined, NOW);
  const s = withMergeState(base, { id: 'PR_1', mergeStateStatus: 'BEHIND' }, NOW + 3);
  assert.equal(s.mergeState, 'BEHIND');
  assert.equal(s.mergeStateAt, NOW + 3);
  assert.equal(s.detailsAt, null);
});

test('isGithubWebUrl accepts only https://github.com/ pages', () => {
  assert.equal(isGithubWebUrl('https://github.com/acme/app/pull/7'), true);
  assert.equal(isGithubWebUrl('https://github.com/acme/app/pull/7#issuecomment-1'), true);
  assert.equal(isGithubWebUrl('https://github.com/acme/app/pull/7/checks'), true);
  for (const url of ['http://github.com/acme/app', 'https://github.com.example.com/x', 'https://example.com/github.com/',
    'https://github.com', 'file:///etc/passwd', "https://github.com/x'; touch y; '", 'https://github.com/a b', '', null, undefined, 42]) {
    assert.equal(isGithubWebUrl(url), false, String(url));
  }
});
