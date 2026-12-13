const { app, BrowserWindow, session, desktopCapturer, shell, Menu, Tray, nativeImage } = require('electron');
const path = require('path');

const TARGET_URL = process.env.SWIFTDESK_URL || 'https://balasoftware.in/swiftdesk/';

let mainWindow = null;
let tray = null;
let isQuitting = false;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 620,
    title: 'SwiftDesk — Bala Software',
    backgroundColor: '#0b0e14',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Enable native desktopCapturer screen-sharing inside getDisplayMedia()
  session.defaultSession.setDisplayMediaRequestHandler(
    async (_request, callback) => {
      try {
        const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
        if (sources.length > 0) {
          callback({ video: sources[0], audio: 'loopback' });
        } else {
          callback({});
        }
      } catch {
        callback({});
      }
    },
    { useSystemPicker: true }
  );

  // Allow opening external URLs in default OS browser; allow ?newpeer=1 in a second app window
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(TARGET_URL.split('?')[0])) {
      return { action: 'allow' };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.loadURL(TARGET_URL);

  mainWindow.on('close', (e) => {
    if (!isQuitting && tray) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

function createTray() {
  // Simple inline 16x16 coral icon PNG data URL fallback
  const svgIcon = `data:image/svg+xml;base64,${Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#ef443b"/><path d="M12 10L6 16l6 6M20 10l6 6-6 6" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  ).toString('base64')}`;
  try {
    tray = new Tray(nativeImage.createFromDataURL(svgIcon));
    tray.setToolTip('SwiftDesk — Bala Software');
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Open SwiftDesk', click: () => mainWindow && mainWindow.show() },
        { label: 'Reload', click: () => mainWindow && mainWindow.reload() },
        { type: 'separator' },
        {
          label: 'Quit SwiftDesk',
          click: () => {
            isQuitting = true;
            app.quit();
          },
        },
      ])
    );
    tray.on('double-click', () => mainWindow && mainWindow.show());
  } catch {
    tray = null;
  }
}

app.whenReady().then(() => {
  createWindow();
  createTray();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
    else if (mainWindow) mainWindow.show();
  });
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
