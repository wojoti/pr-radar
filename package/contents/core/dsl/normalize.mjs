import { printCanonical } from './serialize.mjs';

export const TRUE = { type: 'true' };

const isGroup = (node) => node.type === 'and' || node.type === 'or';

export function toNnf(node, negate) {
  if (!node) return null;
  const neg = negate === true;
  switch (node.type) {
    case 'not':
      return toNnf(node.child, !neg);
    case 'and':
    case 'or': {
      const type = neg ? (node.type === 'and' ? 'or' : 'and') : node.type;
      return { type, children: node.children.map((c) => toNnf(c, neg)) };
    }
    case 'qual':
    case 'text':
      return neg ? Object.assign({}, node, { neg: !node.neg }) : node;
    default:
      return node;
  }
}

export function simplify(node, keyOf) {
  if (!node || !isGroup(node)) return node;
  const key = keyOf || printCanonical;
  const seen = new Set();
  const children = [];
  for (const child of node.children) {
    const s = simplify(child, key);
    if (s.type === 'true') {
      if (node.type === 'or') return TRUE;
      continue;
    }
    const items = s.type === node.type ? s.children : [s];
    for (const it of items) {
      const k = key(it);
      if (!seen.has(k)) {
        seen.add(k);
        children.push(it);
      }
    }
  }
  if (!children.length) return TRUE;
  return children.length === 1 ? children[0] : { type: node.type, children };
}

export function collectLeaves(node, out) {
  const acc = out || [];
  if (!node) return acc;
  if (isGroup(node)) {
    for (const c of node.children) collectLeaves(c, acc);
  } else if (node.type === 'not') {
    collectLeaves(node.child, acc);
  } else if (node.type === 'qual' || node.type === 'text') {
    acc.push(node);
  }
  return acc;
}

export function expandLists(node) {
  if (!node) return node;
  if (isGroup(node)) return { type: node.type, children: node.children.map(expandLists) };
  if (node.type === 'qual' && node.values.length > 1) {
    return {
      type: node.neg ? 'and' : 'or',
      children: node.values.map((v) => Object.assign({}, node, { values: [v] })),
    };
  }
  return node;
}

function repoOverApprox(node) {
  const parts = [];
  for (const v of node.values) {
    const slash = v.text.indexOf('/');
    const owner = slash > 0 ? v.text.slice(0, slash) : '';
    if (v.nameOnly || !owner || /[*?]/.test(owner)) return TRUE;
    parts.push({
      type: 'qual',
      key: 'user',
      values: [{ kind: 'str', text: owner, quoted: false }],
      neg: false,
      cls: 'B',
      start: node.start,
      end: node.end,
    });
  }
  return simplify({ type: 'or', children: parts });
}

export function overApprox(node) {
  if (isGroup(node)) return simplify({ type: node.type, children: node.children.map(overApprox) });
  if (node.type === 'qual' && node.cls === 'L') return node.key === 'repo' && !node.neg ? repoOverApprox(node) : TRUE;
  return node;
}

export function hasScope(node, keys) {
  if (!node) return false;
  if (node.type === 'qual') return !node.neg && keys.has(node.key);
  if (node.type === 'and') return node.children.some((c) => hasScope(c, keys));
  if (node.type === 'or') return node.children.every((c) => hasScope(c, keys));
  return false;
}
