export const B_KEYS = ['author', 'user', 'org', 'repo', 'label', 'base', 'head', 'is', 'draft', 'created', 'updated', 'closed', 'merged'];

export const S_KEYS = [
  'assignee', 'mentions', 'commenter', 'involves', 'review-requested', 'team-review-requested',
  'user-review-requested', 'reviewed-by', 'team', 'milestone', 'project', 'linked', 'language', 'no',
  'comments', 'interactions', 'reactions', 'in', 'archived', 'type', 'reason',
];

export const L_KEYS = [
  'ci', 'conflict', 'review', 'approvals', 'approved-by', 'changes-by', 'threads', 'unanswered',
  'ready', 'behind', 'queue', 'title', 'branch', 'age', 'idle',
];

export const SUGAR_KEYS = ['reviewer', 'state', 'status', 'sort'];

export const KNOWN_KEYS = B_KEYS.concat(S_KEYS, L_KEYS, SUGAR_KEYS);

export const SCOPE_KEYS = new Set([
  'author', 'assignee', 'mentions', 'commenter', 'involves', 'review-requested',
  'team-review-requested', 'reviewed-by', 'repo', 'user', 'org',
]);

export const NARROW_SCOPE_KEYS = new Set([...SCOPE_KEYS].filter((k) => k !== 'user' && k !== 'org'));

export const S_KEY_SET = new Set(S_KEYS);

export const REGEX_KEYS = new Set(['title', 'branch']);

export const LOGIN_KEYS = new Set([
  'author', 'user', 'org', 'label', 'base', 'head', 'assignee', 'mentions', 'commenter', 'involves',
  'review-requested', 'team-review-requested', 'user-review-requested', 'reviewed-by', 'team',
  'approved-by', 'changes-by', 'reviewer',
]);

export const ENUMS = {
  ci: ['failing', 'pending', 'passing', 'none'],
  conflict: ['yes', 'no', 'unknown'],
  review: ['approved', 'changes', 'required', 'none'],
  ready: ['yes', 'no'],
  behind: ['yes', 'no'],
  queue: ['yes', 'no'],
  draft: ['true', 'false'],
  state: ['open', 'closed', 'merged', 'all'],
  status: ['success', 'failure', 'pending'],
};

export const ENUM_SYNONYMS = {
  review: { changes_requested: 'changes' },
};

export const STATUS_TO_CI = { success: 'passing', failure: 'failing', pending: 'pending' };

export const NUMBER_KEYS = new Set(['approvals', 'threads', 'unanswered']);
export const DURATION_KEYS = new Set(['age', 'idle']);
export const DATE_KEYS = new Set(['created', 'updated', 'closed', 'merged']);

export const IS_LOCAL_VALUES = new Set(['open', 'closed', 'merged', 'unmerged', 'draft', 'pr']);
export const IS_STATE_VALUES = new Set(['open', 'closed', 'merged', 'unmerged']);

export const MERGE_STATE_KEYS = new Set(['behind', 'ready']);

export function editDistance(a, b) {
  const m = a.length;
  const n = b.length;
  let prev = [];
  for (let j = 0; j <= n; j++) prev.push(j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur.push(Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost));
    }
    prev = cur;
  }
  return prev[n];
}

export function suggestKey(key) {
  let best = null;
  let bestDistance = 3;
  for (const known of KNOWN_KEYS) {
    const d = editDistance(key, known);
    if (d < bestDistance) {
      best = known;
      bestDistance = d;
    }
  }
  return best;
}
