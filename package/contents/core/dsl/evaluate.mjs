import {
  approvals,
  approvedBy,
  changesBy,
  ciState,
  conflictState,
  isReady,
  reviewFlags,
  sameLogin,
  threadsUnresolved,
  unanswered,
} from '../model/derive.mjs';
import { UNIT_MS, dateInterval, globToRegExp } from './values.mjs';

const DATE_FIELDS = { created: 'createdAt', updated: 'updatedAt', closed: 'closedAt', merged: 'mergedAt' };
const regexCache = new Map();

function cached(key, build) {
  let re = regexCache.get(key);
  if (!re) {
    re = build();
    if (regexCache.size > 500) regexCache.clear();
    regexCache.set(key, re);
  }
  return re;
}

const regexOf = (v) => cached(`r${v.flags}/${v.source}`, () => new RegExp(v.source, v.flags));
const globOf = (text) => cached(`g${text}`, () => globToRegExp(text));

const ownerOf = (repo) => String(repo ?? '').split('/')[0];
const nameOf = (repo) => {
  const s = String(repo ?? '');
  return s.slice(s.indexOf('/') + 1);
};

function loginOf(v, ctx) {
  return v.text.toLowerCase() === '@me' ? ctx.viewer : v.text;
}

function matchString(v, actual) {
  if (v.kind === 'glob') return globOf(v.text).test(String(actual ?? ''));
  if (v.kind === 'regex') return regexOf(v).test(String(actual ?? ''));
  return sameLogin(actual, v.text);
}

function matchNumber(v, x) {
  if (v.kind === 'range') return (!v.lo || x >= v.lo.n) && (!v.hi || x <= v.hi.n);
  const n = v.x.n;
  switch (v.op) {
    case '>':
      return x > n;
    case '>=':
      return x >= n;
    case '<':
      return x < n;
    case '<=':
      return x <= n;
    default:
      return x === n;
  }
}

function matchDuration(v, d) {
  if (v.kind === 'range') return (!v.lo || d >= v.lo.ms) && (!v.hi || d < v.hi.ms + UNIT_MS[v.hi.unit]);
  const ms = v.x.ms;
  switch (v.op) {
    case '>':
      return d > ms;
    case '>=':
      return d >= ms;
    case '<':
      return d < ms;
    case '<=':
      return d <= ms;
    default:
      return d >= ms && d < ms + UNIT_MS[v.x.unit];
  }
}

function matchDate(v, t, now) {
  if (v.kind === 'range') {
    return (!v.lo || t >= dateInterval(v.lo, now)[0]) && (!v.hi || t < dateInterval(v.hi, now)[1]);
  }
  const [lo, hi] = dateInterval(v.x, now);
  switch (v.op) {
    case '>':
      return t >= hi;
    case '>=':
      return t >= lo;
    case '<':
      return t < lo;
    case '<=':
      return t < hi;
    default:
      return t >= lo && t < hi;
  }
}

function ageOf(iso, now) {
  const t = Date.parse(iso ?? '');
  return Number.isNaN(t) ? NaN : now - t;
}

function matchIs(value, pr) {
  switch (value) {
    case 'open':
      return pr.state === 'OPEN';
    case 'closed':
      return pr.state === 'CLOSED' || pr.state === 'MERGED';
    case 'merged':
      return pr.state === 'MERGED';
    case 'unmerged':
      return pr.state !== 'MERGED';
    case 'draft':
      return pr.isDraft === true;
    default:
      return true;
  }
}

function matchValue(key, v, pr, ctx, now) {
  switch (key) {
    case 'author':
      return sameLogin(pr.author, loginOf(v, ctx));
    case 'user':
    case 'org':
      return sameLogin(ownerOf(pr.repo), loginOf(v, ctx));
    case 'repo':
      return matchString(v, v.nameOnly ? nameOf(pr.repo) : pr.repo);
    case 'label':
      return (pr.labels ?? []).some((l) => sameLogin(l, v.text));
    case 'base':
      return sameLogin(pr.base, v.text);
    case 'head':
      return sameLogin(pr.head, v.text);
    case 'is':
      return matchIs(v.text, pr);
    case 'draft':
      return (pr.isDraft === true) === (v.text === 'true');
    case 'created':
    case 'updated':
    case 'closed':
    case 'merged': {
      const t = Date.parse(pr[DATE_FIELDS[key]] ?? '');
      return !Number.isNaN(t) && matchDate(v, t, now);
    }
    case 'ci':
      return ciState(pr) === v.text;
    case 'conflict':
      return conflictState(pr) === v.text;
    case 'review':
      return reviewFlags(pr)[v.text] === true;
    case 'approvals':
      return matchNumber(v, approvals(pr));
    case 'threads':
      return matchNumber(v, threadsUnresolved(pr));
    case 'unanswered':
      return matchNumber(v, unanswered(pr, ctx));
    case 'approved-by':
      return approvedBy(pr).some((login) => sameLogin(login, loginOf(v, ctx)));
    case 'changes-by':
      return changesBy(pr).some((login) => sameLogin(login, loginOf(v, ctx)));
    case 'ready':
      return isReady(pr, ctx) === (v.text === 'yes');
    case 'behind':
      return (pr.mergeState === 'BEHIND') === (v.text === 'yes');
    case 'queue':
      return (pr.queue != null) === (v.text === 'yes');
    case 'title':
      return v.kind === 'regex'
        ? regexOf(v).test(String(pr.title ?? ''))
        : String(pr.title ?? '').toLowerCase().indexOf(v.text.toLowerCase()) >= 0;
    case 'branch':
      return matchString(v, pr.head);
    case 'age':
    case 'idle': {
      const d = ageOf(key === 'age' ? pr.createdAt : pr.updatedAt, now);
      return !Number.isNaN(d) && matchDuration(v, d);
    }
    default:
      return true;
  }
}

function evalNode(node, pr, ctx, now) {
  switch (node.type) {
    case 'and':
      return node.children.every((c) => evalNode(c, pr, ctx, now));
    case 'or':
      return node.children.some((c) => evalNode(c, pr, ctx, now));
    case 'not':
      return !evalNode(node.child, pr, ctx, now);
    case 'qual': {
      const hit = node.values.some((v) => matchValue(node.key, v, pr, ctx, now));
      return node.neg ? !hit : hit;
    }
    default:
      return true;
  }
}

export function evaluate(local, snapshot, ctx) {
  if (!local) return true;
  const context = ctx || {};
  const now = typeof context.now === 'number' ? context.now : Date.now();
  return evalNode(local, snapshot || {}, context, now);
}
