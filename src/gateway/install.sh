#!/bin/sh
# Install or update campbell-solar on campbell-gateway:  curl -sL https://billycampbell1302.github.io/solar-shadow-web/gw.sh | sh
# Reads the inverter only. Re-running keeps the same key, so the app doesn't need connecting again.
BASE=https://billycampbell1302.github.io/solar-shadow-web
LOGGER=${LOGGER:-192.168.68.74}
CONF=/etc/campbell-solar
set -e
mkdir -p "$CONF"
CFG=$(curl -sL "$BASE/config.js")
URL=$(echo "$CFG" | sed -n "s/.*execUrl: *'\([^']*\)'.*/\1/p")
LIVE_URL=$(echo "$CFG" | sed -n "s/.*liveUrl: *'\([^']*\)'.*/\1/p")
[ -n "$URL" ] || { echo "Could not find the app's address"; exit 1; }
curl -sLf -o /usr/bin/campbell-solar.new "$BASE/gateway/campbell-solar" && mv /usr/bin/campbell-solar.new /usr/bin/campbell-solar && chmod +x /usr/bin/campbell-solar
[ -s "$CONF/key" ] || { cat /proc/sys/kernel/random/uuid; cat /proc/sys/kernel/random/uuid; date; } | sha256sum | cut -c1-48 > "$CONF/key"
chmod 600 "$CONF/key"
printf "LOGGER=%s\nURL='%s'\nLIVE_URL='%s'\n" "$LOGGER" "$URL" "${LIVE_URL:+$LIVE_URL/}" > "$CONF/conf"

# the service (it replaces the old once-a-minute cron job)
cat > /etc/init.d/campbell-solar <<'EOS'
#!/bin/sh /etc/rc.common
START=99
USE_PROCD=1
start_service() {
  procd_open_instance
  procd_set_param command /usr/bin/campbell-solar
  procd_set_param respawn 3600 10 0
  procd_set_param stderr 1
  procd_close_instance
}
EOS
chmod +x /etc/init.d/campbell-solar
sed -i '/campbell-solar/d' /etc/crontabs/root 2>/dev/null || true
/etc/init.d/cron restart 2>/dev/null || true
grep -q campbell-solar /etc/sysupgrade.conf || printf '%s\n%s\n%s\n' "$CONF/" /usr/bin/campbell-solar /etc/init.d/campbell-solar >> /etc/sysupgrade.conf
grep -q init.d/campbell-solar /etc/sysupgrade.conf || echo /etc/init.d/campbell-solar >> /etc/sysupgrade.conf
set +e
/etc/init.d/campbell-solar stop 2>/dev/null
echo
echo "Test read:"
/usr/bin/campbell-solar -v
/etc/init.d/campbell-solar enable
/etc/init.d/campbell-solar start
echo
echo "Gateway code: $(printf '%s' "$(cat "$CONF/key")" | sha256sum | cut -c1-6 | tr a-f A-F)"
sleep 1
if pgrep -f /usr/bin/campbell-solar >/dev/null; then echo "Service running: reading every 10 seconds${LIVE_URL:+, live to the server}, sending every minute."; else echo "Service did not start."; fi
