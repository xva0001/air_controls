'use strict';

import { store } from '../core/store.js';
import { html } from '../core/html.js';
import { GESTURE_OPTIONS, POSE_INFO, POSE_ORDER, ROLE_INFO } from '../core/constants.js';
import {
  gestureEnabled,
  mappingRows,
  mappingWarnings,
  stablePose,
  toolGestures,
} from '../core/derive.js';
import { patchConfig, resetNaturalDefaults, setGestureInput } from '../services/config.js';
import { openDialog } from '../core/ui.js';
import { poseGlyph, icon } from './pictograms.js';

/** Gesture guide, on-stage cheat sheet and mapping controls. */

function rolesForPose(pose) {
  const roles = mappingRows()
    .filter((row) => row.value === pose)
    .map((row) => row.role.label);
  if (!roles.length && pose === 'fist') roles.push('Lift / stop');
  return roles;
}

export function GestureGuide({ compact = false, activePose = stablePose() } = {}) {
  return html`
    <div class=${`gesture-grid ${compact ? 'compact' : ''}`}>
      ${POSE_ORDER.map((pose) => {
        const roles = rolesForPose(pose);
        return html`
          <article class=${`gesture-card ${activePose === pose ? 'live' : ''}`} key=${pose}>
            ${poseGlyph(pose, { size: compact ? 30 : 46, live: activePose === pose, label: POSE_INFO[pose].label })}
            <div class="gesture-copy">
              <strong>${POSE_INFO[pose].label}${activePose === pose ? html`<span class="live-tag">LIVE</span>` : null}</strong>
              <span>${POSE_INFO[pose].how}</span>
              <div class="gesture-roles">
                ${roles.length
                  ? roles.map((role) => html`<em key=${role}>${role}</em>`)
                  : html`<em class="quiet">Not mapped</em>`}
              </div>
            </div>
          </article>
        `;
      })}
    </div>
  `;
}

export function GestureRail() {
  if (!store.ui.guideVisible) return null;
  if (!gestureEnabled()) {
    return html`
      <div class="gesture-rail off" aria-label="Gesture input off">
        <span class="rail-label">${icon('hand', 'icon tiny')} GESTURES</span>
        <span class="rail-off">Gesture input off — press G to re-enable</span>
        <button class="rail-close" type="button" aria-label="Hide gesture guide (H)" title="Hide guide (H)"
                onClick=${() => { store.ui.guideVisible = false; }}>×</button>
      </div>
    `;
  }
  const entries = toolGestures();
  const active = stablePose();
  return html`
    <div class="gesture-rail" aria-label="Gesture cheat sheet">
      <span class="rail-label">${icon('hand', 'icon tiny')} GESTURES</span>
      ${entries.map((entry) => html`
        <span class=${`rail-item ${active === entry.pose ? 'live' : ''}`} title=${entry.info.how} key=${entry.label + entry.pose}>
          ${poseGlyph(entry.pose, { size: 22, live: active === entry.pose, label: entry.info.label })}
          <span>${entry.label}</span>
        </span>
      `)}
      <button class="rail-close" type="button" aria-label="Hide gesture guide (H)" title="Hide guide (H)"
              onClick=${() => { store.ui.guideVisible = false; }}>×</button>
    </div>
  `;
}

export function GestureInputSwitch() {
  const on = store.config.gesture_input !== false;
  return html`
    <button id="gestureInputSwitch" class=${`switch ${on ? 'on' : ''}`} type="button"
            role="switch" aria-checked=${on ? 'true' : 'false'} aria-label="Gesture input"
            title=${`Gesture input ${on ? 'on' : 'off'} (G)`}
            onClick=${() => setGestureInput(!on)}>
      <span></span>
    </button>
  `;
}

export function GestureInputPill() {
  const on = store.config.gesture_input !== false;
  return html`
    <button id="gestureToggle" class=${`pill gesture-pill ${on ? 'on' : 'off'}`}
            type="button" data-tone=${on ? 'mint' : 'muted'}
            aria-pressed=${on ? 'true' : 'false'}
            aria-label=${`Gesture input ${on ? 'on' : 'off'}`}
            title=${`Toggle gesture input (G) — currently ${on ? 'on' : 'off'}`}
            onClick=${() => setGestureInput(!on)}>
      ${icon('hand', 'icon tiny')}
      <span>${on ? 'GESTURE ON' : 'GESTURE OFF'}</span>
      <kbd>G</kbd>
    </button>
  `;
}

export function MappingRow({ roleKey, id }) {
  const role = ROLE_INFO[roleKey];
  const value = store.config.gesture[roleKey];
  const natural = role.recommended.includes(value);
  return html`
    <label class=${`mapping-cell ${natural ? '' : 'unusual'}`} for=${id}>
      <span class="mapping-caption" title=${role.hint}>
        ${poseGlyph(value, { size: 24, label: POSE_INFO[value]?.label || value })}
        <span>${role.label}</span>
        ${natural
          ? html`<span class="natural-tag">NATURAL</span>`
          : html`<span class="unusual-tag" title=${role.hint}>CHECK</span>`}
      </span>
      <select id=${id} class="mapping-select" value=${value} aria-label=${role.label}
              onChange=${(event) => patchConfig({ gesture: { [roleKey]: event.target.value } }, 0)}>
        ${GESTURE_OPTIONS.map(([pose, label]) => html`
          <option value=${pose} selected=${pose === value}>${label}${role.recommended.includes(pose) ? ' ★' : ''}</option>
        `)}
      </select>
    </label>
  `;
}

export function MappingSection() {
  const warnings = mappingWarnings();
  return html`
    <section class="inspector-section mapping-section" aria-labelledby="mappingHeading">
      <div class="section-heading">
        <div><span class="eyebrow">MAPPING</span><h3 id="mappingHeading">Gesture bindings</h3></div>
        <button class="ghost-btn" type="button" title="Restore natural gesture bindings"
                onClick=${resetNaturalDefaults}>Natural defaults</button>
      </div>
      <div class="mapping-grid">
        ${MappingRow({ roleKey: 'draw_pose', id: 'mapDraw' })}
        ${MappingRow({ roleKey: 'click_pose', id: 'mapClick' })}
        ${MappingRow({ roleKey: 'right_click_pose', id: 'mapRight' })}
        ${MappingRow({ roleKey: 'nav_pose', id: 'mapNav' })}
        ${MappingRow({ roleKey: 'page_pose', id: 'mapPage' })}
      </div>
      ${warnings.length
        ? html`<div class="mapping-warnings">${warnings.map((text) => html`<p key=${text}>${icon('help', 'icon tiny')} ${text}</p>`)}</div>`
        : html`<p class="hint">★ marks the natural gesture for each action. Changes apply immediately.</p>`}
      <button class="guide-link" type="button" onClick=${() => openDialog('helpDialog')}>
        ${icon('spark', 'icon tiny')} Open the visual gesture guide (F1)
      </button>
    </section>
  `;
}
