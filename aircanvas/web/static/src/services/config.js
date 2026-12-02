'use strict';

import { DEFAULT_CONFIG, NATURAL_GESTURE_DEFAULTS } from '../core/constants.js';
import { store, resetInteractionState } from '../core/store.js';
import { send } from './transport.js';
import { merge } from '../core/utils.js';
import { toast } from '../core/ui.js';
import { activeTool } from '../core/derive.js';

/** Configuration normalisation, batching and server synchronisation. */

export function normalizeConfig(raw) {
  const config = merge(DEFAULT_CONFIG, raw || {});
  config.os_mouse = false;
  config.os_navigation = false;
  config.gesture_input = config.gesture_input !== false;
  config.mode = config.mode === 'mirror' ? 'mirror' : 'screen';
  if (!['draw', 'navigate', 'mouse'].includes(config.tool)) config.tool = 'draw';
  if (!['annotate', 'track'].includes(config.mirror_tool)) config.mirror_tool = 'track';
  if (!['mediapipe', 'rtmpose', 'yolo_pose'].includes(config.hand_backend)) config.hand_backend = 'mediapipe';
  if (!['auto', 'cpu', 'cuda', 'mps'].includes(config.hand_device)) config.hand_device = 'auto';
  config.hand_model_path = String(config.hand_model_path || '').trim();
  config.gesture = config.gesture || {};
  config.gesture.stability_frames = Math.max(3, Math.min(11, Number(config.gesture.stability_frames) || 5));
  config.gesture.dominant_hand = ['auto', 'left', 'right'].includes(config.gesture.dominant_hand)
    ? config.gesture.dominant_hand
    : 'auto';
  return config;
}

export function hydrateConfig(raw) {
  store.config = normalizeConfig(raw);
  store.leftHanded = !!store.config.gesture.left_handed;
  document.body.classList.toggle('left-handed', store.leftHanded);
}

export function applyServerModeTool(snapshot) {
  if (!snapshot) return;
  const now = performance.now();
  if (snapshot.mode && snapshot.mode !== store.config.mode && now - store.localModeAt > 500) {
    store.config.mode = snapshot.mode === 'mirror' ? 'mirror' : 'screen';
    resetInteractionState();
  }
  if (snapshot.active_tool && snapshot.active_tool !== activeTool() && now - store.localToolAt > 500) {
    if (store.config.mode === 'mirror') store.config.mirror_tool = snapshot.active_tool;
    else store.config.tool = snapshot.active_tool;
  }
}

export function patchConfig(patch, delay = 60) {
  store.config = merge(store.config, patch);
  store.pendingConfig = merge(store.pendingConfig, patch);
  clearTimeout(store.configTimer);
  store.configTimer = null;
  if (delay <= 0) {
    flushConfig();
    return;
  }
  store.configTimer = setTimeout(flushConfig, delay);
}

export function flushConfig() {
  clearTimeout(store.configTimer);
  store.configTimer = null;
  if (!store.pendingConfig || !Object.keys(store.pendingConfig).length) return;
  const patch = store.pendingConfig;
  store.pendingConfig = {};
  send({ type: 'config', patch });
}

export function setMode(mode) {
  if (!['screen', 'mirror'].includes(mode) || mode === store.config.mode) return;
  store.config.mode = mode;
  store.localModeAt = performance.now();
  resetInteractionState();
  send({ type: 'mode', value: mode });
  document.body.classList.remove('tools-open', 'inspector-open');
  const backdrop = document.getElementById('drawerBackdrop');
  if (backdrop) backdrop.hidden = true;
}

export function setTool(tool) {
  const screen = store.config.mode === 'screen';
  if (screen && ['draw', 'navigate', 'mouse'].includes(tool)) store.config.tool = tool;
  if (!screen && ['annotate', 'track'].includes(tool)) store.config.mirror_tool = tool;
  store.localToolAt = performance.now();
  resetInteractionState();
  send({ type: 'tool', value: tool });
}

export function setGestureInput(enabled) {
  const on = !!enabled;
  if (store.config.gesture_input === on) return;
  store.config.gesture_input = on;
  resetInteractionState();
  patchConfig({ gesture_input: on }, 0);
  if (on) {
    toast('Gesture input on — show your hand to begin.', 'success', 2400);
  } else {
    toast('Gesture input off — mouse and keyboard stay available.', 'info', 2800);
  }
}

export function toggleGestureInput() {
  setGestureInput(!store.config.gesture_input);
}

export function resetNaturalDefaults() {
  patchConfig({ gesture: { ...NATURAL_GESTURE_DEFAULTS } }, 0);
  toast('Gesture bindings restored to natural defaults.', 'success', 2400);
}

export function setTuning(key, value) {
  patchConfig({ gesture: { [key]: value } }, 90);
}

export function setBrushColor(color) {
  patchConfig({ brush_color: color }, 0);
}

export function setBrushWidth(width) {
  patchConfig({ brush_width: Number(width) }, 90);
}

export function setFlag(key, value) {
  patchConfig({ [key]: value }, 0);
}

export function syncConfigFromServer(incoming) {
  if (!incoming) return;
  if (Object.keys(store.pendingConfig).length || store.configTimer) return;
  const next = normalizeConfig(incoming);
  const now = performance.now();
  // A frame/state can be in flight when the user changes mode or tool; do not
  // let that stale echo flip the UI back for a few frames.
  if (now - store.localModeAt < 500) next.mode = store.config.mode;
  if (now - store.localToolAt < 500) {
    next.tool = store.config.tool;
    next.mirror_tool = store.config.mirror_tool;
  }
  const changed = JSON.stringify(next) !== JSON.stringify(store.config);
  if (!changed) return;
  store.config = next;
  store.leftHanded = !!next.gesture.left_handed;
  document.body.classList.toggle('left-handed', store.leftHanded);
}
