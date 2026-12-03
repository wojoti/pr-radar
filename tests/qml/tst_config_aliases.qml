import QtQuick
import QtQuick.Controls as QQC2
import "../../package/contents/ui"

QQC2.ApplicationWindow {
    id: root

    width: Number(argValue("--width")) || 820
    height: 640
    visible: true

    property int failures: 0
    property var page: null
    property var steps: []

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
        return JSON.parse(page.cfg_aliasesJson);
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

    Component {
        id: pageComponent

        ConfigAliases {}
    }

    function start() {
        page = pageComponent.createObject(root.contentItem, {
            width: root.width,
            height: root.height,
            cfg_defaultOwner: "acme",
            cfg_aliasesJson: JSON.stringify({ team: "alice,bob", fronts: "repo:acme/web,acme/app", a: "$b", b: "$a" }),
            cfg_watchesJson: JSON.stringify([
                { id: "mine", name: "My PRs", query: "mine", profile: "p-mine", inBadge: true, enabled: true },
                { id: "team", name: "Team", query: "author:$team org:acme", profile: "p-others", inBadge: false, enabled: true },
                { id: "fronts", name: "Fronts", query: "$fronts -author:@me", profile: "p-others", inBadge: false, enabled: true },
                { id: "loop", name: "Loop", query: "$a", profile: "p-others", inBadge: false, enabled: true }
            ])
        });
        const initial = page.cfg_aliasesJson;
        check("four aliases loaded", page.rows.length === 4);
        check("fields filled", find(page, "aliasName0").text === "team" && find(page, "aliasText1").text === "repo:acme/web,acme/app");
        check("usage shown", find(page, "aliasStatus0").text === "✓ Used by: Team");
        check("cycle reported", page.validation[2].errors.length === 1 && page.validation[2].errors[0].indexOf("E-ALIAS: Alias cycle") === 0);
        check("broken watch listed", page.brokenWatches.length === 1 && page.brokenWatches[0].indexOf("Loop: E-ALIAS") === 0);
        check("loading does not change the config", page.cfg_aliasesJson === initial);

        const nameField = find(page, "aliasName3");
        type("aliasText3", "carol");
        check("cycle fixed", page.validation[2].errors.length === 0 && page.validation[3].errors.length === 0);
        check("edited text saved", stored().b === "carol");
        check("field kept while typing", find(page, "aliasName3") === nameField);
        check("watch error cleared", page.brokenWatches.length === 1 && page.brokenWatches[0].indexOf("Loop: E-SCOPE") === 0);

        type("aliasText1", "repo:acme/web,acme/app (");
        check("syntax error in alias", page.validation[1].errors[0].indexOf("E-SYNTAX") === 0);

        find(page, "addAlias").clicked();
        check("row added", page.rows.length === 5 && find(page, "aliasName4").text === "alias");
        check("empty alias not saved", !("alias" in stored()) && page.validation[4].errors.indexOf("Text is empty") >= 0);
        type("aliasName4", "Bad Name");
        type("aliasText4", "x");
        check("invalid name rejected", page.validation[4].errors[0].indexOf("Name must start") === 0 && Object.keys(stored()).length === 4);
        type("aliasName4", "team");
        check("duplicate name flagged on the later row", page.validation[4].errors[0] === "Duplicate name $team" && page.validation[0].errors.length === 0 && stored().team === "alice,bob");
        type("aliasName4", "qa");
        type("aliasText4", "carol,dave");
        check("new alias saved", stored().qa === "carol,dave");

        find(page, "aliasRemove2").clicked();
        check("alias removed", page.rows.length === 4 && !("a" in stored()) && find(page, "aliasName2").text === "b");
        check("watch using removed alias reported", page.brokenWatches.some(t => t.indexOf("Loop: E-ALIAS") === 0));

        shotLater("aliases.png");
        steps.push(finish);
        stepTimer.start();
    }

    Timer {
        id: stepTimer

        interval: 300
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
