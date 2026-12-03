import {
  DATE_KEYS,
  DURATION_KEYS,
  ENUM_SYNONYMS,
  ENUMS,
  IS_LOCAL_VALUES,
  IS_STATE_VALUES,
  LOGIN_KEYS,
  NUMBER_KEYS,
  REGEX_KEYS,
  S_KEY_SET,
  STATUS_TO_CI,
  suggestKey,
} from './qualifiers.mjs';
import { hasGlobChars, parseComparison, parseDateScalar, parseDuration, parseNumber } from './values.mjs';

const str = (v) => ({ kind: 'str', text: v.text, quoted: v.kind === 'quoted' });

export function unsupportedRegexFeature(source) {
  let inClass = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === '\\') {
      const next = source[i + 1];
      if ((next === 'p' || next === 'P') && source[i + 2] === '{') return 'unicode property escapes (\\p{…})';
      if (next === 'k' && source[i + 2] === '<') return 'named backreferences (\\k<…>)';
      i += 1;
    } else if (inClass) {
      if (ch === ']') inClass = false;
    } else if (ch === '[') {
      inClass = true;
    } else if (ch === '(' && source[i + 1] === '?' && source[i + 2] === '<') {
      return source[i + 3] === '=' || source[i + 3] === '!' ? 'lookbehind ((?<=…), (?<!…))' : 'named groups ((?<name>…))';
    }
  }
  return null;
}
const word = (text) => ({ kind: 'str', text, quoted: false });

export function desugar(ast, ctx) {
  const context = ctx || {};
  const errors = [];
  const warnings = [];
  const flags = { hasState: false, hasArchived: false };

  const valueError = (code, message, v) => errors.push({ code, message, start: v.start, end: v.end });
  const warn = (code, message) => warnings.push({ code, message });
  const leaf = (node, key, values, cls) => ({ type: 'qual', key, values, neg: false, cls, start: node.start, end: node.end });

  function group(node, key, items) {
    const groups = [];
    for (const it of items) {
      let g = groups.find((x) => x.cls === it.cls);
      if (!g) {
        g = { cls: it.cls, values: [] };
        groups.push(g);
      }
      g.values.push(it.value);
    }
    if (!groups.length) return null;
    const leaves = groups.map((g) => leaf(node, key, g.values, g.cls));
    return leaves.length === 1 ? leaves[0] : { type: 'or', children: leaves };
  }

  function enumValue(key, v) {
    const lower = v.text.toLowerCase();
    const synonyms = ENUM_SYNONYMS[key] || {};
    const value = Object.prototype.hasOwnProperty.call(synonyms, lower) ? synonyms[lower] : lower;
    if (ENUMS[key].indexOf(value) >= 0) return value;
    valueError('E-VALUE', `Invalid value "${v.text}" for ${key}: (expected ${ENUMS[key].join(', ')})`, v);
    return null;
  }

  function enumLeaf(node, key, cls, map) {
    const values = [];
    for (const v of node.values) {
      const value = enumValue(key, v);
      if (value !== null) values.push(word(map ? map[value] : value));
    }
    return values.length === node.values.length ? leaf(node, map ? 'ci' : key, values, cls) : null;
  }

  function comparisonLeaf(node, cls, parseScalar, hint) {
    const values = [];
    for (const v of node.values) {
      const parsed = parseComparison(v.text, parseScalar);
      if (parsed) values.push(parsed);
      else valueError('E-VALUE', `Invalid value "${v.text}" for ${node.key}: (expected ${hint})`, v);
    }
    return values.length === node.values.length ? leaf(node, node.key, values, cls) : null;
  }

  function regexValue(v) {
    if (v.flags !== '' && v.flags !== 'i') {
      valueError('E-VALUE', `Unsupported regex flag "${v.flags}": only i is allowed`, v);
      return null;
    }
    if (v.source === '') {
      valueError('E-VALUE', 'Empty regex', v);
      return null;
    }
    const unsupported = unsupportedRegexFeature(v.source);
    if (unsupported) {
      valueError('E-VALUE', `Regex /${v.source}/ uses ${unsupported}, which the widget's JavaScript engine does not support`, v);
      return null;
    }
    try {
      new RegExp(v.source, v.flags);
    } catch (e) {
      valueError('E-VALUE', `Invalid regex /${v.source}/: ${e && e.message ? e.message : 'syntax error'}`, v);
      return null;
    }
    return { kind: 'regex', source: v.source, flags: v.flags };
  }

  function patternLeaf(node, allowGlob) {
    const values = [];
    for (const v of node.values) {
      if (v.kind === 'regex') {
        const r = regexValue(v);
        if (r) values.push(r);
      } else if (allowGlob && v.kind === 'atom' && hasGlobChars(v.text)) {
        values.push({ kind: 'glob', text: v.text });
      } else {
        values.push(str(v));
      }
    }
    return values.length === node.values.length ? leaf(node, node.key, values, 'L') : null;
  }

  function desugarRepo(node) {
    const items = [];
    for (const v of node.values) {
      const literal = v.kind === 'quoted';
      let text = v.text;
      if (text.indexOf('/') < 0) {
        if (context.defaultOwner) {
          text = `${context.defaultOwner}/${text}`;
        } else {
          warn('W-NO-OWNER', `repo:${text} has no owner and no default owner is set; it is compared locally by repository name`);
          const kind = !literal && hasGlobChars(text) ? 'glob' : 'str';
          items.push({ value: { kind, text, quoted: literal, nameOnly: true }, cls: 'L' });
          continue;
        }
      }
      if (!literal && hasGlobChars(text)) items.push({ value: { kind: 'glob', text }, cls: 'L' });
      else items.push({ value: { kind: 'str', text, quoted: literal }, cls: 'B' });
    }
    return group(node, 'repo', items);
  }

  function desugarState(node) {
    flags.hasState = true;
    const parts = [];
    for (const v of node.values) {
      const value = enumValue('state', v);
      if (value === 'open') parts.push(leaf(node, 'is', [word('open')], 'B'));
      else if (value === 'merged') parts.push(leaf(node, 'is', [word('merged')], 'B'));
      else if (value === 'closed') {
        parts.push({ type: 'and', children: [leaf(node, 'is', [word('closed')], 'B'), leaf(node, 'is', [word('unmerged')], 'B')] });
      } else if (value === 'all') parts.push({ type: 'true', start: node.start, end: node.end });
    }
    if (parts.length !== node.values.length) return null;
    const all = parts.find((p) => p.type === 'true');
    if (all) return all;
    return parts.length === 1 ? parts[0] : { type: 'or', children: parts };
  }

  function desugarQual(node) {
    const key = node.key;
    let ok = true;
    for (const v of node.values) {
      if (v.kind === 'regex' && !REGEX_KEYS.has(key)) {
        valueError('E-REGEX', `${key}: does not support regular expressions`, v);
        ok = false;
      } else if (LOGIN_KEYS.has(key) && v.kind === 'atom' && hasGlobChars(v.text)) {
        valueError('E-REGEX', `${key}: does not support wildcard patterns`, v);
        ok = false;
      }
    }
    if (!ok) return null;

    switch (key) {
      case 'sort':
        warn('W-SORT', 'sort: is ignored; the widget orders pull requests itself');
        return null;
      case 'author':
        return group(node, key, node.values.map((v) => ({ value: str(v), cls: /^app\//i.test(v.text) ? 'S' : 'B' })));
      case 'user':
      case 'org':
      case 'label':
      case 'base':
      case 'head':
        return leaf(node, key, node.values.map(str), 'B');
      case 'repo':
        return desugarRepo(node);
      case 'is':
        return group(
          node,
          key,
          node.values.map((v) => {
            const lower = v.text.toLowerCase();
            if (IS_STATE_VALUES.has(lower)) flags.hasState = true;
            return IS_LOCAL_VALUES.has(lower) ? { value: word(lower), cls: 'B' } : { value: str(v), cls: 'S' };
          }),
        );
      case 'draft':
        return enumLeaf(node, key, 'B');
      case 'state':
        return desugarState(node);
      case 'reviewer': {
        const children = [];
        for (const v of node.values) {
          children.push(leaf(node, 'review-requested', [str(v)], 'S'), leaf(node, 'reviewed-by', [str(v)], 'S'));
        }
        return { type: 'or', children };
      }
      case 'status':
        return enumLeaf(node, key, 'L', STATUS_TO_CI);
      case 'ci':
      case 'conflict':
      case 'review':
      case 'ready':
      case 'behind':
      case 'queue':
        return enumLeaf(node, key, 'L');
      case 'approved-by':
      case 'changes-by':
        return leaf(node, key, node.values.map(str), 'L');
      case 'title':
        return patternLeaf(node, false);
      case 'branch':
        return patternLeaf(node, true);
      case 'archived':
        flags.hasArchived = true;
        return leaf(node, key, node.values.map(str), 'S');
      default:
        break;
    }
    if (NUMBER_KEYS.has(key)) return comparisonLeaf(node, 'L', parseNumber, 'a number, e.g. 2, >=2, <5 or 1..4');
    if (DURATION_KEYS.has(key)) return comparisonLeaf(node, 'L', parseDuration, 'a duration, e.g. >2d, <12h or 1w..2w');
    if (DATE_KEYS.has(key)) {
      return comparisonLeaf(node, 'B', parseDateScalar, 'a date, e.g. 2026-11-01, >=-7d or 2026-11-01..2026-11-15');
    }
    if (!S_KEY_SET.has(key)) {
      const suggestion = suggestKey(key);
      warn(
        'W-UNKNOWN-KEY',
        `Unknown qualifier ${key}: is passed to GitHub unchanged${suggestion ? `; did you mean ${suggestion}:?` : ''}`,
      );
    }
    return leaf(node, key, node.values.map(str), 'S');
  }

  function desugarText(node) {
    if (!node.quoted && node.value === 'mine') return leaf(node, 'author', [word('@me')], 'B');
    return { type: 'text', value: node.value, quoted: node.quoted, neg: false, cls: 'S', start: node.start, end: node.end };
  }

  function walk(node) {
    switch (node.type) {
      case 'and': {
        const kids = node.children.map(walk);
        const real = kids.filter((k) => k && k.type !== 'true');
        if (real.length) return real.length === 1 ? real[0] : { type: 'and', children: real };
        return kids.find((k) => k && k.type === 'true') || null;
      }
      case 'or': {
        const kids = node.children.map(walk);
        const all = kids.find((k) => k && k.type === 'true');
        if (all) return all;
        const real = kids.filter(Boolean);
        if (!real.length) return null;
        return real.length === 1 ? real[0] : { type: 'or', children: real };
      }
      case 'not': {
        const child = walk(node.child);
        if (!child) return null;
        if (child.type === 'true') {
          errors.push({ code: 'E-VALUE', message: 'state:all cannot be negated', start: child.start, end: child.end });
          return null;
        }
        return { type: 'not', child };
      }
      case 'text':
        return desugarText(node);
      case 'qual':
        return desugarQual(node);
      default:
        return null;
    }
  }

  return { ast: ast ? walk(ast) : null, errors, warnings, flags };
}
