'use strict';

import { store } from './store.js';
import {
  GESTURE_LABELS,
  POSE_INFO,
  ROLE_INFO,
  TOOL_GESTURES,
} from './constants.js';

/** Derived presentation values.  Plain functions so Vue tracks them in render. */

export function activeTool() {
  return store.config.mode === 'mirror' ? store.config.mirror_tool : store.config.tool;
}

export function cameraActive() {
  return !!store.demo.active || store.camera.status === 'live';
}

export function handVisible() {
  return !!store.snapshot?.hand?.visible;
}

export function gestureEnabled() {
  return store.config.gesture_input !== false;
}

/** Frames are only needed while gestures are on, or while mirror tracking runs. */
export function needsCameraFrames() {
  if (gestureEnabled()) return true;
  return store.config.mode === 'mirror' && (store.snapshot?.tracks || []).length > 0;
}

export function stablePose() {
  return store.snapshot?.gesture?.stable || 'none';
}

export function gestureLabel() {
  if (!gestureEnabled()) return 'Gesture input off';
  if (!handVisible()) return 'No hand';
  if (stablePose() === 'none') return 'Detecting…';
  return store.snapshot?.gesture?.label || GESTURE_LABELS[stablePose()] || stablePose();
}

export function cameraPill() {
  if (store.demo.active) return { text: 'SIMULATED', tone: 'amber' };
  if (store.camera.status === 'live') return { text: 'CAMERA LIVE', tone: 'mint' };
  if (store.camera.status === 'error') return { text: 'CAMERA ERROR', tone: 'danger' };
  return { text: 'CAMERA OFF', tone: 'muted' };
}

export function gesturePill() {
  if (!gestureEnabled()) return { text: 'GESTURE OFF', tone: 'muted' };
  if (!handVisible()) return { text: 'NO HAND', tone: 'muted' };
  const confidence = Number(store.snapshot?.gesture?.confidence || 0);
  return { text: gestureLabel().toUpperCase(), tone: confidence >= 0.75 ? 'mint' : 'amber' };
}

export function handSelection() {
  return store.snapshot?.hand_selection || {
    count: 0, locked: false, switching: false, handedness: '', label: 'No hands',
  };
}

export function handSelectionDetail() {
  const selection = handSelection();
  if (!gestureEnabled()) return 'Gesture input is off';
  if (!cameraActive()) return 'Camera is off';
  if (!selection.count) return 'No hand in view';
  return selection.label;
}

export function startPanelState() {
  if (
    !store.ui.forceStartPanel
    && (store.demo.active || store.camera.stream || store.camera.manualOnly || store.ui.startPanelDismissed)
  ) {
    return { shown: false, title: '', body: '' };
  }
  if (!store.connected) {
    return {
      shown: true,
      title: 'Connecting to the local service',
      body: 'The browser is ready. Waiting for the Python core to accept the local WebSocket connection.',
    };
  }
  if (store.camera.status === 'error') {
    return {
      shown: true,
      title: 'Camera unavailable',
      body: store.camera.error || 'Check browser camera permissions, or continue with the simulated feed.',
    };
  }
  return {
    shown: true,
    title: 'Bring your own camera',
    body: 'AirCanvas uses your webcam locally. The browser will ask for permission; frames are sent only to the Python service on this machine.',
  };
}

export function statusText() {
  if (store.camera.status === 'error') return store.camera.error || 'Camera unavailable';
  if (!store.connected) return 'Connecting to local service…';
  if (!gestureEnabled()) return 'Gesture input off — mouse and keyboard fallback active';
  if (!cameraActive()) return 'Camera off — draw with the mouse or enable a camera';
  if (!handVisible()) {
    return activeTool() === 'track'
      ? 'No hand — show your hand to draw a tracking loop'
      : 'Show your hand — the mouse can draw in the meantime';
  }
  return store.snapshot?.status?.message || 'Ready';
}

export function canMouseDraw() {
  if (store.config.mode === 'screen' && store.config.tool === 'draw') return true;
  if (store.config.mode === 'mirror' && store.config.mirror_tool === 'annotate') return true;
  // The Track tool needs a hand-drawn loop; a mouse stroke would be ambiguous.
  if (store.config.mode === 'mirror' && store.config.mirror_tool === 'track') return false;
  // Gesture input off, no camera, or no hand in view: the canvas still accepts
  // the mouse instead of becoming a dead surface when gestures cannot act.
  return !gestureEnabled() || !cameraActive() || !handVisible();
}

export function mouseFallbackActive() {
  return canMouseDraw() && !(store.config.mode === 'screen' && store.config.tool === 'draw')
    && !(store.config.mode === 'mirror' && store.config.mirror_tool === 'annotate');
}

export function toolHint() {
  if (!gestureEnabled()) return 'Gesture input is off. Draw with the mouse, or press G to re-enable gestures.';
  const hints = {
    draw: 'Point to draw. The mouse works too.',
    navigate: 'Hold an open palm, then swipe with intent.',
    mouse: 'Pinch to click and drag. Two fingers right-click.',
    annotate: 'Draw over the live feed. The mouse works too.',
    track: 'Trace a loop around an object, then hold still.',
  };
  return hints[activeTool()] || '';
}

export function stageHeading() {
  if (!gestureEnabled()) {
    return {
      eyebrow: store.config.mode === 'mirror' ? 'MIRROR MODE' : 'SCREEN MODE',
      title: 'Mouse fallback',
      description: 'Gesture input is off. Draw with the mouse; press G to hand control back to the camera.',
    };
  }
  const titles = {
    draw: ['Built-in canvas', 'Point to draw. Smart shapes can clean up circles.'],
    navigate: ['Screen navigation', 'Hold an open palm, then swipe deliberately.'],
    mouse: ['Virtual mouse', 'Pinch clicks and drags. Two fingers right-click.'],
    annotate: ['Live feed annotator', 'Marks stay aligned with the camera frame.'],
    track: ['Object tracking', 'Trace a loop around an object, then hold still.'],
  };
  const [title, description] = titles[activeTool()] || titles.draw;
  return {
    eyebrow: store.config.mode === 'mirror' ? 'MIRROR MODE' : 'SCREEN MODE',
    title,
    description,
  };
}

export function shortcutHint() {
  return store.config.mode === 'screen'
    ? '1/2 mode · D/N/M tools · G gestures · H guide · Ctrl+Z undo'
    : '1/2 mode · A/T tools · G gestures · H guide · pinch marker to remove';
}

export function toolGestures() {
  const entries = TOOL_GESTURES[activeTool()] || TOOL_GESTURES.draw;
  return entries.map(([pose, label]) => ({
    pose,
    label,
    info: POSE_INFO[pose] || { label, how: '' },
  }));
}

export function confidencePercent() {
  return Math.round(Number(store.snapshot?.gesture?.confidence || 0) * 100);
}

export function trackedCount() {
  const tracks = store.snapshot?.tracks || [];
  return tracks.filter((track) => ['tracking', 'occluded', 'reacquiring'].includes(track.status)).length;
}

export function fps() {
  return Number(store.snapshot?.stats?.fps || 0).toFixed(1);
}

export function inferenceLabel() {
  if (store.demo.active) return 'sim';
  return `${Number(store.snapshot?.stats?.recognition_ms || 0).toFixed(1)} ms`;
}

export function pinchLabel() {
  return handVisible() ? Number(store.snapshot?.gesture?.pinch_ratio || 0).toFixed(2) : '—';
}

export function smartPill() {
  return store.config.auto_shapes
    ? { text: 'SMART SHAPES ON', tone: 'mint' }
    : { text: 'SMART SHAPES OFF', tone: 'muted' };
}

export function trackingPill() {
  const count = trackedCount();
  if (store.config.mode !== 'mirror') return { text: 'LIVE', tone: 'coral' };
  return count ? { text: 'TRACKING', tone: 'mint' } : { text: 'LIVE', tone: 'coral' };
}

export function roleState(key) {
  const role = ROLE_INFO[key];
  const value = store.config.gesture[key];
  const recommended = role?.recommended || [];
  return {
    key,
    role,
    value,
    pose: POSE_INFO[value] || POSE_INFO.point,
    natural: recommended.includes(value),
    hint: role?.hint || '',
  };
}

export function mappingRows() {
  return ['draw_pose', 'click_pose', 'right_click_pose', 'nav_pose', 'page_pose'].map(roleState);
}

/** Warn about a non-natural choice, or a pose that is reused by two roles. */
export function mappingWarnings() {
  const warnings = [];
  const rows = mappingRows();
  for (const row of rows) {
    if (!row.natural) {
      warnings.push(`${row.role.label}: ${row.pose.label} is unusual — ${row.role.hint}`);
    }
  }
  const byPose = new Map();
  for (const row of rows) {
    const list = byPose.get(row.value) || [];
    list.push(row);
    byPose.set(row.value, list);
  }
  for (const [pose, list] of byPose.entries()) {
    if (list.length > 1) {
      warnings.push(`${POSE_INFO[pose].label} is used by ${list.map((row) => row.role.label).join(' and ')}; make sure the active tool disambiguates them.`);
    }
  }
  return warnings;
}

export function mouseCursorVisible(now = performance.now()) {
  return store.mouse.inside && (!store.snapshot?.pointer?.visible || now - store.mouse.lastMove < 2200);
}
