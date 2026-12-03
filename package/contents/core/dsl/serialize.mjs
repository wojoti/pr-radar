import { printScalar } from './values.mjs';

const OPERATOR_WORD = /^(or|and|not)$/i;

const quote = (s) => `"${s.replace(/"/g, '\\"')}"`;

function valueNeedsQuote(v) {
  const t = v.text;
  return t === '' || /[\s,()"]/.test(t) || /^[/$]/.test(t) || (v.quoted === true && /[*?]/.test(t));
}

function textNeedsQuote(node) {
  const t = node.value;
  return (
    t === '' ||
    /[\s,()":]/.test(t) ||
    /^[-$]/.test(t) ||
    OPERATOR_WORD.test(t) ||
    (node.quoted && t === 'mine')
  );
}

export function printValue(v, mode, now) {
  switch (v.kind) {
    case 'str':
      return valueNeedsQuote(v) ? quote(v.text) : v.text;
    case 'glob':
      return v.text;
    case 'regex':
      return `/${v.source}/${v.flags}`;
    case 'cmp':
      return (v.op === '=' ? '' : v.op) + printScalar(v.x, mode, now);
    case 'range':
      return `${printScalar(v.lo, mode, now)}..${printScalar(v.hi, mode, now)}`;
    default:
      return '';
  }
}

export function printNode(node, mode, now, nested) {
  if (!node) return '';
  switch (node.type) {
    case 'and': {
      const s = node.children.map((c) => printNode(c, mode, now, true)).join(' ');
      return nested ? `(${s})` : s;
    }
    case 'or':
      return `(${node.children.map((c) => printNode(c, mode, now, true)).join(' OR ')})`;
    case 'text':
      return (node.neg ? '-' : '') + (textNeedsQuote(node) ? quote(node.value) : node.value);
    case 'qual':
      return `${node.neg ? '-' : ''}${node.key}:${node.values.map((v) => printValue(v, mode, now)).join(',')}`;
    default:
      return '';
  }
}

export const printCanonical = (node) => printNode(node, 'canonical', 0, false);
