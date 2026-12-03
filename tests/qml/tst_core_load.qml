pragma ComponentBehavior: Bound

import QtQuick
import QtQml.Models
import Qt.labs.folderlistmodel

QtObject {
    id: root

    readonly property var dirs: ["", "dsl/", "engine/", "events/", "github/", "model/"]
    readonly property url coreRoot: Qt.resolvedUrl("../../package/contents/core/")
    property int failures: 0

    function loadAll() {
        const files = [];
        for (let i = 0; i < lists.count; i++) {
            const model = lists.objectAt(i) as FolderListModel;
            for (let j = 0; j < model.count; j++)
                files.push(String(model.get(j, "fileUrl")));
        }
        files.sort();
        for (const file of files) {
            const name = file.slice(String(coreRoot).length);
            try {
                const probe = Qt.createQmlObject("import QtQuick\nimport \"" + file + "\" as M\nQtObject {}", root, name);
                probe.destroy();
                console.info("OK  ", name);
            } catch (e) {
                failures += 1;
                const errors = e.qmlErrors || [];
                const detail = errors.map(x => String(x.fileName || "").replace(String(coreRoot), "") + ":" + x.lineNumber + ":" + x.columnNumber + " " + x.message).join(" | ");
                console.info("FAIL", name, detail || e);
            }
        }
        console.info("modules:", files.length, "failures:", failures);
        Qt.quit();
    }

    readonly property Instantiator _lists: Instantiator {
        id: lists

        model: root.dirs
        delegate: FolderListModel {
            required property string modelData

            folder: String(root.coreRoot) + modelData
            nameFilters: ["*.mjs"]
            showDirs: false
        }
    }

    readonly property Timer _wait: Timer {
        interval: 100
        repeat: true
        running: true
        property int ticks: 0
        onTriggered: {
            ticks += 1;
            let ready = lists.count === root.dirs.length;
            for (let i = 0; ready && i < lists.count; i++)
                ready = (lists.objectAt(i) as FolderListModel).status === FolderListModel.Ready;
            if (ready || ticks > 50) {
                stop();
                root.loadAll();
            }
        }
    }
}
