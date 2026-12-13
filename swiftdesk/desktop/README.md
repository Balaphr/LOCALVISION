# SwiftDesk Desktop Client (Electron)

Wraps `https://balasoftware.in/swiftdesk/` as a native desktop application with system tray minimize and native screen capture picker (`desktopCapturer`).

## Run locally
```bash
npm install
npm start
```

Override target URL (for testing):
```bash
SWIFTDESK_URL="http://localhost:3000/swiftdesk/" npm start
```

## Build installers
```bash
npm run build:win    # Windows .exe (NSIS installer + portable)
npm run build:mac    # macOS .dmg
npm run build:linux  # Linux .AppImage + .deb
```
Installers are written to `desktop/release/`.
