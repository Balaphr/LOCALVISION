# LocalVision

LocalVision runs entirely on Cloudflare: the React frontend is served as Worker assets, the API is a Cloudflare Worker, and all data lives in a D1 database. There is no local server, no Ubuntu VM, no tunnel, no port forwarding, and no proxy to keep online.

## What works in the cloud

- Sign in, sessions, password change, guest mode, users and roles
- Cameras, zones, shares, integrations, storage server configuration
- Events, detections, alerts, audit logs, settings and health endpoints
- **Public workspace gateway** — an animated two-site launch screen before sign-in. LocalVision opens its login page; SwiftDisk opens the photo & video drive in a new tab.
- **Authenticated dashboard** — a SwiftDisk quick-launch card stays visible at the top after sign-in, opening DriveSelf in a new tab.
- **Remote Desk (AnyDesk / HopToDesk style)** — 9-digit Desk ID, WSS relay signaling, multi-tab sessions, chat, chunked file transfer, quality/display controls, recording, and a real remote-desktop viewport (Fit / 1:1 / Fill + zoom, monitor switching) instead of a call-style video share.
- **Unattended access + Download Center** — the **SwiftDesk Native Agent** installs as a boot-persistent service on Windows, macOS and Ubuntu/Linux (systemd, LaunchAgent, Scheduled Task), streams the real desktop with mss and injects real mouse/keyboard through PyAutoGUI, protected by a scrypt-hashed PIN. The **Download Apps** section generates per-OS installers and one-line commands, and the app is installable on Android/iOS as a PWA. Browser-to-browser sessions still work as a temporary fallback.
- **SwiftDisk (DriveSelf)** — separate photo & video cloud drive at `balasoftware.in/driveself/`, launched from the public gateway.
- **Moi Book** — Tamil Nadu moi + gold (nagai) ledger at `balasoftware.in/moibook/`. "Yaaruku evlo thirumba seiyanum" answered in Tamil: one voice assistant for both moi and gold (Tamil speech in/out) that also **updates data by voice** ("Sandy ku inaiku naan 8 gram senjirukan" → saved + "update panitten" confirmation), notebook photo scan with review-before-save, bold-highlighted "thirumba seiyanum" lists, and separate "enakku thirumba varanum" lists. Data is strictly per-account — one login can never see another's entries.

Live camera video, RTSP/ONVIF probing, ffmpeg recording, local media files and AI inference need hardware on your network, so those endpoints return a clear "unavailable in the Cloudflare-only deployment" response. They cannot run on Cloudflare Workers.

## One-time setup

You need a Cloudflare account. From this folder:

```bash
npx wrangler login
npm run setup:cloudflare
```

The setup script applies `cloudflare/schema.sql` to the existing D1 database, stores `ENCRYPTION_KEY`, `SECRET_KEY` and `ADMIN_PASSWORD` as Worker secrets (you will be prompted for the admin password), builds the frontend, and deploys the Worker.

The D1 binding is already configured in `wrangler.toml` with the existing database id:

```toml
[[d1_databases]]
binding = "DB"
database_name = "localvision"
database_id = "edd8abfb-39b3-4ee2-8ecc-b6cb4cffa399"
```

Open the URL printed by `wrangler deploy` and sign in with username `admin` (or the `ADMIN_USERNAME` var in `wrangler.toml`) and the password you entered. Change the password later from the Account Settings page; changing the `ADMIN_PASSWORD` secret only affects a fresh database.

## Connect your domain

Do **not** delete the proxied `AAAA 100::` placeholder records on the apex and `www`. They keep the hostname on Cloudflare's edge and are correct for a Worker-route-only setup. The `530` is caused by having no route to the new Worker, not by those records.

Add the route **after** the new code is deployed. If you add `balasoftware.in/*` before deploying, it will still point at the old proxy Worker, which fails without a live `BACKEND_ORIGIN`. The apex route is already configured in `wrangler.toml`:

```toml
[[routes]]
pattern = "balasoftware.in/*"
zone_name = "balasoftware.in"
```

It is applied by `npx wrangler deploy`. To serve `www` as well, add a second `[[routes]]` block with `pattern = "www.balasoftware.in/*"` and deploy again. Adding routes disables the `workers.dev` subdomain unless you also set `workers_dev = true`.

Remove any old Worker route that still points at the old proxy Worker. Keep the DNS records as they are.

## Manual setup

If you prefer to run each step yourself, in this order:

```bash
npx wrangler d1 execute localvision --remote --file=cloudflare/schema.sql
npx wrangler deploy
```

Confirm the deploy output lists a D1 binding named `DB`, then add the routes described above. Set the initial password with `npx wrangler secret put ADMIN_PASSWORD` if you have not already.

## Updates

```bash
npm run deploy
```

Database migrations are additive: rerun `npx wrangler d1 execute localvision --remote --file=cloudflare/schema.sql` after pulling a newer schema.

## Local development

```bash
npx wrangler d1 execute localvision --local --file=cloudflare/schema.sql
npx wrangler dev
```

For frontend-only work, run `npm run dev`; the Vite proxy still targets a local FastAPI backend on port 8000 and is only needed for the legacy Python code in `backend/`.

## Configuration

| Setting | Where | Notes |
| --- | --- | --- |
| `ADMIN_USERNAME` | `wrangler.toml` vars | Default `admin`; used only when the users table is empty. |
| `ADMIN_PASSWORD` | Worker secret | Initial password on a fresh database. |
| `SESSION_HOURS` | `wrangler.toml` vars | Default `24`. |
| `ALLOW_GUEST_MODE` | `wrangler.toml` vars | Default `false`. |
| `ENCRYPTION_KEY`, `SECRET_KEY` | Worker secrets | Generated automatically by the setup script. |

Cookies are `HttpOnly`, `Secure` and `SameSite=Lax` on HTTPS deployments.

## Access control

All `/api` routes except health, login and guest require the `localvision_session` cookie. User management requires the `admin` role. Sessions are stored in D1 with expiry enforced per request.

## Moi Book (`/moibook/`)

Tamil Nadu special moi ledger, built into the same Worker/D1 stack — no extra service.

- **Voice assistant (Tamil)** — mic button uses browser Tamil speech recognition (`ta-IN`); the answer is searched from the user's own entries, returned in Tamil (with Tamil numerals), and spoken back. Typed questions work too, in Tamil script or Tanglish ("Ramu kitta evlo moi vachirukken?", "yaaruku thirumba seiyyanum?").
- **Voice updates** — the same bot saves data from statements: "Sandy ku inaiku naan 8 gram senjirukan" or "Ramu ku 5000 rooba moi vachirukkan" creates the entry immediately, confirms in Tamil ("✓ Update panitten!"), and displays the saved entry. Asking "Sandy ku 8 gram senjirukkena?" afterwards answers "Aama, panitten" with the entry.
- **Gold (nagai) ledger** — grams, purity (22K/24K/18K), item type (chain/ring/bangle…), direction and settle flow mirror the moi ledger; one bot answers for both ("yaarukku nagai thirumba seiyanum?", "yaar yaar ithu varaikum senjirukanga?").
- **Notebook photo scan** — the photo is read in the browser with Tesseract.js (`tam+eng`), the text is parsed server-side into entries (gram lines become gold entries), and the user reviews/edits every row before anything is saved.
- **Two lists** — "Naan thirumba seiyanum" (received, still owed) is bold-highlighted; "Enakku thirumba varanum" (given) is a separate list. Settle with one tap.
- **Security** — login required (guest mode is refused), every query is scoped by `user_id` so accounts cannot see each other's data, notes are AES-GCM encrypted at rest, responses are `no-store`, every mutation and question is audit-logged, and login is rate-limited (5 failures → 5-minute lockout).

Database: `cloudflare/migrations/0006_moi_book.sql` + `0007_gold_book.sql` (also in `cloudflare/schema.sql`). Existing deployments run:

```bash
npx wrangler d1 execute localvision --remote --file=cloudflare/migrations/0006_moi_book.sql
npx wrangler d1 execute localvision --remote --file=cloudflare/migrations/0007_gold_book.sql
npm run deploy
```

Then open `https://balasoftware.in/moibook/` and sign in.

### Moi Book local run (test pannalam)

```bash
# 1) frontend dependencies (one time)
npm --prefix frontend install

# 2) local secrets — .dev.vars (gitignored)
#    ADMIN_PASSWORD=<your test password>
#    ENCRYPTION_KEY=<any long random string>
#    SECRET_KEY=<any long random string>

# 3) local D1 database
npx wrangler d1 execute localvision --local --file=cloudflare/schema.sql

# 4) run (API + frontend together on port 8787; frontend auto-builds if missing)
npx wrangler dev
```

Open `http://localhost:8787/moibook/` and sign in with `admin` + the `ADMIN_PASSWORD` from `.dev.vars`. Note: `npm run dev` (Vite on 5173) is only for the legacy FastAPI backend — Moi Book needs `npx wrangler dev`.
