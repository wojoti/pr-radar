#!/usr/bin/env bash
# Renders the README screenshots from synthetic data in Breeze Dark and Breeze Light,
# using a temporary KDE configuration so the desktop theme of this machine is not used.
set -euo pipefail
cd "$(dirname "$0")/../.."
out=$(realpath -m "${1:-docs/screenshots}")
qml=${QML:-/usr/lib/qt6/bin/qml}
mkdir -p "$out"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

render() {
  local theme=$1 colors=$2 plasma=$3 icons=$4
  local dir=$tmp/$theme
  mkdir -p "$dir/config" "$dir/data" "$dir/cache"
  {
    cat "/usr/share/color-schemes/$colors.colors"
    printf '\n[Icons]\nTheme=%s\n\n[KDE]\nAnimationDurationFactor=0\n' "$icons"
  } > "$dir/config/kdeglobals"
  printf '[Theme]\nname=%s\n' "$plasma" > "$dir/config/plasmarc"
  for scene in popup settings; do
    env QT_QPA_PLATFORM=offscreen QT_QPA_PLATFORMTHEME=kde QT_SCALE_FACTOR=2 QT_FORCE_STDERR_LOGGING=1 \
      XDG_CONFIG_HOME="$dir/config" XDG_DATA_HOME="$dir/data" XDG_CACHE_HOME="$dir/cache" \
      "$qml" "tools/screenshots/$scene.qml" -- "$out" "$theme" 2>&1 | grep -E 'SHOT|usage' || true
  done
}

render dark BreezeDark breeze-dark breeze-dark
render light BreezeLight breeze-light breeze
