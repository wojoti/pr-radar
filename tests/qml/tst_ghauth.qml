import QtQuick
import "../../package/contents/ui/services"

QtObject {
    id: root

    property GhAuth auth: GhAuth {}
    property GhAuth broken: GhAuth { ghPath: "/nonexistent/gh" }
    property int pending: 2

    function done() {
        pending -= 1;
        if (pending === 0)
            Qt.quit();
    }

    Component.onCompleted: {
        console.info("GhAuth initial state:", auth.state, "hasToken:", auth.hasToken);
        auth.ensure(ok => {
            console.info("GhAuth ok:", ok, "state:", auth.state, "exit:", auth.lastExitCode, "tokenLength:", auth.token().length);
            auth.ensure(again => {
                console.info("GhAuth cached ok:", again, "tokenLength:", auth.token().length);
                auth.refresh(refreshed => {
                    console.info("GhAuth refresh ok:", refreshed, "state:", auth.state, "tokenLength:", auth.token().length);
                    auth.reject();
                    console.info("GhAuth after reject state:", auth.state, "loggedOut:", auth.loggedOut, "hasToken:", auth.hasToken);
                    root.done();
                });
            });
        });
        broken.ensure(ok => {
            console.info("GhAuth broken path ok:", ok, "state:", broken.state, "exit:", broken.lastExitCode, "loggedOut:", broken.loggedOut);
            root.done();
        });
    }
}
