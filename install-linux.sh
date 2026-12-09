#!/usr/bin/env bash
# Build Epiplan and install it for the current user: binary, icon and desktop shortcut.
set -euo pipefail

cd "$(dirname "$0")"

npm ci
npx tauri build --no-bundle

data="${XDG_DATA_HOME:-$HOME/.local/share}"
bin="$HOME/.local/bin"
app_id="planning-app"

install -Dm755 target/release/planning-app "$bin/$app_id"
install -Dm644 src-tauri/icons/128x128.png "$data/icons/hicolor/128x128/apps/$app_id.png"
mkdir -p "$data/applications"
cat > "$data/applications/epiplan.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Epiplan
Comment=Rappels et notifications du planning my.epitech.eu
Exec="$bin/$app_id"
Icon=$app_id
StartupWMClass=planning-app
Terminal=false
Categories=Office;Calendar;
EOF

if command -v update-desktop-database >/dev/null; then
    update-desktop-database "$data/applications"
fi

echo "Epiplan installé dans $bin et le menu des applications."
