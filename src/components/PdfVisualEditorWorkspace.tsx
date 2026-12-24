import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Eraser,
  FilePenLine,
  Highlighter,
  ImagePlus,
  Loader2,
  MousePointer2,
  PenTool,
  RotateCcw,
  ScanText,
  Signature,
  Square,
  Trash2,
  Type,
  Undo2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  destroyPdfJsDocument,
  exportEditedPdf,
  extractPdfPageTextLines,
  formatFileSize,
  loadPdfJsDocument,
  recognizePdfPageTextLinesOcr,
  renderSinglePdfPageToCanvas,
  stripExtension,
  triggerBlobDownload,
  type DetectedPdfTextLine,
  type PdfAnnotation,
  type PdfStandardFontFamily,
} from '../utils/pdfToolsEngine';

export type EditorToolMode =
  | 'select'
  | 'edit_text'
  | 'text'
  | 'whiteout'
  | 'highlight'
  | 'rect'
  | 'draw'
  | 'signature'
  | 'image';

interface PdfVisualEditorWorkspaceProps {
  initialMode?: 'edit' | 'sign';
  initialFile?: { name: string; bytes: ArrayBuffer } | null;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
  onSendToTool?: (toolId: string, file: { name: string; bytes: ArrayBuffer }) => void;
}

const COLOR_SWATCHES = ['#111111', '#DC2626', '#1D4ED8', '#15803D', '#C84D00', '#FACC15'];

function makeAnnId(): string {
  return `ann_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function getCssFontFamily(family?: PdfStandardFontFamily): string {
  if (family === 'times') return 'Georgia, "Times New Roman", Times, serif';
  if (family === 'courier') return '"Courier New", Courier, monospace';
  return 'Arial, Helvetica, sans-serif';
}

function getFontFamilyLabel(family?: PdfStandardFontFamily): string {
  if (family === 'times') return 'Serif (Times)';
  if (family === 'courier') return 'Monospace (Courier)';
  return 'Sans-serif (Helvetica)';
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return `#${clamp(r).toString(16).padStart(2, '0')}${clamp(g)
    .toString(16)
    .padStart(2, '0')}${clamp(b).toString(16).padStart(2, '0')}`;
}

function sampleLineColorsFromCanvas(
  canvas: HTMLCanvasElement | null,
  line: DetectedPdfTextLine
): { inkColor: string; bgColor: string } {
  const fallback = { inkColor: '#111111', bgColor: '#FFFFFF' };
  if (!canvas || canvas.width < 4 || canvas.height < 4) return fallback;

  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return fallback;

    const x0 = Math.max(0, Math.floor(line.xNorm * canvas.width) - 2);
    const y0 = Math.max(0, Math.floor(line.yNorm * canvas.height) - 2);
    const x1 = Math.min(canvas.width, Math.ceil((line.xNorm + line.wNorm) * canvas.width) + 2);
    const y1 = Math.min(canvas.height, Math.ceil((line.yNorm + line.hNorm) * canvas.height) + 2);
    const w = x1 - x0;
    const h = y1 - y0;
    if (w < 3 || h < 3) return fallback;

    const { data } = ctx.getImageData(x0, y0, w, h);

    // 1. Sample perimeter pixels to estimate the page background fill behind this text line
    const bgRs: number[] = [];
    const bgGs: number[] = [];
    const bgBs: number[] = [];
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        if (x > 1 && x < w - 2 && y > 1 && y < h - 2) continue;
        const idx = (y * w + x) * 4;
        if (data[idx + 3] < 200) continue;
        bgRs.push(data[idx]);
        bgGs.push(data[idx + 1]);
        bgBs.push(data[idx + 2]);
      }
    }

    let bgR = 255;
    let bgG = 255;
    let bgB = 255;
    if (bgRs.length > 0) {
      bgRs.sort((a, b) => a - b);
      bgGs.sort((a, b) => a - b);
      bgBs.sort((a, b) => a - b);
      const mid = Math.floor(bgRs.length / 2);
      bgR = bgRs[mid];
      bgG = bgGs[mid];
      bgB = bgBs[mid];
    }
    const bgColor = bgR >= 242 && bgG >= 242 && bgB >= 242 ? '#FFFFFF' : rgbToHex(bgR, bgG, bgB);

    // 2. Sample interior pixels that stand out clearly from background to find original text ink color
    const candidates: Array<{ dist: number; r: number; g: number; b: number }> = [];
    const stepX = Math.max(1, Math.floor(w / 140));
    const stepY = Math.max(1, Math.floor(h / 40));
    for (let y = 1; y < h - 1; y += stepY) {
      for (let x = 1; x < w - 1; x += stepX) {
        const idx = (y * w + x) * 4;
        if (data[idx + 3] < 200) continue;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const dist = Math.hypot(r - bgR, g - bgG, b - bgB);
        if (dist >= 48) {
          candidates.push({ dist, r, g, b });
        }
      }
    }

    if (candidates.length < 3) {
      return { inkColor: '#111111', bgColor };
    }

    // Use the strongest 30% core glyph pixels (avoiding anti-aliased gray edge halos)
    candidates.sort((a, b) => b.dist - a.dist);
    const coreCount = Math.max(1, Math.ceil(candidates.length * 0.3));
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    for (let i = 0; i < coreCount; i += 1) {
      sumR += candidates[i].r;
      sumG += candidates[i].g;
      sumB += candidates[i].b;
    }
    const avgR = sumR / coreCount;
    const avgG = sumG / coreCount;
    const avgB = sumB / coreCount;

    // Snap near-black ink cleanly to #111111
    const inkColor =
      avgR <= 35 && avgG <= 35 && avgB <= 35 ? '#111111' : rgbToHex(avgR, avgG, avgB);
    return { inkColor, bgColor };
  } catch {
    return fallback;
  }
}

export function PdfVisualEditorWorkspace({
  initialMode = 'edit',
  initialFile = null,
  onNotify,
  onSendToTool,
}: PdfVisualEditorWorkspaceProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInsertInputRef = useRef<HTMLInputElement>(null);
  const pageCanvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const sigCanvasRef = useRef<HTMLCanvasElement>(null);

  const [sourceFileName, setSourceFileName] = useState<string>(initialFile?.name || '');
  const [sourceBytes, setSourceBytes] = useState<ArrayBuffer | null>(initialFile?.bytes || null);
  const [pdfProxy, setPdfProxy] = useState<PDFDocumentProxy | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [stageDims, setStageDims] = useState<{ cssWidth: number; cssHeight: number }>({
    cssWidth: 680,
    cssHeight: 880,
  });
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [renderingPage, setRenderingPage] = useState(false);

  const [tool, setTool] = useState<EditorToolMode>(
    initialMode === 'sign' ? 'signature' : 'edit_text'
  );
  const [activeColor, setActiveColor] = useState<string>(
    initialMode === 'sign' ? '#1D4ED8' : '#111111'
  );
  const [fontSize, setFontSize] = useState<number>(14);
  const [fontFamily, setFontFamily] = useState<PdfStandardFontFamily>('helvetica');
  const [boldText, setBoldText] = useState<boolean>(false);
  const [italicText, setItalicText] = useState<boolean>(false);
  const [strokeWidth, setStrokeWidth] = useState<number>(2.5);
  const [insertScope, setInsertScope] = useState<'current' | 'all'>('current');

  const [annotations, setAnnotations] = useState<PdfAnnotation[]>([]);
  const [selectedAnnId, setSelectedAnnId] = useState<string | null>(null);
  const [editingTextAnnId, setEditingTextAnnId] = useState<string | null>(null);

  // Extracted / OCR-scanned text lines per page for click-to-edit existing PDF text
  const [detectedLinesByPage, setDetectedLinesByPage] = useState<
    Record<number, DetectedPdfTextLine[]>
  >({});
  const [extractingTextLines, setExtractingTextLines] = useState(false);
  const [ocrRunning, setOcrRunning] = useState<{ pct: number; msg: string } | null>(null);
  const [ocrLang, setOcrLang] = useState<'eng' | 'eng+ara'>('eng');

  // Drag-create / drag-move / resize / freehand active interaction
  const [draftBox, setDraftBox] = useState<{
    startX: number;
    startY: number;
    currX: number;
    currY: number;
  } | null>(null);
  const [draftStroke, setDraftStroke] = useState<Array<{ xNorm: number; yNorm: number }> | null>(
    null
  );
  const dragInteractionRef = useRef<{
    kind: 'move' | 'resize';
    annId: string;
    startClientX: number;
    startClientY: number;
    origXNorm: number;
    origYNorm: number;
    origWNorm?: number;
    origHNorm?: number;
  } | null>(null);

  // Pending signature / image stamp ready to click-place on page
  const [pendingStamp, setPendingStamp] = useState<{
    kind: 'signature' | 'image';
    dataUrl: string;
    aspectRatio: number;
    label: string;
  } | null>(null);

  // Signature Pad Modal state
  const [sigModalOpen, setSigModalOpen] = useState(false);
  const [sigTab, setSigTab] = useState<'draw' | 'type' | 'upload'>('draw');
  const [sigInkColor, setSigInkColor] = useState<'#111111' | '#1D4ED8' | '#0F766E'>('#111111');
  const [typedSignature, setTypedSignature] = useState('');
  const [typedSigFont, setTypedSigFont] = useState<'serif' | 'italic' | 'sans'>('italic');
  const sigDrawingRef = useRef(false);
  const sigHasInkRef = useRef(false);
  const sigUploadRef = useRef<HTMLInputElement>(null);

  // Export state
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<{ pct: number; message: string } | null>(
    null
  );
  const [lastExported, setLastExported] = useState<{ name: string; bytes: ArrayBuffer } | null>(
    null
  );

  // Load initial file if passed via handoff ("Continue in Edit PDF / Sign PDF")
  useEffect(() => {
    if (initialFile && initialFile.bytes !== sourceBytes) {
      setSourceFileName(initialFile.name);
      setSourceBytes(initialFile.bytes);
      setAnnotations([]);
      setSelectedAnnId(null);
      setLastExported(null);
    }
  }, [initialFile]);

  // Load PDF proxy whenever sourceBytes changes
  useEffect(() => {
    if (!sourceBytes) {
      setPdfProxy(null);
      setPageCount(0);
      return;
    }
    let cancelled = false;
    let loadedProxy: PDFDocumentProxy | null = null;
    setLoadingPdf(true);

    (async () => {
      try {
        const doc = await loadPdfJsDocument(sourceBytes);
        if (cancelled) {
          await destroyPdfJsDocument(doc);
          return;
        }
        loadedProxy = doc;
        setPdfProxy(doc);
        setPageCount(doc.numPages);
        setCurrentPage(1);
        setDetectedLinesByPage({});
        setEditingTextAnnId(null);
      } catch (err) {
        if (!cancelled) {
          onNotify(
            'error',
            err instanceof Error ? err.message : 'Unable to open PDF in the editor.'
          );
        }
      } finally {
        if (!cancelled) setLoadingPdf(false);
      }
    })();

    return () => {
      cancelled = true;
      if (loadedProxy) {
        void destroyPdfJsDocument(loadedProxy);
      }
    };
  }, [sourceBytes, onNotify]);

  // Extract native PDF text lines on active page for click-to-edit text
  useEffect(() => {
    if (!pdfProxy || !currentPage) return;
    if (detectedLinesByPage[currentPage] !== undefined) return;
    let cancelled = false;
    setExtractingTextLines(true);

    (async () => {
      try {
        const lines = await extractPdfPageTextLines(pdfProxy, currentPage);
        if (!cancelled) {
          setDetectedLinesByPage((prev) => ({ ...prev, [currentPage]: lines }));
        }
      } catch {
        if (!cancelled) {
          setDetectedLinesByPage((prev) => ({ ...prev, [currentPage]: [] }));
        }
      } finally {
        if (!cancelled) setExtractingTextLines(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pdfProxy, currentPage, detectedLinesByPage]);

  // Render active page onto background canvas
  useEffect(() => {
    const canvas = pageCanvasRef.current;
    if (!pdfProxy || !canvas) return;
    let cancelled = false;
    setRenderingPage(true);

    (async () => {
      try {
        const dims = await renderSinglePdfPageToCanvas(pdfProxy, currentPage, canvas, zoom * 1.15);
        if (!cancelled) {
          setStageDims(dims);
        }
      } catch {
        // Ignore transient render errors during fast page switch
      } finally {
        if (!cancelled) setRenderingPage(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pdfProxy, currentPage, zoom]);

  // Open signature pad immediately when entering Sign mode with a loaded PDF if no stamp yet
  useEffect(() => {
    if (tool === 'signature' && sourceBytes && !pendingStamp) {
      setSigModalOpen(true);
    }
  }, [tool, sourceBytes]);

  // Keyboard shortcuts (Delete selected, Escape cancels placement)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (sigModalOpen) {
        if (e.key === 'Escape') setSigModalOpen(false);
        return;
      }
      const tag = (document.activeElement?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedAnnId) {
        e.preventDefault();
        setAnnotations((prev) => prev.filter((a) => a.id !== selectedAnnId));
        setSelectedAnnId(null);
      } else if (e.key === 'Escape') {
        setSelectedAnnId(null);
        setPendingStamp(null);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedAnnId, sigModalOpen]);

  const pageAnnotations = useMemo(
    () => annotations.filter((a) => Boolean(a.applyToAllPages) || a.pageNumber === currentPage),
    [annotations, currentPage]
  );

  const pageSpecificAnnotationsCount = useMemo(
    () => annotations.filter((a) => !a.applyToAllPages && a.pageNumber === currentPage).length,
    [annotations, currentPage]
  );

  const selectedAnnotation = useMemo(
    () => annotations.find((a) => a.id === selectedAnnId) || null,
    [annotations, selectedAnnId]
  );

  const pageDetectedLines = useMemo(
    () => detectedLinesByPage[currentPage] ?? [],
    [detectedLinesByPage, currentPage]
  );

  const handleRunPageOcr = useCallback(async () => {
    if (!pdfProxy) return;
    setOcrRunning({ pct: 5, msg: `Starting OCR scan on page ${currentPage}...` });
    try {
      const lines = await recognizePdfPageTextLinesOcr(
        pdfProxy,
        currentPage,
        ocrLang,
        (pct, msg) => setOcrRunning({ pct, msg })
      );
      setDetectedLinesByPage((prev) => ({ ...prev, [currentPage]: lines }));
      if (lines.length === 0) {
        onNotify('info', 'OCR completed, but no readable text lines were detected on this page.');
      } else {
        onNotify(
          'success',
          `Detected ${lines.length} editable text ${lines.length === 1 ? 'line' : 'lines'} on page ${currentPage}. Click any line to edit.`
        );
      }
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'OCR text recognition failed on this page.'
      );
    } finally {
      setOcrRunning(null);
    }
  }, [pdfProxy, currentPage, ocrLang, onNotify]);

  const handleClickDetectedTextLine = useCallback(
    (line: DetectedPdfTextLine) => {
      // If an edit annotation already exists for this exact box, focus it
      const existing = annotations.find(
        (a) =>
          (a.pageNumber === currentPage || a.applyToAllPages) &&
          a.type === 'text' &&
          a.coverBox &&
          Math.abs(a.coverBox.xNorm - line.xNorm) < 0.008 &&
          Math.abs(a.coverBox.yNorm - line.yNorm) < 0.008
      );
      if (existing) {
        setSelectedAnnId(existing.id);
        setEditingTextAnnId(existing.id);
        return;
      }

      const sampled = sampleLineColorsFromCanvas(pageCanvasRef.current, line);
      const id = makeAnnId();
      setAnnotations((prev) => [
        ...prev,
        {
          id,
          type: 'text',
          pageNumber: currentPage,
          applyToAllPages: false,
          xNorm: line.xNorm,
          yNorm: line.yNorm,
          text: line.text,
          fontSize: line.fontSizePt,
          fontFamily: line.fontFamily,
          color: sampled.inkColor,
          bold: line.bold,
          italic: line.italic,
          matchedOriginal: true,
          coverBox: {
            xNorm: line.xNorm,
            yNorm: line.yNorm,
            wNorm: line.wNorm,
            hNorm: line.hNorm,
            color: sampled.bgColor,
          },
        },
      ]);
      setSelectedAnnId(id);
      setEditingTextAnnId(id);
    },
    [annotations, currentPage]
  );

  const handleLoadPdfFile = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      try {
        const bytes = await file.arrayBuffer();
        setSourceFileName(file.name);
        setSourceBytes(bytes);
        setAnnotations([]);
        setSelectedAnnId(null);
        setEditingTextAnnId(null);
        setDetectedLinesByPage({});
        setLastExported(null);
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Failed to read PDF file.');
      }
    },
    [onNotify]
  );

  function getNormPointFromPointer(e: ReactPointerEvent<HTMLElement>): {
    xNorm: number;
    yNorm: number;
  } {
    const el = stageRef.current;
    if (!el) return { xNorm: 0.1, yNorm: 0.1 };
    const rect = el.getBoundingClientRect();
    const xNorm = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const yNorm = Math.min(1, Math.max(0, (e.clientY - rect.top) / Math.max(1, rect.height)));
    return { xNorm, yNorm };
  }

  function handleStagePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;

    // Place signature / image stamp if one is armed
    if ((tool === 'signature' || tool === 'image') && pendingStamp) {
      const pt = getNormPointFromPointer(e);
      const wNorm = tool === 'signature' ? 0.24 : 0.22;
      const stageAspect = stageDims.cssWidth / Math.max(1, stageDims.cssHeight);
      const hNorm = Math.min(0.45, Math.max(0.05, (wNorm * stageAspect) / pendingStamp.aspectRatio));
      const xNorm = Math.min(1 - wNorm, Math.max(0, pt.xNorm - wNorm / 2));
      const yNorm = Math.min(1 - hNorm, Math.max(0, pt.yNorm - hNorm / 2));
      const id = makeAnnId();
      const applyAll = pageCount > 1 && insertScope === 'all';
      setAnnotations((prev) => [
        ...prev,
        {
          id,
          type: pendingStamp.kind,
          pageNumber: currentPage,
          applyToAllPages: applyAll,
          xNorm,
          yNorm,
          wNorm,
          hNorm,
          dataUrl: pendingStamp.dataUrl,
          label: pendingStamp.label,
        },
      ]);
      setSelectedAnnId(id);
      setTool('select');
      if (applyAll) {
        onNotify(
          'success',
          `Inserted "${pendingStamp.label}" on all ${pageCount} pages. You can adjust position anytime.`
        );
      }
      return;
    }

    if (tool === 'select' || tool === 'edit_text') {
      setSelectedAnnId(null);
      setEditingTextAnnId(null);
      return;
    }

    const pt = getNormPointFromPointer(e);

    if (tool === 'text') {
      const id = makeAnnId();
      const applyAll = pageCount > 1 && insertScope === 'all';
      setAnnotations((prev) => [
        ...prev,
        {
          id,
          type: 'text',
          pageNumber: currentPage,
          applyToAllPages: applyAll,
          xNorm: Math.min(0.85, pt.xNorm),
          yNorm: Math.min(0.92, pt.yNorm),
          text: 'New text',
          fontSize,
          fontFamily,
          color: activeColor,
          bold: boldText,
          italic: italicText,
        },
      ]);
      setSelectedAnnId(id);
      setEditingTextAnnId(id);
      setTool('select');
      return;
    }

    if (tool === 'draw') {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraftStroke([pt]);
      return;
    }

    if (tool === 'whiteout' || tool === 'highlight' || tool === 'rect') {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraftBox({
        startX: pt.xNorm,
        startY: pt.yNorm,
        currX: pt.xNorm,
        currY: pt.yNorm,
      });
    }
  }

  function handleStagePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (dragInteractionRef.current) {
      const drag = dragInteractionRef.current;
      const el = stageRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const dxNorm = (e.clientX - drag.startClientX) / Math.max(1, rect.width);
      const dyNorm = (e.clientY - drag.startClientY) / Math.max(1, rect.height);

      setAnnotations((prev) =>
        prev.map((ann) => {
          if (ann.id !== drag.annId) return ann;
          if (drag.kind === 'move' && 'xNorm' in ann && 'yNorm' in ann) {
            const maxX = 'wNorm' in ann ? 1 - ann.wNorm : 0.94;
            const maxY = 'hNorm' in ann ? 1 - ann.hNorm : 0.96;
            return {
              ...ann,
              xNorm: Math.min(maxX, Math.max(0, drag.origXNorm + dxNorm)),
              yNorm: Math.min(maxY, Math.max(0, drag.origYNorm + dyNorm)),
            };
          }
          if (
            drag.kind === 'resize' &&
            'wNorm' in ann &&
            'hNorm' in ann &&
            drag.origWNorm !== undefined &&
            drag.origHNorm !== undefined
          ) {
            return {
              ...ann,
              wNorm: Math.min(1 - ann.xNorm, Math.max(0.03, drag.origWNorm + dxNorm)),
              hNorm: Math.min(1 - ann.yNorm, Math.max(0.025, drag.origHNorm + dyNorm)),
            };
          }
          return ann;
        })
      );
      return;
    }

    if (draftStroke) {
      const pt = getNormPointFromPointer(e);
      setDraftStroke((prev) => (prev ? [...prev, pt] : [pt]));
      return;
    }

    if (draftBox) {
      const pt = getNormPointFromPointer(e);
      setDraftBox((prev) => (prev ? { ...prev, currX: pt.xNorm, currY: pt.yNorm } : null));
    }
  }

  function handleStagePointerUp() {
    if (dragInteractionRef.current) {
      dragInteractionRef.current = null;
      return;
    }

    if (draftStroke) {
      if (draftStroke.length >= 2) {
        const id = makeAnnId();
        setAnnotations((prev) => [
          ...prev,
          {
            id,
            type: 'draw',
            pageNumber: currentPage,
            applyToAllPages: pageCount > 1 && insertScope === 'all',
            points: draftStroke,
            color: activeColor,
            strokeWidth,
            opacity: 1,
          },
        ]);
      }
      setDraftStroke(null);
      return;
    }

    if (draftBox) {
      const xNorm = Math.min(draftBox.startX, draftBox.currX);
      const yNorm = Math.min(draftBox.startY, draftBox.currY);
      const wNorm = Math.abs(draftBox.currX - draftBox.startX);
      const hNorm = Math.abs(draftBox.currY - draftBox.startY);
      setDraftBox(null);

      if (wNorm >= 0.015 && hNorm >= 0.01) {
        const id = makeAnnId();
        const boxType = tool === 'whiteout' ? 'whiteout' : tool === 'highlight' ? 'highlight' : 'rect';
        setAnnotations((prev) => [
          ...prev,
          {
            id,
            type: boxType,
            pageNumber: currentPage,
            applyToAllPages: pageCount > 1 && insertScope === 'all',
            xNorm,
            yNorm,
            wNorm,
            hNorm,
            color:
              boxType === 'whiteout'
                ? '#FFFFFF'
                : boxType === 'highlight'
                  ? '#FACC15'
                  : activeColor,
            opacity: boxType === 'highlight' ? 0.36 : 1,
            strokeWidth: 2,
          },
        ]);
        setSelectedAnnId(id);
      }
    }
  }

  // Signature Pad helpers
  function clearSignaturePad() {
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    sigHasInkRef.current = false;
  }

  function handleSigPointerDown(e: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
    sigDrawingRef.current = true;
    sigHasInkRef.current = true;
    ctx.strokeStyle = sigInkColor;
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
  }

  function handleSigPointerMove(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (!sigDrawingRef.current) return;
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
    ctx.lineTo(x, y);
    ctx.stroke();
  }

  function handleSigPointerUp() {
    sigDrawingRef.current = false;
  }

  function handleUseSignatureFromPad() {
    if (sigTab === 'draw') {
      const canvas = sigCanvasRef.current;
      if (!canvas || !sigHasInkRef.current) {
        onNotify('error', 'Draw your signature inside the pad first.');
        return;
      }
      const dataUrl = canvas.toDataURL('image/png');
      setPendingStamp({
        kind: 'signature',
        dataUrl,
        aspectRatio: canvas.width / canvas.height,
        label: 'Drawn Signature',
      });
      setTool('signature');
      setSigModalOpen(false);
      onNotify('info', 'Click anywhere on the PDF page to place your signature.');
      return;
    }

    if (sigTab === 'type') {
      const label = typedSignature.trim();
      if (!label) {
        onNotify('error', 'Type your name to generate a signature.');
        return;
      }
      const off = document.createElement('canvas');
      off.width = 560;
      off.height = 170;
      const ctx = off.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, off.width, off.height);
        ctx.fillStyle = sigInkColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font =
          typedSigFont === 'italic'
            ? 'italic 62px Georgia, "Times New Roman", serif'
            : typedSigFont === 'serif'
              ? '600 56px Georgia, serif'
              : '600 50px "Plus Jakarta Sans", Arial, sans-serif';
        ctx.fillText(label, off.width / 2, off.height / 2);
      }
      setPendingStamp({
        kind: 'signature',
        dataUrl: off.toDataURL('image/png'),
        aspectRatio: off.width / off.height,
        label,
      });
      setTool('signature');
      setSigModalOpen(false);
      onNotify('info', 'Click anywhere on the PDF page to place your signature.');
    }
  }

  async function handleStampOrImageUpload(file: File | undefined, kind: 'signature' | 'image') {
    if (!file) return;
    const reader = new FileReader();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to load image file.'));
      reader.readAsDataURL(file);
    });
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid image file.'));
      el.src = dataUrl;
    });
    setPendingStamp({
      kind,
      dataUrl,
      aspectRatio: (img.naturalWidth || 200) / Math.max(1, img.naturalHeight || 100),
      label: file.name,
    });
    setTool(kind);
    setSigModalOpen(false);
    onNotify('info', `Click anywhere on the PDF page to place "${file.name}".`);
  }

  async function handleExportPdf() {
    if (!sourceBytes) return;
    setExporting(true);
    setExportProgress({ pct: 5, message: 'Preparing edits...' });
    try {
      const resultBytes = await exportEditedPdf(sourceBytes, annotations, (pct, message) =>
        setExportProgress({ pct, message })
      );
      const outName = `${stripExtension(sourceFileName)}_${
        initialMode === 'sign' ? 'signed' : 'edited'
      }.pdf`;
      const exactBuffer = resultBytes.buffer.slice(
        resultBytes.byteOffset,
        resultBytes.byteOffset + resultBytes.byteLength
      ) as ArrayBuffer;
      const blob = new Blob([exactBuffer], { type: 'application/pdf' });
      triggerBlobDownload(blob, outName);
      setLastExported({ name: outName, bytes: exactBuffer });
      onNotify('success', `Saved "${outName}" (${formatFileSize(resultBytes.byteLength)}).`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to export edited PDF.');
    } finally {
      setExporting(false);
      setExportProgress(null);
    }
  }

  if (!sourceBytes) {
    return (
      <div className="bg-white border border-[#E3E3E3] rounded-xl p-8 sm:p-12 text-center space-y-5">
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,application/pdf"
          className="hidden"
          onChange={(e) => {
            void handleLoadPdfFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <div className="w-14 h-14 rounded-2xl bg-[#FFF4ED] border border-[#FFD2B3] text-[#C84D00] flex items-center justify-center mx-auto">
          {initialMode === 'sign' ? <Signature className="w-7 h-7" /> : <PenTool className="w-7 h-7" />}
        </div>
        <div className="max-w-lg mx-auto space-y-1.5">
          <h3 className="font-display text-lg font-bold text-[#111111]">
            {initialMode === 'sign' ? 'Sign PDF Document' : 'Interactive PDF Editor'}
          </h3>
          <p className="text-xs text-[#646469] leading-relaxed">
            {initialMode === 'sign'
              ? 'Draw, type, or upload an electronic signature or company stamp and place it directly onto any page of your PDF.'
              : 'Add text, whiteout/cover old details, highlight lines, draw freehand, insert stamps/images, and sign pages right in your browser.'}
          </p>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
          }}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f) void handleLoadPdfFile(f);
          }}
          onClick={() => fileInputRef.current?.click()}
          className="max-w-xl mx-auto border-2 border-dashed border-[#D4D4D8] hover:border-[#FF6900] bg-[#FAFAFA] hover:bg-[#FFF8F3] rounded-xl p-8 cursor-pointer transition-colors"
        >
          <Upload className="w-6 h-6 text-[#C84D00] mx-auto" />
          <p className="mt-2.5 text-sm font-semibold text-[#111111]">
            Drop your PDF here or click to browse
          </p>
          <p className="mt-1 text-xs text-[#646469]">
            Processed locally on your device — zero server uploads
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        onChange={(e) => {
          void handleLoadPdfFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <input
        ref={imageInsertInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          void handleStampOrImageUpload(e.target.files?.[0], 'image');
          e.target.value = '';
        }}
      />

      {/* Editor Toolbar */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl p-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'select', label: 'Select / Move', icon: MousePointer2 },
              { id: 'edit_text', label: 'Edit Text', icon: FilePenLine },
              { id: 'text', label: 'Add Text', icon: Type },
              { id: 'signature', label: 'Sign PDF', icon: Signature },
              { id: 'image', label: 'Add Image', icon: ImagePlus },
              { id: 'whiteout', label: 'Whiteout', icon: Eraser },
              { id: 'highlight', label: 'Highlight', icon: Highlighter },
              { id: 'rect', label: 'Box', icon: Square },
              { id: 'draw', label: 'Draw', icon: PenTool },
            ] as Array<{ id: EditorToolMode; label: string; icon: typeof Type }>
          ).map((item) => {
            const Icon = item.icon;
            const active = tool === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'signature') {
                    setTool('signature');
                    setSigModalOpen(true);
                  } else if (item.id === 'image') {
                    imageInsertInputRef.current?.click();
                  } else {
                    setTool(item.id);
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#1E1E22] text-white border-[#1E1E22]'
                    : 'bg-[#F6F6F6] text-[#323233] border-[#E3E3E3] hover:bg-white hover:border-[#FF6900]'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#FF6900]' : 'text-[#52525B]'}`} />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={annotations.length === 0}
            onClick={() => {
              setAnnotations((prev) => prev.slice(0, -1));
              setSelectedAnnId(null);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#323233] bg-[#F6F6F6] hover:bg-[#EAEAEA] disabled:opacity-45 border border-[#E3E3E3] rounded-lg cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
            Undo
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#323233] bg-white hover:bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Replace PDF
          </button>

          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExportPdf()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] disabled:opacity-60 rounded-lg cursor-pointer whitespace-nowrap"
          >
            {exporting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            {exporting ? 'Saving...' : 'Save & Download PDF'}
          </button>
        </div>
      </div>

      {/* Placed Stamp Guidance Banner */}
      {pendingStamp && (tool === 'signature' || tool === 'image') && (
        <div className="bg-[#FFF4ED] border border-[#FFD2B3] rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-[#9A3412] font-semibold">
            <Check className="w-4 h-4 text-[#C84D00] shrink-0" />
            <span>
              Ready to place <strong>{pendingStamp.label}</strong> — click anywhere on the PDF page
              below.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {pageCount > 1 && (
              <div className="inline-flex items-center p-0.5 bg-white border border-[#FFD2B3] rounded-lg">
                <button
                  type="button"
                  onClick={() => setInsertScope('current')}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    insertScope === 'current'
                      ? 'bg-[#1E1E22] text-white'
                      : 'text-[#646469] hover:text-[#111111]'
                  }`}
                >
                  Current Page ({currentPage})
                </button>
                <button
                  type="button"
                  onClick={() => setInsertScope('all')}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    insertScope === 'all'
                      ? 'bg-[#FF6900] text-[#18181B]'
                      : 'text-[#646469] hover:text-[#111111]'
                  }`}
                >
                  All Pages (1–{pageCount})
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                setPendingStamp(null);
                setTool('select');
              }}
              className="text-xs font-semibold text-[#C84D00] hover:underline cursor-pointer whitespace-nowrap shrink-0"
            >
              Cancel placement
            </button>
          </div>
        </div>
      )}

      {/* Scanned PDF OCR / Edit Text Helper Bar */}
      {tool === 'edit_text' && !loadingPdf && (
        <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-[#334155]">
            <FilePenLine className="w-4 h-4 text-[#C84D00] shrink-0" />
            {extractingTextLines ? (
              <span>Detecting editable text lines on page {currentPage}...</span>
            ) : pageDetectedLines.length > 0 ? (
              <span>
                <strong>{pageDetectedLines.length}</strong> text{' '}
                {pageDetectedLines.length === 1 ? 'line' : 'lines'} detected on page {currentPage} —
                click any highlighted line to insert or modify words directly.
              </span>
            ) : (
              <span>
                No embedded text detected on page {currentPage} (looks like a scanned PDF). Run OCR
                to make scanned text editable.
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <select
              value={ocrLang}
              onChange={(e) => setOcrLang(e.target.value as 'eng' | 'eng+ara')}
              className="px-2 py-1 text-[11px] bg-white border border-[#D4D4D8] rounded-md"
              aria-label="OCR Language"
            >
              <option value="eng">OCR: English</option>
              <option value="eng+ara">OCR: English + Arabic</option>
            </select>
            <button
              type="button"
              disabled={Boolean(ocrRunning)}
              onClick={() => void handleRunPageOcr()}
              className="inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap shrink-0"
            >
              {ocrRunning ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ScanText className="w-3.5 h-3.5" />
              )}
              {ocrRunning ? 'Scanning...' : 'Scan Page Text (OCR)'}
            </button>
          </div>
        </div>
      )}

      {ocrRunning && (
        <div className="bg-white border border-[#E3E3E3] rounded-xl p-3 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#111111]">
            <span>{ocrRunning.msg}</span>
            <span className="font-mono tabular-nums">{ocrRunning.pct}%</span>
          </div>
          <div className="h-2 bg-[#EFEFEF] rounded-full overflow-hidden">
            <div className="h-full bg-[#FF6900] transition-all" style={{ width: `${ocrRunning.pct}%` }} />
          </div>
        </div>
      )}

      {exportProgress && (
        <div className="bg-white border border-[#E3E3E3] rounded-xl p-3 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#111111]">
            <span>{exportProgress.message}</span>
            <span className="font-mono tabular-nums">{exportProgress.pct}%</span>
          </div>
          <div className="h-2 bg-[#EFEFEF] rounded-full overflow-hidden">
            <div
              className="h-full bg-[#FF6900] transition-all"
              style={{ width: `${exportProgress.pct}%` }}
            />
          </div>
        </div>
      )}

      {lastExported && onSendToTool && (
        <div className="bg-[#ECFDF5] border border-[#A7F3D0] rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-[#065F46]">
            Saved {lastExported.name} ({formatFileSize(lastExported.bytes.byteLength)})
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[#047857]">Continue in:</span>
            {[
              { id: 'compress', label: 'Compress PDF' },
              { id: 'watermark', label: 'Add Watermark / Numbers' },
              { id: 'split', label: 'Split PDF' },
              { id: 'pdf_to_word', label: 'PDF to Word' },
            ].map((next) => (
              <button
                key={next.id}
                type="button"
                onClick={() => onSendToTool(next.id, lastExported)}
                className="px-2.5 py-1 text-[11px] font-semibold text-[#065F46] bg-white hover:bg-[#D1FAE5] border border-[#6EE7B7] rounded-md cursor-pointer"
              >
                {next.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Main Editor Split: Canvas Stage + Right Properties Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: Interactive PDF Stage */}
        <div className="lg:col-span-9 bg-[#E4E4E7] border border-[#D4D4D8] rounded-xl overflow-hidden flex flex-col">
          {/* Page & Zoom Bar */}
          <div className="px-3.5 py-2 bg-white border-b border-[#E3E3E3] flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-semibold text-[#111111] truncate max-w-[220px]">
                {sourceFileName}
              </span>
              <span className="text-[#646469] font-mono tabular-nums">
                {annotations.length} {annotations.length === 1 ? 'edit' : 'edits'}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => {
                  setCurrentPage((p) => Math.max(1, p - 1));
                  setSelectedAnnId(null);
                }}
                aria-label="Previous page"
                className="p-1.5 bg-[#F6F6F6] hover:bg-[#EAEAEA] disabled:opacity-40 border border-[#E3E3E3] rounded-md cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="px-2 font-mono text-[11px] font-semibold text-[#111111] tabular-nums">
                Page {currentPage} / {Math.max(1, pageCount)}
              </span>
              <button
                type="button"
                disabled={currentPage >= pageCount}
                onClick={() => {
                  setCurrentPage((p) => Math.min(pageCount, p + 1));
                  setSelectedAnnId(null);
                }}
                aria-label="Next page"
                className="p-1.5 bg-[#F6F6F6] hover:bg-[#EAEAEA] disabled:opacity-40 border border-[#E3E3E3] rounded-md cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>

              <span className="h-4 w-px bg-[#E3E3E3] mx-1" />

              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.55, Number((z - 0.15).toFixed(2))))}
                aria-label="Zoom out"
                className="p-1.5 bg-[#F6F6F6] hover:bg-[#EAEAEA] border border-[#E3E3E3] rounded-md cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="min-w-[44px] text-center font-mono text-[11px] font-semibold tabular-nums">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2, Number((z + 0.15).toFixed(2))))}
                aria-label="Zoom in"
                className="p-1.5 bg-[#F6F6F6] hover:bg-[#EAEAEA] border border-[#E3E3E3] rounded-md cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                aria-label="Reset zoom"
                className="p-1.5 bg-[#F6F6F6] hover:bg-[#EAEAEA] border border-[#E3E3E3] rounded-md cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Interactive Page Viewport */}
          <div className="p-4 sm:p-6 overflow-auto max-h-[72vh] flex justify-center">
            {loadingPdf ? (
              <div className="py-24 flex flex-col items-center gap-2 text-xs text-[#52525B]">
                <Loader2 className="w-6 h-6 text-[#FF6900] animate-spin" />
                <span>Loading PDF document...</span>
              </div>
            ) : (
              <div
                ref={stageRef}
                onPointerDown={handleStagePointerDown}
                onPointerMove={handleStagePointerMove}
                onPointerUp={handleStagePointerUp}
                style={{
                  width: `${stageDims.cssWidth}px`,
                  height: `${stageDims.cssHeight}px`,
                }}
                className={`relative bg-white shadow-md select-none shrink-0 touch-none ${
                  tool === 'select'
                    ? 'cursor-default'
                    : tool === 'text'
                      ? 'cursor-text'
                      : 'cursor-crosshair'
                }`}
              >
                <canvas
                  ref={pageCanvasRef}
                  className="block w-full h-full pointer-events-none"
                />

                {renderingPage && (
                  <div className="absolute top-2 right-2 px-2 py-1 bg-white/90 border border-[#E3E3E3] rounded text-[10px] font-semibold text-[#52525B] flex items-center gap-1">
                    <Loader2 className="w-3 h-3 text-[#FF6900] animate-spin" />
                    Rendering
                  </div>
                )}

                {/* SVG Layer for Freehand Strokes */}
                <svg
                  className="absolute inset-0 w-full h-full pointer-events-none"
                  viewBox="0 0 1000 1000"
                  preserveAspectRatio="none"
                >
                  {pageAnnotations
                    .filter((a): a is Extract<PdfAnnotation, { type: 'draw' }> => a.type === 'draw')
                    .map((stroke) => {
                      const d = stroke.points
                        .map(
                          (pt, idx) =>
                            `${idx === 0 ? 'M' : 'L'} ${(pt.xNorm * 1000).toFixed(1)} ${(
                              pt.yNorm * 1000
                            ).toFixed(1)}`
                        )
                        .join(' ');
                      return (
                        <path
                          key={stroke.id}
                          d={d}
                          fill="none"
                          stroke={stroke.color}
                          strokeWidth={stroke.strokeWidth * 1.4}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      );
                    })}
                  {draftStroke && draftStroke.length >= 2 && (
                    <path
                      d={draftStroke
                        .map(
                          (pt, idx) =>
                            `${idx === 0 ? 'M' : 'L'} ${(pt.xNorm * 1000).toFixed(1)} ${(
                              pt.yNorm * 1000
                            ).toFixed(1)}`
                        )
                        .join(' ')}
                      fill="none"
                      stroke={activeColor}
                      strokeWidth={strokeWidth * 1.4}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                </svg>

                {/* Click-to-Edit Detected Existing PDF Text Hitboxes */}
                {tool === 'edit_text' &&
                  pageDetectedLines.map((line) => (
                    <button
                      key={line.id}
                      type="button"
                      title={`Click to edit: "${line.text}"`}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        handleClickDetectedTextLine(line);
                      }}
                      style={{
                        left: `${line.xNorm * 100}%`,
                        top: `${line.yNorm * 100}%`,
                        width: `${line.wNorm * 100}%`,
                        height: `${line.hNorm * 100}%`,
                      }}
                      className="absolute border border-dashed border-[#0284C7]/45 bg-[#E0F2FE]/20 hover:bg-[#FFF4ED]/75 hover:border-[#FF6900] transition-colors cursor-text rounded-[2px]"
                    />
                  ))}

                {/* Whiteout cover backgrounds behind edited existing PDF text */}
                {pageAnnotations.map((ann) => {
                  if (ann.type !== 'text' || !ann.coverBox) return null;
                  return (
                    <div
                      key={`${ann.id}_cover`}
                      style={{
                        left: `${ann.coverBox.xNorm * 100}%`,
                        top: `${ann.coverBox.yNorm * 100}%`,
                        width: `${ann.coverBox.wNorm * 100}%`,
                        height: `${ann.coverBox.hNorm * 100}%`,
                        backgroundColor: ann.coverBox.color || '#FFFFFF',
                      }}
                      className="absolute pointer-events-none"
                    />
                  );
                })}

                {/* Positioned Overlay Elements (Text, Boxes, Signatures, Images) */}
                {pageAnnotations.map((ann) => {
                  const isSelected = ann.id === selectedAnnId;
                  if (ann.type === 'draw') return null;

                  if (ann.type === 'text') {
                    const isInlineEditing = editingTextAnnId === ann.id;
                    return (
                      <div
                        key={ann.id}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setSelectedAnnId(ann.id);
                          if (isInlineEditing) return;
                          dragInteractionRef.current = {
                            kind: 'move',
                            annId: ann.id,
                            startClientX: e.clientX,
                            startClientY: e.clientY,
                            origXNorm: ann.xNorm,
                            origYNorm: ann.yNorm,
                          };
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          setSelectedAnnId(ann.id);
                          setEditingTextAnnId(ann.id);
                        }}
                        style={{
                          left: `${ann.xNorm * 100}%`,
                          top: `${ann.yNorm * 100}%`,
                          color: ann.color,
                          fontFamily: getCssFontFamily(ann.fontFamily),
                          fontSize: `${(ann.fontSize * zoom * 1.15).toFixed(2)}px`,
                          fontWeight: ann.bold ? 700 : 400,
                          fontStyle: ann.italic ? 'italic' : 'normal',
                          lineHeight: 1.24,
                        }}
                        className={`absolute whitespace-pre px-0.5 rounded ${
                          isInlineEditing
                            ? 'ring-2 ring-[#FF6900] bg-white z-20'
                            : isSelected
                              ? 'ring-2 ring-[#FF6900] bg-white/85 cursor-move z-10'
                              : 'hover:ring-1 hover:ring-[#FF6900]/60 cursor-move'
                        }`}
                      >
                        {isInlineEditing ? (
                          <input
                            type="text"
                            autoFocus
                            value={ann.text}
                            onChange={(e) => {
                              const val = e.target.value;
                              setAnnotations((prev) =>
                                prev.map((a) =>
                                  a.id === ann.id && a.type === 'text' ? { ...a, text: val } : a
                                )
                              );
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === 'Escape') {
                                setEditingTextAnnId(null);
                              }
                            }}
                            onBlur={() => setEditingTextAnnId(null)}
                            style={{
                              width: `${Math.max(10, ann.text.length + 2)}ch`,
                              color: ann.color,
                              fontFamily: 'inherit',
                              fontSize: 'inherit',
                              fontWeight: 'inherit',
                              fontStyle: 'inherit',
                            }}
                            className="bg-transparent outline-none px-0.5 min-w-[80px]"
                          />
                        ) : (
                          ann.text || 'Text'
                        )}
                      </div>
                    );
                  }

                  if (ann.type === 'whiteout' || ann.type === 'highlight' || ann.type === 'rect') {
                    return (
                      <div
                        key={ann.id}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setSelectedAnnId(ann.id);
                          setTool('select');
                          dragInteractionRef.current = {
                            kind: 'move',
                            annId: ann.id,
                            startClientX: e.clientX,
                            startClientY: e.clientY,
                            origXNorm: ann.xNorm,
                            origYNorm: ann.yNorm,
                          };
                        }}
                        style={{
                          left: `${ann.xNorm * 100}%`,
                          top: `${ann.yNorm * 100}%`,
                          width: `${ann.wNorm * 100}%`,
                          height: `${ann.hNorm * 100}%`,
                          backgroundColor:
                            ann.type === 'whiteout'
                              ? '#FFFFFF'
                              : ann.type === 'highlight'
                                ? ann.color
                                : 'transparent',
                          opacity: ann.type === 'highlight' ? ann.opacity : 1,
                          border:
                            ann.type === 'rect'
                              ? `${ann.strokeWidth || 2}px solid ${ann.color}`
                              : ann.type === 'whiteout'
                                ? isSelected
                                  ? '1px dashed #FF6900'
                                  : '1px solid #E4E4E7'
                                : undefined,
                        }}
                        className={`absolute cursor-move ${
                          isSelected ? 'ring-2 ring-[#FF6900]' : ''
                        }`}
                      >
                        {isSelected && (
                          <div
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              dragInteractionRef.current = {
                                kind: 'resize',
                                annId: ann.id,
                                startClientX: e.clientX,
                                startClientY: e.clientY,
                                origXNorm: ann.xNorm,
                                origYNorm: ann.yNorm,
                                origWNorm: ann.wNorm,
                                origHNorm: ann.hNorm,
                              };
                            }}
                            className="absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 bg-[#FF6900] border border-white rounded-xs cursor-nwse-resize"
                          />
                        )}
                      </div>
                    );
                  }

                  // Image / Signature
                  if (ann.type !== 'image' && ann.type !== 'signature') return null;
                  return (
                    <div
                      key={ann.id}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setSelectedAnnId(ann.id);
                        setTool('select');
                        dragInteractionRef.current = {
                          kind: 'move',
                          annId: ann.id,
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          origXNorm: ann.xNorm,
                          origYNorm: ann.yNorm,
                        };
                      }}
                      style={{
                        left: `${ann.xNorm * 100}%`,
                        top: `${ann.yNorm * 100}%`,
                        width: `${ann.wNorm * 100}%`,
                        height: `${ann.hNorm * 100}%`,
                      }}
                      className={`absolute cursor-move ${
                        isSelected
                          ? 'ring-2 ring-[#FF6900] bg-white/30'
                          : 'hover:ring-1 hover:ring-[#FF6900]/70'
                      }`}
                    >
                      <img
                        src={ann.dataUrl}
                        alt={ann.label || 'Inserted graphic'}
                        className="w-full h-full object-contain pointer-events-none select-none"
                      />
                      {isSelected && (
                        <div
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            dragInteractionRef.current = {
                              kind: 'resize',
                              annId: ann.id,
                              startClientX: e.clientX,
                              startClientY: e.clientY,
                              origXNorm: ann.xNorm,
                              origYNorm: ann.yNorm,
                              origWNorm: ann.wNorm,
                              origHNorm: ann.hNorm,
                            };
                          }}
                          className="absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 bg-[#FF6900] border border-white rounded-xs cursor-nwse-resize"
                        />
                      )}
                    </div>
                  );
                })}

                {/* Live Drag-Create Rectangle Preview */}
                {draftBox && (
                  <div
                    style={{
                      left: `${Math.min(draftBox.startX, draftBox.currX) * 100}%`,
                      top: `${Math.min(draftBox.startY, draftBox.currY) * 100}%`,
                      width: `${Math.abs(draftBox.currX - draftBox.startX) * 100}%`,
                      height: `${Math.abs(draftBox.currY - draftBox.startY) * 100}%`,
                    }}
                    className={`absolute pointer-events-none ${
                      tool === 'whiteout'
                        ? 'bg-white border border-dashed border-[#FF6900]'
                        : tool === 'highlight'
                          ? 'bg-[#FACC15]/40'
                          : 'border-2 border-[#FF6900]'
                    }`}
                  />
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right: Tool Options & Selected Element Inspector */}
        <aside className="lg:col-span-3 bg-white border border-[#E3E3E3] rounded-xl p-4 space-y-5">
          <div>
            <h4 className="font-display text-sm font-bold text-[#111111]">Tool Settings</h4>
            <p className="text-[11px] text-[#646469] mt-0.5">
              {tool === 'edit_text' &&
                'Click any existing text line to edit or insert words while keeping its original font, size, and color.'}
              {tool === 'text' && 'Click anywhere on the page to add brand-new text.'}
              {tool === 'select' && 'Click any item to move, resize, or double-click text to edit.'}
              {tool === 'whiteout' && 'Drag across areas you want to cover cleanly in white.'}
              {tool === 'highlight' && 'Drag across lines to highlight them.'}
              {tool === 'rect' && 'Drag to draw a bordered rectangle.'}
              {tool === 'draw' && 'Draw freehand directly on the page.'}
              {tool === 'signature' && 'Open the signature pad or click on the page to place.'}
              {tool === 'image' && 'Upload an image or stamp to place onto the PDF.'}
            </p>
          </div>

          {/* Insert Target Scope: Current Page vs All Pages */}
          {pageCount > 1 && (
            <div className="space-y-1.5 pt-3 border-t border-[#EFEFEF]">
              <label className="block text-[11px] font-semibold text-[#323233]">
                Insert New Items On
              </label>
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg">
                <button
                  type="button"
                  onClick={() => setInsertScope('current')}
                  className={`py-1.5 px-2 text-[11px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    insertScope === 'current'
                      ? 'bg-[#1E1E22] text-white'
                      : 'text-[#52525B] hover:text-[#111111]'
                  }`}
                >
                  Current Page ({currentPage})
                </button>
                <button
                  type="button"
                  onClick={() => setInsertScope('all')}
                  className={`py-1.5 px-2 text-[11px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    insertScope === 'all'
                      ? 'bg-[#FF6900] text-[#18181B]'
                      : 'text-[#52525B] hover:text-[#111111]'
                  }`}
                >
                  All Pages (1–{pageCount})
                </button>
              </div>
              <p className="text-[10px] text-[#646469]">
                Applies to new signatures, images, stamps, added text, boxes, highlights, and drawings.
              </p>
            </div>
          )}

          {/* Color & Sizing */}
          <div className="space-y-3 pt-3 border-t border-[#EFEFEF]">
            <div>
              <label className="block text-[11px] font-semibold text-[#323233] mb-1.5">
                Active Color
              </label>
              <div className="flex flex-wrap items-center gap-2">
                {COLOR_SWATCHES.map((swatch) => {
                  const currentColor =
                    selectedAnnotation && 'color' in selectedAnnotation
                      ? selectedAnnotation.color
                      : activeColor;
                  return (
                    <button
                      key={swatch}
                      type="button"
                      onClick={() => {
                        setActiveColor(swatch);
                        if (selectedAnnotation && 'color' in selectedAnnotation) {
                          setAnnotations((prev) =>
                            prev.map((a) =>
                              a.id === selectedAnnotation.id && 'color' in a
                                ? { ...a, color: swatch }
                                : a
                            )
                          );
                        }
                      }}
                      aria-label={`Color ${swatch}`}
                      style={{ backgroundColor: swatch }}
                      className={`w-6 h-6 rounded-md border cursor-pointer ${
                        currentColor.toLowerCase() === swatch.toLowerCase()
                          ? 'ring-2 ring-offset-1 ring-[#FF6900] border-white'
                          : 'border-[#D4D4D8]'
                      }`}
                    />
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#323233] mb-1">
                Font Family
              </label>
              <select
                value={
                  selectedAnnotation?.type === 'text'
                    ? selectedAnnotation.fontFamily ?? 'helvetica'
                    : fontFamily
                }
                onChange={(e) => {
                  const val = e.target.value as PdfStandardFontFamily;
                  setFontFamily(val);
                  if (selectedAnnotation?.type === 'text') {
                    setAnnotations((prev) =>
                      prev.map((a) =>
                        a.id === selectedAnnotation.id && a.type === 'text'
                          ? { ...a, fontFamily: val, matchedOriginal: false }
                          : a
                      )
                    );
                  }
                }}
                className="w-full px-2.5 py-1.5 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
              >
                <option value="helvetica">Sans-serif (Helvetica)</option>
                <option value="times">Serif (Times)</option>
                <option value="courier">Monospace (Courier)</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-[#323233] mb-1">
                  Text Size (pt)
                </label>
                <input
                  type="number"
                  min={6}
                  max={72}
                  step={0.5}
                  value={
                    selectedAnnotation?.type === 'text' ? selectedAnnotation.fontSize : fontSize
                  }
                  onChange={(e) => {
                    const val = Math.max(6, Math.min(72, Number(e.target.value) || 12));
                    setFontSize(val);
                    if (selectedAnnotation?.type === 'text') {
                      setAnnotations((prev) =>
                        prev.map((a) =>
                          a.id === selectedAnnotation.id && a.type === 'text'
                            ? { ...a, fontSize: val, matchedOriginal: false }
                            : a
                        )
                      );
                    }
                  }}
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#323233] mb-1">
                  Pen Width
                </label>
                <input
                  type="number"
                  min={1}
                  max={12}
                  step={0.5}
                  value={strokeWidth}
                  onChange={(e) =>
                    setStrokeWidth(Math.max(1, Math.min(12, Number(e.target.value) || 2.5)))
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                />
              </div>
            </div>

            <div className="flex items-center gap-4">
              <label className="inline-flex items-center gap-1.5 text-xs text-[#323233] cursor-pointer">
                <input
                  type="checkbox"
                  checked={
                    selectedAnnotation?.type === 'text'
                      ? Boolean(selectedAnnotation.bold)
                      : boldText
                  }
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setBoldText(checked);
                    if (selectedAnnotation?.type === 'text') {
                      setAnnotations((prev) =>
                        prev.map((a) =>
                          a.id === selectedAnnotation.id && a.type === 'text'
                            ? { ...a, bold: checked, matchedOriginal: false }
                            : a
                        )
                      );
                    }
                  }}
                  className="accent-[#FF6900]"
                />
                Bold
              </label>
              <label className="inline-flex items-center gap-1.5 text-xs text-[#323233] cursor-pointer">
                <input
                  type="checkbox"
                  checked={
                    selectedAnnotation?.type === 'text'
                      ? Boolean(selectedAnnotation.italic)
                      : italicText
                  }
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setItalicText(checked);
                    if (selectedAnnotation?.type === 'text') {
                      setAnnotations((prev) =>
                        prev.map((a) =>
                          a.id === selectedAnnotation.id && a.type === 'text'
                            ? { ...a, italic: checked, matchedOriginal: false }
                            : a
                        )
                      );
                    }
                  }}
                  className="accent-[#FF6900]"
                />
                Italic
              </label>
            </div>
          </div>

          {/* Selected Annotation Editor */}
          {selectedAnnotation && (
            <div className="space-y-3 pt-3 border-t border-[#EFEFEF]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#111111] capitalize">
                  Selected: {selectedAnnotation.type}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setAnnotations((prev) => prev.filter((a) => a.id !== selectedAnnotation.id));
                    setSelectedAnnId(null);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#DC2626] hover:bg-[#FEF2F2] rounded cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  Delete
                </button>
              </div>

              {pageCount > 1 && (
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-[#323233]">
                    Apply This Item To
                  </label>
                  <div className="grid grid-cols-2 gap-1 p-1 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg">
                    <button
                      type="button"
                      onClick={() => {
                        setAnnotations((prev) =>
                          prev.map((a) =>
                            a.id === selectedAnnotation.id
                              ? { ...a, applyToAllPages: false, pageNumber: currentPage }
                              : a
                          )
                        );
                      }}
                      className={`py-1 px-2 text-[11px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        !selectedAnnotation.applyToAllPages
                          ? 'bg-[#1E1E22] text-white'
                          : 'text-[#52525B] hover:text-[#111111]'
                      }`}
                    >
                      Page {currentPage} Only
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAnnotations((prev) =>
                          prev.map((a) =>
                            a.id === selectedAnnotation.id
                              ? { ...a, applyToAllPages: true }
                              : a
                          )
                        );
                      }}
                      className={`py-1 px-2 text-[11px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        selectedAnnotation.applyToAllPages
                          ? 'bg-[#FF6900] text-[#18181B]'
                          : 'text-[#52525B] hover:text-[#111111]'
                      }`}
                    >
                      All Pages (1–{pageCount})
                    </button>
                  </div>
                </div>
              )}

              {selectedAnnotation.type === 'text' && (
                <div className="space-y-3">
                  {selectedAnnotation.matchedOriginal && (
                    <p className="text-[11px] text-[#047857] bg-[#ECFDF5] border border-[#A7F3D0] rounded-lg px-2.5 py-1.5">
                      Matched original font: {getFontFamilyLabel(selectedAnnotation.fontFamily)} ·{' '}
                      {selectedAnnotation.fontSize}pt
                      {selectedAnnotation.bold ? ' · Bold' : ''}
                      {selectedAnnotation.italic ? ' · Italic' : ''}
                    </p>
                  )}

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-semibold text-[#323233]">
                        Text Content
                      </label>
                      <button
                        type="button"
                        onClick={() => setEditingTextAnnId(selectedAnnotation.id)}
                        className="text-[11px] font-semibold text-[#C84D00] hover:underline cursor-pointer"
                      >
                        Edit inline on page
                      </button>
                    </div>
                    <textarea
                      rows={3}
                      value={selectedAnnotation.text}
                      onChange={(e) => {
                        const val = e.target.value;
                        setAnnotations((prev) =>
                          prev.map((a) =>
                            a.id === selectedAnnotation.id && a.type === 'text'
                              ? { ...a, text: val }
                              : a
                          )
                        );
                      }}
                      className="w-full px-2.5 py-1.5 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                    />
                  </div>

                  <div className="p-2.5 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg space-y-2">
                    <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-[#323233] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(selectedAnnotation.coverBox)}
                        onChange={(e) => {
                          const enabled = e.target.checked;
                          setAnnotations((prev) =>
                            prev.map((a) => {
                              if (a.id !== selectedAnnotation.id || a.type !== 'text') return a;
                              if (!enabled) {
                                const { coverBox: _removed, ...rest } = a;
                                return rest;
                              }
                              return {
                                ...a,
                                coverBox: a.coverBox ?? {
                                  xNorm: a.xNorm,
                                  yNorm: a.yNorm,
                                  wNorm: Math.min(0.6, Math.max(0.08, a.text.length * 0.011)),
                                  hNorm: Math.max(0.018, (a.fontSize * 1.25) / 792),
                                  color: '#FFFFFF',
                                },
                              };
                            })
                          );
                        }}
                        className="accent-[#FF6900]"
                      />
                      Whiteout original text underneath
                    </label>

                    {selectedAnnotation.coverBox && (
                      <div className="space-y-1.5 pt-1">
                        <div className="flex justify-between text-[10px] text-[#52525B]">
                          <span>Whiteout Cover Width</span>
                          <span className="font-mono tabular-nums">
                            {Math.round(selectedAnnotation.coverBox.wNorm * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={3}
                          max={92}
                          value={Math.round(selectedAnnotation.coverBox.wNorm * 100)}
                          onChange={(e) => {
                            const wNorm = Number(e.target.value) / 100;
                            setAnnotations((prev) =>
                              prev.map((a) =>
                                a.id === selectedAnnotation.id && a.type === 'text' && a.coverBox
                                  ? { ...a, coverBox: { ...a.coverBox, wNorm } }
                                  : a
                              )
                            );
                          }}
                          className="w-full accent-[#FF6900]"
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Edits on Current Page List */}
          <div className="space-y-2 pt-3 border-t border-[#EFEFEF]">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#646469]">
                Page {currentPage} Edits ({pageAnnotations.length})
              </span>
              {pageSpecificAnnotationsCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setAnnotations((prev) =>
                      prev.filter((a) => Boolean(a.applyToAllPages) || a.pageNumber !== currentPage)
                    );
                    setSelectedAnnId(null);
                  }}
                  className="text-[11px] font-semibold text-[#DC2626] hover:underline cursor-pointer"
                >
                  Clear page
                </button>
              )}
            </div>

            {pageAnnotations.length === 0 ? (
              <p className="text-[11px] text-[#646469] py-2">
                No edits on this page yet. Choose a tool above to annotate or sign.
              </p>
            ) : (
              <div className="max-h-44 overflow-y-auto divide-y divide-[#F4F4F5] border border-[#EFEFEF] rounded-lg">
                {pageAnnotations.map((ann, idx) => (
                  <div
                    key={ann.id}
                    onClick={() => {
                      setSelectedAnnId(ann.id);
                      setTool('select');
                    }}
                    className={`px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] cursor-pointer ${
                      ann.id === selectedAnnId ? 'bg-[#FFF4ED]' : 'hover:bg-[#FAFAFA]'
                    }`}
                  >
                    <span className="truncate font-medium text-[#111111]">
                      <span className="capitalize">
                        {idx + 1}. {ann.type}
                      </span>
                      {ann.type === 'text' ? `: ${ann.text}` : ''}
                      {'label' in ann && ann.label ? `: ${ann.label}` : ''}
                      {ann.applyToAllPages ? (
                        <span className="ml-1 text-[10px] font-semibold text-[#C84D00]">
                          · All pages
                        </span>
                      ) : null}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setAnnotations((prev) => prev.filter((a) => a.id !== ann.id));
                        if (selectedAnnId === ann.id) setSelectedAnnId(null);
                      }}
                      className="text-[#71717A] hover:text-[#DC2626] cursor-pointer shrink-0"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-2 flex items-center justify-between gap-2 text-[11px] text-[#646469]">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 hover:text-[#111111] disabled:opacity-40 cursor-pointer"
            >
              <ArrowLeft className="w-3 h-3" /> Prev Page
            </button>
            <button
              type="button"
              disabled={currentPage >= pageCount}
              onClick={() => setCurrentPage((p) => Math.min(pageCount, p + 1))}
              className="inline-flex items-center gap-1 hover:text-[#111111] disabled:opacity-40 cursor-pointer"
            >
              Next Page <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </aside>
      </div>

      {/* Signature Creator Modal */}
      {sigModalOpen && (
        <div className="fixed inset-0 z-[75] bg-black/60 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white border border-[#E3E3E3] rounded-2xl shadow-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-[#2C2C31] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Signature className="w-4 h-4 text-[#FF6900]" />
                <h3 className="font-display text-sm font-bold">Create Signature / Stamp</h3>
              </div>
              <button
                type="button"
                onClick={() => setSigModalOpen(false)}
                aria-label="Close signature creator"
                className="p-1 text-zinc-300 hover:text-white rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="flex items-center gap-1 p-1 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg">
                {(
                  [
                    { id: 'draw', label: 'Draw Signature' },
                    { id: 'type', label: 'Type Name' },
                    { id: 'upload', label: 'Upload Stamp / Image' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSigTab(tab.id)}
                    className={`flex-1 py-1.5 px-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      sigTab === tab.id
                        ? 'bg-white text-[#111111] shadow-xs'
                        : 'text-[#646469] hover:text-[#111111]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {sigTab !== 'upload' && (
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#323233]">Ink Color:</span>
                  <div className="flex items-center gap-2">
                    {(
                      [
                        { hex: '#111111', label: 'Black' },
                        { hex: '#1D4ED8', label: 'Blue' },
                        { hex: '#0F766E', label: 'Teal' },
                      ] as const
                    ).map((c) => (
                      <button
                        key={c.hex}
                        type="button"
                        onClick={() => setSigInkColor(c.hex)}
                        className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold cursor-pointer ${
                          sigInkColor === c.hex
                            ? 'border-[#FF6900] bg-[#FFF4ED] text-[#111111]'
                            : 'border-[#E3E3E3] bg-white text-[#52525B]'
                        }`}
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {sigTab === 'draw' && (
                <div className="space-y-2">
                  <div className="border border-[#D4D4D8] rounded-xl bg-[#FAFAFA] overflow-hidden">
                    <canvas
                      ref={sigCanvasRef}
                      width={520}
                      height={190}
                      onPointerDown={handleSigPointerDown}
                      onPointerMove={handleSigPointerMove}
                      onPointerUp={handleSigPointerUp}
                      onPointerLeave={handleSigPointerUp}
                      className="w-full h-44 block cursor-crosshair touch-none"
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[#646469]">
                    <span>Sign inside the box using mouse or touch</span>
                    <button
                      type="button"
                      onClick={clearSignaturePad}
                      className="font-semibold text-[#C84D00] hover:underline cursor-pointer"
                    >
                      Clear pad
                    </button>
                  </div>
                </div>
              )}

              {sigTab === 'type' && (
                <div className="space-y-3">
                  <input
                    type="text"
                    value={typedSignature}
                    onChange={(e) => setTypedSignature(e.target.value)}
                    placeholder="Type full name..."
                    className="w-full px-3 py-2 text-sm bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                  />
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'italic', label: 'Script Serif', className: 'italic font-serif' },
                        { id: 'serif', label: 'Classic Serif', className: 'font-serif font-semibold' },
                        { id: 'sans', label: 'Clean Sans', className: 'font-sans font-semibold' },
                      ] as const
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setTypedSigFont(st.id)}
                        className={`p-2 rounded-lg border text-center cursor-pointer ${
                          typedSigFont === st.id
                            ? 'border-[#FF6900] bg-[#FFF4ED]'
                            : 'border-[#E3E3E3] bg-white'
                        }`}
                      >
                        <div className={`text-base truncate ${st.className}`} style={{ color: sigInkColor }}>
                          {typedSignature.trim() || 'Signature'}
                        </div>
                        <div className="text-[10px] text-[#646469] mt-0.5">{st.label}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {sigTab === 'upload' && (
                <div className="space-y-2">
                  <input
                    ref={sigUploadRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      void handleStampOrImageUpload(e.target.files?.[0], 'signature');
                      e.target.value = '';
                    }}
                  />
                  <div
                    onClick={() => sigUploadRef.current?.click()}
                    className="border-2 border-dashed border-[#D4D4D8] hover:border-[#FF6900] rounded-xl p-8 text-center cursor-pointer bg-[#FAFAFA] hover:bg-[#FFF8F3]"
                  >
                    <Upload className="w-6 h-6 text-[#C84D00] mx-auto" />
                    <p className="mt-2 text-xs font-semibold text-[#111111]">
                      Click to upload transparent PNG / JPG signature or stamp
                    </p>
                  </div>
                </div>
              )}
              {pageCount > 1 && (
                <div className="pt-3 border-t border-[#EFEFEF] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#323233]">Insert On:</span>
                  <div className="inline-flex items-center p-0.5 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg">
                    <button
                      type="button"
                      onClick={() => setInsertScope('current')}
                      className={`px-3 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        insertScope === 'current'
                          ? 'bg-[#1E1E22] text-white'
                          : 'text-[#52525B] hover:text-[#111111]'
                      }`}
                    >
                      Current Page ({currentPage})
                    </button>
                    <button
                      type="button"
                      onClick={() => setInsertScope('all')}
                      className={`px-3 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        insertScope === 'all'
                          ? 'bg-[#FF6900] text-[#18181B]'
                          : 'text-[#52525B] hover:text-[#111111]'
                      }`}
                    >
                      All Pages (1–{pageCount})
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="px-5 py-3 bg-[#F6F6F6] border-t border-[#E3E3E3] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSigModalOpen(false)}
                className="px-3.5 py-2 text-xs font-semibold text-[#323233] bg-white hover:bg-[#EEEEEE] border border-[#E3E3E3] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              {sigTab !== 'upload' && (
                <button
                  type="button"
                  onClick={handleUseSignatureFromPad}
                  className="px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer"
                >
                  Place on PDF
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
