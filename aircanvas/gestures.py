"""Hand landmark detection and rule-based static gesture recognition.

Only the *pose* layer lives here.  Mapping a pose to an application action is
the job of :mod:`aircanvas.mapping`; this separation makes gesture mappings
customisable without retraining or editing the recogniser.
"""

from __future__ import annotations

import math
import threading
import time
from collections import deque
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
import numpy as np

from .config import GestureSettings, Pose
from .geometry import angle_at
from .models import FingerState, GestureReading, HandObservation
from .resources import ensure_matplotlib_cache, hand_model_path

def _fix_python315_lazy_futures() -> None:
    """Work around a Python 3.15/PySide6 lazy-import interaction.

    Python 3.15 uses lazy imports for ``concurrent.futures`` submodules.  In a
    process that has already initialized Qt, a lazy ``ThreadPoolExecutor``
    attribute can remain a ``lazy_import`` object; MediaPipe's serial dispatcher
    then raises ``TypeError: 'lazy_import' object is not callable``.  Resolve the
    concrete stdlib classes and pin them onto the module before MediaPipe starts.
    """
    import concurrent.futures as futures

    try:
        from concurrent.futures.thread import ThreadPoolExecutor

        if not isinstance(futures.ThreadPoolExecutor, type):
            futures.ThreadPoolExecutor = ThreadPoolExecutor
    except (ImportError, AttributeError):
        pass
    try:
        from concurrent.futures.process import ProcessPoolExecutor

        if not isinstance(futures.ProcessPoolExecutor, type):
            futures.ProcessPoolExecutor = ProcessPoolExecutor
    except (ImportError, AttributeError):
        pass


_fix_python315_lazy_futures()

# MediaPipe hand landmark indices.
WRIST = 0
THUMB_CMC, THUMB_MCP, THUMB_IP, THUMB_TIP = 1, 2, 3, 4
INDEX_MCP, INDEX_PIP, INDEX_DIP, INDEX_TIP = 5, 6, 7, 8
MIDDLE_MCP, MIDDLE_PIP, MIDDLE_DIP, MIDDLE_TIP = 9, 10, 11, 12
RING_MCP, RING_PIP, RING_DIP, RING_TIP = 13, 14, 15, 16
PINKY_MCP, PINKY_PIP, PINKY_DIP, PINKY_TIP = 17, 18, 19, 20

HAND_CONNECTIONS: tuple[tuple[int, int], ...] = (
    (0, 1), (1, 2), (2, 3), (3, 4),
    (0, 5), (5, 6), (6, 7), (7, 8),
    (5, 9), (9, 10), (10, 11), (11, 12),
    (9, 13), (13, 14), (14, 15), (15, 16),
    (13, 17), (17, 18), (18, 19), (19, 20),
    (0, 17),
)


def _finger_extended(hand: HandObservation, mcp: int, pip: int, dip: int, tip: int) -> bool:
    joint_angle = angle_at(hand.point(mcp), hand.point(pip), hand.point(tip))
    # The distance-to-wrist check disambiguates a bent fingertip that happens
    # to point at the camera.
    return joint_angle >= 148.0 and hand.point(tip).distance(hand.wrist) > hand.point(pip).distance(hand.wrist) * 1.03


def _thumb_extended(hand: HandObservation) -> bool:
    angle_mcp = angle_at(hand.point(THUMB_CMC), hand.point(THUMB_MCP), hand.point(THUMB_TIP))
    angle_ip = angle_at(hand.point(THUMB_MCP), hand.point(THUMB_IP), hand.point(THUMB_TIP))
    reach = hand.thumb_tip.distance(hand.index_mcp) / hand.scale
    return angle_mcp >= 138.0 and angle_ip >= 142.0 and reach > 0.78


def detect_fingers(hand: HandObservation) -> FingerState:
    return FingerState(
        thumb=_thumb_extended(hand),
        index=_finger_extended(hand, INDEX_MCP, INDEX_PIP, INDEX_DIP, INDEX_TIP),
        middle=_finger_extended(hand, MIDDLE_MCP, MIDDLE_PIP, MIDDLE_DIP, MIDDLE_TIP),
        ring=_finger_extended(hand, RING_MCP, RING_PIP, RING_DIP, RING_TIP),
        pinky=_finger_extended(hand, PINKY_MCP, PINKY_PIP, PINKY_DIP, PINKY_TIP),
    )


def classify_hand(hand: HandObservation, settings: GestureSettings | None = None) -> GestureReading:
    """Classify a single frame into one of the application's static poses."""
    settings = settings or GestureSettings()
    fingers = detect_fingers(hand)
    pinch_ratio = hand.thumb_tip.distance(hand.index_tip) / max(1e-6, hand.scale)
    # Higher sensitivity increases the tolerated thumb-index distance.  Require
    # an extended index finger so a closed fist with the thumb across the palm
    # is never mistaken for a pinch.
    pinch_threshold = 0.28 + 0.14 * float(settings.pinch_sensitivity)
    pinch = pinch_ratio < pinch_threshold and fingers.index

    count = fingers.count
    confidence = 0.55 + 0.35 * min(1.0, hand.score if hand.score > 0 else 0.85)

    if pinch:
        pose = Pose.PINCH
        # Stronger confidence the tighter the pinch.
        confidence = min(0.99, confidence + 0.08 * (1.0 - pinch_ratio / max(pinch_threshold, 1e-6)))
    elif count >= 4 and fingers.index and fingers.middle and fingers.ring:
        pose = Pose.OPEN_PALM
    elif fingers.index and fingers.middle and fingers.ring and not fingers.pinky:
        pose = Pose.THREE
    elif fingers.index and fingers.middle and not fingers.ring and not fingers.pinky:
        pose = Pose.PEACE
    elif fingers.index and not fingers.middle and not fingers.ring and not fingers.pinky:
        pose = Pose.POINT
    elif count <= 1:
        pose = Pose.FIST
    else:
        pose = Pose.UNKNOWN
        confidence = 0.45

    # A pose is less certain when the hand is near the frame edge / tiny.
    palm_area = hand.scale
    if palm_area < 0.045:
        confidence *= 0.85
    return GestureReading(
        raw=pose.value,
        stable=pose.value,
        confidence=round(confidence, 3),
        pinch_ratio=pinch_ratio,
        fingers=fingers,
        thumb_index_gap=round(hand.thumb_tip.distance(hand.index_tip), 4),
    )


@dataclass
class HandSelectionInfo:
    """Serialisable explanation of the current multi-hand selection."""

    count: int = 0
    locked: bool = False
    switching: bool = False
    handedness: str = ""
    label: str = "No hands"

    def to_dict(self) -> dict:
        return {
            "count": int(self.count),
            "locked": bool(self.locked),
            "switching": bool(self.switching),
            "handedness": self.handedness,
            "label": self.label,
        }


class HandSelector:
    """Pick one hand and stay with it.

    MediaPipe can return up to two hands, and per-frame ranking by score makes
    the pointer jump between them when both are visible ("selection paralysis").
    This selector locks onto the first useful hand, keeps it while it remains
    near its previous palm position, and only switches after the alternative has
    won for several consecutive frames.  A configured dominant hand takes
    priority; a brief detection dropout does not immediately release the lock.
    """

    def __init__(
        self,
        *,
        switch_frames: int = 4,
        grace_seconds: float = 0.28,
        continuity_radius: float = 0.12,
    ) -> None:
        self.switch_frames = max(2, int(switch_frames))
        self.grace_seconds = max(0.0, float(grace_seconds))
        self.continuity_radius = max(0.03, float(continuity_radius))
        self.reset()

    def reset(self) -> None:
        self.info = HandSelectionInfo()
        self._locked: HandObservation | None = None
        self._last_center: tuple[float, float] | None = None
        self._last_scale = 0.1
        self._missing_since: float | None = None
        self._candidate: HandObservation | None = None
        self._candidate_count = 0
        self._candidate_center: tuple[float, float] | None = None
        self._sticky = False

    def set_sticky(self, sticky: bool) -> None:
        """Pin the current hand: never switch to another hand until released."""
        self._sticky = bool(sticky)

    @property
    def sticky(self) -> bool:
        return self._sticky

    @staticmethod
    def _center(hand: HandObservation) -> tuple[float, float]:
        palm = hand.palm_center
        return palm.x, palm.y

    @staticmethod
    def _rank(hand: HandObservation) -> float:
        cx, cy = HandSelector._center(hand)
        centrality = 1.0 - min(1.0, math.hypot(cx - 0.5, cy - 0.5))
        return float(hand.score) * 0.6 + centrality * 0.25 + min(0.2, float(hand.scale) * 1.5)

    def _near(self, hand: HandObservation, center: tuple[float, float] | None) -> bool:
        if center is None:
            return False
        cx, cy = self._center(hand)
        radius = max(self.continuity_radius, self._last_scale * 1.5)
        return math.hypot(cx - center[0], cy - center[1]) <= radius

    def _same(self, first: HandObservation, second: HandObservation | None) -> bool:
        if second is None:
            return False
        if first.handedness.lower() != second.handedness.lower():
            return False
        return self._near(first, self._center(second))

    def _remember(self, hand: HandObservation, now: float) -> None:
        self._locked = hand
        self._last_center = self._center(hand)
        self._last_scale = float(hand.scale)
        self._missing_since = None
        self._candidate = None
        self._candidate_count = 0
        self._candidate_center = None
        self.info = HandSelectionInfo(
            count=max(1, self.info.count),
            locked=True,
            switching=False,
            handedness=hand.handedness,
            label="",
        )

    def _find_match(self, pool: list[HandObservation]) -> HandObservation | None:
        """Find the locked hand in a new frame.

        A unique handedness label is strong evidence even when the palm moved
        quickly between frames; proximity disambiguates when two hands share a
        label (for example an unlabelled third-party backend).
        """
        if self._locked is None:
            return None
        if len(pool) == 1 and pool[0].handedness.lower() == self._locked.handedness.lower():
            # A unique label is strong evidence even after rapid movement or a
            # mirroring change.
            return pool[0]
        same = [hand for hand in pool if hand.handedness.lower() == self._locked.handedness.lower()]
        if len(same) == 1:
            return same[0]
        return next((hand for hand in same if self._near(hand, self._last_center)), None)

    @staticmethod
    def _preferred(hand: HandObservation, preferred_pose: str) -> bool:
        if not preferred_pose:
            return False
        try:
            return classify_hand(hand).raw == preferred_pose
        except Exception:
            return False

    def _rank_with_preference(
        self,
        hand: HandObservation,
        preferred_pose: str,
    ) -> tuple[bool, float]:
        return self._preferred(hand, preferred_pose), self._rank(hand)

    def select(
        self,
        candidates: list[HandObservation],
        now: float,
        dominant_hand: str = "auto",
        preferred_pose: str = "",
    ) -> HandObservation | None:
        count = len(candidates)
        preferred = (dominant_hand or "auto").lower()
        pool = candidates
        if preferred in ("left", "right") and count:
            matching = [hand for hand in candidates if hand.handedness.lower() == preferred]
            if matching:
                pool = matching

        if not pool:
            if self._locked is not None:
                if self._missing_since is None:
                    self._missing_since = now
                if now - self._missing_since > self.grace_seconds:
                    self._locked = None
                    self._last_center = None
            self._candidate = None
            self._candidate_count = 0
            self._candidate_center = None
            self.info = HandSelectionInfo(count=count, label="No hands" if count == 0 else "Hand hidden")
            return None

        if self._locked is not None:
            match = self._find_match(pool)
            if match is not None:
                self._remember(match, now)
                self.info = HandSelectionInfo(
                    count=count,
                    locked=True,
                    switching=False,
                    handedness=match.handedness,
                    label=self._label(count, match.handedness, False),
                )
                return match
            if self._sticky:
                # A loop selection is in progress.  Do not hand the pointer to
                # the other hand; report the active hand as missing so the
                # selection is cancelled cleanly instead of jumping.
                self.info = HandSelectionInfo(
                    count=count,
                    locked=False,
                    switching=False,
                    handedness="",
                    label="Active hand lost",
                )
                return None

        best = max(pool, key=lambda hand: self._rank_with_preference(hand, preferred_pose))
        if self._locked is None and self._candidate is None:
            # First acquisition is immediate; only mid-session changes wait.
            self._remember(best, now)
            self.info = HandSelectionInfo(
                count=count,
                locked=True,
                switching=False,
                handedness=best.handedness,
                label=self._label(count, best.handedness, False),
            )
            return best

        if self._same(best, self._candidate):
            self._candidate_count += 1
            self._candidate_center = self._center(best)
        else:
            self._candidate = best
            self._candidate_count = 1
            self._candidate_center = self._center(best)

        if self._candidate_count >= self.switch_frames:
            self._remember(best, now)
            self.info = HandSelectionInfo(
                count=count,
                locked=True,
                switching=False,
                handedness=best.handedness,
                label=self._label(count, best.handedness, False),
            )
            return best

        self.info = HandSelectionInfo(
            count=count,
            locked=False,
            switching=True,
            handedness="",
            label=self._label(count, "", True),
        )
        return None

    @staticmethod
    def _label(count: int, handedness: str, switching: bool) -> str:
        if count <= 0:
            return "No hands"
        plural = "hand" if count == 1 else "hands"
        if switching:
            return f"{count} {plural} · choosing…"
        return f"{count} {plural} · locked {handedness}" if handedness else f"{count} {plural}"


class GestureStabilizer:
    """Majority-vote stability filter with a hold duration output.
    Directional navigation already has its own debouncing.  This layer removes
    the one-frame flicker that would otherwise start/stop a stroke or produce a
    burst of clicks when two poses are close together.
    """

    def __init__(self, window: int = 5) -> None:
        self.window = max(3, min(11, int(window)))
        self._history: deque[str] = deque(maxlen=self.window)
        self._stable = Pose.NONE.value
        self._stable_since = 0.0
        self._last_timestamp = 0.0
        self._missing_since: float | None = None
        self._lock = threading.Lock()

    def set_window(self, window: int) -> None:
        window = max(3, min(11, int(window)))
        if window != self.window:
            self.window = window
            self._history = deque(self._history, maxlen=window)

    def reset(self) -> None:
        with self._lock:
            self._history.clear()
            self._stable = Pose.NONE.value
            self._stable_since = 0.0
            self._missing_since = None

    def update(self, reading: GestureReading | None, now: float) -> GestureReading:
        with self._lock:
            self._last_timestamp = now
            if reading is None:
                if self._missing_since is None:
                    self._missing_since = now
                if now - self._missing_since > 0.18:
                    self._history.clear()
                    self._stable = Pose.NONE.value
                    self._stable_since = now
                held = max(0.0, now - self._stable_since)
                return GestureReading(
                    raw=Pose.NONE.value,
                    stable=Pose.NONE.value,
                    confidence=0.0,
                    held_s=held,
                )
            self._missing_since = None
            self._history.append(reading.raw)
            counts: dict[str, int] = {}
            for pose in self._history:
                counts[pose] = counts.get(pose, 0) + 1
            candidate, votes = max(counts.items(), key=lambda pair: pair[1])
            needed = max(2, math.ceil(self.window * 0.6))
            if votes >= needed and candidate != self._stable:
                self._stable = candidate
                self._stable_since = now
            held = max(0.0, now - self._stable_since)
            return GestureReading(
                raw=reading.raw,
                stable=self._stable,
                confidence=reading.confidence,
                held_s=held,
                pinch_ratio=reading.pinch_ratio,
                fingers=reading.fingers,
                thumb_index_gap=reading.thumb_index_gap,
            )


class HandTracker:
    """MediaPipe Tasks wrapper with lazy model initialisation.

    The class is thread-confined: create one instance per processing worker /
    browser session.  Initialisation is explicit so the UI can show a useful
    "model missing" error instead of crashing at import time.
    """

    def __init__(
        self,
        model_path: str | None = None,
        *,
        min_detection_confidence: float = 0.55,
        min_presence_confidence: float = 0.55,
        min_tracking_confidence: float = 0.55,
        num_hands: int = 2,
    ) -> None:
        self.model_path = str(model_path or hand_model_path())
        self._landmarker = None
        self._lock = threading.Lock()
        self._last_timestamp_ms = -1
        self._min_detection = min_detection_confidence
        self._min_presence = min_presence_confidence
        self._min_tracking = min_tracking_confidence
        self._num_hands = num_hands
        self._selector = HandSelector()
        self.selection: dict = HandSelectionInfo().to_dict()

    @property
    def ready(self) -> bool:
        return self._landmarker is not None

    def initialize(self) -> None:
        if self._landmarker is not None:
            return
        ensure_matplotlib_cache()
        from mediapipe.tasks.python.core.base_options import BaseOptions
        from mediapipe.tasks.python.vision import hand_landmarker
        from mediapipe.tasks.python.vision.core.vision_task_running_mode import (
            VisionTaskRunningMode,
        )

        if not Path(self.model_path).exists():
            raise FileNotFoundError(
                f"MediaPipe hand model not found at {self.model_path}. "
                "Run scripts/fetch_model.py or set AIRCANVAS_HAND_MODEL."
            )
        options = hand_landmarker.HandLandmarkerOptions(
            base_options=BaseOptions(model_asset_path=self.model_path),
            running_mode=VisionTaskRunningMode.VIDEO,
            num_hands=self._num_hands,
            min_hand_detection_confidence=self._min_detection,
            min_hand_presence_confidence=self._min_presence,
            min_tracking_confidence=self._min_tracking,
        )
        self._landmarker = hand_landmarker.HandLandmarker.create_from_options(options)

    def detect(
        self,
        frame_bgr: np.ndarray,
        now: float | None = None,
        dominant_hand: str = "auto",
        preferred_pose: str = "",
    ) -> HandObservation | None:
        """Detect the most relevant hand in a BGR frame.

        ``now`` is a monotonically increasing wall-clock value in seconds.  The
        caller should mirror the frame *before* calling this method when the
        preview is mirrored, so landmarks and displayed pixels share an origin.
        """
        if frame_bgr is None or frame_bgr.size == 0:
            return None
        with self._lock:
            self.initialize()
            import cv2
            import mediapipe as mp

            timestamp_ms = int((time.time() if now is None else now) * 1000)
            if timestamp_ms <= self._last_timestamp_ms:
                timestamp_ms = self._last_timestamp_ms + 1
            self._last_timestamp_ms = timestamp_ms
            rgb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)
            rgb = np.ascontiguousarray(rgb)
            image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
            result = self._landmarker.detect_for_video(image, timestamp_ms)

        now_value = time.time() if now is None else float(now)
        if not result.hand_landmarks:
            self._selector.select([], now_value, dominant_hand, preferred_pose)
            self.selection = self._selector.info.to_dict()
            return None
        candidates: list[HandObservation] = []
        for index, landmark_list in enumerate(result.hand_landmarks):
            score = 1.0
            label = "Unknown"
            if index < len(result.handedness) and result.handedness[index]:
                category = result.handedness[index][0]
                score = float(category.score or 0.0)
                label = str(category.category_name or "Unknown")
            # Use the real Point class for useful helpers.
            from .geometry import Point

            observation = HandObservation(
                landmarks=[Point(float(lm.x), float(lm.y)) for lm in landmark_list],
                handedness=label,
                score=score,
                timestamp=now_value,
                tracking_id=int(index),
            )
            candidates.append(observation)
        chosen = self._selector.select(candidates, now_value, dominant_hand, preferred_pose)
        self.selection = self._selector.info.to_dict()
        return chosen

    def set_sticky(self, sticky: bool) -> None:
        self._selector.set_sticky(sticky)

    def close(self) -> None:
        with self._lock:
            self._selector.reset()
            self.selection = self._selector.info.to_dict()
            if self._landmarker is not None:
                try:
                    self._landmarker.close()
                finally:
                    self._landmarker = None

    def __enter__(self) -> HandTracker:
        self.initialize()
        return self

    def __exit__(self, *exc_info: object) -> None:
        self.close()


def landmark_list_to_observation(landmarks: Sequence[Sequence[float]], handedness: str = "Right") -> HandObservation:
    """Build an observation from an iterable of 21 x/y pairs (tests/demo)."""
    from .geometry import Point

    if len(landmarks) != 21:
        raise ValueError("A hand observation needs exactly 21 landmarks")
    return HandObservation([Point(float(p[0]), float(p[1])) for p in landmarks], handedness=handedness, score=0.95)
