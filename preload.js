'use strict';
const { contextBridge, ipcRenderer } = require('electron');
/* Narrow bridge: named operations only. No ipcRenderer, no shell, no paths. */
contextBridge.exposeInMainWorld('packageForge', {
  reportExitState: state => { ipcRenderer.invoke('back-law:state', state).catch(() => {}); },
  overview: () => ipcRenderer.invoke('pf:overview'),
  installed: force => ipcRenderer.invoke('pf:installed', { force: force === true }),
  search: query => ipcRenderer.invoke('pf:search', { query: String(query == null ? '' : query) }),
  detail: name => ipcRenderer.invoke('pf:detail', { name: String(name == null ? '' : name) }),
  updates: () => ipcRenderer.invoke('pf:updates'),
  cleanup: force => ipcRenderer.invoke('pf:cleanup', { force: force === true }),
  upgradeSimulation: () => ipcRenderer.invoke('pf:upgrade-simulation'),
  history: () => ipcRenderer.invoke('pf:history'),
  planCreate: (action, packages) => ipcRenderer.invoke('pf:plan-create', { action, packages }),
  planExecute: planId => ipcRenderer.invoke('pf:plan-execute', { planId: String(planId == null ? '' : planId) }),
  exportReport: () => ipcRenderer.invoke('pf:export'),
  openHomepage: () => ipcRenderer.invoke('pf:open-homepage'),
});
