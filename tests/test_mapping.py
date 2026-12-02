from __future__ import annotations

import pytest

from aircanvas.config import GestureSettings
from aircanvas.geometry import Point
from aircanvas.mapping import GestureMapper, MouseController, NavigationController
from aircanvas.models import GestureReading


def settings() -> GestureSettings:
    return GestureSettings(
        nav_pose="open_palm",
        page_pose="three",
        nav_hold_ms=280,
        nav_cooldown_ms=1000,
        nav_sensitivity=1.0,
    )


def test_navigation_requires_arm_hold_and_deliberate_swipe():
    nav = NavigationController(settings())
    p0 = Point(0.5, 0.5)
    p1 = Point(0.7, 0.5)
    # Moving immediately does not count: the anchor follows during arming.
    event, _ = nav.update("open_palm", p0, 0.0)
    assert event is None
    event, _ = nav.update("open_palm", p1, 0.10)
    assert event is None
    event, _ = nav.update("open_palm", p1, 0.20)
    assert event is None
    event, _ = nav.update("open_palm", p1, 0.30)
    assert event is None
    # Deliberate movement once armed fires exactly one back/forward action.
    # The first frame after the settle window only confirms the direction; the
    # second consecutive frame fires.
    event, _ = nav.update("open_palm", Point(0.85, 0.5), 0.36)
    assert event is None
    event, telemetry = nav.update("open_palm", Point(0.85, 0.5), 0.42)
    assert event is not None
    assert event.action == "forward"
    event2, _ = nav.update("open_palm", Point(0.95, 0.5), 0.48)
    assert event2 is None


def test_open_palm_three_flicker_does_not_reset_an_armed_swipe():
    nav = NavigationController(settings())
    for t in (0.0, 0.1, 0.2, 0.3):
        nav.update("open_palm", Point(0.5, 0.5), t)
    # A brief open-palm -> three-finger flicker must not drop the armed anchor.
    nav.update("three", Point(0.5, 0.5), 0.32)
    event, _ = nav.update("three", Point(0.7, 0.5), 0.36)
    assert event is None
    event, _ = nav.update("open_palm", Point(0.7, 0.5), 0.42)
    assert event is not None
    assert event.action == "forward"


def test_page_swipe_uses_three_fingers():
    nav = NavigationController(settings())
    for t in (0.0, 0.15, 0.25, 0.30):
        event, _ = nav.update("three", Point(0.5, 0.5), t)
        assert event is None
    event, _ = nav.update("three", Point(0.30, 0.5), 0.42)
    assert event is None
    event, _ = nav.update("three", Point(0.30, 0.5), 0.48)
    assert event is not None
    assert event.action == "page_prev"


def test_cooldown_and_release_rearm():
    nav = NavigationController(settings())
    for t in (0.0, 0.1, 0.2, 0.3):
        nav.update("open_palm", Point(0.5, 0.5), t)
    event, _ = nav.update("open_palm", Point(0.7, 0.5), 0.36)
    assert event is None
    event, _ = nav.update("open_palm", Point(0.7, 0.5), 0.42)
    assert event is not None
    # Same pose cannot fire again until released.
    for t in (0.5, 0.8, 1.2):
        event, _ = nav.update("open_palm", Point(0.9, 0.5), t)
        assert event is None
    # Release, re-arm and swipe after the cooldown.
    nav.update("fist", Point(0.5, 0.5), 1.3)
    for t in (1.4, 1.6, 1.75):
        nav.update("open_palm", Point(0.5, 0.5), t)
    # Settle window follows the still palm; move only after it has elapsed.
    event, _ = nav.update("open_palm", Point(0.5, 0.5), 1.80)
    assert event is None
    event, _ = nav.update("open_palm", Point(0.7, 0.5), 1.86)
    assert event is None
    event, _ = nav.update("open_palm", Point(0.7, 0.5), 1.92)
    assert event is not None


def test_mouse_pinch_click_drag_and_release():
    mouse = MouseController(GestureSettings())
    pinch = GestureReading(raw="pinch", stable="pinch", confidence=0.9, held_s=0.2)
    point = GestureReading(raw="point", stable="point", confidence=0.9, held_s=0.2)
    update = mouse.update(pinch, Point(0.4, 0.4), 0.0)
    assert [event["kind"] for event in update.events] == ["mouse_left_down"]
    assert update.pressed
    update = mouse.update(pinch, Point(0.45, 0.45), 0.2)
    assert update.pressed
    assert update.events == []
    update = mouse.update(point, Point(0.45, 0.45), 0.4)
    assert [event["kind"] for event in update.events] == ["mouse_left_up"]
    assert not update.pressed


def test_mouse_right_click_requires_hold():
    mouse = MouseController(GestureSettings(right_click_hold_ms=420))
    peace = GestureReading(raw="peace", stable="peace", confidence=0.9, held_s=0.2)
    update = mouse.update(peace, Point(0.5, 0.5), 0.0)
    assert update.events == []
    update = mouse.update(peace, Point(0.5, 0.5), 0.2)
    assert update.events == []
    update = mouse.update(peace, Point(0.5, 0.5), 0.5)
    assert [event["kind"] for event in update.events] == ["mouse_right_click"]
    update = mouse.update(peace, Point(0.5, 0.5), 0.8)
    assert update.events == []


def test_mouse_release_on_disable():
    mouse = MouseController()
    pinch = GestureReading(raw="pinch", stable="pinch", held_s=0.2)
    mouse.update(pinch, Point(0.2, 0.2), 0.0)
    update = mouse.update(None, Point(0.2, 0.2), 0.2, enabled=False)
    assert [event["kind"] for event in update.events] == ["mouse_left_up"]


def test_edge_margin_maps_a_central_camera_area_to_the_full_canvas():
    mapper = GestureMapper(GestureSettings(edge_margin=0.20))
    assert mapper.viewport(Point(0.20, 0.20)).x == pytest.approx(0.0)
    assert mapper.viewport(Point(0.50, 0.50)).x == pytest.approx(0.5)
    assert mapper.viewport(Point(0.80, 0.80)).y == pytest.approx(1.0)
    # Retaining the old fixed margin for navigation keeps swipe thresholds
    # predictable even when the drawing edge reach is high.
    assert mapper.viewport(Point(0.20, 0.20), margin=0.045).x == pytest.approx(0.1703, abs=1e-3)


def test_mouse_click_rearm_blocks_flicker_double_click():
    mouse = MouseController(GestureSettings(click_rearm_ms=160))
    pinch = GestureReading(raw="pinch", stable="pinch", confidence=0.9, held_s=0.2)
    point = GestureReading(raw="point", stable="point", confidence=0.9, held_s=0.2)
    down = mouse.update(pinch, Point(0.4, 0.4), 0.0)
    assert [event["kind"] for event in down.events] == ["mouse_left_down"]
    up = mouse.update(point, Point(0.4, 0.4), 0.10)
    assert [event["kind"] for event in up.events] == ["mouse_left_up"]
    # A quick flicker back to pinch must not create a second click.
    again = mouse.update(pinch, Point(0.4, 0.4), 0.12)
    assert again.events == []
    # After the re-arm window the next deliberate pinch clicks again.
    later = mouse.update(pinch, Point(0.4, 0.4), 0.30)
    assert [event["kind"] for event in later.events] == ["mouse_left_down"]


def test_mouse_press_freezes_tremor_until_real_drag():
    mouse = MouseController(GestureSettings(drag_threshold=0.012))
    pinch = GestureReading(raw="pinch", stable="pinch", confidence=0.9, held_s=0.2)
    mouse.update(pinch, Point(0.4, 0.4), 0.0)
    tremor = mouse.update(pinch, Point(0.404, 0.403), 0.1)
    assert tremor.point.x == 0.4
    assert tremor.point.y == 0.4
    drag = mouse.update(pinch, Point(0.45, 0.45), 0.2)
    assert drag.point.x == 0.45
