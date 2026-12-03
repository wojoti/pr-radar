import test from 'node:test';
import assert from 'node:assert/strict';
import { isActive, selectForDetails, chunk, rateMode, backoffMs, nextCycle, shrinkBatch } from '../package/contents/core/scheduler.mjs';
import { CI_VERSION } from '../package/contents/core/github/normalize.mjs';

const NOW = 1_700_000_000_000;
const snap = (over = {}) => ({
  id: 'p', state: 'OPEN', updatedAt: 'u1', headOid: 'h1', mergeable: 'MERGEABLE',
  ci: { state: 'SUCCESS', rollupState: 'SUCCESS', sig: 'c:SUCCESS=3', oid: 'h1', requiredKnown: true, version: CI_VERSION }, queue: null, detailsAt: NOW, ...over,
});
const settings = { intervalFastSec: 60, intervalIdleSec: 180 };
const mid = () => 0.5;

test('isActive', () => {
  assert.equal(isActive(snap()), false);
  assert.equal(isActive(snap({ ci: { state: 'PENDING' } })), true);
  assert.equal(isActive(snap({ ci: { state: 'EXPECTED' } })), true);
  assert.equal(isActive(snap({ mergeable: 'UNKNOWN' })), true);
  assert.equal(isActive(snap({ queue: { state: 'QUEUED', position: 1 } })), true);
  assert.equal(isActive(snap({ state: 'MERGED', ci: { state: 'PENDING' } })), false);
});

const ci = (over) => Object.assign({}, snap().ci, over);

test('selectForDetails', () => {
  const prev = { a: snap(), b: snap(), c: snap(), d: snap(), e: snap(), f: snap(), g: snap({ state: 'MERGED' }) };
  const curr = {
    a: snap(),
    b: snap({ updatedAt: 'u2' }),
    c: snap({ headOid: 'h2' }),
    d: snap({ ci: ci({ rollupState: 'FAILURE' }) }),
    e: snap({ detailsAt: NOW - 16 * 60e3 }),
    f: snap({ detailsAt: null }),
    g: snap({ state: 'MERGED', detailsAt: NOW - 3600e3 }),
    n: snap({ detailsAt: null }),
  };
  assert.deepEqual(selectForDetails(prev, curr, NOW), ['b', 'c', 'd', 'e', 'f', 'n']);
  assert.deepEqual(selectForDetails(prev, { e: curr.e }, NOW, 20 * 60e3), []);
  assert.deepEqual(selectForDetails({}, { x: snap() }, NOW), ['x']);
});

test('selectForDetails: CI signature, rollup state, commit and unknown required state', () => {
  const failing = snap({ ci: ci({ state: 'SUCCESS', rollupState: 'FAILURE', sig: 'c:FAILURE=1,c:SUCCESS=2' }) });
  const prev = { s: failing, r: snap(), o: snap(), u: failing, l: failing, m: snap({ state: 'MERGED' }) };
  const curr = {
    s: snap({ ci: ci({ state: 'SUCCESS', rollupState: 'FAILURE', sig: 'c:FAILURE=2,c:SUCCESS=1' }) }),
    r: snap({ ci: ci({ rollupState: 'PENDING' }) }),
    o: snap({ ci: ci({ oid: 'h2' }) }),
    u: snap({ ci: ci({ state: 'SUCCESS', rollupState: 'FAILURE', sig: 'c:FAILURE=1,c:SUCCESS=2', requiredKnown: false }) }),
    l: snap({ ci: { state: 'FAILURE', oid: 'h1', rollupState: 'FAILURE', sig: 'c:FAILURE=1,c:SUCCESS=2' } }),
    m: snap({ state: 'MERGED', ci: ci({ requiredKnown: false }) }),
  };
  assert.deepEqual(selectForDetails(prev, curr, NOW), ['s', 'r', 'o', 'u', 'l']);
  assert.deepEqual(selectForDetails({ s: failing }, { s: failing }, NOW), [], 'unchanged signature with rollup FAILURE');
  const oldCalc = snap({ ci: ci({ version: undefined }) });
  assert.deepEqual(selectForDetails({ v: oldCalc }, { v: oldCalc }, NOW), ['v'], 'CI computed by an older version is refetched');
});

test('chunk', () => {
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(chunk([], 25), []);
  assert.deepEqual(chunk([1, 2], 0), [[1], [2]]);
});

test('rateMode thresholds', () => {
  assert.equal(rateMode(null), 'normal');
  assert.equal(rateMode({ remaining: 5000, limit: 5000 }), 'normal');
  assert.equal(rateMode({ remaining: 500, limit: 5000 }), 'normal');
  assert.equal(rateMode({ remaining: 499, limit: 5000 }), 'idleOnly');
  assert.equal(rateMode({ remaining: 100, limit: 5000 }), 'idleOnly');
  assert.equal(rateMode({ remaining: 99, limit: 5000 }), 'paused');
  assert.equal(rateMode({ remaining: 0 }), 'paused');
  assert.equal(rateMode({ remaining: 400 }), 'idleOnly');
});

test('backoffMs', () => {
  assert.equal(backoffMs(0), 0);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 20].map(backoffMs), [60e3, 120e3, 240e3, 480e3, 900e3, 900e3, 900e3]);
});

test('shrinkBatch', () => {
  assert.equal(shrinkBatch(25), 12);
  assert.equal(shrinkBatch(10), 5);
  assert.equal(shrinkBatch(5), 5);
  assert.equal(shrinkBatch(2), 5);
});

test('nextCycle: first run is immediate full', () => {
  assert.deepEqual(nextCycle({ lastFullAt: null, now: NOW, snapshots: [], rateLimit: null, failures: 0, settings, random: mid }), { kind: 'full', delayMs: 0 });
});

test('nextCycle: idle waits for the full interval, with jitter bounds', () => {
  const args = { lastFullAt: NOW, now: NOW, snapshots: [snap()], rateLimit: null, failures: 0, settings };
  assert.deepEqual(nextCycle({ ...args, random: mid }), { kind: 'full', delayMs: 180e3 });
  assert.equal(nextCycle({ ...args, random: () => 0 }).delayMs, 162e3);
  assert.equal(nextCycle({ ...args, random: () => 1 }).delayMs, 198e3);
});

test('nextCycle: fast cycle when active PRs exist', () => {
  const args = { lastFullAt: NOW, now: NOW + 10e3, snapshots: { a: snap({ ci: { state: 'PENDING' } }) }, rateLimit: null, failures: 0, settings, random: mid };
  assert.deepEqual(nextCycle(args), { kind: 'fast', delayMs: 60e3 });
  assert.deepEqual(nextCycle({ ...args, now: NOW + 150e3 }), { kind: 'full', delayMs: 30e3 });
  assert.equal(nextCycle({ ...args, random: () => 1 }).delayMs, 66e3);
});

test('nextCycle: rate limit modes', () => {
  const base = { lastFullAt: NOW, now: NOW + 10e3, snapshots: [snap({ ci: { state: 'PENDING' } })], failures: 0, settings, random: mid };
  assert.equal(nextCycle({ ...base, rateLimit: { remaining: 300, limit: 5000 } }).kind, 'full');
  const resetAt = new Date(NOW + 600e3).toISOString();
  assert.deepEqual(nextCycle({ ...base, rateLimit: { remaining: 10, limit: 5000, resetAt } }), { kind: 'full', delayMs: 590e3 });
});

test('nextCycle: failures use backoff', () => {
  const base = { lastFullAt: NOW, now: NOW, snapshots: [], rateLimit: null, settings, random: mid };
  assert.deepEqual(nextCycle({ ...base, failures: 1 }), { kind: 'full', delayMs: 60e3 });
  assert.deepEqual(nextCycle({ ...base, failures: 3 }), { kind: 'full', delayMs: 240e3 });
  assert.deepEqual(nextCycle({ ...base, failures: 9 }), { kind: 'full', delayMs: 900e3 });
});
