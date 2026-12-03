#!/bin/bash
# Copies the TURN key (Cloudflare Realtime) from this Mac's negotium server (its LaunchAgent) to this Worker as
# TURN_KEY_ID and TURN_KEY_TOKEN: send-files mints relay credentials with it. With --dev it writes them to .dev.vars
# (gitignored) instead, for relay tests against `wrangler dev`. No value is printed or left on disk elsewhere.
# The key is shared with negotium, so hamulec's Realtime cut (hamulec/src/realtime.mjs) stops both at once.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."

PLIST="$HOME/Library/LaunchAgents/com.ciunkos.negotium.hosted.plist"
file="$(mktemp)"
trap 'rm -f "$file" "$file.rest"' EXIT
chmod 600 "$file"

PLIST="$PLIST" python3 - > "$file" <<'PY'
import json, os, plistlib
with open(os.environ["PLIST"], "rb") as f:
    env = plistlib.load(f)["EnvironmentVariables"]
print(json.dumps({"TURN_KEY_ID": env["NEGOTIUM_TURN_KEY_ID"], "TURN_KEY_TOKEN": env["NEGOTIUM_TURN_KEY_TOKEN"]}))
PY

if [ "${1:-}" = "--dev" ]; then
  # .dev.vars keeps any other lines it has; the two TURN lines are replaced.
  touch .dev.vars && chmod 600 .dev.vars
  grep -v '^TURN_KEY_' .dev.vars > "$file.rest" || true
  python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print("\n".join(f"{k}={v}" for k,v in d.items()))' "$file" >> "$file.rest"
  mv "$file.rest" .dev.vars
  echo "Wrote TURN_KEY_ID, TURN_KEY_TOKEN to .dev.vars"
else
  echo "Sending: TURN_KEY_ID, TURN_KEY_TOKEN"
  npx wrangler secret bulk "$file"
fi
