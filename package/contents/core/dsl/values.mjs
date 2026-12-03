export const UNIT_MS = { m: 60000, h: 3600000, d: 86400000, w: 604800000 };

const DAY_MS = 86400000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:\d{2})?)?$/;

export function parseNumber(s) {
  return /^\d+$/.test(s) ? { t: 'num', n: Number(s) } : null;
}

export function parseDuration(s) {
  const m = /^(\d+)([mhdw])$/.exec(s);
  return m ? { t: 'dur', n: Number(m[1]), unit: m[2], ms: Number(m[1]) * UNIT_MS[m[2]] } : null;
}

export function parseRelDate(s) {
  const m = /^-(\d+)([mhdw])$/.exec(s);
  return m ? { t: 'rel', n: Number(m[1]), unit: m[2], ms: Number(m[1]) * UNIT_MS[m[2]] } : null;
}

export function parseAbsDate(s) {
  const m = DATE_RE.exec(s);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hasTime = m[4] !== undefined;
  const hasSeconds = m[6] !== undefined;
  const hour = hasTime ? Number(m[4]) : 0;
  const minute = hasTime ? Number(m[5]) : 0;
  const second = hasSeconds ? Number(m[6]) : 0;
  if (month < 1 || month > 12 || day < 1 || hour > 23 || minute > 59 || second > 59) return null;
  let from = Date.UTC(year, month - 1, day, hour, minute, second);
  if (new Date(from).getUTCDate() !== day) return null;
  const tz = m[7];
  if (tz && tz !== 'Z') {
    const offsetHours = Number(tz.slice(1, 3));
    const offsetMinutes = Number(tz.slice(4, 6));
    if (offsetHours > 23 || offsetMinutes > 59) return null;
    from -= (tz[0] === '-' ? -1 : 1) * (offsetHours * 60 + offsetMinutes) * 60000;
  }
  const step = !hasTime ? DAY_MS : hasSeconds ? 1000 : 60000;
  return { t: 'date', text: s, from, to: from + step };
}

export function parseDateScalar(s) {
  return parseRelDate(s) || parseAbsDate(s);
}

export function parseComparison(text, parseScalar) {
  if (text === '') return null;
  const m = /^(>=|<=|>|<)(.+)$/.exec(text);
  if (m) {
    const x = parseScalar(m[2]);
    return x ? { kind: 'cmp', op: m[1], x } : null;
  }
  const k = text.indexOf('..');
  if (k >= 0) {
    const a = text.slice(0, k);
    const b = text.slice(k + 2);
    const lo = a === '*' ? null : parseScalar(a);
    const hi = b === '*' ? null : parseScalar(b);
    if ((a !== '*' && !lo) || (b !== '*' && !hi)) return null;
    return { kind: 'range', lo, hi };
  }
  const x = parseScalar(text);
  return x ? { kind: 'cmp', op: '=', x } : null;
}

export function formatIso(ms) {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function printScalar(s, mode, now) {
  if (!s) return '*';
  switch (s.t) {
    case 'num':
      return String(s.n);
    case 'dur':
      return `${s.n}${s.unit}`;
    case 'date':
      return s.text;
    case 'rel':
      return mode === 'server' ? formatIso(now - s.ms) : `-${s.n}${s.unit}`;
    default:
      return '';
  }
}

export function dateInterval(s, now) {
  if (s.t === 'rel') return [now - s.ms, now - s.ms + 1000];
  return [s.from, s.to];
}

export function globToRegExp(glob) {
  let out = '';
  for (const ch of glob) {
    if (ch === '*') out += '.*';
    else if (ch === '?') out += '.';
    else if ('\\^$.|+()[]{}/'.indexOf(ch) >= 0) out += `\\${ch}`;
    else out += ch;
  }
  return new RegExp(`^${out}$`, 'i');
}

export function hasGlobChars(s) {
  return /[*?]/.test(s);
}
