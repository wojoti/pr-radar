#!/usr/bin/env node
import { readdirSync, readFileSync, statSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join, relative, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const QML_BIN = process.env.QML_BIN || '/usr/lib/qt6/bin/qml';

const RULES = [
  [/\.(flat|flatMap|at|matchAll|replaceAll|trimStart|trimEnd|findLast|findLastIndex|toSorted|toReversed|toSpliced)\(/, 'unsupported method'],
  [/Object\.(fromEntries|groupBy|hasOwn)\(/, 'unsupported Object method'],
  [/\bstructuredClone\(/, 'structuredClone'],
  [/\?\?=|\|\|=|&&=/, 'logical assignment'],
  [/\bcatch\s*\{/, 'optional catch binding'],
  [/\(\?<[=!A-Za-z_$]/, 'regex named group or lookbehind'],
  [/\\[pP]\{/, 'regex unicode property escape'],
  [/\bIntl\.(RelativeTimeFormat|ListFormat|Segmenter)\b/, 'unsupported Intl API'],
];

function walk(dir, exts, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, exts, out);
    else if (exts.some((e) => name.endsWith(e))) out.push(p);
  }
  return out;
}

function scan(src) {
  const code = [];
  const spreads = [];
  const stack = [];
  let line = 1;
  let i = 0;
  const n = src.length;
  let prev = '';
  const keep = (k) => { for (let j = i; j < i + k && j < n; j += 1) code.push(src[j]); i += k; };
  const blank = (k) => { for (let j = i; j < i + k && j < n; j += 1) code.push(src[j] === '\n' ? '\n' : ' '); i += k; };
  const templateText = () => {
    while (i < n && src[i] !== '`') {
      if (src[i] === '\\') { blank(2); continue; }
      if (src[i] === '\n') line += 1;
      if (src[i] === '$' && src[i + 1] === '{') { stack.push('${'); keep(2); return; }
      blank(1);
    }
    if (i < n) keep(1);
    prev = 'x';
  };
  while (i < n) {
    const c = src[i];
    if (c === '\n') { line += 1; keep(1); continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') blank(1); continue; }
    if (c === '/' && src[i + 1] === '*') {
      blank(2);
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] === '\n') line += 1; blank(1); }
      blank(2);
      continue;
    }
    if (c === '"' || c === "'") {
      keep(1);
      while (i < n && src[i] !== c && src[i] !== '\n') { if (src[i] === '\\') blank(2); else blank(1); }
      keep(1);
      prev = 'x';
      continue;
    }
    if (c === '`') { keep(1); templateText(); continue; }
    if (c === '/' && /[(,=:[!&|?{};]|^$/.test(prev)) {
      keep(1);
      let inClass = false;
      while (i < n && (src[i] !== '/' || inClass) && src[i] !== '\n') {
        if (src[i] === '\\') { keep(2); continue; }
        if (src[i] === '[') inClass = true;
        else if (src[i] === ']') inClass = false;
        keep(1);
      }
      keep(1);
      while (i < n && /[a-z]/.test(src[i])) keep(1);
      prev = 'x';
      continue;
    }
    if (c === '{' || c === '(' || c === '[') stack.push(c);
    else if (c === '}' || c === ')' || c === ']') {
      if (stack.pop() === '${' && c === '}') { keep(1); templateText(); continue; }
    } else if (c === '.' && src[i + 1] === '.' && src[i + 2] === '.') {
      if (stack[stack.length - 1] === '{') spreads.push(line);
      keep(3);
      prev = '.';
      continue;
    }
    if (!/\s/.test(c)) prev = c;
    keep(1);
  }
  return { code: code.join(''), spreads };
}

function staticScan(files) {
  const problems = [];
  for (const file of files) {
    const rel = relative(root, file);
    const { code, spreads } = scan(readFileSync(file, 'utf8'));
    code.split('\n').forEach((text, idx) => {
      for (const [re, label] of RULES) if (re.test(text)) problems.push(`${rel}:${idx + 1}: ${label}`);
    });
    for (const l of spreads) problems.push(`${rel}:${l}: object spread/rest`);
  }
  return problems;
}

function qmlLoad(files) {
  const problems = [];
  const dir = mkdtempSync(join(tmpdir(), 'prradar-qml-'));
  try {
    for (const file of files) {
      const qml = join(dir, 'probe.qml');
      writeFileSync(qml, `import QtQuick\nimport "file://${file}" as M\nItem { Component.onCompleted: { console.warn("PRRADAR_LOADED", Object.keys(M).length); Qt.quit(); } }\n`);
      const r = spawnSync(QML_BIN, [qml], {
        encoding: 'utf8',
        timeout: 15000,
        env: Object.assign({}, process.env, { QT_QPA_PLATFORM: 'offscreen', QT_FORCE_STDERR_LOGGING: '1' }),
      });
      const out = `${r.stdout || ''}${r.stderr || ''}`;
      if (!out.includes('PRRADAR_LOADED')) {
        const hint = out.split('\n').filter((l) => /rror|\.mjs/.test(l)).slice(0, 2).join(' | ');
        problems.push(`${relative(root, file)}: does not load in QML ${hint ? `(${hint})` : ''}`);
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return problems;
}

const coreFiles = walk(join(root, 'package/contents/core'), ['.mjs']);
let uiFiles = [];
try { uiFiles = walk(join(root, 'package/contents/ui'), ['.qml', '.js', '.mjs']); } catch { uiFiles = []; }

const problems = staticScan(coreFiles.concat(uiFiles));
if (!process.argv.includes('--static')) problems.push(...qmlLoad(coreFiles));

if (problems.length) {
  console.log(problems.join('\n'));
  console.log(`\n${problems.length} problem(s)`);
  process.exit(1);
}
console.log(`OK: ${coreFiles.length} core modules, ${uiFiles.length} UI files`);
