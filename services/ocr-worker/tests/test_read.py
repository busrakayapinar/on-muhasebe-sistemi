"""Tesseract ile gerçek okuma. Docker görüntüsünün `test` aşamasında çalışır."""

import shutil

import pytest

from app import document
from app.model import UnreadableDocument
from app.worker import in_scope, read_document
from tests.samples import INVOICE, RECEIPT, SELLER, draw, encode, text_pdf

needs_ocr = pytest.mark.skipif(shutil.which("tesseract") is None, reason="Tesseract yok")

ASCII_INVOICE = [
    "ISIK KIRTASIYE LTD. STI.",
    f"VKN: {SELLER}",
    "e-Fatura",
    "SAYIN ORNEK ALICI",
    "Fatura No: ABC2026000000042 Fatura Tarihi: 05-03-2026",
    "KDV Matrahi %20 1.000,00 TL",
    "Hesaplanan KDV %20 200,00 TL",
    "Odenecek Tutar 1.200,00 TL",
]


def values(result: dict) -> dict:
    return {name: item["value"] for name, item in result["fields"].items()}


@needs_ocr
@pytest.mark.parametrize(
    ("kind", "mime", "angle"),
    [("PNG", "image/png", 0), ("JPEG", "image/jpeg", 3), ("WEBP", "image/webp", -4), ("PDF", "application/pdf", 0)],
)
def test_reads_scanned_invoice(kind: str, mime: str, angle: float) -> None:
    found = values(read_document(encode(draw(INVOICE, angle), kind), mime))
    assert found["supplierTaxId"] == SELLER
    assert found["documentNo"] == "ABC2026000000042"
    assert found["documentDate"] == "2026-03-05"
    assert (found["netTotal"], found["vatTotal"], found["payableTotal"]) == ("1250.00", "225.00", "1475.00")


@needs_ocr
def test_reads_receipt_photo() -> None:
    found = values(read_document(encode(draw(RECEIPT, 2), "JPEG"), "image/jpeg"))
    assert (found["documentType"], found["payableTotal"]) == ("RECEIPT", "20.20")


def test_reads_text_layer_without_ocr(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(document, "_ocr", lambda _image: pytest.fail("OCR çalışmamalı"))
    found = values(read_document(text_pdf(ASCII_INVOICE), "application/pdf"))
    assert found["supplierTaxId"] == SELLER
    assert (found["netTotal"], found["vatTotal"], found["payableTotal"]) == ("1000.00", "200.00", "1200.00")


@pytest.mark.parametrize(
    ("content", "mime"),
    [(b"%PDF-1.7 bozuk", "application/pdf"), (b"\x89PNG\r\n\x1a\nbozuk", "image/png"), (b"GIF89a", "image/png")],
)
def test_broken_file_has_a_code(content: bytes, mime: str) -> None:
    with pytest.raises(UnreadableDocument) as error:
        read_document(content, mime)
    assert error.value.code == "UNREADABLE_FILE"


def test_page_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(document, "MAX_PAGES", 0)
    with pytest.raises(UnreadableDocument) as error:
        read_document(text_pdf(ASCII_INVOICE), "application/pdf")
    assert error.value.code == "TOO_MANY_PAGES"


def test_job_must_stay_in_its_own_folder() -> None:
    tenant, company, extraction = (f"{n}0000000-0000-4000-8000-000000000000" for n in "123")
    job = {
        "tenantId": tenant,
        "companyId": company,
        "extractionId": extraction,
        "s3Key": f"tenants/{tenant}/companies/{company}/documents/x/y.pdf",
        "mimeType": "application/pdf",
    }
    assert in_scope(job)
    assert not in_scope({**job, "companyId": tenant})
    assert not in_scope({**job, "s3Key": f"tenants/{tenant}/companies/{company}/documents/../../x"})
    assert not in_scope({**job, "mimeType": "text/html"})
    assert not in_scope({})
