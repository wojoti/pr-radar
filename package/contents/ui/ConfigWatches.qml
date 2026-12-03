pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls as QQC2
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import "config"
import "services"
import "config/configdata.mjs" as Data
import "config/preview.mjs" as Preview

ConfigPage {
    id: page

    property var watches: []
    property string loadError: ""
    property int currentIndex: -1
    property string queryText: ""
    property string nameText: ""
    property var previewResult: null
    property bool previewRunning: false
    property int previewSeq: 0
    property int previewRows: 5

    readonly property var current: currentIndex >= 0 && currentIndex < watches.length ? watches[currentIndex] : null
    readonly property var profiles: Data.parseProfiles(cfg_profilesJson).profiles
    readonly property var ctx: Data.makeCtx({
        defaultOwner: cfg_defaultOwner,
        aliasesJson: cfg_aliasesJson,
        ignoredAuthors: cfg_ignoredAuthors
    })
    readonly property var compiled: Data.compileQuery(queryText, ctx)
    readonly property var firstError: compiled.errors.length ? compiled.errors[0] : null
    readonly property var watchErrors: watches.map(w => {
        const r = Data.compileQuery(w.query, ctx);
        return r.ok ? "" : r.errors[0].code + ": " + r.errors[0].message;
    })
    readonly property bool queryUnsaved: current !== null && queryText !== current.query

    readonly property GhAuth defaultAuth: GhAuth {
        ghPath: page.cfg_ghPath || "gh"
    }
    readonly property GithubClient defaultClient: GithubClient {
        auth: page.defaultAuth
    }
    property var client: defaultClient

    function setWatches(list, select) {
        watches = list;
        cfg_watchesJson = Data.serializeWatches(list);
        if (select !== undefined)
            selectWatch(select);
    }

    function selectWatch(index) {
        currentIndex = watches.length ? Math.max(0, Math.min(index, watches.length - 1)) : -1;
        const w = current;
        nameText = w ? w.name : "";
        queryText = w ? w.query : "";
        nameField.text = nameText;
        queryField.text = queryText;
        cancelPreview();
    }

    function updateCurrent(fields) {
        if (!current)
            return;
        const list = watches.slice();
        list[currentIndex] = Object.assign({}, list[currentIndex], fields);
        setWatches(list);
    }

    function updateAt(index, fields) {
        const list = watches.slice();
        list[index] = Object.assign({}, list[index], fields);
        setWatches(list);
    }

    function addWatch() {
        const w = {
            id: Data.uniqueId("w-", watches.map(x => x.id)),
            name: Data.uniqueName("New watch", watches.map(x => x.name)),
            query: "review-requested:@me",
            profile: Data.defaultProfileForNewWatch(profiles),
            inBadge: true,
            enabled: true
        };
        setWatches(watches.concat([w]), watches.length);
        nameField.forceActiveFocus();
        nameField.selectAll();
    }

    function removeCurrent() {
        if (!current)
            return;
        const list = watches.slice();
        list.splice(currentIndex, 1);
        setWatches(list, Math.min(currentIndex, list.length - 1));
    }

    function moveCurrent(delta) {
        const to = currentIndex + delta;
        if (!current || to < 0 || to >= watches.length)
            return;
        setWatches(Data.moveItem(watches, currentIndex, to), to);
    }

    function editName(text) {
        nameText = text;
        const name = text.trim();
        if (name)
            updateCurrent({ name: name });
    }

    function editQuery(text) {
        queryText = text;
        cancelPreview();
        if (Data.compileQuery(text, ctx).ok)
            updateCurrent({ query: text.trim() });
    }

    function cancelPreview() {
        previewSeq += 1;
        previewRunning = false;
        previewResult = null;
    }

    function runPreview() {
        if (!compiled.ok || previewRunning)
            return;
        previewSeq += 1;
        const seq = previewSeq;
        const target = client;
        previewRunning = true;
        previewResult = null;
        Preview.runPreview((query, variables) => target.requestAsync(query, variables), compiled, {
            limit: cfg_resultLimit,
            ctx: ctx,
            maxRows: previewRows
        }).then(result => {
            if (seq !== page.previewSeq)
                return;
            page.previewRunning = false;
            page.previewResult = result;
        });
    }

    function highlightedQuery() {
        const seg = Data.errorSegments(queryText, firstError);
        const neg = String(Kirigami.Theme.negativeTextColor);
        const negBg = String(Kirigami.Theme.negativeBackgroundColor);
        const mark = seg.mark
            ? "<span style=\"background-color:" + negBg + "; color:" + neg + "; text-decoration:underline;\">" + Data.escapeHtml(seg.mark) + "</span>"
            : "<span style=\"color:" + neg + "; font-weight:bold;\">^</span>";
        return Data.escapeHtml(seg.before) + mark + Data.escapeHtml(seg.after);
    }

    function previewSummary() {
        const r = previewResult;
        if (!r)
            return "";
        if (!r.ok)
            return r.error.message;
        let text = r.local ? "GitHub " + r.total + " → after local filters " + r.matched : "GitHub " + r.total;
        if (r.local && r.fetched < r.total)
            text += " (local filters checked the first " + r.fetched + ")";
        return text;
    }

    function costText() {
        const r = previewResult;
        if (!r || !r.stats || !r.stats.requests)
            return "";
        let text = "Cost: " + r.stats.cost + (r.stats.cost === 1 ? " point" : " points") + " in " + r.stats.requests + (r.stats.requests === 1 ? " request" : " requests");
        if (r.stats.remaining !== null && r.stats.remaining !== undefined)
            text += " · " + r.stats.remaining + (r.stats.limit ? " of " + r.stats.limit : "") + " left";
        return text;
    }

    function rowText(row) {
        return row.repo + " #" + row.number + (row.isDraft ? " · draft" : "") + " · " + row.author + " · " + row.title;
    }

    Component.onCompleted: {
        const parsed = Data.parseWatches(cfg_watchesJson);
        watches = parsed.watches;
        loadError = parsed.error || "";
        selectWatch(0);
    }

    ColumnLayout {
        spacing: Kirigami.Units.largeSpacing

        Kirigami.InlineMessage {
            Layout.fillWidth: true
            visible: page.loadError !== ""
            type: Kirigami.MessageType.Warning
            text: page.loadError
        }

        QQC2.Frame {
            Layout.fillWidth: true
            padding: 1

            Column {
                id: watchColumn

                anchors.left: parent.left
                anchors.right: parent.right
                spacing: 0

                Repeater {
                    model: page.watches

                    delegate: QQC2.ItemDelegate {
                        id: row

                        required property var modelData
                        required property int index

                        objectName: "watchRow" + index
                        width: watchColumn.width
                        highlighted: index === page.currentIndex
                        onClicked: page.selectWatch(index)

                        contentItem: RowLayout {
                            spacing: Kirigami.Units.smallSpacing

                            QQC2.CheckBox {
                                objectName: "watchEnabled" + row.index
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
                                    Layout.fillWidth: true
                                    text: row.modelData.query
                                    font: Kirigami.Theme.fixedWidthFont
                                    elide: Text.ElideRight
                                    color: row.highlighted ? Kirigami.Theme.highlightedTextColor : Kirigami.Theme.textColor
                                    opacity: 0.8
                                }
                            }
                            Kirigami.Icon {
                                visible: page.watchErrors[row.index] !== ""
                                source: "dialog-error"
                                implicitWidth: Kirigami.Units.iconSizes.small
                                implicitHeight: Kirigami.Units.iconSizes.small
                                HoverHandler {
                                    id: errorHover
                                }
                                QQC2.ToolTip.visible: errorHover.hovered
                                QQC2.ToolTip.text: page.watchErrors[row.index] || ""
                            }
                            QQC2.Label {
                                text: {
                                    const i = Data.profileIndex(page.profiles, row.modelData.profile);
                                    return i >= 0 ? page.profiles[i].name : "missing profile";
                                }
                                opacity: 0.75
                            }
                            QQC2.Label {
                                visible: row.modelData.inBadge
                                text: "badge"
                                font: Kirigami.Theme.smallFont
                                opacity: 0.75
                                HoverHandler {
                                    id: badgeHover
                                }
                                QQC2.ToolTip.visible: badgeHover.hovered
                                QQC2.ToolTip.text: "Counted in the panel badge"
                            }
                        }
                    }
                }

                Item {
                    width: watchColumn.width
                    height: emptyMessage.implicitHeight + Kirigami.Units.largeSpacing * 2
                    visible: page.watches.length === 0

                    Kirigami.PlaceholderMessage {
                        id: emptyMessage

                        anchors.centerIn: parent
                        width: parent.width - Kirigami.Units.largeSpacing * 2
                        icon.name: "view-filter"
                        text: "No watches"
                        explanation: "The popup shows “No watches. Add one in settings.” until you add one."
                    }
                }
            }
        }

        RowLayout {
            spacing: Kirigami.Units.smallSpacing

            QQC2.Button {
                objectName: "addWatch"
                icon.name: "list-add"
                text: "Add"
                onClicked: page.addWatch()
            }
            QQC2.Button {
                objectName: "removeWatch"
                icon.name: "list-remove"
                text: "Remove"
                enabled: page.current !== null
                onClicked: page.removeCurrent()
            }
            QQC2.Button {
                objectName: "moveUp"
                icon.name: "go-up"
                text: "Up"
                enabled: page.currentIndex > 0
                onClicked: page.moveCurrent(-1)
            }
            QQC2.Button {
                objectName: "moveDown"
                icon.name: "go-down"
                text: "Down"
                enabled: page.current !== null && page.currentIndex < page.watches.length - 1
                onClicked: page.moveCurrent(1)
            }
        }

        Kirigami.FormLayout {
            Layout.fillWidth: true
            enabled: page.current !== null
            visible: page.current !== null

            Kirigami.Separator {
                Kirigami.FormData.isSection: true
                Kirigami.FormData.label: "Edit watch"
            }
            QQC2.TextField {
                id: nameField

                objectName: "watchName"
                Kirigami.FormData.label: "Name:"
                Layout.fillWidth: true
                onTextEdited: page.editName(text)
            }
            QQC2.Label {
                visible: page.nameText.trim() === "" && page.current !== null
                text: "A name is required; the watch keeps “" + (page.current ? page.current.name : "") + "”."
                color: Kirigami.Theme.negativeTextColor
            }
            QQC2.TextField {
                id: queryField

                objectName: "watchQuery"
                Kirigami.FormData.label: "Query:"
                Layout.fillWidth: true
                font: Kirigami.Theme.fixedWidthFont
                placeholderText: "e.g. mine, author:alice,bob org:acme, review-requested:@me"
                onTextEdited: page.editQuery(text)
            }
            QQC2.Label {
                objectName: "queryHighlight"
                Layout.fillWidth: true
                Layout.preferredWidth: Kirigami.Units.gridUnit * 20
                visible: page.firstError !== null && page.queryText !== ""
                textFormat: Text.RichText
                wrapMode: Text.WrapAnywhere
                font: Kirigami.Theme.fixedWidthFont
                text: page.firstError ? page.highlightedQuery() : ""
            }
            QQC2.Label {
                objectName: "queryStatus"
                Layout.fillWidth: true
                Layout.preferredWidth: Kirigami.Units.gridUnit * 20
                wrapMode: Text.Wrap
                color: page.compiled.ok ? Kirigami.Theme.positiveTextColor : Kirigami.Theme.negativeTextColor
                text: page.compiled.ok ? "✓ valid" : "✖ " + page.firstError.code + ": " + page.firstError.message
            }
            QQC2.Label {
                objectName: "queryUnsaved"
                Layout.fillWidth: true
                Layout.preferredWidth: Kirigami.Units.gridUnit * 20
                visible: !page.compiled.ok && page.queryUnsaved
                wrapMode: Text.Wrap
                font: Kirigami.Theme.smallFont
                color: Kirigami.Theme.neutralTextColor
                text: "Not saved while it has errors; the watch keeps: " + (page.current ? page.current.query : "")
            }
            Kirigami.SelectableLabel {
                objectName: "canonical"
                Kirigami.FormData.label: "Canonical:"
                Layout.fillWidth: true
                Layout.preferredWidth: Kirigami.Units.gridUnit * 20
                wrapMode: Text.WrapAnywhere
                font: Kirigami.Theme.fixedWidthFont
                text: page.compiled.canonical || "–"
            }
            Kirigami.SelectableLabel {
                objectName: "serverQuery"
                Kirigami.FormData.label: "GitHub:"
                Layout.fillWidth: true
                Layout.preferredWidth: Kirigami.Units.gridUnit * 20
                wrapMode: Text.WrapAnywhere
                font: Kirigami.Theme.fixedWidthFont
                text: page.compiled.ok ? page.compiled.server : "–"
            }
            Kirigami.SelectableLabel {
                objectName: "localPart"
                Kirigami.FormData.label: "Local:"
                Layout.fillWidth: true
                Layout.preferredWidth: Kirigami.Units.gridUnit * 20
                wrapMode: Text.WrapAnywhere
                font: Kirigami.Theme.fixedWidthFont
                text: page.compiled.ok && page.compiled.localText ? page.compiled.localText : "–"
            }
            QQC2.Label {
                objectName: "warnings"
                Kirigami.FormData.label: "Warnings:"
                Layout.fillWidth: true
                Layout.preferredWidth: Kirigami.Units.gridUnit * 20
                wrapMode: Text.Wrap
                color: page.compiled.warnings.length ? Kirigami.Theme.neutralTextColor : Kirigami.Theme.textColor
                text: page.compiled.warnings.length ? page.compiled.warnings.map(w => "⚠ " + w.code + ": " + w.message).join("\n") : "–"
            }
            RowLayout {
                Kirigami.FormData.label: "Results:"
                Layout.fillWidth: true
                Layout.preferredWidth: Kirigami.Units.gridUnit * 20
                spacing: Kirigami.Units.smallSpacing

                QQC2.Label {
                    objectName: "previewSummary"
                    Layout.fillWidth: true
                    Layout.preferredWidth: Kirigami.Units.gridUnit * 20
                    wrapMode: Text.Wrap
                    color: page.previewResult && !page.previewResult.ok ? Kirigami.Theme.negativeTextColor : Kirigami.Theme.textColor
                    text: page.previewRunning ? "Searching…" : (page.previewResult ? page.previewSummary() : "Not checked")
                }
                QQC2.BusyIndicator {
                    visible: page.previewRunning
                    running: page.previewRunning
                    implicitWidth: Kirigami.Units.iconSizes.smallMedium
                    implicitHeight: Kirigami.Units.iconSizes.smallMedium
                }
                QQC2.Button {
                    objectName: "previewButton"
                    icon.name: "view-preview"
                    text: "Preview"
                    enabled: page.compiled.ok && !page.previewRunning
                    onClicked: page.runPreview()
                    QQC2.ToolTip.visible: hovered
                    QQC2.ToolTip.text: page.compiled.localText
                        ? "Runs the search and fetches every result to apply the local filters (about 1 point per pull request)"
                        : "Runs one search on GitHub"
                }
            }
            QQC2.Label {
                Layout.fillWidth: true
                Layout.preferredWidth: Kirigami.Units.gridUnit * 20
                visible: page.previewResult !== null && page.previewResult.ok && page.previewResult.limitHit
                wrapMode: Text.Wrap
                color: Kirigami.Theme.neutralTextColor
                text: page.previewResult && page.previewResult.ok
                    ? "⚠ W-LIMIT: GitHub found " + page.previewResult.total + "; only the first " + page.previewResult.limit + " are watched (result limit on the General page)."
                    : ""
            }
            QQC2.Label {
                objectName: "previewRows"
                Layout.fillWidth: true
                Layout.preferredWidth: Kirigami.Units.gridUnit * 20
                visible: text !== ""
                elide: Text.ElideRight
                maximumLineCount: page.previewRows + 1
                text: {
                    const r = page.previewResult;
                    if (!r || !r.ok)
                        return "";
                    const lines = r.rows.map(row => page.rowText(row));
                    if (r.matched > r.rows.length)
                        lines.push("… and " + (r.matched - r.rows.length) + " more");
                    return lines.join("\n");
                }
            }
            QQC2.Label {
                objectName: "previewCost"
                visible: text !== ""
                font: Kirigami.Theme.smallFont
                opacity: 0.75
                text: page.costText()
            }
            RowLayout {
                Kirigami.FormData.label: "Notifications profile:"
                spacing: Kirigami.Units.smallSpacing

                QQC2.ComboBox {
                    id: profileCombo

                    objectName: "watchProfile"
                    readonly property int foundIndex: page.current ? Data.profileIndex(page.profiles, page.current.profile) : -1
                    model: {
                        const names = page.profiles.map(p => p.name);
                        if (page.current && foundIndex < 0)
                            names.push(page.current.profile ? "Missing profile: " + page.current.profile : "None");
                        return names;
                    }
                    function syncIndex() {
                        currentIndex = count > 0 ? (foundIndex >= 0 ? foundIndex : count - 1) : -1;
                    }
                    onModelChanged: {
                        syncIndex();
                        Qt.callLater(syncIndex);
                    }
                    onFoundIndexChanged: syncIndex()
                    Component.onCompleted: syncIndex()
                    onActivated: index => {
                        if (index < page.profiles.length)
                            page.updateCurrent({ profile: page.profiles[index].id });
                    }
                }
                QQC2.Label {
                    font: Kirigami.Theme.smallFont
                    opacity: 0.75
                    text: "Profiles are edited on the Notifications page."
                }
            }
            QQC2.CheckBox {
                objectName: "watchInBadge"
                Kirigami.FormData.label: "Options:"
                text: "Count in panel badge"
                checked: page.current ? page.current.inBadge : false
                onToggled: page.updateCurrent({ inBadge: checked })
            }
            QQC2.CheckBox {
                objectName: "watchEnabled"
                text: "Enabled"
                checked: page.current ? page.current.enabled : false
                onToggled: page.updateCurrent({ enabled: checked })
            }
        }
    }
}
