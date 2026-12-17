import QtQuick
import org.kde.plasma.configuration

ConfigModel {
    ConfigCategory {
        name: "General"
        icon: "configure"
        source: "ConfigGeneral.qml"
    }
    ConfigCategory {
        name: "Watches"
        icon: "view-filter"
        source: "ConfigWatches.qml"
    }
    ConfigCategory {
        name: "Aliases"
        icon: "tag"
        source: "ConfigAliases.qml"
    }
    ConfigCategory {
        name: "Groups"
        icon: "view-group"
        source: "ConfigGroups.qml"
    }
    ConfigCategory {
        name: "Notifications"
        icon: "notifications"
        source: "ConfigNotifications.qml"
    }
    ConfigCategory {
        name: "Diagnostics"
        icon: "tools-report-bug"
        source: "ConfigDiagnostics.qml"
    }
}
