const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('stockclockDesktop', {
  platform: process.platform,
  sendNativeNotification: (title, body) =>
    ipcRenderer.invoke('stockclock:notify', { title, body }),
});
