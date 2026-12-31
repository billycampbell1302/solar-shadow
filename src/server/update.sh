#!/bin/bash
# campbell-solar update (root, every 10 minutes and on request): keeps the server's code the same as the app's GitHub.
#  - Before the server is connected it only refreshes its own runtime from the public phone site.
#  - Once connected it uses the app's own GitHub token (copied from Apps Script) to fetch the private repo, and takes
#    the app code from apps-script/ (exactly what Apps Script runs) and the server code from src/server/.
set -u
ROOT=/opt/campbell-solar; DATA=/var/lib/campbell-solar; NODE=$ROOT/node/bin/node; RT=$ROOT/runtime
BASE=https://billycampbell1302.github.io/solar-shadow-web
FILES="gas-shim.js host.js run.js web.js jobs.js cli.js update.sh"
cli() { runuser -u campbell -- "$NODE" --no-warnings "$RT/cli.js" "$@"; }
changed=0
install_rt() {   # $1 = folder holding the new runtime files
  for f in $FILES; do
    [ -s "$1/$f" ] || continue
    cmp -s "$1/$f" "$RT/$f" || { cp "$1/$f" "$RT/$f.new" && mv "$RT/$f.new" "$RT/$f" && changed=1; }
  done
  chmod +x "$RT/update.sh"
}
TOKEN=$(cli get-prop GITHUB_TOKEN 2>/dev/null); REPO=$(cli get-prop GITHUB_REPO 2>/dev/null)
if [ -n "$TOKEN" ] && [ -n "$REPO" ]; then
  AUTH="Authorization: Basic $(printf 'x-access-token:%s' "$TOKEN" | base64 -w0)"
  if [ ! -d "$ROOT/repo/.git" ]; then rm -rf "$ROOT/repo"; git -c http.extraHeader="$AUTH" clone -q --depth 1 "https://github.com/$REPO.git" "$ROOT/repo" || exit 1
  else git -C "$ROOT/repo" -c http.extraHeader="$AUTH" fetch -q --depth 1 origin main && git -C "$ROOT/repo" reset -q --hard origin/main || exit 1; fi
  install_rt "$ROOT/repo/src/server"
  appchg=0
  rm -f "$ROOT/app/Index.html"   # the classic page went on 24 Dec 2026
  for f in Code.gs App.html; do
    cmp -s "$ROOT/repo/apps-script/$f" "$ROOT/app/$f" || { cp "$ROOT/repo/apps-script/$f" "$ROOT/app/$f.new" && mv "$ROOT/app/$f.new" "$ROOT/app/$f" && appchg=1; }
  done
  chown -R campbell:campbell "$ROOT/app"
  [ -s "$ROOT/app/Code.gs" ] && cli set-meta app_ready 1
  cli set-meta build "$(git -C "$ROOT/repo" rev-parse --short HEAD) $(sed -n 's/.*BUILD_NO *= *\([0-9]*\).*/\1/p' "$ROOT/app/Code.gs" | head -1)"
  [ $appchg = 1 ] && echo "app code updated to $(git -C "$ROOT/repo" rev-parse --short HEAD)"
else
  T=$(mktemp -d); for f in $FILES; do curl -sfL "$BASE/server/$f" -o "$T/$f" || rm -f "$T/$f"; done
  install_rt "$T"; rm -rf "$T"
fi
if [ $changed = 1 ]; then echo "server code updated, restarting"; systemctl restart campbell-web campbell-jobs; fi
# 24 Dec 2026: a one-time code typed in Settings connects this server to a private repo's GitHub jobs (runner.sh, in its own locked-down user)
if [ -n "$TOKEN" ] && [ -f "$ROOT/repo/src/server/runner.sh" ] && [ -n "$(cli get-prop RUNNER_CODE 2>/dev/null)" ]; then bash "$ROOT/repo/src/server/runner.sh"; fi
# 31 Dec 2026: the new app (app2/ in the repo), a separate service with its own database. It reads the app's database and can't write to it. /etc/campbell-next.off stops it.
if [ -f "$ROOT/repo/app2/server.js" ] && [ ! -e /etc/campbell-next.off ]; then
  if ! diff -rq "$ROOT/repo/app2" "$ROOT/next" >/dev/null 2>&1; then
    rm -rf "$ROOT/next.new"; cp -r "$ROOT/repo/app2" "$ROOT/next.new" && rm -rf "$ROOT/next" && mv "$ROOT/next.new" "$ROOT/next"; chmod -R a+rX "$ROOT/next"
    cat > /etc/systemd/system/campbell-next.service <<UNIT
[Unit]
Description=Dad's Solar Shadow - the new app, side by side
After=network-online.target
[Service]
User=campbell
Environment=OLD_DB=$DATA/app.db NEXT_DATA=$DATA/next NEXT_PORT=8083 TZ=Europe/London
ExecStart=$NODE --no-warnings $ROOT/next/server.js
Restart=always
RestartSec=20
Nice=10
CPUQuota=60%
MemoryMax=768M
ProtectSystem=strict
ReadWritePaths=$DATA
NoNewPrivileges=true
[Install]
WantedBy=multi-user.target
UNIT
    systemctl daemon-reload; systemctl enable campbell-next >/dev/null 2>&1; systemctl restart campbell-next; echo "new app updated"
  fi
elif systemctl is-active -q campbell-next 2>/dev/null; then systemctl disable --now campbell-next; fi
exit 0
