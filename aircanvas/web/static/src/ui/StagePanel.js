'use strict';

import { store } from '../core/store.js';
import { html } from '../core/html.js';
import {
  fps,
  handVisible,
  inferenceLabel,
  mouseFallbackActive,
  shortcutHint,
  smartPill,
  stageHeading,
  startPanelState,
  statusText,
  trackingPill,
  trackedCount,
} from '../core/derive.js';
import { enableCamera, startDemo, useMouseOnly } from '../services/camera.js';
import { icon } from './pictograms.js';
import { GestureRail } from './gesture.js';

export function StagePanel() {
  const heading = stageHeading();
  const smart = smartPill();
  const tracking = trackingPill();
  const start = startPanelState();
  return html`
    <section class="center-column" aria-label="Interaction stage">
      <header class="stage-heading">
        <div>
          <span class="eyebrow" id="stageEyebrow">${heading.eyebrow}</span>
          <h1 id="stageTitle">${heading.title}</h1>
          <p id="stageDescription">${heading.description}</p>
        </div>
        <div class="stage-chips">
          <span class="pill" id="smartPill" data-tone=${smart.tone}><span class="dot"></span><span>${smart.text}</span></span>
          <span class="pill" id="trackingPill" data-tone=${tracking.tone}><span class="dot"></span><span>${tracking.text}</span></span>
        </div>
      </header>

      <div class="stage-shell" id="stageShell">
        <canvas id="stageCanvas" tabindex="0"
                aria-label="AirCanvas interaction stage: draw with a fingertip or the mouse">
          Your browser cannot display the AirCanvas canvas. Use the keyboard shortcuts and controls instead.
        </canvas>

        <div class="stage-chips-overlay" aria-live="polite">
          <span class="canvas-chip" id="stageModeChip">${stageMode()}</span>
          ${store.demo.active ? html`<span class="canvas-chip warning" id="demoChip">SIMULATED</span>` : null}
          ${mouseFallbackActive() ? html`<span class="canvas-chip warning" id="fallbackChip">MOUSE FALLBACK</span>` : null}
          ${store.config.mode === 'mirror' ? html`<span class="canvas-chip right" id="trackChip">${trackedCount()} TRACKED</span>` : null}
        </div>

        <div class="stage-tools">
          <button class=${`stage-tool ${store.ui.guideVisible ? 'active' : ''}`} type="button"
                  aria-pressed=${store.ui.guideVisible ? 'true' : 'false'}
                  title="Show or hide the gesture guide (H)"
                  onClick=${() => { store.ui.guideVisible = !store.ui.guideVisible; }}>
            ${icon('hand', 'icon tiny')} GUIDE <kbd>H</kbd>
          </button>
        </div>

        ${GestureRail()}

        ${start.shown ? html`
          <div class="start-panel" id="startPanel" role="dialog" aria-labelledby="startPanelTitle" aria-modal="false">
            <div class="start-icon">${icon('camera')}</div>
            <h2 id="startPanelTitle">${start.title}</h2>
            <p id="startPanelBody">${start.body}</p>
            <div class="start-actions">
              <button class="btn primary" id="startCameraBtn" type="button" onClick=${() => enableCamera()}>
                ${icon('camera')} Enable camera
              </button>
              <button class="btn" id="startDemoBtn" type="button" onClick=${() => startDemo(0)}>
                ${icon('spark')} Simulated feed
              </button>
              <button class="btn ghost" id="startMouseBtn" type="button" onClick=${() => useMouseOnly()}>
                Draw with mouse
              </button>
            </div>
            <p class="fineprint">No camera? You can still draw with the mouse and try every reversible action.</p>
          </div>
        ` : null}

        ${Toast()}
      </div>

      <footer class="stage-footer">
        <span class="status-inline"><span class="dot" id="statusDot" style=${{ background: handVisible() ? 'var(--mint)' : 'var(--amber)' }}></span><span id="statusMessage" aria-live="polite">${statusText()}</span></span>
        <span class="shortcut-hint" id="shortcutHint">${shortcutHint()}</span>
        <span class="mono" id="stageStats">${fps()} fps · ${inferenceLabel()}</span>
      </footer>
    </section>
  `;
}

function stageMode() {
  const tool = (store.config.mode === 'mirror' ? store.config.mirror_tool : store.config.tool) || '';
  return `${store.config.mode === 'mirror' ? 'MIRROR' : 'SCREEN'} / ${tool.toUpperCase()}`;
}

function Toast() {
  const data = store.ui.toast;
  if (!data) return null;
  return html`
    <div class="toast" id="toast" role="status" aria-live="polite" data-tone=${data.tone}>${data.message}</div>
  `;
}
