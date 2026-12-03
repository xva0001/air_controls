'use strict';

import { html } from '../core/html.js';

/** Inline sprite icons (the symbol sheet lives in index.html). */
export function icon(name, cls = 'icon') {
  return html`<svg class=${cls} aria-hidden="true" focusable="false"><use href=${`#i-${name}`} /></svg>`;
}

const FINGERS = {
  index: { base: [19, 23], ext: [[19, 15], [19, 6]], curl: [[20, 21], [23, 19]] },
  middle: { base: [24, 22], ext: [[24, 13], [24, 4]], curl: [[25, 20], [28, 18]] },
  ring: { base: [29, 23], ext: [[29, 15], [29, 7]], curl: [[30, 21], [33, 19]] },
  pinky: { base: [33, 26], ext: [[34, 19], [35, 12]], curl: [[34, 24], [37, 23]] },
  thumb: { base: [15, 29], ext: [[11, 27], [7, 20]], curl: [[15, 29], [18, 32]], pinch: [[12, 25], [18, 9]] },
};

const EXTENDED = {
  point: ['index'],
  pinch: ['index'],
  peace: ['index', 'middle'],
  three: ['index', 'middle', 'ring'],
  open_palm: ['index', 'middle', 'ring', 'pinky', 'thumb'],
  fist: [],
};

function fingerPolyline(name, pose) {
  const finger = FINGERS[name];
  const extended = (EXTENDED[pose] || []).includes(name);
  if (name === 'thumb' && pose === 'pinch') {
    return `${finger.base[0]},${finger.base[1]} ${finger.pinch.map(([x, y]) => `${x},${y}`).join(' ')}`;
  }
  const path = extended ? finger.ext : finger.curl;
  return `${finger.base[0]},${finger.base[1]} ${path.map(([x, y]) => `${x},${y}`).join(' ')}`;
}

/**
 * Stylised five-finger pictogram for a gesture.  Active fingers are coral,
 * curled fingers are dim, which makes the pose readable at 22 px.
 */
export function poseGlyph(pose, { size = 34, live = false, muted = false, label = '' } = {}) {
  const extended = EXTENDED[pose] || [];
  const activeStroke = live ? '#ff8f7c' : '#f07157';
  const dimStroke = muted ? '#4b433b' : '#766b5f';
  const palmStroke = muted ? '#3d3731' : '#5c534a';
  const cls = ['pose-glyph', live ? 'live' : '', muted ? 'muted' : ''].filter(Boolean).join(' ');
  return html`
    <svg class=${cls} viewBox="0 0 48 48" width=${size} height=${size}
         role="img" aria-label=${label || pose} focusable="false">
      ${live ? html`<circle cx="24" cy="24" r="22" fill="rgba(240,113,87,.12)" stroke="rgba(240,113,87,.45)" stroke-width="1" />` : null}
      <path d="M15 25 Q14 21 18 21 L31 21 Q36 21 36 27 L36 34 Q36 41 28 42 L21 42 Q15 42 13 35 Z"
            fill=${live ? 'rgba(240,113,87,.10)' : 'rgba(255,255,255,.025)'}
            stroke=${palmStroke} stroke-width="2" stroke-linejoin="round" />
      ${Object.keys(FINGERS).map((name) => html`
        <polyline points=${fingerPolyline(name, pose)}
                  fill="none"
                  stroke=${extended.includes(name) || (name === 'thumb' && pose === 'pinch') ? activeStroke : dimStroke}
                  stroke-width=${extended.includes(name) ? 2.9 : 2.2}
                  stroke-linecap="round" stroke-linejoin="round" />
      `)}
      ${pose === 'pinch' ? html`
        <circle cx="19" cy="6" r="2.2" fill=${activeStroke} />
        <circle cx="18" cy="9" r="2.2" fill=${activeStroke} />
        <path d="M18 10 Q21 13 25 12" fill="none" stroke=${activeStroke} stroke-width="1.2" stroke-dasharray="2 2" />
      ` : null}
    </svg>
  `;
}
