import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const QML_BIN = process.env.QML_BIN || '/usr/lib/qt6/bin/qml';
const contents = join(root, 'package/contents');

const FAKE_GH = String.raw`
export const registry = { notifier: null, sounds: null, opener: null };
export const state = { calls: [], prs: [] };

export function reset() {
  state.calls = [];
  state.prs = [];
}

export function add(o) {
  const n = state.prs.length + 1;
  const pr = Object.assign({
    id: 'PR_api_' + n, number: n, repo: 'acme/api', title: 'Change ' + n, author: 'me', state: 'OPEN', isDraft: false,
    updatedAt: '2026-12-02T08:00:00Z', headOid: 'oid' + n, mergeable: 'MERGEABLE', reviewDecision: null, ci: 'SUCCESS',
    failing: [], reviews: []
  }, o || {});
  state.prs.push(pr);
  return pr;
}

export function update(id, patch) {
  const pr = state.prs.find((p) => p.id === id);
  const at = Date.parse(pr.updatedAt) + 60000;
  Object.assign(pr, { updatedAt: new Date(at).toISOString() }, patch);
}

export const count = (name) => state.calls.filter((c) => c === name).length;

const rate = { cost: 1, remaining: 4900, resetAt: '2099-01-01T00:00:00Z', limit: 5000 };
const ok = (data) => ({ kind: 'ok', data: Object.assign({ rateLimit: rate }, data), errors: [], rateLimit: rate, retryAfterSec: null, status: 200 });

function statusNode(pr) {
  return {
    id: pr.id, number: pr.number, title: pr.title, url: 'https://github.com/' + pr.repo + '/pull/' + pr.number, state: pr.state,
    isDraft: pr.isDraft, createdAt: '2026-12-01T08:00:00Z', updatedAt: pr.updatedAt, mergedAt: null, closedAt: null, mergedBy: null,
    author: { login: pr.author }, repository: { nameWithOwner: pr.repo }, baseRefName: 'main', headRefName: 'feature-' + pr.number,
    headRefOid: pr.headOid, mergeable: pr.mergeable, reviewDecision: pr.reviewDecision,
    commits: { nodes: [{ commit: { oid: pr.headOid, statusCheckRollup: { state: pr.ci, contexts: counts(pr) } } }] }, mergeQueueEntry: null
  };
}

function counts(pr) {
  const runs = [{ state: 'SUCCESS', count: 2 }];
  if (pr.failing.length) runs.push({ state: 'FAILURE', count: pr.failing.length });
  return { checkRunCountsByState: runs, statusContextCountsByState: [] };
}

function contextNodes(pr) {
  const nodes = [
    { __typename: 'CheckRun', name: 'unit', status: 'COMPLETED', conclusion: 'SUCCESS', detailsUrl: null, isRequired: true },
    { __typename: 'CheckRun', name: 'style', status: pr.ci === 'PENDING' ? 'IN_PROGRESS' : 'COMPLETED', conclusion: pr.ci === 'PENDING' ? null : 'SUCCESS', detailsUrl: null, isRequired: true }
  ];
  return nodes.concat(pr.failing.map((name) => ({ __typename: 'CheckRun', name: name, status: 'COMPLETED', conclusion: 'FAILURE', detailsUrl: null, isRequired: true })));
}

function detailsNode(pr) {
  return {
    id: pr.id, mergeStateStatus: 'CLEAN', labels: { nodes: [] }, reviewRequests: { nodes: [] },
    latestOpinionatedReviews: { nodes: pr.reviews.map((r) => ({ id: r.id, state: r.state, submittedAt: pr.updatedAt, author: { login: r.author } })) },
    reviewThreads: { totalCount: 0, nodes: [] }, comments: { nodes: [] },
    commits: { nodes: [{ commit: { oid: pr.headOid, statusCheckRollup: { state: pr.ci, contexts: Object.assign(counts(pr), { nodes: contextNodes(pr) }) } } }] }
  };
}

export function request(query, variables) {
  const name = /query (\w+)/.exec(query)[1];
  state.calls.push(name);
  if (name === 'Viewer') return Promise.resolve(ok({ viewer: { login: 'me' } }));
  if (name === 'Discover') {
    const open = state.prs.filter((p) => p.state === 'OPEN');
    return Promise.resolve(ok({ search: { issueCount: open.length, nodes: open.map((p) => ({ id: p.id, updatedAt: p.updatedAt })) } }));
  }
  const ids = name === 'Details' ? Object.keys(variables).sort().map((k) => variables[k]) : variables.ids;
  const nodes = ids.map((id) => {
    const pr = state.prs.find((p) => p.id === id);
    if (!pr) return null;
    if (name === 'Status') return statusNode(pr);
    if (name === 'Details') return detailsNode(pr);
    return { id: pr.id, mergeStateStatus: 'CLEAN' };
  });
  if (name === 'Details') {
    const data = {};
    nodes.forEach((node, i) => { data['p' + i] = node; });
    return Promise.resolve(ok(data));
  }
  return Promise.resolve(ok({ nodes: nodes }));
}
`;

const STUBS = {
  'ui/services/GhAuth.qml': `import QtQuick
QtObject { property string ghPath: "gh" }
`,
  'ui/services/GithubClient.qml': `import QtQuick
import "fakegh.mjs" as Fake
QtObject {
    property QtObject auth
    function requestAsync(query, variables) { return Fake.request(query, variables); }
}
`,
  'ui/services/Notifier.qml': `import QtQuick
import "fakegh.mjs" as Fake
QtObject {
    id: n
    property var shown: []
    signal activated(string prId, string eventId, string action)
    function show(popup) { shown = shown.concat([popup]); return null; }
    Component.onCompleted: Fake.registry.notifier = n
}
`,
  'ui/services/Sounds.qml': `import QtQuick
import "fakegh.mjs" as Fake
QtObject {
    id: s
    property real volume: 0.7
    property var played: []
    function play(id) { played = played.concat([id]); return true; }
    Component.onCompleted: Fake.registry.sounds = s
}
`,
  'ui/services/Dnd.qml': `import QtQuick
QtObject { property bool inhibited: false; property bool soundsInhibited: false }
`,
  'ui/services/UrlOpener.qml': `import QtQuick
import "fakegh.mjs" as Fake
QtObject {
    id: o
    property var opened: []
    function open(url) { opened = opened.concat([url]); return true; }
    function openInBackground(url) { opened = opened.concat([url]); return true; }
    Component.onCompleted: Fake.registry.opener = o
}
`,
  'ui/CompactRepresentation.qml': `import QtQuick
Item { property var viewModel; property bool pulse; property var actions }
`,
  'ui/FullRepresentation.qml': `import QtQuick
Item { property var viewModel; property var actions }
`,
  'imports/org/kde/plasma/plasmoid/qmldir': `module org.kde.plasma.plasmoid
PlasmoidItem 1.0 PlasmoidItem.qml
singleton Plasmoid 1.0 Plasmoid.qml
`,
  'imports/org/kde/plasma/plasmoid/PlasmoidItem.qml': `import QtQuick
Item {
    property Component compactRepresentation
    property Component fullRepresentation
    property bool expanded: false
    property string toolTipMainText
    property string toolTipSubText
}
`,
  'imports/org/kde/plasma/plasmoid/Plasmoid.qml': `pragma Singleton
import QtQuick
QtObject {
    property var triggered: []
    property int containmentDisplayHints: 0
    readonly property QtObject configuration: QtObject {
        signal valueChanged(string key, var value)
        property int intervalFastSec: 60
        property int intervalIdleSec: 180
        property string ghPath: "gh"
        property string defaultOwner: ""
        property int resultLimit: 50
        property int finishedHours: 24
        property bool draftsInBadge: false
        property bool draftsCollapsed: true
        property string watchesJson: '[{"id":"mine","name":"My PRs","query":"mine","profile":"p-mine","inBadge":true,"enabled":true}]'
        property string profilesJson: ""
        property string aliasesJson: "{}"
        property int soundVolume: 70
        property int soundMinGapSec: 0
        property bool soundsInDnd: false
        property bool blinkInDnd: true
        property bool startupSummarySound: false
        property int coalesceThreshold: 5
        property bool absenceSummary: true
        property string errorChannelsJson: '{"blink":"off","popup":"persistent","sound":"builtin:error"}'
        property var ignoredAuthors: []
    }
    function internalAction(name) { return null; }
}
`,
};

const HARNESS = String.raw`import QtQuick
import org.kde.plasma.plasmoid
import org.kde.plasma.core as PlasmaCore
import "ui/services"
import "ui/services/fakegh.mjs" as Fake

Item {
    id: h

    property var main: null
    property var compact: null
    property int failures: 0
    property int stepIndex: 0
    property double stepStarted: 0
    property var steps: []
    property var shared: ({})
    property var transitions: []

    readonly property int cycleMs: main && main.pulseCycleMs > 0 ? main.pulseCycleMs : 2000

    Store { id: cleaner; databaseName: "prradar-main-harness" }
    TextEdit { id: pasteTarget; visible: false }

    function check(label, condition) {
        if (!condition)
            failures += 1;
        console.info(condition ? "PASS" : "FAIL", label);
    }

    function vm() { return main.viewModel; }
    function rows() { return vm().sections.length ? vm().sections[0].rows : []; }
    function notifier() { return Fake.registry.notifier; }
    function sounds() { return Fake.registry.sounds; }
    function lastAttention() {
        for (let i = transitions.length - 1; i >= 0; i--) {
            if (transitions[i].status === 3)
                return transitions[i].at;
        }
        return 0;
    }
    function attentionCount() { return transitions.filter(t => t.status === 3).length; }

    Connections {
        target: h.main
        function onHarnessStatusChanged() { h.transitions = h.transitions.concat([{ status: h.main.harnessStatus, at: Date.now() }]); }
    }

    Component.onCompleted: {
        cleaner.reset();
        Fake.reset();
        h.shared.a = Fake.add({ ci: "PENDING" });
        h.shared.b = Fake.add({ reviews: [{ id: "R1", author: "alice", state: "APPROVED" }] });
        const component = Qt.createComponent(Qt.resolvedUrl("ui/main.qml"));
        if (component.status !== Component.Ready) {
            console.info("FAIL load main.qml", component.errorString());
            console.info("DONE failures: 1");
            Qt.exit(1);
            return;
        }
        main = component.createObject(h);
        compact = main.compactRepresentation.createObject(h);
        steps = [
            {
                wait: () => vm().status.lastSync !== null && !vm().status.refreshing,
                run: () => {
                    check("first cycle lists both PRs", rows().length === 2);
                    check("baseline sends no popups", notifier().shown.length === 0);
                    check("baseline plays no sound", sounds().played.length === 0);
                    check("baseline does not blink", vm().blink.mode === "none" && h.attentionCount() === 0);
                    check("tooltip from view model", main.toolTipMainText === "PR Radar" && main.toolTipSubText.indexOf("0 need action") === 0);
                    check("tray status active", main.harnessStatus === 2);
                    check("requests went through the engine", Fake.count("Viewer") === 1 && Fake.count("Discover") === 1 && Fake.count("Details") === 1);
                    check("short window is 1.1 pulse cycles", main.blinkShortMs === Math.round(h.cycleMs * 1.1));
                    check("engine gets the window from main.qml", main._private.engine.config().settings.blinkShortMs === main.blinkShortMs);
                    check("not in the tray by default", main.inTray === false);
                    Fake.update(h.shared.a.id, { ci: "FAILURE", failing: ["build"] });
                    main.refresh();
                    main.refresh();
                }
            },
            {
                wait: () => notifier().shown.length >= 1 && !vm().status.refreshing,
                run: () => {
                    const popup = notifier().shown[0];
                    check("ciFailed popup dispatched", popup.eventId === "ciFailed" && popup.persistent === true);
                    check("ci-failed sound dispatched", sounds().played.length === 1 && sounds().played[0] === "builtin:ci-failed");
                    check("short blink for the failed PR", vm().blink.mode === "short" && main.blinkPrIds.length === 1 && main.blinkPrIds[0] === h.shared.a.id);
                    check("tray status needs attention", main.harnessStatus === 3 && h.attentionCount() === 1);
                    check("compact pulses outside the tray", h.compact.pulse === true);
                    check("queued refresh ran after the first one", Fake.count("Discover") === 3);
                    check("row marked as new", rows()[0].unseen.length === 1);
                }
            },
            {
                wait: () => main.harnessStatus !== 3,
                run: () => {
                    const elapsed = Date.now() - h.lastAttention();
                    console.info("INFO pulse cycle", h.cycleMs, "ms, window", main.blinkShortMs, "ms, needs attention for", elapsed, "ms");
                    check("needs attention for about 1.1 pulse cycles", elapsed >= main.blinkShortMs - 20 && elapsed <= main.blinkShortMs + 500);
                    check("back to active with a PR needing action", main.harnessStatus === 2 && vm().badge.count === 1 && vm().blink.mode === "none");
                    check("compact pulse stops with the window", h.compact.pulse === false);
                    h.shared.mark = Date.now();
                }
            },
            {
                wait: () => Date.now() - h.shared.mark > h.cycleMs,
                run: () => {
                    check("stays active without new events", main.harnessStatus === 2 && vm().badge.count > 0 && h.attentionCount() === 1);
                    h.shared.discovers = Fake.count("Discover");
                    h.shared.popups = notifier().shown.length;
                    main.refresh();
                }
            },
            {
                wait: () => Fake.count("Discover") > h.shared.discovers && !vm().status.refreshing,
                run: () => {
                    check("a poll without changes does not blink", main.harnessStatus === 2 && h.attentionCount() === 1 && notifier().shown.length === h.shared.popups);
                    main.expanded = true;
                    check("new markers stay while open", rows()[0].unseen.length === 1);
                    main.expanded = false;
                    check("closing the popup clears new markers", rows()[0].unseen.length === 0);
                    main.setMuted(h.shared.a.id, true);
                    check("setMuted", rows()[0].muted === true);
                    notifier().activated(h.shared.b.id, "ciFailed", "mutePr");
                    check("notification action mutes the PR", rows().filter(r => r.prId === h.shared.b.id)[0].muted === true);
                    main.setMuted(h.shared.a.id, false);
                    main.hidePr(h.shared.b.id);
                    check("hidePr", rows().length === 1);
                    main.copyText("pr-radar-copy-check");
                    pasteTarget.paste();
                    check("copyText reaches the clipboard", pasteTarget.text === "pr-radar-copy-check");
                    main.openUrlInBackground("https://github.com/acme/api/pull/1");
                    check("openUrlInBackground goes through the background opener", Fake.registry.opener.opened.length === 1 && Fake.registry.opener.opened[0] === "https://github.com/acme/api/pull/1");
                    main.openUrl("https://github.com/acme/api/pull/2");
                    check("openUrl goes through the opener", Fake.registry.opener.opened.length === 2 && Fake.registry.opener.opened[1] === "https://github.com/acme/api/pull/2");
                    const signals = main.testSignal("p-mine", "approved");
                    check("testSignal dispatches a popup", notifier().shown.length === h.shared.popups + 1 && notifier().shown[notifier().shown.length - 1].eventId === "approved" && signals.blink.mode === "short");
                    check("testSignal plays the profile sound", sounds().played[sounds().played.length - 1] === "builtin:approved");
                    check("short blink running", main.blinking && main.harnessStatus === 3);
                    h.shared.first = Date.now();
                }
            },
            {
                wait: () => Date.now() - h.shared.first > main.blinkShortMs * 0.6,
                run: () => {
                    check("still blinking before the window ends", main.harnessStatus === 3);
                    main.testSignal("p-mine", "comment");
                    h.shared.second = Date.now();
                }
            },
            {
                wait: () => main.harnessStatus !== 3,
                run: () => {
                    const now = Date.now();
                    check("a new event restarts the window", now - h.shared.second >= main.blinkShortMs - 20 && now - h.shared.first > main.blinkShortMs * 1.5);
                    check("restart keeps one attention period", h.attentionCount() === 2);
                    Plasmoid.containmentDisplayHints = PlasmaCore.Types.ContainmentDrawsPlasmoidHeading;
                    check("tray placement detected", main.inTray === true);
                    main.testSignal("p-mine", "approved");
                    check("in the tray only the status signals the blink", main.harnessStatus === 3 && main.blinking && h.compact.pulse === false);
                    main.expanded = true;
                    main.expanded = false;
                    check("opening the popup ends a short blink", main.harnessStatus === 2 && vm().blink.mode === "none");
                    Plasmoid.containmentDisplayHints = 0;
                    const profiles = [{ id: "p-mine", name: "My PRs", events: { approved: { blink: "untilSeen", popup: "off", sound: null } } }, { id: "p-others", name: "Others", events: {} }];
                    Plasmoid.configuration.profilesJson = JSON.stringify(profiles);
                    Plasmoid.configuration.valueChanged("profilesJson", Plasmoid.configuration.profilesJson);
                    h.shared.configuredAt = Date.now();
                }
            },
            {
                wait: () => Date.now() - h.shared.configuredAt > 500,
                run: () => {
                    const signals = main.testSignal("p-mine", "approved");
                    check("untilSeen stays selectable in a profile", signals.blink.mode === "untilSeen" && main.harnessStatus === 3 && h.compact.pulse === true);
                    h.shared.untilSeenAt = Date.now();
                }
            },
            {
                wait: () => Date.now() - h.shared.untilSeenAt > main.blinkShortMs + 300,
                run: () => {
                    check("untilSeen keeps needing attention", main.harnessStatus === 3 && vm().blink.mode === "untilSeen");
                    main.expanded = true;
                    check("opening the popup stops the untilSeen blink", vm().blink.mode === "none" && main.harnessStatus === 2 && h.compact.pulse === false);
                    main.expanded = false;
                    Plasmoid.configuration.watchesJson = "[]";
                    Plasmoid.configuration.valueChanged("watchesJson", "[]");
                }
            },
            {
                wait: () => vm().sections.length === 0 && !vm().status.refreshing && Fake.count("Viewer") >= 1,
                run: () => {
                    check("config change re-configures the engine", main.toolTipSubText.indexOf("No watches") === 0);
                    check("tray status passive without watches", main.harnessStatus === 1);
                }
            }
        ];
        stepStarted = Date.now();
        driver.start();
    }

    Timer {
        id: driver
        interval: 50
        repeat: true
        onTriggered: {
            const step = h.steps[h.stepIndex];
            let ready = false;
            try {
                ready = step.wait();
            } catch (e) {
                ready = false;
            }
            if (!ready) {
                if (Date.now() - h.stepStarted > 8000) {
                    h.check("step " + h.stepIndex + " reached in time", false);
                    stop();
                    console.info("DONE failures:", h.failures);
                    Qt.exit(1);
                }
                return;
            }
            try {
                step.run();
            } catch (e) {
                h.check("step " + h.stepIndex + " ran without exception: " + e, false);
            }
            h.stepIndex += 1;
            h.stepStarted = Date.now();
            if (h.stepIndex >= h.steps.length) {
                stop();
                console.info("DONE failures:", h.failures);
                Qt.exit(h.failures ? 1 : 0);
            }
        }
    }
}
`;

function buildTree(dir) {
  const write = (rel, text) => {
    const file = join(dir, rel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  symlinkSync(join(contents, 'core'), join(dir, 'core'));
  const main = readFileSync(join(contents, 'ui/main.qml'), 'utf8');
  assert.match(main, /\n {4}Plasmoid\.status:/);
  write('ui/main.qml', main.replace(/\n {4}Plasmoid\.status:/, '\n    property int harnessStatus:'));
  const store = readFileSync(join(contents, 'ui/services/Store.qml'), 'utf8');
  write('ui/services/Store.qml', store.replace('property string databaseName: "prradar"', 'property string databaseName: "prradar-main-harness"'));
  write('ui/services/fakegh.mjs', FAKE_GH);
  for (const rel of Object.keys(STUBS)) write(rel, STUBS[rel]);
  write('harness.qml', HARNESS);
}

test('main.qml wiring in an offscreen harness with stubbed Plasma, network, popups and sounds', { skip: !existsSync(QML_BIN) }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'prradar-main-'));
  try {
    buildTree(dir);
    const r = spawnSync(QML_BIN, ['-I', join(dir, 'imports'), join(dir, 'harness.qml')], {
      encoding: 'utf8',
      timeout: 60000,
      env: Object.assign({}, process.env, { QT_QPA_PLATFORM: 'offscreen', QT_FORCE_STDERR_LOGGING: '1' }),
    });
    const out = `${r.stdout || ''}${r.stderr || ''}`;
    const lines = out.split('\n').filter((l) => /PASS|FAIL|DONE|INFO|Error|error:|TypeError|ReferenceError|main\.qml/.test(l));
    const failed = lines.filter((l) => /FAIL|TypeError|ReferenceError/.test(l));
    if (process.env.PRRADAR_HARNESS_VERBOSE) console.log(lines.join('\n'));
    assert.ok(out.includes('DONE failures: 0'), lines.join('\n'));
    assert.deepEqual(failed, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
