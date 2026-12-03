import { evaluate } from '../dsl/index.mjs';
import { isWithinFinished } from './view.mjs';

export const GRACE_FULL_CYCLES = 3;

export function toSets(membership) {
  const out = {};
  for (const watchId of Object.keys(membership || {})) out[watchId] = new Set(Object.keys(membership[watchId] || {}));
  return out;
}

function nextCandidates({ prevCand, prevMem, result, snapshots, now, finishedHours }) {
  const next = {};
  if (!result) {
    for (const id of Object.keys(prevCand)) {
      const pr = snapshots[id];
      if (pr && pr.state !== 'OPEN' && !isWithinFinished(pr, now, finishedHours)) continue;
      next[id] = prevCand[id];
    }
    return next;
  }
  const found = new Set(result.ids);
  for (const id of result.ids) {
    const since = prevCand[id]?.since ?? prevMem[id]?.since ?? now;
    next[id] = { since, missed: 0, found: true };
  }
  for (const id of Object.keys(prevCand)) {
    if (found.has(id)) continue;
    const pr = snapshots[id];
    if (!pr) continue;
    const entry = prevCand[id];
    if (pr.state !== 'OPEN') {
      if (prevMem[id] && isWithinFinished(pr, now, finishedHours)) next[id] = { since: entry.since ?? now, missed: entry.missed || 0 };
      continue;
    }
    const missed = (entry.missed || 0) + 1;
    if (missed <= GRACE_FULL_CYCLES) next[id] = { since: entry.since ?? now, missed };
  }
  return next;
}

function passesLocal(compiled, pr, ctx) {
  if (!compiled?.local) return true;
  return evaluate(compiled.local, pr, ctx);
}

export function computeMembership({
  watches,
  compiled,
  results,
  candidates,
  membership,
  snapshots,
  ctx,
  now,
  finishedHours,
}) {
  const nextCand = {};
  const nextMem = {};
  for (const w of watches) {
    const c = compiled[w.id];
    if (!c || !c.ok) {
      nextCand[w.id] = {};
      nextMem[w.id] = {};
      continue;
    }
    const prevCand = (candidates && candidates[w.id]) || {};
    const prevMem = (membership && membership[w.id]) || {};
    const cand = nextCandidates({
      prevCand,
      prevMem,
      result: results ? results[w.id] : null,
      snapshots,
      now,
      finishedHours,
    });
    const members = {};
    for (const id of Object.keys(cand)) {
      const pr = snapshots[id];
      const entry = { since: cand[id].since, missed: cand[id].missed || 0 };
      if (!pr) {
        if (prevMem[id]) members[id] = entry;
        continue;
      }
      if (pr.state !== 'OPEN' && !cand[id].found) {
        if (prevMem[id]) members[id] = entry;
        continue;
      }
      if (c.needs?.details && pr.detailsAt == null) {
        if (prevMem[id]) members[id] = entry;
        continue;
      }
      if (passesLocal(c, pr, ctx)) members[id] = entry;
    }
    const plain = {};
    for (const id of Object.keys(cand)) plain[id] = { since: cand[id].since, missed: cand[id].missed || 0 };
    nextCand[w.id] = plain;
    nextMem[w.id] = members;
  }
  return { candidates: nextCand, membership: nextMem };
}
