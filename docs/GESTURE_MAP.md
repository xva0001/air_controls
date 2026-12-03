# AirCanvas — Gesture Mapping Table

This document is the authoritative interaction vocabulary. Defaults are also encoded in `aircanvas/config.py` and can be changed from **Mapping** in either interface.

---

## 1. Static pose vocabulary

MediaPipe provides 21 landmarks. AirCanvas computes finger extension from joint angles (PIP angle ≥ 148°, tip farther from the wrist than the PIP) and a pinch ratio from `distance(thumb tip, index tip) / palm_scale`.

| Pose | Visual description | Detection rule (summary) | Typical meaning |
| --- | --- | --- | --- |
| **Point** | Index extended, middle/ring/pinky curled | Index extended; other three not extended; thumb–index gap above pinch threshold | Draw / annotate / position the air cursor |
| **Pinch** | Thumb and index tips touch | `pinch_ratio < 0.28 + 0.14 × sensitivity`, index extended | Left click; hold to drag; pinch a marker to remove |
| **Two fingers** | Index + middle extended, ring/pinky curled | Index and middle extended; ring/pinky not | Right-click hold |
| **Open palm** | Four or five fingers extended | At least four extended including index, middle and ring | Navigation arming / rest / cancel |
| **Fist** | Closed hand, no extended fingers | Extended count ≤ 1 and not a pinch | End a stroke / release intent |
| **Three fingers** | Index + middle + ring extended | Index/middle/ring extended; pinky not | Page swipe (previous / next) |

Classification priority is **pinch → open palm → three → two fingers → point → fist**. Requiring an extended index for pinch prevents a closed fist with the thumb across the palm from becoming a click.

### Temporal stabilisation

- Default `stability_frames = 5`.
- A pose becomes stable only when a majority (≥ 3/5) of the recent frames agree.
- `held_s` reports how long the stable pose has persisted.
- A missing hand resets the stable pose after 180 ms, preventing a ghost hold.
- The stabiliser is shared; it is not reimplemented in the web client.

### Multi-hand selection (hand lock)

MediaPipe can return two hands. Per-frame ranking by score makes the pointer jump when both are visible, so `HandSelector` adds a temporal lock:

- The first useful hand is acquired immediately.
- While that hand remains visible, it stays selected even if the other hand scores higher.
- A switch to another hand requires **four consecutive confirmation frames** (`HandSelector.switch_frames`) and returns no hand during that short confirmation, so the pointer never teleports.
- A configured dominant hand (Left/Right) filters candidates; the lock follows that preference.
- A brief dropout (≤ 280 ms) does not lose the lock; a unique handedness label is enough to keep identity after fast movement.
- `hand_selection` in the snapshot reports `count`, `locked`, `switching`, `handedness` and a human label such as `2 hands · locked Right`.

Both inspectors show this label. Two-hand mode is intentionally single-hand for now: the pointer is one, so a second hand cannot fight over it.

### Gesture input gate

`AppConfig.gesture_input` is a master switch (web **INPUT → Gesture input**; desktop **LIVE INPUT → Gesture input**; both use keyboard `G`). When false:

- Camera frames may keep running for the mirror preview, but hand inference is skipped.
- Active strokes/mouse presses are released, the pointer is hidden and the nav hint says gesture input is off.
- The canvas accepts mouse drawing; in **Mouse/Navigate** tools it behaves as an explicit fallback.
- Mirror tracking continues to update existing markers, because tracking is not a hand gesture.

### Click stability

The mouse controller now latches a click:

- A click must be released for `click_rearm_ms` (default 160 ms) before another click can start, so a one-frame pinch flicker cannot emit two clicks.
- While the press stays inside `drag_threshold` (default 0.012 normalised units), the reported pointer is frozen at the press origin; real movement starts the drag.
- A one-frame pointer jump larger than 0.32 normalised units is rejected as a hand-identity switch.
- Browser frames are paced by an acknowledgement id: only one frame is in flight, and the server keeps only the newest pending frame. Stale-frame backlogs no longer produce delayed, sticky pointer movement.

---

## 2. Contextual mapping table

### Screen mode

| Active tool | Stable gesture | Context / extra condition | Action | Feedback |
| --- | --- | --- | --- | --- |
| **Draw** | Point | Stable; stroke starts after stabilisation | Begin / continue a freehand stroke | Coral halo, finger cursor, live path |
| Draw | any other pose / hand lost | Stroke active | End stroke; optional smart-circle check | Corrected stroke event + toast |
| **Navigate** | Open palm | Hold 280 ms, then move > `0.115 / sensitivity` in one axis | Swipe up → scroll up; down → scroll down; left → Back; right → Forward | Compass progress ring, armed state, toast |
| Navigate | Three fingers | Same hold; horizontal dominant movement | Swipe left → previous page; right → next page | Page label + toast |
| Navigate | Any non-nav pose | — | Disarm; anchor resets | Hint returns to arming instruction |
| **Mouse** | Pinch | Stable click pose; latched with a 160 ms re-arm | Left button down; release when no longer pinched | Cursor changes, click ripple |
| Mouse | Pinch + movement | While held and beyond the tremor radius | Drag | Pressed cursor, ripple |
| Mouse | Two fingers | Held 420 ms | Right-click once | Blue ripple, partial-two-finger cursor |
| Mouse | Any pose | — | Cursor follows the index pointer | Virtual or OS cursor |
| Draw / Navigate / Mouse | Fist / open palm / no hand | — | Ends any active mouse press; no stuck button | Release event |

**Navigation action mapping:** the semantic actions are `scroll_up`, `scroll_down`, `back`, `forward`, `page_prev`, `page_next`. The desktop native bridge maps these to mouse-wheel/Alt+Left/Alt+Right/PageUp/PageDown when *System navigation* is enabled. The web interface cannot send OS shortcuts; it shows the gesture feedback and documents the limitation.

**Mouse mapping:** desktop *Control OS mouse* is off by default and prompts for confirmation. The web interface always provides a virtual cursor and click ripples; it cannot move the OS cursor.

### Mirror mode

| Active tool | Stable gesture | Context / extra condition | Action | Feedback |
| --- | --- | --- | --- | --- |
| **Annotate** | Point | Stable | Draw on the video surface | Strokes aligned to the displayed frame |
| Annotate | Pinch | — | Remove a marker under the fingertip (if any) | Marker disappears; toast |
| **Track** | Point | Draw a loop around an object, close it and hold 260 ms | Acquire object; initialise CSRT | Mint loop trace, progress ring, “Object locked” |
| Track | Point | Loop too small/open | Reject with hint | Amber hint; no marker |
| Track | Pinch | Marker under pointer | Remove marker | Row/marker removal |
| Track | any | Marker lost after occlusion | Attempt recovery for 2.4 s | Amber “occluded / searching” state |
| Track | any | Marker repeatedly at frame edge | Confirm out of view; stop | “Left camera view” toast |
| Track | any | Marker recovered | Resume tracking | Mint state + “re-acquired” toast |

Manual marker removal is also available in the **Tracked objects** list. Removing the last marker is not destructive to the drawing.

When a loop closes, the active hand is **pinned**: the other hand (for example one holding the object) cannot take over mid-selection. The tracker then waits briefly for the looping hand to leave the selected box before initialising CSRT, so the hand is not baked into the object's appearance template. The loop label changes to **Move your hand away to start tracking**; after clearing (or a 1 s timeout) the marker starts. A scale/center drift guard rejects a box that suddenly jumps or grows into the hand/background.

---

## 3. Deliberate movement and error prevention

Navigation is the gesture most vulnerable to accidental activation, so it uses five independent guards:

1. The **Navigate tool** must be active (or the gesture role must be mapped and used in that tool).
2. The open palm must be **stable** for several frames.
3. The pose must be **held** for `nav_hold_ms` (default 280 ms).
4. The anchor continuously follows the hand while arming, so ordinary repositioning does not count as a swipe. Movement after arming must exceed the displacement threshold.
5. After the hold, a 60 ms settle and **two consecutive frames** must agree on the direction; a single noisy frame cannot choose the axis. The swipe then fires **once**, requires the pose to be released and waits for the cooldown (default 1 s).

A common implementation mistake is to use a single-frame velocity threshold; this would fire on hand jitter and natural hand repositioning. AirCanvas deliberately separates “arming” from “swiping”.

For drawing, the stabiliser, a 60 ms pose-settle gate and the requirement that the pointer is moving (not just a single point) reduce accidental dots. The settle gate applies to starting a stroke or click, not to loop tracking, so selection can still start immediately. A single-point stroke is discarded with reason `single point`.

---

## 4. Smart circle recognition

| Parameter | Default | Meaning |
| --- | --- | --- |
| Minimum points | 12 | Avoids trying to fit a tiny dot |
| Minimum path length | 0.14 normalised units | Rejects short ticks |
| Closure | best trailing-half distance ≤ 0.24 × bbox diagonal | Accepts natural overshoot |
| Angular coverage | ≥ 72% of 12 bins | Requires most of a loop |
| Circularity | ≥ 0.48 | Tolerant of hand wobble |
| Aspect ratio | 0.55–1.9 | Supports wide stages and 16:9 video |
| Fit confidence | ≥ 0.54 | Rejects ambiguous loops |
| Output | 96-point closed circle | Committed as `kind="circle"`, `corrected=true` |

The renderer draws corrected strokes as true physical circles even when the canvas is not square. Turn **Smart shapes** off in the toolbar/inspector to preserve every freehand wobble. The option applies to new strokes; existing committed strokes are preserved and undoable.

---

## 5. Customisation

Each role can be assigned one of the static poses (except “none”/“unknown”):

| Role | Default | Config key | UI location |
| --- | --- | --- | --- |
| Draw / annotate | Point | `gesture.draw_pose` | Mapping grid (both interfaces) |
| Left click | Pinch | `gesture.click_pose` | Mapping grid |
| Right click | Two fingers | `gesture.right_click_pose` | Mapping grid |
| Navigation arm | Open palm | `gesture.nav_pose` | Mapping grid |
| Page swipe | Three fingers | `gesture.page_pose` | Mapping grid; **Natural defaults** restores it |

The mapping grid marks a **★** on the recommended (natural) gesture for each role and shows a pictogram of the current choice. A `CHECK` tag appears when a non-natural gesture is assigned; **Natural defaults** restores the table above. Each role also has a one-line explanation, so the mapping is legible without memorising the original gesture map.

Other controls:

| Setting | Default | Range | Effect |
| --- | --- | --- | --- |
| Pinch sensitivity | 1.00 | 55–180% | Larger tolerates a wider thumb–index gap |
| Pointer smoothing | 0.62 | 0–95% | Higher = calmer but more lag (One Euro filter cutoff) |
| Navigation hold | 280 ms | 120–900 ms | Longer = more deliberate arming |
| Pose stability | 5 frames | 3–11 | Larger = fewer false positives, more latency |
| Pose settle | 60 ms | 0–300 ms | New pose must be stable this long before a stroke/click starts; suppresses transition misreads |
| Edge reach | 12% | 0–30% | Uses a smaller central camera area, so canvas edges are reachable without moving the hand to the camera border |
| Click re-arm | 160 ms | 60–600 ms | Longer blocks duplicate clicks after a flicker |
| Drag threshold | 0.012 | 0–0.06 | Movement below this stays a click, not a micro-drag |
| Right-click hold | 420 ms | 200–1500 ms | Longer = more deliberate right click |
| Dominant hand | Auto | Auto / Left / Right | Prefers that hand; the hand lock keeps it while visible |
| Left-handed layout | Off | On/Off | Moves the gesture inspector to the left and the tool rail to the right (web and desktop); handedness itself never inverts drawing coordinates |
| Mirror camera | On | On/Off | Selfie view; capture/display share the same origin |
| Show landmarks | On | On/Off | Skeleton overlay only; recognition is unaffected |

All settings are validated and persisted by `AppConfig` (desktop profile JSON; server-side per web session, reset on a new browser session).

---

## 6. Keyboard and mouse alternatives

Every primary action has a non-gesture path:

- Draw/annotate with the mouse by choosing the tool and drawing directly on the stage.
- When gesture input is off, the camera is not running, or no hand is visible, the mouse can draw in the Mouse/Navigate tools too. Track stays gesture-only because a mouse loop is ambiguous.
- Mode/tool shortcuts (`1`, `2`, `D`, `N`, `M`, `A`, `T`).
- `G` toggles gesture input; `H` or `?` toggles the on-stage gesture guide.
- Undo/redo (`Ctrl+Z`, `Ctrl+Shift+Z`/`Ctrl+Y`) and export (`Ctrl+S`).
- Tracking markers can be removed with an explicit × button; clear-all uses a button.
- Navigation actions are available as UI state and desktop OS shortcuts; no gesture is required to open/use the app.
- Camera errors have Retry and Simulated feed fallbacks.
- Onboarding/help is accessible with `F1` and the help button.

---

## 7. Known gesture limitations

- Handedness labels can be ambiguous in occluded/edge frames. The temporal hand lock keeps the current hand while it is visible; the dominant-hand setting can bias the initial choice.
- A mitten, glove or very dim lighting can reduce landmark quality.
- A physical circle drawn on a 16:9 camera is a normalised ellipse; recognition tolerates this, and the corrected result is rendered as a circle.
- Pinch is defined by thumb–index proximity plus index extension. A user who pinches with a curled index may prefer remapping or increasing sensitivity.
- Two-finger right-click and three-finger page swipe are now distinct; context still decides which role is active.
- Selection is deliberately two-phase (loop + hold) and can feel slower than a single pinch; this is the main trade-off for accidental activation resistance.
- A single 2D webcam gives relative, not metric, depth. AirCanvas does not use depth for clicks; see the note in [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md#monocular-depth).
