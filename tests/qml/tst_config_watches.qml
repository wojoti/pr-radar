import QtQuick
import QtQuick.Controls as QQC2
import "../../package/contents/ui"

QQC2.ApplicationWindow {
    id: root

    width: Number(argValue("--width")) || 860
    height: 1180
    visible: true

    property int failures: 0
    property var page: null
    property var steps: []
    property int requests: 0
    property string failKind: ""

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

    function type(name, text) {
        const field = find(page, name);
        field.text = text;
        field.textEdited();
    }

    function stored() {
        return JSON.parse(page.cfg_watchesJson);
    }

    function fakeStatusNode(id, i) {
        return {
            id: id,
            number: 100 + i,
            title: "Synthetic change " + (i + 1),
            url: "https://example.invalid/acme/web/pull/" + (100 + i),
            state: "OPEN",
            isDraft: i === 2,
            createdAt: "2026-12-01T10:00:00Z",
            updatedAt: "2026-12-02T10:00:00Z",
            author: { login: i % 2 ? "bob" : "me" },
            repository: { nameWithOwner: i % 2 ? "acme/web-front" : "acme/api" },
            baseRefName: "main",
            headRefName: "feat/x" + i,
            headRefOid: "oid" + i,
            mergeable: "MERGEABLE",
            reviewDecision: null,
            commits: { nodes: [{ commit: { oid: "oid" + i, statusCheckRollup: { state: i < 3 ? "FAILURE" : "SUCCESS" } } }] }
        };
    }

    function fakeResponse(query, variables) {
        requests += 1;
        const rate = { cost: 1, remaining: 4990 - requests, limit: 5000, resetAt: "2026-12-03T13:00:00Z" };
        if (failKind === "auth")
            return { kind: "auth", status: 0, noToken: true, data: null, errors: [], rateLimit: null };
        if (query.indexOf("query Discover") === 0) {
            const ids = [];
            for (let i = 0; i < Math.min(variables.first, 6); i++)
                ids.push({ id: "PR_" + i, updatedAt: "2026-12-02T10:00:00Z" });
            return { kind: "ok", status: 200, data: { search: { issueCount: 6, nodes: ids } }, errors: [], rateLimit: rate };
        }
        if (query.indexOf("query Viewer") === 0)
            return { kind: "ok", status: 200, data: { viewer: { login: "me" } }, errors: [], rateLimit: rate };
        if (query.indexOf("query Status") === 0)
            return { kind: "ok", status: 200, data: { nodes: variables.ids.map(id => fakeStatusNode(id, Number(id.slice(3)))) }, errors: [], rateLimit: rate };
        if (query.indexOf("query Details") === 0) {
            const keys = Object.keys(variables);
            rate.cost = Math.ceil(keys.length / 10);
            const data = {};
            keys.forEach(key => {
                const id = variables[key];
                const i = Number(id.slice(3));
                const checks = [
                    { __typename: "CheckRun", name: "build", status: "COMPLETED", conclusion: "SUCCESS", detailsUrl: null, isRequired: true },
                    { __typename: "CheckRun", name: "e2e", status: "COMPLETED", conclusion: "FAILURE", detailsUrl: null, isRequired: i >= 3 ? false : i % 2 === 1 }
                ];
                data["p" + key.slice(2)] = {
                    id: id, mergeStateStatus: "CLEAN", labels: { nodes: [] }, reviewThreads: { totalCount: 0, nodes: [] }, comments: { nodes: [] },
                    latestOpinionatedReviews: { nodes: [] }, reviewRequests: { nodes: [] },
                    commits: { nodes: [{ commit: { oid: "oid" + i, statusCheckRollup: { state: "FAILURE", contexts: { checkRunCountsByState: [{ state: "SUCCESS", count: 1 }, { state: "FAILURE", count: 1 }], statusContextCountsByState: [], nodes: checks } } } }] }
                };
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

    Component {
        id: pageComponent

        ConfigWatches {}
    }

    function start() {
        page = pageComponent.createObject(root.contentItem, {
            width: root.width,
            height: root.height,
            cfg_defaultOwner: "acme",
            cfg_resultLimit: 5,
            cfg_aliasesJson: JSON.stringify({ fronts: "repo:acme/web,acme/app" }),
            cfg_profilesJson: "",
            cfg_watchesJson: JSON.stringify([
                { id: "mine", name: "My PRs", query: "mine", profile: "p-mine", inBadge: true, enabled: true },
                { id: "team", name: "Team", query: "author:alice,bob org:acme", profile: "p-others", inBadge: false, enabled: true },
                { id: "broken", name: "Broken", query: "ci:failing", profile: "p-gone", inBadge: false, enabled: false, futureField: 7 }
            ])
        });
        page.client = stubClient;
        const initialJson = page.cfg_watchesJson;

        check("three watches loaded", page.watches.length === 3);
        check("first watch selected", page.currentIndex === 0 && find(page, "watchQuery").text === "mine");
        check("mine compiles", page.compiled.ok && page.compiled.server === "is:pr is:open archived:false author:@me");
        check("stored broken query flagged in the list", page.watchErrors[2].indexOf("E-SCOPE") === 0 && page.watchErrors[0] === "");
        check("loading does not change the config", page.cfg_watchesJson === initialJson);

        type("watchQuery", "mine ci:red");
        check("error detected with position", !page.compiled.ok && page.firstError.code === "E-VALUE" && page.firstError.start === 8 && page.firstError.end === 11);
        check("error highlight visible", find(page, "queryHighlight").visible && find(page, "queryHighlight").text.indexOf(">red</span>") > 0);
        check("invalid query not saved", stored()[0].query === "mine");
        check("unsaved note visible", find(page, "queryUnsaved").visible);

        type("watchQuery", "mine repo:acme/*-front ci:failing");
        check("valid query saved", stored()[0].query === "mine repo:acme/*-front ci:failing");
        check("server part shown", find(page, "serverQuery").text === "is:pr is:open archived:false author:@me user:acme");
        check("local part shown", find(page, "localPart").text === "repo:acme/*-front ci:failing");
        check("canonical shown", find(page, "canonical").text === "author:@me repo:acme/*-front ci:failing");

        type("watchQuery", "mine or draft");
        check("lowercase operator warning", page.compiled.ok && page.compiled.warnings.some(w => w.code === "W-LOWERCASE-OP"));

        page.selectWatch(1);
        type("watchQuery", "$fronts -author:@me");
        check("alias expanded in server part", page.compiled.server.indexOf("(repo:acme/web OR repo:acme/app)") > 0);
        type("watchName", "Team fronts");
        check("name saved", stored()[1].name === "Team fronts");
        find(page, "watchInBadge").click();
        check("inBadge toggled", stored()[1].inBadge === true);
        const combo = find(page, "watchProfile");
        combo.activated(0);
        check("profile reassigned", stored()[1].profile === "p-mine");

        page.selectWatch(2);
        check("unknown watch fields preserved", stored()[2].futureField === 7);
        find(page, "watchRow1").clicked();
        check("row click selects", page.currentIndex === 1);
        find(page, "watchEnabled0").click();
        check("row checkbox disables watch", stored()[0].enabled === false);

        find(page, "addWatch").clicked();
        const added = stored()[3];
        check("watch added and selected", page.watches.length === 4 && page.currentIndex === 3);
        check("new watch gets unique id and Others profile", added && added.id.indexOf("w-") === 0 && added.profile === "p-others" && added.name === "New watch");
        check("new watch query is valid", page.compiled.ok);
        find(page, "moveUp").clicked();
        check("moved up", page.currentIndex === 2 && stored()[2].id === added.id && stored()[3].id === "broken");
        find(page, "removeWatch").clicked();
        check("removed", page.watches.length === 3 && stored().every(w => w.id !== added.id));
        page.selectWatch(2);

        steps = [
            () => {
                check("missing profile shown as extra entry", find(page, "watchProfile").currentIndex === 2 && find(page, "watchProfile").count === 3);
                page.selectWatch(0);
                check("existing profile selected", find(page, "watchProfile").currentIndex === 0 && find(page, "watchProfile").count === 2);
                type("watchQuery", "mine repo:acme/*-front ci:failing");
                find(page, "previewButton").clicked();
            },
            () => {
                const r = page.previewResult;
                check("preview finished", r !== null && r.ok);
                check("preview counts with local filter", r && r.total === 6 && r.fetched === 5 && r.matched === 1 && r.limitHit);
                check("preview rows after local filter", r && r.rows.length === 1 && r.rows[0].repo === "acme/web-front");
                check("preview summary text", find(page, "previewSummary").text === "GitHub 6 → after local filters 1 (local filters checked the first 5)");
                check("preview cost text", find(page, "previewCost").text.indexOf("Cost: ") === 0);
                console.info("stub requests:", root.requests);
                type("watchQuery", "mine");
                check("editing the query clears the preview", page.previewResult === null);
                find(page, "previewButton").clicked();
            },
            () => {
                const r = page.previewResult;
                check("preview without local part", r && r.ok && !r.local && r.matched === 5 && r.rows.length === 5);
                check("summary without local part", find(page, "previewSummary").text === "GitHub 6");
                root.failKind = "auth";
                page.selectWatch(1);
                find(page, "previewButton").clicked();
            },
            () => {
                check("preview error kind shown", page.previewResult && !page.previewResult.ok && page.previewResult.error.kind === "auth");
                check("preview error text", find(page, "previewSummary").text.indexOf("gh auth login") >= 0);
                root.failKind = "";
                page.selectWatch(0);
                type("watchQuery", "mine repo:acme/*-front ci:failing");
                find(page, "previewButton").clicked();
            },
            () => {}
        ];
        shotLater("watches.png");
        steps.push(() => {
            type("watchQuery", "mine (ci:failing OR reviewed-by:bob)");
            check("E-MIX detected", page.firstError !== null && page.firstError.code === "E-MIX");
        });
        shotLater("watches-error.png");
        steps.push(() => {
            page.selectWatch(0);
            while (page.watches.length)
                find(page, "removeWatch").clicked();
            check("all watches removed", page.cfg_watchesJson === "[]" && page.current === null);
        });
        shotLater("watches-empty.png");
        steps.push(finish);
        stepTimer.start();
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

    Timer {
        id: stepTimer

        interval: 250
        repeat: true
        onTriggered: {
            if (!root.steps.length) {
                stop();
                return;
            }
            const step = root.steps.shift();
            step();
        }
    }

    Component.onCompleted: Qt.callLater(start)
}
