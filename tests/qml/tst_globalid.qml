import QtQuick
import "../../package/contents/ui/services"

QtObject {
    id: root

    property GhAuth auth: GhAuth {}
    property GithubClient legacy: GithubClient {
        auth: root.auth
        nextGlobalIds: false
    }
    property GithubClient next: GithubClient {
        auth: root.auth
        nextGlobalIds: true
    }
    property int pending: 0

    readonly property string query: "query {
        rateLimit { cost remaining }
        viewer { id }
        oldest: search(query: \"is:pr author:@me sort:created-asc\", type: ISSUE_ADVANCED, first: 1) { nodes { ... on PullRequest { id } } }
        newest: search(query: \"is:pr author:@me sort:created-desc\", type: ISSUE_ADVANCED, first: 1) { nodes { ... on PullRequest { id } } }
    }"

    function prefix(id) {
        return id ? String(id).slice(0, 4) : "-";
    }

    function run(label, client) {
        pending += 1;
        client.request(query, {}, r => {
            if (r.kind === "ok") {
                const d = r.data;
                const oldest = d.oldest.nodes.length ? d.oldest.nodes[0].id : null;
                const newest = d.newest.nodes.length ? d.newest.nodes[0].id : null;
                console.info(label, "viewer:", prefix(d.viewer.id), "oldestPr:", prefix(oldest), "newestPr:", prefix(newest), "cost:", r.rateLimit ? r.rateLimit.cost : "?");
                if (oldest)
                    root.lookups.push({ label: label, id: oldest });
            } else {
                console.info(label, "kind:", r.kind, "status:", r.status);
            }
            pending -= 1;
            if (pending === 0)
                root.crossCheck();
        });
    }

    property var lookups: []

    function crossCheck() {
        const ids = lookups.map(l => l.id);
        if (ids.length === 0) {
            Qt.quit();
            return;
        }
        next.request("query($ids: [ID!]!) { nodes(ids: $ids) { id } }", { ids: ids }, r => {
            if (r.kind === "ok")
                console.info("nodes() with header returns:", r.data.nodes.map(n => n ? prefix(n.id) : "null").join(", "), "for inputs:", ids.map(prefix).join(", "));
            else
                console.info("nodes() kind:", r.kind, "status:", r.status, r.errors.length ? r.errors[0].type : "");
            legacy.request("query($ids: [ID!]!) { nodes(ids: $ids) { id } }", { ids: ids }, r2 => {
                if (r2.kind === "ok")
                    console.info("nodes() without header returns:", r2.data.nodes.map(n => n ? prefix(n.id) : "null").join(", "));
                else
                    console.info("nodes() without header kind:", r2.kind, "status:", r2.status);
                Qt.quit();
            });
        });
    }

    Component.onCompleted: {
        run("without header", legacy);
        run("with header", next);
    }
}
