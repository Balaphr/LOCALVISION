# DriveSelf — isolated deployment notes

DriveSelf is a separate application for `https://balasoftware.com/driveself/`. It does not deploy itself to your VPS. The bundle includes a built frontend, source, five sample reels, sample photos and optional reverse-proxy templates. It does not include node_modules, runtime store, or the vault key.

## Important security warning

This is a prototype, not a security-audited production release. The initial demo has authentication **disabled** and the initial administrator is `admin@balasoftware.com` / `admin1234`. With authentication disabled, anyone who can reach the service can read, modify, upload, delete and configure storage. Do not expose it publicly in that state. Configure authentication while the service is accessible only from localhost, replace the default password with a unique strong password, and obtain a security review before public use. Use HTTPS and a firewall. Cloud integrations have not been verified against live provider accounts; test with non-critical data before relying on them. Back up data independently.

## Install without changing the existing root website

1. Install Node.js 20+, and copy/extract this bundle to `/var/www/driveself`. Run `npm ci --omit=dev` there. The included `dist/` contains the built UI. If rebuilding is needed, run `npm ci && npm run build`.
2. Start the service with the provided `deploy/ecosystem.config.cjs` or `deploy/driveself.service`. Both bind to `127.0.0.1:3046`, use `BASE_PATH=/driveself`, and set `SUBPATH_ONLY=true`. Configure file ownership for the service account and keep `data/` private.
3. Before exposing the service, while it is reachable only from localhost, set a new password and enable login. Example commands (replace the password securely; beware shell history):

```sh
curl -X POST http://127.0.0.1:3046/driveself/api/auth/password \
  -H 'Content-Type: application/json' \
  -d '{"email":"admin@balasoftware.com","newPassword":"REPLACE_WITH_LONG_RANDOM_PASSWORD"}'
curl -X PUT http://127.0.0.1:3046/driveself/api/settings \
  -H 'Content-Type: application/json' -d '{"requireLogin":true}'
```

Verify unauthenticated access to protected endpoints is blocked and login works before opening access. Review the application and server hardening with your administrator; credentials and service operations require additional security review.
4. Add only the location blocks in `deploy/nginx-driveself.conf` **inside the existing balasoftware.com TLS server block**. Do not replace `location /` or modify any unrelated site. Alternatively adapt `deploy/apache-driveself.conf`. Test with `sudo nginx -t`, then reload Nginx. Make backups before modifying web-server configuration.
5. Verify `curl http://127.0.0.1:3046/driveself/api/health` and visit `https://balasoftware.com/driveself/`.

## Storage credentials and backups

Settings → API Integration lets you enter credentials, test, and save a connection. Stored secrets use AES-256-GCM. By default a vault key is created at `data/.vault.key` with restricted permissions. Alternatively set `DRIVESELF_VAULT_KEY` as a 64-character hexadecimal key in the service environment. Back up the key separately and securely: encrypted credentials cannot be recovered without the original key. Do not include it in public archives or source control. Preserve `data/store.json`, `data/media/`, and `data/thumbs/` in backups. Changing vault keys without migration makes existing secrets unreadable. Test external connections and cloud-only restore/streaming with your actual provider before using them for important files.

The user interface provides local upload in 4 MB chunks; files consume server and/or cloud storage according to your chosen settings. No absolute upload size limit is promised: server resources, reverse proxy, disk and provider limits apply. The deployment configuration is additive and does not touch SwiftDesk or the root site.
