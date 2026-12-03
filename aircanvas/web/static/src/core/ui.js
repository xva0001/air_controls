'use strict';

import { store } from './store.js';

/** Small presentational helpers used by services and components. */

export function toast(message, tone = 'info', ttl = 2800) {
  store.ui.toast = { message, tone, at: performance.now() };
  clearTimeout(store.ui.toastTimer);
  store.ui.toastTimer = setTimeout(() => {
    store.ui.toast = null;
    store.ui.toastTimer = null;
  }, ttl);
}

export function clearToast() {
  clearTimeout(store.ui.toastTimer);
  store.ui.toastTimer = null;
  store.ui.toast = null;
}

export function openDialog(id) {
  const dialog = document.getElementById(id);
  if (!dialog) return;
  try {
    dialog.showModal();
  } catch (_) {
    dialog.setAttribute('open', '');
  }
}

export function closeDialog(id) {
  const dialog = document.getElementById(id);
  if (!dialog) return;
  try {
    dialog.close();
  } catch (_) {
    dialog.removeAttribute('open');
  }
}

export function toggleDialog(id) {
  const dialog = document.getElementById(id);
  if (!dialog) return;
  if (dialog.open) closeDialog(id);
  else openDialog(id);
}

export function setToggle(el, on) {
  if (!el) return;
  el.classList.toggle('on', !!on);
  el.setAttribute('aria-checked', on ? 'true' : 'false');
}
