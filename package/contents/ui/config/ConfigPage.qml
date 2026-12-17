import QtQuick
import org.kde.kcmutils as KCM

KCM.SimpleKCM {
    property int cfg_intervalFastSec: 60
    property int cfg_intervalIdleSec: 180
    property string cfg_ghPath: "gh"
    property string cfg_defaultOwner: ""
    property int cfg_resultLimit: 50
    property int cfg_finishedHours: 24
    property bool cfg_draftsInBadge: false
    property bool cfg_draftsCollapsed: true
    property string cfg_watchesJson: "[{\"id\":\"mine\",\"name\":\"My PRs\",\"query\":\"mine\",\"profile\":\"p-mine\",\"inBadge\":true,\"enabled\":true}]"
    property string cfg_profilesJson: ""
    property string cfg_aliasesJson: "{}"
    property string cfg_groupsJson: "[]"
    property int cfg_soundVolume: 70
    property int cfg_soundMinGapSec: 3
    property bool cfg_soundsInDnd: false
    property bool cfg_blinkInDnd: true
    property bool cfg_startupSummarySound: false
    property int cfg_coalesceThreshold: 5
    property bool cfg_absenceSummary: true
    property string cfg_errorChannelsJson: "{\"blink\":\"off\",\"popup\":\"persistent\",\"sound\":\"builtin:error\"}"
    property var cfg_ignoredAuthors: []

    property int cfg_intervalFastSecDefault: 60
    property int cfg_intervalIdleSecDefault: 180
    property string cfg_ghPathDefault: "gh"
    property string cfg_defaultOwnerDefault: ""
    property int cfg_resultLimitDefault: 50
    property int cfg_finishedHoursDefault: 24
    property bool cfg_draftsInBadgeDefault: false
    property bool cfg_draftsCollapsedDefault: true
    property string cfg_watchesJsonDefault: "[{\"id\":\"mine\",\"name\":\"My PRs\",\"query\":\"mine\",\"profile\":\"p-mine\",\"inBadge\":true,\"enabled\":true}]"
    property string cfg_profilesJsonDefault: ""
    property string cfg_aliasesJsonDefault: "{}"
    property string cfg_groupsJsonDefault: "[]"
    property int cfg_soundVolumeDefault: 70
    property int cfg_soundMinGapSecDefault: 3
    property bool cfg_soundsInDndDefault: false
    property bool cfg_blinkInDndDefault: true
    property bool cfg_startupSummarySoundDefault: false
    property int cfg_coalesceThresholdDefault: 5
    property bool cfg_absenceSummaryDefault: true
    property string cfg_errorChannelsJsonDefault: "{\"blink\":\"off\",\"popup\":\"persistent\",\"sound\":\"builtin:error\"}"
    property var cfg_ignoredAuthorsDefault: []
}
