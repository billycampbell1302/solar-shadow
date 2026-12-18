#!/bin/bash
# oracle.sh - installs Dad's Solar Shadow server ("campbell-solar"). Safe to run again; it only adds what is missing.
# On the home-energy box it is started once by home-energy's own updater, and lives beside it in its own user, folder,
# database, services and web address (https://dad-<ip>.sslip.io). On a server of its own it also sets up Caddy and the firewall.
set -eu
ROOT=/opt/campbell-solar; DATA=/var/lib/campbell-solar; RT=$ROOT/runtime; NODE=$ROOT/node/bin/node
BASE=https://billycampbell1302.github.io/solar-shadow-web
export DEBIAN_FRONTEND=noninteractive HOME=/root
say() { echo "[campbell-solar] $*"; }
[ "$(id -u)" = 0 ] || { echo "run as root"; exit 1; }

say "packages"
command -v git >/dev/null && command -v sqlite3 >/dev/null && command -v xz >/dev/null || { apt-get update -qq; apt-get install -y -qq git curl ca-certificates xz-utils sqlite3 >/dev/null; }

say "node 24 (private copy, does not touch the system)"
ARCH=$(uname -m | sed 's/aarch64/arm64/;s/x86_64/x64/')
if ! "$NODE" -v 2>/dev/null | grep -q '^v24'; then
  SUMS=$(curl -sfL https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt)
  F=$(echo "$SUMS" | awk -v a="linux-$ARCH.tar.xz" '$2 ~ a"$" {print $2; exit}')
  curl -sfL "https://nodejs.org/dist/latest-v24.x/$F" -o /tmp/cs-node.tar.xz
  echo "$SUMS" | grep " $F\$" | sed "s# $F\$# /tmp/cs-node.tar.xz#" | sha256sum -c --quiet
  rm -rf "$ROOT/node"; mkdir -p "$ROOT/node"; tar -xJf /tmp/cs-node.tar.xz -C "$ROOT/node" --strip-components=1; rm -f /tmp/cs-node.tar.xz
fi

say "user and folders"
id campbell >/dev/null 2>&1 || useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin campbell
mkdir -p "$RT" "$ROOT/app" "$DATA"; chown -R campbell:campbell "$DATA" "$ROOT/app"; chmod 700 "$DATA"
for f in gas-shim.js host.js run.js web.js jobs.js cli.js update.sh; do curl -sfL "$BASE/server/$f" -o "$RT/$f"; done
chmod +x "$RT/update.sh"

IP=$(curl -s4 -m 20 https://api.ipify.org || curl -s4 -m 20 https://ifconfig.me)
HOSTN="dad-$(echo "$IP" | tr . -).sslip.io"
runuser -u campbell -- "$NODE" --no-warnings "$RT/cli.js" set-meta public_url "https://$HOSTN"

say "services"
cat > /etc/systemd/system/campbell-web.service <<UNIT
[Unit]
Description=Dad's Solar Shadow - web
After=network-online.target
[Service]
User=campbell
Environment=CS_PORT=8081 CS_DATA=$DATA CS_APP=$ROOT/app TZ=Europe/London
ExecStart=$NODE --no-warnings $RT/web.js
Restart=always
RestartSec=5
MemoryMax=2G
[Install]
WantedBy=multi-user.target
UNIT
cat > /etc/systemd/system/campbell-jobs.service <<UNIT
[Unit]
Description=Dad's Solar Shadow - timed jobs and reports
After=network-online.target
[Service]
User=campbell
Environment=CS_DATA=$DATA CS_APP=$ROOT/app TZ=Europe/London
ExecStart=$NODE --no-warnings $RT/jobs.js
Restart=always
RestartSec=10
MemoryMax=3G
[Install]
WantedBy=multi-user.target
UNIT
cat > /etc/systemd/system/campbell-update.service <<UNIT
[Unit]
Description=Dad's Solar Shadow - update from GitHub
[Service]
Type=oneshot
ExecStart=/bin/bash $RT/update.sh
UNIT
cat > /etc/systemd/system/campbell-update.timer <<UNIT
[Unit]
Description=Dad's Solar Shadow - check for updates every 10 minutes
[Timer]
OnBootSec=2min
OnUnitActiveSec=10min
[Install]
WantedBy=timers.target
UNIT
cat > /etc/sudoers.d/campbell-solar <<SUDO
campbell ALL=(root) NOPASSWD: /bin/systemctl start campbell-update.service, /bin/systemctl restart campbell-web.service, /bin/systemctl restart campbell-jobs.service
SUDO
chmod 440 /etc/sudoers.d/campbell-solar

say "web address https://$HOSTN"
if ! command -v caddy >/dev/null; then
  apt-get install -y -qq debian-keyring debian-archive-keyring apt-transport-https gnupg >/dev/null
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq && apt-get install -y -qq caddy iptables-persistent >/dev/null
  : > /etc/caddy/Caddyfile
  iptables -C INPUT -p tcp -m multiport --dports 80,443 -m conntrack --ctstate NEW -j ACCEPT 2>/dev/null || iptables -I INPUT -p tcp -m multiport --dports 80,443 -m conntrack --ctstate NEW -j ACCEPT
  netfilter-persistent save >/dev/null 2>&1 || true
fi
if ! grep -q "$HOSTN" /etc/caddy/Caddyfile; then
  printf '\n# Dad'"'"'s Solar Shadow (campbell-solar), added by its installer\n%s {\n    encode gzip\n    reverse_proxy 127.0.0.1:8081\n}\n' "$HOSTN" >> /etc/caddy/Caddyfile
  caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 && systemctl reload caddy || say "Caddy config check failed; web address not added"
fi

systemctl daemon-reload
systemctl enable --now campbell-web campbell-jobs campbell-update.timer
touch "$ROOT/.installed"
say "done: open https://$HOSTN to see the connection code"
