import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEngine, mergeRequests, normalizeConfig, shortBlinkMs, trayStatus, GRACE_FULL_CYCLES } from '../package/contents/core/engine.mjs';
import { makeProfile } from '../package/contents/core/events/presets.mjs';
import { CI_VERSION } from '../package/contents/core/github/normalize.mjs';

const T0 = Date.parse('2026-12-03T10:00:00Z');
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

function makeStore() {
  const db = { pr: {}, seen: new Set(), membership: {}, flags: {}, meta: {} };
  const store = {
    db,
    wasReset: false,
    saves: [],
    open: () => true,
    loadSnapshots: () => clone(db.pr),
    loadSeen: () => new Set(db.seen),
    loadMembership: () => clone(db.membership),
    loadFlags: () => clone(db.flags),
    loadMeta: () => clone(db.meta),
    getMeta: (key) => clone(db.meta[key]),
    setMeta(key, value) {
      if (value === null || value === undefined) delete db.meta[key];
      else db.meta[key] = clone(value);
    },
    setFlag(prId, flag) {
      const curr = db.flags[prId] || { muted: false, hidden: 0 };
      const next = {
        muted: flag.muted === undefined ? curr.muted : !!flag.muted,
        hidden: flag.hidden === undefined ? curr.hidden : Number(flag.hidden) || 0,
      };
      if (!next.muted && !next.hidden) delete db.flags[prId];
      else db.flags[prId] = next;
    },
    removeIds(ids) {
      for (const id of ids || []) {
        delete db.pr[id];
        delete db.flags[id];
        for (const key of Array.from(db.seen)) if (key.startsWith(`${id}|`)) db.seen.delete(key);
        for (const w of Object.keys(db.membership)) delete db.membership[w][id];
      }
    },
    saveCycle(cycle) {
      store.saves.push(clone(cycle));
      for (const id of Object.keys(cycle.snapshots || {})) db.pr[id] = clone(cycle.snapshots[id]);
      store.removeIds(cycle.removeIds);
      for (const key of cycle.seenAdd || []) db.seen.add(key);
      if (cycle.membership) db.membership = clone(cycle.membership);
      for (const key of Object.keys(cycle.meta || {})) store.setMeta(key, cycle.meta[key]);
    },
    applyRetention: () => [],
    reset() {
      db.pr = {};
      db.seen = new Set();
      db.membership = {};
      db.flags = {};
      db.meta = {};
      store.wasReset = true;
      return true;
    },
  };
  return store;
}

function makeServer() {
  const server = {
    viewer: 'me',
    prs: new Map(),
    rate: { cost: 1, remaining: 4900, resetAt: '2026-12-03T11:00:00Z', limit: 5000 },
    calls: [],
    hook: null,
    search: null,
  };

  server.add = (o) => {
    const number = o.number ?? server.prs.size + 1;
    const repo = o.repo ?? 'acme/api';
    const pr = Object.assign(
      {
        id: `PR_${repo.split('/')[1]}_${number}`,
        repo,
        number,
        title: `Change ${number}`,
        author: 'me',
        state: 'OPEN',
        isDraft: false,
        createdAt: '2026-12-01T08:00:00Z',
        updatedAt: '2026-12-02T08:00:00Z',
        mergedAt: null,
        closedAt: null,
        mergedBy: null,
        base: 'main',
        head: `feature-${number}`,
        headOid: `oid-${number}-1`,
        mergeable: 'MERGEABLE',
        reviewDecision: null,
        ci: 'SUCCESS',
        failing: [],
        optionalFailing: [],
        required: true,
        pending: false,
        reviews: [],
        requested: [],
        threads: [],
        comments: [],
        labels: [],
        mergeState: 'CLEAN',
        queue: null,
        inSearch: true,
      },
      o,
    );
    server.prs.set(pr.id, pr);
    return pr;
  };

  server.update = (id, patch, bumpMs = 60e3) => {
    const pr = server.prs.get(id);
    const at = Date.parse(pr.updatedAt) + bumpMs;
    Object.assign(pr, { updatedAt: iso(at) }, patch);
    return pr;
  };

  const checkRun = (name, required, conclusion, status = 'COMPLETED') => ({
    __typename: 'CheckRun',
    name,
    status,
    conclusion,
    detailsUrl: `https://ci/${name}`,
    isRequired: required,
  });

  const contextNodes = (pr) => {
    const nodes = ['unit', 'style', 'pkg'].map((name) => checkRun(name, pr.required, 'SUCCESS'));
    for (const name of pr.failing) nodes.push(checkRun(name, pr.required, 'FAILURE'));
    for (const name of pr.optionalFailing) nodes.push(checkRun(name, false, 'FAILURE'));
    if (pr.ci === 'PENDING' || pr.ci === 'EXPECTED' || pr.pending) nodes.push(checkRun('build', pr.required, null, 'IN_PROGRESS'));
    return nodes;
  };

  const countsOf = (nodes) => {
    const counts = {};
    for (const n of nodes) {
      const state = n.status === 'COMPLETED' ? n.conclusion : n.status;
      counts[state] = (counts[state] || 0) + 1;
    }
    return {
      checkRunCountsByState: Object.keys(counts).map((state) => ({ state, count: counts[state] })),
      statusContextCountsByState: [],
    };
  };

  const statusNode = (pr) => ({
    id: pr.id,
    number: pr.number,
    title: pr.title,
    url: `https://github.com/${pr.repo}/pull/${pr.number}`,
    state: pr.state,
    isDraft: pr.isDraft,
    createdAt: pr.createdAt,
    updatedAt: pr.updatedAt,
    mergedAt: pr.mergedAt,
    closedAt: pr.closedAt,
    mergedBy: pr.mergedBy ? { login: pr.mergedBy } : null,
    author: { login: pr.author },
    repository: { nameWithOwner: pr.repo },
    baseRefName: pr.base,
    headRefName: pr.head,
    headRefOid: pr.headOid,
    mergeable: pr.mergeable,
    reviewDecision: pr.reviewDecision,
    commits: {
      nodes: [{ commit: { oid: pr.headOid, statusCheckRollup: pr.ci ? { state: pr.ci, contexts: countsOf(contextNodes(pr)) } : null } }],
    },
    mergeQueueEntry: pr.queue,
  });

  const user = (login, bot = false) => ({ __typename: bot ? 'Bot' : 'User', login });

  const detailsNode = (pr) => ({
    id: pr.id,
    mergeStateStatus: pr.mergeState,
    labels: { nodes: pr.labels.map((name) => ({ name })) },
    reviewRequests: { nodes: pr.requested.map((login) => ({ requestedReviewer: { login } })) },
    latestOpinionatedReviews: {
      nodes: pr.reviews.map((r) => ({ id: r.id, state: r.state, submittedAt: r.at ?? pr.updatedAt, author: { login: r.author } })),
    },
    reviewThreads: {
      totalCount: pr.threads.length,
      nodes: pr.threads.map((t) => ({
        id: t.id,
        isResolved: !!t.isResolved,
        isOutdated: false,
        path: 'src/a.php',
        comments: { nodes: [{ id: t.lastCommentId, createdAt: t.at ?? pr.updatedAt, url: `https://x/${t.lastCommentId}`, author: user(t.lastAuthor) }] },
      })),
    },
    comments: {
      nodes: pr.comments.map((c) => ({ id: c.id, createdAt: c.at ?? pr.updatedAt, url: `https://x/${c.id}`, author: user(c.author, c.bot) })),
    },
    commits: {
      nodes: [
        {
          commit: {
            oid: pr.headOid,
            statusCheckRollup: pr.ci
              ? { state: pr.ci, contexts: Object.assign(countsOf(contextNodes(pr)), { nodes: contextNodes(pr) }) }
              : null,
          },
        },
      ],
    },
  });

  const defaultSearch = (q) =>
    Array.from(server.prs.values()).filter((pr) => {
      if (!pr.inSearch || pr.state !== 'OPEN') return false;
      if (q.includes('-author:@me') && pr.author === server.viewer) return false;
      if (q.includes('author:@me') && !q.includes('-author:@me') && pr.author !== server.viewer) return false;
      return true;
    });

  const ok = (data) => ({ kind: 'ok', data: Object.assign({ rateLimit: server.rate }, data), errors: [], rateLimit: Object.assign({}, server.rate), retryAfterSec: null, status: 200 });

  const aliasedIds = (variables) =>
    Object.keys(variables)
      .filter((k) => /^id\d+$/.test(k))
      .sort((a, b) => Number(a.slice(2)) - Number(b.slice(2)))
      .map((k) => variables[k]);

  server.request = (query, variables) => {
    const name = /query (\w+)/.exec(query)[1];
    const ids = name === 'Details' ? aliasedIds(variables) : variables.ids;
    server.calls.push({ name, variables: clone(variables), ids: clone(ids), query });
    const override = server.hook ? server.hook(name, variables) : null;
    if (override) return Promise.resolve(override);
    if (name === 'Viewer') return Promise.resolve(ok({ viewer: { login: server.viewer } }));
    if (name === 'Discover') {
      const found = (server.search ? server.search(variables.q) : defaultSearch(variables.q)).map((pr) => pr.id);
      const nodes = found.slice(0, variables.first).map((id) => ({ id, updatedAt: server.prs.get(id).updatedAt }));
      return Promise.resolve(ok({ search: { issueCount: found.length, nodes } }));
    }
    const nodes = ids.map((id) => {
      const pr = server.prs.get(id);
      if (!pr) return null;
      if (name === 'Status') return statusNode(pr);
      if (name === 'Details') return detailsNode(pr);
      return { id: pr.id, mergeStateStatus: pr.mergeState };
    });
    if (name === 'Details') {
      const data = {};
      nodes.forEach((node, i) => {
        data[`p${i}`] = node;
      });
      return Promise.resolve(ok(data));
    }
    return Promise.resolve(ok({ nodes }));
  };

  server.count = (name) => server.calls.filter((c) => c.name === name).length;
  return server;
}

function setup(configOverride = {}, existing = {}) {
  const server = existing.server || makeServer();
  const store = existing.store || makeStore();
  const clock = existing.clock || { t: T0 };
  const logs = [];
  const engine = createEngine({
    request: server.request,
    store,
    now: () => clock.t,
    log: (m) => logs.push(m),
    random: () => 0.5,
    dnd: () => clock.dnd || null,
  });
  engine.configure(Object.assign({ watchesJson: undefined, profilesJson: '' }, configOverride));
  const run = (kind = 'full', opts) => engine.runCycle(kind, opts);
  const advance = (ms = 180e3) => {
    clock.t += ms;
  };
  return { server, store, clock, engine, run, advance, logs };
}

const TEAM_WATCHES = JSON.stringify([
  { id: 'mine', name: 'My PRs', query: 'mine', profile: 'p-mine', inBadge: true, enabled: true },
  { id: 'team', name: 'Team', query: 'org:acme -author:@me', profile: 'p-others', inBadge: false, enabled: true },
]);

const allRows = (vm) => vm.sections.flatMap((s) => s.rows.concat(s.drafts, s.finished));

test('baseline: the first cycle produces no notifications and saves state', async () => {
  const { server, store, run, engine } = setup();
  const pr = server.add({ ci: 'FAILURE', failing: ['build'], reviews: [{ id: 'R1', author: 'alice', state: 'APPROVED' }], comments: [{ id: 'C1', author: 'bob' }] });
  const res = await run();
  assert.deepEqual(res.signals.popups, []);
  assert.equal(res.signals.sound, null);
  assert.equal(res.signals.blink.mode, 'none');
  assert.equal(res.viewModel.blink.mode, 'none');
  assert.ok(store.db.pr[pr.id], 'snapshot saved');
  assert.ok(store.db.seen.has(`${pr.id}|review|R1`) && store.db.seen.has(`${pr.id}|comment|C1`), 'items marked as seen');
  assert.deepEqual(Object.keys(store.db.membership.mine), [pr.id]);
  assert.equal(store.saves.length, 1, 'one saveCycle call per cycle');
  assert.equal(typeof store.db.meta.lastSync, 'number');
  assert.equal(store.db.meta.viewer, 'me');
  const row = res.viewModel.sections[0].rows[0];
  assert.equal(row.level, 'action');
  assert.deepEqual(row.reasons, ['CI: build']);
  assert.equal(res.viewModel.badge.count, 1);
  assert.equal(trayStatus(res.viewModel), 'active', 'a PR needing action alone does not need attention');
  assert.equal(engine.diagnostics().baselinePending, false);
});

test('CI failure on an own PR produces the signals of the My PRs profile', async () => {
  const { server, run, advance, engine } = setup();
  const pr = server.add({ ci: 'PENDING' });
  await run();
  advance();
  server.update(pr.id, { ci: 'FAILURE', failing: ['build', 'lint'] });
  const res = await run();
  assert.equal(res.signals.popups.length, 1);
  const popup = res.signals.popups[0];
  assert.equal(popup.eventId, 'ciFailed');
  assert.equal(popup.persistent, true);
  assert.equal(popup.title, 'CI failed · acme/api #1');
  assert.match(popup.text, /Failed: build, lint/);
  assert.deepEqual(popup.actions, ['openChecks', 'mutePr']);
  assert.equal(res.signals.sound, 'builtin:ci-failed');
  assert.deepEqual(res.signals.blink, { mode: 'short', prIds: [pr.id] });
  assert.deepEqual(res.viewModel.blink, { mode: 'short', prIds: [pr.id] });
  assert.equal(trayStatus(res.viewModel), 'needsAttention');
  const row = res.viewModel.sections[0].rows[0];
  assert.deepEqual(row.unseen, ['ciFailed']);
  assert.match(row.tooltip, /New: CI failed/);
  assert.equal(engine.markSeen().blink.mode, 'none', 'opening the popup stops the blink');
  assert.deepEqual(engine.viewModel().sections[0].rows[0].unseen, ['ciFailed'], 'markers stay while the popup is open');
  assert.deepEqual(engine.clearUnseen().sections[0].rows[0].unseen, []);

  advance(1000);
  server.update(pr.id, { ci: 'FAILURE' });
  const again = await run('fast');
  assert.equal(again.signals.sound, null, 'no repeated event without a change');
});

function untilSeenProfiles(...types) {
  const mine = makeProfile('own', 'p-mine', 'My PRs');
  for (const type of types) mine.events[type].blink = 'untilSeen';
  return JSON.stringify([mine, makeProfile('others', 'p-others', 'Others')]);
}

test('clicking a notification of a PR ends its untilSeen blink', async () => {
  const { server, run, advance, engine } = setup({ profilesJson: untilSeenProfiles('ciFailed', 'conflict') });
  const a = server.add({ ci: 'PENDING' });
  const b = server.add({ ci: 'PENDING', mergeable: 'MERGEABLE' });
  await run();
  advance();
  server.update(a.id, { ci: 'FAILURE', failing: ['x'] });
  server.update(b.id, { mergeable: 'CONFLICTING' });
  const res = await run();
  assert.equal(res.viewModel.blink.mode, 'untilSeen');
  assert.deepEqual(res.viewModel.blink.prIds.slice().sort(), [a.id, b.id].sort());
  assert.deepEqual(engine.markPrSeen(a.id).blink, { mode: 'untilSeen', prIds: [b.id] });
  assert.deepEqual(engine.markPrSeen(b.id).blink, { mode: 'none', prIds: [] });
});

test('short blink lasts blinkShortMs and then the tray status falls back to active', async () => {
  const window = shortBlinkMs(2000);
  const { server, run, advance, engine, clock } = setup({ blinkShortMs: window });
  const pr = server.add({ ci: 'PENDING', author: 'me' });
  await run();
  advance();
  server.update(pr.id, { ci: 'FAILURE', failing: ['build'] });
  const res = await run();
  assert.equal(res.signals.blink.mode, 'short');
  assert.equal(engine.blinkRemainingMs(clock.t), 2200);
  assert.equal(trayStatus(engine.viewModel(clock.t + 2199)), 'needsAttention');
  const after = engine.viewModel(clock.t + 2201);
  assert.equal(after.blink.mode, 'none');
  assert.equal(after.badge.count, 1);
  assert.equal(trayStatus(after), 'active', 'the failing PR alone does not keep the tray pulsing');
  assert.equal(engine.blinkRemainingMs(clock.t + 2201), null);
});

test('the short window starts when a slow cycle ends, not when it started', async () => {
  const { server, run, advance, engine, clock } = setup({ blinkShortMs: 2200 });
  const pr = server.add({ ci: 'PENDING' });
  await run();
  advance();
  server.update(pr.id, { ci: 'FAILURE', failing: ['build'] });
  server.hook = (name) => {
    if (name === 'Details') clock.t += 5000;
    return null;
  };
  const res = await run();
  assert.equal(res.signals.blink.mode, 'short');
  assert.equal(res.viewModel.blink.mode, 'short', 'still blinking when the result arrives');
  assert.equal(engine.blinkRemainingMs(clock.t), 2200);
});

test('a new event during a running short blink restarts the window', async () => {
  const { server, run, advance, engine, clock } = setup({ blinkShortMs: 2200 });
  const a = server.add({ ci: 'PENDING' });
  const b = server.add({ ci: 'PENDING' });
  await run();
  advance();
  server.update(a.id, { reviews: [{ id: 'R1', author: 'alice', state: 'APPROVED' }] });
  await run();
  const first = clock.t;
  advance(1500);
  server.update(b.id, { comments: [{ id: 'C1', author: 'bob' }] });
  const res = await run();
  assert.equal(res.signals.blink.mode, 'short');
  assert.equal(engine.blinkRemainingMs(clock.t), 2200);
  assert.deepEqual(engine.viewModel(clock.t).blink.prIds.slice().sort(), [a.id, b.id].sort());
  assert.equal(engine.viewModel(first + 2201).blink.mode, 'short', 'the first window no longer ends the blink');
  assert.equal(engine.viewModel(clock.t + 2199).blink.mode, 'short');
  assert.equal(engine.viewModel(clock.t + 2201).blink.mode, 'none');

  advance(60e3);
  const quiet = await run();
  assert.equal(quiet.signals.blink.mode, 'none', 'a cycle without changes does not blink');
  assert.equal(trayStatus(quiet.viewModel), 'active');
});

test('trayStatus: needs attention only while blinking', () => {
  const vm = (count, mode, sections = []) => ({ badge: { count, worst: count ? 'action' : null }, blink: { mode, prIds: [] }, status: {}, sections });
  const withPrs = [{ counts: { total: 2, finished: 0 }, error: null }];
  assert.equal(trayStatus(vm(3, 'none', withPrs)), 'active');
  assert.equal(trayStatus(vm(3, 'none')), 'active');
  assert.equal(trayStatus(vm(0, 'none', withPrs)), 'active');
  assert.equal(trayStatus(vm(0, 'none')), 'passive');
  assert.equal(trayStatus(vm(0, 'short')), 'needsAttention');
  assert.equal(trayStatus(vm(3, 'untilSeen', withPrs)), 'needsAttention');
  assert.equal(trayStatus({ badge: { count: 0 }, blink: { mode: 'none' }, status: { authMissing: true }, sections: [] }), 'active');
  assert.equal(trayStatus(null), 'passive');
});

test('a compile error in one watch does not break the others', async () => {
  const watches = JSON.stringify([
    { id: 'bad', name: 'Bad', query: 'ci:failing', profile: 'p-mine' },
    { id: 'broken', name: 'Broken', query: 'author:(((', profile: 'p-mine' },
    { id: 'mine', name: 'My PRs', query: 'mine', profile: 'p-mine' },
  ]);
  const { server, run } = setup({ watchesJson: watches });
  server.add({});
  const res = await run();
  const [bad, broken, mine] = res.viewModel.sections;
  assert.match(bad.error, /^E-SCOPE: /);
  assert.equal(bad.rows.length, 0);
  assert.match(broken.error, /^E-/);
  assert.equal(mine.error, null);
  assert.equal(mine.rows.length, 1);
  assert.equal(server.count('Discover'), 1, 'only valid watches are searched');
});

test('a GraphQL search error marks only its section', async () => {
  const { server, run } = setup({ watchesJson: TEAM_WATCHES });
  server.add({});
  server.add({ author: 'alice' });
  server.hook = (name, vars) =>
    name === 'Discover' && vars.q.includes('org:acme')
      ? { kind: 'graphql', data: { search: null }, errors: [{ message: 'The listed users cannot be searched', type: 'INVALID', path: ['search'] }], rateLimit: null, retryAfterSec: null }
      : null;
  const res = await run();
  const [mine, team] = res.viewModel.sections;
  assert.equal(mine.error, null);
  assert.equal(mine.rows.length, 1);
  assert.equal(team.error, 'GitHub: The listed users cannot be searched');
  assert.equal(res.viewModel.status.lastError, null);
});

test('missing gh login: error popup once per state change, data kept', async () => {
  const { server, run, advance } = setup();
  server.add({});
  await run();
  advance();
  server.hook = () => ({ kind: 'auth', data: null, errors: [], rateLimit: null, retryAfterSec: null, status: 0, noToken: true });
  const first = await run();
  assert.equal(first.viewModel.status.authMissing, true);
  assert.match(first.viewModel.status.lastError, /gh auth login/);
  assert.equal(first.signals.popups.length, 1);
  assert.equal(first.signals.popups[0].eventId, 'error');
  assert.equal(first.signals.popups[0].title, 'PR Radar: GitHub login lost');
  assert.equal(first.signals.sound, 'builtin:error');
  assert.equal(first.viewModel.sections[0].rows.length, 1, 'last data stays visible');
  assert.equal(first.next.kind, 'full');
  assert.ok(first.next.delayMs > 100e3, 'auth retry on the idle interval, no fast cycles');
  advance();
  const second = await run();
  assert.equal(second.signals.popups.length, 0, 'not repeated every cycle');
  server.hook = null;
  advance();
  const back = await run();
  assert.equal(back.viewModel.status.authMissing, false);
  assert.equal(back.viewModel.status.lastError, null);
});

test('rate limit below 10% disables fast cycles, below 2% pauses until reset', async () => {
  const { server, run, advance, clock } = setup();
  server.add({ ci: 'PENDING' });
  const normal = await run();
  assert.equal(normal.next.kind, 'fast');
  assert.equal(normal.viewModel.status.rateLow, false);

  advance();
  server.rate = { cost: 1, remaining: 300, resetAt: iso(clock.t + 600e3), limit: 5000 };
  const low = await run();
  assert.equal(low.viewModel.status.rateLow, true);
  assert.equal(low.viewModel.status.paused, false);
  assert.equal(low.next.kind, 'full');

  advance();
  server.rate = { cost: 1, remaining: 50, resetAt: iso(clock.t + 600e3), limit: 5000 };
  const paused = await run();
  assert.equal(paused.viewModel.status.paused, true);
  assert.equal(paused.next.kind, 'full');
  assert.ok(Math.abs(paused.next.delayMs - 600e3) < 1000);
  const calls = server.calls.length;
  advance(60e3);
  const skipped = await run();
  assert.equal(skipped.skipped, 'rateLimit');
  assert.equal(server.calls.length, calls, 'no requests while paused');
  assert.ok(Math.abs(skipped.next.delayMs - 540e3) < 1000);
});

test('primary rate limit error (403) and secondary limit with Retry-After', async () => {
  const { server, run, advance, clock } = setup();
  server.add({});
  await run();
  advance();
  server.hook = () => ({ kind: 'rateLimit', data: null, errors: [{ message: 'API rate limit exceeded' }], rateLimit: { cost: null, remaining: 0, resetAt: iso(clock.t + 300e3), limit: 5000 }, retryAfterSec: null });
  const limited = await run();
  assert.equal(limited.viewModel.status.paused, true);
  assert.ok(Math.abs(limited.next.delayMs - 300e3) < 1000);

  advance(301e3);
  server.rate = { cost: 1, remaining: 4000, resetAt: iso(clock.t + 3600e3), limit: 5000 };
  server.hook = () => ({ kind: 'secondary', data: null, errors: [], rateLimit: null, retryAfterSec: 120 });
  const secondary = await run();
  assert.equal(secondary.next.kind, 'full');
  assert.equal(secondary.next.delayMs, 120e3);
  assert.equal(secondary.viewModel.status.paused, true);
  const skipped = await run();
  assert.equal(skipped.skipped, 'secondary');
});

test('network error keeps last data, shows offline and backs off', async () => {
  const { server, run, advance, clock, engine } = setup();
  server.add({});
  await run();
  advance();
  server.hook = () => ({ kind: 'network', data: null, errors: [], rateLimit: null, retryAfterSec: null, status: 0, timedOut: true });
  const first = await run();
  const offlineAt = clock.t;
  assert.equal(first.viewModel.status.offlineSince, offlineAt);
  assert.equal(first.viewModel.status.lastError, 'Request to GitHub timed out');
  assert.equal(first.viewModel.sections[0].rows.length, 1);
  assert.match(first.viewModel.tooltip.sub, /Offline since/);
  assert.equal(first.next.kind, 'full');
  assert.equal(first.next.delayMs, 60e3);
  assert.equal(server.calls.filter((c) => c.name === 'Status').length, 1, 'no status after failed search');
  advance(60e3);
  const second = await run();
  assert.equal(second.viewModel.status.offlineSince, offlineAt);
  assert.equal(second.next.delayMs, 120e3);
  server.hook = null;
  advance(120e3);
  const back = await run();
  assert.equal(back.viewModel.status.offlineSince, null);
  assert.equal(engine.diagnostics().failures, 0);
});

test('HTML response retries the batch at half size', async () => {
  const { server, run } = setup();
  for (let i = 0; i < 12; i++) server.add({});
  server.hook = (name, vars) =>
    name === 'Status' && vars.ids.length > 6 ? { kind: 'html', data: null, errors: [], rateLimit: null, retryAfterSec: null } : null;
  const res = await run();
  const sizes = server.calls.filter((c) => c.name === 'Status').map((c) => c.variables.ids.length);
  assert.deepEqual(sizes, [12, 6, 6]);
  assert.equal(res.viewModel.sections[0].rows.length, 12);
  assert.equal(res.viewModel.status.lastError, null);
});

test('grace period: a PR missing from search stays for 3 full cycles, merged ones finish at once', async () => {
  const { server, store, run, advance } = setup();
  const a = server.add({});
  const b = server.add({});
  await run();
  server.prs.get(a.id).inSearch = false;
  for (let i = 1; i <= GRACE_FULL_CYCLES; i++) {
    advance();
    const res = await run();
    assert.ok(allRows(res.viewModel).some((r) => r.prId === a.id), `still listed after ${i} missed cycles`);
    assert.equal(store.db.membership.mine[a.id].missed, i);
  }
  advance();
  const dropped = await run();
  assert.ok(!allRows(dropped.viewModel).some((r) => r.prId === a.id), 'dropped after the grace period');
  assert.equal(store.db.membership.mine[a.id], undefined);

  advance();
  server.update(b.id, { state: 'MERGED', mergedAt: iso(T0 + 3600e3), mergedBy: 'alice' });
  const merged = await run();
  const section = merged.viewModel.sections[0];
  assert.deepEqual(section.finished.map((r) => r.prId), [b.id]);
  assert.equal(section.finished[0].level, 'finished');
  assert.equal(section.counts.finished, 1);
  assert.equal(merged.signals.popups[0].eventId, 'merged');
});

test('finished PRs leave the section after finishedHours', async () => {
  const { server, run, advance } = setup({ finishedHours: 1 });
  const b = server.add({});
  await run();
  advance();
  server.update(b.id, { state: 'CLOSED', closedAt: iso(T0 + 120e3) });
  const closed = await run();
  assert.equal(closed.viewModel.sections[0].finished.length, 1);
  advance(3600e3);
  const later = await run();
  assert.equal(later.viewModel.sections[0].finished.length, 0);
  assert.equal(later.viewModel.sections[0].counts.total, 0);
});

test('limitHit when the search finds more than resultLimit', async () => {
  const { server, run } = setup({ resultLimit: 2 });
  server.add({});
  server.add({});
  server.add({});
  const res = await run();
  const s = res.viewModel.sections[0];
  assert.equal(s.limitHit, true);
  assert.equal(s.rows.length, 2);
  assert.ok(s.warnings.some((w) => w.startsWith('W-LIMIT')));
  assert.equal(server.calls.find((c) => c.name === 'Discover').variables.first, 2);
});

test('viewModel matches the docs/08 contract', async () => {
  const { server, run } = setup({ watchesJson: TEAM_WATCHES });
  server.add({ ci: 'FAILURE', failing: ['build'], threads: [{ id: 'T1', lastCommentId: 'TC1', lastAuthor: 'alice' }], labels: ['backend'], requested: ['carol'] });
  server.add({ isDraft: true });
  server.add({ author: 'alice' });
  const { viewModel: vm } = await run();
  const keys = (o) => Object.keys(o).sort();
  assert.deepEqual(keys(vm), ['badge', 'blink', 'sections', 'status', 'tooltip']);
  assert.deepEqual(keys(vm.badge), ['count', 'worst']);
  assert.deepEqual(keys(vm.status), ['authMissing', 'lastError', 'lastSync', 'offlineSince', 'paused', 'rateLow', 'refreshing']);
  assert.deepEqual(keys(vm.blink), ['mode', 'prIds']);
  assert.deepEqual(keys(vm.tooltip), ['main', 'sub']);
  assert.equal(vm.sections.length, 2);
  for (const s of vm.sections) {
    assert.deepEqual(keys(s), ['counts', 'drafts', 'error', 'finished', 'groups', 'limitHit', 'name', 'rows', 'warnings', 'watchId']);
    assert.deepEqual(keys(s.counts), ['action', 'drafts', 'finished', 'ready', 'total', 'waiting']);
  }
  const mine = vm.sections[0];
  assert.equal(mine.counts.total, 2);
  assert.equal(mine.counts.drafts, 1);
  assert.equal(mine.drafts.length, 1);
  const row = mine.rows[0];
  assert.deepEqual(keys(row), [
    'author', 'base', 'checksUrl', 'ci', 'ciOptionalFailing', 'conflict', 'filesUrl', 'group', 'head', 'isDraft', 'level', 'muted', 'number', 'prId',
    'queue', 'reasons', 'repo', 'repoShort', 'review', 'showAuthor', 'state', 'threads', 'title', 'tooltip', 'unseen', 'updatedAt', 'url',
  ]);
  assert.deepEqual(keys(row.review), ['approvals', 'approved', 'changes', 'none', 'required']);
  assert.deepEqual(row.threads, { unresolved: 1, unanswered: 1 });
  assert.equal(row.ci, 'failing');
  assert.deepEqual(row.ciOptionalFailing, []);
  assert.equal(row.conflict, 'no');
  assert.equal(row.checksUrl, `${row.url}/checks`);
  assert.equal(row.filesUrl, `${row.url}/files`);
  assert.equal(row.showAuthor, false);
  assert.deepEqual(row.reasons, ['CI: build', '1 thread waits on you']);
  assert.equal(row.tooltip.split('\n')[0], 'main ← feature-1');
  assert.match(row.tooltip, /Checks: 3 passed, 1 failed/);
  assert.match(row.tooltip, /Reviews: carol requested/);
  assert.match(row.tooltip, /Labels: backend/);
  assert.equal(vm.sections[1].rows[0].showAuthor, true);
  assert.deepEqual(vm.badge, { count: 1, worst: 'action' });
  assert.equal(vm.tooltip.main, 'PR Radar');
  assert.match(vm.tooltip.sub, /^1 need action · 0 waiting · 0 ready\nUpdated \d\d:\d\d$/);
});

test('repoShort drops the default owner', async () => {
  const { server, run } = setup({ defaultOwner: 'acme' });
  server.add({});
  const { viewModel } = await run();
  assert.equal(viewModel.sections[0].rows[0].repoShort, 'api');
});

test('testSignal previews the channels of a profile cell', () => {
  const { engine } = setup();
  const s = engine.testSignal('p-mine', 'ciFailed');
  assert.equal(s.popups.length, 1);
  assert.equal(s.popups[0].eventId, 'ciFailed');
  assert.equal(s.popups[0].persistent, true);
  assert.equal(s.popups[0].url, null);
  assert.deepEqual(s.popups[0].actions, []);
  assert.equal(s.sound, 'builtin:ci-failed');
  assert.equal(s.blink.mode, 'short');
  assert.equal(engine.viewModel().blink.mode, 'short');
  const quiet = engine.testSignal('p-others', 'ciPassed');
  assert.deepEqual([quiet.popups.length, quiet.sound, quiet.blink.mode], [0, null, 'none']);
  const newPr = engine.testSignal('p-others', 'newPr');
  assert.match(newPr.popups[0].title, /^New PR in Test · acme\/sample #1$/);
  assert.equal(newPr.sound, 'builtin:new-pr');
  const err = engine.testSignal('p-mine', 'error');
  assert.equal(err.popups[0].eventId, 'error');
  assert.equal(engine.testSignal('nope', 'ciFailed').popups.length, 0);
  assert.equal(engine.testSignal('p-mine', 'bogus').popups.length, 0);
});

test('muted PR: no popup or sound, still marked as new', async () => {
  const { server, store, run, advance, engine } = setup();
  const pr = server.add({ ci: 'PENDING' });
  await run();
  engine.setMuted(pr.id, true);
  assert.deepEqual(store.db.flags[pr.id], { muted: true, hidden: 0 });
  advance();
  server.update(pr.id, { ci: 'FAILURE', failing: ['x'] });
  const res = await run();
  assert.equal(res.signals.popups.length, 0);
  assert.equal(res.signals.sound, null);
  const row = res.viewModel.sections[0].rows[0];
  assert.equal(row.muted, true);
  assert.deepEqual(row.unseen, ['ciFailed']);
  engine.setMuted(pr.id, false);
  assert.equal(store.db.flags[pr.id], undefined);
});

test('hidden PR disappears until its updatedAt changes', async () => {
  const { server, store, run, advance, engine } = setup();
  const pr = server.add({ ci: 'FAILURE', failing: ['x'] });
  await run();
  const hidden = engine.hidePr(pr.id);
  assert.equal(hidden.sections[0].rows.length, 0);
  assert.equal(hidden.badge.count, 0);
  advance();
  const same = await run();
  assert.equal(same.viewModel.sections[0].rows.length, 0);
  advance();
  server.update(pr.id, { title: 'Changed' });
  const changed = await run();
  assert.equal(changed.viewModel.sections[0].rows.length, 1);
  assert.equal(store.db.flags[pr.id], undefined);
});

test('newly added watch is baselined, later new PRs give newPr', async () => {
  const { server, run, advance, engine } = setup();
  server.add({});
  server.add({ author: 'alice' });
  await run();
  engine.configure({ watchesJson: TEAM_WATCHES, profilesJson: '' });
  advance();
  const added = await run();
  assert.equal(added.signals.popups.length, 0, 'no newPr for the first cycle of a new watch');
  assert.equal(added.viewModel.sections[1].rows.length, 1);
  advance();
  const fresh = server.add({ author: 'bob', repo: 'acme/web', number: 7, title: 'Add widget' });
  const res = await run();
  assert.equal(res.signals.popups.length, 1);
  assert.equal(res.signals.popups[0].eventId, 'newPr');
  assert.equal(res.signals.popups[0].title, 'New PR in Team · acme/web #7');
  assert.equal(res.signals.popups[0].prId, fresh.id);
  assert.equal(res.signals.sound, 'builtin:new-pr');
  assert.equal(res.signals.blink.mode, 'short');

  engine.configure({ watchesJson: TEAM_WATCHES.replace('org:acme -author:@me', 'org:acme -author:@me -label:wip'), profilesJson: '' });
  advance();
  server.add({ author: 'carol', number: 8 });
  const changedQuery = await run();
  assert.equal(changedQuery.signals.popups.length, 0, 'a changed query starts a new baseline');
});

test('startup with saved state coalesces changes into one summary', async () => {
  const first = setup();
  const a = first.server.add({ ci: 'PENDING' });
  const b = first.server.add({ ci: 'PENDING' });
  await first.run();
  first.advance(8 * 3600e3);
  first.server.update(a.id, { ci: 'FAILURE', failing: ['x'] });
  first.server.update(b.id, { reviews: [{ id: 'R5', author: 'alice', state: 'APPROVED' }] });
  const second = setup({}, { server: first.server, store: first.store, clock: first.clock });
  const res = await second.run();
  assert.equal(res.signals.popups.length, 1);
  assert.equal(res.signals.popups[0].eventId, 'summary');
  assert.match(res.signals.popups[0].text, /Since 2026-12-03/);
  assert.equal(res.signals.sound, null, 'startupSummarySound is off by default');
  assert.equal(res.signals.blink.mode, 'short');
  first.advance();
  first.server.update(a.id, { ci: 'SUCCESS', failing: [] });
  const next = await second.run();
  assert.equal(next.signals.popups[0].eventId, 'readyToMerge', 'only the first cycle is a summary');
  assert.match(next.signals.popups[0].text, /CI passed/);
});

test('state reset outside the engine starts a new baseline', async () => {
  const { server, store, run, advance } = setup();
  const pr = server.add({ ci: 'PENDING' });
  await run();
  store.reset();
  advance();
  server.update(pr.id, { ci: 'FAILURE', failing: ['x'] });
  const res = await run();
  assert.equal(res.signals.popups.length, 0);
  assert.equal(res.signals.blink.mode, 'none', 'a new baseline does not blink');
  assert.equal(trayStatus(res.viewModel), 'active');
  assert.ok(store.db.pr[pr.id]);
  advance();
  server.update(pr.id, { ci: 'SUCCESS', failing: [] });
  const after = await run();
  assert.equal(after.signals.popups[0].eventId, 'readyToMerge');
});

test('engine.reset clears the store and baselines', async () => {
  const { server, store, run, engine, advance } = setup();
  const pr = server.add({ ci: 'PENDING' });
  await run();
  engine.reset();
  assert.equal(store.wasReset, true);
  assert.deepEqual(engine.viewModel().sections[0].rows, []);
  advance();
  server.update(pr.id, { ci: 'FAILURE', failing: ['x'] });
  const res = await run();
  assert.equal(res.signals.popups.length, 0);
});

test('fast cycle refreshes only active PRs; refreshPr forces details', async () => {
  const { server, run, advance } = setup();
  const active = server.add({ ci: 'PENDING' });
  server.add({ ci: 'SUCCESS' });
  const first = await run();
  assert.equal(first.next.kind, 'fast');
  assert.ok(first.next.delayMs >= 54e3 && first.next.delayMs <= 66e3);
  server.calls.length = 0;
  advance(60e3);
  await run('fast');
  assert.deepEqual(server.calls.map((c) => c.name), ['Status']);
  assert.deepEqual(server.calls[0].variables.ids, [active.id]);

  server.calls.length = 0;
  advance(1000);
  await run('pr', { prIds: [active.id] });
  assert.deepEqual(server.calls.map((c) => c.name), ['Status', 'Details']);
  assert.deepEqual(server.calls[1].variables, { id0: active.id });
  assert.match(server.calls[1].query, /p0: node\(id: \$id0\)/);
  assert.match(server.calls[1].query, /isRequired\(pullRequestId: \$id0\)/);
});

test('mergeState sweep runs at most every 10 minutes for PRs without fresh details', async () => {
  const { server, run, advance } = setup();
  const pr = server.add({ mergeState: 'CLEAN' });
  await run();
  advance(11 * 60e3);
  server.prs.get(pr.id).mergeState = 'BEHIND';
  server.calls.length = 0;
  const res = await run();
  assert.ok(server.calls.some((c) => c.name === 'MergeState'));
  assert.equal(res.viewModel.sections[0].rows[0].level, 'action');
  assert.deepEqual(res.viewModel.sections[0].rows[0].reasons, ['branch out of date']);
  server.calls.length = 0;
  advance(180e3);
  await run();
  assert.ok(!server.calls.some((c) => c.name === 'MergeState'));
});

test('do not disturb: no popups or sound, blink kept by default', async () => {
  const { server, run, advance, clock } = setup();
  const pr = server.add({ ci: 'PENDING' });
  await run();
  advance();
  clock.dnd = { inhibited: true, soundsInhibited: false };
  server.update(pr.id, { ci: 'FAILURE', failing: ['x'] });
  const res = await run();
  assert.equal(res.signals.popups.length, 0);
  assert.equal(res.signals.sound, null);
  assert.equal(res.signals.blink.mode, 'short');

  const quiet = setup({ blinkInDnd: false });
  const other = quiet.server.add({ ci: 'PENDING' });
  await quiet.run();
  quiet.advance();
  quiet.clock.dnd = { inhibited: true, soundsInhibited: false };
  quiet.server.update(other.id, { ci: 'FAILURE', failing: ['x'] });
  const off = await quiet.run();
  assert.equal(off.signals.blink.mode, 'none', 'blinkInDnd off: no blink');
  assert.equal(trayStatus(off.viewModel), 'active');
});

test('cycles never overlap', async () => {
  const { server, run } = setup();
  server.add({});
  const [a, b] = await Promise.all([run(), run()]);
  assert.equal(a.skipped, undefined);
  assert.equal(b.skipped, 'running');
  assert.equal(server.count('Viewer'), 1);
});

test('a thrown request does not leave the engine stuck', async () => {
  const { server, run, advance, engine } = setup();
  server.add({});
  server.hook = () => {
    throw new Error('boom');
  };
  const res = await run();
  assert.equal(engine.isRunning(), false);
  assert.equal(res.viewModel.status.offlineSince !== null, true);
  server.hook = null;
  advance(60e3);
  const ok = await run();
  assert.equal(ok.viewModel.sections[0].rows.length, 1);
});

test('normalizeConfig parses JSON keys defensively', () => {
  const cfg = normalizeConfig({
    watchesJson: '{not json',
    profilesJson: '',
    aliasesJson: '[1,2]',
    errorChannelsJson: '{"blink":"short","popup":"nope","sound":"builtin:error"}',
    ignoredAuthors: ['ci-bot', ' ', 'ci-bot', 'carol'],
    resultLimit: 500,
    intervalFastSec: 'abc',
  });
  assert.deepEqual(cfg.watches.map((w) => w.id), ['mine']);
  assert.ok(cfg.problems.some((p) => p.startsWith('watches')));
  assert.ok(cfg.problems.some((p) => p.startsWith('aliases')));
  assert.equal(cfg.profilesCreated, true);
  assert.deepEqual(cfg.profileList.map((p) => p.id), ['p-mine', 'p-others']);
  assert.equal(cfg.profiles['p-mine'].events.ciFailed.sound, 'builtin:ci-failed');
  assert.deepEqual(cfg.settings.error, { blink: 'short', popup: 'off', sound: 'builtin:error' });
  assert.deepEqual(cfg.ignoredAuthors, ['ci-bot', 'carol']);
  assert.equal(cfg.resultLimit, 100);
  assert.equal(cfg.intervals.intervalFastSec, 60);

  const map = normalizeConfig({ profilesJson: JSON.stringify({ x: { name: 'X', events: { ciFailed: { blink: 'short' } } } }), watchesJson: '[]' });
  assert.equal(map.profilesCreated, false);
  assert.deepEqual(map.profiles.x.events.ciFailed, { blink: 'short', popup: 'off', sound: null });
  assert.deepEqual(map.profiles.x.events.merged, { blink: 'off', popup: 'off', sound: null });
  assert.deepEqual(map.watches, []);

  const again = normalizeConfig(cfg);
  assert.deepEqual(again.watches, cfg.watches);
  assert.deepEqual(again.profiles, cfg.profiles);
  assert.deepEqual(again.settings, cfg.settings);
});

test('normalizeConfig: blinkShortMs from main.qml, an old blinkShortSec is ignored', () => {
  assert.equal(normalizeConfig({}).settings.blinkShortMs, 2200);
  assert.equal(normalizeConfig({ blinkShortMs: 3300 }).settings.blinkShortMs, 3300);
  assert.equal(normalizeConfig({ blinkShortMs: 'abc' }).settings.blinkShortMs, 2200);
  const legacy = normalizeConfig({ blinkShortSec: 30, soundVolume: 50, profilesJson: '' });
  assert.deepEqual(legacy.problems, []);
  assert.equal(legacy.settings.blinkShortMs, 2200);
  assert.equal(legacy.settings.soundVolume, 50);
  assert.equal('blinkShortSec' in legacy.settings, false);
  const nested = normalizeConfig({ settings: { blinkShortSec: 5, blinkShortMs: 1100 } });
  assert.equal(nested.settings.blinkShortMs, 1100);
  assert.equal('blinkShortSec' in nested.settings, false);
});

test('watch referencing a missing profile shows a warning', async () => {
  const { server, run } = setup({ watchesJson: JSON.stringify([{ id: 'w', name: 'W', query: 'mine', profile: 'gone' }]) });
  server.add({});
  const { viewModel } = await run();
  assert.deepEqual(viewModel.sections[0].warnings, ['Notification profile "gone" not found']);
});

test('no watches: empty sections and a hint in the tooltip', async () => {
  const { run } = setup({ watchesJson: '[]' });
  const { viewModel } = await run();
  assert.deepEqual(viewModel.sections, []);
  assert.match(viewModel.tooltip.sub, /^No watches/);
});

const FAILING_WATCHES = JSON.stringify([
  { id: 'mine', name: 'My PRs', query: 'mine', profile: 'p-mine', inBadge: true, enabled: true },
  { id: 'red', name: 'Red', query: 'mine ci:failing', profile: 'p-mine', inBadge: false, enabled: true },
]);

test('optional failing checks do not make CI failing', async () => {
  const { server, run, advance } = setup({ watchesJson: FAILING_WATCHES });
  const pr = server.add({ ci: 'PENDING' });
  await run();
  advance();
  server.update(pr.id, { ci: 'FAILURE', optionalFailing: ['e2e', 'lint'] });
  const res = await run();
  assert.ok(res.signals.popups.every((p) => p.eventId !== 'ciFailed'));
  assert.notEqual(res.signals.sound, 'builtin:ci-failed');
  assert.equal(res.signals.popups[0].eventId, 'readyToMerge');
  assert.match(res.signals.popups[0].text, /CI passed/);
  const [mine, red] = res.viewModel.sections;
  const row = mine.rows[0];
  assert.equal(row.ci, 'passing');
  assert.equal(row.level, 'ready');
  assert.deepEqual(row.reasons, ['ready to merge']);
  assert.deepEqual(row.ciOptionalFailing, ['e2e', 'lint']);
  assert.equal(res.viewModel.badge.count, 0);
  assert.equal(red.rows.length, 0, 'ci:failing ignores optional checks');
});

test('a required failure is detected by the counts signature while the rollup stays FAILURE', async () => {
  const { server, run, advance } = setup({ watchesJson: FAILING_WATCHES });
  const pr = server.add({ ci: 'FAILURE', optionalFailing: ['e2e'] });
  await run();
  advance();
  server.prs.get(pr.id).failing = ['build'];
  server.calls.length = 0;
  const res = await run();
  assert.ok(server.calls.some((c) => c.name === 'Details' && c.ids.indexOf(pr.id) >= 0), 'details fetched without updatedAt change');
  assert.equal(res.signals.popups.length, 1);
  assert.equal(res.signals.popups[0].eventId, 'ciFailed');
  assert.match(res.signals.popups[0].text, /Failed: build/);
  assert.doesNotMatch(res.signals.popups[0].text, /e2e/);
  assert.equal(res.signals.sound, 'builtin:ci-failed');
  const [mine, red] = res.viewModel.sections;
  assert.equal(mine.rows[0].ci, 'failing');
  assert.deepEqual(mine.rows[0].reasons, ['CI: build']);
  assert.deepEqual(mine.rows[0].ciOptionalFailing, ['e2e']);
  assert.equal(res.viewModel.badge.count, 1);
  assert.deepEqual(red.rows.map((r) => r.prId), [pr.id]);
});

test('a PR without required checks has CI none even when its checks fail', async () => {
  const { server, run } = setup();
  server.add({ ci: 'FAILURE', failing: ['build'], required: false });
  const res = await run();
  const row = res.viewModel.sections[0].rows[0];
  assert.equal(row.ci, 'none');
  assert.equal(row.level, 'ready');
  assert.deepEqual(row.ciOptionalFailing, ['build']);
  assert.equal(res.viewModel.badge.count, 0);
});

test('a pending required check keeps CI pending and the PR active', async () => {
  const { server, run, advance } = setup();
  const pr = server.add({ ci: 'FAILURE', optionalFailing: ['e2e'], pending: true });
  const first = await run();
  assert.equal(first.viewModel.sections[0].rows[0].ci, 'pending');
  assert.equal(first.viewModel.sections[0].rows[0].level, 'waiting');
  assert.equal(first.next.kind, 'fast');
  advance(60e3);
  server.prs.get(pr.id).pending = false;
  const res = await run('fast');
  assert.equal(res.viewModel.sections[0].rows[0].ci, 'passing');
  assert.ok(res.signals.popups.every((p) => p.eventId !== 'ciFailed'));
});

test('after a push whose details failed, the next cycle still reports the required failure', async () => {
  const { server, run, advance } = setup();
  const pr = server.add({ ci: 'FAILURE', failing: ['build'] });
  await run();
  advance();
  server.update(pr.id, { headOid: 'oid-1-2' });
  server.hook = (name) => (name === 'Details' ? { kind: 'server', data: null, errors: [], rateLimit: null, retryAfterSec: null, status: 502 } : null);
  const failed = await run();
  assert.equal(failed.signals.popups.length, 0);
  assert.equal(failed.viewModel.sections[0].rows[0].ci, 'pending');
  server.hook = null;
  advance(60e3);
  const res = await run();
  assert.equal(res.signals.popups[0].eventId, 'ciFailed');
});

const toLegacy = (snap) =>
  Object.assign({}, snap, {
    ci: { state: snap.ci.rollupState, oid: snap.ci.oid, counts: snap.ci.counts, failing: snap.ci.failing.concat(snap.ci.optionalFailing) },
  });

test('upgrade: snapshots saved without required-check data produce no CI events', async () => {
  const first = setup();
  const a = first.server.add({ ci: 'FAILURE', optionalFailing: ['e2e'] });
  const b = first.server.add({ ci: 'FAILURE', failing: ['build'] });
  const c = first.server.add({ ci: 'FAILURE', failing: ['lint'], required: false });
  await first.run();
  for (const id of Object.keys(first.store.db.pr)) first.store.db.pr[id] = toLegacy(first.store.db.pr[id]);
  first.advance();
  const second = setup({}, { server: first.server, store: first.store, clock: first.clock });
  assert.equal(second.engine.load().badge.count, 3, 'legacy state is shown until the first cycle');
  first.server.calls.length = 0;
  const res = await second.run();
  assert.deepEqual(res.signals.popups, []);
  assert.equal(res.signals.sound, null);
  assert.equal(res.viewModel.blink.mode, 'none');
  const detailed = first.server.calls.filter((x) => x.name === 'Details').reduce((acc, x) => acc.concat(x.ids), []);
  assert.deepEqual(detailed.slice().sort(), [a.id, b.id, c.id].sort());
  const byId = {};
  for (const row of res.viewModel.sections[0].rows) byId[row.prId] = row;
  assert.equal(byId[a.id].ci, 'passing');
  assert.equal(byId[b.id].ci, 'failing');
  assert.equal(byId[c.id].ci, 'none');
  assert.equal(res.viewModel.badge.count, 1);
  assert.ok(Object.values(first.store.db.pr).every((s) => s.ci.requiredKnown === true));

  first.advance();
  first.server.prs.get(a.id).failing = ['build'];
  const next = await second.run();
  assert.equal(next.signals.popups.length, 1);
  assert.equal(next.signals.popups[0].eventId, 'ciFailed');
});

test('upgrade: CI computed by an older calculation is refetched without CI events', async () => {
  const first = setup();
  const a = first.server.add({ ci: 'SUCCESS' });
  await first.run();
  const stored = first.store.db.pr[a.id];
  first.store.db.pr[a.id] = Object.assign({}, stored, {
    ci: Object.assign({}, stored.ci, { state: 'FAILURE', failing: [{ name: 'build', url: null }], version: undefined }),
  });
  first.advance();
  const second = setup({}, { server: first.server, store: first.store, clock: first.clock });
  first.server.calls.length = 0;
  const res = await second.run();
  assert.deepEqual(res.signals.popups, []);
  assert.equal(res.viewModel.blink.mode, 'none');
  const detailed = first.server.calls.filter((x) => x.name === 'Details').reduce((acc, x) => acc.concat(x.ids), []);
  assert.deepEqual(detailed, [a.id]);
  assert.equal(res.viewModel.sections[0].rows[0].ci, 'passing');
  assert.equal(first.store.db.pr[a.id].ci.version, CI_VERSION);
});

test('upgrade: failed details in the first cycle keep CI events suppressed', async () => {
  const first = setup();
  const a = first.server.add({ ci: 'FAILURE', optionalFailing: ['e2e'] });
  await first.run();
  for (const id of Object.keys(first.store.db.pr)) first.store.db.pr[id] = toLegacy(first.store.db.pr[id]);
  first.advance();
  const second = setup({}, { server: first.server, store: first.store, clock: first.clock });
  first.server.hook = (name) => (name === 'Details' ? { kind: 'server', data: null, errors: [], rateLimit: null, retryAfterSec: null, status: 502 } : null);
  const failed = await second.run();
  assert.deepEqual(failed.signals.popups, []);
  assert.equal(typeof first.store.db.pr[a.id].ci.requiredKnown, 'undefined');
  first.server.hook = null;
  first.advance(60e3);
  const res = await second.run();
  assert.deepEqual(res.signals.popups, []);
  assert.equal(res.viewModel.sections[0].rows[0].ci, 'passing');
  assert.equal(first.store.db.pr[a.id].ci.requiredKnown, true);
});

test('mergeRequests keeps the strongest kind and all PR ids', () => {
  assert.equal(mergeRequests(null, null), null);
  assert.deepEqual(mergeRequests(null, { kind: 'fast' }), { kind: 'fast', prIds: [] });
  assert.deepEqual(mergeRequests({ kind: 'pr', prIds: ['a'] }, { kind: 'pr', prIds: ['b', 'a'] }), { kind: 'pr', prIds: ['a', 'b'] });
  assert.deepEqual(mergeRequests({ kind: 'full' }, { kind: 'pr', prIds: ['a'] }), { kind: 'full', prIds: ['a'] });
  assert.deepEqual(mergeRequests({ kind: 'fast' }, { kind: 'full' }), { kind: 'full', prIds: [] });
});
