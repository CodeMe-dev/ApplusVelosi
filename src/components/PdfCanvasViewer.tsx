import { useEffect, useRef, useState } from 'react';
import { getDocument, type PDFDocumentProxy, type RenderTask } from 'pdfjs-dist';
import { Download, Loader2, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';

let workerReadyPromise: Promise<void> | null = null;

/**
 * Registers the bundled pdf.js worker on globalThis.pdfjsWorker so pdfjs-dist
 * uses its built-in in-process worker without fetching an external .mjs URL
 * (avoids Vite dev `?import` errors and Chrome sandboxed iframe worker blocks).
 */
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

interface PdfCanvasViewerProps {
  file: Blob | File;
  fileName: string;
  onDownload?: () => void;
}

export function PdfCanvasViewer({ file, fileName, onDownload }: PdfCanvasViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const pagesHostRef = useRef<HTMLDivElement>(null);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [fitWidth, setFitWidth] = useState<boolean>(true);
  const [containerWidth, setContainerWidth] = useState<number>(0);

  // Track available container width for crisp Fit-Width rendering
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const next = Math.max(320, el.clientWidth - 32);
      setContainerWidth(next);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Load PDF document from Blob/File bytes (never via iframe/blob URL — immune to Chrome PDF blocking)
  useEffect(() => {
    let cancelled = false;
    let activeLoadingTask: ReturnType<typeof getDocument> | null = null;

    setLoading(true);
    setError(null);
    setPdfDoc(null);
    setPageCount(0);

    (async () => {
      try {
        await ensurePdfJsWorker();
        const buffer = await file.arrayBuffer();
        if (cancelled) return;
        const loadingTask = getDocument({
          data: new Uint8Array(buffer),
          useSystemFonts: true,
        });
        activeLoadingTask = loadingTask;
        const doc = await loadingTask.promise;
        if (cancelled) {
          void loadingTask.destroy();
          return;
        }
        setPdfDoc(doc);
        setPageCount(doc.numPages);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to render this PDF inline. Please download it to view.'
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      if (activeLoadingTask) {
        void activeLoadingTask.destroy();
      }
    };
  }, [file]);

  // Render every page to crisp HiDPI canvas elements
  useEffect(() => {
    const host = pagesHostRef.current;
    if (!pdfDoc || !host) return;

    let cancelled = false;
    const renderTasks: RenderTask[] = [];
    host.innerHTML = '';
    setRendering(true);

    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    (async () => {
      try {
        for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum += 1) {
          if (cancelled) break;
          const page = await pdfDoc.getPage(pageNum);
          if (cancelled) break;

          const baseViewport = page.getViewport({ scale: 1 });
          const targetWidth = containerWidth || 820;
          const effectiveScale = fitWidth
            ? Math.min(Math.max((targetWidth / baseViewport.width) * zoom, 0.5), 3)
            : Math.min(Math.max(1.25 * zoom, 0.5), 3);

          const renderViewport = page.getViewport({ scale: effectiveScale * dpr });
          const cssWidth = renderViewport.width / dpr;
          const cssHeight = renderViewport.height / dpr;

          const pageCard = document.createElement('div');
          pageCard.className =
            'bg-white border border-[#E3E3E3] rounded-lg shadow-sm overflow-hidden flex flex-col items-center';
          pageCard.style.width = `${Math.round(cssWidth)}px`;
          pageCard.style.maxWidth = '100%';

          const canvas = document.createElement('canvas');
          canvas.width = Math.ceil(renderViewport.width);
          canvas.height = Math.ceil(renderViewport.height);
          canvas.style.width = '100%';
          canvas.style.height = 'auto';
          canvas.style.display = 'block';
          canvas.setAttribute('aria-label', `${fileName} page ${pageNum}`);
          pageCard.appendChild(canvas);

          if (pdfDoc.numPages > 1) {
            const footer = document.createElement('div');
            footer.className =
              'w-full px-3 py-1 bg-[#FAFAFA] border-t border-[#F0F0F0] text-[10px] font-mono text-[#646469] text-right';
            footer.textContent = `Page ${pageNum} of ${pdfDoc.numPages}`;
            pageCard.appendChild(footer);
          }

          host.appendChild(pageCard);

          const context = canvas.getContext('2d');
          if (!context) continue;

          const task = page.render({
            canvas,
            canvasContext: context,
            viewport: renderViewport,
          });
          renderTasks.push(task);
          await task.promise;

          if (cssHeight <= 0) continue;
        }
      } catch (err) {
        // Ignore cancellation exceptions triggered by zoom/unmount
        const name = err instanceof Error ? err.name : '';
        if (!cancelled && name !== 'RenderingCancelledException') {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to render PDF pages. Click Download to view locally.'
          );
        }
      } finally {
        if (!cancelled) setRendering(false);
      }
    })();

    return () => {
      cancelled = true;
      for (const task of renderTasks) {
        try {
          task.cancel();
        } catch {
          // Ignore cancel errors
        }
      }
    };
  }, [pdfDoc, zoom, fitWidth, containerWidth, fileName]);

  if (loading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-2 text-[#646469] text-xs bg-white border border-[#E3E3E3] rounded-xl">
        <Loader2 className="w-6 h-6 text-[#FF6900] animate-spin" />
        <span>Rendering PDF preview...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="max-w-md w-full bg-white border border-[#E3E3E3] rounded-2xl p-6 text-center space-y-3 shadow-sm">
          <p className="font-display text-sm font-bold text-[#111111]">
            Could Not Render PDF Preview
          </p>
          <p className="text-xs text-[#646469] leading-relaxed">{error}</p>
          {onDownload && (
            <button
              type="button"
              onClick={onDownload}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download PDF
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col rounded-xl border border-[#E3E3E3] bg-[#ECECEE] overflow-hidden">
      {/* Compact Viewer Toolbar */}
      <div className="px-3 py-2 bg-white border-b border-[#E3E3E3] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 text-[11px] font-semibold text-[#323233]">
          <span className="font-mono px-2 py-0.5 bg-[#F6F6F6] border border-[#E3E3E3] rounded">
            {pageCount} {pageCount === 1 ? 'page' : 'pages'}
          </span>
          {rendering && (
            <span className="inline-flex items-center gap-1 text-[#C84D00]">
              <Loader2 className="w-3 h-3 animate-spin" />
              Rendering...
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
            aria-label="Zoom out"
            className="p-1.5 text-[#323233] bg-[#F6F6F6] hover:bg-[#EAEAEA] border border-[#E3E3E3] rounded-md cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="min-w-[52px] text-center font-mono text-[11px] font-semibold text-[#111111] tabular-nums">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))))}
            aria-label="Zoom in"
            className="p-1.5 text-[#323233] bg-[#F6F6F6] hover:bg-[#EAEAEA] border border-[#E3E3E3] rounded-md cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setFitWidth(true);
              setZoom(1);
            }}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#323233] bg-[#F6F6F6] hover:bg-[#EAEAEA] border border-[#E3E3E3] rounded-md cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            Fit Width
          </button>
        </div>
      </div>

      {/* Scrollable Rendered Pages */}
      <div ref={containerRef} className="flex-1 min-h-0 overflow-auto p-4">
        <div ref={pagesHostRef} className="flex flex-col items-center gap-4 min-w-0" />
      </div>
    </div>
  );
}
