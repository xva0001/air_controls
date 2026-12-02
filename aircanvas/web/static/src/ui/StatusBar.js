'use strict';

import { store } from '../core/store.js';
import { html } from '../core/html.js';

export function StatusBar() {
  const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
  return html`
    <footer class="statusbar">
      <div class="statusbar-left"><span class="eyebrow">AIRCANVAS</span><span class="version">v1.1</span></div>
      <span class="statusbar-center">Local service: <code id="serviceUrl">${`${protocol}://${location.host}/ws`}</code></span>
      <span class="statusbar-right"><span id="serviceState">${store.connected ? 'connected' : 'connecting'}</span> · keyboard + mouse fallback</span>
    </footer>
  `;
}
