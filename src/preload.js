'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petAPI', {
  hover: (over) => ipcRenderer.send('hover-pet', over),
  setRect: (rect) => ipcRenderer.send('pet:rect', rect),
  pick: (pet) => ipcRenderer.send('pet:pick', pet),
  cfg: (patch) => ipcRenderer.send('cfg:patch', patch),
  clickPet: () => ipcRenderer.send('pet:clicked'),
  contextMenu: () => ipcRenderer.send('pet:contextmenu'),
  setLane: (lane) => ipcRenderer.send('pet:lane', lane),
  setStage: (h) => ipcRenderer.send('pet:stage', h),
  onStageMax: (cb) => ipcRenderer.on('stage:max', (_e, v) => cb(v)),
  quit: () => ipcRenderer.send('app:quit'),
  onKey: (cb) => ipcRenderer.on('input:key', (_e, d) => cb(d)),
  onMouse: (cb) => ipcRenderer.on('input:mouse', (_e, d) => cb(d)),
  onClick: (cb) => ipcRenderer.on('input:click', (_e, d) => cb(d)),
  onCfgInit: (cb) => ipcRenderer.on('cfg:init', (_e, d) => cb(d)),
  onCfgUpdate: (cb) => ipcRenderer.on('cfg:update', (_e, d) => cb(d)),
  onHandover: (cb) => ipcRenderer.on('cmd:handover', (_e, d) => cb(d)),
  onLane: (cb) => ipcRenderer.on('cmd:lane', (_e, d) => cb(d)),
});
