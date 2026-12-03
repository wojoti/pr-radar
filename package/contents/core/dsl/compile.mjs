import { expandAliases } from './aliases.mjs';
import { desugar } from './desugar.mjs';
import { lex } from './lexer.mjs';
import { collectLeaves, expandLists, hasScope, overApprox, simplify, toNnf } from './normalize.mjs';
import { parse } from './parser.mjs';
import { MERGE_STATE_KEYS, NARROW_SCOPE_KEYS, SCOPE_KEYS } from './qualifiers.mjs';
import { printCanonical, printNode } from './serialize.mjs';

const defaultLeaf = (key, text) => ({
  type: 'qual',
  key,
  values: [{ kind: 'str', text, quoted: false }],
  neg: false,
  cls: 'B',
  start: 0,
  end: 0,
});

export function compile(text, ctx) {
  const context = ctx || {};
  const now = typeof context.now === 'number' ? context.now : Date.now();
  const src = String(text ?? '');
  const result = {
    ok: false,
    errors: [],
    warnings: [],
    canonical: '',
    server: '',
    local: null,
    localText: '',
    needs: { details: false, mergeState: false },
  };
  const seenWarnings = new Set();
  const addWarnings = (list) => {
    for (const w of list) {
      const k = `${w.code} ${w.message}`;
      if (!seenWarnings.has(k)) {
        seenWarnings.add(k);
        result.warnings.push({ code: w.code, message: w.message });
      }
    }
  };
  const fail = (errors) => {
    result.errors = errors;
    return result;
  };

  const lexed = lex(src);
  addWarnings(lexed.warnings);
  if (lexed.errors.length) return fail(lexed.errors);
  const parsed = parse(lexed.tokens, src.length);
  if (parsed.errors.length) return fail(parsed.errors);
  const aliased = expandAliases(parsed.ast, context.aliases);
  addWarnings(aliased.warnings);
  if (aliased.errors.length) return fail(aliased.errors);
  const sugared = desugar(aliased.ast, context);
  addWarnings(sugared.warnings);
  if (sugared.errors.length) return fail(sugared.errors);

  const tree = simplify(toNnf(sugared.ast));
  const empty = !tree || tree.type === 'true';
  result.canonical = empty ? '' : printCanonical(tree);
  const conjuncts = empty ? [] : tree.type === 'and' ? tree.children : [tree];

  const errors = [];
  const serverParts = [];
  const localParts = [];
  for (const c of conjuncts) {
    const leaves = collectLeaves(c);
    const localLeaf = leaves.find((l) => l.cls === 'L');
    if (!localLeaf) {
      serverParts.push(c);
      continue;
    }
    const serverLeaf = leaves.find((l) => l.cls === 'S');
    if (serverLeaf) {
      errors.push({
        code: 'E-MIX',
        message: `Cannot combine GitHub-only "${printCanonical(serverLeaf)}" with local-only "${printCanonical(localLeaf)}" in one group`,
        start: Math.min(...leaves.map((l) => l.start)),
        end: Math.max(...leaves.map((l) => l.end)),
      });
      continue;
    }
    localParts.push(c);
    const approx = overApprox(c);
    if (approx.type !== 'true') serverParts.push(approx);
  }
  if (errors.length) return fail(errors);

  const scopeTree = simplify(expandLists({ type: 'and', children: serverParts }));
  if (!hasScope(scopeTree, SCOPE_KEYS)) {
    return fail([
      {
        code: 'E-SCOPE',
        message: 'The GitHub part has no scope (author, repo, org, involves, …); add e.g. org:<owner> or author:@me',
        start: 0,
        end: src.length,
      },
    ]);
  }
  if (!hasScope(scopeTree, NARROW_SCOPE_KEYS)) {
    addWarnings([
      {
        code: 'W-BROAD',
        message: 'The GitHub part is limited only by org:/user:; consider author:, repo: or another narrower qualifier',
      },
    ]);
  }

  const defaults = [defaultLeaf('is', 'pr')];
  if (!sugared.flags.hasState) defaults.push(defaultLeaf('is', 'open'));
  if (!sugared.flags.hasArchived) defaults.push(defaultLeaf('archived', 'false'));
  const serverKey = (n) => printNode(n, 'server', now, true);
  const serverTree = simplify(expandLists({ type: 'and', children: defaults.concat(serverParts) }), serverKey);
  result.server = printNode(serverTree, 'server', now, false);

  if (localParts.length) {
    result.local = localParts.length === 1 ? localParts[0] : { type: 'and', children: localParts };
    result.localText = printCanonical(result.local);
    result.needs = {
      details: true,
      mergeState: collectLeaves(result.local).some((l) => l.type === 'qual' && MERGE_STATE_KEYS.has(l.key)),
    };
  }
  result.ok = true;
  return result;
}
