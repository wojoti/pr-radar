import { compile } from './dsl/index.mjs';
import { DISCOVER_QUERY, MERGE_STATE_QUERY, STATUS_QUERY, VIEWER_QUERY, buildDetailsRequest } from './github/queries.mjs';
import { CI_VERSION, detailsNodes, fromStatusNode, withDetails, withMergeState } from './github/normalize.mjs';
import { chunk, isActive, nextCycle, rateMode, selectForDetails, shrinkBatch } from './scheduler.mjs';
import { diffEvents } from './events/diff.mjs';
import { resolveSignals } from './events/channels.mjs';
import { sameLogin } from './model/derive.mjs';
import { DEFAULT_WATCHES, defaultProfiles, normalizeCell, normalizeConfig } from './engine/config.mjs';
import { compileGroupRules } from './engine/groups.mjs';
import { buildRow, buildViewModel, emptyStatus, emptyViewModel as emptyView, isWithinFinished, trayStatus as trayStatusOf } from './engine/view.mjs';
import { GRACE_FULL_CYCLES, computeMembership, toSets } from './engine/membership.mjs';
import { buildTestSignals } from './engine/testsignal.mjs';
import { shortBlinkMs as shortBlinkOf } from './events/presets.mjs';

export {
  DEFAULT_WATCHES,
  GRACE_FULL_CYCLES,
  buildRow,
  buildTestSignals,
  buildViewModel,
  defaultProfiles,
  normalizeCell,
  normalizeConfig,
};

export function emptyViewModel() {
  return emptyView();
}

export function trayStatus(viewModel) {
  return trayStatusOf(viewModel);
}

export function shortBlinkMs(pulseCycleMs) {
  return shortBlinkOf(pulseCycleMs);
}

export const STATUS_BATCH = 25;
export const DETAILS_BATCH = 10;
export const MERGE_STATE_BATCH = 25;
export const MERGE_STATE_EVERY_MS = 10 * 60e3;
const RETENTION_EVERY_MS = 6 * 3600e3;
const UNTRACKED_RETENTION_MS = 7 * 86400e3;
const SECONDARY_DEFAULT_SEC = 60;
const RETRYABLE = new Set(['html', 'server']);
const KIND_RANK = { pr: 0, fast: 1, full: 2 };

const nodesSpec = (query) => ({
  build: (ids) => ({ query, variables: { ids } }),
  nodes: (data) => (Array.isArray(data?.nodes) ? data.nodes : null),
});

const DETAILS_SPEC = {
  build: buildDetailsRequest,
  nodes: (data, ids) => detailsNodes(data, ids.length),
};

const hasRequiredCi = (pr) => !!pr.ci && typeof pr.ci.requiredKnown === 'boolean' && pr.ci.version === CI_VERSION;

function upgradeBaseline(prev, curr) {
  let out = prev;
  for (const id of Object.keys(curr)) {
    const p = prev[id];
    if (!p || !curr[id] || hasRequiredCi(p)) continue;
    if (out === prev) out = Object.assign({}, prev);
    out[id] = Object.assign({}, p, { ci: curr[id].ci });
  }
  return out;
}

export function emptySignals() {
  return { popups: [], sound: null, soundAt: null, blink: { mode: 'none', prIds: [] }, unseen: {} };
}

export function mergeRequests(a, b) {
  if (!a && !b) return null;
  const x = a || b;
  const y = a && b ? b : null;
  const kindOf = (r) => (KIND_RANK[r.kind] !== undefined ? r.kind : 'full');
  let kind = kindOf(x);
  if (y && KIND_RANK[kindOf(y)] > KIND_RANK[kind]) kind = kindOf(y);
  const prIds = [];
  for (const id of (x.prIds || []).concat(y ? y.prIds || [] : [])) {
    if (prIds.indexOf(id) < 0) prIds.push(id);
  }
  return { kind, prIds };
}

const toSet = (value) => (value instanceof Set ? new Set(value) : new Set(value ? Array.from(value) : []));

const union = (a, b) => {
  const out = (a || []).slice();
  for (const x of b || []) if (out.indexOf(x) < 0) out.push(x);
  return out;
};

function copyMembership(membership) {
  const out = {};
  for (const watchId of Object.keys(membership || {})) {
    out[watchId] = {};
    for (const prId of Object.keys(membership[watchId] || {})) {
      const e = membership[watchId][prId] || {};
      out[watchId][prId] = { since: e.since ?? null, missed: Number(e.missed) || 0 };
    }
  }
  return out;
}

function firstMessage(result) {
  const e = (result.errors || [])[0];
  return e && e.message ? e.message : `request failed (${result.kind})`;
}

function errorText(cycle) {
  if (cycle.fatal === 'auth') return 'GitHub CLI is not logged in. Run gh auth login.';
  if (cycle.fatal === 'rateLimit') return 'GitHub rate limit exhausted';
  if (cycle.fatal === 'secondary') return `GitHub secondary rate limit, retrying in ${cycle.retryAfterSec} s`;
  if (cycle.network > 0) return cycle.timedOut ? 'Request to GitHub timed out' : 'Network error';
  if (cycle.transport > 0) return 'GitHub returned a server error';
  return null;
}

function freshState() {
  return {
    loaded: false,
    snapshots: {},
    seen: new Set(),
    membership: {},
    candidates: {},
    flags: {},
    viewer: null,
    storedViewer: null,
    viewerFetched: false,
    baselinePending: false,
    startupSummaryPending: false,
    summarySince: null,
    watchSignatures: {},
    search: {},
    unavailable: new Set(),
    unseen: {},
    blink: { mode: 'none', prIds: [], until: null },
    lastSoundAt: null,
    rateLimit: null,
    failures: 0,
    offlineSince: null,
    authMissing: false,
    lastError: null,
    lastSync: null,
    lastFullAt: null,
    lastMergeSweepAt: null,
    lastRetentionAt: null,
    waitUntil: null,
    running: false,
    lastCycle: null,
  };
}

export function createEngine(deps) {
  const request = deps.request;
  const store = deps.store;
  const clock = deps.now || (() => Date.now());
  const log = deps.log || (() => {});
  const random = deps.random || Math.random;
  const dndOf = deps.dnd || (() => null);

  let config = normalizeConfig({});
  let compiled = {};
  let compiledGroups = [];
  let state = freshState();

  const enabledWatches = () => config.watches.filter((w) => w.enabled !== false);

  function ctxFor(now) {
    return {
      viewer: state.viewer || '',
      ignoredAuthors: config.ignoredAuthors,
      now,
      defaultOwner: config.defaultOwner,
      aliases: config.aliases,
    };
  }

  function compileWatch(w, now) {
    let c;
    try {
      c = compile(w.query, ctxFor(now));
    } catch (e) {
      c = {
        ok: false,
        errors: [{ code: 'E-INTERNAL', message: String(e && e.message ? e.message : e), start: 0, end: 0 }],
        warnings: [],
        canonical: '',
        server: '',
        local: null,
        localText: '',
        needs: { details: false, mergeState: false },
      };
    }
    return Object.assign({}, c, { signature: c.ok ? c.canonical : null });
  }

  function compileAll(now) {
    const next = {};
    for (const w of config.watches) next[w.id] = compileWatch(w, now);
    compiled = next;
  }

  function load() {
    if (state.loaded) return;
    state.snapshots = store.loadSnapshots() || {};
    state.seen = toSet(store.loadSeen());
    state.membership = copyMembership(store.loadMembership());
    state.candidates = copyMembership(state.membership);
    state.flags = store.loadFlags() || {};
    const meta = store.loadMeta() || {};
    state.storedViewer = typeof meta.viewer === 'string' && meta.viewer ? meta.viewer : null;
    if (!state.viewer) state.viewer = state.storedViewer;
    state.lastSync = Number.isFinite(Number(meta.lastSync)) && meta.lastSync != null ? Number(meta.lastSync) : null;
    state.watchSignatures = meta.watchBaselines && typeof meta.watchBaselines === 'object' ? meta.watchBaselines : {};
    state.rateLimit = meta.rateLimit && typeof meta.rateLimit === 'object' ? meta.rateLimit : null;
    state.baselinePending = !!store.wasReset || state.lastSync === null;
    state.startupSummaryPending = !state.baselinePending;
    state.summarySince = state.lastSync;
    state.loaded = true;
  }

  function reloadAfterReset() {
    const keep = { viewer: state.viewer, viewerFetched: state.viewerFetched, rateLimit: state.rateLimit };
    state = freshState();
    load();
    state.viewer = keep.viewer;
    state.viewerFetched = keep.viewerFetched;
    state.rateLimit = keep.rateLimit;
    state.baselinePending = true;
    state.startupSummaryPending = false;
  }

  function detectExternalReset() {
    if (state.lastSync === null || typeof store.getMeta !== 'function') return;
    const stamp = store.getMeta('lastSync');
    if (stamp === undefined || stamp === null) {
      log('state was reset outside the engine, starting a new baseline');
      reloadAfterReset();
    }
  }

  function blockedUntil(now) {
    if (state.waitUntil && now < state.waitUntil) return { reason: 'secondary', until: state.waitUntil };
    if (rateMode(state.rateLimit) === 'paused') {
      const reset = Date.parse(state.rateLimit?.resetAt ?? '');
      if (Number.isFinite(reset) && reset > now) return { reason: 'rateLimit', until: reset };
    }
    return null;
  }

  const stopped = (cycle) => !!cycle.fatal || cycle.abort || cycle.network > 0;

  function setFatal(cycle, kind) {
    if (!cycle.fatal || kind === 'auth') cycle.fatal = kind;
  }

  function account(cycle, r) {
    if (r.rateLimit && typeof r.rateLimit === 'object') {
      state.rateLimit = Object.assign({}, state.rateLimit || {}, r.rateLimit);
      cycle.cost += Number(r.rateLimit.cost) || 0;
    }
    if (r.kind === 'ok' || r.kind === 'graphql') cycle.ok += 1;
    else if (r.kind === 'network') {
      cycle.network += 1;
      if (r.timedOut) cycle.timedOut = true;
    } else if (r.kind === 'auth') setFatal(cycle, 'auth');
    else if (r.kind === 'rateLimit') {
      setFatal(cycle, 'rateLimit');
      state.rateLimit = Object.assign({ cost: null, resetAt: null, limit: null }, state.rateLimit || {}, r.rateLimit || {}, {
        remaining: 0,
      });
    } else if (r.kind === 'secondary') {
      setFatal(cycle, 'secondary');
      const sec = Number(r.retryAfterSec);
      cycle.retryAfterSec = Number.isFinite(sec) && sec > 0 ? sec : SECONDARY_DEFAULT_SEC;
    }
  }

  function call(cycle, query, variables) {
    cycle.requests += 1;
    let pending;
    try {
      pending = Promise.resolve(request(query, variables));
    } catch (e) {
      pending = Promise.reject(e);
    }
    return pending
      .then(
        (r) => r || { kind: 'network', data: null, errors: [], rateLimit: null, retryAfterSec: null },
        (e) => ({
          kind: 'network',
          data: null,
          errors: [{ message: String(e && e.message ? e.message : e), type: null, path: null }],
          rateLimit: null,
          retryAfterSec: null,
        }),
      )
      .then((r) => {
        account(cycle, r);
        return r;
      });
  }

  function newCycle(kind, now, opts) {
    return {
      kind,
      now,
      opts,
      ctx: ctxFor(now),
      prev: state.snapshots,
      curr: Object.assign({}, state.snapshots),
      freshStatus: new Set(),
      freshDetails: new Set(),
      changed: new Set(),
      missing: new Set(),
      force: new Set(opts.prIds || []),
      results: {},
      search: {},
      fatal: null,
      abort: false,
      timedOut: false,
      retryAfterSec: null,
      network: 0,
      transport: 0,
      ok: 0,
      discovered: 0,
      cost: 0,
      requests: 0,
      startedAt: clock(),
    };
  }

  function ensureViewer(cycle) {
    if (state.viewerFetched) return null;
    return call(cycle, VIEWER_QUERY, {}).then((r) => {
      const login = r.data?.viewer?.login;
      if ((r.kind === 'ok' || r.kind === 'graphql') && login) {
        if (state.storedViewer && !sameLogin(state.storedViewer, login)) {
          state.baselinePending = true;
          state.startupSummaryPending = false;
        }
        state.viewer = login;
        state.viewerFetched = true;
        cycle.ctx.viewer = login;
        return;
      }
      if (RETRYABLE.has(r.kind)) cycle.transport += 1;
      if (!state.viewer) cycle.abort = true;
    });
  }

  function discoverOne(cycle, w) {
    const c = compileWatch(w, cycle.now);
    compiled[w.id] = c;
    if (!c.ok || stopped(cycle)) return null;
    return call(cycle, DISCOVER_QUERY, { q: c.server, first: config.resultLimit }).then((r) => {
      const search = r.data?.search;
      if ((r.kind === 'ok' || r.kind === 'graphql') && search && Array.isArray(search.nodes)) {
        const ids = [];
        for (const n of search.nodes) if (n && n.id && ids.indexOf(n.id) < 0) ids.push(n.id);
        const issueCount = Number(search.issueCount);
        const total = Number.isFinite(issueCount) ? issueCount : ids.length;
        cycle.results[w.id] = { ids };
        cycle.discovered += 1;
        cycle.search[w.id] = {
          error: null,
          warnings: r.kind === 'graphql' ? [`GitHub: ${firstMessage(r)}`] : [],
          limitHit: total > config.resultLimit,
          issueCount: total,
        };
        return;
      }
      if (r.kind === 'graphql' || r.kind === 'ok') {
        cycle.search[w.id] = { error: `GitHub: ${firstMessage(r)}`, warnings: [], limitHit: false, issueCount: null };
        return;
      }
      if (RETRYABLE.has(r.kind)) {
        cycle.transport += 1;
        const prev = state.search[w.id] || {};
        cycle.search[w.id] = Object.assign({}, prev, {
          warnings: ['GitHub search failed, showing previous results'],
        });
      }
    });
  }

  function discoverAll(cycle) {
    let chain = Promise.resolve();
    for (const w of enabledWatches()) chain = chain.then(() => discoverOne(cycle, w));
    return chain;
  }

  function openMemberSnapshots(snapshots, membership) {
    const out = new Map();
    for (const w of enabledWatches()) {
      for (const id of Object.keys(membership[w.id] || {})) {
        const pr = snapshots[id];
        if (pr && pr.state === 'OPEN') out.set(id, pr);
      }
    }
    return Array.from(out.values());
  }

  function statusTargets(cycle) {
    const ids = [];
    const add = (id) => {
      if (id && ids.indexOf(id) < 0) ids.push(id);
    };
    if (cycle.kind === 'full') {
      for (const w of enabledWatches()) {
        const res = cycle.results[w.id];
        if (res) res.ids.forEach(add);
        for (const id of Object.keys(state.candidates[w.id] || {})) {
          const pr = cycle.curr[id];
          if (!pr || pr.state === 'OPEN') add(id);
        }
      }
    } else if (cycle.kind === 'fast') {
      for (const pr of openMemberSnapshots(cycle.curr, state.membership)) if (isActive(pr)) add(pr.id);
    }
    cycle.force.forEach(add);
    return ids;
  }

  function runBatch(cycle, spec, ids, handlers, canRetry) {
    const req = spec.build(ids);
    return call(cycle, req.query, req.variables).then((r) => {
      if (r.kind === 'ok' || r.kind === 'graphql') {
        const nodes = spec.nodes(r.data, ids);
        if (!nodes) {
          cycle.transport += 1;
          return null;
        }
        ids.forEach((id, i) => {
          const node = nodes[i];
          if (node && node.id) handlers.node(id, node);
          else handlers.missing(id);
        });
        return null;
      }
      if (RETRYABLE.has(r.kind)) {
        if (canRetry && !stopped(cycle)) {
          const size = shrinkBatch(ids.length);
          return Promise.all(chunk(ids, size).map((part) => runBatch(cycle, spec, part, handlers, false)));
        }
        cycle.transport += 1;
      }
      return null;
    });
  }

  function runBatches(cycle, spec, ids, size, handlers) {
    if (!ids.length || stopped(cycle)) return Promise.resolve();
    return Promise.all(chunk(ids, size).map((part) => runBatch(cycle, spec, part, handlers, true))).then(() => undefined);
  }

  function fetchStatus(cycle) {
    if (stopped(cycle)) return null;
    return runBatches(cycle, nodesSpec(STATUS_QUERY), statusTargets(cycle), STATUS_BATCH, {
      node: (id, node) => {
        const snap = fromStatusNode(node, cycle.curr[id], cycle.now);
        if (!snap) {
          cycle.missing.add(id);
          return;
        }
        cycle.curr[id] = snap;
        cycle.freshStatus.add(id);
        cycle.changed.add(id);
      },
      missing: (id) => cycle.missing.add(id),
    });
  }

  function fetchDetails(cycle) {
    if (stopped(cycle) || cycle.freshStatus.size === 0) return null;
    const fresh = {};
    cycle.freshStatus.forEach((id) => {
      fresh[id] = cycle.curr[id];
    });
    const ids = selectForDetails(cycle.prev, fresh, cycle.now);
    cycle.force.forEach((id) => {
      if (cycle.freshStatus.has(id) && ids.indexOf(id) < 0) ids.push(id);
    });
    return runBatches(cycle, DETAILS_SPEC, ids, DETAILS_BATCH, {
      node: (id, node) => {
        cycle.curr[id] = withDetails(cycle.curr[id], node, cycle.now);
        cycle.freshDetails.add(id);
        cycle.changed.add(id);
      },
      missing: () => {},
    });
  }

  function sweepMergeState(cycle) {
    if (stopped(cycle)) return null;
    if (state.lastMergeSweepAt !== null && cycle.now - state.lastMergeSweepAt < MERGE_STATE_EVERY_MS) return null;
    const ids = [];
    cycle.freshStatus.forEach((id) => {
      if (cycle.curr[id].state === 'OPEN' && !cycle.freshDetails.has(id)) ids.push(id);
    });
    const before = cycle.transport;
    return runBatches(cycle, nodesSpec(MERGE_STATE_QUERY), ids, MERGE_STATE_BATCH, {
      node: (id, node) => {
        cycle.curr[id] = withMergeState(cycle.curr[id], node, cycle.now);
        cycle.changed.add(id);
      },
      missing: () => {},
    }).then(() => {
      if (!stopped(cycle) && cycle.transport === before) state.lastMergeSweepAt = cycle.now;
    });
  }

  function mergeBlink(incoming, now) {
    const curr = effectiveBlink(now);
    if (!incoming || incoming.mode === 'none') return curr;
    if (incoming.mode === 'untilSeen') {
      const prIds = curr.mode === 'untilSeen' ? union(curr.prIds, incoming.prIds) : (incoming.prIds || []).slice();
      return { mode: 'untilSeen', prIds, until: null };
    }
    if (curr.mode === 'untilSeen') return curr;
    return {
      mode: 'short',
      prIds: union(curr.mode === 'short' ? curr.prIds : [], incoming.prIds),
      until: now + config.settings.blinkShortMs,
    };
  }

  function effectiveBlink(now) {
    const b = state.blink;
    if (b.mode === 'short' && (b.until === null || b.until <= now)) {
      state.blink = { mode: 'none', prIds: [], until: null };
    }
    return state.blink;
  }

  function applySignals(signals, now, withUnseen) {
    if (withUnseen) {
      const unseen = Object.assign({}, state.unseen);
      for (const prId of Object.keys(signals.unseen || {})) unseen[prId] = union(unseen[prId], signals.unseen[prId]);
      state.unseen = unseen;
    }
    // The window starts when the signal goes out, not when a possibly long cycle started.
    state.blink = mergeBlink(signals.blink, Math.max(now, clock()));
    if (signals.sound) state.lastSoundAt = signals.soundAt ?? now;
  }

  function mutedSet() {
    return new Set(Object.keys(state.flags).filter((id) => state.flags[id] && state.flags[id].muted));
  }

  function clearChangedHidden(cycle) {
    cycle.freshStatus.forEach((id) => {
      const flag = state.flags[id];
      if (!flag || !flag.hidden) return;
      if (Date.parse(cycle.curr[id].updatedAt ?? '') === flag.hidden) return;
      store.setFlag(id, { hidden: 0 });
      const next = Object.assign({}, state.flags);
      if (flag.muted) next[id] = { muted: true, hidden: 0 };
      else delete next[id];
      state.flags = next;
    });
  }

  function untrackedStale(cycle, candidates) {
    const tracked = new Set();
    for (const watchId of Object.keys(candidates)) for (const id of Object.keys(candidates[watchId])) tracked.add(id);
    const out = [];
    for (const id of Object.keys(cycle.curr)) {
      const pr = cycle.curr[id];
      if (tracked.has(id) || !pr || pr.state !== 'OPEN') continue;
      if (Number.isFinite(pr.fetchedAt) && cycle.now - pr.fetchedAt > UNTRACKED_RETENTION_MS) out.push(id);
    }
    return out;
  }

  function forget(ids) {
    if (!ids.length) return;
    const gone = new Set(ids);
    const snapshots = Object.assign({}, state.snapshots);
    const flags = Object.assign({}, state.flags);
    const unseen = Object.assign({}, state.unseen);
    for (const id of ids) {
      delete snapshots[id];
      delete flags[id];
      delete unseen[id];
      state.unavailable.delete(id);
    }
    const seen = new Set();
    state.seen.forEach((key) => {
      if (!gone.has(key.slice(0, key.indexOf('|')))) seen.add(key);
    });
    for (const map of [state.membership, state.candidates]) {
      for (const watchId of Object.keys(map)) for (const id of ids) delete map[watchId][id];
    }
    state.snapshots = snapshots;
    state.flags = flags;
    state.unseen = unseen;
    state.seen = seen;
  }

  function finish(cycle) {
    const now = cycle.now;
    const watches = enabledWatches();
    const authTransition = cycle.fatal === 'auth' && !state.authMissing;
    if (cycle.fatal === 'auth') state.authMissing = true;
    else if (cycle.ok > 0) state.authMissing = false;
    if (cycle.fatal === 'secondary') state.waitUntil = now + cycle.retryAfterSec * 1000;
    else if (cycle.ok > 0) state.waitUntil = null;
    if (cycle.network > 0 && cycle.ok === 0) {
      if (state.offlineSince === null) state.offlineSince = now;
    } else if (cycle.ok > 0) {
      state.offlineSince = null;
    }
    state.failures = cycle.network > 0 || cycle.transport > 0 ? state.failures + 1 : 0;
    state.lastError = errorText(cycle);

    const fetched = cycle.ok > 0;
    let candidates = state.candidates;
    let membership = state.membership;
    if (fetched) {
      const m = computeMembership({
        watches,
        compiled,
        results: cycle.kind === 'full' ? cycle.results : null,
        candidates: state.candidates,
        membership: state.membership,
        snapshots: cycle.curr,
        ctx: cycle.ctx,
        now,
        finishedHours: config.finishedHours,
      });
      candidates = m.candidates;
      membership = m.membership;
      clearChangedHidden(cycle);
    }

    const membershipPrev = toSets(state.membership);
    const membershipCurr = toSets(membership);
    let events = [];
    let seenAdd = [];
    if (fetched) {
      const baselined = new Set();
      for (const w of watches) {
        const c = compiled[w.id];
        if (c && c.ok && state.watchSignatures[w.id] === c.signature) baselined.add(w.id);
      }
      const diff = diffEvents({
        prev: upgradeBaseline(cycle.prev, cycle.curr),
        curr: cycle.curr,
        seen: state.seen,
        membershipPrev,
        membershipCurr,
        baselinedWatches: baselined,
        freshStatus: cycle.freshStatus,
        freshDetails: cycle.freshDetails,
        ctx: cycle.ctx,
      });
      events = diff.events;
      seenAdd = diff.seenAdd;
    }
    const baseline = state.baselinePending;
    if (baseline) events = [];
    if (authTransition) events.push({ type: 'error', prId: null, data: {} });

    const startupSummary = state.startupSummaryPending && cycle.kind === 'full' && fetched;
    const dnd = Object.assign({ inhibited: false, soundsInhibited: false }, dndOf() || {}, cycle.opts.dnd || {});
    const signals = events.length
      ? resolveSignals({
          events,
          snapshots: cycle.curr,
          watches: config.watches,
          profiles: config.profiles,
          membershipPrev,
          membershipCurr,
          muted: mutedSet(),
          settings: config.settings,
          dnd,
          lastSoundAt: state.lastSoundAt,
          now,
          startupSummary,
          startedAt: state.summarySince,
          ctx: cycle.ctx,
        })
      : emptySignals();
    applySignals(signals, now, true);

    let removeIds = [];
    const allDiscovered = cycle.kind === 'full' && watches.every((w) => compiled[w.id]?.ok && cycle.results[w.id]);
    if (fetched && allDiscovered) removeIds = untrackedStale(cycle, candidates);

    if (cycle.kind === 'full' && fetched) {
      const signatures = {};
      for (const w of watches) {
        const c = compiled[w.id];
        if (!c || !c.ok) continue;
        if (cycle.results[w.id]) signatures[w.id] = c.signature;
        else if (state.watchSignatures[w.id] === c.signature) signatures[w.id] = c.signature;
      }
      state.watchSignatures = signatures;
    }

    const lastCycle = {
      kind: cycle.kind,
      at: now,
      durationMs: Math.max(0, clock() - cycle.startedAt),
      requests: cycle.requests,
      cost: cycle.cost,
      prs: cycle.freshStatus.size,
      details: cycle.freshDetails.size,
      events: events.length,
      error: state.lastError,
    };
    state.lastCycle = lastCycle;

    const meta = {
      lastError: state.lastError,
      lastCycle,
      rateLimit: state.rateLimit,
    };
    if (fetched) {
      meta.lastSync = now;
      meta.viewer = state.viewer;
      meta.watchBaselines = state.watchSignatures;
    }
    const saveSnapshots = {};
    cycle.changed.forEach((id) => {
      saveSnapshots[id] = cycle.curr[id];
    });
    store.saveCycle(
      fetched
        ? { now, snapshots: saveSnapshots, removeIds, seenAdd, membership, meta }
        : { now, meta },
    );

    state.snapshots = cycle.curr;
    seenAdd.forEach((key) => state.seen.add(key));
    state.membership = membership;
    state.candidates = candidates;
    cycle.missing.forEach((id) => state.unavailable.add(id));
    cycle.freshStatus.forEach((id) => state.unavailable.delete(id));
    for (const watchId of Object.keys(cycle.search)) state.search[watchId] = cycle.search[watchId];
    forget(removeIds);
    if (fetched) state.lastSync = now;
    if (cycle.kind === 'full') state.lastFullAt = now;
    const anyWatchReady = watches.some((w) => compiled[w.id]?.ok);
    if (cycle.kind === 'full' && fetched && !cycle.fatal && cycle.network === 0 && (cycle.discovered > 0 || !anyWatchReady)) {
      state.baselinePending = false;
      state.startupSummaryPending = false;
    }

    if (cycle.kind === 'full' && fetched && typeof store.applyRetention === 'function') {
      if (state.lastRetentionAt === null || now - state.lastRetentionAt >= RETENTION_EVERY_MS) {
        forget(store.applyRetention(now) || []);
        state.lastRetentionAt = now;
      }
    }

    log(
      `cycle ${cycle.kind}: ${cycle.requests} requests, cost ${cycle.cost}, remaining ${
        state.rateLimit?.remaining ?? '?'
      }, status ${cycle.freshStatus.size}, details ${cycle.freshDetails.size}, events ${events.length}${
        baseline && fetched ? ' (baseline)' : ''
      }, ${lastCycle.durationMs} ms${state.lastError ? `, error: ${state.lastError}` : ''}`,
    );

    state.running = false;
    const end = clock();
    return { viewModel: viewModel(end), signals, next: computeNext(end) };
  }

  function computeNext(now) {
    if (state.waitUntil && state.waitUntil > now) return { kind: 'full', delayMs: state.waitUntil - now };
    const snapshots = state.authMissing ? [] : openMemberSnapshots(state.snapshots, state.membership);
    return nextCycle({
      lastFullAt: state.lastFullAt,
      now,
      snapshots,
      rateLimit: state.rateLimit,
      failures: state.failures,
      settings: config.intervals,
      random,
    });
  }

  function sectionsInfo() {
    const out = {};
    for (const w of config.watches) {
      const c = compiled[w.id];
      const s = state.search[w.id] || {};
      const warnings = [];
      let error = null;
      if (c && !c.ok) {
        const e = c.errors[0] || { code: 'E-SYNTAX', message: 'Invalid query' };
        error = `${e.code}: ${e.message}`;
      } else if (s.error) {
        error = s.error;
      }
      if (c) for (const wn of c.warnings || []) warnings.push(`${wn.code}: ${wn.message}`);
      if (w.profile && !config.profiles[w.profile]) warnings.push(`Notification profile "${w.profile}" not found`);
      if (s.limitHit) {
        warnings.push(`W-LIMIT: GitHub found ${s.issueCount} pull requests, showing the first ${config.resultLimit}`);
      }
      for (const x of s.warnings || []) warnings.push(x);
      out[w.id] = { error, warnings, limitHit: !!s.limitHit };
    }
    return out;
  }

  function statusOf(now) {
    const mode = rateMode(state.rateLimit);
    return Object.assign(emptyStatus(), {
      lastSync: state.lastSync,
      refreshing: state.running,
      offlineSince: state.offlineSince,
      authMissing: state.authMissing,
      rateLow: mode !== 'normal',
      paused: mode === 'paused' || (!!state.waitUntil && state.waitUntil > now),
      lastError: state.lastError,
    });
  }

  function viewModel(at) {
    const now = typeof at === 'number' ? at : clock();
    const blink = effectiveBlink(now);
    return buildViewModel({
      watches: config.watches,
      sections: sectionsInfo(),
      snapshots: state.snapshots,
      membership: state.membership,
      flags: state.flags,
      unseen: state.unseen,
      unavailable: state.unavailable,
      blink,
      status: statusOf(now),
      groups: compiledGroups,
      finishedHours: config.finishedHours,
      draftsInBadge: config.draftsInBadge,
      ctx: ctxFor(now),
      now,
    });
  }

  function runCycle(kind, opts) {
    const options = opts || {};
    const cycleKind = KIND_RANK[kind] !== undefined ? kind : 'full';
    if (state.running) {
      return Promise.resolve({ skipped: 'running', viewModel: viewModel(), signals: emptySignals(), next: null });
    }
    try {
      load();
      detectExternalReset();
    } catch (e) {
      log(`store error: ${e && e.message ? e.message : e}`);
    }
    const now = clock();
    const blocked = blockedUntil(now);
    if (blocked) {
      return Promise.resolve({
        skipped: blocked.reason,
        viewModel: viewModel(now),
        signals: emptySignals(),
        next: { kind: 'full', delayMs: blocked.until - now },
      });
    }
    state.running = true;
    const cycle = newCycle(cycleKind, now, options);
    return Promise.resolve()
      .then(() => ensureViewer(cycle))
      .then(() => (cycleKind === 'full' ? discoverAll(cycle) : null))
      .then(() => fetchStatus(cycle))
      .then(() => fetchDetails(cycle))
      .then(() => (cycleKind === 'full' ? sweepMergeState(cycle) : null))
      .then(() => finish(cycle))
      .catch((e) => {
        log(`cycle ${cycleKind} failed: ${e && e.message ? e.message : e}`);
        state.running = false;
        state.failures += 1;
        state.lastError = 'Internal error during refresh';
        const end = clock();
        return { viewModel: viewModel(end), signals: emptySignals(), next: computeNext(end) };
      });
  }

  function configure(input) {
    config = normalizeConfig(input);
    const now = clock();
    compileAll(now);
    compiledGroups = compileGroupRules(config.groups, ctxFor(now));
    const problems = config.problems.slice();
    for (const g of compiledGroups) {
      const e = g.errors[0];
      if (e) problems.push(`group "${g.rule.name}": ${e.code}: ${e.message}`);
    }
    return { problems, profilesCreated: config.profilesCreated, profiles: config.profileList };
  }

  function setMuted(prId, muted) {
    if (!prId) return viewModel();
    store.setFlag(prId, { muted: !!muted });
    const flags = Object.assign({}, state.flags);
    const hidden = flags[prId]?.hidden || 0;
    if (muted || hidden) flags[prId] = { muted: !!muted, hidden };
    else delete flags[prId];
    state.flags = flags;
    return viewModel();
  }

  function hidePr(prId) {
    const pr = state.snapshots[prId];
    const hidden = pr ? Date.parse(pr.updatedAt ?? '') : NaN;
    if (!Number.isFinite(hidden)) return viewModel();
    store.setFlag(prId, { hidden });
    const flags = Object.assign({}, state.flags);
    flags[prId] = { muted: !!flags[prId]?.muted, hidden };
    state.flags = flags;
    return viewModel();
  }

  function markSeen() {
    state.blink = { mode: 'none', prIds: [], until: null };
    return viewModel();
  }

  function markPrSeen(prId) {
    const b = effectiveBlink(clock());
    if (b.mode === 'untilSeen' && b.prIds.indexOf(prId) >= 0) {
      const prIds = b.prIds.filter((id) => id !== prId);
      state.blink = prIds.length ? { mode: 'untilSeen', prIds, until: null } : { mode: 'none', prIds: [], until: null };
    }
    return viewModel();
  }

  function clearUnseen() {
    state.unseen = {};
    return viewModel();
  }

  function blinkRemainingMs(at) {
    const now = typeof at === 'number' ? at : clock();
    const b = effectiveBlink(now);
    return b.mode === 'short' ? Math.max(0, b.until - now) : null;
  }

  function testSignal(profileId, eventId) {
    const now = clock();
    const signals = buildTestSignals({
      profile: config.profiles[profileId] || null,
      eventId,
      settings: config.settings,
      now,
      ctx: ctxFor(now),
    });
    applySignals(signals, now, false);
    return signals;
  }

  function reset() {
    if (typeof store.reset === 'function') store.reset();
    reloadAfterReset();
    return viewModel();
  }

  function diagnostics() {
    return {
      viewer: state.viewer,
      rateLimit: state.rateLimit,
      lastSync: state.lastSync,
      lastError: state.lastError,
      lastCycle: state.lastCycle,
      prs: Object.keys(state.snapshots).length,
      failures: state.failures,
      offlineSince: state.offlineSince,
      authMissing: state.authMissing,
      waitUntil: state.waitUntil,
      baselinePending: state.baselinePending,
    };
  }

  compileAll(clock());

  function loadState() {
    try {
      load();
    } catch (e) {
      log(`store error: ${e && e.message ? e.message : e}`);
    }
    return viewModel();
  }

  return {
    configure,
    load: loadState,
    runCycle,
    viewModel,
    setMuted,
    hidePr,
    markSeen,
    markPrSeen,
    clearUnseen,
    blinkRemainingMs,
    testSignal,
    reset,
    diagnostics,
    isRunning: () => state.running,
    config: () => config,
  };
}

export { isWithinFinished };
