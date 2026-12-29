#!/usr/bin/env bash
# Runs the partner app's Maestro UI tests (.maestro/) on an Android emulator on this computer, against a throwaway test backend.
#
#   scripts/e2e-android.sh                     # every flow
#   scripts/e2e-android.sh .maestro/02-request-name-change.yaml   # one flow
#   E2E_REBUILD=1 scripts/e2e-android.sh       # rebuild and reinstall the debug app first
#
# What it starts (only if it is not already running), and stops again at the end:
#   - the emulator E2E_AVD (default leaf_phone), with a window so you can watch;
#   - the test backend (npm run e2e:backend in ../keystone-backend): its own fresh database, fixed test codes, nothing sent for real;
#   - Metro, with the app pointed at that backend (http://localhost:3101/api/v1 in the emulator, through an adb port reverse).
# Needs: the Android SDK (ANDROID_HOME, default ~/Android/Sdk), JDK 17+ (JAVA_HOME, default the system JDK 21), mongod, and
# Maestro (~/.maestro/maestro/bin/maestro). Results (JUnit report, screenshots) go to e2e-results/.
set -euo pipefail

HERE="$(cd "$(dirname "$0")/.." && pwd)"
BACKEND_DIR="${BACKEND_DIR:-$HERE/../keystone-backend}"
ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
export ANDROID_HOME
export JAVA_HOME="${JAVA_HOME:-/usr/lib/jvm/java-21-openjdk-amd64}"
ADB="$ANDROID_HOME/platform-tools/adb"
MAESTRO="${MAESTRO:-$HOME/.maestro/maestro/bin/maestro}"
AVD="${E2E_AVD:-leaf_phone}"
API_PORT="${E2E_API_PORT:-3101}"
APP_ID="com.keystone.events.provider"
APK="$HERE/android/app/build/outputs/apk/debug/app-debug.apk"
RESULTS="$HERE/e2e-results"
mkdir -p "$RESULTS"

# Everything this script starts runs in its own process group (setsid), so stopping it also stops what it started (npx -> expo -> node).
started=()
cleanup() { for pid in "${started[@]:-}"; do [ -n "$pid" ] && { kill -- "-$pid" 2>/dev/null || kill "$pid" 2>/dev/null || true; }; done; }
trap cleanup EXIT
say() { printf '[e2e] %s\n' "$*"; }

# 1. An emulator (or a phone over USB).
if ! "$ADB" devices | grep -qE '\s(device)$'; then
  say "starting emulator $AVD"
  setsid "$ANDROID_HOME/emulator/emulator" -avd "$AVD" -no-snapshot-save -no-boot-anim > "$RESULTS/emulator.log" 2>&1 &
  started+=("$!")
  "$ADB" wait-for-device
fi
until [ "$("$ADB" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; do sleep 2; done
say "device ready: $("$ADB" devices | awk 'NR==2{print $1}')"

# 2. The test backend.
if ! curl -fs "http://127.0.0.1:$API_PORT/api/v1/health/ready" > /dev/null; then
  say "starting the test backend (fresh database)"
  (cd "$BACKEND_DIR" && exec setsid npm run -s e2e:backend > "$RESULTS/backend.log" 2>&1) &
  started+=("$!")
  for _ in $(seq 1 120); do curl -fs "http://127.0.0.1:$API_PORT/api/v1/health/ready" > /dev/null && break; sleep 1; done
fi
curl -fs "http://127.0.0.1:$API_PORT/api/v1/health/ready" > /dev/null || { say "the test backend did not start; see $RESULTS/backend.log"; exit 1; }

# 3. The app: built once, reinstalled on request.
if [ ! -f "$APK" ] || [ "${E2E_REBUILD:-0}" = "1" ]; then
  say "building the debug app"
  # Only the emulator's CPU type (x86_64): much faster and lighter than building all four.
  (cd "$HERE/android" && ./gradlew :app:assembleDebug -PreactNativeArchitectures="${E2E_ABI:-x86_64}" --max-workers=4 --console=plain -q)
fi
if ! "$ADB" shell pm list packages | grep -q "$APP_ID" || [ "${E2E_REBUILD:-0}" = "1" ]; then
  say "installing the app"
  "$ADB" install -r "$APK" > /dev/null
fi

# 4. Metro, serving the app's code with the test backend address. It uses its own name (EXPO_PUBLIC_E2E_API_BASE_URL) because in a
#    development build the .env files win over EXPO_PUBLIC_API_BASE_URL (your .env.development.local points the app at your own backend).
# The emulator reaches Metro and the test backend through adb port reverses (its own localhost), the same way for both.
"$ADB" reverse tcp:8081 tcp:8081 > /dev/null
"$ADB" reverse "tcp:$API_PORT" "tcp:$API_PORT" > /dev/null
if ! curl -fs http://127.0.0.1:8081/status | grep -q running; then
  say "starting Metro"
  (cd "$HERE" && exec setsid env CI=1 EXPO_PUBLIC_E2E=1 EXPO_PUBLIC_E2E_API_BASE_URL="http://localhost:$API_PORT/api/v1" npx expo start --port 8081 --clear > "$RESULTS/metro.log" 2>&1) &
  started+=("$!")
  for _ in $(seq 1 90); do curl -fs http://127.0.0.1:8081/status | grep -q running && break; sleep 1; done
fi
# Build the app's code once now, so the first flow does not time out while Metro bundles it.
curl -fs -o /dev/null "http://127.0.0.1:8081/node_modules/expo-router/entry.bundle?platform=android&dev=true&minify=false" || true

# 5. The tests.
say "running Maestro"
cd "$HERE"
"$MAESTRO" test "${@:-.maestro}" \
  -e PARTNER_EMAIL=vendor@keystone.test -e ADMIN_EMAIL=admin1@keystone.test -e PASSWORD='GatherDevPassword!123' \
  -e NEW_PASSWORD='E2e-Password-123' -e CODE=123456 -e API_URL="http://127.0.0.1:$API_PORT/api/v1" \
  --format junit --output "$RESULTS/report.xml" --test-output-dir "$RESULTS"
