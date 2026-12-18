import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Scissors,
  ZoomIn,
  ZoomOut,
  Maximize2,
  FileUp,
  FileText,
  GripHorizontal,
  GripVertical,
  MoveHorizontal,
  MoveVertical,
  SplitSquareVertical,
  Move,
  Eye,
} from 'lucide-react';
import type { LoadedPdfProxy } from '../lib/pdfPreview';
import { startRenderPageToCanvas } from '../lib/pdfPreview';
import type { ImageOverlay, LayoutSettings, SourcePdfInfo } from '../lib/pdfEngine';
import { PAPER_SPECS, ptToMm } from '../lib/pdfEngine';

export type ZoomMode = 'fit' | number;
export type PreviewGuideMode =
  | 'none'
  | 'header-crop'
  | 'footer-guide'
  | 'stitch-crop'
  | 'rebalance-cut'
  | 'signature-guide'
  | 'p1-orphan-cut'
  | 'p2-orphan-insert';

interface PreviewCanvasProps {
  sourceProxy: LoadedPdfProxy | null;
  outputProxy: LoadedPdfProxy | null;
  sourceInfo: SourcePdfInfo | null;
  outputPageCount: number;
  currentPage: number;
  onPageChange: (page: number) => void;
  settings: LayoutSettings;
  guideMode: PreviewGuideMode;
  onGuideModeChange: (mode: PreviewGuideMode) => void;
  onSettingsPatch: (patch: Partial<LayoutSettings>) => void;
  imageOverlays: ImageOverlay[];
  selectedImageId: string | null;
  onSelectImage: (id: string | null) => void;
  onUpdateImageOverlay: (id: string, patch: Partial<ImageOverlay>) => void;
  detectedP1OrphanLabel: string | null;
  onQuickFixP1Orphan: () => void;
  onDropFiles: (files: FileList | File[]) => void;
  isProcessing: boolean;
  onLoadSample: () => void;
  onTriggerFilePicker: () => void;
}

type DragState =
  | { type: 'stitch-top' }
  | { type: 'stitch-bottom' }
  | { type: 'header-left-colon' }
  | { type: 'header-right-split' }
  | { type: 'header-bottom' }
  | { type: 'footer-height' }
  | { type: 'rebalance-cut' }
  | { type: 'rebalance-bottom' }
  | { type: 'sig-row1-split' }
  | { type: 'sig-principal-split' }
  | { type: 'sig-principal-sign-split' }
  | { type: 'p1-orphan-top' }
  | { type: 'p1-orphan-bottom' }
  | { type: 'p2-orphan-insert' }
  | {
      type: 'image-move';
      id: string;
      startClientX: number;
      startClientY: number;
      origXMm: number;
      origYMm: number;
    }
  | {
      type: 'image-resize';
      id: string;
      startClientX: number;
      origWidthMm: number;
    }
  | null;

export const PreviewCanvas: React.FC<PreviewCanvasProps> = ({
  sourceProxy,
  outputProxy,
  sourceInfo,
  outputPageCount,
  currentPage,
  onPageChange,
  settings,
  guideMode,
  onGuideModeChange,
  onSettingsPatch,
  imageOverlays,
  selectedImageId,
  onSelectImage,
  onUpdateImageOverlay,
  detectedP1OrphanLabel,
  onQuickFixP1Orphan,
  onDropFiles,
  isProcessing,
  onLoadSample,
  onTriggerFilePicker,
}) => {
  const viewportContainerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);

  const [zoomMode, setZoomMode] = useState<ZoomMode>('fit');
  const [compareOriginal, setCompareOriginal] = useState<boolean>(false);
  const [isCanvasDragOver, setIsCanvasDragOver] = useState<boolean>(false);
  const [containerWidth, setContainerWidth] = useState<number>(760);
  const [renderedSize, setRenderedSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [dragState, setDragState] = useState<DragState>(null);

  const hasMultiPage = Boolean(sourceInfo && sourceInfo.pageCount >= 2);
  const activeGuide: PreviewGuideMode =
    (guideMode === 'stitch-crop' ||
      guideMode === 'rebalance-cut' ||
      guideMode === 'p1-orphan-cut' ||
      guideMode === 'p2-orphan-insert') &&
    !hasMultiPage
      ? 'none'
      : guideMode;

  const isComparingOriginal = activeGuide === 'none' && compareOriginal;
  const paperSpec = PAPER_SPECS[settings.paperSize];

  useEffect(() => {
    const el = viewportContainerRef.current;
    if (!el) return;

    const updateWidth = () => {
      setContainerWidth(el.clientWidth);
    };
    updateWidth();

    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Matikan mode bandingkan asli bila berpindah ke file baru atau membuka garis bantu
  useEffect(() => {
    if (activeGuide !== 'none' && compareOriginal) {
      setCompareOriginal(false);
    }
  }, [activeGuide, compareOriginal]);

  // Render halaman ke <canvas> menggunakan PDF.js
  useEffect(() => {
    const canvas = canvasRef.current;
    const useSourceDoc = activeGuide !== 'none' || isComparingOriginal;
    const activeProxy = useSourceDoc ? sourceProxy : outputProxy;
    if (!canvas || !activeProxy) return;

    const targetPage =
      activeGuide === 'stitch-crop' || activeGuide === 'signature-guide'
        ? activeProxy.numPages
        : activeGuide === 'rebalance-cut'
          ? Math.max(1, activeProxy.numPages - 1)
          : activeGuide === 'p2-orphan-insert'
            ? Math.min(2, activeProxy.numPages)
            : activeGuide === 'header-crop' ||
                activeGuide === 'footer-guide' ||
                activeGuide === 'p1-orphan-cut'
              ? 1
              : Math.max(1, Math.min(currentPage, activeProxy.numPages));

    let cancelled = false;
    let cancelRender: (() => void) | null = null;

    (async () => {
      try {
        const pageObj = await activeProxy.doc.getPage(targetPage);
        if (cancelled) return;

        const baseVp = pageObj.getViewport({ scale: 1 });
        const availableWidth = Math.max(320, containerWidth - 64);
        const fitScale = Math.min(1.38, availableWidth / baseVp.width);
        const cssScale = zoomMode === 'fit' ? fitScale : zoomMode;

        const task = startRenderPageToCanvas({
          doc: activeProxy.doc,
          pageNumber: targetPage,
          canvas,
          cssScale,
        });
        cancelRender = task.cancel;

        const metrics = await task.promise;
        if (!cancelled) {
          setRenderedSize({ w: metrics.cssWidth, h: metrics.cssHeight });
        }
      } catch (err) {
        if (err instanceof Error && err.message === 'RENDER_CANCELLED') return;
      }
    })();

    return () => {
      cancelled = true;
      cancelRender?.();
    };
  }, [sourceProxy, outputProxy, currentPage, activeGuide, isComparingOriginal, zoomMode, containerWidth]);

  // Drag handler terpadu untuk seluruh garis bantu dan gambar tanda tangan
  const handlePointerUpdate = useCallback(
    (state: NonNullable<DragState>, clientX: number, clientY: number) => {
      if (!sheetRef.current || !sourceInfo) return;
      const rect = sheetRef.current.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const relX = Math.max(0, Math.min(rect.width, clientX - rect.left));
      const relY = Math.max(0, Math.min(rect.height, clientY - rect.top));
      const rx = relX / rect.width;
      const ry = relY / rect.height;

      if (state.type === 'stitch-top') {
        const maxCrop = Math.max(
          20,
          Math.floor(sourceInfo.lastPageHeightMm - settings.cropBottomMm - 25)
        );
        const nextMm = Math.round(
          Math.max(0, Math.min(maxCrop, ry * sourceInfo.lastPageHeightMm))
        );
        onSettingsPatch({ cropTopMm: nextMm });
      } else if (state.type === 'stitch-bottom') {
        const distFromBottom = (1 - ry) * sourceInfo.lastPageHeightMm;
        const maxBottom = Math.min(
          80,
          Math.floor(sourceInfo.lastPageHeightMm - settings.cropTopMm - 25)
        );
        const nextMm = Math.round(Math.max(0, Math.min(maxBottom, distFromBottom)) * 2) / 2;
        onSettingsPatch({ cropBottomMm: nextMm });
      } else if (state.type === 'header-left-colon') {
        const maxLeft = Math.max(25, settings.headerSplitXMm - 10);
        const nextMm =
          Math.round(Math.max(20, Math.min(maxLeft, rx * sourceInfo.firstPageWidthMm)) * 2) / 2;
        onSettingsPatch({ leftColonSplitXMm: nextMm });
      } else if (state.type === 'header-right-split') {
        const minSplit = Math.max(60, settings.leftColonSplitXMm + 10);
        const maxSplit = Math.floor(sourceInfo.firstPageWidthMm - 20);
        const nextMm =
          Math.round(Math.max(minSplit, Math.min(maxSplit, rx * sourceInfo.firstPageWidthMm)) * 2) /
          2;
        onSettingsPatch({ headerSplitXMm: nextMm });
      } else if (state.type === 'header-bottom') {
        const maxBottom = Math.min(140, Math.floor(sourceInfo.firstPageHeightMm * 0.48));
        const nextMm =
          Math.round(Math.max(20, Math.min(maxBottom, ry * sourceInfo.firstPageHeightMm)) * 2) / 2;
        onSettingsPatch({ headerBottomMm: nextMm });
      } else if (state.type === 'footer-height') {
        const distFromBottom = (1 - ry) * sourceInfo.firstPageHeightMm;
        const nextMm = Math.round(Math.max(8, Math.min(70, distFromBottom)) * 2) / 2;
        onSettingsPatch({ footerHeightMm: nextMm });
      } else if (state.type === 'rebalance-cut') {
        const maxCut = Math.max(
          50,
          Math.floor(sourceInfo.prevPageHeightMm - settings.rebalanceBottomMm - 15)
        );
        const nextMm =
          Math.round(Math.max(40, Math.min(maxCut, ry * sourceInfo.prevPageHeightMm)) * 2) / 2;
        onSettingsPatch({ rebalanceCutFromTopMm: nextMm, rebalanceAutoAnchor: 'manual' });
      } else if (state.type === 'rebalance-bottom') {
        const distFromBottom = (1 - ry) * sourceInfo.prevPageHeightMm;
        const maxBottom = Math.min(
          90,
          Math.floor(sourceInfo.prevPageHeightMm - settings.rebalanceCutFromTopMm - 15)
        );
        const nextMm = Math.round(Math.max(2, Math.min(maxBottom, distFromBottom)) * 2) / 2;
        onSettingsPatch({ rebalanceBottomMm: nextMm });
      } else if (state.type === 'sig-row1-split') {
        const minSplit = Math.max(20, settings.headerBottomMm + 4);
        const maxSplit = Math.max(minSplit + 4, settings.sigPrincipalSplitMm - 5);
        const nextMm =
          Math.round(Math.max(minSplit, Math.min(maxSplit, ry * sourceInfo.lastPageHeightMm)) * 2) /
          2;
        // Jika ditarik lebih tinggi dari batas potong atas halaman terakhir (cropTopMm),
        // ikut turunkan cropTopMm agar garis potong TTD tidak terkunci oleh nilai preset lama
        if (nextMm < settings.cropTopMm + 4) {
          onSettingsPatch({
            sigRow1SplitMm: nextMm,
            cropTopMm: Math.max(15, Math.round((nextMm - 4) * 2) / 2),
          });
        } else {
          onSettingsPatch({ sigRow1SplitMm: nextMm });
        }
      } else if (state.type === 'sig-principal-split') {
        const minSplit = Math.max(30, settings.sigRow1SplitMm + 5);
        const maxSplit = Math.max(
          minSplit + 5,
          Math.floor(sourceInfo.lastPageHeightMm - settings.footerHeightMm - 10)
        );
        const nextMm =
          Math.round(Math.max(minSplit, Math.min(maxSplit, ry * sourceInfo.lastPageHeightMm)) * 2) /
          2;
        if (nextMm > settings.sigPrincipalSignSplitMm - 4) {
          onSettingsPatch({
            sigPrincipalSplitMm: nextMm,
            sigPrincipalSignSplitMm: Math.min(
              Math.floor(sourceInfo.lastPageHeightMm - settings.footerHeightMm - 4),
              Math.round((nextMm + 5) * 2) / 2
            ),
          });
        } else {
          onSettingsPatch({ sigPrincipalSplitMm: nextMm });
        }
      } else if (state.type === 'sig-principal-sign-split') {
        const minSplit = Math.max(36, settings.sigPrincipalSplitMm + 4);
        const maxSplit = Math.max(
          minSplit + 4,
          Math.floor(sourceInfo.lastPageHeightMm - settings.footerHeightMm - 4)
        );
        const nextMm =
          Math.round(Math.max(minSplit, Math.min(maxSplit, ry * sourceInfo.lastPageHeightMm)) * 2) /
          2;
        onSettingsPatch({ sigPrincipalSignSplitMm: nextMm });
      } else if (state.type === 'p1-orphan-top') {
        const maxTop = Math.max(100, settings.p1MoveBottomMm - 2.5);
        const nextMm =
          Math.round(Math.max(80, Math.min(maxTop, ry * sourceInfo.firstPageHeightMm)) * 2) / 2;
        onSettingsPatch({ p1MoveTopMm: nextMm });
      } else if (state.type === 'p1-orphan-bottom') {
        const minBottom = settings.p1MoveTopMm + 2.5;
        const maxBottom = Math.max(minBottom + 2, sourceInfo.firstPageHeightMm - 8);
        const nextMm =
          Math.round(
            Math.max(minBottom, Math.min(maxBottom, ry * sourceInfo.firstPageHeightMm)) * 2
          ) / 2;
        onSettingsPatch({ p1MoveBottomMm: nextMm });
      } else if (state.type === 'p2-orphan-insert') {
        const maxInsert = Math.max(40, sourceInfo.prevPageHeightMm - 35);
        const nextMm =
          Math.round(Math.max(20, Math.min(maxInsert, ry * sourceInfo.prevPageHeightMm)) * 2) / 2;
        onSettingsPatch({ p1InsertOnP2FromTopMm: nextMm });
      } else if (state.type === 'image-move') {
        const dxMm = ((clientX - state.startClientX) / rect.width) * paperSpec.widthMm;
        const dyMm = ((clientY - state.startClientY) / rect.height) * paperSpec.heightMm;
        const nextX =
          Math.round(Math.max(0, Math.min(paperSpec.widthMm - 8, state.origXMm + dxMm)) * 2) / 2;
        const nextY =
          Math.round(Math.max(0, Math.min(paperSpec.heightMm - 8, state.origYMm + dyMm)) * 2) / 2;
        onUpdateImageOverlay(state.id, { xMm: nextX, yMm: nextY });
      } else if (state.type === 'image-resize') {
        const dxMm = ((clientX - state.startClientX) / rect.width) * paperSpec.widthMm;
        const nextW =
          Math.round(Math.max(10, Math.min(paperSpec.widthMm - 10, state.origWidthMm + dxMm)) * 2) /
          2;
        onUpdateImageOverlay(state.id, { widthMm: nextW });
      }
    },
    [sourceInfo, settings, paperSpec, onSettingsPatch, onUpdateImageOverlay]
  );

  useEffect(() => {
    if (!dragState) return;

    const handleMove = (e: PointerEvent) => {
      handlePointerUpdate(dragState, e.clientX, e.clientY);
    };
    const handleUp = () => {
      setDragState(null);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [dragState, handlePointerUpdate]);

  const handleZoomOut = () => {
    setZoomMode((prev) => {
      const current = prev === 'fit' ? 1.0 : prev;
      return Math.max(0.55, Math.round((current - 0.15) * 100) / 100);
    });
  };

  const handleZoomIn = () => {
    setZoomMode((prev) => {
      const current = prev === 'fit' ? 1.0 : prev;
      return Math.min(2.0, Math.round((current + 0.15) * 100) / 100);
    });
  };

  const firstW = sourceInfo?.firstPageWidthMm ?? ptToMm(paperSpec.widthPt);
  const firstH = sourceInfo?.firstPageHeightMm ?? ptToMm(paperSpec.heightPt);
  const lastH = sourceInfo?.lastPageHeightMm ?? ptToMm(paperSpec.heightPt);
  const prevH = sourceInfo?.prevPageHeightMm ?? ptToMm(paperSpec.heightPt);

  const leftColonPct = Math.max(
    5,
    Math.min(80, (settings.leftColonSplitXMm / Math.max(1, firstW)) * 100)
  );
  const headerSplitPct = Math.max(
    15,
    Math.min(90, (settings.headerSplitXMm / Math.max(1, firstW)) * 100)
  );
  const headerBottomPct = Math.max(
    5,
    Math.min(55, (settings.headerBottomMm / Math.max(1, firstH)) * 100)
  );

  const footerTopPct = Math.max(
    60,
    Math.min(98, ((firstH - settings.footerHeightMm) / Math.max(1, firstH)) * 100)
  );

  const stitchTopPct = Math.max(0, Math.min(88, (settings.cropTopMm / Math.max(1, lastH)) * 100));
  const stitchBottomPct = Math.max(
    stitchTopPct + 6,
    Math.min(100, ((lastH - settings.cropBottomMm) / Math.max(1, lastH)) * 100)
  );

  const rebalanceTopPct = Math.max(
    12,
    Math.min(90, (settings.rebalanceCutFromTopMm / Math.max(1, prevH)) * 100)
  );
  const rebalanceBottomPct = Math.max(
    rebalanceTopPct + 5,
    Math.min(99, ((prevH - settings.rebalanceBottomMm) / Math.max(1, prevH)) * 100)
  );

  const sigRow1SplitPct = Math.max(
    8,
    Math.min(88, (settings.sigRow1SplitMm / Math.max(1, lastH)) * 100)
  );
  const sigPrincipalSplitPct = Math.max(
    sigRow1SplitPct + 3,
    Math.min(92, (settings.sigPrincipalSplitMm / Math.max(1, lastH)) * 100)
  );
  const sigPrincipalSignSplitPct = Math.max(
    sigPrincipalSplitPct + 3,
    Math.min(96, (settings.sigPrincipalSignSplitMm / Math.max(1, lastH)) * 100)
  );

  const p1OrphanTopPct = Math.max(
    25,
    Math.min(94, (settings.p1MoveTopMm / Math.max(1, firstH)) * 100)
  );
  const p1OrphanBottomPct = Math.max(
    p1OrphanTopPct + 1,
    Math.min(97, (settings.p1MoveBottomMm / Math.max(1, firstH)) * 100)
  );
  const p2OrphanInsertPct = Math.max(
    6,
    Math.min(85, (settings.p1InsertOnP2FromTopMm / Math.max(1, prevH)) * 100)
  );

  const pageDiff = sourceInfo ? outputPageCount - sourceInfo.pageCount : 0;
  const activeMaxPages = isComparingOriginal
    ? sourceInfo?.pageCount ?? 1
    : Math.max(1, outputPageCount);
  const displayedPage = Math.max(1, Math.min(currentPage, activeMaxPages));

  const visibleOverlays =
    activeGuide === 'none' && !isComparingOriginal
      ? imageOverlays.filter(
          (ov) => ov.pageTarget === 'all' || ov.pageTarget === currentPage
        )
      : [];

  return (
    <section
      aria-label="Pratinjau Langsung PDF"
      onDragOver={(e) => {
        if (Array.from(e.dataTransfer.types).includes('Files')) {
          e.preventDefault();
          setIsCanvasDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) {
          setIsCanvasDragOver(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsCanvasDragOver(false);
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          onDropFiles(e.dataTransfer.files);
        }
      }}
      className="relative flex flex-1 flex-col min-w-0 h-full overflow-hidden"
    >
      {/* Overlay saat pengguna menyeret file PDF langsung ke area pratinjau */}
      {isCanvasDragOver && (
        <div className="absolute inset-0 z-30 bg-blue-900/15 backdrop-blur-[1px] flex items-center justify-center p-6 pointer-events-none">
          <div className="bg-white border-2 border-dashed border-blue-600 rounded-2xl px-8 py-6 text-center shadow-lg">
            <FileUp className="w-8 h-8 text-blue-700 mx-auto mb-2" />
            <p className="text-sm font-semibold text-slate-900">
              Lepaskan file PDF e-Rapor di sini
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Mendukung 1 file atau banyak file sekaligus
            </p>
          </div>
        </div>
      )}

      {/* Toolbar Pratinjau */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-2 bg-white border-b border-slate-200 shrink-0">
        {/* Kiri: Navigasi Halaman + Toggle Hasil / Asli */}
        <div className="flex items-center gap-3 min-w-0">
          {sourceInfo ? (
            <>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onPageChange(Math.max(1, displayedPage - 1))}
                  disabled={activeGuide !== 'none' || displayedPage <= 1}
                  aria-label="Halaman sebelumnya"
                  className="p-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                <span className="px-2 text-xs font-mono tabular-nums text-slate-800 whitespace-nowrap">
                  {activeGuide === 'header-crop'
                    ? 'Garis Header · Hal. 1'
                    : activeGuide === 'footer-guide'
                      ? 'Area Footer · Hal. 1'
                      : activeGuide === 'stitch-crop'
                        ? `Potong Hal. ${sourceInfo.pageCount}`
                        : activeGuide === 'rebalance-cut'
                          ? `Batas Blok · Hal. ${Math.max(1, sourceInfo.pageCount - 1)}`
                          : activeGuide === 'signature-guide'
                            ? `Batas TTD · Hal. ${sourceInfo.pageCount}`
                            : activeGuide === 'p1-orphan-cut'
                              ? 'Pilih Baris · Hal. 1'
                              : activeGuide === 'p2-orphan-insert'
                                ? 'Sisip Baris · Hal. 2'
                                : `Hal. ${displayedPage} / ${activeMaxPages}`}
                </span>

                <button
                  type="button"
                  onClick={() => onPageChange(Math.min(activeMaxPages, displayedPage + 1))}
                  disabled={activeGuide !== 'none' || displayedPage >= activeMaxPages}
                  aria-label="Halaman berikutnya"
                  className="p-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              {/* Tombol Bandingkan Hasil vs Asli */}
              {activeGuide === 'none' && (
                <div className="flex items-center p-0.5 bg-slate-100 rounded-md">
                  <button
                    type="button"
                    onClick={() => setCompareOriginal(false)}
                    className={`px-2 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                      !isComparingOriginal
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Hasil
                  </button>
                  <button
                    type="button"
                    onClick={() => setCompareOriginal(true)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                      isComparingOriginal
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Eye className="w-3 h-3" />
                    <span>Asli</span>
                  </button>
                </div>
              )}

              <div className="hidden xl:flex items-center gap-1.5 text-xs text-slate-500 pl-2 border-l border-slate-200 whitespace-nowrap">
                <span className="font-mono tabular-nums text-slate-700">
                  {sourceInfo.pageCount} → {outputPageCount} hal
                </span>
                {pageDiff < 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-emerald-700">Digabung</span>
                  </>
                )}
              </div>
            </>
          ) : (
            <span className="text-xs text-slate-500">Belum ada dokumen dimuat</span>
          )}
        </div>

        {/* Kanan: Garis Bantu Interaktif & Zoom */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <div className="flex items-center p-0.5 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() =>
                onGuideModeChange(activeGuide === 'header-crop' ? 'none' : 'header-crop')
              }
              disabled={!sourceInfo}
              title="Atur garis bantu titik dua kiri, kolom Kelas, dan batas atas garis pemisah"
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
                activeGuide === 'header-crop'
                  ? 'bg-white text-blue-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <MoveHorizontal className="w-3.5 h-3.5" />
              <span>Header</span>
            </button>

            <button
              type="button"
              onClick={() =>
                onGuideModeChange(activeGuide === 'footer-guide' ? 'none' : 'footer-guide')
              }
              disabled={!sourceInfo}
              title="Atur tinggi area footer yang ikut digeser"
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
                activeGuide === 'footer-guide'
                  ? 'bg-white text-violet-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <MoveVertical className="w-3.5 h-3.5" />
              <span>Footer</span>
            </button>

            {settings.lastPageMode === 'rebalance' ? (
              <button
                type="button"
                onClick={() =>
                  onGuideModeChange(activeGuide === 'rebalance-cut' ? 'none' : 'rebalance-cut')
                }
                disabled={!hasMultiPage}
                title="Pilih batas blok pada halaman sebelumnya yang dipindahkan ke halaman terakhir"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
                  activeGuide === 'rebalance-cut'
                    ? 'bg-white text-amber-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <SplitSquareVertical className="w-3.5 h-3.5" />
                <span>Blok</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() =>
                  onGuideModeChange(activeGuide === 'stitch-crop' ? 'none' : 'stitch-crop')
                }
                disabled={!hasMultiPage}
                title="Atur garis potong halaman terakhir asli"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
                  activeGuide === 'stitch-crop'
                    ? 'bg-white text-red-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Scissors className="w-3.5 h-3.5" />
                <span>Potong</span>
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                onGuideModeChange(activeGuide === 'signature-guide' ? 'none' : 'signature-guide')
              }
              disabled={!sourceInfo}
              title="Atur garis batas ruang tanda tangan & blok Kepala Sekolah"
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
                activeGuide === 'signature-guide'
                  ? 'bg-white text-cyan-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <MoveVertical className="w-3.5 h-3.5" />
              <span>TTD</span>
            </button>
          </div>

          {/* Kontrol Zoom */}
          <div className="flex items-center border border-slate-200 rounded-md bg-white overflow-hidden">
            <button
              type="button"
              onClick={handleZoomOut}
              disabled={!sourceInfo}
              aria-label="Perkecil pratinjau"
              className="p-1.5 text-slate-600 hover:bg-slate-50 disabled:opacity-40 transition-colors"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoomMode('fit')}
              disabled={!sourceInfo}
              title="Sesuaikan dengan lebar layar"
              className={`px-2 py-1 text-xs font-mono tabular-nums border-x border-slate-200 transition-colors disabled:opacity-40 ${
                zoomMode === 'fit'
                  ? 'bg-slate-100 text-slate-900 font-medium'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              {zoomMode === 'fit' ? 'Fit' : `${Math.round(zoomMode * 100)}%`}
            </button>
            <button
              type="button"
              onClick={handleZoomIn}
              disabled={!sourceInfo}
              aria-label="Perbesar pratinjau"
              className="p-1.5 text-slate-600 hover:bg-slate-50 disabled:opacity-40 transition-colors"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            {zoomMode !== 'fit' && (
              <button
                type="button"
                onClick={() => setZoomMode('fit')}
                aria-label="Reset zoom ke pas layar"
                className="p-1.5 text-slate-600 hover:bg-slate-50 border-l border-slate-200 transition-colors"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Area Light-Table Pratinjau */}
      <div
        ref={viewportContainerRef}
        onClick={(e) => {
          if (e.target === viewportContainerRef.current) {
            onSelectImage(null);
          }
        }}
        className="light-table-grid relative flex-1 overflow-auto studio-scroll p-6 sm:p-8 flex flex-col items-center"
      >
        {!sourceInfo ? (
          <div className="my-auto w-full max-w-lg bg-white border border-slate-200 rounded-xl p-8 text-center">
            <div className="mx-auto w-12 h-12 rounded-xl bg-slate-100 text-blue-700 flex items-center justify-center mb-4">
              <FileText className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-semibold text-slate-900 mb-2">
              Meja Pratinjau PDF Siap Cetak
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed mb-6">
              Seret 1 file atau seluruh PDF e-Rapor satu kelas ke sini untuk merapikan margin,
              header, footer, baris nyangkut, posisi blok tanda tangan, serta stempel digital tanpa
              menurunkan ketajaman vektor.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={onTriggerFilePicker}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-700 text-white text-sm font-medium hover:bg-blue-800 transition-colors whitespace-nowrap"
              >
                <FileUp className="w-4 h-4" />
                <span>Pilih File PDF (Bisa Banyak)</span>
              </button>
              <button
                type="button"
                onClick={onLoadSample}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-white border border-slate-300 text-slate-800 text-sm font-medium hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <FileText className="w-4 h-4 text-slate-500" />
                <span>Muat Contoh PDF (3 Hal)</span>
              </button>
            </div>
            <p className="mt-5 text-xs text-slate-500">
              100% proses lokal di browser · Tanpa unggah ke server · Vektor PDF asli terjaga
            </p>
          </div>
        ) : (
          <div className="flex flex-col items-center w-full">
            {/* Pemberitahuan Cepat bila Terdeteksi Baris Nyangkut di Bawah Hal. 1 */}
            {activeGuide === 'none' &&
              !isComparingOriginal &&
              detectedP1OrphanLabel &&
              !settings.moveP1BottomToP2 && (
                <div className="mb-4 w-full max-w-2xl flex items-center justify-between gap-4 px-4 py-2.5 rounded-lg bg-white border border-rose-200 text-xs text-slate-700">
                  <span>
                    Terdeteksi judul{' '}
                    <strong className="font-semibold text-rose-800">
                      &ldquo;{detectedP1OrphanLabel}&rdquo;
                    </strong>{' '}
                    tertinggal sendiri di bawah Hal. 1.
                  </span>
                  <button
                    type="button"
                    onClick={onQuickFixP1Orphan}
                    className="px-3 py-1 rounded-md bg-rose-700 text-white text-[11px] font-medium hover:bg-rose-800 whitespace-nowrap shrink-0 transition-colors"
                  >
                    Pindahkan ke Hal. 2
                  </button>
                </div>
              )}

            {/* Banner Mode Bandingkan Asli */}
            {isComparingOriginal && (
              <div className="mb-4 w-full max-w-2xl flex items-center justify-between gap-4 px-4 py-2.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-700">
                <span>
                  Menampilkan <strong className="font-semibold text-slate-900">PDF Asli</strong>{' '}
                  (sebelum dirapikan) untuk perbandingan.
                </span>
                <button
                  type="button"
                  onClick={() => setCompareOriginal(false)}
                  className="font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0"
                >
                  Kembali ke Hasil
                </button>
              </div>
            )}

            {/* Banner Konteks Garis Bantu */}
            {activeGuide === 'header-crop' && (
              <div className="mb-4 w-full max-w-2xl flex items-center justify-between gap-4 px-4 py-2.5 rounded-lg bg-white border border-blue-200 text-xs text-slate-700">
                <span>
                  <strong className="font-semibold text-blue-800">
                    Garis Bantu Header (Hal. 1 Asli):
                  </strong>{' '}
                  Garis <strong className="text-emerald-700">hijau</strong> = batas kiri titik dua (
                  <code>:</code>), garis <strong className="text-blue-700">biru</strong> = batas
                  kiri kolom Kelas, dan garis bawah dijaga tepat di atas garis pemisah horizontal.
                </span>
                <button
                  type="button"
                  onClick={() => onGuideModeChange('none')}
                  className="font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0"
                >
                  Lihat Hasil
                </button>
              </div>
            )}

            {activeGuide === 'footer-guide' && (
              <div className="mb-4 w-full max-w-2xl flex items-center justify-between gap-4 px-4 py-2.5 rounded-lg bg-white border border-violet-200 text-xs text-slate-700">
                <span>
                  <strong className="font-semibold text-violet-800">
                    Area Footer (Hal. 1 Asli):
                  </strong>{' '}
                  Seret garis ungu tepat di atas garis tipis footer tanpa menyentuh tabel.
                </span>
                <button
                  type="button"
                  onClick={() => onGuideModeChange('none')}
                  className="font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0"
                >
                  Lihat Hasil
                </button>
              </div>
            )}

            {activeGuide === 'signature-guide' && (
              <div className="mb-4 w-full max-w-2xl flex items-center justify-between gap-4 px-4 py-2.5 rounded-lg bg-white border border-cyan-200 text-xs text-slate-700">
                <span>
                  <strong className="font-semibold text-cyan-900">
                    Garis Batas Blok TTD (Hal. {sourceInfo.pageCount} Asli):
                  </strong>{' '}
                  <strong className="text-cyan-700">Biru</strong> = ruang TTD Wali Kelas/Ortu,{' '}
                  <strong className="text-emerald-700">Hijau</strong> = atas blok Kepala Sekolah,{' '}
                  <strong className="text-violet-700">Ungu</strong> = ruang TTD antara tulisan
                  Kepala Sekolah &amp; namanya.
                </span>
                <button
                  type="button"
                  onClick={() => onGuideModeChange('none')}
                  className="font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0"
                >
                  Lihat Hasil
                </button>
              </div>
            )}

            {activeGuide === 'p1-orphan-cut' && (
              <div className="mb-4 w-full max-w-2xl flex items-center justify-between gap-4 px-4 py-2.5 rounded-lg bg-white border border-rose-200 text-xs text-slate-700">
                <span>
                  <strong className="font-semibold text-rose-800">
                    Pilih Baris Nyangkut (Hal. 1 Asli):
                  </strong>{' '}
                  Seret garis atas &amp; bawah merah muda agar mengapit baris{' '}
                  <strong>Mata Pelajaran Kejuruan</strong>.
                </span>
                <button
                  type="button"
                  onClick={() => onGuideModeChange('none')}
                  className="font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0"
                >
                  Lihat Hasil
                </button>
              </div>
            )}

            {activeGuide === 'p2-orphan-insert' && (
              <div className="mb-4 w-full max-w-2xl flex items-center justify-between gap-4 px-4 py-2.5 rounded-lg bg-white border border-indigo-200 text-xs text-slate-700">
                <span>
                  <strong className="font-semibold text-indigo-800">
                    Posisi Sisip (Hal. 2 Asli):
                  </strong>{' '}
                  Seret garis tepat di atas baris pertama tabel Hal. 2 tempat baris pindahan masuk.
                </span>
                <button
                  type="button"
                  onClick={() => onGuideModeChange('none')}
                  className="font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0"
                >
                  Lihat Hasil
                </button>
              </div>
            )}

            {activeGuide === 'stitch-crop' && (
              <div className="mb-4 w-full max-w-2xl flex items-center justify-between gap-4 px-4 py-2.5 rounded-lg bg-white border border-red-200 text-xs text-slate-700">
                <span>
                  <strong className="font-semibold text-red-700">
                    Garis Potong (Hal. {sourceInfo.pageCount} Asli):
                  </strong>{' '}
                  Area merah dibuang (header berulang di atas &amp; footer di bawah); area putih di
                  tengah digabungkan ke halaman sebelumnya.
                </span>
                <button
                  type="button"
                  onClick={() => onGuideModeChange('none')}
                  className="font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0"
                >
                  Lihat Hasil
                </button>
              </div>
            )}

            {activeGuide === 'rebalance-cut' && (
              <div className="mb-4 w-full max-w-2xl flex items-center justify-between gap-4 px-4 py-2.5 rounded-lg bg-white border border-amber-300 text-xs text-slate-700">
                <span>
                  <strong className="font-semibold text-amber-900">
                    Pilih Blok Pindah (Hal. {Math.max(1, sourceInfo.pageCount - 1)} Asli):
                  </strong>{' '}
                  Seret garis atas (di atas Ketidakhadiran/Tanggapan) &amp; garis bawah (di bawah
                  garis penutup kotak Tanggapan).
                </span>
                <button
                  type="button"
                  onClick={() => onGuideModeChange('none')}
                  className="font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0"
                >
                  Lihat Hasil
                </button>
              </div>
            )}

            {/* Lembar Kertas Fisik */}
            <div
              ref={sheetRef}
              onClick={(e) => {
                if (e.target === sheetRef.current || e.target === canvasRef.current) {
                  onSelectImage(null);
                }
              }}
              className="relative bg-white paper-sheet-shadow select-none"
              style={{
                width: renderedSize.w > 0 ? `${renderedSize.w}px` : undefined,
                height: renderedSize.h > 0 ? `${renderedSize.h}px` : undefined,
              }}
            >
              {/* Indikator progres tipis di tepi atas kertas saat menghitung ulang vektor */}
              {isProcessing && (
                <div className="absolute inset-x-0 top-0 h-0.5 bg-blue-600/80 z-20 pointer-events-none" />
              )}

              <canvas ref={canvasRef} className="block" />

              {/* OVERLAY GAMBAR TANDA TANGAN DIGITAL (Seret & Ubah Ukuran Langsung) */}
              {activeGuide === 'none' &&
                !isComparingOriginal &&
                renderedSize.w > 0 &&
                visibleOverlays.map((ov) => {
                  const isSelected = ov.id === selectedImageId;
                  const heightMm = ov.widthMm / Math.max(0.05, ov.aspectRatio);
                  const leftPct = (ov.xMm / paperSpec.widthMm) * 100;
                  const topPct = (ov.yMm / paperSpec.heightMm) * 100;
                  const widthPct = (ov.widthMm / paperSpec.widthMm) * 100;
                  const heightPct = (heightMm / paperSpec.heightMm) * 100;

                  return (
                    <div
                      key={ov.id}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onSelectImage(ov.id);
                        setDragState({
                          type: 'image-move',
                          id: ov.id,
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          origXMm: ov.xMm,
                          origYMm: ov.yMm,
                        });
                      }}
                      title="Seret untuk memindahkan posisi tanda tangan / stempel"
                      className={`absolute cursor-move transition-shadow ${
                        isSelected
                          ? 'ring-2 ring-blue-600 bg-blue-500/5'
                          : 'hover:ring-1 hover:ring-blue-500/70'
                      }`}
                      style={{
                        left: `${leftPct}%`,
                        top: `${topPct}%`,
                        width: `${widthPct}%`,
                        height: `${heightPct}%`,
                      }}
                    >
                      {isSelected && (
                        <>
                          <div className="absolute -top-6 left-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-700 text-white text-[10px] font-mono tabular-nums whitespace-nowrap shadow-xs pointer-events-none">
                            <Move className="w-2.5 h-2.5" />
                            <span>
                              {ov.xMm.toFixed(1)}, {ov.yMm.toFixed(1)} mm · {ov.widthMm.toFixed(0)}{' '}
                              mm
                            </span>
                          </div>
                          <div
                            onPointerDown={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setDragState({
                                type: 'image-resize',
                                id: ov.id,
                                startClientX: e.clientX,
                                origWidthMm: ov.widthMm,
                              });
                            }}
                            title="Seret sudut untuk memperbesar / memperkecil"
                            className="absolute -right-1.5 -bottom-1.5 w-3.5 h-3.5 rounded-sm bg-blue-700 border-2 border-white shadow cursor-nwse-resize"
                          />
                        </>
                      )}
                    </div>
                  );
                })}

              {/* GUIDE 1: HEADER (Titik Dua Kiri + Kolom Kelas Kanan + Batas Bawah) */}
              {activeGuide === 'header-crop' && renderedSize.w > 0 && renderedSize.h > 0 && (
                <>
                  <div
                    className="absolute top-0 bg-emerald-500/12 border-l-2 border-b-2 border-dashed border-emerald-600 pointer-events-none"
                    style={{
                      left: `${leftColonPct}%`,
                      width: `${Math.max(2, headerSplitPct - leftColonPct)}%`,
                      height: `${headerBottomPct}%`,
                    }}
                  >
                    <div className="p-1.5">
                      <span className="px-1.5 py-0.5 rounded bg-emerald-700 text-white text-[10px] font-medium">
                        Titik Dua ({settings.leftColonShiftXMm}mm)
                      </span>
                    </div>
                  </div>

                  <div
                    className="absolute top-0 right-0 bg-blue-600/12 border-l-2 border-b-2 border-dashed border-blue-600 pointer-events-none"
                    style={{
                      left: `${headerSplitPct}%`,
                      height: `${headerBottomPct}%`,
                    }}
                  >
                    <div className="p-1.5 flex justify-end">
                      <span className="px-1.5 py-0.5 rounded bg-blue-700 text-white text-[10px] font-medium">
                        Kolom Kelas ({settings.headerShiftXMm}mm)
                      </span>
                    </div>
                  </div>

                  <div
                    onPointerDown={(e) => {
                      e.preventDefault();
                      setDragState({ type: 'header-left-colon' });
                      handlePointerUpdate({ type: 'header-left-colon' }, e.clientX, e.clientY);
                    }}
                    className="absolute top-0 -translate-x-1/2 px-2 cursor-ew-resize"
                    style={{ left: `${leftColonPct}%`, height: `${headerBottomPct}%` }}
                  >
                    <div className="h-full flex items-center">
                      <div className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-700 text-white text-[10px] font-mono tabular-nums shadow-sm whitespace-nowrap">
                        <GripVertical className="w-3 h-3" />
                        <span>: {settings.leftColonSplitXMm}mm</span>
                      </div>
                    </div>
                  </div>

                  <div
                    onPointerDown={(e) => {
                      e.preventDefault();
                      setDragState({ type: 'header-right-split' });
                      handlePointerUpdate({ type: 'header-right-split' }, e.clientX, e.clientY);
                    }}
                    className="absolute top-0 -translate-x-1/2 px-2 cursor-ew-resize"
                    style={{ left: `${headerSplitPct}%`, height: `${headerBottomPct}%` }}
                  >
                    <div className="h-full flex items-center">
                      <div className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-blue-700 text-white text-[10px] font-mono tabular-nums shadow-sm whitespace-nowrap">
                        <GripVertical className="w-3 h-3" />
                        <span>Kelas: {settings.headerSplitXMm}mm</span>
                      </div>
                    </div>
                  </div>

                  <div
                    onPointerDown={(e) => {
                      e.preventDefault();
                      setDragState({ type: 'header-bottom' });
                      handlePointerUpdate({ type: 'header-bottom' }, e.clientX, e.clientY);
                    }}
                    className="absolute right-0 -translate-y-1/2 py-2 cursor-ns-resize"
                    style={{ left: `${leftColonPct}%`, top: `${headerBottomPct}%` }}
                  >
                    <div className="w-full flex justify-center">
                      <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 text-white text-[10px] font-mono tabular-nums shadow-sm whitespace-nowrap">
                        <GripHorizontal className="w-3 h-3" />
                        <span>Batas Bawah Header: {settings.headerBottomMm}mm</span>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {/* GUIDE 2: FOOTER */}
              {activeGuide === 'footer-guide' && renderedSize.h > 0 && (
                <>
                  <div
                    className="absolute inset-x-0 bottom-0 bg-violet-600/12 border-t-2 border-dashed border-violet-700 pointer-events-none"
                    style={{ top: `${footerTopPct}%` }}
                  >
                    <div className="p-1.5 flex justify-end">
                      <span className="px-2 py-0.5 rounded bg-violet-700 text-white text-[10px] font-medium">
                        Area Footer ({settings.footerHeightMm} mm)
                      </span>
                    </div>
                  </div>

                  <div
                    onPointerDown={(e) => {
                      e.preventDefault();
                      setDragState({ type: 'footer-height' });
                      handlePointerUpdate({ type: 'footer-height' }, e.clientX, e.clientY);
                    }}
                    className="absolute inset-x-0 -translate-y-1/2 py-2 cursor-ns-resize"
                    style={{ top: `${footerTopPct}%` }}
                  >
                    <div className="w-full flex justify-center">
                      <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-violet-700 text-white text-[10px] font-mono tabular-nums shadow-sm whitespace-nowrap">
                        <GripHorizontal className="w-3 h-3" />
                        <span>Tinggi Footer: {settings.footerHeightMm} mm</span>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {/* GUIDE 3: POTONG HALAMAN TERAKHIR */}
              {activeGuide === 'stitch-crop' && renderedSize.h > 0 && (
                <>
                  <div
                    className="crop-discard-hatch absolute inset-x-0 top-0 pointer-events-none"
                    style={{ height: `${stitchTopPct}%` }}
                  >
                    <div className="p-2 flex justify-end">
                      <span className="px-2 py-0.5 rounded bg-red-600/90 text-white text-[11px] font-medium">
                        Header Dibuang ({settings.cropTopMm} mm)
                      </span>
                    </div>
                  </div>

                  <div
                    onPointerDown={(e) => {
                      e.preventDefault();
                      setDragState({ type: 'stitch-top' });
                      handlePointerUpdate({ type: 'stitch-top' }, e.clientX, e.clientY);
                    }}
                    className="absolute inset-x-0 -translate-y-1/2 py-2 cursor-ns-resize"
                    style={{ top: `${stitchTopPct}%` }}
                  >
                    <div className="w-full border-t-2 border-dashed border-red-600 relative">
                      <div className="absolute left-3 -top-3.5 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-600 text-white text-[11px] font-mono tabular-nums shadow-sm">
                        <GripHorizontal className="w-3 h-3" />
                        <span>Potong Atas: {settings.cropTopMm} mm</span>
                      </div>
                    </div>
                  </div>

                  <div
                    className="crop-discard-hatch absolute inset-x-0 bottom-0 pointer-events-none"
                    style={{ top: `${stitchBottomPct}%` }}
                  >
                    <div className="p-1.5 flex justify-end">
                      <span className="px-2 py-0.5 rounded bg-red-600/90 text-white text-[10px] font-medium">
                        Footer Dibuang ({settings.cropBottomMm} mm)
                      </span>
                    </div>
                  </div>

                  <div
                    onPointerDown={(e) => {
                      e.preventDefault();
                      setDragState({ type: 'stitch-bottom' });
                      handlePointerUpdate({ type: 'stitch-bottom' }, e.clientX, e.clientY);
                    }}
                    className="absolute inset-x-0 -translate-y-1/2 py-2 cursor-ns-resize"
                    style={{ top: `${stitchBottomPct}%` }}
                  >
                    <div className="w-full border-t-2 border-dashed border-red-600 relative">
                      <div className="absolute left-3 -top-3 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-600 text-white text-[10px] font-mono tabular-nums shadow-sm">
                        <GripHorizontal className="w-3 h-3" />
                        <span>Potong Bawah: {settings.cropBottomMm} mm</span>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {/* GUIDE 4: BATAS PINDAH BLOK HAL. N-1 → HAL. N */}
              {activeGuide === 'rebalance-cut' && renderedSize.h > 0 && (
                <>
                  <div
                    className="absolute inset-x-0 bg-amber-500/14 border-y-2 border-dashed border-amber-600 pointer-events-none"
                    style={{
                      top: `${rebalanceTopPct}%`,
                      height: `${Math.max(2, rebalanceBottomPct - rebalanceTopPct)}%`,
                    }}
                  >
                    <div className="p-2 flex justify-end">
                      <span className="px-2 py-0.5 rounded bg-amber-700 text-white text-[11px] font-medium">
                        Dipindahkan ke Hal. {sourceInfo.pageCount}
                      </span>
                    </div>
                  </div>

                  <div
                    onPointerDown={(e) => {
                      e.preventDefault();
                      setDragState({ type: 'rebalance-cut' });
                      handlePointerUpdate({ type: 'rebalance-cut' }, e.clientX, e.clientY);
                    }}
                    className="absolute inset-x-0 -translate-y-1/2 py-2 cursor-ns-resize"
                    style={{ top: `${rebalanceTopPct}%` }}
                  >
                    <div className="w-full flex justify-start pl-3">
                      <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-700 text-white text-[11px] font-mono tabular-nums shadow-sm">
                        <GripHorizontal className="w-3 h-3" />
                        <span>Mulai Pindah: {settings.rebalanceCutFromTopMm} mm</span>
                      </div>
                    </div>
                  </div>

                  <div
                    onPointerDown={(e) => {
                      e.preventDefault();
                      setDragState({ type: 'rebalance-bottom' });
                      handlePointerUpdate({ type: 'rebalance-bottom' }, e.clientX, e.clientY);
                    }}
                    className="absolute inset-x-0 -translate-y-1/2 py-2 cursor-ns-resize"
                    style={{ top: `${rebalanceBottomPct}%` }}
                  >
                    <div className="w-full flex justify-start pl-3">
                      <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-800 text-white text-[11px] font-mono tabular-nums shadow-sm">
                        <GripHorizontal className="w-3 h-3" />
                        <span>Batas Bawah: {settings.rebalanceBottomMm} mm</span>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {/* GUIDE 5: GARIS BATAS INTERNAL BLOK TANDA TANGAN */}
              {activeGuide === 'signature-guide' && renderedSize.h > 0 && (
                <>
                  <div
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setDragState({ type: 'sig-row1-split' });
                      handlePointerUpdate({ type: 'sig-row1-split' }, e.clientX, e.clientY);
                    }}
                    className="absolute inset-x-0 -translate-y-1/2 py-3 cursor-ns-resize touch-none z-10"
                    style={{ top: `${sigRow1SplitPct}%` }}
                  >
                    <div className="w-full border-t-2 border-dashed border-cyan-600 relative">
                      <div className="absolute left-3 -top-3.5 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-700 text-white text-[10px] font-mono tabular-nums shadow-sm whitespace-nowrap">
                        <GripHorizontal className="w-3 h-3" />
                        <span>Ruang TTD Wali Kelas / Ortu: {settings.sigRow1SplitMm} mm</span>
                      </div>
                    </div>
                  </div>

                  <div
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setDragState({ type: 'sig-principal-split' });
                      handlePointerUpdate({ type: 'sig-principal-split' }, e.clientX, e.clientY);
                    }}
                    className="absolute inset-x-0 -translate-y-1/2 py-3 cursor-ns-resize touch-none z-10"
                    style={{ top: `${sigPrincipalSplitPct}%` }}
                  >
                    <div className="w-full border-t-2 border-dashed border-emerald-600 relative">
                      <div className="absolute right-3 -top-3.5 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-700 text-white text-[10px] font-mono tabular-nums shadow-sm whitespace-nowrap">
                        <GripHorizontal className="w-3 h-3" />
                        <span>Batas Atas Kepala Sekolah: {settings.sigPrincipalSplitMm} mm</span>
                      </div>
                    </div>
                  </div>

                  <div
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setDragState({ type: 'sig-principal-sign-split' });
                      handlePointerUpdate(
                        { type: 'sig-principal-sign-split' },
                        e.clientX,
                        e.clientY
                      );
                    }}
                    className="absolute inset-x-0 -translate-y-1/2 py-3 cursor-ns-resize touch-none z-10"
                    style={{ top: `${sigPrincipalSignSplitPct}%` }}
                  >
                    <div className="w-full border-t-2 border-dashed border-violet-600 relative">
                      <div className="absolute left-3 -top-3.5 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-violet-700 text-white text-[10px] font-mono tabular-nums shadow-sm whitespace-nowrap">
                        <GripHorizontal className="w-3 h-3" />
                        <span>
                          Ruang TTD Kepala Sekolah: {settings.sigPrincipalSignSplitMm} mm
                        </span>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {/* GUIDE 6: PILIH BARIS NYANGKUT BAWAH HAL. 1 → HAL. 2 */}
              {activeGuide === 'p1-orphan-cut' && renderedSize.h > 0 && (
                <>
                  <div
                    className="absolute inset-x-0 bg-rose-500/18 border-y-2 border-dashed border-rose-600 pointer-events-none"
                    style={{
                      top: `${p1OrphanTopPct}%`,
                      height: `${Math.max(1.2, p1OrphanBottomPct - p1OrphanTopPct)}%`,
                    }}
                  />
                  <div
                    onPointerDown={(e) => {
                      e.preventDefault();
                      setDragState({ type: 'p1-orphan-top' });
                      handlePointerUpdate({ type: 'p1-orphan-top' }, e.clientX, e.clientY);
                    }}
                    className="absolute inset-x-0 -translate-y-1/2 py-2 cursor-ns-resize"
                    style={{ top: `${p1OrphanTopPct}%` }}
                  >
                    <div className="w-full flex justify-start pl-3">
                      <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-700 text-white text-[10px] font-mono tabular-nums shadow-sm whitespace-nowrap">
                        <GripHorizontal className="w-3 h-3" />
                        <span>Atas Baris: {settings.p1MoveTopMm} mm</span>
                      </div>
                    </div>
                  </div>
                  <div
                    onPointerDown={(e) => {
                      e.preventDefault();
                      setDragState({ type: 'p1-orphan-bottom' });
                      handlePointerUpdate({ type: 'p1-orphan-bottom' }, e.clientX, e.clientY);
                    }}
                    className="absolute inset-x-0 -translate-y-1/2 py-2 cursor-ns-resize"
                    style={{ top: `${p1OrphanBottomPct}%` }}
                  >
                    <div className="w-full flex justify-end pr-3">
                      <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-800 text-white text-[10px] font-mono tabular-nums shadow-sm whitespace-nowrap">
                        <GripHorizontal className="w-3 h-3" />
                        <span>Bawah Baris: {settings.p1MoveBottomMm} mm</span>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {/* GUIDE 7: POSISI SISIP BARIS PINDAHAN DI HAL. 2 */}
              {activeGuide === 'p2-orphan-insert' && renderedSize.h > 0 && (
                <div
                  onPointerDown={(e) => {
                    e.preventDefault();
                    setDragState({ type: 'p2-orphan-insert' });
                    handlePointerUpdate({ type: 'p2-orphan-insert' }, e.clientX, e.clientY);
                  }}
                  className="absolute inset-x-0 -translate-y-1/2 py-2 cursor-ns-resize"
                  style={{ top: `${p2OrphanInsertPct}%` }}
                >
                  <div className="w-full border-t-2 border-dashed border-indigo-600 relative">
                    <div className="absolute left-3 -top-3.5 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-700 text-white text-[10px] font-mono tabular-nums shadow-sm whitespace-nowrap">
                      <GripHorizontal className="w-3 h-3" />
                      <span>Sisip di Hal. 2: {settings.p1InsertOnP2FromTopMm} mm dari atas</span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Metadata Bersih (Zero-Pill) & Pemilih Cepat Halaman */}
            <div className="mt-4 flex flex-col items-center gap-3">
              <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
                {isComparingOriginal ? (
                  <span>
                    Dokumen Asli · {sourceInfo.firstPageWidthMm} × {sourceInfo.firstPageHeightMm} mm
                  </span>
                ) : activeGuide === 'none' ? (
                  <>
                    <span>
                      {paperSpec.shortLabel} ({paperSpec.widthMm} × {paperSpec.heightMm} mm)
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Skala {settings.scalePercent}%</span>
                    {settings.fixLeftColon && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-emerald-700 font-medium">
                          Titik Dua {settings.leftColonShiftXMm}mm
                        </span>
                      </>
                    )}
                    {settings.fixRightHeader && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-blue-700 font-medium">
                          Kelas {settings.headerShiftXMm}mm
                        </span>
                      </>
                    )}
                    {settings.fixFooter && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-violet-700 font-medium">
                          Footer {settings.footerShiftYMm}mm
                        </span>
                      </>
                    )}
                    {settings.moveP1BottomToP2 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-rose-700 font-medium">Hal 1→2</span>
                      </>
                    )}
                  </>
                ) : (
                  <span>Seret garis bantu langsung pada pratinjau halaman asli</span>
                )}
              </div>

              {activeGuide === 'none' && activeMaxPages > 1 && (
                <div className="flex items-center gap-1 p-1 rounded-lg bg-white border border-slate-200 shadow-xs">
                  {Array.from({ length: activeMaxPages }, (_, idx) => {
                    const pageNum = idx + 1;
                    const active = pageNum === displayedPage;
                    const isLastOutput =
                      !isComparingOriginal && pageNum === outputPageCount && hasMultiPage;
                    const suffix =
                      isLastOutput && settings.lastPageMode === 'stitch'
                        ? ' (Gabung)'
                        : isLastOutput && settings.lastPageMode === 'rebalance'
                          ? ' (Pindah)'
                          : '';
                    return (
                      <button
                        key={pageNum}
                        type="button"
                        onClick={() => onPageChange(pageNum)}
                        className={`px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        Hal. {pageNum}
                        {suffix}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
