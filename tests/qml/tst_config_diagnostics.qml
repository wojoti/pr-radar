import QtQuick
import QtQuick.Controls as QQC2
import "../../package/contents/ui"
import "../../package/contents/ui/services"

QQC2.ApplicationWindow {
    id: root

    width: Number(argValue("--width")) || 820
    height: 940
    visible: true

    property int failures: 0
    property var page: null
    property var steps: []
    property int rateCalls: 0

    function argValue(name) {
        const args = Qt.application.arguments;
        const i = args.indexOf(name);
        return i >= 0 && i + 1 < args.length ? args[i + 1] : "";
    }

    function shotDir() {
        return argValue("--shots");
    }

    function check(label, condition) {
        if (!condition)
            failures += 1;
        console.info(condition ? "PASS" : "FAIL", label);
    }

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

    function shotLater(name) {
        const dir = shotDir();
        if (!dir)
            return;
        steps.push(() => page.grabToImage(result => console.info("screenshot", name, result.saveToFile(dir + "/" + (argValue("--suffix") ? name.replace(".png", "-" + argValue("--suffix") + ".png") : name)))));
    }

    function finish() {
        console.info("failures:", failures);
        Qt.exit(failures ? 1 : 0);
    }

    Store {
        id: testStore

        databaseName: "prradar-test-config-diagnostics"
    }

    QtObject {
        id: stubClient

        function requestAsync(query, variables) {
            root.rateCalls += 1;
            return Promise.resolve({
                kind: "ok",
                status: 200,
                durationMs: 120,
                data: { viewer: { login: "me" } },
                errors: [],
                rateLimit: { cost: 1, remaining: 4321, limit: 5000, resetAt: "2026-12-03T13:00:00Z" }
            });
        }
    }

    Component {
        id: pageComponent

        ConfigDiagnostics {}
    }

    function start() {
        testStore.reset();
        const now = Date.parse("2026-12-03T12:00:00Z");
        testStore.saveSnapshots({
            PR_1: { id: "PR_1", repo: "acme/api", number: 1, title: "Synthetic 1", author: "alice", state: "OPEN", detailsAt: now },
            PR_2: { id: "PR_2", repo: "acme/web", number: 2, title: "Synthetic 2", author: "bob", state: "MERGED", detailsAt: now }
        }, now);
        testStore.addSeen(["PR_1|review|R1", "PR_1|comment|C1", "PR_2|comment|C2"]);
        testStore.setMeta("lastSync", now);
        testStore.setMeta("viewer", "me");
        testStore.setMeta("lastError", { kind: "network", message: "GitHub is not reachable", at: now });
        testStore.setMeta("lastCycle", { kind: "full", at: now, durationMs: 3200, requests: 7, cost: 18, prs: 24, details: 3, events: 2, error: null });
        testStore.setMeta("rateLimit", { cost: 1, remaining: 4800, limit: 5000, resetAt: "2026-12-03T13:00:00Z" });
        testStore.setMeta("watchBaselines", { mine: "author:@me" });
        testStore.setMeta("futureKey", 42);

        page = pageComponent.createObject(root.contentItem, {
            width: root.width,
            height: root.height,
            store: testStore,
            client: stubClient,
            cfg_ghPath: "/nonexistent/prradar-gh",
            cfg_profilesJson: JSON.stringify({
                "p-mine": { id: "p-mine", name: "My PRs", events: { ciFailed: { blink: "off", popup: "off", sound: "builtin:ci-failed" }, merged: { blink: "off", popup: "off", sound: "builtin:nope" } } }
            })
        });
        check("store stats shown", page.stats && page.stats.prs === 2 && page.stats.seenItems === 3);
        check("stats label", find(page, "storeStats").text.indexOf("2 pull requests · 3 seen") === 0);
        check("last sync formatted", /^2026-12-03 \d\d:00:00\nfull refresh · 3.2 s · 7 requests · 18 points · 24 PRs, 3 with details · 2 events$/.test(find(page, "lastSync").text));
        check("last error shown", /^network: GitHub is not reachable at 2026-12-03 \d\d:00:00$/.test(find(page, "lastError").text));
        check("stored rate limit shown", find(page, "storedRate").text.indexOf("4800 of 5000 points left, resets at ") === 0);
        check("other meta listed", page.extraMeta.length === 1 && page.extraMeta[0] === "futureKey: 42");
        check("database path uses md5 of the name", page.databasePath.indexOf(Qt.md5("prradar") + ".sqlite") > 0);
        check("rate not checked yet", find(page, "rateState").text === "Not checked" && root.rateCalls === 0);

        find(page, "checkRate").clicked();
        steps.push(() => {
            check("rate checked once", root.rateCalls === 1);
            check("rate text", find(page, "rateState").text.indexOf("4321 of 5000 points left, resets at ") === 0 && find(page, "rateState").text.indexOf("cost 1 · 120 ms") > 0);
            check("login shown", find(page, "rateLogin").text === "me");
        });
        steps.push(() => {
            check("missing gh reported", page.auth.state === "missing" && find(page, "authState").text.indexOf("not found") > 0);
        });
        steps.push(() => {});
        steps.push(() => {
            console.info("sounds ready:", page.sounds.ready, "loaded:", page.sounds.loadedCount);
            check("missing profile sound reported", page.missingSounds.length === 1 && page.missingSounds[0] === "Built-in: nope (missing)");
            find(page, "resetState").clicked();
            check("reset asks for confirmation", page.confirmReset && find(page, "resetConfirm").visible && page.stats.prs === 2);
        });
        shotLater("diagnostics-confirm.png");
        steps.push(() => {
            page.resetState();
            check("state cleared", page.stats.prs === 0 && page.stats.seenItems === 0 && !page.confirmReset);
            check("meta cleared, so the running widget starts a new baseline", page.meta.lastSync === undefined && find(page, "lastError").text === "None");
            check("reset message", find(page, "resetMessage").visible);
        });
        shotLater("diagnostics.png");
        steps.push(finish);
        stepTimer.start();
    }

    Timer {
        id: stepTimer

        interval: 500
        repeat: true
        onTriggered: {
            if (!root.steps.length) {
                stop();
                return;
            }
            root.steps.shift()();
        }
    }

    Component.onCompleted: Qt.callLater(start)
}
