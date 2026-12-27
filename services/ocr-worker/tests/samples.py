"""Uydurma belgeler. Vergi numaraları yalnızca kontrol hanesi tutan rastgele sayılardır."""

from __future__ import annotations

import io

from PIL import Image, ImageDraw, ImageFont

from app.model import Line, Page, Word

INVOICE = [
    "IŞIK KIRTASİYE SANAYİ VE TİC. LTD. ŞTİ.",
    "Vergi Dairesi: KADIKÖY  VKN: {seller}",
    "e-Arşiv Fatura",
    "SAYIN ÖRNEK ALICI A.Ş.  Fatura No: ABC2026000000042",
    "VKN: {buyer}  Fatura Tarihi: 05-03-2026",
    "Sıra Açıklama Miktar Birim Fiyat KDV Oranı KDV Tutarı Tutar",
    "1 Fotokopi kağıdı 10 Adet 100,00 TL %20 200,00 TL 1.000,00 TL",
    "2 Defter 5 Adet 50,00 TL %10 25,00 TL 250,00 TL",
    "Mal Hizmet Toplam Tutarı 1.250,00 TL",
    "KDV Matrahı (%10) 250,00 TL",
    "Hesaplanan KDV (%10) 25,00 TL",
    "KDV Matrahı (%20) 1.000,00 TL",
    "Hesaplanan KDV (%20) 200,00 TL",
    "Vergiler Dahil Toplam Tutar 1.475,00 TL",
    "Ödenecek Tutar 1.475,00 TL",
]
RECEIPT = [
    "GÜNEŞ MARKET",
    "KADIKÖY V.D. {seller}",
    "TARİH: 05/03/2026 SAAT: 12:30",
    "FİŞ NO: 0042",
    "EKMEK %1 *20,20",
    "TOPKDV *0,20",
    "TOPLAM *20,20",
    "NAKİT *20,20",
    "EKÜ NO: 0001 Z NO: 0123",
]


def _digit(nine: str) -> str:
    total = 0
    for index, char in enumerate(nine):
        shifted = (int(char) + 9 - index) % 10
        if shifted:
            total += (shifted * 2 ** (9 - index)) % 9 or 9
    return nine + str((10 - total % 10) % 10)


SELLER = _digit("123456789")
BUYER = _digit("987654321")


def fill(lines: list[str]) -> list[str]:
    return [line.format(seller=SELLER, buyer=BUYER) for line in lines]


def page(lines: list[str], confidence: float = 0.96) -> Page:
    return Page(
        [
            Line(tuple(Word(part, confidence, x, y, 1) for x, part in enumerate(line.split())))
            for y, line in enumerate(fill(lines))
        ]
    )


def draw(lines: list[str], angle: float = 0) -> Image.Image:
    font = ImageFont.truetype("DejaVuSans.ttf", 30)
    image = Image.new("RGB", (1500, 90 + 62 * len(lines)), "white")
    pen = ImageDraw.Draw(image)
    for index, line in enumerate(fill(lines)):
        pen.text((60, 40 + 62 * index), line, font=font, fill=(25, 25, 25))
    return image.rotate(angle, expand=True, fillcolor="white") if angle else image


def encode(image: Image.Image, kind: str) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, kind)
    return buffer.getvalue()


def text_pdf(lines: list[str]) -> bytes:
    """Metin katmanı olan en küçük PDF; yalnızca ASCII."""
    body = "BT /F1 11 Tf 14 TL 40 800 Td " + " ".join(
        f"({line.translate(str.maketrans({'(': '[', ')': ']'}))}) Tj T*" for line in lines
    )
    stream = (body + " ET").encode("ascii")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R "
        b"/Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length %d >>\nstream\n%s\nendstream" % (len(stream), stream),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out, offsets = b"%PDF-1.4\n", []
    for number, item in enumerate(objects, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n%s\nendobj\n" % (number, item)
    start = len(out)
    out += b"xref\n0 6\n0000000000 65535 f \n"
    out += b"".join(b"%010d 00000 n \n" % offset for offset in offsets)
    return out + b"trailer << /Size 6 /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF" % start
