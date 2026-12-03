import QtQuick
import QtQuick.Controls as QQC2
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import "configdata.mjs" as Data

RowLayout {
    id: row

    property string eventId: ""
    property string label: ""
    property var cell: ({ blink: "off", popup: "off", sound: null })
    property var soundOptions: []
    property real labelWidth: Kirigami.Units.gridUnit * 8
    property real channelWidth: Kirigami.Units.gridUnit * 6

    signal edited(var cell)
    signal previewSound(string id)
    signal test()

    readonly property var normalized: Data.normalizeCell(cell, null)

    function change(fields) {
        edited(Object.assign({}, normalized, fields));
    }

    spacing: Kirigami.Units.smallSpacing

    QQC2.Label {
        Layout.preferredWidth: row.labelWidth
        visible: row.labelWidth > 0
        text: row.label
        elide: Text.ElideRight
        opacity: Data.isCellActive(row.normalized) ? 1 : 0.6
    }
    QQC2.ComboBox {
        id: blinkCombo

        objectName: "blink_" + row.eventId
        Layout.preferredWidth: row.channelWidth
        textRole: "text"
        model: Data.BLINK_OPTIONS
        currentIndex: Data.valueIndex(Data.BLINK_OPTIONS, row.normalized.blink)
        onActivated: index => row.change({ blink: Data.BLINK_OPTIONS[index].value })
    }
    QQC2.ComboBox {
        id: popupCombo

        objectName: "popup_" + row.eventId
        Layout.preferredWidth: row.channelWidth
        textRole: "text"
        model: Data.POPUP_OPTIONS
        currentIndex: Data.valueIndex(Data.POPUP_OPTIONS, row.normalized.popup)
        onActivated: index => row.change({ popup: Data.POPUP_OPTIONS[index].value })
    }
    SoundCombo {
        objectName: "sound_" + row.eventId
        Layout.fillWidth: true
        Layout.minimumWidth: Kirigami.Units.gridUnit * 7
        options: row.soundOptions
        value: row.normalized.sound || ""
        onPicked: id => row.change({ sound: id === "" ? null : id })
    }
    QQC2.ToolButton {
        objectName: "listen_" + row.eventId
        icon.name: "media-playback-start"
        enabled: row.normalized.sound !== null
        onClicked: row.previewSound(row.normalized.sound)
        QQC2.ToolTip.visible: hovered
        QQC2.ToolTip.text: "Play the sound"
    }
    QQC2.ToolButton {
        objectName: "test_" + row.eventId
        text: "Test"
        onClicked: row.test()
        QQC2.ToolTip.visible: hovered
        QQC2.ToolTip.text: "Run all channels of this event with example data"
    }
}
