import QtQuick
import org.kde.kirigami as Kirigami

import "../../package/contents/ui" as UI
import "tst_ui_fixtures.mjs" as F

Rectangle {
    id: root

    readonly property real now: Date.now()
    readonly property var kinds: ["normal", "degraded", "empty", "normal", "paused", "firstStart", "auth", "noWatches", "null"]
    readonly property int iterations: 600
    property int step: 0
    property int seed: 12345

    width: Kirigami.Units.gridUnit * 34
    height: Kirigami.Units.gridUnit * 40
    color: Kirigami.Theme.backgroundColor

    function rand(n) {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed % n;
    }

    function mutate(vm) {
        if (!vm || !vm.sections) return vm;
        const copy = JSON.parse(JSON.stringify(vm));
        const sections = copy.sections.filter(() => rand(5) !== 0);
        for (const s of sections) {
            const base = s.rows.length ? s.rows : [];
            const grown = [];
            const target = rand(12);
            for (let i = 0; i < target && base.length; i += 1) {
                const r = Object.assign({}, base[i % base.length]);
                r.prId = r.prId + "-" + i;
                grown.push(r);
            }
            s.rows = grown;
            s.drafts = (s.drafts || []).slice(0, rand(3));
            s.finished = (s.finished || []).slice(0, rand(3));
        }
        if (rand(3) === 0) sections.reverse();
        copy.sections = sections;
        return copy;
    }

    QtObject {
        id: mock

        property bool expanded: true
        function refresh() {}
        function refreshPr(id) {}
        function openUrl(url) {}
        function setMuted(id, on) {}
        function hidePr(id) {}
        function markSeen() {}
        function copyText(t) {}
        function openSettings() {}
    }

    UI.FullRepresentation {
        id: full

        anchors.fill: parent
        viewModel: null
        actions: mock
    }

    Timer {
        interval: 5
        repeat: true
        running: true
        onTriggered: {
            if (root.step >= root.iterations) {
                stop();
                console.info("RESULT OK iterations:", root.step);
                Qt.quit();
                return;
            }
            const kind = root.kinds[root.rand(root.kinds.length)];
            full.viewModel = root.mutate(F.viewModel(kind, root.now));
            if (root.rand(4) === 0) mock.expanded = !mock.expanded;
            root.step += 1;
        }
    }
}
