#!/bin/bash
# a1-hunter: catches one free Oracle Arm server for Dad's app, then stops.
#   Start (on cloud-tv):  curl -sL https://billycampbell1302.github.io/solar-shadow-web/a1-hunter.sh | sudo bash
#
# Every minute it asks Oracle for ONE server, rotating through the London availability domains, until one is free:
#   name campbell-solar, shape VM.Standard.A1.Flex (Always Free), 1 OCPU, 6 GB, Ubuntu 24.04, public IPv4, cloud-tv's own network and SSH key.
# Guards: it never asks for any other shape or size, never creates a second campbell-solar, and stops if the free Arm allowance
# (4 OCPU / 24 GB in this account) would be passed. It uses cloud-tv's own Oracle identity (a dynamic group), so there are no keys.
# Progress goes to Solar Shadow (Settings > Oracle server search). When the server is created, the hunter switches itself off.
set -u
DIR=/opt/a1-hunter
BASE=https://billycampbell1302.github.io/solar-shadow-web
NAME=campbell-solar
SHAPE=VM.Standard.A1.Flex
OCPUS=1; MEM=6; MAX_OCPU=4; MAX_MEM=24

install_() {
  [ "$(id -u)" = 0 ] || { echo "Run with sudo"; exit 1; }
  echo "Installing the Oracle command-line tool (2-4 minutes)..."
  apt-get update -qq && apt-get install -y -qq python3-venv python3-pip jq curl >/dev/null
  mkdir -p "$DIR"
  [ -x "$DIR/venv/bin/oci" ] || { python3 -m venv "$DIR/venv" && "$DIR/venv/bin/pip" install -q --upgrade pip && "$DIR/venv/bin/pip" install -q oci-cli; } || { echo "Install failed"; exit 1; }
  curl -sfL "$BASE/a1-hunter.sh" -o "$DIR/a1-hunter.sh" && chmod +x "$DIR/a1-hunter.sh"
  cat > "$DIR/user-data" <<'UD'
#!/bin/bash
nohup setsid bash -c 'until curl -sfL https://billycampbell1302.github.io/solar-shadow-web/oracle.sh -o /root/oracle.sh; do sleep 300; done; bash /root/oracle.sh' > /var/log/campbell-setup.log 2>&1 &
UD
  K=""; for f in /home/ubuntu/.ssh/authorized_keys /root/.ssh/authorized_keys; do [ -s "$f" ] && K="$f" && break; done
  [ -n "$K" ] && grep -E '^(ssh-|ecdsa-)' "$K" > "$DIR/ssh.pub"
  cat > /etc/systemd/system/a1-hunter.service <<UNIT
[Unit]
Description=Catch a free Oracle Arm server for campbell-solar
After=network-online.target
[Service]
ExecStart=$DIR/a1-hunter.sh run
Restart=on-failure
RestartSec=60
[Install]
WantedBy=multi-user.target
UNIT
  systemctl daemon-reload && systemctl enable --now a1-hunter
  sleep 3
  systemctl is-active --quiet a1-hunter && echo "Started. Progress: Solar Shadow > Settings > Oracle server search." || echo "Did not start: journalctl -u a1-hunter"
}
# piped from curl: the whole install runs as one function, with nothing reading the rest of the script
[ "${1:-}" = "run" ] || { install_ </dev/null; exit 0; }

# ---------------------------------------------------------------- the hunt
export OCI_CLI_AUTH=instance_principal SUPPRESS_LABEL_WARNING=True OCI_CLI_SUPPRESS_FILE_PERMISSIONS_WARNING=True
OCI="$DIR/venv/bin/oci"
URL=$(curl -sL "$BASE/config.js" | sed -n "s/.*execUrl: *'\([^']*\)'.*/\1/p")
N=0; AD=""; LAST_STATE=""
report() {   # state, message, ip
  [ -n "$URL" ] || return 0
  curl -s -m 30 -L -H 'Content-Type: text/plain' -o /dev/null \
    --data-binary "$(jq -nc --arg state "$1" --argjson attempts "$N" --arg ad "$AD" --arg last "$2" --arg ip "${3:-}" --arg host "$(hostname)" \
      '{srv:"hunter",state:$state,attempts:$attempts,ad:$ad,last:$last,ip:$ip,host:$host}')" "$URL"
  LAST_STATE=$1
}
finish() { report "$1" "$2" "${3:-}"; echo "$1: $2 ${3:-}"; systemctl disable a1-hunter >/dev/null 2>&1; exit 0; }
md() { curl -s -H 'Authorization: Bearer Oracle' "http://169.254.169.254/opc/v2/$1"; }

C=$(md instance/ | jq -r .compartmentId)
VNIC=$(md vnics/ | jq -r '.[0].vnicId')
report starting "cloud-tv is setting up the search"

# setup needs the Oracle permission (dynamic group + policy); wait for it
while :; do
  ERR=$(mktemp)
  SUBNET=$("$OCI" network vnic get --vnic-id "$VNIC" --query 'data."subnet-id"' --raw-output 2>"$ERR")
  ADS=$("$OCI" iam availability-domain list --compartment-id "$C" --query 'data[].name' --raw-output 2>>"$ERR" | jq -r '.[]' 2>/dev/null)
  IMG=$("$OCI" compute image list --compartment-id "$C" --operating-system "Canonical Ubuntu" --operating-system-version "24.04" --shape "$SHAPE" \
        --sort-by TIMECREATED --sort-order DESC --all --query 'data[?!contains("display-name", `Minimal`)] | [0].id' --raw-output 2>>"$ERR")
  if [ -n "$SUBNET" ] && [ -n "$ADS" ] && [ -n "$IMG" ] && [ "$IMG" != "null" ]; then rm -f "$ERR"; break; fi
  report no-permission "$(tr '\n' ' ' < "$ERR" | grep -oE '"(code|message)": "[^"]*"' | head -2 | tr '\n' ' ' | cut -c1-250)"
  rm -f "$ERR"; sleep 300
done

set -- $ADS
while :; do
  for AD in "$@"; do
    N=$((N + 1))
    # guards: no second server, stay inside the free Arm allowance
    LIST=$("$OCI" compute instance list --compartment-id "$C" --all --query 'data[?"lifecycle-state"!=`TERMINATED` && "lifecycle-state"!=`TERMINATING`]' 2>/dev/null)
    if [ -n "$LIST" ]; then
      [ "$(echo "$LIST" | jq --arg n "$NAME" '[.[] | select(."display-name" == $n)] | length')" -gt 0 ] && finish exists "A $NAME server already exists"
      UO=$(echo "$LIST" | jq --arg s "$SHAPE" '[.[] | select(.shape == $s) | ."shape-config".ocpus] | add // 0')
      UM=$(echo "$LIST" | jq --arg s "$SHAPE" '[.[] | select(.shape == $s) | ."shape-config"."memory-in-gbs"] | add // 0')
      if [ "$(echo "$UO $UM" | awk -v o=$OCPUS -v m=$MEM -v mo=$MAX_OCPU -v mm=$MAX_MEM '{print ($1+o>mo || $2+m>mm) ? 1 : 0}')" = 1 ]; then
        finish limit "Arm servers already use $UO OCPU / $UM GB; adding $OCPUS/$MEM would pass the free $MAX_OCPU/$MAX_MEM"
      fi
    fi
    ERR=$(mktemp)
    OUT=$("$OCI" compute instance launch --compartment-id "$C" --availability-domain "$AD" --display-name "$NAME" \
          --shape "$SHAPE" --shape-config "{\"ocpus\":$OCPUS,\"memoryInGBs\":$MEM}" --image-id "$IMG" \
          --subnet-id "$SUBNET" --assign-public-ip true --user-data-file "$DIR/user-data" \
          $( [ -s "$DIR/ssh.pub" ] && echo --ssh-authorized-keys-file "$DIR/ssh.pub" ) 2>"$ERR")
    E=$(tr '\n' ' ' < "$ERR"); rm -f "$ERR"
    ID=$(echo "$OUT" | jq -r '.data.id // empty' 2>/dev/null)
    if [ -n "$ID" ]; then
      IP=""; for i in $(seq 1 30); do
        IP=$("$OCI" compute instance list-vnics --instance-id "$ID" --query 'data[0]."public-ip"' --raw-output 2>/dev/null)
        [ -n "$IP" ] && [ "$IP" != "null" ] && break; IP=""; sleep 10
      done
      finish caught "Created in $AD" "$IP"
    fi
    MSG=$(echo "$E" | grep -oE '"message": "[^"]*"' | head -1 | cut -c1-200); [ -n "$MSG" ] || MSG=$(echo "$E" | cut -c1-200)
    case "$E" in
      *"Out of host capacity"*|*"Out of capacity"*|*InternalError*) [ "$LAST_STATE" != waiting ] || [ $((N % 15)) = 0 ] && report waiting "$MSG"; sleep 60 ;;
      *TooManyRequests*) report waiting "Oracle asked to slow down"; sleep 300 ;;
      *LimitExceeded*|*QuotaExceeded*) finish limit "$MSG" ;;
      *NotAuthorized*|*NotAuthenticated*) report no-permission "$MSG"; sleep 300 ;;
      *) report waiting "$MSG"; sleep 120 ;;
    esac
  done
done
