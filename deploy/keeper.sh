#!/usr/bin/env bash
# Build the keeper into one file and install it on a server as the systemd service thaw-keeper.
# Usage: deploy/keeper.sh root@your-server
# Installs its own Node in /opt/thaw/node: the testnet faucet's proof of work needs the native argon2 in Node 24.7+.
# Set KEEPER_STANDBY=1 to install a backup on a second server. keys/alert.url (optional) is where alerts are posted.
# Needs keys/gas.json and keys/crew.json, and AGENT_LLM_* in web/.env.local. Keys travel over stdin, never on a command line.
set -euo pipefail
host="${1:?usage: deploy/keeper.sh user@host}"
cd "$(dirname "$0")/.."
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT

(cd web && npx --yes esbuild@0.25 agents/keeper.ts --bundle --platform=node --format=esm --target=node22 \
  --banner:js="import{createRequire}from'node:module';const require=createRequire(import.meta.url);" --outfile="$out/keeper.mjs" --log-level=warning)
cp deploy/thaw-keeper.service "$out/"
mkdir "$out/etc"
( umask 077
  cp keys/crew.json "$out/etc/crew.json"
  {
    echo "SPONSOR_SECRET_KEY=$(node -p 'JSON.parse(require("fs").readFileSync("keys/gas.json","utf8")).bank')"
    [ -f keys/alert.url ] && echo "ALERT_URL=$(cat keys/alert.url)"
    [ "${KEEPER_STANDBY:-}" = 1 ] && echo "KEEPER_STANDBY=1"
    grep -E '^AGENT_LLM_(KEY|BASE_URL)=' web/.env.local
  } > "$out/etc/keeper.env" )

COPYFILE_DISABLE=1 tar czf - -C "$out" . | ssh -o BatchMode=yes "$host" '
  set -e
  id thaw >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin thaw
  t=$(mktemp -d); trap "rm -rf $t" EXIT
  tar xzf - -C "$t" 2>/dev/null
  install -d -m 755 /opt/thaw
  install -d -m 700 /etc/thaw
  v=v24.24.0; a=$(uname -m | sed "s/x86_64/x64/;s/aarch64/arm64/"); f="node-$v-linux-$a.tar.xz"
  if [ "$(/opt/thaw/node/bin/node -v 2>/dev/null)" != "$v" ]; then
    cd "$t"
    curl -fsSLO "https://nodejs.org/dist/$v/$f"
    curl -fsSL "https://nodejs.org/dist/$v/SHASUMS256.txt" | grep " $f\$" | sha256sum -c -
    rm -rf /opt/thaw/node && mkdir /opt/thaw/node
    tar xJf "$f" -C /opt/thaw/node --strip-components=1 --no-same-owner
    cd /
  fi
  install -m 644 "$t/keeper.mjs" /opt/thaw/keeper.mjs
  for f in keeper.env crew.json; do
    systemd-creds encrypt --name="$f" "$t/etc/$f" "/etc/thaw/$f.cred" 2>/dev/null
    chmod 600 "/etc/thaw/$f.cred"
    [ -f "/etc/thaw/$f" ] && shred -u "/etc/thaw/$f"
    shred -u "$t/etc/$f"
  done
  install -m 644 "$t/thaw-keeper.service" /etc/systemd/system/thaw-keeper.service
  systemctl daemon-reload
  systemctl enable thaw-keeper >/dev/null 2>&1
  systemctl restart thaw-keeper
  sleep 25
  systemctl is-active thaw-keeper
  journalctl -u thaw-keeper -n 12 --no-pager -o cat
'
