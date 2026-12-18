import React, { useRef, useState } from 'react';
import {
  Upload,
  FileText,
  RotateCcw,
  Printer,
  Download,
  Scissors,
  MoveHorizontal,
  MoveVertical,
  SplitSquareVertical,
  ImagePlus,
  Trash2,
  ScanSearch,
  Minus,
  Plus,
  CheckCircle2,
  AlertCircle,
  Loader2,
  FolderOpen,
  SlidersHorizontal,
  Layers,
  PenTool,
  Undo2,
  Redo2,
  ChevronLeft,
  ChevronRight,
  Files,
  Check,
  X,
} from 'lucide-react';
import type {
  ImageOverlay,
  LastPageMode,
  LayoutSettings,
  PaperSizeKey,
  RebalanceAutoAnchor,
  SourcePdfInfo,
} from '../lib/pdfEngine';
import { PAPER_SPECS, buildOutputFileName } from '../lib/pdfEngine';
import type { PreviewGuideMode } from './PreviewCanvas';
import type { LayoutPreset } from '../lib/presetStore';
import { PresetManager } from './PresetManager';

export type InspectorTab = 'dokumen' | 'tata-letak' | 'halaman' | 'ttd';

export interface BatchQueueItem {
  id: string;
  name: string;
  sizeBytes: number;
  bytes: Uint8Array;
  exported: boolean;
  customSettings?: LayoutSettings;
}

interface ControlPanelProps {
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  fileName: string | null;
  fileSizeBytes: number;
  sourceInfo: SourcePdfInfo | null;
  outputPageCount: number;
  settings: LayoutSettings;
  onSettingsChange: (patch: Partial<LayoutSettings>) => void;
  onSelectRebalanceAnchor: (anchor: RebalanceAutoAnchor) => void;
  onAutoDetectLayout: () => void;
  onSelectFiles: (files: FileList | File[]) => void;
  onLoadSample: () => void;
  onResetDefault: () => void;
  onPrintDirect: () => void;
  onDownloadPdf: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  queue: BatchQueueItem[];
  activeQueueId: string | null;
  onSelectQueueItem: (id: string) => void;
  onRemoveQueueItem: (id: string) => void;
  onClearQueue: () => void;
  onStepQueue: (delta: -1 | 1) => void;
  onBatchMergeDownload: () => void;
  batchMergeProgress: { current: number; total: number } | null;
  guideMode: PreviewGuideMode;
  onGuideModeChange: (mode: PreviewGuideMode) => void;
  onFocusLastOutputPage: () => void;
  imageOverlays: ImageOverlay[];
  selectedImageId: string | null;
  onSelectImage: (id: string | null) => void;
  onAddImageFile: (file: File) => void;
  onUpdateImageOverlay: (id: string, patch: Partial<ImageOverlay>) => void;
  onRemoveImageOverlay: (id: string) => void;
  onNavigateToPage: (page: number) => void;
  presets: LayoutPreset[];
  activePresetId: string | null;
  keepSettingsOnNextPdf: boolean;
  onToggleKeepSettings: (keep: boolean) => void;
  onSavePreset: (name: string, includeImages: boolean) => void;
  onApplyPreset: (preset: LayoutPreset) => void;
  onUpdatePreset: (id: string, includeImages: boolean) => void;
  onDeletePreset: (id: string) => void;
  onExportPreset: (preset: LayoutPreset) => void;
  onImportPresetFile: (file: File) => void;
  isProcessing: boolean;
  isPrinting: boolean;
  printFeedback: { kind: 'info' | 'warning'; text: string } | null;
  detectedP1OrphanLabel: string | null;
  errorMessage: string | null;
  statusMessage: string | null;
  onDismissNotification: () => void;
}

interface PrecisionSliderProps {
  id: string;
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  showSign?: boolean;
  variant?: 'default' | 'crop';
  disabled?: boolean;
  onChange: (value: number) => void;
}

const PrecisionSlider: React.FC<PrecisionSliderProps> = ({
  id,
  label,
  hint,
  value,
  min,
  max,
  step,
  unit,
  showSign = false,
  variant = 'default',
  disabled = false,
  onChange,
}) => {
  const clampAndRound = (next: number) => {
    const clamped = Math.max(min, Math.min(max, next));
    return Math.round(clamped * 100) / 100;
  };

  const formattedVal = `${showSign && value > 0 ? '+' : ''}${
    Number.isInteger(step) ? Math.round(value) : value.toFixed(1).replace(/\.0$/, '')
  } ${unit}`;

  return (
    <div className={disabled ? 'opacity-50 pointer-events-none' : ''}>
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <label htmlFor={id} className="text-xs font-medium text-slate-800 leading-tight">
          {label}
        </label>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onChange(clampAndRound(value - step))}
            aria-label={`Kurangi ${label}`}
            className="w-6 h-6 inline-flex items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors"
          >
            <Minus className="w-3 h-3" />
          </button>
          <span
            className={`min-w-[60px] text-center text-xs font-mono font-medium tabular-nums ${
              variant === 'crop' ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {formattedVal}
          </span>
          <button
            type="button"
            onClick={() => onChange(clampAndRound(value + step))}
            aria-label={`Tambah ${label}`}
            className="w-6 h-6 inline-flex items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors"
          >
            <Plus className="w-3 h-3" />
          </button>
        </div>
      </div>

      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className={`prepress-slider ${variant === 'crop' ? 'crop-slider' : ''}`}
      />

      {hint && <p className="mt-1 text-[11px] text-slate-500 leading-snug">{hint}</p>}
    </div>
  );
};

interface SectionToggleProps {
  title: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  accentClass?: string;
  ariaLabel: string;
  onToggle: () => void;
}

const SectionToggle: React.FC<SectionToggleProps> = ({
  title,
  description,
  checked,
  disabled = false,
  accentClass = 'bg-blue-700',
  ariaLabel,
  onToggle,
}) => (
  <div className="flex items-start justify-between gap-3">
    <div className="min-w-0">
      <h3 className="text-sm font-semibold text-slate-900 leading-snug">{title}</h3>
      <p className="mt-0.5 text-xs text-slate-500 leading-snug">{description}</p>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onToggle}
      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors mt-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-40 ${
        checked ? accentClass : 'bg-slate-300'
      }`}
    >
      <span
        className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
          checked ? 'translate-x-4' : 'translate-x-0'
        }`}
      />
    </button>
  </div>
);

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const ControlPanel: React.FC<ControlPanelProps> = ({
  activeTab,
  onTabChange,
  fileInputRef,
  fileName,
  fileSizeBytes,
  sourceInfo,
  outputPageCount,
  settings,
  onSettingsChange,
  onSelectRebalanceAnchor,
  onAutoDetectLayout,
  onSelectFiles,
  onLoadSample,
  onResetDefault,
  onPrintDirect,
  onDownloadPdf,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  queue,
  activeQueueId,
  onSelectQueueItem,
  onRemoveQueueItem,
  onClearQueue,
  onStepQueue,
  onBatchMergeDownload,
  batchMergeProgress,
  guideMode,
  onGuideModeChange,
  onFocusLastOutputPage,
  imageOverlays,
  selectedImageId,
  onSelectImage,
  onAddImageFile,
  onUpdateImageOverlay,
  onRemoveImageOverlay,
  onNavigateToPage,
  presets,
  activePresetId,
  keepSettingsOnNextPdf,
  onToggleKeepSettings,
  onSavePreset,
  onApplyPreset,
  onUpdatePreset,
  onDeletePreset,
  onExportPreset,
  onImportPresetFile,
  isProcessing,
  isPrinting,
  printFeedback,
  detectedP1OrphanLabel,
  errorMessage,
  statusMessage,
  onDismissNotification,
}) => {
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const hasFile = Boolean(sourceInfo && fileName);
  const hasMultiPage = Boolean(sourceInfo && sourceInfo.pageCount >= 2);
  const paperSpec = PAPER_SPECS[settings.paperSize];

  const maxCropMm = sourceInfo
    ? Math.max(40, Math.floor(sourceInfo.lastPageHeightMm - 35))
    : 220;
  const maxHeaderSplitMm = sourceInfo
    ? Math.max(110, Math.floor(sourceInfo.firstPageWidthMm - 20))
    : 185;
  const maxRebalanceCutMm = sourceInfo
    ? Math.max(80, Math.floor(sourceInfo.prevPageHeightMm - settings.rebalanceBottomMm - 15))
    : 250;
  const maxStitchYMm = paperSpec.heightMm - 15;

  const selectedOverlay = imageOverlays.find((ov) => ov.id === selectedImageId) ?? null;

  const activeQueueIndex = queue.findIndex((item) => item.id === activeQueueId);
  const hasBatchQueue = queue.length > 1;
  const hasNextInQueue = hasBatchQueue && activeQueueIndex >= 0 && activeQueueIndex < queue.length - 1;
  const hasPrevInQueue = hasBatchQueue && activeQueueIndex > 0;
  const exportedCount = queue.filter((q) => q.exported).length;

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onSelectFiles(e.dataTransfer.files);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onSelectFiles(e.target.files);
    }
    e.target.value = '';
  };

  const handleImageInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    if (picked) {
      onAddImageFile(picked);
    }
    e.target.value = '';
  };

  // Gabungkan pesan notifikasi paling relevan untuk ditampilkan tepat di atas dock aksi bawah
  const activeNotice: { kind: 'error' | 'warning' | 'info'; text: string } | null = errorMessage
    ? { kind: 'error', text: errorMessage }
    : printFeedback
      ? { kind: printFeedback.kind === 'warning' ? 'warning' : 'info', text: printFeedback.text }
      : statusMessage
        ? { kind: 'info', text: statusMessage }
        : null;

  const tabs: {
    key: InspectorTab;
    label: string;
    icon: React.ReactNode;
    attention?: boolean;
    count?: number;
  }[] = [
    {
      key: 'dokumen',
      label: 'Dokumen',
      icon: <FolderOpen className="w-3.5 h-3.5" />,
      count: queue.length > 1 ? queue.length : undefined,
    },
    {
      key: 'tata-letak',
      label: 'Tata Letak',
      icon: <SlidersHorizontal className="w-3.5 h-3.5" />,
    },
    {
      key: 'halaman',
      label: 'Halaman',
      icon: <Layers className="w-3.5 h-3.5" />,
      attention: Boolean(detectedP1OrphanLabel && !settings.moveP1BottomToP2),
    },
    {
      key: 'ttd',
      label: 'TTD',
      icon: <PenTool className="w-3.5 h-3.5" />,
      count: imageOverlays.length > 0 ? imageOverlays.length : undefined,
    },
  ];

  return (
    <aside
      aria-label="Panel Kontrol dan Pengaturan Tata Letak"
      className="w-full lg:w-[404px] xl:w-[424px] shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col lg:h-full overflow-hidden"
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="application/pdf,.pdf"
        onChange={handleFileInputChange}
        className="hidden"
      />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
        onChange={handleImageInputChange}
        className="hidden"
      />

      {/* Navigasi 4 Tab Studio Inspector */}
      <div className="px-4 pt-3.5 pb-3 border-b border-slate-200 bg-white shrink-0">
        <div
          role="tablist"
          aria-label="Kategori Pengaturan"
          className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-lg"
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onTabChange(tab.key)}
                className={`relative flex items-center justify-center gap-1.5 px-2 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                  isActive
                    ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-900/5'
                    : tab.attention
                      ? 'text-rose-700 hover:text-rose-900 hover:bg-rose-50/60'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span className="font-mono tabular-nums text-[10px] text-slate-500">
                    ({tab.count})
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Konten Tab Aktif */}
      <div className="flex-1 overflow-y-auto studio-scroll divide-y divide-slate-200">
        {/* ================= TAB 1: DOKUMEN & PRESET ================= */}
        {activeTab === 'dokumen' && (
          <>
            {/* Area Unggah PDF (Mendukung 1 atau Banyak File Sekaligus) */}
            <div className="p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">File PDF e-Rapor</h2>
                <button
                  type="button"
                  onClick={onLoadSample}
                  className="text-xs font-medium text-blue-700 hover:text-blue-800 hover:underline whitespace-nowrap"
                >
                  Muat Contoh PDF
                </button>
              </div>

              <div
                role="button"
                tabIndex={0}
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragOver(true);
                }}
                onDragLeave={() => setIsDragOver(false)}
                onDrop={handleDrop}
                className={`rounded-xl border border-dashed p-4 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                  isDragOver
                    ? 'border-blue-600 bg-blue-50/70'
                    : hasFile
                      ? 'border-slate-300 bg-slate-50/70 hover:border-blue-400 hover:bg-blue-50/20'
                      : 'border-slate-300 bg-slate-50/50 hover:border-blue-500 hover:bg-blue-50/30'
                }`}
              >
                {hasFile && sourceInfo ? (
                  <div className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-blue-700 shrink-0 mt-0.5">
                      <FileText className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p
                        className="text-xs font-semibold text-slate-900 truncate"
                        title={fileName ?? ''}
                      >
                        {fileName}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                        {formatFileSize(fileSizeBytes)} · {sourceInfo.pageCount} hal ·{' '}
                        {sourceInfo.firstPageWidthMm}×{sourceInfo.firstPageHeightMm} mm
                      </p>
                      <p className="mt-1.5 text-[11px] font-medium text-blue-700">
                        Klik atau seret 1 / banyak file PDF untuk menambahkan
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center text-center py-3">
                    <div className="w-10 h-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-600 mb-2.5">
                      <Upload className="w-4 h-4" />
                    </div>
                    <p className="text-xs font-semibold text-slate-800">
                      Seret &amp; lepas file PDF e-Rapor di sini
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 leading-snug">
                      Bisa pilih 1 file atau langsung 1 kelas sekaligus (100% lokal di browser)
                    </p>
                  </div>
                )}
              </div>

              {/* Antrean Multi-PDF Siswa (Muncul saat >1 file PDF dimuat) */}
              {hasBatchQueue && (
                <div className="pt-2 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs text-slate-700">
                      <span className="font-semibold text-slate-900">Antrean Siswa</span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      <span className="font-mono tabular-nums text-slate-600">
                        {activeQueueIndex + 1}/{queue.length}
                      </span>
                      {exportedCount > 0 && (
                        <>
                          <span className="mx-1.5 text-slate-300">·</span>
                          <span className="text-emerald-700 font-medium">
                            {exportedCount} selesai
                          </span>
                        </>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={onClearQueue}
                      className="text-[11px] font-medium text-slate-500 hover:text-red-600 transition-colors"
                    >
                      Kosongkan
                    </button>
                  </div>

                  {/* Navigasi Cepat Sebelumnya / Berikutnya */}
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      disabled={!hasPrevInQueue || isProcessing}
                      onClick={() => onStepQueue(-1)}
                      className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Sebelumnya</span>
                    </button>
                    <button
                      type="button"
                      disabled={!hasNextInQueue || isProcessing}
                      onClick={() => onStepQueue(1)}
                      className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      <span>Berikutnya</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Daftar Antrean File PDF */}
                  <div className="max-h-44 overflow-y-auto studio-scroll divide-y divide-slate-100 border-y border-slate-100">
                    {queue.map((item, idx) => {
                      const isCurrent = item.id === activeQueueId;
                      return (
                        <div
                          key={item.id}
                          className={`flex items-center gap-2 py-2 px-1.5 transition-colors ${
                            isCurrent ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => onSelectQueueItem(item.id)}
                            className="min-w-0 flex-1 flex items-center gap-2 text-left"
                          >
                            <span className="w-5 text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                              {idx + 1}.
                            </span>
                            <span
                              className={`text-xs truncate flex-1 ${
                                isCurrent
                                  ? 'font-semibold text-blue-900'
                                  : 'font-medium text-slate-700'
                              }`}
                              title={item.name}
                            >
                              {item.name}
                            </span>
                            {item.exported && (
                              <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            )}
                          </button>
                          <button
                            type="button"
                            aria-label={`Hapus ${item.name} dari antrean`}
                            onClick={() => onRemoveQueueItem(item.id)}
                            className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors shrink-0"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {/* Tombol Gabung Semua Antrean Menjadi 1 PDF Vektor Siap Cetak */}
                  <button
                    type="button"
                    disabled={Boolean(batchMergeProgress) || isProcessing}
                    onClick={onBatchMergeDownload}
                    className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    {batchMergeProgress ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>
                          Menggabungkan {batchMergeProgress.current}/{batchMergeProgress.total} PDF...
                        </span>
                      </>
                    ) : (
                      <>
                        <Files className="w-3.5 h-3.5" />
                        <span>Gabung &amp; Unduh Semua ({queue.length} PDF → 1 File Cetak)</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>

            {/* Preset & Simpan Pengaturan */}
            <div className="p-5">
              <PresetManager
                presets={presets}
                activePresetId={activePresetId}
                keepSettingsOnNextPdf={keepSettingsOnNextPdf}
                onToggleKeepSettings={onToggleKeepSettings}
                hasImages={imageOverlays.length > 0}
                onSavePreset={onSavePreset}
                onApplyPreset={onApplyPreset}
                onUpdatePreset={onUpdatePreset}
                onDeletePreset={onDeletePreset}
                onExportPreset={onExportPreset}
                onImportPresetFile={onImportPresetFile}
              />
            </div>
          </>
        )}

        {/* ================= TAB 2: TATA LETAK (KERTAS, HEADER, FOOTER) ================= */}
        {activeTab === 'tata-letak' && (
          <>
            {/* Kertas & Margin Utama */}
            <div className="p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Ukuran Kertas &amp; Margin</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Atur kanvas cetak, skala vektor, dan pergeseran posisi seluruh halaman.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-lg">
                {(['A4', 'F4'] as PaperSizeKey[]).map((key) => {
                  const spec = PAPER_SPECS[key];
                  const active = settings.paperSize === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={!hasFile}
                      onClick={() => onSettingsChange({ paperSize: key })}
                      className={`px-3 py-2 rounded-md text-xs font-medium transition-colors text-center disabled:opacity-50 ${
                        active
                          ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-900/5'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <span className="block font-semibold">{spec.shortLabel}</span>
                      <span className="block text-[10px] font-mono tabular-nums text-slate-500">
                        {spec.widthMm} × {spec.heightMm} mm
                      </span>
                    </button>
                  );
                })}
              </div>

              <PrecisionSlider
                id="slider-scale"
                label="Skala Konten"
                hint="Kecilkan bila teks kanan mendekati tepi kertas (default 95%)."
                value={settings.scalePercent}
                min={85}
                max={100}
                step={0.5}
                unit="%"
                disabled={!hasFile}
                onChange={(val) => onSettingsChange({ scalePercent: val })}
              />

              <PrecisionSlider
                id="slider-offset-x"
                label="Geser Horizontal (Offset X)"
                hint="Negatif (-) geser ke kiri, positif (+) geser ke kanan."
                value={settings.offsetXMm}
                min={-30}
                max={30}
                step={0.5}
                unit="mm"
                showSign
                disabled={!hasFile}
                onChange={(val) => onSettingsChange({ offsetXMm: val })}
              />

              <PrecisionSlider
                id="slider-offset-y"
                label="Pangkas Margin Atas (Offset Y)"
                hint="Positif (+) menaikkan konten ke atas agar bagian bawah lebih lega."
                value={settings.offsetYMm}
                min={-25}
                max={45}
                step={0.5}
                unit="mm"
                showSign
                disabled={!hasFile}
                onChange={(val) => onSettingsChange({ offsetYMm: val })}
              />
            </div>

            {/* Header Identitas: Titik Dua Kiri & Kolom Kelas Kanan */}
            <div className="p-5 space-y-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">Header Identitas Siswa</h2>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={!hasFile}
                    onClick={onAutoDetectLayout}
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 disabled:opacity-40 whitespace-nowrap"
                  >
                    <ScanSearch className="w-3.5 h-3.5" />
                    <span>Auto-Deteksi</span>
                  </button>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <button
                    type="button"
                    disabled={!hasFile}
                    onClick={() =>
                      onGuideModeChange(guideMode === 'header-crop' ? 'none' : 'header-crop')
                    }
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 disabled:opacity-40 whitespace-nowrap"
                  >
                    <MoveHorizontal className="w-3.5 h-3.5" />
                    <span>{guideMode === 'header-crop' ? 'Tutup Garis' : 'Garis Bantu'}</span>
                  </button>
                </div>
              </div>

              {/* Sub-blok 1: Titik Dua Kiri */}
              <div className="space-y-3">
                <SectionToggle
                  title="Geser Titik Dua Kiri (: Nama Murid)"
                  description="Dekatkan titik dua & isi identitas kiri ke label tanpa mengubah teks label."
                  checked={settings.fixLeftColon}
                  disabled={!hasFile}
                  accentClass="bg-emerald-600"
                  ariaLabel="Aktifkan geser titik dua kolom identitas kiri"
                  onToggle={() => onSettingsChange({ fixLeftColon: !settings.fixLeftColon })}
                />

                {settings.fixLeftColon && (
                  <div className="space-y-3 pt-1">
                    <PrecisionSlider
                      id="slider-left-colon-shift"
                      label="Geser Titik Dua & Isi Kiri"
                      hint="Negatif (-) mendekatkan ':' ke kiri arah label Nama Murid."
                      value={settings.leftColonShiftXMm}
                      min={-25}
                      max={15}
                      step={0.5}
                      unit="mm"
                      showSign
                      disabled={!hasFile}
                      onChange={(val) => onSettingsChange({ leftColonShiftXMm: val })}
                    />
                    <PrecisionSlider
                      id="slider-left-colon-split"
                      label="Batas Kiri Titik Dua (dari Kiri Asli)"
                      hint="Pas tepat di sebelah kiri tanda ':' agar teks label tetap diam."
                      value={settings.leftColonSplitXMm}
                      min={20}
                      max={Math.max(30, settings.headerSplitXMm - 10)}
                      step={0.5}
                      unit="mm"
                      disabled={!hasFile}
                      onChange={(val) => onSettingsChange({ leftColonSplitXMm: val })}
                    />
                  </div>
                )}
              </div>

              {/* Sub-blok 2: Kolom Kelas Kanan */}
              <div className="space-y-3 pt-4 border-t border-slate-100">
                <SectionToggle
                  title="Geser Kolom Kelas – Tahun Ajaran"
                  description="Geser blok identitas kanan ke kiri tanpa memendekkan garis pemisah."
                  checked={settings.fixRightHeader}
                  disabled={!hasFile}
                  accentClass="bg-blue-700"
                  ariaLabel="Aktifkan geser kolom identitas kanan"
                  onToggle={() => onSettingsChange({ fixRightHeader: !settings.fixRightHeader })}
                />

                {settings.fixRightHeader && (
                  <div className="space-y-3 pt-1">
                    <PrecisionSlider
                      id="slider-header-shift-x"
                      label="Geser Blok Kelas ke Kiri / Kanan"
                      hint="Negatif (-) menggeser Kelas, Fase, Semester, Tahun Ajaran ke kiri."
                      value={settings.headerShiftXMm}
                      min={-40}
                      max={20}
                      step={0.5}
                      unit="mm"
                      showSign
                      disabled={!hasFile}
                      onChange={(val) => onSettingsChange({ headerShiftXMm: val })}
                    />

                    <PrecisionSlider
                      id="slider-header-split-x"
                      label="Batas Kiri Kolom Kelas"
                      hint="Tepat di kiri teks 'Kelas' agar teks kolom kiri tidak ikut tergeser."
                      value={settings.headerSplitXMm}
                      min={Math.max(60, settings.leftColonSplitXMm + 10)}
                      max={maxHeaderSplitMm}
                      step={0.5}
                      unit="mm"
                      disabled={!hasFile}
                      onChange={(val) => onSettingsChange({ headerSplitXMm: val })}
                    />
                  </div>
                )}
              </div>

              {(settings.fixLeftColon || settings.fixRightHeader) && (
                <div className="pt-3 border-t border-slate-100">
                  <PrecisionSlider
                    id="slider-header-bottom"
                    label="Batas Bawah Header (di Atas Garis Pemisah)"
                    hint="Jaga sedikit di atas garis pemisah horizontal agar garis tidak terpotong."
                    value={settings.headerBottomMm}
                    min={20}
                    max={120}
                    step={0.5}
                    unit="mm"
                    disabled={!hasFile}
                    onChange={(val) => onSettingsChange({ headerBottomMm: val })}
                  />
                </div>
              )}
            </div>

            {/* Footer Halaman */}
            <div className="p-5 space-y-4">
              <SectionToggle
                title="Geser &amp; Rapikan Footer"
                description="Atur posisi vertikal, panjang garis, dan posisi kiri/kanan footer di semua halaman."
                checked={settings.fixFooter}
                disabled={!hasFile}
                accentClass="bg-violet-700"
                ariaLabel="Aktifkan pengaturan footer halaman"
                onToggle={() => onSettingsChange({ fixFooter: !settings.fixFooter })}
              />

              {settings.fixFooter && (
                <div className="space-y-3.5 pt-1">
                  <PrecisionSlider
                    id="slider-footer-shift-y"
                    label="Geser Vertikal Footer (Naik / Turun)"
                    hint="Negatif (-) menurunkan footer ke tepi bawah kertas, positif (+) menaikkan."
                    value={settings.footerShiftYMm}
                    min={-55}
                    max={30}
                    step={0.5}
                    unit="mm"
                    showSign
                    disabled={!hasFile}
                    onChange={(val) => onSettingsChange({ footerShiftYMm: val })}
                  />

                  <PrecisionSlider
                    id="slider-footer-scale-x"
                    label="Panjang / Lebar Garis Footer"
                    hint="Kecilkan (< 100%) agar ujung kanan garis & teks Halaman sejajar tepi tabel."
                    value={settings.footerScaleXPercent}
                    min={75}
                    max={110}
                    step={0.5}
                    unit="%"
                    disabled={!hasFile}
                    onChange={(val) => onSettingsChange({ footerScaleXPercent: val })}
                  />

                  <PrecisionSlider
                    id="slider-footer-shift-x"
                    label="Geser Kiri / Kanan Footer"
                    hint="Negatif (-) geser ke kiri, positif (+) geser ke kanan."
                    value={settings.footerShiftXMm}
                    min={-25}
                    max={25}
                    step={0.5}
                    unit="mm"
                    showSign
                    disabled={!hasFile}
                    onChange={(val) => onSettingsChange({ footerShiftXMm: val })}
                  />

                  <PrecisionSlider
                    id="slider-footer-height"
                    label="Tinggi Area Footer (dari Bawah Asli)"
                    hint="Mencakup garis tipis footer tanpa mengenai kotak di atasnya."
                    value={settings.footerHeightMm}
                    min={8}
                    max={60}
                    step={0.5}
                    unit="mm"
                    disabled={!hasFile}
                    onChange={(val) => onSettingsChange({ footerHeightMm: val })}
                  />

                  <button
                    type="button"
                    disabled={!hasFile}
                    onClick={() =>
                      onGuideModeChange(guideMode === 'footer-guide' ? 'none' : 'footer-guide')
                    }
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-violet-700 hover:text-violet-800 disabled:opacity-40"
                  >
                    <MoveVertical className="w-3.5 h-3.5" />
                    <span>
                      {guideMode === 'footer-guide'
                        ? 'Tutup Area Footer & Lihat Hasil'
                        : 'Cek Area Footer pada Hal. 1 Asli'}
                    </span>
                  </button>
                </div>
              )}
            </div>
          </>
        )}

        {/* ================= TAB 3: HALAMAN & BLOK TANDA TANGAN ================= */}
        {activeTab === 'halaman' && (
          <>
            {/* Pindah Baris Nyangkut Bawah Hal. 1 → Hal. 2 */}
            {hasMultiPage && (
              <div className="p-5 space-y-3.5">
                <SectionToggle
                  title="Baris Nyangkut (Hal. 1 → Hal. 2)"
                  description="Pindahkan judul seperti Mata Pelajaran Kejuruan yang tertinggal sendiri di bawah Hal. 1 ke atas tabel Hal. 2."
                  checked={settings.moveP1BottomToP2}
                  disabled={!hasMultiPage}
                  accentClass="bg-rose-600"
                  ariaLabel="Aktifkan pindah baris bawah Hal. 1 ke Hal. 2"
                  onToggle={() => {
                    const next = !settings.moveP1BottomToP2;
                    onSettingsChange({ moveP1BottomToP2: next });
                    if (
                      !next &&
                      (guideMode === 'p1-orphan-cut' || guideMode === 'p2-orphan-insert')
                    ) {
                      onGuideModeChange('none');
                    }
                  }}
                />

                {detectedP1OrphanLabel && !settings.moveP1BottomToP2 && (
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-rose-50 border border-rose-200 px-3 py-2.5 text-xs text-rose-900">
                    <span className="leading-snug">
                      Terdeteksi <strong>&ldquo;{detectedP1OrphanLabel}&rdquo;</strong> di paling
                      bawah Hal. 1.
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onSettingsChange({ moveP1BottomToP2: true });
                        onNavigateToPage(1);
                      }}
                      className="px-2.5 py-1.5 rounded-md bg-rose-700 text-white text-[11px] font-medium hover:bg-rose-800 whitespace-nowrap shrink-0 transition-colors"
                    >
                      Pindahkan
                    </button>
                  </div>
                )}

                {settings.moveP1BottomToP2 && (
                  <div className="space-y-3.5 pt-1">
                    <PrecisionSlider
                      id="slider-p1-move-top"
                      label="Batas Atas Baris (dari Atas Hal. 1)"
                      hint="Tepat di bawah garis penutup baris terakhir (mis. Matematika)."
                      value={settings.p1MoveTopMm}
                      min={80}
                      max={Math.max(120, Math.floor((sourceInfo?.firstPageHeightMm ?? 297) - 12))}
                      step={0.5}
                      unit="mm"
                      disabled={!hasFile}
                      onChange={(val) =>
                        onSettingsChange({
                          p1MoveTopMm: Math.min(val, settings.p1MoveBottomMm - 2),
                        })
                      }
                    />

                    <PrecisionSlider
                      id="slider-p1-move-bottom"
                      label="Batas Bawah Baris (dari Atas Hal. 1)"
                      hint="Tepat di bawah garis kotak judul yang dipindahkan."
                      value={settings.p1MoveBottomMm}
                      min={85}
                      max={Math.max(125, Math.floor((sourceInfo?.firstPageHeightMm ?? 297) - 8))}
                      step={0.5}
                      unit="mm"
                      disabled={!hasFile}
                      onChange={(val) =>
                        onSettingsChange({
                          p1MoveBottomMm: Math.max(val, settings.p1MoveTopMm + 2),
                        })
                      }
                    />

                    <PrecisionSlider
                      id="slider-p2-insert"
                      label="Posisi Sisip di Hal. 2 (dari Atas)"
                      hint="Isi tabel di bawah garis ini otomatis bergeser turun."
                      value={settings.p1InsertOnP2FromTopMm}
                      min={20}
                      max={150}
                      step={0.5}
                      unit="mm"
                      disabled={!hasFile}
                      onChange={(val) => {
                        onSettingsChange({ p1InsertOnP2FromTopMm: val });
                        if (guideMode !== 'none') onGuideModeChange('none');
                        onNavigateToPage(2);
                      }}
                    />

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onGuideModeChange(
                            guideMode === 'p1-orphan-cut' ? 'none' : 'p1-orphan-cut'
                          )
                        }
                        className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                          guideMode === 'p1-orphan-cut'
                            ? 'bg-rose-50 border-rose-300 text-rose-800'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <SplitSquareVertical className="w-3.5 h-3.5" />
                        <span>Pilih di Hal. 1</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onGuideModeChange(
                            guideMode === 'p2-orphan-insert' ? 'none' : 'p2-orphan-insert'
                          )
                        }
                        className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                          guideMode === 'p2-orphan-insert'
                            ? 'bg-indigo-50 border-indigo-300 text-indigo-800'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <MoveVertical className="w-3.5 h-3.5" />
                        <span>Sisip di Hal. 2</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Pengaturan Halaman Terakhir */}
            <div className="p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Halaman Terakhir</h2>
                <p className="mt-0.5 text-xs text-slate-500 leading-snug">
                  Gabungkan tanda tangan ke halaman sebelumnya, atau pindahkan blok bawah
                  (Ketidakhadiran / Tanggapan) agar seimbang.
                </p>
              </div>

              {hasFile && !hasMultiPage ? (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  Dokumen ini hanya memiliki 1 halaman.
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                    {(
                      [
                        { key: 'stitch', label: 'Gabung Hal.' },
                        { key: 'rebalance', label: 'Pindah Blok' },
                        { key: 'none', label: 'Asli' },
                      ] as { key: LastPageMode; label: string }[]
                    ).map((item) => {
                      const active = settings.lastPageMode === item.key;
                      return (
                        <button
                          key={item.key}
                          type="button"
                          disabled={!hasMultiPage}
                          onClick={() => {
                            onSettingsChange({ lastPageMode: item.key });
                            onGuideModeChange('none');
                          }}
                          className={`px-2 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-40 ${
                            active
                              ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-900/5'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Mode A: Smart Stitch */}
                  {settings.lastPageMode === 'stitch' && hasMultiPage && (
                    <div className="space-y-3.5 pt-1">
                      <PrecisionSlider
                        id="slider-crop-top"
                        label="Batas Potong Atas Hal. Terakhir"
                        hint="Buang header identitas berulang pada halaman terakhir."
                        value={settings.cropTopMm}
                        min={0}
                        max={maxCropMm}
                        step={1}
                        unit="mm"
                        variant="crop"
                        disabled={!hasFile}
                        onChange={(val) => onSettingsChange({ cropTopMm: val })}
                      />

                      <PrecisionSlider
                        id="slider-crop-bottom"
                        label="Potong Bawah (Buang Footer Hal. N)"
                        hint="Membuang teks Halaman : N agar tidak bertumpuk di halaman gabungan."
                        value={settings.cropBottomMm}
                        min={0}
                        max={70}
                        step={0.5}
                        unit="mm"
                        variant="crop"
                        disabled={!hasFile}
                        onChange={(val) => onSettingsChange({ cropBottomMm: val })}
                      />

                      <button
                        type="button"
                        onClick={() =>
                          onGuideModeChange(guideMode === 'stitch-crop' ? 'none' : 'stitch-crop')
                        }
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 hover:text-red-800"
                      >
                        <Scissors className="w-3.5 h-3.5" />
                        <span>
                          {guideMode === 'stitch-crop'
                            ? 'Tutup Garis Potong & Lihat Hasil'
                            : 'Atur Garis Potong pada Hal. Terakhir Asli'}
                        </span>
                      </button>

                      <PrecisionSlider
                        id="slider-stitch-y"
                        label={`Posisi Vertikal Tempelan di Hal. ${Math.max(1, (sourceInfo?.pageCount ?? 2) - 1)}`}
                        hint="Geser kanan = naik lebih tinggi, geser kiri = turun ke bawah."
                        value={settings.stitchYMm}
                        min={25}
                        max={maxStitchYMm}
                        step={1}
                        unit="mm"
                        disabled={!hasFile}
                        onChange={(val) => {
                          onSettingsChange({ stitchYMm: val });
                          if (guideMode !== 'none') onGuideModeChange('none');
                          onFocusLastOutputPage();
                        }}
                      />
                    </div>
                  )}

                  {/* Mode B: Rebalance (Pindah Blok) */}
                  {settings.lastPageMode === 'rebalance' && hasMultiPage && (
                    <div className="space-y-3.5 pt-1">
                      <div className="space-y-1.5">
                        <span className="block text-xs font-medium text-slate-800">
                          Patokan Awal Blok (Otomatis Tiap Ganti PDF)
                        </span>
                        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                          {(
                            [
                              { key: 'ketidakhadiran', label: 'Ketidakhadiran' },
                              { key: 'tanggapan', label: 'Tanggapan' },
                              { key: 'manual', label: 'Manual' },
                            ] as { key: RebalanceAutoAnchor; label: string }[]
                          ).map((opt) => {
                            const active = settings.rebalanceAutoAnchor === opt.key;
                            return (
                              <button
                                key={opt.key}
                                type="button"
                                disabled={!hasFile}
                                onClick={() => {
                                  onSelectRebalanceAnchor(opt.key);
                                  if (guideMode !== 'none') onGuideModeChange('none');
                                  onFocusLastOutputPage();
                                }}
                                className={`px-1.5 py-1.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap disabled:opacity-40 ${
                                  active
                                    ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-900/5'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <PrecisionSlider
                        id="slider-rebalance-cut"
                        label={`Batas Atas Blok (dari Atas Hal. ${Math.max(1, (sourceInfo?.pageCount ?? 2) - 1)})`}
                        value={settings.rebalanceCutFromTopMm}
                        min={40}
                        max={maxRebalanceCutMm}
                        step={0.5}
                        unit="mm"
                        disabled={!hasFile}
                        onChange={(val) =>
                          onSettingsChange({
                            rebalanceCutFromTopMm: val,
                            rebalanceAutoAnchor: 'manual',
                          })
                        }
                      />

                      <PrecisionSlider
                        id="slider-rebalance-bottom"
                        label={`Batas Bawah Blok (dari Bawah Hal. ${Math.max(1, (sourceInfo?.pageCount ?? 2) - 1)})`}
                        hint="Turunkan 1–4 mm bila garis penutup bawah kotak Tanggapan terpotong."
                        value={settings.rebalanceBottomMm}
                        min={2}
                        max={80}
                        step={0.5}
                        unit="mm"
                        disabled={!hasFile}
                        onChange={(val) => {
                          onSettingsChange({ rebalanceBottomMm: val });
                          if (guideMode !== 'none') onGuideModeChange('none');
                          onFocusLastOutputPage();
                        }}
                      />

                      <button
                        type="button"
                        onClick={() =>
                          onGuideModeChange(
                            guideMode === 'rebalance-cut' ? 'none' : 'rebalance-cut'
                          )
                        }
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800 hover:text-amber-900"
                      >
                        <SplitSquareVertical className="w-3.5 h-3.5" />
                        <span>
                          {guideMode === 'rebalance-cut'
                            ? 'Tutup Garis Bantu & Lihat Hasil'
                            : `Atur Batas Blok di Hal. ${Math.max(1, (sourceInfo?.pageCount ?? 2) - 1)} Asli`}
                        </span>
                      </button>

                      <PrecisionSlider
                        id="slider-rebalance-gap"
                        label="Jarak Blok Tanda Tangan (Mulai Tanggal)"
                        hint="Menggeser seluruh blok TTD turun (+) atau naik (-) di bawah kotak Tanggapan."
                        value={settings.rebalanceGapMm}
                        min={-40}
                        max={80}
                        step={0.5}
                        unit="mm"
                        showSign
                        disabled={!hasFile}
                        onChange={(val) => {
                          onSettingsChange({ rebalanceGapMm: val });
                          if (guideMode !== 'none') onGuideModeChange('none');
                          onFocusLastOutputPage();
                        }}
                      />

                      <PrecisionSlider
                        id="slider-rebalance-header-cut"
                        label="Batas Bawah Header Hal. Terakhir"
                        hint="Tepat di bawah garis pemisah header Hal. Terakhir tempat blok pindahan masuk."
                        value={settings.cropTopMm}
                        min={20}
                        max={120}
                        step={0.5}
                        unit="mm"
                        disabled={!hasFile}
                        onChange={(val) => {
                          onSettingsChange({ cropTopMm: val });
                          if (guideMode !== 'none') onGuideModeChange('none');
                          onFocusLastOutputPage();
                        }}
                      />
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Jarak Blok Khusus Tanda Tangan */}
            {hasFile && (
              <div className="p-5 space-y-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      Jarak Blok Khusus Tanda Tangan
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500 leading-snug">
                      Atur ruang TTD Orang Tua / Wali Kelas dan posisi blok Kepala Sekolah.
                    </p>
                  </div>
                </div>

                {settings.lastPageMode === 'none' && (
                  <PrecisionSlider
                    id="slider-sig-top-shift"
                    label="Geser Blok Tanda Tangan (Mulai Tanggal)"
                    hint="Positif (+) menurunkan seluruh blok TTD, negatif (-) menaikkan."
                    value={settings.sigTopShiftMm}
                    min={-35}
                    max={80}
                    step={0.5}
                    unit="mm"
                    showSign
                    disabled={!hasFile}
                    onChange={(val) => {
                      onSettingsChange({ sigTopShiftMm: val });
                      if (guideMode !== 'none') onGuideModeChange('none');
                      onFocusLastOutputPage();
                    }}
                  />
                )}

                <PrecisionSlider
                  id="slider-sig-row1-gap"
                  label="Ruang TTD (Orang Tua & Wali Kelas)"
                  hint="Positif (+) melebarkan ruang tanda tangan antara jabatan dan nama."
                  value={settings.sigRow1GapMm}
                  min={-15}
                  max={40}
                  step={0.5}
                  unit="mm"
                  showSign
                  disabled={!hasFile}
                  onChange={(val) => {
                    onSettingsChange({ sigRow1GapMm: val });
                    if (guideMode !== 'none') onGuideModeChange('none');
                    onFocusLastOutputPage();
                  }}
                />

                <PrecisionSlider
                  id="slider-sig-principal-gap"
                  label="Jarak ke Blok Kepala Sekolah"
                  hint="Positif (+) menurunkan seluruh blok Kepala Sekolah ke bawah."
                  value={settings.sigPrincipalGapMm}
                  min={-15}
                  max={50}
                  step={0.5}
                  unit="mm"
                  showSign
                  disabled={!hasFile}
                  onChange={(val) => {
                    onSettingsChange({ sigPrincipalGapMm: val });
                    if (guideMode !== 'none') onGuideModeChange('none');
                    onFocusLastOutputPage();
                  }}
                />

                <PrecisionSlider
                  id="slider-sig-principal-sign-gap"
                  label="Ruang TTD Kepala Sekolah"
                  hint="Positif (+) melebarkan jarak antara tulisan Kepala Sekolah dan nama/NIP-nya."
                  value={settings.sigPrincipalSignGapMm}
                  min={-15}
                  max={40}
                  step={0.5}
                  unit="mm"
                  showSign
                  disabled={!hasFile}
                  onChange={(val) => {
                    onSettingsChange({ sigPrincipalSignGapMm: val });
                    if (guideMode !== 'none') onGuideModeChange('none');
                    onFocusLastOutputPage();
                  }}
                />

                <button
                  type="button"
                  onClick={() =>
                    onGuideModeChange(
                      guideMode === 'signature-guide' ? 'none' : 'signature-guide'
                    )
                  }
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-700 hover:text-cyan-800"
                >
                  <MoveVertical className="w-3.5 h-3.5" />
                  <span>
                    {guideMode === 'signature-guide'
                      ? 'Tutup Garis Batas TTD & Lihat Hasil'
                      : 'Cek & Geser Garis Batas Blok TTD'}
                  </span>
                </button>
              </div>
            )}
          </>
        )}

        {/* ================= TAB 4: SISIPKAN TANDA TANGAN / GAMBAR ================= */}
        {activeTab === 'ttd' && (
          <div className="p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Tanda Tangan &amp; Stempel Digital
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 leading-snug">
                Sisipkan PNG transparan atau JPG langsung ke PDF vektor, lalu seret posisinya di
                pratinjau.
              </p>
            </div>

            <button
              type="button"
              disabled={!hasFile}
              onClick={() => imageInputRef.current?.click()}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 text-xs font-medium text-slate-800 hover:border-blue-500 hover:bg-blue-50/40 hover:text-blue-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <ImagePlus className="w-4 h-4" />
              <span>Tambah Gambar TTD / Stempel (PNG, JPG)</span>
            </button>

            {imageOverlays.length > 0 ? (
              <div className="divide-y divide-slate-100 border-y border-slate-100">
                {imageOverlays.map((ov) => {
                  const isSelected = ov.id === selectedImageId;
                  return (
                    <div
                      key={ov.id}
                      onClick={() => {
                        onSelectImage(ov.id);
                        if (guideMode !== 'none') onGuideModeChange('none');
                        if (ov.pageTarget !== 'all') {
                          onNavigateToPage(ov.pageTarget);
                        }
                      }}
                      className={`flex items-center gap-2.5 py-2.5 px-2 -mx-2 rounded-lg cursor-pointer transition-colors ${
                        isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="w-10 h-10 rounded-md border border-slate-200 bg-white flex items-center justify-center overflow-hidden shrink-0">
                        <img
                          src={ov.previewUrl}
                          alt={ov.name}
                          className="max-w-full max-h-full object-contain"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-xs truncate ${
                            isSelected
                              ? 'font-semibold text-blue-900'
                              : 'font-medium text-slate-900'
                          }`}
                          title={ov.name}
                        >
                          {ov.name}
                        </p>
                        <p className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500">
                          {ov.pageTarget === 'all' ? 'Semua hal' : `Hal. ${ov.pageTarget}`} ·{' '}
                          {ov.widthMm.toFixed(0)} mm · {Math.round(ov.opacity * 100)}%
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label={`Hapus ${ov.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveImageOverlay(ov.id);
                        }}
                        className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-slate-500 leading-relaxed">
                {hasFile
                  ? 'Belum ada gambar terpasang. Gambar yang Anda tambahkan juga bisa disimpan bersama preset untuk dipakai otomatis di rapor siswa lain.'
                  : 'Unggah file PDF e-Rapor terlebih dahulu di tab Dokumen untuk menyisipkan tanda tangan.'}
              </p>
            )}

            {selectedOverlay && (
              <div className="space-y-3.5 pt-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="select-overlay-page"
                    className="text-xs font-medium text-slate-800 whitespace-nowrap"
                  >
                    Tampilkan di Halaman
                  </label>
                  <select
                    id="select-overlay-page"
                    value={selectedOverlay.pageTarget}
                    onChange={(e) => {
                      const val = e.target.value;
                      const nextTarget = val === 'all' ? 'all' : parseInt(val, 10);
                      onUpdateImageOverlay(selectedOverlay.id, { pageTarget: nextTarget });
                      if (nextTarget !== 'all') {
                        onNavigateToPage(nextTarget);
                      }
                    }}
                    className="text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {Array.from({ length: Math.max(1, outputPageCount) }, (_, idx) => {
                      const pageNum = idx + 1;
                      return (
                        <option key={pageNum} value={pageNum}>
                          Halaman {pageNum}
                        </option>
                      );
                    })}
                    <option value="all">Semua Halaman</option>
                  </select>
                </div>

                <PrecisionSlider
                  id="slider-img-width"
                  label="Ukuran / Lebar Gambar"
                  value={selectedOverlay.widthMm}
                  min={10}
                  max={Math.min(140, paperSpec.widthMm - 10)}
                  step={0.5}
                  unit="mm"
                  onChange={(val) => onUpdateImageOverlay(selectedOverlay.id, { widthMm: val })}
                />

                <PrecisionSlider
                  id="slider-img-x"
                  label="Posisi Horizontal (X dari Kiri)"
                  value={selectedOverlay.xMm}
                  min={0}
                  max={Math.max(10, paperSpec.widthMm - 10)}
                  step={0.5}
                  unit="mm"
                  onChange={(val) => onUpdateImageOverlay(selectedOverlay.id, { xMm: val })}
                />

                <PrecisionSlider
                  id="slider-img-y"
                  label="Posisi Vertikal (Y dari Atas)"
                  value={selectedOverlay.yMm}
                  min={0}
                  max={Math.max(10, paperSpec.heightMm - 10)}
                  step={0.5}
                  unit="mm"
                  onChange={(val) => onUpdateImageOverlay(selectedOverlay.id, { yMm: val })}
                />

                <PrecisionSlider
                  id="slider-img-opacity"
                  label="Opasitas / Transparansi"
                  value={Math.round(selectedOverlay.opacity * 100)}
                  min={15}
                  max={100}
                  step={5}
                  unit="%"
                  onChange={(val) =>
                    onUpdateImageOverlay(selectedOverlay.id, { opacity: val / 100 })
                  }
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer Aksi Tetap di Bagian Bawah Studio Inspector */}
      <div className="p-4 bg-slate-50 border-t border-slate-200 space-y-2.5 shrink-0">
        {/* Notifikasi Selalu Terlihat (Error / Print Feedback / Status) */}
        {activeNotice && (
          <div
            role={activeNotice.kind === 'error' || activeNotice.kind === 'warning' ? 'alert' : 'status'}
            className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-[11px] leading-snug ${
              activeNotice.kind === 'error'
                ? 'bg-red-50 border-red-200 text-red-900'
                : activeNotice.kind === 'warning'
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
            }`}
          >
            {activeNotice.kind === 'error' || activeNotice.kind === 'warning' ? (
              <AlertCircle
                className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                  activeNotice.kind === 'error' ? 'text-red-600' : 'text-amber-700'
                }`}
              />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
            )}
            <span className="flex-1 min-w-0">{activeNotice.text}</span>
            <button
              type="button"
              aria-label="Tutup pemberitahuan"
              onClick={onDismissNotification}
              className="p-0.5 rounded opacity-60 hover:opacity-100 shrink-0"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        {/* Baris Info Output + Undo / Redo / Reset */}
        <div className="flex items-center justify-between gap-2 px-0.5">
          {hasFile ? (
            <span
              className="text-[11px] text-slate-600 truncate min-w-0"
              title={buildOutputFileName(fileName ?? '')}
            >
              <strong className="font-mono font-medium text-slate-800">
                {buildOutputFileName(fileName ?? '')}
              </strong>{' '}
              · {outputPageCount} hal
            </span>
          ) : (
            <span className="text-[11px] text-slate-500">Siap memproses PDF vektor</span>
          )}

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              title="Batalkan perubahan terakhir (Ctrl+Z)"
              aria-label="Batalkan perubahan terakhir"
              className="p-1.5 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              title="Ulangi perubahan (Ctrl+Y)"
              aria-label="Ulangi perubahan"
              className="p-1.5 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onResetDefault}
              disabled={!hasFile}
              title="Kembalikan pengaturan tata letak ke standar awal"
              aria-label="Reset Default"
              className="p-1.5 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Tombol Utama: Unduh PDF Siap Cetak */}
        <button
          type="button"
          onClick={onDownloadPdf}
          disabled={!hasFile || isProcessing}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
        >
          <Download className="w-4 h-4" />
          <span>Unduh PDF Siap Cetak</span>
        </button>

        {/* Baris Sekunder: Cetak Langsung + Navigasi Cepat Antrean */}
        <div className={`grid gap-2 ${hasNextInQueue ? 'grid-cols-2' : 'grid-cols-1'}`}>
          <button
            type="button"
            onClick={onPrintDirect}
            disabled={!hasFile || isProcessing || isPrinting}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-800 text-xs font-medium hover:bg-slate-100 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
          >
            {isPrinting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Menyiapkan...</span>
              </>
            ) : (
              <>
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak Langsung</span>
              </>
            )}
          </button>

          {hasNextInQueue && (
            <button
              type="button"
              onClick={() => onStepQueue(1)}
              disabled={isProcessing}
              className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-white border border-blue-200 text-blue-800 text-xs font-medium hover:bg-blue-50 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              <span>Siswa Berikutnya</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </aside>
  );
};
