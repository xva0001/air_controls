'use strict';

import { markRaw } from '../../vendor/vue.runtime.esm-browser.prod.js';
import { store, setSocket, setDemoImage } from '../core/store.js';
import { applyServerModeTool, hydrateConfig, syncConfigFromServer } from './config.js';
import { onFrameAck, startCaptureLoop, startDemo, stopCaptureLoop } from './camera.js';
import { send } from './transport.js';
import { openDialog, toast } from '../core/ui.js';

/** WebSocket lifecycle, server messages and snapshot -> store projection. */

export function connect() {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  let socket;
  try {
    socket = new WebSocket(`${scheme}://${location.host}/ws`);
  } catch (_) {
    scheduleReconnect();
    return;
  }
  setSocket(socket);

  socket.addEventListener('open', () => {
    store.connected = true;
    store.socketOpen = true;
    store.configured = false;
    store.lastSeq = 0;
    store.reconnectDelay = 900;
    clearTimeout(store.reconnectTimer);
    document.body.classList.add('connected');
    send({ type: 'hello', config: store.config });
    if (store.demo.want) {
      setTimeout(() => {
        if (store.demo.want) send({ type: 'demo', enabled: true, seek: store.demo.seek });
      }, 180);
    }
    if (store.camera.stream) startCaptureLoop();
  });

  socket.addEventListener('message', (event) => {
    let message;
    try {
      message = JSON.parse(event.data);
    } catch (_) {
      return;
    }
    handleMessage(message);
  });

  socket.addEventListener('close', () => {
    store.connected = false;
    store.socketOpen = false;
    store.configured = false;
    document.body.classList.remove('connected');
    stopCaptureLoop();
    setSocket(null);
    scheduleReconnect();
  });

  socket.addEventListener('error', () => {
    try { socket.close(); } catch (_) { /* already closed */ }
  });
}

function scheduleReconnect() {
  clearTimeout(store.reconnectTimer);
  const delay = Math.min(5000, Math.max(400, store.reconnectDelay));
  store.reconnectTimer = setTimeout(connect, delay);
  store.reconnectDelay = Math.min(5000, delay * 1.5);
}

export function handleMessage(message) {
  switch (message.type) {
    case 'ready':
      store.features = message.features || {};
      break;
    case 'configured':
      store.configured = true;
      store.features = message.features || store.features;
      hydrateConfig(message.config || store.config);
      if (store.autoDemo && !store.autoDemoLaunched) {
        store.autoDemoLaunched = true;
        startDemo(store.autoDemoSeek);
      } else if (!store.skipIntro && !store.introShown) {
        store.introShown = true;
        openDialog('welcomeDialog');
      }
      break;
    case 'state':
      handleSnapshot(message);
      break;
    case 'error':
      toast(message.message || 'The local service reported an error.', 'error', 4200);
      break;
    case 'pong':
      break;
    default:
      break;
  }
}

export function handleSnapshot(message) {
  if (message.frame_id) onFrameAck(message.frame_id);
  if (message.seq && message.seq < store.lastSeq) return;
  store.lastSeq = message.seq || store.lastSeq;
  const state = message.state;
  if (!state) return;
  store.snapshot = markRaw(state);
  if (message.frame && store.demo.want) {
    if (state.camera?.source === 'demo' || state.camera?.status === 'demo') store.demo.active = true;
    loadDemoFrame(message.frame, message.seq);
  }
  syncConfigFromServer(state.config || store.config);
  applyServerModeTool(state);
  const camera = state.camera || {};
  if (camera.status === 'demo' && store.demo.want) store.demo.active = true;
  if (camera.status === 'stopped' && !store.demo.want) store.demo.active = false;
  if (camera.status === 'live') store.camera.status = 'live';
  if (camera.status === 'error') {
    store.camera.status = 'error';
    store.camera.error = camera.message || store.camera.error;
  }
  collectEvents(state);
  collectToast(state);
}

export function loadDemoFrame(data, seq) {
  const image = new Image();
  store.demo.seq = Math.max(store.demo.seq, seq || 0);
  image.onload = () => {
    if (!store.demo.want) return;
    if ((seq || 0) >= (store.demo.seqApplied || 0)) {
      setDemoImage(image);
      store.demo.seqApplied = seq || 0;
      store.demo.active = true;
    }
  };
  image.src = data;
}

export function collectEvents(snapshot) {
  for (const event of snapshot.events || []) {
    if (store.seenEventIds.has(event.id)) continue;
    store.seenEventIds.add(event.id);
    if (event.kind === 'click') {
      store.ripples.push({
        x: Number(event.data?.x ?? 0.5),
        y: Number(event.data?.y ?? 0.5),
        button: event.data?.button || 'left',
        at: performance.now(),
      });
    }
  }
  if (store.seenEventIds.size > 400) {
    const ids = Array.from(store.seenEventIds);
    store.seenEventIds = new Set(ids.slice(-200));
  }
  if (store.ripples.length > 20) store.ripples = store.ripples.slice(-20);
}

function collectToast(snapshot) {
  const data = snapshot.status?.toast;
  if (data?.message && data.message !== store.lastToast) {
    store.lastToast = data.message;
    toast(data.message, data.tone || 'info', 2600);
  }
}

/** Used by the welcome flow and URL options. */
export function configureFromUrl() {
  const params = new URLSearchParams(location.search);
  const intro = params.get('intro');
  let welcomed = false;
  try {
    welcomed = localStorage.getItem('aircanvas_welcomed') === '1';
  } catch (_) { /* private mode */ }
  store.skipIntro = intro === '0' || welcomed;
  store.autoDemo = params.get('demo') === '1';
  store.autoDemoSeek = Math.max(0, Math.min(20, parseFloat(params.get('seek') || '0') || 0));
  const mode = params.get('mode');
  store.urlMode = ['screen', 'mirror'].includes(mode) ? mode : null;
  store.urlTool = params.get('tool');
  if (store.urlMode) store.config.mode = store.urlMode;
  if (store.urlTool) {
    if (store.config.mode === 'screen' && ['draw', 'navigate', 'mouse'].includes(store.urlTool)) {
      store.config.tool = store.urlTool;
    }
    if (store.config.mode === 'mirror' && ['annotate', 'track'].includes(store.urlTool)) {
      store.config.mirror_tool = store.urlTool;
    }
  }
  if (store.autoDemo) store.skipIntro = true;
}
