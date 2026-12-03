'use strict';

/** Shared view constants for the Vue client. */

export const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

export const GESTURE_LABELS = {
  none: 'No hand', point: 'Point', pinch: 'Pinch', peace: 'Two fingers',
  open_palm: 'Open palm', fist: 'Fist', three: 'Three fingers', unknown: 'Unknown',
};

export const POSE_ORDER = ['point', 'pinch', 'peace', 'three', 'open_palm', 'fist'];

export const POSE_INFO = {
  point: {
    label: 'Point',
    how: 'Index finger up, other fingers curled.',
    short: 'Draw · annotate · move',
  },
  pinch: {
    label: 'Pinch',
    how: 'Touch the thumb and index tips together.',
    short: 'Click · drag · remove',
  },
  peace: {
    label: 'Two fingers',
    how: 'Index and middle up, ring and pinky curled.',
    short: 'Right-click',
  },
  three: {
    label: 'Three fingers',
    how: 'Index, middle and ring up; pinky curled.',
    short: 'Page swipe',
  },
  open_palm: {
    label: 'Open palm',
    how: 'Spread all five fingers, palm facing the camera.',
    short: 'Hold, then swipe',
  },
  fist: {
    label: 'Fist',
    how: 'Curl all fingers; thumb rests across the palm.',
    short: 'Lift the pen · stop',
  },
};

/** Roles shown in the mapping grid, with the gestures that feel natural. */
export const ROLE_INFO = {
  draw_pose: {
    label: 'Draw / annotate',
    recommended: ['point', 'pinch'],
    hint: 'Point is the most direct pen gesture.',
  },
  click_pose: {
    label: 'Left click',
    recommended: ['pinch', 'three'],
    hint: 'Pinch mirrors a physical mouse button.',
  },
  right_click_pose: {
    label: 'Right click',
    recommended: ['peace', 'three'],
    hint: 'Two fingers is the trackpad right-click.',
  },
  nav_pose: {
    label: 'Navigation arm',
    recommended: ['open_palm'],
    hint: 'An open palm is easy to hold on purpose.',
  },
  page_pose: {
    label: 'Page swipe',
    recommended: ['three', 'peace'],
    hint: 'Three fingers matches trackpad page navigation.',
  },
};

export const NATURAL_GESTURE_DEFAULTS = {
  draw_pose: 'point',
  click_pose: 'pinch',
  right_click_pose: 'peace',
  nav_pose: 'open_palm',
  page_pose: 'three',
};

export const GESTURE_OPTIONS = POSE_ORDER.map((pose) => [pose, POSE_INFO[pose].label]);

/** Contextual cheat-sheet used by the on-stage gesture rail. */
export const TOOL_GESTURES = {
  draw: [['point', 'Draw'], ['fist', 'Lift / stop']],
  mouse: [['point', 'Move'], ['pinch', 'Click / drag'], ['peace', 'Right-click']],
  navigate: [['open_palm', 'Hold + swipe'], ['three', 'Page swipe']],
  annotate: [['point', 'Annotate'], ['fist', 'Lift / stop']],
  track: [['point', 'Draw a loop'], ['pinch', 'Remove marker']],
};

export const DEFAULT_CONFIG = {
  mode: 'screen', tool: 'draw', mirror_tool: 'track',
  auto_shapes: true, show_landmarks: true, mirror_camera: true,
  show_camera_pip: true, gesture_input: true,
  brush_color: '#ff6b57', brush_width: 5,
  hand_backend: 'mediapipe', hand_model_path: '', hand_detector_path: '', hand_device: 'auto',
  gesture: {
    smoothing: 0.55, pinch_sensitivity: 1.0, stability_frames: 5, transition_settle_ms: 60,
    nav_sensitivity: 1.0, nav_hold_ms: 280, nav_cooldown_ms: 1000,
    right_click_hold_ms: 420, cursor_smoothing: 0.62, edge_margin: 0.12,
    dominant_hand: 'auto', left_handed: false,
    draw_pose: 'point', click_pose: 'pinch', right_click_pose: 'peace',
    nav_pose: 'open_palm', page_pose: 'three', show_gesture_trail: true,
    selection_hold_ms: 260, click_rearm_ms: 160, drag_threshold: 0.012,
  },
};
