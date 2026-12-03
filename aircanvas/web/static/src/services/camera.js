'use strict';

import { store, setCameraStream, setDemoImage } from '../core/store.js';
import { els, captureCtx } from '../core/dom.js';
import { toast } from '../core/ui.js';
import { needsCameraFrames } from '../core/derive.js';
import { send, socketReady } from './transport.js';

/** Browser camera capture, ack-paced frame transport and the simulated feed. */

const FRAME_INTERVAL = 85;
const ACK_TIMEOUT = 1400;

export function secureCameraContext() {
  if (!window.isSecureContext && !['localhost', '127.0.0.1', '::1'].includes(location.hostname)) {
    return 'Camera access requires a secure context. Open this app through localhost or HTTPS.';
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return 'This browser does not expose the camera API. Try a current Chrome, Edge or Firefox build.';
  }
  return '';
}

export async function enableCamera(deviceId = '') {
  const problem = secureCameraContext();
  if (problem) {
    store.camera.status = 'error';
    store.camera.error = problem;
    send({ type: 'camera_status', status: 'error', message: problem });
    return;
  }
  store.camera.manualOnly = false;
  store.ui.startPanelDismissed = false;
  if (store.demo.active) {
    store.demo.active = false;
    store.demo.want = false;
    send({ type: 'demo', enabled: false });
  }
  await stopCamera(false);
  showStartPanel();
  try {
    const constraints = {
      audio: false,
      video: {
        width: { ideal: 1280 }, height: { ideal: 720 },
        facingMode: 'user',
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      },
    };
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    setCameraStream(stream);
    store.camera.status = 'live';
    store.camera.error = '';
    store.camera.startedAt = performance.now();
    els.cameraVideo.srcObject = stream;
    await els.cameraVideo.play().catch(() => {});
    hideStartPanel();
    if (needsCameraFrames()) startCaptureLoop();
    const track = stream.getVideoTracks()[0];
    const settings = track?.getSettings?.() || {};
    store.camera.deviceId = settings.deviceId || deviceId || '';
    await refreshCameraDevices();
    send({
      type: 'camera_status', status: 'live', message: 'Browser camera live',
      width: settings.width || els.cameraVideo.videoWidth || 0,
      height: settings.height || els.cameraVideo.videoHeight || 0,
    });
    toast('Camera live — frames stay on this machine.', 'success', 2600);
  } catch (error) {
    const message = cameraErrorMessage(error);
    store.camera.status = 'error';
    store.camera.error = message;
    send({ type: 'camera_status', status: 'error', message });
    toast(message, 'error', 5000);
  }
}

export function cameraErrorMessage(error) {
  switch (error?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Camera permission was blocked. Allow it in the address bar, then retry.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No usable camera was found. Connect a webcam or use the simulated feed.';
    case 'NotReadableError':
      return 'The camera is busy in another application. Close it and retry.';
    case 'AbortError':
      return 'The camera stopped before it could start. Retry or use the simulated feed.';
    default:
      return `Camera could not start${error?.message ? `: ${error.message}` : '.'}`;
  }
}

export async function stopCamera(notify = true) {
  stopCaptureLoop();
  if (store.camera.stream) {
    store.camera.stream.getTracks().forEach((track) => track.stop());
    setCameraStream(null);
  }
  if (els.cameraVideo?.srcObject) els.cameraVideo.srcObject = null;
  store.camera.status = 'off';
  store.camera.error = '';
  if (notify) send({ type: 'camera_status', status: 'stopped', message: 'Camera stopped' });
}

export function startCaptureLoop() {
  stopCaptureLoop();
  if (!store.camera.stream || store.demo.active) return;
  scheduleNextCapture(0);
}

function scheduleNextCapture(delay) {
  clearTimeout(store.camera.frameTimer);
  store.camera.frameTimer = setTimeout(captureFrame, Math.max(0, delay));
}

export function stopCaptureLoop() {
  clearTimeout(store.camera.frameTimer);
  clearTimeout(store.camera.ackTimer);
  store.camera.frameTimer = null;
  store.camera.ackTimer = null;
  store.camera.inFlightId = 0;
}

export function captureFrame() {
  const video = els.cameraVideo;
  if (!store.camera.stream || store.demo.active || document.hidden) return;
  if (!socketReady()) return;
  if (store.camera.inFlightId) return;
  if (store.ws.bufferedAmount > 1_400_000) {
    scheduleNextCapture(140);
    return;
  }
  if (!video.videoWidth || !video.videoHeight || video.readyState < 2) {
    scheduleNextCapture(120);
    return;
  }
  const width = Math.min(720, video.videoWidth);
  const height = Math.max(2, Math.round(video.videoHeight * (width / video.videoWidth)));
  const canvas = els.captureCanvas;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = captureCtx;
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  if (store.config.mirror_camera) {
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(video, 0, 0, width, height);
  const image = canvas.toDataURL('image/jpeg', 0.64);
  if (image.length > 3_200_000) {
    scheduleNextCapture(120);
    return;
  }
  const frameId = ++store.camera.frameId;
  store.camera.inFlightId = frameId;
  store.camera.lastFrameAt = performance.now();
  if (!send({ type: 'frame', id: frameId, image })) {
    store.camera.inFlightId = 0;
    scheduleNextCapture(180);
    return;
  }
  clearTimeout(store.camera.ackTimer);
  store.camera.ackTimer = setTimeout(() => {
    if (store.camera.inFlightId === frameId) {
      store.camera.inFlightId = 0;
      scheduleNextCapture(0);
    }
  }, ACK_TIMEOUT);
}

/** Called by the WebSocket state handler when the server acknowledges a frame. */
export function onFrameAck(frameId) {
  if (!frameId || frameId !== store.camera.inFlightId) return;
  clearTimeout(store.camera.ackTimer);
  store.camera.ackTimer = null;
  store.camera.inFlightId = 0;
  const elapsed = performance.now() - store.camera.lastFrameAt;
  scheduleNextCapture(Math.max(0, FRAME_INTERVAL - elapsed));
}

export async function refreshCameraDevices() {
  if (!navigator.mediaDevices?.enumerateDevices) return;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const cameras = devices.filter((device) => device.kind === 'videoinput');
    store.camera.devices = cameras.map((camera, index) => ({
      id: camera.deviceId,
      label: camera.label || `Camera ${index + 1}`,
    }));
    if (store.camera.deviceId && cameras.some((camera) => camera.deviceId === store.camera.deviceId)) {
      // Selection is already correct; keep it.
    }
  } catch (_) {
    /* labels require permission; not fatal */
  }
}

export function selectCameraDevice(deviceId) {
  store.camera.deviceId = deviceId;
  if (store.camera.stream) enableCamera(deviceId);
}

/* ------------------------------------------------------------------ demo */
export function startDemo(seek = 0) {
  store.camera.manualOnly = false;
  store.ui.startPanelDismissed = false;
  store.demo.want = true;
  store.demo.seek = Math.max(0, Math.min(20, Number(seek) || 0));
  store.demo.active = true;
  store.demo.started = true;
  setDemoImage(null);
  store.demo.seq = 0;
  store.demo.seqApplied = 0;
  stopCamera(false);
  hideStartPanel();
  if (socketReady()) {
    send({ type: 'demo', enabled: true, seek: store.demo.seek });
    toast('Simulated feed running — the real gesture core is in control.', 'warning', 3000);
  }
}

export function stopDemo(notify = true) {
  store.demo.want = false;
  store.demo.active = false;
  store.demo.started = false;
  setDemoImage(null);
  store.demo.seqApplied = 0;
  if (notify) send({ type: 'demo', enabled: false });
  if (store.camera.stream && needsCameraFrames()) startCaptureLoop();
}

export function goToDemo(seek) {
  if (store.demo.active) {
    store.demo.seek = Math.max(0, Math.min(20, Number(seek) || 0));
    send({ type: 'demo', enabled: true, seek: store.demo.seek });
  } else {
    startDemo(seek);
  }
}

/* ------------------------------------------------------------------ panel */
export function hideStartPanel() {
  store.ui.startPanelDismissed = true;
  store.ui.forceStartPanel = false;
}

export function showStartPanel() {
  store.ui.startPanelDismissed = false;
  store.ui.forceStartPanel = true;
}

export function useMouseOnly() {
  store.camera.manualOnly = true;
  hideStartPanel();
  toast('Mouse drawing ready. Enable a camera anytime from the camera status pill.', 'info', 3200);
}
