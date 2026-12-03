#!/usr/bin/env node
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { compile, evaluate } from '../package/contents/core/dsl/index.mjs';
import { DISCOVER_QUERY, STATUS_QUERY, VIEWER_QUERY, buildDetailsRequest, requestBody } from '../package/contents/core/github/queries.mjs';
import { classifyResponse } from '../package/contents/core/github/http.mjs';
import { detailsNodes, fromStatusNode, withDetails } from '../package/contents/core/github/normalize.mjs';
import { attentionLevel, ciState, conflictState, reviewFlags } from '../package/contents/core/model/derive.mjs';
import { chunk } from '../package/contents/core/scheduler.mjs';

const ENDPOINT = 'https://api.github.com/graphql';
const STATUS_BATCH = 25;
const DETAILS_BATCH = 10;
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

export const USAGE = `Usage:
  prq compile '<query>' [--owner X] [--viewer me] [--alias name=query ...] [--aliases-file f.json] [--json]
  prq run '<query>' [--limit N] [--count] [--json] [--owner X] [--alias name=query ...] [--aliases-file f.json]

Exit codes: 0 ok, 1 query or usage error, 2 auth/network/API error.`;

export class UsageError extends Error {}
export class ApiError extends Error {}

const VALUE_OPTIONS = new Set(['owner', 'viewer', 'alias', 'aliases-file', 'limit']);
const FLAG_OPTIONS = new Set(['json', 'count', 'help']);

export function parseArgs(argv) {
  const opts = { command: null, query: null, owner: '', viewer: 'me', aliases: {}, aliasesFile: null, limit: DEFAULT_LIMIT, count: false, json: false, help: false };
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--') && arg.length > 2) {
      const eq = arg.indexOf('=');
      const name = eq > 0 ? arg.slice(2, eq) : arg.slice(2);
      if (FLAG_OPTIONS.has(name)) {
        if (eq > 0) throw new UsageError(`Option --${name} takes no value`);
        opts[name] = true;
      } else if (VALUE_OPTIONS.has(name)) {
        let value;
        if (eq > 0) value = arg.slice(eq + 1);
        else {
          i += 1;
          if (i >= argv.length) throw new UsageError(`Option --${name} needs a value`);
          value = argv[i];
        }
        if (name === 'alias') {
          const at = value.indexOf('=');
          if (at <= 0) throw new UsageError(`--alias expects name=query, got "${value}"`);
          opts.aliases[value.slice(0, at)] = value.slice(at + 1);
        } else if (name === 'aliases-file') opts.aliasesFile = value;
        else if (name === 'limit') {
          const n = Number(value);
          if (!Number.isInteger(n) || n < 1 || n > MAX_LIMIT) throw new UsageError(`--limit must be an integer 1..${MAX_LIMIT}`);
          opts.limit = n;
        } else opts[name] = value;
      } else throw new UsageError(`Unknown option --${name}`);
    } else positional.push(arg);
  }
  if (opts.help) return opts;
  if (positional.length === 0) throw new UsageError('Missing command (compile or run)');
  opts.command = positional[0];
  if (opts.command !== 'compile' && opts.command !== 'run') throw new UsageError(`Unknown command "${opts.command}"`);
  if (positional.length < 2) throw new UsageError('Missing query');
  if (positional.length > 2) throw new UsageError('Quote the query as a single argument');
  opts.query = positional[1];
  return opts;
}

export function loadAliasesFile(path, readFile = (p) => readFileSync(p, 'utf8')) {
  let parsed;
  try {
    parsed = JSON.parse(readFile(path));
  } catch (e) {
    throw new UsageError(`Cannot read aliases file ${path}: ${e.message}`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new UsageError('Aliases file must be a JSON object {name: query}');
  const out = {};
  for (const [k, v] of Object.entries(parsed)) if (typeof v === 'string') out[k] = v;
  return out;
}

export function resolveAliases(opts, readFile) {
  const fromFile = opts.aliasesFile ? loadAliasesFile(opts.aliasesFile, readFile) : {};
  return Object.assign({}, fromFile, opts.aliases);
}

export function formatErrors(text, errors) {
  const lines = [];
  for (const e of errors) {
    lines.push(`${e.code}: ${e.message}`);
    const start = Math.max(0, Math.min(e.start ?? 0, text.length));
    const lineStart = text.lastIndexOf('\n', start - 1) + 1;
    let lineEnd = text.indexOf('\n', start);
    if (lineEnd < 0) lineEnd = text.length;
    const width = Math.max(1, Math.min((e.end ?? start + 1), lineEnd) - start);
    lines.push(`  ${text.slice(lineStart, lineEnd)}`);
    lines.push(`  ${' '.repeat(start - lineStart)}^${'~'.repeat(width - 1)}`);
  }
  return lines;
}

export function formatCompile(text, result) {
  const lines = [];
  lines.push(`Query:      ${text}`);
  if (!result.ok) {
    lines.push(...formatErrors(text, result.errors));
  } else {
    lines.push(`Canonical:  ${result.canonical || '-'}`);
    lines.push(`GitHub:     ${result.server}`);
    lines.push(`Local:      ${result.localText || '-'}`);
    lines.push(`Needs:      details=${result.needs.details} mergeState=${result.needs.mergeState}`);
  }
  if (result.warnings.length) {
    lines.push('Warnings:');
    for (const w of result.warnings) lines.push(`  ${w.code}: ${w.message}`);
  } else lines.push('Warnings:   -');
  return lines.join('\n');
}

export function compileReport(text, ctx) {
  const r = compile(text, ctx);
  return {
    ok: r.ok,
    query: text,
    canonical: r.canonical,
    server: r.server,
    localText: r.localText,
    needs: r.needs,
    warnings: r.warnings,
    errors: r.errors,
  };
}

export function makeClient({ fetchFn, token }) {
  let lastRate = null;
  let cost = 0;
  async function call(query, variables) {
    let res;
    try {
      res = await fetchFn(ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'pr-radar',
          'X-Github-Next-Global-ID': '1',
        },
        body: requestBody(query, variables),
      });
    } catch (e) {
      throw new ApiError(`Network error: ${e?.cause?.code ?? e?.name ?? 'unknown'}`);
    }
    const headers = {};
    res.headers?.forEach?.((v, k) => {
      headers[String(k).toLowerCase()] = v;
    });
    const body = await res.text();
    const result = classifyResponse({ status: res.status, headers, body });
    if (result.rateLimit) {
      lastRate = result.rateLimit;
      if (typeof result.rateLimit.cost === 'number') cost += result.rateLimit.cost;
    }
    if (result.kind !== 'ok') {
      const detail = result.errors.map((e) => e.message).join('; ');
      throw new ApiError(`GitHub API ${result.kind} (HTTP ${res.status})${detail ? `: ${detail}` : ''}`);
    }
    return result.data;
  }
  return { call, stats: () => ({ cost, rateLimit: lastRate }) };
}

export async function runQuery({ client, compiled, ctx, limit, now, details = compiled.needs.details }) {
  const discovered = await client.call(DISCOVER_QUERY, { q: compiled.server, first: limit });
  const hits = discovered?.search?.issueCount ?? 0;
  const ids = (discovered?.search?.nodes ?? []).filter((n) => n?.id).map((n) => n.id);
  const snapshots = {};
  for (const part of chunk(ids, STATUS_BATCH)) {
    const data = await client.call(STATUS_QUERY, { ids: part });
    for (const node of data?.nodes ?? []) {
      const snap = fromStatusNode(node, undefined, now);
      if (snap) snapshots[snap.id] = snap;
    }
  }
  if (details) {
    for (const part of chunk(Object.keys(snapshots), DETAILS_BATCH)) {
      const req = buildDetailsRequest(part);
      const data = await client.call(req.query, req.variables);
      for (const node of detailsNodes(data, part.length) ?? []) {
        if (node?.id && snapshots[node.id]) snapshots[node.id] = withDetails(snapshots[node.id], node, now);
      }
    }
  }
  const all = Object.values(snapshots);
  const matched = all.filter((s) => evaluate(compiled.local, s, ctx));
  return { hits, discovered: ids.length, fetched: all.length, matched };
}

export function describe(pr, ctx) {
  const f = reviewFlags(pr);
  const review = f.changes ? 'changes' : f.approved ? 'approved' : f.required ? 'required' : 'none';
  return {
    level: attentionLevel(pr, ctx),
    repo: pr.repo,
    number: pr.number,
    ci: ciState(pr),
    conflict: conflictState(pr),
    review,
    title: pr.title,
    url: pr.url,
    draft: pr.isDraft,
    author: pr.author,
  };
}

const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function formatTable(rows) {
  const header = ['LEVEL', 'PR', 'CI', 'CONFLICT', 'REVIEW', 'TITLE'];
  const body = rows.map((r) => [r.level, `${r.repo}#${r.number}`, r.ci, r.conflict, r.review, clip(r.title, 70)]);
  const widths = header.map((h, i) => Math.max(h.length, ...body.map((b) => b[i].length)));
  const fmt = (cells) => cells.map((c, i) => (i === cells.length - 1 ? c : c.padEnd(widths[i]))).join('  ');
  return [fmt(header), ...body.map(fmt)].join('\n');
}

export function getGhToken() {
  return new Promise((resolve, reject) => {
    execFile('gh', ['auth', 'token', '--hostname', 'github.com'], { timeout: 15000 }, (err, stdout) => {
      const token = String(stdout ?? '').trim();
      if (err || !token) reject(new ApiError('Cannot get a token from gh (run: gh auth login)'));
      else resolve(token);
    });
  });
}

export async function main(argv, deps = {}) {
  const out = deps.out ?? ((s) => process.stdout.write(`${s}\n`));
  const err = deps.err ?? ((s) => process.stderr.write(`${s}\n`));
  const now = deps.now ?? Date.now();
  let opts;
  try {
    opts = parseArgs(argv);
    if (opts.help) {
      out(USAGE);
      return 0;
    }
    const aliases = resolveAliases(opts, deps.readFile);
    if (opts.command === 'compile') {
      const report = compileReport(opts.query, { viewer: opts.viewer, defaultOwner: opts.owner, aliases, now });
      out(opts.json ? JSON.stringify(report, null, 2) : formatCompile(opts.query, report));
      return report.ok ? 0 : 1;
    }
    const getToken = deps.getToken ?? getGhToken;
    const token = await getToken();
    const client = makeClient({ fetchFn: deps.fetch ?? globalThis.fetch, token });
    const viewerData = await client.call(VIEWER_QUERY, {});
    const viewer = viewerData?.viewer?.login;
    if (!viewer) throw new ApiError('Viewer login missing in the response');
    const ctx = { viewer, defaultOwner: opts.owner, aliases, ignoredAuthors: [], now };
    const compiled = compile(opts.query, ctx);
    if (!compiled.ok) {
      for (const line of formatErrors(opts.query, compiled.errors)) err(line);
      return 1;
    }
    for (const w of compiled.warnings) err(`${w.code}: ${w.message}`);
    const res = await runQuery({ client, compiled, ctx, limit: opts.limit, now, details: compiled.needs.details || !opts.count });
    if (res.hits > opts.limit) err(`W-LIMIT: GitHub reports ${res.hits} hits, only the first ${opts.limit} were fetched`);
    const stats = client.stats();
    const rows = res.matched.map((pr) => describe(pr, ctx));
    const summary = {
      serverHits: res.hits,
      fetched: res.fetched,
      afterLocal: rows.length,
      cost: stats.cost,
      rateRemaining: stats.rateLimit?.remaining ?? null,
    };
    if (opts.json) {
      const payload = Object.assign({ query: opts.query, canonical: compiled.canonical, server: compiled.server, localText: compiled.localText, viewer }, summary);
      if (!opts.count) payload.prs = rows;
      out(JSON.stringify(payload, null, 2));
    } else if (opts.count) {
      out(`server hits: ${summary.serverHits}`);
      out(`after local filter: ${summary.afterLocal}`);
      out(`cost: ${summary.cost}`);
      out(`rate remaining: ${summary.rateRemaining ?? '?'}`);
    } else {
      out(rows.length ? formatTable(rows) : '(no results)');
      out(`${summary.afterLocal} of ${summary.serverHits} server hits, cost ${summary.cost}, rate remaining ${summary.rateRemaining ?? '?'}`);
    }
    return 0;
  } catch (e) {
    if (e instanceof UsageError) {
      err(e.message);
      err(USAGE);
      return 1;
    }
    err(e instanceof ApiError ? e.message : `Unexpected error: ${e?.message ?? e}`);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
