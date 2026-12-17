pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import org.kde.plasma.components as PlasmaComponents3

import "components/uiformat.mjs" as Fmt

ColumnLayout {
    id: section

    property var sectionData: ({})
    property var actions: null
    property real now: Date.now()
    property string filterText: ""
    property var expandedMap: ({})
    property bool draftsCollapsed: true
    property int finishedHours: 24
    property string currentKey: ""

    signal toggleRequested(string key, bool open)
    signal rowActivated(string key)
    signal contextMenuRequested(var row, Item item, real x, real y)
    signal currentRowShown(Item item)

    readonly property string watchId: sectionData && sectionData.watchId != null ? String(sectionData.watchId) : ""
    readonly property bool filterActive: filterText.trim() !== ""
    readonly property var counts: sectionData && sectionData.counts ? sectionData.counts : ({})
    readonly property string errorText: sectionData && sectionData.error ? String(sectionData.error) : ""
    readonly property var warnings: Fmt.toArray(sectionData ? sectionData.warnings : null)
    readonly property bool limitHit: !!(sectionData && sectionData.limitHit) && !warnings.some(w => String(w).indexOf("LIMIT") >= 0)
    readonly property var rows: Fmt.filterRows(sectionData ? sectionData.rows : [], filterText)
    readonly property var groups: sectionData ? sectionData.groups : []
    readonly property var items: Fmt.groupedItems(rows, groups)
    readonly property var drafts: Fmt.filterRows(sectionData ? sectionData.drafts : [], filterText)
    readonly property var finished: Fmt.filterRows(sectionData ? sectionData.finished : [], filterText)
    readonly property var draftItems: Fmt.groupedItems(drafts, groups)
    readonly property var finishedItems: Fmt.groupedItems(finished, groups)
    readonly property int matchCount: rows.length + drafts.length + finished.length
    readonly property bool open: Fmt.partOpen(expandedMap, watchId, "section", true, filterActive)
    readonly property bool draftsOpen: Fmt.partOpen(expandedMap, watchId, "drafts", Fmt.partDefault("drafts", draftsCollapsed), filterActive)
    readonly property bool finishedOpen: Fmt.partOpen(expandedMap, watchId, "finished", false, filterActive)
    readonly property bool emptySection: matchCount === 0 && errorText === ""

    function keyFor(row): string {
        return Fmt.rowKey(watchId, row);
    }

    spacing: 0
    visible: !filterActive || matchCount > 0 || errorText !== ""

    RowLayout {
        Layout.fillWidth: true
        spacing: Kirigami.Units.smallSpacing

        PlasmaComponents3.ToolButton {
            Layout.fillWidth: true
            Layout.minimumWidth: 0
            icon.name: section.open ? "arrow-down" : "arrow-right"
            text: section.sectionData && section.sectionData.name ? String(section.sectionData.name) : "Watch"
            font.bold: true
            checkable: false
            enabled: !section.filterActive
            contentItem: RowLayout {
                spacing: Kirigami.Units.smallSpacing

                Kirigami.Icon {
                    Layout.preferredWidth: Kirigami.Units.iconSizes.small
                    Layout.preferredHeight: Kirigami.Units.iconSizes.small
                    source: section.open ? "arrow-down" : "arrow-right"
                }
                PlasmaComponents3.Label {
                    Layout.fillWidth: true
                    text: section.sectionData && section.sectionData.name ? String(section.sectionData.name) : "Watch"
                    textFormat: Text.PlainText
                    font.bold: true
                    elide: Text.ElideRight
                }
            }
            Accessible.name: text + (section.open ? ", expanded" : ", collapsed")
            onClicked: section.toggleRequested(section.watchId + "|section", !section.open)
        }

        PlasmaComponents3.Label {
            text: String(Number(section.counts.total ?? 0) || 0)
            textFormat: Text.PlainText
            font.pointSize: Kirigami.Theme.smallFont.pointSize
            color: Kirigami.Theme.disabledTextColor
        }

        Repeater {
            model: Fmt.summaryParts(section.counts)

            delegate: PlasmaComponents3.Label {
                required property var modelData

                text: "· " + modelData.text
                textFormat: Text.PlainText
                font.pointSize: Kirigami.Theme.smallFont.pointSize
                color: modelData.kind === "action" ? Kirigami.Theme.negativeTextColor : modelData.kind === "ready" ? Kirigami.Theme.positiveTextColor : Kirigami.Theme.neutralTextColor
            }
        }

        Item {
            Layout.preferredWidth: Kirigami.Units.smallSpacing
        }
    }

    ColumnLayout {
        Layout.fillWidth: true
        Layout.leftMargin: Kirigami.Units.gridUnit
        Layout.rightMargin: Kirigami.Units.smallSpacing
        visible: section.open
        spacing: 0

        RowLayout {
            Layout.fillWidth: true
            visible: section.errorText !== ""
            spacing: Kirigami.Units.smallSpacing

            Kirigami.Icon {
                Layout.alignment: Qt.AlignTop
                Layout.preferredWidth: Kirigami.Units.iconSizes.small
                Layout.preferredHeight: Kirigami.Units.iconSizes.small
                source: "dialog-error"
            }
            PlasmaComponents3.Label {
                Layout.fillWidth: true
                text: section.errorText
                textFormat: Text.PlainText
                wrapMode: Text.Wrap
                color: Kirigami.Theme.negativeTextColor
            }
        }

        Repeater {
            model: section.warnings

            delegate: RowLayout {
                id: warningRow

                required property var modelData

                Layout.fillWidth: true
                spacing: Kirigami.Units.smallSpacing

                Kirigami.Icon {
                    Layout.alignment: Qt.AlignTop
                    Layout.preferredWidth: Kirigami.Units.iconSizes.small
                    Layout.preferredHeight: Kirigami.Units.iconSizes.small
                    source: "data-warning"
                }
                PlasmaComponents3.Label {
                    Layout.fillWidth: true
                    text: String(warningRow.modelData)
                    textFormat: Text.PlainText
                    wrapMode: Text.Wrap
                    font.pointSize: Kirigami.Theme.smallFont.pointSize
                    color: Kirigami.Theme.neutralTextColor
                }
            }
        }

        PlasmaComponents3.Label {
            Layout.fillWidth: true
            visible: section.limitHit
            text: "Result limit reached, some pull requests may be missing. Narrow the query or raise the limit in settings."
            textFormat: Text.PlainText
            wrapMode: Text.Wrap
            font.pointSize: Kirigami.Theme.smallFont.pointSize
            color: Kirigami.Theme.neutralTextColor
        }

        PlasmaComponents3.Label {
            Layout.fillWidth: true
            Layout.topMargin: Kirigami.Units.smallSpacing
            Layout.bottomMargin: Kirigami.Units.smallSpacing
            visible: section.emptySection
            text: "No open pull requests"
            textFormat: Text.PlainText
            font.pointSize: Kirigami.Theme.smallFont.pointSize
            color: Kirigami.Theme.disabledTextColor
        }

        Repeater {
            model: section.items

            delegate: itemComponent
        }

        GroupHeader {
            visible: section.drafts.length > 0
            text: "Drafts (" + section.drafts.length + ")"
            open: section.draftsOpen
            enabled: !section.filterActive
            onToggleClicked: section.toggleRequested(section.watchId + "|drafts", !section.draftsOpen)
        }

        Repeater {
            model: section.draftsOpen ? section.draftItems : []

            delegate: itemComponent
        }

        GroupHeader {
            visible: section.finished.length > 0
            text: "Finished, last " + section.finishedHours + "h (" + section.finished.length + ")"
            open: section.finishedOpen
            enabled: !section.filterActive
            onToggleClicked: section.toggleRequested(section.watchId + "|finished", !section.finishedOpen)
        }

        Repeater {
            model: section.finishedOpen ? section.finishedItems : []

            delegate: itemComponent
        }
    }

    Component {
        id: itemComponent

        ColumnLayout {
            id: itemBlock

            required property var modelData

            readonly property bool isGroup: modelData.kind === "group"
            readonly property var groupRows: isGroup ? Fmt.toArray(modelData.rows) : []
            readonly property string part: isGroup ? Fmt.groupPart(modelData.key) : ""
            readonly property bool groupOpen: isGroup && Fmt.partOpen(section.expandedMap, section.watchId, part, true, section.filterActive)

            Layout.fillWidth: true
            spacing: 0

            RuleGroupHeader {
                visible: itemBlock.isGroup
                text: itemBlock.isGroup ? String(itemBlock.modelData.label) : ""
                rule: itemBlock.isGroup ? String(itemBlock.modelData.rule) : ""
                count: itemBlock.groupRows.length
                counts: itemBlock.isGroup ? itemBlock.modelData.counts : ({})
                open: itemBlock.groupOpen
                enabled: !section.filterActive
                onToggleClicked: section.toggleRequested(section.watchId + "|" + itemBlock.part, !itemBlock.groupOpen)
            }

            ColumnLayout {
                Layout.fillWidth: true
                Layout.leftMargin: itemBlock.isGroup ? Kirigami.Units.iconSizes.small + Kirigami.Units.smallSpacing : 0
                // An emptied layout keeps its last implicit height, so a collapsed group hides it instead.
                visible: !itemBlock.isGroup || itemBlock.groupOpen
                spacing: 0

                Repeater {
                    model: itemBlock.isGroup ? (itemBlock.groupOpen ? itemBlock.groupRows : []) : [itemBlock.modelData.row]

                    delegate: rowComponent
                }
            }
        }
    }

    Component {
        id: rowComponent

        PrDelegate {
            id: rowDelegate

            required property var modelData

            Layout.fillWidth: true
            row: modelData
            actions: section.actions
            now: section.now
            isCurrent: section.currentKey !== "" && section.currentKey === section.keyFor(modelData)
            onActivated: section.rowActivated(section.keyFor(modelData))
            onContextMenuRequested: (row, item, x, y) => {
                section.rowActivated(section.keyFor(modelData));
                section.contextMenuRequested(row, item, x, y);
            }
            onIsCurrentChanged: if (isCurrent) section.currentRowShown(rowDelegate)
            Component.onCompleted: if (isCurrent) section.currentRowShown(rowDelegate)
        }
    }

    component RuleGroupHeader: PlasmaComponents3.ToolButton {
        id: ruleHeader

        property bool open: true
        property string rule: ""
        property int count: 0
        property var counts: ({})

        signal toggleClicked()

        Layout.fillWidth: true
        Accessible.name: text + ", " + count + (open ? ", expanded" : ", collapsed")
        onClicked: toggleClicked()

        PlasmaComponents3.ToolTip {
            text: "Grouped by rule “" + ruleHeader.rule + "”"
        }

        contentItem: RowLayout {
            spacing: Kirigami.Units.smallSpacing

            Kirigami.Icon {
                Layout.preferredWidth: Kirigami.Units.iconSizes.small
                Layout.preferredHeight: Kirigami.Units.iconSizes.small
                source: ruleHeader.open ? "arrow-down" : "arrow-right"
            }
            PlasmaComponents3.Label {
                Layout.fillWidth: true
                Layout.minimumWidth: 0
                text: ruleHeader.text
                textFormat: Text.PlainText
                font.weight: Font.DemiBold
                elide: Text.ElideRight
            }
            PlasmaComponents3.Label {
                text: String(ruleHeader.count)
                textFormat: Text.PlainText
                font.pointSize: Kirigami.Theme.smallFont.pointSize
                color: Kirigami.Theme.disabledTextColor
            }
            Repeater {
                model: Fmt.summaryParts(ruleHeader.counts)

                delegate: PlasmaComponents3.Label {
                    required property var modelData

                    text: "· " + modelData.text
                    textFormat: Text.PlainText
                    font.pointSize: Kirigami.Theme.smallFont.pointSize
                    color: modelData.kind === "action" ? Kirigami.Theme.negativeTextColor : modelData.kind === "ready" ? Kirigami.Theme.positiveTextColor : Kirigami.Theme.neutralTextColor
                }
            }
        }
    }

    component GroupHeader: PlasmaComponents3.ToolButton {
        id: groupHeader

        property bool open: false

        signal toggleClicked()

        Layout.fillWidth: true
        font.pointSize: Kirigami.Theme.smallFont.pointSize
        Accessible.name: text + (open ? ", expanded" : ", collapsed")
        onClicked: toggleClicked()

        contentItem: RowLayout {
            spacing: Kirigami.Units.smallSpacing

            Kirigami.Icon {
                Layout.preferredWidth: Kirigami.Units.iconSizes.small
                Layout.preferredHeight: Kirigami.Units.iconSizes.small
                source: groupHeader.open ? "arrow-down" : "arrow-right"
            }
            PlasmaComponents3.Label {
                Layout.fillWidth: true
                text: groupHeader.text
                textFormat: Text.PlainText
                font: groupHeader.font
                color: Kirigami.Theme.disabledTextColor
                elide: Text.ElideRight
            }
        }
    }
}
