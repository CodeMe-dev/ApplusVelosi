// mammoth and pdfjs-dist are dynamically imported on demand when a candidate uploads a DOCX or PDF resume.

let workerReadyPromise: Promise<void> | null = null;

function ensurePdfJsWorker(): Promise<void> {
  const g = globalThis as { pdfjsWorker?: { WorkerMessageHandler?: unknown } };
  if (g.pdfjsWorker?.WorkerMessageHandler) {
    return Promise.resolve();
  }
  if (!workerReadyPromise) {
    workerReadyPromise = import('pdfjs-dist/build/pdf.worker.min.mjs')
      .then((workerMod) => {
        g.pdfjsWorker = workerMod as { WorkerMessageHandler?: unknown };
      })
      .catch((err) => {
        workerReadyPromise = null;
        throw err;
      });
  }
  return workerReadyPromise;
}

export interface PreparedPageImage {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  data: string; // base64 without data: prefix
}

export interface PreparedResumePayload {
  mode: 'extracted' | 'multipart';
  fileName: string;
  extractedText?: string;
  pageImages?: PreparedPageImage[];
}

function arrayBufferToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

async function compressImageBlobToJpegBase64(
  blob: Blob,
  maxDimension = 1500,
  quality = 0.8
): Promise<PreparedPageImage | null> {
  if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') {
    return null;
  }
  try {
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const targetW = Math.max(1, Math.round(bitmap.width * scale));
    const targetH = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return null;
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    bitmap.close();

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx < 0) return null;
    return {
      mimeType: 'image/jpeg',
      data: dataUrl.slice(commaIdx + 1),
    };
  } catch {
    return null;
  }
}

export interface PrepareResumeOptions {
  maxPdfPages?: number;
  maxImagePages?: number;
  maxImageBytes?: number;
}

async function preparePdfPayload(
  file: Blob,
  fileName: string,
  options?: PrepareResumeOptions
): Promise<PreparedResumePayload> {
  await ensurePdfJsWorker();
  const { getDocument } = await import('pdfjs-dist');
  const buffer = await file.arrayBuffer();
  const loadingTask = getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    disableFontFace: true,
  });

  const pdfDoc = await loadingTask.promise;
  try {
    const numPages = pdfDoc.numPages;
    const maxTextPages = Math.min(numPages, options?.maxPdfPages ?? 15);
    const maxImagePages = options?.maxImagePages ?? 4;
    const maxImageScanPage = options?.maxImagePages ? maxTextPages : Math.min(maxTextPages, 8);
    const maxTotalImageBytes = options?.maxImageBytes ?? 1_800_000;
    const pageTexts: string[] = [];
    const pageImages: PreparedPageImage[] = [];
    let totalImageBytes = 0;

    for (let pageNum = 1; pageNum <= maxTextPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      let pageText = '';
      try {
        const textContent = await page.getTextContent();
        pageText = textContent.items
          .map((item) => ('str' in item && typeof item.str === 'string' ? item.str : ''))
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
      } catch {
        pageText = '';
      }

      if (pageText.length >= 40) {
        pageTexts.push(`[Page ${pageNum}]\n${pageText}`);
      } else if (
        pageNum <= maxImageScanPage &&
        pageImages.length < maxImagePages &&
        totalImageBytes < maxTotalImageBytes &&
        typeof document !== 'undefined'
      ) {
        // Scanned / image-only page (e.g. scanned CV or scanned certificate)
        try {
          const baseViewport = page.getViewport({ scale: 1 });
          const maxDim = maxImagePages > 6 ? 1120 : 1250;
          const quality = maxImagePages > 6 ? 0.72 : 0.78;
          const targetScale = Math.min(1.65, Math.max(1.0, maxDim / Math.max(baseViewport.width, 1)));
          const viewport = page.getViewport({ scale: targetScale });
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.floor(viewport.width));
          canvas.height = Math.max(1, Math.floor(viewport.height));
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvas, canvasContext: ctx, viewport }).promise;
            const dataUrl = canvas.toDataURL('image/jpeg', quality);
            const commaIdx = dataUrl.indexOf(',');
            if (commaIdx > 0) {
              const b64 = dataUrl.slice(commaIdx + 1);
              pageImages.push({ mimeType: 'image/jpeg', data: b64 });
              totalImageBytes += b64.length;
            }
          }
        } catch {
          // Ignore individual page render failure
        }
      }
      page.cleanup();
    }

    const combinedText = pageTexts.join('\n\n').slice(0, 82000).trim();
    if (combinedText.length >= 30 || pageImages.length > 0) {
      return {
        mode: 'extracted',
        fileName,
        extractedText: combinedText,
        pageImages,
      };
    }

    // Fallback to raw multipart upload only if tiny (<1.8MB)
    return { mode: 'multipart', fileName };
  } finally {
    await loadingTask.destroy();
  }
}

/**
 * Extracts text (for DOCX/TXT/text PDFs) and lightweight compressed page images
 * (for scanned PDFs or large photos) in the browser so uploads stay tiny (<1 MB)
 * and Gemini responds in ~1-3 seconds without hitting proxy timeouts or size limits.
 */
export async function prepareResumePayload(
  file: Blob | File,
  explicitFileName?: string,
  options?: PrepareResumeOptions
): Promise<PreparedResumePayload> {
  const fileName = explicitFileName || (file instanceof File ? file.name : 'resume.pdf');
  const lower = fileName.toLowerCase();
  const mime = (file.type || '').toLowerCase();

  if (lower.endsWith('.txt') || mime === 'text/plain') {
    const text = (await file.text()).trim().slice(0, 82000);
    if (text.length >= 20) {
      return { mode: 'extracted', fileName, extractedText: text };
    }
    return { mode: 'multipart', fileName };
  }

  if (
    lower.endsWith('.docx') ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    try {
      const mammothMod = await import('mammoth');
      const mammothApi = mammothMod.default ?? mammothMod;
      const arrayBuffer = await file.arrayBuffer();
      const extracted = await mammothApi.extractRawText({ arrayBuffer });
      const text = (extracted.value || '').trim().slice(0, 82000);
      if (text.length >= 20) {
        return { mode: 'extracted', fileName, extractedText: text };
      }
    } catch {
      // Fall through to multipart
    }
    return { mode: 'multipart', fileName };
  }

  if (lower.endsWith('.pdf') || mime === 'application/pdf') {
    try {
      return await preparePdfPayload(file, fileName, options);
    } catch {
      return { mode: 'multipart', fileName };
    }
  }

  if (
    /\.(png|jpe?g|webp)$/.test(lower) ||
    mime === 'image/png' ||
    mime === 'image/jpeg' ||
    mime === 'image/webp'
  ) {
    if (file.size > 900_000) {
      const compressed = await compressImageBlobToJpegBase64(file);
      if (compressed) {
        return {
          mode: 'extracted',
          fileName,
          pageImages: [compressed],
        };
      }
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.length > 0 && bytes.length <= 2_500_000) {
      const imgMime: PreparedPageImage['mimeType'] =
        mime === 'image/png' || lower.endsWith('.png')
          ? 'image/png'
          : mime === 'image/webp' || lower.endsWith('.webp')
            ? 'image/webp'
            : 'image/jpeg';
      return {
        mode: 'extracted',
        fileName,
        pageImages: [{ mimeType: imgMime, data: arrayBufferToBase64(bytes) }],
      };
    }
  }

  return { mode: 'multipart', fileName };
}
