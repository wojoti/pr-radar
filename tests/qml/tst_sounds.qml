import QtQuick
import "../../package/contents/ui/services"

QtObject {
    id: root

    property Sounds sounds: Sounds {
        volume: 0.5
    }
    property Sounds empty: Sounds {
        builtinFolder: "file:///nonexistent/prradar-sounds/"
    }

    function report() {
        const themes = {};
        for (const s of sounds.themeSounds)
            themes[s.theme] = (themes[s.theme] || 0) + 1;
        console.info("ready:", sounds.ready, "builtins:", sounds.builtinSounds.length, "loaded:", sounds.loadedCount, "missing:", JSON.stringify(sounds.missing));
        console.info("builtin ids:", sounds.builtinSounds.map(s => s.name).join(", "));
        console.info("theme sounds per theme:", JSON.stringify(themes));
        console.info("status builtin:ci-failed:", sounds.statusOf("builtin:ci-failed"),
            "builtin:nope:", sounds.statusOf("builtin:nope"),
            "theme:ocean/completion-fail:", sounds.statusOf("theme:ocean/completion-fail"),
            "theme:ocean/nope:", sounds.statusOf("theme:ocean/nope"),
            "file:/tmp/x.oga:", sounds.statusOf("file:/tmp/x.oga"),
            "garbage:", sounds.statusOf("garbage"));
        console.info("empty folder: ready:", empty.ready, "builtins:", empty.builtinSounds.length, "status:", empty.statusOf("builtin:ci-failed"));
        Qt.quit();
    }

    property Timer poll: Timer {
        interval: 100
        repeat: true
        running: true
        property int ticks: 0
        onTriggered: {
            ticks += 1;
            const done = root.sounds.ready && root.sounds.loadedCount > 0 && root.sounds.statusOf("theme:ocean/completion-fail") !== "loading";
            if (done || ticks > 100) {
                stop();
                console.info("waited ms:", ticks * 100);
                root.report();
            }
        }
    }
}
