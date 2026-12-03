#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if kpackagetool6 -t Plasma/Applet -s local.prradar >/dev/null 2>&1; then
  kpackagetool6 -t Plasma/Applet -u package
else
  kpackagetool6 -t Plasma/Applet -i package
fi
install -Dm644 notifyrc/prradar.notifyrc "$HOME/.local/share/knotifications6/prradar.notifyrc"
echo "Restart plasmashell to load the new version: systemctl --user restart plasma-plasmashell"
