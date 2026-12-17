import QtQuick
import QtQuick.Controls as QQC2
import "../../package/contents/ui"

QQC2.ApplicationWindow {
    id: root

    width: Number(argValue("--width")) || 820
    height: 760
    visible: true

    property int failures: 0
    property var page: null
    property var steps: []

    function argValue(name) {
        const args = Qt.application.arguments;
        const i = args.indexOf(name);
        return i >= 0 && i + 1 < args.length ? args[i + 1] : "";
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
        return JSON.parse(page.cfg_groupsJson);
    }

    function shotLater(name) {
        const dir = argValue("--shots");
        if (!dir)
            return;
        steps.push(() => page.grabToImage(result => console.info("screenshot", name, result.saveToFile(dir + "/" + name))));
    }

    function finish() {
        console.info("failures:", failures);
        Qt.exit(failures ? 1 : 0);
    }

    Component {
        id: pageComponent

        ConfigGroups {}
    }

    function start() {
        page = pageComponent.createObject(root.contentItem, {
            width: root.width,
            height: root.height,
            cfg_defaultOwner: "acme",
            cfg_aliasesJson: JSON.stringify({ fronts: "repo:acme/*-front" }),
            cfg_groupsJson: JSON.stringify([
                { id: "g-task", name: "Task", filter: "", by: "title", pattern: "\\bACME-\\d+", minSize: 2, enabled: true },
                { id: "g-front", name: "Fronts", filter: "$fronts", by: "none", pattern: "", minSize: 1, enabled: false }
            ])
        });
        const initial = page.cfg_groupsJson;
        check("two rules loaded", page.groups.length === 2);
        check("first rule selected", page.currentIndex === 0 && find(page, "groupName").text === "Task");
        check("pattern field filled and shown", find(page, "groupPattern").text === "\\bACME-\\d+" && find(page, "groupPattern").visible);
        check("summary line", find(page, "groupSummary0").text === "by title /\\bACME-\\d+/ · min 2");
        check("combo shows title", find(page, "groupBy").currentIndex === 1);
        check("min size shown", find(page, "groupMinSize").value === 2);
        check("no errors", page.checks.every(c => c.ok));
        check("loading does not change the config", page.cfg_groupsJson === initial);

        type("groupFilter", "involves:@me");
        check("GitHub-only filter flagged", page.check.filterError && page.check.filterError.code === "E-LOCAL");
        check("error icon in the list", find(page, "groupError0").visible);
        check("filter saved even with an error", stored()[0].filter === "involves:@me");
        type("groupFilter", "title:*ACME-* -label:wip");
        check("wildcard title filter valid", page.check.ok && find(page, "filterStatus").text === "✓ valid");

        type("groupPattern", "(");
        check("bad pattern flagged", find(page, "patternStatus").text.indexOf("✖ Invalid regex") === 0);
        type("groupPattern", "\\bACME-\\d+");
        check("pattern fixed", page.check.ok);

        const combo = find(page, "groupBy");
        combo.activated(3);
        check("group by repository saved", stored()[0].by === "repo");
        check("pattern hidden for repository", !find(page, "groupPattern").visible);

        page.selectGroup(1);
        check("second rule selected", find(page, "groupName").text === "Fronts" && find(page, "groupBy").currentIndex === 0);
        check("disabled rule loaded", find(page, "groupEnabled").checked === false);

        find(page, "addGroup").clicked();
        check("rule added and selected", page.groups.length === 3 && page.currentIndex === 2 && find(page, "groupName").text === "New group");
        check("new rule groups by repository", stored()[2].by === "repo" && stored()[2].minSize === 1);
        type("groupName", "");
        check("empty name keeps the old one", stored()[2].name === "New group");
        type("groupName", "Per author");
        combo.activated(4);
        check("new rule saved", stored()[2].name === "Per author" && stored()[2].by === "author");

        find(page, "moveGroupUp").clicked();
        check("moved up", stored()[1].name === "Per author" && page.currentIndex === 1);
        find(page, "removeGroup").clicked();
        check("removed", page.groups.length === 2 && stored().map(g => g.name).join(",") === "Task,Fronts");

        page.selectGroup(0);
        shotLater("groups.png");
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
