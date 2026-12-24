import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  CopyPlus,
  Download,
  FileArchive,
  FileImage,
  FileOutput,
  FileSpreadsheet,
  FileText,
  Hash,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Loader2,
  Minimize2,
  PenTool,
  RotateCcw,
  RotateCw,
  Scissors,
  Search,
  Signature,
  Stamp,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import {
  applyWatermarkAndPageNumbers,
  compressPdfDocument,
  convertImagesToPdf,
  convertPdfToImages,
  convertPdfToWordDocx,
  convertSpreadsheetToPdf,
  convertWordDocxToPdf,
  downloadItemsAsZip,
  formatFileSize,
  inspectSpreadsheetSheets,
  mergeFilesToPdf,
  organizePdfPages,
  renderPdfThumbnails,
  splitPdfDocument,
  stripExtension,
  triggerBlobDownload,
  type PdfThumbnailInfo,
} from '../utils/pdfToolsEngine';
import { PdfVisualEditorWorkspace } from './PdfVisualEditorWorkspace';

type PdfToolId =
  | 'merge'
  | 'split'
  | 'compress'
  | 'edit'
  | 'sign'
  | 'pdf_to_word'
  | 'word_to_pdf'
  | 'organize'
  | 'rotate'
  | 'pdf_to_images'
  | 'images_to_pdf'
  | 'excel_to_pdf'
  | 'watermark';

type ToolCategory = 'all' | 'edit' | 'organize' | 'from_pdf' | 'to_pdf' | 'optimize';

interface ToolCatalogItem {
  id: PdfToolId;
  title: string;
  description: string;
  category: Exclude<ToolCategory, 'all'>;
  categoryLabel: string;
  icon: typeof PenTool;
  featured?: boolean;
}

const TOOL_CATALOG: ToolCatalogItem[] = [
  {
    id: 'edit',
    title: 'Edit PDF',
    description: 'Add text, whiteout/cover details, highlight, draw freehand, and insert stamps or images.',
    category: 'edit',
    categoryLabel: 'Edit & Sign',
    icon: PenTool,
    featured: true,
  },
  {
    id: 'merge',
    title: 'Merge PDF',
    description: 'Combine multiple PDFs and images into one unified PDF in your exact order.',
    category: 'organize',
    categoryLabel: 'Organize',
    icon: Layers,
    featured: true,
  },
  {
    id: 'split',
    title: 'Split PDF',
    description: 'Extract selected pages, split by page ranges, or save every page separately.',
    category: 'organize',
    categoryLabel: 'Organize',
    icon: Scissors,
    featured: true,
  },
  {
    id: 'compress',
    title: 'Compress PDF',
    description: 'Shrink large PDFs cleanly with balanced quality presets for email and portal uploads.',
    category: 'optimize',
    categoryLabel: 'Optimize',
    icon: Minimize2,
    featured: true,
  },
  {
    id: 'pdf_to_word',
    title: 'PDF to Word',
    description: 'Convert PDF pages into editable Microsoft Word (.docx) files with scanned-page support.',
    category: 'from_pdf',
    categoryLabel: 'From PDF',
    icon: FileOutput,
    featured: true,
  },
  {
    id: 'word_to_pdf',
    title: 'Word to PDF',
    description: 'Convert Word (.docx) files into crisp multi-page PDF documents preserving layout.',
    category: 'to_pdf',
    categoryLabel: 'To PDF',
    icon: FileText,
    featured: true,
  },
  {
    id: 'sign',
    title: 'Sign PDF',
    description: 'Draw, type, or upload an electronic signature or company stamp onto any PDF page.',
    category: 'edit',
    categoryLabel: 'Edit & Sign',
    icon: Signature,
  },
  {
    id: 'organize',
    title: 'Organize Pages',
    description: 'Reorder, duplicate, delete, or rotate individual pages visually with thumbnails.',
    category: 'organize',
    categoryLabel: 'Organize',
    icon: LayoutGrid,
  },
  {
    id: 'rotate',
    title: 'Rotate PDF',
    description: 'Rotate all pages or selected pages by 90°, 180°, or 270° in one pass.',
    category: 'organize',
    categoryLabel: 'Organize',
    icon: RotateCw,
  },
  {
    id: 'pdf_to_images',
    title: 'PDF to JPG / PNG',
    description: 'Export every PDF page as crisp JPG or PNG images or download all inside a ZIP archive.',
    category: 'from_pdf',
    categoryLabel: 'From PDF',
    icon: FileImage,
  },
  {
    id: 'images_to_pdf',
    title: 'Images to PDF',
    description: 'Turn JPG, PNG, and WebP photos or scans into a formatted PDF document.',
    category: 'to_pdf',
    categoryLabel: 'To PDF',
    icon: ImageIcon,
  },
  {
    id: 'excel_to_pdf',
    title: 'Excel / CSV to PDF',
    description: 'Convert Excel (.xlsx/.xls) or CSV spreadsheets into paginated, print-ready PDF tables.',
    category: 'to_pdf',
    categoryLabel: 'To PDF',
    icon: FileSpreadsheet,
  },
  {
    id: 'watermark',
    title: 'Watermark & Numbers',
    description: 'Stamp diagonal watermarks (e.g. CONFIDENTIAL) and automatic page numbering.',
    category: 'optimize',
    categoryLabel: 'Optimize',
    icon: Stamp,
  },
];

const CATEGORY_TABS: Array<{ id: ToolCategory; label: string }> = [
  { id: 'all', label: 'All Tools' },
  { id: 'edit', label: 'Edit & Sign' },
  { id: 'organize', label: 'Organize' },
  { id: 'from_pdf', label: 'From PDF' },
  { id: 'to_pdf', label: 'To PDF' },
  { id: 'optimize', label: 'Optimize' },
];

interface PdfHandoffFile {
  name: string;
  bytes: ArrayBuffer;
}

function toExactArrayBuffer(u8: Uint8Array): ArrayBuffer {
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer;
}

function ContinueWithPdfBar({
  pdf,
  currentToolId,
  onSendToTool,
}: {
  pdf: PdfHandoffFile | null;
  currentToolId: PdfToolId;
  onSendToTool: (toolId: PdfToolId, file: PdfHandoffFile) => void;
}) {
  if (!pdf) return null;
  const rawTargets: Array<{ id: PdfToolId; label: string }> = [
    { id: 'edit', label: 'Edit PDF' },
    { id: 'sign', label: 'Sign PDF' },
    { id: 'compress', label: 'Compress PDF' },
    { id: 'split', label: 'Split PDF' },
    { id: 'organize', label: 'Organize Pages' },
    { id: 'watermark', label: 'Watermark / Numbers' },
    { id: 'pdf_to_word', label: 'PDF to Word' },
  ];
  const targets = rawTargets.filter((t) => t.id !== currentToolId);

  return (
    <div className="bg-[#ECFDF5] border border-[#A7F3D0] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
      <div className="flex items-center gap-2 font-semibold text-[#065F46]">
        <Check className="w-4 h-4 shrink-0" />
        <span>
          Ready: <strong>{pdf.name}</strong> ({formatFileSize(pdf.bytes.byteLength)})
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[#047857]">Continue in:</span>
        {targets.slice(0, 5).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onSendToTool(t.id, pdf)}
            className="px-2.5 py-1 text-[11px] font-semibold text-[#065F46] bg-white hover:bg-[#D1FAE5] border border-[#6EE7B7] rounded-md cursor-pointer"
          >
            {t.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function PdfToolsModule() {
  const { notify } = useAppData();
  const [activeTool, setActiveTool] = useState<PdfToolId | null>(null);
  const [toolSearch, setToolSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<ToolCategory>('all');
  const [handoffPdf, setHandoffPdf] = useState<PdfHandoffFile | null>(null);

  const filteredTools = useMemo(() => {
    const q = toolSearch.trim().toLowerCase();
    return TOOL_CATALOG.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.categoryLabel.toLowerCase().includes(q)
      );
    });
  }, [toolSearch, categoryFilter]);

  function openTool(id: PdfToolId, incomingFile?: PdfHandoffFile) {
    setHandoffPdf(incomingFile ?? null);
    setActiveTool(id);
  }

  const activeToolMeta = TOOL_CATALOG.find((t) => t.id === activeTool) || null;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          {activeToolMeta ? (
            <div className="flex items-center gap-2.5 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  setActiveTool(null);
                  setHandoffPdf(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#111111] bg-white hover:bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                All PDF Tools
              </button>
              <h2 className="font-display text-xl font-bold text-[#111111] tracking-tight">
                {activeToolMeta.title}
              </h2>
            </div>
          ) : (
            <h2 className="font-display text-xl font-bold text-[#111111] tracking-tight">
              PDF &amp; Document Tools
            </h2>
          )}
          <p className="text-xs text-[#646469] mt-1">
            {activeToolMeta
              ? activeToolMeta.description
              : 'All-in-one browser PDF editor, converter, merger, splitter, compressor, and signer — runs locally on your PC with zero server file uploads.'}
          </p>
        </div>

        {activeTool && (
          <div className="flex flex-wrap items-center gap-1.5">
            {(['edit', 'merge', 'split', 'compress', 'pdf_to_word', 'word_to_pdf'] as PdfToolId[]).map(
              (quickId) => {
                const meta = TOOL_CATALOG.find((t) => t.id === quickId)!;
                const isCurr = activeTool === quickId;
                return (
                  <button
                    key={quickId}
                    type="button"
                    onClick={() => openTool(quickId)}
                    className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isCurr
                        ? 'bg-[#1E1E22] text-white border-[#1E1E22]'
                        : 'bg-white text-[#323233] border-[#E3E3E3] hover:border-[#FF6900]'
                    }`}
                  >
                    {meta.title}
                  </button>
                );
              }
            )}
          </div>
        )}
      </div>

      {/* HUB VIEW */}
      {!activeTool && (
        <>
          {/* Filter & Search Bar */}
          <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 bg-[#F6F6F6] p-1 rounded-lg border border-[#E3E3E3]">
              {CATEGORY_TABS.map((tab) => {
                const active = categoryFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCategoryFilter(tab.id)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#1E1E22] text-white'
                        : 'text-[#52525B] hover:text-[#111111] hover:bg-white/70'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="relative w-full lg:w-72">
              <Search className="w-3.5 h-3.5 text-[#646469] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={toolSearch}
                onChange={(e) => setToolSearch(e.target.value)}
                placeholder="Search PDF tools (merge, word, sign...)"
                className="w-full pl-8 pr-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
              />
            </div>
          </div>

          {/* Tool Cards Grid */}
          {filteredTools.length === 0 ? (
            <div className="bg-white border border-[#E3E3E3] rounded-xl p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-[#111111]">No matching tools found</p>
              <button
                type="button"
                onClick={() => {
                  setToolSearch('');
                  setCategoryFilter('all');
                }}
                className="text-xs font-semibold text-[#C84D00] hover:underline cursor-pointer"
              >
                Show all {TOOL_CATALOG.length} tools
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {filteredTools.map((tool) => {
                const Icon = tool.icon;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => openTool(tool.id)}
                    className="group text-left bg-white border border-[#E3E3E3] hover:border-[#FF6900] rounded-xl p-5 transition-colors cursor-pointer flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="w-10 h-10 rounded-lg bg-[#FFF4ED] group-hover:bg-[#FF6900] text-[#C84D00] group-hover:text-[#18181B] flex items-center justify-center transition-colors shrink-0">
                          <Icon className="w-5 h-5" />
                        </div>
                        <span className="text-[11px] font-medium text-[#646469]">
                          {tool.categoryLabel}
                        </span>
                      </div>
                      <div>
                        <h3 className="font-display text-sm font-bold text-[#111111] group-hover:text-[#C84D00] transition-colors">
                          {tool.title}
                        </h3>
                        <p className="text-xs text-[#646469] leading-relaxed mt-1">
                          {tool.description}
                        </p>
                      </div>
                    </div>
                    <div className="pt-2 border-t border-[#F4F4F5] flex items-center justify-between text-xs font-semibold text-[#C84D00]">
                      <span>Open tool</span>
                      <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* INDIVIDUAL TOOL WORKSPACES */}
      {activeTool === 'edit' && (
        <PdfVisualEditorWorkspace
          initialMode="edit"
          initialFile={handoffPdf}
          onNotify={notify}
          onSendToTool={(targetId, file) => openTool(targetId as PdfToolId, file)}
        />
      )}

      {activeTool === 'sign' && (
        <PdfVisualEditorWorkspace
          initialMode="sign"
          initialFile={handoffPdf}
          onNotify={notify}
          onSendToTool={(targetId, file) => openTool(targetId as PdfToolId, file)}
        />
      )}

      {activeTool === 'merge' && (
        <MergePdfWorkspace
          initialFile={handoffPdf}
          onNotify={notify}
          onSendToTool={openTool}
        />
      )}

      {activeTool === 'split' && (
        <SplitPdfWorkspace initialFile={handoffPdf} onNotify={notify} />
      )}

      {activeTool === 'organize' && (
        <OrganizePagesWorkspace
          initialFile={handoffPdf}
          onNotify={notify}
          onSendToTool={openTool}
        />
      )}

      {activeTool === 'rotate' && (
        <RotatePdfWorkspace
          initialFile={handoffPdf}
          onNotify={notify}
          onSendToTool={openTool}
        />
      )}

      {activeTool === 'compress' && (
        <CompressPdfWorkspace
          initialFile={handoffPdf}
          onNotify={notify}
          onSendToTool={openTool}
        />
      )}

      {activeTool === 'pdf_to_word' && (
        <PdfToWordWorkspace initialFile={handoffPdf} onNotify={notify} />
      )}

      {activeTool === 'word_to_pdf' && (
        <WordToPdfWorkspace onNotify={notify} onSendToTool={openTool} />
      )}

      {activeTool === 'pdf_to_images' && (
        <PdfToImagesWorkspace initialFile={handoffPdf} onNotify={notify} />
      )}

      {activeTool === 'images_to_pdf' && (
        <ImagesToPdfWorkspace onNotify={notify} onSendToTool={openTool} />
      )}

      {activeTool === 'excel_to_pdf' && (
        <ExcelToPdfWorkspace onNotify={notify} onSendToTool={openTool} />
      )}

      {activeTool === 'watermark' && (
        <WatermarkPdfWorkspace
          initialFile={handoffPdf}
          onNotify={notify}
          onSendToTool={openTool}
        />
      )}
    </div>
  );
}

// ============================================================================
// WORKSPACE 1: MERGE PDF
// ============================================================================

function MergePdfWorkspace({
  initialFile,
  onNotify,
  onSendToTool,
}: {
  initialFile: PdfHandoffFile | null;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
  onSendToTool: (toolId: PdfToolId, file: PdfHandoffFile) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<
    Array<{ id: string; file: File | Blob; name: string; size: number; pageInfo: string }>
  >([]);
  const [mergedName, setMergedName] = useState('Merged_Document.pdf');
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState<{ pct: number; msg: string } | null>(null);
  const [outputPdf, setOutputPdf] = useState<PdfHandoffFile | null>(null);

  useEffect(() => {
    if (!initialFile) return;
    setItems([
      {
        id: `init_${Date.now()}`,
        file: new Blob([initialFile.bytes], { type: 'application/pdf' }),
        name: initialFile.name,
        size: initialFile.bytes.byteLength,
        pageInfo: 'PDF',
      },
    ]);
  }, [initialFile]);

  function addFiles(list: FileList | null) {
    if (!list) return;
    const next: Array<{
      id: string;
      file: File | Blob;
      name: string;
      size: number;
      pageInfo: string;
    }> = [];
    for (const f of Array.from(list)) {
      const lower = f.name.toLowerCase();
      if (!lower.endsWith('.pdf') && !/\.(png|jpe?g|webp)$/.test(lower)) continue;
      next.push({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        file: f,
        name: f.name,
        size: f.size,
        pageInfo: lower.endsWith('.pdf') ? 'PDF' : 'Image',
      });
    }
    if (next.length === 0) {
      onNotify('error', 'Select PDF or JPG/PNG/WebP image files to merge.');
      return;
    }
    setItems((prev) => [...prev, ...next]);
    setOutputPdf(null);
  }

  function moveItem(idx: number, delta: -1 | 1) {
    setItems((prev) => {
      const target = idx + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
  }

  async function handleMerge() {
    if (items.length < 2) {
      onNotify('error', 'Add at least 2 files to merge.');
      return;
    }
    setProcessing(true);
    setProgress({ pct: 5, msg: 'Starting merge...' });
    try {
      const bytes = await mergeFilesToPdf(items, (pct, msg) => setProgress({ pct, msg }));
      const buf = toExactArrayBuffer(bytes);
      const outName = mergedName.trim().toLowerCase().endsWith('.pdf')
        ? mergedName.trim()
        : `${mergedName.trim() || 'Merged_Document'}.pdf`;
      triggerBlobDownload(new Blob([buf], { type: 'application/pdf' }), outName);
      setOutputPdf({ name: outName, bytes: buf });
      onNotify('success', `Merged ${items.length} files into "${outName}".`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to merge files.');
    } finally {
      setProcessing(false);
      setProgress(null);
    }
  }

  return (
    <div className="bg-white border border-[#E3E3E3] rounded-xl p-6 space-y-5">
      <input
        ref={inputRef}
        type="file"
        multiple
        accept=".pdf,.png,.jpg,.jpeg,.webp"
        className="hidden"
        onChange={(e) => {
          addFiles(e.target.files);
          e.target.value = '';
        }}
      />

      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          addFiles(e.dataTransfer.files);
        }}
        onClick={() => inputRef.current?.click()}
        className="border-2 border-dashed border-[#D4D4D8] hover:border-[#FF6900] bg-[#FAFAFA] hover:bg-[#FFF8F3] rounded-xl p-7 text-center cursor-pointer transition-colors"
      >
        <Upload className="w-6 h-6 text-[#C84D00] mx-auto" />
        <p className="mt-2 text-sm font-semibold text-[#111111]">
          Drop PDF or Image files here, or click to add files
        </p>
        <p className="mt-1 text-xs text-[#646469]">
          Add 2 or more PDFs (or mix in JPG/PNG images) and arrange them in order
        </p>
      </div>

      {items.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#111111]">
              Files to Merge ({items.length})
            </span>
            <button
              type="button"
              onClick={() => {
                setItems([]);
                setOutputPdf(null);
              }}
              className="text-xs font-semibold text-[#DC2626] hover:underline cursor-pointer"
            >
              Clear list
            </button>
          </div>

          <div className="border border-[#E3E3E3] rounded-xl divide-y divide-[#EFEFEF]">
            {items.map((item, idx) => (
              <div
                key={item.id}
                className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-mono font-bold text-[#C84D00] w-6 shrink-0 tabular-nums">
                    {idx + 1}.
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold text-[#111111] truncate">{item.name}</p>
                    <p className="text-[11px] text-[#646469] tabular-nums">
                      {item.pageInfo} · {formatFileSize(item.size)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveItem(idx, -1)}
                    aria-label="Move up"
                    className="p-1.5 text-[#323233] hover:bg-[#F6F6F6] disabled:opacity-35 rounded cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === items.length - 1}
                    onClick={() => moveItem(idx, 1)}
                    aria-label="Move down"
                    className="p-1.5 text-[#323233] hover:bg-[#F6F6F6] disabled:opacity-35 rounded cursor-pointer"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setItems((prev) => prev.filter((x) => x.id !== item.id))}
                    aria-label="Remove file"
                    className="p-1.5 text-[#71717A] hover:text-[#DC2626] rounded cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pt-2">
            <div className="sm:w-72">
              <label className="block text-[11px] font-semibold text-[#323233] mb-1">
                Output File Name
              </label>
              <input
                type="text"
                value={mergedName}
                onChange={(e) => setMergedName(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#323233] bg-[#F6F6F6] hover:bg-[#EAEAEA] border border-[#E3E3E3] rounded-lg cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Add More Files
              </button>
              <button
                type="button"
                disabled={processing || items.length < 2}
                onClick={() => void handleMerge()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] disabled:opacity-50 rounded-lg cursor-pointer"
              >
                {processing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Layers className="w-3.5 h-3.5" />
                )}
                {processing ? 'Merging...' : 'Merge & Download PDF'}
              </button>
            </div>
          </div>
        </div>
      )}

      {progress && (
        <div className="space-y-1 text-xs">
          <div className="flex justify-between font-semibold">
            <span>{progress.msg}</span>
            <span className="font-mono tabular-nums">{progress.pct}%</span>
          </div>
          <div className="h-2 bg-[#EFEFEF] rounded-full overflow-hidden">
            <div className="h-full bg-[#FF6900]" style={{ width: `${progress.pct}%` }} />
          </div>
        </div>
      )}

      <ContinueWithPdfBar pdf={outputPdf} currentToolId="merge" onSendToTool={onSendToTool} />
    </div>
  );
}

// ============================================================================
// WORKSPACE 2: SPLIT PDF
// ============================================================================

function SplitPdfWorkspace({
  initialFile,
  onNotify,
}: {
  initialFile: PdfHandoffFile | null;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [fileBytes, setFileBytes] = useState<ArrayBuffer | null>(null);
  const [thumbnails, setThumbnails] = useState<PdfThumbnailInfo[]>([]);
  const [pageCount, setPageCount] = useState(0);
  const [loadingThumbs, setLoadingThumbs] = useState(false);

  const [mode, setMode] = useState<'extract_selected' | 'ranges' | 'every_n' | 'per_page'>(
    'extract_selected'
  );
  const [selectedPages, setSelectedPages] = useState<number[]>([]);
  const [rangesExpr, setRangesExpr] = useState('1-2');
  const [everyN, setEveryN] = useState(1);
  const [splitting, setSplitting] = useState(false);
  const [results, setResults] = useState<
    Array<{ fileName: string; bytes: Uint8Array; pageCount: number }>
  >([]);

  async function loadPdf(name: string, bytes: ArrayBuffer) {
    setFileName(name);
    setFileBytes(bytes);
    setResults([]);
    setLoadingThumbs(true);
    try {
      const { pageCount: count, thumbnails: thumbs } = await renderPdfThumbnails(bytes, {
        scale: 0.34,
      });
      setPageCount(count);
      setThumbnails(thumbs);
      setSelectedPages(count > 0 ? [1] : []);
      setRangesExpr(count > 1 ? `1-${Math.ceil(count / 2)}, ${Math.ceil(count / 2) + 1}-${count}` : '1');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to read PDF.');
    } finally {
      setLoadingThumbs(false);
    }
  }

  useEffect(() => {
    if (initialFile) {
      void loadPdf(initialFile.name, initialFile.bytes);
    }
  }, [initialFile]);

  function togglePage(pageNum: number) {
    setSelectedPages((prev) =>
      prev.includes(pageNum) ? prev.filter((p) => p !== pageNum) : [...prev, pageNum]
    );
  }

  async function handleSplit() {
    if (!fileBytes) return;
    setSplitting(true);
    try {
      const parts = await splitPdfDocument(fileBytes, {
        mode,
        rangesExpr,
        everyN,
        selectedPages,
        baseName: fileName,
      });
      setResults(parts);
      if (parts.length === 1) {
        triggerBlobDownload(
          new Blob([toExactArrayBuffer(parts[0].bytes)], { type: 'application/pdf' }),
          parts[0].fileName
        );
        onNotify('success', `Extracted "${parts[0].fileName}" (${parts[0].pageCount} pages).`);
      } else {
        await downloadItemsAsZip(
          parts.map((p) => ({ fileName: p.fileName, data: p.bytes })),
          `${stripExtension(fileName)}_split_pdfs.zip`
        );
        onNotify('success', `Created ${parts.length} PDF files inside ZIP archive.`);
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to split PDF.');
    } finally {
      setSplitting(false);
    }
  }

  return (
    <div className="bg-white border border-[#E3E3E3] rounded-xl p-6 space-y-5">
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void f.arrayBuffer().then((b) => loadPdf(f.name, b));
          e.target.value = '';
        }}
      />

      {!fileBytes ? (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f) void f.arrayBuffer().then((b) => loadPdf(f.name, b));
          }}
          onClick={() => inputRef.current?.click()}
          className="border-2 border-dashed border-[#D4D4D8] hover:border-[#FF6900] bg-[#FAFAFA] hover:bg-[#FFF8F3] rounded-xl p-10 text-center cursor-pointer"
        >
          <Scissors className="w-7 h-7 text-[#C84D00] mx-auto" />
          <p className="mt-2.5 text-sm font-semibold text-[#111111]">
            Drop a PDF here or click to select
          </p>
          <p className="mt-1 text-xs text-[#646469]">
            Pick exact pages visually, split by custom ranges, or burst every page
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EFEFEF]">
            <div className="text-xs">
              <p className="font-bold text-[#111111]">{fileName}</p>
              <p className="text-[#646469] tabular-nums">
                {pageCount} pages · {formatFileSize(fileBytes.byteLength)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="px-3 py-1.5 text-xs font-semibold text-[#323233] bg-[#F6F6F6] hover:bg-[#EAEAEA] border border-[#E3E3E3] rounded-lg cursor-pointer"
              >
                Change PDF
              </button>
              <button
                type="button"
                disabled={splitting}
                onClick={() => void handleSplit()}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] disabled:opacity-50 rounded-lg cursor-pointer"
              >
                {splitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Scissors className="w-3.5 h-3.5" />
                )}
                {mode === 'extract_selected' ? 'Extract Selected PDF' : 'Split & Download'}
              </button>
            </div>
          </div>

          {/* Mode Tabs */}
          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg w-fit">
            {(
              [
                { id: 'extract_selected', label: 'Pick Pages Visually' },
                { id: 'ranges', label: 'Custom Ranges' },
                { id: 'every_n', label: 'Every N Pages' },
                { id: 'per_page', label: 'Every Page Separate' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                  mode === m.id ? 'bg-[#1E1E22] text-white' : 'text-[#52525B] hover:text-[#111111]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {mode === 'ranges' && (
            <div className="max-w-md space-y-1">
              <label className="block text-xs font-semibold text-[#111111]">
                Page Ranges (comma-separated)
              </label>
              <input
                type="text"
                value={rangesExpr}
                onChange={(e) => setRangesExpr(e.target.value)}
                placeholder="e.g., 1-3, 4-6, 8"
                className="w-full px-3 py-2 text-xs font-mono bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
              />
              <p className="text-[11px] text-[#646469]">
                Each comma-separated range creates one PDF file.
              </p>
            </div>
          )}

          {mode === 'every_n' && (
            <div className="max-w-xs space-y-1">
              <label className="block text-xs font-semibold text-[#111111]">
                Pages per Split File
              </label>
              <input
                type="number"
                min={1}
                max={Math.max(1, pageCount)}
                value={everyN}
                onChange={(e) => setEveryN(Math.max(1, Number(e.target.value) || 1))}
                className="w-full px-3 py-2 text-xs font-mono bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
              />
            </div>
          )}

          {mode === 'extract_selected' && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#323233]">
                Click pages below to include ({selectedPages.length} selected)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedPages(Array.from({ length: pageCount }, (_, i) => i + 1))
                  }
                  className="text-xs font-semibold text-[#C84D00] hover:underline cursor-pointer"
                >
                  Select all
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedPages([])}
                  className="text-xs font-semibold text-[#646469] hover:underline cursor-pointer"
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          {loadingThumbs ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-[#646469]">
              <Loader2 className="w-5 h-5 text-[#FF6900] animate-spin" />
              Rendering page previews...
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3">
              {thumbnails.map((thumb) => {
                const isSelected = selectedPages.includes(thumb.pageNumber);
                return (
                  <button
                    key={thumb.pageNumber}
                    type="button"
                    onClick={() => {
                      if (mode === 'extract_selected') togglePage(thumb.pageNumber);
                    }}
                    className={`p-2 rounded-xl border text-left transition-colors ${
                      mode === 'extract_selected' ? 'cursor-pointer' : 'cursor-default'
                    } ${
                      mode === 'extract_selected' && isSelected
                        ? 'border-[#FF6900] bg-[#FFF4ED] ring-2 ring-[#FF6900]/30'
                        : 'border-[#E3E3E3] bg-[#FAFAFA]'
                    }`}
                  >
                    <div className="aspect-[3/4] bg-white border border-[#E3E3E3] rounded overflow-hidden flex items-center justify-center">
                      <img
                        src={thumb.dataUrl}
                        alt={`Page ${thumb.pageNumber}`}
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[11px] font-semibold text-[#111111]">
                      <span className="font-mono tabular-nums">Page {thumb.pageNumber}</span>
                      {mode === 'extract_selected' && isSelected && (
                        <Check className="w-3.5 h-3.5 text-[#C84D00]" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {results.length > 1 && (
            <div className="pt-3 border-t border-[#EFEFEF] space-y-2">
              <p className="text-xs font-bold text-[#111111]">
                Generated Split Files ({results.length})
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {results.map((part) => (
                  <button
                    key={part.fileName}
                    type="button"
                    onClick={() =>
                      triggerBlobDownload(
                        new Blob([toExactArrayBuffer(part.bytes)], { type: 'application/pdf' }),
                        part.fileName
                      )
                    }
                    className="px-3 py-2 bg-[#F6F6F6] hover:bg-[#FFF4ED] border border-[#E3E3E3] rounded-lg flex items-center justify-between gap-2 text-xs cursor-pointer"
                  >
                    <span className="truncate font-semibold text-[#111111]">{part.fileName}</span>
                    <Download className="w-3.5 h-3.5 text-[#C84D00] shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ============================================================================
// WORKSPACE 3: ORGANIZE PAGES (Reorder, Rotate, Duplicate, Delete)
// ============================================================================

function OrganizePagesWorkspace({
  initialFile,
  onNotify,
  onSendToTool,
}: {
  initialFile: PdfHandoffFile | null;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
  onSendToTool: (toolId: PdfToolId, file: PdfHandoffFile) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [fileBytes, setFileBytes] = useState<ArrayBuffer | null>(null);
  const [loadingThumbs, setLoadingThumbs] = useState(false);
  const [saving, setSaving] = useState(false);
  const [outputPdf, setOutputPdf] = useState<PdfHandoffFile | null>(null);
  const [cards, setCards] = useState<
    Array<{
      uid: string;
      sourcePageIndex: number;
      originalPageNumber: number;
      rotationDelta: number;
      dataUrl: string;
    }>
  >([]);

  async function loadPdf(name: string, bytes: ArrayBuffer) {
    setFileName(name);
    setFileBytes(bytes);
    setOutputPdf(null);
    setLoadingThumbs(true);
    try {
      const { thumbnails } = await renderPdfThumbnails(bytes, { scale: 0.36 });
      setCards(
        thumbnails.map((t) => ({
          uid: `pg_${t.pageIndex}_${Date.now()}`,
          sourcePageIndex: t.pageIndex,
          originalPageNumber: t.pageNumber,
          rotationDelta: 0,
          dataUrl: t.dataUrl,
        }))
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to load PDF pages.');
    } finally {
      setLoadingThumbs(false);
    }
  }

  useEffect(() => {
    if (initialFile) {
      void loadPdf(initialFile.name, initialFile.bytes);
    }
  }, [initialFile]);

  function moveCard(idx: number, delta: -1 | 1) {
    setCards((prev) => {
      const target = idx + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
  }

  async function handleSave() {
    if (!fileBytes || cards.length === 0) return;
    setSaving(true);
    try {
      const bytes = await organizePdfPages(
        fileBytes,
        cards.map((c) => ({
          sourcePageIndex: c.sourcePageIndex,
          rotationDelta: c.rotationDelta,
        }))
      );
      const buf = toExactArrayBuffer(bytes);
      const outName = `${stripExtension(fileName)}_organized.pdf`;
      triggerBlobDownload(new Blob([buf], { type: 'application/pdf' }), outName);
      setOutputPdf({ name: outName, bytes: buf });
      onNotify('success', `Saved "${outName}" (${cards.length} pages).`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to organize PDF.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="bg-white border border-[#E3E3E3] rounded-xl p-6 space-y-5">
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void f.arrayBuffer().then((b) => loadPdf(f.name, b));
          e.target.value = '';
        }}
      />

      {!fileBytes ? (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f) void f.arrayBuffer().then((b) => loadPdf(f.name, b));
          }}
          onClick={() => inputRef.current?.click()}
          className="border-2 border-dashed border-[#D4D4D8] hover:border-[#FF6900] bg-[#FAFAFA] hover:bg-[#FFF8F3] rounded-xl p-10 text-center cursor-pointer"
        >
          <LayoutGrid className="w-7 h-7 text-[#C84D00] mx-auto" />
          <p className="mt-2.5 text-sm font-semibold text-[#111111]">
            Drop a PDF here to reorder, rotate, duplicate, or delete pages
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EFEFEF]">
            <div className="text-xs">
              <p className="font-bold text-[#111111]">{fileName}</p>
              <p className="text-[#646469] tabular-nums">{cards.length} pages in output order</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="px-3 py-1.5 text-xs font-semibold text-[#323233] bg-[#F6F6F6] hover:bg-[#EAEAEA] border border-[#E3E3E3] rounded-lg cursor-pointer"
              >
                Change PDF
              </button>
              <button
                type="button"
                disabled={saving || cards.length === 0}
                onClick={() => void handleSave()}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] disabled:opacity-50 rounded-lg cursor-pointer"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                Save Organized PDF
              </button>
            </div>
          </div>

          {loadingThumbs ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-[#646469]">
              <Loader2 className="w-5 h-5 text-[#FF6900] animate-spin" />
              Loading page thumbnails...
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
              {cards.map((card, idx) => (
                <div
                  key={card.uid}
                  className="border border-[#E3E3E3] bg-[#FAFAFA] rounded-xl p-2.5 flex flex-col gap-2"
                >
                  <div className="aspect-[3/4] bg-white border border-[#E3E3E3] rounded overflow-hidden flex items-center justify-center p-1">
                    <img
                      src={card.dataUrl}
                      alt={`Page ${card.originalPageNumber}`}
                      style={{ transform: `rotate(${card.rotationDelta}deg)` }}
                      className="max-w-full max-h-full object-contain transition-transform"
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#111111]">
                    <span className="font-mono tabular-nums">
                      #{idx + 1} (src p.{card.originalPageNumber})
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-1 pt-1 border-t border-[#E3E3E3]">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveCard(idx, -1)}
                      title="Move earlier"
                      className="p-1 text-[#323233] hover:bg-white disabled:opacity-35 rounded cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === cards.length - 1}
                      onClick={() => moveCard(idx, 1)}
                      title="Move later"
                      className="p-1 text-[#323233] hover:bg-white disabled:opacity-35 rounded cursor-pointer"
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCards((prev) =>
                          prev.map((c) =>
                            c.uid === card.uid ? { ...c, rotationDelta: c.rotationDelta + 90 } : c
                          )
                        )
                      }
                      title="Rotate 90° CW"
                      className="p-1 text-[#323233] hover:bg-white rounded cursor-pointer"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCards((prev) => {
                          const clone = {
                            ...card,
                            uid: `dup_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                          };
                          const copy = [...prev];
                          copy.splice(idx + 1, 0, clone);
                          return copy;
                        })
                      }
                      title="Duplicate page"
                      className="p-1 text-[#323233] hover:bg-white rounded cursor-pointer"
                    >
                      <CopyPlus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={cards.length <= 1}
                      onClick={() => setCards((prev) => prev.filter((c) => c.uid !== card.uid))}
                      title="Delete page"
                      className="p-1 text-[#DC2626] hover:bg-white disabled:opacity-35 rounded cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      <ContinueWithPdfBar pdf={outputPdf} currentToolId="organize" onSendToTool={onSendToTool} />
    </div>
  );
}

// ============================================================================
// WORKSPACE 4: ROTATE PDF
// ============================================================================

function RotatePdfWorkspace({
  initialFile,
  onNotify,
  onSendToTool,
}: {
  initialFile: PdfHandoffFile | null;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
  onSendToTool: (toolId: PdfToolId, file: PdfHandoffFile) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [fileBytes, setFileBytes] = useState<ArrayBuffer | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [angle, setAngle] = useState<90 | 180 | 270>(90);
  const [saving, setSaving] = useState(false);
  const [outputPdf, setOutputPdf] = useState<PdfHandoffFile | null>(null);

  async function loadPdf(name: string, bytes: ArrayBuffer) {
    setFileName(name);
    setFileBytes(bytes);
    setOutputPdf(null);
    try {
      const { pageCount: count } = await renderPdfThumbnails(bytes, { maxPages: 1, scale: 0.25 });
      setPageCount(count);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to read PDF.');
    }
  }

  useEffect(() => {
    if (initialFile) void loadPdf(initialFile.name, initialFile.bytes);
  }, [initialFile]);

  async function handleRotate() {
    if (!fileBytes || pageCount === 0) return;
    setSaving(true);
    try {
      const plan = Array.from({ length: pageCount }, (_, i) => ({
        sourcePageIndex: i,
        rotationDelta: angle,
      }));
      const outBytes = await organizePdfPages(fileBytes, plan);
      const buf = toExactArrayBuffer(outBytes);
      const outName = `${stripExtension(fileName)}_rotated_${angle}.pdf`;
      triggerBlobDownload(new Blob([buf], { type: 'application/pdf' }), outName);
      setOutputPdf({ name: outName, bytes: buf });
      onNotify('success', `Rotated all ${pageCount} pages by ${angle}°.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to rotate PDF.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="bg-white border border-[#E3E3E3] rounded-xl p-6 space-y-5">
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void f.arrayBuffer().then((b) => loadPdf(f.name, b));
          e.target.value = '';
        }}
      />

      {!fileBytes ? (
        <div
          onClick={() => inputRef.current?.click()}
          className="border-2 border-dashed border-[#D4D4D8] hover:border-[#FF6900] bg-[#FAFAFA] hover:bg-[#FFF8F3] rounded-xl p-10 text-center cursor-pointer"
        >
          <RotateCw className="w-7 h-7 text-[#C84D00] mx-auto" />
          <p className="mt-2.5 text-sm font-semibold text-[#111111]">
            Click to choose a PDF to rotate all pages
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs pb-3 border-b border-[#EFEFEF]">
            <div>
              <p className="font-bold text-[#111111]">{fileName}</p>
              <p className="text-[#646469] tabular-nums">
                {pageCount} pages · {formatFileSize(fileBytes.byteLength)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="px-3 py-1.5 text-xs font-semibold bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg cursor-pointer"
            >
              Change PDF
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-xl">
            {(
              [
                { val: 90, label: '90° Clockwise', icon: RotateCw },
                { val: 180, label: '180° Flip', icon: RotateCw },
                { val: 270, label: '90° Counter-Clockwise', icon: RotateCcw },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              return (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => setAngle(opt.val)}
                  className={`p-3.5 rounded-xl border text-left flex items-center gap-2.5 text-xs font-semibold cursor-pointer ${
                    angle === opt.val
                      ? 'border-[#FF6900] bg-[#FFF4ED] text-[#111111]'
                      : 'border-[#E3E3E3] bg-white text-[#52525B]'
                  }`}
                >
                  <Icon className="w-4 h-4 text-[#C84D00]" />
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleRotate()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] disabled:opacity-50 rounded-lg cursor-pointer"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCw className="w-3.5 h-3.5" />}
            Rotate &amp; Download PDF
          </button>
        </div>
      )}

      <ContinueWithPdfBar pdf={outputPdf} currentToolId="rotate" onSendToTool={onSendToTool} />
    </div>
  );
}

// ============================================================================
// WORKSPACE 5: COMPRESS PDF
// ============================================================================

function CompressPdfWorkspace({
  initialFile,
  onNotify,
  onSendToTool,
}: {
  initialFile: PdfHandoffFile | null;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
  onSendToTool: (toolId: PdfToolId, file: PdfHandoffFile) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [fileBytes, setFileBytes] = useState<ArrayBuffer | null>(null);
  const [preset, setPreset] = useState<'light' | 'balanced' | 'strong'>('balanced');
  const [dpi, setDpi] = useState(130);
  const [quality, setQuality] = useState(0.72);
  const [stripMetadata, setStripMetadata] = useState(true);
  const [compressing, setCompressing] = useState(false);
  const [progress, setProgress] = useState<{ pct: number; msg: string } | null>(null);
  const [stats, setStats] = useState<{
    originalSize: number;
    compressedSize: number;
    usedOriginal: boolean;
  } | null>(null);
  const [outputPdf, setOutputPdf] = useState<PdfHandoffFile | null>(null);

  useEffect(() => {
    if (initialFile) {
      setFileName(initialFile.name);
      setFileBytes(initialFile.bytes);
      setStats(null);
      setOutputPdf(null);
    }
  }, [initialFile]);

  function selectPreset(next: 'light' | 'balanced' | 'strong') {
    setPreset(next);
    if (next === 'light') {
      setDpi(180);
      setQuality(0.84);
    } else if (next === 'balanced') {
      setDpi(130);
      setQuality(0.72);
    } else {
      setDpi(92);
      setQuality(0.55);
    }
  }

  async function handleCompress() {
    if (!fileBytes) return;
    setCompressing(true);
    setProgress({ pct: 4, msg: 'Starting compression...' });
    try {
      const result = await compressPdfDocument(
        fileBytes,
        { dpi, jpegQuality: quality, stripMetadata },
        (pct, msg) => setProgress({ pct, msg })
      );
      const buf = toExactArrayBuffer(result.bytes);
      const outName = `${stripExtension(fileName)}_compressed.pdf`;
      triggerBlobDownload(new Blob([buf], { type: 'application/pdf' }), outName);
      setStats({
        originalSize: fileBytes.byteLength,
        compressedSize: buf.byteLength,
        usedOriginal: result.usedOriginalBecauseSmaller,
      });
      setOutputPdf({ name: outName, bytes: buf });
      if (result.usedOriginalBecauseSmaller) {
        onNotify(
          'info',
          'Original PDF is already smaller than raster compression — kept optimal original size.'
        );
      } else {
        onNotify('success', `Compressed "${outName}" (${formatFileSize(buf.byteLength)}).`);
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Compression failed.');
    } finally {
      setCompressing(false);
      setProgress(null);
    }
  }

  return (
    <div className="bg-white border border-[#E3E3E3] rounded-xl p-6 space-y-5">
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            void f.arrayBuffer().then((b) => {
              setFileName(f.name);
              setFileBytes(b);
              setStats(null);
              setOutputPdf(null);
            });
          }
          e.target.value = '';
        }}
      />

      {!fileBytes ? (
        <div
          onClick={() => inputRef.current?.click()}
          className="border-2 border-dashed border-[#D4D4D8] hover:border-[#FF6900] bg-[#FAFAFA] hover:bg-[#FFF8F3] rounded-xl p-10 text-center cursor-pointer"
        >
          <Minimize2 className="w-7 h-7 text-[#C84D00] mx-auto" />
          <p className="mt-2.5 text-sm font-semibold text-[#111111]">
            Drop a heavy PDF here or click to select
          </p>
          <p className="mt-1 text-xs text-[#646469]">
            Ideal for shrinking scanned CVs, passports, and Iqama documents
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs pb-3 border-b border-[#EFEFEF]">
            <div>
              <p className="font-bold text-[#111111]">{fileName}</p>
              <p className="text-[#646469] tabular-nums">
                Original size: {formatFileSize(fileBytes.byteLength)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="px-3 py-1.5 text-xs font-semibold bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg cursor-pointer"
            >
              Change PDF
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {(
              [
                { id: 'light', title: 'High Quality', desc: '180 DPI · 84% quality' },
                { id: 'balanced', title: 'Balanced (Recommended)', desc: '130 DPI · 72% quality' },
                { id: 'strong', title: 'Maximum Compression', desc: '92 DPI · 55% quality' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => selectPreset(opt.id)}
                className={`p-3.5 rounded-xl border text-left cursor-pointer ${
                  preset === opt.id
                    ? 'border-[#FF6900] bg-[#FFF4ED]'
                    : 'border-[#E3E3E3] bg-white hover:bg-[#FAFAFA]'
                }`}
              >
                <p className="text-xs font-bold text-[#111111]">{opt.title}</p>
                <p className="text-[11px] text-[#646469] mt-0.5">{opt.desc}</p>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-2xl">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="font-semibold text-[#323233]">DPI Resolution</span>
                <span className="font-mono font-bold tabular-nums">{dpi} DPI</span>
              </div>
              <input
                type="range"
                min={72}
                max={220}
                step={4}
                value={dpi}
                onChange={(e) => setDpi(Number(e.target.value))}
                className="w-full accent-[#FF6900]"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="font-semibold text-[#323233]">Image Quality</span>
                <span className="font-mono font-bold tabular-nums">
                  {Math.round(quality * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={35}
                max={95}
                step={5}
                value={Math.round(quality * 100)}
                onChange={(e) => setQuality(Number(e.target.value) / 100)}
                className="w-full accent-[#FF6900]"
              />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-[#323233] cursor-pointer">
            <input
              type="checkbox"
              checked={stripMetadata}
              onChange={(e) => setStripMetadata(e.target.checked)}
              className="accent-[#FF6900]"
            />
            Strip hidden document metadata
          </label>

          <div>
            <button
              type="button"
              disabled={compressing}
              onClick={() => void handleCompress()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] disabled:opacity-50 rounded-lg cursor-pointer"
            >
              {compressing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Minimize2 className="w-3.5 h-3.5" />
              )}
              {compressing ? 'Compressing...' : 'Compress & Download PDF'}
            </button>
          </div>
        </div>
      )}

      {progress && (
        <div className="space-y-1 text-xs">
          <div className="flex justify-between font-semibold">
            <span>{progress.msg}</span>
            <span className="font-mono tabular-nums">{progress.pct}%</span>
          </div>
          <div className="h-2 bg-[#EFEFEF] rounded-full overflow-hidden">
            <div className="h-full bg-[#FF6900]" style={{ width: `${progress.pct}%` }} />
          </div>
        </div>
      )}

      {stats && (
        <div className="grid grid-cols-3 gap-3 p-3.5 bg-[#F6F6F6] border border-[#E3E3E3] rounded-xl text-xs">
          <div>
            <p className="text-[11px] text-[#646469]">Original Size</p>
            <p className="font-mono font-bold text-[#111111] tabular-nums">
              {formatFileSize(stats.originalSize)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#646469]">Output Size</p>
            <p className="font-mono font-bold text-[#15803D] tabular-nums">
              {formatFileSize(stats.compressedSize)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#646469]">Size Reduced</p>
            <p className="font-mono font-bold text-[#C84D00] tabular-nums">
              {stats.originalSize > 0
                ? `${Math.max(
                    0,
                    Math.round(((stats.originalSize - stats.compressedSize) / stats.originalSize) * 100)
                  )}%`
                : '0%'}
            </p>
          </div>
        </div>
      )}

      <ContinueWithPdfBar pdf={outputPdf} currentToolId="compress" onSendToTool={onSendToTool} />
    </div>
  );
}

// ============================================================================
// WORKSPACE 6: PDF TO WORD (.docx)
// ============================================================================

function PdfToWordWorkspace({
  initialFile,
  onNotify,
}: {
  initialFile: PdfHandoffFile | null;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [fileBytes, setFileBytes] = useState<ArrayBuffer | null>(null);
  const [scannedMode, setScannedMode] = useState<'ocr' | 'image' | 'placeholder'>('ocr');
  const [ocrLanguage, setOcrLanguage] = useState<'eng' | 'eng+ara'>('eng');
  const [preserveTables, setPreserveTables] = useState(true);
  const [scanContrastBoost, setScanContrastBoost] = useState(1.28);
  const [imageWidthPercent, setImageWidthPercent] = useState(96);
  const [converting, setConverting] = useState(false);
  const [progress, setProgress] = useState<{ pct: number; msg: string } | null>(null);
  const [summary, setSummary] = useState<{
    outName: string;
    totalPages: number;
    pagesWithText: number;
    scannedPages: number;
    ocrPages: number;
  } | null>(null);

  useEffect(() => {
    if (initialFile) {
      setFileName(initialFile.name);
      setFileBytes(initialFile.bytes);
      setSummary(null);
    }
  }, [initialFile]);

  async function handleConvert() {
    if (!fileBytes) return;
    setConverting(true);
    setProgress({ pct: 5, msg: 'Reading PDF pages...' });
    try {
      const res = await convertPdfToWordDocx(
        fileBytes,
        {
          scannedMode,
          ocrLanguage,
          preserveTables,
          scanContrastBoost,
          imageWidthPercent,
        },
        (pct, msg) => setProgress({ pct, msg })
      );
      const outName = `${stripExtension(fileName)}.docx`;
      triggerBlobDownload(res.blob, outName);
      setSummary({
        outName,
        totalPages: res.totalPages,
        pagesWithText: res.pagesWithText,
        scannedPages: res.scannedPages,
        ocrPages: res.ocrPages,
      });
      onNotify('success', `Converted "${outName}" (${res.totalPages} pages).`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'PDF to Word conversion failed.');
    } finally {
      setConverting(false);
      setProgress(null);
    }
  }

  return (
    <div className="bg-white border border-[#E3E3E3] rounded-xl p-6 space-y-5">
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            void f.arrayBuffer().then((b) => {
              setFileName(f.name);
              setFileBytes(b);
              setSummary(null);
            });
          }
          e.target.value = '';
        }}
      />

      {!fileBytes ? (
        <div
          onClick={() => inputRef.current?.click()}
          className="border-2 border-dashed border-[#D4D4D8] hover:border-[#FF6900] bg-[#FAFAFA] hover:bg-[#FFF8F3] rounded-xl p-10 text-center cursor-pointer"
        >
          <FileOutput className="w-7 h-7 text-[#C84D00] mx-auto" />
          <p className="mt-2.5 text-sm font-semibold text-[#111111]">
            Drop a PDF here or click to convert to Word (.docx)
          </p>
          <p className="mt-1 text-xs text-[#646469]">
            Converts digital PDFs and scanned PDFs (via built-in OCR) with smart table formatting
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs pb-3 border-b border-[#EFEFEF]">
            <div>
              <p className="font-bold text-[#111111]">{fileName}</p>
              <p className="text-[#646469] tabular-nums">{formatFileSize(fileBytes.byteLength)}</p>
            </div>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="px-3 py-1.5 text-xs font-semibold bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg cursor-pointer"
            >
              Change PDF
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#323233]">
                Scanned / Image Page Mode
              </label>
              <select
                value={scannedMode}
                onChange={(e) =>
                  setScannedMode(e.target.value as 'ocr' | 'image' | 'placeholder')
                }
                className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
              >
                <option value="ocr">OCR Extract Editable Text (Recommended for Scans)</option>
                <option value="image">Insert Adjustable Page Image Inside Word</option>
                <option value="placeholder">Text Only (Placeholder for Scanned Pages)</option>
              </select>
            </div>

            {scannedMode === 'ocr' ? (
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#323233]">
                  OCR Recognition Language
                </label>
                <select
                  value={ocrLanguage}
                  onChange={(e) => setOcrLanguage(e.target.value as 'eng' | 'eng+ara')}
                  className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                >
                  <option value="eng">English (Fast)</option>
                  <option value="eng+ara">English + Arabic</option>
                </select>
              </div>
            ) : scannedMode === 'image' ? (
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="font-semibold text-[#323233]">Page Image Width in Word</span>
                  <span className="font-mono font-bold tabular-nums">{imageWidthPercent}%</span>
                </div>
                <input
                  type="range"
                  min={55}
                  max={100}
                  step={1}
                  value={imageWidthPercent}
                  onChange={(e) => setImageWidthPercent(Number(e.target.value))}
                  className="w-full accent-[#FF6900]"
                />
              </div>
            ) : null}
          </div>

          {scannedMode !== 'placeholder' && (
            <div className="max-w-md space-y-1">
              <div className="flex justify-between text-xs">
                <span className="font-semibold text-[#323233]">
                  Scan Contrast Cleanup (for faint / dark scans)
                </span>
                <span className="font-mono font-bold tabular-nums">
                  {scanContrastBoost.toFixed(2)}x
                </span>
              </div>
              <input
                type="range"
                min={100}
                max={160}
                step={4}
                value={Math.round(scanContrastBoost * 100)}
                onChange={(e) => setScanContrastBoost(Number(e.target.value) / 100)}
                className="w-full accent-[#FF6900]"
              />
            </div>
          )}

          <label className="inline-flex items-center gap-2 text-xs text-[#323233] cursor-pointer">
            <input
              type="checkbox"
              checked={preserveTables}
              onChange={(e) => setPreserveTables(e.target.checked)}
              className="accent-[#FF6900]"
            />
            Detect multi-column tables and convert into native Word tables
          </label>

          <div>
            <button
              type="button"
              disabled={converting}
              onClick={() => void handleConvert()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] disabled:opacity-50 rounded-lg cursor-pointer"
            >
              {converting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              {converting ? 'Converting...' : 'Convert & Download .docx'}
            </button>
          </div>
        </div>
      )}

      {progress && (
        <div className="space-y-1 text-xs">
          <div className="flex justify-between font-semibold">
            <span>{progress.msg}</span>
            <span className="font-mono tabular-nums">{progress.pct}%</span>
          </div>
          <div className="h-2 bg-[#EFEFEF] rounded-full overflow-hidden">
            <div className="h-full bg-[#FF6900]" style={{ width: `${progress.pct}%` }} />
          </div>
        </div>
      )}

      {summary && (
        <div className="p-3.5 bg-[#ECFDF5] border border-[#A7F3D0] rounded-xl text-xs text-[#065F46] space-y-1">
          <p className="font-bold">Created {summary.outName}</p>
          <p className="tabular-nums">
            {summary.totalPages} total pages · {summary.pagesWithText} editable text pages (
            {summary.ocrPages} via OCR) · {summary.scannedPages} scanned pages detected
          </p>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// WORKSPACE 7: WORD (.docx) TO PDF
// ============================================================================

function WordToPdfWorkspace({
  onNotify,
  onSendToTool,
}: {
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
  onSendToTool: (toolId: PdfToolId, file: PdfHandoffFile) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [fileBytes, setFileBytes] = useState<ArrayBuffer | null>(null);
  const [converting, setConverting] = useState(false);
  const [progress, setProgress] = useState<{ pct: number; msg: string } | null>(null);
  const [outputPdf, setOutputPdf] = useState<PdfHandoffFile | null>(null);

  async function handleConvert() {
    if (!fileBytes) return;
    setConverting(true);
    setProgress({ pct: 5, msg: 'Parsing Word document...' });
    try {
      const pdfBytes = await convertWordDocxToPdf(fileBytes, (pct, msg) =>
        setProgress({ pct, msg })
      );
      const buf = toExactArrayBuffer(pdfBytes);
      const outName = `${stripExtension(fileName)}.pdf`;
      triggerBlobDownload(new Blob([buf], { type: 'application/pdf' }), outName);
      setOutputPdf({ name: outName, bytes: buf });
      onNotify('success', `Converted "${outName}" (${formatFileSize(buf.byteLength)}).`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Word to PDF conversion failed.');
    } finally {
      setConverting(false);
      setProgress(null);
    }
  }

  return (
    <div className="bg-white border border-[#E3E3E3] rounded-xl p-6 space-y-5">
      <input
        ref={inputRef}
        type="file"
        accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            void f.arrayBuffer().then((b) => {
              setFileName(f.name);
              setFileBytes(b);
              setOutputPdf(null);
            });
          }
          e.target.value = '';
        }}
      />

      {!fileBytes ? (
        <div
          onClick={() => inputRef.current?.click()}
          className="border-2 border-dashed border-[#D4D4D8] hover:border-[#FF6900] bg-[#FAFAFA] hover:bg-[#FFF8F3] rounded-xl p-10 text-center cursor-pointer"
        >
          <FileText className="w-7 h-7 text-[#C84D00] mx-auto" />
          <p className="mt-2.5 text-sm font-semibold text-[#111111]">
            Drop a Word (.docx) document here or click to convert to PDF
          </p>
          <p className="mt-1 text-xs text-[#646469]">
            Preserves tables, headings, styles, and embedded images cleanly without Microsoft Office
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs pb-3 border-b border-[#EFEFEF]">
            <div>
              <p className="font-bold text-[#111111]">{fileName}</p>
              <p className="text-[#646469] tabular-nums">{formatFileSize(fileBytes.byteLength)}</p>
            </div>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="px-3 py-1.5 text-xs font-semibold bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg cursor-pointer"
            >
              Change Word File
            </button>
          </div>

          <button
            type="button"
            disabled={converting}
            onClick={() => void handleConvert()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] disabled:opacity-50 rounded-lg cursor-pointer"
          >
            {converting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            {converting ? 'Converting...' : 'Convert & Download PDF'}
          </button>
        </div>
      )}

      {progress && (
        <div className="space-y-1 text-xs">
          <div className="flex justify-between font-semibold">
            <span>{progress.msg}</span>
            <span className="font-mono tabular-nums">{progress.pct}%</span>
          </div>
          <div className="h-2 bg-[#EFEFEF] rounded-full overflow-hidden">
            <div className="h-full bg-[#FF6900]" style={{ width: `${progress.pct}%` }} />
          </div>
        </div>
      )}

      <ContinueWithPdfBar pdf={outputPdf} currentToolId="word_to_pdf" onSendToTool={onSendToTool} />
    </div>
  );
}

// ============================================================================
// WORKSPACE 8: PDF TO IMAGES (JPG / PNG)
// ============================================================================

function PdfToImagesWorkspace({
  initialFile,
  onNotify,
}: {
  initialFile: PdfHandoffFile | null;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [fileBytes, setFileBytes] = useState<ArrayBuffer | null>(null);
  const [format, setFormat] = useState<'jpeg' | 'png'>('jpeg');
  const [scale, setScale] = useState<number>(2);
  const [converting, setConverting] = useState(false);
  const [progress, setProgress] = useState<{ pct: number; msg: string } | null>(null);
  const [images, setImages] = useState<
    Array<{ fileName: string; blob: Blob; dataUrl: string; pageNumber: number }>
  >([]);

  useEffect(() => {
    if (initialFile) {
      setFileName(initialFile.name);
      setFileBytes(initialFile.bytes);
      setImages([]);
    }
  }, [initialFile]);

  async function handleConvert() {
    if (!fileBytes) return;
    setConverting(true);
    setProgress({ pct: 5, msg: 'Rendering PDF pages...' });
    try {
      const rendered = await convertPdfToImages(
        fileBytes,
        { format, scale, jpegQuality: 0.9, baseName: fileName },
        (pct, msg) => setProgress({ pct, msg })
      );
      setImages(rendered);
      onNotify('success', `Rendered ${rendered.length} ${format.toUpperCase()} images.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'PDF to Image conversion failed.');
    } finally {
      setConverting(false);
      setProgress(null);
    }
  }

  return (
    <div className="bg-white border border-[#E3E3E3] rounded-xl p-6 space-y-5">
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            void f.arrayBuffer().then((b) => {
              setFileName(f.name);
              setFileBytes(b);
              setImages([]);
            });
          }
          e.target.value = '';
        }}
      />

      {!fileBytes ? (
        <div
          onClick={() => inputRef.current?.click()}
          className="border-2 border-dashed border-[#D4D4D8] hover:border-[#FF6900] bg-[#FAFAFA] hover:bg-[#FFF8F3] rounded-xl p-10 text-center cursor-pointer"
        >
          <FileImage className="w-7 h-7 text-[#C84D00] mx-auto" />
          <p className="mt-2.5 text-sm font-semibold text-[#111111]">
            Drop a PDF here or click to convert pages to JPG / PNG
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs pb-3 border-b border-[#EFEFEF]">
            <div>
              <p className="font-bold text-[#111111]">{fileName}</p>
              <p className="text-[#646469] tabular-nums">{formatFileSize(fileBytes.byteLength)}</p>
            </div>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="px-3 py-1.5 text-xs font-semibold bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg cursor-pointer"
            >
              Change PDF
            </button>
          </div>

          <div className="flex flex-wrap items-end gap-4 text-xs">
            <div>
              <label className="block font-semibold text-[#323233] mb-1">Image Format</label>
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value as 'jpeg' | 'png')}
                className="px-3 py-2 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg"
              >
                <option value="jpeg">JPG (Smaller file size)</option>
                <option value="png">PNG (Lossless sharp text)</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[#323233] mb-1">Resolution</label>
              <select
                value={scale}
                onChange={(e) => setScale(Number(e.target.value))}
                className="px-3 py-2 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg"
              >
                <option value={1.5}>Standard (108 DPI)</option>
                <option value={2}>High (144 DPI)</option>
                <option value={3}>Ultra Sharp (216 DPI)</option>
              </select>
            </div>
            <button
              type="button"
              disabled={converting}
              onClick={() => void handleConvert()}
              className="inline-flex items-center gap-1.5 px-4 py-2 font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] disabled:opacity-50 rounded-lg cursor-pointer"
            >
              {converting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileImage className="w-3.5 h-3.5" />}
              Render Images
            </button>
            {images.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  void downloadItemsAsZip(
                    images.map((im) => ({ fileName: im.fileName, data: im.blob })),
                    `${stripExtension(fileName)}_images.zip`
                  )
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 font-semibold text-white bg-[#1E1E22] hover:bg-[#2C2C31] rounded-lg cursor-pointer"
              >
                <FileArchive className="w-3.5 h-3.5 text-[#FF6900]" />
                Download All ({images.length}) as ZIP
              </button>
            )}
          </div>
        </div>
      )}

      {progress && (
        <div className="space-y-1 text-xs">
          <div className="flex justify-between font-semibold">
            <span>{progress.msg}</span>
            <span className="font-mono tabular-nums">{progress.pct}%</span>
          </div>
          <div className="h-2 bg-[#EFEFEF] rounded-full overflow-hidden">
            <div className="h-full bg-[#FF6900]" style={{ width: `${progress.pct}%` }} />
          </div>
        </div>
      )}

      {images.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 pt-2">
          {images.map((im) => (
            <div key={im.fileName} className="border border-[#E3E3E3] rounded-xl p-2 bg-[#FAFAFA] space-y-2">
              <div className="aspect-[3/4] bg-white border border-[#E3E3E3] rounded overflow-hidden">
                <img src={im.dataUrl} alt={im.fileName} className="w-full h-full object-contain" />
              </div>
              <button
                type="button"
                onClick={() => triggerBlobDownload(im.blob, im.fileName)}
                className="w-full inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-semibold text-[#111111] bg-white hover:bg-[#FFF4ED] border border-[#E3E3E3] rounded-lg cursor-pointer"
              >
                <Download className="w-3 h-3 text-[#C84D00]" />
                Page {im.pageNumber}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// WORKSPACE 9: IMAGES TO PDF
// ============================================================================

function ImagesToPdfWorkspace({
  onNotify,
  onSendToTool,
}: {
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
  onSendToTool: (toolId: PdfToolId, file: PdfHandoffFile) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [images, setImages] = useState<Array<{ id: string; file: File; name: string; size: number }>>(
    []
  );
  const [pageSize, setPageSize] = useState<'a4' | 'letter' | 'fit'>('a4');
  const [orientation, setOrientation] = useState<'auto' | 'portrait' | 'landscape'>('auto');
  const [marginPt, setMarginPt] = useState<number>(20);
  const [building, setBuilding] = useState(false);
  const [outputPdf, setOutputPdf] = useState<PdfHandoffFile | null>(null);

  function addImages(list: FileList | null) {
    if (!list) return;
    const valid = Array.from(list)
      .filter((f) => /\.(png|jpe?g|webp|bmp)$/i.test(f.name) || f.type.startsWith('image/'))
      .map((f) => ({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        file: f,
        name: f.name,
        size: f.size,
      }));
    if (valid.length === 0) {
      onNotify('error', 'Select JPG, PNG, or WebP image files.');
      return;
    }
    setImages((prev) => [...prev, ...valid]);
    setOutputPdf(null);
  }

  async function handleBuild() {
    if (images.length === 0) return;
    setBuilding(true);
    try {
      const pdfBytes = await convertImagesToPdf(images, { pageSize, orientation, marginPt });
      const buf = toExactArrayBuffer(pdfBytes);
      const outName = `${stripExtension(images[0].name)}_images.pdf`;
      triggerBlobDownload(new Blob([buf], { type: 'application/pdf' }), outName);
      setOutputPdf({ name: outName, bytes: buf });
      onNotify('success', `Converted ${images.length} images into "${outName}".`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Images to PDF failed.');
    } finally {
      setBuilding(false);
    }
  }

  return (
    <div className="bg-white border border-[#E3E3E3] rounded-xl p-6 space-y-5">
      <input
        ref={inputRef}
        type="file"
        multiple
        accept="image/png,image/jpeg,image/webp,image/bmp"
        className="hidden"
        onChange={(e) => {
          addImages(e.target.files);
          e.target.value = '';
        }}
      />

      <div
        onClick={() => inputRef.current?.click()}
        className="border-2 border-dashed border-[#D4D4D8] hover:border-[#FF6900] bg-[#FAFAFA] hover:bg-[#FFF8F3] rounded-xl p-8 text-center cursor-pointer"
      >
        <ImageIcon className="w-6 h-6 text-[#C84D00] mx-auto" />
        <p className="mt-2 text-sm font-semibold text-[#111111]">
          Click or drop JPG, PNG, or WebP images here
        </p>
      </div>

      {images.length > 0 && (
        <div className="space-y-4">
          <div className="border border-[#E3E3E3] rounded-xl divide-y divide-[#EFEFEF]">
            {images.map((im, idx) => (
              <div key={im.id} className="px-4 py-2 flex items-center justify-between gap-2 text-xs">
                <span className="truncate font-semibold text-[#111111]">
                  {idx + 1}. {im.name} ({formatFileSize(im.size)})
                </span>
                <button
                  type="button"
                  onClick={() => setImages((prev) => prev.filter((x) => x.id !== im.id))}
                  className="text-[#71717A] hover:text-[#DC2626] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-end gap-3 text-xs">
            <div>
              <label className="block font-semibold text-[#323233] mb-1">Page Size</label>
              <select
                value={pageSize}
                onChange={(e) => setPageSize(e.target.value as 'a4' | 'letter' | 'fit')}
                className="px-3 py-2 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg"
              >
                <option value="a4">A4</option>
                <option value="letter">US Letter</option>
                <option value="fit">Fit to Image Size</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[#323233] mb-1">Orientation</label>
              <select
                value={orientation}
                onChange={(e) => setOrientation(e.target.value as 'auto' | 'portrait' | 'landscape')}
                className="px-3 py-2 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg"
              >
                <option value="auto">Auto</option>
                <option value="portrait">Portrait</option>
                <option value="landscape">Landscape</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[#323233] mb-1">Margins</label>
              <select
                value={marginPt}
                onChange={(e) => setMarginPt(Number(e.target.value))}
                className="px-3 py-2 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg"
              >
                <option value={0}>None (Full Bleed)</option>
                <option value={20}>Small</option>
                <option value={42}>Standard</option>
              </select>
            </div>

            <button
              type="button"
              disabled={building}
              onClick={() => void handleBuild()}
              className="inline-flex items-center gap-1.5 px-4 py-2 font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] disabled:opacity-50 rounded-lg cursor-pointer"
            >
              {building ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              Create &amp; Download PDF
            </button>
          </div>
        </div>
      )}

      <ContinueWithPdfBar pdf={outputPdf} currentToolId="images_to_pdf" onSendToTool={onSendToTool} />
    </div>
  );
}

// ============================================================================
// WORKSPACE 10: EXCEL / CSV TO PDF
// ============================================================================

function ExcelToPdfWorkspace({
  onNotify,
  onSendToTool,
}: {
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
  onSendToTool: (toolId: PdfToolId, file: PdfHandoffFile) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [fileBytes, setFileBytes] = useState<ArrayBuffer | null>(null);
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState('');
  const [previewRows, setPreviewRows] = useState<Record<string, string[][]>>({});
  const [orientation, setOrientation] = useState<'landscape' | 'portrait'>('landscape');
  const [converting, setConverting] = useState(false);
  const [outputPdf, setOutputPdf] = useState<PdfHandoffFile | null>(null);

  async function handleFile(f: File | undefined) {
    if (!f) return;
    try {
      const bytes = await f.arrayBuffer();
      const info = inspectSpreadsheetSheets(bytes);
      setFileName(f.name);
      setFileBytes(bytes);
      setSheetNames(info.sheetNames);
      setSelectedSheet(info.sheetNames[0] || '');
      setPreviewRows(info.previewRowsBySheet);
      setOutputPdf(null);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to parse spreadsheet.');
    }
  }

  async function handleConvert() {
    if (!fileBytes) return;
    setConverting(true);
    try {
      const pdfBytes = await convertSpreadsheetToPdf(fileBytes, {
        sheetName: selectedSheet,
        orientation,
        title: stripExtension(fileName),
      });
      const buf = toExactArrayBuffer(pdfBytes);
      const outName = `${stripExtension(fileName)}.pdf`;
      triggerBlobDownload(new Blob([buf], { type: 'application/pdf' }), outName);
      setOutputPdf({ name: outName, bytes: buf });
      onNotify('success', `Converted "${outName}".`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Spreadsheet conversion failed.');
    } finally {
      setConverting(false);
    }
  }

  const activeSheetPreview = (previewRows[selectedSheet] || []).slice(0, 8);

  return (
    <div className="bg-white border border-[#E3E3E3] rounded-xl p-6 space-y-5">
      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        className="hidden"
        onChange={(e) => {
          void handleFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {!fileBytes ? (
        <div
          onClick={() => inputRef.current?.click()}
          className="border-2 border-dashed border-[#D4D4D8] hover:border-[#FF6900] bg-[#FAFAFA] hover:bg-[#FFF8F3] rounded-xl p-10 text-center cursor-pointer"
        >
          <FileSpreadsheet className="w-7 h-7 text-[#C84D00] mx-auto" />
          <p className="mt-2.5 text-sm font-semibold text-[#111111]">
            Click to select an Excel (.xlsx / .xls) or CSV file
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs pb-3 border-b border-[#EFEFEF]">
            <div>
              <p className="font-bold text-[#111111]">{fileName}</p>
              <p className="text-[#646469] tabular-nums">{sheetNames.length} worksheet(s)</p>
            </div>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="px-3 py-1.5 text-xs font-semibold bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg cursor-pointer"
            >
              Change File
            </button>
          </div>

          <div className="flex flex-wrap items-end gap-3 text-xs">
            {sheetNames.length > 0 && (
              <div>
                <label className="block font-semibold text-[#323233] mb-1">Worksheet</label>
                <select
                  value={selectedSheet}
                  onChange={(e) => setSelectedSheet(e.target.value)}
                  className="px-3 py-2 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg"
                >
                  {sheetNames.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="block font-semibold text-[#323233] mb-1">Orientation</label>
              <select
                value={orientation}
                onChange={(e) => setOrientation(e.target.value as 'landscape' | 'portrait')}
                className="px-3 py-2 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg"
              >
                <option value="landscape">Landscape (Best for wide tables)</option>
                <option value="portrait">Portrait</option>
              </select>
            </div>
            <button
              type="button"
              disabled={converting}
              onClick={() => void handleConvert()}
              className="inline-flex items-center gap-1.5 px-4 py-2 font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] disabled:opacity-50 rounded-lg cursor-pointer"
            >
              {converting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              Convert &amp; Download PDF
            </button>
          </div>

          {activeSheetPreview.length > 0 && (
            <div className="border border-[#E3E3E3] rounded-xl overflow-x-auto">
              <table className="w-full text-[11px] text-left">
                <tbody className="divide-y divide-[#EFEFEF]">
                  {activeSheetPreview.map((row, rIdx) => (
                    <tr key={rIdx} className={rIdx === 0 ? 'bg-[#1E1E22] text-white font-semibold' : ''}>
                      {row.slice(0, 8).map((cell, cIdx) => (
                        <td key={cIdx} className="px-2.5 py-1.5 border-r border-[#EFEFEF] last:border-r-0 truncate max-w-[160px]">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <ContinueWithPdfBar pdf={outputPdf} currentToolId="excel_to_pdf" onSendToTool={onSendToTool} />
    </div>
  );
}

// ============================================================================
// WORKSPACE 11: WATERMARK & PAGE NUMBERS
// ============================================================================

function WatermarkPdfWorkspace({
  initialFile,
  onNotify,
  onSendToTool,
}: {
  initialFile: PdfHandoffFile | null;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
  onSendToTool: (toolId: PdfToolId, file: PdfHandoffFile) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [fileBytes, setFileBytes] = useState<ArrayBuffer | null>(null);
  const [watermarkText, setWatermarkText] = useState('CONFIDENTIAL');
  const [watermarkOpacity, setWatermarkOpacity] = useState(0.22);
  const [watermarkSize, setWatermarkSize] = useState(46);
  const [watermarkAngle, setWatermarkAngle] = useState(38);
  const [watermarkColorHex, setWatermarkColorHex] = useState('#DC2626');
  const [addPageNumbers, setAddPageNumbers] = useState(true);
  const [pageNumberPosition, setPageNumberPosition] = useState<
    'bottom-center' | 'bottom-right' | 'bottom-left' | 'top-right'
  >('bottom-center');
  const [pageNumberFormat, setPageNumberFormat] = useState<'n' | 'page_n_of_total'>(
    'page_n_of_total'
  );
  const [startNumber, setStartNumber] = useState(1);
  const [applying, setApplying] = useState(false);
  const [outputPdf, setOutputPdf] = useState<PdfHandoffFile | null>(null);

  useEffect(() => {
    if (initialFile) {
      setFileName(initialFile.name);
      setFileBytes(initialFile.bytes);
      setOutputPdf(null);
    }
  }, [initialFile]);

  async function handleApply() {
    if (!fileBytes) return;
    if (!watermarkText.trim() && !addPageNumbers) {
      onNotify('error', 'Enter watermark text or enable page numbers.');
      return;
    }
    setApplying(true);
    try {
      const bytes = await applyWatermarkAndPageNumbers(fileBytes, {
        watermarkText,
        watermarkOpacity,
        watermarkSize,
        watermarkColorHex,
        watermarkAngle,
        addPageNumbers,
        pageNumberPosition,
        pageNumberFormat,
        startNumber,
      });
      const buf = toExactArrayBuffer(bytes);
      const outName = `${stripExtension(fileName)}_stamped.pdf`;
      triggerBlobDownload(new Blob([buf], { type: 'application/pdf' }), outName);
      setOutputPdf({ name: outName, bytes: buf });
      onNotify('success', `Saved "${outName}".`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to apply watermark/numbers.');
    } finally {
      setApplying(false);
    }
  }

  return (
    <div className="bg-white border border-[#E3E3E3] rounded-xl p-6 space-y-5">
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            void f.arrayBuffer().then((b) => {
              setFileName(f.name);
              setFileBytes(b);
              setOutputPdf(null);
            });
          }
          e.target.value = '';
        }}
      />

      {!fileBytes ? (
        <div
          onClick={() => inputRef.current?.click()}
          className="border-2 border-dashed border-[#D4D4D8] hover:border-[#FF6900] bg-[#FAFAFA] hover:bg-[#FFF8F3] rounded-xl p-10 text-center cursor-pointer"
        >
          <Stamp className="w-7 h-7 text-[#C84D00] mx-auto" />
          <p className="mt-2.5 text-sm font-semibold text-[#111111]">
            Click to select a PDF to add Watermarks &amp; Page Numbers
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs pb-3 border-b border-[#EFEFEF]">
            <div>
              <p className="font-bold text-[#111111]">{fileName}</p>
              <p className="text-[#646469] tabular-nums">{formatFileSize(fileBytes.byteLength)}</p>
            </div>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="px-3 py-1.5 text-xs font-semibold bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg cursor-pointer"
            >
              Change PDF
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
            <div className="p-4 border border-[#E3E3E3] rounded-xl space-y-3">
              <div className="flex items-center gap-2 font-bold text-[#111111]">
                <Stamp className="w-4 h-4 text-[#C84D00]" />
                Watermark Text (Optional)
              </div>
              <input
                type="text"
                value={watermarkText}
                onChange={(e) => setWatermarkText(e.target.value)}
                placeholder="Leave blank for no watermark"
                className="w-full px-3 py-2 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
              />
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-[#646469] mb-1">
                    Opacity
                  </label>
                  <input
                    type="number"
                    min={0.05}
                    max={0.9}
                    step={0.05}
                    value={watermarkOpacity}
                    onChange={(e) => setWatermarkOpacity(Number(e.target.value) || 0.2)}
                    className="w-full px-2 py-1.5 font-mono bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#646469] mb-1">
                    Size (pt)
                  </label>
                  <input
                    type="number"
                    min={14}
                    max={96}
                    value={watermarkSize}
                    onChange={(e) => setWatermarkSize(Number(e.target.value) || 46)}
                    className="w-full px-2 py-1.5 font-mono bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#646469] mb-1">
                    Angle
                  </label>
                  <input
                    type="number"
                    min={-90}
                    max={90}
                    value={watermarkAngle}
                    onChange={(e) => setWatermarkAngle(Number(e.target.value) || 0)}
                    className="w-full px-2 py-1.5 font-mono bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg"
                  />
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold text-[#646469]">Color:</span>
                {['#DC2626', '#111111', '#C84D00', '#1D4ED8'].map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setWatermarkColorHex(hex)}
                    style={{ backgroundColor: hex }}
                    className={`w-5 h-5 rounded cursor-pointer ${
                      watermarkColorHex === hex ? 'ring-2 ring-offset-1 ring-[#FF6900]' : ''
                    }`}
                  />
                ))}
              </div>
            </div>

            <div className="p-4 border border-[#E3E3E3] rounded-xl space-y-3">
              <label className="flex items-center gap-2 font-bold text-[#111111] cursor-pointer">
                <input
                  type="checkbox"
                  checked={addPageNumbers}
                  onChange={(e) => setAddPageNumbers(e.target.checked)}
                  className="accent-[#FF6900]"
                />
                <Hash className="w-4 h-4 text-[#C84D00]" />
                Add Page Numbers
              </label>

              {addPageNumbers && (
                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#646469] mb-1">
                      Position
                    </label>
                    <select
                      value={pageNumberPosition}
                      onChange={(e) =>
                        setPageNumberPosition(
                          e.target.value as
                            | 'bottom-center'
                            | 'bottom-right'
                            | 'bottom-left'
                            | 'top-right'
                        )
                      }
                      className="w-full px-2.5 py-2 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg"
                    >
                      <option value="bottom-center">Bottom Center</option>
                      <option value="bottom-right">Bottom Right</option>
                      <option value="bottom-left">Bottom Left</option>
                      <option value="top-right">Top Right</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#646469] mb-1">
                        Format
                      </label>
                      <select
                        value={pageNumberFormat}
                        onChange={(e) =>
                          setPageNumberFormat(e.target.value as 'n' | 'page_n_of_total')
                        }
                        className="w-full px-2.5 py-2 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg"
                      >
                        <option value="page_n_of_total">Page 1 of N</option>
                        <option value="n">1, 2, 3</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#646469] mb-1">
                        Start Number
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={startNumber}
                        onChange={(e) => setStartNumber(Math.max(1, Number(e.target.value) || 1))}
                        className="w-full px-2.5 py-2 font-mono bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={applying}
            onClick={() => void handleApply()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] disabled:opacity-50 rounded-lg cursor-pointer"
          >
            {applying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            Apply &amp; Download PDF
          </button>
        </div>
      )}

      <ContinueWithPdfBar pdf={outputPdf} currentToolId="watermark" onSendToTool={onSendToTool} />
    </div>
  );
}
