'use strict';

import { store } from '../core/store.js';
import { html } from '../core/html.js';
import { closeDialog } from '../core/ui.js';
import { enableCamera, startDemo, useMouseOnly } from '../services/camera.js';
import { GestureGuide } from './gesture.js';
import { icon } from './pictograms.js';

export function Dialogs() {
  return html`
    <dialog id="welcomeDialog" class="modal" onClick=${(event) => {
      if (event.target === event.currentTarget) closeWelcome();
    }}>
      <div class="modal-card welcome">
        <div class="modal-top">
          <div class="brand small">
            <span class="brand-mark"><svg viewBox="0 0 36 36"><path d="M20 29c3-3 10-10 5-19-8 4-13 15-9 19" /><path d="M14 20c4 0 8-1 11-4" /></svg></span>
            <span class="brand-text"><strong>AirCanvas</strong><small>GESTURE STUDIO</small></span>
          </div>
          <button class="icon-btn" id="closeWelcome" aria-label="Close welcome" onClick=${() => closeWelcome()}>${icon('close')}</button>
        </div>
        <span class="eyebrow">WELCOME</span>
        <h2>Touch the air.<br />Draw the world.</h2>
        <p class="lede">One shared gesture engine, two ways to work. Use your webcam for direct manipulation, or explore every feature with a deterministic simulated feed.</p>
        <div class="welcome-cards">
          <div class="welcome-card"><span class="badge coral">${icon('pen')}</span><strong>Point to draw</strong><p>Hold your index finger steady. Deliberate circles are corrected automatically.</p></div>
          <div class="welcome-card"><span class="badge mint">${icon('hand')}</span><strong>One hand at a time</strong><p>With two hands in view, AirCanvas locks onto one and waits before switching.</p></div>
          <div class="welcome-card"><span class="badge amber">${icon('navigate')}</span><strong>Swipe with intent</strong><p>Hold an open palm, then swipe. Three fingers navigate pages.</p></div>
        </div>
        <p class="privacy"><span class="dot mint"></span> Local by design · keyboard + mouse fallback at every step</p>
        <div class="welcome-actions">
          <button class="btn" id="welcomeMouse" onClick=${welcomeMouse}>Draw with mouse</button>
          <button class="btn" id="welcomeDemo" onClick=${welcomeDemo}>${icon('spark')} Explore simulated feed</button>
          <button class="btn primary" id="welcomeCamera" onClick=${welcomeCamera}>${icon('camera')} Enable camera</button>
        </div>
        <p class="fineprint">Camera access requires localhost or HTTPS and your permission. Images are processed in memory by the local service.</p>
      </div>
    </dialog>

    <dialog id="helpDialog" class="modal" onClick=${backdropClose('helpDialog')}>
      <div class="modal-card help">
        <div class="modal-top">
          <span class="eyebrow">FIELD GUIDE</span>
          <button class="icon-btn" id="closeHelp" aria-label="Close help" onClick=${() => closeDialog('helpDialog')}>${icon('close')}</button>
        </div>
        <h2>How AirCanvas works</h2>
        <p class="lede">Six short gestures, all stabilised over several frames. Nothing fires on a single noisy frame, and every action has a keyboard or mouse alternative.</p>
        <${GestureGuide} />
        <div class="help-columns">
          <section>
            <h3>KEYBOARD</h3>
            <dl>
              <dt>1 / 2</dt><dd>Screen / Mirror mode</dd>
              <dt>D / N / M</dt><dd>Draw / Navigate / Mouse</dd>
              <dt>A / T</dt><dd>Annotate / Track</dd>
              <dt>G</dt><dd>Gesture input on / off</dd>
              <dt>H or ?</dt><dd>Show / hide the gesture guide</dd>
              <dt>Ctrl+Z</dt><dd>Undo</dd>
              <dt>Ctrl+Shift+Z</dt><dd>Redo</dd>
              <dt>Ctrl+S</dt><dd>Export PNG</dd>
              <dt>F1</dt><dd>This guide</dd>
            </dl>
          </section>
          <section>
            <h3>BROWSER LIMITS</h3>
            <ul>
              <li>No OS cursor, global shortcuts or transparent desktop layer.</li>
              <li>Camera needs a user gesture and localhost / HTTPS.</li>
              <li>Background tabs may throttle camera processing.</li>
              <li>Gesture input off: mouse and keyboard stay fully usable.</li>
              <li>Desktop build integrates native mouse and navigation.</li>
            </ul>
          </section>
        </div>
        <div class="modal-actions"><button class="btn primary" id="helpDone" onClick=${() => closeDialog('helpDialog')}>Got it</button></div>
      </div>
    </dialog>

    <dialog id="securityDialog" class="modal" onClick=${backdropClose('securityDialog')}>
      <div class="modal-card help">
        <div class="modal-top">
          <span class="eyebrow">BROWSER SECURITY</span>
          <button class="icon-btn" id="closeSecurity" aria-label="Close security explanation" onClick=${() => closeDialog('securityDialog')}>${icon('close')}</button>
        </div>
        <h2>Why some desktop features stop at the browser</h2>
        <p class="lede">A web page is sandboxed by design. These restrictions are real limits, not missing AirCanvas code.</p>
        <ul class="security-list">
          <li><strong>Camera permission.</strong> <code>getUserMedia</code> requires localhost or HTTPS and an explicit click.</li>
          <li><strong>No transparent desktop overlay.</strong> A page cannot paint over other applications or become click-through.</li>
          <li><strong>No OS input.</strong> JavaScript cannot move the system cursor or inject global keyboard shortcuts.</li>
          <li><strong>Tab lifecycle.</strong> Background throttling can pause camera frames and recognition.</li>
        </ul>
        <p>The PySide6 desktop build provides native mouse, system navigation and a transparent overlay using a separate consent gate. Both interfaces share the same gesture, drawing and tracking core.</p>
        <div class="modal-actions"><button class="btn primary" id="securityDone" onClick=${() => closeDialog('securityDialog')}>Understood</button></div>
      </div>
    </dialog>
  `;
}

function backdropClose(id) {
  return (event) => {
    if (event.target === event.currentTarget) closeDialog(id);
  };
}

export function closeWelcome(skipPanel = false) {
  closeDialog('welcomeDialog');
  try {
    localStorage.setItem('aircanvas_welcomed', '1');
  } catch (_) { /* private mode */ }
  if (!skipPanel) {
    store.camera.manualOnly = false;
    store.ui.startPanelDismissed = false;
  }
}

function welcomeCamera() {
  closeWelcome(true);
  enableCamera();
}

function welcomeDemo() {
  closeWelcome(true);
  startDemo(0);
}

function welcomeMouse() {
  closeWelcome(true);
  useMouseOnly();
  document.getElementById('stageCanvas')?.focus();
}

