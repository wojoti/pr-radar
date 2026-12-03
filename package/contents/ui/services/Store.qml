import QtQuick
import QtQuick.LocalStorage

QtObject {
    id: store

    property string databaseName: "prradar"
    readonly property int schemaVersion: 1
    property int retentionDays: 7

    readonly property bool isOpen: priv.db !== null
    readonly property bool wasReset: priv.wasReset

    function open() {
        if (priv.db)
            return true;
        try {
            priv.db = LocalStorage.openDatabaseSync(databaseName, "", "PR Radar state", 5000000);
        } catch (e) {
            console.warn("[prradar] store open failed:", e);
            priv.db = null;
            return false;
        }
        priv.db.transaction(tx => {
            priv.createSchema(tx);
            const rows = tx.executeSql("SELECT value FROM meta WHERE key = 'schemaVersion'").rows;
            const stored = rows.length ? Number(rows.item(0).value) : 0;
            if (stored === store.schemaVersion)
                return;
            if (stored !== 0) {
                priv.dropSchema(tx);
                priv.createSchema(tx);
                priv.wasReset = true;
            }
            tx.executeSql("INSERT OR REPLACE INTO meta (key, value) VALUES ('schemaVersion', ?)", [String(store.schemaVersion)]);
        });
        return true;
    }

    function reset() {
        if (!open())
            return false;
        priv.db.transaction(tx => {
            priv.dropSchema(tx);
            priv.createSchema(tx);
            tx.executeSql("INSERT OR REPLACE INTO meta (key, value) VALUES ('schemaVersion', ?)", [String(store.schemaVersion)]);
        });
        priv.wasReset = true;
        return true;
    }

    function loadSnapshots() {
        const result = {};
        priv.read("SELECT id, snapshot FROM pr", [], row => {
            try {
                result[row.id] = JSON.parse(row.snapshot);
            } catch (e) {
                console.warn("[prradar] store: unreadable snapshot", row.id);
            }
        });
        return result;
    }

    function saveSnapshots(snapshots, now) {
        priv.write(tx => priv.upsertSnapshots(tx, snapshots, now));
    }

    function removeSnapshots(ids) {
        priv.write(tx => priv.deletePrs(tx, ids));
    }

    function loadSeen() {
        const result = new Set();
        priv.read("SELECT pr_id, kind, item_id FROM seen_item", [], row => result.add(row.pr_id + "|" + row.kind + "|" + row.item_id));
        return result;
    }

    function addSeen(keys) {
        priv.write(tx => priv.insertSeen(tx, keys));
    }

    function loadMembership() {
        const result = {};
        priv.read("SELECT watch_id, pr_id, since, missed FROM membership", [], row => {
            if (!result[row.watch_id])
                result[row.watch_id] = {};
            result[row.watch_id][row.pr_id] = {
                since: priv.toEpoch(row.since),
                missed: Number(row.missed) || 0
            };
        });
        return result;
    }

    function saveMembership(membership) {
        priv.write(tx => priv.replaceMembership(tx, membership));
    }

    function loadFlags() {
        const result = {};
        priv.read("SELECT pr_id, muted, hidden FROM pr_flag", [], row => {
            result[row.pr_id] = {
                muted: Number(row.muted) !== 0,
                hidden: Number(row.hidden) || 0
            };
        });
        return result;
    }

    function setFlag(prId, flag) {
        priv.write(tx => {
            const rows = tx.executeSql("SELECT muted, hidden FROM pr_flag WHERE pr_id = ?", [prId]).rows;
            const current = rows.length ? rows.item(0) : { muted: 0, hidden: 0 };
            const muted = flag.muted === undefined ? Number(current.muted) : (flag.muted ? 1 : 0);
            const hidden = flag.hidden === undefined ? Number(current.hidden) : Number(flag.hidden) || 0;
            if (!muted && !hidden)
                tx.executeSql("DELETE FROM pr_flag WHERE pr_id = ?", [prId]);
            else
                tx.executeSql("INSERT OR REPLACE INTO pr_flag (pr_id, muted, hidden) VALUES (?, ?, ?)", [prId, muted, hidden]);
        });
    }

    function loadMeta() {
        const result = {};
        priv.read("SELECT key, value FROM meta", [], row => {
            try {
                result[row.key] = JSON.parse(row.value);
            } catch (e) {
                result[row.key] = row.value;
            }
        });
        return result;
    }

    function getMeta(key) {
        let value;
        priv.read("SELECT value FROM meta WHERE key = ?", [key], row => {
            try {
                value = JSON.parse(row.value);
            } catch (e) {
                value = row.value;
            }
        });
        return value;
    }

    function setMeta(key, value) {
        priv.write(tx => priv.putMeta(tx, key, value));
    }

    function saveCycle(cycle) {
        priv.write(tx => {
            if (cycle.snapshots)
                priv.upsertSnapshots(tx, cycle.snapshots, cycle.now);
            if (cycle.removeIds)
                priv.deletePrs(tx, cycle.removeIds);
            if (cycle.seenAdd)
                priv.insertSeen(tx, cycle.seenAdd);
            if (cycle.membership)
                priv.replaceMembership(tx, cycle.membership);
            const meta = cycle.meta || {};
            for (const key of Object.keys(meta))
                priv.putMeta(tx, key, meta[key]);
        });
    }

    function applyRetention(now) {
        const limit = (now || Date.now()) - store.retentionDays * 86400000;
        const removed = [];
        priv.write(tx => {
            const members = new Set();
            const memberRows = tx.executeSql("SELECT DISTINCT pr_id FROM membership").rows;
            for (let i = 0; i < memberRows.length; i++)
                members.add(memberRows.item(i).pr_id);
            const rows = tx.executeSql("SELECT id, snapshot FROM pr").rows;
            for (let i = 0; i < rows.length; i++) {
                const row = rows.item(i);
                if (members.has(row.id))
                    continue;
                let snapshot = null;
                try {
                    snapshot = JSON.parse(row.snapshot);
                } catch (e) {
                    removed.push(row.id);
                    continue;
                }
                if (snapshot.state !== "MERGED" && snapshot.state !== "CLOSED")
                    continue;
                const endedAt = Date.parse(snapshot.mergedAt || snapshot.closedAt || "");
                if (Number.isFinite(endedAt) && endedAt < limit)
                    removed.push(row.id);
            }
            priv.deletePrs(tx, removed);
        });
        return removed;
    }

    function stats() {
        const result = { prs: 0, seenItems: 0, memberships: 0, flags: 0 };
        const tables = { prs: "pr", seenItems: "seen_item", memberships: "membership", flags: "pr_flag" };
        for (const key of Object.keys(tables))
            priv.read("SELECT COUNT(*) AS n FROM " + tables[key], [], row => result[key] = Number(row.n));
        return result;
    }

    readonly property QtObject _private: QtObject {
        id: priv

        property var db: null
        property bool wasReset: false

        function createSchema(tx) {
            tx.executeSql("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)");
            tx.executeSql("CREATE TABLE IF NOT EXISTS pr (id TEXT PRIMARY KEY, snapshot TEXT NOT NULL, first_seen TEXT, last_seen TEXT, details_at TEXT)");
            tx.executeSql("CREATE TABLE IF NOT EXISTS seen_item (pr_id TEXT, kind TEXT, item_id TEXT, PRIMARY KEY (pr_id, kind, item_id))");
            tx.executeSql("CREATE TABLE IF NOT EXISTS membership (watch_id TEXT, pr_id TEXT, since TEXT, missed INTEGER DEFAULT 0, PRIMARY KEY (watch_id, pr_id))");
            tx.executeSql("CREATE TABLE IF NOT EXISTS pr_flag (pr_id TEXT PRIMARY KEY, muted INTEGER DEFAULT 0, hidden INTEGER DEFAULT 0)");
        }

        function dropSchema(tx) {
            for (const table of ["meta", "pr", "seen_item", "membership", "pr_flag"])
                tx.executeSql("DROP TABLE IF EXISTS " + table);
        }

        function toIso(epoch) {
            return Number.isFinite(epoch) ? new Date(epoch).toISOString() : null;
        }

        function toEpoch(text) {
            const value = Date.parse(text || "");
            return Number.isFinite(value) ? value : null;
        }

        function read(sql, params, each) {
            if (!store.open())
                return;
            db.readTransaction(tx => {
                const rows = tx.executeSql(sql, params).rows;
                for (let i = 0; i < rows.length; i++)
                    each(rows.item(i));
            });
        }

        function write(work) {
            if (!store.open())
                return false;
            try {
                db.transaction(work);
                return true;
            } catch (e) {
                console.warn("[prradar] store write failed:", e);
                return false;
            }
        }

        function upsertSnapshots(tx, snapshots, now) {
            const seenAt = toIso(now || Date.now());
            for (const id of Object.keys(snapshots || {})) {
                const snapshot = snapshots[id];
                tx.executeSql("INSERT INTO pr (id, snapshot, first_seen, last_seen, details_at) VALUES (?, ?, ?, ?, ?) "
                    + "ON CONFLICT(id) DO UPDATE SET snapshot = excluded.snapshot, last_seen = excluded.last_seen, details_at = excluded.details_at",
                    [id, JSON.stringify(snapshot), seenAt, seenAt, toIso(snapshot.detailsAt)]);
            }
        }

        function deletePrs(tx, ids) {
            for (const id of ids || []) {
                tx.executeSql("DELETE FROM pr WHERE id = ?", [id]);
                tx.executeSql("DELETE FROM seen_item WHERE pr_id = ?", [id]);
                tx.executeSql("DELETE FROM pr_flag WHERE pr_id = ?", [id]);
                tx.executeSql("DELETE FROM membership WHERE pr_id = ?", [id]);
            }
        }

        function insertSeen(tx, keys) {
            for (const key of keys || []) {
                const first = key.indexOf("|");
                const second = key.indexOf("|", first + 1);
                if (first < 0 || second < 0)
                    continue;
                tx.executeSql("INSERT OR IGNORE INTO seen_item (pr_id, kind, item_id) VALUES (?, ?, ?)",
                    [key.slice(0, first), key.slice(first + 1, second), key.slice(second + 1)]);
            }
        }

        function replaceMembership(tx, membership) {
            tx.executeSql("DELETE FROM membership");
            for (const watchId of Object.keys(membership || {})) {
                const members = membership[watchId] || {};
                for (const prId of Object.keys(members)) {
                    const entry = members[prId] || {};
                    tx.executeSql("INSERT INTO membership (watch_id, pr_id, since, missed) VALUES (?, ?, ?, ?)",
                        [watchId, prId, toIso(entry.since), Number(entry.missed) || 0]);
                }
            }
        }

        function putMeta(tx, key, value) {
            if (value === undefined || value === null)
                tx.executeSql("DELETE FROM meta WHERE key = ?", [key]);
            else
                tx.executeSql("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", [key, JSON.stringify(value)]);
        }
    }
}
