FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
WORKDIR /app
COPY requirements.txt .
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-msa tesseract-ocr-ara && \
    rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir -r requirements.txt && \
    groupadd -g 10001 jadual && useradd -u 10001 -g 10001 -M jadual && \
    install -d -o 10001 -g 10001 -m 0750 /data
COPY app.py schedule.py provider.py setup_guide.py curriculum_guide.py allocation_guide.py staffing.py relief.py document_scan.py printing.py migration.sql migration-2.sql migration-3.sql migration-4.sql ./
COPY static ./static
USER 10001:10001
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8785", "--no-proxy-headers", "--no-access-log", "--limit-concurrency", "28"]
