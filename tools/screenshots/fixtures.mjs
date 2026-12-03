import { buildViewModel } from '../../package/contents/core/engine/view.mjs';

const M = 60e3;
const H = 60 * M;
const CTX = { viewer: 'me', defaultOwner: 'acme', ignoredAuthors: [] };

const iso = (ms) => new Date(ms).toISOString();

function pr(now, over) {
  const base = {
    repo: 'acme/web-app',
    number: 1,
    title: '',
    author: 'me',
    head: 'feature',
    base: 'main',
    state: 'OPEN',
    isDraft: false,
    ci: { state: 'SUCCESS', failing: [], optionalFailing: [] },
    mergeable: 'MERGEABLE',
    mergeState: 'CLEAN',
    reviewDecision: null,
    reviews: [],
    requested: [],
    threads: { items: [] },
    queue: null,
    labels: [],
    updatedAt: iso(now - 3 * H),
    mergedAt: null,
    closedAt: null,
  };
  const out = Object.assign(base, over);
  out.id = `PR_${out.repo}_${out.number}`;
  out.url = `https://github.com/${out.repo}/pull/${out.number}`;
  return out;
}

const thread = (lastAuthor) => ({ isResolved: false, isOutdated: false, lastAuthor });

function myPrs(now) {
  return [
    pr(now, {
      repo: 'acme/api', number: 482, title: 'Retry webhook deliveries with exponential backoff', head: 'feat/webhook-retry',
      ci: { state: 'FAILURE', failing: [{ name: 'unit-tests' }], optionalFailing: [] },
      reviewDecision: 'CHANGES_REQUESTED', reviews: [{ author: 'alice', state: 'CHANGES_REQUESTED' }],
      threads: { items: [thread('alice'), thread('me')] }, updatedAt: iso(now - 25 * M),
    }),
    pr(now, {
      number: 1290, title: 'Move feature flags to the config service', head: 'refactor/flags',
      mergeable: 'CONFLICTING', mergeState: 'DIRTY', reviewDecision: 'REVIEW_REQUIRED', requested: ['bob'], updatedAt: iso(now - 2 * H),
    }),
    pr(now, {
      number: 1301, title: 'Add keyboard shortcuts to the editor toolbar', head: 'feat/shortcuts',
      ci: { state: 'PENDING', failing: [], optionalFailing: [] }, mergeable: 'UNKNOWN', mergeState: 'UNKNOWN',
      reviewDecision: 'REVIEW_REQUIRED', requested: ['alice'], updatedAt: iso(now - 12 * M),
    }),
    pr(now, {
      repo: 'acme/docs', number: 58, title: 'Rewrite the getting started guide', head: 'docs/getting-started',
      ci: { state: null, failing: [], optionalFailing: [] }, reviewDecision: 'REVIEW_REQUIRED', requested: ['carol'],
      updatedAt: iso(now - 50 * H),
    }),
    pr(now, {
      repo: 'acme/design-system', number: 77, title: 'Update the icon set to v3', head: 'chore/icons-v3',
      reviewDecision: 'APPROVED', reviews: [{ author: 'alice', state: 'APPROVED' }, { author: 'bob', state: 'APPROVED' }],
      updatedAt: iso(now - 40 * M),
    }),
    pr(now, {
      number: 1284, title: 'Lazy-load the settings panels', head: 'perf/lazy-settings',
      reviewDecision: 'APPROVED', reviews: [{ author: 'carol', state: 'APPROVED' }], queue: { state: 'QUEUED', position: 2 },
      updatedAt: iso(now - 70 * M),
    }),
    pr(now, {
      repo: 'acme/mobile', number: 203, title: 'Offline mode for the editor', head: 'feat/offline', isDraft: true,
      ci: { state: 'PENDING', failing: [], optionalFailing: [] }, updatedAt: iso(now - 3 * H),
    }),
    pr(now, {
      repo: 'acme/api', number: 470, title: 'Remove deprecated v1 endpoints', head: 'chore/drop-v1', state: 'MERGED',
      mergedAt: iso(now - 5 * H), updatedAt: iso(now - 5 * H),
    }),
    pr(now, {
      number: 1270, title: 'Try HTTP/3 for asset delivery', head: 'spike/http3', state: 'CLOSED', ci: { state: null, failing: [], optionalFailing: [] },
      closedAt: iso(now - 20 * H), updatedAt: iso(now - 20 * H),
    }),
  ];
}

function reviewPrs(now) {
  return [
    pr(now, {
      repo: 'acme/api', number: 479, title: 'Paginate the audit log endpoint', author: 'carol', head: 'feat/audit-pages',
      reviewDecision: 'REVIEW_REQUIRED', requested: ['me'], updatedAt: iso(now - 1 * H),
    }),
    pr(now, {
      number: 1296, title: 'Fix the focus trap in modal dialogs', author: 'bob', head: 'fix/focus-trap',
      ci: { state: 'FAILURE', failing: [{ name: 'e2e' }], optionalFailing: [] }, reviewDecision: 'REVIEW_REQUIRED', requested: ['me'],
      threads: { items: [thread('me'), thread('me'), thread('me')] }, updatedAt: iso(now - 4 * H),
    }),
  ];
}

function members(list) {
  const out = {};
  list.forEach((p) => { out[p.id] = true; });
  return out;
}

function build(now, watches, lists, extra) {
  const snapshots = {};
  const membership = {};
  watches.forEach((w, i) => {
    lists[i].forEach((p) => { snapshots[p.id] = p; });
    membership[w.id] = members(lists[i]);
  });
  return buildViewModel(Object.assign({ watches, snapshots, membership, ctx: CTX, now }, extra));
}

const WATCHES = [
  { id: 'mine', name: 'My PRs', inBadge: true },
  { id: 'reviews', name: 'Review requests', inBadge: true },
];

export function overview(now) {
  const mine = myPrs(now);
  return build(now, WATCHES, [mine, reviewPrs(now)], {
    flags: { [mine[3].id]: { muted: true } },
    unseen: { [mine[0].id]: ['ciFailed'], [mine[4].id]: ['approved', 'readyToMerge'] },
    status: { lastSync: now - 2 * M },
  });
}

export function problems(now) {
  const watches = [
    { id: 'mine', name: 'My PRs', inBadge: true },
    { id: 'team', name: 'Team', inBadge: true },
    { id: 'old', name: 'Failing or reviewed by Bob', inBadge: true },
  ];
  const mine = myPrs(now);
  const team = reviewPrs(now);
  return build(now, watches, [[mine[0], mine[2], mine[4]], team, []], {
    sections: {
      team: { error: null, warnings: ['W-LIMIT: GitHub found 64 pull requests, showing the first 50'], limitHit: true },
      old: { error: 'E-MIX: Cannot combine GitHub-only "reviewed-by:bob" with local-only "ci:failing" in one group', warnings: [], limitHit: false },
    },
    status: { lastSync: now - 7 * M, offlineSince: now - 6 * M, rateLow: true },
  });
}

export function placeholder(kind, now) {
  const watches = kind === 'noWatches' ? [] : [WATCHES[0]];
  const lists = kind === 'noWatches' ? [] : [[]];
  const status = {
    loading: { lastSync: null, refreshing: true },
    auth: { lastSync: null, authMissing: true },
    noWatches: { lastSync: now - 1 * M },
    empty: { lastSync: now - 1 * M },
  }[kind];
  return build(now, watches, lists, { status });
}

export const TRAY = [
  { label: 'Nothing open', vm: { badge: { count: 0, worst: null }, status: {} }, pulse: false },
  { label: 'Waiting', vm: { badge: { count: 0, worst: 'waiting' }, status: {} }, pulse: false },
  { label: 'Ready to merge', vm: { badge: { count: 0, worst: 'ready' }, status: {} }, pulse: false },
  { label: 'Needs action', vm: { badge: { count: 3, worst: 'action' }, status: {} }, pulse: false },
  { label: 'Offline', vm: { badge: { count: 1, worst: 'action' }, status: { offlineSince: 1 } }, pulse: false },
  { label: 'Not logged in', vm: { badge: { count: 0, worst: null }, status: { authMissing: true } }, pulse: false },
];
