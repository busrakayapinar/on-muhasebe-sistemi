"""Sesi yalnızca bellekte çözer; hiçbir adımda dosya yazılmaz."""

import io

import av
import numpy as np

SAMPLE_RATE = 16_000
MAX_SECONDS = 60


class UnreadableAudio(ValueError):
    pass


class AudioTooLong(ValueError):
    pass


def decode(content: bytes) -> np.ndarray:
    """16 kHz tek kanal dalga. Küçük dosyaya saatlerce ses sığabildiği için süre çözerken sınırlanır."""
    chunks: list[np.ndarray] = []
    samples = 0
    try:
        with av.open(io.BytesIO(content)) as container:
            resampler = av.AudioResampler(format="s16", layout="mono", rate=SAMPLE_RATE)
            for frame in container.decode(audio=0):
                for part in resampler.resample(frame):
                    chunk = part.to_ndarray().reshape(-1)
                    samples += chunk.size
                    if samples > MAX_SECONDS * SAMPLE_RATE:
                        raise AudioTooLong
                    chunks.append(chunk)
            chunks.extend(part.to_ndarray().reshape(-1) for part in resampler.resample(None))
    except (av.error.FFmpegError, IndexError, UnicodeDecodeError) as error:
        raise UnreadableAudio from error
    if not chunks:
        raise UnreadableAudio
    return np.concatenate(chunks).astype(np.float32) / 32768.0
