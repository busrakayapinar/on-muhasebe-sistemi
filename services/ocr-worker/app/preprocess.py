"""Fotoğraf ve taramayı OCR için hazırlar: gri ton, kontrast, eğrilik düzeltme."""

from __future__ import annotations

import cv2
import numpy as np

MIN_WIDTH = 1600
MAX_SIDE = 4000
MAX_SKEW = 8.0


def _resize(gray: np.ndarray) -> np.ndarray:
    height, width = gray.shape
    scale = min(max(1.0, MIN_WIDTH / width), MAX_SIDE / max(height, width))
    if abs(scale - 1) < 0.05:
        return gray
    method = cv2.INTER_CUBIC if scale > 1 else cv2.INTER_AREA
    return cv2.resize(gray, None, fx=scale, fy=scale, interpolation=method)


def _rotate(gray: np.ndarray, angle: float) -> np.ndarray:
    height, width = gray.shape
    matrix = cv2.getRotationMatrix2D((width / 2, height / 2), angle, 1.0)
    return cv2.warpAffine(
        gray, matrix, (width, height), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE
    )


def skew_angle(gray: np.ndarray) -> float:
    """Satırları yataya getiren açı: doğru açıda satır izdüşümleri en keskin olur."""
    scale = 600 / max(gray.shape)
    small = cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    _, ink = cv2.threshold(small, 0, 255, cv2.THRESH_BINARY_INV | cv2.THRESH_OTSU)

    def sharpness(angle: float) -> float:
        rows = _rotate(ink, angle).sum(axis=1, dtype=np.float64)
        return float(np.square(np.diff(rows)).sum())

    coarse = max(np.arange(-MAX_SKEW, MAX_SKEW + 0.1, 1.0), key=sharpness)
    return float(max(np.arange(coarse - 0.8, coarse + 0.9, 0.2), key=sharpness))


def prepare(image: np.ndarray) -> np.ndarray:
    gray = cv2.cvtColor(image, cv2.COLOR_RGB2GRAY) if image.ndim == 3 else image
    gray = _resize(gray)
    gray = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8)).apply(gray)
    angle = skew_angle(gray)
    return _rotate(gray, angle) if abs(angle) >= 0.3 else gray
