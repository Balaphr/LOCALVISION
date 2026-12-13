#!/usr/bin/env bash
set -euo pipefail

# ============================================================================
# Safe Zero-Break Installer for SwiftDesk -> https://balasoftware.in/swiftdesk
# NEVER touches your existing camera project files, ports, or Nginx configs!
# ============================================================================

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT="${SWIFTDESK_PORT:-3045}"

echo "============================================================"
echo "  SwiftDesk Safe Installer (balasoftware.in/swiftdesk)"
echo "  Directory : $APP_DIR"
echo "  Port      : 127.0.0.1:$PORT (isolated localhost port)"
echo "============================================================"

# 1. Check Node.js >= 18
if ! command -v node >/dev/null 2>&1; then
  echo "[ERROR] Node.js not found. Install Node.js 20 LTS first."
  exit 1
fi
NODE_MAJOR="$(node -v | sed 's/v//' | cut -d. -f1)"
echo "[OK] Node.js $(node -v) detected."
if [ "$NODE_MAJOR" -lt 18 ]; then
  echo "[ERROR] Node.js 18+ required (20 LTS recommended)."
  exit 1
fi

# 2. Safety check: make sure port 3045 isn't used by your camera project!
if ss -tln 2>/dev/null | grep -q ":${PORT} " || lsof -iTCP:"${PORT}" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "[WARN] Port $PORT appears to be already listening!"
  echo "       If that is a previous SwiftDesk instance, continue; otherwise run:"
  echo "       SWIFTDESK_PORT=3046 bash deploy/install-on-vps.sh"
fi

cd "$APP_DIR"

# 3. Install dependencies & build only if dist/ is missing
if [ -f "dist/index.html" ]; then
  echo "[OK] Pre-built dist/ found. Installing production dependencies..."
  npm install --omit=dev --no-audit --no-fund
else
  echo "[INFO] Building Vite frontend (base: './')..."
  npm install --no-audit --no-fund
  npm run build
fi

# 4. Start via PM2 if installed, otherwise print systemd instructions
if command -v pm2 >/dev/null 2>&1; then
  echo "[INFO] Starting SwiftDesk with PM2 on 127.0.0.1:$PORT (/swiftdesk)..."
  pm2 delete swiftdesk-balasoftware >/dev/null 2>&1 || true
  HOST=127.0.0.1 PORT="$PORT" BASE_PATH=/swiftdesk SUBPATH_ONLY=true \
    pm2 start server/index.js --name swiftdesk-balasoftware --cwd "$APP_DIR"
  pm2 save || true
else
  echo "[INFO] PM2 not found. You can install systemd unit:"
  echo "  sudo cp $APP_DIR/deploy/swiftdesk.service /etc/systemd/system/"
  echo "  sudo systemctl daemon-reload && sudo systemctl enable --now swiftdesk"
  exit 0
fi

sleep 2
echo ""
echo "[CHECK] Testing local isolated health endpoint..."
curl -fsS "http://127.0.0.1:${PORT}/swiftdesk/api/health" && echo ""

echo ""
echo "============================================================"
echo "  SwiftDesk backend is RUNNING safely on 127.0.0.1:${PORT}!"
echo "  Your existing camera app was NOT touched."
echo ""
echo "  FINAL STEP — Paste ONLY the subpath block into your web server:"
echo "    Nginx  : $APP_DIR/deploy/nginx-swiftdesk.conf"
echo "             Then: sudo nginx -t && sudo systemctl reload nginx"
echo "    Apache : $APP_DIR/deploy/apache-swiftdesk.conf"
echo "             Then: sudo apache2ctl configtest && sudo systemctl reload apache2"
echo ""
echo "  Then open: https://balasoftware.in/swiftdesk/"
echo "  Default admin: admin@balasoftware.in / admin1234 (CHANGE IT!)"
echo "============================================================"
