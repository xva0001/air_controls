"""Gesture mapping and intentional-motion debouncing for screen navigation."""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import Any

from .config import GestureSettings, Pose
from .geometry import Point, clamp, map_axis
from .models import GestureReading, HandObservation, NavTelemetry


class NavAction(str, Enum):
    SCROLL_UP = "scroll_up"
    SCROLL_DOWN = "scroll_down"
    BACK = "back"
    FORWARD = "forward"
    PAGE_PREV = "page_prev"
    PAGE_NEXT = "page_next"


NAV_LABELS = {
    NavAction.SCROLL_UP.value: "Scroll up",
    NavAction.SCROLL_DOWN.value: "Scroll down",
    NavAction.BACK.value: "Back",
    NavAction.FORWARD.value: "Forward",
    NavAction.PAGE_PREV.value: "Previous page",
    NavAction.PAGE_NEXT.value: "Next page",
}


@dataclass
class NavEvent:
    action: str
    direction: str
    pose: str
    at: float

    @property
    def label(self) -> str:
        return NAV_LABELS.get(self.action, self.action.replace("_", " ").title())


class NavigationController:
    """Swipe recogniser that resists accidental hand movement.

    Safety layers: the navigate tool must be active, a deliberate pose must be
    stable, an anchor must be held briefly, a minimum displacement is required,
    only one action fires per swipe, and a cooldown limits repeats.
    """

    def __init__(self, settings: GestureSettings | None = None) -> None:
        self.settings = settings or GestureSettings()
        self.reset()

    def update_settings(self, settings: GestureSettings) -> None:
        self.settings = settings

    def reset(self) -> None:
        self._pose = Pose.NONE.value
        self._anchor: Point | None = None
        self._armed_at: float | None = None
        self._armed_since: float | None = None
        self._last_emit = -999.0
        self._await_release = False
        self._last_action = ""
        self._last_action_at = -999.0
        self._last_pointer = Point(0.5, 0.5)
        self._last_direction = ""
        self._pending_direction = ""
        self._pending_count = 0

    @property
    def cooldown_remaining(self) -> float:
        # The caller supplies monotonic "now"; this helper is filled by update.
        return max(0.0, self._cooldown_until - self._now) if hasattr(self, "_cooldown_until") else 0.0

    def update(
        self,
        pose: str,
        pointer: Point,
        now: float,
        *,
        enabled: bool = True,
    ) -> tuple[NavEvent | None, NavTelemetry]:
        self._now = now
        self._last_pointer = pointer
        if not enabled:
            self.reset()
            return None, NavTelemetry(hint="Switch to Navigate to use swipes")
        nav_pose = self.settings.nav_pose
        page_pose = self.settings.page_pose
        eligible_poses = (nav_pose, page_pose)
        eligible = pose in eligible_poses
        if not eligible:
            # Any non-eligible pose counts as releasing the navigation pose,
            # including point/peace, not just fist/none.
            self._await_release = False
            self._pose = pose
            self._anchor = None
            self._armed_at = None
            self._armed_since = None
            self._pending_direction = ""
            self._pending_count = 0
            self._last_direction = ""
            return None, self._telemetry(0.0, "Hold an open palm, then swipe", now)

        if pose != self._pose:
            # Open-palm and three-finger poses often flicker into each other.
            # Once a swipe is being armed, keep the original command pose until
            # the user releases, instead of resetting the anchor mid-gesture.
            if self._armed_at is not None and not self._await_release and self._pose in eligible_poses:
                pose = self._pose
            else:
                self._pose = pose
                self._anchor = pointer
                self._armed_at = now
                self._armed_since = None
                self._await_release = False
                self._last_direction = ""
                self._pending_direction = ""
                self._pending_count = 0
        if self._anchor is None or self._armed_at is None:
            self._anchor = pointer
            self._armed_at = now
            self._armed_since = None

        hold_s = self.settings.nav_hold_ms / 1000.0
        elapsed = now - self._armed_at
        armed = elapsed >= hold_s and not self._await_release
        progress = min(1.0, elapsed / max(hold_s, 0.01))
        # A short settle window after the ring fills: the hand has just stopped
        # moving for the hold, and its residual tremor must not pick a random
        # direction.  The anchor is not moved during this window, so a
        # deliberate swipe immediately after the hold still counts.
        settle_s = 0.06
        threshold = 0.115 / max(0.5, self.settings.nav_sensitivity)
        settling = False
        if not armed:
            # Movement during the arming hold must not count as a swipe;
            # otherwise ordinary repositioning would trigger navigation.
            self._anchor = pointer
            self._armed_since = None
        elif self._armed_since is None:
            self._armed_since = now
            self._anchor = pointer
            settling = True
        elif now - self._armed_since < settle_s:
            settling = (
                abs(pointer.x - self._anchor.x) < threshold * 0.4
                and abs(pointer.y - self._anchor.y) < threshold * 0.4
            )
        dx = pointer.x - self._anchor.x
        dy = pointer.y - self._anchor.y

        event: NavEvent | None = None
        cooldown = self.settings.nav_cooldown_ms / 1000.0
        still_cooling = now - self._last_emit < cooldown
        direction = ""
        action = ""
        if armed and not settling and not still_cooling and max(abs(dx), abs(dy)) >= threshold:
            if pose == page_pose:
                if abs(dx) >= abs(dy) * 0.75:
                    direction = "left" if dx < 0 else "right"
                    action = NavAction.PAGE_PREV.value if dx < 0 else NavAction.PAGE_NEXT.value
            else:
                if abs(dx) > abs(dy) * 1.05:
                    direction = "left" if dx < 0 else "right"
                    action = NavAction.BACK.value if dx < 0 else NavAction.FORWARD.value
                elif abs(dy) > abs(dx) * 1.05:
                    direction = "up" if dy < 0 else "down"
                    action = NavAction.SCROLL_UP.value if dy < 0 else NavAction.SCROLL_DOWN.value
        if direction:
            # Two consecutive frames must agree; a single noisy frame cannot
            # choose the swipe axis.
            if direction == self._pending_direction:
                self._pending_count += 1
            else:
                self._pending_direction = direction
                self._pending_count = 1
            if action and self._pending_count >= 2:
                event = NavEvent(action=action, direction=direction, pose=pose, at=now)
                self._last_emit = now
                self._last_action = action
                self._last_action_at = now
                self._last_direction = direction
                self._await_release = True
                self._cooldown_until = now + cooldown
                self._anchor = pointer
                self._armed_at = now
                self._armed_since = None
                self._pending_direction = ""
                self._pending_count = 0
        else:
            self._pending_direction = ""
            self._pending_count = 0

        hint = "Swipe deliberately in a direction"
        if self._await_release:
            hint = "Release the pose to re-arm"
        elif elapsed < hold_s:
            hint = "Hold to arm navigation"
        elif pose == page_pose:
            hint = "Swipe left / right for previous / next page"
        else:
            hint = "Swipe up, down, left or right"
        telemetry = self._telemetry(progress, hint, now)
        if self._await_release and armed:
            telemetry.armed = True
        return event, telemetry

    def _telemetry(self, progress: float, hint: str, now: float) -> NavTelemetry:
        return NavTelemetry(
            armed=bool(self._armed_at is not None) and progress >= 1.0 and not self._await_release,
            progress=progress,
            pose=self._pose,
            last_action=self._last_action,
            last_action_age_s=max(0.0, now - self._last_action_at)
            if self._last_action_at > -900
            else 99.0,
            hint=hint,
        )


class GestureMapper:
    """Maps poses/hand positions to application-space interaction data."""

    def __init__(self, settings: GestureSettings | None = None) -> None:
        self.settings = settings or GestureSettings()

    def update(self, settings: GestureSettings) -> None:
        self.settings = settings

    def pointer(self, hand: HandObservation | None, gesture: GestureReading | None = None) -> Point:
        if hand is None:
            return Point(0.5, 0.5)
        # The index fingertip is the most direct manipulation point; during a
        # pinch the point just behind the tip is steadier.
        if gesture is not None and gesture.stable == Pose.PINCH.value:
            return hand.index_tip.lerp(hand.landmarks[6], 0.35)
        return hand.pointer

    def nav_pointer(self, hand: HandObservation | None) -> Point:
        if hand is None:
            return Point(0.5, 0.5)
        return hand.palm_center

    def viewport(self, point: Point, margin: float | None = None) -> Point:
        """Map camera-normalised coordinates to the interaction viewport.

        ``margin`` insets the usable camera area proportionally.  The default
        comes from ``gesture.edge_margin`` so a user can make the canvas edges
        easier to reach without moving the hand to the literal camera border.
        """
        if margin is None:
            margin = float(getattr(self.settings, "edge_margin", 0.0) or 0.0)
        margin = max(0.0, min(0.30, margin))
        return Point(map_axis(point.x, margin), map_axis(point.y, margin))

    def role_for_pose(self, pose: str) -> str | None:
        if pose == self.settings.draw_pose:
            return "draw"
        if pose == self.settings.click_pose:
            return "click"
        if pose == self.settings.right_click_pose:
            return "right_click"
        if pose == self.settings.nav_pose:
            return "navigate"
        if pose == self.settings.page_pose:
            return "page"
        return None

    def pose_for_role(self, role: str) -> str:
        return {
            "draw": self.settings.draw_pose,
            "click": self.settings.click_pose,
            "right_click": self.settings.right_click_pose,
            "navigate": self.settings.nav_pose,
            "page": self.settings.page_pose,
        }.get(role, Pose.UNKNOWN.value)

    @staticmethod
    def clamp_point(point: Point) -> Point:
        return Point(clamp(point.x), clamp(point.y))


@dataclass
class MouseUpdate:
    point: Point
    mapped: Point
    pressed: bool
    events: list[dict[str, Any]]
    hint: str = ""


class MouseController:
    """Tool-specific pinch click/drag + two-finger right-click state machine.

    The controller deliberately treats a click as a *latched* action:
    a press is followed by a short re-arm period, so a one-frame pose flicker
    cannot emit two clicks.  While the press is still inside the tremor radius,
    the reported pointer is frozen at the press origin, which prevents a click
    from drifting into a micro-drag.
    """

    def __init__(self, settings: GestureSettings | None = None) -> None:
        self.settings = settings or GestureSettings()
        self._pressed = False
        self._right_armed_at: float | None = None
        self._right_sent = False
        self._last_left_event_at = -999.0
        self._last_right_event_at = -999.0
        self._armed = True
        self._released_at: float | None = None
        self._press_origin: Point | None = None

    @property
    def rearm_seconds(self) -> float:
        return max(0.0, self.settings.click_rearm_ms / 1000.0)

    def update_settings(self, settings: GestureSettings) -> None:
        self.settings = settings

    def reset(self) -> None:
        self._pressed = False
        self._right_armed_at = None
        self._right_sent = False
        self._armed = True
        self._released_at = None
        self._press_origin = None

    def release(self, now: float) -> list[dict[str, Any]]:
        events: list[dict[str, Any]] = []
        if self._pressed:
            events.append({"kind": "mouse_left_up", "at": now})
            self._pressed = False
        self._right_armed_at = None
        self._right_sent = False
        self._armed = False
        self._released_at = None
        self._press_origin = None
        return events

    def update(
        self,
        gesture: GestureReading | None,
        point: Point,
        now: float,
        *,
        enabled: bool = True,
    ) -> MouseUpdate:
        mapped = point
        if not enabled:
            events = self.release(now)
            return MouseUpdate(point, mapped, False, events, "Mouse control is available in Mouse tool")
        pose = gesture.stable if gesture else Pose.NONE.value
        raw = gesture.raw if gesture else Pose.NONE.value
        held_s = float(getattr(gesture, "held_s", 0.0) or 0.0) if gesture else 0.0
        pose_ready = held_s * 1000.0 >= float(self.settings.transition_settle_ms)
        events: list[dict[str, Any]] = []
        click_pose = self.settings.click_pose
        right_pose = self.settings.right_click_pose
        # ``set_tool`` may release with a wall clock while a caller supplies a
        # synthetic timeline.  Clamp a future re-arm stamp instead of locking
        # the click path until wall-clock catches up.
        if self._released_at is not None and self._released_at > now + 1.0:
            self._released_at = now
        if (
            not self._pressed
            and not self._armed
            and self._released_at is not None
            and now - self._released_at >= self.rearm_seconds
        ):
            self._armed = True

        if pose != click_pose:
            if self._pressed:
                self._pressed = False
                self._press_origin = None
                events.append({"kind": "mouse_left_up", "x": point.x, "y": point.y, "at": now})
                self._released_at = now
                self._armed = False
            elif self._released_at is None:
                self._released_at = now
        elif (
            not self._pressed
            and self._armed
            and pose_ready
            and now - self._last_left_event_at > 0.18
        ):
            self._pressed = True
            self._armed = False
            self._press_origin = point
            self._last_left_event_at = now
            events.append({"kind": "mouse_left_down", "x": point.x, "y": point.y, "at": now})

        if pose == right_pose:
            if self._right_armed_at is None:
                self._right_armed_at = now
                self._right_sent = False
            held = now - self._right_armed_at
            if (
                not self._right_sent
                and held >= self.settings.right_click_hold_ms / 1000.0
                and now - self._last_right_event_at > 0.4
            ):
                self._right_sent = True
                self._last_right_event_at = now
                events.append({"kind": "mouse_right_click", "x": point.x, "y": point.y, "at": now})
        else:
            self._right_armed_at = None
            self._right_sent = False

        out_point = point
        if self._pressed and self._press_origin is not None:
            if point.distance(self._press_origin) <= max(0.0, float(self.settings.drag_threshold)):
                out_point = self._press_origin
            else:
                # Real movement begins a drag; stop pinning the pointer.
                self._press_origin = None

        hint = "Pinch to click, hold to drag"
        if pose == click_pose:
            hint = "Pinching - release to drop"
        elif pose == right_pose:
            hint = "Hold two fingers for right-click"
        elif raw != pose and raw != Pose.NONE.value:
            hint = "Hold the gesture steady"
        return MouseUpdate(point=out_point, mapped=mapped, pressed=self._pressed, events=events, hint=hint)
