'use strict';

import { store } from '../core/store.js';
import { els } from '../core/dom.js';
import { canMouseDraw } from '../core/derive.js';
import { toast, openDialog, closeDialog } from '../core/ui.js';
import { send } from './transport.js';
import {
  startCaptureLoop,
  stopCaptureLoop,
  useMouseOnly,
  hideStartPanel,
} from './camera.js';
import {
  setMode,
  setTool,
  toggleGestureInput,
} from './config.js';
import { exportPng, syncCanvasSize, activeRect } from '../render/stage.js';

/** Pointer drawing, hover tracking, keyboard shortcuts and responsive drawers. */

const MOVE_INTERVAL = 22;
let blockedToastAt = 0;

export function bindStagePointer(canvas) {
  if (!canvas) return;
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('pointerenter', (event) => {
    store.mouse.inside = true;
    updateMousePosition(event);
  });
  canvas.addEventListener('pointerleave', (event) => {
    if (event.buttons === 0) {
      store.mouse.inside = false;
      store.trail = [];
    }
  });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
}

function updateMousePosition(event) {
  const point = pointFromCanvas(event);
  if (!point) {
    store.mouse.inside = false;
    return;
  }
  store.mouse.x = point.x;
  store.mouse.y = point.y;
  store.mouse.inside = true;
  store.mouse.lastMove = performance.now();
}

function onPointerDown(event) {
  if (event.button !== 0) return;
  updateMousePosition(event);
  if (!canMouseDraw()) {
    const now = performance.now();
    if (now - blockedToastAt > 4000) {
      blockedToastAt = now;
      toast('A hand is controlling the canvas. Lower it, press G to switch gesture input off, or use the Draw tool.', 'info', 3600);
    }
    return;
  }
  const point = pointFromCanvas(event);
  if (!point) return;
  event.preventDefault();
  try {
    els.stageCanvas.setPointerCapture(event.pointerId);
  } catch (_) { /* pointer capture is best-effort */ }
  store.drawingSession = {
    pointerId: event.pointerId,
    last: point,
    lastSent: performance.now(),
  };
  store.pointerCapture = event.pointerId;
  send({ type: 'pointer', phase: 'start', x: point.x, y: point.y });
}

function onPointerMove(event) {
  updateMousePosition(event);
  const session = store.drawingSession;
  if (!session || event.pointerId !== session.pointerId) return;
  const point = latestPoint(event);
  if (!point) return;
  const now = performance.now();
  if (now - session.lastSent < MOVE_INTERVAL) return;
  session.lastSent = now;
  session.last = point;
  send({ type: 'pointer', phase: 'move', x: point.x, y: point.y });
}

function onPointerUp(event) {
  const session = store.drawingSession;
  if (!session || (event.pointerId !== undefined && event.pointerId !== session.pointerId)) return;
  store.drawingSession = null;
  store.pointerCapture = 0;
  try {
    els.stageCanvas.releasePointerCapture(session.pointerId);
  } catch (_) { /* released already */ }
  send({ type: 'pointer', phase: 'end' });
}

function latestPoint(event) {
  const coalesced = typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : [];
  return pointFromCanvas(coalesced.length ? coalesced[coalesced.length - 1] : event);
}

function pointFromCanvas(event) {
  if (!els.stageCanvas) return null;
  const rect = els.stageCanvas.getBoundingClientRect();
  return pointFromActive(event, rect);
}

function pointFromActive(event, rect) {
  const active = activeRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  if (!active) return { x: 0.5, y: 0.5 };
  if (x < active.x || x > active.x + active.w || y < active.y || y > active.y + active.h) {
    return null;
  }
  return {
    x: Math.max(0, Math.min(1, (x - active.x) / active.w)),
    y: Math.max(0, Math.min(1, (y - active.y) / active.h)),
  };
}

/* ------------------------------------------------------------------ keyboard */
export function bindKeyboard() {
  window.addEventListener('keydown', onKeyDown);
}

function onKeyDown(event) {
  const tag = event.target?.tagName;
  const isForm = ['INPUT', 'SELECT', 'TEXTAREA'].includes(tag);
  if (isForm && event.key !== 'Escape') return;
  const key = event.key.toLowerCase();
  const modalOpen = !!document.querySelector('dialog[open]');
  if (modalOpen && key !== 'escape' && key !== 'f1') return;

  if (event.ctrlKey || event.metaKey) {
    if (key === 'z') {
      event.preventDefault();
      send({ type: 'action', name: event.shiftKey ? 'redo' : 'undo' });
    } else if (key === 'y') {
      event.preventDefault();
      send({ type: 'action', name: 'redo' });
    } else if (key === 's') {
      event.preventDefault();
      exportPng();
    }
    return;
  }
  if (event.altKey) return;

  if (key === '1') { event.preventDefault(); setMode('screen'); }
  else if (key === '2') { event.preventDefault(); setMode('mirror'); }
  else if (key === 'd' && store.config.mode === 'screen') setTool('draw');
  else if (key === 'n' && store.config.mode === 'screen') setTool('navigate');
  else if (key === 'm' && store.config.mode === 'screen') setTool('mouse');
  else if (key === 'a' && store.config.mode === 'mirror') setTool('annotate');
  else if (key === 't' && store.config.mode === 'mirror') setTool('track');
  else if (key === 'g') {
    event.preventDefault();
    toggleGestureInput();
  } else if (key === 'h' || event.key === '?') {
    event.preventDefault();
    store.ui.guideVisible = !store.ui.guideVisible;
  } else if (key === 'f1') {
    event.preventDefault();
    openDialog('helpDialog');
  } else if (key === 'escape') {
    closeDialog('helpDialog');
    closeDialog('securityDialog');
    closeDialog('welcomeDialog');
    closeDrawers();
    if (!els.startPanel?.hidden && store.camera.status !== 'error') hideStartPanel();
  } else if (key === 'delete' || key === 'backspace') {
    if (!isForm) {
      event.preventDefault();
      send({ type: 'action', name: 'clear' });
      toast('Canvas cleared — Ctrl+Z restores it.', 'info', 2200);
    }
  }
}

/* ------------------------------------------------------------------ layout */
export function toggleDrawer(name) {
  const isTools = name === 'tools';
  const openClass = isTools ? 'tools-open' : 'inspector-open';
  const opening = !document.body.classList.contains(openClass);
  closeDrawers();
  document.body.classList.toggle(openClass, opening);
  if (els.drawerBackdrop) els.drawerBackdrop.hidden = !opening;
}

export function closeDrawers(keep) {
  if (keep !== 'tools') document.body.classList.remove('tools-open');
  if (keep !== 'inspector') document.body.classList.remove('inspector-open');
  if (els.drawerBackdrop) els.drawerBackdrop.hidden = true;
}

export function closeDrawersIfMobile() {
  if (window.innerWidth <= 820) closeDrawers();
}

export function bindLayout() {
  window.addEventListener('resize', () => {
    if (window.innerWidth > 1120) closeDrawers();
    syncCanvasSize();
  });
  const shell = els.stageShell;
  if (shell && typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(() => syncCanvasSize());
    observer.observe(shell);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopCaptureLoop();
    } else if (store.camera.stream) {
      startCaptureLoop();
    }
  });
  if (els.drawerBackdrop) els.drawerBackdrop.addEventListener('click', () => closeDrawers());
}

export function cleanup() {
  stopCaptureLoop();
  if (store.camera.stream) store.camera.stream.getTracks().forEach((track) => track.stop());
  if (store.ws) {
    try { store.ws.close(); } catch (_) { /* already closed */ }
  }
}

export { useMouseOnly };
