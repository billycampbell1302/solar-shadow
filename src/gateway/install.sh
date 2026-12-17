#!/bin/sh
# Install campbell-solar on campbell-gateway: wget -O- <site>/gw.sh | sh
# Reads the inverter only. Re-running keeps the same key, so the app doesn't need connecting again.
BASE=https://billycampbell1302.github.io/solar-shadow-web
LOGGER=${LOGGER:-192.168.68.74}
CONF=/etc/campbell-solar
set -e
mkdir -p "$CONF"
URL=$(wget -qO- "$BASE/config.js" | sed -n "s/.*execUrl: *'\([^']*\)'.*/\1/p")
[ -n "$URL" ] || { echo "Could not find the app's address"; exit 1; }
wget -qO /usr/bin/campbell-solar.new "$BASE/gateway/campbell-solar" && mv /usr/bin/campbell-solar.new /usr/bin/campbell-solar && chmod +x /usr/bin/campbell-solar
[ -s "$CONF/key" ] || { cat /proc/sys/kernel/random/uuid; cat /proc/sys/kernel/random/uuid; date; } | sha256sum | cut -c1-48 > "$CONF/key"
chmod 600 "$CONF/key"
printf "LOGGER=%s\nURL='%s'\n" "$LOGGER" "$URL" > "$CONF/conf"
grep -q campbell-solar /etc/crontabs/root 2>/dev/null || echo '* * * * * /usr/bin/campbell-solar' >> /etc/crontabs/root
grep -q campbell-solar /etc/sysupgrade.conf || printf '%s\n%s\n' "$CONF/" /usr/bin/campbell-solar >> /etc/sysupgrade.conf
uci -q set system.@system[0].cronloglevel='9' && uci commit system
/etc/init.d/cron enable; /etc/init.d/cron restart
set +e
echo
echo "Test read:"
/usr/bin/campbell-solar -v
echo
echo "Gateway code: $(printf '%s' "$(cat "$CONF/key")" | sha256sum | cut -c1-6 | tr a-f A-F)"
echo "Now press Connect the gateway in the app's Setup and check the code matches."
