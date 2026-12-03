import QtQuick
import QtQuick.Controls as QQC2
import QtQuick.Layouts
import org.kde.kirigami as Kirigami

import "../../core/events/presets.mjs" as Presets

RowLayout {
    id: preview

    property string mode: "none"
    readonly property bool animate: Kirigami.Units.longDuration > 0
    readonly property int pulseCycleMs: Kirigami.Units.veryLongDuration * 5
    readonly property int shortMs: Presets.shortBlinkMs(pulseCycleMs)

    function start(newMode) {
        mode = newMode;
        stopTimer.interval = shortMs;
        if (newMode === "short")
            stopTimer.restart();
        else
            stopTimer.stop();
    }

    function stop() {
        mode = "none";
        stopTimer.stop();
    }

    spacing: Kirigami.Units.smallSpacing

    Item {
        implicitWidth: Kirigami.Units.iconSizes.medium + 4
        implicitHeight: Kirigami.Units.iconSizes.medium + 4

        Rectangle {
            anchors.fill: parent
            radius: 3
            color: "transparent"
            border.width: 2
            border.color: Kirigami.Theme.negativeTextColor
            visible: preview.mode !== "none" && !preview.animate
        }
        Kirigami.Icon {
            id: glyph

            anchors.centerIn: parent
            width: Kirigami.Units.iconSizes.medium
            height: Kirigami.Units.iconSizes.medium
            source: "vcs-merge-request"
        }
        SequentialAnimation {
            id: pulseAnimation

            objectName: "previewPulse"
            running: preview.mode !== "none" && preview.animate
            loops: Animation.Infinite
            alwaysRunToEnd: true

            NumberAnimation {
                target: glyph
                property: "scale"
                from: 1
                to: 1.2
                duration: preview.pulseCycleMs * 0.15
                easing.type: Easing.InQuad
            }
            NumberAnimation {
                target: glyph
                property: "scale"
                from: 1.2
                to: 1
                duration: preview.pulseCycleMs * 0.15
                easing.type: Easing.InQuad
            }
            PauseAnimation {
                duration: preview.pulseCycleMs * 0.7
            }
        }
        MouseArea {
            anchors.fill: parent
            enabled: preview.mode !== "none"
            onClicked: preview.stop()
        }
    }
    QQC2.Label {
        font: Kirigami.Theme.smallFont
        opacity: 0.75
        text: preview.mode === "short"
            ? "Short blink: two pulses"
            : preview.mode === "untilSeen" ? "Pulsing until seen; click the icon" : "Blink preview"
    }

    Timer {
        id: stopTimer

        onTriggered: preview.stop()
    }
}
