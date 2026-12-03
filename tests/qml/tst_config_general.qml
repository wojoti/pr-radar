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

    function finish() {
        console.info("failures:", failures);
        Qt.exit(failures ? 1 : 0);
    }

    function run() {
        page = pageComponent.createObject(root.contentItem, {
            width: root.width,
            height: root.height,
            cfg_intervalFastSec: 45,
            cfg_intervalIdleSec: 240,
            cfg_ghPath: "/usr/bin/gh",
            cfg_defaultOwner: "acme",
            cfg_resultLimit: 30,
            cfg_finishedHours: 12,
            cfg_draftsInBadge: false,
            cfg_draftsCollapsed: true,
            cfg_ignoredAuthors: ["carol", "ci-bot"]
        });
        const fast = find(page, "intervalFast");
        const owner = find(page, "defaultOwner");
        const ignored = find(page, "ignoredAuthors");
        const badge = find(page, "draftsInBadge");
        const limit = find(page, "resultLimit");
        const gh = find(page, "ghPath");
        check("controls found", fast && owner && ignored && badge && limit && gh);
        check("initial fast interval shown", fast.value === 45);
        check("initial owner shown", owner.text === "acme");
        check("initial ignored authors shown", ignored.text === "carol, ci-bot");
        check("initial gh path shown", gh.text === "/usr/bin/gh");

        fast.value = 90;
        fast.valueModified();
        check("fast interval edited", page.cfg_intervalFastSec === 90);

        limit.value = 100;
        limit.valueModified();
        check("result limit edited", page.cfg_resultLimit === 100);

        owner.text = " other ";
        owner.textEdited();
        check("owner trimmed", page.cfg_defaultOwner === "other");

        gh.text = "/opt/my tools/gh";
        gh.textEdited();
        check("gh path keeps inner spaces", page.cfg_ghPath === "/opt/my tools/gh");

        ignored.text = "alice, @bob,, alice ";
        ignored.textEdited();
        check("ignored authors parsed", JSON.stringify(page.cfg_ignoredAuthors) === JSON.stringify(["alice", "bob"]));
        check("typing a trailing comma is not swallowed", ignored.text === "alice, @bob,, alice ");

        badge.click();
        check("drafts in badge toggled", page.cfg_draftsInBadge === true);

        const dir = shotDir();
        if (!dir) {
            finish();
            return;
        }
        shotTimer.start();
    }

    Component {
        id: pageComponent

        ConfigGeneral {}
    }

    Timer {
        id: shotTimer

        interval: 400
        onTriggered: root.page.grabToImage(result => {
            const path = root.shotDir() + "/general" + (root.argValue("--suffix") ? "-" + root.argValue("--suffix") : "") + ".png";
            console.info("screenshot", path, result.saveToFile(path));
            root.finish();
        })
    }

    Component.onCompleted: Qt.callLater(run)
}
