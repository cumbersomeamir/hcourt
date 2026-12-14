FROM python:3.12-slim

WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libglib2.0-0 libgomp1 \
  && rm -rf /var/lib/apt/lists/*
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY server.py ./
# Load the OCR models once at build time so the container starts without downloading them.
RUN python -c "from rapidocr import RapidOCR; RapidOCR()"

ENV CAPTCHA_OCR_HOST=0.0.0.0
ENV CAPTCHA_OCR_PORT=8866
EXPOSE 8866
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8866/health', timeout=3)"
CMD ["python", "server.py"]
