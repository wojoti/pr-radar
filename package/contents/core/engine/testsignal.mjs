import { resolveSignals } from '../events/channels.mjs';
import { EVENT_TYPES } from '../events/presets.mjs';

export const TEST_PR_ID = 'test:sample';
export const TEST_WATCH_ID = 'test:watch';

export function sampleSnapshot(now) {
  const iso = new Date(now).toISOString();
  return {
    id: TEST_PR_ID,
    repo: 'acme/sample',
    number: 1,
    title: 'Sample pull request',
    url: '',
    author: 'alice',
    state: 'OPEN',
    isDraft: false,
    createdAt: iso,
    updatedAt: iso,
    mergedAt: null,
    closedAt: null,
    mergedBy: null,
    base: 'main',
    head: 'feature/sample',
    headOid: 'sample',
    mergeable: 'MERGEABLE',
    lastKnownMergeable: 'MERGEABLE',
    mergeState: null,
    mergeStateAt: null,
    reviewDecision: null,
    ci: {
      state: 'SUCCESS',
      rollupState: 'SUCCESS',
      sig: null,
      oid: 'sample',
      counts: null,
      failing: [],
      optionalFailing: [],
      requiredCount: 1,
      requiredKnown: true,
    },
    reviews: [],
    requested: [],
    threads: { total: 0, items: [] },
    comments: [],
    labels: [],
    queue: null,
    fetchedAt: now,
    detailsAt: now,
  };
}

export function sampleEvent(eventId) {
  const data = {
    ciFailed: { failing: ['build', 'lint'] },
    approved: { login: 'alice', decisionApproved: true },
    changesRequested: { login: 'bob' },
    comment: { authors: ['alice', 'bob'], count: 2, url: null },
    merged: { by: 'alice' },
    newPr: { watchId: TEST_WATCH_ID },
  };
  return { type: eventId, prId: eventId === 'error' ? null : TEST_PR_ID, data: data[eventId] ?? {} };
}

const strip = (popup) =>
  Object.assign({}, popup, { prId: null, url: null, checksUrl: null, actions: [] });

export function buildTestSignals({ profile, eventId, settings, now, ctx }) {
  const empty = { popups: [], sound: null, soundAt: null, blink: { mode: 'none', prIds: [] }, unseen: {} };
  const isError = eventId === 'error';
  if (!isError && (EVENT_TYPES.indexOf(eventId) < 0 || !profile)) return empty;
  const at = typeof now === 'number' ? now : Date.now();
  const watch = { id: TEST_WATCH_ID, name: 'Test', profile: profile ? profile.id : '', inBadge: false, enabled: true };
  const members = { [TEST_WATCH_ID]: new Set([TEST_PR_ID]) };
  const signals = resolveSignals({
    events: [sampleEvent(eventId)],
    snapshots: { [TEST_PR_ID]: sampleSnapshot(at) },
    watches: [watch],
    profiles: profile ? { [profile.id]: profile } : {},
    membershipPrev: members,
    membershipCurr: members,
    muted: new Set(),
    settings: Object.assign({}, settings || {}, { soundMinGapSec: 0 }),
    dnd: { inhibited: false, soundsInhibited: false },
    lastSoundAt: null,
    now: at,
    startupSummary: false,
    startedAt: null,
    ctx: Object.assign({ viewer: 'me', ignoredAuthors: [], defaultOwner: '', aliases: {} }, ctx || {}, { now: at }),
  });
  return {
    popups: signals.popups.map(strip),
    sound: signals.sound,
    soundAt: signals.soundAt,
    blink: { mode: signals.blink.mode, prIds: [] },
    unseen: {},
  };
}
