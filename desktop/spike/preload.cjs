// Spike preload: contextIsolation on, nothing exposed except two inert probes.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('spike', {
  versions: () => ({ electron: process.versions.electron, chrome: process.versions.chrome }),
  onToggle: (cb) => ipcRenderer.on('spike:toggle', () => cb()),
});
