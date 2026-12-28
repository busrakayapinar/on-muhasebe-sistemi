"""Uydurma fatura görseli; standart çıktıya base64 yazar."""

import base64
import io
import sys

from PIL import Image, ImageDraw, ImageFont

LINES = [
    "ORNEK KIRTASIYE LTD. STI.",
    "e-Arsiv Fatura",
    "Fatura No: ABC2026000000042",
    "Fatura Tarihi: 05-03-2026",
    "Fotokopi kagidi 10 Adet 100,00 TL %20 200,00 TL 1.000,00 TL",
    "KDV Matrahi (%20) 1.000,00 TL",
    "Hesaplanan KDV (%20) 200,00 TL",
    "Vergiler Dahil Toplam Tutar 1.200,00 TL",
    "Odenecek Tutar 1.200,00 TL",
]
image = Image.new("L", (1654, 2339), 255)
draw = ImageDraw.Draw(image)
font = ImageFont.load_default(34)
for index, line in enumerate(LINES):
    draw.text((120, 150 + index * 90), line, font=font, fill=0)
buffer = io.BytesIO()
image.save(buffer, "PNG")
sys.stdout.write(base64.b64encode(buffer.getvalue()).decode())
