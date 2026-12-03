pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls as QQC2
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import org.kde.plasma.core as PlasmaCore
import org.kde.plasma.components as PlasmaComponents3
import org.kde.plasma.extras as PlasmaExtras

import "components"
import "components/uiformat.mjs" as Fmt

PlasmaExtras.Representation {
    id: full

    property var viewModel: null
    property var actions: null
    property bool draftsCollapsed: configValue("draftsCollapsed", true)
    property int finishedHours: configValue("finishedHours", 24)

    property string filterText: ""
    property var expandedMap: ({})
    property string currentKey: ""
    property real now: Date.now()

    readonly property var sections: Fmt.toArray(viewModel ? viewModel.sections : null)
    readonly property var status: viewModel && viewModel.status ? viewModel.status : ({})
    readonly property bool refreshing: !!status.refreshing
    readonly property bool filterActive: filterText.trim() !== ""
    readonly property bool hasRows: Fmt.sectionsHaveRows(sections)
    readonly property bool hasErrors: sections.some(s => !!(s && s.error))
    readonly property var visibleRows: Fmt.visibleRows(sections, filterText, expandedMap, draftsCollapsed)
    readonly property string placeholder: {
        if (!viewModel)
            return "loading";
        if (status.authMissing && !hasRows)
            return "auth";
        if (sections.length === 0)
            return "noWatches";
        if (hasRows || hasErrors)
            return filterActive && visibleRows.length === 0 && !hasErrors ? "noMatch" : "";
        if (status.offlineSince && !status.lastSync)
            return "offline";
        if (status.lastError && !status.lastSync)
            return "failed";
        if (!status.lastSync)
            return "loading";
        return "empty";
    }
    readonly property bool showAuthBanner: !!status.authMissing && placeholder !== "auth"
    readonly property bool showOfflineBanner: !!status.offlineSince && placeholder !== "offline"
    readonly property bool showRateBanner: !!status.rateLow && !status.paused
    readonly property bool showPausedBanner: !!status.paused
    readonly property bool showErrorBanner: !!status.lastError && !status.offlineSince && !status.authMissing && placeholder !== "failed"
    readonly property string syncText: {
        if (refreshing)
            return "Refreshing…";
        const ago = Fmt.agoText(status.lastSync, now);
        if (status.paused)
            return ago !== "" ? "Paused · updated " + ago : "Paused";
        return ago !== "" ? "Updated " + ago : "Not updated yet";
    }

    function configValue(key, fallback) {
        const cfg = actions && actions.plasmoid ? actions.plasmoid.configuration : null;
        const value = cfg ? cfg[key] : undefined;
        return value === undefined || value === null ? fallback : value;
    }

    function clockTime(value): string {
        const ts = Fmt.toEpoch(value);
        return ts === null ? "" : Qt.formatTime(new Date(ts), "HH:mm");
    }

    function call(name, arg) {
        if (actions && typeof actions[name] === "function")
            actions[name](arg);
    }

    function refresh() {
        call("refresh");
    }

    function openSettings() {
        if (actions && typeof actions.openSettings === "function") {
            actions.openSettings();
            return;
        }
        const applet = actions ? actions.plasmoid : null;
        const action = applet && typeof applet.internalAction === "function" ? applet.internalAction("configure") : null;
        if (action)
            action.trigger();
    }

    function collapse() {
        if (actions && actions.expanded !== undefined)
            actions.expanded = false;
    }

    function setPart(key, open) {
        const map = Object.assign({}, expandedMap);
        map[key] = open;
        expandedMap = map;
    }

    function currentIndex(): int {
        for (let i = 0; i < visibleRows.length; i++) {
            if (visibleRows[i].key === currentKey)
                return i;
        }
        return -1;
    }

    function moveCurrent(step) {
        if (visibleRows.length === 0)
            return;
        const index = currentIndex();
        const next = index < 0 ? (step > 0 ? 0 : visibleRows.length - 1) : Math.max(0, Math.min(visibleRows.length - 1, index + step));
        currentKey = visibleRows[next].key;
    }

    function currentRow() {
        const index = currentIndex();
        return index < 0 ? null : visibleRows[index].row;
    }

    function openCurrent() {
        const row = currentRow() || (visibleRows.length > 0 ? visibleRows[0].row : null);
        if (row && row.url)
            call("openUrl", row.url);
    }

    function ensureVisible(item) {
        if (!item)
            return;
        const pos = item.mapToItem(flick.contentItem, 0, 0);
        if (pos.y < flick.contentY)
            flick.contentY = Math.max(0, pos.y);
        else if (pos.y + item.height > flick.contentY + flick.height)
            flick.contentY = Math.min(Math.max(0, flick.contentHeight - flick.height), pos.y + item.height - flick.height);
    }

    function handleKey(event) {
        if ((event.modifiers & Qt.ControlModifier) && event.key === Qt.Key_F) {
            searchField.forceActiveFocus();
            searchField.selectAll();
            event.accepted = true;
            return;
        }
        switch (event.key) {
        case Qt.Key_F5:
            refresh();
            break;
        case Qt.Key_Down:
            moveCurrent(1);
            break;
        case Qt.Key_Up:
            moveCurrent(-1);
            break;
        case Qt.Key_PageDown:
            moveCurrent(5);
            break;
        case Qt.Key_PageUp:
            moveCurrent(-5);
            break;
        case Qt.Key_Home:
            moveCurrent(-visibleRows.length);
            break;
        case Qt.Key_End:
            moveCurrent(visibleRows.length);
            break;
        case Qt.Key_Return:
        case Qt.Key_Enter:
            openCurrent();
            break;
        case Qt.Key_Menu:
            if (currentRow() && currentItem)
                contextMenu.popupFor(currentRow(), currentItem);
            break;
        case Qt.Key_Escape:
            if (filterText !== "") {
                searchField.text = "";
                filterText = "";
            } else if (actions && actions.expanded !== undefined)
                collapse();
            else
                return;
            break;
        default:
            return;
        }
        event.accepted = true;
    }

    property Item currentItem: null

    Layout.preferredWidth: Kirigami.Units.gridUnit * 34
    Layout.preferredHeight: Kirigami.Units.gridUnit * 40
    Layout.minimumWidth: Kirigami.Units.gridUnit * 20
    Layout.minimumHeight: Kirigami.Units.gridUnit * 14

    collapseMarginsHint: true
    focus: true
    Keys.onPressed: event => full.handleKey(event)

    onViewModelChanged: now = Date.now()
    onCurrentKeyChanged: if (currentKey === "") currentItem = null
    onVisibleRowsChanged: {
        if (currentKey !== "" && currentIndex() < 0)
            currentKey = "";
    }

    Timer {
        interval: 30000
        repeat: true
        running: full.visible && full.Window.window !== null && full.Window.window.visible
        onTriggered: full.now = Date.now()
    }

    Connections {
        target: full.Window.window
        ignoreUnknownSignals: true

        function onActiveChanged() {
            if (full.Window.window && full.Window.window.active && !searchField.activeFocus) {
                full.now = Date.now();
                full.forceActiveFocus();
            }
        }
    }

    PrContextMenu {
        id: contextMenu

        actions: full.actions
    }

    header: PlasmaExtras.PlasmoidHeading {
        contentItem: ColumnLayout {
            spacing: Kirigami.Units.smallSpacing

            RowLayout {
                Layout.fillWidth: true
                spacing: Kirigami.Units.smallSpacing

                Kirigami.Heading {
                    Layout.fillWidth: true
                    Layout.leftMargin: Kirigami.Units.smallSpacing
                    level: 3
                    text: "PR Radar"
                    textFormat: Text.PlainText
                    elide: Text.ElideRight
                }

                PlasmaCore.ToolTipArea {
                    implicitWidth: syncLabel.implicitWidth
                    implicitHeight: syncLabel.implicitHeight
                    mainText: full.status.lastSync ? "Last sync at " + full.clockTime(full.status.lastSync) : "No successful sync yet"
                    textFormat: Text.PlainText

                    PlasmaComponents3.Label {
                        id: syncLabel

                        text: full.syncText
                        textFormat: Text.PlainText
                        font.pointSize: Kirigami.Theme.smallFont.pointSize
                        color: Kirigami.Theme.disabledTextColor
                    }
                }

                Item {
                    implicitWidth: refreshButton.implicitWidth
                    implicitHeight: refreshButton.implicitHeight

                    PlasmaComponents3.ToolButton {
                        id: refreshButton

                        anchors.fill: parent
                        visible: !full.refreshing
                        icon.name: "view-refresh"
                        display: QQC2.AbstractButton.IconOnly
                        text: "Refresh"
                        onClicked: full.refresh()

                        PlasmaComponents3.ToolTip {
                            text: "Refresh (F5)"
                        }
                    }

                    PlasmaComponents3.BusyIndicator {
                        anchors.centerIn: parent
                        width: Kirigami.Units.iconSizes.smallMedium
                        height: width
                        visible: full.refreshing
                        running: visible
                        Accessible.name: "Refreshing"
                    }
                }

                PlasmaComponents3.ToolButton {
                    icon.name: "configure"
                    display: QQC2.AbstractButton.IconOnly
                    text: "Configure PR Radar…"
                    onClicked: full.openSettings()

                    PlasmaComponents3.ToolTip {
                        text: "Configure PR Radar…"
                    }
                }
            }

            PlasmaExtras.SearchField {
                id: searchField

                Layout.fillWidth: true
                placeholderText: "Filter…"
                onTextChanged: full.filterText = text
                Keys.onDownPressed: event => {
                    full.forceActiveFocus();
                    full.moveCurrent(1);
                }
                Keys.onReturnPressed: event => full.openCurrent()
                Keys.onEnterPressed: event => full.openCurrent()
                Keys.onEscapePressed: event => {
                    if (text !== "") {
                        text = "";
                        event.accepted = true;
                    } else {
                        full.forceActiveFocus();
                        event.accepted = false;
                    }
                }
            }
        }
    }

    contentItem: Item {
        PlasmaComponents3.ScrollView {
            id: scrollView

            anchors.fill: parent
            visible: full.placeholder === ""
            PlasmaComponents3.ScrollBar.horizontal.policy: PlasmaComponents3.ScrollBar.AlwaysOff

            Flickable {
                id: flick

                contentWidth: width
                contentHeight: column.implicitHeight
                clip: true
                boundsBehavior: Flickable.StopAtBounds

                ColumnLayout {
                    id: column

                    x: Kirigami.Units.smallSpacing
                    width: flick.width - Kirigami.Units.smallSpacing * 2
                    spacing: Kirigami.Units.smallSpacing

                    Repeater {
                        model: full.sections

                        delegate: WatchSection {
                            required property var modelData

                            Layout.fillWidth: true
                            sectionData: modelData
                            actions: full.actions
                            now: full.now
                            filterText: full.filterText
                            expandedMap: full.expandedMap
                            draftsCollapsed: full.draftsCollapsed
                            finishedHours: full.finishedHours
                            currentKey: full.currentKey
                            onToggleRequested: (key, open) => full.setPart(key, open)
                            onRowActivated: key => full.currentKey = key
                            onContextMenuRequested: (row, item, x, y) => contextMenu.popupFor(row, item, x, y)
                            onCurrentRowShown: item => {
                                full.currentItem = item;
                                full.ensureVisible(item);
                            }
                        }
                    }

                    Item {
                        Layout.preferredHeight: Kirigami.Units.smallSpacing
                    }
                }
            }
        }

        PlasmaExtras.PlaceholderMessage {
            id: placeholderMessage

            anchors.centerIn: parent
            width: parent.width - Kirigami.Units.gridUnit * 4
            visible: full.placeholder !== ""
            iconName: {
                switch (full.placeholder) {
                case "auth":
                    return "dialog-password";
                case "noWatches":
                    return "configure";
                case "offline":
                    return "network-disconnect";
                case "failed":
                    return "dialog-error";
                case "noMatch":
                    return "edit-find";
                case "loading":
                    return "view-refresh";
                default:
                    return "vcs-merge-request";
                }
            }
            text: {
                switch (full.placeholder) {
                case "auth":
                    return "GitHub CLI is not logged in";
                case "noWatches":
                    return "No watches";
                case "offline":
                    return "Offline";
                case "failed":
                    return "Refresh failed";
                case "noMatch":
                    return "No pull requests match the filter";
                case "loading":
                    return "Loading pull requests…";
                default:
                    return "No open pull requests";
                }
            }
            explanation: {
                switch (full.placeholder) {
                case "auth":
                    return "Run `gh auth login` in a terminal, then retry.";
                case "noWatches":
                    return "Add one in settings.";
                case "offline":
                    return full.status.offlineSince ? "No connection since " + full.clockTime(full.status.offlineSince) + "." : "";
                case "failed":
                    return String(full.status.lastError || "");
                default:
                    return "";
                }
            }
            helpfulAction: {
                switch (full.placeholder) {
                case "auth":
                case "offline":
                case "failed":
                    return retryAction;
                case "noWatches":
                    return configureAction;
                default:
                    return null;
                }
            }
        }

        QQC2.Action {
            id: retryAction

            text: "Retry"
            icon.name: "view-refresh"
            enabled: !full.refreshing
            onTriggered: full.refresh()
        }

        QQC2.Action {
            id: configureAction

            text: "Configure…"
            icon.name: "configure"
            onTriggered: full.openSettings()
        }
    }

    footer: PlasmaExtras.PlasmoidHeading {
        position: PlasmaComponents3.ToolBar.Footer
        visible: full.showAuthBanner || full.showOfflineBanner || full.showRateBanner || full.showPausedBanner || full.showErrorBanner

        contentItem: ColumnLayout {
            spacing: Kirigami.Units.smallSpacing

            Kirigami.InlineMessage {

                Layout.fillWidth: true
                visible: full.showAuthBanner
                type: Kirigami.MessageType.Error
                text: "GitHub CLI is not logged in. Run `gh auth login`."
                actions: [
                    Kirigami.Action {
                        text: "Retry"
                        icon.name: "view-refresh"
                        enabled: !full.refreshing
                        onTriggered: full.refresh()
                    }
                ]
            }

            Kirigami.InlineMessage {

                Layout.fillWidth: true
                visible: full.showOfflineBanner
                type: Kirigami.MessageType.Warning
                text: "Offline since " + full.clockTime(full.status.offlineSince) + ", showing last data"
            }

            Kirigami.InlineMessage {

                Layout.fillWidth: true
                visible: full.showRateBanner
                type: Kirigami.MessageType.Warning
                text: Fmt.rateLowText(full.status.rateLow)
            }

            Kirigami.InlineMessage {

                Layout.fillWidth: true
                visible: full.showPausedBanner
                type: Kirigami.MessageType.Information
                text: Fmt.pausedText(full.status.paused) + (full.status.rateLow ? ", GitHub API rate limit low" : "")
            }

            Kirigami.InlineMessage {

                Layout.fillWidth: true
                visible: full.showErrorBanner
                type: Kirigami.MessageType.Error
                text: "Last refresh failed: " + String(full.status.lastError || "")
            }
        }
    }
}
