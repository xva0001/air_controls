'use strict';

import { store } from '../core/store.js';
import { html } from '../core/html.js';
import { activeTool, toolHint } from '../core/derive.js';
import { openDialog, toast } from '../core/ui.js';
import { setTool, setBrushColor, setBrushWidth, setFlag } from '../services/config.js';
import { closeDrawers } from '../services/input.js';
import { exportPng } from '../render/stage.js';
import { send } from '../services/transport.js';
import { icon } from './pictograms.js';

const SWATCHES = [
  ['#ff6b57', 'Coral'], ['#f6c453', 'Amber'], ['#71d6b5', 'Mint'],
  ['#5aa9e6', 'Sky'], ['#c79bff', 'Violet'], ['#f4f1e8', 'Chalk'],
];

const TOOLS = [
  { key: 'draw', icon: 'pen', label: 'Draw', kbd: 'D' },
  { key: 'navigate', icon: 'navigate', label: 'Navigate', kbd: 'N' },
  { key: 'mouse', icon: 'cursor', label: 'Mouse', kbd: 'M' },
  { key: 'annotate', icon: 'pen', label: 'Annotate', kbd: 'A' },
  { key: 'track', icon: 'track', label: 'Track', kbd: 'T' },
];

export function ToolsPanel() {
  const screen = store.config.mode === 'screen';
  const tool = activeTool();
  const drawing = store.snapshot?.drawing || {};
  const strokes = (drawing.strokes || []).length;
  const brushHidden = !screen && tool === 'track';
  return html`
    <aside class="panel left-panel" id="leftPanel" aria-label="Drawing tools and workspace">
      <div class="panel-heading">
        <span class="eyebrow">WORKSPACE</span>
        <div class="panel-heading-row">
          <h2>Tools</h2>
          <button class="icon-btn panel-close" id="closeTools" aria-label="Close tools panel"
                  onClick=${() => closeDrawers()}>${icon('close')}</button>
        </div>
      </div>

      <div class="tool-list" id="toolList" role="toolbar" aria-label="Interaction tools">
        ${TOOLS.filter((item) => (screen ? ['draw', 'navigate', 'mouse'] : ['annotate', 'track']).includes(item.key)).map((item) => html`
          <button class=${`tool-btn ${tool === item.key ? 'active' : ''}`} data-tool=${item.key}
                  aria-pressed=${tool === item.key ? 'true' : 'false'}
                  onClick=${() => setTool(item.key)}>
            ${icon(item.icon)}<span>${item.label}</span><kbd>${item.kbd}</kbd>
          </button>
        `)}
      </div>
      <p class="hint" id="toolHint">${toolHint()}</p>

      <div class="divider"></div>

      ${brushHidden ? null : html`
        <section class="control-section" id="brushSection" aria-labelledby="brushHeading">
          <div class="section-heading">
            <span class="eyebrow" id="brushHeading">BRUSH</span>
            <code id="brushColorLabel">${String(store.config.brush_color).toUpperCase()}</code>
          </div>
          <div class="palette" role="group" aria-label="Brush colour">
            ${SWATCHES.map(([color, label]) => html`
              <button class=${`swatch ${String(store.config.brush_color).toLowerCase() === color ? 'active' : ''}`}
                      data-color=${color} style=${{ '--swatch': color }} aria-label=${label}
                      title=${label} onClick=${() => setBrushColor(color)}></button>
            `)}
          </div>
          <label class="range-row" for="brushWidth">
            <span>Brush size</span><output id="brushWidthValue">${Math.round(store.config.brush_width)} px</output>
          </label>
          <input id="brushWidth" type="range" min="2" max="18" step="1"
                 value=${Math.round(store.config.brush_width)} aria-label="Brush size"
                 onInput=${(event) => setBrushWidth(event.target.value)} />
        </section>
      `}

      <div class="setting-row">
        <div><span class="setting-title">Smart shapes</span><span class="setting-desc">Correct deliberate circles into clean vector circles.</span></div>
        <button class=${`switch ${store.config.auto_shapes ? 'on' : ''}`} id="smartShapes" type="button"
                role="switch" aria-checked=${store.config.auto_shapes ? 'true' : 'false'}
                aria-label="Smart shape correction"
                onClick=${() => {
                  const on = !store.config.auto_shapes;
                  setFlag('auto_shapes', on);
                  toast(on ? 'Smart shape correction enabled' : 'Freehand drawing — correction off', on ? 'success' : 'info', 1700);
                }}><span></span></button>
      </div>

      <div class="divider"></div>

      ${screen ? html`
        <section class="control-section" id="surfaceSection" aria-labelledby="surfaceHeading">
          <span class="eyebrow" id="surfaceHeading">DRAWING SURFACE</span>
          <div class="surface-segment" role="group" aria-label="Drawing surface">
            <button class="active" type="button" data-surface="canvas">Built-in</button>
            <button type="button" data-surface="overlay" disabled
                    title="Transparent desktop overlay is unavailable in browsers">Desktop ${icon('lock', 'icon tiny')}</button>
          </div>
          <p class="hint">A browser cannot create a click-through window above other apps. Use the desktop build for that surface.
            <a href="#" id="securityLink" onClick=${(event) => { event.preventDefault(); openDialog('securityDialog'); }}>Why?</a>
          </p>
        </section>
        <div class="divider"></div>
      ` : null}

      <span class="eyebrow">QUICK ACTIONS</span>
      <div class="quick-actions">
        ${[
          ['undo', 'undo', 'Undo', 'Undo'],
          ['redo', 'redo', 'Redo', 'Redo'],
          ['clear', 'trash', 'Clear', 'Clear drawing'],
          ['export', 'download', 'Export', 'Export PNG'],
        ].map(([action, iconName, label, title]) => html`
          <button class="quick-btn" data-action=${action} aria-label=${title} title=${title}
                  disabled=${action === 'undo' ? !drawing.can_undo : action === 'redo' ? !drawing.can_redo : action === 'clear' ? strokes === 0 : false}
                  onClick=${() => quickAction(action)}>
            ${icon(iconName)}<span>${label}</span>
          </button>
        `)}
      </div>

      <div class="spacer"></div>
      <div class="tip-card">
        <span class="tip-label">${icon(store.config.gesture_input ? 'spark' : 'cursor', 'icon tiny')} ${store.config.gesture_input ? 'HOLD STEADY' : 'MOUSE FALLBACK'}</span>
        <p>${store.config.gesture_input
          ? 'Pose stabilisation prevents accidental strokes and clicks. Press H for the gesture guide.'
          : 'Gesture input is off. Draw with the mouse, then press G to hand control back to the camera.'}</p>
      </div>
    </aside>
  `;
}

function quickAction(action) {
  if (action === 'undo') send({ type: 'action', name: 'undo' });
  else if (action === 'redo') send({ type: 'action', name: 'redo' });
  else if (action === 'clear') {
    send({ type: 'action', name: 'clear' });
    toast('Canvas cleared — Ctrl+Z restores it.', 'info', 2400);
  } else if (action === 'export') {
    exportPng();
  }
}
