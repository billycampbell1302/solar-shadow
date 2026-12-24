#!/bin/bash
# runner.sh - lets Dad's server run the GitHub jobs of a PRIVATE repo (24 Dec 2026, Billy: "do the private repo thing"). Started by update.sh (root) when a
# one-time code has been typed into Settings, and harmless to run again.
#  - The jobs run as their own Linux user (ghrunner: no login, no sudo) inside a systemd box that can't see the app, its database, its settings, the flat's
#    Home Energy app, home folders or the web server's set-up, and can't reach anything listening on this server.
#  - A public repo is refused: on one, a stranger's pull request could run code here.
#  - The code is used once and then cleared from Settings, whether it worked or not. It is never printed.
set -u
ROOT=/opt/gh-runner; CS=/opt/campbell-solar; NODE=$CS/node/bin/node; RT=$CS/runtime; OWNER=billycampbell1302
export DEBIAN_FRONTEND=noninteractive
cli() { runuser -u campbell -- "$NODE" --no-warnings "$RT/cli.js" "$@"; }
say() { echo "[gh-runner] $*"; cli set-prop RUNNER_STATE "$(date -u +'%Y-%m-%dT%H:%MZ') $*"; }

# $1 = the setting holding the code, $2 = the repo
setup_one() {
  local prop=$1 repo=$2 dir=$ROOT/$2 code unit=gh-runner-$2 arch vis
  code=$(cli get-prop "$prop" 2>/dev/null); [ -n "$code" ] || return 0
  cli del-prop "$prop"
  vis=$(curl -s -m 20 -o /dev/null -w '%{http_code}' "https://api.github.com/repos/$OWNER/$repo")   # asked without a login: 200 = public, 404 = private
  if [ "$vis" != 404 ]; then say "$repo: refused, because it isn't confirmed private (GitHub answered $vis). Nothing was set up."; return 0; fi
  if ! grep -q '^nameserver 127\.0\.0\.5[34]' /etc/resolv.conf; then say "$repo: stopped, because this server looks up addresses in a way the jobs' box doesn't expect. Nothing was set up."; return 0; fi
  say "$repo: setting up"
  id ghrunner >/dev/null 2>&1 || useradd --system --home-dir "$ROOT/home" --shell /usr/sbin/nologin ghrunner
  mkdir -p "$dir" "$ROOT/home"; chown -R ghrunner:ghrunner "$ROOT"; chmod 750 "$ROOT"
  if [ ! -x "$dir/config.sh" ]; then
    arch=$(uname -m | sed 's/aarch64/arm64/;s/x86_64/x64/')
    # GitHub's own list gives the newest version's address and its fingerprint
    local pick url sum; pick=$(curl -sfL -m 30 https://api.github.com/repos/actions/runner/releases/latest | "$NODE" -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const a=JSON.parse(s).assets.find(x=>new RegExp("^actions-runner-linux-"+process.argv[1]+"-[0-9.]+\\.tar\\.gz$").test(x.name));if(a&&/^sha256:[0-9a-f]{64}$/.test(a.digest||""))console.log(a.browser_download_url+" "+a.digest.slice(7))})' "$arch")
    url=${pick% *}; sum=${pick#* }
    if [ -z "$pick" ] || ! curl -sfL -m 600 "$url" -o /tmp/gh-runner.tgz || ! echo "$sum  /tmp/gh-runner.tgz" | sha256sum -c --quiet >/dev/null 2>&1; then rm -f /tmp/gh-runner.tgz; say "$repo: GitHub's runner couldn't be downloaded or checked. Get a new code and try again."; return 0; fi
    runuser -u ghrunner -- tar -xzf /dev/stdin -C "$dir" < /tmp/gh-runner.tgz; rm -f /tmp/gh-runner.tgz
    (cd "$dir" && ./bin/installdependencies.sh >/dev/null 2>&1) || true
  fi
  systemctl stop "$unit" 2>/dev/null
  rm -f "$dir/.runner" "$dir/.credentials" "$dir/.credentials_rsaparams"   # a new code always makes a fresh connection
  if ! (cd "$dir" && HOME=$ROOT/home ACTIONS_RUNNER_INPUT_TOKEN=$code runuser -u ghrunner -- ./config.sh --unattended --replace --url "https://github.com/$OWNER/$repo" --name dads-server --labels dads-server --work _work >/dev/null 2>&1); then
    say "$repo: GitHub refused the code. Codes last an hour: get a new one and try again."; return 0
  fi
  # everything of ours the jobs must not see, whatever its file permissions are
  local hide="" p; for p in /etc/caddy /etc/campbell* /etc/home-energy* /etc/wireguard /etc/sudoers.d /etc/iptables /var/log /var/backups; do [ -e "$p" ] && hide="$hide -$p"; done
  cat > "/etc/systemd/system/$unit.service" <<UNIT
[Unit]
Description=GitHub jobs for $repo
After=network-online.target
[Service]
User=ghrunner
WorkingDirectory=$dir
Environment=HOME=$ROOT/home TZ=UTC LANG=C.UTF-8
ExecStart=$dir/run.sh
Restart=always
RestartSec=15
KillSignal=SIGINT
TimeoutStopSec=120
Nice=10
MemoryMax=5G
CPUQuota=150%
TasksMax=1000
NoNewPrivileges=yes
CapabilityBoundingSet=
PrivateTmp=yes
PrivateDevices=yes
ProtectSystem=strict
ProtectHome=yes
ProtectProc=invisible
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictSUIDSGID=yes
TemporaryFileSystem=/opt /srv /var/lib
BindPaths=$ROOT
ReadWritePaths=$ROOT
InaccessiblePaths=$hide
IPAddressDeny=127.0.0.0/8 ::1/128 169.254.0.0/16 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16
IPAddressAllow=127.0.0.53/32 127.0.0.54/32
[Install]
WantedBy=multi-user.target
UNIT
  systemctl daemon-reload; systemctl enable "$unit" >/dev/null 2>&1; systemctl restart "$unit"; sleep 20
  if systemctl is-active --quiet "$unit"; then say "$repo: connected and running"; else say "$repo: connected, but the job service didn't start"; fi
}
[ "$(id -u)" = 0 ] || { echo "run as root"; exit 1; }
setup_one RUNNER_CODE Solar-Model
exit 0
