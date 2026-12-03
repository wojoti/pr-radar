import QtQuick
import QtQuick.Controls as QQC2
import org.kde.kirigami as Kirigami

import "../../package/contents/ui"

QQC2.ApplicationWindow {
    id: root

    readonly property var args: Qt.application.arguments
    readonly property int sep: args.indexOf("--")
    readonly property string outDir: sep >= 0 && args.length > sep + 1 ? args[sep + 1] : ""
    readonly property string theme: sep >= 0 && args.length > sep + 2 ? args[sep + 2] : "dark"

    readonly property var watches: [
        { id: "mine", name: "My PRs", query: "mine", profile: "p-mine", inBadge: true, enabled: true },
        { id: "reviews", name: "Review requests", query: "review-requested:@me -is:draft", profile: "p-others", inBadge: true, enabled: true },
        { id: "team", name: "Team, waiting for review", query: "$team -author:@me ci:passing review:required", profile: "p-others", inBadge: false, enabled: true }
    ]
    readonly property var prs: [
        { author: "alice", repo: "acme/web-app", number: 1312, title: "Show unsaved changes in the tab title", ci: "SUCCESS", review: "REVIEW_REQUIRED" },
        { author: "bob", repo: "acme/api", number: 485, title: "Rate-limit password reset requests", ci: "SUCCESS", review: "APPROVED" },
        { author: "carol", repo: "acme/design-system", number: 81, title: "Add a compact density to tables", ci: "SUCCESS", review: "REVIEW_REQUIRED" },
        { author: "bob", repo: "acme/web-app", number: 1309, title: "Drop support for legacy browsers", ci: "FAILURE", review: "REVIEW_REQUIRED" },
        { author: "alice", repo: "acme/mobile", number: 207, title: "Share sheet for exported reports", ci: "SUCCESS", review: "REVIEW_REQUIRED" }
    ]

    property var page: null
    property var steps: []
    property int requests: 0

    width: Kirigami.Units.gridUnit * 52
    height: Kirigami.Units.gridUnit * 70
    visible: true

    function find(item, name) {
        if (!item)
            return null;
        if (item.objectName === name)
            return item;
        const kids = item.children || [];
        for (let i = 0; i < kids.length; i++) {
            const hit = find(kids[i], name);
            if (hit)
                return hit;
        }
        return null;
    }

    function collect(item, pred, out) {
        out = out || [];
        if (!item)
            return out;
        if (pred(item))
            out.push(item);
        const kids = item.children || [];
        for (let i = 0; i < kids.length; i++)
            collect(kids[i], pred, out);
        return out;
    }

    function fitHeight(item) {
        const flick = collect(item, x => x.contentY !== undefined && x.flick !== undefined && x.contentItem !== undefined)[0];
        if (!flick)
            return item.height;
        return Math.ceil(item.height - flick.height + flick.contentHeight + Kirigami.Units.largeSpacing);
    }

    function statusNode(id) {
        const i = Number(id.slice(3));
        const p = prs[i];
        return {
            id: id,
            number: p.number,
            title: p.title,
            url: "https://github.com/" + p.repo + "/pull/" + p.number,
            state: "OPEN",
            isDraft: false,
            createdAt: "2026-12-01T10:00:00Z",
            updatedAt: "2026-12-02T10:00:00Z",
            author: { login: p.author },
            repository: { nameWithOwner: p.repo },
            baseRefName: "main",
            headRefName: "feature-" + i,
            headRefOid: "oid" + i,
            mergeable: "MERGEABLE",
            reviewDecision: p.review,
            commits: { nodes: [{ commit: { oid: "oid" + i, statusCheckRollup: { state: p.ci } } }] }
        };
    }

    function detailsNode(id) {
        const i = Number(id.slice(3));
        const p = prs[i];
        const conclusion = p.ci === "SUCCESS" ? "SUCCESS" : "FAILURE";
        return {
            id: id, mergeStateStatus: "CLEAN", labels: { nodes: [] }, reviewThreads: { totalCount: 0, nodes: [] }, comments: { nodes: [] },
            latestOpinionatedReviews: { nodes: [] }, reviewRequests: { nodes: [] },
            commits: { nodes: [{ commit: { oid: "oid" + i, statusCheckRollup: { state: p.ci, contexts: {
                checkRunCountsByState: [{ state: conclusion, count: 1 }], statusContextCountsByState: [],
                nodes: [{ __typename: "CheckRun", name: "build", status: "COMPLETED", conclusion: conclusion, detailsUrl: null, isRequired: true }]
            } } } }] }
        };
    }

    function fakeResponse(query, variables) {
        requests += 1;
        const rate = { cost: 1, remaining: 4990 - requests, limit: 5000, resetAt: "2026-12-03T13:00:00Z" };
        if (query.indexOf("query Discover") === 0) {
            const ids = prs.map((p, i) => ({ id: "PR_" + i, updatedAt: "2026-12-02T10:00:00Z" }));
            return { kind: "ok", status: 200, data: { search: { issueCount: ids.length, nodes: ids } }, errors: [], rateLimit: rate };
        }
        if (query.indexOf("query Viewer") === 0)
            return { kind: "ok", status: 200, data: { viewer: { login: "me" } }, errors: [], rateLimit: rate };
        if (query.indexOf("query Status") === 0)
            return { kind: "ok", status: 200, data: { nodes: variables.ids.map(id => statusNode(id)) }, errors: [], rateLimit: rate };
        if (query.indexOf("query Details") === 0) {
            const data = {};
            Object.keys(variables).forEach(key => {
                data["p" + key.slice(2)] = detailsNode(variables[key]);
            });
            return { kind: "ok", status: 200, data: data, errors: [], rateLimit: rate };
        }
        return { kind: "server", status: 500, data: null, errors: [], rateLimit: null };
    }

    QtObject {
        id: stubClient

        function requestAsync(query, variables) {
            return Promise.resolve(root.fakeResponse(query, variables));
        }
    }

    QtObject {
        id: stubSounds

        readonly property var names: ["approved", "changes-requested", "ci-failed", "ci-passed", "closed", "comment", "conflict", "error", "merged", "new-pr", "ready"]
        property var builtinSounds: names.map(n => ({ id: "builtin:" + n, name: n }))
        property var themeSounds: []

        function preview(id) {
            return true;
        }
        function play(id) {
            return true;
        }
    }

    QtObject {
        id: stubNotifier

        function show(popup) {
            return null;
        }
    }

    Component {
        id: watchesComponent

        ConfigWatches {}
    }

    Component {
        id: notificationsComponent

        ConfigNotifications {}
    }

    function shot(name) {
        busy = true;
        page.grabToImage(result => {
            const file = root.outDir + "/" + name + "-" + root.theme + ".png";
            console.info(result.saveToFile(file) ? "SHOT" : "SHOT-FAIL", file);
            root.busy = false;
        });
    }

    property bool busy: false
    property int hold: 0
    property int step: 0

    Timer {
        interval: 120
        repeat: true
        running: root.outDir !== ""
        onTriggered: {
            if (root.busy)
                return;
            if (root.hold > 0) {
                root.hold -= 1;
                return;
            }
            if (root.step >= root.steps.length) {
                running = false;
                Qt.callLater(Qt.quit);
                return;
            }
            const fn = root.steps[root.step];
            root.step += 1;
            fn();
        }
    }

    Component.onCompleted: {
        if (outDir === "") {
            console.info("usage: qml settings.qml -- <output dir> <theme tag>");
            Qt.callLater(() => Qt.exit(2));
            return;
        }
        const common = {
            x: Kirigami.Units.gridUnit * 2,
            y: Kirigami.Units.gridUnit * 2,
            width: root.width - Kirigami.Units.gridUnit * 4,
            height: root.height,
            cfg_defaultOwner: "acme",
            cfg_resultLimit: 50,
            cfg_aliasesJson: JSON.stringify({ team: "author:alice,bob,carol org:acme" }),
            cfg_profilesJson: "",
            cfg_watchesJson: JSON.stringify(watches)
        };
        steps = [
            () => {
                page = watchesComponent.createObject(root.contentItem, common);
                page.client = stubClient;
                page.selectWatch(2);
                hold = 4;
            },
            () => {
                find(page, "previewButton").clicked();
                hold = 8;
            },
            () => {
                page.height = fitHeight(page);
                hold = 6;
            },
            () => shot("settings-watches"),
            () => {
                page.destroy();
                page = notificationsComponent.createObject(root.contentItem, Object.assign({ sounds: stubSounds, notifier: stubNotifier }, common));
                hold = 6;
            },
            () => {
                page.height = fitHeight(page);
                hold = 6;
            },
            () => shot("settings-notifications")
        ];
    }
}
