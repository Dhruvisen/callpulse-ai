#!/usr/bin/env bash
# One-shot setup for a newly connected phone. Usage: ./setup_adb.sh [path/to/app.apk]
# Re-run with --helper-only after a phone reboot.
set -u
cd "$(dirname "$0")"
[ -f .env ] && { set -a; . ./.env; set +a; }   # BACKEND_PORT, BACKEND_HOST
P=com.hexylon.call_recorder_app
APK=${1:-app/build/app/outputs/flutter-apk/app-release.apk}
# Phone uploads to the backend on this computer (same network). Override SYNC_URL for https.
SYNC_URL=${SYNC_URL:-http://${BACKEND_HOST:-$(hostname -I | awk '{print $1}')}:${BACKEND_PORT:-8000}}

start_helper() {
  adb shell "pkill -f $P.ShellHelper" >/dev/null 2>&1; sleep 1   # stop an old helper, or the new one cannot take the port
  adb shell "CLASSPATH=\$(pm path $P | cut -d: -f2) setsid nohup app_process /system/bin $P.ShellHelper >/data/local/tmp/hexylon_helper.log 2>&1 &"
  sleep 3; echo "helper: $(adb shell cat /data/local/tmp/hexylon_helper.log | tail -1)"
}

if [ "${1:-}" = "--helper-only" ]; then start_helper; exit 0; fi

adb get-state >/dev/null 2>&1 || { echo "No authorized phone. Run 'adb devices' (must say 'device')."; exit 1; }
adb install -r "$APK" || exit 1
for p in RECORD_AUDIO READ_PHONE_STATE READ_PHONE_NUMBERS READ_CALL_LOG READ_CONTACTS POST_NOTIFICATIONS WRITE_SECURE_SETTINGS; do
  adb shell pm grant $P android.permission.$p 2>&1 | grep -q . && echo "WARN: could not grant $p (vivo/Xiaomi: enable 'USB debugging (Security settings)')"
done
adb shell dumpsys deviceidle whitelist +$P >/dev/null
adb shell cmd appops set $P RUN_IN_BACKGROUND allow
adb shell cmd appops set $P RUN_ANY_IN_BACKGROUND allow
adb shell cmd appops set $P 10008 allow >/dev/null 2>&1   # Xiaomi/MIUI autostart (ignored on other brands)
adb shell cmd role add-role-holder --user 0 android.app.role.CALL_SCREENING $P
# Server sync
if [ -n "${SYNC_URL:-}" ]; then
  adb shell am start -n $P/.MainActivity --es sync_url "$SYNC_URL" >/dev/null
else
  adb shell am start -n $P/.MainActivity >/dev/null
fi
sleep 3
start_helper
echo "Done. Accessibility: $(adb shell settings get secure enabled_accessibility_services)"
