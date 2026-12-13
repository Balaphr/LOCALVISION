# SwiftDesk — Cloudflare-la Enna Pannanum? (Tanglish Guide)

> Target: `https://balasoftware.in/swiftdesk/` la SwiftDesk varanum,
> aana `https://balasoftware.in/` camera app (LOCALVISION) **appadiye irukanum — break aaga koodadhu**.

---

## 0. Ippo irukkura setup (purinjukonga)

| Vişayam | Ippo |
|---|---|
| `balasoftware.in/*` (full domain) | **localvision** Worker → camera app + `/api/*` (D1) |
| Namma root `wrangler.toml` / `worker.ts` | **Touch panna maaten** — adha maathina camera app break aagum |
| SwiftDesk | Node.js Express server (`127.0.0.1:3045`) + WebSocket (`/swiftdesk/ws`) — **Cloudflare Worker inside run aaga mudiyadhu** |
| Adhunaala solution | **2 Workers:** `localvision` → ellaame, **pudhu `swiftdesk-proxy`** → only `/swiftdesk*` → un VPS-ku proxy |

```
Browser → Cloudflare → balasoftware.in/swiftdesk/*  ─► swiftdesk-proxy Worker ─► https://desk-origin.balasoftware.in/swiftdesk/* ─► Nginx ─► 127.0.0.1:3045 (SwiftDesk)
Browser → Cloudflare → balasoftware.in/* (matha ellaame) ─► localvision Worker (camera app, appadiye)
```

> ⚠️ **Cloudflare-ku `127.0.0.1:3045` direct-a proxy panna mudiyadhu.**
> Adhukkana VPS server irukanum. VPS illana Option C dhaan correct.

---

## Option A ⭐ Recommended — VPS + Cloudflare proxy Worker (`/swiftdesk`)

Idhu dhaan "Cloudflare-laye" main way. 5 steps. **LocalVision root route mellaye touch pannaadhinga.**

### Step 1 — VPS-la SwiftDesk run pannunga
```bash
sudo mkdir -p /opt/swiftdesk
sudo tar -xzf /tmp/swiftdesk-balasoftware-deploy.tar.gz -C /opt/swiftdesk
cd /opt/swiftdesk && chmod +x deploy/install-on-vps.sh && bash deploy/install-on-vps.sh
curl -s http://127.0.0.1:3045/swiftdesk/api/health
# {"ok":true,...} varanum
```

### Step 2 — VPS hostname create pannunga (Cloudflare DNS)
Cloudflare Dashboard → **balasoftware.in zone → DNS → Records → Add record**:

| Field | Value |
|---|---|
| Type | **A** |
| Name | `desk-origin` |
| IPv4 | un VPS IP |
| Proxy status | 🟧 **Proxied** (orange cloud) |

> 🔒 `desk-origin.balasoftware.in` public-a irukaadhu — SwiftDesk login idhu vazhiya kooda varalam-nu nenaikadhinga:
> Indha hostname mela Nginx **only `/swiftdesk/` path**-a mattum proxy pannum (Snippet Step 3).
> `/` adichaa 404 dhaan varum. Extra safety vendumna VPS Nginx-la IP allowlist / Cloudflare Access um podalam.

### Step 3 — VPS Nginx-la Snippet paste pannunga
`/swiftdesk/deploy/nginx-swiftdesk.conf` file irukku — adha VPS server `{}`-la paste pannunga:
```bash
sudo nano /etc/nginx/sites-available/desk-origin.balasoftware.in
# 👆 pudhu vhost file create panni, snippet-a paste pannunga. Adhula:
#    server_name desk-origin.balasoftware.in;
#    location ^~ /swiftdesk/ { proxy_pass http://127.0.0.1:3045/swiftdesk/; ... }
#    location = /swiftdesk/ws { proxy_pass ... Upgrade ... }
cat deploy/nginx-swiftdesk.conf   # <── full snippet inga irukku
sudo nginx -t && sudo systemctl reload nginx
```
HTTPS venumna: `certbot --nginx -d desk-origin.balasoftware.in` (Let's Encrypt free).

**Check:** `https://desk-origin.balasoftware.in/swiftdesk/api/health` → `{"ok":true}`

### Step 4 — Cloudflare-la pudhu Worker deploy pannunga
Nammo already code ready vechurukkom.
`cloudflare/swiftdesk-proxy.ts` + `swiftdesk/wrangler.swiftdesk.toml` files repo-la irukku.
**localvision Worker-a maathadhinga.** Idhu separate Worker (`swiftdesk-proxy`).

```powershell
# swiftdesk/wrangler.swiftdesk.toml la SWIFTDESK_ORIGIN check pannunga:
# SWIFTDESK_ORIGIN = "https://desk-origin.balasoftware.in"   (Step 2 hostname)
npm run deploy:swiftdesk-proxy
```

Idhu deploy aana udane:
- Route `balasoftware.in/swiftdesk*` → **indha pudhu Worker**
- Route `balasoftware.in/*` → **LOCALVISION appadiye** (camera app)

> Cloudflare route specificity: `/swiftdesk*` specific route, root `/*` vida jeyikkum. Adhae plan.

### Step 5 — Verify pannunga (rendume!)
1. `https://balasoftware.in/` → camera app work aagudha? ✅ illana rollback (keela)
2. `https://balasoftware.in/swiftdesk/` → SwiftDesk green "Relay Online" badge varudha?
3. Sign In → `admin@balasoftware.in` / `admin1234` → **udane password maathunga**
4. Settings → **Require Login ON** (private aakunga)

### Rollback (1 nimisham)
```toml
# swiftdesk/wrangler.swiftdesk.toml → [[routes]] section delete panni:
npm run deploy:swiftdesk-proxy   # route remove aagum, camera app full-a varum
# illa Cloudflare Dashboard → Workers → swiftdesk-proxy → Settings → Routes → Delete
```

---

## Option B — Nginx illama Apache/cPanel
`deploy/apache-swiftdesk.conf` irukku. Same plan:
```bash
sudo a2enmod proxy proxy_http proxy_wstunnel rewrite headers
# <VirtualHost *:443> ulla snippet paste pannunga
sudo apache2ctl configtest && sudo systemctl reload apache2
```

---

## Option C — VPS illana? Cloudflare Tunnel (temporary)
VPS illana, veetula PC-la SwiftDesk run panni Cloudflare Tunnel vazhiya public pannalam:
```powershell
# PC-la SwiftDesk run pannunga (localhost:5175 dev illa, prod build):
cd swiftdesk; npm install; npm run build
$env:HOST="127.0.0.1"; $env:PORT="3045"; $env:BASE_PATH="/swiftdesk"; $env:SUBPATH_ONLY="true"; node server/index.js
```
approm `cloudflared tunnel --url http://127.0.0.1:3045` (free temporary URL) illa
`cloudflared tunnel create swiftdesk` + `cloudflared tunnel route dns swiftdesk desk-origin.balasoftware.in` (permanent).
Approm Step 4 Worker route same dhaan.
> ⚠️ PC on-la iruka varaikkum dhaan work aagum. Production-ku VPS dhaan safe.

---

## Option D ⭐ Simplest — Subdomain mattum
Cloudflare Worker full-a touch panna vendamna idhu best:
- DNS: `desk.balasoftware.in` → VPS IP (🟧 Proxied)
- VPS Nginx: `server_name desk.balasoftware.in;` + `location / { proxy_pass http://127.0.0.1:3045/swiftdesk/; }`
- `https://balasoftware.in/swiftdesk` → `https://desk.balasoftware.in/` redirect

Worker route change-ey illama mudiyum. Aana exact `/swiftdesk` path venumna Option A.

---

## Cloudflare Dashboard-la seyyanum-na checklist

- [ ] DNS: `desk-origin` A record → VPS IP, 🟧 Proxied
- [ ] Worker `swiftdesk-proxy` deploy (`npm run deploy:swiftdesk-proxy`)
- [ ] Route `balasoftware.in/swiftdesk*` → swiftdesk-proxy (wrangler.toml-la already set)
- [ ] SSL: **Full (strict)** mode iruka nu check pannunga (⚠️ Flexible mode la WebSocket + POST upload issue varalam)
- [ ] Firewall: VPS-la `3045` port internet-ku open pannaadhinga (only Nginx proxy)
- [ ] Pocket HTTPS: certbot podunga

---

## Localhost (ippo ready irukku)

| URL | Enna |
|---|---|
| http://localhost:5173/ | LOCALVISION camera app |
| http://localhost:5175/swiftdesk/ | SwiftDesk dev UI |
| http://127.0.0.1:3045/swiftdesk/ | SwiftDesk prod UI |

Sign in: `admin@balasoftware.in` / `admin1234` → change pannunga.

---

## ⚠️ IMPORTANT FIX: `desk-origin.balasoftware.in → 192.168.1.5` DNS only ❌

**Indha record WORK AAGADHU. Delete pannunga illa keep panni DNS-only-ae vechukaadhinga.**

| Reason | Explanation |
|---|---|
| `192.168.1.5` = private LAN IP | Idhu un veetu Wi-Fi IP. Internet-la irundhu yaarumey reach panna mudiyadhu |
| DNS only (grey cloud) | Cloudflare indha IP-ku direct-a traffic anuppadhu — correct VPS public IP irundha dhaan work aagum |
| Reserved IP warning | Cloudflare-e soludhu: private/reserved IP, public proxy panna mudiyadhu |

**Correct options (rendula onnu select pannunga):**

1. **VPS irundha:** `desk-origin` A record → un VPS **public IP** + 🟧 **Proxied** (NOT DNS only). Adhuku approm `npm run deploy:swiftdesk-proxy`.
2. **VPS illana (ippo un case — PC local):** Indha A record-a **delete pannunga**. `cloudflared tunnel route dns` command dhaan correct hostname create pannum. Tunnel run aagum bodhu Cloudflare edge mudhala indha PC-kitte connect aagum, approm `127.0.0.1:3045`-ku forward pannum. **192.168.1.5 use-e panna thevai illa.**

### Adhukku munna, SwiftDesk localhost-la run aagudha-nu check pannunga

```powershell
curl.exe -s http://127.0.0.1:3045/swiftdesk/api/health
# {"ok":true,"mountPath":"/swiftdesk"} varanum
Invoke-WebRequest -UseBasicParsing http://localhost:5175/swiftdesk/ | Select-Object StatusCode
```

### Quick Tunnel (login thevai illa, 2 mins — test panna)

```powershell
cloudflared tunnel --url http://127.0.0.1:3045
```
Output-la `https://xxxx.trycloudflare.com` URL varum. Adha open panna SwiftDesk home load aagum (path `/swiftdesk/` add pannunga).

### Named Tunnel (permanent — `desk-origin.balasoftware.in` venumna)

```powershell
cloudflared tunnel login
# Browser open aagum → balasoftware.in domain select pannunga → Authorize

cloudflared tunnel create swiftdesk
cloudflared tunnel route dns swiftdesk desk-origin.balasoftware.in
cloudflared tunnel run swiftdesk
```

Idhu run aagum bodhu `https://desk-origin.balasoftware.in/swiftdesk/` work aagum.
Approm dhaan indha command deploy pannunga:

```powershell
npm run deploy:swiftdesk-proxy
```

> ⚠️ PC sleep/off aana tunnel close aagum. Wi-Fi IP private (192.168.x.x) — idhu internet-ku visible illa, adhaan indha A record work aagala.

---

## 🔧 "Desk ID not found online" Fix (2026-12-13)

**Symptom:** UI-la `901 442 810` type panna "Desk ID not found online" warning.

**Root cause chain:**
1. `/swiftdesk/*` route `swiftdesk-proxy` Worker kitta pogudhu. HTTP passes, aana **WebSocket Upgrade-a Worker `fetch()` proxy panna mudiyadhu → error 1101**.
2. Browser WS `wss://balasoftware.in/swiftdesk/ws` → Worker → 500/426. Adhunaala tab register aagala, `onlinePeers` empty, lookup `found:false`.
3. Server, demo IDs, Tunnel ingress ellaame correct — problem only Worker WS path.

**Fix applied (repo + live):**
1. Tunnel `C:\Users\HOME\.cloudflared\config.yml` — `/swiftdesk/ws` path-specific rule **first** → `http://127.0.0.1:3045`. Tunnel restart panniyachu.
2. `cloudflare/swiftdesk-proxy.ts` — WS Upgrade guard (426 fail-fast, no 500 crash), `Connection`/`Upgrade` headers stripped for HTTP. Redeployed (`7bb5a0e3`).
3. **Relay direct-to-origin:** `swiftdesk/src/lib/basePath.ts` (`wsEndpointUrl`) + `swiftdesk/server/index.js` (`getWsPublicUrl` + `PUBLIC_WS_URL` env) — public host-la browser `wss://desk-origin.balasoftware.in/swiftdesk/ws`-ku direct-a connect aagum, Worker-a bypass pandradhu. Server start pannum bodhu `PUBLIC_WS_URL=wss://desk-origin.balasoftware.in/swiftdesk/ws` set pannunga.

**Verify (browser):**
1. Hard refresh `https://balasoftware.in/swiftdesk/` (Ctrl+Shift+R) — pudhu JS bundle load aaganum.
2. Top-bar la **Relay Online** (green) varanum. Illana DevTools → Network → WS tab-la `desk-origin.../ws` status paakunga.
3. Connect box-la type pannunga: `901 442 810` → Connect. Demo machine open aaganum (`kind:demo, found:true` nu server confirm panniduchu).
4. Real peer test: **2nd Peer Tab** open pannunga (pudhu Desk ID varum) → adhoda ID-a main tab-la type pannunga.

---

## 🖥️ Screen Share Permission Fix + High-Speed (2026-12-13)

**Symptom:** Connect panna "Entire Screen" permission kekkudhu — adhu thappu.

**Root cause:** `IncomingCallModal` primary button `Accept & Share Screen` → `getDisplayMedia()` → browser picker (Entire Screen/Window/Tab). Virtual canvas secondary link-a irundhuchu.

**Fix:**
- Modal default flip: **Accept — Start Session (virtual, no prompt)** = primary; real screen = secondary opt-in with clear label.
- Picker cancel/deny → auto-fallback virtual stream (session dead aagadhu).
- Real screen: 1920×1080@60 ideal. Virtual: `captureStream(60)`, engine throttle 60fps.
- Host sender: `prioritize` degradation, bitrate 8/4/2 Mbps (best/balanced/fast), `maxFramerate` 60/60/30.
- Permissions default already full-access (audio/input/clipboard/files/privacy/record/whiteboard ON) — modal-la toggle panni adjust pannalam.

**Verify:** Hard refresh → Relay Online → connect `901 442 810` (demo, no prompt) or 2nd Peer Tab → Accept (no Entire Screen picker) → smooth 60fps session.

> ⚠️ CORRECTION (2026-12-13): Virtual-first default was WRONG for real Desk IDs — operator saw the demo desktop instead of the target's real screen. Fixed screen-first: host primary = Share My Screen (`getDisplayMedia`, browser Entire Screen/Window/Tab picker is mandatory), picker-cancel = reject (no silent virtual fallback), virtual demo = explicit secondary test mode. Demo IDs (901…) still show sandbox canvas by design. Caller shows "Live real screen" vs "Virtual demo stream" toast from `sharedSource`.