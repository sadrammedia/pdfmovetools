/**
 * RaporLayout Fixer — Lossless Vector PDF Processing Engine
 *
 * Menggunakan `pdf-lib` (`embedPage` & `drawPage` dengan `boundingBox`)
 * untuk mempertahankan 100% struktur vektor asli PDF tanpa rasterisasi:
 * - Skala & Offset halaman (A4 / F4)
 * - Geser titik dua kolom identitas kiri (`: Nama Murid`) secara terpisah
 * - Geser kolom identitas kanan (`Kelas s.d. Tahun Ajaran`) tanpa memotong garis pemisah
 * - Geser posisi vertikal footer (`Halaman : X`) ke bawah/atas
 * - Mode Halaman Terakhir: Smart Stitch (gabung N → N-1) atau Pindah Blok (seimbangkan N-1 → N)
 * - Penyisipan gambar tanda tangan/stempel digital (PNG transparan & JPG) secara native
 */

import { PDFDocument, rgb } from 'pdf-lib';

/** Konversi standar PDF: 1 inci = 72 pt = 25.4 mm */
export const PT_PER_MM = 72 / 25.4;

export function mmToPt(mm: number): number {
  return mm * PT_PER_MM;
}

export function ptToMm(pt: number): number {
  return pt / PT_PER_MM;
}

export type PaperSizeKey = 'A4' | 'F4';

export type LastPageMode = 'stitch' | 'rebalance' | 'none';

export type RebalanceAutoAnchor = 'manual' | 'ketidakhadiran' | 'tanggapan';

export interface PaperSpec {
  key: PaperSizeKey;
  label: string;
  shortLabel: string;
  widthMm: number;
  heightMm: number;
  widthPt: number;
  heightPt: number;
}

export const PAPER_SPECS: Record<PaperSizeKey, PaperSpec> = {
  A4: {
    key: 'A4',
    label: 'A4 (210 × 297 mm)',
    shortLabel: 'A4',
    widthMm: 210,
    heightMm: 297,
    widthPt: mmToPt(210),
    heightPt: mmToPt(297),
  },
  F4: {
    key: 'F4',
    label: 'F4 / Folio (215 × 330 mm)',
    shortLabel: 'F4 / Folio',
    widthMm: 215,
    heightMm: 330,
    widthPt: mmToPt(215),
    heightPt: mmToPt(330),
  },
};

export interface ImageOverlay {
  id: string;
  name: string;
  format: 'png' | 'jpg';
  bytes: Uint8Array;
  previewUrl: string;
  /** Rasio lebar / tinggi asli gambar untuk menjaga proporsi tanpa distorsi */
  aspectRatio: number;
  /** Target halaman output (1-indexed), atau 'all' untuk semua halaman */
  pageTarget: number | 'all';
  /** Jarak tepi kiri gambar dari tepi kiri kertas output (mm) */
  xMm: number;
  /** Jarak tepi atas gambar dari tepi atas kertas output (mm) */
  yMm: number;
  /** Lebar gambar pada kertas output (mm) */
  widthMm: number;
  /** Opasitas 0.1 - 1.0 */
  opacity: number;
}

export interface LayoutSettings {
  /** Ukuran kertas target: A4 atau F4/Folio */
  paperSize: PaperSizeKey;
  /** Skala konten seluruh halaman dalam persen (85 - 100, default 95) */
  scalePercent: number;
  /** Geser horizontal seluruh halaman dalam mm (+ ke kanan, - ke kiri) */
  offsetXMm: number;
  /** Naikkan konten / pangkas margin atas seluruh halaman dalam mm (+ naik ke atas) */
  offsetYMm: number;

  /** Koreksi kolom identitas kiri: geser blok titik dua (`: Nama Murid ...`) lebih dekat ke label */
  fixLeftColon: boolean;
  /** Pergeseran horizontal blok titik dua kiri dalam mm (negatif = geser ke kiri) */
  leftColonShiftXMm: number;
  /** Batas kiri area potong titik dua kiri dalam mm dari tepi kiri halaman asli */
  leftColonSplitXMm: number;

  /** Koreksi kolom identitas kanan (`Kelas / Fase / Semester / Tahun Ajaran`) */
  fixRightHeader: boolean;
  /** Pergeseran horizontal kolom header kanan dalam mm (negatif = geser ke kiri) */
  headerShiftXMm: number;
  /** Batas kiri area potong header kanan dalam mm dari tepi kiri halaman asli */
  headerSplitXMm: number;
  /** Batas bawah bersama area potong header (mm dari tepi atas halaman asli, HARUS di atas garis pemisah) */
  headerBottomMm: number;

  /** Koreksi posisi & lebar footer halaman (`XII ... | Halaman : X`) */
  fixFooter: boolean;
  /** Tinggi zona footer dari tepi paling bawah halaman asli (mm) mencakup garis tipis footer */
  footerHeightMm: number;
  /** Pergeseran vertikal footer dalam mm (negatif = turun ke bawah mendekati tepi kertas) */
  footerShiftYMm: number;
  /** Panjang / lebar horizontal area & garis footer dalam persen (75 - 110%, default 100%) */
  footerScaleXPercent: number;
  /** Geser horizontal footer (kiri/kanan) dalam mm */
  footerShiftXMm: number;

  /** Mode penanganan halaman terakhir: gabung (stitch), pindah blok (rebalance), atau nonaktif */
  lastPageMode: LastPageMode;
  /** Batas potong atas halaman terakhir asli (mm dari atas) untuk membuang header berulang */
  cropTopMm: number;
  /** Batas potong bawah halaman terakhir asli (mm dari bawah) untuk membuang footer Hal. N saat digabung */
  cropBottomMm: number;
  /** Posisi vertikal tempelan (Y) di halaman N - 1 (mm dari bawah kertas ke tepi atas blok tempelan) */
  stitchYMm: number;

  /** Untuk mode 'rebalance': jarak potong atas dari tepi atas halaman N - 1 (mis. di atas Ketidakhadiran / Tanggapan) */
  rebalanceCutFromTopMm: number;
  /** Untuk mode 'rebalance': batas bawah blok pindahan dari tepi bawah halaman N - 1 (dijaga di bawah garis penutup kotak!) */
  rebalanceBottomMm: number;
  /** Untuk mode 'rebalance': jarak vertikal antara blok pindahan dan blok tanda tangan pada halaman N (mm) */
  rebalanceGapMm: number;
  /** Mode penyesuaian otomatis posisi awal blok pindah saat berganti file PDF siswa lain */
  rebalanceAutoAnchor: RebalanceAutoAnchor;

  /** Geser vertikal seluruh blok tanda tangan (mm, + turun, - naik) pada mode Asli */
  sigTopShiftMm: number;
  /** Tambah/kurangi ruang kosong TTD antara label (Orang Tua / Wali Kelas) dan nama (mm, + lebih renggang) */
  sigRow1GapMm: number;
  /** Tambah/kurangi jarak vertikal ke blok Kepala Sekolah + stempel (mm, + turun lebih jauh) */
  sigPrincipalGapMm: number;
  /** Tambah/kurangi ruang kosong TTD di dalam blok Kepala Sekolah antara label "Kepala Sekolah" & namanya (mm) */
  sigPrincipalSignGapMm: number;
  /** Posisi garis potong ruang TTD baris 1 (mm dari tepi atas Hal. Terakhir asli) */
  sigRow1SplitMm: number;
  /** Posisi garis potong atas blok Kepala Sekolah (mm dari tepi atas Hal. Terakhir asli) */
  sigPrincipalSplitMm: number;
  /** Posisi garis potong ruang TTD Kepala Sekolah di antara tulisan "Kepala Sekolah" & namanya (mm dari atas Hal. Terakhir) */
  sigPrincipalSignSplitMm: number;

  /** Pindahkan baris nyangkut di bawah Hal. 1 (mis. "Mata Pelajaran Kejuruan") ke atas tabel Hal. 2 */
  moveP1BottomToP2: boolean;
  /** Batas atas baris yang dipindah dari Hal. 1 (mm dari tepi atas Hal. 1 asli) */
  p1MoveTopMm: number;
  /** Batas bawah baris yang dipindah dari Hal. 1 (mm dari tepi atas Hal. 1 asli) */
  p1MoveBottomMm: number;
  /** Posisi sisip di Hal. 2 (mm dari tepi atas Hal. 2 asli); konten di bawahnya otomatis bergeser turun */
  p1InsertOnP2FromTopMm: number;
}

export const DEFAULT_LAYOUT_SETTINGS: LayoutSettings = {
  paperSize: 'F4',
  scalePercent: 95,
  offsetXMm: -3,
  offsetYMm: 16,

  fixLeftColon: false,
  leftColonShiftXMm: -10,
  leftColonSplitXMm: 52,

  fixRightHeader: true,
  headerShiftXMm: -10,
  headerSplitXMm: 122,
  headerBottomMm: 57,

  fixFooter: false,
  footerHeightMm: 20,
  footerShiftYMm: -24,
  footerScaleXPercent: 100,
  footerShiftXMm: 0,

  lastPageMode: 'stitch',
  cropTopMm: 72,
  cropBottomMm: 20,
  stitchYMm: 122,

  rebalanceCutFromTopMm: 165,
  rebalanceBottomMm: 21,
  rebalanceGapMm: 8,
  rebalanceAutoAnchor: 'manual',

  sigTopShiftMm: 0,
  sigRow1GapMm: 0,
  sigPrincipalGapMm: 0,
  sigPrincipalSignGapMm: 0,
  sigRow1SplitMm: 95,
  sigPrincipalSplitMm: 120,
  sigPrincipalSignSplitMm: 138,

  moveP1BottomToP2: false,
  p1MoveTopMm: 245,
  p1MoveBottomMm: 254,
  p1InsertOnP2FromTopMm: 64,
};

export interface SourcePdfInfo {
  pageCount: number;
  firstPageWidthMm: number;
  firstPageHeightMm: number;
  lastPageWidthMm: number;
  lastPageHeightMm: number;
  prevPageWidthMm: number;
  prevPageHeightMm: number;
}

export interface ProcessPdfResult {
  bytes: Uint8Array;
  originalPageCount: number;
  outputPageCount: number;
  stitched: boolean;
  rebalanced: boolean;
  paperSpec: PaperSpec;
}

type PdfLibPage = ReturnType<PDFDocument['getPages']>[number];

/**
 * Mengambil bounding box aktif halaman PDF (CropBox jika tersedia, fallback ke MediaBox)
 * agar sistem koordinat `pdf-lib` 100% selaras dengan tampilan `PDF.js`.
 */
function getEffectivePageBox(page: PdfLibPage) {
  const cropBox = page.getCropBox();
  if (cropBox && cropBox.width > 0 && cropBox.height > 0) {
    return cropBox;
  }
  return page.getMediaBox();
}

/**
 * Membaca metadata dimensi & jumlah halaman PDF sumber tanpa mengubah isi file asli.
 */
export async function inspectSourcePdf(sourceBytes: Uint8Array): Promise<SourcePdfInfo> {
  const srcDoc = await PDFDocument.load(sourceBytes, {
    ignoreEncryption: true,
  });
  const pages = srcDoc.getPages();
  if (pages.length === 0) {
    throw new Error('File PDF tidak memiliki halaman yang dapat diproses.');
  }

  const firstBox = getEffectivePageBox(pages[0]);
  const lastBox = getEffectivePageBox(pages[pages.length - 1]);
  const prevBox = getEffectivePageBox(pages[Math.max(0, pages.length - 2)]);

  return {
    pageCount: pages.length,
    firstPageWidthMm: Math.round(ptToMm(firstBox.width) * 10) / 10,
    firstPageHeightMm: Math.round(ptToMm(firstBox.height) * 10) / 10,
    lastPageWidthMm: Math.round(ptToMm(lastBox.width) * 10) / 10,
    lastPageHeightMm: Math.round(ptToMm(lastBox.height) * 10) / 10,
    prevPageWidthMm: Math.round(ptToMm(prevBox.width) * 10) / 10,
    prevPageHeightMm: Math.round(ptToMm(prevBox.height) * 10) / 10,
  };
}

/**
 * Menerapkan pergeseran lossless vektor pada:
 * 1) Blok titik dua kolom kiri (`: Nama Murid ...`), dan
 * 2) Blok kolom kanan (`Kelas ... Tahun Ajaran`),
 * dengan batas bawah bersama (`headerBottomMm`) yang dijaga tetap DI ATAS garis pemisah horizontal
 * sehingga garis pemisah tidak pernah terpotong atau memendek.
 */
async function applyHeaderAdjustments(
  outDoc: PDFDocument,
  srcPage: PdfLibPage,
  outPage: PdfLibPage,
  srcBox: { x: number; y: number; width: number; height: number },
  drawX: number,
  drawY: number,
  scale: number,
  outW: number,
  settings: LayoutSettings
) {
  const cutBottomPt = srcBox.y + srcBox.height - mmToPt(settings.headerBottomMm);
  const safeBottom = Math.max(srcBox.y + 10, Math.min(srcBox.y + srcBox.height - 10, cutBottomPt));
  const safeTop = srcBox.y + srcBox.height;

  const rightSplitPt = Math.max(
    srcBox.x + 20,
    Math.min(srcBox.x + srcBox.width - 10, srcBox.x + mmToPt(settings.headerSplitXMm))
  );

  // A. Geser blok titik dua kolom kiri (`: ALGA WAHYU ADITYA ...`)
  if (settings.fixLeftColon && Math.abs(settings.leftColonShiftXMm) > 0.01) {
    const leftStartPt = Math.max(
      srcBox.x + 10,
      Math.min(rightSplitPt - 8, srcBox.x + mmToPt(settings.leftColonSplitXMm))
    );

    if (rightSplitPt > leftStartPt + 6) {
      const embeddedLeftCol = await outDoc.embedPage(srcPage, {
        left: leftStartPt,
        bottom: safeBottom,
        right: rightSplitPt,
        top: safeTop,
      });

      const origX = drawX + (leftStartPt - srcBox.x) * scale;
      const origY = drawY + (safeBottom - srcBox.y) * scale;
      const origW = (rightSplitPt - leftStartPt) * scale;
      const origH = (safeTop - safeBottom) * scale;

      // Tutup posisi lama blok titik dua (ekspansi HANYA ke atas, tidak pernah turun ke garis pemisah)
      outPage.drawRectangle({
        x: origX,
        y: origY,
        width: origW,
        height: origH + 4,
        color: rgb(1, 1, 1),
      });

      outPage.drawPage(embeddedLeftCol, {
        x: origX + mmToPt(settings.leftColonShiftXMm),
        y: origY,
        xScale: scale,
        yScale: scale,
      });
    }
  }

  // B. Geser kolom header kanan (`Kelas / Fase / Semester / Tahun Ajaran`)
  if (settings.fixRightHeader && Math.abs(settings.headerShiftXMm) > 0.01) {
    const safeRight = srcBox.x + srcBox.width;
    const embeddedRightHeader = await outDoc.embedPage(srcPage, {
      left: rightSplitPt,
      bottom: safeBottom,
      right: safeRight,
      top: safeTop,
    });

    const origX = drawX + (rightSplitPt - srcBox.x) * scale;
    const origY = drawY + (safeBottom - srcBox.y) * scale;
    const origW = (safeRight - rightSplitPt) * scale;
    const origH = (safeTop - safeBottom) * scale;

    // Tutup posisi lama kolom kanan sampai tepi kanan kertas (ekspansi HANYA ke atas & kanan)
    outPage.drawRectangle({
      x: origX,
      y: origY,
      width: Math.max(origW, outW - origX + 4),
      height: origH + 4,
      color: rgb(1, 1, 1),
    });

    outPage.drawPage(embeddedRightHeader, {
      x: origX + mmToPt(settings.headerShiftXMm),
      y: origY,
      xScale: scale,
      yScale: scale,
    });
  }
}

/**
 * Memotong strip footer dari halaman sumber dan menyiapkan fungsi gambar ulang
 * agar posisi lama bisa dibersihkan terlebih dahulu sebelum konten/tempelan digambar,
 * lalu footer baru digambar bersih di tepi bawah kertas.
 */
async function prepareFooterShift(
  outDoc: PDFDocument,
  srcPage: PdfLibPage,
  srcBox: { x: number; y: number; width: number; height: number },
  drawX: number,
  drawY: number,
  scale: number,
  outW: number,
  settings: LayoutSettings,
  maxBandHeightMm?: number
) {
  const hasFooterTransform =
    Math.abs(settings.footerShiftYMm) > 0.01 ||
    Math.abs(settings.footerShiftXMm) > 0.01 ||
    Math.abs(settings.footerScaleXPercent - 100) > 0.01;

  if (!settings.fixFooter || !hasFooterTransform) {
    return null;
  }

  // Batasi tinggi potongan footer agar tidak pernah melewati batas bawah blok yang dipindahkan
  // (mencegah garis bawah kotak Tanggapan Orang Tua tergambar ulang di atas garis footer!)
  const cappedHeightMm =
    maxBandHeightMm !== undefined
      ? Math.min(settings.footerHeightMm, maxBandHeightMm)
      : settings.footerHeightMm;

  const footerBandPt = Math.max(
    mmToPt(6),
    Math.min(srcBox.height * 0.32, mmToPt(cappedHeightMm))
  );
  const eraseBandPt = Math.max(
    footerBandPt,
    Math.min(srcBox.height * 0.32, mmToPt(settings.footerHeightMm))
  );
  const footerTopPt = srcBox.y + footerBandPt;

  const embeddedFooter = await outDoc.embedPage(srcPage, {
    left: srcBox.x,
    bottom: srcBox.y,
    right: srcBox.x + srcBox.width,
    top: footerTopPt,
  });

  const origFooterY = drawY;
  const origFooterH = eraseBandPt * scale;
  const scaleXRatio = Math.max(0.7, Math.min(1.15, settings.footerScaleXPercent / 100));
  // Tambatkan perubahan panjang garis footer pada margin kiri (~18mm) agar ujung kiri tetap sejajar
  // sementara ujung kanan garis & teks Halaman memendek/memanjang secara mulus
  const leftMarginAnchorPt = mmToPt(18) * scale;
  const shiftedFooterX =
    drawX + leftMarginAnchorPt * (1 - scaleXRatio) + mmToPt(settings.footerShiftXMm);
  const shiftedFooterY = origFooterY + mmToPt(settings.footerShiftYMm);

  return {
    eraseOriginal: (outPage: PdfLibPage) => {
      outPage.drawRectangle({
        x: 0,
        y: origFooterY - 2,
        width: outW,
        height: origFooterH + 2,
        color: rgb(1, 1, 1),
      });
    },
    drawShifted: (outPage: PdfLibPage) => {
      outPage.drawPage(embeddedFooter, {
        x: shiftedFooterX,
        y: shiftedFooterY,
        xScale: scale * scaleXRatio,
        yScale: scale,
      });
    },
  };
}

/**
 * Menggambar blok isi tanda tangan secara lossless vektor dengan dukungan pengaturan jarak internal:
 * - Band A: Label atas (`Tasikmalaya, ...`, `Orang Tua Murid`, `Wali Kelas`)
 * - Band B: Nama & NIP Baris 1 (`............`, `Nama Wali Kelas`, `NIP`) — digeser oleh `sigRow1GapMm`
 * - Band C: Blok Kepala Sekolah + stempel + Nama & NIP — digeser oleh `sigPrincipalGapMm`
 * Jika kedua jarak internal = 0, seluruh blok digambar utuh sebagai 1 potongan vektor tanpa irisan.
 */
async function drawSegmentedSignatureBody(
  outDoc: PDFDocument,
  lastSrcPage: PdfLibPage,
  targetOutPage: PdfLibPage,
  lastBox: { x: number; y: number; width: number; height: number },
  srcBottomY: number,
  srcTopY: number,
  destX: number,
  destTopY: number,
  scale: number,
  settings: LayoutSettings
): Promise<void> {
  if (srcTopY - srcBottomY < 2) return;

  const hasRow1Gap = Math.abs(settings.sigRow1GapMm) > 0.01;
  const hasPrincipalGap = Math.abs(settings.sigPrincipalGapMm) > 0.01;
  const hasPrincipalSignGap = Math.abs(settings.sigPrincipalSignGapMm) > 0.01;

  if (!hasRow1Gap && !hasPrincipalGap && !hasPrincipalSignGap) {
    const embeddedFull = await outDoc.embedPage(lastSrcPage, {
      left: lastBox.x,
      bottom: srcBottomY,
      right: lastBox.x + lastBox.width,
      top: srcTopY,
    });
    const drawnH = embeddedFull.height * scale;
    targetOutPage.drawPage(embeddedFull, {
      x: destX,
      y: destTopY - drawnH,
      xScale: scale,
      yScale: scale,
    });
    return;
  }

  const rawSplit1Y = lastBox.y + lastBox.height - mmToPt(settings.sigRow1SplitMm);
  const rawSplit2Y = lastBox.y + lastBox.height - mmToPt(settings.sigPrincipalSplitMm);
  const rawSplit3Y = lastBox.y + lastBox.height - mmToPt(settings.sigPrincipalSignSplitMm);

  // Pastikan urutan vertikal selalu valid: srcBottomY < split3Y < split2Y < split1Y < srcTopY
  const split1Y = Math.max(srcBottomY + mmToPt(12), Math.min(srcTopY - mmToPt(4), rawSplit1Y));
  const split2Y = Math.max(srcBottomY + mmToPt(8), Math.min(split1Y - mmToPt(4), rawSplit2Y));
  const split3Y = Math.max(srcBottomY + mmToPt(4), Math.min(split2Y - mmToPt(4), rawSplit3Y));

  let cursorTopY = destTopY;

  // Band A: Tanggal, Orang Tua Murid, Wali Kelas
  if (srcTopY - split1Y > 1) {
    const bandA = await outDoc.embedPage(lastSrcPage, {
      left: lastBox.x,
      bottom: split1Y,
      right: lastBox.x + lastBox.width,
      top: srcTopY,
    });
    const hA = bandA.height * scale;
    targetOutPage.drawPage(bandA, {
      x: destX,
      y: cursorTopY - hA,
      xScale: scale,
      yScale: scale,
    });
    cursorTopY -= hA;
  }

  // Tambah/kurangi ruang kosong TTD Baris 1 (+ = dorong nama ke bawah)
  cursorTopY -= mmToPt(settings.sigRow1GapMm);

  // Band B: Garis titik-titik Orang Tua, Nama Wali Kelas, & NIP Wali Kelas
  if (split1Y - split2Y > 1) {
    const bandB = await outDoc.embedPage(lastSrcPage, {
      left: lastBox.x,
      bottom: split2Y,
      right: lastBox.x + lastBox.width,
      top: split1Y,
    });
    const hB = bandB.height * scale;
    targetOutPage.drawPage(bandB, {
      x: destX,
      y: cursorTopY - hB,
      xScale: scale,
      yScale: scale,
    });
    cursorTopY -= hB;
  }

  // Tambah/kurangi jarak ke blok Kepala Sekolah (+ = dorong blok Kepsek ke bawah)
  cursorTopY -= mmToPt(settings.sigPrincipalGapMm);

  // Band C: Blok Kepala Sekolah
  if (hasPrincipalSignGap && split2Y - split3Y > 1 && split3Y - srcBottomY > 1) {
    // Band C1: Label "Kepala Sekolah" (dan "Mengetahui," bila ada)
    const bandC1 = await outDoc.embedPage(lastSrcPage, {
      left: lastBox.x,
      bottom: split3Y,
      right: lastBox.x + lastBox.width,
      top: split2Y,
    });
    const hC1 = bandC1.height * scale;
    targetOutPage.drawPage(bandC1, {
      x: destX,
      y: cursorTopY - hC1,
      xScale: scale,
      yScale: scale,
    });
    cursorTopY -= hC1;

    // Tambah/kurangi ruang kosong TTD di dalam blok Kepala Sekolah (+ = dorong nama & NIP ke bawah)
    cursorTopY -= mmToPt(settings.sigPrincipalSignGapMm);

    // Band C2: Nama Kepala Sekolah & NIP
    const bandC2 = await outDoc.embedPage(lastSrcPage, {
      left: lastBox.x,
      bottom: srcBottomY,
      right: lastBox.x + lastBox.width,
      top: split3Y,
    });
    const hC2 = bandC2.height * scale;
    targetOutPage.drawPage(bandC2, {
      x: destX,
      y: cursorTopY - hC2,
      xScale: scale,
      yScale: scale,
    });
  } else if (split2Y - srcBottomY > 1) {
    // Jika ruang TTD Kepala Sekolah = 0, gambar blok Kepala Sekolah utuh tanpa diiris
    const bandC = await outDoc.embedPage(lastSrcPage, {
      left: lastBox.x,
      bottom: srcBottomY,
      right: lastBox.x + lastBox.width,
      top: split2Y,
    });
    const hC = bandC.height * scale;
    targetOutPage.drawPage(bandC, {
      x: destX,
      y: cursorTopY - hC,
      xScale: scale,
      yScale: scale,
    });
  }
}

/**
 * Memproses ulang PDF e-Rapor secara 100% lossless vektor menggunakan `pdf-lib`.
 */
export async function processRaporPdf(
  sourceBytes: Uint8Array,
  settings: LayoutSettings,
  imageOverlays: ImageOverlay[] = []
): Promise<ProcessPdfResult> {
  const srcDoc = await PDFDocument.load(sourceBytes, {
    ignoreEncryption: true,
  });
  const srcPages = srcDoc.getPages();
  const originalPageCount = srcPages.length;

  if (originalPageCount === 0) {
    throw new Error('File PDF tidak memiliki halaman.');
  }

  const outDoc = await PDFDocument.create();
  const paperSpec = PAPER_SPECS[settings.paperSize];
  const outW = paperSpec.widthPt;
  const outH = paperSpec.heightPt;

  const scale = settings.scalePercent / 100;
  const offsetXPt = mmToPt(settings.offsetXMm);
  const offsetYPt = mmToPt(settings.offsetYMm);

  const effectiveMode: LastPageMode =
    originalPageCount >= 2 ? settings.lastPageMode : 'none';
  const willStitch = effectiveMode === 'stitch';
  const willRebalance = effectiveMode === 'rebalance';

  // Jumlah halaman yang diproses lewat loop standar:
  // - stitch: 0 .. N-2 (lalu Hal. N ditempel ke Hal. N-2)
  // - rebalance: 0 .. N-2 (lalu blok bawah Hal. N-2 dipindahkan ke Hal. N-1 baru)
  // - none: 0 .. N-1
  const standardLoopCount =
    willStitch || willRebalance ? originalPageCount - 1 : originalPageCount;

  // Simpan callback redraw footer halaman N-2 agar footer selalu bersih di paling bawah
  let prevPageFooterRedraw: ((outPage: PdfLibPage) => void) | null = null;

  // Pindah baris nyangkut bawah Hal. 1 (mis. "Mata Pelajaran Kejuruan") → atas tabel Hal. 2
  const willMoveP1ToP2 = settings.moveP1BottomToP2 && standardLoopCount >= 2;
  let embeddedP1OrphanStrip: Awaited<ReturnType<PDFDocument['embedPage']>> | null = null;
  let p2AlreadyClearedForRebalance = false;

  // 1. Proses halaman utama standar
  for (let i = 0; i < standardLoopCount; i++) {
    const srcPage = srcPages[i];
    const srcBox = getEffectivePageBox(srcPage);

    const embeddedPage = await outDoc.embedPage(srcPage, {
      left: srcBox.x,
      bottom: srcBox.y,
      right: srcBox.x + srcBox.width,
      top: srcBox.y + srcBox.height,
    });

    const outPage = outDoc.addPage([outW, outH]);
    const drawnW = embeddedPage.width * scale;
    const drawnH = embeddedPage.height * scale;
    const drawX = (outW - drawnW) / 2 + offsetXPt;
    const drawY = outH - drawnH + offsetYPt;

    outPage.drawPage(embeddedPage, {
      x: drawX,
      y: drawY,
      xScale: scale,
      yScale: scale,
    });

    await applyHeaderAdjustments(
      outDoc,
      srcPage,
      outPage,
      srcBox,
      drawX,
      drawY,
      scale,
      outW,
      settings
    );

    // 1A. Jika memindahkan baris bawah Hal. 1 (mis. "Mata Pelajaran Kejuruan"):
    //     potong & bersihkan dari Hal. 1 (i === 0), lalu sisipkan di atas tabel Hal. 2 (i === 1)
    if (willMoveP1ToP2 && i === 0) {
      const stripTopY = Math.max(
        srcBox.y + mmToPt(12),
        Math.min(srcBox.y + srcBox.height - mmToPt(20), srcBox.y + srcBox.height - mmToPt(settings.p1MoveTopMm))
      );
      const stripBottomY = Math.max(
        srcBox.y + mmToPt(8),
        Math.min(stripTopY - mmToPt(2), srcBox.y + srcBox.height - mmToPt(settings.p1MoveBottomMm))
      );

      if (stripTopY - stripBottomY > 1) {
        embeddedP1OrphanStrip = await outDoc.embedPage(srcPage, {
          left: srcBox.x,
          bottom: stripBottomY,
          right: srcBox.x + srcBox.width,
          top: stripTopY,
        });

        // Hapus baris nyangkut dari Hal. 1 sambil menyisakan ~0.5 pt garis penutup bawah baris di atasnya
        const eraseBottomOutY = drawY + (stripBottomY - srcBox.y) * scale - 1;
        const eraseTopOutY = drawY + (stripTopY - srcBox.y) * scale - 0.5;
        if (eraseTopOutY > eraseBottomOutY) {
          outPage.drawRectangle({
            x: 0,
            y: eraseBottomOutY,
            width: outW,
            height: eraseTopOutY - eraseBottomOutY,
            color: rgb(1, 1, 1),
          });
        }
      }
    } else if (willMoveP1ToP2 && i === 1 && embeddedP1OrphanStrip) {
      const p2FooterBandPt = Math.max(
        mmToPt(6),
        Math.min(
          srcBox.height * 0.32,
          mmToPt(
            willRebalance && i === standardLoopCount - 1
              ? Math.min(settings.footerHeightMm, settings.rebalanceBottomMm)
              : settings.footerHeightMm
          )
        )
      );
      const p2FooterTopY = srcBox.y + p2FooterBandPt;
      const p2InsertY = Math.max(
        p2FooterTopY + mmToPt(15),
        Math.min(
          srcBox.y + srcBox.height - mmToPt(20),
          srcBox.y + srcBox.height - mmToPt(settings.p1InsertOnP2FromTopMm)
        )
      );

      // Jika Hal. 2 juga merupakan halaman sumber Pindah Blok (Hal. 2 → Hal. 3),
      // hentikan konten Hal. 2 tepat di garis potong Rebalance agar blok yang pindah tidak ikut digambar ulang
      let p2BodyStopY = p2FooterTopY;
      if (willRebalance && i === standardLoopCount - 1) {
        const moveBottomPt = Math.max(mmToPt(2), mmToPt(settings.rebalanceBottomMm));
        const moveBottomY = Math.min(srcBox.y + srcBox.height - mmToPt(20), srcBox.y + moveBottomPt);
        const moveTopY = Math.max(
          moveBottomY + mmToPt(10),
          srcBox.y + srcBox.height - mmToPt(settings.rebalanceCutFromTopMm)
        );
        p2BodyStopY = Math.min(p2InsertY - mmToPt(2), Math.max(p2FooterTopY, moveTopY));
        p2AlreadyClearedForRebalance = true;
      }

      // Bersihkan isi Hal. 2 di bawah garis sisip hingga di atas footer
      const eraseBottomOutY = drawY + (p2FooterTopY - srcBox.y) * scale;
      const insertOutY = drawY + (p2InsertY - srcBox.y) * scale;
      if (insertOutY > eraseBottomOutY) {
        outPage.drawRectangle({
          x: 0,
          y: eraseBottomOutY,
          width: outW,
          height: insertOutY - eraseBottomOutY,
          color: rgb(1, 1, 1),
        });
      }

      // 1) Gambar baris "Mata Pelajaran Kejuruan" yang dipindahkan dari Hal. 1 tepat di garis sisip
      const stripDrawnH = embeddedP1OrphanStrip.height * scale;
      const stripOutY = insertOutY - stripDrawnH;
      outPage.drawPage(embeddedP1OrphanStrip, {
        x: drawX,
        y: stripOutY,
        xScale: scale,
        yScale: scale,
      });

      // 2) Gambar isi tabel Hal. 2 di bawahnya (bergeser turun sebesar tinggi baris yang disisipkan)
      if (p2InsertY - p2BodyStopY > 1) {
        const embeddedP2Lower = await outDoc.embedPage(srcPage, {
          left: srcBox.x,
          bottom: p2BodyStopY,
          right: srcBox.x + srcBox.width,
          top: p2InsertY,
        });
        const lowerDrawnH = embeddedP2Lower.height * scale;
        // Naikkan 0.5pt agar garis horizontal pertemuan tabel menyatu rapat tanpa celah ganda
        outPage.drawPage(embeddedP2Lower, {
          x: drawX,
          y: stripOutY - lowerDrawnH + 0.5,
          xScale: scale,
          yScale: scale,
        });
      }
    }

    const footerMaxBandMm =
      willRebalance && i === standardLoopCount - 1 ? settings.rebalanceBottomMm : undefined;

    const footerOps = await prepareFooterShift(
      outDoc,
      srcPage,
      srcBox,
      drawX,
      drawY,
      scale,
      outW,
      settings,
      footerMaxBandMm
    );

    const hasLastPageSigAdjustment =
      !willStitch &&
      !willRebalance &&
      i === standardLoopCount - 1 &&
      (Math.abs(settings.sigTopShiftMm) > 0.01 ||
        Math.abs(settings.sigRow1GapMm) > 0.01 ||
        Math.abs(settings.sigPrincipalGapMm) > 0.01 ||
        Math.abs(settings.sigPrincipalSignGapMm) > 0.01);

    if (hasLastPageSigAdjustment) {
      const sigHeaderCutY = Math.max(
        srcBox.y + mmToPt(20),
        srcBox.y + srcBox.height - mmToPt(settings.cropTopMm)
      );
      const sigFooterBandPt = Math.max(
        mmToPt(6),
        Math.min(srcBox.height * 0.32, mmToPt(settings.footerHeightMm))
      );
      const sigFooterTopY = Math.min(sigHeaderCutY - mmToPt(10), srcBox.y + sigFooterBandPt);

      // Bersihkan blok tanda tangan lama di antara header dan footer, lalu gambar ulang dengan jarak baru
      const eraseBottomOutY = drawY + (sigFooterTopY - srcBox.y) * scale;
      const eraseHeightOut = (sigHeaderCutY - sigFooterTopY) * scale;
      outPage.drawRectangle({
        x: 0,
        y: eraseBottomOutY,
        width: outW,
        height: eraseHeightOut,
        color: rgb(1, 1, 1),
      });

      const sigDestTopY =
        drawY + (sigHeaderCutY - srcBox.y) * scale - mmToPt(settings.sigTopShiftMm);

      await drawSegmentedSignatureBody(
        outDoc,
        srcPage,
        outPage,
        srcBox,
        sigFooterTopY,
        sigHeaderCutY,
        drawX,
        sigDestTopY,
        scale,
        settings
      );

      // Pastikan footer tetap utuh di paling bawah setelah pembersihan
      if (footerOps) {
        footerOps.eraseOriginal(outPage);
        footerOps.drawShifted(outPage);
      } else {
        const embeddedOrigFooter = await outDoc.embedPage(srcPage, {
          left: srcBox.x,
          bottom: srcBox.y,
          right: srcBox.x + srcBox.width,
          top: sigFooterTopY,
        });
        outPage.drawPage(embeddedOrigFooter, {
          x: drawX,
          y: drawY,
          xScale: scale,
          yScale: scale,
        });
      }
    } else if (footerOps) {
      footerOps.eraseOriginal(outPage);
      if ((willStitch || willRebalance) && i === standardLoopCount - 1) {
        // Tunda gambar footer Hal. N-1 sampai proses Smart Stitch / Pindah Blok selesai
        prevPageFooterRedraw = footerOps.drawShifted;
      } else {
        footerOps.drawShifted(outPage);
      }
    }
  }

  // 2A. MODE SMART STITCH: Potong header berulang & footer Hal. N, tempel ke bawah Hal. N - 1
  if (willStitch) {
    const lastSrcPage = srcPages[originalPageCount - 1];
    const lastBox = getEffectivePageBox(lastSrcPage);

    const cropTopPt = mmToPt(settings.cropTopMm);
    const cropBottomPt = Math.max(0, mmToPt(settings.cropBottomMm));
    const minRemainingPt = mmToPt(10);

    const safeBottomY = Math.min(
      lastBox.y + lastBox.height - minRemainingPt - cropTopPt,
      lastBox.y + cropBottomPt
    );
    const clampedBottomY = Math.max(lastBox.y, safeBottomY);
    const cropUpperY = Math.max(
      clampedBottomY + minRemainingPt,
      lastBox.y + lastBox.height - cropTopPt
    );

    const targetPage = outDoc.getPages()[standardLoopCount - 1];
    const tailDrawnW = lastBox.width * scale;
    const tailDrawX = (outW - tailDrawnW) / 2 + offsetXPt;
    const anchorTopFromBottomPt = mmToPt(settings.stitchYMm);

    await drawSegmentedSignatureBody(
      outDoc,
      lastSrcPage,
      targetPage,
      lastBox,
      clampedBottomY,
      cropUpperY,
      tailDrawX,
      anchorTopFromBottomPt,
      scale,
      settings
    );

    if (prevPageFooterRedraw) {
      prevPageFooterRedraw(targetPage);
    }
  }

  // 2B. MODE REBALANCE (PINDAH BLOK): Pindahkan blok bawah Hal. N-1 (mis. mulai Ketidakhadiran / Tanggapan)
  // ke atas blok tanda tangan di Hal. N agar distribusi 3 halaman rapi dan penuh.
  if (willRebalance) {
    const prevSrcPage = srcPages[originalPageCount - 2];
    const lastSrcPage = srcPages[originalPageCount - 1];
    const prevBox = getEffectivePageBox(prevSrcPage);
    const lastBox = getEffectivePageBox(lastSrcPage);

    const prevOutPage = outDoc.getPages()[standardLoopCount - 1];
    const prevDrawnW = prevBox.width * scale;
    const prevDrawnH = prevBox.height * scale;
    const prevDrawX = (outW - prevDrawnW) / 2 + offsetXPt;
    const prevDrawY = outH - prevDrawnH + offsetYPt;

    // Area yang dipindahkan dari Hal. N-1: dari garis potong atas hingga batas bawah khusus blok pindahan
    // (terpisah dari tinggi footer agar garis penutup bawah kotak Tanggapan Orang Tua tidak pernah terpotong!)
    const moveBottomPt = Math.max(mmToPt(2), mmToPt(settings.rebalanceBottomMm));
    const moveBottomY = Math.min(prevBox.y + prevBox.height - mmToPt(20), prevBox.y + moveBottomPt);
    const moveTopY = Math.max(
      moveBottomY + mmToPt(10),
      prevBox.y + prevBox.height - mmToPt(settings.rebalanceCutFromTopMm)
    );

    // Bersihkan area blok yang dipindahkan pada Hal. N-1
    // (lewati jika Hal. 2 sudah dibersihkan & digeser oleh fitur Pindah Baris Hal. 1 → Hal. 2)
    if (!p2AlreadyClearedForRebalance) {
      const eraseY = prevDrawY + (moveBottomY - prevBox.y) * scale;
      const eraseH = (moveTopY - moveBottomY) * scale;
      prevOutPage.drawRectangle({
        x: 0,
        y: eraseY,
        width: outW,
        height: eraseH,
        color: rgb(1, 1, 1),
      });
    }

    // Gambar ulang footer Hal. N-1 setelah pembersihan agar footer selalu utuh di posisi terbaru
    if (prevPageFooterRedraw) {
      prevPageFooterRedraw(prevOutPage);
    }

    // Potong blok vektor dari Hal. N-1 secara lossless
    const embeddedMovedBlock = await outDoc.embedPage(prevSrcPage, {
      left: prevBox.x,
      bottom: moveBottomY,
      right: prevBox.x + prevBox.width,
      top: moveTopY,
    });

    // Susun Halaman Terakhir (Hal. N) baru:
    const lastOutPage = outDoc.addPage([outW, outH]);
    const lastDrawnW = lastBox.width * scale;
    const lastDrawnH = lastBox.height * scale;
    const lastDrawX = (outW - lastDrawnW) / 2 + offsetXPt;
    const lastDrawY = outH - lastDrawnH + offsetYPt;

    const cropTopPt = mmToPt(settings.cropTopMm);
    const lastHeaderCutY = Math.max(
      lastBox.y + mmToPt(20),
      lastBox.y + lastBox.height - cropTopPt
    );

    // 1) Gambar Header Hal. N asli
    const embeddedLastHeader = await outDoc.embedPage(lastSrcPage, {
      left: lastBox.x,
      bottom: lastHeaderCutY,
      right: lastBox.x + lastBox.width,
      top: lastBox.y + lastBox.height,
    });
    const lastHeaderOutY = lastDrawY + (lastHeaderCutY - lastBox.y) * scale;
    lastOutPage.drawPage(embeddedLastHeader, {
      x: lastDrawX,
      y: lastHeaderOutY,
      xScale: scale,
      yScale: scale,
    });

    await applyHeaderAdjustments(
      outDoc,
      lastSrcPage,
      lastOutPage,
      lastBox,
      lastDrawX,
      lastDrawY,
      scale,
      outW,
      settings
    );

    // 2) Tempel blok pindahan dari Hal. N-1 tepat di bawah header Hal. N
    const movedBlockDrawnH = embeddedMovedBlock.height * scale;
    const movedBlockTopOutY = lastHeaderOutY - mmToPt(3);
    const movedBlockOutY = movedBlockTopOutY - movedBlockDrawnH;
    lastOutPage.drawPage(embeddedMovedBlock, {
      x: prevDrawX,
      y: movedBlockOutY,
      xScale: scale,
      yScale: scale,
    });

    // 3) Tempel blok Tanda Tangan Hal. N tepat di bawah blok pindahan (mendukung pengaturan jarak internal TTD)
    const lastFooterBandPt = Math.max(
      mmToPt(6),
      Math.min(lastBox.height * 0.32, mmToPt(settings.footerHeightMm))
    );
    const lastFooterTopY = Math.min(lastHeaderCutY - mmToPt(10), lastBox.y + lastFooterBandPt);
    const bodyTopOutY = movedBlockOutY - mmToPt(settings.rebalanceGapMm);

    await drawSegmentedSignatureBody(
      outDoc,
      lastSrcPage,
      lastOutPage,
      lastBox,
      lastFooterTopY,
      lastHeaderCutY,
      lastDrawX,
      bodyTopOutY,
      scale,
      settings
    );

    // 4) Gambar Footer Hal. N di bagian bawah (mengikuti offset Y, offset X, & lebar garis footer jika aktif)
    const embeddedLastFooter = await outDoc.embedPage(lastSrcPage, {
      left: lastBox.x,
      bottom: lastBox.y,
      right: lastBox.x + lastBox.width,
      top: lastFooterTopY,
    });
    const lastFooterScaleX = settings.fixFooter
      ? Math.max(0.7, Math.min(1.15, settings.footerScaleXPercent / 100))
      : 1;
    const leftAnchorPt = mmToPt(18) * scale;
    const lastFooterX = settings.fixFooter
      ? lastDrawX + leftAnchorPt * (1 - lastFooterScaleX) + mmToPt(settings.footerShiftXMm)
      : lastDrawX;
    const lastFooterY = lastDrawY + (settings.fixFooter ? mmToPt(settings.footerShiftYMm) : 0);

    lastOutPage.drawPage(embeddedLastFooter, {
      x: lastFooterX,
      y: lastFooterY,
      xScale: scale * lastFooterScaleX,
      yScale: scale,
    });
  }

  // 3. Sisipkan Gambar Tanda Tangan / Stempel Digital (PNG transparan / JPG) secara native
  if (imageOverlays.length > 0) {
    const outPages = outDoc.getPages();
    for (const overlay of imageOverlays) {
      const embeddedImg =
        overlay.format === 'png'
          ? await outDoc.embedPng(overlay.bytes)
          : await outDoc.embedJpg(overlay.bytes);

      const imgW = mmToPt(overlay.widthMm);
      const imgH = mmToPt(overlay.widthMm / Math.max(0.05, overlay.aspectRatio));
      const imgX = mmToPt(overlay.xMm);
      const imgY = outH - mmToPt(overlay.yMm) - imgH;

      const targetIndices =
        overlay.pageTarget === 'all'
          ? outPages.map((_, idx) => idx)
          : [Math.max(0, Math.min(outPages.length - 1, overlay.pageTarget - 1))];

      for (const pageIdx of targetIndices) {
        outPages[pageIdx].drawImage(embeddedImg, {
          x: imgX,
          y: imgY,
          width: imgW,
          height: imgH,
          opacity: Math.max(0.1, Math.min(1, overlay.opacity)),
        });
      }
    }
  }

  const outBytes = await outDoc.save();

  return {
    bytes: outBytes,
    originalPageCount,
    outputPageCount: outDoc.getPageCount(),
    stitched: willStitch,
    rebalanced: willRebalance,
    paperSpec,
  };
}

/**
 * Menghasilkan nama file output otomatis sesuai aturan: `[NamaFileAsli]_SiapCetak.pdf`
 */
export function buildOutputFileName(originalFileName: string): string {
  const trimmed = originalFileName.trim();
  const baseName = trimmed.replace(/\.pdf$/i, '') || 'eRapor';
  return `${baseName}_SiapCetak.pdf`;
}

/**
 * Menggabungkan beberapa dokumen PDF vektor hasil olahan menjadi 1 file PDF siap cetak
 * secara 100% lossless menggunakan `PDFDocument.copyPages` (tanpa rasterisasi).
 */
export async function mergePdfDocuments(pdfByteList: Uint8Array[]): Promise<Uint8Array> {
  const mergedDoc = await PDFDocument.create();
  for (const bytes of pdfByteList) {
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const copied = await mergedDoc.copyPages(src, src.getPageIndices());
    for (const page of copied) {
      mergedDoc.addPage(page);
    }
  }
  return mergedDoc.save();
}

