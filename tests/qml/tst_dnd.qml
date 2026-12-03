import QtQuick
import "../../package/contents/ui/services"

QtObject {
    property Dnd dnd: Dnd {}

    Component.onCompleted: {
        console.info("serverValid:", dnd.serverValid, "serverInhibited:", dnd.serverInhibited,
            "inhibitedUntilSet:", dnd.inhibitedUntil > 0, "inhibitedByApplication:", dnd.inhibitedByApplication);
        console.info("inhibited:", dnd.inhibited, "soundsInhibited:", dnd.soundsInhibited, "source:", dnd.source);
        Qt.quit();
    }
}
