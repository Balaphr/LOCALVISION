#!/usr/bin/env python3
"""
SwiftDesk Native Unattended Agent  ·  v2.0
==========================================
Install once on Windows / macOS / Ubuntu (or any Linux), then connect to that
machine any time from any browser — no browser tab, no screen-share picker and
no "call" style mirroring.

What it does
------------
* Runs as a background service (systemd / LaunchAgent / Scheduled Task) and
  reconnects automatically after reboot, network loss or sleep.
* Gives the operator the REAL desktop: mss screen capture of the selected
  monitor plus OS-level mouse & keyboard control through PyAutoGUI.
* Unattended access is protected by the 9-digit Desk ID + your PIN.
* Privacy curtain, multi-monitor switching, quality/FPS control, clipboard
  paste and remote lock/reboot actions are supported.

Quick start (manual, no installer)
----------------------------------
    pip install -r requirements.txt
    python swiftdesk_agent.py --server wss://balasoftware.in/swiftdesk/ws --pin 1234

The installer scripts in this folder do all of the above plus auto-start:
    install-linux.sh    /  install-macos.command  /  install-windows.ps1
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import io
import json
import os
import platform
import random
import socket
import ssl
import sys
import threading
import time
from pathlib import Path

VERSION = "2.0.0"
APP_DIR_NAME = "SwiftDesk"

# ---------------------------------------------------------------------------
# Optional dependencies (a clear error beats a stack trace)
# ---------------------------------------------------------------------------
MISSING = []
try:
    import websockets
except Exception:  # pragma: no cover
    websockets = None
    MISSING.append("websockets")

try:
    import mss
    from PIL import Image
except Exception:  # pragma: no cover
    mss = None
    Image = None
    MISSING.append("mss pillow")

try:
    import pyautogui

    pyautogui.FAILSAFE = False
    pyautogui.PAUSE = 0
except Exception:  # pragma: no cover
    pyautogui = None

# Capture needs websockets + mss + pillow. Input needs pyautogui (and, on Linux,
# a real X11 display plus python3-tk). Without pyautogui the agent still streams
# the desktop in view-only mode instead of refusing to start — a headless server
# or a missing Tk must never make the machine unreachable.
INPUT_ENABLED = pyautogui is not None


def dependency_error() -> str:
    return (
        f"[SwiftDesk Agent] Missing dependencies: {', '.join(MISSING)}\n"
        "  python3 -m pip install -r requirements.txt\n"
        "  (on Linux also install python3-tk for the privacy curtain)"
    )


def new_mss():
    """mss >= 10 renamed mss.mss() to mss.MSS(); support both silently."""
    factory = getattr(mss, "MSS", None) or getattr(mss, "mss", None)
    return factory()


# ---------------------------------------------------------------------------
# Small helpers
# ---------------------------------------------------------------------------
def log(message: str) -> None:
    stamp = time.strftime("%Y-%m-%d %H:%M:%S")
    print(f"{stamp}  {message}", flush=True)


def config_dir() -> Path:
    """Per-user (or system) config folder for every OS."""
    home = Path.home()
    if platform.system() == "Windows":
        base = os.environ.get("APPDATA") or str(home / "AppData" / "Roaming")
        return Path(base) / APP_DIR_NAME
    if platform.system() == "Darwin":
        return home / "Library" / "Application Support" / APP_DIR_NAME
    if os.geteuid() == 0:
        return Path("/etc/swiftdesk")
    return Path(os.environ.get("XDG_CONFIG_HOME") or (home / ".config")) / "swiftdesk"


def config_path() -> Path:
    return config_dir() / "agent.json"


def load_config() -> dict:
    try:
        with open(config_path(), "r", encoding="utf-8") as fh:
            data = json.load(fh)
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def save_config(cfg: dict) -> None:
    try:
        config_dir().mkdir(parents=True, exist_ok=True)
        path = config_path()
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(cfg, fh, indent=2)
        try:
            os.chmod(path, 0o600)
        except Exception:
            pass
    except Exception as exc:  # pragma: no cover
        log(f"[Config] Could not save settings: {exc}")


def digits_id(value: str | None) -> str:
    raw = "".join(ch for ch in str(value or "") if ch.isdigit())
    if not raw:
        return ""
    return raw[-9:].zfill(9)


def load_or_create_desk_id(explicit: str | None, cfg: dict) -> str:
    for candidate in (explicit, os.environ.get("SWIFTDESK_ID"), cfg.get("deskId")):
        clean = digits_id(candidate)
        if clean:
            return clean
    return str(random.randint(100000000, 999999999))


def format_id(desk_id: str) -> str:
    return f"{desk_id[:3]} {desk_id[3:6]} {desk_id[6:9]}" if len(desk_id) == 9 else desk_id


def os_family() -> str:
    system = platform.system().lower()
    if system == "darwin":
        return "macos"
    if "win" in system:
        return "windows"
    return "linux"


# ---------------------------------------------------------------------------
# Keyboard mapping: browser KeyboardEvent.key -> PyAutoGUI key
# ---------------------------------------------------------------------------
SPECIAL_KEYS = {
    "Enter": "enter",
    "Backspace": "backspace",
    "Tab": "tab",
    "Escape": "esc",
    "Esc": "esc",
    "Delete": "delete",
    "Insert": "insert",
    "ArrowUp": "up",
    "ArrowDown": "down",
    "ArrowLeft": "left",
    "ArrowRight": "right",
    "Home": "home",
    "End": "end",
    "PageUp": "pageup",
    "PageDown": "pagedown",
    " ": "space",
    "Spacebar": "space",
    "ContextMenu": "apps",
    "PrintScreen": "printscreen",
    "ScrollLock": "scrolllock",
    "Pause": "pause",
    "CapsLock": "capslock",
    "NumLock": "numlock",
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
}
for _i in range(1, 25):
    SPECIAL_KEYS[f"F{_i}"] = f"f{_i}"

PUNCTUATION = {
    "+": "plus",
    "-": "minus",
    "*": "multiply",
    "/": "divide",
    ".": "decimal",
    ",": ",",
    ";": ";",
    "=": "=",
    "[": "[",
    "]": "]",
    "\\": "\\",
    "'": "'",
    "`": "`",
}

MODIFIERS = {"ctrl", "shift", "alt", "win", "command"}


class InputController:
    """Translates normalised operator events into real OS input."""

    def __init__(self) -> None:
        self._held: set[str] = set()
        self._lock = threading.Lock()

    # -- pointer ---------------------------------------------------------
    def pointer(self, action: str, monitor: dict, payload: dict) -> None:
        nx = float(payload.get("x", 0.0) or 0.0)
        ny = float(payload.get("y", 0.0) or 0.0)
        nx = min(1.0, max(0.0, nx))
        ny = min(1.0, max(0.0, ny))
        px = int(monitor["left"] + nx * monitor["width"])
        py = int(monitor["top"] + ny * monitor["height"])
        button = {0: "left", 1: "middle", 2: "right"}.get(int(payload.get("button", 0) or 0), "left")

        if pyautogui is None:
            return
        with self._lock:
            try:
                if action == "move":
                    pyautogui.moveTo(px, py, _pause=False)
                elif action == "mousedown":
                    pyautogui.mouseDown(px, py, button=button, _pause=False)
                elif action == "mouseup":
                    pyautogui.mouseUp(px, py, button=button, _pause=False)
                elif action == "dblclick":
                    pyautogui.doubleClick(px, py, button=button, _pause=False)
                elif action == "wheel":
                    if payload.get("deltaX"):
                        pyautogui.hscroll(int(-float(payload.get("deltaX", 0)) / 120))
                    if payload.get("deltaY"):
                        pyautogui.scroll(int(-float(payload.get("deltaY", 0)) / 120))
            except Exception as exc:  # pragma: no cover
                log(f"[Input] pointer {action} failed: {exc}")

    # -- keyboard --------------------------------------------------------
    def key(self, action: str, payload: dict) -> None:
        key = str(payload.get("key", ""))
        if not key or pyautogui is None:
            return
        mapped = SPECIAL_KEYS.get(key)
        if mapped is None and len(key) == 1:
            mapped = PUNCTUATION.get(key, key)
        if mapped is None:
            return

        mods = []
        if payload.get("ctrlKey"):
            mods.append("ctrl")
        if payload.get("altKey"):
            mods.append("alt")
        if payload.get("shiftKey") and mapped not in MODIFIERS:
            mods.append("shift")
        if payload.get("metaKey"):
            mods.append("win" if platform.system() == "Windows" else "command")

        with self._lock:
            try:
                if mapped in MODIFIERS:
                    if action == "keydown":
                        if mapped not in self._held:
                            pyautogui.keyDown(mapped)
                            self._held.add(mapped)
                    else:
                        if mapped in self._held:
                            pyautogui.keyUp(mapped)
                            self._held.discard(mapped)
                    return

                if action == "keyup":
                    # Single-shot "press()" model — nothing to release.
                    return
                if payload.get("repeat"):
                    return

                if action == "keydown" and (mods or mapped in ("enter", "tab", "esc", "backspace")):
                    for mod in mods:
                        pyautogui.keyDown(mod)
                    pyautogui.press(mapped)
                    for mod in reversed(mods):
                        pyautogui.keyUp(mod)
                elif len(key) == 1:
                    # Plain typing, respects shift automatically.
                    pyautogui.write(key)
                else:
                    pyautogui.press(mapped)
            except Exception as exc:  # pragma: no cover
                log(f"[Input] key {key} failed: {exc}")

    def type_text(self, text: str) -> None:
        if pyautogui is None:
            return
        with self._lock:
            try:
                pyautogui.write(text, interval=0.002)
            except Exception:
                try:
                    pyautogui.typewrite(text, interval=0.002)
                except Exception as exc:  # pragma: no cover
                    log(f"[Input] type failed: {exc}")

    def release_all(self) -> None:
        if pyautogui is None:
            self._held.clear()
            return
        with self._lock:
            for mod in list(self._held):
                try:
                    pyautogui.keyUp(mod)
                except Exception:
                    pass
                self._held.discard(mod)


# ---------------------------------------------------------------------------
# Privacy curtain (local blackout on the remote monitor)
# ---------------------------------------------------------------------------
class PrivacyCurtain:
    def __init__(self) -> None:
        self._root = None
        self._active = False
        self._thread: threading.Thread | None = None

    @property
    def active(self) -> bool:
        return self._active

    def set(self, enabled: bool, message: str = "") -> None:
        if enabled == self._active:
            return
        self._active = enabled
        if enabled:
            self._thread = threading.Thread(target=self._run, args=(message,), daemon=True)
            self._thread.start()
        else:
            self._close()

    def _run(self, message: str) -> None:
        try:
            import tkinter as tk

            root = tk.Tk()
            self._root = root
            root.attributes("-fullscreen", True)
            root.attributes("-topmost", True)
            root.configure(bg="#05070b", cursor="none")
            tk.Label(
                root,
                text="SWIFTDESK PRIVACY SHIELD\n\n" + (message or "Press ESC on the remote machine to unlock"),
                fg="#8fa0b8",
                bg="#05070b",
                font=("Helvetica", 18, "bold"),
                justify="center",
            ).pack(expand=True)
            root.bind("<Escape>", lambda _e: self.set(False))
            root.bind("<Control-Alt-p>", lambda _e: self.set(False))
            root.mainloop()
        except Exception as exc:  # pragma: no cover
            log(f"[Privacy] GUI curtain unavailable: {exc}")
            self._active = False

    def _close(self) -> None:
        if self._root is not None:
            try:
                self._root.after(0, self._root.destroy)
            except Exception:
                pass
            self._root = None


# ---------------------------------------------------------------------------
# Clipboard (best effort, never fatal)
# ---------------------------------------------------------------------------
def set_local_clipboard(text: str) -> bool:
    if not text:
        return False
    try:
        import pyperclip  # type: ignore

        pyperclip.copy(text)
        return True
    except Exception:
        pass
    try:
        import tkinter as tk

        root = tk.Tk()
        root.withdraw()
        root.clipboard_clear()
        root.clipboard_append(text)
        root.update()
        root.destroy()
        return True
    except Exception:
        return False


def get_local_clipboard() -> str:
    try:
        import pyperclip  # type: ignore

        return pyperclip.paste() or ""
    except Exception:
        pass
    try:
        import tkinter as tk

        root = tk.Tk()
        root.withdraw()
        value = root.clipboard_get()
        root.destroy()
        return value or ""
    except Exception:
        return ""


# ---------------------------------------------------------------------------
# Remote system actions
# ---------------------------------------------------------------------------
def run_action(action: str) -> str:
    system = platform.system()
    try:
        if action == "lock":
            if system == "Windows":
                os.system("rundll32.exe user32.dll,LockWorkStation")
            elif system == "Darwin":
                os.system(
                    "/System/Library/CoreServices/Menu\\ Extras/User.menu/Contents/Resources/CGSession -suspend"
                )
            else:
                for cmd in (
                    "loginctl lock-session",
                    "xdg-screensaver lock",
                    "gnome-screensaver-command -l",
                    "dm-tool lock",
                ):
                    if os.system(cmd) == 0:
                        break
            return "screen locked"
        if action == "reboot":
            if system == "Windows":
                os.system("shutdown /r /t 3")
            else:
                os.system("shutdown -r +1 2>/dev/null || systemctl reboot 2>/dev/null")
            return "reboot scheduled"
        if action == "ctrl_alt_del":
            if system == "Windows":
                # Windows blocks synthetic SAS from user mode; open the secure
                # screen helper where available instead of pretending.
                return "not supported by Windows security model"
            return "not supported on this OS"
    except Exception as exc:  # pragma: no cover
        return f"failed: {exc}"
    return f"unknown action {action}"


def draw_cursor(img, monitor: dict) -> None:
    """Composite the real OS cursor into the frame.

    mss captures the framebuffer only, so without this the operator would see
    the remote desktop but no pointer at all. The arrow is drawn at the true
    global cursor position, scaled to the (possibly downscaled) frame.
    """
    try:
        from PIL import ImageDraw

        if pyautogui is None:
            return
        point = pyautogui.position()
        px = int(point.x) - int(monitor["left"])
        py = int(point.y) - int(monitor["top"])
        if not (0 <= px < monitor["width"] and 0 <= py < monitor["height"]):
            return
        sx = img.width / float(max(1, monitor["width"]))
        sy = img.height / float(max(1, monitor["height"]))
        cx, cy = px * sx, py * sy

        size = max(10.0, 16.0 * sx)
        arrow = [
            (cx, cy),
            (cx, cy + size),
            (cx + size * 0.28, cy + size * 0.74),
            (cx + size * 0.46, cy + size * 1.08),
            (cx + size * 0.62, cy + size * 1.0),
            (cx + size * 0.44, cy + size * 0.66),
            (cx + size * 0.74, cy + size * 0.64),
        ]
        draw = ImageDraw.Draw(img)
        draw.polygon(arrow, fill=(255, 255, 255), outline=(0, 0, 0))
        draw.line(arrow + [arrow[0]], fill=(0, 0, 0), width=1)
    except Exception:
        # A missing cursor must never break streaming.
        return


# ---------------------------------------------------------------------------
# Agent
# ---------------------------------------------------------------------------
class SwiftDeskAgent:
    def __init__(self, args: argparse.Namespace) -> None:
        cfg = load_config()
        self.cfg = cfg
        self.server = args.server or os.environ.get("SWIFTDESK_SERVER") or cfg.get("server") or ""
        self.desk_id = load_or_create_desk_id(args.id, cfg)
        self.pin = args.pin if args.pin is not None else (os.environ.get("SWIFTDESK_PIN") or cfg.get("pin") or "")
        self.alias = args.alias or cfg.get("alias") or ""
        self.fps = int(args.fps or cfg.get("fps") or 20)
        self.quality = int(args.quality or cfg.get("quality") or 65)
        self.monitor = int(args.monitor or cfg.get("monitor") or 1)
        self.allow_privacy = bool(args.allow_privacy)
        self.insecure = bool(args.insecure or cfg.get("insecure"))

        if not self.server:
            print("[SwiftDesk Agent] No relay URL. Pass --server wss://host/swiftdesk/ws")
            sys.exit(2)

        self.input = InputController()
        self.privacy = PrivacyCurtain()
        self.active_peer: str | None = None
        self.stop_stream = asyncio.Event()
        # Last known geometry, refreshed by the capture loop. Creating an mss
        # instance per pointer event would add ~10ms of latency to every click.
        self.last_monitor: dict | None = None
        self.monitor_index = self.monitor
        self.total_monitors = 1
        self._capture_warned = False

        save_config(
            {
                **cfg,
                "server": self.server,
                "deskId": self.desk_id,
                "pin": self.pin,
                "alias": self.alias,
                "fps": self.fps,
                "quality": self.quality,
                "monitor": self.monitor,
                "insecure": self.insecure,
            }
        )

    # -- capture ---------------------------------------------------------
    def monitor_rect(self) -> tuple[dict, int, int]:
        """Geometry of the selected monitor.

        Never raises: a headless server, a Wayland session or a locked display
        has no framebuffer, and dropping the relay connection in that case would
        make the machine look offline instead of "connected, no picture".
        """
        try:
            with new_mss() as sct:
                total = max(1, len(sct.monitors) - 1)
                index = max(1, min(self.monitor, total))
                return dict(sct.monitors[index]), index, total
        except Exception as exc:
            if not self._capture_warned:
                self._capture_warned = True
                log(f"[Capture] no framebuffer available ({exc}) — staying online, view will be blank")
            return (
                {"left": 0, "top": 0, "width": 1920, "height": 1080},
                max(1, self.monitor),
                1,
            )

    async def capture_loop(self, ws) -> None:
        frame_interval = 1.0 / max(5, min(60, self.fps))
        try:
            sct = new_mss()
        except Exception as exc:  # pragma: no cover
            log(f"[Capture] screen backend unavailable: {exc}")
            return
        try:
            while not self.stop_stream.is_set():
                peer = self.active_peer
                if not peer:
                    await asyncio.sleep(0.12)
                    continue
                started = time.perf_counter()
                try:
                    total = max(1, len(sct.monitors) - 1)
                    index = max(1, min(self.monitor, total))
                    mon = dict(sct.monitors[index])
                    self.last_monitor = mon
                    self.monitor_index = index
                    self.total_monitors = total
                    shot = sct.grab(mon)

                    img = Image.frombytes("RGB", shot.size, shot.bgra, "raw", "BGRX")
                    draw_cursor(img, mon)
                    max_width = {1: 1152, 2: 1280, 3: 1600}.get(
                        1 if self.quality < 55 else (2 if self.quality < 80 else 3), 1280
                    )
                    if img.width > max_width:
                        ratio = max_width / float(img.width)
                        img = img.resize(
                            (max_width, int(img.height * ratio)), Image.Resampling.BILINEAR
                        )

                    buffer = io.BytesIO()
                    img.save(
                        buffer,
                        format="JPEG",
                        quality=max(30, min(92, self.quality)),
                        optimize=False,
                    )
                    payload = base64.b64encode(buffer.getvalue()).decode("ascii")

                    await ws.send(
                        json.dumps(
                            {
                                "type": "agent-frame",
                                "to": peer,
                                "width": mon["width"],
                                "height": mon["height"],
                                "monitor": index,
                                "totalMonitors": total,
                                "quality": self.quality,
                                "fps": self.fps,
                                "data": payload,
                            }
                        )
                    )
                except asyncio.CancelledError:
                    raise
                except Exception as exc:
                    log(f"[Capture] {exc}")
                    await asyncio.sleep(0.3)

                elapsed = time.perf_counter() - started
                await asyncio.sleep(max(0.004, frame_interval - elapsed))
        finally:
            try:
                sct.close()
            except Exception:
                pass

    # -- message handler -------------------------------------------------
    async def handle_message(self, ws, raw) -> None:
        try:
            msg = json.loads(raw)
        except Exception:
            return
        if not isinstance(msg, dict):
            return

        mtype = msg.get("type")
        sender = msg.get("from")

        if mtype == "incoming-call":
            caller = msg.get("from")
            authorized = bool(msg.get("unattendedAuthorized"))
            if self.pin and not authorized:
                await ws.send(
                    json.dumps(
                        {
                            "type": "call-reject",
                            "to": caller,
                            "reason": "password_required",
                        }
                    )
                )
                log(f"[Auth] Rejected {caller}: PIN required.")
                return
            self.active_peer = caller
            _rect, index, total = self.monitor_rect()
            await ws.send(
                json.dumps(
                    {
                        "type": "call-accept",
                        "to": caller,
                        "mode": "agent",
                        "monitors": total,
                        "monitor": index,
                        "permissions": {
                            "audio": False,
                            "keyboardMouse": True,
                            "clipboard": True,
                            "fileManager": False,
                            "privacyMode": self.allow_privacy,
                            "recordSession": True,
                            "lockOnEnd": False,
                            "blockUserInput": True,
                            "whiteboard": True,
                        },
                    }
                )
            )
            log(f"[Session] Operator {caller} connected.")
            return

        if mtype == "ping":
            await ws.send(json.dumps({"type": "pong", "ts": msg.get("ts")}))
            return

        if sender != self.active_peer:
            return

        if mtype == "call-end":
            log(f"[Session] Operator {sender} disconnected.")
            self.active_peer = None
            self.privacy.set(False)
            self.input.release_all()
            return

        if mtype == "remote-input":
            payload = msg.get("payload") or {}
            action = payload.get("action")
            if self.last_monitor:
                mon = self.last_monitor
            else:
                try:
                    mon, _index, _total = self.monitor_rect()
                except Exception:
                    return
            if action in ("move", "mousedown", "mouseup", "dblclick", "wheel"):
                self.input.pointer(action, mon, payload)
            elif action in ("keydown", "keyup"):
                self.input.key(action, payload)
            elif action == "text":
                self.input.type_text(str(payload.get("text", "")))
            return

        if mtype == "clipboard-sync":
            text = msg.get("text") or ""
            if set_local_clipboard(text):
                self.input.type_text("")  # no-op, keeps API symmetrical
                log(f"[Clipboard] {len(text)} chars written to local clipboard.")
            return

        if mtype == "switch-monitor":
            total = 1
            try:
                _rect, _index, total = self.monitor_rect()
            except Exception:
                pass
            self.monitor = max(1, min(int(msg.get("monitor", 1)), total))
            log(f"[Display] Switched to monitor {self.monitor} of {total}.")
            return

        if mtype == "quality-change":
            mode = msg.get("mode", "balanced")
            if mode == "ultra_fast":
                self.quality, self.fps = 45, 24
            elif mode == "best_quality":
                self.quality, self.fps = 85, 24
            elif mode == "auto":
                self.quality, self.fps = 65, 22
            else:
                self.quality, self.fps = 65, 20
            log(f"[Stream] {mode} → JPEG {self.quality}, {self.fps} FPS.")
            return

        if mtype == "privacy-toggle":
            if self.allow_privacy:
                self.privacy.set(bool(msg.get("enabled")), str(msg.get("message", "")))
                log(f"[Privacy] Curtain {'ON' if msg.get('enabled') else 'OFF'}.")
            return

        if mtype == "remote-action":
            result = run_action(str(msg.get("action", "")))
            log(f"[Action] {msg.get('action')}: {result}")
            return

        if mtype == "clipboard-request":
            text = get_local_clipboard()
            if text:
                await ws.send(json.dumps({"type": "clipboard-sync", "to": sender, "text": text}))
            return

    # -- connection ------------------------------------------------------
    async def run(self) -> None:
        hostname = socket.gethostname() or "SwiftDesk Device"
        alias = self.alias or f"{hostname.lower().replace(' ', '-')}@sd"
        system = platform.system()
        label = f"{system} {platform.release()}"
        try:
            with new_mss() as probe:
                total = len(probe.monitors) - 1
        except Exception:
            total = 1

        log("=" * 62)
        log(f"SwiftDesk Native Agent v{VERSION}")
        log(f"  Desk ID   : {format_id(self.desk_id)}   (SWIFTDESK_DESK_ID={self.desk_id})")
        log(f"  Alias     : {alias}")
        log(f"  System    : {label} · {total} display(s)")
        log(f"  Relay     : {self.server}")
        log(f"  Access    : {'PIN protected' if self.pin else 'OPEN — no PIN set'}")
        log("=" * 62)
        print(f"SWIFTDESK_DESK_ID={self.desk_id}")
        print(f"SWIFTDESK_PIN={self.pin}")
        sys.stdout.flush()

        backoff = 2.0
        while True:
            try:
                ssl_ctx = None
                if self.server.startswith("wss://") and self.insecure:
                    ssl_ctx = ssl._create_unverified_context()  # noqa: S323

                async with websockets.connect(
                    self.server,
                    max_size=16 * 1024 * 1024,
                    ping_interval=20,
                    ping_timeout=20,
                    open_timeout=20,
                    ssl=ssl_ctx,
                ) as ws:
                    await ws.send(
                        json.dumps(
                            {
                                "type": "register",
                                "deskId": self.desk_id,
                                "alias": alias,
                                "name": hostname,
                                "os": os_family(),
                                "osLabel": label,
                                "role": "agent",
                                "unattendedPassword": self.pin or "",
                                "monitors": total,
                                "agentVersion": VERSION,
                            }
                        )
                    )
                    log(f"[Relay] Registered as {format_id(self.desk_id)} — online.")
                    backoff = 2.0
                    self.stop_stream.clear()
                    stream_task = asyncio.create_task(self.capture_loop(ws))

                    try:
                        async for raw in ws:
                            await self.handle_message(ws, raw)
                    finally:
                        self.stop_stream.set()
                        stream_task.cancel()
                        try:
                            await stream_task
                        except (asyncio.CancelledError, Exception):
                            pass
                        self.privacy.set(False)
                        self.input.release_all()
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                log(f"[Relay] {type(exc).__name__}: {exc} — retrying in {backoff:.0f}s")
                await asyncio.sleep(backoff)
                backoff = min(30.0, backoff * 1.6)


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------
def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="SwiftDesk Native Unattended Agent")
    parser.add_argument("--server", default="", help="Relay WebSocket URL (wss://host/swiftdesk/ws)")
    parser.add_argument("--id", default=None, help="Fixed 9-digit Desk ID")
    parser.add_argument("--alias", default="", help="Friendly alias e.g. office-pc@sd")
    parser.add_argument("--pin", default=None, help="Unattended access PIN / password")
    parser.add_argument("--fps", type=int, default=0, help="Target frames per second (5-60)")
    parser.add_argument("--quality", type=int, default=0, help="JPEG quality (30-92)")
    parser.add_argument("--monitor", type=int, default=0, help="Default monitor (1-based)")
    parser.add_argument("--allow-privacy", dest="allow_privacy", action="store_true", default=True)
    parser.add_argument("--no-privacy", dest="allow_privacy", action="store_false")
    parser.add_argument("--insecure", action="store_true", help="Skip TLS verification (self-signed relays)")
    parser.add_argument("--print-id", action="store_true", help="Print the stored Desk ID and exit")
    return parser.parse_args(argv)


def main() -> None:
    args = parse_args()
    # --print-id / --help must work on a machine with no GUI libraries: the
    # installer calls this to report the Desk ID.
    if args.print_id:
        print(load_or_create_desk_id(args.id, load_config()))
        return
    if MISSING:
        print(dependency_error())
        raise SystemExit(1)
    if not INPUT_ENABLED:
        log("[SwiftDesk Agent] pyautogui unavailable — streaming view-only (keyboard/mouse disabled).")
    agent = SwiftDeskAgent(args)
    try:
        asyncio.run(agent.run())
    except KeyboardInterrupt:
        log("[SwiftDesk Agent] Stopped by operator.")


if __name__ == "__main__":
    main()
