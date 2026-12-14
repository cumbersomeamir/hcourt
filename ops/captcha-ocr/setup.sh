#!/usr/bin/env bash
# Creates ops/captcha-ocr/.venv and installs the OCR service dependencies.
set -Eeuo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
python3 -m venv .venv
.venv/bin/python -m pip install --upgrade pip >/dev/null
.venv/bin/python -m pip install -r requirements.txt
