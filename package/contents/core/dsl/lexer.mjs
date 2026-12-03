const KEY_RE = /^[a-z][a-z0-9-]*:/;
const OPERATORS = new Set(['OR', 'AND', 'NOT']);

const isSpace = (ch) => ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f' || ch === '\v';
const isBoundary = (text, i) => i >= text.length || isSpace(text[i]) || text[i] === '(' || text[i] === ')';

const syntaxError = (message, start, end) => ({ code: 'E-SYNTAX', message, start, end });

function scanQuoted(text, start) {
  let value = '';
  let i = start + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\' && text[i + 1] === '"') {
      value += '"';
      i += 2;
    } else if (ch === '"') {
      return { value, end: i + 1 };
    } else {
      value += ch;
      i += 1;
    }
  }
  return { error: syntaxError('Unclosed quote: expected \'"\'', start, text.length) };
}

function scanRegex(text, start) {
  let source = '';
  let i = start + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < text.length) {
      source += ch + text[i + 1];
      i += 2;
    } else if (ch === '/') {
      let j = i + 1;
      while (j < text.length && /[A-Za-z]/.test(text[j])) j += 1;
      return { source, flags: text.slice(i + 1, j), end: j };
    } else {
      source += ch;
      i += 1;
    }
  }
  return { error: syntaxError("Unclosed regex: expected '/'", start, text.length) };
}

export function scanValues(text, pos) {
  const values = [];
  let i = pos;
  for (;;) {
    const ch = text[i];
    if (i >= text.length || isSpace(ch) || ch === '(' || ch === ')' || ch === ',') {
      const after = text[i - 1] === ',' ? "','" : "':'";
      return { error: syntaxError(`Expected a value after ${after}`, i - 1, i) };
    }
    if (ch === '"') {
      const q = scanQuoted(text, i);
      if (q.error) return { error: q.error };
      values.push({ kind: 'quoted', text: q.value, start: i, end: q.end });
      i = q.end;
    } else if (ch === '/') {
      const r = scanRegex(text, i);
      if (r.error) return { error: r.error };
      values.push({ kind: 'regex', source: r.source, flags: r.flags, start: i, end: r.end });
      i = r.end;
    } else {
      let j = i;
      while (j < text.length && !isSpace(text[j]) && ',()"'.indexOf(text[j]) < 0) j += 1;
      values.push({ kind: 'atom', text: text.slice(i, j), start: i, end: j });
      i = j;
    }
    if (text[i] === ',') {
      i += 1;
      continue;
    }
    if (isBoundary(text, i)) return { values, end: i };
    return { error: syntaxError(`Unexpected '${text[i]}' in value: expected ',' or a space`, i, i + 1) };
  }
}

export function scanValueList(text) {
  const src = String(text ?? '').trim();
  const r = scanValues(src, 0);
  if (r.error) return r;
  if (r.end !== src.length) {
    return { error: syntaxError('Expected a comma-separated list of values', r.end, src.length) };
  }
  return r;
}

export function lex(text) {
  const src = String(text ?? '');
  const tokens = [];
  const errors = [];
  const warnings = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (isSpace(ch)) {
      i += 1;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ type: ch === '(' ? 'lparen' : 'rparen', start: i, end: i + 1 });
      i += 1;
      continue;
    }
    if (ch === '-') {
      const next = src[i + 1];
      if (next === undefined || isSpace(next) || next === ')') {
        errors.push(syntaxError("Expected an element right after '-' (no space)", i, i + 1));
        break;
      }
      tokens.push({ type: 'minus', start: i, end: i + 1 });
      i += 1;
      continue;
    }
    if (ch === '"') {
      const q = scanQuoted(src, i);
      if (q.error) {
        errors.push(q.error);
        break;
      }
      if (!isBoundary(src, q.end)) {
        errors.push(syntaxError('Expected a space after the closing quote', q.end, q.end + 1));
        break;
      }
      tokens.push({ type: 'text', value: q.value, quoted: true, start: i, end: q.end });
      i = q.end;
      continue;
    }
    const key = KEY_RE.exec(src.slice(i));
    if (key) {
      const r = scanValues(src, i + key[0].length);
      if (r.error) {
        errors.push(r.error);
        break;
      }
      tokens.push({ type: 'qual', key: key[0].slice(0, -1), values: r.values, start: i, end: r.end });
      i = r.end;
      continue;
    }
    let j = i;
    while (j < src.length && !isSpace(src[j]) && src[j] !== '(' && src[j] !== ')' && src[j] !== '"') j += 1;
    const word = src.slice(i, j);
    if (OPERATORS.has(word)) {
      tokens.push({ type: 'op', value: word, start: i, end: j });
    } else if (word[0] === '$') {
      tokens.push({ type: 'alias', name: word.slice(1), start: i, end: j });
    } else {
      if (OPERATORS.has(word.toUpperCase())) {
        warnings.push({
          code: 'W-LOWERCASE-OP',
          message: `"${word}" is treated as text; operators must be uppercase (${word.toUpperCase()})`,
        });
      }
      tokens.push({ type: 'text', value: word, quoted: false, start: i, end: j });
    }
    i = j;
  }
  return { tokens, errors, warnings };
}
