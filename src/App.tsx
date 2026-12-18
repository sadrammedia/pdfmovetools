/**
 * RaporLayout Fixer — Aplikasi Web Lokal (100% Client-Side)
 * Merapikan tata letak PDF e-Rapor secara lossless vektor sebelum dicetak,
 * lengkap dengan antrean banyak siswa (batch merge 1 PDF), preset lokal,
 * perbandingan Sebelum/Sesudah, dan Undo/Redo.
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { Download } from 'lucide-react';
import {
  DEFAULT_LAYOUT_SETTINGS,
  PAPER_SPECS,
  buildOutputFileName,
  inspectSourcePdf,
  mergePdfDocuments,
  processRaporPdf,
  type ImageOverlay,
  type LayoutSettings,
  type RebalanceAutoAnchor,
  type SourcePdfInfo,
} from './lib/pdfEngine';
import {
  detectDocumentLayoutHints,
  loadPdfForPreview,
  type DetectedDocumentLayoutHints,
  type LoadedPdfProxy,
} from './lib/pdfPreview';
import { createImageOverlayFromFile } from './lib/imageLoader';
import {
  createPresetId,
  deserializeOverlays,
  downloadPresetJson,
  loadActivePresetId,
  loadKeepSettingsPref,
  loadPresetsFromStorage,
  parseImportedPresetJson,
  saveActivePresetId,
  saveKeepSettingsPref,
  savePresetsToStorage,
  serializeOverlays,
  type LayoutPreset,
} from './lib/presetStore';
import { generateSampleERaporPdf } from './lib/sampleRapor';
import { printProcessedRapor } from './lib/printHelper';
import {
  ControlPanel,
  type BatchQueueItem,
  type InspectorTab,
} from './components/ControlPanel';
import { PreviewCanvas, type PreviewGuideMode } from './components/PreviewCanvas';

const MAX_HISTORY_STEPS = 35;

function createQueueId(): string {
  return `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function triggerPdfDownload(bytes: Uint8Array, fileName: string) {
  const blob = new Blob([bytes.slice().buffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/**
 * Menyesuaikan batas struktural yang bergantung pada tinggi margin masing-masing PDF
 * (batas bawah header, batas potong atas Hal. Terakhir, garis pemisah TTD, patokan blok pindah)
 * tanpa mengubah nilai geser / jarak / skala pilihan pengguna.
 * Mencegah preset dari PDF bermargin atas besar memotong judul tabel ("Mata Pelajaran / Capaian Kompetensi")
 * atau mengunci garis batas TTD pada PDF bermargin atas rapat.
 */
function adaptSettingsToDetectedHints(
  base: LayoutSettings,
  hints: DetectedDocumentLayoutHints,
  pageCount: number,
  lastPageHeightMm: number
): LayoutSettings {
  const next: LayoutSettings = { ...base };

  if (hints.headerBottomMm !== undefined) {
    if (Math.abs(next.headerBottomMm - hints.headerBottomMm) > 2.5) {
      next.headerBottomMm = hints.headerBottomMm;
    }
    const expectedCropTop = Math.min(
      Math.round((hints.headerBottomMm + 4.5) * 2) / 2,
      Math.floor(lastPageHeightMm * 0.45)
    );
    if (
      next.cropTopMm > hints.headerBottomMm + 14 ||
      next.cropTopMm < hints.headerBottomMm + 1
    ) {
      next.cropTopMm = expectedCropTop;
    }
  }

  if (hints.sigRow1SplitMm !== undefined) {
    next.sigRow1SplitMm = hints.sigRow1SplitMm;
  }
  if (hints.sigPrincipalSplitMm !== undefined) {
    next.sigPrincipalSplitMm = hints.sigPrincipalSplitMm;
  }
  if (hints.sigPrincipalSignSplitMm !== undefined) {
    next.sigPrincipalSignSplitMm = hints.sigPrincipalSignSplitMm;
  }

  if (pageCount < 2) {
    next.lastPageMode = 'none';
    next.moveP1BottomToP2 = false;
  } else {
    if (next.lastPageMode === 'rebalance' && next.rebalanceAutoAnchor !== 'manual') {
      const snappedCut =
        next.rebalanceAutoAnchor === 'ketidakhadiran'
          ? hints.ketidakhadiranTopMm ?? hints.tanggapanTopMm
          : hints.tanggapanTopMm ?? hints.ketidakhadiranTopMm;
      if (snappedCut !== undefined) {
        next.rebalanceCutFromTopMm = snappedCut;
      }
    }
    next.moveP1BottomToP2 = Boolean(hints.hasP1OrphanRow && base.moveP1BottomToP2);
    if (hints.p1MoveTopMm !== undefined) next.p1MoveTopMm = hints.p1MoveTopMm;
    if (hints.p1MoveBottomMm !== undefined) next.p1MoveBottomMm = hints.p1MoveBottomMm;
    if (hints.p1InsertOnP2FromTopMm !== undefined) {
      next.p1InsertOnP2FromTopMm = hints.p1InsertOnP2FromTopMm;
    }
  }

  return next;
}

export default function App() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Tab Studio Inspector aktif
  const [activeTab, setActiveTab] = useState<InspectorTab>('dokumen');

  // Antrean banyak file PDF siswa (batch queue)
  const [queue, setQueue] = useState<BatchQueueItem[]>([]);
  const [activeQueueId, setActiveQueueId] = useState<string | null>(null);
  const [batchMergeProgress, setBatchMergeProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);

  // State file sumber aktif (utuh, tidak pernah diubah)
  const [sourceBytes, setSourceBytes] = useState<Uint8Array | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileSizeBytes, setFileSizeBytes] = useState<number>(0);
  const [sourceInfo, setSourceInfo] = useState<SourcePdfInfo | null>(null);
  const [sourceProxy, setSourceProxy] = useState<LoadedPdfProxy | null>(null);

  // State hasil olahan pdf-lib (lossless vector)
  const [outputBytes, setOutputBytes] = useState<Uint8Array | null>(null);
  const [outputPageCount, setOutputPageCount] = useState<number>(0);
  const [outputProxy, setOutputProxy] = useState<LoadedPdfProxy | null>(null);

  // State Preset & Pengaturan Tersimpan (100% lokal di browser)
  const [presets, setPresets] = useState<LayoutPreset[]>(() => loadPresetsFromStorage());
  const [activePresetId, setActivePresetId] = useState<string | null>(() => loadActivePresetId());
  const [keepSettingsOnNextPdf, setKeepSettingsOnNextPdf] = useState<boolean>(() =>
    loadKeepSettingsPref()
  );
  const hasCustomOrLoadedSettingsRef = useRef<boolean>(false);

  // State pengaturan interaktif & gambar tanda tangan
  const [settings, setSettings] = useState<LayoutSettings>(() => {
    const savedPresets = loadPresetsFromStorage();
    const savedActiveId = loadActivePresetId();
    const active = savedPresets.find((p) => p.id === savedActiveId);
    if (active) {
      hasCustomOrLoadedSettingsRef.current = true;
      return active.settings;
    }
    return DEFAULT_LAYOUT_SETTINGS;
  });

  // Riwayat Undo / Redo untuk pengaturan tata letak
  const [undoStack, setUndoStack] = useState<LayoutSettings[]>([]);
  const [redoStack, setRedoStack] = useState<LayoutSettings[]>([]);
  const lastEditTimestampRef = useRef<number>(0);

  const [imageOverlays, setImageOverlays] = useState<ImageOverlay[]>(() => {
    const savedPresets = loadPresetsFromStorage();
    const savedActiveId = loadActivePresetId();
    const active = savedPresets.find((p) => p.id === savedActiveId);
    if (active && active.includeImages && active.images && active.images.length > 0) {
      try {
        return deserializeOverlays(active.images);
      } catch {
        return [];
      }
    }
    return [];
  });

  const [selectedImageId, setSelectedImageId] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [guideMode, setGuideMode] = useState<PreviewGuideMode>('none');

  // State feedback UI
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [isPrinting, setIsPrinting] = useState<boolean>(false);
  const [printFeedback, setPrintFeedback] = useState<{
    kind: 'info' | 'warning';
    text: string;
  } | null>(null);
  const [detectedP1OrphanLabel, setDetectedP1OrphanLabel] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Refs sinkron untuk callback & cleanup aman
  const processJobIdRef = useRef<number>(0);
  const sourceProxyRef = useRef<LoadedPdfProxy | null>(null);
  const outputProxyRef = useRef<LoadedPdfProxy | null>(null);
  const overlaysRef = useRef<ImageOverlay[]>(imageOverlays);
  overlaysRef.current = imageOverlays;
  const keepSettingsRef = useRef<boolean>(keepSettingsOnNextPdf);
  keepSettingsRef.current = keepSettingsOnNextPdf;
  const settingsRef = useRef<LayoutSettings>(settings);
  settingsRef.current = settings;
  const queueRef = useRef<BatchQueueItem[]>(queue);
  queueRef.current = queue;
  const activeQueueIdRef = useRef<string | null>(activeQueueId);
  activeQueueIdRef.current = activeQueueId;
  const sourceInfoRef = useRef<SourcePdfInfo | null>(sourceInfo);
  sourceInfoRef.current = sourceInfo;
  const dirtyActiveItemRef = useRef<boolean>(false);

  useEffect(() => {
    return () => {
      sourceProxyRef.current?.destroy();
      outputProxyRef.current?.destroy();
      overlaysRef.current.forEach((ov) => URL.revokeObjectURL(ov.previewUrl));
    };
  }, []);

  /**
   * Catat checkpoint sebelum mengubah settings.
   * Jika perubahan terjadi sangat cepat (< 450ms, misal saat menggeser slider),
   * digabung menjadi 1 langkah Undo agar nyaman saat Ctrl+Z.
   */
  const pushUndoSnapshot = useCallback((snapshot: LayoutSettings, forceNewCheckpoint = false) => {
    const now = Date.now();
    const shouldPush = forceNewCheckpoint || now - lastEditTimestampRef.current > 450;
    lastEditTimestampRef.current = now;

    if (shouldPush) {
      setUndoStack((prev) => [...prev.slice(-(MAX_HISTORY_STEPS - 1)), { ...snapshot }]);
    }
    setRedoStack([]);
  }, []);

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const previousSettings = prev[prev.length - 1];
      setRedoStack((rPrev) => [...rPrev.slice(-(MAX_HISTORY_STEPS - 1)), { ...settingsRef.current }]);
      setSettings(previousSettings);
      lastEditTimestampRef.current = 0;
      setStatusMessage('Pengaturan dikembalikan ke langkah sebelumnya.');
      return prev.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const nextSettings = prev[prev.length - 1];
      setUndoStack((uPrev) => [...uPrev.slice(-(MAX_HISTORY_STEPS - 1)), { ...settingsRef.current }]);
      setSettings(nextSettings);
      lastEditTimestampRef.current = 0;
      setStatusMessage('Pengaturan diulangi.');
      return prev.slice(0, -1);
    });
  }, []);

  // Pintasan keyboard global: Ctrl+Z / Ctrl+Y / Panah halaman
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName ?? '';
      const isTextInput =
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        (tag === 'INPUT' &&
          !['range', 'checkbox', 'radio', 'button'].includes(
            (target as HTMLInputElement).type || ''
          ));

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (!isTextInput) {
          e.preventDefault();
          handleUndo();
        }
        return;
      }

      if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))
      ) {
        if (!isTextInput) {
          e.preventDefault();
          handleRedo();
        }
        return;
      }

      if (!isTextInput && tag !== 'INPUT' && outputPageCount > 1 && guideMode === 'none') {
        if (e.key === 'ArrowLeft') {
          setCurrentPage((p) => Math.max(1, p - 1));
        } else if (e.key === 'ArrowRight') {
          setCurrentPage((p) => Math.min(outputPageCount, p + 1));
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleUndo, handleRedo, outputPageCount, guideMode]);

  /**
   * Memuat byte PDF baru ke kanvas & menjalankan deteksi koordinat otomatis.
   */
  const loadPdfBytes = useCallback(
    async (
      rawBytes: Uint8Array,
      name: string,
      savedItemSettings?: LayoutSettings
    ) => {
      setErrorMessage(null);
      setStatusMessage(null);
      setPrintFeedback(null);
      setIsProcessing(true);

      try {
        const info = await inspectSourcePdf(rawBytes);
        const nextSourceProxy = await loadPdfForPreview(rawBytes);

        if (sourceProxyRef.current) {
          await sourceProxyRef.current.destroy();
        }
        sourceProxyRef.current = nextSourceProxy;

        const shouldPreserveSettings =
          keepSettingsRef.current && hasCustomOrLoadedSettingsRef.current;

        setSourceBytes(rawBytes);
        setFileName(name);
        setFileSizeBytes(rawBytes.byteLength);
        setSourceInfo(info);
        setSourceProxy(nextSourceProxy);
        setGuideMode('none');
        setCurrentPage(1);
        setUndoStack([]);
        setRedoStack([]);
        dirtyActiveItemRef.current = false;

        const hints = await detectDocumentLayoutHints(nextSourceProxy.doc);
        setDetectedP1OrphanLabel(
          hints.hasP1OrphanRow ? (hints.p1OrphanLabel ?? 'Mata Pelajaran') : null
        );

        if (savedItemSettings) {
          setSettings(savedItemSettings);
          hasCustomOrLoadedSettingsRef.current = true;
          setStatusMessage(`Membuka "${name}" dengan penyesuaian khusus yang sudah diatur.`);
        } else if (shouldPreserveSettings) {
          const currentSettings = settingsRef.current;
          const adapted = adaptSettingsToDetectedHints(
            currentSettings,
            hints,
            info.pageCount,
            info.lastPageHeightMm
          );
          setSettings(adapted);

          if (info.pageCount < 2) {
            setStatusMessage(
              `File "${name}" dimuat dengan pengaturan yang dipertahankan (${
                overlaysRef.current.length > 0
                  ? `termasuk ${overlaysRef.current.length} gambar TTD`
                  : 'siap cetak'
              }).`
            );
          } else {
            const snappedCut =
              currentSettings.lastPageMode === 'rebalance' &&
              currentSettings.rebalanceAutoAnchor !== 'manual'
                ? currentSettings.rebalanceAutoAnchor === 'ketidakhadiran'
                  ? hints.ketidakhadiranTopMm ?? hints.tanggapanTopMm
                  : hints.tanggapanTopMm ?? hints.ketidakhadiranTopMm
                : undefined;

            const anchorName =
              currentSettings.rebalanceAutoAnchor === 'ketidakhadiran'
                ? 'Ketidakhadiran'
                : 'Tanggapan Orang Tua';
            const orphanNote = hints.hasP1OrphanRow
              ? ` · Terdeteksi "${hints.p1OrphanLabel}" di bawah Hal. 1.`
              : '';

            setStatusMessage(
              snappedCut !== undefined
                ? `File "${name}" dimuat · batas header & pindah blok otomatis pas ke ${anchorName} (${snappedCut} mm)${orphanNote}`
                : `File "${name}" dimuat dengan pengaturan aktif (batas header & TTD disesuaikan otomatis)${orphanNote}`
            );
          }
        } else {
          const safeCropTop =
            hints.headerBottomMm !== undefined
              ? Math.min(
                  Math.round((hints.headerBottomMm + 5) * 2) / 2,
                  Math.floor(info.lastPageHeightMm * 0.45)
                )
              : Math.min(
                  DEFAULT_LAYOUT_SETTINGS.cropTopMm,
                  Math.max(20, Math.floor(info.lastPageHeightMm * 0.25))
                );
          const fallbackHeaderSplit = Math.min(
            DEFAULT_LAYOUT_SETTINGS.headerSplitXMm,
            Math.max(60, Math.floor(info.firstPageWidthMm * 0.58))
          );

          setSettings({
            ...DEFAULT_LAYOUT_SETTINGS,
            lastPageMode: info.pageCount >= 2 ? 'stitch' : 'none',
            cropTopMm: safeCropTop,
            cropBottomMm: hints.footerHeightMm ?? DEFAULT_LAYOUT_SETTINGS.cropBottomMm,
            leftColonSplitXMm:
              hints.leftColonSplitXMm ?? DEFAULT_LAYOUT_SETTINGS.leftColonSplitXMm,
            headerSplitXMm: hints.headerSplitXMm ?? fallbackHeaderSplit,
            headerBottomMm: hints.headerBottomMm ?? DEFAULT_LAYOUT_SETTINGS.headerBottomMm,
            footerHeightMm: hints.footerHeightMm ?? DEFAULT_LAYOUT_SETTINGS.footerHeightMm,
            rebalanceCutFromTopMm:
              hints.rebalanceCutFromTopMm ?? DEFAULT_LAYOUT_SETTINGS.rebalanceCutFromTopMm,
            rebalanceBottomMm:
              hints.footerHeightMm !== undefined
                ? Math.max(4, Math.round((hints.footerHeightMm + 0.5) * 2) / 2)
                : DEFAULT_LAYOUT_SETTINGS.rebalanceBottomMm,
            sigRow1SplitMm: hints.sigRow1SplitMm ?? DEFAULT_LAYOUT_SETTINGS.sigRow1SplitMm,
            sigPrincipalSplitMm:
              hints.sigPrincipalSplitMm ?? DEFAULT_LAYOUT_SETTINGS.sigPrincipalSplitMm,
            sigPrincipalSignSplitMm:
              hints.sigPrincipalSignSplitMm ?? DEFAULT_LAYOUT_SETTINGS.sigPrincipalSignSplitMm,
            moveP1BottomToP2: false,
            p1MoveTopMm: hints.p1MoveTopMm ?? DEFAULT_LAYOUT_SETTINGS.p1MoveTopMm,
            p1MoveBottomMm: hints.p1MoveBottomMm ?? DEFAULT_LAYOUT_SETTINGS.p1MoveBottomMm,
            p1InsertOnP2FromTopMm:
              hints.p1InsertOnP2FromTopMm ?? DEFAULT_LAYOUT_SETTINGS.p1InsertOnP2FromTopMm,
          });
          hasCustomOrLoadedSettingsRef.current = true;

          if (hints.headerBottomMm !== undefined) {
            setStatusMessage(
              `Header terdeteksi otomatis (bawah: ${hints.headerBottomMm} mm, aman di atas garis pemisah).`
            );
          }
        }
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Gagal membaca file PDF. Pastikan file tidak rusak atau terenkripsi.';
        setErrorMessage(message);
        setIsProcessing(false);
      }
    },
    []
  );

  /** Simpan customSettings siswa yang sedang terbuka sebelum pindah ke siswa lain */
  const persistActiveQueueCustomSettings = useCallback(() => {
    const activeId = activeQueueIdRef.current;
    if (!activeId || !dirtyActiveItemRef.current) return;
    const snapshot = { ...settingsRef.current };
    setQueue((prev) =>
      prev.map((item) => (item.id === activeId ? { ...item, customSettings: snapshot } : item))
    );
  }, []);

  /** Unggah 1 atau banyak file PDF sekaligus ke antrean */
  const handleSelectFiles = useCallback(
    async (fileInput: FileList | File[]) => {
      const files = Array.from(fileInput);
      const pdfFiles = files.filter(
        (file) => file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
      );

      if (pdfFiles.length === 0) {
        setErrorMessage('Mohon unggah file dengan format PDF (.pdf).');
        return;
      }

      setErrorMessage(null);

      try {
        const loadedItems: BatchQueueItem[] = await Promise.all(
          pdfFiles.map(async (file) => {
            const buffer = await file.arrayBuffer();
            return {
              id: createQueueId(),
              name: file.name,
              sizeBytes: buffer.byteLength,
              bytes: new Uint8Array(buffer),
              exported: false,
            };
          })
        );

        persistActiveQueueCustomSettings();

        const firstNew = loadedItems[0];
        setQueue((prev) => [...prev, ...loadedItems]);
        setActiveQueueId(firstNew.id);

        await loadPdfBytes(firstNew.bytes, firstNew.name);

        if (loadedItems.length > 1) {
          setStatusMessage(
            `${loadedItems.length} file PDF ditambahkan ke Antrean Siswa. Atur 1 siswa lalu gabung semua atau lanjut satu per satu.`
          );
        }
      } catch {
        setErrorMessage('Gagal membaca salah satu file PDF dari perangkat.');
      }
    },
    [loadPdfBytes, persistActiveQueueCustomSettings]
  );

  const handleSelectQueueItem = useCallback(
    async (id: string) => {
      if (id === activeQueueIdRef.current) return;
      const target = queueRef.current.find((item) => item.id === id);
      if (!target) return;

      persistActiveQueueCustomSettings();
      setActiveQueueId(target.id);
      await loadPdfBytes(target.bytes, target.name, target.customSettings);
    },
    [loadPdfBytes, persistActiveQueueCustomSettings]
  );

  const handleStepQueue = useCallback(
    (delta: -1 | 1) => {
      const list = queueRef.current;
      const idx = list.findIndex((item) => item.id === activeQueueIdRef.current);
      if (idx === -1) return;
      const nextIdx = idx + delta;
      if (nextIdx >= 0 && nextIdx < list.length) {
        handleSelectQueueItem(list[nextIdx].id);
      }
    },
    [handleSelectQueueItem]
  );

  const handleRemoveQueueItem = useCallback(
    async (id: string) => {
      const list = queueRef.current;
      const idx = list.findIndex((item) => item.id === id);
      if (idx === -1) return;

      const remaining = list.filter((item) => item.id !== id);
      setQueue(remaining);

      if (id === activeQueueIdRef.current) {
        if (remaining.length === 0) {
          setActiveQueueId(null);
          setSourceBytes(null);
          setFileName(null);
          setFileSizeBytes(0);
          setSourceInfo(null);
          setOutputBytes(null);
          setOutputPageCount(0);
          setDetectedP1OrphanLabel(null);
          setGuideMode('none');
          if (sourceProxyRef.current) {
            await sourceProxyRef.current.destroy();
            sourceProxyRef.current = null;
          }
          if (outputProxyRef.current) {
            await outputProxyRef.current.destroy();
            outputProxyRef.current = null;
          }
          setSourceProxy(null);
          setOutputProxy(null);
        } else {
          const nextItem = remaining[Math.min(idx, remaining.length - 1)];
          setActiveQueueId(nextItem.id);
          await loadPdfBytes(nextItem.bytes, nextItem.name, nextItem.customSettings);
        }
      }
    },
    [loadPdfBytes]
  );

  const handleClearQueue = useCallback(async () => {
    setQueue([]);
    setActiveQueueId(null);
    setSourceBytes(null);
    setFileName(null);
    setFileSizeBytes(0);
    setSourceInfo(null);
    setOutputBytes(null);
    setOutputPageCount(0);
    setDetectedP1OrphanLabel(null);
    setGuideMode('none');
    setUndoStack([]);
    setRedoStack([]);
    if (sourceProxyRef.current) {
      await sourceProxyRef.current.destroy();
      sourceProxyRef.current = null;
    }
    if (outputProxyRef.current) {
      await outputProxyRef.current.destroy();
      outputProxyRef.current = null;
    }
    setSourceProxy(null);
    setOutputProxy(null);
    setStatusMessage('Antrean file PDF dibersihkan.');
  }, []);

  /**
   * Proses & gabungkan seluruh PDF di antrean menjadi 1 file cetak kelas secara lossless vektor.
   * Setiap siswa tetap disesuaikan secara otomatis untuk patokan blok & proteksi baris nyangkut Hal. 1.
   */
  const handleBatchMergeDownload = useCallback(async () => {
    const items = queueRef.current;
    if (items.length < 2 || batchMergeProgress) return;

    setErrorMessage(null);
    setStatusMessage(null);
    setBatchMergeProgress({ current: 0, total: items.length });

    try {
      const processedList: Uint8Array[] = [];
      let totalMergedPages = 0;

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        setBatchMergeProgress({ current: i + 1, total: items.length });

        let itemSettings: LayoutSettings;

        if (item.id === activeQueueIdRef.current) {
          itemSettings = { ...settingsRef.current };
        } else if (item.customSettings) {
          itemSettings = { ...item.customSettings };
        } else {
          const base = { ...settingsRef.current };
          const info = await inspectSourcePdf(item.bytes);

          let tempProxy: LoadedPdfProxy | null = null;
          try {
            tempProxy = await loadPdfForPreview(item.bytes);
            const hints = await detectDocumentLayoutHints(tempProxy.doc);
            itemSettings = adaptSettingsToDetectedHints(
              base,
              hints,
              info.pageCount,
              info.lastPageHeightMm
            );
          } finally {
            if (tempProxy) {
              await tempProxy.destroy();
            }
          }
        }

        const result = await processRaporPdf(item.bytes, itemSettings, overlaysRef.current);
        processedList.push(result.bytes);
        totalMergedPages += result.outputPageCount;
      }

      const mergedBytes = await mergePdfDocuments(processedList);
      const outName = `Rapor_Gabungan_${items.length}_Siswa_SiapCetak.pdf`;
      triggerPdfDownload(mergedBytes, outName);

      setQueue((prev) => prev.map((it) => ({ ...it, exported: true })));
      setStatusMessage(
        `Berhasil menggabungkan ${items.length} siswa (${totalMergedPages} halaman vektor) ke "${outName}".`
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Gagal menggabungkan file PDF antrean.';
      setErrorMessage(msg);
    } finally {
      setBatchMergeProgress(null);
    }
  }, [batchMergeProgress]);

  const handleLoadSample = useCallback(async () => {
    try {
      setIsProcessing(true);
      setErrorMessage(null);
      const sample = await generateSampleERaporPdf();
      const item: BatchQueueItem = {
        id: createQueueId(),
        name: sample.fileName,
        sizeBytes: sample.bytes.byteLength,
        bytes: sample.bytes,
        exported: false,
      };
      persistActiveQueueCustomSettings();
      setQueue((prev) => [...prev, item]);
      setActiveQueueId(item.id);
      await loadPdfBytes(sample.bytes, sample.fileName);
    } catch {
      setErrorMessage('Gagal membuat file PDF contoh.');
      setIsProcessing(false);
    }
  }, [loadPdfBytes, persistActiveQueueCustomSettings]);

  const handleToggleKeepSettings = useCallback((keep: boolean) => {
    setKeepSettingsOnNextPdf(keep);
    saveKeepSettingsPref(keep);
  }, []);

  /** Simpan pengaturan saat ini (dan opsional gambar TTD) sebagai preset baru */
  const handleSavePreset = useCallback(
    (name: string, includeImages: boolean) => {
      setErrorMessage(null);
      const newPreset: LayoutPreset = {
        id: createPresetId(),
        name,
        savedAt: new Date().toISOString(),
        settings: { ...settings },
        includeImages,
        images: includeImages ? serializeOverlays(overlaysRef.current) : undefined,
      };

      const nextList = [newPreset, ...presets];
      const saveResult = savePresetsToStorage(nextList);
      if (!saveResult.ok) {
        setErrorMessage(saveResult.error ?? 'Gagal menyimpan preset.');
        return;
      }

      setPresets(nextList);
      setActivePresetId(newPreset.id);
      saveActivePresetId(newPreset.id);
      hasCustomOrLoadedSettingsRef.current = true;
      setStatusMessage(
        `Preset "${name}" disimpan${
          includeImages && overlaysRef.current.length > 0
            ? ` bersama ${overlaysRef.current.length} gambar TTD`
            : ''
        }.`
      );
    },
    [presets, settings]
  );

  /** Terapkan preset tersimpan */
  const handleApplyPreset = useCallback(
    async (preset: LayoutPreset) => {
      setErrorMessage(null);
      pushUndoSnapshot(settingsRef.current, true);

      let nextSettings: LayoutSettings = { ...DEFAULT_LAYOUT_SETTINGS, ...preset.settings };

      if (sourceProxyRef.current && sourceInfoRef.current) {
        const hints = await detectDocumentLayoutHints(sourceProxyRef.current.doc);
        nextSettings = adaptSettingsToDetectedHints(
          nextSettings,
          hints,
          sourceInfoRef.current.pageCount,
          sourceInfoRef.current.lastPageHeightMm
        );
      }

      setSettings(nextSettings);
      setActivePresetId(preset.id);
      saveActivePresetId(preset.id);
      hasCustomOrLoadedSettingsRef.current = true;
      dirtyActiveItemRef.current = false;
      setGuideMode('none');

      if (preset.includeImages && preset.images) {
        overlaysRef.current.forEach((ov) => URL.revokeObjectURL(ov.previewUrl));
        try {
          const restored = deserializeOverlays(preset.images);
          setImageOverlays(restored);
          setSelectedImageId(restored[0]?.id ?? null);
        } catch {
          setErrorMessage('Pengaturan preset diterapkan, tetapi gambar TTD di preset gagal dimuat.');
          return;
        }
      }

      setStatusMessage(`Preset "${preset.name}" diterapkan.`);
    },
    [pushUndoSnapshot]
  );

  const handleUpdatePreset = useCallback(
    (id: string, includeImages: boolean) => {
      setErrorMessage(null);
      const target = presets.find((p) => p.id === id);
      if (!target) return;

      const updated: LayoutPreset = {
        ...target,
        savedAt: new Date().toISOString(),
        settings: { ...settings },
        includeImages,
        images: includeImages ? serializeOverlays(overlaysRef.current) : undefined,
      };

      const nextList = presets.map((p) => (p.id === id ? updated : p));
      const saveResult = savePresetsToStorage(nextList);
      if (!saveResult.ok) {
        setErrorMessage(saveResult.error ?? 'Gagal memperbarui preset.');
        return;
      }

      setPresets(nextList);
      setActivePresetId(id);
      saveActivePresetId(id);
      setStatusMessage(`Preset "${target.name}" diperbarui dengan pengaturan terbaru.`);
    },
    [presets, settings]
  );

  const handleDeletePreset = useCallback(
    (id: string) => {
      const target = presets.find((p) => p.id === id);
      const nextList = presets.filter((p) => p.id !== id);
      savePresetsToStorage(nextList);
      setPresets(nextList);
      if (activePresetId === id) {
        setActivePresetId(null);
        saveActivePresetId(null);
      }
      if (target) {
        setStatusMessage(`Preset "${target.name}" dihapus.`);
      }
    },
    [presets, activePresetId]
  );

  const handleExportPreset = useCallback((preset: LayoutPreset) => {
    downloadPresetJson(preset);
    setStatusMessage(`Preset "${preset.name}" diekspor ke file JSON.`);
  }, []);

  const handleImportPresetFile = useCallback(
    async (file: File) => {
      setErrorMessage(null);
      try {
        const text = await file.text();
        const imported = parseImportedPresetJson(text);
        const nextList = [imported, ...presets];
        const saveResult = savePresetsToStorage(nextList);

        pushUndoSnapshot(settingsRef.current, true);
        setPresets(nextList);
        setActivePresetId(imported.id);
        saveActivePresetId(imported.id);

        let nextImportedSettings: LayoutSettings = {
          ...DEFAULT_LAYOUT_SETTINGS,
          ...imported.settings,
        };
        if (sourceProxyRef.current && sourceInfoRef.current) {
          const hints = await detectDocumentLayoutHints(sourceProxyRef.current.doc);
          nextImportedSettings = adaptSettingsToDetectedHints(
            nextImportedSettings,
            hints,
            sourceInfoRef.current.pageCount,
            sourceInfoRef.current.lastPageHeightMm
          );
        }

        setSettings(nextImportedSettings);
        hasCustomOrLoadedSettingsRef.current = true;
        setGuideMode('none');

        if (imported.includeImages && imported.images) {
          overlaysRef.current.forEach((ov) => URL.revokeObjectURL(ov.previewUrl));
          const restored = deserializeOverlays(imported.images);
          setImageOverlays(restored);
          setSelectedImageId(restored[0]?.id ?? null);
        }

        if (!saveResult.ok) {
          setStatusMessage(
            `Preset "${imported.name}" diterapkan (tidak tersimpan permanen karena kapasitas browser penuh).`
          );
        } else {
          setStatusMessage(`Preset "${imported.name}" berhasil diimpor dan diterapkan.`);
        }
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Gagal membaca file preset JSON.';
        setErrorMessage(msg);
      }
    },
    [presets, pushUndoSnapshot]
  );

  const handleAutoDetectLayout = useCallback(async () => {
    if (!sourceProxyRef.current) return;
    const hints = await detectDocumentLayoutHints(sourceProxyRef.current.doc);
    if (hints.headerBottomMm !== undefined || hints.leftColonSplitXMm !== undefined) {
      pushUndoSnapshot(settingsRef.current, true);
      hasCustomOrLoadedSettingsRef.current = true;
      setSettings((prev) => ({
        ...prev,
        leftColonSplitXMm: hints.leftColonSplitXMm ?? prev.leftColonSplitXMm,
        headerSplitXMm: hints.headerSplitXMm ?? prev.headerSplitXMm,
        headerBottomMm: hints.headerBottomMm ?? prev.headerBottomMm,
        cropTopMm:
          hints.headerBottomMm !== undefined
            ? Math.min(
                Math.round((hints.headerBottomMm + 4.5) * 2) / 2,
                Math.floor((sourceInfoRef.current?.lastPageHeightMm ?? 297) * 0.45)
              )
            : prev.cropTopMm,
        footerHeightMm: hints.footerHeightMm ?? prev.footerHeightMm,
        cropBottomMm: hints.footerHeightMm ?? prev.cropBottomMm,
        rebalanceCutFromTopMm: hints.rebalanceCutFromTopMm ?? prev.rebalanceCutFromTopMm,
        rebalanceBottomMm:
          hints.footerHeightMm !== undefined
            ? Math.max(4, Math.round((hints.footerHeightMm + 0.5) * 2) / 2)
            : prev.rebalanceBottomMm,
        sigRow1SplitMm: hints.sigRow1SplitMm ?? prev.sigRow1SplitMm,
        sigPrincipalSplitMm: hints.sigPrincipalSplitMm ?? prev.sigPrincipalSplitMm,
        sigPrincipalSignSplitMm:
          hints.sigPrincipalSignSplitMm ?? prev.sigPrincipalSignSplitMm,
        p1MoveTopMm: hints.p1MoveTopMm ?? prev.p1MoveTopMm,
        p1MoveBottomMm: hints.p1MoveBottomMm ?? prev.p1MoveBottomMm,
        p1InsertOnP2FromTopMm: hints.p1InsertOnP2FromTopMm ?? prev.p1InsertOnP2FromTopMm,
      }));
      setStatusMessage(
        `Koordinat header (${hints.headerBottomMm ?? '-'} mm), batas TTD, & footer (${hints.footerHeightMm ?? '-'} mm) terdeteksi otomatis.`
      );
    } else {
      setStatusMessage(
        'Teks tidak terdeteksi otomatis; gunakan tombol "Cek Garis Header" untuk mengatur manual.'
      );
    }
  }, [pushUndoSnapshot]);

  const handleSelectRebalanceAnchor = useCallback(
    async (anchor: RebalanceAutoAnchor) => {
      pushUndoSnapshot(settingsRef.current, true);
      hasCustomOrLoadedSettingsRef.current = true;

      if (anchor === 'manual' || !sourceProxyRef.current) {
        setSettings((prev) => ({ ...prev, rebalanceAutoAnchor: anchor }));
        return;
      }

      const hints = await detectDocumentLayoutHints(sourceProxyRef.current.doc);
      const snappedCut =
        anchor === 'ketidakhadiran'
          ? hints.ketidakhadiranTopMm ?? hints.tanggapanTopMm
          : hints.tanggapanTopMm ?? hints.ketidakhadiranTopMm;

      setSettings((prev) => ({
        ...prev,
        rebalanceAutoAnchor: anchor,
        rebalanceCutFromTopMm: snappedCut ?? prev.rebalanceCutFromTopMm,
      }));

      const label = anchor === 'ketidakhadiran' ? 'Ketidakhadiran' : 'Tanggapan Orang Tua';
      if (snappedCut !== undefined) {
        setStatusMessage(
          `Batas pindah blok otomatis dikunci ke "${label}" (${snappedCut} mm) dan otomatis menyesuaikan tiap ganti PDF.`
        );
      } else {
        setStatusMessage(
          `Patokan otomatis "${label}" aktif (teks tidak ditemukan di PDF ini, gunakan slider manual jika perlu).`
        );
      }
    },
    [pushUndoSnapshot]
  );

  const handleQuickFixP1Orphan = useCallback(() => {
    pushUndoSnapshot(settingsRef.current, true);
    hasCustomOrLoadedSettingsRef.current = true;
    dirtyActiveItemRef.current = true;
    setSettings((prev) => ({
      ...prev,
      moveP1BottomToP2: true,
    }));
    setCurrentPage(1);
    setActiveTab('halaman');
    setStatusMessage(
      `Baris "${detectedP1OrphanLabel ?? 'Mata Pelajaran'}" dipindahkan dari bawah Hal. 1 ke atas tabel Hal. 2.`
    );
  }, [detectedP1OrphanLabel, pushUndoSnapshot]);

  const handleAddImageFile = useCallback(
    async (file: File) => {
      if (!sourceInfo) return;
      setErrorMessage(null);

      try {
        const targetPage = Math.max(1, outputPageCount || 1);
        const paperSpec = PAPER_SPECS[settings.paperSize];
        const overlay = await createImageOverlayFromFile(
          file,
          targetPage,
          paperSpec,
          overlaysRef.current.length
        );

        hasCustomOrLoadedSettingsRef.current = true;
        setImageOverlays((prev) => [...prev, overlay]);
        setSelectedImageId(overlay.id);
        setGuideMode('none');
        setCurrentPage(targetPage);
        setStatusMessage(
          `Gambar "${file.name}" ditambahkan ke Halaman ${targetPage}. Seret langsung di pratinjau untuk mengatur posisi.`
        );
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Gagal memuat file gambar. Gunakan format PNG atau JPG.';
        setErrorMessage(msg);
      }
    },
    [sourceInfo, outputPageCount, settings.paperSize]
  );

  const handleUpdateImageOverlay = useCallback(
    (id: string, patch: Partial<ImageOverlay>) => {
      hasCustomOrLoadedSettingsRef.current = true;
      setImageOverlays((prev) =>
        prev.map((ov) => (ov.id === id ? { ...ov, ...patch } : ov))
      );
    },
    []
  );

  const handleRemoveImageOverlay = useCallback((id: string) => {
    setImageOverlays((prev) => {
      const target = prev.find((ov) => ov.id === id);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((ov) => ov.id !== id);
    });
    setSelectedImageId((prevId) => (prevId === id ? null : prevId));
  }, []);

  // Pipeline pemrosesan PDF vektor real-time (debounced 140ms)
  useEffect(() => {
    if (!sourceBytes) return;

    const currentJobId = ++processJobIdRef.current;
    setIsProcessing(true);

    const timer = window.setTimeout(async () => {
      try {
        const result = await processRaporPdf(sourceBytes, settings, imageOverlays);
        if (currentJobId !== processJobIdRef.current) return;

        const nextOutProxy = await loadPdfForPreview(result.bytes);
        if (currentJobId !== processJobIdRef.current) {
          await nextOutProxy.destroy();
          return;
        }

        const prevProxy = outputProxyRef.current;
        outputProxyRef.current = nextOutProxy;

        setOutputBytes(result.bytes);
        setOutputPageCount(result.outputPageCount);
        setOutputProxy(nextOutProxy);
        setCurrentPage((prev) => Math.max(1, Math.min(prev, result.outputPageCount)));
        setErrorMessage(null);

        if (prevProxy) {
          prevProxy.destroy();
        }
      } catch (err) {
        if (currentJobId !== processJobIdRef.current) return;
        const msg =
          err instanceof Error
            ? err.message
            : 'Terjadi kesalahan saat menyusun ulang tata letak vektor PDF.';
        setErrorMessage(msg);
      } finally {
        if (currentJobId === processJobIdRef.current) {
          setIsProcessing(false);
        }
      }
    }, 140);

    return () => {
      window.clearTimeout(timer);
    };
  }, [sourceBytes, settings, imageOverlays]);

  const handleSettingsChange = useCallback(
    (patch: Partial<LayoutSettings>) => {
      setStatusMessage(null);
      hasCustomOrLoadedSettingsRef.current = true;
      dirtyActiveItemRef.current = true;
      pushUndoSnapshot(settingsRef.current, false);
      setSettings((prev) => ({ ...prev, ...patch }));
    },
    [pushUndoSnapshot]
  );

  const handleResetDefault = useCallback(async () => {
    if (!sourceInfo) return;
    pushUndoSnapshot(settingsRef.current, true);

    const hints = sourceProxyRef.current
      ? await detectDocumentLayoutHints(sourceProxyRef.current.doc)
      : null;

    const safeCropTop =
      hints?.headerBottomMm !== undefined
        ? Math.min(
            Math.round((hints.headerBottomMm + 5) * 2) / 2,
            Math.floor(sourceInfo.lastPageHeightMm * 0.45)
          )
        : Math.min(
            DEFAULT_LAYOUT_SETTINGS.cropTopMm,
            Math.max(20, Math.floor(sourceInfo.lastPageHeightMm * 0.25))
          );

    const fallbackHeaderSplit = Math.min(
      DEFAULT_LAYOUT_SETTINGS.headerSplitXMm,
      Math.max(60, Math.floor(sourceInfo.firstPageWidthMm * 0.58))
    );

    setSettings({
      ...DEFAULT_LAYOUT_SETTINGS,
      lastPageMode: sourceInfo.pageCount >= 2 ? 'stitch' : 'none',
      cropTopMm: safeCropTop,
      cropBottomMm: hints?.footerHeightMm ?? DEFAULT_LAYOUT_SETTINGS.cropBottomMm,
      leftColonSplitXMm: hints?.leftColonSplitXMm ?? DEFAULT_LAYOUT_SETTINGS.leftColonSplitXMm,
      headerSplitXMm: hints?.headerSplitXMm ?? fallbackHeaderSplit,
      headerBottomMm: hints?.headerBottomMm ?? DEFAULT_LAYOUT_SETTINGS.headerBottomMm,
      footerHeightMm: hints?.footerHeightMm ?? DEFAULT_LAYOUT_SETTINGS.footerHeightMm,
      rebalanceCutFromTopMm:
        hints?.rebalanceCutFromTopMm ?? DEFAULT_LAYOUT_SETTINGS.rebalanceCutFromTopMm,
      rebalanceBottomMm:
        hints?.footerHeightMm !== undefined
          ? Math.max(4, Math.round((hints.footerHeightMm + 0.5) * 2) / 2)
          : DEFAULT_LAYOUT_SETTINGS.rebalanceBottomMm,
      sigRow1SplitMm: hints?.sigRow1SplitMm ?? DEFAULT_LAYOUT_SETTINGS.sigRow1SplitMm,
      sigPrincipalSplitMm:
        hints?.sigPrincipalSplitMm ?? DEFAULT_LAYOUT_SETTINGS.sigPrincipalSplitMm,
      sigPrincipalSignSplitMm:
        hints?.sigPrincipalSignSplitMm ?? DEFAULT_LAYOUT_SETTINGS.sigPrincipalSignSplitMm,
      moveP1BottomToP2: false,
      p1MoveTopMm: hints?.p1MoveTopMm ?? DEFAULT_LAYOUT_SETTINGS.p1MoveTopMm,
      p1MoveBottomMm: hints?.p1MoveBottomMm ?? DEFAULT_LAYOUT_SETTINGS.p1MoveBottomMm,
      p1InsertOnP2FromTopMm:
        hints?.p1InsertOnP2FromTopMm ?? DEFAULT_LAYOUT_SETTINGS.p1InsertOnP2FromTopMm,
    });
    setActivePresetId(null);
    saveActivePresetId(null);
    setGuideMode('none');
    setStatusMessage('Pengaturan tata letak dikembalikan ke standar awal.');
  }, [sourceInfo, pushUndoSnapshot]);

  const handleDownloadPdf = useCallback(() => {
    if (!outputBytes || !fileName) return;

    const outName = buildOutputFileName(fileName);
    triggerPdfDownload(outputBytes, outName);

    if (activeQueueIdRef.current) {
      const activeId = activeQueueIdRef.current;
      setQueue((prev) =>
        prev.map((item) => (item.id === activeId ? { ...item, exported: true } : item))
      );
    }

    setStatusMessage(`Berhasil mengunduh ${outName}`);
  }, [outputBytes, fileName]);

  const handlePrintDirect = useCallback(async () => {
    if (!outputBytes || isPrinting) return;

    setIsPrinting(true);
    setPrintFeedback(null);
    setErrorMessage(null);

    try {
      const result = await printProcessedRapor(
        outputBytes,
        outputProxyRef.current?.doc ?? null,
        PAPER_SPECS[settings.paperSize]
      );
      if (result.opened && activeQueueIdRef.current) {
        const activeId = activeQueueIdRef.current;
        setQueue((prev) =>
          prev.map((item) => (item.id === activeId ? { ...item, exported: true } : item))
        );
      }
      setPrintFeedback({
        kind: result.opened ? 'info' : 'warning',
        text: result.message,
      });
      setStatusMessage(result.message);
    } catch {
      const fallbackMsg =
        'Gagal membuka dialog cetak otomatis. Silakan klik "Unduh PDF" lalu cetak file PDF vektornya.';
      setPrintFeedback({ kind: 'warning', text: fallbackMsg });
      setStatusMessage(fallbackMsg);
    } finally {
      setIsPrinting(false);
    }
  }, [outputBytes, isPrinting, settings.paperSize]);

  const handleFocusLastOutputPage = useCallback(() => {
    if (outputPageCount > 0) {
      setCurrentPage(outputPageCount);
    }
  }, [outputPageCount]);

  const handleDismissNotification = useCallback(() => {
    setErrorMessage(null);
    setPrintFeedback(null);
    setStatusMessage(null);
  }, []);

  const activeQueueIndex = queue.findIndex((item) => item.id === activeQueueId);

  return (
    <div className="no-print-workspace min-h-screen lg:h-screen flex flex-col bg-[#EEF1F5] text-slate-900">
      {/* Top Bar — 3-zone studio header */}
      <header className="h-14 px-5 bg-white border-b border-slate-200 flex items-center justify-between gap-6 shrink-0">
        <div className="flex items-center gap-3 shrink-0">
          <span className="text-[15px] font-bold tracking-tight text-slate-900 whitespace-nowrap">
            RaporLayout Fixer
          </span>
          <span className="hidden xl:inline text-[11px] font-medium text-slate-400 whitespace-nowrap">
            Studio Pracetak Vektor
          </span>
        </div>

        <div className="hidden md:flex items-center gap-2.5 text-xs text-slate-600 min-w-0 truncate">
          {sourceInfo && fileName ? (
            <>
              {queue.length > 1 && activeQueueIndex >= 0 && (
                <>
                  <span className="font-mono font-semibold text-blue-700 tabular-nums whitespace-nowrap">
                    Siswa {activeQueueIndex + 1}/{queue.length}
                  </span>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                </>
              )}
              <span
                className="font-medium text-slate-800 truncate max-w-[260px]"
                title={fileName}
              >
                {fileName}
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="font-mono tabular-nums whitespace-nowrap">
                {PAPER_SPECS[settings.paperSize].shortLabel}
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="font-mono tabular-nums whitespace-nowrap">
                {sourceInfo.pageCount} → {outputPageCount} hal
              </span>
            </>
          ) : (
            <span className="whitespace-nowrap text-slate-500">
              100% Lokal di Browser · Lossless Vektor · Tanpa Unggah Server
            </span>
          )}
        </div>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={!outputBytes || isProcessing || Boolean(batchMergeProgress)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Unduh PDF Siap Cetak</span>
          </button>
        </div>
      </header>

      {/* Split-Screen Studio Workspace */}
      <main className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        <ControlPanel
          activeTab={activeTab}
          onTabChange={setActiveTab}
          fileInputRef={fileInputRef}
          fileName={fileName}
          fileSizeBytes={fileSizeBytes}
          sourceInfo={sourceInfo}
          outputPageCount={outputPageCount}
          settings={settings}
          onSettingsChange={handleSettingsChange}
          onSelectRebalanceAnchor={handleSelectRebalanceAnchor}
          onAutoDetectLayout={handleAutoDetectLayout}
          onSelectFiles={handleSelectFiles}
          onLoadSample={handleLoadSample}
          onResetDefault={handleResetDefault}
          onPrintDirect={handlePrintDirect}
          onDownloadPdf={handleDownloadPdf}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          onUndo={handleUndo}
          onRedo={handleRedo}
          queue={queue}
          activeQueueId={activeQueueId}
          onSelectQueueItem={handleSelectQueueItem}
          onRemoveQueueItem={handleRemoveQueueItem}
          onClearQueue={handleClearQueue}
          onStepQueue={handleStepQueue}
          onBatchMergeDownload={handleBatchMergeDownload}
          batchMergeProgress={batchMergeProgress}
          guideMode={guideMode}
          onGuideModeChange={setGuideMode}
          onFocusLastOutputPage={handleFocusLastOutputPage}
          imageOverlays={imageOverlays}
          selectedImageId={selectedImageId}
          onSelectImage={setSelectedImageId}
          onAddImageFile={handleAddImageFile}
          onUpdateImageOverlay={handleUpdateImageOverlay}
          onRemoveImageOverlay={handleRemoveImageOverlay}
          onNavigateToPage={setCurrentPage}
          presets={presets}
          activePresetId={activePresetId}
          keepSettingsOnNextPdf={keepSettingsOnNextPdf}
          onToggleKeepSettings={handleToggleKeepSettings}
          onSavePreset={handleSavePreset}
          onApplyPreset={handleApplyPreset}
          onUpdatePreset={handleUpdatePreset}
          onDeletePreset={handleDeletePreset}
          onExportPreset={handleExportPreset}
          onImportPresetFile={handleImportPresetFile}
          isProcessing={isProcessing}
          isPrinting={isPrinting}
          printFeedback={printFeedback}
          detectedP1OrphanLabel={detectedP1OrphanLabel}
          errorMessage={errorMessage}
          statusMessage={statusMessage}
          onDismissNotification={handleDismissNotification}
        />

        <PreviewCanvas
          sourceProxy={sourceProxy}
          outputProxy={outputProxy}
          sourceInfo={sourceInfo}
          outputPageCount={outputPageCount}
          currentPage={currentPage}
          onPageChange={setCurrentPage}
          settings={settings}
          guideMode={guideMode}
          onGuideModeChange={setGuideMode}
          onSettingsPatch={handleSettingsChange}
          imageOverlays={imageOverlays}
          selectedImageId={selectedImageId}
          onSelectImage={setSelectedImageId}
          onUpdateImageOverlay={handleUpdateImageOverlay}
          detectedP1OrphanLabel={detectedP1OrphanLabel}
          onQuickFixP1Orphan={handleQuickFixP1Orphan}
          onDropFiles={handleSelectFiles}
          isProcessing={isProcessing}
          onLoadSample={handleLoadSample}
          onTriggerFilePicker={() => fileInputRef.current?.click()}
        />
      </main>
    </div>
  );
}
