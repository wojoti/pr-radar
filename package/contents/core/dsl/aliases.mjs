import { scanValueList } from './lexer.mjs';
import { parseText } from './parser.mjs';

const NAME_RE = /^[a-z][a-z0-9_-]*$/;
export const MAX_ALIAS_DEPTH = 5;

export function expandAliases(ast, aliases) {
  const table = aliases && typeof aliases === 'object' ? aliases : {};
  const errors = [];
  const warnings = [];
  const aliasError = (message, span) => errors.push({ code: 'E-ALIAS', message, start: span.start, end: span.end });
  const spanOf = (node, span) => (span ? { start: span.start, end: span.end } : { start: node.start, end: node.end });

  function usable(name, span, stack) {
    if (!NAME_RE.test(name)) {
      aliasError(`Invalid alias name "$${name}" (expected [a-z][a-z0-9_-]*)`, span);
      return false;
    }
    if (!Object.prototype.hasOwnProperty.call(table, name) || typeof table[name] !== 'string') {
      aliasError(`Unknown alias $${name}`, span);
      return false;
    }
    if (stack.indexOf(name) >= 0) {
      aliasError(`Alias cycle: ${stack.concat([name]).map((n) => `$${n}`).join(' → ')}`, span);
      return false;
    }
    if (stack.length >= MAX_ALIAS_DEPTH) {
      aliasError(`Aliases nested deeper than ${MAX_ALIAS_DEPTH} levels: ${stack.concat([name]).map((n) => `$${n}`).join(' → ')}`, span);
      return false;
    }
    return true;
  }

  function nestedErrors(name, list, span) {
    for (const e of list) {
      errors.push({ code: e.code, message: `In alias $${name}: ${e.message}`, start: span.start, end: span.end });
    }
  }

  function expandValues(values, stack, span) {
    const out = [];
    for (const v of values) {
      if (v.kind === 'atom' && v.text[0] === '$') {
        const name = v.text.slice(1);
        const s = spanOf(v, span);
        if (!usable(name, s, stack)) continue;
        const r = scanValueList(table[name]);
        if (r.error) {
          nestedErrors(name, [r.error], s);
          continue;
        }
        for (const x of expandValues(r.values, stack.concat([name]), s)) out.push(x);
      } else {
        out.push(span ? Object.assign({}, v, { start: span.start, end: span.end }) : v);
      }
    }
    return out;
  }

  function walk(node, stack, span) {
    switch (node.type) {
      case 'and':
      case 'or':
        return { type: node.type, children: node.children.map((c) => walk(c, stack, span)) };
      case 'not':
        return { type: 'not', child: walk(node.child, stack, span) };
      case 'qual': {
        const s = spanOf(node, span);
        return Object.assign({}, node, { values: expandValues(node.values, stack, span), start: s.start, end: s.end });
      }
      case 'text': {
        const s = spanOf(node, span);
        return Object.assign({}, node, { start: s.start, end: s.end });
      }
      case 'alias': {
        const s = spanOf(node, span);
        if (!usable(node.name, s, stack)) return node;
        const parsed = parseText(table[node.name]);
        for (const w of parsed.warnings) warnings.push(w);
        if (parsed.errors.length) {
          nestedErrors(node.name, parsed.errors, s);
          return node;
        }
        if (!parsed.ast) {
          aliasError(`Alias $${node.name} is empty`, s);
          return node;
        }
        return walk(parsed.ast, stack.concat([node.name]), s);
      }
      default:
        return node;
    }
  }

  return { ast: ast ? walk(ast, [], null) : null, errors, warnings };
}
