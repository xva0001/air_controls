'use strict';

import { store } from '../core/store.js';

/** WebSocket transport.  Every feature sends semantic messages through here. */
export function send(payload) {
  const socket = store.ws;
  if (!socket || socket.readyState !== WebSocket.OPEN) return false;
  try {
    socket.send(JSON.stringify(payload));
    return true;
  } catch (_) {
    return false;
  }
}

export function socketReady() {
  return !!store.ws && store.ws.readyState === WebSocket.OPEN;
}
