"""Satırlardan alan adaylarını çıkarır.

Belge metni güvenilmeyen veridir. Yalnızca aşağıdaki sabit kalıplarla eşleştirilir; hiçbir metin
komut, sorgu veya model talimatı olarak kullanılmaz. Bu yüzden belgeye gizlenmiş talimatlar etkisizdir.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from decimal import Decimal

from .model import Line, Page
from .text import DATE, amounts, clean, fold, parse_date, valid_tax_id

CENT = Decimal("0.01")
VAT_RATES = (1, 8, 10, 18, 20)
# KDV satır bazında yuvarlandığı için oranla bulunan tutar birkaç kuruş oynayabilir.
VAT_TOLERANCE = Decimal("0.05")

E_DOCUMENT_NO = re.compile(r"(?<![A-Z0-9])[A-Z0-9]{3}20\d{11}(?!\d)")
LABELED_NO = re.compile(
    r"(?:FATURA|BELGE|FIS|SERI|SIRA)\s*(?:NO|NUMARASI|N0)\s*[:.]?\s*([A-Z0-9][A-Z0-9/-]{0,29})"
)
TAX_LABEL = re.compile(r"VKN|TCKN|VERGI|V\.?\s?D\b|T\.?C\.?\s*(?:KIMLIK|NO)|MERSIS")
TAX_NUMBER = re.compile(r"(?<!\d)\d{10,11}(?!\d)")
COMPANY = re.compile(r"\b(?:LTD|STI|A\.?\s?S\b|TIC|SAN|LIMITED|ANONIM|SIRKETI|MARKET|ECZANE)")
RATE = re.compile(r"%\s*(\d{1,2})(?:[.,]0+)?(?!\d)|(?<!\d)(\d{1,2})(?:[.,]0+)?\s*%")
# Tesseract "%" işaretini sıkça "96", "90", "95", "6" veya tırnak okur: "(%20)" → "(9620)". Bulunan
# oran ayrıca matrah ve tutarla doğrulanır; tutmazsa satırın güveni düşer.
MISREAD_RATE = re.compile(r"(?<![\d.,/])(?:9\d|[96]|[“”\"'][69]?)\s?(1|8|10|18|20)(?![\d/]|[.,]\d)")
UNITS = r"(?:ADET|AD|KG|GR|LT|L|M|M2|M3|MT|PAKET|PK|KUTU|KOLI|SAAT|GUN|AY|TON|SET|TAKIM|C62|NIU)"
ITEM = re.compile(
    rf"^(?:\d{{1,3}}\s+)?(?P<name>.*?[A-Z].*?)\s+(?P<quantity>\d{{1,7}}(?:[.,]\d{{1,4}})?)\s*{UNITS}\b\.?\s+"
    r"(?P<price>[\d.,]+\d)\s*(?:TL|TRY|₺)?\s"
)

PAYABLE = (
    ("ODENECEK",),
    ("VERGILER DAHIL",),
    ("GENEL TOPLAM", "G.TOPLAM"),
    ("TOPLAM", "TUTAR"),
)
NET = (("KDV MATRAH", "VERGI MATRAH", "MATRAH"), ("ARA TOPLAM", "MAL HIZMET TOPLAM", "KDV HARIC"))
VAT_TOTAL = ("TOPKDV", "TOP.KDV", "TOPLAM KDV", "KDV TOPLAM", "HESAPLANAN KDV", "KDV TUTARI")
NOT_PAYABLE = ("ARA TOPLAM", "KDV", "HIZMET", "ISKONTO", "MATRAH", "INDIRIM", "BIRIM", "PARA USTU")


@dataclass(frozen=True)
class Candidate:
    value: str | None = None
    confidence: float = 0.0

    def as_dict(self) -> dict:
        return {"value": self.value, "confidence": round(min(max(self.confidence, 0), 1), 4)}


EMPTY = Candidate()


@dataclass(frozen=True)
class Money:
    amount: Decimal
    confidence: float


@dataclass(frozen=True)
class Row:
    line: Line
    raw: str
    text: str


def extract(pages: list[Page], qr: dict[str, str] | None = None) -> dict:
    rows = [Row(line, line.text, fold(line.text)) for page in pages for line in page.lines]
    everything = "\n".join(row.text for row in rows)
    total = _payable(rows)
    net = _labeled(rows, NET)
    vat_lines = _vat_lines(rows)
    vat = _vat_total(rows, vat_lines)
    net, vat = _complete(net, vat, total)
    vat_lines = _complete_vat_lines(vat_lines, net, vat)

    fields = {
        "documentType": _document_type(everything),
        "supplierName": _supplier_name(rows),
        "supplierTaxId": _supplier_tax_id(rows),
        "documentNo": _document_no(rows),
        "documentDate": _document_date(rows),
        "currency": _currency(rows, everything),
        "netTotal": _money(net),
        "vatTotal": _money(vat),
        "payableTotal": _money(total),
    }
    fields = _check_totals(_merge_qr(fields, qr or {}))
    return {
        "pages": len(pages),
        "withholding": "TEVKIFAT" in everything,
        "fields": {name: candidate.as_dict() for name, candidate in fields.items()},
        "vatLines": vat_lines[:10],
        "lines": _items(rows)[:50],
    }


# --- Başlık alanları ---
def _document_type(text: str) -> Candidate:
    receipt = re.search(r"\bFIS\s*NO|\bEKU\b|\bZ\s*NO|OKC|YAZAR\s*KASA|BILGI FISI", text)
    invoice = re.search(r"FATURA", text)
    if invoice and not receipt:
        return Candidate("INVOICE", 0.97)
    if receipt and not invoice:
        return Candidate("RECEIPT", 0.95)
    # İkisi de geçiyorsa (örneğin e-Arşiv bilgi fişi) veya hiçbiri yoksa kullanıcı karar verir.
    return Candidate("RECEIPT" if receipt else "INVOICE", 0.6)


def _seller_rows(rows: list[Row]) -> list[Row]:
    """Alıcı bölümü "Sayın" ile başlar; satıcı ondan öncedir."""
    for index, row in enumerate(rows):
        if index > 0 and re.match(r"SAYIN\b|ALICI\b|MUSTERI\b", row.text):
            return rows[:index]
    return rows


def _supplier_name(rows: list[Row]) -> Candidate:
    seller = _seller_rows(rows)[:12]
    for row in seller:
        if COMPANY.search(row.text) and not TAX_LABEL.search(row.text):
            return Candidate(clean(row.raw, 200), row.line.confidence)
    for row in seller:
        letters = sum(char.isalpha() for char in row.raw)
        if letters >= 4 and letters >= len(row.raw) * 0.6 and "FATURA" not in row.text:
            return Candidate(clean(row.raw, 200), min(row.line.confidence, 0.7))
    return EMPTY


def _supplier_tax_id(rows: list[Row]) -> Candidate:
    seller = _seller_rows(rows)
    found: list[Candidate] = []
    for row in seller:
        for match in TAX_NUMBER.finditer(row.text):
            if valid_tax_id(match.group()):
                sure = 1.0 if TAX_LABEL.search(row.text) else 0.8
                found.append(Candidate(match.group(), row.line.confidence * sure))
    if not found:
        return EMPTY
    best = max(found, key=lambda item: item.confidence)
    # Satıcı bölümü ayrılamadıysa ve birden çok numara varsa hangisinin satıcı olduğu belirsizdir.
    if len({item.value for item in found}) > 1:
        return Candidate(found[0].value, min(found[0].confidence, 0.6))
    return best


def _document_no(rows: list[Row]) -> Candidate:
    for row in rows:
        if match := E_DOCUMENT_NO.search(row.text):
            return Candidate(match.group(), row.line.confidence)
    for row in rows:
        match = LABELED_NO.search(row.text)
        if match and re.search(r"\d", match.group(1)):
            return Candidate(match.group(1), row.line.confidence * 0.95)
    return EMPTY


def _document_date(rows: list[Row]) -> Candidate:
    dated = [(row, value) for row in rows if (value := parse_date(row.text))]
    if not dated:
        return EMPTY
    for label, weight in ((r"(FATURA|DUZENLE\w*|BELGE)\s*TARIHI", 1.0), (r"\bTARIH", 0.97)):
        for row, value in dated:
            if re.search(label, row.text) and not re.search(r"VADE|SIPARIS|IRSALIYE", row.text):
                return Candidate(value, row.line.confidence * weight)
    row, value = dated[0]
    sure = 0.92 if len({item for _, item in dated}) == 1 else 0.6
    return Candidate(value, row.line.confidence * sure)


def _currency(rows: list[Row], text: str) -> Candidate:
    foreign = {
        "USD": r"\bUSD\b|\$",
        "EUR": r"\bEUR(?:O)?\b|€",
        "GBP": r"\bGBP\b|£",
    }
    totals = "\n".join(row.raw.upper() for row in rows if re.search(r"TOPLAM|ODENECEK", row.text))
    for code, pattern in foreign.items():
        if re.search(pattern, totals):
            return Candidate(code, 0.9)
    if re.search(r"\bTL\b|\bTRY\b|₺", text):
        return Candidate("TRY", 0.97)
    return Candidate("TRY", 0.88)


# --- Tutarlar ---
def _money(value: Money | None) -> Candidate:
    return Candidate(f"{value.amount:.2f}", value.confidence) if value else EMPTY


def _amount_at(rows: list[Row], index: int) -> Money | None:
    """Etiketin satırındaki son tutar; yoksa hemen alttaki satırda tek başına duran tutar."""
    if values := amounts(rows[index].text):
        return Money(values[-1], rows[index].line.confidence)
    if index + 1 < len(rows):
        below = rows[index + 1]
        values = amounts(below.text)
        if len(values) == 1 and not re.search(r"[A-Z]{4}", below.text):
            return Money(values[0], below.line.confidence * 0.9)
    return None


def _payable(rows: list[Row]) -> Money | None:
    for labels in PAYABLE:
        found = [
            value
            for index, row in enumerate(rows)
            if any(label in row.text for label in labels)
            and not any(word in row.text for word in NOT_PAYABLE)
            and (value := _amount_at(rows, index))
        ]
        if found:
            # Zayıf etikette birden çok farklı tutar varsa en büyüğü alınır ama kesin sayılmaz.
            best = max(found, key=lambda item: item.amount)
            unsure = labels is PAYABLE[-1] and len({item.amount for item in found}) > 1
            return Money(best.amount, best.confidence * (0.8 if unsure else 1))
    return None


def _labeled(rows: list[Row], groups: tuple[tuple[str, ...], ...]) -> Money | None:
    for labels in groups:
        found = [
            value
            for index, row in enumerate(rows)
            if any(label in row.text for label in labels) and (value := _amount_at(rows, index))
        ]
        if found:
            if len(found) == 1 or labels is not groups[0]:
                return found[-1]
            # Oran başına ayrı matrah satırları.
            return Money(sum(item.amount for item in found), min(item.confidence for item in found))
    return None


def _rate(text: str) -> int | None:
    for match in RATE.finditer(text):
        rate = int(match.group(1) or match.group(2))
        if rate in VAT_RATES:
            return rate
    misread = MISREAD_RATE.search(text)
    return int(misread.group(1)) if misread else None


def _vat_lines(rows: list[Row]) -> list[dict]:
    """Oranı yazan KDV satırları: "Hesaplanan KDV (%20) 200,00" veya "KDV %10 *12,50"."""
    vat: dict[int, Money] = {}
    base: dict[int, Money] = {}
    for index, row in enumerate(rows):
        rate = _rate(row.text)
        if rate is None or "KDV" not in row.text or ITEM.match(row.text):
            continue
        if value := _amount_at(rows, index):
            target = base if "MATRAH" in row.text else vat
            target.setdefault(rate, value)
    result = []
    for rate, value in sorted(vat.items()):
        net = base.get(rate)
        result.append(
            {
                "rate": str(rate),
                "net": f"{net.amount:.2f}" if net else None,
                "vat": f"{value.amount:.2f}",
                "confidence": min(value.confidence, net.confidence if net else 1.0),
            }
        )
    return result


def _vat_total(rows: list[Row], vat_lines: list[dict]) -> Money | None:
    for index, row in enumerate(rows):
        if any(label in row.text for label in VAT_TOTAL) and _rate(row.text) is None:
            if "MATRAH" not in row.text and (value := _amount_at(rows, index)):
                return value
    if vat_lines:
        return Money(
            sum(Decimal(line["vat"]) for line in vat_lines),
            min(line["confidence"] for line in vat_lines),
        )
    return None


def _complete(
    net: Money | None, vat: Money | None, total: Money | None
) -> tuple[Money | None, Money | None]:
    """Yazmayan tek tutarı diğer ikisinden bulur; hesaplanan değer okunan kadar kesin sayılmaz."""
    if total and vat and not net and total.amount > vat.amount:
        net = Money(total.amount - vat.amount, min(total.confidence, vat.confidence) * 0.95)
    elif total and net and not vat and total.amount >= net.amount:
        vat = Money(total.amount - net.amount, min(total.confidence, net.confidence) * 0.7)
    return net, vat


def _complete_vat_lines(lines: list[dict], net: Money | None, vat: Money | None) -> list[dict]:
    if not lines and net and vat and net.amount > 0:
        rate = next(
            (r for r in VAT_RATES if abs(net.amount * r / 100 - vat.amount) <= VAT_TOLERANCE), None
        )
        if rate:
            confidence = min(net.confidence, vat.confidence) * 0.95
            lines = [
                {
                    "rate": str(rate),
                    "net": f"{net.amount:.2f}",
                    "vat": f"{vat.amount:.2f}",
                    "confidence": confidence,
                }
            ]
    for line in lines:
        amount = Decimal(line["vat"])
        if line["net"] is None:
            if len(lines) == 1 and net:
                line["net"] = f"{net.amount:.2f}"
                line["confidence"] = min(line["confidence"], net.confidence)
            else:
                line["net"] = f"{(amount * 100 / int(line['rate'])).quantize(CENT):.2f}"
                line["confidence"] *= 0.7
        # Matrah, oran ve KDV birbirini doğrulamıyorsa satıra güvenilmez.
        if abs(Decimal(line["net"]) * int(line["rate"]) / 100 - amount) > VAT_TOLERANCE:
            line["confidence"] = min(line["confidence"], 0.4)
        line["confidence"] = round(line["confidence"], 4)
    return lines


def _check_totals(fields: dict[str, Candidate]) -> dict[str, Candidate]:
    """Ara Toplam + KDV = Genel Toplam. Tutmuyorsa üç alanın da güveni düşer."""
    names = ("netTotal", "vatTotal", "payableTotal")
    values = [fields[name].value for name in names]
    if all(values):
        net, vat, total = (Decimal(value) for value in values if value)
        if net + vat == total:
            return fields
    lowered = {
        name: Candidate(fields[name].value, min(fields[name].confidence, 0.5)) for name in names
    }
    return {**fields, **lowered}


def _merge_qr(fields: dict[str, Candidate], qr: dict[str, str]) -> dict[str, Candidate]:
    merged = dict(fields)
    for name, value in qr.items():
        current = fields.get(name, EMPTY)
        if current.value == value:
            merged[name] = Candidate(value, max(current.confidence, 0.99))
        elif current.value is None or current.confidence < 0.7:
            merged[name] = Candidate(value, 0.93)
        else:
            # Karekod ile yazı çelişiyor: hangisinin doğru olduğuna kullanıcı karar verir.
            merged[name] = Candidate(current.value, 0.5)
    return merged


# --- Kalemler ---
def _items(rows: list[Row]) -> list[dict]:
    """e-Fatura tablosundaki "ad, miktar birim, birim fiyat … %oran" satırları."""
    items = []
    for row in rows:
        match = ITEM.match(row.text)
        if not match or DATE.search(row.text):
            continue
        price = amounts(match.group("price"))
        quantity = _quantity(match.group("quantity"))
        if len(price) != 1 or quantity is None:
            continue
        rate = _rate(row.text[match.end("quantity") :])
        items.append(
            {
                # Katlanmış metin aynı uzunluktadır; ad özgün harfleriyle alınır.
                "description": clean(row.raw[match.start("name") : match.end("name")], 300),
                "quantity": quantity,
                "unitPrice": f"{price[0]:.2f}",
                "vatRate": str(rate) if rate is not None else None,
                "confidence": round(row.line.confidence, 4),
            }
        )
    return [item for item in items if len(item["description"]) >= 2]


def _quantity(text: str) -> str | None:
    value = Decimal(text.replace(",", "."))
    return f"{value.normalize():f}" if value > 0 else None
