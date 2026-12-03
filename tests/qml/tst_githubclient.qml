import QtQuick
import "../../package/contents/ui/services"

QtObject {
    id: root

    property GhAuth auth: GhAuth {}
    property GithubClient client: GithubClient {
        auth: root.auth
    }
    property GithubClient unauthenticated: GithubClient {
        auth: root.badAuth
    }
    property GhAuth badAuth: GhAuth { ghPath: "/nonexistent/gh" }
    property GithubClient slow: GithubClient {
        auth: root.fakeAuth
        endpoint: "https://10.255.255.1/graphql"
        timeoutMs: 1500
    }

    property GithubClient cancelling: GithubClient {
        auth: root.auth
        maxConcurrent: 1
    }

    property GhAuth fakeAuth: GhAuth { ghPath: "/usr/bin/echo" }
    property GithubClient rejected: GithubClient {
        auth: root.fakeAuth
    }

    property int pending: 0

    function describe(label, r) {
        const parts = [label, "kind:", r.kind, "status:", r.status, "ms:", r.durationMs];
        if (r.rateLimit)
            parts.push("cost:", r.rateLimit.cost, "remaining>0:", r.rateLimit.remaining > 0);
        if (r.timedOut)
            parts.push("timedOut");
        if (r.cancelled)
            parts.push("cancelled");
        if (r.noToken)
            parts.push("noToken");
        if (r.kind === "ok" && r.data)
            parts.push("viewerLoginPresent:", !!(r.data.viewer && r.data.viewer.login));
        console.info(parts.join(" "));
    }

    function track(label) {
        pending += 1;
        return r => {
            describe(label, r);
            pending -= 1;
            if (pending === 0)
                Qt.quit();
        };
    }

    Component.onCompleted: {
        const q = "query { viewer { login } rateLimit { cost remaining } }";
        client.request(q, {}, track("viewer#1"));
        client.request(q, {}, track("viewer#2"));
        client.request(q, {}, track("viewer#3"));
        console.info("concurrency active:", client.activeCount, "queued:", client.queuedCount);
        client.requestAsync("query { rateLimit { cost remaining } }", {}).then(track("promise"));
        client.request("query { thisFieldDoesNotExist }", {}, track("invalid-field"));
        unauthenticated.request(q, {}, track("no-gh"));
        slow.request(q, {}, track("timeout"));
        cancelling.request(q, {}, track("cancel-active"));
        cancelling.request(q, {}, track("cancel-queued"));
        cancelling.cancelAll();
        const onRejected = track("bad-token");
        rejected.request(q, {}, r => {
            console.info("bad-token auth state:", fakeAuth.state, "loggedOut:", fakeAuth.loggedOut);
            onRejected(r);
        });
    }
}
