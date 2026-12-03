import QtQuick
import "../../package/contents/ui/services"

QtObject {
    id: root

    readonly property string dbName: "prradar-test-harness"
    property Store store: Store { databaseName: root.dbName }
    property Store reopened: Store { databaseName: root.dbName }
    property int failures: 0

    function check(label, condition) {
        if (!condition)
            failures += 1;
        console.info(condition ? "PASS" : "FAIL", label);
    }

    function snapshot(id, number, state, endedAt) {
        return {
            id: id,
            repo: "acme/api",
            number: number,
            title: "Synthetic " + number,
            author: "alice",
            state: state,
            mergedAt: state === "MERGED" ? endedAt : null,
            closedAt: state === "MERGED" || state === "CLOSED" ? endedAt : null,
            updatedAt: "2026-12-01T10:00:00Z",
            detailsAt: 1796292000000
        };
    }

    Component.onCompleted: {
        const now = Date.parse("2026-12-03T12:00:00Z");
        const t0 = Date.now();
        check("open", store.open());
        store.reset();
        check("empty after reset", Object.keys(store.loadSnapshots()).length === 0);

        const snaps = {};
        for (let i = 1; i <= 100; i++)
            snaps["PR_a" + i] = snapshot("PR_a" + i, i, "OPEN", null);
        snaps.PR_old = snapshot("PR_old", 500, "MERGED", "2026-11-01T10:00:00Z");
        snaps.PR_recent = snapshot("PR_recent", 501, "CLOSED", "2026-12-02T10:00:00Z");
        snaps.PR_member = snapshot("PR_member", 502, "MERGED", "2026-10-01T10:00:00Z");
        const w0 = Date.now();
        store.saveSnapshots(snaps, now);
        console.info("saveSnapshots 103 ms:", Date.now() - w0);
        const loaded = store.loadSnapshots();
        check("snapshots round trip", Object.keys(loaded).length === 103 && loaded.PR_a7.number === 7 && loaded.PR_a7.repo === "acme/api");

        store.addSeen(["PR_a1|review|R_1", "PR_a1|comment|C_1", "PR_old|comment|C_9", "PR_a1|review|R_1"]);
        const seen = store.loadSeen();
        check("seen set", seen.size === 3 && seen.has("PR_a1|comment|C_1"));

        store.saveMembership({ mine: { PR_a1: { since: now, missed: 0 }, PR_member: { since: now, missed: 2 } }, team: { PR_a2: { since: now } } });
        const membership = store.loadMembership();
        check("membership", membership.mine.PR_member.missed === 2 && membership.mine.PR_a1.since === now && Object.keys(membership.team).length === 1);

        store.setFlag("PR_a3", { muted: true });
        store.setFlag("PR_a3", { hidden: Date.parse("2026-12-01T10:00:00Z") });
        store.setFlag("PR_a4", { muted: true });
        store.setFlag("PR_a4", { muted: false });
        const flags = store.loadFlags();
        check("flags", flags.PR_a3.muted === true && flags.PR_a3.hidden === Date.parse("2026-12-01T10:00:00Z") && flags.PR_a4 === undefined);

        store.setMeta("viewer", "me");
        store.setMeta("lastSync", now);
        check("meta", store.getMeta("viewer") === "me" && store.loadMeta().lastSync === now && store.getMeta("schemaVersion") === store.schemaVersion);

        store.saveCycle({
            now: now,
            snapshots: { PR_a1: snapshot("PR_a1", 1, "MERGED", "2026-12-03T11:00:00Z") },
            seenAdd: ["PR_a1|comment|C_2"],
            membership: { mine: { PR_a1: { since: now, missed: 1 }, PR_member: { since: now, missed: 0 } } },
            meta: { lastSync: now + 1 }
        });
        check("saveCycle", store.loadSnapshots().PR_a1.state === "MERGED" && store.loadSeen().size === 4 && store.getMeta("lastSync") === now + 1 && !store.loadMembership().team);

        const removed = store.applyRetention(now);
        check("retention removes only old non-member finished PR", removed.length === 1 && removed[0] === "PR_old");
        check("retention cleaned seen items", !store.loadSeen().has("PR_old|comment|C_9"));

        const stats = store.stats();
        check("stats", stats.prs === 102 && stats.memberships === 2 && stats.flags === 1);

        store.setMeta("schemaVersion", 0);
        store.setMeta("schemaVersion", 999);
        check("reopen with other schema resets", reopened.open() && reopened.wasReset && Object.keys(reopened.loadSnapshots()).length === 0);

        store.reset();
        check("final reset", store.stats().prs === 0);
        console.info("total ms:", Date.now() - t0, "failures:", failures);
        Qt.quit();
    }
}
