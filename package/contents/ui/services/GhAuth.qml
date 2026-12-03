import QtQuick
import org.kde.plasma.plasma5support as P5Support

QtObject {
    id: auth

    property string ghPath: "gh"
    property string hostname: "github.com"
    property int fetchTimeoutMs: 15000

    readonly property string state: priv.state
    readonly property bool hasToken: priv.token.length > 0
    readonly property bool loggedOut: priv.state === "missing" || priv.state === "rejected"
    readonly property int lastExitCode: priv.exitCode

    signal fetched(bool ok)

    function token() {
        return priv.token;
    }

    function ensure(callback) {
        if (priv.token.length > 0) {
            if (callback)
                callback(true);
            return;
        }
        if (callback)
            priv.waiting.push(callback);
        if (priv.source !== "")
            return;
        priv.state = "fetching";
        priv.source = priv.command();
        executable.connectSource(priv.source);
        fetchTimer.restart();
    }

    function refresh(callback) {
        priv.token = "";
        ensure(callback);
    }

    function reject() {
        priv.token = "";
        priv.state = "rejected";
    }

    function clear() {
        priv.token = "";
        if (priv.source === "")
            priv.state = "unknown";
    }

    readonly property QtObject _private: QtObject {
        id: priv

        property string token: ""
        property string state: "unknown"
        property int exitCode: 0
        property string source: ""
        property var waiting: []
        property int runs: 0

        function quote(text) {
            return "'" + String(text).replace(/'/g, "'\\''") + "'";
        }

        function command() {
            runs += 1;
            return quote(auth.ghPath) + " auth token --hostname " + quote(auth.hostname) + " #" + runs;
        }

        function settle(ok, code) {
            fetchTimer.stop();
            if (source !== "")
                executable.disconnectSource(source);
            source = "";
            exitCode = code;
            state = ok ? "ok" : "missing";
            if (!ok)
                console.warn("[prradar] gh auth token failed, exit code", code);
            const callbacks = waiting;
            waiting = [];
            auth.fetched(ok);
            for (const cb of callbacks) {
                try {
                    cb(ok);
                } catch (e) {
                    console.warn("[prradar] auth callback error:", e);
                }
            }
        }
    }

    readonly property P5Support.DataSource _executable: P5Support.DataSource {
        id: executable

        engine: "executable"
        connectedSources: []

        onNewData: (sourceName, data) => {
            if (sourceName !== priv.source)
                return;
            const code = Number(data["exit code"]);
            const value = String(data["stdout"] ?? "").trim();
            const ok = code === 0 && value.length > 0;
            priv.token = ok ? value : "";
            priv.settle(ok, Number.isFinite(code) ? code : -1);
        }
    }

    readonly property Timer _fetchTimer: Timer {
        id: fetchTimer

        interval: auth.fetchTimeoutMs
        repeat: false
        onTriggered: {
            if (priv.source !== "")
                priv.settle(false, -1);
        }
    }
}
