"""Okuma adımlarının ortak veri yapıları."""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np


@dataclass(frozen=True)
class Word:
    text: str
    confidence: float
    x: float
    y: float
    height: float


@dataclass(frozen=True)
class Line:
    """Belgede aynı hizadaki kelimeler, soldan sağa."""

    words: tuple[Word, ...]

    @property
    def text(self) -> str:
        return " ".join(word.text for word in self.words)

    @property
    def confidence(self) -> float:
        if not self.words:
            return 0.0
        return sum(word.confidence for word in self.words) / len(self.words)


@dataclass
class Page:
    lines: list[Line]
    image: np.ndarray | None = field(default=None, repr=False)


class UnreadableDocument(Exception):
    """Yeniden denemenin çözmeyeceği hata; `code` API'ye olduğu gibi iletilir."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code
