"""Local captcha OCR service for the hcourt backend.

Runs the PaddleOCR (PP-OCR) models through RapidOCR + ONNX Runtime and listens
on 127.0.0.1 only. The backend posts the raw captcha image bytes to
POST /recognize and gets back {"texts": [...]}.

Env:
  CAPTCHA_OCR_HOST  bind address (default 127.0.0.1)
  CAPTCHA_OCR_PORT  port (default 8866)
"""

import io
import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
from PIL import Image
from rapidocr import RapidOCR

HOST = os.environ.get("CAPTCHA_OCR_HOST", "127.0.0.1")
PORT = int(os.environ.get("CAPTCHA_OCR_PORT", "8866"))
MAX_BODY_BYTES = 2 * 1024 * 1024

engine = RapidOCR()
engine_lock = threading.Lock()


def recognize(image_bytes: bytes) -> list[str]:
    image = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    pixels = np.array(image)
    texts: list[str] = []
    with engine_lock:
        # Captchas are one short line, so read the whole image directly first,
        # then also run detection + recognition in case the text is offset.
        for options in ({"use_det": False, "use_cls": False, "use_rec": True}, {}):
            result = engine(pixels, **options)
            for text in getattr(result, "txts", None) or ():
                text = str(text).strip()
                if text and text not in texts:
                    texts.append(text)
    return texts


class Handler(BaseHTTPRequestHandler):
    def _send(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        if self.path == "/health":
            self._send(200, {"ok": True})
        else:
            self._send(404, {"error": "not found"})

    def do_POST(self) -> None:
        if self.path != "/recognize":
            self._send(404, {"error": "not found"})
            return
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > MAX_BODY_BYTES:
            self._send(400, {"error": "send the image bytes as the request body (max 2 MB)"})
            return
        started = time.monotonic()
        try:
            texts = recognize(self.rfile.read(length))
        except Exception as error:  # bad image or OCR failure
            print(f"recognize failed bytes={length} error={error!r}", flush=True)
            self._send(422, {"error": str(error)})
            return
        elapsed_ms = round((time.monotonic() - started) * 1000)
        print(f"recognize bytes={length} ms={elapsed_ms} texts={texts}", flush=True)
        self._send(200, {"texts": texts})

    def log_message(self, format: str, *args) -> None:
        pass


if __name__ == "__main__":
    # Warm the models up so the first real captcha is fast.
    warmup = io.BytesIO()
    Image.new("RGB", (120, 40), "white").save(warmup, "PNG")
    recognize(warmup.getvalue())
    print(f"captcha-ocr listening on http://{HOST}:{PORT}", flush=True)
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
