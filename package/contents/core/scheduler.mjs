import { ciCurrent } from './github/normalize.mjs';
const MIN = 60e3;
const ACTIVE_CI = new Set(['PENDING', 'EXPECTED']);
const DEFAULT_LIMIT = 5000;
const JITTER = 0.1;

export function isActive(snapshot) {
  if (snapshot?.state !== 'OPEN') return false;
  return ACTIVE_CI.has(snapshot.ci?.state) || snapshot.mergeable === 'UNKNOWN' || Boolean(snapshot.queue);
}

function ciChanged(prev, curr) {
  const a = prev.ci ?? {};
  const b = curr.ci ?? {};
  return ['state', 'rollupState', 'sig', 'oid'].some((key) => (a[key] ?? null) !== (b[key] ?? null));
}

export function selectForDetails(prevById = {}, currById = {}, now, maxAgeMs = 15 * MIN) {
  const ids = [];
  for (const [id, curr] of Object.entries(currById)) {
    const prev = prevById[id];
    const changed =
      !prev ||
      prev.updatedAt !== curr.updatedAt ||
      prev.headOid !== curr.headOid ||
      ciChanged(prev, curr) ||
      prev.state !== curr.state;
    const missing = curr.detailsAt === null || curr.detailsAt === undefined;
    const stale = curr.state === 'OPEN' && !missing && now - curr.detailsAt > maxAgeMs;
    const ciUnknown = curr.state === 'OPEN' && !ciCurrent(curr.ci);
    if (changed || missing || stale || ciUnknown) ids.push(id);
  }
  return ids;
}

export function chunk(ids, size) {
  const n = Math.max(1, Math.floor(size));
  const out = [];
  for (let i = 0; i < ids.length; i += n) out.push(ids.slice(i, i + n));
  return out;
}

export function rateMode(rateLimit) {
  if (!rateLimit || typeof rateLimit.remaining !== 'number') return 'normal';
  const ratio = rateLimit.remaining / (rateLimit.limit || DEFAULT_LIMIT);
  if (ratio < 0.02) return 'paused';
  if (ratio < 0.1) return 'idleOnly';
  return 'normal';
}

export function backoffMs(failures) {
  if (!(failures > 0)) return 0;
  return Math.min(MIN * 2 ** (failures - 1), 15 * MIN);
}

const jitter = (ms, random) => Math.round(ms * (1 + (random() * 2 - 1) * JITTER));

export function nextCycle({ lastFullAt, now, snapshots, rateLimit, failures = 0, settings, random }) {
  const fastMs = settings.intervalFastSec * 1000;
  const idleMs = settings.intervalIdleSec * 1000;
  const mode = rateMode(rateLimit);

  if (mode === 'paused') {
    const resetAt = Date.parse(rateLimit?.resetAt ?? '');
    const wait = Number.isFinite(resetAt) ? Math.max(resetAt - now, 0) : idleMs;
    return { kind: 'full', delayMs: Math.max(wait, backoffMs(failures)) };
  }
  if (failures > 0) return { kind: 'full', delayMs: jitter(backoffMs(failures), random) };

  const list = Array.isArray(snapshots) ? snapshots : Object.values(snapshots ?? {});
  const fullDelay = lastFullAt === null || lastFullAt === undefined ? 0 : Math.max(lastFullAt + idleMs - now, 0);
  const fastAllowed = mode === 'normal' && list.some(isActive);
  if (fastAllowed && fastMs < fullDelay) return { kind: 'fast', delayMs: jitter(fastMs, random) };
  return { kind: 'full', delayMs: jitter(fullDelay, random) };
}

export function shrinkBatch(size) {
  return Math.max(5, Math.floor(size / 2));
}
