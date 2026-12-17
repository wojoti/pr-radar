const H = 3600000;
const M = 60000;

function iso(ms) {
  return new Date(ms).toISOString();
}

export function row(now, over) {
  const base = {
    prId: 'PR_x',
    url: 'https://github.com/acme/loans/pull/1',
    checksUrl: 'https://github.com/acme/loans/pull/1/checks',
    filesUrl: 'https://github.com/acme/loans/pull/1/files',
    repo: 'acme/loans',
    repoShort: 'loans',
    number: 1,
    title: 'Untitled',
    author: 'me',
    showAuthor: false,
    head: 'feat/x',
    base: 'master',
    level: 'waiting',
    isDraft: false,
    ci: 'pending',
    conflict: 'no',
    review: { approved: false, changes: false, required: false, none: true, approvals: 0 },
    threads: { unresolved: 0, unanswered: 0 },
    queue: null,
    reasons: [],
    updatedAt: iso(now - 3 * H),
    muted: false,
    unseen: [],
    tooltip: 'master ← feat/x',
  };
  return Object.assign(base, over || {});
}

function myRows(now) {
  return [
    row(now, {
      prId: 'PR_812', number: 812, repo: 'acme/loans', repoShort: 'loans',
      url: 'https://github.com/acme/loans/pull/812', checksUrl: 'https://github.com/acme/loans/pull/812/checks', filesUrl: 'https://github.com/acme/loans/pull/812/files',
      title: 'Fix rounding in installment schedule when the first instalment falls on a holiday weekend',
      head: 'feat/rounding', level: 'action', ci: 'failing', conflict: 'yes',
      review: { approved: false, changes: true, required: false, none: false, approvals: 0 },
      threads: { unresolved: 2, unanswered: 1 },
      reasons: ['CI: phpunit, psalm', 'conflict with master', 'changes: alice', '1 thread waits on you'],
      updatedAt: iso(now - 2 * H), unseen: ['ciFailed', 'changesRequested'],
      tooltip: 'master ← feat/rounding\nChecks: 12 passed, 2 failed\nReviews: alice ✎, bob requested\nThreads: 2 unresolved (1 waiting on you)\nLabels: backend',
    }),
    row(now, {
      prId: 'PR_431', number: 431, repo: 'acme/panel', repoShort: 'panel',
      url: 'https://github.com/acme/panel/pull/431',
      title: 'Add partner banner to dashboard', head: 'feat/banner', level: 'waiting', ci: 'pending', conflict: 'unknown',
      review: { approved: false, changes: false, required: true, none: true, approvals: 0 },
      updatedAt: iso(now - 26 * H), muted: true,
    }),
    row(now, {
      prId: 'PR_77', number: 77, repo: 'acme/cash', repoShort: 'cash',
      url: 'https://github.com/acme/cash/pull/77',
      title: 'Update SDK to 3.2', head: 'chore/sdk', level: 'ready', ci: 'passing', conflict: 'no',
      review: { approved: true, changes: false, required: false, none: false, approvals: 2 },
      reasons: ['ready to merge'], updatedAt: iso(now - 3 * H), unseen: ['approved', 'readyToMerge'],
      queue: { state: 'QUEUED', position: 2 },
    }),
  ];
}

function myDrafts(now) {
  return [
    row(now, { prId: 'PR_900', number: 900, title: 'WIP: new scoring import', isDraft: true, level: 'action', ci: 'failing', reasons: ['CI: lint'], updatedAt: iso(now - 50 * M) }),
    row(now, { prId: 'PR_901', number: 901, title: 'Spike: queue consumer', isDraft: true, level: 'waiting', ci: 'none', updatedAt: iso(now - 5 * 24 * H) }),
  ];
}

function myFinished(now) {
  return [
    row(now, { prId: 'PR_700', number: 700, title: 'Remove legacy endpoint', level: 'finished', state: 'MERGED', ci: 'passing', updatedAt: iso(now - 5 * H) }),
    row(now, { prId: 'PR_701', number: 701, title: 'Experiment with caching', level: 'finished', state: 'CLOSED', ci: 'none', updatedAt: iso(now - 20 * H) }),
  ];
}

function teamRows(now) {
  return [
    row(now, {
      prId: 'PR_1203', number: 1203, repo: 'acme/front', repoShort: 'front', author: 'carol', showAuthor: true,
      url: 'https://github.com/acme/front/pull/1203',
      title: 'Fix currency format in summary', head: 'fix/currency', level: 'action', ci: 'failing',
      review: { approved: true, changes: false, required: false, none: false, approvals: 1 },
      reasons: ['CI: e2e'], updatedAt: iso(now - 4 * H),
    }),
    row(now, {
      prId: 'PR_1210', number: 1210, repo: 'acme/front', repoShort: 'front', author: 'bob', showAuthor: true,
      url: 'https://github.com/acme/front/pull/1210',
      title: 'Bump eslint', head: 'chore/eslint', level: 'waiting', ci: 'passing',
      threads: { unresolved: 3, unanswered: 0 }, updatedAt: iso(now - 30 * M),
    }),
  ];
}

const status = (now, over) => Object.assign({ lastSync: now - 2 * M, refreshing: false, offlineSince: null, authMissing: false, rateLow: false, paused: false, lastError: null }, over || {});

export function viewModel(kind, now) {
  const sections = () => [
    {
      watchId: 'mine', name: 'My PRs', error: null, warnings: [], limitHit: false,
      counts: { total: 7, action: 1, waiting: 1, ready: 1, drafts: 2, finished: 2 },
      rows: myRows(now), drafts: myDrafts(now), finished: myFinished(now),
    },
    {
      watchId: 'team', name: 'Team fronts', error: null, warnings: ['Unknown alias $old ignored'], limitHit: true,
      counts: { total: 2, action: 1, waiting: 1, ready: 0, drafts: 0, finished: 0 },
      rows: teamRows(now), drafts: [], finished: [],
    },
    {
      watchId: 'reviews', name: 'Reviews for me', error: 'Query error E012: unknown qualifier "reviewd-by" at 1:1. See settings.', warnings: [], limitHit: false,
      counts: { total: 0, action: 0, waiting: 0, ready: 0, drafts: 0, finished: 0 },
      rows: [], drafts: [], finished: [],
    },
  ];
  const badge = { count: 2, worst: 'action' };
  switch (kind) {
    case 'null':
      return null;
    case 'firstStart':
      return { sections: [{ watchId: 'mine', name: 'My PRs', error: null, warnings: [], limitHit: false, counts: { total: 0 }, rows: [], drafts: [], finished: [] }], badge: { count: 0, worst: null }, status: status(now, { lastSync: null, refreshing: true }), blink: { mode: 'none', prIds: [] }, tooltip: { main: 'PR Radar', sub: '' } };
    case 'auth':
      return { sections: [{ watchId: 'mine', name: 'My PRs', error: null, warnings: [], limitHit: false, counts: { total: 0 }, rows: [], drafts: [], finished: [] }], badge: { count: 0, worst: null }, status: status(now, { lastSync: null, authMissing: true }), blink: { mode: 'none', prIds: [] }, tooltip: { main: 'PR Radar', sub: '' } };
    case 'noWatches':
      return { sections: [], badge: { count: 0, worst: null }, status: status(now), blink: { mode: 'none', prIds: [] }, tooltip: { main: 'PR Radar', sub: '' } };
    case 'empty':
      return { sections: [{ watchId: 'mine', name: 'My PRs', error: null, warnings: [], limitHit: false, counts: { total: 0 }, rows: [], drafts: [], finished: [] }], badge: { count: 0, worst: null }, status: status(now), blink: { mode: 'none', prIds: [] }, tooltip: { main: 'PR Radar', sub: '' } };
    case 'normal':
      return { sections: sections(), badge, status: status(now), blink: { mode: 'none', prIds: [] }, tooltip: { main: 'PR Radar', sub: '2 need action · 3 waiting · 1 ready' } };
    case 'degraded':
      return { sections: sections(), badge, status: status(now, { offlineSince: now - 6 * M, rateLow: true, paused: false, authMissing: true, lastError: 'Network unreachable' }), blink: { mode: 'untilSeen', prIds: ['PR_812'] }, tooltip: { main: 'PR Radar', sub: '' } };
    case 'grouped': {
      const list = sections();
      list[0].rows = list[0].rows.map((r) => Object.assign(r, { group: r.prId === 'PR_812' || r.prId === 'PR_77' ? 'g-task:acme-12' : null }));
      list[0].drafts = list[0].drafts.map((r) => Object.assign(r, { group: 'drafts/g-task:acme-9' }));
      list[0].groups = [
        { key: 'g-task:acme-12', label: 'ACME-12', rule: 'Task', by: 'title', prIds: ['PR_812', 'PR_77'] },
        { key: 'drafts/g-task:acme-9', label: 'ACME-9', rule: 'Task', by: 'title', prIds: ['PR_900', 'PR_901'] },
      ];
      return { sections: list, badge, status: status(now), blink: { mode: 'none', prIds: [] }, tooltip: { main: 'PR Radar', sub: '' } };
    }
    case 'paused':
      return { sections: sections(), badge, status: status(now, { paused: true, lastError: 'HTTP 502 from GitHub' }), blink: { mode: 'none', prIds: [] }, tooltip: { main: 'PR Radar', sub: '' } };
    default:
      throw new Error(`unknown fixture ${kind}`);
  }
}
