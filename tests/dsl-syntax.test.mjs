import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../package/contents/core/dsl/index.mjs';

const NOW = Date.UTC(2026, 11, 3, 10, 0, 0);
const CTX = {
  viewer: 'me',
  ignoredAuthors: [],
  now: NOW,
  defaultOwner: 'acme',
  aliases: {
    team: 'alice,bob,carol',
    fronts: 'repo:acme/web-front,acme/admin-front',
    nested: '$team,dave',
    group: '$fronts OR author:carol',
    a: '$b',
    b: '$a',
    self: 'mine $self',
    va: '$vb',
    vb: '$va',
    l1: '$l2',
    l2: '$l3',
    l3: '$l4',
    l4: '$l5',
    l5: 'mine',
    d1: '$d2',
    d2: '$d3',
    d3: '$d4',
    d4: '$d5',
    d5: '$d6',
    d6: 'mine',
    broken: '(mine',
    empty: '',
    badlist: 'alice bob',
  },
};
const D = 'is:pr is:open archived:false';
const codes = (list) => list.map((x) => x.code);

function syntaxError(q) {
  const r = compile(q, CTX);
  assert.equal(r.ok, false, q);
  assert.equal(r.errors.length, 1, q);
  return r.errors[0];
}

test('E-SYNTAX reports position and the expected element', () => {
  const cases = [
    ['mine (ci:failing', 5, 6, /Unclosed '\('/],
    ['mine (author:alice OR (ci:failing)', 5, 6, /Unclosed '\('/],
    ['mine)', 4, 5, /Unexpected '\)'/],
    ['mine OR', 7, 7, /after 'OR'/],
    ['OR mine', 0, 2, /found 'OR'/],
    ['mine OR OR author:bob', 8, 10, /after 'OR', found 'OR'/],
    ['mine AND', 8, 8, /after 'AND'/],
    ['NOT', 3, 3, /after 'NOT'/],
    ['mine - ci:failing', 5, 6, /after '-'/],
    ['mine -', 5, 6, /after '-'/],
    ['(mine -)', 6, 7, /after '-'/],
    ['mine ()', 6, 7, /inside/],
    ['mine label:"needs review', 11, 24, /Unclosed quote/],
    ['mine title:/abc', 11, 15, /Unclosed regex/],
    ['mine author:', 11, 12, /value after ':'/],
    ['mine author:alice,', 17, 18, /value after ','/],
    ['mine author:,alice', 11, 12, /value after ':'/],
    ['mine "a"b', 8, 9, /space after the closing quote/],
    ['mine label:a"b"', 12, 13, /Unexpected '"'/],
    ['mine -OR author:bob', 6, 8, /after '-', found 'OR'/],
  ];
  for (const [q, start, end, message] of cases) {
    const e = syntaxError(q);
    assert.equal(e.code, 'E-SYNTAX', q);
    assert.deepEqual([e.start, e.end], [start, end], q);
    assert.match(e.message, message, q);
  }
});

test('empty query has no scope', () => {
  assert.deepEqual(codes(compile('', CTX).errors), ['E-SCOPE']);
  assert.deepEqual(codes(compile('   ', CTX).errors), ['E-SCOPE']);
});

test('operator precedence: negation, then AND, then OR', () => {
  assert.equal(compile('author:alice OR author:bob label:x', CTX).canonical, '(author:alice OR (author:bob label:x))');
  assert.equal(compile('(author:alice OR author:bob) label:x', CTX).canonical, '(author:alice OR author:bob) label:x');
  assert.equal(compile('mine AND label:x', CTX).canonical, 'author:@me label:x');
  assert.equal(compile('-label:x mine', CTX).canonical, '-label:x author:@me');
  assert.equal(compile('mine NOT label:x OR label:y', CTX).canonical, '((author:@me -label:x) OR label:y)');
  assert.equal(compile('mine (NOT label:x OR label:y)', CTX).canonical, 'author:@me (-label:x OR label:y)');
});

test('De Morgan pushes negation to the leaves', () => {
  assert.equal(compile('mine -(label:a OR label:b)', CTX).server, `${D} author:@me -label:a -label:b`);
  assert.equal(compile('mine NOT (label:a label:b)', CTX).server, `${D} author:@me (-label:a OR -label:b)`);
  assert.equal(compile('mine -(label:a OR -(label:b OR label:c))', CTX).canonical, 'author:@me -label:a (label:b OR label:c)');
  assert.equal(compile('mine --label:a', CTX).canonical, 'author:@me label:a');
  assert.equal(compile('mine NOT -label:a', CTX).canonical, 'author:@me label:a');
  assert.equal(compile('mine NOT (ci:failing conflict:yes)', CTX).localText, '(-ci:failing OR -conflict:yes)');
  assert.equal(compile('mine -reviewer:alice', CTX).server, `${D} author:@me -review-requested:alice -reviewed-by:alice`);
  assert.equal(compile('mine -state:closed', CTX).server, 'is:pr archived:false author:@me (-is:closed OR -is:unmerged)');
});

test('lists expand to OR on the server; negated lists to AND', () => {
  assert.equal(compile('author:alice,bob', CTX).server, `${D} (author:alice OR author:bob)`);
  assert.equal(compile('mine -label:wip,blocked', CTX).server, `${D} author:@me -label:wip -label:blocked`);
  assert.equal(compile('mine (label:a OR -label:b,c)', CTX).server, `${D} author:@me (label:a OR (-label:b -label:c))`);
  assert.equal(compile('mine is:open,draft', CTX).server, 'is:pr archived:false author:@me (is:open OR is:draft)');
});

test('serialization flattens nested groups and removes duplicates', () => {
  assert.equal(compile('mine mine author:@me', CTX).server, `${D} author:@me`);
  assert.equal(compile('(author:alice OR (author:bob OR author:alice))', CTX).server, `${D} (author:alice OR author:bob)`);
  assert.equal(compile('((((mine))))', CTX).server, `${D} author:@me`);
  assert.equal(compile('author:alice,bob OR author:carol', CTX).server, `${D} (author:alice OR author:bob OR author:carol)`);
  assert.equal(compile('is:pr mine archived:false is:open', CTX).server, 'is:pr author:@me archived:false is:open');
  assert.equal(compile('mine (label:a (label:b label:c))', CTX).canonical, 'author:@me label:a label:b label:c');
});

test('values are quoted when they contain spaces or special characters', () => {
  assert.equal(compile('mine label:"needs review"', CTX).server, `${D} author:@me label:"needs review"`);
  assert.equal(compile('mine label:"a,b"', CTX).server, `${D} author:@me label:"a,b"`);
  assert.equal(compile('mine label:"bug"', CTX).server, `${D} author:@me label:bug`);
  assert.equal(compile('mine "rounding error" rounding', CTX).server, `${D} author:@me "rounding error" rounding`);
  assert.equal(compile('author:alice "mine"', CTX).canonical, 'author:alice "mine"');
  assert.equal(compile('mine "author:x"', CTX).canonical, 'author:@me "author:x"');
  assert.equal(compile('mine -"wip stuff"', CTX).server, `${D} author:@me -"wip stuff"`);
  assert.equal(compile('mine title:"say \\"hi\\""', CTX).localText, 'title:"say \\"hi\\""');
});

test('defaults: is:pr and archived:false always, is:open unless the state is given', () => {
  assert.equal(compile('mine', CTX).server, `${D} author:@me`);
  assert.equal(compile('mine state:open', CTX).server, 'is:pr archived:false author:@me is:open');
  assert.equal(compile('mine state:closed', CTX).server, 'is:pr archived:false author:@me is:closed is:unmerged');
  assert.equal(compile('mine state:merged', CTX).server, 'is:pr archived:false author:@me is:merged');
  assert.equal(compile('mine state:all', CTX).server, 'is:pr archived:false author:@me');
  assert.equal(compile('mine state:open,merged', CTX).server, 'is:pr archived:false author:@me (is:open OR is:merged)');
  assert.equal(compile('mine is:closed', CTX).server, 'is:pr archived:false author:@me is:closed');
  assert.equal(compile('mine -is:merged', CTX).server, 'is:pr archived:false author:@me -is:merged');
  assert.equal(compile('mine is:unmerged', CTX).server, 'is:pr archived:false author:@me is:unmerged');
  assert.equal(compile('mine is:draft', CTX).server, `${D} author:@me is:draft`);
  assert.equal(compile('mine archived:true', CTX).server, 'is:pr is:open author:@me archived:true');
});

test('relative dates become UTC timestamps on the server and stay relative elsewhere', () => {
  const cases = [
    ['mine updated:>=-30m', 'updated:>=2026-12-03T09:30:00Z'],
    ['mine updated:>-12h', 'updated:>2026-12-02T22:00:00Z'],
    ['mine created:<-2w', 'created:<2026-11-19T10:00:00Z'],
    ['mine created:-14d..-7d', 'created:2026-11-19T10:00:00Z..2026-11-26T10:00:00Z'],
    ['mine created:2026-11-01..*', 'created:2026-11-01..*'],
    ['mine created:>2026-11-01T08:00Z', 'created:>2026-11-01T08:00Z'],
    ['mine closed:2026-11-01', 'closed:2026-11-01'],
  ];
  for (const [q, tail] of cases) assert.equal(compile(q, CTX).server, `${D} author:@me ${tail}`, q);
  assert.equal(compile('mine updated:>=-30m', CTX).canonical, 'author:@me updated:>=-30m');
  const later = compile('mine merged:>=-7d is:merged', { ...CTX, now: NOW + 86400e3 });
  assert.equal(later.server, 'is:pr archived:false author:@me merged:>=2026-11-27T10:00:00Z is:merged');
});

test('repo sugar: defaultOwner, globs to user: plus local pattern, mixed lists', () => {
  assert.equal(compile('repo:web', CTX).server, `${D} repo:acme/web`);
  assert.equal(compile('repo:other/web', CTX).server, `${D} repo:other/web`);
  const glob = compile('repo:acme/*-front', CTX);
  assert.equal(glob.server, `${D} user:acme`);
  assert.equal(glob.localText, 'repo:acme/*-front');
  assert.deepEqual(codes(glob.warnings), ['W-BROAD']);
  const short = compile('mine repo:*-front', CTX);
  assert.equal(short.server, `${D} author:@me user:acme`);
  assert.equal(short.localText, 'repo:acme/*-front');
  const mixed = compile('repo:acme/api,acme/*-front', CTX);
  assert.equal(mixed.canonical, '(repo:acme/api OR repo:acme/*-front)');
  assert.equal(mixed.server, `${D} (repo:acme/api OR user:acme)`);
  assert.equal(mixed.localText, '(repo:acme/api OR repo:acme/*-front)');
  assert.equal(compile('repo:acme/*-front,other/*-front', CTX).server, `${D} (user:acme OR user:other)`);
  assert.deepEqual(codes(compile('repo:*/web', CTX).errors), ['E-SCOPE']);
  const neg = compile('mine -repo:acme/*-front', CTX);
  assert.equal(neg.server, `${D} author:@me`);
  assert.equal(neg.localText, '-repo:acme/*-front');
  const noOwner = compile('repo:web', { ...CTX, defaultOwner: '' });
  assert.deepEqual(codes(noOwner.errors), ['E-SCOPE']);
  assert.deepEqual(codes(noOwner.warnings), ['W-NO-OWNER']);
});

test('reviewer, status and app authors', () => {
  assert.equal(compile('reviewer:@me', CTX).server, `${D} (review-requested:@me OR reviewed-by:@me)`);
  assert.equal(compile('mine status:pending', CTX).localText, 'ci:pending');
  const app = compile('mine author:app/dependabot', CTX);
  assert.equal(app.server, `${D} author:@me author:app/dependabot`);
  assert.deepEqual(codes(compile('mine (author:app/dependabot OR ci:failing)', CTX).errors), ['E-MIX']);
  assert.equal(compile('mine (author:alice OR ci:failing)', CTX).localText, '(author:alice OR ci:failing)');
});

test('conjunct split: B leaves join either side, S with L in one group is E-MIX', () => {
  const r = compile('org:acme (author:alice OR ci:failing) (label:x OR approvals:>1) -is:draft', CTX);
  assert.equal(r.server, `${D} org:acme -is:draft`);
  assert.equal(r.localText, '(author:alice OR ci:failing) (label:x OR approvals:>1)');
  const mix = compile('org:acme ("rounding" OR ci:failing)', CTX);
  assert.deepEqual(codes(mix.errors), ['E-MIX']);
  assert.match(mix.errors[0].message, /"rounding".*"ci:failing"/);
  assert.deepEqual([mix.errors[0].start, mix.errors[0].end], [10, 34]);
  const doc = compile('org:acme (reviewed-by:alice OR ci:failing)', CTX);
  assert.match(doc.errors[0].message, /reviewed-by:alice.*ci:failing/);
  assert.deepEqual([doc.errors[0].start, doc.errors[0].end], [10, 41]);
  const two = compile('mine (involves:bob OR ci:failing) (is:public OR approvals:1)', CTX);
  assert.deepEqual(codes(two.errors), ['E-MIX', 'E-MIX']);
});

test('E-SCOPE: needs a positive scope leaf or an OR whose every branch has one', () => {
  for (const q of ['label:wip', '-author:alice', 'is:open', 'author:alice OR label:wip', '"rounding"', 'mine OR ci:failing', 'state:all']) {
    assert.deepEqual(codes(compile(q, CTX).errors), ['E-SCOPE'], q);
  }
  for (const q of ['assignee:alice', 'mentions:alice', 'commenter:alice', 'involves:alice', 'team-review-requested:acme/core', 'reviewed-by:alice', 'repo:acme/web', 'user:acme', '(author:alice label:x) OR (involves:bob label:y)']) {
    assert.deepEqual(codes(compile(q, CTX).errors), [], q);
  }
  assert.match(compile('label:wip', CTX).errors[0].message, /org:.*author:/);
});

test('W-BROAD when the scope is only org/user', () => {
  assert.deepEqual(codes(compile('org:acme', CTX).warnings), ['W-BROAD']);
  assert.deepEqual(codes(compile('user:acme label:x', CTX).warnings), ['W-BROAD']);
  assert.deepEqual(codes(compile('org:acme mine', CTX).warnings), []);
  assert.deepEqual(codes(compile('org:acme repo:acme/web', CTX).warnings), []);
  assert.deepEqual(codes(compile('org:acme (author:alice OR org:other)', CTX).warnings), ['W-BROAD']);
});

test('E-VALUE for bad local values, regexes, durations and dates', () => {
  const cases = [
    ['mine ci:red', 8, 11],
    ['mine conflict:maybe', 14, 19],
    ['mine review:lgtm', 12, 16],
    ['mine ready:true', 11, 15],
    ['mine status:error', 12, 17],
    ['mine state:draft', 11, 16],
    ['mine draft:maybe', 11, 16],
    ['mine approvals:many', 15, 19],
    ['mine threads:1.5', 13, 16],
    ['mine idle:2', 10, 11],
    ['mine age:>2y', 9, 12],
    ['mine updated:>=7d', 13, 17],
    ['mine created:2026-13-01', 13, 23],
    ['mine created:2026-02-30', 13, 23],
    ['mine created:2026-11-01T25:00Z', 13, 30],
    ['mine title:/a/g', 11, 15],
    ['mine title:/(/', 11, 14],
    ['mine title://', 11, 13],
    ['mine ci:failing,red', 16, 19],
  ];
  for (const [q, start, end] of cases) {
    const r = compile(q, CTX);
    assert.deepEqual(codes(r.errors), ['E-VALUE'], q);
    assert.deepEqual([r.errors[0].start, r.errors[0].end], [start, end], q);
  }
  assert.match(compile('mine ci:red', CTX).errors[0].message, /failing, pending, passing, none/);
  assert.deepEqual(codes(compile('mine -state:all', CTX).errors), ['E-VALUE']);
  assert.deepEqual(codes(compile('mine (state:all OR label:x)', CTX).errors), []);
});

test('E-VALUE for regex features the QML engine does not run correctly', () => {
  for (const q of ['mine title:/(?<=x)y/', 'mine title:/(?<!x)y/', 'mine title:/(?<id>\\d+)/', 'mine title:/\\p{L}/', 'mine branch:/\\P{L}/', 'mine title:/(a)\\k<a>/']) {
    const r = compile(q, CTX);
    assert.deepEqual(codes(r.errors), ['E-VALUE'], q);
    assert.match(r.errors[0].message, /does not support/, q);
  }
  for (const q of ['mine title:/[(?<]x/', 'mine title:/\\(?<x/', 'mine title:/(?:a|b)(?=c)(?!d)/']) {
    assert.deepEqual(codes(compile(q, CTX).errors), [], q);
  }
});

test('E-REGEX for regexes and wildcards where they are not supported', () => {
  const cases = [
    ['author:/an.*/', 7, 13],
    ['mine label:/wip/', 11, 16],
    ['mine label:wip*', 11, 15],
    ['author:al?ce', 7, 12],
    ['mine base:release/*', 10, 19],
    ['mine approved-by:b*', 17, 19],
    ['mine reviewer:a*', 14, 16],
    ['mine milestone:/v1/', 15, 19],
    ['mine foo:/x/', 9, 12],
  ];
  for (const [q, start, end] of cases) {
    const r = compile(q, CTX);
    assert.deepEqual(codes(r.errors), ['E-REGEX'], q);
    assert.deepEqual([r.errors[0].start, r.errors[0].end], [start, end], q);
  }
  assert.deepEqual(codes(compile('mine label:"wip*"', CTX).errors), []);
  assert.deepEqual(codes(compile('mine milestone:v1*', CTX).errors), []);
});

test('aliases: standalone expression, value lists and nesting', () => {
  assert.equal(compile('$fronts -author:@me', CTX).server, `${D} (repo:acme/web-front OR repo:acme/admin-front) -author:@me`);
  assert.equal(compile('author:$team', CTX).server, `${D} (author:alice OR author:bob OR author:carol)`);
  assert.equal(compile('author:$team', CTX).canonical, 'author:alice,bob,carol');
  assert.equal(compile('author:$nested', CTX).canonical, 'author:alice,bob,carol,dave');
  assert.equal(compile('author:$team,erin', CTX).canonical, 'author:alice,bob,carol,erin');
  assert.equal(
    compile('reviewer:$team', CTX).server,
    `${D} (review-requested:alice OR reviewed-by:alice OR review-requested:bob OR reviewed-by:bob OR review-requested:carol OR reviewed-by:carol)`,
  );
  assert.equal(compile('$group label:x', CTX).canonical, '(repo:acme/web-front,acme/admin-front OR author:carol) label:x');
  assert.equal(compile('mine -$group', CTX).canonical, 'author:@me -repo:acme/web-front,acme/admin-front -author:carol');
  assert.equal(compile('$l1', CTX).server, `${D} author:@me`);
});

test('E-ALIAS: unknown, cycles, too deep, broken alias text', () => {
  const cases = [
    ['$nope mine', 0, 5, /Unknown alias \$nope/],
    ['mine author:$nope', 12, 17, /Unknown alias/],
    ['$a', 0, 2, /cycle: \$a → \$b → \$a/],
    ['$self', 0, 5, /cycle: \$self → \$self/],
    ['author:$va', 7, 10, /cycle: \$va → \$vb → \$va/],
    ['$d1', 0, 3, /deeper than 5/],
    ['$empty mine', 0, 6, /empty/],
    ['$Bad mine', 0, 4, /Invalid alias name/],
  ];
  for (const [q, start, end, message] of cases) {
    const r = compile(q, CTX);
    assert.deepEqual(codes(r.errors), ['E-ALIAS'], q);
    assert.deepEqual([r.errors[0].start, r.errors[0].end], [start, end], q);
    assert.match(r.errors[0].message, message, q);
  }
  const broken = compile('mine $broken', CTX);
  assert.deepEqual(codes(broken.errors), ['E-SYNTAX']);
  assert.deepEqual([broken.errors[0].start, broken.errors[0].end], [5, 12]);
  assert.match(broken.errors[0].message, /In alias \$broken/);
  assert.deepEqual(codes(compile('author:$badlist', CTX).errors), ['E-SYNTAX']);
  assert.deepEqual(codes(compile('$nope mine', { ...CTX, aliases: undefined }).errors), ['E-ALIAS']);
});

test('W-LOWERCASE-OP: lowercase operators are text', () => {
  const r = compile('mine or author:bob', CTX);
  assert.deepEqual(codes(r.warnings), ['W-LOWERCASE-OP']);
  assert.equal(r.canonical, 'author:@me "or" author:bob');
  assert.equal(r.server, `${D} author:@me "or" author:bob`);
  assert.deepEqual(codes(compile('mine and label:x', CTX).warnings), ['W-LOWERCASE-OP']);
  assert.deepEqual(codes(compile('mine not label:x', CTX).warnings), ['W-LOWERCASE-OP']);
  assert.deepEqual(codes(compile('mine "or" label:x', CTX).warnings), []);
  assert.deepEqual(codes(compile('mine OR author:bob', CTX).warnings), []);
});

test('W-UNKNOWN-KEY passes the key to GitHub and suggests a close known key', () => {
  const typo = compile('mine autor:alice', CTX);
  assert.deepEqual(codes(typo.warnings), ['W-UNKNOWN-KEY']);
  assert.match(typo.warnings[0].message, /did you mean author:/);
  assert.equal(typo.server, `${D} author:@me autor:alice`);
  assert.match(compile('mine lable:wip', CTX).warnings[0].message, /did you mean label:/);
  assert.match(compile('mine reviwer:bob', CTX).warnings[0].message, /did you mean reviewer:/);
  assert.match(compile('mine aproved-by:bob', CTX).warnings[0].message, /did you mean approved-by:/);
  const far = compile('mine frobnicate:1', CTX);
  assert.deepEqual(codes(far.warnings), ['W-UNKNOWN-KEY']);
  assert.doesNotMatch(far.warnings[0].message, /did you mean/);
  for (const q of ['mine milestone:v1', 'mine language:go', 'mine no:label', 'mine comments:>10', 'mine in:title x', 'mine linked:issue']) {
    assert.deepEqual(codes(compile(q, CTX).warnings), [], q);
  }
  assert.equal(compile('mine comments:>10', CTX).server, `${D} author:@me comments:>10`);
});

test('W-SORT drops sort:, duplicate warnings are reported once', () => {
  const r = compile('mine sort:updated-desc', CTX);
  assert.deepEqual(codes(r.warnings), ['W-SORT']);
  assert.equal(r.server, `${D} author:@me`);
  assert.equal(r.canonical, 'author:@me');
  assert.deepEqual(codes(compile('mine sort:a sort:b', CTX).warnings), ['W-SORT']);
  assert.deepEqual(codes(compile('mine autor:a autor:a', CTX).warnings), ['W-UNKNOWN-KEY']);
});
