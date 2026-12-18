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
# openssl, for reading the Tapo plugs' local protocol (18 Dec 2026)
command -v openssl >/dev/null 2>&1 || { { apk update >/dev/null 2>&1 && apk add openssl-util >/dev/null 2>&1; } || { opkg update >/dev/null 2>&1 && opkg install openssl-util >/dev/null 2>&1; }; }

# whole-house ad and tracker blocking (18 Dec 2026): the gateway answers DNS for Dad's network with ads and trackers removed, using
# public resolvers itself (so the Deco can point at it without a loop). Takes effect once the Deco's DNS is set to this gateway.
# Turn it off with:  ADBLOCK=0 sh gw.sh
if [ "${ADBLOCK:-1}" = 1 ]; then
  echo "Setting up ad blocking..."
  { apk update >/dev/null 2>&1 && apk add adblock >/dev/null 2>&1; } || { opkg update >/dev/null 2>&1 && opkg install adblock >/dev/null 2>&1; }
  uci -q set dhcp.@dnsmasq[0].noresolv='1'
  uci -q delete dhcp.@dnsmasq[0].server
  for D in 1.1.1.1 9.9.9.9 1.0.0.1; do uci add_list dhcp.@dnsmasq[0].server="$D"; done
  uci -q set dhcp.@dnsmasq[0].localservice='0'
  uci commit dhcp
  if ! uci -q get firewall.campbell_dns >/dev/null; then
    uci set firewall.campbell_dns=rule
    uci set firewall.campbell_dns.name='DNS for Dad'"'"'s network (ad blocking)'
    uci set firewall.campbell_dns.src='wan'
    uci set firewall.campbell_dns.proto='tcp udp'
    uci set firewall.campbell_dns.dest_port='53'
    uci set firewall.campbell_dns.src_ip='192.168.0.0/16'
    uci set firewall.campbell_dns.target='ACCEPT'
    uci commit firewall; /etc/init.d/firewall reload >/dev/null 2>&1
  fi
  if [ -f /etc/config/adblock ]; then
    uci -q set adblock.global.adb_enabled='1'; uci -q set adblock.global.adb_dns='dnsmasq'; uci commit adblock
    /etc/init.d/adblock enable >/dev/null 2>&1; /etc/init.d/adblock restart >/dev/null 2>&1
  fi
  /etc/init.d/dnsmasq restart >/dev/null 2>&1
  sleep 5
  if nslookup doubleclick.net 127.0.0.1 2>/dev/null | grep -qE 'Address.*(0\.0\.0\.0|::)|NXDOMAIN|can.t find'; then ADB="on"; else ADB="installed (lists still loading)"; fi
  nslookup bbc.co.uk 127.0.0.1 >/dev/null 2>&1 && echo "Ad blocking: $ADB; normal sites resolve." || echo "Ad blocking: check DNS - bbc.co.uk did not resolve"
fi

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
