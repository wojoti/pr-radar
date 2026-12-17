pragma ComponentBehavior: Bound

import QtQuick
import org.kde.kirigami as Kirigami

import "../../package/contents/ui" as UI
import "tst_ui_fixtures.mjs" as F

Rectangle {
    id: root

    readonly property var args: Qt.application.arguments
    readonly property int sep: args.indexOf("--")
    readonly property string shotTag: sep >= 0 && args.length > sep + 1 ? args[sep + 1] : ""
    readonly property string shotDir: sep >= 0 && args.length > sep + 2 ? args[sep + 2] : ""
    readonly property real now: Date.now()

    property int failures: 0
    property int checks: 0
    property int pendingShots: 0
    property int holdTicks: 0
    property int step: 0
    property var steps: []

    width: Kirigami.Units.gridUnit * 34
    height: Kirigami.Units.gridUnit * 40
    color: Kirigami.Theme.backgroundColor

    function check(cond, label) {
        checks += 1;
        if (cond) {
            console.info("OK  ", label);
        } else {
            failures += 1;
            console.info("FAIL", label);
        }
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

    function delegates() {
        return collect(full, x => x.visible && x.row !== undefined && x.isCurrent !== undefined && x.contextMenuRequested !== undefined);
    }
    function sectionsShown() {
        return collect(full, x => x.visible && x.sectionData !== undefined && x.toggleRequested !== undefined);
    }
    function banners() {
        return collect(full, x => x.visible && x.showCloseButton !== undefined && x.type !== undefined).map(b => String(b.text));
    }
    function labelsWith(text) {
        return collect(full, x => x.visible && typeof x.text === "string" && x.text.indexOf(text) >= 0 && x.elide !== undefined);
    }
    function key(k, mods) {
        const ev = { key: k, modifiers: mods || 0, accepted: false };
        full.handleKey(ev);
        return ev.accepted;
    }
    function shot(name) {
        if (shotTag === "" || shotDir === "")
            return;
        pendingShots += 1;
        root.grabToImage(r => {
            const file = shotDir + "/full-" + shotTag + "-" + name + ".png";
            console.info(r.saveToFile(file) ? "SHOT" : "SHOT-FAIL", file);
            pendingShots -= 1;
        });
    }
    function settle() {
        holdTicks = shotTag !== "" ? 6 : 0;
    }

    QtObject {
        id: mock

        property bool expanded: true
        property var log: []

        function push(entry) {
            log = log.concat([entry]);
        }
        function refresh() { push("refresh"); }
        function refreshPr(id) { push("refreshPr:" + id); }
        function openUrl(url) { push("openUrl:" + url); }
        function setMuted(id, on) { push("setMuted:" + id + ":" + on); }
        function hidePr(id) { push("hidePr:" + id); }
        function markSeen() { push("markSeen"); }
        function copyText(t) { push("copyText:" + t); }
    }

    UI.FullRepresentation {
        id: full

        anchors.fill: parent
        viewModel: null
        actions: mock
    }

    Timer {
        id: ticker

        interval: 120
        repeat: true
        running: true
        onTriggered: {
            if (root.pendingShots > 0)
                return;
            if (root.holdTicks > 0) {
                root.holdTicks -= 1;
                return;
            }
            if (root.step >= root.steps.length) {
                running = false;
                console.info("checks:", root.checks, "failures:", root.failures);
                console.info(root.failures === 0 ? "RESULT OK" : "RESULT FAIL");
                Qt.callLater(Qt.quit);
                return;
            }
            const fn = root.steps[root.step];
            root.step += 1;
            try {
                fn();
            } catch (e) {
                root.failures += 1;
                console.info("FAIL exception in step", root.step, e, e.stack || "");
            }
        }
    }

    Component.onCompleted: {
        const n = now;
        steps = [
            () => {
                check(full.placeholder === "loading", "null viewModel shows loading placeholder");
                check(delegates().length === 0, "null viewModel renders no rows");
                full.viewModel = F.viewModel("firstStart", n);
            },
            () => {
                check(full.placeholder === "loading", "first start shows loading placeholder");
                check(full.syncText === "Refreshing…", "first start header says refreshing");
            },
            () => settle(),
            () => shot("first-start"),
            () => {
                full.viewModel = F.viewModel("auth", n);
            },
            () => {
                check(full.placeholder === "auth", "auth missing without data shows auth placeholder");
                check(banners().length === 0, "auth placeholder hides the duplicate banner");
            },
            () => settle(),
            () => shot("auth"),
            () => {
                full.viewModel = F.viewModel("noWatches", n);
            },
            () => {
                check(full.placeholder === "noWatches", "no watches placeholder");
                full.viewModel = F.viewModel("empty", n);
            },
            () => {
                check(full.placeholder === "empty", "no open PRs placeholder");
                full.viewModel = F.viewModel("normal", n);
            },
            () => {
                check(full.placeholder === "", "normal state shows the list");
                check(sectionsShown().length === 3, "three watch sections");
                check(delegates().length === 5, "drafts and finished collapsed by default: 5 rows, got " + delegates().length);
                check(full.visibleRows.length === 5, "visibleRows matches rendered rows");
                check(labelsWith("Drafts (2)").length === 1, "drafts group header with count");
                check(labelsWith("Finished, last 24h (2)").length === 1, "finished group header with hours and count");
                check(labelsWith("Query error E012").length === 1, "section error shown");
                check(labelsWith("Result limit reached").length === 1, "limitHit note shown");
                check(labelsWith("Unknown alias").length === 1, "section warning shown");
                check(banners().length === 0, "no banners in normal state");
                check(full.syncText === "Updated 2m ago", "header shows relative sync time: " + full.syncText);
                const rows = delegates();
                const dots = rows.filter(d => d.unseen.length > 0).map(d => d.row.prId);
                check(dots.join(",") === "PR_812,PR_77", "unseen dot rows: " + dots.join(","));
                const first = rows[0];
                check(first.row.prId === "PR_812" && first.level === "action" && first.showReasons, "action row shows reasons");
                check(Qt.colorEqual(first.levelColor, Kirigami.Theme.negativeTextColor), "action level uses negativeTextColor");
                const team = rows.filter(d => d.row.prId === "PR_1203")[0];
                check(team && team.metaText.indexOf("carol") >= 0, "author shown for other people's watch");
                check(rows[0].metaText.indexOf("me") < 0, "author hidden in own watch");
            },
            () => settle(),
            () => shot("normal"),
            () => {
                full.setPart("mine|drafts", true);
                full.setPart("mine|finished", true);
            },
            () => {
                check(delegates().length === 9, "expanded drafts and finished: 9 rows, got " + delegates().length);
                const draft = delegates().filter(d => d.row.prId === "PR_900")[0];
                check(draft && draft.dimmed && Qt.colorEqual(draft.levelColor, Kirigami.Theme.disabledTextColor), "draft row dimmed");
            },
            () => settle(),
            () => shot("expanded"),
            () => {
                full.setPart("team|section", false);
            },
            () => {
                check(delegates().length === 7, "collapsed team section: 7 rows");
                full.viewModel = F.viewModel("normal", n);
            },
            () => {
                check(delegates().length === 7, "collapse state survives a viewModel refresh");
                mock.log = [];
                check(key(Qt.Key_Down) && full.currentKey === "mine|PR_812", "Down selects first row");
                key(Qt.Key_Down);
                check(full.currentKey === "mine|PR_431", "Down moves to second row");
                key(Qt.Key_Return);
                check(mock.log.indexOf("openUrl:https://github.com/acme/panel/pull/431") >= 0, "Enter opens current row");
                key(Qt.Key_Up);
                key(Qt.Key_Up);
                check(full.currentKey === "mine|PR_812", "Up stops at first row");
                key(Qt.Key_End);
                check(full.currentKey === "mine|PR_701", "End selects last visible row");
                key(Qt.Key_F5);
                check(mock.log.indexOf("refresh") >= 0, "F5 refreshes");
                const current = delegates().filter(d => d.isCurrent);
                check(current.length === 1 && current[0].row.prId === "PR_701", "exactly one highlighted current row");
                full.filterText = "rounding";
            },
            () => {
                check(full.visibleRows.length === 1 && delegates().length === 1, "filter by title leaves one row");
                check(full.currentKey === "", "current row cleared when filtered out");
                full.filterText = "chore/sdk";
            },
            () => {
                check(full.visibleRows.length === 1 && full.visibleRows[0].row.prId === "PR_77", "filter by branch");
                full.filterText = "front";
            },
            () => {
                check(full.visibleRows.length === 2, "filter by repo ignores collapsed section");
                full.filterText = "zzz-nothing";
            },
            () => {
                check(full.visibleRows.length === 0 && full.placeholder === "", "no matches keeps error section visible");
                check(sectionsShown().length === 1, "only the error section stays visible");
                check(key(Qt.Key_Escape) && full.filterText === "", "Escape clears the filter first");
                check(key(Qt.Key_Escape) && mock.expanded === false, "second Escape collapses the popup");
                mock.expanded = true;
                full.setPart("team|section", true);
            },
            () => {
                root.height = Kirigami.Units.gridUnit * 20;
                full.ensureVisible(null);
                const flick = collect(full, x => x.contentY !== undefined && x.flick !== undefined && x.contentItem !== undefined)[0];
                check(!!flick, "found scroll flickable");
                if (flick) {
                    flick.contentY = Math.min(150, Math.max(0, flick.contentHeight - flick.height));
                    console.info("scroll test contentHeight", flick.contentHeight, "height", flick.height);
                    root.savedY = flick.contentY;
                    root.flickRef = flick;
                }
                full.viewModel = F.viewModel("normal", n);
            },
            () => {
                if (root.flickRef)
                    check(Math.abs(root.flickRef.contentY - root.savedY) < 1, "scroll position kept across refresh (" + root.savedY + " → " + root.flickRef.contentY + ")");
                check(root.savedY > 0, "scroll test had room to scroll");
                root.flickRef.contentY = 0;
                root.height = Kirigami.Units.gridUnit * 40;
                const menu = collect(full, x => x.popupFor !== undefined)[0] || null;
                root.menuRef = menu;
                check(menu === null, "context menu is not an Item (QObject child)");
                full.viewModel = F.viewModel("degraded", n);
            },
            () => {
                const b = banners();
                check(b.some(t => t.indexOf("gh auth login") >= 0), "auth banner with data");
                check(b.some(t => t.indexOf("Offline since") >= 0), "offline banner");
                check(b.some(t => t.indexOf("Rate limit") >= 0 || t.indexOf("rate limit") >= 0), "rate limit banner");
                check(!b.some(t => t.indexOf("Last refresh failed") >= 0), "error banner suppressed while offline");
            },
            () => settle(),
            () => shot("degraded"),
            () => {
                full.viewModel = F.viewModel("paused", n);
            },
            () => {
                const b = banners();
                check(b.some(t => t.indexOf("Refreshing paused") >= 0), "paused banner");
                check(b.some(t => t.indexOf("Last refresh failed: HTTP 502") >= 0), "last error banner");
                check(full.syncText === "Paused · updated 2m ago", "header shows paused with last sync: " + full.syncText);
            },
            () => settle(),
            () => shot("paused"),
            () => {
                full.expandedMap = {};
                full.currentKey = "";
                full.viewModel = F.viewModel("grouped", n);
            },
            () => {
                const headers = collect(full, x => x.visible && x.text === "ACME-12" && x.elide !== undefined);
                check(headers.length === 1, "group header shown once");
                const order = full.visibleRows.map(r => r.key).join(",");
                check(order === "mine|PR_812,mine|PR_77,mine|PR_431,team|PR_1203,team|PR_1210", "group rows first and together: " + order);
                check(delegates().map(d => d.row.prId).join(",") === "PR_812,PR_77,PR_431,PR_1203,PR_1210", "rendered order matches");
                const grouped = delegates().filter(d => d.row.prId === "PR_77")[0];
                const plain = delegates().filter(d => d.row.prId === "PR_431")[0];
                check(grouped && plain && grouped.mapToItem(full, 0, 0).x > plain.mapToItem(full, 0, 0).x, "group rows are indented");
                check(labelsWith("· 1 ready").length >= 1, "group header summary");
            },
            () => settle(),
            () => shot("grouped"),
            () => {
                const plain = delegates().filter(d => d.row.prId === "PR_431")[0];
                root.savedY = plain ? plain.mapToItem(full, 0, 0).y : -1;
                full.setPart("mine|group:g-task:acme-12", false);
            },
            () => {
                check(delegates().length === 3, "collapsed group hides its rows: " + delegates().length);
                const plain = delegates().filter(d => d.row.prId === "PR_431")[0];
                const y = plain ? plain.mapToItem(full, 0, 0).y : -1;
                check(y >= 0 && y < root.savedY - 40, "collapsed group gives its space back (" + root.savedY + " → " + y + ")");
                check(collect(full, x => x.visible && x.text === "ACME-12" && x.elide !== undefined).length === 1, "collapsed group keeps its header");
                key(Qt.Key_Down);
                check(full.currentKey === "mine|PR_431", "keyboard skips the collapsed group");
                full.viewModel = F.viewModel("grouped", n);
            },
            () => {
                check(delegates().length === 3, "group collapse survives a refresh");
                full.filterText = "sdk";
            },
            () => {
                check(full.visibleRows.length === 1 && full.visibleRows[0].row.prId === "PR_77", "filter opens a collapsed group");
                check(collect(full, x => x.visible && x.text === "ACME-12" && x.elide !== undefined).length === 1, "filtered group keeps its header");
                full.filterText = "";
                full.viewModel = F.viewModel("normal", n);
            },
            () => {
                check(collect(full, x => x.visible && x.text === "ACME-12" && x.elide !== undefined).length === 0, "no group headers without groups");
                full.viewModel = F.viewModel("grouped", n);
                full.setPart("mine|drafts", true);
            },
            () => {
                check(collect(full, x => x.visible && x.text === "ACME-9" && x.elide !== undefined).length === 1, "drafts grouped inside the Drafts part");
                const order = full.visibleRows.map(r => r.row.prId).join(",");
                check(order === "PR_431,PR_900,PR_901,PR_1203,PR_1210", "draft group rows in keyboard order: " + order);
                full.setPart("mine|group:drafts/g-task:acme-9", false);
            },
            () => {
                check(full.visibleRows.map(r => r.row.prId).join(",") === "PR_431,PR_1203,PR_1210", "collapsed draft group skipped");
            },
            () => settle(),
            () => shot("grouped-drafts"),
            () => {}
        ];
    }

    property real savedY: 0
    property var flickRef: null
    property var menuRef: null
}
