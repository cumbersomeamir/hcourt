# Production Operations

Use repo-root PM2 and clean installs for production. Do not run the frontend alone.

## Required layout

- Shared env dir: `$HOME/.config/hcourt`
- Backend env file: `$HOME/.config/hcourt/backend.env.local`
- Frontend env file: `$HOME/.config/hcourt/frontend.env.local` (optional)

## First install or rebuild

```bash
./ops/install-production.sh
```

This script:

- uses the Node version from `.nvmrc`
- reinstalls backend and frontend dependencies from scratch with `npm ci`
- verifies the backend runtime can load Next's native SWC binary before build/start
- rebuilds both apps
- starts/restarts `hcourt-backend`, `hcourt-frontend`, and `hcourt-worker` through PM2
- checks backend on `http://127.0.0.1:4000/api/health`
- checks frontend on `http://127.0.0.1:3000/`
- saves the PM2 process list for reboot recovery

## PM2 boot persistence

Run once on the instance:

```bash
pm2 save
pm2 startup
```

Follow the command that PM2 prints so the systemd startup hook is installed for the current user.

## Captcha OCR service

Allahabad captchas are read by a local OCR service (`ops/captcha-ocr`, PP-OCRv6 models through RapidOCR + ONNX Runtime, about 120 MB of RAM). The backend calls `CAPTCHA_OCR_URL` (default `http://127.0.0.1:8866/recognize`). If the service is down, the backend waits at most 8 seconds and then shows the manual captcha box.

- Docker Compose: `ops/preview-compose.yml` runs it as the `captcha-ocr` service and points the backend and worker at `http://captcha-ocr:8866/recognize`. The container listens on `0.0.0.0` inside the compose network; the host port is bound to `127.0.0.1:8866` only.
- PM2: `install-production.sh` creates its venv with `ops/captcha-ocr/setup.sh` (needs `python3` and `python3-venv`) and runs it as `hcourt-captcha-ocr`.
- Health check: `curl http://127.0.0.1:8866/health`
