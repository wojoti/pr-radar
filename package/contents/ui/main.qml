pragma ComponentBehavior: Bound

import QtQuick
import org.kde.plasma.plasmoid
import org.kde.plasma.core as PlasmaCore
import org.kde.kirigami as Kirigami
import "services"
import "../core/engine.mjs" as Engine

PlasmoidItem {
    id: root

    property var viewModel: Engine.emptyViewModel()
    readonly property var blinkPrIds: viewModel && viewModel.blink ? viewModel.blink.prIds : []
    readonly property bool blinking: !!(viewModel && viewModel.blink && viewModel.blink.mode !== "none")
    readonly property string trayState: Engine.trayStatus(viewModel)
    readonly property bool inTray: (Plasmoid.containmentDisplayHints & PlasmaCore.Types.ContainmentDrawsPlasmoidHeading) !== 0
    readonly property int pulseCycleMs: Kirigami.Units.veryLongDuration * 5
    readonly property int blinkShortMs: Engine.shortBlinkMs(pulseCycleMs)

    readonly property var cycleKeys: ["watchesJson", "aliasesJson", "defaultOwner", "resultLimit", "ghPath", "intervalFastSec", "intervalIdleSec"]

    toolTipMainText: viewModel && viewModel.tooltip ? viewModel.tooltip.main : "PR Radar"
    toolTipSubText: viewModel && viewModel.tooltip ? viewModel.tooltip.sub : ""

    Plasmoid.status: trayState === "needsAttention" ? PlasmaCore.Types.NeedsAttentionStatus
        : trayState === "active" ? PlasmaCore.Types.ActiveStatus : PlasmaCore.Types.PassiveStatus

    compactRepresentation: CompactRepresentation {
        viewModel: root.viewModel
        pulse: root.blinking && !root.inTray
        actions: root
    }

    fullRepresentation: FullRepresentation {
        viewModel: root.viewModel
        actions: root
    }

    onBlinkShortMsChanged: {
        if (priv.engine)
            priv.configure();
    }

    onExpandedChanged: {
        if (root.expanded)
            markSeen();
        else if (priv.engine)
            viewModel = priv.engine.clearUnseen();
    }

    function refresh() {
        priv.request("full", []);
    }

    function refreshPr(prId) {
        if (prId)
            priv.request("pr", [String(prId)]);
    }

    function openUrl(url) {
        urlOpener.open(url);
    }

    function openUrlInBackground(url) {
        urlOpener.openInBackground(url);
    }

    function setMuted(prId, muted) {
        if (priv.engine && prId)
            viewModel = priv.engine.setMuted(String(prId), !!muted);
    }

    function hidePr(prId) {
        if (priv.engine && prId)
            viewModel = priv.engine.hidePr(String(prId));
    }

    function markSeen() {
        if (priv.engine)
            viewModel = priv.engine.markSeen();
    }

    function copyText(text) {
        clipboard.text = String(text ?? "");
        clipboard.selectAll();
        clipboard.copy();
        clipboard.text = "";
    }

    function testSignal(profileId, eventId) {
        if (!priv.engine)
            return null;
        const signals = priv.engine.testSignal(String(profileId), String(eventId));
        viewModel = priv.engine.viewModel();
        priv.dispatch(signals);
        return signals;
    }

    function openSettings() {
        const action = Plasmoid.internalAction("configure");
        if (action)
            action.trigger();
    }

    readonly property QtObject _private: QtObject {
        id: priv

        property var engine: null
        property var pending: null
        property bool busy: false
        property string nextKind: "full"
        property double lastTick: Date.now()
        property string cycleSig: ""

        function readConfig() {
            const c = Plasmoid.configuration;
            const keys = ["intervalFastSec", "intervalIdleSec", "defaultOwner", "resultLimit", "finishedHours", "draftsInBadge",
                "draftsCollapsed", "watchesJson", "profilesJson", "aliasesJson", "groupsJson", "soundVolume", "soundMinGapSec", "soundsInDnd",
                "blinkInDnd", "startupSummarySound", "coalesceThreshold", "absenceSummary", "errorChannelsJson"];
            const raw = {};
            for (const key of keys)
                raw[key] = c[key];
            const authors = c.ignoredAuthors;
            raw.ignoredAuthors = authors ? Array.prototype.slice.call(authors) : [];
            raw.blinkShortMs = root.blinkShortMs;
            return raw;
        }

        function configure() {
            const result = engine.configure(readConfig());
            for (const problem of result.problems)
                console.warn("[prradar] config:", problem);
            root.viewModel = engine.viewModel();
            const c = Plasmoid.configuration;
            const sig = JSON.stringify(root.cycleKeys.map(key => String(c[key])));
            const changed = sig !== cycleSig;
            cycleSig = sig;
            return changed;
        }

        function request(kind, prIds) {
            pending = Engine.mergeRequests(pending, { kind: kind, prIds: prIds || [] });
            startNext();
        }

        function startNext() {
            if (busy || !engine || !pending)
                return;
            const next = pending;
            pending = null;
            busy = true;
            cycleTimer.stop();
            const running = engine.runCycle(next.kind, { prIds: next.prIds });
            root.viewModel = engine.viewModel();
            running.then(result => {
                priv.busy = false;
                try {
                    priv.handle(result);
                } catch (e) {
                    console.warn("[prradar] cycle result handling failed:", e);
                    priv.schedule({ kind: "full", delayMs: 60000 });
                }
                priv.startNext();
            }, error => {
                priv.busy = false;
                console.warn("[prradar] cycle failed:", error);
                priv.schedule({ kind: "full", delayMs: 60000 });
                priv.startNext();
            });
        }

        function handle(result) {
            if (!result || result.skipped === "running")
                return;
            root.viewModel = result.viewModel;
            dispatch(result.signals);
            if (result.next)
                schedule(result.next);
        }

        function schedule(next) {
            nextKind = next.kind || "full";
            cycleTimer.interval = Math.max(1000, Math.min(Math.round(next.delayMs || 0), 2147483000));
            cycleTimer.restart();
        }

        function dispatch(signals) {
            if (!signals)
                return;
            for (const popup of signals.popups || [])
                notifier.show(popup);
            if (signals.sound)
                sounds.play(signals.sound);
            armBlinkExpiry();
        }

        function armBlinkExpiry() {
            const remaining = engine ? engine.blinkRemainingMs(Date.now()) : null;
            if (remaining === null) {
                blinkExpiry.stop();
                return;
            }
            blinkExpiry.interval = Math.max(50, remaining + 50);
            blinkExpiry.restart();
        }

        function activated(prId, eventId, action) {
            if (!engine)
                return;
            if (action === "mutePr" && prId)
                root.setMuted(prId, true);
            if (action === "show")
                root.expanded = true;
            if (prId)
                root.viewModel = engine.markPrSeen(prId);
        }
    }

    GhAuth {
        id: ghAuth

        ghPath: Plasmoid.configuration.ghPath || "gh"
    }

    GithubClient {
        id: client

        auth: ghAuth
    }

    Store {
        id: store
    }

    Notifier {
        id: notifier

        onActivated: (prId, eventId, action) => priv.activated(prId, eventId, action)
    }

    Sounds {
        id: sounds

        volume: Math.max(0, Math.min(100, Number(Plasmoid.configuration.soundVolume) || 0)) / 100
    }

    Dnd {
        id: dnd
    }

    UrlOpener {
        id: urlOpener
    }

    TextEdit {
        id: clipboard

        visible: false
        width: 0
        height: 0
    }

    Timer {
        id: cycleTimer

        repeat: false
        onTriggered: priv.request(priv.nextKind, [])
    }

    Timer {
        id: blinkExpiry

        repeat: false
        onTriggered: {
            if (priv.engine)
                root.viewModel = priv.engine.viewModel();
            priv.armBlinkExpiry();
        }
    }

    Timer {
        id: configDebounce

        property bool cycle: false

        interval: 300
        repeat: false
        onTriggered: {
            if (!priv.engine)
                return;
            const changed = priv.configure();
            if (cycle && changed)
                priv.request("full", []);
            cycle = false;
        }
    }

    Timer {
        id: wakeWatch

        interval: 30000
        repeat: true
        running: true
        onTriggered: {
            const now = Date.now();
            if (now - priv.lastTick > interval * 3) {
                console.info("[prradar] clock jumped, refreshing after wake-up");
                priv.request("full", []);
            }
            priv.lastTick = now;
        }
    }

    Connections {
        target: Plasmoid.configuration

        function onValueChanged(key, value) {
            if (root.cycleKeys.indexOf(key) >= 0)
                configDebounce.cycle = true;
            configDebounce.restart();
        }
    }

    Component.onCompleted: {
        priv.engine = Engine.createEngine({
            request: (query, variables) => client.requestAsync(query, variables),
            store: store,
            now: () => Date.now(),
            log: message => console.info("[prradar]", message),
            dnd: () => ({ inhibited: dnd.inhibited, soundsInhibited: dnd.soundsInhibited })
        });
        priv.configure();
        root.viewModel = priv.engine.load();
        priv.request("full", []);
    }
}
