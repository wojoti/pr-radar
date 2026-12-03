pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls as QQC2
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import org.kde.kcmutils as KCM
import "config"
import "services"
import "config/configdata.mjs" as Data
import "../core/engine/testsignal.mjs" as TestSignal

ConfigPage {
    id: page

    property var profiles: []
    property var watches: []
    property int currentProfile: 0
    property string loadError: ""
    property bool fromDefaults: false
    property bool deletePending: false
    property string lastTest: ""

    readonly property var profile: profiles.length ? profiles[Math.min(currentProfile, profiles.length - 1)] : null
    readonly property var usedBy: profile ? Data.watchesUsingProfile(watches, profile.id) : []
    readonly property var errorCell: Data.parseCell(cfg_errorChannelsJson, Data.DEFAULT_ERROR_CELL)
    readonly property var usedSounds: {
        const ids = [errorCell.sound];
        for (const p of profiles) {
            for (const key of Object.keys(p.events))
                ids.push(p.events[key].sound);
        }
        return ids.filter(id => !!id);
    }
    readonly property var soundChoices: Data.soundOptions(sounds.builtinSounds, sounds.themeSounds, usedSounds, true)
    readonly property var moveTargets: profiles.filter(p => profile && p.id !== profile.id)

    readonly property Sounds defaultSounds: Sounds {
        volume: page.cfg_soundVolume / 100
    }
    readonly property Notifier defaultNotifier: Notifier {
        openUrls: false
    }
    property var sounds: defaultSounds
    property var notifier: defaultNotifier

    function setProfiles(list, select) {
        profiles = list;
        cfg_profilesJson = Data.serializeProfiles(list);
        fromDefaults = false;
        if (select !== undefined)
            selectProfile(select);
    }

    function selectProfile(index) {
        currentProfile = Math.max(0, Math.min(index, profiles.length - 1));
        deletePending = false;
        nameField.text = profile ? profile.name : "";
    }

    function replaceCurrent(next) {
        const list = profiles.slice();
        list[currentProfile] = next;
        setProfiles(list);
    }

    function newProfile(kind) {
        const created = Data.createProfile(kind, profiles, profile);
        setProfiles(profiles.concat([created]), profiles.length);
        nameField.forceActiveFocus();
        nameField.selectAll();
    }

    function renameCurrent(text) {
        const name = text.trim();
        if (profile && name)
            replaceCurrent(Object.assign({}, profile, { name: name }));
    }

    function setCell(eventId, cell) {
        if (profile)
            replaceCurrent(Data.withCell(profile, eventId, cell));
    }

    function resetCurrent(templateId) {
        if (profile)
            replaceCurrent(Data.resetProfile(profile, templateId));
    }

    function clearCurrent() {
        if (profile)
            replaceCurrent(Data.clearAllCells(profile));
    }

    function requestDelete() {
        if (!profile || profiles.length < 2)
            return;
        if (usedBy.length)
            deletePending = true;
        else
            deleteCurrent("");
    }

    function deleteCurrent(moveTo) {
        if (!profile || profiles.length < 2)
            return;
        const id = profile.id;
        if (usedBy.length) {
            if (!moveTo)
                return;
            watches = watches.map(w => w.profile === id ? Object.assign({}, w, { profile: moveTo }) : w);
            cfg_watchesJson = Data.serializeWatches(watches);
        }
        const list = profiles.slice();
        list.splice(currentProfile, 1);
        setProfiles(list, Math.min(currentProfile, list.length - 1));
    }

    function setErrorCell(cell) {
        cfg_errorChannelsJson = Data.serializeCell(cell);
    }

    function testCell(eventId, label) {
        const settings = Data.notifySettings({
            soundVolume: cfg_soundVolume,
            soundMinGapSec: cfg_soundMinGapSec,
            soundsInDnd: cfg_soundsInDnd,
            blinkInDnd: cfg_blinkInDnd,
            startupSummarySound: cfg_startupSummarySound,
            coalesceThreshold: cfg_coalesceThreshold,
            absenceSummary: cfg_absenceSummary,
            error: errorCell,
            ignoredAuthors: cfg_ignoredAuthors
        });
        const signals = TestSignal.buildTestSignals({
            profile: profile,
            eventId: eventId,
            settings: settings,
            ctx: { viewer: "me", defaultOwner: cfg_defaultOwner }
        });
        for (const popup of signals.popups)
            notifier.show(popup);
        if (signals.sound)
            sounds.preview(signals.sound);
        if (signals.blink.mode !== "none")
            blinkPreview.start(signals.blink.mode);
        lastTest = "Test “" + label + "”: " + Data.describeSignals(signals);
    }

    function previewSound(id) {
        if (id)
            sounds.preview(id);
    }

    Component.onCompleted: {
        const parsed = Data.parseProfiles(cfg_profilesJson);
        profiles = parsed.profiles;
        fromDefaults = parsed.fromDefaults;
        loadError = parsed.error || "";
        watches = Data.parseWatches(cfg_watchesJson).watches;
        selectProfile(0);
    }

    ColumnLayout {
        spacing: Kirigami.Units.smallSpacing

        Kirigami.InlineMessage {
            Layout.fillWidth: true
            visible: page.loadError !== ""
            type: Kirigami.MessageType.Warning
            text: page.loadError
        }

        Kirigami.Heading {
            level: 3
            text: "Profiles"
        }

        RowLayout {
            spacing: Kirigami.Units.smallSpacing

            QQC2.Label {
                text: "Profile:"
            }
            QQC2.ComboBox {
                id: profileCombo

                objectName: "profileCombo"
                Layout.preferredWidth: Kirigami.Units.gridUnit * 10
                model: page.profiles.map(p => p.name)
                function syncIndex() {
                    currentIndex = Math.min(page.currentProfile, count - 1);
                }
                onModelChanged: {
                    syncIndex();
                    Qt.callLater(syncIndex);
                }
                Connections {
                    target: page
                    function onCurrentProfileChanged() {
                        profileCombo.syncIndex();
                    }
                }
                onActivated: index => page.selectProfile(index)
            }
            QQC2.Button {
                id: newButton

                objectName: "newProfile"
                icon.name: "list-add"
                text: "New…"
                onClicked: newMenu.popup(newButton, 0, newButton.height)

                QQC2.Menu {
                    id: newMenu

                    QQC2.MenuItem {
                        text: "Empty profile"
                        onTriggered: page.newProfile("empty")
                    }
                    QQC2.MenuSeparator {}
                    QQC2.MenuItem {
                        text: "From template: " + Data.TEMPLATE_OPTIONS[0].name
                        onTriggered: page.newProfile(Data.TEMPLATE_OPTIONS[0].id)
                    }
                    QQC2.MenuItem {
                        text: "From template: " + Data.TEMPLATE_OPTIONS[1].name
                        onTriggered: page.newProfile(Data.TEMPLATE_OPTIONS[1].id)
                    }
                    QQC2.MenuItem {
                        text: "From template: " + Data.TEMPLATE_OPTIONS[2].name
                        onTriggered: page.newProfile(Data.TEMPLATE_OPTIONS[2].id)
                    }
                }
            }
            QQC2.Button {
                objectName: "duplicateProfile"
                icon.name: "edit-copy"
                text: "Duplicate"
                enabled: page.profile !== null
                onClicked: page.newProfile("copy")
            }
            QQC2.Button {
                objectName: "deleteProfile"
                icon.name: "edit-delete"
                text: "Delete"
                enabled: page.profiles.length > 1
                onClicked: page.requestDelete()
                QQC2.ToolTip.visible: hovered
                QQC2.ToolTip.text: page.profiles.length < 2
                    ? "The last profile cannot be deleted"
                    : page.usedBy.length ? "Used by: " + page.usedBy.map(w => w.name).join(", ") + "; you will choose where to move them" : "Delete this profile"
            }
        }

        Kirigami.InlineMessage {
            objectName: "deleteConfirm"
            Layout.fillWidth: true
            visible: page.deletePending
            type: Kirigami.MessageType.Warning
            text: page.profile
                ? "“" + page.profile.name + "” is used by " + page.usedBy.map(w => w.name).join(", ") + ". Move these watches to another profile and delete it?"
                : ""
            actions: [
                Kirigami.Action {
                    text: "Move to “" + (moveCombo.currentIndex >= 0 && page.moveTargets[moveCombo.currentIndex] ? page.moveTargets[moveCombo.currentIndex].name : "") + "” and delete"
                    icon.name: "edit-delete"
                    onTriggered: page.deleteCurrent(page.moveTargets[moveCombo.currentIndex].id)
                },
                Kirigami.Action {
                    text: "Cancel"
                    icon.name: "dialog-cancel"
                    onTriggered: page.deletePending = false
                }
            ]
        }
        RowLayout {
            visible: page.deletePending
            spacing: Kirigami.Units.smallSpacing

            QQC2.Label {
                text: "Move watches to:"
            }
            QQC2.ComboBox {
                id: moveCombo

                objectName: "moveTarget"
                model: page.moveTargets.map(p => p.name)
            }
        }

        RowLayout {
            spacing: Kirigami.Units.smallSpacing

            QQC2.Label {
                text: "Name:"
            }
            QQC2.TextField {
                id: nameField

                objectName: "profileName"
                Layout.preferredWidth: Kirigami.Units.gridUnit * 12
                onTextEdited: page.renameCurrent(text)
            }
            QQC2.Button {
                id: resetButton

                objectName: "resetProfile"
                icon.name: "edit-reset"
                text: "Reset to template…"
                enabled: page.profile !== null
                onClicked: resetMenu.popup(resetButton, 0, resetButton.height)

                QQC2.Menu {
                    id: resetMenu

                    QQC2.MenuItem {
                        text: Data.TEMPLATE_OPTIONS[0].name
                        onTriggered: page.resetCurrent(Data.TEMPLATE_OPTIONS[0].id)
                    }
                    QQC2.MenuItem {
                        text: Data.TEMPLATE_OPTIONS[1].name
                        onTriggered: page.resetCurrent(Data.TEMPLATE_OPTIONS[1].id)
                    }
                    QQC2.MenuItem {
                        text: Data.TEMPLATE_OPTIONS[2].name
                        onTriggered: page.resetCurrent(Data.TEMPLATE_OPTIONS[2].id)
                    }
                }
            }
            QQC2.Button {
                objectName: "clearProfile"
                icon.name: "edit-clear-all"
                text: "Clear all"
                enabled: page.profile !== null
                onClicked: page.clearCurrent()
            }
        }
        QQC2.Label {
            objectName: "profileUsage"
            Layout.fillWidth: true
            wrapMode: Text.Wrap
            opacity: 0.75
            text: page.usedBy.length ? "Used by: " + page.usedBy.map(w => w.name).join(", ") : "Not used by any watch"
        }

        RowLayout {
            Layout.topMargin: Kirigami.Units.largeSpacing
            spacing: Kirigami.Units.smallSpacing

            QQC2.Label {
                Layout.preferredWidth: Kirigami.Units.gridUnit * 8
                text: "Event"
                font.bold: true
            }
            QQC2.Label {
                Layout.preferredWidth: Kirigami.Units.gridUnit * 6
                text: "Blink"
                font.bold: true
            }
            QQC2.Label {
                Layout.preferredWidth: Kirigami.Units.gridUnit * 6
                text: "Popup"
                font.bold: true
            }
            QQC2.Label {
                Layout.fillWidth: true
                text: "Sound"
                font.bold: true
            }
        }

        Repeater {
            model: Data.EVENT_ROWS

            delegate: ChannelRow {
                required property var modelData

                Layout.fillWidth: true
                eventId: modelData.id
                label: modelData.label
                cell: page.profile ? page.profile.events[modelData.id] : null
                soundOptions: page.soundChoices
                onEdited: cell => page.setCell(modelData.id, cell)
                onPreviewSound: id => page.previewSound(id)
                onTest: page.testCell(modelData.id, modelData.label)
            }
        }

        QQC2.Label {
            Layout.topMargin: Kirigami.Units.largeSpacing
            text: "Outside profiles"
            font.bold: true
        }
        ChannelRow {
            objectName: "errorRow"
            Layout.fillWidth: true
            eventId: "error"
            label: "GitHub login lost"
            cell: page.errorCell
            soundOptions: page.soundChoices
            onEdited: cell => page.setErrorCell(cell)
            onPreviewSound: id => page.previewSound(id)
            onTest: page.testCell("error", "GitHub login lost")
        }

        RowLayout {
            Layout.fillWidth: true
            Layout.topMargin: Kirigami.Units.smallSpacing
            spacing: Kirigami.Units.largeSpacing

            BlinkPreview {
                id: blinkPreview

                objectName: "blinkPreview"
            }
            QQC2.Label {
                objectName: "lastTest"
                Layout.fillWidth: true
                wrapMode: Text.Wrap
                font: Kirigami.Theme.smallFont
                opacity: 0.75
                text: page.lastTest || "“Test” runs the blink, popup and sound of that event with example data."
            }
        }

        Kirigami.Heading {
            Layout.topMargin: Kirigami.Units.largeSpacing * 2
            level: 3
            text: "Global"
        }

        Kirigami.FormLayout {
            Layout.fillWidth: true

            RowLayout {
                Kirigami.FormData.label: "Volume:"
                spacing: Kirigami.Units.smallSpacing

                QQC2.Slider {
                    id: volumeSlider

                    objectName: "volume"
                    Layout.preferredWidth: Kirigami.Units.gridUnit * 10
                    from: 0
                    to: 100
                    stepSize: 0
                    value: page.cfg_soundVolume
                    onMoved: page.cfg_soundVolume = Math.round(value)
                    onPressedChanged: {
                        if (!pressed)
                            page.previewSound("builtin:comment");
                    }
                }
                QQC2.Label {
                    text: page.cfg_soundVolume + "%"
                }
                QQC2.ToolButton {
                    icon.name: "media-playback-start"
                    onClicked: page.previewSound("builtin:comment")
                    QQC2.ToolTip.visible: hovered
                    QQC2.ToolTip.text: "Play a sample at this volume"
                }
            }
            QQC2.SpinBox {
                objectName: "soundMinGap"
                Kirigami.FormData.label: "Gap between sounds:"
                from: 0
                to: 600
                editable: true
                value: page.cfg_soundMinGapSec
                textFromValue: (value, locale) => value + " s"
                valueFromText: (text, locale) => Data.clampInt(parseInt(text, 10) || 0, from, to, value)
                onValueModified: page.cfg_soundMinGapSec = value
            }
            QQC2.CheckBox {
                objectName: "soundsInDnd"
                Kirigami.FormData.label: "In Do Not Disturb:"
                text: "Play sounds"
                checked: page.cfg_soundsInDnd
                onToggled: page.cfg_soundsInDnd = checked
            }
            QQC2.CheckBox {
                objectName: "blinkInDnd"
                text: "Blink the panel icon"
                checked: page.cfg_blinkInDnd
                onToggled: page.cfg_blinkInDnd = checked
            }
            RowLayout {
                Kirigami.FormData.label: "One summary from:"
                spacing: Kirigami.Units.smallSpacing

                QQC2.SpinBox {
                    objectName: "coalesce"
                    from: 1
                    to: 100
                    editable: true
                    value: page.cfg_coalesceThreshold
                    onValueModified: page.cfg_coalesceThreshold = value
                }
                QQC2.Label {
                    text: "pull requests with changes in one refresh"
                }
            }
            QQC2.CheckBox {
                objectName: "absenceSummary"
                Kirigami.FormData.label: "After start:"
                text: "Summarize changes made while away"
                checked: page.cfg_absenceSummary
                onToggled: page.cfg_absenceSummary = checked
            }
            QQC2.CheckBox {
                objectName: "startupSound"
                text: "Play a sound with that summary"
                enabled: page.cfg_absenceSummary
                checked: page.cfg_startupSummarySound
                onToggled: page.cfg_startupSummarySound = checked
            }
            QQC2.Button {
                objectName: "systemSettings"
                icon.name: "preferences-desktop-notification"
                text: "System notification settings…"
                onClicked: KCM.KCMLauncher.openSystemSettings("kcm_notifications", ["--notifyrc", "prradar"])
            }
            QQC2.Label {
                Layout.fillWidth: true
                Layout.maximumWidth: Kirigami.Units.gridUnit * 26
                wrapMode: Text.Wrap
                font: Kirigami.Theme.smallFont
                opacity: 0.75
                text: "Sounds are played by the widget. The system settings can additionally hide PR Radar popups; keep their sound empty to avoid double sounds."
            }
        }
    }
}
