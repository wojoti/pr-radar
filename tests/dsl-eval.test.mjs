import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile, desugar, evaluate, expandAliases, lex, parse, toNnf } from '../package/contents/core/dsl/index.mjs';

const NOW = Date.UTC(2026, 11, 3, 10, 0, 0);
const HOUR = 3600e3;
const DAY = 24 * HOUR;
const iso = (ms) => new Date(ms).toISOString();
const CTX = { viewer: 'me', ignoredAuthors: [], now: NOW, defaultOwner: 'acme', aliases: {} };

function pr(over = {}) {
  return {
    id: 'PR_1',
    repo: 'acme/web-front',
    number: 1,
    title: 'ACME-41234 Fix rounding error',
    url: 'https://example.invalid/acme/web-front/pull/1',
    author: 'alice',
    state: 'OPEN',
    isDraft: false,
    createdAt: iso(NOW - 3 * DAY),
    updatedAt: iso(NOW - 30 * HOUR),
    mergedAt: null,
    closedAt: null,
    mergedBy: null,
    base: 'master',
    head: 'feat/rounding',
    headOid: 'abc',
    mergeable: 'MERGEABLE',
    lastKnownMergeable: 'MERGEABLE',
    mergeState: null,
    mergeStateAt: null,
    reviewDecision: null,
    ci: { state: 'SUCCESS', oid: 'abc', counts: null, failing: [] },
    reviews: [],
    requested: [],
    threads: { total: 0, items: [] },
    comments: [],
    labels: [],
    queue: null,
    fetchedAt: NOW,
    detailsAt: NOW,
    ...over,
  };
}

const review = (author, state) => ({ id: `R_${author}`, author, state, submittedAt: iso(NOW - DAY) });
const thread = (id, over = {}) => ({
  id,
  path: 'src/a.js',
  isResolved: false,
  isOutdated: false,
  lastCommentId: `C_${id}`,
  lastAuthor: 'alice',
  lastIsBot: false,
  lastAt: iso(NOW - HOUR),
  url: '',
  ...over,
});

function local(q, ctx = CTX) {
  const r = compile(`org:acme ${q}`, ctx);
  assert.deepEqual(r.errors, [], `compile errors for ${q}`);
  assert.ok(r.local, `no local part for ${q}`);
  return r.local;
}
const ev = (q, snapshot, ctx = CTX) => evaluate(local(q, ctx), snapshot, ctx);

function anyAst(q, ctx = CTX) {
  const parsed = parse(lex(q).tokens, q.length);
  const aliased = expandAliases(parsed.ast, ctx.aliases);
  const sugared = desugar(aliased.ast, ctx);
  assert.deepEqual(sugared.errors, []);
  return toNnf(sugared.ast);
}
const evAny = (q, snapshot, ctx = CTX) => evaluate(anyAst(q, ctx), snapshot, ctx);

function table(rows, columns, fn) {
  for (const [label, snapshot, expected] of rows) {
    columns.forEach((col, i) => {
      assert.equal(fn(col, snapshot), expected[i], `${col} on ${label}`);
    });
  }
}

test('ci: truth table over rollup states', () => {
  const cols = ['ci:failing', 'ci:pending', 'ci:passing', 'ci:none'];
  table(
    [
      ['SUCCESS', pr(), [false, false, true, false]],
      ['FAILURE', pr({ ci: { state: 'FAILURE' } }), [true, false, false, false]],
      ['ERROR', pr({ ci: { state: 'ERROR' } }), [true, false, false, false]],
      ['PENDING', pr({ ci: { state: 'PENDING' } }), [false, true, false, false]],
      ['EXPECTED', pr({ ci: { state: 'EXPECTED' } }), [false, true, false, false]],
      ['null', pr({ ci: { state: null } }), [false, false, false, true]],
    ],
    cols,
    ev,
  );
});

test('status: is an alias of ci:', () => {
  const cols = ['status:success', 'status:failure', 'status:pending'];
  table(
    [
      ['SUCCESS', pr(), [true, false, false]],
      ['ERROR', pr({ ci: { state: 'ERROR' } }), [false, true, false]],
      ['EXPECTED', pr({ ci: { state: 'EXPECTED' } }), [false, false, true]],
    ],
    cols,
    ev,
  );
});

test('conflict: no is false while mergeable is UNKNOWN', () => {
  table(
    [
      ['MERGEABLE', pr(), [false, true, false]],
      ['CONFLICTING', pr({ mergeable: 'CONFLICTING' }), [true, false, false]],
      ['UNKNOWN', pr({ mergeable: 'UNKNOWN' }), [false, false, true]],
    ],
    ['conflict:yes', 'conflict:no', 'conflict:unknown'],
    ev,
  );
});

test('review: decision first, latest reviews as fallback; required and none can both hold', () => {
  table(
    [
      ['APPROVED decision', pr({ reviewDecision: 'APPROVED', reviews: [review('bob', 'APPROVED')] }), [true, false, false, false]],
      ['null + approval', pr({ reviews: [review('bob', 'APPROVED')] }), [true, false, false, false]],
      [
        'null + approval + changes',
        pr({ reviews: [review('bob', 'APPROVED'), review('carol', 'CHANGES_REQUESTED')] }),
        [false, true, false, false],
      ],
      ['CHANGES_REQUESTED decision', pr({ reviewDecision: 'CHANGES_REQUESTED' }), [false, true, false, true]],
      ['REVIEW_REQUIRED, no reviews', pr({ reviewDecision: 'REVIEW_REQUIRED' }), [false, false, true, true]],
      ['null, no reviews', pr(), [false, false, false, true]],
    ],
    ['review:approved', 'review:changes', 'review:required', 'review:none'],
    ev,
  );
  assert.equal(ev('review:changes_requested', pr({ reviewDecision: 'CHANGES_REQUESTED' })), true);
});

test('approvals, approved-by and changes-by use the latest reviews', () => {
  const snapshot = pr({
    reviews: [review('bob', 'APPROVED'), review('me', 'APPROVED'), review('carol', 'CHANGES_REQUESTED')],
  });
  table(
    [['2 approvals', snapshot, [true, true, false, true, false, true]]],
    ['approvals:2', 'approvals:>1', 'approvals:>=3', 'approvals:1..2', 'approvals:<2', 'approvals:2..*'],
    ev,
  );
  assert.equal(ev('approved-by:bob', snapshot), true);
  assert.equal(ev('approved-by:BOB', snapshot), true);
  assert.equal(ev('approved-by:carol', snapshot), false);
  assert.equal(ev('approved-by:alice,carol', snapshot), false);
  assert.equal(ev('approved-by:alice,bob', snapshot), true);
  assert.equal(ev('approved-by:@me', snapshot), true);
  assert.equal(ev('-approved-by:alice,bob', snapshot), false);
  assert.equal(ev('-approved-by:alice,carol', snapshot), true);
  assert.equal(ev('changes-by:carol', snapshot), true);
  assert.equal(ev('changes-by:@me', snapshot), false);
});

test('threads and unanswered count open, current threads; unanswered skips mine, bots and ignored', () => {
  const snapshot = pr({
    threads: {
      total: 6,
      items: [
        thread('t1'),
        thread('t2', { lastAuthor: 'me' }),
        thread('t3', { lastAuthor: 'ci-bot', lastIsBot: true }),
        thread('t4', { lastAuthor: 'carol' }),
        thread('t5', { isResolved: true }),
        thread('t6', { isOutdated: true }),
      ],
    },
  });
  table(
    [['4 open, 2 unanswered', snapshot, [true, false, true, true, false, true]]],
    ['threads:4', 'threads:0', 'threads:>3', 'unanswered:2', 'unanswered:0', 'unanswered:>=1'],
    ev,
  );
  const ignoring = { ...CTX, ignoredAuthors: ['carol'] };
  assert.equal(ev('unanswered:1', snapshot, ignoring), true);
  assert.equal(ev('threads:0', pr()), true);
});

test('ready, behind and queue', () => {
  const ready = pr({ reviewDecision: 'APPROVED' });
  table(
    [
      ['ready', ready, [true, false, false, true]],
      ['blocked', pr({ reviewDecision: 'APPROVED', mergeState: 'BLOCKED' }), [false, true, false, true]],
      ['behind', pr({ reviewDecision: 'APPROVED', mergeState: 'BEHIND' }), [false, true, true, false]],
      ['draft', pr({ reviewDecision: 'APPROVED', isDraft: true }), [false, true, false, true]],
      ['conflict unknown', pr({ reviewDecision: 'APPROVED', mergeable: 'UNKNOWN' }), [false, true, false, true]],
    ],
    ['ready:yes', 'ready:no', 'behind:yes', 'behind:no'],
    ev,
  );
  assert.equal(ev('queue:yes', pr({ queue: { state: 'QUEUED', position: 2 } })), true);
  assert.equal(ev('queue:no', pr({ queue: { state: 'QUEUED', position: 2 } })), false);
  assert.equal(ev('queue:no', pr()), true);
});

test('title: case-insensitive substring, regex with and without i, lists', () => {
  const snapshot = pr({ title: 'ACME-41234 Fix rounding error' });
  table(
    [['title', snapshot, [true, true, true, false, true, false, true]]],
    [
      'title:rounding',
      'title:"FIX ROUNDING"',
      'title:/ACME-4\\d{4}/',
      'title:/acme-4\\d{4}/',
      'title:/acme-4\\d{4}/i',
      'title:nothing,other',
      'title:nothing,/error$/',
    ],
    ev,
  );
});

test('branch: exact, glob and regex on headRefName', () => {
  const snapshot = pr({ head: 'feat/rounding' });
  table(
    [['feat/rounding', snapshot, [true, true, true, false, true, false, true]]],
    ['branch:feat/rounding', 'branch:FEAT/*', 'branch:feat/round?ng', 'branch:fix/*', 'branch:/^feat\\//', 'branch:/^FEAT/', 'branch:/^FEAT/i'],
    ev,
  );
});

test('repo: glob against nameWithOwner, case-insensitive', () => {
  assert.equal(ev('repo:acme/*-front', pr()), true);
  assert.equal(ev('repo:ACME/WEB-*', pr()), true);
  assert.equal(ev('repo:acme/*-front', pr({ repo: 'acme/api' })), false);
  assert.equal(ev('repo:acme/web-fron?', pr()), true);
  assert.equal(ev('-repo:acme/*-front', pr()), false);
  assert.equal(ev('repo:acme/api,acme/*-front', pr()), true);
  assert.equal(ev('repo:acme/api,acme/*-back', pr()), false);
});

test('repo: without owner and without defaultOwner compares the repository name', () => {
  const ctx = { ...CTX, defaultOwner: '' };
  const r = compile('author:@me repo:web-front', ctx);
  assert.deepEqual(r.warnings.map((w) => w.code), ['W-NO-OWNER']);
  assert.equal(r.server, 'is:pr is:open archived:false author:@me');
  assert.equal(r.localText, 'repo:web-front');
  assert.equal(evaluate(r.local, pr(), ctx), true);
  assert.equal(evaluate(r.local, pr({ repo: 'other/web-front' }), ctx), true);
  assert.equal(evaluate(r.local, pr({ repo: 'acme/web-back' }), ctx), false);
  const glob = compile('author:@me repo:web-*', ctx);
  assert.equal(evaluate(glob.local, pr(), ctx), true);
});

test('age and idle compare durations against ctx.now', () => {
  const snapshot = pr({ createdAt: iso(NOW - 3 * DAY), updatedAt: iso(NOW - 30 * HOUR) });
  table(
    [['age 3d, idle 30h', snapshot, [true, false, true, false, true, true, true, false, true]]],
    ['age:>2d', 'age:<2d', 'age:3d', 'idle:>2d', 'idle:1d', 'idle:>=30h', 'idle:12h..1d', 'idle:2d..3d', 'idle:<2w'],
    ev,
  );
  const later = { ...CTX, now: NOW + 2 * DAY };
  assert.equal(evaluate(local('idle:>2d'), snapshot, later), true);
});

test('B qualifiers evaluated locally keep their GitHub meaning', () => {
  const snapshot = pr({
    author: 'Alice',
    labels: ['needs review', 'UI'],
    base: 'master',
    head: 'feat/rounding',
    createdAt: '2026-11-20T08:30:00Z',
    updatedAt: iso(NOW - 3 * DAY),
  });
  const cases = [
    ['author:alice', true],
    ['author:bob,alice', true],
    ['author:@me', false],
    ['-author:alice', false],
    ['user:acme', true],
    ['org:ACME', true],
    ['org:other', false],
    ['repo:acme/web-front', true],
    ['repo:acme/web', false],
    ['label:"needs review"', true],
    ['label:ui', true],
    ['label:wip', false],
    ['-label:wip,blocked', true],
    ['base:master', true],
    ['head:feat/rounding', true],
    ['head:main', false],
    ['is:open', true],
    ['is:closed', false],
    ['is:merged', false],
    ['is:unmerged', true],
    ['is:draft', false],
    ['is:pr', true],
    ['draft:false', true],
    ['draft:true', false],
    ['created:2026-11-20', true],
    ['created:2026-11-21', false],
    ['created:>2026-11-19', true],
    ['created:>2026-11-20', false],
    ['created:>=2026-11-20', true],
    ['created:<2026-11-20', false],
    ['created:<=2026-11-20', true],
    ['created:2026-11-19..2026-11-20', true],
    ['created:2026-11-21..*', false],
    ['created:2026-11-20T08:30Z', true],
    ['created:2026-11-20T08:31Z', false],
    ['created:2026-11-20T09:30+01:00', true],
    ['updated:>=-7d', true],
    ['updated:>=-2d', false],
    ['updated:-14d..-1d', true],
    ['merged:>=-7d', false],
  ];
  for (const [q, expected] of cases) assert.equal(evAny(q, snapshot), expected, q);
  const merged = pr({ state: 'MERGED', mergedAt: iso(NOW - DAY), closedAt: iso(NOW - DAY) });
  for (const [q, expected] of [
    ['is:merged', true],
    ['is:closed', true],
    ['is:unmerged', false],
    ['is:open', false],
    ['merged:>=-7d', true],
    ['closed:>=-2d', true],
  ]) {
    assert.equal(evAny(q, merged), expected, `merged PR: ${q}`);
  }
  const closed = pr({ state: 'CLOSED', closedAt: iso(NOW - DAY) });
  assert.equal(evAny('state:closed', closed), true);
  assert.equal(evAny('state:closed', merged), false);
  assert.equal(evAny('state:merged', merged), true);
});

test('@me in local qualifiers resolves to ctx.viewer', () => {
  const mine = pr({ author: 'me', repo: 'me/dotfiles' });
  assert.equal(evAny('author:@me', mine), true);
  assert.equal(evAny('author:@me', mine, { ...CTX, viewer: 'bob' }), false);
  assert.equal(evAny('user:@me', mine), true);
});

test('negation, De Morgan and OR groups evaluate consistently', () => {
  const failing = pr({ ci: { state: 'FAILURE' } });
  const conflicting = pr({ mergeable: 'CONFLICTING' });
  const clean = pr();
  for (const snapshot of [failing, conflicting, clean]) {
    const direct = snapshot.ci.state === 'FAILURE' || snapshot.mergeable === 'CONFLICTING';
    assert.equal(ev('(ci:failing OR conflict:yes)', snapshot), direct);
    assert.equal(ev('-(ci:failing OR conflict:yes)', snapshot), !direct);
    assert.equal(ev('NOT (ci:failing OR conflict:yes)', snapshot), !direct);
    const both = snapshot.ci.state === 'FAILURE' && snapshot.mergeable === 'CONFLICTING';
    assert.equal(ev('-(ci:failing conflict:yes)', snapshot), !both);
    assert.equal(ev('--ci:failing', snapshot), snapshot.ci.state === 'FAILURE');
    assert.equal(ev('NOT -ci:failing', snapshot), snapshot.ci.state === 'FAILURE');
  }
  assert.equal(ev('(author:bob OR ci:failing)', failing), true);
  assert.equal(ev('(author:bob OR ci:failing)', clean), false);
  assert.equal(ev('(author:alice OR ci:failing)', clean), true);
});

test('missing snapshot fields do not throw', () => {
  const sparse = { id: 'PR_x', repo: 'acme/x', state: 'OPEN' };
  for (const q of ['ci:none', 'conflict:unknown', 'review:none', 'approvals:0', 'threads:0', 'unanswered:0', 'title:x', 'branch:x', 'idle:>1d', 'label:x', 'queue:no', 'behind:no']) {
    assert.doesNotThrow(() => evAny(q, sparse), q);
  }
  assert.equal(evAny('ci:none', sparse), true);
  assert.equal(evAny('idle:>1d', sparse), false);
  assert.equal(evAny('label:x', sparse), false);
});
