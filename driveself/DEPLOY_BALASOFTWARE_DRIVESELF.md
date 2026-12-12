# DriveSelf origin service for `https://balasoftware.in/driveself/`

The public URL is `balasoftware.in/driveself/`. LocalVision's Cloudflare Worker owns the `balasoftware.in/*` route and forwards `/driveself/*` requests to the separately hosted DriveSelf Node/Express service using the `DRIVESELF_ORIGIN` Worker variable.

DriveSelf is **not** hosted by the LocalVision Worker. The configured origin is `https://driveself.balasoftware.in`; route that hostname through Cloudflare Tunnel or another trusted HTTPS reverse proxy directly to the Node service on port `3046`. The origin hostname must not route back to the LocalVision Worker. Do not use `https://balasoftware.in` as the origin: that apex hostname routes to the LocalVision Worker and would create a proxy loop.

## Security warning

This is a prototype, not a security-audited production release. The initial demo has authentication **disabled**. Do not expose it publicly in that state. Configure authentication while the service is accessible only from localhost, replace the demo administrator password with a unique strong password, and obtain a security review before public use. Use HTTPS and a firewall. Cloud integrations have not been verified against live provider accounts; test with non-critical data before relying on them. Back up data independently.

## Install the DriveSelf service

1. Install Node.js 20+, and copy/extract this bundle to `/var/www/driveself`. Run `npm ci --omit=dev` there. The included `dist/` contains a built frontend. If rebuilding is needed, run `npm ci && npm run build`.
2. Start the service with the provided `deploy/ecosystem.config.cjs` or `deploy/driveself.service`. These bind to `127.0.0.1:3046`, use `BASE_PATH=/driveself`, and set `SUBPATH_ONLY=true`. Keep its data directory private.
3. Before exposing it, set a new password and enable login while it is reachable only from localhost. Example commands (replace the password securely; beware shell history):

```sh
curl -X POST http://127.0.0.1:3046/driveself/api/auth/password \
  -H 'Content-Type: application/json' \
  -d '{"email":"admin@balasoftware.in","newPassword":"REPLACE_WITH_LONG_RANDOM_PASSWORD"}'
curl -X PUT http://127.0.0.1:3046/driveself/api/settings \
  -H 'Content-Type: application/json' -d '{"requireLogin":true}'
```

Verify unauthenticated access to protected endpoints is blocked and login works before opening access.
4. Configure DNS and Cloudflare Tunnel (or another trusted HTTPS reverse proxy) for `driveself.balasoftware.in`, forwarding to `http://127.0.0.1:3046` on the DriveSelf host. This repository does not create the DNS record or tunnel; ensure the hostname resolves to this service and is not routed to the LocalVision Worker.
5. The root `wrangler.toml` is configured with the HTTPS origin base URL (no `/driveself` path):

```toml
DRIVESELF_ORIGIN = "https://driveself.balasoftware.in"
```

6. Authenticate Wrangler with your Cloudflare account and deploy LocalVision. The Worker then maps `https://balasoftware.in/driveself/...` to the matching `/driveself/...` path on the origin hostname.
7. Verify the local service health at `http://127.0.0.1:3046/driveself/api/health`, the origin hostname health endpoint, and finally `https://balasoftware.in/driveself/`.

Do not add a second proxy route that sends `balasoftware.in/driveself/*` back to the same `balasoftware.in` Worker URL. Keep the `DRIVESELF_ORIGIN` hostname separate to avoid recursion.

## Storage credentials and backups

Settings → API Integration lets you enter credentials, test, and save a connection. Stored secrets use AES-256-GCM. By default a vault key is created at `data/.vault.key` with restricted permissions. Alternatively set `DRIVESELF_VAULT_KEY` as a 64-character hexadecimal key in the service environment. Back up the key separately and securely: encrypted credentials cannot be recovered without the original key. Do not include it in public archives or source control. Preserve `data/store.json`, `data/media/`, and `data/thumbs/` in backups. Changing vault keys without migration makes existing secrets unreadable. Test external connections and cloud-only restore/streaming with your actual provider before using them for important files.

The user interface provides local upload in 4 MB chunks; files consume server and/or cloud storage according to your chosen settings. No absolute upload size limit is promised: server resources, reverse proxy, disk and provider limits apply.
