#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${1:-/var/www/driveself}"
echo "==> Installing DriveSelf into ${APP_DIR} (subpath /driveself, port 3046)"
echo "    Safe mode: does not modify the public balasoftware.in Worker/site or create an origin hostname."

mkdir -p "${APP_DIR}"
cp -a . "${APP_DIR}/"
cd "${APP_DIR}"

echo "==> Installing Node dependencies..."
npm ci --omit=dev 2>/dev/null || npm install --omit=dev --no-audit --no-fund

if [ ! -f "${APP_DIR}/dist/index.html" ]; then
  echo "==> Building frontend bundle..."
  npm install --no-audit --no-fund
  npm run build
fi

mkdir -p "${APP_DIR}/data/media" "${APP_DIR}/data/thumbs" "${APP_DIR}/data/chunks"

if command -v pm2 >/dev/null 2>&1; then
  echo "==> Starting with PM2..."
  pm2 startOrReload deploy/ecosystem.config.cjs --update-env
  pm2 save
  echo "==> PM2 service 'driveself' running on 127.0.0.1:3046/driveself/"
else
  echo "==> PM2 not found. You can install systemd service:"
  echo "    sudo cp deploy/driveself.service /etc/systemd/system/"
  echo "    sudo systemctl daemon-reload && sudo systemctl enable --now driveself"
fi

echo ""
echo "==> Next: configure a dedicated HTTPS origin hostname (not balasoftware.in) to reach this service."
echo "    If using Nginx, add deploy/nginx-driveself.conf to that origin hostname's server {} block:"
echo "    sudo nginx -t && sudo systemctl reload nginx"
echo "==> Verify: curl -I http://127.0.0.1:3046/driveself/api/health"
