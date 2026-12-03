import QtQuick
import org.kde.notification
import "../../package/contents/ui/services"

QtObject {
    id: root

    property Notifier notifier: Notifier {}
    property Notifier fallback: Notifier { forceFallback: true }
    property Notifier installedComponent: Notifier { componentName: "plasma_workspace" }

    function describe(label, n) {
        console.info(label, "component:", n.componentName, "eventId:", n.eventId,
            "persistent:", (n.flags & Notification.Persistent) !== 0,
            "urgencyNormal:", n.urgency === Notification.NormalUrgency,
            "actions:", n.actions.length, n.actions.length ? "[" + Array.from(n.actions).map(a => a.label).join(", ") + "]" : "",
            "default:", n.defaultAction ? n.defaultAction.label : "-",
            "autoDelete:", n.autoDelete);
    }

    Component.onCompleted: {
        console.info("notifyrcInstalled:", notifier.notifyrcInstalled, "usingFallback:", notifier.usingFallback, "fallback.usingFallback:", fallback.usingFallback);
        const pr = notifier.prepare({
            eventId: "ciFailed",
            prId: "PR_test",
            title: "CI failed · api #1",
            text: "Synthetic",
            persistent: true,
            url: "https://example.invalid/acme/api/pull/1",
            checksUrl: "https://example.invalid/acme/api/pull/1/checks",
            actions: ["openChecks", "mutePr"]
        });
        describe("ciFailed:", pr);
        const summary = notifier.prepare({
            eventId: "summary",
            prId: null,
            title: "PR Radar: 6 changes in 6 PRs",
            text: "Synthetic",
            persistent: false,
            url: null,
            checksUrl: null,
            actions: ["show"]
        });
        describe("summary:", summary);
        const viaFallback = fallback.prepare({ eventId: "merged", prId: "PR_x", title: "t", text: "", persistent: false, actions: ["mutePr"] });
        describe("fallback:", viaFallback);
        const direct = installedComponent.prepare({ eventId: "notification", prId: "PR_y", title: "t", text: "", persistent: false, actions: [] });
        console.info("installed component detected:", installedComponent.notifyrcInstalled, "usingFallback:", installedComponent.usingFallback);
        describe("direct:", direct);
        direct.destroy();
        console.info("live (sent) notifications:", notifier.liveCount + fallback.liveCount);
        const markup = notifier.prepare({ eventId: "ciFailed", prId: "PR_m", title: "t", text: "Fix List<Foo> & <b>bar</b>", persistent: false, actions: [] });
        const escaped = markup.text === "Fix List&lt;Foo&gt; &amp; &lt;b&gt;bar&lt;/b&gt;";
        console.info(escaped ? "PASS" : "FAIL", "body markup is escaped");
        markup.destroy();
        pr.destroy();
        summary.destroy();
        viaFallback.destroy();
        Qt.callLater(() => Qt.exit(escaped ? 0 : 1));
    }
}
