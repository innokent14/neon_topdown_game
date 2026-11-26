#!/usr/bin/env bash
set -euo pipefail
ROOT="$PWD/tools/android-sdk"
mkdir -p "$ROOT/build-tools/34.0.0" "$ROOT/platforms/android-34" "$ROOT/platform-tools" "$PWD/tools/dl"
cd "$PWD/tools/dl"
echo "download build tools"
curl -fL --retry 3 -o build-tools.zip https://dl.google.com/android/repository/build-tools_r34-linux.zip
echo "download platform"
curl -fL --retry 3 -o platform.zip https://dl.google.com/android/repository/platform-34-ext7_r03.zip
echo "download platform-tools"
curl -fL --retry 3 -o platform-tools.zip https://dl.google.com/android/repository/platform-tools_r37.0.3-linux.zip
echo "extract"
rm -rf bt pt pl
mkdir -p bt pt pl
unzip -q -o build-tools.zip -d bt
unzip -q -o platform-tools.zip -d pt
unzip -q -o platform.zip -d pl
BT_DIR=$(find bt -maxdepth 1 -mindepth 1 -type d | head -1)
PL_DIR=$(find pl -maxdepth 1 -mindepth 1 -type d | head -1)
cp -a "$BT_DIR"/. "$ROOT/build-tools/34.0.0"/
cp -a "$PL_DIR"/. "$ROOT/platforms/android-34"/
cp -a pt/platform-tools/. "$ROOT/platform-tools"/
echo "ANDROID_PACKAGES_READY"
ls "$ROOT/build-tools/34.0.0" | head
ls "$ROOT/platforms/android-34" | head
