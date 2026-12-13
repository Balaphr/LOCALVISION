# Safe Deployment Guide — `https://balasoftware.in/swiftdesk`

> **Zero-Break Guarantee for your existing camera project at `https://balasoftware.in/`**
> - Separate folder: `/opt/swiftdesk` (does NOT touch your camera directory)
> - Separate localhost port: `127.0.0.1:3045` (does NOT conflict with port 80/443/3000/5000/8000/8080)
> - Separate subpath: `/swiftdesk/` and `/swiftdesk/ws` (`SUBPATH_ONLY=true`)
> - Relative frontend asset paths (`base: './'`) so CSS/JS never request `/assets/...` from root `/`
> - Additive reverse-proxy block using `location ^~ /swiftdesk/` (leaves root `location /` untouched)

---

## Integrated in LOCALVISION repo (`LOCALVISION-main/swiftdesk/`)

SwiftDesk now lives as an **isolated sub-project** inside this repo — same pattern as the existing `driveself/` app. Nothing in LOCALVISION's production path was changed:

| | LOCALVISION (root `/`) | DriveSelf | SwiftDesk |
|---|---|---|---|
| Production | Cloudflare Worker (`worker.ts` + D1) | Node `127.0.0.1:3046` | Node `127.0.0.1:3045` |
| Dev frontend | Vite `:5173` | Vite `:5174` | Vite `:5175` |
| Dev backend | FastAPI `:8000` / Worker | — | Express `:3045` |
| URL | `https://balasoftware.in/` | `https://balasoftware.com/driveself/` | `https://balasoftware.in/swiftdesk/` |

**Why isolated and not merged into the Worker?** SwiftDesk needs a persistent Node server (Express + `ws` WebSocket relay + `multer` uploads + filesystem recordings). Cloudflare Workers cannot run those — `worker.ts`, `wrangler.toml`, `frontend/` and the D1 API under `/api/*` are therefore **completely untouched**, and `npm run deploy` for the camera app behaves exactly as before.

### Local development (all three apps side-by-side)

```powershell
# Terminal 1 — LOCALVISION camera app (unchanged): http://localhost:5173/
npm run dev

# Terminal 2 — SwiftDesk backend (WS relay + API on :3045)
npm run dev:swiftdesk:server        # == cd swiftdesk && node server/index.js

# Terminal 3 — SwiftDesk frontend (Vite :5175, proxies /swiftdesk/api + /ws -> :3045)
npm run dev:swiftdesk:client        # open http://localhost:5175/swiftdesk/
```

Production-mode local check (Express serves the built UI itself):

```powershell
cd swiftdesk
npm install
npm run build
$env:HOST="127.0.0.1"; $env:PORT="3045"; $env:BASE_PATH="/swiftdesk"; $env:SUBPATH_ONLY="true"; node server/index.js
# -> http://127.0.0.1:3045/swiftdesk/   (health: /swiftdesk/api/health)
```

### ⚠️ Production routing caveat (important)

`balasoftware.in` is currently served by the **Cloudflare Worker at root** (`wrangler.toml` route `balasoftware.in/*`), not by Nginx/Apache on a VPS. A Cloudflare Worker cannot reverse-proxy to `127.0.0.1:3045` on a server. Pick **one** of these before going live — do not touch the existing root route:

1. **VPS + Nginx/Apache (recommended, zero Cloudflare change):** run SwiftDesk on a VPS (`/opt/swiftdesk`, steps below) and paste `deploy/nginx-swiftdesk.conf` / `deploy/apache-swiftdesk.conf` into that server's `balasoftware.in` vhost. If Cloudflare DNS for the apex points at the Worker, point a dedicated hostname/DNS record at the VPS instead and put the same snippet there. Root Worker stays as-is.
2. **Cloudflare Worker subpath proxy:** add a separate `swiftdesk` Worker with route `balasoftware.in/swiftdesk*` that proxies to your VPS origin `https://<vps-host>/swiftdesk/*` (WebSocket upgrade included). The existing `localvision` Worker route must be narrowed so `/swiftdesk*` reaches the new Worker first (Worker routes are evaluated by specificity — test on a staging hostname before changing production routes).
3. **Subdomain (simplest):** serve SwiftDesk at `desk.balasoftware.in` from the VPS and keep `balasoftware.in/swiftdesk` as a redirect. No Worker changes at all.

Whichever you choose, verify **both** `https://balasoftware.in/` (camera app) and `https://balasoftware.in/swiftdesk/` afterwards (Step 4 below).

### Secrets & data

- `swiftdesk/data/.vault.key` was intentionally **not** copied from the source machine — it regenerates on first start. Cloud-storage API keys encrypted with the old key (if any in `store.json`) must be re-entered in Settings → Cloud Storage.
- `data/store.json`, `.vault.key`, `.uploads/`, `node_modules/`, `dist/` and `.env` are git-ignored (see root `.gitignore`).
- Default admin (change immediately after first login): `admin@balasoftware.in` / `admin1234` — see Step 5.

---

## Step 1 — Upload the archive to your VPS
Upload `swiftdesk-balasoftware-deploy.tar.gz` to your server (via `scp` or SFTP):
```bash
scp swiftdesk-balasoftware-deploy.tar.gz user@balasoftware.in:/tmp/
```

## Step 2 — Extract & start isolated backend on port `3045`
SSH into your server and run:
```bash
sudo mkdir -p /opt/swiftdesk
sudo tar -xzf /tmp/swiftdesk-balasoftware-deploy.tar.gz -C /opt/swiftdesk
cd /opt/swiftdesk
chmod +x deploy/install-on-vps.sh
bash deploy/install-on-vps.sh
```
Check health locally (before touching Nginx/Apache):
```bash
curl -s http://127.0.0.1:3045/swiftdesk/api/health
```
Expected: `{"ok":true,"service":"SwiftDesk Relay & API · Bala Software","mountPath":"/swiftdesk",...}`

*(If port `3045` is somehow already in use, run `SWIFTDESK_PORT=3046 bash deploy/install-on-vps.sh` and change `3045` → `3046` in the proxy snippet below.)*

---

## Step 3 — Add ONLY the `/swiftdesk` proxy block

### Option A: Nginx (recommended)
1. Back up your existing site config FIRST:
   ```bash
   sudo cp /etc/nginx/sites-available/balasoftware.in /etc/nginx/sites-available/balasoftware.in.bak
   ```
2. Open your existing `balasoftware.in` HTTPS `server { ... }` block and **paste the contents of `deploy/nginx-swiftdesk.conf`** right above `location / { ... }`.
3. Validate & reload safely (if there is any syntax error, reload does NOT happen):
   ```bash
   sudo nginx -t && sudo systemctl reload nginx
   ```

### Option B: Apache2 / cPanel
1. Enable proxy modules once:
   ```bash
   sudo a2enmod proxy proxy_http proxy_wstunnel rewrite headers
   ```
2. Paste `deploy/apache-swiftdesk.conf` inside your `<VirtualHost *:443>` block for `balasoftware.in`.
3. Test & reload:
   ```bash
   sudo apache2ctl configtest && sudo systemctl reload apache2
   ```

---

## Step 4 — Verify BOTH projects work!
1. Open **`https://balasoftware.in/`** → verify your **existing camera project** still loads normally!
2. Open **`https://balasoftware.in/swiftdesk/`** → verify **SwiftDesk** loads with a green `Relay Online` badge!

---

## Step 5 — First-login Security Checklist
1. Click **Sign In** in the top-right bar.
2. Default admin account:
   - **Email:** `admin@balasoftware.in`
   - **Password:** `admin1234`
3. Immediately change your password inside the Account modal!
4. (Optional) Go to **Settings → Accounts & Auth** and turn ON **Require Login to Access Server** to make `balasoftware.in/swiftdesk` completely private.
5. (Optional) Go to **Settings → Branding & Logo** to upload your own **Bala Software** logo and change colors.
6. (Optional) Install **Coturn** using `deploy/turnserver.conf` for reliable WebRTC connections over 4G/5G mobile hotspots and strict office firewalls.

---

## Rollback (1 command — instant)
If you ever want to stop or remove SwiftDesk:
```bash
pm2 delete swiftdesk-balasoftware
sudo cp /etc/nginx/sites-available/balasoftware.in.bak /etc/nginx/sites-available/balasoftware.in
sudo nginx -t && sudo systemctl reload nginx
```
