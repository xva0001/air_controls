'use strict';

import { defineComponent, onMounted, ref, watch, watchEffect } from '../../vendor/vue.runtime.esm-browser.prod.js';
import { store } from '../core/store.js';
import { html } from '../core/html.js';
import { els } from '../core/dom.js';
import {
  confidencePercent,
  fps,
  handSelection,
  inferenceLabel,
  pinchLabel,
  gestureEnabled,
  gestureLabel,
} from '../core/derive.js';
import { send } from '../services/transport.js';
import { closeDrawers } from '../services/input.js';
import {
  patchConfig,
  setFlag,
  setTuning,
} from '../services/config.js';
import {
  refreshCameraDevices,
  selectCameraDevice,
  showStartPanel,
} from '../services/camera.js';
import { drawHandPreview } from '../render/hand-preview.js';
import { GestureInputSwitch, MappingSection } from './gesture.js';
import { icon } from './pictograms.js';

export function Inspector() {
  return html`
    <aside class="panel inspector" id="inspector" aria-label="Gesture and system controls">
      <div class="inspector-header">
        <div><span class="eyebrow">LIVE INPUT</span><h2>Hand & gesture</h2></div>
        <button class="icon-btn panel-close" id="closeInspector" aria-label="Close controls panel"
                onClick=${() => closeDrawers()}>${icon('close')}</button>
      </div>

      <${HandCard} />
      ${store.config.mode === 'mirror' ? html`<${TrackSection} />` : null}

      <div class="divider"></div>

      <section class="inspector-section gesture-master" aria-labelledby="gestureInputHeading">
        <div class="section-heading">
          <div><span class="eyebrow">INPUT</span><h3 id="gestureInputHeading">Gesture input</h3></div>
          <kbd class="kbd-chip">G</kbd>
        </div>
        <div class="setting-row compact">
          <div>
            <span class="setting-title">${gestureEnabled() ? 'Camera gestures on' : 'Camera gestures off'}</span>
            <span class="setting-desc">When off, camera frames are ignored and the canvas falls back to mouse and keyboard.</span>
          </div>
          ${GestureInputSwitch()}
        </div>
      </section>

      <div class="divider"></div>
      <${MappingSection} />
      <div class="divider"></div>
      <${TuningSection} />
      <div class="divider"></div>
      <${SystemSection} />

      <div class="spacer"></div>
      <p class="service-note">Shared Python core · frames never leave this machine</p>
    </aside>
  `;
}

const HandCard = defineComponent({
  name: 'HandCard',
  setup() {
    onMounted(() => drawHandPreview(store.snapshot));
    watchEffect(() => {
      const snapshot = store.snapshot;
      // Track the master switch so the preview repaints even before a server
      // snapshot arrives.
      void store.config.gesture_input;
      if (els.handCanvas) drawHandPreview(snapshot);
    });
    return () => html`
      <section class="hand-card" aria-label="Live hand input">
        <canvas id="handCanvas" width="300" height="146" aria-label="Live hand landmark preview"></canvas>
        <div class="hand-state">
          <strong id="gestureName">${gestureHint()}</strong>
          <span class="pill" id="confidencePill" data-tone=${confidenceTone()}>
            <span class="dot"></span><span>${confidenceText()}</span>
          </span>
        </div>
        <div class="hand-selection ${handSelection().switching ? 'switching' : ''}">
          ${icon('hand', 'icon tiny')}
          <span>${handSelectionDescription()}</span>
        </div>
        <div class="metrics">
          <div class="metric"><strong id="metricFps">${fps()}</strong><span>FPS</span></div>
          <div class="metric"><strong id="metricLatency">${inferenceLabel()}</strong><span>INFERENCE</span></div>
          <div class="metric"><strong id="metricPinch">${pinchLabel()}</strong><span>PINCH</span></div>
        </div>
      </section>
    `;
  },
});

function gestureHint() {
  if (!gestureEnabled()) return 'Gesture input off';
  return gestureLabel();
}

function confidenceText() {
  if (!gestureEnabled() || !store.snapshot?.hand?.visible) return 'CONF —';
  return `CONF ${confidencePercent()}%`;
}

function confidenceTone() {
  if (!gestureEnabled() || !store.snapshot?.hand?.visible) return 'muted';
  return confidencePercent() >= 75 ? 'mint' : 'amber';
}

function handSelectionDescription() {
  if (!gestureEnabled()) return 'Camera gestures are paused';
  const info = handSelection();
  if (!info.count) return 'No hand in view';
  if (info.switching) return `${info.label} — hold one hand steady to lock`;
  if (info.count > 1) return `${info.label} — the pointer stays with that hand`;
  return info.label;
}

function TrackSection() {
  const tracks = store.snapshot?.tracks || [];
  return html`
    <section class="inspector-section" id="trackingSection" aria-labelledby="trackingHeading">
      <div class="section-heading">
        <div><span class="eyebrow">MIRROR MODE</span><h3 id="trackingHeading">Tracked objects</h3></div>
        <button class="icon-btn small" id="clearTracks" aria-label="Remove all tracking markers"
                title="Remove all markers" onClick=${() => send({ type: 'action', name: 'clear_tracks' })}>
          ${icon('trash')}
        </button>
      </div>
      <div id="trackList" class="track-list">
        ${tracks.length ? tracks.map((track) => TrackRow(track)) : null}
      </div>
      <p class="hint" id="trackEmpty" hidden=${tracks.length > 0}>
        No objects tracked. Choose Track and draw a loop around an object.
      </p>
    </section>
  `;
}

function TrackRow(track) {
  const color = track.status === 'tracking'
    ? 'var(--mint)'
    : ['occluded', 'reacquiring'].includes(track.status) ? 'var(--amber)' : 'var(--danger)';
  return html`
    <div class="track-row" key=${track.id}>
      <span class="dot" style=${{ background: color }}></span>
      <div class="track-main">
        <strong>${track.label || `Object ${track.id}`}</strong>
        <span style=${{ color }}>${String(track.status || '').replaceAll('_', ' ').toUpperCase()}</span>
      </div>
      <button class="icon-btn small" aria-label=${`Remove ${track.label || 'marker'}`} title="Remove marker"
              onClick=${() => send({ type: 'action', name: 'remove_track', id: track.id })}>×</button>
    </div>
  `;
}

const TuningSection = defineComponent({
  name: 'TuningSection',
  setup() {
    return () => {
      const g = store.config.gesture;
      return html`
        <section class="inspector-section" aria-labelledby="tuningHeading">
          <div class="section-heading"><div><span class="eyebrow">TUNING</span><h3 id="tuningHeading">Sensitivity & stability</h3></div></div>
          <label class="range-row" for="pinchSensitivity"><span>Pinch sensitivity</span><output id="pinchSensitivityValue">${Math.round(g.pinch_sensitivity * 100)}%</output></label>
          <input id="pinchSensitivity" type="range" min="55" max="180" value=${Math.round(g.pinch_sensitivity * 100)}
                 aria-label="Pinch sensitivity" onInput=${(event) => setTuning('pinch_sensitivity', Number(event.target.value) / 100)} />
          <label class="range-row" for="cursorSmoothing"><span>Pointer smoothing</span><output id="cursorSmoothingValue">${Math.round(g.cursor_smoothing * 100)}%</output></label>
          <input id="cursorSmoothing" type="range" min="0" max="95" value=${Math.round(g.cursor_smoothing * 100)}
                 aria-label="Pointer smoothing" onInput=${(event) => setTuning('cursor_smoothing', Number(event.target.value) / 100)} />
          <label class="range-row" for="edgeReach"><span>Edge reach</span><output id="edgeReachValue">${Math.round((g.edge_margin || 0) * 100)}%</output></label>
          <input id="edgeReach" type="range" min="0" max="30" value=${Math.round((g.edge_margin || 0) * 100)}
                 aria-label="Camera edge reach" onInput=${(event) => setTuning('edge_margin', Number(event.target.value) / 100)} />
          <p class="hint">Higher uses a smaller central camera area, so the canvas edges are easier to reach.</p>
          <label class="range-row" for="navHold"><span>Navigation hold</span><output id="navHoldValue">${Math.round(g.nav_hold_ms)} ms</output></label>
          <input id="navHold" type="range" min="120" max="900" step="10" value=${Math.round(g.nav_hold_ms)}
                 aria-label="Navigation hold time" onInput=${(event) => setTuning('nav_hold_ms', Number(event.target.value))} />
          <label class="range-row" for="poseStability"><span>Pose stability</span><output id="poseStabilityValue">${Math.round(g.stability_frames)} frames</output></label>
          <input id="poseStability" type="range" min="3" max="11" value=${Math.round(g.stability_frames)}
                 aria-label="Pose stability frames" onInput=${(event) => setTuning('stability_frames', Number(event.target.value))} />
          <label class="range-row" for="poseSettle"><span>Pose settle</span><output id="poseSettleValue">${Math.round(g.transition_settle_ms || 0)} ms</output></label>
          <input id="poseSettle" type="range" min="0" max="200" step="10" value=${Math.round(g.transition_settle_ms || 0)}
                 aria-label="Pose transition settle" onInput=${(event) => setTuning('transition_settle_ms', Number(event.target.value))} />
          <p class="hint">A new pose must survive this long before it can start a stroke or click; higher reduces transition misreads.</p>
          <label class="range-row" for="clickRearm"><span>Click re-arm</span><output id="clickRearmValue">${Math.round(g.click_rearm_ms)} ms</output></label>
          <input id="clickRearm" type="range" min="60" max="600" step="20" value=${Math.round(g.click_rearm_ms)}
                 aria-label="Click re-arm delay" onInput=${(event) => setTuning('click_rearm_ms', Number(event.target.value))} />
          <p class="hint">Longer re-arm blocks duplicate clicks when a pinch flickers.</p>
        </section>
      `;
    };
  },
});

const SystemSection = defineComponent({
  name: 'SystemSection',
  setup() {
    const modelPath = ref(store.config.hand_model_path || '');
    watch(() => store.config.hand_model_path, (value) => { modelPath.value = value || ''; });
    onMounted(() => { refreshCameraDevices(); });
    return () => {
      const state = handModelState();
      return html`
        <section class="inspector-section" aria-labelledby="systemHeading">
          <div class="section-heading"><div><span class="eyebrow">SYSTEM</span><h3 id="systemHeading">Camera & control</h3></div></div>
          ${ToggleRow({
            id: 'mirrorCamera', title: 'Mirror camera', desc: 'Selfie view; overlays share the same origin.',
            on: store.config.mirror_camera, onChange: () => setFlag('mirror_camera', !store.config.mirror_camera),
          })}
          ${ToggleRow({
            id: 'showLandmarks', title: 'Show landmarks', desc: 'Hand skeleton over the feed.',
            on: store.config.show_landmarks, onChange: () => setFlag('show_landmarks', !store.config.show_landmarks),
          })}
          ${ToggleRow({
            id: 'leftHanded', title: 'Left-handed layout', desc: 'Move controls to the left side.',
            on: store.config.gesture.left_handed,
            onChange: () => {
              const on = !store.config.gesture.left_handed;
              setTuning('left_handed', on);
              document.body.classList.toggle('left-handed', on);
            },
          })}

          <label class="select-row" for="dominantHand">Dominant hand
            <select id="dominantHand" value=${store.config.gesture.dominant_hand}
                    onChange=${(event) => setTuning('dominant_hand', event.target.value)}>
              <option value="auto" selected=${store.config.gesture.dominant_hand === 'auto'}>Auto detect</option>
              <option value="right" selected=${store.config.gesture.dominant_hand === 'right'}>Right hand</option>
              <option value="left" selected=${store.config.gesture.dominant_hand === 'left'}>Left hand</option>
            </select>
          </label>
          <p class="hint">With two hands in view, AirCanvas locks onto one and only switches after a short confirmation.</p>

          <label class="select-row" for="cameraDevice">Camera device
            <select id="cameraDevice" value=${store.camera.deviceId}
                    onChange=${(event) => selectCameraDevice(event.target.value)}>
              <option value="">Default camera</option>
              ${store.camera.devices.map((device) => html`
                <option value=${device.id} selected=${device.id === store.camera.deviceId}>${device.label}</option>
              `)}
            </select>
          </label>
          <button class="ghost-btn wide" type="button"
                  onClick=${() => { closeDrawers(); showStartPanel(); }}>
            ${icon('camera', 'icon tiny')} Camera / simulated feed…
          </button>

          <label class="select-row" for="handModel">Hand landmark model
            <select id="handModel" value=${store.config.hand_backend}
                    onChange=${onHandModelChange}>
              ${[['mediapipe', 'MediaPipe Hands'], ['rtmpose', 'RTMPose-Hand'], ['yolo_pose', 'YOLO Pose (21-kp)']].map(([value, label]) => html`
                <option value=${value} selected=${store.config.hand_backend === value}>${label}</option>
              `)}
            </select>
          </label>
          <label class="model-path-row" for="handModelPath">Server model path
            <input id="handModelPath" type="text" spellcheck="false" autocomplete="off"
                   placeholder="Optional .onnx / .zip / .pt path"
                   value=${modelPath.value}
                   onInput=${(event) => { modelPath.value = event.target.value; }}
                   onChange=${() => patchConfig({ hand_model_path: modelPath.value.trim() }, 0)}
                   onKeydown=${(event) => { if (event.key === 'Enter') event.target.blur(); }} />
          </label>
          <p class=${`service-note hand-model-status ${state.cls}`} id="handModelStatus" title=${state.title}>${state.text}</p>

          <div class="native-note">
            ${icon('lock')}
            <p><strong>Desktop-only:</strong> OS cursor, system navigation and a transparent overlay are blocked by browser security. Use the PySide6 build for native control.</p>
          </div>
        </section>
      `;
    };
  },
});

function ToggleRow({ id, title, desc, on, onChange }) {
  return html`
    <div class="setting-row compact">
      <div><span class="setting-title">${title}</span><span class="setting-desc">${desc}</span></div>
      <button class=${`switch ${on ? 'on' : ''}`} id=${id} type="button" role="switch"
              aria-checked=${on ? 'true' : 'false'} aria-label=${title} onClick=${onChange}><span></span></button>
    </div>
  `;
}

function onHandModelChange(event) {
  const backend = event.target.value;
  const allowed = { mediapipe: ['.task'], rtmpose: ['.onnx', '.zip', '.tflite'], yolo_pose: ['.pt'] }[backend] || [];
  let path = store.config.hand_model_path || '';
  if (path && !allowed.some((ext) => path.toLowerCase().endsWith(ext))) path = '';
  patchConfig({ hand_backend: backend, hand_model_path: path }, 0);
}

function handModelState() {
  const status = store.snapshot?.status || {};
  const selected = store.config.hand_backend;
  const entries = status.hand_backends || [];
  const info = entries.find((entry) => entry.key === selected) || status.hand_backend;
  if (!info) return { text: 'Hand model status unavailable', cls: '', title: '' };
  const text = info.available
    ? `● ${info.label} ready`
    : `○ ${info.label}: ${info.reason}${info.requires ? ` · ${info.requires}` : ''}`;
  return { text, cls: info.available ? 'ready' : 'unavailable', title: info.note || '' };
}
