'use strict';

import { store } from '../core/store.js';
import { html } from '../core/html.js';
import { cameraPill, gesturePill } from '../core/derive.js';
import { openDialog, toast } from '../core/ui.js';
import { setMode } from '../services/config.js';
import { showStartPanel } from '../services/camera.js';
import { GestureInputPill } from './gesture.js';
import { icon } from './pictograms.js';

export function TopBar() {
  const camera = cameraPill();
  const gesture = gesturePill();
  return html`
    <header class="topbar">
      <div class="brand" aria-label="AirCanvas">
        <span class="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 36 36"><path d="M20 29c3-3 10-10 5-19-8 4-13 15-9 19" /><path d="M14 20c4 0 8-1 11-4" /></svg>
        </span>
        <span class="brand-text"><strong>AirCanvas</strong><small>GESTURE STUDIO</small></span>
      </div>

      <nav class="mode-switch" role="tablist" aria-label="Interaction mode">
        ${['screen', 'mirror'].map((mode) => html`
          <button class=${`mode-tab ${store.config.mode === mode ? 'active' : ''}`}
                  data-mode=${mode} role="tab"
                  aria-selected=${store.config.mode === mode ? 'true' : 'false'}
                  aria-controls="stageCanvas"
                  onClick=${() => setMode(mode)}>
            ${icon(mode === 'screen' ? 'monitor' : 'camera')} ${mode === 'screen' ? 'Screen' : 'Mirror'}
          </button>
        `)}
      </nav>

      <div class="topbar-spacer"></div>

      <button class="pill" id="cameraPill" type="button" data-tone=${camera.tone}
              aria-label="Camera status and device selection"
              title="Camera status — click to choose a camera or the simulated feed"
              onClick=${() => {
                if (store.demo.active) {
                  toast('Simulated feed is active. Choose Enable camera to switch.', 'info');
                  return;
                }
                store.camera.manualOnly = false;
                showStartPanel();
              }}>
        <span class="dot"></span><span>${camera.text}</span>
      </button>

      ${store.config.gesture_input ? html`
        <div class="pill" id="gesturePill" data-tone=${gesture.tone} title="Currently recognised gesture">
          <span class="dot"></span><span>${gesture.text}</span>
        </div>
      ` : null}

      ${GestureInputPill()}

      <button class="icon-btn mobile-controls" id="toolsToggle" aria-label="Open tools" title="Tools"
              onClick=${() => toggleDrawerSafe('tools')}>
        ${icon('pen')}
      </button>
      <button class="icon-btn mobile-controls" id="controlsToggle" aria-label="Open controls" title="Controls"
              onClick=${() => toggleDrawerSafe('inspector')}>
        ${icon('settings')}
      </button>
      <button class="icon-btn" id="helpBtn" aria-label="Help and gesture guide" title="Help (F1)"
              onClick=${() => openDialog('helpDialog')}>
        ${icon('help')}
      </button>
      <span class=${`connection ${store.connected ? 'connected' : ''}`} id="connectionStatus"
            title="Local Python service connection">
        <span class="dot"></span><span>${store.connected ? 'LOCAL' : 'OFFLINE'}</span>
      </span>
    </header>
  `;
}

function toggleDrawerSafe(name) {
  // Imported lazily to avoid a circular import with the stage/input modules.
  import('../services/input.js').then((module) => module.toggleDrawer(name));
}
