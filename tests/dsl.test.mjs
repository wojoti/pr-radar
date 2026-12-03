import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile, evaluate } from '../package/contents/core/dsl/index.mjs';

const NOW = Date.UTC(2026, 11, 3, 10, 0, 0);
const CTX = {
  viewer: 'me',
  ignoredAuthors: [],
  now: NOW,
  defaultOwner: 'acme',
  aliases: {
    zespol: 'alice,bob,carol',
    fronty: 'repo:acme/web-front,acme/admin-front,acme/mobile-front',
  },
};
const D = 'is:pr is:open archived:false';

const GOLDEN = [
  { n: 1, q: 'mine', server: `${D} author:@me` },
  { n: 2, q: 'author:alice,bob org:acme', server: `${D} (author:alice OR author:bob) org:acme` },
  { n: 3, q: 'mine repo:acme/*-front', server: `${D} author:@me user:acme`, local: 'repo:acme/*-front' },
  {
    n: 4,
    q: 'reviewer:alice,bob org:acme',
    server: `${D} (review-requested:alice OR reviewed-by:alice OR review-requested:bob OR reviewed-by:bob) org:acme`,
  },
  { n: 5, q: 'mine title:/ACME-4\\d{4}/', server: `${D} author:@me`, local: 'title:/ACME-4\\d{4}/' },
  { n: 6, q: 'mine -label:wip ci:failing', server: `${D} author:@me -label:wip`, local: 'ci:failing' },
  {
    n: 7,
    q: '(author:@me OR review-requested:@me) org:acme',
    server: `${D} (author:@me OR review-requested:@me) org:acme`,
  },
  {
    n: 8,
    q: 'mine (ci:failing OR conflict:yes OR review:changes)',
    server: `${D} author:@me`,
    local: '(ci:failing OR conflict:yes OR review:changes)',
  },
  {
    n: 9,
    q: 'org:acme (author:alice OR ci:failing)',
    server: `${D} org:acme`,
    local: '(author:alice OR ci:failing)',
    warnings: ['W-BROAD'],
  },
  { n: 10, q: 'org:acme (reviewed-by:alice OR ci:failing)', errors: ['E-MIX'] },
  { n: 11, q: 'mine -(label:wip OR is:draft)', server: `${D} author:@me -label:wip -is:draft` },
  {
    n: 12,
    q: 'mine is:merged merged:>=-7d',
    server: 'is:pr archived:false author:@me is:merged merged:>=2026-11-26T10:00:00Z',
  },
  {
    n: 13,
    q: '$fronty -author:@me',
    server: `${D} (repo:acme/web-front OR repo:acme/admin-front OR repo:acme/mobile-front) -author:@me`,
  },
  { n: 14, q: 'involves:@me -author:@me idle:>2d', server: `${D} involves:@me -author:@me`, local: 'idle:>2d' },
  { n: 15, q: 'review-requested:@me -is:draft', server: `${D} review-requested:@me -is:draft` },
  {
    n: 16,
    q: 'label:"needs review" repo:billing-service',
    server: `${D} label:"needs review" repo:acme/billing-service`,
  },
  {
    n: 17,
    q: 'mine approved-by:alice,bob threads:0',
    server: `${D} author:@me`,
    local: 'approved-by:alice,bob threads:0',
  },
  { n: 18, q: 'ci:failing', errors: ['E-SCOPE'] },
  { n: 19, q: 'author:@me OR ci:failing', errors: ['E-SCOPE'] },
  // docs/04 §10 lists no remark here, but §12 defines W-BROAD for a scope made only of org/user
  {
    n: 20,
    q: 'org:acme in:title "rounding error"',
    server: `${D} org:acme in:title "rounding error"`,
    warnings: ['W-BROAD'],
  },
];

for (const g of GOLDEN) {
  test(`docs/04 §10 example ${g.n}: ${g.q}`, () => {
    const r = compile(g.q, CTX);
    assert.deepEqual(r.errors.map((e) => e.code), g.errors ?? []);
    assert.deepEqual(r.warnings.map((w) => w.code), g.warnings ?? []);
    assert.equal(r.ok, !g.errors);
    assert.equal(r.server, g.server ?? '');
    assert.equal(r.localText, g.local ?? '');
    if (g.local) assert.ok(r.local && typeof r.local === 'object');
    else assert.equal(r.local, null);
  });
}

test('docs/04 §7 result example: canonical, server, local and needs', () => {
  const r = compile('mine repo:acme/*-front ci:failing', CTX);
  assert.equal(r.ok, true);
  assert.equal(r.canonical, 'author:@me repo:acme/*-front ci:failing');
  assert.equal(r.server, 'is:pr is:open archived:false author:@me user:acme');
  assert.equal(r.localText, 'repo:acme/*-front ci:failing');
  assert.deepEqual(r.needs, { details: true, mergeState: false });
  assert.deepEqual(r.warnings, []);
});

test('result has the contract shape', () => {
  const ok = compile('mine', CTX);
  assert.deepEqual(Object.keys(ok).sort(), ['canonical', 'errors', 'local', 'localText', 'needs', 'ok', 'server', 'warnings']);
  assert.deepEqual(ok.needs, { details: false, mergeState: false });
  const bad = compile('mine (', CTX);
  assert.equal(bad.ok, false);
  assert.equal(bad.server, '');
  assert.equal(bad.local, null);
  for (const e of bad.errors) assert.deepEqual(Object.keys(e).sort(), ['code', 'end', 'message', 'start']);
});

test('canonical form expands sugar but keeps lists and relative dates', () => {
  assert.equal(compile('author:alice,bob org:acme', CTX).canonical, 'author:alice,bob org:acme');
  assert.equal(compile('mine is:merged merged:>=-7d', CTX).canonical, 'author:@me is:merged merged:>=-7d');
  assert.equal(compile('mine status:failure', CTX).canonical, 'author:@me ci:failing');
  assert.equal(compile('mine review:changes_requested', CTX).canonical, 'author:@me review:changes');
  assert.equal(compile('label:"needs review" repo:billing-service', CTX).canonical, 'label:"needs review" repo:acme/billing-service');
  assert.equal(compile('mine -(label:wip OR is:draft)', CTX).canonical, 'author:@me -label:wip -is:draft');
});

test('needs flags follow the local qualifiers', () => {
  assert.deepEqual(compile('mine', CTX).needs, { details: false, mergeState: false });
  assert.deepEqual(compile('mine ci:failing', CTX).needs, { details: true, mergeState: false });
  assert.deepEqual(compile('mine behind:yes', CTX).needs, { details: true, mergeState: true });
  assert.deepEqual(compile('mine (ready:yes OR ci:failing)', CTX).needs, { details: true, mergeState: true });
});

test('compiled local AST is plain data and evaluates the same after a JSON round trip', () => {
  const r = compile('mine title:/rounding/i -label:wip,blocked idle:<3d (ci:failing OR approvals:>=2)', CTX);
  assert.equal(r.ok, true);
  assert.equal(r.server, 'is:pr is:open archived:false author:@me -label:wip -label:blocked');
  assert.equal(r.localText, 'title:/rounding/i idle:<3d (ci:failing OR approvals:>=2)');
  const copy = JSON.parse(JSON.stringify(r.local));
  const snapshot = {
    repo: 'acme/web',
    title: 'Fix Rounding',
    author: 'me',
    state: 'OPEN',
    labels: ['ui'],
    updatedAt: '2026-12-02T10:00:00Z',
    ci: { state: 'FAILURE' },
    reviews: [],
  };
  assert.equal(evaluate(r.local, snapshot, CTX), true);
  assert.equal(evaluate(copy, snapshot, CTX), true);
  const other = Object.assign({}, snapshot, { ci: { state: 'SUCCESS' } });
  assert.equal(evaluate(r.local, other, CTX), false);
  assert.equal(evaluate(copy, other, CTX), false);
});

test('evaluate(null) is true', () => {
  assert.equal(evaluate(null, {}, CTX), true);
  assert.equal(evaluate(compile('mine', CTX).local, {}, CTX), true);
});
