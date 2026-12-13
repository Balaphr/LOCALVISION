const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('swiftdeskDesktop', {
  isElectron: true,
  platform: process.platform,
});
