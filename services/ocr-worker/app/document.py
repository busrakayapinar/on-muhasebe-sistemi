"""Dosyayı satırlara çevirir. Metin katmanı olan PDF doğrudan, diğerleri Tesseract ile okunur."""

from __future__ import annotations

import io

import numpy as np
import pypdfium2 as pdfium
import pytesseract
from PIL import Image, ImageOps, UnidentifiedImageError

from .model import Line, Page, UnreadableDocument, Word
from .preprocess import prepare

# API'deki MAX_DOCUMENT_PAGES ile aynı.
MAX_PAGES = 10
MAX_PIXELS = 60_000_000
RENDER_DPI = 220
PAGE_TIMEOUT_SECONDS = 45
# Metin katmanında bundan az karakter varsa sayfa taranmış sayılır.
MIN_TEXT = 40
TEXT_LAYER_CONFIDENCE = 0.98

Image.MAX_IMAGE_PIXELS = MAX_PIXELS


def read_pages(content: bytes, mime_type: str) -> list[Page]:
    if mime_type == "application/pdf":
        return _read_pdf(content)
    return [_ocr(_open_image(content))]


def _open_image(content: bytes) -> np.ndarray:
    try:
        with Image.open(io.BytesIO(content), formats=("JPEG", "PNG", "WEBP")) as image:
            if image.width * image.height > MAX_PIXELS:
                raise UnreadableDocument("IMAGE_TOO_LARGE")
            upright = ImageOps.exif_transpose(image).convert("RGBA")
            paper = Image.new("RGBA", upright.size, "white")
            return np.asarray(Image.alpha_composite(paper, upright).convert("RGB"))
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError) as error:
        raise UnreadableDocument("UNREADABLE_FILE") from error


def _read_pdf(content: bytes) -> list[Page]:
    try:
        pdf = pdfium.PdfDocument(content)
    except pdfium.PdfiumError as error:
        # Bozuk veya parolalı dosya.
        raise UnreadableDocument("UNREADABLE_FILE") from error
    try:
        if len(pdf) == 0:
            raise UnreadableDocument("UNREADABLE_FILE")
        if len(pdf) > MAX_PAGES:
            raise UnreadableDocument("TOO_MANY_PAGES")
        return [_read_pdf_page(pdf[index]) for index in range(len(pdf))]
    finally:
        pdf.close()


def _read_pdf_page(page: pdfium.PdfPage) -> Page:
    width, height = page.get_size()
    scale = RENDER_DPI / 72
    # Devasa sayfa belleği tüketmesin.
    scale = min(scale, (MAX_PIXELS / 4 / max(width * height, 1)) ** 0.5)
    image = page.render(scale=scale).to_pil().convert("RGB")
    words = _text_layer(page, height)
    if sum(len(word.text) for word in words) >= MIN_TEXT:
        return Page(lines=group_lines(words), image=np.asarray(image))
    return _ocr(np.asarray(image))


def _text_layer(page: pdfium.PdfPage, height: float) -> list[Word]:
    text_page = page.get_textpage()
    words: list[Word] = []
    for index in range(text_page.count_rects()):
        left, bottom, right, top = text_page.get_rect(index)
        text = text_page.get_text_bounded(left, bottom, right, top)
        for offset, part in enumerate(text.split()):
            words.append(
                Word(part, TEXT_LAYER_CONFIDENCE, left + offset * 0.01, height - top, top - bottom)
            )
    return words


def _ocr(image: np.ndarray) -> Page:
    prepared = prepare(image)
    try:
        data = pytesseract.image_to_data(
            prepared,
            lang="tur",
            config="--psm 4",
            timeout=PAGE_TIMEOUT_SECONDS,
            output_type=pytesseract.Output.DICT,
        )
    except RuntimeError as error:
        raise UnreadableDocument("OCR_TIMEOUT") from error
    words = [
        Word(text.strip(), max(float(conf), 0) / 100, left, top, height)
        for text, conf, left, top, height in zip(
            data["text"], data["conf"], data["left"], data["top"], data["height"], strict=True
        )
        if text.strip()
    ]
    return Page(lines=group_lines(words), image=image)


def group_lines(words: list[Word]) -> list[Line]:
    """Dikeyde aynı hizadaki kelimeleri birleştirir; tutar sütunu kendi etiketiyle buluşur."""
    rows: list[list[Word]] = []
    for word in sorted(words, key=lambda item: item.y + item.height / 2):
        middle = word.y + word.height / 2
        if rows:
            row = rows[-1]
            center = sum(item.y + item.height / 2 for item in row) / len(row)
            tallest = max(max(item.height for item in row), word.height)
            if abs(middle - center) <= tallest * 0.5:
                row.append(word)
                continue
        rows.append([word])
    return [Line(tuple(sorted(row, key=lambda item: item.x))) for row in rows]
