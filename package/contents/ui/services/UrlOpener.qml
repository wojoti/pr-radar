import QtQuick
import org.kde.plasma.plasma5support as P5Support
import "../../core/github/weburl.mjs" as WebUrl

QtObject {
    id: opener

    property string command: "xdg-open"

    function open(url) {
        const text = String(url || "");
        if (!WebUrl.isGithubWebUrl(text))
            return false;
        Qt.openUrlExternally(text);
        return true;
    }

    function openInBackground(url) {
        const text = String(url || "");
        if (!WebUrl.isGithubWebUrl(text))
            return false;
        priv.runs += 1;
        // Without an activation token the browser cannot take focus, so the popup stays open.
        const cmd = "env -u XDG_ACTIVATION_TOKEN -u DESKTOP_STARTUP_ID " + priv.quote(opener.command) + " " + priv.quote(text) + " #" + priv.runs;
        executable.connectSource(cmd);
        return true;
    }

    readonly property QtObject _priv: QtObject {
        id: priv

        property int runs: 0

        function quote(text) {
            return "'" + String(text).replace(/'/g, "'\\''") + "'";
        }
    }

    readonly property P5Support.DataSource _executable: P5Support.DataSource {
        id: executable

        engine: "executable"
        connectedSources: []

        onNewData: (sourceName, data) => {
            const code = Number(data["exit code"]);
            if (code !== 0)
                console.warn("[prradar] opening url in background failed, exit code", code);
            executable.disconnectSource(sourceName);
        }
    }
}
