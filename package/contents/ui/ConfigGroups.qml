pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls as QQC2
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import "config"
import "config/configdata.mjs" as Data

ConfigPage {
    id: page

    property var groups: []
    property string loadError: ""
    property int currentIndex: -1
    property string nameText: ""
    property string filterText: ""

    readonly property var current: currentIndex >= 0 && currentIndex < groups.length ? groups[currentIndex] : null
    readonly property var ctx: Data.makeCtx({
        defaultOwner: cfg_defaultOwner,
        aliasesJson: cfg_aliasesJson,
        ignoredAuthors: cfg_ignoredAuthors
    })
    readonly property var checks: groups.map(g => Data.checkGroup(g, ctx))
    readonly property var check: currentIndex >= 0 && currentIndex < checks.length ? checks[currentIndex] : null
    readonly property bool patternUsed: current !== null && Data.usesPattern(current.by)

    function setGroups(list, select) {
        groups = list;
        cfg_groupsJson = Data.serializeGroups(list);
        if (select !== undefined)
            selectGroup(select);
    }

    function selectGroup(index) {
        currentIndex = groups.length ? Math.max(0, Math.min(index, groups.length - 1)) : -1;
        const g = current;
        nameText = g ? g.name : "";
        filterText = g ? g.filter : "";
        nameField.text = nameText;
        filterField.text = filterText;
        patternField.text = g ? g.pattern : "";
    }

    function updateCurrent(fields) {
        if (!current)
            return;
        updateAt(currentIndex, fields);
    }

    function updateAt(index, fields) {
        const list = groups.slice();
        list[index] = Object.assign({}, list[index], fields);
        setGroups(list);
    }

    function addGroup() {
        const g = {
            id: Data.uniqueId("g-", groups.map(x => x.id)),
            name: Data.uniqueName("New group", groups.map(x => x.name)),
            filter: "",
            by: "repo",
            pattern: "",
            minSize: 1,
            enabled: true
        };
        setGroups(groups.concat([g]), groups.length);
        nameField.forceActiveFocus();
        nameField.selectAll();
    }

    function removeCurrent() {
        if (!current)
            return;
        const list = groups.slice();
        list.splice(currentIndex, 1);
        setGroups(list, Math.min(currentIndex, list.length - 1));
    }

    function moveCurrent(delta) {
        const to = currentIndex + delta;
        if (!current || to < 0 || to >= groups.length)
            return;
        setGroups(Data.moveItem(groups, currentIndex, to), to);
    }

    function editName(text) {
        nameText = text;
        const name = text.trim();
        if (name)
            updateCurrent({ name: name });
    }

    function editFilter(text) {
        filterText = text;
        updateCurrent({ filter: text.trim() });
    }

    function highlightedFilter() {
        const seg = Data.errorSegments(filterText, check ? check.filterError : null);
        const neg = String(Kirigami.Theme.negativeTextColor);
        const negBg = String(Kirigami.Theme.negativeBackgroundColor);
        const mark = seg.mark
            ? "<span style=\"background-color:" + negBg + "; color:" + neg + "; text-decoration:underline;\">" + Data.escapeHtml(seg.mark) + "</span>"
            : "<span style=\"color:" + neg + "; font-weight:bold;\">^</span>";
        return Data.escapeHtml(seg.before) + mark + Data.escapeHtml(seg.after);
    }

    Component.onCompleted: {
        const parsed = Data.parseGroups(cfg_groupsJson);
        groups = parsed.groups;
        loadError = parsed.error || "";
        selectGroup(0);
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
            text: "Groups gather pull requests inside every watch section, e.g. all pull requests of one task. A pull request goes to the first rule whose filter matches it. The main list, Drafts and Finished are grouped separately, and a group sits where its first pull request would be."
        }

        QQC2.Frame {
            Layout.fillWidth: true
            padding: 1

            Column {
                id: groupColumn

                anchors.left: parent.left
                anchors.right: parent.right
                spacing: 0

                Repeater {
                    model: page.groups

                    delegate: QQC2.ItemDelegate {
                        id: row

                        required property var modelData
                        required property int index

                        readonly property string error: page.checks[index] ? page.checks[index].error : ""

                        objectName: "groupRow" + index
                        width: groupColumn.width
                        highlighted: index === page.currentIndex
                        onClicked: page.selectGroup(index)

                        contentItem: RowLayout {
                            spacing: Kirigami.Units.smallSpacing

                            QQC2.CheckBox {
                                objectName: "groupEnabled" + row.index
                                checked: row.modelData.enabled
                                onToggled: page.updateAt(row.index, { enabled: checked })
                                QQC2.ToolTip.visible: hovered
                                QQC2.ToolTip.text: checked ? "Enabled" : "Disabled"
                            }
                            ColumnLayout {
                                Layout.fillWidth: true
                                spacing: 0

                                QQC2.Label {
                                    Layout.fillWidth: true
                                    text: row.modelData.name
                                    font.bold: row.highlighted
                                    elide: Text.ElideRight
                                    color: row.highlighted ? Kirigami.Theme.highlightedTextColor : row.modelData.enabled ? Kirigami.Theme.textColor : Kirigami.Theme.disabledTextColor
                                }
                                QQC2.Label {
                                    objectName: "groupSummary" + row.index
                                    Layout.fillWidth: true
                                    text: Data.groupSummary(row.modelData)
                                    font: Kirigami.Theme.fixedWidthFont
                                    elide: Text.ElideRight
                                    color: row.highlighted ? Kirigami.Theme.highlightedTextColor : Kirigami.Theme.textColor
                                    opacity: 0.8
                                }
                            }
                            Kirigami.Icon {
                                objectName: "groupError" + row.index
                                visible: row.error !== ""
                                source: "dialog-error"
                                implicitWidth: Kirigami.Units.iconSizes.small
                                implicitHeight: Kirigami.Units.iconSizes.small
                                HoverHandler {
                                    id: errorHover
                                }
                                QQC2.ToolTip.visible: errorHover.hovered
                                QQC2.ToolTip.text: row.error
                            }
                        }
                    }
                }

                Item {
                    width: groupColumn.width
                    height: emptyMessage.implicitHeight + Kirigami.Units.largeSpacing * 2
                    visible: page.groups.length === 0

                    Kirigami.PlaceholderMessage {
                        id: emptyMessage

                        anchors.centerIn: parent
                        width: parent.width - Kirigami.Units.largeSpacing * 2
                        icon.name: "view-group"
                        text: "No groups"
                        explanation: "Pull requests are listed without grouping."
                    }
                }
            }
        }

        RowLayout {
            spacing: Kirigami.Units.smallSpacing

            QQC2.Button {
                objectName: "addGroup"
                icon.name: "list-add"
                text: "Add"
                onClicked: page.addGroup()
            }
            QQC2.Button {
                objectName: "removeGroup"
                icon.name: "list-remove"
                text: "Remove"
                enabled: page.current !== null
                onClicked: page.removeCurrent()
            }
            QQC2.Button {
                objectName: "moveGroupUp"
                icon.name: "go-up"
                text: "Up"
                enabled: page.currentIndex > 0
                onClicked: page.moveCurrent(-1)
            }
            QQC2.Button {
                objectName: "moveGroupDown"
                icon.name: "go-down"
                text: "Down"
                enabled: page.current !== null && page.currentIndex < page.groups.length - 1
                onClicked: page.moveCurrent(1)
            }
        }

        Kirigami.FormLayout {
            Layout.fillWidth: true
            enabled: page.current !== null
            visible: page.current !== null

            Kirigami.Separator {
                Kirigami.FormData.isSection: true
                Kirigami.FormData.label: "Edit group rule"
            }
            QQC2.TextField {
                id: nameField

                objectName: "groupName"
                Kirigami.FormData.label: "Name:"
                Layout.fillWidth: true
                onTextEdited: page.editName(text)
            }
            QQC2.Label {
                visible: page.nameText.trim() === "" && page.current !== null
                text: "A name is required; the rule keeps “" + (page.current ? page.current.name : "") + "”."
                color: Kirigami.Theme.negativeTextColor
            }
            QQC2.TextField {
                id: filterField

                objectName: "groupFilter"
                Kirigami.FormData.label: "Filter:"
                Layout.fillWidth: true
                font: Kirigami.Theme.fixedWidthFont
                placeholderText: "empty: every pull request; e.g. title:*ACME-* repo:acme/*-front author:alice,bob"
                onTextEdited: page.editFilter(text)
            }
            QQC2.Label {
                objectName: "filterHighlight"
                Layout.fillWidth: true
                Layout.preferredWidth: Kirigami.Units.gridUnit * 20
                visible: !!(page.check && page.check.filterError) && page.filterText !== ""
                textFormat: Text.RichText
                wrapMode: Text.WrapAnywhere
                font: Kirigami.Theme.fixedWidthFont
                text: page.check && page.check.filterError ? page.highlightedFilter() : ""
            }
            QQC2.Label {
                objectName: "filterStatus"
                Layout.fillWidth: true
                Layout.preferredWidth: Kirigami.Units.gridUnit * 20
                wrapMode: Text.Wrap
                color: page.check && page.check.filterError ? Kirigami.Theme.negativeTextColor : Kirigami.Theme.positiveTextColor
                text: {
                    const c = page.check;
                    if (!c)
                        return "";
                    if (c.filterError)
                        return "✖ " + c.filterError.code + ": " + c.filterError.message;
                    const warn = c.warnings.length ? "  ⚠ " + c.warnings.join(" · ") : "";
                    return (page.filterText.trim() === "" ? "✓ every pull request" : "✓ valid") + warn;
                }
            }
            QQC2.Label {
                Layout.fillWidth: true
                Layout.preferredWidth: Kirigami.Units.gridUnit * 20
                wrapMode: Text.Wrap
                font: Kirigami.Theme.smallFont
                opacity: 0.75
                text: "Same syntax as watch queries, checked on the loaded pull requests: title (text, *wildcard* or /regex/), repo, author, label, branch, base, ci, review, … and $aliases. GitHub-only qualifiers such as involves: are not allowed."
            }
            QQC2.ComboBox {
                id: byCombo

                objectName: "groupBy"
                Kirigami.FormData.label: "Group by:"
                model: Data.GROUP_BY_OPTIONS.map(o => o.text)
                readonly property int wanted: page.current ? Data.valueIndex(Data.GROUP_BY_OPTIONS, page.current.by) : 0
                function syncIndex() {
                    currentIndex = wanted;
                }
                onWantedChanged: syncIndex()
                Component.onCompleted: syncIndex()
                onActivated: index => page.updateCurrent({ by: Data.GROUP_BY_OPTIONS[index].value })
            }
            QQC2.TextField {
                id: patternField

                objectName: "groupPattern"
                Kirigami.FormData.label: "Pattern:"
                Layout.fillWidth: true
                visible: page.patternUsed
                font: Kirigami.Theme.fixedWidthFont
                placeholderText: "regular expression, e.g. \\bACME-\\d+"
                onTextEdited: page.updateCurrent({ pattern: text })
            }
            QQC2.Label {
                objectName: "patternStatus"
                Layout.fillWidth: true
                Layout.preferredWidth: Kirigami.Units.gridUnit * 20
                visible: page.patternUsed
                wrapMode: Text.Wrap
                color: page.check && page.check.patternError ? Kirigami.Theme.negativeTextColor : Kirigami.Theme.positiveTextColor
                text: page.check && page.check.patternError ? "✖ " + page.check.patternError : "✓ valid; case is ignored and the whole match names the group"
            }
            QQC2.Label {
                objectName: "headerHint"
                Layout.fillWidth: true
                Layout.preferredWidth: Kirigami.Units.gridUnit * 20
                wrapMode: Text.Wrap
                font: Kirigami.Theme.smallFont
                opacity: 0.75
                text: page.current ? Data.groupHeaderHint(page.current) : ""
            }
            RowLayout {
                Kirigami.FormData.label: "Smallest group:"
                spacing: Kirigami.Units.smallSpacing

                QQC2.SpinBox {
                    objectName: "groupMinSize"
                    from: 1
                    to: 99
                    value: page.current ? page.current.minSize : 1
                    onValueModified: page.updateCurrent({ minSize: value })
                }
                QQC2.Label {
                    Layout.fillWidth: true
                    wrapMode: Text.Wrap
                    font: Kirigami.Theme.smallFont
                    opacity: 0.75
                    text: "pull requests; smaller groups stay plain rows and can match the next rule."
                }
            }
            QQC2.CheckBox {
                objectName: "groupEnabled"
                Kirigami.FormData.label: "Options:"
                text: "Enabled"
                checked: page.current ? page.current.enabled : false
                onToggled: page.updateCurrent({ enabled: checked })
            }
        }
    }
}
