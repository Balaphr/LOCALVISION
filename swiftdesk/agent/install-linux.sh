#!/usr/bin/env bash
# ============================================================================
#  SwiftDesk Unattended Agent — Linux installer (Ubuntu / Debian / Fedora /
#  RHEL / CentOS / Arch / openSUSE). Installs the agent as a systemd service
#  so the machine is reachable by Desk ID any time, even after a reboot.
#
#  Usage:
#    curl -fsSL "https://HOST/swiftdesk/api/agent/installer/linux" | sudo bash -s -- \
#         --id 123456789 --pin 4321 --alias office-pc@sd
#
#  Installer placeholders below are filled by the SwiftDesk server.
# ============================================================================
set -euo pipefail

SWIFTDESK_SERVER="${SWIFTDESK_SERVER:-__SWIFTDESK_SERVER__}"
AGENT_URL="${AGENT_URL:-__AGENT_URL__}"
REQ_URL="${REQ_URL:-__REQUIREMENTS_URL__}"
DESK_ID="${SWIFTDESK_ID:-__SWIFTDESK_DESK_ID__}"
PIN="${SWIFTDESK_PIN:-__SWIFTDESK_PIN__}"
ALIAS="${SWIFTDESK_ALIAS:-__SWIFTDESK_ALIAS__}"

UNINSTALL=0
while [ $# -gt 0 ]; do
  case "$1" in
    --id|--desk-id) DESK_ID="${2:-}"; shift 2 ;;
    --pin|--password) PIN="${2:-}"; shift 2 ;;
    --alias) ALIAS="${2:-}"; shift 2 ;;
    --server) SWIFTDESK_SERVER="${2:-}"; shift 2 ;;
    --uninstall) UNINSTALL=1; shift ;;
    -h|--help) sed -n '2,16p' "$0" 2>/dev/null || true; exit 0 ;;
    *) shift ;;
  esac
done

if [ "$(id -u)" -ne 0 ]; then
  echo "Please run this installer with sudo (a boot-persistent system service is created)."
  echo "  curl -fsSL \"__INSTALLER_PUBLIC_URL__\" | sudo bash -s -- --id 123456789 --pin 4321"
  exit 1
fi

INSTALL_DIR="/opt/swiftdesk-agent"
SERVICE_FILE="/etc/systemd/system/swiftdesk-agent.service"
UNIT_NAME="swiftdesk-agent.service"

# --- uninstall ---------------------------------------------------------------
if [ "$UNINSTALL" -eq 1 ]; then
  systemctl disable --now "$UNIT_NAME" 2>/dev/null || true
  rm -f "$SERVICE_FILE"
  systemctl daemon-reload || true
  rm -rf "$INSTALL_DIR"
  echo "SwiftDesk agent removed."
  exit 0
fi

echo "──────────────────────────────────────────────────────────────"
echo " SwiftDesk Unattended Agent — Linux installer"
echo "──────────────────────────────────────────────────────────────"

# --- target desktop user (needed for X11 capture & input) --------------------
TARGET_USER="${SUDO_USER:-$(logname 2>/dev/null || echo root)}"
if [ "$TARGET_USER" = "root" ] && [ -n "${SUDO_USER:-}" ]; then
  TARGET_USER="$SUDO_USER"
fi
TARGET_HOME="$(getent passwd "$TARGET_USER" | cut -d: -f6)"
TARGET_HOME="${TARGET_HOME:-/root}"

# --- packages ---------------------------------------------------------------
install_packages() {
  if command -v apt-get >/dev/null 2>&1; then
    apt-get update -qq
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq python3 python3-venv python3-pip python3-tk curl ca-certificates >/dev/null
  elif command -v dnf >/dev/null 2>&1; then
    dnf install -y -q python3 python3-pip python3-tkinter curl >/dev/null
  elif command -v yum >/dev/null 2>&1; then
    yum install -y -q python3 python3-pip python3-tkinter curl >/dev/null
  elif command -v pacman >/dev/null 2>&1; then
    pacman -Sy --noconfirm --quiet python tk curl >/dev/null
  elif command -v zypper >/dev/null 2>&1; then
    zypper --quiet --non-interactive install python3 python3-pip python3-tk curl >/dev/null
  else
    echo "! Unknown package manager — install python3, pip, venv and tk manually."
  fi
}
echo "→ Installing Python runtime packages…"
install_packages || echo "! Package step had warnings; continuing."

if ! command -v python3 >/dev/null 2>&1; then
  echo "✗ python3 is required. Install it and re-run."
  exit 1
fi

# --- agent source -----------------------------------------------------------
mkdir -p "$INSTALL_DIR"
AGENT_FILE="$INSTALL_DIR/swiftdesk_agent.py"
LOCAL_AGENT="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd)/swiftdesk_agent.py"

echo "→ Fetching agent…"
if curl -fsSL --max-time 30 "$AGENT_URL" -o "$AGENT_FILE.tmp" 2>/dev/null && [ -s "$AGENT_FILE.tmp" ]; then
  mv "$AGENT_FILE.tmp" "$AGENT_FILE"
elif [ -f "$LOCAL_AGENT" ]; then
  cp "$LOCAL_AGENT" "$AGENT_FILE"
else
  echo "✗ Could not download the agent from $AGENT_URL"
  exit 1
fi

echo "→ Creating isolated virtual environment…"
python3 -m venv "$INSTALL_DIR/venv" || {
  echo "✗ python3-venv missing. On Ubuntu: sudo apt install python3-venv"
  exit 1
}
"$INSTALL_DIR/venv/bin/pip" install --quiet --upgrade pip
if curl -fsSL --max-time 30 "$REQ_URL" -o "$INSTALL_DIR/requirements.txt" 2>/dev/null; then
  :
else
  printf 'websockets>=12.0\nmss>=9.0.1\npillow>=10.0.0\npyautogui>=0.9.54\npyperclip>=1.8.2\n' > "$INSTALL_DIR/requirements.txt"
fi
"$INSTALL_DIR/venv/bin/pip" install --quiet -r "$INSTALL_DIR/requirements.txt"

# --- desk id / pin ----------------------------------------------------------
if [ -z "$DESK_ID" ]; then
  DESK_ID="$(python3 -c "import json,pathlib;p=pathlib.Path('/etc/swiftdesk/agent.json');print(json.loads(p.read_text()).get('deskId','') if p.exists() else '')" 2>/dev/null || true)"
fi
if [ -z "$DESK_ID" ]; then
  DESK_ID="$("$INSTALL_DIR/venv/bin/python" - <<'PY'
import random
print(random.randint(100000000, 999999999))
PY
)"
fi
if [ -z "$PIN" ]; then
  PIN="$(python3 - <<'PY'
import random
print(random.randint(1000, 999999))
PY
)"
fi
if [ -z "$ALIAS" ]; then
  ALIAS="$(hostname | tr '[:upper:] ' '[:lower:]-')@sd"
fi

# persist for the agent (and for re-installs)
mkdir -p /etc/swiftdesk
cat > /etc/swiftdesk/agent.json <<JSON
{"server": "$SWIFTDESK_SERVER", "deskId": "$DESK_ID", "pin": "$PIN", "alias": "$ALIAS"}
JSON
chmod 600 /etc/swiftdesk/agent.json

# --- systemd service --------------------------------------------------------
DISPLAY_VALUE="${SWIFTDESK_DISPLAY:-:0}"
cat > "$SERVICE_FILE" <<UNIT
[Unit]
Description=SwiftDesk Unattended Remote Desktop Agent
Documentation=https://balasoftware.in/swiftdesk
After=network-online.target graphical.target
Wants=network-online.target

[Service]
Type=simple
User=$TARGET_USER
Environment=HOME=$TARGET_HOME
Environment=DISPLAY=$DISPLAY_VALUE
Environment=XAUTHORITY=$TARGET_HOME/.Xauthority
ExecStart=$INSTALL_DIR/venv/bin/python $AGENT_FILE --server "$SWIFTDESK_SERVER" --id "$DESK_ID" --pin "$PIN" --alias "$ALIAS"
WorkingDirectory=$INSTALL_DIR
Restart=always
RestartSec=6
LimitNOFILE=65536

[Install]
WantedBy=graphical.target
UNIT

echo "→ Enabling service…"
systemctl daemon-reload
systemctl enable "$UNIT_NAME" >/dev/null 2>&1 || true
systemctl restart "$UNIT_NAME" || {
  echo "! Service failed to start. Check: sudo journalctl -u swiftdesk-agent -n 50 --no-pager"
}

sleep 2
if systemctl is-active --quiet "$UNIT_NAME"; then
  echo "✓ Agent running as a boot-persistent systemd service."
else
  echo "! Agent not active yet — see the log command above."
fi

echo
echo "──────────────────────────────────────────────────────────────"
echo " ✅ SwiftDesk is installed and will start on every boot"
echo "──────────────────────────────────────────────────────────────"
echo "  Desk ID : $(echo "$DESK_ID" | sed 's/\(...\)\(...\)\(...\)/\1 \2 \3/')"
echo "  PIN     : $PIN"
echo "  Alias   : $ALIAS"
echo "  Relay   : $SWIFTDESK_SERVER"
echo
echo "  Connect from anywhere: open SwiftDesk → type the Desk ID → enter the PIN."
echo "  Manage:  systemctl status swiftdesk-agent"
echo "           sudo journalctl -u swiftdesk-agent -f"
echo "  Remove:  sudo bash install-linux.sh --uninstall"
echo "──────────────────────────────────────────────────────────────"
