import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile, compileFilter, evaluate } from '../package/contents/core/dsl/index.mjs';
import {
  assignGroups,
  compileGroupRule,
  compileGroupRules,
  normalizeGroupRule,
  normalizeGroupRules,
} from '../package/contents/core/engine/groups.mjs';
import { normalizeConfig } from '../package/contents/core/engine/config.mjs';
import { buildViewModel } from '../package/contents/core/engine/view.mjs';
import { createEngine } from '../package/contents/core/engine.mjs';
import { groupedItems, visibleRows } from '../package/contents/ui/components/uiformat.mjs';
import { checkGroup, groupSummary, parseGroups, serializeGroups } from '../package/contents/ui/config/configdata.mjs';

const NOW = Date.UTC(2026, 11, 3, 10, 0, 0);
const HOUR = 3600e3;
const iso = (ms) => new Date(ms).toISOString();
const CTX = { viewer: 'me', ignoredAuthors: [], now: NOW, defaultOwner: 'acme', aliases: { fronts: 'repo:acme/*-front' } };

let seq = 0;
function pr(over = {}) {
  seq += 1;
  return Object.assign(
    {
      id: `PR_${seq}`,
      repo: 'acme/web-front',
      number: seq,
      title: `Untitled ${seq}`,
      url: `https://example.invalid/acme/web-front/pull/${seq}`,
      author: 'me',
      state: 'OPEN',
      isDraft: false,
      createdAt: iso(NOW - 48 * HOUR),
      updatedAt: iso(NOW - seq * HOUR),
      mergedAt: null,
      closedAt: null,
      base: 'master',
      head: `feat/x-${seq}`,
      mergeable: 'MERGEABLE',
      reviewDecision: null,
      ci: { state: 'SUCCESS', failing: [], optionalFailing: [], requiredKnown: true },
      reviews: [],
      requested: [],
      threads: { total: 0, items: [] },
      comments: [],
      labels: [],
      queue: null,
      fetchedAt: NOW,
      detailsAt: NOW,
    },
    over,
  );
}

const TASK = { id: 'g-task', name: 'Task', by: 'title', pattern: '\\bACME-\\d+', minSize: 2 };

test('title: wildcard is a whole-title glob, quoted text stays a substring', () => {
  const p = pr({ title: 'feat(api): ACME-123 add limits' });
  const hit = (q) => evaluate(compile(`mine ${q}`, CTX).local, p, CTX);
  assert.equal(hit('title:*ACME-123*'), true);
  assert.equal(hit('title:feat*'), true);
  assert.equal(hit('title:ACME*'), false);
  assert.equal(hit('title:*acme-12?*'), true);
  assert.equal(hit('title:"*ACME*"'), false);
  assert.equal(hit('title:ACME-123'), true);
  assert.equal(compile('mine title:*ACME-*', CTX).localText, 'title:*ACME-*');
});

test('compileFilter: local-only expressions, aliases, and GitHub-only qualifiers rejected', () => {
  const empty = compileFilter('  ', CTX);
  assert.equal(empty.ok, true);
  assert.equal(empty.local, null);

  const r = compileFilter('$fronts author:alice,bob -label:wip', CTX);
  assert.equal(r.ok, true);
  assert.equal(r.canonical, 'repo:acme/*-front author:alice,bob -label:wip');
  assert.equal(evaluate(r.local, pr({ author: 'bob' }), CTX), true);
  assert.equal(evaluate(r.local, pr({ author: 'bob', repo: 'acme/api' }), CTX), false);
  assert.equal(evaluate(r.local, pr({ author: 'bob', labels: ['wip'] }), CTX), false);

  const mine = compileFilter('mine', CTX);
  assert.equal(evaluate(mine.local, pr({ author: 'me' }), CTX), true);
  assert.equal(evaluate(mine.local, pr({ author: 'alice' }), CTX), false);

  for (const [q, text] of [['involves:@me', 'involves:@me'], ['repo:acme/api rounding', 'rounding'], ['review-requested:alice', 'review-requested:alice']]) {
    const bad = compileFilter(q, CTX);
    assert.equal(bad.ok, false, q);
    assert.equal(bad.errors[0].code, 'E-LOCAL', q);
    assert.ok(bad.errors[0].message.includes(text), q);
    assert.equal(q.slice(bad.errors[0].start, bad.errors[0].end), text, q);
  }
  assert.equal(compileFilter('title:/(/', CTX).errors[0].code, 'E-VALUE');
  assert.equal(compileFilter('(repo:x', CTX).errors[0].code, 'E-SYNTAX');
  assert.equal(compileFilter('$nope', CTX).errors[0].code, 'E-ALIAS');
});

test('normalizeGroupRules: defaults, clamping and problems', () => {
  assert.deepEqual(normalizeGroupRule({}, 2), { id: 'g-3', name: 'Group 3', filter: '', by: 'none', pattern: '', minSize: 1, enabled: true });
  assert.equal(normalizeGroupRule({ by: 'label' }).by, 'none');
  assert.equal(normalizeGroupRule({ minSize: 0 }).minSize, 1);
  assert.equal(normalizeGroupRule({ minSize: 500 }).minSize, 99);
  assert.equal(normalizeGroupRule({ enabled: false }).enabled, false);
  const problems = [];
  const rules = normalizeGroupRules([{ id: 'a' }, { id: 'a' }, 7], problems);
  assert.equal(rules.length, 1);
  assert.deepEqual(problems, ['groups: duplicate id "a"', 'groups[2]: not an object']);
  const p2 = [];
  assert.deepEqual(normalizeGroupRules({}, p2), []);
  assert.deepEqual(p2, ['groups: expected an array']);
  assert.deepEqual(normalizeGroupRules(undefined, []), []);
});

test('compileGroupRule: pattern is required, validated and case-insensitive', () => {
  assert.equal(compileGroupRule(TASK, CTX).ok, true);
  assert.equal(compileGroupRule(TASK, CTX).regex.flags, 'i');
  const none = compileGroupRule({ by: 'title', pattern: ' ' }, CTX);
  assert.equal(none.ok, false);
  assert.equal(none.errors[0].field, 'pattern');
  assert.match(compileGroupRule({ by: 'branch', pattern: '(' }, CTX).errors[0].message, /Invalid regex/);
  assert.match(compileGroupRule({ by: 'title', pattern: '(?<=x)y' }, CTX).errors[0].message, /lookbehind/);
  assert.equal(compileGroupRule({ by: 'repo', pattern: '(' }, CTX).ok, true);
  const both = compileGroupRule({ by: 'title', pattern: '', filter: 'involves:@me' }, CTX);
  assert.deepEqual(both.errors.map((e) => e.field), ['filter', 'pattern']);
});

test('assignGroups: one group per task key across repositories, smaller groups stay plain', () => {
  const a = pr({ title: 'feat(api): ACME-10 limits', repo: 'acme/api' });
  const b = pr({ title: 'fix: ACME-11 typo' });
  const c = pr({ title: 'feat(web): acme-10 limits form' });
  const d = pr({ title: 'chore: bump deps' });
  const { groups, byPr } = assignGroups([a, b, c, d], compileGroupRules([TASK], CTX), CTX);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0], { key: 'g-task:acme-10', label: 'ACME-10', rule: 'Task', ruleId: 'g-task', by: 'title', prIds: [a.id, c.id] });
  assert.deepEqual(byPr, { [a.id]: 'g-task:acme-10', [c.id]: 'g-task:acme-10' });
});

test('assignGroups: first matching rule wins, leftovers fall through, order follows the list', () => {
  const a = pr({ title: 'ACME-1 one', repo: 'acme/api' });
  const b = pr({ title: 'no key', repo: 'acme/api' });
  const c = pr({ title: 'ACME-2 two', repo: 'acme/web-front' });
  const d = pr({ title: 'ACME-1 again', repo: 'acme/web-front' });
  const e = pr({ title: 'other', repo: 'acme/web-front' });
  const rules = compileGroupRules(
    [TASK, { id: 'g-front', name: 'Fronts', filter: '$fronts', by: 'none' }, { id: 'g-repo', name: 'Repo', by: 'repo', minSize: 1 }],
    CTX,
  );
  const { groups } = assignGroups([b, a, c, d, e], rules, CTX);
  assert.deepEqual(
    groups.map((g) => [g.key, g.label, g.prIds]),
    [
      ['g-repo:acme/api', 'api', [b.id]],
      ['g-task:acme-1', 'ACME-1', [a.id, d.id]],
      ['g-front:', 'Fronts', [c.id, e.id]],
    ],
  );
});

test('assignGroups: disabled and broken rules are skipped; author and base keys', () => {
  const a = pr({ author: 'Alice', base: 'release/1' });
  const b = pr({ author: 'alice', base: 'master' });
  const rules = compileGroupRules(
    [
      Object.assign({}, TASK, { enabled: false }),
      { id: 'bad', by: 'title', pattern: '' },
      { id: 'g-author', name: 'Author', by: 'author', minSize: 2 },
    ],
    CTX,
  );
  assert.deepEqual(assignGroups([a, b], rules, CTX).groups.map((g) => [g.key, g.label]), [['g-author:alice', 'Alice']]);
  const base = assignGroups([a, b], compileGroupRules([{ id: 'g-base', by: 'base' }], CTX), CTX).groups;
  assert.deepEqual(base.map((g) => g.label), ['release/1', 'master']);
});

test('buildViewModel: rows carry their group; drafts and finished are grouped separately', () => {
  const a = pr({ title: 'ACME-7 api part', repo: 'acme/api' });
  const b = pr({ title: 'ACME-7 front part' });
  const c = pr({ title: 'ACME-7 draft part', isDraft: true });
  const d = pr({ title: 'ACME-8 draft one', isDraft: true });
  const e = pr({ title: 'ACME-8 draft two', isDraft: true });
  const f = pr({ title: 'ACME-7 merged part', state: 'MERGED', mergedAt: iso(NOW - HOUR) });
  const snapshots = { [a.id]: a, [b.id]: b, [c.id]: c, [d.id]: d, [e.id]: e, [f.id]: f };
  const membership = { mine: { [a.id]: {}, [b.id]: {}, [c.id]: {}, [d.id]: {}, [e.id]: {}, [f.id]: {} } };
  const vm = buildViewModel({
    watches: [{ id: 'mine', name: 'My PRs', query: 'mine', enabled: true, inBadge: true }],
    snapshots,
    membership,
    groups: compileGroupRules([TASK], CTX),
    ctx: CTX,
    now: NOW,
  });
  const s = vm.sections[0];
  assert.deepEqual(s.groups, [
    { key: 'g-task:acme-7', label: 'ACME-7', rule: 'Task', by: 'title', prIds: [a.id, b.id] },
    { key: 'drafts/g-task:acme-8', label: 'ACME-8', rule: 'Task', by: 'title', prIds: [d.id, e.id] },
  ]);
  assert.deepEqual(s.rows.map((r) => r.group), ['g-task:acme-7', 'g-task:acme-7']);
  assert.deepEqual(s.drafts.map((r) => [r.prId, r.group]), [[c.id, null], [d.id, 'drafts/g-task:acme-8'], [e.id, 'drafts/g-task:acme-8']]);
  assert.deepEqual(s.finished.map((r) => r.group), [null]);
  const plain = buildViewModel({ watches: [{ id: 'mine', name: 'My PRs', enabled: true }], snapshots, membership, ctx: CTX, now: NOW });
  assert.deepEqual(plain.sections[0].groups, []);
  assert.deepEqual(plain.sections[0].rows.map((r) => r.group), [null, null]);
});

test('normalizeConfig and engine.configure: groupsJson parsed, broken rules reported', () => {
  const cfg = normalizeConfig({ groupsJson: JSON.stringify([TASK]) });
  assert.deepEqual(cfg.groups, [normalizeGroupRule(TASK, 0)]);
  assert.deepEqual(normalizeConfig({}).groups, []);
  const bad = normalizeConfig({ groupsJson: '[{' });
  assert.deepEqual(bad.groups, []);
  assert.ok(bad.problems.includes('groups: invalid JSON'));

  const engine = createEngine({ request: () => Promise.reject(new Error('offline')), store: {}, now: () => NOW });
  const result = engine.configure({ groupsJson: JSON.stringify([TASK, { id: 'g2', name: 'Broken', filter: 'involves:@me' }]) });
  assert.equal(result.problems.length, 1);
  assert.match(result.problems[0], /^group "Broken": E-LOCAL: /);
});

test('uiformat: grouped display items and keyboard order honour collapsed groups', () => {
  const row = (id, group, level) => ({ prId: id, title: id, group: group ?? null, level: level || 'waiting' });
  const groups = [{ key: 'g:1', label: 'ACME-1', rule: 'Task', prIds: ['a', 'c'] }];
  const rows = [row('a', 'g:1', 'action'), row('b'), row('c', 'g:1', 'ready'), row('d', 'g:missing')];
  const items = groupedItems(rows, groups);
  assert.deepEqual(items.map((i) => (i.kind === 'group' ? `${i.label}[${i.rows.map((r) => r.prId)}]` : i.row.prId)), ['ACME-1[a,c]', 'b', 'd']);
  assert.deepEqual(items[0].counts, { action: 1, waiting: 0, ready: 1 });
  const drafts = [row('x'), row('y', 'drafts/g:2'), row('z', 'drafts/g:2')];
  const all = groups.concat([{ key: 'drafts/g:2', label: 'ACME-2', rule: 'Task', prIds: ['y', 'z'] }]);
  const sections = [{ watchId: 'w', rows, groups: all, drafts, finished: [] }];
  assert.deepEqual(visibleRows(sections, '', {}, true).map((r) => r.key), ['w|a', 'w|c', 'w|b', 'w|d']);
  assert.deepEqual(visibleRows(sections, '', { 'w|group:g:1': false }, true).map((r) => r.key), ['w|b', 'w|d']);
  assert.deepEqual(visibleRows(sections, 'c', { 'w|group:g:1': false }, true).map((r) => r.key), ['w|c']);
  assert.deepEqual(visibleRows(sections, '', { 'w|group:g:1': false }, false).map((r) => r.key), ['w|b', 'w|d', 'w|x', 'w|y', 'w|z']);
  assert.deepEqual(
    visibleRows(sections, '', { 'w|group:g:1': false, 'w|group:drafts/g:2': false }, false).map((r) => r.key),
    ['w|b', 'w|d', 'w|x'],
  );
});

test('configdata: groups round-trip and checks for the settings page', () => {
  const parsed = parseGroups(JSON.stringify([TASK, { id: 'g-task', by: 'repo' }, 'x']));
  assert.equal(parsed.error, null);
  assert.equal(parsed.groups.length, 2);
  assert.notEqual(parsed.groups[1].id, 'g-task');
  assert.deepEqual(JSON.parse(serializeGroups(parsed.groups))[0], normalizeGroupRule(TASK, 0));
  assert.match(parseGroups('{').error, /not valid JSON/);
  assert.equal(groupSummary(TASK), 'by title /\\bACME-\\d+/ · min 2');
  assert.equal(groupSummary({ by: 'none', filter: 'repo:acme/*-front' }), 'by one group · filter repo:acme/*-front');
  const ok = checkGroup(TASK, CTX);
  assert.equal(ok.ok, true);
  assert.equal(ok.error, '');
  const bad = checkGroup({ by: 'title', pattern: '(', filter: 'involves:@me' }, CTX);
  assert.equal(bad.filterError.code, 'E-LOCAL');
  assert.match(bad.patternError, /Invalid regex/);
  assert.match(bad.error, /^E-LOCAL: /);
  assert.match(checkGroup({ by: 'title', pattern: '' }, CTX).error, /^Pattern: A pattern is required/);
});
