export function generatePythonAgent(wsUrl) {
  return `#!/usr/bin/env python3
"""
SwiftDesk Native Companion Agent v1.0
-------------------------------------
Enables TRUE OS-level ultra-fast remote mouse/keyboard control, unattended
background access, multi-monitor switching, and privacy blackout curtain on
Windows, macOS, and Linux — connecting straight into your SwiftDesk web dashboard.

Quick Start:
  1. pip install websockets mss pillow pyautogui
  2. python swiftdesk_agent.py --server "${wsUrl}" --password "your-secret-pin"
  3. Open SwiftDesk in any browser and enter the 9-digit Desk ID printed below!

Emergency Privacy Exit: Press Ctrl+Alt+P or ESC inside the blackout window.
"""

import argparse
import asyncio
import base64
import io
import json
import os
import platform
import random
import socket
import sys
import threading
import time

try:
    import websockets
    import mss
    from PIL import Image
    import pyautogui
except ImportError as exc:
    print(f"[SwiftDesk Agent] Missing dependency: {exc}")
    print("Install all required packages with:")
    print("  pip install websockets mss pillow pyautogui")
    sys.exit(1)

pyautogui.FAILSAFE = False
pyautogui.PAUSE = 0

KEY_MAP = {
    "Enter": "enter",
    "Backspace": "backspace",
    "Tab": "tab",
    "Escape": "esc",
    "Delete": "delete",
    "ArrowUp": "up",
    "ArrowDown": "down",
    "ArrowLeft": "left",
    "ArrowRight": "right",
    "Home": "home",
    "End": "end",
    "PageUp": "pageup",
    "PageDown": "pagedown",
    " ": "space",
    "Control": "ctrl",
    "ControlLeft": "ctrl",
    "ControlRight": "ctrl",
    "Shift": "shift",
    "ShiftLeft": "shift",
    "ShiftRight": "shift",
    "Alt": "alt",
    "AltLeft": "alt",
    "AltRight": "alt",
    "Meta": "win" if platform.system() == "Windows" else "command",
    "OS": "win" if platform.system() == "Windows" else "command",
    "CapsLock": "capslock",
    "NumLock": "numlock",
    "ScrollLock": "scrolllock",
    "PrintScreen": "printscreen",
    "Pause": "pause",
    "Insert": "insert",
}
for _i in range(1, 25):
    KEY_MAP[f"F{_i}"] = f"f{_i}"

PUNCTUATION = {"+": "plus", "-": "minus", "*": "multiply", "/": "divide", ".": "decimal"}
MODIFIERS = {"ctrl", "shift", "alt", "win", "command"}
_held_keys = set()


class PrivacyOverlay:
    """Optional local blackout curtain window using tkinter."""

    def __init__(self):
        self._active = False
        self._root = None
        self._thread = None

    def set_active(self, enabled: bool, message: str = ""):
        if enabled == self._active:
            return
        self._active = enabled
        if enabled:
            self._thread = threading.Thread(
                target=self._run_overlay,
                args=(message or "SwiftDesk Privacy Mode Active — Press ESC to unlock",),
                daemon=True,
            )
            self._thread.start()
        else:
            self._close()

    def _run_overlay(self, message: str):
        try:
            import tkinter as tk

            root = tk.Tk()
            self._root = root
            root.attributes("-fullscreen", True)
            root.attributes("-topmost", True)
            root.configure(bg="#06080c", cursor="none")
            lbl = tk.Label(
                root,
                text=f"SWIFTDESK PRIVACY SHIELD\\n\\n{message}",
                fg="#94a3b8",
                bg="#06080c",
                font=("Helvetica", 18, "bold"),
            )
            lbl.pack(expand=True)
            root.bind("<Escape>", lambda _e: self.set_active(False))
            root.bind("<Control-Alt-p>", lambda _e: self.set_active(False))
            root.mainloop()
        except Exception as err:
            print(f"[Privacy] Could not launch GUI curtain: {err}")
            self._active = False

    def _close(self):
        if self._root is not None:
            try:
                self._root.after(0, self._root.destroy)
            except Exception:
                pass
            self._root = None


def load_or_create_desk_id(explicit_id: str | None) -> str:
    if explicit_id:
        return "".join(ch for ch in explicit_id if ch.isdigit())[:9].zfill(9)
    cfg_path = os.path.join(os.path.expanduser("~"), ".swiftdesk_agent_id")
    if os.path.exists(cfg_path):
        saved = open(cfg_path, "r", encoding="utf-8").read().strip()
        if len(saved) == 9 and saved.isdigit():
            return saved
    new_id = str(random.randint(100000000, 999999999))
    try:
        with open(cfg_path, "w", encoding="utf-8") as f:
            f.write(new_id)
    except Exception:
        pass
    return new_id


def format_id(desk_id: str) -> str:
    return f"{desk_id[:3]} {desk_id[3:6]} {desk_id[6:9]}"


async def run_agent(args):
    desk_id = load_or_create_desk_id(args.id)
    hostname = socket.gethostname()
    alias = args.alias or f"{hostname.lower().replace(' ', '-')}@sd"
    os_name = platform.system().lower()
    os_label = f"{platform.system()} {platform.release()}"
    privacy = PrivacyOverlay()

    print("=" * 60)
    print("  SwiftDesk Native Companion Agent v1.0")
    print("=" * 60)
    print(f"  Desk ID   : {format_id(desk_id)} ({desk_id})")
    print(f"  Alias     : {alias}")
    print(f"  OS        : {os_label}")
    print(f"  Relay WSS : {args.server}")
    print(f"  Unattended: {'ENABLED (Password Protected)' if args.password else 'OPEN (Auto-Accept)'}")
    print(f"  Stream    : {args.fps} FPS @ JPEG quality {args.quality}")
    print("=" * 60)

    while True:
        active_peer = {"id": None, "monitor": args.monitor, "quality": args.quality, "fps": args.fps}
        stop_stream = asyncio.Event()

        try:
            async with websockets.connect(args.server, max_size=12 * 1024 * 1024, ping_interval=20) as ws:
                await ws.send(json.dumps({
                    "type": "register",
                    "deskId": desk_id,
                    "alias": alias,
                    "name": hostname,
                    "os": "macos" if os_name == "darwin" else ("windows" if "win" in os_name else "linux"),
                    "osLabel": os_label,
                    "role": "agent",
                    "unattendedPassword": args.password or "",
                    "monitors": len(mss.mss().monitors) - 1,
                }))
                print(f"[Connected] Registered online as {format_id(desk_id)}. Waiting for browser controller...")

                async def capture_loop():
                    with mss.mss() as sct:
                        while not stop_stream.is_set():
                            peer_id = active_peer["id"]
                            if not peer_id:
                                await asyncio.sleep(0.15)
                                continue
                            t0 = time.perf_counter()
                            mon_idx = max(1, min(active_peer["monitor"], len(sct.monitors) - 1))
                            mon = sct.monitors[mon_idx]
                            shot = sct.grab(mon)
                            img = Image.frombytes("RGB", shot.size, shot.bgra, "raw", "BGRX")

                            # Scale down smoothly for ultra-fast streaming
                            max_w = 1280 if active_peer["quality"] < 75 else 1600
                            if img.width > max_w:
                                ratio = max_w / img.width
                                img = img.resize((max_w, int(img.height * ratio)), Image.Resampling.BILINEAR)

                            buf = io.BytesIO()
                            img.save(buf, format="JPEG", quality=active_peer["quality"], optimize=False)
                            b64 = base64.b64encode(buf.getvalue()).decode("ascii")

                            await ws.send(json.dumps({
                                "type": "agent-frame",
                                "to": peer_id,
                                "width": mon["width"],
                                "height": mon["height"],
                                "monitor": mon_idx,
                                "totalMonitors": len(sct.monitors) - 1,
                                "data": b64,
                            }))

                            elapsed = time.perf_counter() - t0
                            interval = 1.0 / max(5, min(30, active_peer["fps"]))
                            await asyncio.sleep(max(0.005, interval - elapsed))

                stream_task = asyncio.create_task(capture_loop())

                try:
                    async for raw in ws:
                        msg = json.loads(raw)
                        mtype = msg.get("type")

                        if mtype == "incoming-call":
                            caller = msg.get("from")
                            authorized = msg.get("unattendedAuthorized", False)
                            if args.password and not authorized:
                                await ws.send(json.dumps({
                                    "type": "call-reject",
                                    "to": caller,
                                    "reason": "password_required",
                                }))
                                print(f"[Auth] Rejected {caller} — password required.")
                            else:
                                active_peer["id"] = caller
                                await ws.send(json.dumps({
                                    "type": "call-accept",
                                    "to": caller,
                                    "mode": "agent",
                                    "monitors": len(mss.mss().monitors) - 1,
                                    "permissions": {
                                        "audio": True,
                                        "keyboardMouse": True,
                                        "clipboard": True,
                                        "fileManager": True,
                                        "privacyMode": True,
                                        "recordSession": True,
                                        "lockOnEnd": True,
                                        "blockUserInput": True,
                                        "whiteboard": True,
                                    },
                                }))
                                print(f"[Session] Connected to controller {caller}")

                        elif mtype == "call-end":
                            if msg.get("from") == active_peer["id"]:
                                print(f"[Session] Controller {active_peer['id']} disconnected.")
                                active_peer["id"] = None
                                for _hk in list(_held_keys):
                                    try: pyautogui.keyUp(_hk)
                                    except Exception: pass
                                    _held_keys.discard(_hk)
                                privacy.set_active(False)

                        elif mtype == "clipboard-sync" and msg.get("from") == active_peer["id"]:
                            _txt = msg.get("text", "") or ""
                            if _txt:
                                try:
                                    import subprocess as _sp
                                    if platform.system() == "Darwin":
                                        _sp.run(["pbcopy"], input=_txt.encode(), check=False)
                                    elif platform.system() == "Windows":
                                        _sp.run(["clip"], input=_txt.encode(), check=False)
                                    else:
                                        _sp.run(["xclip", "-selection", "clipboard"], input=_txt.encode(), check=False)
                                except Exception:
                                    pyautogui.write(_txt, interval=0.002)

                        elif mtype == "remote-input" and msg.get("from") == active_peer["id"]:
                            payload = msg.get("payload", {})
                            action = payload.get("action")
                            with mss.mss() as sct:
                                mon_idx = max(1, min(active_peer["monitor"], len(sct.monitors) - 1))
                                mon = sct.monitors[mon_idx]
                            nx = float(payload.get("x", 0))
                            ny = float(payload.get("y", 0))
                            px = int(mon["left"] + nx * mon["width"])
                            py = int(mon["top"] + ny * mon["height"])

                            try:
                                if action == "move":
                                    pyautogui.moveTo(px, py, _pause=False)
                                elif action == "mousedown":
                                    btn = "right" if payload.get("button") == 2 else ("middle" if payload.get("button") == 1 else "left")
                                    pyautogui.mouseDown(px, py, button=btn, _pause=False)
                                elif action == "mouseup":
                                    btn = "right" if payload.get("button") == 2 else ("middle" if payload.get("button") == 1 else "left")
                                    pyautogui.mouseUp(px, py, button=btn, _pause=False)
                                elif action == "wheel":
                                    if payload.get("deltaX"):
                                        pyautogui.hscroll(int(-float(payload.get("deltaX", 0)) / 120))
                                    if payload.get("deltaY"):
                                        pyautogui.scroll(int(-float(payload.get("deltaY", 0)) / 120))
                                elif action in ("keydown", "keyup"):
                                    key = payload.get("key", "") or ""
                                    mapped = KEY_MAP.get(key) or PUNCTUATION.get(key) or (key if len(key) == 1 else None)
                                    if mapped in MODIFIERS:
                                        if action == "keydown":
                                            if mapped not in _held_keys:
                                                pyautogui.keyDown(mapped)
                                                _held_keys.add(mapped)
                                        elif mapped in _held_keys:
                                            pyautogui.keyUp(mapped)
                                            _held_keys.discard(mapped)
                                    elif action == "keydown" and not payload.get("repeat"):
                                        mods = []
                                        if payload.get("ctrlKey"): mods.append("ctrl")
                                        if payload.get("altKey"): mods.append("alt")
                                        if payload.get("shiftKey"): mods.append("shift")
                                        if payload.get("metaKey"): mods.append("win" if platform.system() == "Windows" else "command")
                                        if mods and mapped:
                                            for _m in mods: pyautogui.keyDown(_m)
                                            pyautogui.press(mapped)
                                            for _m in reversed(mods): pyautogui.keyUp(_m)
                                        elif len(key) == 1:
                                            pyautogui.write(key)
                                        elif mapped:
                                            pyautogui.press(mapped)
                                elif action == "text":
                                    pyautogui.write(str(payload.get("text", "")), interval=0.002)
                            except Exception as inp_err:
                                print(f"[Input warning] {inp_err}")

                        elif mtype == "switch-monitor" and msg.get("from") == active_peer["id"]:
                            active_peer["monitor"] = int(msg.get("monitor", 1))
                            print(f"[Display] Switched to monitor {active_peer['monitor']}")

                        elif mtype == "quality-change" and msg.get("from") == active_peer["id"]:
                            mode = msg.get("mode", "balanced")
                            if mode == "ultra_fast":
                                active_peer["quality"], active_peer["fps"] = 45, 24
                            elif mode == "best_quality":
                                active_peer["quality"], active_peer["fps"] = 85, 18
                            else:
                                active_peer["quality"], active_peer["fps"] = 65, 20

                        elif mtype == "privacy-toggle" and msg.get("from") == active_peer["id"]:
                            if args.allow_privacy:
                                privacy.set_active(bool(msg.get("enabled")), msg.get("message", ""))
                                print(f"[Privacy] Curtain {'ENABLED' if msg.get('enabled') else 'DISABLED'}")

                        elif mtype == "ping":
                            await ws.send(json.dumps({"type": "pong", "ts": msg.get("ts")}))
                finally:
                    stop_stream.set()
                    stream_task.cancel()
                    privacy.set_active(False)

        except Exception as err:
            print(f"[Relay] Disconnected ({err}). Reconnecting in 3s...")
            await asyncio.sleep(3)


def main():
    parser = argparse.ArgumentParser(description="SwiftDesk Native Companion Agent")
    parser.add_argument("--server", default="${wsUrl}", help="SwiftDesk WebSocket relay URL")
    parser.add_argument("--id", default=None, help="Optional custom 9-digit Desk ID")
    parser.add_argument("--alias", default=None, help="Optional alias e.g. mypc@sd")
    parser.add_argument("--password", default="", help="Unattended access password/PIN")
    parser.add_argument("--fps", type=int, default=18, help="Target capture FPS (5-30)")
    parser.add_argument("--quality", type=int, default=62, help="JPEG quality (30-95)")
    parser.add_argument("--monitor", type=int, default=1, help="Default monitor index (1-based)")
    parser.add_argument("--allow-privacy", action="store_true", default=True, help="Allow remote Privacy blackout curtain")
    args = parser.parse_args()

    try:
        asyncio.run(run_agent(args))
    except KeyboardInterrupt:
        print("\\n[SwiftDesk Agent] Stopped by user.")


if __name__ == "__main__":
    main()
`;
}

export const AGENT_REQUIREMENTS = `websockets>=12.0
mss>=9.0.1
pillow>=10.0.0
pyautogui>=0.9.54
`;
