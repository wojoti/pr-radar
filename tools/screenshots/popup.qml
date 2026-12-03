pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Window
import QtQuick.Controls as QQC2
import org.kde.kirigami as Kirigami

import "../../package/contents/ui" as UI
import "fixtures.mjs" as F

Window {
    id: root

    readonly property var args: Qt.application.arguments
    readonly property int sep: args.indexOf("--")
    readonly property string outDir: sep >= 0 && args.length > sep + 1 ? args[sep + 1] : ""
    readonly property string theme: sep >= 0 && args.length > sep + 2 ? args[sep + 2] : "dark"
    readonly property real now: Date.now()
    readonly property int popupWidth: Kirigami.Units.gridUnit * 34
    readonly property color frameColor: Kirigami.ColorUtils.linearInterpolation(Kirigami.Theme.backgroundColor, Kirigami.Theme.textColor, 0.2)

    property string scene: ""
    property int step: 0
    property int hold: 0
    property bool busy: false
    property var steps: []

    width: Kirigami.Units.gridUnit * 80
    height: Kirigami.Units.gridUnit * 80
    visible: true
    color: Kirigami.Theme.backgroundColor

    readonly property Item current: scene === "popup" ? popupScene : scene === "problems" ? problemsScene : scene === "placeholders" ? placeholderScene : scene === "tray" ? trayScene : null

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

    function fitHeight(full) {
        const flick = collect(full, x => x.contentY !== undefined && x.flick !== undefined && x.contentItem !== undefined)[0];
        if (!flick)
            return full.height;
        return Math.ceil(full.height - flick.height + flick.contentHeight + Kirigami.Units.smallSpacing);
    }

    function shot(name) {
        busy = true;
        current.grabToImage(result => {
            const file = root.outDir + "/" + name + "-" + root.theme + ".png";
            console.info(result.saveToFile(file) ? "SHOT" : "SHOT-FAIL", file);
            root.busy = false;
        });
    }

    function settle() {
        hold = 8;
    }

    QtObject {
        id: mock

        property bool expanded: true

        function refresh() {}
        function refreshPr(id) {}
        function openUrl(url) {}
        function setMuted(id, on) {}
        function hidePr(id) {}
        function markSeen() {}
        function copyText(t) {}
    }

    Rectangle {
        id: popupScene

        color: Kirigami.Theme.backgroundColor
        visible: root.scene === "popup"
        width: root.popupWidth
        height: Kirigami.Units.gridUnit * 60

        UI.FullRepresentation {
            id: popupFull

            anchors.fill: parent
            actions: mock
            now: root.now
        }
    }

    Rectangle {
        id: problemsScene

        color: Kirigami.Theme.backgroundColor
        visible: root.scene === "problems"
        width: root.popupWidth
        height: Kirigami.Units.gridUnit * 60

        UI.FullRepresentation {
            id: problemsFull

            anchors.fill: parent
            actions: mock
            now: root.now
        }
    }

    Rectangle {
        id: placeholderScene

        color: Kirigami.Theme.backgroundColor
        readonly property var kinds: [
            { kind: "loading", label: "First start" },
            { kind: "auth", label: "GitHub CLI not logged in" },
            { kind: "noWatches", label: "No watches" },
            { kind: "empty", label: "No open pull requests" }
        ]

        visible: root.scene === "placeholders"
        width: grid.implicitWidth + Kirigami.Units.largeSpacing * 2
        height: grid.implicitHeight + Kirigami.Units.largeSpacing * 2

        Grid {
            id: grid

            anchors.centerIn: parent
            columns: 2
            spacing: Kirigami.Units.largeSpacing

            Repeater {
                model: placeholderScene.kinds

                delegate: Column {
                    id: cell

                    required property var modelData
                    spacing: Kirigami.Units.smallSpacing

                    QQC2.Label {
                        text: cell.modelData.label
                        font.bold: true
                    }

                    Rectangle {
                        width: Kirigami.Units.gridUnit * 22
                        height: Kirigami.Units.gridUnit * 20
                        color: "transparent"
                        border.color: root.frameColor
                        radius: Kirigami.Units.cornerRadius

                        UI.FullRepresentation {
                            anchors.fill: parent
                            anchors.margins: 1
                            actions: mock
                            now: root.now
                            viewModel: F.placeholder(cell.modelData.kind, root.now)
                        }
                    }
                }
            }
        }
    }

    Rectangle {
        id: trayScene

        color: Kirigami.Theme.backgroundColor
        readonly property int iconSize: Kirigami.Units.iconSizes.large

        visible: root.scene === "tray"
        width: trayRow.implicitWidth + Kirigami.Units.largeSpacing * 4
        height: trayRow.implicitHeight + Kirigami.Units.largeSpacing * 3

        Row {
            id: trayRow

            anchors.centerIn: parent
            spacing: Kirigami.Units.largeSpacing * 2

            Repeater {
                model: F.TRAY

                delegate: Column {
                    id: trayCell

                    required property var modelData
                    spacing: Kirigami.Units.largeSpacing

                    Item {
                        anchors.horizontalCenter: parent.horizontalCenter
                        width: Math.max(trayScene.iconSize * 1.4, trayLabel.implicitWidth)
                        height: trayScene.iconSize * 1.2

                        UI.CompactRepresentation {
                            anchors.centerIn: parent
                            width: trayScene.iconSize * 1.2
                            height: trayScene.iconSize * 1.2
                            viewModel: trayCell.modelData.vm
                            pulse: trayCell.modelData.pulse
                            actions: mock
                        }
                    }

                    QQC2.Label {
                        id: trayLabel

                        anchors.horizontalCenter: parent.horizontalCenter
                        text: trayCell.modelData.label
                        font: Kirigami.Theme.smallFont
                    }
                }
            }
        }
    }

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
            console.info("usage: qml popup.qml -- <output dir> <theme tag>");
            Qt.callLater(() => Qt.exit(2));
            return;
        }
        steps = [
            () => {
                scene = "popup";
                popupFull.viewModel = F.overview(now);
                popupFull.setPart("mine|drafts", true);
                popupFull.setPart("mine|finished", true);
                settle();
            },
            () => {
                popupScene.height = fitHeight(popupFull);
                settle();
            },
            () => shot("popup"),
            () => {
                scene = "problems";
                problemsFull.viewModel = F.problems(now);
                settle();
            },
            () => {
                problemsScene.height = fitHeight(problemsFull);
                settle();
            },
            () => shot("problems"),
            () => {
                scene = "placeholders";
                settle();
            },
            () => shot("placeholders"),
            () => {
                scene = "tray";
                settle();
            },
            () => shot("tray")
        ];
    }
}
