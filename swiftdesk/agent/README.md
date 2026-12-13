# SwiftDesk Native Agent (v2.0)

The agent turns a real machine into a SwiftDesk desk: **real screen capture +
real OS mouse/keyboard**, reachable by 9-digit Desk ID at any time — no browser
tab, no `getDisplayMedia` picker, no "sharing this tab" bar.

| Platform | Installer | Auto-start | Notes |
|---|---|---|---|
| Windows 10/11 | `install-windows.ps1` | Scheduled Task at sign-in | runs hidden through `wscript`, needs Python 3 (installer can fetch it) |
| macOS 12+ | `install-macos.command` | LaunchAgent at login | requires Screen Recording + Accessibility permission |
| Ubuntu / Debian / Fedora / RHEL / Arch / openSUSE | `install-linux.sh` | systemd service on boot | installs Python + a venv automatically |

The download center (`/swiftdesk` → **Download Apps**) generates these scripts
with your relay URL, Desk ID, PIN and alias already filled in.

## One-line install

```bash
# Linux (Ubuntu/Debian/Fedora/Arch)
curl -fsSL "https://YOUR-HOST/swiftdesk/api/agent/installer/linux?id=123456789&pin=4321" | sudo bash -s --

# macOS
curl -fsSL "https://YOUR-HOST/swiftdesk/api/agent/installer/macos?id=123456789&pin=4321" \
  -o ~/Desktop/Install-SwiftDesk-Agent.command && bash ~/Desktop/Install-SwiftDesk-Agent.command

# Windows (PowerShell)
iwr "https://YOUR-HOST/swiftdesk/api/agent/installer/windows?id=123456789&pin=4321" -OutFile $env:TEMP\sd.ps1; & $env:TEMP\sd.ps1
```

## Manual / portable run

```bash
python3 -m pip install -r requirements.txt   # websockets mss pillow pyautogui pyperclip
python3 swiftdesk_agent.py --server wss://YOUR-HOST/swiftdesk/ws --pin 4321
```

Useful flags:

```
--server URL      relay WebSocket URL (or SWIFTDESK_SERVER env)
--id 123456789    fixed Desk ID (otherwise generated and saved)
--pin 4321        unattended access PIN
--alias office@sd friendly alias shown to operators
--fps / --quality 5-60 FPS, JPEG 30-92
--monitor N       default display
--no-privacy      disable the remote privacy curtain
--insecure        accept a self-signed TLS certificate
--print-id        print the stored Desk ID and exit
```

Configuration is stored per-user (`%APPDATA%\SwiftDesk\agent.json`,
`~/Library/Application Support/SwiftDesk/agent.json`, `~/.config/swiftdesk/agent.json`,
or `/etc/swiftdesk/agent.json` for the Linux service).

## What the operator gets

- Real desktop frames from **mss** (multi-monitor switch, adaptive JPEG quality)
  with the true OS cursor composited in, so the pointer is always visible.
- **PyAutoGUI** input: click, drag, double-click, wheel, modifier combos,
  function keys, typing — not just "viewing a video".
- Privacy curtain (local fullscreen blackout, ESC / Ctrl+Alt+P to release).
- Clipboard push, remote lock, reboot (where the OS allows it).
- Session survives sleep/network loss: the agent reconnects with backoff.

## Permissions

**macOS** — System Settings → Privacy & Security:

1. *Screen Recording* → enable the Python binary used by the LaunchAgent
   (`~/Library/Application Support/SwiftDesk/agent/venv/bin/python`).
2. *Accessibility* → enable the same entry (remote input).

**Linux** — the service runs as your desktop user with `DISPLAY=:0`. If you use
Wayland, screen capture/input may be restricted by the compositor; log in with
an X11 session (or allow the compositor's remote-desktop portal) for full
control.

**Windows** — nothing extra for outbound capture. If the machine is on battery,
the scheduled task is allowed to run on battery by the installer.

## Security model

- The agent connects **outbound** over WSS to the relay; nothing listens inbound.
- The PIN is hashed (scrypt) on the relay; a wrong PIN is rejected before the
  screen stream starts, and every attempt is written to the audit log.
- Remove the PIN (`--pin ''`) only if you intentionally want open access.
- Uninstall: `install-linux.sh --uninstall`, `install-macos.command --uninstall`,
  `install-windows.ps1 -Uninstall`.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Agent prints "Missing dependencies" | `python3 -m pip install -r requirements.txt` (Linux also `python3-tk`) |
| Stays offline in the dashboard | Check relay URL, corporate proxy/TLS; try `--insecure` behind a self-signed cert |
| Connects but screen is black (macOS) | Grant Screen Recording, then restart the agent |
| Clicks land but nothing happens (macOS) | Grant Accessibility |
| Black frame on Linux/Wayland | Use an X11 session or enable the remote-desktop portal |
| Service fails on Ubuntu | `sudo journalctl -u swiftdesk-agent -n 80 --no-pager` |
