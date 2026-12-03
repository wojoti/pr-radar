import QtQuick
import "../../core/github/http.mjs" as Http
import "../../core/github/queries.mjs" as Queries

QtObject {
    id: client

    property GhAuth auth
    property string endpoint: "https://api.github.com/graphql"
    property int timeoutMs: 20000
    property int maxConcurrent: 2
    property bool nextGlobalIds: true

    readonly property int activeCount: priv.active.length
    readonly property int queuedCount: priv.queue.length
    readonly property var lastRateLimit: priv.rateLimit

    signal rateLimitUpdated(var rateLimit)

    function request(query, variables, callback) {
        priv.nextId += 1;
        const id = priv.nextId;
        priv.queue = priv.queue.concat([{
            id: id,
            query: query,
            variables: variables || {},
            callback: callback,
            authRetried: false,
            startedAt: 0,
            deadline: 0,
            xhr: null,
            done: false
        }]);
        priv.pump();
        return id;
    }

    function requestAsync(query, variables) {
        return new Promise(resolve => request(query, variables, resolve));
    }

    function cancelAll() {
        const queued = priv.queue;
        const active = priv.active;
        priv.queue = [];
        for (const req of queued)
            priv.finish(req, priv.synthetic("network", 0, { cancelled: true }), false);
        for (const req of active)
            priv.abort(req, { cancelled: true });
    }

    readonly property QtObject _private: QtObject {
        id: priv

        property int nextId: 0
        property var queue: []
        property var active: []
        property var rateLimit: null

        function synthetic(kind, status, extra) {
            const result = {
                kind: kind,
                data: null,
                errors: [],
                rateLimit: null,
                retryAfterSec: null,
                status: status,
                durationMs: 0,
                timedOut: false,
                cancelled: false
            };
            return Object.assign(result, extra || {});
        }

        function pump() {
            while (active.length < Math.max(1, client.maxConcurrent) && queue.length > 0) {
                const req = queue[0];
                queue = queue.slice(1);
                active = active.concat([req]);
                req.startedAt = Date.now();
                start(req);
            }
        }

        function start(req) {
            if (!client.auth) {
                finish(req, synthetic("auth", 0, { noToken: true }), true);
                return;
            }
            client.auth.ensure(ok => {
                if (req.done)
                    return;
                if (!ok) {
                    finish(req, synthetic("auth", 0, { noToken: true }), true);
                    return;
                }
                send(req);
            });
        }

        function send(req) {
            const xhr = new XMLHttpRequest();
            req.xhr = xhr;
            req.deadline = Date.now() + client.timeoutMs;
            xhr.onreadystatechange = () => {
                if (xhr.readyState !== XMLHttpRequest.DONE || req.done || req.xhr !== xhr)
                    return;
                received(req, xhr);
            };
            xhr.open("POST", client.endpoint);
            xhr.setRequestHeader("Authorization", "bearer " + client.auth.token());
            xhr.setRequestHeader("Content-Type", "application/json");
            xhr.setRequestHeader("Accept", "application/json");
            xhr.setRequestHeader("User-Agent", "pr-radar");
            if (client.nextGlobalIds)
                xhr.setRequestHeader("X-Github-Next-Global-ID", "1");
            xhr.send(Queries.requestBody(req.query, req.variables));
            watchdog.start();
        }

        function headersOf(xhr) {
            const headers = {};
            const lines = String(xhr.getAllResponseHeaders() || "").split(/\r?\n/);
            for (const line of lines) {
                const at = line.indexOf(":");
                if (at > 0)
                    headers[line.slice(0, at).trim().toLowerCase()] = line.slice(at + 1).trim();
            }
            return headers;
        }

        function received(req, xhr) {
            const status = xhr.status;
            const result = Object.assign(Http.classifyResponse({
                status: status,
                headers: status ? headersOf(xhr) : {},
                body: status ? xhr.responseText : ""
            }), {
                status: status,
                durationMs: 0,
                timedOut: false,
                cancelled: false
            });
            req.xhr = null;
            if (result.kind === "auth" && status === 401) {
                if (!req.authRetried) {
                    req.authRetried = true;
                    client.auth.refresh(ok => {
                        if (req.done)
                            return;
                        if (ok)
                            send(req);
                        else
                            finish(req, result, true);
                    });
                    return;
                }
                client.auth.reject();
            }
            finish(req, result, true);
        }

        function abort(req, extra) {
            const xhr = req.xhr;
            req.xhr = null;
            finish(req, synthetic("network", 0, extra), true);
            if (xhr)
                xhr.abort();
        }

        function finish(req, result, wasActive) {
            if (req.done)
                return;
            req.done = true;
            if (wasActive)
                active = active.filter(r => r.id !== req.id);
            if (req.startedAt)
                result.durationMs = Date.now() - req.startedAt;
            if (result.rateLimit) {
                rateLimit = result.rateLimit;
                client.rateLimitUpdated(result.rateLimit);
            }
            if (result.kind !== "ok")
                console.warn("[prradar] graphql request", req.id, "kind:", result.kind, "status:", result.status, result.timedOut ? "timeout" : "");
            if (req.callback) {
                try {
                    req.callback(result);
                } catch (e) {
                    console.warn("[prradar] request callback error:", e);
                }
            }
            pump();
        }
    }

    readonly property Timer _watchdog: Timer {
        id: watchdog

        interval: 250
        repeat: true
        onTriggered: {
            const now = Date.now();
            for (const req of priv.active) {
                if (req.xhr && req.deadline > 0 && now >= req.deadline)
                    priv.abort(req, { timedOut: true });
            }
            if (priv.active.length === 0)
                stop();
        }
    }
}
