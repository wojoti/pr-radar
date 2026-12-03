import { DISCOVER_QUERY, STATUS_QUERY, VIEWER_QUERY, buildDetailsRequest } from '../../core/github/queries.mjs';
import { detailsNodes, fromStatusNode, withDetails } from '../../core/github/normalize.mjs';
import { evaluate } from '../../core/dsl/index.mjs';
import { chunk } from '../../core/scheduler.mjs';

const STATUS_BATCH = 25;
const DETAILS_BATCH = 10;

function pad(n) {
  return `0${n}`.slice(-2);
}

function clock(iso) {
  const ms = Date.parse(String(iso ?? ''));
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function describeFailure(r) {
  if (!r || typeof r !== 'object' || !r.kind) {
    return { kind: 'internal', message: String(r && r.message ? r.message : r) };
  }
  switch (r.kind) {
    case 'auth':
      return {
        kind: 'auth',
        message: r.noToken
          ? 'GitHub CLI is not logged in. Run `gh auth login`.'
          : `GitHub rejected the token (HTTP ${r.status}). Run \`gh auth login\`.`,
      };
    case 'rateLimit': {
      const at = clock(r.rateLimit && r.rateLimit.resetAt);
      return { kind: 'rateLimit', message: at ? `API rate limit reached; it resets at ${at}.` : 'API rate limit reached.' };
    }
    case 'secondary':
      return {
        kind: 'secondary',
        message: r.retryAfterSec ? `GitHub asked to slow down; retry after ${r.retryAfterSec} s.` : 'GitHub asked to slow down; retry later.',
      };
    case 'network':
      if (r.timedOut) return { kind: 'network', message: 'The request timed out.' };
      if (r.cancelled) return { kind: 'network', message: 'The request was cancelled.' };
      return { kind: 'network', message: 'Network error: GitHub is not reachable.' };
    case 'html':
    case 'server':
      return { kind: r.kind, message: `GitHub returned an error (HTTP ${r.status}); try again later.` };
    case 'graphql': {
      const first = Array.isArray(r.errors) && r.errors.length ? r.errors[0] : null;
      return { kind: 'graphql', message: first && first.message ? `GitHub: ${first.message}` : 'GitHub returned an error.' };
    }
    default:
      return { kind: String(r.kind), message: `Request failed (${r.kind}).` };
  }
}

function rowOf(snapshot) {
  return {
    id: snapshot.id,
    repo: snapshot.repo,
    number: snapshot.number,
    title: snapshot.title,
    author: snapshot.author,
    url: snapshot.url,
    isDraft: Boolean(snapshot.isDraft),
    state: snapshot.state,
  };
}

export function runPreview(request, compiled, options) {
  const o = options || {};
  const limit = Math.max(1, Math.min(100, Math.round(Number(o.limit) || 50)));
  const maxRows = Math.max(0, Math.round(Number(o.maxRows ?? 5)));
  const now = typeof o.now === 'number' ? o.now : Date.now();
  const ctx = Object.assign({}, o.ctx || {}, { now });
  const stats = { cost: 0, remaining: null, limit: null, resetAt: null, requests: 0 };

  if (!compiled || !compiled.ok) {
    return Promise.resolve({ ok: false, error: { kind: 'query', message: 'The query has errors.' }, stats });
  }

  const call = (query, variables) =>
    Promise.resolve(request(query, variables)).then((r) => {
      stats.requests += 1;
      if (r && r.rateLimit) {
        stats.cost += Number(r.rateLimit.cost) || 0;
        stats.remaining = r.rateLimit.remaining ?? stats.remaining;
        stats.limit = r.rateLimit.limit ?? stats.limit;
        stats.resetAt = r.rateLimit.resetAt ?? stats.resetAt;
      }
      const usable = r && (r.kind === 'ok' || (r.kind === 'graphql' && r.data && !(query === DISCOVER_QUERY && !r.data.search)));
      if (!usable) throw r;
      return r;
    });

  const inSequence = (batches, work) =>
    batches.reduce((p, batch) => p.then((acc) => work(batch).then((part) => acc.concat(part))), Promise.resolve([]));

  const statusOf = (ids) =>
    inSequence(chunk(ids, STATUS_BATCH), (batch) =>
      call(STATUS_QUERY, { ids: batch }).then((r) => (r.data.nodes || []).map((n) => fromStatusNode(n, undefined, now)).filter(Boolean)),
    );

  const detailsOf = (snapshots) => {
    const byId = {};
    for (const s of snapshots) byId[s.id] = s;
    return inSequence(chunk(snapshots.map((s) => s.id), DETAILS_BATCH), (batch) => {
      const req = buildDetailsRequest(batch);
      return call(req.query, req.variables).then((r) =>
        (detailsNodes(r.data, batch.length) || []).filter((n) => n && byId[n.id]).map((n) => withDetails(byId[n.id], n, now)),
      );
    });
  };

  let total = 0;
  let ids = [];
  return call(DISCOVER_QUERY, { q: compiled.server, first: limit })
    .then((r) => {
      const search = r.data.search;
      total = Number(search.issueCount) || 0;
      ids = (search.nodes || []).filter((n) => n && n.id).map((n) => n.id);
      if (!compiled.local) {
        return statusOf(ids.slice(0, maxRows)).then((snaps) => ({ matched: ids.length, rows: snaps.map(rowOf) }));
      }
      if (!ids.length) return { matched: 0, rows: [] };
      const viewer = ctx.viewer
        ? Promise.resolve(ctx.viewer)
        : call(VIEWER_QUERY, {}).then((v) => (v.data && v.data.viewer ? v.data.viewer.login : ''));
      return viewer.then((login) => {
        ctx.viewer = login;
        return statusOf(ids)
          .then((snaps) => detailsOf(snaps))
          .then((full) => {
            const matched = full.filter((s) => evaluate(compiled.local, s, ctx));
            return { matched: matched.length, rows: matched.slice(0, maxRows).map(rowOf) };
          });
      });
    })
    .then((part) => ({
      ok: true,
      total,
      fetched: ids.length,
      matched: part.matched,
      rows: part.rows,
      local: Boolean(compiled.local),
      limit,
      limitHit: total > limit,
      stats,
    }))
    .catch((e) => ({ ok: false, error: describeFailure(e), stats }));
}
