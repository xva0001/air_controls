'use strict';

import { reactive, markRaw } from '../../vendor/vue.runtime.esm-browser.prod.js';
import { DEFAULT_CONFIG } from './constants.js';
import { clone } from './utils.js';

/**
 * One reactive store for the whole Vue client.
 *
 * Plain-object state lives here; browser objects that must not be wrapped in a
 * Vue proxy (WebSocket, MediaStream, Image) are stored with ``markRaw``.
 */
export const store = reactive({
  config: clone(DEFAULT_CONFIG),
  snapshot: null,
  features: {},
  connected: false,
  configured: false,
  lastSeq: 0,
  reconnectDelay: 900,
  reconnectTimer: null,
  ws: null,
  socketOpen: false,

  camera: {
    status: 'off',
    error: '',
    deviceId: '',
    devices: [],
    stream: null,
    manualOnly: false,
    startedAt: 0,
    captureTimer: null,
    frameTimer: null,
    frameId: 0,
    inFlightId: 0,
    lastFrameAt: 0,
    ackTimer: null,
  },

  demo: {
    active: false,
    image: null,
    seq: 0,
    seqApplied: 0,
    want: false,
    seek: 0,
    started: false,
  },

  mouse: {
    x: 0,
    y: 0,
    inside: false,
    lastMove: 0,
  },

  drawingSession: null,
  pointerCapture: 0,
  ripples: [],
  trail: [],
  lastPointer: null,

  ui: {
    toolsOpen: false,
    inspectorOpen: false,
    startPanelDismissed: false,
    forceStartPanel: false,
    guideVisible: true,
    toast: null,
    toastTimer: null,
  },

  seenEventIds: new Set(),
  lastTrackFingerprint: '',
  lastToast: '',
  pendingConfig: {},
  configTimer: null,
  localModeAt: 0,
  localToolAt: 0,

  skipIntro: false,
  autoDemo: false,
  autoDemoSeek: 0,
  autoDemoLaunched: false,
  introShown: false,
  urlMode: null,
  urlTool: null,
  leftHanded: false,
});

export function setSocket(socket) {
  store.ws = socket ? markRaw(socket) : null;
  store.socketOpen = !!socket && socket.readyState === WebSocket.OPEN;
}

export function setCameraStream(stream) {
  store.camera.stream = stream ? markRaw(stream) : null;
}

export function setDemoImage(image) {
  store.demo.image = image ? markRaw(image) : null;
}

/** Reset all per-session interaction state when the server or mode changes. */
export function resetInteractionState() {
  store.drawingSession = null;
  store.pointerCapture = 0;
  store.trail = [];
  store.lastPointer = null;
  store.ripples = [];
}
