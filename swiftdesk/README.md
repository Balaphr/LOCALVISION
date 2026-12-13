# SwiftDesk

Ultra-fast remote desktop with **unattended access** — HopToDesk / LogMeIn style.
Isolated app under `https://balasoftware.in/swiftdesk/` (never touches the camera
app at `/`).

## What is inside

| Area | Path |
|---|---|
| Web app (React + Vite) | `src/` |
| Relay / API (Express + ws) | `server/` |
| Native agent + per-OS installers | `agent/` |
| PWA manifest, icons, service worker | `public/` |
| VPS deploy templates | `deploy/` |

## Run

```bash
npm install
npm run dev:server     # relay + API on :3045, /swiftdesk
npm run dev            # Vite on :5175 (proxies /swiftdesk/api and /swiftdesk/ws)
```

Production: `npm run build && PORT=3045 BASE_PATH=/swiftdesk node server/index.js`
(or `deploy/ecosystem.config.cjs` / `deploy/swiftdesk.service`).

## Remote desktop paths

1. **Native agent (recommended)** — install once, connect by Desk ID any time.
   Real screen capture + real OS mouse/keyboard, PIN protected, starts on boot.
   See [`agent/README.md`](agent/README.md) and
   [`UNATTENDED_ACCESS_GUIDE.md`](UNATTENDED_ACCESS_GUIDE.md).
2. **Browser peer (temporary)** — WebRTC `getDisplayMedia` screen share. Needs the
   other tab to stay open and the browser's own picker/sharing bar. Shown as
   *Temporary browser screen-share* in the viewer with an "install agent" CTA.
3. **Demo workstation** — the interactive virtual canvas used for testing UI
   features (never presented as a real machine).

## Download center

`Download Apps` in the sidebar (`?nav=download` deep link) serves generated
installers for Windows, macOS and Linux, PWA install steps for Android/iOS, live
agent status and copy-paste one-liners. Backed by:

```
GET /api/agent/manifest            # platforms, sizes, sha256, commands
GET /api/agent/installer/:platform # installer with relay + ID + PIN baked in
GET /api/agent/source              # portable swiftdesk_agent.py
GET /api/agent/requirements        # requirements.txt
```

## Environment

| Variable | Purpose |
|---|---|
| `PORT` | relay port (default `3045`) |
| `BASE_PATH` | app subpath (default `/swiftdesk`) |
| `PUBLIC_WS_URL` | override the WebSocket URL baked into installers |
| `PUBLIC_HTTP_URL` | override the HTTP origin baked into installers |
| `SUBPATH_ONLY=true` | serve only under `BASE_PATH` |
