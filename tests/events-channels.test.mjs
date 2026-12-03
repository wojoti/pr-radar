import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EVENT_TYPES,
  TEMPLATES,
  clearProfile,
  DEFAULT_BLINK_SHORT_MS,
  defaultNotifySettings,
  makeProfile,
  shortBlinkMs,
} from '../package/contents/core/events/presets.mjs';
import { diffEvents } from '../package/contents/core/events/diff.mjs';
import { resolveSignals } from '../package/contents/core/events/channels.mjs';

const CTX = { viewer: 'me', ignoredAuthors: [], now: 0, defaultOwner: 'acme', aliases: {} };
const NOW = 1_000_000;

const snapshot = (n, o = {}) => ({
  id: `p${n}`,
  repo: 'acme/api',
  number: n,
  title: `Change ${n}`,
  url: `https://github.com/acme/api/pull/${n}`,
  author: 'me',
  base: 'main',
  ...o,
});

const SNAPSHOTS = {};
for (let n = 1; n <= 8; n += 1) SNAPSHOTS[`p${n}`] = snapshot(n);

const ev = (type, prId, data = {}) => ({ type, prId, data });
const cell = (blink, popup, sound = null) => ({ blink, popup, sound });
const ids = (n) => Array.from({ length: n }, (_, i) => `p${i + 1}`);

function profileWith(id, events) {
  const p = makeProfile(null, id, id);
  for (const type of Object.keys(events)) p.events[type] = events[type];
  return p;
}

const PROFILES = {
  'p-mine': makeProfile('own', 'p-mine', 'My PRs'),
  'p-others': makeProfile('others', 'p-others', 'Others'),
  'p-silent': makeProfile('silent', 'p-silent', 'Silent'),
};

const WATCHES = [
  { id: 'mine', name: 'My PRs', query: 'author:@me', profile: 'p-mine', inBadge: true, enabled: true },
  { id: 'team', name: 'Team', query: 'org:acme', profile: 'p-others', inBadge: false, enabled: true },
];

function resolve(o = {}) {
  return resolveSignals({
    events: [],
    snapshots: SNAPSHOTS,
    watches: WATCHES,
    profiles: PROFILES,
    membershipPrev: {},
    membershipCurr: { mine: new Set(ids(8)) },
    muted: new Set(),
    settings: defaultNotifySettings(),
    dnd: { inhibited: false, soundsInhibited: false },
    lastSoundAt: null,
    now: NOW,
    startupSummary: false,
    startedAt: null,
    ctx: CTX,
    ...o,
  });
}

test('EVENT_TYPES follow the importance order', () => {
  assert.deepEqual([...EVENT_TYPES], [
    'ciFailed', 'conflict', 'changesRequested', 'queueRemoved', 'comment', 'approved', 'readyToMerge',
    'merged', 'closed', 'ciPassed', 'conflictResolved', 'newPr', 'behind',
  ]);
});

test('templates match the preset table', () => {
  const S = 'short';
  const P = 'persistent';
  const T = 'transient';
  const own = {
    ciFailed: cell(S, P, 'builtin:ci-failed'),
    ciPassed: cell(S, T),
    conflict: cell(S, P, 'builtin:conflict'),
    conflictResolved: cell(S, T),
    approved: cell(S, T, 'builtin:approved'),
    changesRequested: cell(S, P, 'builtin:changes-requested'),
    comment: cell(S, T, 'builtin:comment'),
    readyToMerge: cell(S, T, 'builtin:ready'),
    merged: cell(S, T, 'builtin:merged'),
    closed: cell(S, T),
    newPr: cell('off', 'off'),
    queueRemoved: cell(S, P, 'builtin:ci-failed'),
    behind: cell(S, 'off'),
  };
  assert.deepEqual(TEMPLATES.own.events, own);
  for (const type of EVENT_TYPES) {
    const expectedOthers = {
      ciFailed: cell('off', T),
      merged: cell('off', T),
      closed: cell('off', T),
      newPr: cell(S, T, 'builtin:new-pr'),
    }[type] ?? cell('off', 'off');
    assert.deepEqual(TEMPLATES.others.events[type], expectedOthers, type);
    assert.deepEqual(TEMPLATES.silent.events[type], cell('off', 'off'), type);
  }
  const soundNames = new Set(['ci-failed', 'conflict', 'changes-requested', 'comment', 'approved', 'ready', 'merged', 'ci-passed', 'new-pr', 'closed', 'error']);
  for (const t of Object.values(TEMPLATES)) {
    for (const c of Object.values(t.events)) {
      if (c.sound) assert.ok(soundNames.has(c.sound.replace(/^builtin:/, '')), c.sound);
    }
  }
});

test('Own PRs blinks short on every change event and no template blinks until seen', () => {
  for (const type of EVENT_TYPES) assert.equal(TEMPLATES.own.events[type].blink, type === 'newPr' ? 'off' : 'short', type);
  for (const id of Object.keys(TEMPLATES)) {
    for (const type of EVENT_TYPES) assert.notEqual(TEMPLATES[id].events[type].blink, 'untilSeen', `${id}.${type}`);
  }
});

test('short blink window covers two pulse cycles of the tray animation', () => {
  assert.equal(shortBlinkMs(2000), 2200);
  assert.equal(shortBlinkMs(1000), 1100);
  assert.equal(shortBlinkMs(0), DEFAULT_BLINK_SHORT_MS, 'animations off: fallback cycle');
  assert.equal(shortBlinkMs(undefined), DEFAULT_BLINK_SHORT_MS);
  assert.equal(DEFAULT_BLINK_SHORT_MS, 2200);
  for (const cycle of [500, 2000, 4000, 10000]) {
    const ms = shortBlinkMs(cycle);
    assert.ok(ms > cycle && ms < 2 * cycle, `ends inside the second cycle of ${cycle} ms`);
  }
});

test('makeProfile copies a template, clearProfile switches every channel off', () => {
  const p = makeProfile('own', 'p1', 'Mine');
  assert.equal(p.id, 'p1');
  assert.equal(p.name, 'Mine');
  p.events.ciFailed.popup = 'off';
  assert.equal(TEMPLATES.own.events.ciFailed.popup, 'persistent');
  assert.ok(Object.isFrozen(TEMPLATES.own.events.ciFailed));
  assert.equal(makeProfile('others', 'p2').name, 'Others: basic');

  const empty = makeProfile('nope', 'p3', 'Empty');
  for (const type of EVENT_TYPES) assert.deepEqual(empty.events[type], cell('off', 'off'));

  const cleared = clearProfile(makeProfile('own', 'p4', 'Own copy'));
  assert.equal(cleared.id, 'p4');
  assert.equal(cleared.name, 'Own copy');
  assert.deepEqual(Object.keys(cleared.events), [...EVENT_TYPES]);
  for (const type of EVENT_TYPES) assert.deepEqual(cleared.events[type], cell('off', 'off'));
});

test('default notification settings', () => {
  assert.deepEqual(defaultNotifySettings(), {
    soundVolume: 70,
    soundMinGapSec: 3,
    soundsInDnd: false,
    blinkInDnd: true,
    blinkShortMs: 2200,
    startupSummarySound: false,
    coalesceThreshold: 5,
    absenceSummary: true,
    error: { blink: 'off', popup: 'persistent', sound: 'builtin:error' },
    ignoredAuthors: [],
  });
  assert.notEqual(defaultNotifySettings().error, defaultNotifySettings().error);
});

test('single event with the own profile', () => {
  const r = resolve({ events: [ev('ciFailed', 'p1', { failing: ['phpunit'] })] });
  assert.deepEqual(r, {
    popups: [{
      eventId: 'ciFailed',
      prId: 'p1',
      title: 'CI failed · api #1',
      text: 'Change 1\nFailed: phpunit',
      persistent: true,
      url: 'https://github.com/acme/api/pull/1',
      checksUrl: 'https://github.com/acme/api/pull/1/checks',
      actions: ['openChecks', 'mutePr'],
    }],
    sound: 'builtin:ci-failed',
    soundAt: NOW,
    blink: { mode: 'short', prIds: ['p1'] },
    unseen: { p1: ['ciFailed'] },
  });
});

test('several watches: strongest value per channel, sound from the first watch that has one', () => {
  const profiles = {
    ...PROFILES,
    x: profileWith('x', { ciFailed: cell('short', 'off', 'builtin:x') }),
    y: profileWith('y', { ciFailed: cell('off', 'off', 'builtin:y') }),
  };
  const watches = [
    { id: 'team', name: 'Team', profile: 'p-others', enabled: true },
    { id: 'wx', name: 'X', profile: 'x', enabled: true },
    { id: 'wy', name: 'Y', profile: 'y', enabled: true },
  ];
  const membershipCurr = { team: new Set(['p1']), wx: new Set(['p1']), wy: new Set(['p1']) };
  const r = resolve({ events: [ev('ciFailed', 'p1', { failing: [] })], watches, profiles, membershipCurr });
  assert.equal(r.popups.length, 1);
  assert.equal(r.popups[0].persistent, false);
  assert.equal(r.blink.mode, 'short');
  assert.equal(r.sound, 'builtin:x');

  const reversed = resolve({ events: [ev('ciFailed', 'p1', { failing: [] })], watches: watches.slice().reverse(), profiles, membershipCurr });
  assert.equal(reversed.sound, 'builtin:y');

  const mineAndTeam = resolve({ events: [ev('ciFailed', 'p2')], membershipCurr: { mine: new Set(['p2']), team: new Set(['p2']) } });
  assert.equal(mineAndTeam.popups[0].persistent, true);
  assert.equal(mineAndTeam.blink.mode, 'short');
  assert.equal(mineAndTeam.sound, 'builtin:ci-failed');
});

test('merged and closed use the previous membership, other events the current one', () => {
  const membershipPrev = { mine: new Set(['p1', 'p2']) };
  const membershipCurr = { team: new Set(['p1', 'p2', 'p3']) };
  const r = resolve({
    events: [ev('merged', 'p1', { by: 'bob' }), ev('closed', 'p2'), ev('approved', 'p3', { login: 'bob' })],
    membershipPrev,
    membershipCurr,
  });
  assert.deepEqual(r.popups.map((p) => [p.prId, p.eventId]), [['p1', 'merged'], ['p2', 'closed']]);
  assert.equal(r.sound, 'builtin:merged');
  assert.deepEqual(r.unseen, { p1: ['merged'], p2: ['closed'] });

  const fallback = resolve({ events: [ev('merged', 'p4', { by: 'bob' })], membershipPrev: {}, membershipCurr: { team: new Set(['p4']) } });
  assert.equal(fallback.popups[0].eventId, 'merged');
  assert.equal(fallback.sound, null);
});

test('newPr takes cells only from the watch it belongs to', () => {
  const membershipCurr = { mine: new Set(['p2']), team: new Set(['p2']) };
  const r = resolve({ events: [ev('newPr', 'p2', { watchId: 'team' })], snapshots: { p2: snapshot(2, { author: 'alice' }) }, membershipCurr });
  assert.deepEqual(r.popups.map((p) => [p.title, p.text, p.actions]), [['New PR in Team · api #2', 'Change 2\nby alice', ['mutePr']]]);
  assert.equal(r.sound, 'builtin:new-pr');
  assert.deepEqual(r.blink, { mode: 'short', prIds: ['p2'] });

  const inMine = resolve({ events: [ev('newPr', 'p2', { watchId: 'mine' })], membershipCurr });
  assert.deepEqual(inMine.popups, []);
  assert.deepEqual(inMine.unseen, {});
});

test('muted PR gets no signal but keeps its unseen marks', () => {
  const r = resolve({
    events: [ev('ciFailed', 'p1', { failing: ['x'] }), ev('comment', 'p2', { authors: ['bob'], count: 1, url: 'c' })],
    muted: new Set(['p1']),
  });
  assert.deepEqual(r.popups.map((p) => p.prId), ['p2']);
  assert.equal(r.sound, 'builtin:comment');
  assert.deepEqual(r.blink, { mode: 'short', prIds: ['p2'] });
  assert.deepEqual(r.unseen, { p1: ['ciFailed'], p2: ['comment'] });
});

test('events of one PR are coalesced into one signal', () => {
  const r = resolve({ events: [ev('ciPassed', 'p1'), ev('readyToMerge', 'p1')] });
  assert.equal(r.popups.length, 1);
  assert.deepEqual(r.popups[0], {
    eventId: 'readyToMerge',
    prId: 'p1',
    title: 'Ready to merge · api #1',
    text: 'Change 1\nCI passed',
    persistent: false,
    url: 'https://github.com/acme/api/pull/1',
    checksUrl: 'https://github.com/acme/api/pull/1/checks',
    actions: ['openChecks', 'mutePr'],
  });
  assert.equal(r.sound, 'builtin:ready');
  assert.deepEqual(r.blink, { mode: 'short', prIds: ['p1'] });
  assert.deepEqual(r.unseen, { p1: ['readyToMerge', 'ciPassed'] });
});

test('popup headline is the most important event with a popup, sound the most important event with a sound', () => {
  const profiles = {
    q: profileWith('q', {
      ciFailed: cell('off', 'off', 'builtin:ci-failed'),
      comment: cell('short', 'transient', 'builtin:comment'),
      approved: cell('untilSeen', 'persistent', null),
    }),
  };
  const watches = [{ id: 'w', name: 'W', profile: 'q', enabled: true }];
  const r = resolve({
    events: [
      ev('approved', 'p1', { login: 'bob' }),
      ev('comment', 'p1', { authors: ['bob'], count: 2, url: 'https://github.com/acme/api/pull/1#c9' }),
      ev('ciFailed', 'p1', { failing: ['lint'] }),
    ],
    watches,
    profiles,
    membershipCurr: { w: new Set(['p1']) },
  });
  assert.equal(r.popups.length, 1);
  const popup = r.popups[0];
  assert.equal(popup.eventId, 'comment');
  assert.equal(popup.title, 'New comments · api #1');
  assert.equal(popup.text, 'Change 1\n2 new from bob\nCI failed: lint\nApproved by bob');
  assert.equal(popup.persistent, true);
  assert.equal(popup.url, 'https://github.com/acme/api/pull/1#c9');
  assert.deepEqual(popup.actions, ['openChecks', 'mutePr']);
  assert.equal(r.sound, 'builtin:ci-failed');
  assert.equal(r.blink.mode, 'untilSeen');
});

test('more PRs than coalesceThreshold give one summary', () => {
  const five = resolve({ events: ids(5).map((id) => ev('comment', id, { authors: ['bob'], count: 1 })) });
  assert.equal(five.popups.length, 5);
  assert.equal(five.sound, 'builtin:comment');

  const events = ids(6).map((id) => ev('comment', id, { authors: ['bob'], count: 1 }));
  events.push(ev('ciFailed', 'p6', { failing: ['x'] }));
  const six = resolve({ events });
  assert.deepEqual(six.popups, [{
    eventId: 'summary',
    prId: null,
    title: 'PR Radar: 7 changes in 6 PRs',
    text: '1 CI failure, 6 new comments',
    persistent: true,
    url: null,
    checksUrl: null,
    actions: ['show'],
  }]);
  assert.equal(six.sound, 'builtin:ci-failed');
  assert.deepEqual(six.blink, { mode: 'short', prIds: ids(6) });
  assert.equal(Object.keys(six.unseen).length, 6);

  const custom = resolve({ events: ids(3).map((id) => ev('closed', id)), settings: { ...defaultNotifySettings(), coalesceThreshold: 2 } });
  assert.deepEqual(custom.popups.map((p) => p.eventId), ['summary']);
});

test('startup summary: always summarized, sound only with startupSummarySound', () => {
  const startedAt = new Date(2026, 11, 2, 18, 42).getTime();
  const events = [ev('merged', 'p3', { by: 'alice' }), ev('approved', 'p1', { login: 'alice' }), ev('approved', 'p2', { login: 'bob' })];
  const r = resolve({ events, startupSummary: true, startedAt });
  assert.deepEqual(r.popups.map((p) => [p.eventId, p.title, p.text, p.persistent]), [
    ['summary', 'PR Radar: 3 changes in 3 PRs', '2 approvals, 1 merged\nSince 2026-12-02 18:42', false],
  ]);
  assert.equal(r.sound, null);
  assert.equal(r.soundAt, null);
  assert.deepEqual(r.blink, { mode: 'short', prIds: ['p3', 'p1', 'p2'] });

  const withSound = resolve({ events, startupSummary: true, startedAt, settings: { ...defaultNotifySettings(), startupSummarySound: true } });
  assert.equal(withSound.sound, 'builtin:approved');

  const noAbsence = resolve({ events, startupSummary: true, startedAt, settings: { ...defaultNotifySettings(), absenceSummary: false } });
  assert.deepEqual(noAbsence.popups.map((p) => p.eventId), ['approved', 'approved', 'merged']);
  assert.equal(noAbsence.sound, 'builtin:approved');

  assert.deepEqual(resolve({ events: [], startupSummary: true }).popups, []);
});

test('do not disturb: no popups, sound and blink by settings', () => {
  const events = [ev('conflict', 'p1')];
  const dnd = { inhibited: true, soundsInhibited: false };
  const r = resolve({ events, dnd });
  assert.deepEqual(r.popups, []);
  assert.equal(r.sound, null);
  assert.deepEqual(r.blink, { mode: 'short', prIds: ['p1'] });
  assert.deepEqual(r.unseen, { p1: ['conflict'] });

  const loud = resolve({ events, dnd, settings: { ...defaultNotifySettings(), soundsInDnd: true, blinkInDnd: false } });
  assert.equal(loud.sound, 'builtin:conflict');
  assert.equal(loud.soundAt, NOW);
  assert.deepEqual(loud.blink, { mode: 'none', prIds: [] });
  assert.deepEqual(loud.popups, []);
});

test('notification sounds inhibited in KDE: no sound, popups stay', () => {
  const r = resolve({ events: [ev('conflict', 'p1')], dnd: { inhibited: false, soundsInhibited: true } });
  assert.equal(r.sound, null);
  assert.equal(r.popups.length, 1);
  const both = resolve({
    events: [ev('conflict', 'p1')],
    dnd: { inhibited: true, soundsInhibited: true },
    settings: { ...defaultNotifySettings(), soundsInDnd: true },
  });
  assert.equal(both.sound, null);
});

test('one sound per call, the most important one, and not within soundMinGapSec', () => {
  const events = [ev('comment', 'p1', { authors: ['bob'], count: 1 }), ev('conflict', 'p2'), ev('approved', 'p3', { login: 'bob' })];
  const r = resolve({ events });
  assert.equal(r.sound, 'builtin:conflict');
  assert.deepEqual(r.popups.map((p) => p.prId), ['p2', 'p1', 'p3']);
  assert.deepEqual(r.blink, { mode: 'short', prIds: ['p1', 'p2', 'p3'] });

  assert.equal(resolve({ events, lastSoundAt: NOW - 2999 }).sound, null);
  assert.equal(resolve({ events, lastSoundAt: NOW - 2999 }).soundAt, null);
  assert.equal(resolve({ events, lastSoundAt: NOW - 3000 }).sound, 'builtin:conflict');
  assert.equal(resolve({ events, lastSoundAt: NOW - 2000, settings: { ...defaultNotifySettings(), soundMinGapSec: 1 } }).sound, 'builtin:conflict');
});

test('error events use the global error channels', () => {
  const error = { type: 'error', prId: null, data: {} };
  const r = resolve({ events: [error] });
  assert.deepEqual(r, {
    popups: [{
      eventId: 'error',
      prId: null,
      title: 'PR Radar: GitHub login lost',
      text: 'Run gh auth login',
      persistent: true,
      url: null,
      checksUrl: null,
      actions: [],
    }],
    sound: 'builtin:error',
    soundAt: NOW,
    blink: { mode: 'none', prIds: [] },
    unseen: {},
  });

  const mixed = resolve({ events: [ev('ciFailed', 'p1', { failing: [] }), error] });
  assert.deepEqual(mixed.popups.map((p) => p.eventId), ['error', 'ciFailed']);
  assert.equal(mixed.sound, 'builtin:error');

  const quiet = resolve({ events: [error], settings: { ...defaultNotifySettings(), error: { blink: 'short', popup: 'off', sound: null } } });
  assert.deepEqual(quiet.popups, []);
  assert.equal(quiet.sound, null);
  assert.deepEqual(quiet.blink, { mode: 'short', prIds: [] });
});

test('silent profile, missing profile and disabled watch give nothing', () => {
  const events = [ev('ciFailed', 'p1', { failing: [] })];
  const none = { popups: [], sound: null, soundAt: null, blink: { mode: 'none', prIds: [] }, unseen: {} };
  assert.deepEqual(resolve({ events, watches: [{ id: 'w', name: 'W', profile: 'p-silent', enabled: true }], membershipCurr: { w: new Set(['p1']) } }), none);
  assert.deepEqual(resolve({ events, watches: [{ id: 'w', name: 'W', profile: 'gone', enabled: true }], membershipCurr: { w: new Set(['p1']) } }), none);
  assert.deepEqual(resolve({ events, watches: [{ id: 'w', name: 'W', profile: 'p-mine', enabled: false }], membershipCurr: { w: new Set(['p1']) } }), none);
  assert.deepEqual(resolve({ events, membershipCurr: {} }), none);
});

function makePr(number, o = {}) {
  const headOid = o.headOid ?? 'a1';
  return {
    id: `PR_${number}`,
    repo: 'acme/api',
    number,
    title: `Change ${number}`,
    url: `https://github.com/acme/api/pull/${number}`,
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
    reviewDecision: 'REVIEW_REQUIRED',
    ci: { state: 'SUCCESS', oid: headOid, counts: null, failing: [] },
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

function engine() {
  return { prev: {}, seen: new Set(), membership: {}, baselined: new Set(), lastSoundAt: null, muted: new Set() };
}

function runCycle(state, prs, { at, membership, dnd = { inhibited: false, soundsInhibited: false }, startupSummary = false, startedAt = null }) {
  const curr = {};
  for (const pr of prs) curr[pr.id] = pr;
  const all = Object.keys(curr);
  const { events, seenAdd } = diffEvents({
    prev: state.prev,
    curr,
    seen: state.seen,
    membershipPrev: state.membership,
    membershipCurr: membership,
    baselinedWatches: state.baselined,
    freshStatus: new Set(all),
    freshDetails: new Set(all),
    ctx: CTX,
  });
  const signals = resolveSignals({
    events,
    snapshots: curr,
    watches: [{ id: 'mine', name: 'My PRs', query: 'author:@me', profile: 'p-mine', inBadge: true, enabled: true }],
    profiles: { 'p-mine': makeProfile('own', 'p-mine', 'My PRs') },
    membershipPrev: state.membership,
    membershipCurr: membership,
    muted: state.muted,
    settings: defaultNotifySettings(),
    dnd,
    lastSoundAt: state.lastSoundAt,
    now: at,
    startupSummary,
    startedAt,
    ctx: CTX,
  });
  for (const key of seenAdd) state.seen.add(key);
  state.prev = { ...state.prev, ...curr };
  state.membership = membership;
  for (const w of Object.keys(membership)) state.baselined.add(w);
  if (signals.soundAt != null) state.lastSoundAt = signals.soundAt;
  return { events, signals };
}

const brief = ({ signals }) => ({
  blink: signals.blink.mode,
  popups: signals.popups.map((p) => `${p.eventId}${p.persistent ? ' (P)' : ' (T)'}: ${p.title}`),
  sound: signals.sound,
});

test('a day with the My PRs profile (docs/05 §11)', () => {
  const t = (h, m, day = 3) => new Date(2026, 11, day, h, m).getTime();
  const mine = (...prIds) => ({ mine: new Set(prIds) });

  let a = makePr(11, { ci: { state: 'FAILURE', oid: 'a1', counts: null, failing: [{ name: 'phpunit', url: 'x' }] } });
  let b = makePr(12);
  const c = makePr(13, { reviewDecision: 'APPROVED', reviews: [{ id: 'RC1', author: 'alice', state: 'APPROVED', submittedAt: '' }] });

  const before = engine();
  const evening = runCycle(before, [a, b, c], { at: t(18, 42, 2), membership: mine(a.id, b.id, c.id) });
  assert.deepEqual(evening.events, []);

  const stored = JSON.parse(JSON.stringify({
    prev: before.prev, seen: [...before.seen], membership: [...before.membership.mine], baselined: [...before.baselined],
  }));
  const day = engine();
  day.prev = stored.prev;
  day.seen = new Set(stored.seen);
  day.membership = mine(...stored.membership);
  day.baselined = new Set(stored.baselined);

  a = { ...a, reviewDecision: 'APPROVED', reviews: [{ id: 'RA1', author: 'alice', state: 'APPROVED', submittedAt: '' }] };
  b = { ...b, reviews: [{ id: 'RB1', author: 'bob', state: 'APPROVED', submittedAt: '' }] };
  const merged = { ...c, state: 'MERGED', mergedBy: 'alice' };
  const at0900 = runCycle(day, [a, b, merged], { at: t(9, 0), membership: mine(a.id, b.id), startupSummary: true, startedAt: t(18, 42, 2) });
  assert.deepEqual(brief(at0900), { blink: 'short', popups: ['summary (T): PR Radar: 3 changes in 3 PRs'], sound: null });
  assert.equal(at0900.signals.popups[0].text, '2 approvals, 1 merged\nSince 2026-12-02 18:42');

  a = { ...a, headOid: 'a2', mergeable: 'UNKNOWN', ci: { state: 'PENDING', oid: 'a2', counts: null, failing: [] } };
  const at0905 = runCycle(day, [a, b], { at: t(9, 5), membership: mine(a.id, b.id) });
  assert.deepEqual(at0905.events, []);
  assert.deepEqual(brief(at0905), { blink: 'none', popups: [], sound: null });

  a = { ...a, mergeable: 'MERGEABLE', ci: { state: 'FAILURE', oid: 'a2', counts: null, failing: [{ name: 'phpunit', url: 'x' }] } };
  const at0912 = runCycle(day, [a, b], { at: t(9, 12), membership: mine(a.id, b.id) });
  assert.deepEqual(brief(at0912), { blink: 'short', popups: ['ciFailed (P): CI failed · api #11'], sound: 'builtin:ci-failed' });
  assert.deepEqual(at0912.signals.blink.prIds, [a.id]);

  a = { ...a, headOid: 'a3', ci: { state: 'SUCCESS', oid: 'a3', counts: null, failing: [] } };
  const at0941 = runCycle(day, [a, b], { at: t(9, 41), membership: mine(a.id, b.id) });
  assert.deepEqual(brief(at0941), { blink: 'short', popups: ['readyToMerge (T): Ready to merge · api #11'], sound: 'builtin:ready' });
  assert.equal(at0941.signals.popups[0].text, 'Change 11\nCI passed');

  const thread = (lastCommentId, lastAuthor) => ({
    total: 1,
    items: [{ id: 'T1', path: 'src/a.php', isResolved: false, isOutdated: false, lastCommentId, lastAuthor, lastIsBot: false, lastAt: '', url: `https://github.com/acme/api/pull/11#${lastCommentId}` }],
  });
  a = { ...a, threads: thread('TC1', 'alice') };
  const at1000 = runCycle(day, [a, b], { at: t(10, 0), membership: mine(a.id, b.id) });
  assert.deepEqual(brief(at1000), { blink: 'short', popups: ['comment (T): New comments · api #11'], sound: 'builtin:comment' });
  assert.equal(at1000.signals.popups[0].text, 'Change 11\n1 new from alice');
  assert.equal(at1000.signals.popups[0].url, 'https://github.com/acme/api/pull/11#TC1');

  a = { ...a, threads: thread('TC2', 'me') };
  assert.deepEqual(brief(runCycle(day, [a, b], { at: t(10, 5), membership: mine(a.id, b.id) })), { blink: 'none', popups: [], sound: null });

  b = { ...b, mergeable: 'UNKNOWN' };
  assert.deepEqual(runCycle(day, [a, b], { at: t(10, 59), membership: mine(a.id, b.id) }).events, []);
  b = { ...b, mergeable: 'CONFLICTING', lastKnownMergeable: 'CONFLICTING' };
  const at1100 = runCycle(day, [a, b], { at: t(11, 0), membership: mine(a.id, b.id) });
  assert.deepEqual(brief(at1100), { blink: 'short', popups: ['conflict (P): Merge conflict · api #12'], sound: 'builtin:conflict' });
  assert.equal(at1100.signals.popups[0].text, 'Change 12\nConflicts with main');

  b = { ...b, reviewDecision: 'APPROVED', reviews: [...b.reviews, { id: 'RB2', author: 'carol', state: 'APPROVED', submittedAt: '' }] };
  const at1130 = runCycle(day, [a, b], { at: t(11, 30), membership: mine(a.id, b.id), dnd: { inhibited: true, soundsInhibited: false } });
  assert.deepEqual(at1130.events.map((e) => e.type), ['approved']);
  assert.deepEqual(brief(at1130), { blink: 'short', popups: [], sound: null });

  a = { ...a, state: 'MERGED', mergedBy: 'me' };
  const at1200 = runCycle(day, [a, b], { at: t(12, 0), membership: mine(b.id) });
  assert.deepEqual(at1200.events, []);
  assert.deepEqual(brief(at1200), { blink: 'none', popups: [], sound: null });
});
