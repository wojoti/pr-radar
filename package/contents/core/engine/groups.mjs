import { compileFilter, evaluate } from '../dsl/index.mjs';
import { unsupportedRegexFeature } from '../dsl/desugar.mjs';
import { repoLabel } from '../events/format.mjs';

export const GROUP_BY = Object.freeze(['none', 'title', 'branch', 'repo', 'author', 'base']);
export const PATTERN_BY = Object.freeze(['title', 'branch']);
export const MIN_SIZE_MAX = 99;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function sizeOf(value) {
  const n = Math.round(Number(value));
  if (value === null || value === undefined || value === '' || !Number.isFinite(n)) return 1;
  return Math.min(MIN_SIZE_MAX, Math.max(1, n));
}

export function normalizeGroupRule(raw, index) {
  const r = isObject(raw) ? raw : {};
  const i = Number(index) || 0;
  return {
    id: String(r.id ?? '').trim() || `g-${i + 1}`,
    name: String(r.name ?? '').trim() || `Group ${i + 1}`,
    filter: String(r.filter ?? ''),
    by: GROUP_BY.indexOf(r.by) >= 0 ? r.by : 'none',
    pattern: String(r.pattern ?? ''),
    minSize: sizeOf(r.minSize),
    enabled: r.enabled !== false,
  };
}

export function normalizeGroupRules(value, problems) {
  const issues = problems || [];
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    issues.push('groups: expected an array');
    return [];
  }
  const out = [];
  const ids = new Set();
  value.forEach((raw, index) => {
    if (!isObject(raw)) {
      issues.push(`groups[${index}]: not an object`);
      return;
    }
    const rule = normalizeGroupRule(raw, index);
    if (ids.has(rule.id)) {
      issues.push(`groups: duplicate id "${rule.id}"`);
      return;
    }
    ids.add(rule.id);
    out.push(rule);
  });
  return out;
}

export function patternError(source) {
  const text = String(source ?? '');
  if (text.trim() === '') return 'A pattern is required';
  const unsupported = unsupportedRegexFeature(text);
  if (unsupported) return `The pattern uses ${unsupported}, which the widget's JavaScript engine does not support`;
  try {
    new RegExp(text, 'i');
  } catch (e) {
    return `Invalid regex: ${e && e.message ? e.message : 'syntax error'}`;
  }
  return null;
}

export function compileGroupRule(raw, ctx) {
  const rule = normalizeGroupRule(raw, 0);
  const out = { rule, ok: false, errors: [], warnings: [], filter: null, regex: null };
  const filter = compileFilter(rule.filter, ctx);
  out.warnings = filter.warnings.slice();
  for (const e of filter.errors) out.errors.push(Object.assign({ field: 'filter' }, e));
  if (filter.ok) out.filter = filter.local;
  if (PATTERN_BY.indexOf(rule.by) >= 0) {
    const message = patternError(rule.pattern);
    if (message) out.errors.push({ field: 'pattern', code: 'E-VALUE', message, start: 0, end: rule.pattern.length });
    else out.regex = new RegExp(rule.pattern, 'i');
  }
  out.ok = out.errors.length === 0;
  return out;
}

export function compileGroupRules(rules, ctx) {
  return (rules || []).map((r) => compileGroupRule(r, ctx));
}

export function groupValue(compiled, pr, ctx) {
  const rule = compiled.rule;
  const text = (s) => String(s ?? '').trim();
  switch (rule.by) {
    case 'none':
      return { id: '', label: rule.name };
    case 'title':
    case 'branch': {
      const m = compiled.regex ? compiled.regex.exec(String((rule.by === 'title' ? pr.title : pr.head) ?? '')) : null;
      return m && m[0] !== '' ? { id: m[0].toLowerCase(), label: m[0] } : null;
    }
    case 'repo':
      return text(pr.repo) ? { id: text(pr.repo).toLowerCase(), label: repoLabel(text(pr.repo), ctx?.defaultOwner) } : null;
    case 'author':
      return text(pr.author) ? { id: text(pr.author).toLowerCase(), label: text(pr.author) } : null;
    case 'base':
      return text(pr.base) ? { id: text(pr.base).toLowerCase(), label: text(pr.base) } : null;
    default:
      return null;
  }
}

export function assignGroups(prs, compiledRules, ctx, scope) {
  const prefix = scope ? `${scope}/` : '';
  const list = (prs || []).filter(Boolean);
  const position = new Map(list.map((pr, i) => [pr.id, i]));
  const groups = [];
  const byPr = {};
  let remaining = list;
  for (const c of compiledRules || []) {
    if (!c || !c.ok || c.rule.enabled === false || remaining.length === 0) continue;
    const buckets = new Map();
    for (const pr of remaining) {
      if (!evaluate(c.filter, pr, ctx)) continue;
      const value = groupValue(c, pr, ctx);
      if (!value) continue;
      const key = `${prefix}${c.rule.id}:${value.id}`;
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = { key, label: value.label, rule: c.rule.name, ruleId: c.rule.id, by: c.rule.by, prIds: [] };
        buckets.set(key, bucket);
      }
      bucket.prIds.push(pr.id);
    }
    const taken = new Set();
    for (const bucket of buckets.values()) {
      if (bucket.prIds.length < c.rule.minSize) continue;
      groups.push(bucket);
      for (const id of bucket.prIds) {
        taken.add(id);
        byPr[id] = bucket.key;
      }
    }
    if (taken.size) remaining = remaining.filter((pr) => !taken.has(pr.id));
  }
  groups.sort((a, b) => position.get(a.prIds[0]) - position.get(b.prIds[0]));
  return { groups, byPr };
}
