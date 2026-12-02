'use strict';

/** Cached DOM nodes and canvas contexts, populated after the Vue app mounts. */
export const els = {};
export let stageCtx = null;
export let handCtx = null;
export let captureCtx = null;
export const stageMetrics = { w: 0, h: 0, dpr: 1 };

export function cacheElements() {
  const ids = [
    'stageCanvas', 'stageShell', 'handCanvas', 'cameraVideo', 'captureCanvas',
    'exportCanvas', 'demoChip', 'trackChip', 'stageModeChip', 'toast',
    'startPanel', 'startCameraBtn', 'startDemoBtn', 'startMouseBtn',
    'cameraPill', 'gesturePill', 'connectionStatus', 'serviceState', 'serviceUrl',
    'welcomeDialog', 'helpDialog', 'securityDialog', 'drawerBackdrop',
    'leftPanel', 'inspector', 'toolList', 'brushWidth', 'brushColorLabel',
    'handModelStatus', 'trackList', 'trackEmpty',
  ];
  for (const id of ids) {
    els[id] = document.getElementById(id);
  }
  stageCtx = els.stageCanvas ? els.stageCanvas.getContext('2d') : null;
  handCtx = els.handCanvas ? els.handCanvas.getContext('2d') : null;
  captureCtx = els.captureCanvas
    ? els.captureCanvas.getContext('2d', { willReadFrequently: false })
    : null;
  if (els.serviceUrl) {
    els.serviceUrl.textContent = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  }
}

export function activeDialog(id) {
  const dialog = document.getElementById(id);
  return dialog && dialog.open ? dialog : null;
}
