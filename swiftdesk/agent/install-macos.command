#!/bin/bash
# ============================================================================
#  SwiftDesk Unattended Agent — macOS installer
#  Double-click this .command file (or run: bash install-macos.command).
#  Installs a per-user LaunchAgent so this Mac is reachable by Desk ID at any
#  time, including after a reboot or a logout/login cycle.
#
#  First run will ask you to allow two macOS permissions for the agent:
#    1. Screen Recording   (System Settings → Privacy & Security)
#    2. Accessibility      (for remote mouse & keyboard control)
# ============================================================================
set -euo pipefail

SWIFTDESK_SERVER="${SWIFTDESK_SERVER:-__SWIFTDESK_SERVER__}"
AGENT_URL="${AGENT_URL:-__AGENT_URL__}"
REQ_URL="${REQ_URL:-__REQUIREMENTS_URL__}"
DESK_ID="${SWIFTDESK_ID:-__SWIFTDESK_DESK_ID__}"
PIN="${SWIFTDESK_PIN:-__SWIFTDESK_PIN__}"
ALIAS="${SWIFTDESK_ALIAS:-__SWIFTDESK_ALIAS__}"

while [ $# -gt 0 ]; do
  case "$1" in
    --id|--desk-id) DESK_ID="${2:-}"; shift 2 ;;
    --pin|--password) PIN="${2:-}"; shift 2 ;;
    --alias) ALIAS="${2:-}"; shift 2 ;;
    --server) SWIFTDESK_SERVER="${2:-}"; shift 2 ;;
    --uninstall) UNINSTALL=1; shift ;;
    *) shift ;;
  esac
done

APP_SUPPORT="$HOME/Library/Application Support/SwiftDesk"
INSTALL_DIR="$APP_SUPPORT/agent"
AGENT_FILE="$INSTALL_DIR/swiftdesk_agent.py"
PLIST="$HOME/Library/LaunchAgents/com.swiftdesk.agent.plist"
LABEL="com.swiftdesk.agent"

if [ "${UNINSTALL:-0}" = "1" ]; then
  launchctl unload "$PLIST" 2>/dev/null || true
  rm -f "$PLIST"
  rm -rf "$INSTALL_DIR"
  echo "SwiftDesk agent removed from this Mac."
  exit 0
fi

echo "──────────────────────────────────────────────────────────────"
echo " SwiftDesk Unattended Agent — macOS installer"
echo "──────────────────────────────────────────────────────────────"

# --- python3 ---------------------------------------------------------------
if ! command -v python3 >/dev/null 2>&1; then
  echo "✗ python3 is missing."
  if command -v brew >/dev/null 2>&1; then
    echo "→ Installing Python with Homebrew…"
    brew install python
  else
    echo "  Install the Xcode Command Line Tools (python3 ships with them):"
    xcode-select --install || true
    echo "  Then re-run this installer."
    exit 1
  fi
fi

mkdir -p "$INSTALL_DIR"

echo "→ Fetching agent…"
if curl -fsSL --max-time 30 "$AGENT_URL" -o "$AGENT_FILE.tmp" 2>/dev/null && [ -s "$AGENT_FILE.tmp" ]; then
  mv "$AGENT_FILE.tmp" "$AGENT_FILE"
elif [ -f "$(dirname "${BASH_SOURCE[0]:-$0}")/swiftdesk_agent.py" ]; then
  cp "$(dirname "${BASH_SOURCE[0]:-$0}")/swiftdesk_agent.py" "$AGENT_FILE"
else
  echo "✗ Could not download the agent from $AGENT_URL"
  exit 1
fi

echo "→ Creating virtual environment…"
python3 -m venv "$INSTALL_DIR/venv"
"$INSTALL_DIR/venv/bin/pip" install --quiet --upgrade pip
if curl -fsSL --max-time 30 "$REQ_URL" -o "$INSTALL_DIR/requirements.txt" 2>/dev/null; then
  :
else
  printf 'websockets>=12.0\nmss>=9.0.1\npillow>=10.0.0\npyautogui>=0.9.54\npyperclip>=1.8.2\n' > "$INSTALL_DIR/requirements.txt"
fi
"$INSTALL_DIR/venv/bin/pip" install --quiet -r "$INSTALL_DIR/requirements.txt"

# --- id / pin ---------------------------------------------------------------
if [ -z "$DESK_ID" ]; then
  DESK_ID="$("$INSTALL_DIR/venv/bin/python" -c 'import json,pathlib;p=pathlib.Path.home()/"Library/Application Support/SwiftDesk/agent.json";print(json.loads(p.read_text()).get("deskId","") if p.exists() else "")')"
fi
[ -n "$DESK_ID" ] || DESK_ID="$("$INSTALL_DIR/venv/bin/python" -c 'import random;print(random.randint(100000000,999999999))')"
[ -n "$PIN" ] || PIN="$("$INSTALL_DIR/venv/bin/python" -c 'import random;print(random.randint(1000,999999))')"
[ -n "$ALIAS" ] || ALIAS="$(hostname -s | tr '[:upper:] ' '[:lower:]-')@sd"

cat > "$APP_SUPPORT/agent.json" <<JSON
{"server": "$SWIFTDESK_SERVER", "deskId": "$DESK_ID", "pin": "$PIN", "alias": "$ALIAS"}
JSON
chmod 600 "$APP_SUPPORT/agent.json"

# --- LaunchAgent ------------------------------------------------------------
mkdir -p "$HOME/Library/LaunchAgents" "$APP_SUPPORT/logs"
cat > "$PLIST" <<PLIST_XML
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$INSTALL_DIR/venv/bin/python</string>
    <string>$AGENT_FILE</string>
    <string>--server</string><string>$SWIFTDESK_SERVER</string>
    <string>--id</string><string>$DESK_ID</string>
    <string>--pin</string><string>$PIN</string>
    <string>--alias</string><string>$ALIAS</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>$APP_SUPPORT/logs/agent.log</string>
  <key>StandardErrorPath</key><string>$APP_SUPPORT/logs/agent.err.log</string>
</dict>
</plist>
PLIST_XML

echo "→ Loading LaunchAgent…"
launchctl unload "$PLIST" 2>/dev/null || true
launchctl load -w "$PLIST"

echo
echo "──────────────────────────────────────────────────────────────"
echo " ✅ SwiftDesk installed — it starts automatically at login"
echo "──────────────────────────────────────────────────────────────"
echo "  Desk ID : $DESK_ID"
echo "  PIN     : $PIN"
echo "  Alias   : $ALIAS"
echo "  Relay   : $SWIFTDESK_SERVER"
echo
echo "  IMPORTANT — grant these two permissions once:"
echo "   1. System Settings → Privacy & Security → Screen Recording"
echo "        → enable “$INSTALL_DIR/venv/bin/python” (or Python/Terminal)"
echo "   2. System Settings → Privacy & Security → Accessibility"
echo "        → enable the same Python entry (remote mouse/keyboard)"
echo
echo "  Logs: $APP_SUPPORT/logs/agent.log"
echo "  Remove: bash install-macos.command --uninstall"
echo "──────────────────────────────────────────────────────────────"

open "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture" 2>/dev/null || true
