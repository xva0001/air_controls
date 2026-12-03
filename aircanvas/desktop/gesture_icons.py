"""Small hand-pose pictograms shared by the desktop help and mapping UI."""

from __future__ import annotations

from PySide6.QtCore import QPointF, QRectF, Qt
from PySide6.QtGui import QColor, QPainter, QPainterPath, QPen

# Local 48 x 48 design space, matching the web pictograms.
_FINGERS = {
    "index": ((19, 23), [(19, 15), (19, 6)], [(20, 21), (23, 19)]),
    "middle": ((24, 22), [(24, 13), (24, 4)], [(25, 20), (28, 18)]),
    "ring": ((29, 23), [(29, 15), (29, 7)], [(30, 21), (33, 19)]),
    "pinky": ((33, 26), [(34, 19), (35, 12)], [(34, 24), (37, 23)]),
    "thumb": ((15, 29), [(11, 27), (7, 20)], [(15, 29), (18, 32)]),
}
_EXTENDED = {
    "point": {"index"},
    "pinch": {"index"},
    "peace": {"index", "middle"},
    "three": {"index", "middle", "ring"},
    "open_palm": {"index", "middle", "ring", "pinky", "thumb"},
    "fist": set(),
}
_PINCH_THUMB = [(12, 25), (18, 9)]


def _map(rect: QRectF, x: float, y: float) -> QPointF:
    return QPointF(rect.left() + x / 48.0 * rect.width(), rect.top() + y / 48.0 * rect.height())


def draw_hand_pose(
    painter: QPainter,
    rect: QRectF,
    pose: str,
    *,
    active: str = "#F07157",
    dim: str = "#6B6157",
    glow: bool = False,
) -> None:
    """Draw a five-finger pictogram for one static pose."""
    painter.save()
    painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
    active_color = QColor(active)
    dim_color = QColor(dim)
    if glow:
        painter.setPen(QPen(QColor(active_color.red(), active_color.green(), active_color.blue(), 80), 1))
        painter.setBrush(QColor(active_color.red(), active_color.green(), active_color.blue(), 22))
        painter.drawEllipse(rect.adjusted(1, 1, -1, -1))
    palm = QPainterPath(_map(rect, 15, 25))
    palm.quadTo(_map(rect, 14, 21), _map(rect, 18, 21))
    palm.lineTo(_map(rect, 31, 21))
    palm.quadTo(_map(rect, 36, 21), _map(rect, 36, 27))
    palm.lineTo(_map(rect, 36, 34))
    palm.quadTo(_map(rect, 36, 41), _map(rect, 28, 42))
    palm.lineTo(_map(rect, 21, 42))
    palm.quadTo(_map(rect, 15, 42), _map(rect, 13, 35))
    palm.closeSubpath()
    painter.setPen(QPen(dim_color, 1.6))
    painter.setBrush(QColor(active_color.red(), active_color.green(), active_color.blue(), 18))
    painter.drawPath(palm)

    extended = _EXTENDED.get(pose, set())
    for name, (base, ext, curl) in _FINGERS.items():
        is_active = name in extended
        if name == "thumb" and pose == "pinch":
            points = _PINCH_THUMB
            is_active = True
        else:
            points = ext if is_active else curl
        path = QPainterPath(_map(rect, *base))
        for x, y in points:
            path.lineTo(_map(rect, x, y))
        painter.setPen(
            QPen(
                active_color if is_active else dim_color,
                2.6 if is_active else 2.0,
                Qt.PenStyle.SolidLine,
                Qt.PenCapStyle.RoundCap,
                Qt.PenJoinStyle.RoundJoin,
            )
        )
        painter.setBrush(Qt.BrushStyle.NoBrush)
        painter.drawPath(path)

    if pose == "pinch":
        painter.setPen(Qt.PenStyle.NoPen)
        painter.setBrush(active_color)
        painter.drawEllipse(_map(rect, 19, 6), 1.8, 1.8)
        painter.drawEllipse(_map(rect, 18, 9), 1.8, 1.8)
    painter.restore()
