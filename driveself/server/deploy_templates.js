/**
 * DriveSelf deployment templates for the public path https://balasoftware.in/driveself
 * The Node service listens privately on 127.0.0.1:3046 and must be published through a separate
 * HTTPS origin hostname configured as DRIVESELF_ORIGIN. Do not use balasoftware.in as the origin.
 */

export function getDeployTemplates() {
  const nginx = `# DriveSelf origin — Nginx Location Block for the dedicated hostname configured as DRIVESELF_ORIGIN.
# Paste inside that origin's HTTPS server { ... } block, NOT the balasoftware.in public-site vhost.
# Configured origin hostname: driveself.balasoftware.in (route it to this service before enabling the Worker proxy).
# Uses ^~ prefix priority so root regexes cannot hijack /driveself/ assets or API calls.

location = /driveself {
    return 301 /driveself/;
}

location ^~ /driveself/ {
    proxy_pass http://127.0.0.1:3046/driveself/;
    proxy_http_version 1.1;

    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Range $http_range;
    proxy_set_header If-Range $http_if_range;

    # Unrestricted 4K/8K video & RAW photo uploads + zero-lag HTTP 206 streaming
    client_max_body_size 0;
    proxy_request_buffering off;
    proxy_buffering off;
    proxy_read_timeout 600s;
    proxy_send_timeout 600s;
    send_timeout 600s;
}
`;

  const apache = `# DriveSelf origin — Apache VirtualHost snippet for the dedicated hostname configured as DRIVESELF_ORIGIN.
# Enable required modules: sudo a2enmod proxy proxy_http headers rewrite
# Paste inside that origin's <VirtualHost *:443>, NOT the balasoftware.in public-site vhost.
# Configured origin hostname: driveself.balasoftware.in (route it to this service before enabling the Worker proxy).

RedirectMatch 301 ^/driveself$ /driveself/

ProxyPreserveHost On
RequestHeader set X-Forwarded-Proto "https"
LimitRequestBody 0

<Location "/driveself/">
    ProxyPass "http://127.0.0.1:3046/driveself/" flushpackets=on timeout=600
    ProxyPassReverse "http://127.0.0.1:3046/driveself/"
</Location>
`;

  const pm2 = `module.exports = {
  apps: [
    {
      name: 'driveself',
      script: 'server/index.js',
      cwd: '/var/www/driveself',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '1G',
      env: {
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: '3046',
        BASE_PATH: '/driveself',
        SUBPATH_ONLY: 'true',
        DATA_DIR: '/var/www/driveself/data',
        // Optional: set a 64-char hex key to manage the AES-256-GCM storage vault via env
        // DRIVESELF_VAULT_KEY: 'replace-with-64-hex-chars',
      },
    },
  ],
};
`;

  const systemd = `[Unit]
Description=DriveSelf Photo & Video Cloud Drive (balasoftware.in/driveself)
After=network.target

[Service]
Type=simple
User=www-data
Group=www-data
WorkingDirectory=/var/www/driveself
ExecStart=/usr/bin/node /var/www/driveself/server/index.js
Restart=always
RestartSec=3
Environment=NODE_ENV=production
Environment=HOST=127.0.0.1
Environment=PORT=3046
Environment=BASE_PATH=/driveself
Environment=SUBPATH_ONLY=true
Environment=DATA_DIR=/var/www/driveself/data
# Environment=DRIVESELF_VAULT_KEY=replace-with-64-hex-chars

[Install]
WantedBy=multi-user.target
`;

  const envExample = `NODE_ENV=production
HOST=127.0.0.1
PORT=3046
BASE_PATH=/driveself
SUBPATH_ONLY=true
DATA_DIR=/var/www/driveself/data
# Generate with: openssl rand -hex 32
# If omitted, DriveSelf creates data/.vault.key with chmod 0600 automatically.
# DRIVESELF_VAULT_KEY=
`;

  const installer = `#!/usr/bin/env bash
set -euo pipefail

APP_DIR="\${1:-/var/www/driveself}"
echo "==> Installing DriveSelf into \${APP_DIR} (subpath /driveself, port 3046)"
echo "    Safe mode: does not modify the public balasoftware.in Worker/site or create an origin hostname."

mkdir -p "\${APP_DIR}"
cp -a . "\${APP_DIR}/"
cd "\${APP_DIR}"

echo "==> Installing Node dependencies..."
npm ci --omit=dev 2>/dev/null || npm install --omit=dev --no-audit --no-fund

if [ ! -f "\${APP_DIR}/dist/index.html" ]; then
  echo "==> Building frontend bundle..."
  npm install --no-audit --no-fund
  npm run build
fi

mkdir -p "\${APP_DIR}/data/media" "\${APP_DIR}/data/thumbs" "\${APP_DIR}/data/chunks"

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
`;

  return { nginx, apache, pm2, systemd, envExample, installer };
}
