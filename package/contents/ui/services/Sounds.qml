pragma ComponentBehavior: Bound

import QtQuick
import QtQml.Models
import QtMultimedia
import Qt.labs.folderlistmodel

QtObject {
    id: sounds

    property real volume: 0.7
    property url builtinFolder: Qt.resolvedUrl("../../sounds/")
    property url themeRoot: "file:///usr/share/sounds/"

    readonly property var builtinSounds: priv.builtins
    readonly property var themeSounds: priv.themes
    readonly property var missing: priv.missing
    readonly property int loadedCount: priv.loaded
    readonly property bool ready: builtinModel.status === FolderListModel.Ready && priv.loading === 0

    signal failed(string id, string reason)

    function play(id) {
        return priv.start(id);
    }

    function preview(id) {
        stop();
        return priv.start(id);
    }

    function stop() {
        for (const name of Object.keys(priv.effects))
            priv.effects[name].stop();
        if (priv.player)
            priv.player.stop();
    }

    function statusOf(id) {
        const parsed = priv.parse(id);
        if (!parsed)
            return "invalid";
        if (parsed.kind === "builtin") {
            const effect = priv.effects[parsed.name];
            if (!effect)
                return builtinModel.status === FolderListModel.Ready ? "missing" : "loading";
            if (effect.status === SoundEffect.Ready)
                return "ready";
            return effect.status === SoundEffect.Error ? "error" : "loading";
        }
        if (parsed.kind === "theme")
            return priv.themeIndex[id] ? "ready" : (priv.themesPending ? "loading" : "missing");
        return priv.missing.indexOf(id) >= 0 ? "error" : "unknown";
    }

    function has(id) {
        return statusOf(id) === "ready";
    }

    readonly property QtObject _private: QtObject {
        id: priv

        property var effects: ({})
        property var builtins: []
        property var themes: []
        property var themeIndex: ({})
        property bool themesPending: true
        property var missing: []
        property int loaded: 0
        property int loading: 0
        property MediaPlayer player: null
        property string playerId: ""

        function nameOf(effect) {
            const text = decodeURIComponent(String(effect.source));
            return text.slice(text.lastIndexOf("/") + 1).replace(/\.wav$/i, "");
        }

        function parse(id) {
            const text = String(id || "");
            const colon = text.indexOf(":");
            if (colon <= 0)
                return null;
            const kind = text.slice(0, colon);
            const rest = text.slice(colon + 1);
            if (kind === "builtin" && rest)
                return { kind: kind, name: rest };
            if (kind === "theme" && rest.indexOf("/") > 0)
                return { kind: kind, theme: rest.slice(0, rest.indexOf("/")), name: rest.slice(rest.indexOf("/") + 1) };
            if (kind === "file" && rest.charAt(0) === "/")
                return { kind: kind, path: rest };
            return null;
        }

        function fileUrl(path) {
            return "file://" + path.split("/").map(encodeURIComponent).join("/");
        }

        function markMissing(id, reason) {
            if (missing.indexOf(id) < 0)
                missing = missing.concat([id]);
            console.warn("[prradar] sound unavailable:", id, reason);
            sounds.failed(id, reason);
        }

        function start(id) {
            const parsed = parse(id);
            if (!parsed) {
                markMissing(String(id), "invalid id");
                return false;
            }
            if (parsed.kind === "builtin") {
                const effect = effects[parsed.name];
                if (!effect || effect.status !== SoundEffect.Ready) {
                    markMissing(id, effect ? "not loaded" : "no such built-in sound");
                    return false;
                }
                effect.play();
                return true;
            }
            let url = "";
            if (parsed.kind === "theme") {
                const entry = themeIndex[id];
                url = entry ? fileUrl(entry.path) : String(sounds.themeRoot) + parsed.theme + "/stereo/" + parsed.name + ".oga";
            } else {
                url = fileUrl(parsed.path);
            }
            if (!player)
                player = playerFactory.createObject(sounds) as MediaPlayer;
            player.stop();
            playerId = id;
            player.source = url;
            player.play();
            return true;
        }

        function rebuildBuiltins() {
            const list = [];
            let ready = 0;
            let pending = 0;
            for (const name of Object.keys(effects).sort()) {
                list.push({ id: "builtin:" + name, name: name });
                const status = effects[name].status;
                if (status === SoundEffect.Ready)
                    ready += 1;
                else if (status === SoundEffect.Loading || status === SoundEffect.Null)
                    pending += 1;
                else if (status === SoundEffect.Error)
                    markMissing("builtin:" + name, "failed to load");
            }
            builtins = list;
            loaded = ready;
            loading = pending;
        }

        function rebuildThemes() {
            const list = [];
            const index = {};
            let pending = themeDirs.status !== FolderListModel.Ready;
            for (let i = 0; i < themeLists.count; i++) {
                const model = themeLists.objectAt(i) as FolderListModel;
                if (!model)
                    continue;
                if (model.status === FolderListModel.Loading)
                    pending = true;
                const theme = themeDirs.get(i, "fileName");
                for (let j = 0; j < model.count; j++) {
                    const name = model.get(j, "fileBaseName");
                    const entry = { id: "theme:" + theme + "/" + name, theme: theme, name: name, path: model.get(j, "filePath") };
                    if (!index[entry.id]) {
                        index[entry.id] = entry;
                        list.push(entry);
                    }
                }
            }
            themes = list;
            themeIndex = index;
            themesPending = pending;
        }
    }

    readonly property FolderListModel _builtinModel: FolderListModel {
        id: builtinModel

        folder: sounds.builtinFolder
        nameFilters: ["*.wav"]
        showDirs: false
    }

    readonly property Instantiator _builtinEffects: Instantiator {
        model: builtinModel
        delegate: SoundEffect {
            required property url fileUrl

            source: fileUrl
            volume: sounds.volume
            onStatusChanged: Qt.callLater(priv.rebuildBuiltins)
        }
        onObjectAdded: (index, object) => {
            const effect = object as SoundEffect;
            const effects = Object.assign({}, priv.effects);
            effects[priv.nameOf(effect)] = effect;
            priv.effects = effects;
            Qt.callLater(priv.rebuildBuiltins);
        }
        onObjectRemoved: (index, object) => {
            const effects = Object.assign({}, priv.effects);
            delete effects[priv.nameOf(object as SoundEffect)];
            priv.effects = effects;
            Qt.callLater(priv.rebuildBuiltins);
        }
    }

    readonly property FolderListModel _themeDirs: FolderListModel {
        id: themeDirs

        folder: sounds.themeRoot
        showFiles: false
        showDirs: true
        showDotAndDotDot: false
        onStatusChanged: Qt.callLater(priv.rebuildThemes)
    }

    readonly property Instantiator _themeLists: Instantiator {
        id: themeLists

        model: themeDirs
        delegate: FolderListModel {
            required property string fileName

            folder: String(sounds.themeRoot) + fileName + "/stereo/"
            nameFilters: ["*.oga", "*.ogg", "*.wav", "*.flac"]
            showDirs: false
            onStatusChanged: Qt.callLater(priv.rebuildThemes)
            onCountChanged: Qt.callLater(priv.rebuildThemes)
        }
        onObjectAdded: Qt.callLater(priv.rebuildThemes)
    }

    readonly property Component _playerFactory: Component {
        id: playerFactory

        MediaPlayer {
            audioOutput: AudioOutput {
                volume: sounds.volume
            }
            onErrorOccurred: (error, errorString) => priv.markMissing(priv.playerId, errorString)
        }
    }
}
