const { app, BrowserWindow, Notification, ipcMain } = require('electron');
const path = require('node:path');

const APP_URL = process.env.STOCKCLOCK_URL || 'http://localhost:3000';

function createMainWindow() {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    title: 'StockClock — Beat the clock on every shelf.',
    backgroundColor: '#0f172a',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.loadURL(APP_URL);
}

ipcMain.handle('stockclock:notify', (_event, payload) => {
  if (Notification.isSupported()) {
    const toast = new Notification({
      title: String(payload?.title || 'StockClock Alert'),
      body: String(payload?.body || ''),
    });
    toast.show();
    return true;
  }
  return false;
});

app.whenReady().then(() => {
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.stockclock.desktop');
  }
  createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
