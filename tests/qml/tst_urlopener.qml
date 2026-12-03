import QtQuick

import "../../package/contents/ui/services" as S

Item {
    id: root

    property int failures: 0

    function check(cond, label) {
        if (!cond)
            failures += 1;
        console.info(cond ? "PASS" : "FAIL", label);
    }

    S.UrlOpener {
        id: opener
        command: "true"
    }

    Component.onCompleted: {
        check(opener.openInBackground("https://github.com/acme/api/pull/7") === true, "github url is accepted");
        check(opener.openInBackground("file:///etc/passwd") === false, "non-https url is rejected");
        check(opener.openInBackground("https://example.com/acme/api/pull/7") === false, "url outside github.com is rejected");
        check(opener.openInBackground("https://github.com.example.com/x") === false, "lookalike host is rejected");
        check(opener.open("file:///etc/passwd") === false, "open rejects non-https url");
        check(opener.open("https://example.com/x") === false, "open rejects url outside github.com");
        check(opener.open("") === false, "open rejects empty url");
        check(opener.openInBackground("https://github.com/acme/x'; touch /tmp/pwn; '") === false, "url with quotes is rejected");
        check(opener.openInBackground("") === false, "empty url is rejected");
        done.start();
    }

    Timer {
        id: done
        interval: 1500
        onTriggered: {
            console.info("failures:", root.failures);
            Qt.exit(root.failures === 0 ? 0 : 1);
        }
    }
}
