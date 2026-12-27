"""e-Fatura ve e-Arşiv faturadaki karekod: alanları JSON olarak taşır.

Karekod da belgenin parçasıdır ve güvenilmez; değerler yalnızca biçim denetiminden geçerse aday olur.
"""

from __future__ import annotations

import json
import re
from decimal import Decimal, InvalidOperation

import cv2
import numpy as np

from .text import clean, parse_date, valid_tax_id

MAX_QR_TEXT = 4000


def read_qr(image: np.ndarray) -> dict[str, str]:
    try:
        text, _, _ = cv2.QRCodeDetector().detectAndDecode(image)
    except cv2.error:
        return {}
    return parse_qr(text)


def parse_qr(text: str) -> dict[str, str]:
    if not text or len(text) > MAX_QR_TEXT:
        return {}
    try:
        data = json.loads(text)
    except (ValueError, RecursionError):
        return {}
    if not isinstance(data, dict):
        return {}
    raw = {str(key).lower(): str(value) for key, value in data.items() if isinstance(value, (str, int, float))}
    found: dict[str, str] = {}
    if valid_tax_id(raw.get("vkntckn", "")):
        found["supplierTaxId"] = raw["vkntckn"]
    if re.fullmatch(r"[A-Za-z0-9]{3}20\d{11}", raw.get("no", "")):
        found["documentNo"] = clean(raw["no"], 40).upper()
    if when := parse_date(raw.get("tarih", "")):
        found["documentDate"] = when
    if raw.get("parabirimi", "").upper() in {"TRY", "USD", "EUR", "GBP"}:
        found["currency"] = raw["parabirimi"].upper()
    for source, target in (("odenecek", "payableTotal"), ("vergidahil", "payableTotal")):
        if target not in found and (amount := _amount(raw.get(source, ""))) is not None:
            found[target] = amount
    return found


def _amount(text: str) -> str | None:
    if not re.fullmatch(r"\d{1,15}(\.\d{1,4})?", text):
        return None
    try:
        return f"{Decimal(text):.2f}"
    except InvalidOperation:
        return None
