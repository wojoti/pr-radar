import QtQuick
import org.kde.kirigami as Kirigami
import org.kde.plasma.core as PlasmaCore
import org.kde.plasma.components as PlasmaComponents3

PlasmaCore.ToolTipArea {
    id: chip

    property string iconName: ""
    property string text: ""
    property color tint: Kirigami.Theme.disabledTextColor
    property string description: ""

    implicitWidth: row.implicitWidth + Kirigami.Units.smallSpacing * 2
    implicitHeight: row.implicitHeight + 2
    mainText: description
    textFormat: Text.PlainText
    active: description !== ""

    Accessible.role: Accessible.StaticText
    Accessible.name: description !== "" ? description : text

    Rectangle {
        anchors.fill: parent
        radius: height / 2
        color: "transparent"
        border.width: 1
        border.color: chip.tint
        opacity: 0.8
    }

    Row {
        id: row

        anchors.centerIn: parent
        spacing: Math.round(Kirigami.Units.smallSpacing / 2)

        Kirigami.Icon {
            visible: chip.iconName !== ""
            anchors.verticalCenter: parent.verticalCenter
            width: Kirigami.Units.iconSizes.small * 0.75
            height: width
            source: chip.iconName
            isMask: true
            color: chip.tint
        }

        PlasmaComponents3.Label {
            anchors.verticalCenter: parent.verticalCenter
            text: chip.text
            textFormat: Text.PlainText
            color: chip.tint
            font.pointSize: Kirigami.Theme.smallFont.pointSize
        }
    }
}
