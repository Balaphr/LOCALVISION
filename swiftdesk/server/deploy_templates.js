export const NGINX_SWIFTDESK_CONF = `# ============================================================================
# SwiftDesk Subpath Block for https://balasoftware.in/swiftdesk
# SAFE & ISOLATED: Does NOT touch your existing camera project at '/' !
# ============================================================================
# Add ONLY these location blocks inside your existing HTTPS server { ... }
# block for balasoftware.in (e.g. /etc/nginx/sites-available/balasoftware.in).
# Then run:  sudo nginx -t && sudo systemctl reload nginx
# ============================================================================

location = /swiftdesk {
    return 301 /swiftdesk/;
}

# WebSocket signaling & agent relay endpoint
location = /swiftdesk/ws {
    proxy_pass http://127.0.0.1:3045/swiftdesk/ws;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-Host $host;
    proxy_read_timeout 86400s;
    proxy_send_timeout 86400s;
    proxy_buffering off;
}

# Static frontend + REST API + video recordings upload/streaming
# (^~ guarantees priority over root regex rules from the camera app!)
location ^~ /swiftdesk/ {
    proxy_pass http://127.0.0.1:3045/swiftdesk/;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-Host $host;
    client_max_body_size 0;
    proxy_read_timeout 600s;
    proxy_send_timeout 600s;
    proxy_request_buffering off;
    proxy_buffering off;
}
`;

export const APACHE_SWIFTDESK_CONF = `# ============================================================================
# Apache2 / cPanel Reverse Proxy for https://balasoftware.in/swiftdesk
# SAFE & ISOLATED: Your existing camera project at '/' stays untouched!
# ============================================================================
# Enable modules once:
#   sudo a2enmod proxy proxy_http proxy_wstunnel rewrite headers
# Add inside your <VirtualHost *:443> block for balasoftware.in:
# ============================================================================

ProxyPreserveHost On
RequestHeader set X-Forwarded-Proto "https"

RedirectMatch 301 ^/swiftdesk$ /swiftdesk/

# WebSocket relay
ProxyPass        /swiftdesk/ws ws://127.0.0.1:3045/swiftdesk/ws
ProxyPassReverse /swiftdesk/ws ws://127.0.0.1:3045/swiftdesk/ws

# HTTP app & REST API
ProxyPass        /swiftdesk/ http://127.0.0.1:3045/swiftdesk/
ProxyPassReverse /swiftdesk/ http://127.0.0.1:3045/swiftdesk/
`;

export const PM2_ECOSYSTEM_CJS = `module.exports = {
  apps: [
    {
      name: 'swiftdesk-balasoftware',
      script: './server/index.js',
      cwd: '/opt/swiftdesk',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: 3045,
        BASE_PATH: '/swiftdesk',
        SUBPATH_ONLY: 'true',
      },
    },
  ],
};
`;

export function generateCoturnConf(domain = 'balasoftware.in', user = 'swiftdesk', pass = 'CHANGE_STRONG_PASS_123') {
  return `# ============================================================================
# Coturn TURN/STUN Server Config for ${domain}
# Enables WebRTC P2P connections across strict 4G/5G/office NAT firewalls!
# Install: sudo apt update && sudo apt install -y coturn
# Save to: /etc/turnserver.conf
# Open ports: 3478/tcp+udp, 5349/tcp+udp, 49152-65535/udp
# ============================================================================

listening-port=3478
tls-listening-port=5349
fingerprint
lt-cred-mech

realm=${domain}
server-name=${domain}

# Static credential (enter the exact same user & password inside
# SwiftDesk -> Settings -> Network & ICE -> TURN Server)
user=${user}:${pass}

# Let's Encrypt TLS cert paths (uncomment if present on your VPS):
# cert=/etc/letsencrypt/live/${domain}/fullchain.pem
# pkey=/etc/letsencrypt/live/${domain}/privkey.pem

min-port=49152
max-port=65535
no-multicast-peers
no-loopback-peers
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
log-file=/var/log/turnserver.log
simple-log
`;
}
