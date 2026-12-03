import QtQuick
import org.kde.plasma.extras as PlasmaExtras

PlasmaExtras.Menu {
    id: menu

    property var actions: null
    property var row: null

    readonly property bool hasRow: row !== null && row !== undefined
    readonly property bool muted: hasRow && !!row.muted

    function call(name, a, b) {
        if (!actions || typeof actions[name] !== "function")
            return;
        if (b === undefined)
            actions[name](a);
        else
            actions[name](a, b);
    }

    function popupFor(rowData, item, x, y) {
        row = rowData;
        visualParent = item;
        if (x === undefined || y === undefined)
            openRelative();
        else
            open(x, y);
    }

    PlasmaExtras.MenuItem {
        text: "Open pull request"
        icon: "internet-services"
        enabled: menu.hasRow && !!menu.row.url
        onClicked: menu.call("openUrl", menu.row.url)
    }
    PlasmaExtras.MenuItem {
        text: "Open checks"
        icon: "run-build"
        enabled: menu.hasRow && !!menu.row.checksUrl
        onClicked: menu.call("openUrl", menu.row.checksUrl)
    }
    PlasmaExtras.MenuItem {
        text: "Open files changed"
        icon: "vcs-diff"
        enabled: menu.hasRow && !!menu.row.filesUrl
        onClicked: menu.call("openUrl", menu.row.filesUrl)
    }
    PlasmaExtras.MenuItem {
        separator: true
    }
    PlasmaExtras.MenuItem {
        text: "Copy URL"
        icon: "edit-copy"
        enabled: menu.hasRow && !!menu.row.url
        onClicked: menu.call("copyText", menu.row.url)
    }
    PlasmaExtras.MenuItem {
        text: "Copy branch name"
        icon: "vcs-branch"
        enabled: menu.hasRow && !!menu.row.head
        onClicked: menu.call("copyText", menu.row.head)
    }
    PlasmaExtras.MenuItem {
        separator: true
    }
    PlasmaExtras.MenuItem {
        text: menu.muted ? "Unmute notifications" : "Mute notifications"
        icon: menu.muted ? "notifications" : "notifications-disabled"
        enabled: menu.hasRow && !!menu.row.prId
        onClicked: menu.call("setMuted", menu.row.prId, !menu.muted)
    }
    PlasmaExtras.MenuItem {
        text: "Hide until it changes"
        icon: "view-hidden"
        enabled: menu.hasRow && !!menu.row.prId
        onClicked: menu.call("hidePr", menu.row.prId)
    }
    PlasmaExtras.MenuItem {
        text: "Refresh this PR"
        icon: "view-refresh"
        enabled: menu.hasRow && !!menu.row.prId
        onClicked: menu.call("refreshPr", menu.row.prId)
    }
}
