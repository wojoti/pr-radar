import test from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs, compileReport, formatCompile, formatErrors, loadAliasesFile, main, UsageError } from '../tools/prq.mjs';

const NOW = Date.parse('2026-12-03T10:00:00Z');

const statusNode = (id, number, over = {}) => ({
  id, number, title: `Change ${number}`, url: `https://github.com/acme/app/pull/${number}`, state: 'OPEN', isDraft: false,
  createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-12-02T00:00:00Z', mergedAt: null, closedAt: null, mergedBy: null,
  author: { login: 'me' }, repository: { nameWithOwner: 'acme/app' }, baseRefName: 'main', headRefName: 'feat', headRefOid: `oid${number}`,
  mergeable: 'MERGEABLE', reviewDecision: null,
  commits: { nodes: [{ commit: { oid: `oid${number}`, statusCheckRollup: { state: 'SUCCESS' } } }] },
  mergeQueueEntry: null, ...over,
});
const check = (name, required) => ({ __typename: 'CheckRun', name, status: 'COMPLETED', conclusion: 'FAILURE', detailsUrl: null, isRequired: required });
const detailsNode = (id) => ({
  id, mergeStateStatus: 'CLEAN', labels: { nodes: [] }, reviewRequests: { nodes: [] },
  latestOpinionatedReviews: { nodes: [] }, reviewThreads: { totalCount: 0, nodes: [] }, comments: { nodes: [] },
  commits: { nodes: [{ commit: { oid: 'x', statusCheckRollup: { state: 'FAILURE', contexts: {
    checkRunCountsByState: [{ state: 'FAILURE', count: 1 }], statusContextCountsByState: [],
    nodes: [check(id === 'PR_2' ? 'build' : 'e2e', id === 'PR_2')],
  } } } }] },
});

function fakeFetch(calls, { discoverCount = 2, statusOverrides = {}, failWith = null } = {}) {
  return async (url, init) => {
    const { query, variables } = JSON.parse(init.body);
    calls.push({ url, headers: init.headers, query, variables });
    if (failWith) return new Response(failWith.body ?? '{}', { status: failWith.status, headers: failWith.headers ?? {} });
    const rateLimit = { cost: 1, remaining: 4990 - calls.length, resetAt: '2026-12-03T11:00:00Z', limit: 5000 };
    let data;
    if (query.includes('query Viewer')) data = { rateLimit, viewer: { login: 'me' } };
    else if (query.includes('query Discover')) {
      data = { rateLimit, search: { issueCount: discoverCount, nodes: [{ id: 'PR_1', updatedAt: 'a' }, { id: 'PR_2', updatedAt: 'b' }] } };
    } else if (query.includes('query Status')) {
      data = { rateLimit, nodes: variables.ids.map((id, i) => statusNode(id, i + 1, statusOverrides[id] ?? {})) };
    } else {
      data = { rateLimit };
      Object.keys(variables).forEach((key) => {
        data[`p${key.slice(2)}`] = detailsNode(variables[key]);
      });
    }
    return new Response(JSON.stringify({ data }), { status: 200 });
  };
}

function harness(argv, fetchImpl, extra = {}) {
  const out = [];
  const err = [];
  return main(argv, { fetch: fetchImpl, getToken: async () => 'TOKEN-PLACEHOLDER', out: (s) => out.push(s), err: (s) => err.push(s), now: NOW, ...extra })
    .then((code) => ({ code, out: out.join('\n'), err: err.join('\n') }));
}

test('parseArgs: compile with options', () => {
  const o = parseArgs(['compile', 'mine', '--owner', 'acme', '--viewer=alice', '--alias', 'fronts=repo:acme/*-front', '--json']);
  assert.equal(o.command, 'compile');
  assert.equal(o.query, 'mine');
  assert.equal(o.owner, 'acme');
  assert.equal(o.viewer, 'alice');
  assert.deepEqual(o.aliases, { fronts: 'repo:acme/*-front' });
  assert.equal(o.json, true);
});

test('parseArgs: run options and defaults', () => {
  const o = parseArgs(['run', 'mine', '--limit', '20', '--count']);
  assert.equal(o.limit, 20);
  assert.equal(o.count, true);
  assert.equal(parseArgs(['run', 'mine']).limit, 50);
});

test('parseArgs: errors', () => {
  assert.throws(() => parseArgs([]), UsageError);
  assert.throws(() => parseArgs(['compile']), UsageError);
  assert.throws(() => parseArgs(['frob', 'x']), UsageError);
  assert.throws(() => parseArgs(['compile', 'mine', '--nope']), UsageError);
  assert.throws(() => parseArgs(['run', 'mine', '--limit', '0']), UsageError);
  assert.throws(() => parseArgs(['run', 'mine', '--limit', '101']), UsageError);
  assert.throws(() => parseArgs(['compile', 'mine', '--alias', 'bad']), UsageError);
  assert.throws(() => parseArgs(['compile', 'mine', '--owner']), UsageError);
  assert.throws(() => parseArgs(['compile', 'mine', 'extra']), UsageError);
});

test('compile report: canonical, server, local, needs', () => {
  const r = compileReport('mine repo:acme/*-front ci:failing', { viewer: 'me', now: NOW });
  assert.equal(r.ok, true);
  assert.equal(r.canonical, 'author:@me repo:acme/*-front ci:failing');
  assert.equal(r.server, 'is:pr is:open archived:false author:@me user:acme');
  assert.equal(r.localText, 'repo:acme/*-front ci:failing');
  assert.equal(r.needs.details, true);
  const text = formatCompile('mine repo:acme/*-front ci:failing', r);
  assert.match(text, /GitHub: {5}is:pr is:open archived:false author:@me user:acme/);
  assert.match(text, /Local: {6}repo:acme\/\*-front ci:failing/);
});

test('compile report: error caret under the bad value', () => {
  const q = 'mine ci:red';
  const r = compileReport(q, { viewer: 'me', now: NOW });
  assert.equal(r.ok, false);
  assert.equal(r.errors[0].code, 'E-VALUE');
  const lines = formatErrors(q, r.errors);
  assert.equal(lines[1], '  mine ci:red');
  assert.equal(lines[2].indexOf('^'), 2 + q.indexOf('red'));
});

test('compile report: scope error and warnings', () => {
  assert.equal(compileReport('ci:failing', { now: NOW }).errors[0].code, 'E-SCOPE');
  const w = compileReport('org:acme', { now: NOW });
  assert.equal(w.ok, true);
  assert.ok(w.warnings.some((x) => x.code === 'W-BROAD'));
});

test('compile report: aliases and defaultOwner', () => {
  const r = compileReport('$fronts -author:@me', { aliases: { fronts: 'repo:acme/web,acme/api' }, now: NOW });
  assert.equal(r.ok, true);
  assert.match(r.server, /repo:acme\/web OR repo:acme\/api/);
  assert.equal(compileReport('$nope', { aliases: {}, now: NOW }).errors[0].code, 'E-ALIAS');
  assert.equal(compileReport('mine repo:app', { defaultOwner: 'acme', now: NOW }).server.includes('repo:acme/app'), true);
});

test('main compile: exit codes, json, aliases file with CLI override', async () => {
  const ok = await harness(['compile', 'mine'], null);
  assert.equal(ok.code, 0);
  const bad = await harness(['compile', 'mine ci:red'], null);
  assert.equal(bad.code, 1);
  assert.match(bad.out, /\^~~/);
  const usage = await harness(['compile'], null);
  assert.equal(usage.code, 1);
  const files = { '/a.json': JSON.stringify({ team: 'alice,bob', fronts: 'repo:acme/old' }) };
  const readFile = (p) => files[p];
  const viaFile = await harness(['compile', 'author:$team', '--aliases-file', '/a.json', '--json'], null, { readFile });
  assert.equal(viaFile.code, 0);
  assert.match(JSON.parse(viaFile.out).server, /author:alice OR author:bob/);
  const override = await harness(['compile', '$fronts', '--aliases-file', '/a.json', '--alias', 'fronts=repo:acme/new', '--json'], null, { readFile });
  assert.match(JSON.parse(override.out).server, /repo:acme\/new/);
  assert.throws(() => loadAliasesFile('/x.json', () => '[]'), UsageError);
});

test('run: filters locally, sends headers, never prints the token', async () => {
  const calls = [];
  const f = fakeFetch(calls, { statusOverrides: { PR_2: { commits: { nodes: [{ commit: { oid: 'oid2', statusCheckRollup: { state: 'FAILURE' } } }] } } } });
  const r = await harness(['run', 'mine ci:failing'], f);
  assert.equal(r.code, 0);
  assert.match(r.out, /acme\/app#2/);
  assert.doesNotMatch(r.out, /acme\/app#1/, 'an optional failing check does not match ci:failing');
  assert.doesNotMatch(r.out + r.err, /TOKEN-PLACEHOLDER/);
  assert.equal(calls[0].url, 'https://api.github.com/graphql');
  assert.equal(calls[0].headers.Authorization, 'bearer TOKEN-PLACEHOLDER');
  assert.equal(calls[0].headers['X-Github-Next-Global-ID'], '1');
  const discover = calls.find((c) => c.query.includes('query Discover'));
  assert.equal(discover.variables.q, 'is:pr is:open archived:false author:@me');
  assert.equal(discover.variables.first, 50);
  const details = calls.find((c) => c.query.includes('query Details'));
  assert.deepEqual(details.variables, { id0: 'PR_1', id1: 'PR_2' });
  assert.match(details.query, /isRequired\(pullRequestId: \$id1\)/);
});

test('run: no details query without local part; --count output', async () => {
  const calls = [];
  const r = await harness(['run', 'mine', '--count', '--limit', '5'], fakeFetch(calls, { discoverCount: 7 }));
  assert.equal(r.code, 0);
  assert.ok(!calls.some((c) => c.query.includes('query Details')));
  assert.match(r.out, /server hits: 7/);
  assert.match(r.out, /after local filter: 2/);
  assert.match(r.out, /cost: 3/);
  assert.match(r.out, /rate remaining: 4987/);
  assert.match(r.err, /W-LIMIT/);
  assert.doesNotMatch(r.out, /Change/);
});

test('run: --json with and without --count', async () => {
  const calls = [];
  const full = JSON.parse((await harness(['run', 'mine', '--json'], fakeFetch(calls))).out);
  assert.equal(full.viewer, 'me');
  assert.equal(full.prs.length, 2);
  assert.equal(full.prs[0].repo, 'acme/app');
  assert.ok(calls.some((c) => c.query.includes('query Details')), 'rows show CI from required checks');
  assert.deepEqual(full.prs.map((p) => p.ci), ['none', 'failing']);
  const counts = JSON.parse((await harness(['run', 'mine', '--json', '--count'], fakeFetch([]))).out);
  assert.equal(counts.prs, undefined);
  assert.equal(counts.afterLocal, 2);
});

test('run: query error exits 1 without discover', async () => {
  const calls = [];
  const r = await harness(['run', 'ci:failing'], fakeFetch(calls));
  assert.equal(r.code, 1);
  assert.match(r.err, /E-SCOPE/);
  assert.ok(!calls.some((c) => c.query.includes('query Discover')));
});

test('run: auth, rate limit, network and missing token exit 2', async () => {
  const auth = await harness(['run', 'mine'], fakeFetch([], { failWith: { status: 401, body: '{"message":"Bad credentials"}' } }));
  assert.equal(auth.code, 2);
  assert.match(auth.err, /auth/);
  const secondary = await harness(['run', 'mine'], fakeFetch([], { failWith: { status: 403, headers: { 'retry-after': '30' } } }));
  assert.equal(secondary.code, 2);
  const net = await harness(['run', 'mine'], async () => { throw new TypeError('fetch failed'); });
  assert.equal(net.code, 2);
  assert.match(net.err, /Network error/);
  const noTok = await harness(['run', 'mine'], fakeFetch([]), { getToken: async () => { throw new Error('Cannot get a token'); } });
  assert.equal(noTok.code, 2);
});
