pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Layouts
import org.kde.kirigami as Kirigami

import "../../package/contents/ui" as UI
import "../../package/contents/ui/components" as C
import "tst_ui_fixtures.mjs" as F
import "../../package/contents/core/engine/view.mjs" as View

Rectangle {
    id: root

    readonly property real now: Date.now()
    readonly property var rows: [
        F.row(now, { prId: "A", level: "action", ci: "failing", conflict: "yes", review: { changes: true }, threads: { unresolved: 2, unanswered: 1 }, reasons: ["CI: phpunit", "conflict with master"], unseen: ["ciFailed", "comment", "ciFailed"], title: "<b>not bold</b> & raw", muted: true }),
        F.row(now, { prId: "W", level: "waiting", ci: { state: "PENDING" }, conflict: "MERGEABLE", review: { required: true }, reasons: ["should not show for waiting"] }),
        F.row(now, { prId: "R", level: "ready", ci: "SUCCESS", ciOptionalFailing: ["e2e", "lint"], review: { approved: true, approvals: 2 }, reasons: ["ready to merge"], queue: { state: "AWAITING_CHECKS", position: 1 } }),
        F.row(now, { prId: "D", level: "action", isDraft: true, ci: "failing", reasons: ["CI: lint"], showAuthor: true, author: "bob" }),
        F.row(now, { prId: "X", level: "finished", state: "MERGED", ci: null, conflict: null, review: null, threads: null, reasons: null, unseen: null, updatedAt: null }),
        View.buildRow({
            id: "PR_engine", repo: "acme/loans", number: 5, title: "Engine row", url: "https://github.com/acme/loans/pull/5", author: "alice",
            state: "OPEN", isDraft: false, updatedAt: new Date(now - 7200000).toISOString(), base: "master", head: "feat/engine",
            mergeable: "CONFLICTING", reviewDecision: "CHANGES_REQUESTED", ci: { state: "FAILURE", failing: [{ name: "phpunit" }], optionalFailing: [{ name: "e2e", url: null }] },
            reviews: [{ id: "r1", author: "bob", state: "CHANGES_REQUESTED" }], requested: [],
            threads: { total: 1, items: [{ id: "t1", isResolved: false, isOutdated: false, lastAuthor: "carol" }] },
            comments: [], labels: ["backend"], queue: null
        }, { viewer: "me", ignoredAuthors: [], now: now, defaultOwner: "acme" }, { unseen: ["ciFailed"], muted: false })
    ]

    property int failures: 0
    property int checks: 0

    width: Kirigami.Units.gridUnit * 30
    height: column.implicitHeight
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

    function runChecks() {
        const d = i => repeater.itemAt(i);
        const a = d(0);
        check(a.ci === "failing" && a.conflict === "yes" && a.reviewKind === "changes", "action row derived states");
        check(a.unseen.length === 3 && a.tooltipText.indexOf("New: CI failed, New comments") >= 0, "unseen tooltip lists unique event labels");
        const title = collect(a, x => x.text === "<b>not bold</b> & raw")[0];
        check(title && title.textFormat === Text.PlainText, "title rendered as plain text");
        check(collect(a, x => x.source === "notifications-disabled" && x.visible).length === 1, "muted icon visible");
        const dot = collect(a, x => x.color !== undefined && Qt.colorEqual(x.color, Kirigami.Theme.highlightColor) && x.radius > 0 && x.visible);
        check(dot.length === 1, "new dot uses highlightColor");

        const w = d(1);
        check(w.ci === "pending" && w.conflict === "no" && w.reviewKind === "required", "waiting row normalizes raw GitHub states");
        check(!w.showReasons, "reasons hidden for waiting level");
        check(collect(w, x => x.source === "notifications-disabled" && x.visible).length === 0, "muted icon hidden when not muted");

        const r = d(2);
        check(r.ci === "passing" && r.reviewKind === "approved" && r.review.approvals === 2, "ready row approvals");
        const ciCell = collect(r, x => x.mainText === "CI passing")[0];
        check(ciCell && ciCell.subText === "Optional failing: e2e, lint" && Qt.colorEqual(ciCell.tint, Kirigami.Theme.positiveTextColor), "optional failing checks listed in the CI tooltip without changing its color");
        check(collect(a, x => x.mainText === "CI failing" && x.subText === "").length === 1, "CI tooltip without optional failures has no detail");
        check(collect(d(4), y => y.mainText === "No required checks").length === 1, "none CI reads as no required checks");
        check(r.showReasons && Qt.colorEqual(r.levelColor, Kirigami.Theme.positiveTextColor), "ready row reasons and positive color");
        check(collect(r, x => x.mainText === "In merge queue, position 1, awaiting checks").length === 1, "queue chip tooltip");

        const dr = d(3);
        check(dr.dimmed && dr.metaText.indexOf("bob") >= 0, "draft dimmed and shows author");

        const x = d(4);
        check(x.isFinished && x.ci === "none" && x.conflict === "unknown" && x.reviewKind === "none" && x.unseen.length === 0, "finished row tolerates nulls");
        check(collect(x, y => y.text === "merged" && y.elide !== undefined && y.visible).length === 1, "merged chip");

        const e = d(5);
        check(e.ci === "failing" && e.conflict === "yes" && e.reviewKind === "changes" && e.unresolved === 1 && e.unanswered === 1, "engine buildRow shape renders: " + [e.ci, e.conflict, e.reviewKind, e.unresolved, e.unanswered].join(","));
        check(e.level === "action" && e.showReasons && e.metaText.indexOf("alice") >= 0 && e.metaText.indexOf("2h") >= 0, "engine row level, author and age: " + e.metaText);
        check(e.tooltipText.split("New: ").length === 2, "engine tooltip keeps a single New: line");
        check(collect(e, y => y.mainText === "CI failing" && y.subText === "Optional failing: e2e").length === 1, "engine row passes optional failing names to the CI tooltip");

        mock.log = [];
        a.open();
        check(mock.log[0] === "openUrl:" + a.row.url, "click opens url via actions.openUrl");
        mock.log = [];
        a.openInBackground();
        check(mock.log.length === 1 && mock.log[0] === "openUrlInBackground:" + a.row.url, "middle click opens url via actions.openUrlInBackground");
        check((a.acceptedButtons & Qt.MiddleButton) !== 0, "row accepts the middle button");

        let requested = null;
        a.contextMenuRequested.connect((row, item, px, py) => requested = row);
        a.contextMenuRequested(a.row, a, 1, 1);
        check(requested && requested.prId === "A", "context menu request carries the row");

        menu.row = a.row;
        const items = menu.content;
        const byText = {};
        for (let i = 0; i < items.length; i++)
            if (!items[i].separator)
                byText[items[i].text] = items[i];
        const expected = ["Open pull request", "Open checks", "Open files changed", "Copy URL", "Copy branch name", "Unmute notifications", "Hide until it changes", "Refresh this PR"];
        check(expected.every(t => byText[t] !== undefined), "menu has all items (muted row shows Unmute): " + Object.keys(byText).join(" | "));
        mock.log = [];
        for (const t of expected)
            byText[t].clicked();
        const want = ["openUrl:" + a.row.url, "openUrl:" + a.row.checksUrl, "openUrl:" + a.row.filesUrl, "copyText:" + a.row.url, "copyText:" + a.row.head, "setMuted:A:false", "hidePr:A", "refreshPr:A"];
        check(JSON.stringify(mock.log) === JSON.stringify(want), "menu actions route to actions: " + mock.log.join(", "));
        menu.row = w.row;
        check(menu.content.some(i => i.text === "Mute notifications"), "unmuted row shows Mute");
        menu.row = Object.assign({}, w.row, { checksUrl: "", head: "" });
        check(!menu.content.filter(i => i.text === "Open checks")[0].enabled && !menu.content.filter(i => i.text === "Copy branch name")[0].enabled, "items without data are disabled");
    }

    QtObject {
        id: mock

        property var log: []

        function push(entry) {
            log = log.concat([entry]);
        }
        function refreshPr(id) { push("refreshPr:" + id); }
        function openUrl(url) { push("openUrl:" + url); }
        function openUrlInBackground(url) { push("openUrlInBackground:" + url); }
        function setMuted(id, on) { push("setMuted:" + id + ":" + on); }
        function hidePr(id) { push("hidePr:" + id); }
        function copyText(t) { push("copyText:" + t); }
    }

    C.PrContextMenu {
        id: menu

        actions: mock
    }

    ColumnLayout {
        id: column

        width: root.width
        spacing: 0

        Repeater {
            id: repeater

            model: root.rows

            delegate: UI.PrDelegate {
                required property var modelData

                Layout.fillWidth: true
                row: modelData
                actions: mock
                now: root.now
            }
        }
    }

    Timer {
        interval: 300
        running: true
        onTriggered: {
            try {
                root.runChecks();
            } catch (e) {
                root.failures += 1;
                console.info("FAIL exception", e, e.stack || "");
            }
            console.info("checks:", root.checks, "failures:", root.failures);
            console.info(root.failures === 0 ? "RESULT OK" : "RESULT FAIL");
            Qt.callLater(Qt.quit);
        }
    }
}
