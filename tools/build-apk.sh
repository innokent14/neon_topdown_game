#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SDK="$ROOT/tools/android-sdk"
BT="$SDK/build-tools/34.0.0"
PLATFORM="$SDK/platforms/android-34/android.jar"
ANDROID="$ROOT/android"
BUILD="$ROOT/tools/apk-build"
ASSETS="$BUILD/assets"
OUT="$ANDROID/neon-arena-1.1.apk"

if [ ! -x "$BT/aapt2" ] || [ ! -f "$PLATFORM" ]; then
  echo "Android SDK packages missing. Run tools/install-sdk-pack.sh first." >&2
  exit 1
fi

rm -rf "$BUILD"
mkdir -p "$BUILD/classes" "$BUILD/dex" "$BUILD/res" "$ASSETS/www"

# web assets
cp "$ROOT/index.html" "$ROOT/style.css" "$ASSETS/www/"
cp "$ROOT/manifest.webmanifest" "$ROOT/sw.js" "$ASSETS/www/" 2>/dev/null || true
cp -r "$ROOT/js" "$ASSETS/www/"
if [ -d "$ROOT/icons" ]; then cp -r "$ROOT/icons" "$ASSETS/www/"; fi

# resources + manifest
"$BT/aapt2" compile --dir "$ANDROID/res" -o "$BUILD/res.zip"
"$BT/aapt2" link \
  -o "$BUILD/unsigned.apk" \
  -I "$PLATFORM" \
  --manifest "$ANDROID/AndroidManifest.xml" \
  -A "$ASSETS" \
  -R "$BUILD/res.zip" \
  --java "$BUILD/gen" \
  --auto-add-overlay \
  --min-sdk-version 23 \
  --target-sdk-version 34

# java -> dex
javac --release 8 -classpath "$PLATFORM" -d "$BUILD/classes" \
  "$ANDROID/src/com/neonarena/game/MainActivity.java"
"$BT/d8" --min-api 23 --lib "$PLATFORM" --output "$BUILD/dex" \
  "$BUILD"/classes/com/neonarena/game/*.class

# fail early if nested MainActivity classes did not make it into the dex
if ! "$BT/dexdump" "$BUILD/dex/classes.dex" 2>/dev/null | grep -q 'MainActivity\$1'; then
  echo "ERROR: MainActivity nested classes missing from classes.dex" >&2
  exit 1
fi

# add dex to apk
python3 - "$BUILD/unsigned.apk" "$BUILD/dex/classes.dex" <<'PY'
import sys, zipfile
apk, dex = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(apk, 'a', zipfile.ZIP_DEFLATED) as z:
    z.write(dex, 'classes.dex')
PY

# align + sign
"$BT/zipalign" -f 4 "$BUILD/unsigned.apk" "$BUILD/aligned.apk"
KEYSTORE="$ROOT/tools/debug.keystore"
if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -v \
    -keystore "$KEYSTORE" -storepass android -alias androiddebugkey -keypass android \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=Android Debug,O=Android,C=US" >/dev/null 2>&1
fi
"$BT/apksigner" sign \
  --ks "$KEYSTORE" --ks-pass pass:android --key-pass pass:android \
  --out "$OUT" "$BUILD/aligned.apk"
"$BT/apksigner" verify --verbose "$OUT"

echo "APK_READY $OUT"
ls -lh "$OUT"
