import { renderAsync } from 'docx-preview';
import {
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import html2canvas from 'html2canvas-pro';
import JSZip from 'jszip';
import {
  degrees,
  PDFDocument,
  rgb,
  StandardFonts,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from 'pdf-lib';
import { getDocument, type PDFDocumentProxy } from 'pdfjs-dist';
import { createWorker, PSM, type Block as TesseractBlock, type Worker as TesseractWorker } from 'tesseract.js';
import * as XLSX from 'xlsx';

let workerReadyPromise: Promise<void> | null = null;

export function ensurePdfJsWorker(): Promise<void> {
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

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

export function stripExtension(fileName: string): string {
  return (fileName || 'document').replace(/\.[^.]+$/, '') || 'document';
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function downloadItemsAsZip(
  items: Array<{ fileName: string; data: Uint8Array | Blob }>,
  zipName: string
): Promise<void> {
  const zip = new JSZip();
  for (const item of items) {
    zip.file(item.fileName, item.data);
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  triggerBlobDownload(blob, zipName);
}

export function hexToRgbColor(hex: string) {
  const cleaned = (hex || '#111111').replace('#', '').trim();
  const full =
    cleaned.length === 3
      ? cleaned
          .split('')
          .map((c) => c + c)
          .join('')
      : cleaned.padEnd(6, '0').slice(0, 6);
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) return rgb(0.07, 0.07, 0.07);
  const r = ((num >> 16) & 255) / 255;
  const g = ((num >> 8) & 255) / 255;
  const b = (num & 255) / 255;
  return rgb(r, g, b);
}

export async function loadPdfJsDocument(bytes: ArrayBuffer): Promise<PDFDocumentProxy> {
  await ensurePdfJsWorker();
  const copy = new Uint8Array(bytes.slice(0));
  const loadingTask = getDocument({
    data: copy,
    useSystemFonts: true,
  });
  return loadingTask.promise;
}

export async function destroyPdfJsDocument(
  doc: PDFDocumentProxy | null | undefined
): Promise<void> {
  if (!doc) return;
  const maybeDestroy = (doc as unknown as { destroy?: () => Promise<void> }).destroy;
  if (typeof maybeDestroy === 'function') {
    await maybeDestroy.call(doc);
  }
}

export interface PdfThumbnailInfo {
  pageIndex: number; // 0-based
  pageNumber: number; // 1-based
  width: number;
  height: number;
  dataUrl: string;
}

export async function renderPdfThumbnails(
  bytes: ArrayBuffer,
  options: { scale?: number; maxPages?: number } = {}
): Promise<{ pageCount: number; thumbnails: PdfThumbnailInfo[] }> {
  const scale = options.scale ?? 0.38;
  const doc = await loadPdfJsDocument(bytes);
  try {
    const total = doc.numPages;
    const renderCount = options.maxPages ? Math.min(total, options.maxPages) : total;
    const thumbnails: PdfThumbnailInfo[] = [];

    for (let p = 1; p <= renderCount; p += 1) {
      const page = await doc.getPage(p);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      thumbnails.push({
        pageIndex: p - 1,
        pageNumber: p,
        width: viewport.width,
        height: viewport.height,
        dataUrl: canvas.toDataURL('image/jpeg', 0.84),
      });
    }

    return { pageCount: total, thumbnails };
  } finally {
    await destroyPdfJsDocument(doc);
  }
}

export async function renderSinglePdfPageToCanvas(
  doc: PDFDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  scale: number
): Promise<{ cssWidth: number; cssHeight: number }> {
  const page = await doc.getPage(pageNumber);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssViewport = page.getViewport({ scale });
  const renderViewport = page.getViewport({ scale: scale * dpr });

  canvas.width = Math.max(1, Math.ceil(renderViewport.width));
  canvas.height = Math.max(1, Math.ceil(renderViewport.height));
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport: renderViewport }).promise;
  }

  return {
    cssWidth: Math.round(cssViewport.width),
    cssHeight: Math.round(cssViewport.height),
  };
}

async function normalizeImageToEmbeddableBytes(
  blob: Blob,
  mimeHint?: string
): Promise<{ kind: 'png' | 'jpeg'; bytes: Uint8Array }> {
  const lowerMime = (mimeHint || blob.type || '').toLowerCase();
  if (lowerMime === 'image/png') {
    return { kind: 'png', bytes: new Uint8Array(await blob.arrayBuffer()) };
  }
  if (lowerMime === 'image/jpeg' || lowerMime === 'image/jpg') {
    return { kind: 'jpeg', bytes: new Uint8Array(await blob.arrayBuffer()) };
  }

  // Fallback: decode any browser-supported image (WebP, BMP, GIF, SVG) via canvas -> PNG
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file.'));
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, img.naturalWidth || img.width);
    canvas.height = Math.max(1, img.naturalHeight || img.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable to convert image.');
    ctx.drawImage(img, 0, 0);
    const outBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to encode image as PNG.'))),
        'image/png'
      );
    });
    return { kind: 'png', bytes: new Uint8Array(await outBlob.arrayBuffer()) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function embedImageDataUrlIntoPdf(
  pdfDoc: PDFDocument,
  dataUrl: string
): Promise<PDFImage> {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  const normalized = await normalizeImageToEmbeddableBytes(blob);
  return normalized.kind === 'png'
    ? pdfDoc.embedPng(normalized.bytes)
    : pdfDoc.embedJpg(normalized.bytes);
}

// ============================================================================
// 1. MERGE PDF (PDFs + optional Images)
// ============================================================================

export async function mergeFilesToPdf(
  items: Array<{ file: File | Blob; name: string }>,
  onProgress?: (pct: number, message: string) => void
): Promise<Uint8Array> {
  const outDoc = await PDFDocument.create();
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    onProgress?.(Math.round(((i + 0.2) / items.length) * 90), `Processing ${item.name}...`);
    const lowerName = item.name.toLowerCase();
    const mime = (item.file.type || '').toLowerCase();

    if (mime === 'application/pdf' || lowerName.endsWith('.pdf')) {
      const srcBytes = await item.file.arrayBuffer();
      const srcDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
      const copied = await outDoc.copyPages(srcDoc, srcDoc.getPageIndices());
      for (const page of copied) {
        outDoc.addPage(page);
      }
    } else {
      const normalized = await normalizeImageToEmbeddableBytes(item.file);
      const embedded =
        normalized.kind === 'png'
          ? await outDoc.embedPng(normalized.bytes)
          : await outDoc.embedJpg(normalized.bytes);
      const page = outDoc.addPage([embedded.width, embedded.height]);
      page.drawImage(embedded, {
        x: 0,
        y: 0,
        width: embedded.width,
        height: embedded.height,
      });
    }
  }
  onProgress?.(96, 'Finalizing merged PDF...');
  return outDoc.save();
}

// ============================================================================
// 2. SPLIT PDF
// ============================================================================

export function parsePageRangeExpression(expr: string, totalPages: number): number[][] {
  const groups: number[][] = [];
  const parts = (expr || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  for (const part of parts) {
    if (part.includes('-')) {
      const [rawStart, rawEnd] = part.split('-').map((s) => s.trim());
      const start = Math.max(1, Math.min(totalPages, Number.parseInt(rawStart, 10) || 1));
      const end = Math.max(1, Math.min(totalPages, Number.parseInt(rawEnd, 10) || totalPages));
      const lo = Math.min(start, end);
      const hi = Math.max(start, end);
      const indices: number[] = [];
      for (let p = lo; p <= hi; p += 1) indices.push(p - 1);
      if (indices.length > 0) groups.push(indices);
    } else {
      const num = Number.parseInt(part, 10);
      if (!Number.isNaN(num) && num >= 1 && num <= totalPages) {
        groups.push([num - 1]);
      }
    }
  }

  return groups;
}

export async function splitPdfDocument(
  bytes: ArrayBuffer,
  opts: {
    mode: 'ranges' | 'every_n' | 'extract_selected' | 'per_page';
    rangesExpr?: string;
    everyN?: number;
    selectedPages?: number[]; // 1-based page numbers
    baseName: string;
  },
  onProgress?: (pct: number, message: string) => void
): Promise<Array<{ fileName: string; bytes: Uint8Array; pageCount: number }>> {
  const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const totalPages = srcDoc.getPageCount();
  let pageGroups: number[][] = [];

  if (opts.mode === 'per_page') {
    pageGroups = Array.from({ length: totalPages }, (_, idx) => [idx]);
  } else if (opts.mode === 'every_n') {
    const chunk = Math.max(1, opts.everyN || 1);
    for (let i = 0; i < totalPages; i += chunk) {
      const group: number[] = [];
      for (let j = i; j < Math.min(totalPages, i + chunk); j += 1) group.push(j);
      pageGroups.push(group);
    }
  } else if (opts.mode === 'extract_selected') {
    const valid = Array.from(
      new Set((opts.selectedPages || []).filter((p) => p >= 1 && p <= totalPages))
    )
      .sort((a, b) => a - b)
      .map((p) => p - 1);
    if (valid.length > 0) pageGroups = [valid];
  } else {
    pageGroups = parsePageRangeExpression(opts.rangesExpr || '', totalPages);
  }

  if (pageGroups.length === 0) {
    throw new Error('No valid pages selected to split or extract.');
  }

  const base = stripExtension(opts.baseName);
  const outputs: Array<{ fileName: string; bytes: Uint8Array; pageCount: number }> = [];

  for (let i = 0; i < pageGroups.length; i += 1) {
    const indices = pageGroups[i];
    onProgress?.(
      Math.round(((i + 0.5) / pageGroups.length) * 95),
      `Building part ${i + 1} of ${pageGroups.length}...`
    );
    const partDoc = await PDFDocument.create();
    const copied = await partDoc.copyPages(srcDoc, indices);
    for (const page of copied) {
      partDoc.addPage(page);
    }
    const saved = await partDoc.save();
    const firstPage = indices[0] + 1;
    const lastPage = indices[indices.length - 1] + 1;
    const suffix =
      opts.mode === 'extract_selected'
        ? `extracted_${indices.length}p`
        : firstPage === lastPage
          ? `page_${firstPage}`
          : `pages_${firstPage}-${lastPage}`;
    outputs.push({
      fileName: `${base}_${suffix}.pdf`,
      bytes: saved,
      pageCount: indices.length,
    });
  }

  return outputs;
}

// ============================================================================
// 3. ORGANIZE / ROTATE / DELETE PAGES
// ============================================================================

export async function organizePdfPages(
  bytes: ArrayBuffer,
  plan: Array<{ sourcePageIndex: number; rotationDelta: number }>,
  onProgress?: (pct: number, message: string) => void
): Promise<Uint8Array> {
  if (plan.length === 0) {
    throw new Error('At least one page must remain in the PDF.');
  }
  onProgress?.(20, 'Loading PDF pages...');
  const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const outDoc = await PDFDocument.create();

  for (let i = 0; i < plan.length; i += 1) {
    const spec = plan[i];
    const [copied] = await outDoc.copyPages(srcDoc, [spec.sourcePageIndex]);
    const currentAngle = copied.getRotation().angle || 0;
    const nextAngle = (((currentAngle + spec.rotationDelta) % 360) + 360) % 360;
    copied.setRotation(degrees(nextAngle));
    outDoc.addPage(copied);
    if (i % 5 === 0) {
      onProgress?.(20 + Math.round((i / plan.length) * 70), `Assembling page ${i + 1}...`);
    }
  }

  onProgress?.(95, 'Saving organized PDF...');
  return outDoc.save();
}

// ============================================================================
// 4. COMPRESS PDF
// ============================================================================

export async function compressPdfDocument(
  bytes: ArrayBuffer,
  opts: { dpi: number; jpegQuality: number; stripMetadata: boolean },
  onProgress?: (pct: number, message: string) => void
): Promise<{ bytes: Uint8Array; usedOriginalBecauseSmaller: boolean }> {
  const srcJsDoc = await loadPdfJsDocument(bytes);
  try {
    const outDoc = await PDFDocument.create();
    const scale = Math.max(0.5, opts.dpi / 72);
    const quality = Math.min(0.95, Math.max(0.25, opts.jpegQuality));

    for (let p = 1; p <= srcJsDoc.numPages; p += 1) {
      onProgress?.(
        Math.round(((p - 0.5) / srcJsDoc.numPages) * 90),
        `Compressing page ${p} of ${srcJsDoc.numPages}...`
      );
      const page = await srcJsDoc.getPage(p);
      const baseViewport = page.getViewport({ scale: 1 });
      const renderViewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.ceil(renderViewport.width));
      canvas.height = Math.max(1, Math.ceil(renderViewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport: renderViewport }).promise;

      const jpgBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Compression JPEG encoding failed.'))),
          'image/jpeg',
          quality
        );
      });
      const jpgBytes = new Uint8Array(await jpgBlob.arrayBuffer());
      const embedded = await outDoc.embedJpg(jpgBytes);
      const outPage = outDoc.addPage([baseViewport.width, baseViewport.height]);
      outPage.drawImage(embedded, {
        x: 0,
        y: 0,
        width: baseViewport.width,
        height: baseViewport.height,
      });
    }

    if (opts.stripMetadata) {
      outDoc.setTitle('');
      outDoc.setAuthor('');
      outDoc.setSubject('');
      outDoc.setKeywords([]);
      outDoc.setProducer('');
      outDoc.setCreator('');
    }

    onProgress?.(95, 'Finalizing compressed PDF...');
    const compressedBytes = await outDoc.save({ useObjectStreams: true });
    if (compressedBytes.byteLength >= bytes.byteLength) {
      return {
        bytes: new Uint8Array(bytes),
        usedOriginalBecauseSmaller: true,
      };
    }
    return {
      bytes: compressedBytes,
      usedOriginalBecauseSmaller: false,
    };
  } finally {
    await destroyPdfJsDocument(srcJsDoc);
  }
}

// ============================================================================
// 5. PDF TO WORD (.docx) WITH OCR & SMART TABLE DETECTION
// ============================================================================

export interface PdfToWordOptions {
  scannedMode?: 'ocr' | 'image' | 'placeholder';
  ocrLanguage?: 'eng' | 'eng+ara';
  preserveTables?: boolean;
  scanContrastBoost?: number; // 1.0 = original, 1.35 = crisp cleanup
  imageWidthPercent?: number; // 55..100
  includeScannedPageFallback?: boolean; // backward compat alias
}

interface UnifiedWordToken {
  str: string;
  x: number; // left edge in 1x top-down viewport points
  endX: number; // right edge in 1x top-down viewport points
  y: number; // baseline/center Y in 1x top-down viewport points (increasing downward)
  fontSize: number;
  bold: boolean;
}

interface VisualRowCell {
  x: number;
  endX: number;
  text: string;
  avgSize: number;
  boldCount: number;
  tokenCount: number;
}

interface VisualRow {
  y: number;
  cells: VisualRowCell[];
}

function applyContrastAndCleanScanCanvas(
  canvas: HTMLCanvasElement,
  contrastFactor: number
): void {
  if (contrastFactor <= 1.02) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    // Convert luminance slightly cleaner and boost contrast
    const r = Math.min(255, Math.max(0, (d[i] - 132) * contrastFactor + 132));
    const g = Math.min(255, Math.max(0, (d[i + 1] - 132) * contrastFactor + 132));
    const b = Math.min(255, Math.max(0, (d[i + 2] - 132) * contrastFactor + 132));
    d[i] = r;
    d[i + 1] = g;
    d[i + 2] = b;
  }
  ctx.putImageData(imgData, 0, 0);
}

async function renderPageCanvasForScan(
  doc: PDFDocumentProxy,
  pageNumber: number,
  contrastFactor: number
): Promise<{
  canvas: HTMLCanvasElement;
  baseWidth: number;
  baseHeight: number;
  scale: number;
}> {
  const page = await doc.getPage(pageNumber);
  const baseVp = page.getViewport({ scale: 1 });
  const scale = Math.min(2.4, Math.max(1.6, 1680 / Math.max(1, baseVp.width)));
  const vp = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(vp.width));
  canvas.height = Math.max(1, Math.ceil(vp.height));
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
    applyContrastAndCleanScanCanvas(canvas, contrastFactor);
  }
  return {
    canvas,
    baseWidth: baseVp.width,
    baseHeight: baseVp.height,
    scale,
  };
}

function extractOcrTokensFromBlocks(
  blocks: TesseractBlock[] | null | undefined,
  scaleToBase: number
): {
  wordTokens: UnifiedWordToken[];
  lineBoxes: Array<{
    text: string;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    fontSizePt: number;
  }>;
} {
  const wordTokens: UnifiedWordToken[] = [];
  const lineBoxes: Array<{
    text: string;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    fontSizePt: number;
  }> = [];

  if (!blocks) return { wordTokens, lineBoxes };

  for (const block of blocks) {
    for (const para of block.paragraphs || []) {
      for (const line of para.lines || []) {
        const cleanLine = (line.text || '').replace(/\s+/g, ' ').trim();
        if (!cleanLine) continue;
        const lH = Math.max(6, (line.bbox.y1 - line.bbox.y0) * scaleToBase);
        const fontSizePt = Math.max(8, Math.min(36, Math.round(lH * 0.78)));
        lineBoxes.push({
          text: cleanLine,
          x0: line.bbox.x0 * scaleToBase,
          y0: line.bbox.y0 * scaleToBase,
          x1: line.bbox.x1 * scaleToBase,
          y1: line.bbox.y1 * scaleToBase,
          fontSizePt,
        });

        for (const w of line.words || []) {
          const wText = (w.text || '').trim();
          if (!wText) continue;
          const wH = Math.max(6, (w.bbox.y1 - w.bbox.y0) * scaleToBase);
          const estFont = Math.max(8, Math.min(36, Math.round(wH * 0.8)));
          const fontName = (w.font_name || '').toLowerCase();
          wordTokens.push({
            str: wText,
            x: w.bbox.x0 * scaleToBase,
            endX: w.bbox.x1 * scaleToBase,
            y: ((w.bbox.y0 + w.bbox.y1) / 2) * scaleToBase,
            fontSize: estFont,
            bold: fontName.includes('bold') || fontName.includes('black'),
          });
        }
      }
    }
  }

  return { wordTokens, lineBoxes };
}

function clusterTokensToVisualRows(tokens: UnifiedWordToken[]): VisualRow[] {
  if (tokens.length === 0) return [];
  const sorted = [...tokens].sort((a, b) => {
    if (Math.abs(a.y - b.y) > 4.5) return a.y - b.y;
    return a.x - b.x;
  });

  const rows: Array<{ y: number; items: UnifiedWordToken[] }> = [];
  for (const tok of sorted) {
    const last = rows[rows.length - 1];
    if (!last || Math.abs(last.y - tok.y) > Math.max(4.5, tok.fontSize * 0.48)) {
      rows.push({ y: tok.y, items: [tok] });
    } else {
      last.items.push(tok);
      last.y = (last.y * (last.items.length - 1) + tok.y) / last.items.length;
    }
  }

  const visualRows: VisualRow[] = [];
  for (const row of rows) {
    const rowItems = row.items.sort((a, b) => a.x - b.x);
    const cells: VisualRowCell[] = [];
    for (const item of rowItems) {
      const prevCell = cells[cells.length - 1];
      const gap = prevCell ? item.x - prevCell.endX : Infinity;
      const cellSplitThreshold = Math.max(15, item.fontSize * 1.45);
      if (!prevCell || gap > cellSplitThreshold) {
        cells.push({
          x: item.x,
          endX: Math.max(item.endX, item.x + 2),
          text: item.str,
          avgSize: item.fontSize,
          boldCount: item.bold ? 1 : 0,
          tokenCount: 1,
        });
      } else {
        const needsSpace =
          prevCell.text.length > 0 &&
          !prevCell.text.endsWith(' ') &&
          !item.str.startsWith(' ') &&
          !/^[,.;:!?)]/.test(item.str);
        prevCell.text += (needsSpace ? ' ' : '') + item.str;
        prevCell.endX = Math.max(prevCell.endX, item.endX);
        prevCell.avgSize =
          (prevCell.avgSize * prevCell.tokenCount + item.fontSize) / (prevCell.tokenCount + 1);
        prevCell.boldCount += item.bold ? 1 : 0;
        prevCell.tokenCount += 1;
      }
    }

    const cleanedCells = cells
      .map((c) => ({ ...c, text: c.text.replace(/\s+/g, ' ').trim() }))
      .filter((c) => c.text.length > 0);
    if (cleanedCells.length > 0) {
      visualRows.push({ y: row.y, cells: cleanedCells });
    }
  }

  return visualRows;
}

function buildDocxChildrenFromTokens(
  tokens: UnifiedWordToken[],
  preserveTables: boolean
): Array<Paragraph | Table> {
  const out: Array<Paragraph | Table> = [];
  if (tokens.length === 0) return out;

  const fontSizes = tokens.map((t) => t.fontSize).sort((a, b) => a - b);
  const medianSize = fontSizes[Math.floor(fontSizes.length / 2)] || 11;
  const rows = clusterTokensToVisualRows(tokens);

  let idx = 0;
  while (idx < rows.length) {
    const row = rows[idx];

    // Check if this starts a multi-row aligned table block
    if (preserveTables && row.cells.length >= 2 && row.cells.length <= 7) {
      let endIdx = idx + 1;
      while (endIdx < rows.length) {
        const candidate = rows[endIdx];
        const yGap = candidate.y - rows[endIdx - 1].y;
        const maxAllowedYGap = Math.max(26, medianSize * 3.1);
        if (
          candidate.cells.length >= 2 &&
          candidate.cells.length <= 7 &&
          yGap <= maxAllowedYGap
        ) {
          endIdx += 1;
        } else {
          break;
        }
      }

      if (endIdx - idx >= 2) {
        // Compute global column anchors across all rows in this block
        const anchors: number[] = [];
        for (let r = idx; r < endIdx; r += 1) {
          for (const cell of rows[r].cells) {
            const existing = anchors.find((ax) => Math.abs(ax - cell.x) <= 28);
            if (existing === undefined) {
              anchors.push(cell.x);
            }
          }
        }
        anchors.sort((a, b) => a - b);

        if (anchors.length >= 2 && anchors.length <= 7) {
          const tableRows: TableRow[] = [];
          for (let r = idx; r < endIdx; r += 1) {
            const bucketTexts = anchors.map(() => '');
            const bucketBold = anchors.map(() => false);
            const bucketSize = anchors.map(() => medianSize);

            for (const cell of rows[r].cells) {
              let bestCol = 0;
              let bestDist = Infinity;
              for (let c = 0; c < anchors.length; c += 1) {
                const d = Math.abs(anchors[c] - cell.x);
                if (d < bestDist) {
                  bestDist = d;
                  bestCol = c;
                }
              }
              bucketTexts[bestCol] = bucketTexts[bestCol]
                ? `${bucketTexts[bestCol]} ${cell.text}`
                : cell.text;
              if (cell.boldCount >= Math.ceil(cell.tokenCount * 0.6)) {
                bucketBold[bestCol] = true;
              }
              bucketSize[bestCol] = cell.avgSize;
            }

            const isHeaderRow = r === idx;
            tableRows.push(
              new TableRow({
                children: bucketTexts.map(
                  (txt, cIdx) =>
                    new TableCell({
                      margins: { top: 70, bottom: 70, left: 110, right: 110 },
                      shading: isHeaderRow ? { fill: 'F4F4F5' } : undefined,
                      children: [
                        new Paragraph({
                          spacing: { before: 0, after: 0 },
                          children: [
                            new TextRun({
                              text: txt,
                              bold: isHeaderRow || bucketBold[cIdx],
                              size: Math.max(17, Math.min(28, Math.round(bucketSize[cIdx] * 1.85))),
                            }),
                          ],
                        }),
                      ],
                    })
                ),
              })
            );
          }

          out.push(
            new Table({
              width: { size: 100, type: WidthType.PERCENTAGE },
              borders: {
                top: { style: BorderStyle.SINGLE, size: 4, color: 'D4D4D8' },
                bottom: { style: BorderStyle.SINGLE, size: 4, color: 'D4D4D8' },
                left: { style: BorderStyle.SINGLE, size: 4, color: 'D4D4D8' },
                right: { style: BorderStyle.SINGLE, size: 4, color: 'D4D4D8' },
                insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'E4E4E7' },
                insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'E4E4E7' },
              },
              rows: tableRows,
            })
          );
          out.push(new Paragraph({ spacing: { after: 80 }, children: [] }));
          idx = endIdx;
          continue;
        }
      }
    }

    // Standard paragraph / heading row
    const lineText = row.cells
      .map((c) => c.text)
      .join('   ')
      .replace(/\s{2,}/g, ' ')
      .trim();

    if (lineText) {
      const avgSize =
        row.cells.reduce((sum, c) => sum + c.avgSize * c.tokenCount, 0) /
        Math.max(1, row.cells.reduce((sum, c) => sum + c.tokenCount, 0));
      const boldTokens = row.cells.reduce((sum, c) => sum + c.boldCount, 0);
      const totalTokens = row.cells.reduce((sum, c) => sum + c.tokenCount, 0);
      const mostlyBold = totalTokens > 0 && boldTokens >= Math.ceil(totalTokens * 0.65);

      if (avgSize >= medianSize * 1.42 && lineText.length <= 120) {
        out.push(
          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            spacing: { before: 180, after: 100 },
            children: [new TextRun({ text: lineText, bold: true })],
          })
        );
      } else if (avgSize >= medianSize * 1.18 && lineText.length <= 140) {
        out.push(
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 140, after: 80 },
            children: [new TextRun({ text: lineText, bold: true })],
          })
        );
      } else {
        out.push(
          new Paragraph({
            spacing: { after: 85 },
            children: [
              new TextRun({
                text: lineText,
                bold: mostlyBold,
                size: Math.max(18, Math.min(32, Math.round(avgSize * 1.9))),
              }),
            ],
          })
        );
      }
    }
    idx += 1;
  }

  return out;
}

export async function convertPdfToWordDocx(
  bytes: ArrayBuffer,
  opts: PdfToWordOptions,
  onProgress?: (pct: number, message: string) => void
): Promise<{
  blob: Blob;
  totalPages: number;
  pagesWithText: number;
  scannedPages: number;
  ocrPages: number;
}> {
  const scannedMode: 'ocr' | 'image' | 'placeholder' =
    opts.scannedMode ?? (opts.includeScannedPageFallback === false ? 'placeholder' : 'ocr');
  const ocrLang = opts.ocrLanguage ?? 'eng';
  const preserveTables = opts.preserveTables ?? true;
  const contrastBoost = opts.scanContrastBoost ?? 1.28;
  const imageWidthPercent = Math.max(50, Math.min(100, opts.imageWidthPercent ?? 96));

  const pdfDoc = await loadPdfJsDocument(bytes);
  let ocrWorker: TesseractWorker | null = null;

  try {
    const totalPages = pdfDoc.numPages;
    const docChildren: Array<Paragraph | Table> = [];
    let pagesWithText = 0;
    let scannedPages = 0;
    let ocrPages = 0;

    for (let p = 1; p <= totalPages; p += 1) {
      onProgress?.(
        Math.round(((p - 0.6) / totalPages) * 85),
        `Reading page ${p} of ${totalPages}...`
      );
      const page = await pdfDoc.getPage(p);
      const viewport = page.getViewport({ scale: 1 });
      const textContent = await page.getTextContent();
      const styles = (textContent as { styles?: Record<string, { fontFamily?: string }> }).styles;

      const nativeTokens: UnifiedWordToken[] = [];
      for (const rawItem of textContent.items) {
        if (!('str' in rawItem)) continue;
        const text = rawItem.str;
        if (!text || !text.trim()) continue;
        const tr = rawItem.transform;
        const fontSize = Math.max(8, Math.round(Math.hypot(tr[0], tr[1]) || rawItem.height || 11));
        const [vx, vyBaseline] = viewport.convertToViewportPoint(tr[4], tr[5]);
        const endPt = viewport.convertToViewportPoint(tr[4] + (rawItem.width || 0), tr[5]);
        const minX = Math.min(vx, endPt[0]);
        const maxX = Math.max(vx + 2, endPt[0]);
        const fontFamily = (styles?.[rawItem.fontName]?.fontFamily || rawItem.fontName || '').toLowerCase();
        const isBold = fontFamily.includes('bold') || fontFamily.includes('black') || fontFamily.includes('heavy');

        nativeTokens.push({
          str: text,
          x: minX,
          endX: maxX,
          y: vyBaseline,
          fontSize,
          bold: isBold,
        });
      }

      const fullRawText = nativeTokens.map((t) => t.str).join('').trim();
      if (p > 1) {
        docChildren.push(new Paragraph({ children: [new PageBreak()] }));
      }

      if (fullRawText.length < 18) {
        scannedPages += 1;

        if (scannedMode === 'ocr') {
          try {
            onProgress?.(
              Math.round(((p - 0.4) / totalPages) * 85),
              `Running OCR on scanned page ${p} of ${totalPages}...`
            );
            const { canvas, scale } = await renderPageCanvasForScan(pdfDoc, p, contrastBoost);
            if (!ocrWorker) {
              onProgress?.(
                Math.round(((p - 0.35) / totalPages) * 85),
                'Loading OCR recognition engine...'
              );
              ocrWorker = await createWorker(ocrLang, undefined, {
                logger: (m) => {
                  if (m.status === 'recognizing text') {
                    const sub = Math.round((m.progress || 0) * (80 / Math.max(1, totalPages)));
                    onProgress?.(
                      Math.min(90, Math.round(((p - 0.5) / totalPages) * 85) + sub),
                      `OCR reading page ${p} of ${totalPages} (${Math.round((m.progress || 0) * 100)}%)...`
                    );
                  }
                },
              });
              await ocrWorker.setParameters({
                tessedit_pageseg_mode: PSM.AUTO,
              });
            }

            const ocrRes = await ocrWorker.recognize(canvas, {}, { blocks: true });
            const { wordTokens } = extractOcrTokensFromBlocks(ocrRes.data.blocks, 1 / scale);

            if (wordTokens.length > 0) {
              ocrPages += 1;
              pagesWithText += 1;
              docChildren.push(...buildDocxChildrenFromTokens(wordTokens, preserveTables));
              continue;
            }
          } catch {
            // Fall through smoothly to adjustable embedded image if OCR CDN is unavailable or finds no text
          }
        }

        if (scannedMode === 'image' || scannedMode === 'ocr') {
          const { canvas } = await renderPageCanvasForScan(pdfDoc, p, contrastBoost);
          const pngBlob = await new Promise<Blob>((resolve, reject) => {
            canvas.toBlob(
              (b) => (b ? resolve(b) : reject(new Error('Failed to snapshot scanned page.'))),
              'image/png'
            );
          });
          const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
          const maxDocWidthPx = Math.round(590 * (imageWidthPercent / 100));
          const ratio = Math.min(1.5, maxDocWidthPx / Math.max(1, viewport.width));
          docChildren.push(
            new Paragraph({
              children: [
                new ImageRun({
                  data: pngBytes,
                  transformation: {
                    width: Math.round(viewport.width * ratio),
                    height: Math.round(viewport.height * ratio),
                  },
                  type: 'png',
                }),
              ],
            })
          );
          continue;
        }

        docChildren.push(
          new Paragraph({
            children: [
              new TextRun({
                text: `[Page ${p}: Scanned or image-only page]`,
                italics: true,
                color: '666666',
              }),
            ],
          })
        );
        continue;
      }

      pagesWithText += 1;
      docChildren.push(...buildDocxChildrenFromTokens(nativeTokens, preserveTables));
    }

    onProgress?.(94, 'Generating Word (.docx) package...');
    const wordDoc = new Document({
      sections: [
        {
          properties: {},
          children:
            docChildren.length > 0
              ? docChildren
              : [new Paragraph({ children: [new TextRun('Empty document')] })],
        },
      ],
    });

    const blob = await Packer.toBlob(wordDoc);
    return { blob, totalPages, pagesWithText, scannedPages, ocrPages };
  } finally {
    if (ocrWorker) {
      try {
        await ocrWorker.terminate();
      } catch {
        // Ignore worker cleanup error
      }
    }
    await destroyPdfJsDocument(pdfDoc);
  }
}

// ============================================================================
// 6. WORD (.docx) TO PDF
// ============================================================================

async function waitForImagesInContainer(container: HTMLElement): Promise<void> {
  const imgs = Array.from(container.querySelectorAll('img'));
  await Promise.all(
    imgs.map((img) => {
      if (img.complete) return Promise.resolve();
      return new Promise<void>((resolve) => {
        img.addEventListener('load', () => resolve(), { once: true });
        img.addEventListener('error', () => resolve(), { once: true });
      });
    })
  );
}

export async function convertWordDocxToPdf(
  bytes: ArrayBuffer,
  onProgress?: (pct: number, message: string) => void
): Promise<Uint8Array> {
  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-14000px';
  host.style.top = '0';
  host.style.width = '980px';
  host.style.background = '#ffffff';
  host.style.zIndex = '-1';
  host.style.pointerEvents = 'none';
  document.body.appendChild(host);

  try {
    onProgress?.(18, 'Rendering Word document layout...');
    await renderAsync(bytes, host, undefined, {
      className: 'pdf24-docx',
      inWrapper: true,
      breakPages: true,
      ignoreWidth: false,
      ignoreHeight: false,
      ignoreFonts: false,
    });
    await waitForImagesInContainer(host);

    const sections = Array.from(host.querySelectorAll('section.pdf24-docx')) as HTMLElement[];
    const targets = sections.length > 0 ? sections : [host];
    const pdfDoc = await PDFDocument.create();

    for (let i = 0; i < targets.length; i += 1) {
      const target = targets[i];
      onProgress?.(
        25 + Math.round(((i + 0.5) / targets.length) * 68),
        `Capturing page ${i + 1} of ${targets.length}...`
      );
      const canvas = await html2canvas(target, {
        scale: 2,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
      });

      const rect = target.getBoundingClientRect();
      const targetPtW = Math.max(300, (rect.width || 794) * 0.75);
      const targetPtH = Math.max(300, (rect.height || 1123) * 0.75);

      // Slice tall unpaginated fallback into A4-height PDF pages if needed
      if (sections.length === 0 && targetPtH > 1100) {
        const a4W = 595.28;
        const a4H = 841.89;
        const pxPerPdfPt = canvas.width / a4W;
        const slicePxH = Math.round(a4H * pxPerPdfPt);
        for (let y = 0; y < canvas.height; y += slicePxH) {
          const h = Math.min(slicePxH, canvas.height - y);
          const sliceCanvas = document.createElement('canvas');
          sliceCanvas.width = canvas.width;
          sliceCanvas.height = h;
          const sCtx = sliceCanvas.getContext('2d');
          if (sCtx) {
            sCtx.fillStyle = '#ffffff';
            sCtx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
            sCtx.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
          }
          const jpgBlob = await new Promise<Blob>((resolve, reject) => {
            sliceCanvas.toBlob(
              (b) => (b ? resolve(b) : reject(new Error('Failed to render Word slice.'))),
              'image/jpeg',
              0.94
            );
          });
          const embedded = await pdfDoc.embedJpg(new Uint8Array(await jpgBlob.arrayBuffer()));
          const ptH = (h / canvas.width) * a4W;
          const page = pdfDoc.addPage([a4W, a4H]);
          page.drawImage(embedded, {
            x: 0,
            y: a4H - ptH,
            width: a4W,
            height: ptH,
          });
        }
      } else {
        const jpgBlob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('Failed to encode Word page.'))),
            'image/jpeg',
            0.94
          );
        });
        const embedded = await pdfDoc.embedJpg(new Uint8Array(await jpgBlob.arrayBuffer()));
        const page = pdfDoc.addPage([targetPtW, targetPtH]);
        page.drawImage(embedded, {
          x: 0,
          y: 0,
          width: targetPtW,
          height: targetPtH,
        });
      }
    }

    onProgress?.(96, 'Finalizing PDF...');
    return pdfDoc.save();
  } finally {
    host.remove();
  }
}

// ============================================================================
// 7. PDF TO IMAGES (JPG / PNG)
// ============================================================================

export async function convertPdfToImages(
  bytes: ArrayBuffer,
  opts: {
    format: 'png' | 'jpeg';
    scale: number;
    jpegQuality: number;
    baseName: string;
  },
  onProgress?: (pct: number, message: string) => void
): Promise<Array<{ fileName: string; blob: Blob; dataUrl: string; pageNumber: number }>> {
  const doc = await loadPdfJsDocument(bytes);
  try {
    const base = stripExtension(opts.baseName);
    const results: Array<{ fileName: string; blob: Blob; dataUrl: string; pageNumber: number }> =
      [];
    const mime = opts.format === 'png' ? 'image/png' : 'image/jpeg';
    const ext = opts.format === 'png' ? 'png' : 'jpg';

    for (let p = 1; p <= doc.numPages; p += 1) {
      onProgress?.(
        Math.round(((p - 0.5) / doc.numPages) * 95),
        `Rendering page ${p} of ${doc.numPages}...`
      );
      const page = await doc.getPage(p);
      const viewport = page.getViewport({ scale: opts.scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Image rendering failed.'))),
          mime,
          opts.format === 'jpeg' ? opts.jpegQuality : undefined
        );
      });
      const dataUrl = canvas.toDataURL(mime, opts.format === 'jpeg' ? opts.jpegQuality : undefined);
      results.push({
        fileName: `${base}_page_${String(p).padStart(2, '0')}.${ext}`,
        blob,
        dataUrl,
        pageNumber: p,
      });
    }

    return results;
  } finally {
    await destroyPdfJsDocument(doc);
  }
}

// ============================================================================
// 8. IMAGES TO PDF
// ============================================================================

export async function convertImagesToPdf(
  files: Array<{ file: File | Blob; name: string }>,
  opts: {
    pageSize: 'fit' | 'a4' | 'letter';
    orientation: 'auto' | 'portrait' | 'landscape';
    marginPt: number;
  },
  onProgress?: (pct: number, message: string) => void
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();

  for (let i = 0; i < files.length; i += 1) {
    const item = files[i];
    onProgress?.(
      Math.round(((i + 0.5) / files.length) * 92),
      `Adding image ${i + 1} of ${files.length}...`
    );
    const normalized = await normalizeImageToEmbeddableBytes(item.file);
    const embedded =
      normalized.kind === 'png'
        ? await pdfDoc.embedPng(normalized.bytes)
        : await pdfDoc.embedJpg(normalized.bytes);

    let pageW = embedded.width + opts.marginPt * 2;
    let pageH = embedded.height + opts.marginPt * 2;

    if (opts.pageSize !== 'fit') {
      const baseW = opts.pageSize === 'a4' ? 595.28 : 612;
      const baseH = opts.pageSize === 'a4' ? 841.89 : 792;
      const isImgLandscape = embedded.width > embedded.height;
      const useLandscape =
        opts.orientation === 'landscape' ||
        (opts.orientation === 'auto' && isImgLandscape);
      pageW = useLandscape ? baseH : baseW;
      pageH = useLandscape ? baseW : baseH;
    }

    const page = pdfDoc.addPage([pageW, pageH]);
    const availW = Math.max(20, pageW - opts.marginPt * 2);
    const availH = Math.max(20, pageH - opts.marginPt * 2);
    const scale = Math.min(availW / embedded.width, availH / embedded.height);
    const drawW = embedded.width * scale;
    const drawH = embedded.height * scale;
    page.drawImage(embedded, {
      x: (pageW - drawW) / 2,
      y: (pageH - drawH) / 2,
      width: drawW,
      height: drawH,
    });
  }

  onProgress?.(96, 'Saving PDF...');
  return pdfDoc.save();
}

// ============================================================================
// 9. EXCEL / CSV TO PDF
// ============================================================================

export function inspectSpreadsheetSheets(bytes: ArrayBuffer): {
  sheetNames: string[];
  previewRowsBySheet: Record<string, string[][]>;
} {
  const wb = XLSX.read(bytes, { type: 'array' });
  const previewRowsBySheet: Record<string, string[][]> = {};
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
    previewRowsBySheet[name] = rows.map((row) =>
      (Array.isArray(row) ? row : []).map((cell) =>
        cell === null || cell === undefined ? '' : String(cell)
      )
    );
  }
  return { sheetNames: wb.SheetNames, previewRowsBySheet };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function convertSpreadsheetToPdf(
  bytes: ArrayBuffer,
  opts: {
    sheetName?: string;
    orientation: 'landscape' | 'portrait';
    title: string;
  },
  onProgress?: (pct: number, message: string) => void
): Promise<Uint8Array> {
  const { sheetNames, previewRowsBySheet } = inspectSpreadsheetSheets(bytes);
  const chosenSheet =
    opts.sheetName && sheetNames.includes(opts.sheetName) ? opts.sheetName : sheetNames[0];
  if (!chosenSheet) {
    throw new Error('No worksheets found in this spreadsheet.');
  }

  const allRows = (previewRowsBySheet[chosenSheet] || []).filter((r) =>
    r.some((cell) => cell.trim() !== '')
  );
  if (allRows.length === 0) {
    throw new Error(`Worksheet "${chosenSheet}" is empty.`);
  }

  const maxCols = Math.max(1, ...allRows.map((r) => r.length));
  const headerRow = allRows[0] || [];
  const bodyRows = allRows.slice(1);
  const rowsPerPage = opts.orientation === 'landscape' ? 24 : 34;
  const totalChunks = Math.max(1, Math.ceil(bodyRows.length / rowsPerPage));

  const pdfDoc = await PDFDocument.create();
  const pageW = opts.orientation === 'landscape' ? 841.89 : 595.28;
  const pageH = opts.orientation === 'landscape' ? 595.28 : 841.89;
  const stagePxW = opts.orientation === 'landscape' ? 1180 : 840;

  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-14000px';
  host.style.top = '0';
  host.style.width = `${stagePxW}px`;
  host.style.background = '#ffffff';
  host.style.padding = '28px';
  host.style.fontFamily = 'Arial, Helvetica, sans-serif';
  host.style.color = '#111111';
  document.body.appendChild(host);

  try {
    for (let c = 0; c < totalChunks; c += 1) {
      onProgress?.(
        Math.round(((c + 0.5) / totalChunks) * 92),
        `Rendering spreadsheet page ${c + 1} of ${totalChunks}...`
      );
      const chunkRows = bodyRows.slice(c * rowsPerPage, (c + 1) * rowsPerPage);

      const headerHtml = Array.from({ length: maxCols }, (_, colIdx) => {
        return `<th style="border:1px solid #d4d4d8;background:#1e1e22;color:#ffffff;padding:6px 8px;text-align:left;font-size:11px;font-weight:700;word-break:break-word;">${escapeHtml(
          headerRow[colIdx] ?? `Col ${colIdx + 1}`
        )}</th>`;
      }).join('');

      const bodyHtml = chunkRows
        .map((row, rowIdx) => {
          const bg = rowIdx % 2 === 1 ? '#fafafa' : '#ffffff';
          const tds = Array.from({ length: maxCols }, (_, colIdx) => {
            return `<td style="border:1px solid #e4e4e7;background:${bg};padding:5px 8px;font-size:10.5px;color:#18181b;word-break:break-word;">${escapeHtml(
              row[colIdx] ?? ''
            )}</td>`;
          }).join('');
          return `<tr>${tds}</tr>`;
        })
        .join('');

      host.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:12px;border-bottom:2px solid #ff6900;padding-bottom:8px;">
          <div>
            <div style="font-size:15px;font-weight:700;color:#111111;">${escapeHtml(opts.title)}</div>
            <div style="font-size:11px;color:#52525b;">Sheet: ${escapeHtml(chosenSheet)}</div>
          </div>
          <div style="font-size:11px;color:#52525b;">Page ${c + 1} of ${totalChunks}</div>
        </div>
        <table style="width:100%;border-collapse:collapse;table-layout:auto;">
          <thead><tr>${headerHtml}</tr></thead>
          <tbody>${bodyHtml}</tbody>
        </table>
      `;

      const canvas = await html2canvas(host, {
        scale: 2,
        backgroundColor: '#ffffff',
        logging: false,
      });
      const jpgBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Failed to capture spreadsheet page.'))),
          'image/jpeg',
          0.93
        );
      });
      const embedded = await pdfDoc.embedJpg(new Uint8Array(await jpgBlob.arrayBuffer()));
      const pdfPage = pdfDoc.addPage([pageW, pageH]);
      const margin = 16;
      const availW = pageW - margin * 2;
      const availH = pageH - margin * 2;
      const ratio = Math.min(availW / embedded.width, availH / embedded.height);
      const drawW = embedded.width * ratio;
      const drawH = embedded.height * ratio;
      pdfPage.drawImage(embedded, {
        x: (pageW - drawW) / 2,
        y: pageH - margin - drawH,
        width: drawW,
        height: drawH,
      });
    }

    onProgress?.(96, 'Finalizing PDF...');
    return pdfDoc.save();
  } finally {
    host.remove();
  }
}

// ============================================================================
// 10. WATERMARK & PAGE NUMBERS
// ============================================================================

export async function applyWatermarkAndPageNumbers(
  bytes: ArrayBuffer,
  opts: {
    watermarkText: string;
    watermarkOpacity: number;
    watermarkSize: number;
    watermarkColorHex: string;
    watermarkAngle: number;
    addPageNumbers: boolean;
    pageNumberPosition: 'bottom-center' | 'bottom-right' | 'bottom-left' | 'top-right';
    pageNumberFormat: 'n' | 'page_n_of_total';
    startNumber: number;
  },
  onProgress?: (pct: number, message: string) => void
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const pages = pdfDoc.getPages();
  const total = pages.length;
  const wmText = opts.watermarkText.trim();
  const wmColor = hexToRgbColor(opts.watermarkColorHex);

  for (let i = 0; i < total; i += 1) {
    const page = pages[i];
    const { width, height } = page.getSize();
    onProgress?.(Math.round(((i + 0.5) / total) * 92), `Applying to page ${i + 1} of ${total}...`);

    if (wmText) {
      const textWidth = boldFont.widthOfTextAtSize(wmText, opts.watermarkSize);
      const rad = (opts.watermarkAngle * Math.PI) / 180;
      const cx = width / 2;
      const cy = height / 2;
      const x = cx - (textWidth / 2) * Math.cos(rad);
      const y = cy - (textWidth / 2) * Math.sin(rad);
      page.drawText(wmText, {
        x,
        y,
        size: opts.watermarkSize,
        font: boldFont,
        color: wmColor,
        opacity: Math.max(0.05, Math.min(1, opts.watermarkOpacity)),
        rotate: degrees(opts.watermarkAngle),
      });
    }

    if (opts.addPageNumbers) {
      const numVal = opts.startNumber + i;
      const label =
        opts.pageNumberFormat === 'page_n_of_total'
          ? `Page ${numVal} of ${opts.startNumber + total - 1}`
          : String(numVal);
      const fontSize = 10.5;
      const labelW = regularFont.widthOfTextAtSize(label, fontSize);
      const margin = 26;

      let x = (width - labelW) / 2;
      let y = margin;
      if (opts.pageNumberPosition === 'bottom-right') {
        x = Math.max(margin, width - margin - labelW);
      } else if (opts.pageNumberPosition === 'bottom-left') {
        x = margin;
      } else if (opts.pageNumberPosition === 'top-right') {
        x = Math.max(margin, width - margin - labelW);
        y = Math.max(margin, height - margin - fontSize);
      }

      page.drawText(label, {
        x,
        y,
        size: fontSize,
        font: regularFont,
        color: rgb(0.25, 0.25, 0.28),
      });
    }
  }

  onProgress?.(96, 'Saving PDF...');
  return pdfDoc.save();
}

// ============================================================================
// 11. INTERACTIVE PDF EDITOR, CLICK-TO-EDIT TEXT & SIGNER EXPORT
// ============================================================================

export type PdfStandardFontFamily = 'helvetica' | 'times' | 'courier';

export interface DetectedPdfTextLine {
  id: string;
  pageNumber: number;
  text: string;
  xNorm: number;
  yNorm: number;
  wNorm: number;
  hNorm: number;
  fontSizePt: number;
  fontFamily: PdfStandardFontFamily;
  bold: boolean;
  italic: boolean;
  source: 'native' | 'ocr';
}

function detectPdfTextFontStyle(
  rawFontName?: string,
  styleFontFamily?: string
): { fontFamily: PdfStandardFontFamily; bold: boolean; italic: boolean } {
  const name = (rawFontName || '').toLowerCase();
  const cssFamily = (styleFontFamily || '').toLowerCase();
  const combined = `${name} ${cssFamily}`;

  const bold =
    /bold|black|heavy|semibold|demibold|demi|extrabold|ultrabold/.test(combined) ||
    /[-_,]b(?:$|[^a-z])/.test(name);
  const italic =
    /italic|oblique|slant/.test(combined) ||
    /[-_,](?:i|it|bi|bo)(?:$|[^a-z])/.test(name);

  let fontFamily: PdfStandardFontFamily = 'helvetica';
  if (/courier|mono|consolas|menlo|monaco|lucide console|fixed|code|typewriter/.test(combined)) {
    fontFamily = 'courier';
  } else {
    const withoutSansSerif = combined.replace(/sans-serif/g, '');
    if (
      /times|georgia|garamond|palatino|cambria|minion|baskerville|bookman|century|roman|serif/.test(
        withoutSansSerif
      )
    ) {
      fontFamily = 'times';
    }
  }

  return { fontFamily, bold, italic };
}

export async function extractPdfPageTextLines(
  doc: PDFDocumentProxy,
  pageNumber: number
): Promise<DetectedPdfTextLine[]> {
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  const textContent = await page.getTextContent();
  const styles = (textContent as { styles?: Record<string, { fontFamily?: string }> }).styles;

  const items: Array<{
    str: string;
    x0: number;
    x1: number;
    yBaseline: number;
    fontSize: number;
    fontFamily: PdfStandardFontFamily;
    bold: boolean;
    italic: boolean;
    weight: number;
  }> = [];

  for (const rawItem of textContent.items) {
    if (!('str' in rawItem)) continue;
    const text = rawItem.str;
    if (!text || !text.trim()) continue;
    const tr = rawItem.transform;
    const rawSize = Math.hypot(tr[0], tr[1]) || rawItem.height || 11;
    const fontSize = Math.max(6, Math.min(72, rawSize));
    const [vx, vyBaseline] = viewport.convertToViewportPoint(tr[4], tr[5]);
    const endPt = viewport.convertToViewportPoint(tr[4] + (rawItem.width || 0), tr[5]);
    const detectedStyle = detectPdfTextFontStyle(
      rawItem.fontName,
      styles?.[rawItem.fontName]?.fontFamily
    );

    items.push({
      str: text,
      x0: Math.min(vx, endPt[0]),
      x1: Math.max(vx + 2, endPt[0]),
      yBaseline: vyBaseline,
      fontSize,
      fontFamily: detectedStyle.fontFamily,
      bold: detectedStyle.bold,
      italic: detectedStyle.italic,
      weight: Math.max(1, text.trim().length),
    });
  }

  if (items.length === 0) return [];

  items.sort((a, b) => {
    if (Math.abs(a.yBaseline - b.yBaseline) > 4.5) return a.yBaseline - b.yBaseline;
    return a.x0 - b.x0;
  });

  // Group into continuous horizontal phrase/line boxes (splitting across big column gaps)
  const segments: Array<{
    x0: number;
    x1: number;
    yBaseline: number;
    fontSizeSum: number;
    boldWeight: number;
    italicWeight: number;
    familyWeights: Record<PdfStandardFontFamily, number>;
    totalWeight: number;
    count: number;
    text: string;
  }> = [];

  for (const it of items) {
    const prev = segments[segments.length - 1];
    const sameRow = prev && Math.abs(prev.yBaseline - it.yBaseline) <= Math.max(4.5, it.fontSize * 0.45);
    const gap = sameRow && prev ? it.x0 - prev.x1 : Infinity;
    if (!prev || !sameRow || gap > Math.max(18, it.fontSize * 1.9)) {
      const familyWeights: Record<PdfStandardFontFamily, number> = {
        helvetica: 0,
        times: 0,
        courier: 0,
      };
      familyWeights[it.fontFamily] = it.weight;
      segments.push({
        x0: it.x0,
        x1: it.x1,
        yBaseline: it.yBaseline,
        fontSizeSum: it.fontSize * it.weight,
        boldWeight: it.bold ? it.weight : 0,
        italicWeight: it.italic ? it.weight : 0,
        familyWeights,
        totalWeight: it.weight,
        count: 1,
        text: it.str,
      });
    } else {
      const needsSpace =
        prev.text.length > 0 &&
        !prev.text.endsWith(' ') &&
        !it.str.startsWith(' ') &&
        !/^[,.;:!?)]/.test(it.str);
      prev.text += (needsSpace ? ' ' : '') + it.str;
      prev.x1 = Math.max(prev.x1, it.x1);
      prev.yBaseline = (prev.yBaseline * prev.count + it.yBaseline) / (prev.count + 1);
      prev.fontSizeSum += it.fontSize * it.weight;
      prev.boldWeight += it.bold ? it.weight : 0;
      prev.italicWeight += it.italic ? it.weight : 0;
      prev.familyWeights[it.fontFamily] += it.weight;
      prev.totalWeight += it.weight;
      prev.count += 1;
    }
  }

  const vw = Math.max(1, viewport.width);
  const vh = Math.max(1, viewport.height);

  return segments
    .map((seg, idx): DetectedPdfTextLine | null => {
      const clean = seg.text.replace(/\s+/g, ' ').trim();
      if (!clean) return null;
      const avgSize = seg.fontSizeSum / Math.max(1, seg.totalWeight);
      const fontSizePt = Math.max(6, Math.min(72, Number(avgSize.toFixed(1))));
      const dominantFamily: PdfStandardFontFamily =
        seg.familyWeights.times >= seg.familyWeights.helvetica &&
        seg.familyWeights.times >= seg.familyWeights.courier
          ? 'times'
          : seg.familyWeights.courier > seg.familyWeights.helvetica
            ? 'courier'
            : 'helvetica';
      const topY = Math.max(0, seg.yBaseline - fontSizePt * 0.88);
      const bottomY = Math.min(vh, seg.yBaseline + fontSizePt * 0.28);
      const leftX = Math.max(0, seg.x0 - 2);
      const rightX = Math.min(vw, seg.x1 + 2);
      return {
        id: `native_${pageNumber}_${idx}`,
        pageNumber,
        text: clean,
        xNorm: leftX / vw,
        yNorm: topY / vh,
        wNorm: Math.max(0.02, (rightX - leftX) / vw),
        hNorm: Math.max(0.014, (bottomY - topY) / vh),
        fontSizePt,
        fontFamily: dominantFamily,
        bold: seg.boldWeight >= seg.totalWeight * 0.55,
        italic: seg.italicWeight >= seg.totalWeight * 0.55,
        source: 'native',
      };
    })
    .filter((v): v is DetectedPdfTextLine => v !== null);
}

export async function recognizePdfPageTextLinesOcr(
  doc: PDFDocumentProxy,
  pageNumber: number,
  lang: 'eng' | 'eng+ara' = 'eng',
  onProgress?: (pct: number, message: string) => void
): Promise<DetectedPdfTextLine[]> {
  let worker: TesseractWorker | null = null;
  try {
    onProgress?.(10, `Rendering page ${pageNumber} for OCR...`);
    const { canvas, baseWidth, baseHeight, scale } = await renderPageCanvasForScan(
      doc,
      pageNumber,
      1.28
    );
    onProgress?.(25, 'Loading OCR text recognition engine...');
    worker = await createWorker(lang, undefined, {
      logger: (m) => {
        if (m.status === 'recognizing text') {
          onProgress?.(
            30 + Math.round((m.progress || 0) * 65),
            `Scanning text (${Math.round((m.progress || 0) * 100)}%)...`
          );
        }
      },
    });
    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
    const res = await worker.recognize(canvas, {}, { blocks: true });
    const { lineBoxes } = extractOcrTokensFromBlocks(res.data.blocks, 1 / scale);

    return lineBoxes.map((line, idx) => ({
      id: `ocr_${pageNumber}_${idx}`,
      pageNumber,
      text: line.text,
      xNorm: Math.max(0, line.x0 / Math.max(1, baseWidth)),
      yNorm: Math.max(0, line.y0 / Math.max(1, baseHeight)),
      wNorm: Math.max(0.02, (line.x1 - line.x0) / Math.max(1, baseWidth)),
      hNorm: Math.max(0.014, (line.y1 - line.y0) / Math.max(1, baseHeight)),
      fontSizePt: line.fontSizePt,
      fontFamily: 'helvetica',
      bold: false,
      italic: false,
      source: 'ocr',
    }));
  } finally {
    if (worker) {
      try {
        await worker.terminate();
      } catch {
        // Ignore cleanup failure
      }
    }
  }
}

export type PdfAnnotation =
  | {
      id: string;
      type: 'text';
      pageNumber: number; // 1-based
      applyToAllPages?: boolean;
      xNorm: number; // top-left normalized 0..1 on rendered viewport
      yNorm: number;
      text: string;
      fontSize: number; // CSS points at 1x PDF viewport scale
      fontFamily?: PdfStandardFontFamily;
      color: string;
      bold?: boolean;
      italic?: boolean;
      matchedOriginal?: boolean;
      coverBox?: {
        xNorm: number;
        yNorm: number;
        wNorm: number;
        hNorm: number;
        color?: string;
      };
    }
  | {
      id: string;
      type: 'rect' | 'highlight' | 'whiteout';
      pageNumber: number;
      applyToAllPages?: boolean;
      xNorm: number;
      yNorm: number;
      wNorm: number;
      hNorm: number;
      color: string;
      opacity: number;
      strokeWidth?: number;
    }
  | {
      id: string;
      type: 'draw';
      pageNumber: number;
      applyToAllPages?: boolean;
      points: Array<{ xNorm: number; yNorm: number }>;
      color: string;
      strokeWidth: number;
      opacity: number;
    }
  | {
      id: string;
      type: 'image' | 'signature';
      pageNumber: number;
      applyToAllPages?: boolean;
      xNorm: number;
      yNorm: number;
      wNorm: number;
      hNorm: number;
      dataUrl: string;
      label?: string;
    };

/**
 * Converts normalized rendered-viewport coordinates (0..1 from top-left)
 * into pdf-lib page coordinates, correctly respecting CropBox & page rotation.
 */
function viewportNormToPdfPoint(
  page: PDFPage,
  xNorm: number,
  yNorm: number
): { x: number; y: number } {
  const box = page.getCropBox() || page.getMediaBox();
  const rot = (((page.getRotation().angle || 0) % 360) + 360) % 360;

  if (rot === 90) {
    return {
      x: box.x + yNorm * box.width,
      y: box.y + xNorm * box.height,
    };
  }
  if (rot === 180) {
    return {
      x: box.x + (1 - xNorm) * box.width,
      y: box.y + yNorm * box.height,
    };
  }
  if (rot === 270) {
    return {
      x: box.x + (1 - yNorm) * box.width,
      y: box.y + (1 - xNorm) * box.height,
    };
  }
  return {
    x: box.x + xNorm * box.width,
    y: box.y + (1 - yNorm) * box.height,
  };
}

function getViewportPdfDimensions(page: PDFPage): { width: number; height: number; rotation: number } {
  const box = page.getCropBox() || page.getMediaBox();
  const rot = (((page.getRotation().angle || 0) % 360) + 360) % 360;
  if (rot === 90 || rot === 270) {
    return { width: box.height, height: box.width, rotation: rot };
  }
  return { width: box.width, height: box.height, rotation: rot };
}

async function getEmbeddedStandardFont(
  pdfDoc: PDFDocument,
  cache: Map<string, PDFFont>,
  family: PdfStandardFontFamily = 'helvetica',
  bold = false,
  italic = false
): Promise<PDFFont> {
  const key = `${family}_${bold ? 'b' : 'r'}_${italic ? 'i' : 'n'}`;
  const cached = cache.get(key);
  if (cached) return cached;

  let stdFont: StandardFonts = StandardFonts.Helvetica;
  if (family === 'times') {
    if (bold && italic) stdFont = StandardFonts.TimesRomanBoldItalic;
    else if (bold) stdFont = StandardFonts.TimesRomanBold;
    else if (italic) stdFont = StandardFonts.TimesRomanItalic;
    else stdFont = StandardFonts.TimesRoman;
  } else if (family === 'courier') {
    if (bold && italic) stdFont = StandardFonts.CourierBoldOblique;
    else if (bold) stdFont = StandardFonts.CourierBold;
    else if (italic) stdFont = StandardFonts.CourierOblique;
    else stdFont = StandardFonts.Courier;
  } else {
    if (bold && italic) stdFont = StandardFonts.HelveticaBoldOblique;
    else if (bold) stdFont = StandardFonts.HelveticaBold;
    else if (italic) stdFont = StandardFonts.HelveticaOblique;
    else stdFont = StandardFonts.Helvetica;
  }

  const embedded = await pdfDoc.embedFont(stdFont);
  cache.set(key, embedded);
  return embedded;
}

export async function exportEditedPdf(
  bytes: ArrayBuffer,
  annotations: PdfAnnotation[],
  onProgress?: (pct: number, message: string) => void
): Promise<Uint8Array> {
  onProgress?.(10, 'Preparing PDF document...');
  const pdfDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const fontCache = new Map<string, PDFFont>();
  const pages = pdfDoc.getPages();

  // Cache embedded images by dataUrl
  const imageCache = new Map<string, PDFImage>();

  for (let i = 0; i < annotations.length; i += 1) {
    const ann = annotations[i];
    const targetPages = ann.applyToAllPages
      ? pages
      : pages[ann.pageNumber - 1]
        ? [pages[ann.pageNumber - 1]]
        : [];
    if (targetPages.length === 0) continue;

    onProgress?.(
      15 + Math.round(((i + 0.5) / Math.max(1, annotations.length)) * 78),
      ann.applyToAllPages
        ? `Applying edit ${i + 1} of ${annotations.length} to all ${targetPages.length} pages...`
        : `Baking edit ${i + 1} of ${annotations.length}...`
    );

    if (ann.type === 'text') {
      const lines = (ann.text || '').split('\n');
      const font = await getEmbeddedStandardFont(
        pdfDoc,
        fontCache,
        ann.fontFamily ?? 'helvetica',
        Boolean(ann.bold),
        Boolean(ann.italic)
      );
      const lineStep = ann.fontSize * 1.24;
      const color = hexToRgbColor(ann.color);

      for (const page of targetPages) {
        const vpDims = getViewportPdfDimensions(page);

        if (ann.coverBox) {
          const cp1 = viewportNormToPdfPoint(page, ann.coverBox.xNorm, ann.coverBox.yNorm);
          const cp2 = viewportNormToPdfPoint(
            page,
            ann.coverBox.xNorm + ann.coverBox.wNorm,
            ann.coverBox.yNorm + ann.coverBox.hNorm
          );
          const cMinX = Math.min(cp1.x, cp2.x) - 1;
          const cMinY = Math.min(cp1.y, cp2.y) - 1;
          const cW = Math.max(2, Math.abs(cp2.x - cp1.x) + 2);
          const cH = Math.max(2, Math.abs(cp2.y - cp1.y) + 2);
          page.drawRectangle({
            x: cMinX,
            y: cMinY,
            width: cW,
            height: cH,
            color: ann.coverBox.color ? hexToRgbColor(ann.coverBox.color) : rgb(1, 1, 1),
            opacity: 1,
          });
        }

        for (let lineIdx = 0; lineIdx < lines.length; lineIdx += 1) {
          const lineStr = lines[lineIdx];
          if (!lineStr) continue;
          const yOffsetNorm =
            ann.yNorm + (ann.fontSize * 0.86 + lineIdx * lineStep) / Math.max(1, vpDims.height);
          const pt = viewportNormToPdfPoint(page, ann.xNorm, yOffsetNorm);
          page.drawText(lineStr, {
            x: pt.x,
            y: pt.y,
            size: ann.fontSize,
            font,
            color,
            rotate: degrees(vpDims.rotation),
          });
        }
      }
    } else if (ann.type === 'rect' || ann.type === 'highlight' || ann.type === 'whiteout') {
      for (const page of targetPages) {
        const p1 = viewportNormToPdfPoint(page, ann.xNorm, ann.yNorm);
        const p2 = viewportNormToPdfPoint(page, ann.xNorm + ann.wNorm, ann.yNorm + ann.hNorm);
        const minX = Math.min(p1.x, p2.x);
        const minY = Math.min(p1.y, p2.y);
        const w = Math.max(1, Math.abs(p2.x - p1.x));
        const h = Math.max(1, Math.abs(p2.y - p1.y));

        if (ann.type === 'whiteout') {
          page.drawRectangle({
            x: minX,
            y: minY,
            width: w,
            height: h,
            color: rgb(1, 1, 1),
            opacity: 1,
          });
        } else if (ann.type === 'highlight') {
          page.drawRectangle({
            x: minX,
            y: minY,
            width: w,
            height: h,
            color: hexToRgbColor(ann.color),
            opacity: Math.max(0.1, Math.min(0.85, ann.opacity)),
          });
        } else {
          page.drawRectangle({
            x: minX,
            y: minY,
            width: w,
            height: h,
            borderColor: hexToRgbColor(ann.color),
            borderWidth: ann.strokeWidth ?? 2,
            opacity: Math.max(0.1, Math.min(1, ann.opacity)),
          });
        }
      }
    } else if (ann.type === 'draw') {
      if (ann.points.length >= 2) {
        const color = hexToRgbColor(ann.color);
        for (const page of targetPages) {
          for (let idx = 1; idx < ann.points.length; idx += 1) {
            const prev = viewportNormToPdfPoint(
              page,
              ann.points[idx - 1].xNorm,
              ann.points[idx - 1].yNorm
            );
            const next = viewportNormToPdfPoint(page, ann.points[idx].xNorm, ann.points[idx].yNorm);
            page.drawLine({
              start: prev,
              end: next,
              thickness: ann.strokeWidth,
              color,
              opacity: Math.max(0.1, Math.min(1, ann.opacity)),
            });
          }
        }
      }
    } else if (ann.type === 'image' || ann.type === 'signature') {
      let embedded = imageCache.get(ann.dataUrl);
      if (!embedded) {
        embedded = await embedImageDataUrlIntoPdf(pdfDoc, ann.dataUrl);
        imageCache.set(ann.dataUrl, embedded);
      }

      for (const page of targetPages) {
        const vpDims = getViewportPdfDimensions(page);
        const drawW = Math.max(8, ann.wNorm * vpDims.width);
        const drawH = Math.max(8, ann.hNorm * vpDims.height);
        const anchor = viewportNormToPdfPoint(page, ann.xNorm, ann.yNorm + ann.hNorm);

        if (vpDims.rotation === 0) {
          page.drawImage(embedded, {
            x: anchor.x,
            y: anchor.y,
            width: drawW,
            height: drawH,
          });
        } else {
          page.drawImage(embedded, {
            x: anchor.x,
            y: anchor.y,
            width: drawW,
            height: drawH,
            rotate: degrees(vpDims.rotation),
          });
        }
      }
    }
  }

  onProgress?.(96, 'Saving edited PDF...');
  return pdfDoc.save();
}
