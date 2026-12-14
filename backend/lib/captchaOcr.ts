// Client for the local captcha OCR service in ops/captcha-ocr (PP-OCR models via RapidOCR).
const OCR_URL = String(process.env.CAPTCHA_OCR_URL || 'http://127.0.0.1:8866/recognize').trim();
const OCR_TIMEOUT_MS = 8_000;

export async function recognizeImageText(image: Buffer, mimeType = 'image/png'): Promise<string[]> {
  if (!OCR_URL) return [];

  try {
    const response = await fetch(OCR_URL, {
      method: 'POST',
      headers: { 'Content-Type': mimeType },
      body: new Uint8Array(image),
      signal: AbortSignal.timeout(OCR_TIMEOUT_MS),
    });
    if (!response.ok) return [];

    const payload = (await response.json()) as { texts?: unknown };
    if (!Array.isArray(payload.texts)) return [];
    const texts = payload.texts.map((text) => String(text).trim()).filter(Boolean);
    return [...new Set(texts)];
  } catch {
    return [];
  }
}
