from __future__ import annotations

from aircanvas.geometry import Point
from aircanvas.gestures import HandSelector
from aircanvas.synthetic import synthetic_hand


def hand(pose: str, center: Point, handedness: str, score: float = 0.9):
    return synthetic_hand(pose, center=center, handedness=handedness).observation(score)


def test_two_hands_lock_to_the_first_match_even_when_scores_swap():
    left = hand("point", Point(0.30, 0.50), "Left", 0.90)
    right = hand("point", Point(0.72, 0.50), "Right", 0.75)
    selector = HandSelector(switch_frames=3)

    first = selector.select([left, right], 0.0, "auto")
    assert first is left
    for index in range(1, 8):
        right.score = 0.99
        chosen = selector.select([right, left], index / 30, "auto")
        assert chosen is left
    assert selector.info.count == 2
    assert selector.info.locked is True
    assert "Left" in selector.info.label


def test_switch_waits_for_several_confirmation_frames():
    left = hand("point", Point(0.30, 0.50), "Left", 0.90)
    right = hand("point", Point(0.72, 0.50), "Right", 0.90)
    selector = HandSelector(switch_frames=3)
    selector.select([left, right], 0.0, "auto")

    assert selector.select([right], 0.10, "auto") is None
    assert selector.info.switching is True
    assert selector.select([right], 0.20, "auto") is None
    chosen = selector.select([right], 0.30, "auto")
    assert chosen is right
    assert selector.info.locked is True


def test_dominant_hand_prefers_the_configured_hand():
    left = hand("point", Point(0.30, 0.50), "Left", 0.99)
    right = hand("point", Point(0.72, 0.50), "Right", 0.60)
    selector = HandSelector()
    chosen = selector.select([left, right], 0.0, "right")
    assert chosen is right
    assert selector.info.handedness == "Right"


def test_brief_dropout_does_not_lose_the_lock():
    left = hand("point", Point(0.30, 0.50), "Left", 0.90)
    right = hand("point", Point(0.72, 0.50), "Right", 0.90)
    selector = HandSelector(grace_seconds=0.3)
    selector.select([left, right], 0.0, "auto")

    assert selector.select([], 0.10, "auto") is None
    assert selector.select([left, right], 0.20, "auto") is left
    assert selector.info.count == 2


def test_relabelled_single_hand_keeps_tracking():
    left = hand("point", Point(0.30, 0.50), "Left", 0.90)
    selector = HandSelector(switch_frames=2)
    selector.select([left], 0.0, "auto")
    relabelled = hand("point", Point(0.31, 0.50), "Unknown", 0.90)
    # A single hand is unambiguous only when the label matches; a relabel needs
    # the confirmation window, then tracking resumes.
    assert selector.select([relabelled], 0.10, "auto") is None
    assert selector.select([relabelled], 0.20, "auto") is relabelled


def test_sticky_hand_does_not_switch_during_a_selection():
    left = hand("point", Point(0.30, 0.50), "Left", 0.90)
    right = hand("point", Point(0.72, 0.50), "Right", 0.90)
    selector = HandSelector()
    selector.select([left, right], 0.0, "auto")
    selector.set_sticky(True)
    # The left hand disappears; the right hand must not take over mid-loop.
    assert selector.select([right], 0.10, "auto") is None
    assert selector.info.label == "Active hand lost"


def test_preferred_pointing_hand_wins_initial_acquisition():
    holding = hand("open_palm", Point(0.50, 0.50), "Left", 0.99)
    circling = hand("point", Point(0.68, 0.50), "Right", 0.70)
    selector = HandSelector()
    chosen = selector.select([holding, circling], 0.0, "auto", preferred_pose="point")
    assert chosen is circling
