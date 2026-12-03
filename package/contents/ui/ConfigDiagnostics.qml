pragma ComponentBehavior: Bound

import QtQuick
import QtCore
import QtQuick.Controls as QQC2
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import org.kde.plasma.plasmoid
import "config"
import "services"
import "config/configdata.mjs" as Data
import "../core/github/queries.mjs" as Queries

ConfigPage {
    id: page

    readonly property GhAuth defaultAuth: GhAuth {
        ghPath: page.cfg_ghPath || "gh"
    }
    readonly property GithubClient defaultClient: GithubClient {
        auth: page.defaultAuth
    }
    readonly property Store defaultStore: Store {}
    readonly property Sounds defaultSounds: Sounds {}
    readonly property Dnd dnd: Dnd {}
    readonly property Notifier notifierInfo: Notifier {
        openUrls: false
    }

    property var auth: defaultAuth
    property var client: defaultClient
    property var store: defaultStore
    property var sounds: defaultSounds
    property bool autoCheck: true

    property var stats: null
    property var meta: ({})
    property var rate: null
    property bool rateRunning: false
    property bool confirmReset: false
    property string resetMessage: ""

    readonly property string authText: {
        const s = auth.state;
        if (s === "ok")
            return "✓ Logged in; the token is kept in memory only";
        if (s === "fetching")
            return "Checking…";
        if (s === "rejected")
            return "✖ GitHub rejected the token. Run “gh auth login”.";
        if (s === "missing") {
            if (auth.lastExitCode === 127)
                return "✖ GitHub CLI not found at “" + (cfg_ghPath || "gh") + "” (exit code 127)";
            if (auth.lastExitCode === -1)
                return "✖ “gh auth token” did not answer in time";
            return "✖ Not logged in. Run “gh auth login” (exit code " + auth.lastExitCode + ")";
        }
        return "Not checked";
    }
    readonly property var usedSounds: {
        const ids = [];
        const profiles = Data.parseProfiles(cfg_profilesJson).profiles;
        for (const p of profiles) {
            for (const key of Object.keys(p.events)) {
                const id = p.events[key].sound;
                if (id && ids.indexOf(id) < 0)
                    ids.push(id);
            }
        }
        const errorSound = Data.parseCell(cfg_errorChannelsJson, Data.DEFAULT_ERROR_CELL).sound;
        if (errorSound && ids.indexOf(errorSound) < 0)
            ids.push(errorSound);
        return ids;
    }
    readonly property var missingSounds: {
        const out = [];
        for (const id of usedSounds) {
            const status = sounds.statusOf(id);
            if (status === "missing" || status === "invalid" || status === "error")
                out.push(Data.soundLabel(id) + " (" + status + ")");
        }
        for (const id of sounds.missing) {
            if (usedSounds.indexOf(id) < 0)
                out.push(Data.soundLabel(id) + " (failed)");
        }
        return out;
    }
    readonly property string widgetText: {
        const md = Plasmoid.metaData;
        if (md && md.pluginId)
            return md.pluginId + " " + (md.version || "");
        return "local.prradar (version is known only inside Plasma)";
    }
    readonly property string databasePath: {
        const base = String(StandardPaths.writableLocation(StandardPaths.AppDataLocation)).replace(/^file:\/\//, "");
        return base + "/QML/OfflineStorage/Databases/" + Qt.md5(defaultStore.databaseName) + ".sqlite";
    }
    readonly property var extraMeta: {
        const out = [];
        for (const key of Object.keys(meta).sort()) {
            if (page.knownMeta.indexOf(key) < 0)
                out.push(key + ": " + Data.formatAny(meta[key]));
        }
        return out;
    }

    readonly property var knownMeta: ["schemaVersion", "viewer", "lastSync", "lastCycle", "lastError", "rateLimit", "watchBaselines"]

    function cycleText() {
        const c = meta.lastCycle;
        if (!c || typeof c !== "object")
            return "";
        const parts = [];
        if (c.kind)
            parts.push(c.kind + " refresh");
        if (typeof c.durationMs === "number")
            parts.push((c.durationMs / 1000).toFixed(1) + " s");
        if (typeof c.requests === "number")
            parts.push(c.requests + (c.requests === 1 ? " request" : " requests"));
        if (typeof c.cost === "number")
            parts.push(c.cost + (c.cost === 1 ? " point" : " points"));
        if (typeof c.prs === "number")
            parts.push(c.prs + " PRs" + (typeof c.details === "number" ? ", " + c.details + " with details" : ""));
        if (typeof c.events === "number")
            parts.push(c.events + (c.events === 1 ? " event" : " events"));
        return parts.join(" · ");
    }

    function errorText() {
        const e = meta.lastError || (meta.lastCycle && meta.lastCycle.error);
        if (!e)
            return "None";
        if (typeof e === "string")
            return e;
        const kind = e.kind ? String(e.kind) : "";
        const message = e.message ? String(e.message) : "";
        const at = e.at ? " at " + Data.formatAny(e.at) : "";
        return (kind && message ? kind + ": " + message : kind || message || Data.formatAny(e)) + at;
    }

    function storedRateText() {
        const r = meta.rateLimit;
        if (!r || typeof r !== "object" || r.remaining === undefined)
            return "–";
        return r.remaining + (r.limit ? " of " + r.limit : "") + " points left" + (r.resetAt ? ", resets at " + clock(r.resetAt) : "");
    }

    function refreshStore() {
        try {
            stats = store.stats();
            meta = store.loadMeta();
        } catch (e) {
            stats = null;
            meta = {};
            console.warn("[prradar] diagnostics: store read failed:", e);
        }
    }

    function checkAuth() {
        auth.refresh(null);
    }

    function clock(iso) {
        const ms = Date.parse(String(iso || ""));
        if (!Number.isFinite(ms))
            return "";
        const d = new Date(ms);
        return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
    }

    function checkRate() {
        if (rateRunning)
            return;
        rateRunning = true;
        rate = null;
        client.requestAsync(Queries.VIEWER_QUERY, {}).then(r => {
            page.rateRunning = false;
            if (r.kind !== "ok") {
                page.rate = { ok: false, kind: r.kind, status: r.status, message: page.failureText(r) };
                return;
            }
            const rl = r.rateLimit || {};
            page.rate = {
                ok: true,
                login: r.data && r.data.viewer ? r.data.viewer.login : "",
                remaining: rl.remaining,
                limit: rl.limit,
                resetAt: rl.resetAt,
                cost: rl.cost,
                durationMs: r.durationMs
            };
        });
    }

    function failureText(r) {
        if (r.kind === "auth")
            return r.noToken ? "GitHub CLI is not logged in. Run “gh auth login”." : "GitHub rejected the token (HTTP " + r.status + ").";
        if (r.kind === "network")
            return r.timedOut ? "The request timed out." : "Network error: GitHub is not reachable.";
        if (r.kind === "rateLimit")
            return "API rate limit reached" + (r.rateLimit && r.rateLimit.resetAt ? "; it resets at " + clock(r.rateLimit.resetAt) : "") + ".";
        if (r.kind === "graphql" && r.errors && r.errors.length)
            return "GitHub: " + r.errors[0].message;
        return "Request failed (" + r.kind + (r.status ? ", HTTP " + r.status : "") + ").";
    }

    function rateText() {
        if (rateRunning)
            return "Checking…";
        if (!rate)
            return "Not checked";
        if (!rate.ok)
            return "✖ " + rate.message;
        let text = rate.remaining + (rate.limit ? " of " + rate.limit : "") + " points left";
        if (rate.resetAt)
            text += ", resets at " + clock(rate.resetAt);
        return text + " · this check cost " + rate.cost + " · " + rate.durationMs + " ms";
    }

    function resetState() {
        const ok = store.reset();
        confirmReset = false;
        resetMessage = ok
            ? "State cleared. The next refresh starts a new baseline without notifications."
            : "The state database could not be opened.";
        refreshStore();
    }

    function dndText() {
        if (!dnd.inhibited)
            return "Off";
        const parts = [];
        if (dnd.inhibitedUntil > 0)
            parts.push("until " + Data.formatEpoch(dnd.inhibitedUntil).slice(11, 16));
        if (dnd.inhibitedByApplication)
            parts.push("requested by an application");
        return "On" + (parts.length ? " (" + parts.join(", ") + ")" : "");
    }

    Component.onCompleted: {
        refreshStore();
        if (autoCheck)
            auth.ensure(null);
    }

    ColumnLayout {
        spacing: Kirigami.Units.largeSpacing

        Kirigami.FormLayout {
            Layout.fillWidth: true

            Kirigami.Separator {
                Kirigami.FormData.isSection: true
                Kirigami.FormData.label: "GitHub"
            }
            RowLayout {
                Kirigami.FormData.label: "Login:"
                spacing: Kirigami.Units.smallSpacing

                QQC2.Label {
                    objectName: "authState"
                    Layout.fillWidth: true
                    Layout.preferredWidth: Kirigami.Units.gridUnit * 20
                    wrapMode: Text.Wrap
                    color: page.auth.state === "ok" ? Kirigami.Theme.positiveTextColor
                        : (page.auth.state === "missing" || page.auth.state === "rejected") ? Kirigami.Theme.negativeTextColor : Kirigami.Theme.textColor
                    text: page.authText
                }
                QQC2.Button {
                    objectName: "checkAuth"
                    icon.name: "view-refresh"
                    text: "Check again"
                    enabled: page.auth.state !== "fetching"
                    onClicked: page.checkAuth()
                }
            }
            RowLayout {
                Kirigami.FormData.label: "API:"
                spacing: Kirigami.Units.smallSpacing

                QQC2.Label {
                    objectName: "rateState"
                    Layout.fillWidth: true
                    Layout.preferredWidth: Kirigami.Units.gridUnit * 20
                    wrapMode: Text.Wrap
                    color: page.rate && !page.rate.ok ? Kirigami.Theme.negativeTextColor : Kirigami.Theme.textColor
                    text: page.rateText()
                }
                QQC2.Button {
                    objectName: "checkRate"
                    icon.name: "network-connect"
                    text: "Check rate limit"
                    enabled: !page.rateRunning
                    onClicked: page.checkRate()
                    QQC2.ToolTip.visible: hovered
                    QQC2.ToolTip.text: "Sends one small query (viewer login and rate limit)"
                }
            }
            QQC2.Label {
                objectName: "rateLogin"
                Kirigami.FormData.label: "GitHub user:"
                visible: page.rate !== null && page.rate.ok
                text: page.rate && page.rate.ok ? page.rate.login : ""
            }

            Kirigami.Separator {
                Kirigami.FormData.isSection: true
                Kirigami.FormData.label: "Widget state"
            }
            QQC2.Label {
                objectName: "lastSync"
                Kirigami.FormData.label: "Last refresh:"
                Layout.fillWidth: true
                Layout.preferredWidth: Kirigami.Units.gridUnit * 20
                wrapMode: Text.Wrap
                text: Data.formatAny(page.meta.lastSync) + (page.cycleText() ? "\n" + page.cycleText() : "")
            }
            QQC2.Label {
                objectName: "lastError"
                Kirigami.FormData.label: "Last error:"
                Layout.fillWidth: true
                Layout.preferredWidth: Kirigami.Units.gridUnit * 20
                wrapMode: Text.Wrap
                text: page.errorText()
            }
            QQC2.Label {
                objectName: "storedRate"
                Kirigami.FormData.label: "Rate limit (last refresh):"
                text: page.storedRateText()
            }
            QQC2.Label {
                Kirigami.FormData.label: "Viewer:"
                text: page.meta.viewer ? String(page.meta.viewer) : "–"
            }
            QQC2.Label {
                objectName: "storeStats"
                Kirigami.FormData.label: "Stored:"
                Layout.fillWidth: true
                Layout.preferredWidth: Kirigami.Units.gridUnit * 20
                wrapMode: Text.Wrap
                text: page.stats
                    ? page.stats.prs + " pull requests · " + page.stats.seenItems + " seen reviews and comments · " + page.stats.memberships + " watch memberships · " + page.stats.flags + " muted or hidden"
                    : "The state database could not be read"
            }
            QQC2.Label {
                objectName: "otherMeta"
                Kirigami.FormData.label: "Other:"
                visible: page.extraMeta.length > 0
                font: Kirigami.Theme.smallFont
                text: page.extraMeta.join("\n")
            }
            RowLayout {
                spacing: Kirigami.Units.smallSpacing

                QQC2.Button {
                    objectName: "reloadStore"
                    icon.name: "view-refresh"
                    text: "Reload"
                    onClicked: page.refreshStore()
                }
                QQC2.Button {
                    objectName: "resetState"
                    icon.name: "edit-clear-history"
                    text: "Reset state…"
                    enabled: !page.confirmReset
                    onClicked: {
                        page.resetMessage = "";
                        page.confirmReset = true;
                    }
                }
            }
            Kirigami.InlineMessage {
                objectName: "resetConfirm"
                Layout.fillWidth: true
                Layout.maximumWidth: Kirigami.Units.gridUnit * 30
                visible: page.confirmReset
                type: Kirigami.MessageType.Warning
                text: "Clear stored pull requests, seen reviews and comments, watch memberships and muted or hidden flags? The next refresh starts a new baseline without notifications."
                actions: [
                    Kirigami.Action {
                        text: "Reset"
                        icon.name: "edit-clear-history"
                        onTriggered: page.resetState()
                    },
                    Kirigami.Action {
                        text: "Cancel"
                        icon.name: "dialog-cancel"
                        onTriggered: page.confirmReset = false
                    }
                ]
            }
            QQC2.Label {
                objectName: "resetMessage"
                Layout.fillWidth: true
                Layout.maximumWidth: Kirigami.Units.gridUnit * 30
                visible: page.resetMessage !== ""
                wrapMode: Text.Wrap
                text: page.resetMessage
            }

            Kirigami.Separator {
                Kirigami.FormData.isSection: true
                Kirigami.FormData.label: "Notifications and sounds"
            }
            QQC2.Label {
                objectName: "dndState"
                Kirigami.FormData.label: "Do Not Disturb:"
                text: page.dndText() + " · read from " + (page.dnd.source === "server" ? "the notification server" : "notification settings")
            }
            QQC2.Label {
                Kirigami.FormData.label: "KDE notification sounds:"
                text: page.dnd.soundsInhibited ? "Muted (the widget stays silent)" : "Enabled"
            }
            QQC2.Label {
                Kirigami.FormData.label: "Popups:"
                Layout.fillWidth: true
                Layout.preferredWidth: Kirigami.Units.gridUnit * 20
                wrapMode: Text.Wrap
                text: page.notifierInfo.notifyrcInstalled
                    ? "prradar.notifyrc installed"
                    : "prradar.notifyrc not installed; popups use plasma_workspace/notification"
            }
            QQC2.Label {
                objectName: "soundState"
                Kirigami.FormData.label: "Sounds:"
                Layout.fillWidth: true
                Layout.preferredWidth: Kirigami.Units.gridUnit * 20
                wrapMode: Text.Wrap
                text: page.sounds.loadedCount + " of " + page.sounds.builtinSounds.length + " built-in loaded · " + page.sounds.themeSounds.length + " theme sounds found"
            }
            QQC2.Label {
                objectName: "missingSounds"
                Kirigami.FormData.label: "Missing sounds:"
                Layout.fillWidth: true
                Layout.preferredWidth: Kirigami.Units.gridUnit * 20
                wrapMode: Text.Wrap
                color: page.missingSounds.length ? Kirigami.Theme.negativeTextColor : Kirigami.Theme.textColor
                text: page.missingSounds.length ? page.missingSounds.join(", ") : "None"
            }

            Kirigami.Separator {
                Kirigami.FormData.isSection: true
                Kirigami.FormData.label: "Paths and versions"
            }
            QQC2.Label {
                Kirigami.FormData.label: "Widget:"
                text: page.widgetText
            }
            QQC2.Label {
                Kirigami.FormData.label: "Running in:"
                text: Qt.application.name + " " + Qt.application.version
            }
            Kirigami.SelectableLabel {
                Kirigami.FormData.label: "Package:"
                Layout.fillWidth: true
                Layout.preferredWidth: Kirigami.Units.gridUnit * 20
                wrapMode: Text.WrapAnywhere
                text: String(Qt.resolvedUrl("..")).replace(/^file:\/\//, "")
            }
            Kirigami.SelectableLabel {
                Kirigami.FormData.label: "Theme sounds:"
                Layout.fillWidth: true
                Layout.preferredWidth: Kirigami.Units.gridUnit * 20
                wrapMode: Text.WrapAnywhere
                text: String(page.defaultSounds.themeRoot).replace(/^file:\/\//, "") + "*/stereo/"
            }
            Kirigami.SelectableLabel {
                objectName: "databasePath"
                Kirigami.FormData.label: "State database:"
                Layout.fillWidth: true
                Layout.preferredWidth: Kirigami.Units.gridUnit * 20
                wrapMode: Text.WrapAnywhere
                text: page.databasePath
            }
            Kirigami.SelectableLabel {
                Kirigami.FormData.label: "Logs:"
                Layout.fillWidth: true
                font: Kirigami.Theme.fixedWidthFont
                text: "journalctl --user -f | grep prradar"
            }
        }
    }
}
