pragma ComponentBehavior: Bound

import QtQuick
import QtCore
import org.kde.notification
import "../../core/github/weburl.mjs" as WebUrl

QtObject {
    id: notifier

    property string componentName: "prradar"
    property string fallbackComponentName: "plasma_workspace"
    property string fallbackEventId: "notification"
    property bool forceFallback: false
    property string iconName: "vcs-merge-request"
    property bool openUrls: true

    readonly property bool notifyrcInstalled: String(StandardPaths.locate(StandardPaths.GenericDataLocation, "knotifications6/" + componentName + ".notifyrc")) !== ""
    readonly property bool usingFallback: forceFallback || !notifyrcInstalled
    readonly property int liveCount: priv.live.length

    signal activated(string prId, string eventId, string action)

    function prepare(popup) {
        return popupFactory.createObject(notifier, {
            popup: popup,
            componentName: usingFallback ? fallbackComponentName : componentName,
            eventId: usingFallback ? fallbackEventId : popup.eventId,
            title: popup.title || "",
            text: priv.escapeMarkup(popup.text || ""),
            iconName: iconName,
            urgency: Notification.NormalUrgency,
            flags: popup.persistent ? Notification.Persistent : Notification.CloseOnTimeout
        }) as Notification;
    }

    function show(popup) {
        const n = prepare(popup);
        priv.live = priv.live.concat([n]);
        n.sendEvent();
        return n;
    }

    function closeAll() {
        for (const n of priv.live)
            n.close();
    }

    readonly property QtObject _private: QtObject {
        id: priv

        property var live: []

        // Plasma renders the notification body as markup, so PR titles must not be able to inject tags.
        function escapeMarkup(text) {
            return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
        }

        function release(n) {
            if (n.released)
                return;
            n.released = true;
            priv.live = priv.live.filter(x => x !== n);
            Qt.callLater(() => n.destroy());
        }

        function trigger(n, action) {
            const popup = n.popup || {};
            let url = "";
            if (action === "default")
                url = popup.url || "";
            else if (action === "openChecks")
                url = popup.checksUrl || "";
            if (url && notifier.openUrls && WebUrl.isGithubWebUrl(url))
                Qt.openUrlExternally(url);
            notifier.activated(popup.prId || "", popup.eventId || "", action);
        }
    }

    readonly property Component _popupFactory: Component {
        id: popupFactory

        Notification {
            id: n

            property var popup: ({})
            property bool released: false
            readonly property NotificationAction checksAction: NotificationAction {
                label: "Open checks"
                onActivated: priv.trigger(n, "openChecks")
            }
            readonly property NotificationAction muteAction: NotificationAction {
                label: "Mute PR"
                onActivated: priv.trigger(n, "mutePr")
            }
            readonly property NotificationAction showAction: NotificationAction {
                label: "Show"
                onActivated: priv.trigger(n, "show")
            }

            autoDelete: false
            defaultAction: NotificationAction {
                label: "Open"
                onActivated: priv.trigger(n, "default")
            }
            onClosed: priv.release(n)
            onIgnored: priv.release(n)
            Component.onCompleted: {
                const wanted = popup.actions || [];
                const list = [];
                if (wanted.indexOf("openChecks") >= 0 && popup.checksUrl)
                    list.push(checksAction);
                if (wanted.indexOf("mutePr") >= 0 && popup.prId)
                    list.push(muteAction);
                if (wanted.indexOf("show") >= 0)
                    list.push(showAction);
                actions = list;
            }
        }
    }
}
