#!/usr/bin/env bash
# Устанавливает минимальный набор Android SDK (build-tools 34, platform 34,
# platform-tools) в tools/android-sdk без sdkmanager (он не работает в этом окружении).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
exec "$ROOT/tools/install-sdk-pack.sh"
