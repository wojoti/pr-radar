pragma ComponentBehavior: Bound

import QtQuick
import org.kde.kirigami as Kirigami

import "../../package/contents/ui" as UI
import "../../package/contents/core/events/presets.mjs" as Presets

Rectangle {
    id: root

    readonly property var args: Qt.application.arguments
    readonly property int sep: args.indexOf("--")
    readonly property string shotTag: sep >= 0 && args.length > sep + 1 ? args[sep + 1] : ""
    readonly property string shotDir: sep >= 0 && args.length > sep + 2 ? args[sep + 2] : ""

    property int failures: 0
    property int checks: 0
    property var instances: ({})
    property real maxScale: 1
    property real idleMaxScale: 1
    property int pulses: 0
    property bool pulseHigh: false
    property bool countDone: Kirigami.Units.longDuration <= 0
    readonly property int pulseCycleMs: Kirigami.Units.veryLongDuration * 5

    readonly property var cases: [
        { name: "none", vm: null, pulse: false },
        { name: "empty", vm: { badge: { count: 0, worst: null }, status: {} }, pulse: false },
        { name: "ready", vm: { badge: { count: 0, worst: "ready" }, status: {} }, pulse: false },
        { name: "waiting", vm: { badge: { count: 0, worst: "waiting" }, status: {} }, pulse: false },
        { name: "action", vm: { badge: { count: 3, worst: "action" }, status: {} }, pulse: false },
        { name: "action-pulse", vm: { badge: { count: 3, worst: "action" }, status: {} }, pulse: true },
        { name: "many", vm: { badge: { count: 120, worst: "action" }, status: {} }, pulse: false },
        { name: "offline", vm: { badge: { count: 1, worst: "action" }, status: { offlineSince: 1 } }, pulse: false },
        { name: "auth", vm: { badge: { count: 0, worst: null }, status: { authMissing: true } }, pulse: true }
    ]

    width: grid.implicitWidth + Kirigami.Units.largeSpacing * 2
    height: grid.implicitHeight + Kirigami.Units.largeSpacing * 2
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

    function badgeOf(compact) {
        return collect(compact, x => x.radius !== undefined && x.border !== undefined && collect(x, y => typeof y.text === "string" && y.font !== undefined).length > 0)[0];
    }

    function badgeLabelOf(compact) {
        const badge = badgeOf(compact);
        return badge ? collect(badge, y => typeof y.text === "string" && y.font !== undefined)[0] : null;
    }

    function runChecks() {
        const byName = root.instances;

        check(!badgeOf(byName.none).visible, "no badge without viewModel");
        check(Qt.colorEqual(byName.none.glyphColor, Kirigami.Theme.textColor), "no PRs: glyph uses textColor");
        check(!badgeOf(byName.empty).visible, "no badge at count 0");
        check(Qt.colorEqual(byName.ready.glyphColor, Kirigami.Theme.positiveTextColor), "ready: positiveTextColor");
        check(Qt.colorEqual(byName.waiting.glyphColor, Kirigami.Theme.neutralTextColor), "waiting: neutralTextColor");
        check(!badgeOf(byName.waiting).visible, "waiting: no badge");
        check(Qt.colorEqual(byName.action.glyphColor, Kirigami.Theme.negativeTextColor), "action: negativeTextColor");
        check(badgeOf(byName.action).visible && badgeLabelOf(byName.action).text === "3", "action: badge shows 3");
        check(Qt.colorEqual(badgeOf(byName.action).color, Kirigami.Theme.negativeTextColor), "badge background negativeTextColor");
        check(badgeLabelOf(byName.many).text === "99+", "badge caps at 99+");
        check(byName.offline.warning && !byName.action.warning, "warning mark for offline only");
        check(byName.auth.warning, "warning mark for missing auth");
        const blinkBg = c => collect(c, x => x.border !== undefined && x.radius !== undefined && x.anchors !== undefined && x.width === c.width && x.height === c.height)[0];
        const animation = c => c.resources.filter(x => x.objectName === "pulseAnimation")[0];
        const animate = Kirigami.Units.longDuration > 0;
        check(animation(byName["action-pulse"]).running === animate && !animation(byName.action).running, "pulse runs the scale animation only when asked and animations are on");
        check(blinkBg(byName["action-pulse"]).visible === !animate && !blinkBg(byName.action).visible, "static outline only without animations");
        check(!animate || (root.maxScale > 1.05 && root.maxScale <= 1.2001), "pulse scales the icon up to 1.2 (max " + root.maxScale.toFixed(3) + ")");
        check(root.idleMaxScale === 1, "icon without pulse keeps its scale");
        const cycle = Kirigami.Units.veryLongDuration * 5;
        const anim = animation(byName.action);
        check(anim.loops < 0 && anim.alwaysRunToEnd && anim.animations.length === 3, "same shape as the tray pulse");
        check(!animate || (anim.animations[0].duration === Math.round(cycle * 0.15) && anim.animations[2].duration === Math.round(cycle * 0.7)), "pulse timing follows veryLongDuration * 5");

        const c = byName.action;
        c.wasExpanded = c.isExpanded();
        c.toggle();
        check(mock.expanded === true, "toggle expands the popup");
        c.wasExpanded = c.isExpanded();
        c.toggle();
        check(mock.expanded === false, "toggle collapses the popup");

        let signalled = 0;
        const lone = byName.none;
        lone.actions = null;
        lone.toggleRequested.connect(() => signalled += 1);
        lone.toggle();
        check(signalled === 1, "without actions toggle emits toggleRequested");
    }

    QtObject {
        id: mock

        property bool expanded: false
        property int refreshes: 0

        function refresh() {
            refreshes += 1;
        }
    }

    Grid {
        id: grid

        anchors.centerIn: parent
        columns: 3
        spacing: Kirigami.Units.largeSpacing

        Repeater {
            id: repeater

            model: root.cases

            delegate: Column {
                id: cell

                required property var modelData
                spacing: Kirigami.Units.smallSpacing

                Repeater {
                    model: [Kirigami.Units.iconSizes.smallMedium, Kirigami.Units.iconSizes.medium, Kirigami.Units.iconSizes.large]

                    delegate: Item {
                        required property int modelData
                        required property int index

                        width: Kirigami.Units.iconSizes.large * 1.4
                        height: modelData * 1.2

                        UI.CompactRepresentation {
                            id: sized

                            anchors.centerIn: parent
                            width: parent.modelData * 1.2
                            height: parent.modelData * 1.2
                            viewModel: cell.modelData.vm
                            pulse: cell.modelData.pulse
                            actions: mock
                            Component.onCompleted: if (parent.index === 1) root.instances[cell.modelData.name] = sized
                        }
                    }
                }

                Text {
                    text: cell.modelData.name
                    color: Kirigami.Theme.textColor
                    font.pointSize: Kirigami.Theme.smallFont.pointSize
                }
            }
        }
    }

    UI.CompactRepresentation {
        id: counter

        opacity: root.shotTag === "" ? 1 : 0
        width: Kirigami.Units.iconSizes.medium
        height: Kirigami.Units.iconSizes.medium
        viewModel: ({ badge: { count: 1, worst: "action" }, status: {} })
        actions: mock
        pulse: !root.countDone
    }

    Timer {
        id: shortWindow

        interval: Presets.shortBlinkMs(root.pulseCycleMs)
        running: !root.countDone
        onTriggered: counter.pulse = false
    }

    Timer {
        interval: Math.round(root.pulseCycleMs * 2.6)
        running: !root.countDone
        onTriggered: {
            const scale = Math.max.apply(null, root.collect(counter, () => true).map(x => x.scale));
            const animation = counter.resources.filter(x => x.objectName === "pulseAnimation")[0];
            root.check(root.pulses === 2, "short window gives exactly two pulses (" + root.pulses + ")");
            root.check(!animation.running && scale === 1, "pulse ends at rest scale");
            root.countDone = true;
        }
    }

    Timer {
        interval: 16
        repeat: true
        running: !root.countDone
        onTriggered: {
            const scale = Math.max.apply(null, root.collect(counter, () => true).map(x => x.scale));
            if (scale > 1.1 && !root.pulseHigh) {
                root.pulses += 1;
                root.pulseHigh = true;
            } else if (scale < 1.05) {
                root.pulseHigh = false;
            }
        }
    }

    Timer {
        interval: 20
        repeat: true
        running: true
        onTriggered: {
            const pulsing = root.instances["action-pulse"];
            const idle = root.instances.action;
            for (const x of root.collect(pulsing, () => true))
                root.maxScale = Math.max(root.maxScale, x.scale);
            for (const x of root.collect(idle, () => true))
                root.idleMaxScale = Math.max(root.idleMaxScale, x.scale);
        }
    }

    Timer {
        interval: 400
        running: true
        onTriggered: {
            try {
                root.runChecks();
            } catch (e) {
                root.failures += 1;
                console.info("FAIL exception", e, e.stack || "");
            }
            finisher.start();
        }
    }

    Timer {
        id: finisher

        interval: 100
        repeat: true
        onTriggered: {
            if (!root.countDone)
                return;
            stop();
            const finish = () => {
                console.info("checks:", root.checks, "failures:", root.failures);
                console.info(root.failures === 0 ? "RESULT OK" : "RESULT FAIL");
                Qt.callLater(Qt.quit);
            };
            if (root.shotTag !== "" && root.shotDir !== "") {
                root.grabToImage(r => {
                    const file = root.shotDir + "/compact-" + root.shotTag + ".png";
                    console.info(r.saveToFile(file) ? "SHOT" : "SHOT-FAIL", file);
                    finish();
                });
            } else {
                finish();
            }
        }
    }
}
