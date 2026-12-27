FROM python:3.12-slim-bookworm AS base
WORKDIR /srv
# onnxruntime varsayılan olarak Microsoft'a kullanım verisi gönderir; başlamadan kapatılır.
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 ORT_DISABLE_TELEMETRY=1
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# Testler modeli taklit eder; büyük dosya CI'da ayrıca indirilmez.
FROM base AS test
COPY requirements-dev.txt ./
RUN pip install --no-cache-dir -r requirements-dev.txt
COPY . .
CMD ["python", "-m", "pytest", "-q"]

# Model görüntüye sabit sürüm ve özetle girer; çalışırken hiçbir şey indirilmez.
FROM base AS runtime
ENV MODEL_REVISION=536b0662742c02347bc0e980a01041f333bce120 \
  MODEL_SHA256=3e305921506d8872816023e4c273e75d2419fb89b24da97b4fe7bce14170d671
RUN python -c "import os; from huggingface_hub import snapshot_download; snapshot_download('Systran/faster-whisper-small', revision=os.environ['MODEL_REVISION'], local_dir='/models/small')" \
  && echo "$MODEL_SHA256  /models/small/model.bin" | sha256sum -c - \
  && rm -rf /models/small/.cache /root/.cache
ENV HF_HUB_OFFLINE=1
COPY app ./app
USER nobody
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]
