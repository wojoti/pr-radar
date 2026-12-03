pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import org.kde.plasma.core as PlasmaCore
import org.kde.plasma.components as PlasmaComponents3
import org.kde.plasma.extras as PlasmaExtras

import "components"
import "components/uiformat.mjs" as Fmt

MouseArea {
    id: delegate

    property var row: ({})
    property var actions: null
    property real now: Date.now()
    property bool isCurrent: false

    signal activated()
    signal contextMenuRequested(var row, Item item, real x, real y)

    readonly property string level: row && row.level ? String(row.level) : "waiting"
    readonly property bool isDraft: !!(row && row.isDraft)
    readonly property bool isFinished: level === "finished"
    readonly property bool dimmed: isDraft || isFinished
    readonly property string ci: Fmt.normalizeCi(row ? row.ci : null)
    readonly property string ciDetail: Fmt.optionalFailingText(row ? row.ciOptionalFailing : null)
    readonly property string conflict: Fmt.normalizeConflict(row ? row.conflict : null)
    readonly property var review: Fmt.normalizeReview(row ? row.review : null)
    readonly property string reviewKind: Fmt.reviewKind(review)
    readonly property int unresolved: row && row.threads ? (Number(row.threads.unresolved) || 0) : 0
    readonly property int unanswered: row && row.threads ? (Number(row.threads.unanswered) || 0) : 0
    readonly property var unseen: Fmt.toArray(row ? row.unseen : null)
    readonly property var reasons: Fmt.toArray(row ? row.reasons : null)
    readonly property bool showReasons: reasons.length > 0 && (level === "action" || level === "ready")
    readonly property string finishedState: row && row.state ? String(row.state).toLowerCase() : ""
    readonly property color levelColor: {
        if (dimmed)
            return Kirigami.Theme.disabledTextColor;
        switch (level) {
        case "action":
            return Kirigami.Theme.negativeTextColor;
        case "ready":
            return Kirigami.Theme.positiveTextColor;
        default:
            return Kirigami.Theme.neutralTextColor;
        }
    }
    readonly property string metaText: {
        const parts = [];
        if (row && row.showAuthor && row.author)
            parts.push(String(row.author));
        const age = Fmt.shortAge(row ? row.updatedAt : null, now);
        if (age !== "")
            parts.push(age);
        return parts.length ? " · " + parts.join(" · ") : "";
    }
    readonly property string tooltipText: {
        const base = row && row.tooltip ? String(row.tooltip) : "";
        const fresh = base.indexOf("New: ") >= 0 ? "" : Fmt.unseenText(unseen);
        return [base, fresh].filter(x => x !== "").join("\n");
    }

    function open() {
        if (row && row.url && actions && typeof actions.openUrl === "function")
            actions.openUrl(row.url);
        activated();
    }

    function openInBackground() {
        if (row && row.url && actions) {
            if (typeof actions.openUrlInBackground === "function")
                actions.openUrlInBackground(row.url);
            else if (typeof actions.openUrl === "function")
                actions.openUrl(row.url);
        }
        activated();
    }

    implicitWidth: Kirigami.Units.gridUnit * 20
    implicitHeight: layout.implicitHeight + Kirigami.Units.smallSpacing * 2
    acceptedButtons: Qt.LeftButton | Qt.MiddleButton | Qt.RightButton
    hoverEnabled: true

    Accessible.role: Accessible.ListItem
    Accessible.name: row && row.title ? String(row.title) : ""
    Accessible.description: [(row && row.repoShort ? row.repoShort : "") + " #" + (row ? row.number : ""), Fmt.levelLabel(level), Fmt.ciText(ci), reasons.join(", ")].filter(x => x !== "").join(", ")
    Accessible.onPressAction: open()

    onClicked: mouse => {
        if (mouse.button === Qt.RightButton)
            contextMenuRequested(row, delegate, mouse.x, mouse.y);
        else if (mouse.button === Qt.MiddleButton)
            openInBackground();
        else
            open();
    }
    onPressAndHold: mouse => contextMenuRequested(row, delegate, mouse.x, mouse.y)

    PlasmaExtras.Highlight {
        anchors.fill: parent
        visible: delegate.containsMouse || delegate.isCurrent
        hovered: true
        pressed: delegate.pressed
    }

    RowLayout {
        id: layout

        anchors.left: parent.left
        anchors.right: parent.right
        anchors.verticalCenter: parent.verticalCenter
        anchors.leftMargin: Kirigami.Units.smallSpacing
        anchors.rightMargin: Kirigami.Units.smallSpacing
        spacing: Kirigami.Units.smallSpacing

        PlasmaCore.ToolTipArea {
            Layout.fillHeight: true
            Layout.preferredWidth: Kirigami.Units.smallSpacing * 2
            mainText: delegate.isDraft ? "Draft" : Fmt.levelLabel(delegate.level)
            textFormat: Text.PlainText

            Rectangle {
                anchors.horizontalCenter: parent.horizontalCenter
                anchors.top: parent.top
                anchors.bottom: parent.bottom
                width: Math.max(2, Math.round(Kirigami.Units.smallSpacing * 0.75))
                radius: width / 2
                color: delegate.levelColor
            }
        }

        Row {
            id: cells

            Layout.alignment: Qt.AlignTop
            Layout.topMargin: Math.max(0, Math.round((titleLabel.implicitHeight - Kirigami.Units.iconSizes.small) / 2))
            spacing: Kirigami.Units.smallSpacing

            StateCell {
                width: Kirigami.Units.iconSizes.small
                iconName: delegate.ci === "passing" ? "dialog-ok-apply" : delegate.ci === "failing" ? "dialog-close" : ""
                dot: delegate.ci === "pending"
                pulse: delegate.ci === "pending"
                label: delegate.ci === "none" ? "–" : ""
                tint: delegate.ci === "passing" ? Kirigami.Theme.positiveTextColor : delegate.ci === "failing" ? Kirigami.Theme.negativeTextColor : delegate.ci === "pending" ? Kirigami.Theme.neutralTextColor : Kirigami.Theme.disabledTextColor
                description: Fmt.ciText(delegate.ci)
                detail: delegate.ciDetail
            }

            StateCell {
                width: Kirigami.Units.iconSizes.small
                iconName: delegate.conflict === "yes" ? "emblem-important-symbolic" : ""
                label: delegate.conflict === "unknown" ? "?" : ""
                tint: delegate.conflict === "yes" ? Kirigami.Theme.negativeTextColor : Kirigami.Theme.disabledTextColor
                description: delegate.conflict === "yes" ? "Merge conflict" + (delegate.row && delegate.row.base ? " with " + delegate.row.base : "") : delegate.conflict === "unknown" ? "Mergeability is being computed" : ""
            }

            StateCell {
                width: Kirigami.Units.iconSizes.small * 2
                iconName: delegate.reviewKind === "changes" ? "document-edit" : delegate.reviewKind === "approved" ? "dialog-ok-apply" : ""
                ring: delegate.reviewKind === "required"
                label: delegate.reviewKind === "approved" && delegate.review.approvals > 0 ? String(delegate.review.approvals) : ""
                tint: delegate.reviewKind === "changes" ? Kirigami.Theme.negativeTextColor : delegate.reviewKind === "approved" ? Kirigami.Theme.positiveTextColor : Kirigami.Theme.neutralTextColor
                description: delegate.reviewKind === "none" ? "" : Fmt.reviewText(delegate.review)
            }

            StateCell {
                width: Kirigami.Units.iconSizes.small * 2
                iconName: delegate.unresolved > 0 ? "edit-comment" : ""
                label: delegate.unresolved > 0 ? String(delegate.unresolved) : ""
                emphasized: delegate.unanswered > 0
                tint: delegate.unanswered > 0 ? Kirigami.Theme.negativeTextColor : Kirigami.Theme.textColor
                description: delegate.unresolved > 0 ? Fmt.threadsText(delegate.row ? delegate.row.threads : null) : ""
            }
        }

        PlasmaCore.ToolTipArea {
            Layout.fillWidth: true
            implicitHeight: textColumn.implicitHeight
            mainText: delegate.row && delegate.row.title ? String(delegate.row.title) : ""
            subText: delegate.tooltipText
            textFormat: Text.PlainText

            ColumnLayout {
                id: textColumn

                anchors.left: parent.left
                anchors.right: parent.right
                spacing: 0

                RowLayout {
                    Layout.fillWidth: true
                    spacing: Kirigami.Units.smallSpacing

                    Rectangle {
                        visible: delegate.unseen.length > 0
                        Layout.alignment: Qt.AlignVCenter
                        implicitWidth: Math.round(Kirigami.Units.smallSpacing * 1.75)
                        implicitHeight: implicitWidth
                        radius: width / 2
                        color: Kirigami.Theme.highlightColor
                        Accessible.role: Accessible.Indicator
                        Accessible.name: Fmt.unseenText(delegate.unseen)
                    }

                    PlasmaComponents3.Label {
                        id: titleLabel

                        Layout.fillWidth: true
                        text: delegate.row && delegate.row.title ? String(delegate.row.title) : ""
                        textFormat: Text.PlainText
                        elide: Text.ElideRight
                        maximumLineCount: 1
                        font.bold: delegate.level === "action" && !delegate.dimmed
                        color: delegate.dimmed ? Kirigami.Theme.disabledTextColor : Kirigami.Theme.textColor
                    }

                    Chip {
                        visible: delegate.row && !!delegate.row.queue
                        iconName: "format-list-ordered"
                        text: delegate.row && delegate.row.queue && delegate.row.queue.position != null ? String(delegate.row.queue.position) : "queue"
                        tint: Kirigami.Theme.neutralTextColor
                        description: Fmt.queueText(delegate.row ? delegate.row.queue : null)
                    }

                    Chip {
                        visible: delegate.isDraft
                        text: "draft"
                        tint: Kirigami.Theme.disabledTextColor
                        description: "Draft pull request"
                    }

                    Chip {
                        visible: delegate.isFinished && delegate.finishedState !== ""
                        text: delegate.finishedState
                        tint: delegate.finishedState === "merged" ? Kirigami.Theme.positiveTextColor : Kirigami.Theme.disabledTextColor
                        description: delegate.finishedState === "merged" ? "Merged" : "Closed without merging"
                    }
                }

                RowLayout {
                    Layout.fillWidth: true
                    spacing: 0

                    PlasmaComponents3.Label {
                        text: (delegate.row && delegate.row.repoShort ? delegate.row.repoShort : delegate.row && delegate.row.repo ? delegate.row.repo : "") + " #" + (delegate.row && delegate.row.number != null ? delegate.row.number : "")
                        textFormat: Text.PlainText
                        font.pointSize: Kirigami.Theme.smallFont.pointSize
                        color: Kirigami.Theme.disabledTextColor
                    }

                    Kirigami.Icon {
                        visible: !!(delegate.row && delegate.row.muted)
                        Layout.leftMargin: Math.round(Kirigami.Units.smallSpacing / 2)
                        Layout.preferredWidth: Kirigami.Units.iconSizes.small
                        Layout.preferredHeight: Kirigami.Units.iconSizes.small
                        source: "notifications-disabled"
                        isMask: true
                        color: Kirigami.Theme.disabledTextColor
                        Accessible.name: "Notifications muted"
                    }

                    PlasmaComponents3.Label {
                        visible: text !== ""
                        text: delegate.metaText
                        textFormat: Text.PlainText
                        font.pointSize: Kirigami.Theme.smallFont.pointSize
                        color: Kirigami.Theme.disabledTextColor
                    }

                    PlasmaComponents3.Label {
                        Layout.fillWidth: true
                        visible: delegate.showReasons
                        text: " · " + delegate.reasons.join(" · ")
                        textFormat: Text.PlainText
                        elide: Text.ElideRight
                        maximumLineCount: 1
                        font.pointSize: Kirigami.Theme.smallFont.pointSize
                        color: delegate.dimmed ? Kirigami.Theme.disabledTextColor : delegate.level === "ready" ? Kirigami.Theme.positiveTextColor : Kirigami.Theme.negativeTextColor
                    }

                    Item {
                        visible: !delegate.showReasons
                        Layout.fillWidth: true
                    }
                }
            }
        }
    }
}
