"""Türkçe metin, tutar, tarih ve vergi numarası yardımcıları."""

from __future__ import annotations

import re
import unicodedata
from datetime import date
from decimal import Decimal

_FOLD = str.maketrans("ıİşŞğĞüÜöÖçÇâÂîÎûÛ", "IISSGGUUOOCCAAIIUU")

# "1.250,50", "1,250.50", "1250,5" veya "*45,00"; ondalık kısım zorunludur.
AMOUNT = re.compile(r"(?<![\d.,/])(?:\d{1,3}(?:[.,]\d{3})+|\d+)[.,]\d{2}(?![\d/%]|[.,]\d)")
DATE = re.compile(r"(?<!\d)(\d{1,2})\s?[./-]\s?(\d{1,2})\s?[./-]\s?(20\d{2})(?!\d)")
ISO_DATE = re.compile(r"(?<!\d)(20\d{2})-(\d{2})-(\d{2})(?!\d)")


def fold(text: str) -> str:
    """Büyük harf ve Türkçe harf farkını kaldırır; karakter sayısı değişmez."""
    upper = (c.upper() if len(c.upper()) == 1 else c for c in text.translate(_FOLD))
    return "".join(upper).translate(_FOLD)


def clean(text: str, limit: int) -> str:
    """Denetim ve görünmez biçim karakterlerini atar; belge metni ekranda yanıltıcı olmasın."""
    kept = "".join(c if unicodedata.category(c)[0] != "C" else " " for c in text)
    return re.sub(r"\s+", " ", kept).strip()[:limit].strip()


def parse_amount(text: str) -> Decimal | None:
    digits = re.sub(r"[.,]", "", text)
    if not digits.isdigit() or len(digits) > 15:
        return None
    return Decimal(digits) / 100


def amounts(text: str) -> list[Decimal]:
    # OCR binlik ayracından sonra boşluk bırakabilir: "1. 250,50".
    joined = re.sub(r"(?<=\d)([.,])\s(?=\d{3}[.,]\d{2}(?!\d))", r"\1", text)
    return [value for match in AMOUNT.findall(joined) if (value := parse_amount(match)) is not None]


def parse_date(text: str) -> str | None:
    if match := DATE.search(text):
        day, month, year = (int(part) for part in match.groups())
    elif match := ISO_DATE.search(text):
        year, month, day = (int(part) for part in match.groups())
    else:
        return None
    try:
        return date(year, month, day).isoformat()
    except ValueError:
        return None


def valid_tax_id(value: str) -> bool:
    if not value.isdigit():
        return False
    d = [int(c) for c in value]
    if len(d) == 10:
        total = 0
        for index in range(9):
            shifted = (d[index] + 9 - index) % 10
            if shifted:
                total += (shifted * 2 ** (9 - index)) % 9 or 9
        return (10 - total % 10) % 10 == d[9]
    if len(d) == 11 and d[0]:
        odd, even = sum(d[0:9:2]), sum(d[1:8:2])
        tenth = (odd * 7 - even) % 10
        return tenth == d[9] and (odd + even + tenth) % 10 == d[10]
    return False
