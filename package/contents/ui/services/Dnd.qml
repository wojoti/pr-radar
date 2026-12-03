import QtQuick
import org.kde.notificationmanager as NotificationManager

QtObject {
    id: dnd

    readonly property bool serverValid: NotificationManager.Server.valid
    readonly property bool serverInhibited: NotificationManager.Server.inhibited
    readonly property double inhibitedUntil: {
        const until = settings.notificationsInhibitedUntil;
        const ms = until ? new Date(until).getTime() : NaN;
        return Number.isFinite(ms) ? ms : 0;
    }
    readonly property bool inhibitedByApplication: settings.notificationsInhibitedByApplication
    readonly property bool inhibited: serverValid ? serverInhibited : (inhibitedUntil > priv.now || inhibitedByApplication)
    readonly property bool soundsInhibited: settings.notificationSoundsInhibited
    readonly property string source: serverValid ? "server" : "settings"

    readonly property NotificationManager.Settings _settings: NotificationManager.Settings {
        id: settings

        live: true
    }

    readonly property QtObject _private: QtObject {
        id: priv

        property double now: Date.now()
    }

    readonly property Timer _clock: Timer {
        interval: 30000
        repeat: true
        running: !dnd.serverValid && dnd.inhibitedUntil > 0
        onTriggered: priv.now = Date.now()
    }
}
