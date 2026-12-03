import QtQuick
import QtQuick.Controls as QQC2
import "../../package/contents/ui"
import "../../package/contents/core/events/presets.mjs" as Presets

QQC2.ApplicationWindow {
    id: root

    width: Number(argValue("--width")) || 900
    height: 1180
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

    function stored() {
        return JSON.parse(page.cfg_profilesJson);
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

    function sameEvents(a, b) {
        return JSON.stringify(a) === JSON.stringify(b);
    }

    QtObject {
        id: stubSounds

        readonly property var names: ["approved", "changes-requested", "ci-failed", "ci-passed", "closed", "comment", "conflict", "error", "merged", "new-pr", "ready"]
        property var builtinSounds: names.map(n => ({ id: "builtin:" + n, name: n }))
        property var themeSounds: [
            { id: "theme:ocean/completion-fail", theme: "ocean", name: "completion-fail", path: "/nonexistent" },
            { id: "theme:ocean/message-new-instant", theme: "ocean", name: "message-new-instant", path: "/nonexistent" }
        ]
        property var calls: []

        function preview(id) {
            calls = calls.concat([id]);
            return true;
        }
        function play(id) {
            calls = calls.concat([id]);
            return true;
        }
    }

    QtObject {
        id: stubNotifier

        property var shown: []

        function show(popup) {
            shown = shown.concat([popup]);
            return null;
        }
    }

    Component {
        id: pageComponent

        ConfigNotifications {}
    }

    function start() {
        page = pageComponent.createObject(root.contentItem, {
            width: root.width,
            height: root.height,
            sounds: stubSounds,
            notifier: stubNotifier,
            cfg_defaultOwner: "acme",
            cfg_profilesJson: "",
            cfg_watchesJson: JSON.stringify([
                { id: "mine", name: "My PRs", query: "mine", profile: "p-mine", inBadge: true, enabled: true },
                { id: "team", name: "Team", query: "author:alice,bob org:acme", profile: "p-others", inBadge: false, enabled: true }
            ])
        });
        check("default profiles shown", page.profiles.length === 2 && page.fromDefaults && page.profile.id === "p-mine" && page.profile.name === "My PRs");
        check("loading does not write profiles", page.cfg_profilesJson === "");
        check("matrix follows Own PRs template", sameEvents(page.profile.events, Presets.TEMPLATES.own.events));
        check("usage label", find(page, "profileUsage").text === "Used by: My PRs");
        check("sound options from service", page.soundChoices.length === 1 + 11 + 2 + 1);
        check("ci-failed sound selected in its row", find(page, "sound_ciFailed").currentText === "Built-in: ci-failed");

        find(page, "blink_ciPassed").activated(1);
        check("blink cell edited", stored()["p-mine"].events.ciPassed.blink === "short");
        check("profiles saved as object keyed by id", Object.keys(stored()).join(",") === "p-mine,p-others");
        const soundCombo = find(page, "sound_comment");
        const themeIndex = page.soundChoices.findIndex(o => o.id === "theme:ocean/message-new-instant");
        soundCombo.activated(themeIndex);
        check("theme sound chosen", stored()["p-mine"].events.comment.sound === "theme:ocean/message-new-instant");
        find(page, "sound_merged").activated(0);
        check("sound set to none", stored()["p-mine"].events.merged.sound === null);
        find(page, "popup_behind").activated(2);
        check("popup cell edited", stored()["p-mine"].events.behind.popup === "persistent");

        find(page, "test_ciFailed").clicked();
        const popup = stubNotifier.shown[0];
        check("test sends one popup", stubNotifier.shown.length === 1);
        check("test popup formatted", popup && popup.eventId === "ciFailed" && popup.persistent === true && popup.title === "CI failed · sample #1" && popup.text.indexOf("Failed: build, lint") > 0);
        check("test popup opens nothing", popup && popup.actions.length === 0 && !popup.url && !popup.checksUrl);
        check("test plays the row sound", stubSounds.calls.join(",") === "builtin:ci-failed");
        check("test blinks short", find(page, "blinkPreview").mode === "short");
        check("test summary", find(page, "lastTest").text === "Test “CI failed”: short blink, persistent popup “CI failed · sample #1”, sound Built-in: ci-failed");
        check("no short blink duration setting", find(page, "blinkShort") === null && page.cfg_blinkShortSec === undefined);

        find(page, "test_newPr").clicked();
        check("disabled channels do nothing", stubNotifier.shown.length === 1 && stubSounds.calls.length === 1 && find(page, "lastTest").text.indexOf("all channels are off") > 0);
        find(page, "listen_approved").clicked();
        check("listen button previews sound", stubSounds.calls[stubSounds.calls.length - 1] === "builtin:approved");
        find(page, "blink_conflict").activated(2);
        check("until seen stays selectable", stored()["p-mine"].events.conflict.blink === "untilSeen");
        find(page, "test_conflict").clicked();
        check("until seen preview keeps pulsing", find(page, "blinkPreview").mode === "untilSeen" && find(page, "lastTest").text.indexOf("blink until seen") > 0);
        find(page, "blinkPreview").stop();

        page.newProfile("silent");
        check("profile from template", page.profiles.length === 3 && page.currentProfile === 2 && page.profile.name === "Silent");
        check("template matrix is empty", Object.keys(page.profile.events).every(k => !page.profile.events[k].sound && page.profile.events[k].popup === "off"));
        const nameField = find(page, "profileName");
        nameField.text = "Quiet";
        nameField.textEdited();
        check("profile renamed", stored()[page.profile.id].name === "Quiet");
        find(page, "duplicateProfile").clicked();
        check("profile duplicated", page.profiles.length === 4 && page.profile.name === "Quiet (copy)");
        find(page, "deleteProfile").clicked();
        check("unused profile deleted directly", page.profiles.length === 3 && !page.deletePending);

        page.selectProfile(0);
        find(page, "deleteProfile").clicked();
        check("used profile asks where to move", page.deletePending && page.profiles.length === 3);
        check("move targets exclude the deleted profile", page.moveTargets.length === 2 && page.moveTargets.every(p => p.id !== "p-mine"));
        const target = page.moveTargets[1].id;
        page.deleteCurrent(target);
        const watches = JSON.parse(page.cfg_watchesJson);
        check("watches reassigned", watches[0].profile === target && watches[1].profile === "p-others");
        check("profile deleted", page.profiles.every(p => p.id !== "p-mine") && !("p-mine" in stored()));

        page.selectProfile(0);
        page.newProfile("empty");
        check("empty profile created", page.profile.name === "New profile");
        page.resetCurrent("own");
        check("reset to template", sameEvents(page.profile.events, Presets.TEMPLATES.own.events));
        find(page, "clearProfile").clicked();
        check("clear all", Object.keys(page.profile.events).every(k => {
            const c = page.profile.events[k];
            return c.blink === "off" && c.popup === "off" && c.sound === null;
        }));
        page.resetCurrent("own");

        const errorRow = find(page, "errorRow");
        find(errorRow, "blink_error").activated(1);
        check("error channels saved", JSON.parse(page.cfg_errorChannelsJson).blink === "short" && JSON.parse(page.cfg_errorChannelsJson).sound === "builtin:error");
        find(errorRow, "test_error").clicked();
        const errorPopup = stubNotifier.shown[stubNotifier.shown.length - 1];
        check("error test popup", errorPopup.eventId === "error" && errorPopup.title === "PR Radar: GitHub login lost" && errorPopup.persistent);

        const gap = find(page, "soundMinGap");
        gap.value = 7;
        gap.valueModified();
        check("gap edited", page.cfg_soundMinGapSec === 7);
        find(page, "soundsInDnd").click();
        check("sounds in DND toggled", page.cfg_soundsInDnd === true);
        find(page, "absenceSummary").click();
        check("absence summary off disables startup sound", page.cfg_absenceSummary === false && !find(page, "startupSound").enabled);
        find(page, "absenceSummary").click();
        const volume = find(page, "volume");
        volume.value = 40;
        volume.moved();
        check("volume edited", page.cfg_soundVolume === 40);

        page.selectProfile(0);
        const preview = find(page, "blinkPreview");
        preview.start("short");
        check("short preview lasts the two-pulse window", preview.mode === "short" && preview.shortMs === Presets.shortBlinkMs(preview.pulseCycleMs));
        shotLater("notifications.png");
        steps.push(() => {
            previewEnd.interval = preview.shortMs + 300;
            previewEnd.start();
        });
        stepTimer.start();
    }

    Timer {
        id: previewEnd

        onTriggered: {
            root.check("short preview stops on its own", root.find(root.page, "blinkPreview").mode === "none");
            root.finish();
        }
    }

    Timer {
        id: stepTimer

        interval: 400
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
