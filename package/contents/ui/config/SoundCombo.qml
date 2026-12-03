pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls as QQC2
import QtQuick.Dialogs
import "configdata.mjs" as Data

QQC2.ComboBox {
    id: combo

    property var options: []
    property string value: ""
    property var fileDialog: null

    signal picked(string id)

    textRole: "text"
    model: options

    function syncIndex() {
        currentIndex = Data.optionIndex(options, value);
    }

    function chooseFile() {
        if (!fileDialog)
            fileDialog = dialogComponent.createObject(combo);
        fileDialog.open();
    }

    onOptionsChanged: {
        syncIndex();
        Qt.callLater(syncIndex);
    }
    onValueChanged: syncIndex()
    Component.onCompleted: syncIndex()

    onActivated: index => {
        const option = options[index];
        if (!option)
            return;
        if (option.id === Data.CHOOSE_FILE) {
            syncIndex();
            chooseFile();
            return;
        }
        picked(option.id);
    }

    QQC2.ToolTip.visible: hovered && displayText.length > 18
    QQC2.ToolTip.text: displayText

    Component {
        id: dialogComponent

        FileDialog {
            title: "Choose a sound file"
            nameFilters: ["Sound files (*.wav *.oga *.ogg *.flac *.mp3)", "All files (*)"]
            onAccepted: {
                const id = Data.fileSoundId(selectedFile);
                if (id)
                    combo.picked(id);
            }
        }
    }
}
