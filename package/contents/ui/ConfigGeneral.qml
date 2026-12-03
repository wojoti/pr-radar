import QtQuick
import QtQuick.Controls as QQC2
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import "config"
import "config/configdata.mjs" as Data

ConfigPage {
    id: page

    Kirigami.FormLayout {
        QQC2.SpinBox {
            id: fastSpin
            objectName: "intervalFast"
            Kirigami.FormData.label: "Fast refresh every:"
            from: 10
            to: 3600
            stepSize: 10
            editable: true
            value: page.cfg_intervalFastSec
            textFromValue: (value, locale) => value + " s"
            valueFromText: (text, locale) => Data.clampInt(parseInt(text, 10), from, to, value)
            onValueModified: page.cfg_intervalFastSec = value
        }
        QQC2.SpinBox {
            id: idleSpin
            objectName: "intervalIdle"
            Kirigami.FormData.label: "Full refresh every:"
            from: 10
            to: 3600
            stepSize: 10
            editable: true
            value: page.cfg_intervalIdleSec
            textFromValue: (value, locale) => value + " s"
            valueFromText: (text, locale) => Data.clampInt(parseInt(text, 10), from, to, value)
            onValueModified: page.cfg_intervalIdleSec = value
        }
        QQC2.Label {
            Layout.fillWidth: true
            Layout.maximumWidth: Kirigami.Units.gridUnit * 24
            wrapMode: Text.Wrap
            font: Kirigami.Theme.smallFont
            color: Kirigami.Theme.disabledTextColor
            text: "The fast refresh runs only while CI is pending, GitHub is still computing a merge state or a pull request is in a merge queue."
        }

        Kirigami.Separator {
            Kirigami.FormData.isSection: true
            Kirigami.FormData.label: "GitHub"
        }
        QQC2.TextField {
            id: ghField
            objectName: "ghPath"
            Kirigami.FormData.label: "GitHub CLI:"
            Layout.preferredWidth: Kirigami.Units.gridUnit * 16
            placeholderText: "gh"
            Component.onCompleted: text = page.cfg_ghPath
            onTextEdited: page.cfg_ghPath = text.trim()
        }
        QQC2.TextField {
            id: ownerField
            objectName: "defaultOwner"
            Kirigami.FormData.label: "Default owner:"
            Layout.preferredWidth: Kirigami.Units.gridUnit * 16
            placeholderText: "e.g. acme"
            Component.onCompleted: text = page.cfg_defaultOwner
            onTextEdited: page.cfg_defaultOwner = text.trim()
        }
        QQC2.Label {
            Layout.fillWidth: true
            Layout.maximumWidth: Kirigami.Units.gridUnit * 24
            wrapMode: Text.Wrap
            font: Kirigami.Theme.smallFont
            color: Kirigami.Theme.disabledTextColor
            text: "The token is read with “gh auth token” and kept only in memory. The default owner completes repo:name written without an owner."
        }

        Kirigami.Separator {
            Kirigami.FormData.isSection: true
            Kirigami.FormData.label: "List"
        }
        QQC2.SpinBox {
            id: limitSpin
            objectName: "resultLimit"
            Kirigami.FormData.label: "Results per watch:"
            from: 1
            to: 100
            editable: true
            value: page.cfg_resultLimit
            onValueModified: page.cfg_resultLimit = value
        }
        QQC2.SpinBox {
            id: finishedSpin
            objectName: "finishedHours"
            Kirigami.FormData.label: "Show finished pull requests for:"
            from: 0
            to: 24 * 14
            editable: true
            value: page.cfg_finishedHours
            textFromValue: (value, locale) => value === 0 ? "hidden" : value + " h"
            valueFromText: (text, locale) => Data.clampInt(parseInt(text, 10) || 0, from, to, value)
            onValueModified: page.cfg_finishedHours = value
        }
        QQC2.CheckBox {
            id: draftsCollapsedBox
            objectName: "draftsCollapsed"
            Kirigami.FormData.label: "Drafts:"
            text: "Show in a collapsed group"
            checked: page.cfg_draftsCollapsed
            onToggled: page.cfg_draftsCollapsed = checked
        }
        QQC2.CheckBox {
            id: draftsBadgeBox
            objectName: "draftsInBadge"
            text: "Count in the panel badge"
            checked: page.cfg_draftsInBadge
            onToggled: page.cfg_draftsInBadge = checked
        }

        Kirigami.Separator {
            Kirigami.FormData.isSection: true
            Kirigami.FormData.label: "Events"
        }
        QQC2.TextField {
            id: ignoredField
            objectName: "ignoredAuthors"
            Kirigami.FormData.label: "Ignored authors:"
            Layout.preferredWidth: Kirigami.Units.gridUnit * 20
            placeholderText: "login, login"
            Component.onCompleted: text = Data.loginListText(page.cfg_ignoredAuthors)
            onTextEdited: page.cfg_ignoredAuthors = Data.parseLoginList(text)
        }
        QQC2.Label {
            Layout.fillWidth: true
            Layout.maximumWidth: Kirigami.Units.gridUnit * 24
            wrapMode: Text.Wrap
            font: Kirigami.Theme.smallFont
            color: Kirigami.Theme.disabledTextColor
            text: "Comments from these logins do not produce events and do not count as waiting for you. Bot accounts are always ignored."
        }
    }
}
