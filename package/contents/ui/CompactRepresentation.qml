pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import org.kde.plasma.components as PlasmaComponents3

import "components/uiformat.mjs" as Fmt

MouseArea {
    id: compact

    property var viewModel: null
    property var actions: null
    property bool pulse: false

    signal toggleRequested()

    readonly property var badgeData: viewModel && viewModel.badge ? viewModel.badge : null
    readonly property int count: badgeData ? (Number(badgeData.count) || 0) : 0
    readonly property string worst: badgeData && badgeData.worst ? String(badgeData.worst) : ""
    readonly property var status: viewModel && viewModel.status ? viewModel.status : null
    readonly property bool animate: Kirigami.Units.longDuration > 0
    readonly property bool warning: !!(status && (status.authMissing || status.offlineSince || status.rateLow))
    readonly property color glyphColor: {
        switch (worst) {
        case "action":
            return Kirigami.Theme.negativeTextColor;
        case "waiting":
            return Kirigami.Theme.neutralTextColor;
        case "ready":
            return Kirigami.Theme.positiveTextColor;
        default:
            return Kirigami.Theme.textColor;
        }
    }
    readonly property color badgeColor: Kirigami.Theme.negativeTextColor
    readonly property color badgeTextColor: Fmt.pickContrast(badgeColor, [Kirigami.Theme.backgroundColor, Kirigami.Theme.textColor, Kirigami.Theme.highlightedTextColor])

    property bool wasExpanded: false

    function isExpanded(): bool {
        return !!(actions && actions.expanded);
    }

    function toggle() {
        if (actions && actions.expanded !== undefined)
            actions.expanded = !wasExpanded;
        else
            toggleRequested();
    }

    acceptedButtons: Qt.LeftButton | Qt.MiddleButton
    hoverEnabled: true
    Layout.minimumWidth: Kirigami.Units.iconSizes.small
    Layout.minimumHeight: Kirigami.Units.iconSizes.small

    Accessible.role: Accessible.Button
    Accessible.name: "PR Radar"
    Accessible.description: count > 0 ? `${count} pull requests need action` : "No pull requests need action"
    Accessible.onPressAction: {
        wasExpanded = isExpanded();
        toggle();
    }

    onPressed: mouse => {
        if (mouse.button === Qt.LeftButton)
            wasExpanded = isExpanded();
    }
    onClicked: mouse => {
        if (mouse.button === Qt.MiddleButton) {
            if (actions && typeof actions.refresh === "function")
                actions.refresh();
            return;
        }
        toggle();
    }

    Rectangle {
        id: blinkBackground

        anchors.fill: parent
        radius: Kirigami.Units.cornerRadius
        visible: compact.pulse && !compact.animate
        color: Qt.rgba(Kirigami.Theme.highlightColor.r, Kirigami.Theme.highlightColor.g, Kirigami.Theme.highlightColor.b, 0.3)
        border.width: 1
        border.color: Kirigami.Theme.highlightColor
    }

    Item {
        id: iconContainer

        anchors.fill: parent

        Kirigami.Icon {
            id: glyph

            anchors.centerIn: parent
            width: Math.min(compact.width, compact.height)
            height: width
            source: "vcs-merge-request"
            isMask: true
            color: compact.glyphColor
            active: compact.containsMouse
        }

        Rectangle {
            id: badge

            readonly property real size: Math.max(Kirigami.Units.iconSizes.small * 0.75, glyph.height * 0.42)

            visible: compact.count > 0
            height: size
            width: Math.max(height, badgeLabel.implicitWidth + Kirigami.Units.smallSpacing)
            radius: height / 2
            anchors.right: glyph.right
            anchors.bottom: glyph.bottom
            anchors.rightMargin: -Math.min(width * 0.25, Math.max(0, (compact.width - glyph.width) / 2))
            color: compact.badgeColor

            PlasmaComponents3.Label {
                id: badgeLabel

                anchors.centerIn: parent
                text: Fmt.badgeText(compact.count)
                textFormat: Text.PlainText
                color: compact.badgeTextColor
                font.bold: true
                font.pixelSize: Math.max(7, Math.round(badge.height * 0.72))
            }
        }

        Kirigami.Icon {
            id: warningMark

            visible: compact.warning
            width: Math.round(glyph.width * 0.42)
            height: width
            anchors.top: glyph.top
            anchors.right: glyph.right
            anchors.rightMargin: -Math.min(width * 0.25, Math.max(0, (compact.width - glyph.width) / 2))
            source: "emblem-warning"
        }
    }

    SequentialAnimation {
        id: pulseAnimation

        readonly property int cycle: Kirigami.Units.veryLongDuration * 5

        objectName: "pulseAnimation"
        running: compact.pulse && compact.animate
        loops: Animation.Infinite
        alwaysRunToEnd: true

        NumberAnimation {
            target: iconContainer
            property: "scale"
            from: 1
            to: 1.2
            duration: pulseAnimation.cycle * 0.15
            easing.type: Easing.InQuad
        }
        NumberAnimation {
            target: iconContainer
            property: "scale"
            from: 1.2
            to: 1
            duration: pulseAnimation.cycle * 0.15
            easing.type: Easing.InQuad
        }
        PauseAnimation {
            duration: pulseAnimation.cycle * 0.7
        }
    }
}
