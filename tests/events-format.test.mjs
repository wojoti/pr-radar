import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatPopup, formatSummary, repoLabel } from '../package/contents/core/events/format.mjs';

const CTX = { viewer: 'me', ignoredAuthors: [], now: 0, defaultOwner: 'acme', aliases: {} };

const snap = (o = {}) => ({
  id: 'acme/api#7',
  repo: 'acme/api',
  number: 7,
  title: 'Fix currency format',
  url: 'https://github.com/acme/api/pull/7',
  author: 'alice',
  base: 'main',
  ...o,
});

const ev = (type, data = {}, prId = 'acme/api#7') => ({ type, prId, data });

test('repo label drops the owner only when it equals defaultOwner', () => {
  assert.equal(repoLabel('acme/api', 'acme'), 'api');
  assert.equal(repoLabel('acme/api', 'ACME'), 'api');
  assert.equal(repoLabel('globex/api', 'acme'), 'globex/api');
  assert.equal(repoLabel('acme/api', ''), 'acme/api');
  assert.equal(repoLabel('acme/api', undefined), 'acme/api');
});

test('title and text for every event type', () => {
  const cases = [
    [ev('ciFailed', { failing: ['phpunit', 'psalm'] }), 'CI failed · api #7', 'Fix currency format\nFailed: phpunit, psalm'],
    [ev('ciPassed'), 'CI passed · api #7', 'Fix currency format'],
    [ev('conflict'), 'Merge conflict · api #7', 'Fix currency format\nConflicts with main'],
    [ev('conflictResolved'), 'Conflict resolved · api #7', 'Fix currency format'],
    [ev('approved', { login: 'bob', decisionApproved: false }), 'Approved by bob · api #7', 'Fix currency format'],
    [ev('changesRequested', { login: 'carol' }), 'Changes requested by carol · api #7', 'Fix currency format'],
    [ev('comment', { authors: ['alice', 'bob'], count: 3, url: 'u' }), 'New comments · api #7', 'Fix currency format\n3 new from alice, bob'],
    [ev('readyToMerge'), 'Ready to merge · api #7', 'Fix currency format'],
    [ev('merged', { by: 'bob' }), 'Merged · api #7', 'Fix currency format\nby bob'],
    [ev('closed'), 'Closed · api #7', 'Fix currency format'],
    [ev('newPr', { watchId: 'w1' }), 'New PR in Team · api #7', 'Fix currency format\nby alice'],
    [ev('queueRemoved'), 'Removed from merge queue · api #7', 'Fix currency format'],
    [ev('behind'), 'Branch out of date · api #7', 'Fix currency format'],
  ];
  for (const [event, title, text] of cases) {
    assert.deepEqual(formatPopup([event], snap(), CTX, 'Team'), { eventId: event.type, title, text }, event.type);
  }
});

test('failing checks are listed up to three with the remainder count', () => {
  const r = formatPopup([ev('ciFailed', { failing: ['phpunit', 'psalm', 'lint', 'e2e', 'deptrac'] })], snap(), CTX, null);
  assert.equal(r.text, 'Fix currency format\nFailed: phpunit, psalm, lint (+2)');
  assert.equal(formatPopup([ev('ciFailed', { failing: [] })], snap(), CTX, null).text, 'Fix currency format');
});

test('repo of another owner is shown in full', () => {
  const r = formatPopup([ev('closed')], snap({ repo: 'globex/web', number: 12 }), CTX, null);
  assert.equal(r.title, 'Closed · globex/web #12');
});

test('approval that satisfies required reviews says so; several approvals are merged', () => {
  const one = formatPopup([ev('approved', { login: 'bob', decisionApproved: true })], snap(), CTX, null);
  assert.equal(one.text, 'Fix currency format\nRequired reviews satisfied');
  const two = formatPopup(
    [ev('approved', { login: 'bob', decisionApproved: false }), ev('approved', { login: 'carol', decisionApproved: true })],
    snap(), CTX, null,
  );
  assert.equal(two.title, 'Approved by bob, carol · api #7');
  assert.equal(two.text, 'Fix currency format\nRequired reviews satisfied');
});

test('newPr without a watch name and merged without a known author', () => {
  assert.equal(formatPopup([ev('newPr', { watchId: 'x' })], snap(), CTX, null).title, 'New PR · api #7');
  assert.equal(formatPopup([ev('merged', { by: null })], snap(), CTX, null).text, 'Fix currency format');
});

test('coalesced popup: first event is the headline, the rest are listed by importance', () => {
  const ready = formatPopup([ev('readyToMerge'), ev('ciPassed')], snap(), CTX, null);
  assert.deepEqual(ready, { eventId: 'readyToMerge', title: 'Ready to merge · api #7', text: 'Fix currency format\nCI passed' });

  const many = formatPopup(
    [
      ev('comment', { authors: ['bob'], count: 1, url: 'u' }),
      ev('ciPassed'),
      ev('merged', { by: 'carol' }),
      ev('ciFailed', { failing: ['a', 'b', 'c', 'd'] }),
      ev('approved', { login: 'bob', decisionApproved: true }),
      ev('conflict'),
    ],
    snap(), CTX, null,
  );
  assert.equal(many.eventId, 'comment');
  assert.equal(many.title, 'New comments · api #7');
  assert.equal(
    many.text,
    [
      'Fix currency format',
      '1 new from bob',
      'CI failed: a, b, c (+1)',
      'Merge conflict with main',
      'Approved by bob, required reviews satisfied',
      'Merged by carol',
      'CI passed',
    ].join('\n'),
  );

  const comments = formatPopup([ev('ciFailed', { failing: [] }), ev('comment', { authors: ['bob', 'alice'], count: 2 })], snap(), CTX, null);
  assert.equal(comments.title, 'CI failed · api #7');
  assert.equal(comments.text, 'Fix currency format\n2 new comments from bob, alice');
});

test('error popup', () => {
  assert.deepEqual(formatPopup([{ type: 'error', prId: null, data: {} }], null, CTX, null), {
    eventId: 'error',
    title: 'PR Radar: GitHub login lost',
    text: 'Run gh auth login',
  });
});

test('popup without a snapshot still has a headline', () => {
  assert.deepEqual(formatPopup([ev('closed')], null, CTX, null), { eventId: 'closed', title: 'Closed', text: '' });
});

test('summary counts changes, PRs and types', () => {
  const events = [
    ev('merged', { by: 'bob' }, 'p1'),
    ev('approved', { login: 'bob' }, 'p2'),
    ev('approved', { login: 'carol' }, 'p3'),
    ev('comment', { authors: ['alice'], count: 4 }, 'p3'),
    ev('ciFailed', { failing: ['x'] }, 'p4'),
  ];
  assert.deepEqual(formatSummary(events, null), {
    eventId: 'summary',
    title: 'PR Radar: 5 changes in 4 PRs',
    text: '1 CI failure, 4 new comments, 2 approvals, 1 merged',
  });
});

test('summary uses singular forms and mentions the start of the summarized period', () => {
  const startedAt = new Date(2026, 11, 2, 18, 42).getTime();
  assert.deepEqual(formatSummary([ev('closed', {}, 'p1')], startedAt), {
    eventId: 'summary',
    title: 'PR Radar: 1 change in 1 PR',
    text: '1 closed\nSince 2026-12-02 18:42',
  });
});
