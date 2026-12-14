# SwiftDesk — Unattended Access (HopToDesk / LogMeIn style)

This document explains **why the old "connect by Desk ID" felt like a video-call
screen share**, what changed, and how to install SwiftDesk on Windows, macOS,
Ubuntu/Linux and phones so a machine is reachable at any time.

---

## 1. Root cause

| What you saw | Why it happened |
|---|---|
| Chrome/Edge asks "Entire screen / Window / Tab" every connection | The remote side was a **browser tab**. A web page can only capture a screen through `navigator.mediaDevices.getDisplayMedia()`, and the browser *requires* that picker. There is no API for a page to silently mirror the OS. |
| A bar says "…is sharing this tab/screen" | Same API. The browser owns that UI; a website cannot hide it. |
| The desktop is letterboxed like a call, clicks don't do anything | `getDisplayMedia()` produces a **video track only**. A web page cannot inject mouse/keyboard into the operating system. Input worked only inside the demo canvas, never on the real desktop. |
| Connection dies when the tab closes, nobody can connect later | Browser-to-browser WebRTC needs both participants live. There is no process that stays behind. |
| The remote picture was sometimes a "demo desktop" | The previous fallback rendered a virtual canvas when a real stream was not available. That masked the real problem instead of solving it. |

**Conclusion:** the limitation is structural, not a bug in the viewer. Unattended
remote desktop needs a native process on the target machine that (a) captures the
screen without a picker and (b) injects real OS input. That process is the
SwiftDesk **Native Agent**.

---

## 2. What was built

```
 Operator (browser / phone)                      Target machine
 ┌──────────────────────────┐                  ┌───────────────────────────┐
 │ SwiftDesk web app        │   WSS relay      │ SwiftDesk Native Agent    │
 │  • Stage viewport        │◄────────────────►│  • systemd / LaunchAgent  │
 │  • Fit / 1:1 / Fill      │  frames + input  │    / Scheduled Task       │
 │  • Zoom, monitors, HUD   │                  │  • mss screen capture     │
 │  • Touch / mouse / keys  │                  │  • PyAutoGUI input        │
 └──────────────────────────┘                  │  • PIN-protected          │
                                               └───────────────────────────┘
```

- **Agent** — [`agent/swiftdesk_agent.py`](agent/swiftdesk_agent.py) + per-OS installers.
  Runs as a boot-persistent service, reconnects forever, streams real frames and
  applies real clicks/keys.
- **Download Center** — new *Download Apps* section in the sidebar (and on the
  Home quick strip) for **Windows, macOS, Linux/Ubuntu, Android and iOS**.
  Pick the Desk ID / PIN, then copy the install command or download the installer.
  The scripts are generated live by the relay with your URL and credentials.
- **Remote desktop viewport** — the call-style rounded video card is gone. The
  session now opens a monitor window with device identity, connection type
  (`Installed agent` / `Browser share`), display switcher, Fit / 1:1 / Fill and
  zoom, and click mapping that accounts for letterboxing (clicks land exactly
  where you point, at any aspect ratio).
- **Browser-share safety net** — if you connect to a machine that has no agent,
  the viewer labels the session *Temporary browser screen-share* and shows a
  one-click "Install agent for 24/7 access" button.
- **Phone support** — installable PWA (manifest + icons + service worker) plus a
  touch-friendly viewport, so Android and iOS can act as the operator.

---

## 3. Install on the target machine

Open **Download Apps** in SwiftDesk, set *Desk ID* and *Access PIN*, then use the
matching card.

### Windows 10 / 11

```powershell
powershell -ExecutionPolicy Bypass -Command "iwr 'https://HOST/swiftdesk/api/agent/installer/windows?id=DESKID&pin=PIN' -OutFile $env:TEMP\sd.ps1; & $env:TEMP\sd.ps1"
```

Creates `%LOCALAPPDATA%\SwiftDesk\agent`, a Python venv, a hidden launcher and
the **"SwiftDesk Agent"** scheduled task that starts at every sign-in.

### macOS 12+ (Intel & Apple Silicon)

```bash
curl -fsSL "https://HOST/swiftdesk/api/agent/installer/macos?id=DESKID&pin=PIN" \
  -o ~/Desktop/Install-SwiftDesk-Agent.command && bash ~/Desktop/Install-SwiftDesk-Agent.command
```

Creates a LaunchAgent. Then allow **Screen Recording** and **Accessibility** for
the agent's Python binary (the installer opens the right settings pane).

### Ubuntu / Debian / Fedora / Arch / openSUSE

```bash
curl -fsSL "https://HOST/swiftdesk/api/agent/installer/linux?id=DESKID&pin=PIN" | sudo bash -s --
```

Installs dependencies, a venv, `/etc/swiftdesk/agent.json` and the
`swiftdesk-agent.service` systemd unit (enabled on boot).

### Android / iPhone

Open SwiftDesk on the phone → browser menu → **Install app / Add to Home
Screen**. The installed app can connect to any agent by Desk ID and drive it with
touch. Native APK / App Store builds are the next packaging step; functionality is
already available through the PWA.

---

## 4. Connect

1. Operator opens SwiftDesk (desktop or phone).
2. Enter the target **Desk ID** → the PIN prompt appears.
3. Relay verifies the scrypt-hashed PIN **before** streaming.
4. Agent auto-accepts (unattended) — nobody has to click anything on the target.
5. The monitor window shows the real desktop; mouse, touch, scroll and keyboard
   are active. Switch displays, choose Fit / 1:1 / Fill, zoom, record, transfer files.

If the PIN is wrong the relay returns `call-reject`, the session never starts and
an audit entry records the attempt.

---

## 5. Deployment notes

- No inbound ports, no router rule, no VPN: agents dial **out** to
  `wss://HOST/swiftdesk/ws`.
- Behind nginx/Apache, the existing `/swiftdesk/ws` proxy block already covers
  the agent (WebSocket upgrade). Nothing new to add.
- `PUBLIC_WS_URL` and `PUBLIC_HTTP_URL` environment variables override the URLs
  baked into installers when the relay is behind a tunnel/Cloudflare.
- Installer scripts are code, not binaries — they are auditable text and the
  server returns a SHA-256 for each one in `/api/agent/manifest`.

---

## 6. Honest boundaries

- Capturing the OS and injecting input requires OS permissions. macOS will always
  ask once for Screen Recording + Accessibility; Linux Wayland may restrict
  capture; Windows shows a SmartScreen prompt for the unsigned script.
- Store/Play distribution requires signed binaries and review. The PWA install
  path works today without waiting for that.
- Browsers cannot hide their own sharing bar when they are the host — that is why
  the agent exists. Browser sessions remain available as a quick, temporary
  fallback.


---

## 7. "Screen is blank / not visible" — what to check

The viewer now tells you *why* instead of showing a black rectangle:

| What you see | Meaning | Fix |
|---|---|---|
| **"Waiting for the remote screen…"** with a spinner | Session is connected, no pixels yet | Agent: wait 2–3 s for the first frame. Peer: the other side must click **Accept & Share My Screen** and pick **Entire Screen**. |
| **"No screen received"** after ~8 s | No frames arrived at all | Agent: is it still online (Download Apps → installed agents)? macOS Screen Recording? Linux X11? Peer: did they stop sharing / close the tab? |
| **"Waiting for … Connecting"** > 12 s with amber hint | The call never completed | Relay offline (top bar), agent exited, or WSS blocked by a firewall/proxy. |
| **Preview mode banner** | The app is embedded in a frame | Browsers deny `getDisplayMedia` inside an iframe. Use **Open in new tab** for a browser session, or connect to an installed agent (no capture API involved). |
| **"Test screen capture"** fails in Download Apps | Environment cannot capture | The message shows the exact error (`NotAllowedError`, missing `getDisplayMedia`, insecure context, …). |

Why the *agent* path is different: it never calls `getDisplayMedia`. The agent
captures the framebuffer with mss and pushes JPEG frames over WSS, so embedding,
autoplay policies, the picker and the sharing bar are all irrelevant. If the
agent is online and permitted, the picture appears.

Common agent-side causes of an empty/black picture:

1. **macOS** — Screen Recording permission not granted to the agent's Python
   binary (System Settings → Privacy & Security → Screen Recording), then restart
   the agent (`launchctl kickstart -k gui/$(id -u)/com.swiftdesk.agent`).
2. **Linux Wayland** — compositors block framebuffer capture; log in with X11.
3. **Locked/asleep display** — the OS renders a blank framebuffer; wake it.
4. **No display / headless server** — there is nothing to capture.
5. **Agent started as a system service without `DISPLAY`** — reinstall with the
   provided script (it sets `DISPLAY=:0` and runs as the desktop user).
