pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls as QQC2
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import "config"
import "config/configdata.mjs" as Data

ConfigPage {
    id: page

    property var rows: []
    property string loadError: ""

    readonly property var watches: Data.parseWatches(cfg_watchesJson).watches
    readonly property var ctx: Data.makeCtx({
        defaultOwner: cfg_defaultOwner,
        ignoredAuthors: cfg_ignoredAuthors
    })
    readonly property var validation: Data.validateAliases(rows, ctx, watches)
    readonly property var brokenWatches: {
        const c = Data.makeCtx({
            defaultOwner: cfg_defaultOwner,
            aliases: Data.aliasTable(rows)
        });
        const out = [];
        for (const w of watches) {
            const r = Data.compileQuery(w.query, c);
            if (!r.ok)
                out.push(w.name + ": " + r.errors[0].code + ": " + r.errors[0].message);
        }
        return out;
    }

    function setRows(list) {
        rows = list;
        cfg_aliasesJson = Data.serializeAliases(list);
    }

    function editRow(index, fields) {
        const list = rows.slice();
        list[index] = Object.assign({}, list[index], fields);
        setRows(list);
    }

    function addRow() {
        const names = rows.map(r => r.name);
        let name = "alias";
        let n = 1;
        while (names.indexOf(name) >= 0) {
            n += 1;
            name = "alias" + n;
        }
        setRows(rows.concat([
            {
                name: name,
                text: ""
            }
        ]));
    }

    function removeRow(index) {
        const list = rows.slice();
        list.splice(index, 1);
        setRows(list);
    }

    Component.onCompleted: {
        const parsed = Data.parseAliases(cfg_aliasesJson);
        rows = parsed.rows;
        loadError = parsed.error || "";
    }

    ColumnLayout {
        spacing: Kirigami.Units.largeSpacing

        Kirigami.InlineMessage {
            Layout.fillWidth: true
            visible: page.loadError !== ""
            type: Kirigami.MessageType.Warning
            text: page.loadError
        }

        QQC2.Label {
            Layout.fillWidth: true
            wrapMode: Text.Wrap
            text: "Write $name in a watch query. An alias is an expression, e.g. fronts → repo:acme/web,acme/app used as “$fronts -author:@me”, or a list of values, e.g. team → alice,bob used as “author:$team”. Aliases may use other aliases, up to 5 levels."
        }

        Column {
            id: rowColumn

            Layout.fillWidth: true
            spacing: Kirigami.Units.largeSpacing

            Repeater {
                model: page.rows.length

                delegate: ColumnLayout {
                    id: rowItem

                    required property int index
                    readonly property var result: page.validation[index] || {
                        errors: [],
                        usedBy: []
                    }

                    width: rowColumn.width
                    spacing: Kirigami.Units.smallSpacing

                    RowLayout {
                        Layout.fillWidth: true
                        spacing: Kirigami.Units.smallSpacing

                        QQC2.Label {
                            text: "$"
                            font: Kirigami.Theme.fixedWidthFont
                        }
                        QQC2.TextField {
                            objectName: "aliasName" + rowItem.index
                            Layout.preferredWidth: Kirigami.Units.gridUnit * 8
                            font: Kirigami.Theme.fixedWidthFont
                            placeholderText: "name"
                            Component.onCompleted: text = page.rows[rowItem.index].name
                            onTextEdited: page.editRow(rowItem.index, {
                                name: text.trim()
                            })
                        }
                        QQC2.Label {
                            text: "→"
                        }
                        QQC2.TextField {
                            objectName: "aliasText" + rowItem.index
                            Layout.fillWidth: true
                            font: Kirigami.Theme.fixedWidthFont
                            placeholderText: "alice,bob   or   repo:acme/web,acme/app"
                            Component.onCompleted: text = page.rows[rowItem.index].text
                            onTextEdited: page.editRow(rowItem.index, {
                                text: text
                            })
                        }
                        QQC2.ToolButton {
                            objectName: "aliasRemove" + rowItem.index
                            icon.name: "edit-delete"
                            onClicked: page.removeRow(rowItem.index)
                            QQC2.ToolTip.visible: hovered
                            QQC2.ToolTip.text: "Remove alias"
                        }
                    }
                    QQC2.Label {
                        objectName: "aliasStatus" + rowItem.index
                        Layout.fillWidth: true
                        Layout.leftMargin: Kirigami.Units.gridUnit
                        wrapMode: Text.Wrap
                        font: Kirigami.Theme.smallFont
                        color: rowItem.result.errors.length ? Kirigami.Theme.negativeTextColor : Kirigami.Theme.disabledTextColor
                        text: {
                            const r = rowItem.result;
                            if (r.errors.length)
                                return "✖ " + r.errors.join(" · ") + (r.saved ? "" : " (not saved)");
                            return r.usedBy.length ? "✓ Used by: " + r.usedBy.join(", ") : "✓ valid, not used yet";
                        }
                    }
                }
            }
        }

        Kirigami.PlaceholderMessage {
            Layout.fillWidth: true
            visible: page.rows.length === 0
            icon.name: "tag"
            text: "No aliases"
        }

        QQC2.Button {
            objectName: "addAlias"
            icon.name: "list-add"
            text: "Add alias"
            onClicked: page.addRow()
        }

        Kirigami.InlineMessage {
            objectName: "brokenWatches"
            Layout.fillWidth: true
            visible: page.brokenWatches.length > 0
            type: Kirigami.MessageType.Error
            text: "Watches with errors:\n" + page.brokenWatches.join("\n")
        }
    }
}
