import QtQuick
import org.kde.kirigami as Kirigami
import org.kde.plasma.core as PlasmaCore
import org.kde.plasma.components as PlasmaComponents3

PlasmaCore.ToolTipArea {
    id: cell

    property string iconName: ""
    property bool dot: false
    property bool ring: false
    property string label: ""
    property color tint: Kirigami.Theme.textColor
    property bool emphasized: false
    property bool pulse: false
    property string description: ""
    property string detail: ""

    readonly property bool animate: pulse && visible && Kirigami.Units.longDuration > 1 && Window.window !== null && Window.window.visible

    implicitWidth: content.implicitWidth
    implicitHeight: Kirigami.Units.iconSizes.small
    mainText: description
    subText: detail
    textFormat: Text.PlainText
    active: description !== ""
    location: PlasmaCore.Types.Floating

    Accessible.role: Accessible.StaticText
    Accessible.name: detail !== "" ? description + ", " + detail : description

    Row {
        id: content

        anchors.verticalCenter: parent.verticalCenter
        spacing: Math.round(Kirigami.Units.smallSpacing / 2)

        Kirigami.Icon {
            visible: cell.iconName !== "" && !cell.dot && !cell.ring
            width: Kirigami.Units.iconSizes.small
            height: width
            anchors.verticalCenter: parent.verticalCenter
            source: cell.iconName
            isMask: true
            color: cell.tint
        }

        Item {
            visible: cell.dot
            width: Kirigami.Units.iconSizes.small
            height: width
            anchors.verticalCenter: parent.verticalCenter

            Rectangle {
                id: dotShape

                anchors.centerIn: parent
                width: Math.round(parent.width * 0.55)
                height: width
                radius: width / 2
                color: cell.tint

                SequentialAnimation on opacity {
                    running: cell.animate
                    loops: Animation.Infinite
                    onRunningChanged: if (!running) dotShape.opacity = 1

                    NumberAnimation {
                        to: 0.35
                        duration: 1100
                        easing.type: Easing.InOutSine
                    }
                    NumberAnimation {
                        to: 1
                        duration: 1100
                        easing.type: Easing.InOutSine
                    }
                }
            }
        }

        Item {
            visible: cell.ring
            width: Kirigami.Units.iconSizes.small
            height: width
            anchors.verticalCenter: parent.verticalCenter

            Rectangle {
                anchors.centerIn: parent
                width: Math.round(parent.width * 0.6)
                height: width
                radius: width / 2
                color: "transparent"
                border.width: Math.max(1, Math.round(parent.width / 10))
                border.color: cell.tint
            }
        }

        PlasmaComponents3.Label {
            visible: cell.label !== ""
            anchors.verticalCenter: parent.verticalCenter
            text: cell.label
            textFormat: Text.PlainText
            color: cell.tint
            font.pointSize: Kirigami.Theme.smallFont.pointSize
            font.bold: cell.emphasized
        }
    }
}
