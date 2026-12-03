import { lex } from './lexer.mjs';

const LEAF_TYPES = new Set(['qual', 'text', 'alias']);

function label(tok) {
  switch (tok.type) {
    case 'lparen':
      return '(';
    case 'rparen':
      return ')';
    case 'minus':
      return '-';
    case 'op':
      return tok.value;
    default:
      return 'element';
  }
}

const startsUnary = (t) =>
  t.type === 'lparen' || t.type === 'minus' || (t.type === 'op' && t.value === 'NOT') || LEAF_TYPES.has(t.type);

function toLeaf(t) {
  if (t.type === 'qual') return { type: 'qual', key: t.key, values: t.values, start: t.start, end: t.end };
  if (t.type === 'text') return { type: 'text', value: t.value, quoted: t.quoted, start: t.start, end: t.end };
  return { type: 'alias', name: t.name, start: t.start, end: t.end };
}

export function parse(tokens, length) {
  const end = length ?? (tokens.length ? tokens[tokens.length - 1].end : 0);
  let i = 0;
  const peek = () => tokens[i];
  const fail = (message, tok) => {
    throw { code: 'E-SYNTAX', message, start: tok ? tok.start : end, end: tok ? tok.end : end };
  };

  function parsePrimary(prev) {
    const t = peek();
    const after = prev ? ` after '${label(prev)}'` : '';
    if (!t) fail(`Expected a qualifier, text or '('${after}`, null);
    if (t.type === 'lparen') {
      i += 1;
      if (peek() && peek().type === 'rparen') fail("Expected an element inside '( )'", peek());
      const node = parseOr(t);
      if (!peek()) fail("Unclosed '(': expected ')'", t);
      i += 1;
      return node;
    }
    if (LEAF_TYPES.has(t.type)) {
      i += 1;
      return toLeaf(t);
    }
    return fail(`Expected a qualifier, text or '('${after}, found '${label(t)}'`, t);
  }

  function parseUnary(prev) {
    const t = peek();
    if (t && (t.type === 'minus' || (t.type === 'op' && t.value === 'NOT'))) {
      i += 1;
      return { type: 'not', child: parseUnary(t) };
    }
    return parsePrimary(prev);
  }

  function parseAnd(prev) {
    const children = [parseUnary(prev)];
    for (;;) {
      const t = peek();
      if (!t) break;
      if (t.type === 'op' && t.value === 'AND') {
        i += 1;
        children.push(parseUnary(t));
      } else if (startsUnary(t)) {
        children.push(parseUnary(null));
      } else {
        break;
      }
    }
    return children.length > 1 ? { type: 'and', children } : children[0];
  }

  function parseOr(prev) {
    const children = [parseAnd(prev)];
    while (peek() && peek().type === 'op' && peek().value === 'OR') {
      const op = peek();
      i += 1;
      children.push(parseAnd(op));
    }
    return children.length > 1 ? { type: 'or', children } : children[0];
  }

  try {
    if (!tokens.length) return { ast: null, errors: [] };
    const ast = parseOr(null);
    if (i < tokens.length) fail(`Unexpected '${label(peek())}'`, peek());
    return { ast, errors: [] };
  } catch (e) {
    if (e && e.code === 'E-SYNTAX') return { ast: null, errors: [e] };
    throw e;
  }
}

export function parseText(text) {
  const src = String(text ?? '');
  const lexed = lex(src);
  if (lexed.errors.length) return { ast: null, errors: lexed.errors, warnings: lexed.warnings };
  const parsed = parse(lexed.tokens, src.length);
  return { ast: parsed.ast, errors: parsed.errors, warnings: lexed.warnings };
}
