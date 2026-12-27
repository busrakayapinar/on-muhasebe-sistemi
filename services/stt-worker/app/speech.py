"""Yerel Whisper modeli. Ses ve metin loglanmaz, saklanmaz."""

from typing import Literal

import numpy as np
from faster_whisper import WhisperModel

Language = Literal["tr", "en"]

# Modelin finans sözcüklerini benzer seslilerle karıştırmaması için.
HINTS: dict[Language, str] = {
    "tr": "Kasa, banka, gelir, gider, KDV, cari bakiye, alacak, borç, tahsilat, vade.",
    "en": "Cash, bank, income, expenses, VAT, balance, receivables, payables, due.",
}


class Speech:
    def __init__(self, path: str) -> None:
        self._model = WhisperModel(
            path, device="cpu", compute_type="int8", cpu_threads=4, local_files_only=True
        )

    def transcribe(self, audio: np.ndarray, language: Language) -> str:
        segments, _ = self._model.transcribe(
            audio,
            language=language,
            beam_size=5,
            initial_prompt=HINTS[language],
            condition_on_previous_text=False,
            # Sessizlikte model metin uydurabilir; konuşma olmayan bölüm hiç verilmez.
            vad_filter=True,
        )
        return " ".join(segment.text.strip() for segment in segments).strip()
