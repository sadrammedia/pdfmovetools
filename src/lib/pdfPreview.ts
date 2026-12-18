/**
 * RaporLayout Fixer — PDF.js Live Visual Preview Renderer & Smart Layout Detector
 *
 * Menggunakan `pdfjs-dist` khusus untuk merender pratinjau visual ke `<canvas>` di layar
 * serta membaca koordinat teks vektor guna mendeteksi otomatis:
 * 1) Posisi titik dua kolom identitas kiri (`: Nama Murid`)
 * 2) Posisi kolom identitas kanan (`Kelas s.d. Tahun Ajaran`) dengan batas bawah aman DI ATAS garis pemisah
 * 3) Tinggi strip footer (`Halaman : X`) di bagian bawah halaman
 * 4) Posisi blok `Ketidakhadiran` / `Tanggapan Orang Tua` pada halaman N-1 untuk fitur pindah blok
 */

import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { ptToMm } from './pdfEngine';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface LoadedPdfProxy {
  doc: PDFDocumentProxy;
  numPages: number;
  destroy: () => Promise<void>;
}

/**
 * Memuat dokumen PDF ke memori PDF.js dari Uint8Array.
 * Menggunakan `.slice()` agar ArrayBuffer asli tidak ter-detach saat dikirim ke Worker.
 */
export async function loadPdfForPreview(bytes: Uint8Array): Promise<LoadedPdfProxy> {
  const loadingTask = pdfjsLib.getDocument({
    data: bytes.slice(),
    useSystemFonts: true,
  });

  const doc = await loadingTask.promise;
  return {
    doc,
    numPages: doc.numPages,
    destroy: async () => {
      try {
        await loadingTask.destroy();
      } catch {
        // Abaikan jika dokumen sudah dihancurkan
      }
    },
  };
}

export interface DetectedDocumentLayoutHints {
  headerSplitXMm?: number;
  headerBottomMm?: number;
  leftColonSplitXMm?: number;
  footerHeightMm?: number;
  rebalanceCutFromTopMm?: number;
  ketidakhadiranTopMm?: number;
  tanggapanTopMm?: number;
  sigRow1SplitMm?: number;
  sigPrincipalSplitMm?: number;
  sigPrincipalSignSplitMm?: number;
  hasP1OrphanRow?: boolean;
  p1OrphanLabel?: string;
  p1MoveTopMm?: number;
  p1MoveBottomMm?: number;
  p1InsertOnP2FromTopMm?: number;
  matchedHeaderLabels: string[];
}

/**
 * Mendeteksi koordinat teks vektor pada PDF e-Rapor secara otomatis.
 * Batas bawah header dihitung rapat (`+1.0 mm` di bawah baseline baris terbawah)
 * agar `Tahun Ajaran` ikut penuh namun TIDAK PERNAH menyentuh atau memendekkan garis pemisah horizontal.
 */
export async function detectDocumentLayoutHints(
  doc: PDFDocumentProxy
): Promise<DetectedDocumentLayoutHints> {
  const hints: DetectedDocumentLayoutHints = {
    matchedHeaderLabels: [],
  };

  try {
    const page1 = await doc.getPage(1);
    const vp1 = page1.getViewport({ scale: 1 });
    const tc1 = await page1.getTextContent();

    const pageW = vp1.width;
    const pageH = vp1.height;
    const minRightColX = pageW * 0.44;
    const maxHeaderY = pageH * 0.36;

    const rightLabelRegex = /^(kelas|fase|semester|tahun\s*(ajaran|pelajaran)|tingkat)\b/i;

    const rightHeaderCandidates: { text: string; vx: number; vy: number }[] = [];
    let minLeftColonX = Infinity;
    let footerTopY = Infinity;

    for (const rawItem of tc1.items) {
      if (!('str' in rawItem) || !rawItem.str) continue;
      const text = rawItem.str.trim();
      if (!text) continue;

      const [vx, vy] = vp1.convertToViewportPoint(
        rawItem.transform[4],
        rawItem.transform[5]
      );

      // 1. Kumpulkan kandidat label kolom kanan di 36% bagian atas halaman
      if (vx >= minRightColX && vy >= 0 && vy <= maxHeaderY) {
        if (rightLabelRegex.test(text)) {
          rightHeaderCandidates.push({ text, vx, vy });
        }
      }

      // 2. Deteksi area footer di 22% bagian bawah halaman (`Halaman : 1` atau pemisah `|`)
      if (vy >= pageH * 0.78 && vy <= pageH) {
        if (/\bhalaman\b/i.test(text) || text.includes('|')) {
          footerTopY = Math.min(footerTopY, vy);
        }
      }
    }

    let minRightLabelX = Infinity;
    let minHeaderY = Infinity;
    let maxHeaderBaselineY = -Infinity;

    // Batasi pencarian label header kanan dalam rentang vertikal <= 35mm (100pt) dari label paling atas
    // agar teks isi tabel Capaian Kompetensi (mis. kata "kelas" / "tingkat") tidak pernah menarik batas header ke dalam tabel
    if (rightHeaderCandidates.length > 0) {
      rightHeaderCandidates.sort((a, b) => a.vy - b.vy);
      const topAnchorY = rightHeaderCandidates[0].vy;
      for (const cand of rightHeaderCandidates) {
        if (cand.vy - topAnchorY <= 100) {
          minRightLabelX = Math.min(minRightLabelX, cand.vx);
          minHeaderY = Math.min(minHeaderY, cand.vy);
          maxHeaderBaselineY = Math.max(maxHeaderBaselineY, cand.vy);
          hints.matchedHeaderLabels.push(cand.text);
        }
      }
    }

    // 3. Deteksi posisi titik dua (`:`) pada kolom kiri di rentang vertikal header yang sama
    if (Number.isFinite(minHeaderY) && Number.isFinite(maxHeaderBaselineY)) {
      const rightBoundX = Number.isFinite(minRightLabelX) ? minRightLabelX - 10 : pageW * 0.5;
      for (const rawItem of tc1.items) {
        if (!('str' in rawItem) || !rawItem.str) continue;
        const text = rawItem.str.trim();
        if (!text.startsWith(':')) continue;

        const [vx, vy] = vp1.convertToViewportPoint(
          rawItem.transform[4],
          rawItem.transform[5]
        );
        if (
          vx >= pageW * 0.14 &&
          vx < rightBoundX &&
          vy >= minHeaderY - 8 &&
          vy <= maxHeaderBaselineY + 8
        ) {
          minLeftColonX = Math.min(minLeftColonX, vx);
        }
      }
    }

    if (Number.isFinite(minRightLabelX) && Number.isFinite(maxHeaderBaselineY)) {
      hints.headerSplitXMm = Math.max(60, Math.round((ptToMm(minRightLabelX) - 3) * 2) / 2);
      // Rapat +1.0mm di bawah baseline baris Tahun Ajaran: cukup untuk descender huruf
      // namun aman di atas garis pemisah horizontal sehingga garis & header tabel tidak pernah terpotong!
      hints.headerBottomMm = Math.max(18, Math.round((ptToMm(maxHeaderBaselineY) + 1.0) * 2) / 2);
    }

    if (Number.isFinite(minLeftColonX)) {
      hints.leftColonSplitXMm = Math.max(22, Math.round((ptToMm(minLeftColonX) - 1.5) * 2) / 2);
    }

    if (Number.isFinite(footerTopY)) {
      // Tambahkan ~4.2mm di atas baseline teks footer agar garis tipis footer ikut terbawa
      // tanpa memotong garis penutup bawah kotak Tanggapan Orang Tua di atasnya
      const footerH = ptToMm(pageH - footerTopY) + 4.2;
      hints.footerHeightMm = Math.max(10, Math.min(60, Math.round(footerH * 2) / 2));
    }

    // 3B. Deteksi baris sub-judul "Mata Pelajaran Kejuruan / Pilihan / ..." yang nyangkut sendirian di bawah Hal. 1
    const footerLimitY = Number.isFinite(footerTopY) ? footerTopY - 12 : pageH * 0.92;
    let orphanRowY = -Infinity;
    let orphanLabel = '';
    let maxBodyTextY = -Infinity;

    for (const rawItem of tc1.items) {
      if (!('str' in rawItem) || !rawItem.str) continue;
      const text = rawItem.str.trim();
      if (!text) continue;
      const [, vy] = vp1.convertToViewportPoint(rawItem.transform[4], rawItem.transform[5]);
      if (vy > maxHeaderY && vy < footerLimitY) {
        maxBodyTextY = Math.max(maxBodyTextY, vy);
        if (
          vy >= pageH * 0.62 &&
          /^mata\s+pelajaran\s+(kejuruan|pilihan|muatan|konsentrasi|peminatan|khusus|keahlian)/i.test(
            text
          )
        ) {
          orphanRowY = Math.max(orphanRowY, vy);
          orphanLabel = text;
        }
      }
    }

    // Pastikan baris "Mata Pelajaran ..." benar-benar berada di paling bawah tabel Hal. 1 (tidak ada baris nilai di bawahnya)
    if (Number.isFinite(orphanRowY) && maxBodyTextY - orphanRowY < 10) {
      hints.hasP1OrphanRow = true;
      hints.p1OrphanLabel = orphanLabel;
      hints.p1MoveTopMm = Math.max(120, Math.round((ptToMm(orphanRowY) - 4.8) * 2) / 2);
      hints.p1MoveBottomMm = Math.min(
        Math.round(ptToMm(pageH) - 10),
        Math.round((ptToMm(orphanRowY) + 3.0) * 2) / 2
      );
    }

    // Deteksi posisi sisip di atas tabel Hal. 2 (tepat di bawah header atau di bawah judul kolom tabel Hal. 2)
    if (doc.numPages >= 2) {
      const page2 = await doc.getPage(2);
      const vp2 = page2.getViewport({ scale: 1 });
      const tc2 = await page2.getTextContent();
      const minP2BodyY = hints.headerBottomMm
        ? (hints.headerBottomMm + 3.5) * (72 / 25.4)
        : vp2.height * 0.16;

      let p2ColHeaderY = -Infinity;
      let p2FirstBodyY = Infinity;

      for (const rawItem of tc2.items) {
        if (!('str' in rawItem) || !rawItem.str) continue;
        const text = rawItem.str.trim();
        if (!text) continue;
        const [, vy] = vp2.convertToViewportPoint(rawItem.transform[4], rawItem.transform[5]);
        if (vy < minP2BodyY || vy > vp2.height * 0.45) continue;

        if (/^(capaian\s+kompetensi|nilai\s+akhir|mata\s+pelajaran)$/i.test(text)) {
          p2ColHeaderY = Math.max(p2ColHeaderY, vy);
        } else {
          p2FirstBodyY = Math.min(p2FirstBodyY, vy);
        }
      }

      if (Number.isFinite(p2ColHeaderY)) {
        hints.p1InsertOnP2FromTopMm = Math.max(
          25,
          Math.round((ptToMm(p2ColHeaderY) + 3.5) * 2) / 2
        );
      } else if (Number.isFinite(p2FirstBodyY)) {
        hints.p1InsertOnP2FromTopMm = Math.max(
          25,
          Math.round((ptToMm(p2FirstBodyY) - 4.5) * 2) / 2
        );
      }
    }

    // 4. Deteksi posisi blok Ketidakhadiran / Tanggapan pada Halaman N - 1 (untuk mode Rebalance)
    if (doc.numPages >= 2) {
      const prevPage = await doc.getPage(doc.numPages - 1);
      const vpPrev = prevPage.getViewport({ scale: 1 });
      const tcPrev = await prevPage.getTextContent();

      let ketidakhadiranY = Infinity;
      let tanggapanY = Infinity;

      for (const rawItem of tcPrev.items) {
        if (!('str' in rawItem) || !rawItem.str) continue;
        const text = rawItem.str.trim();
        if (!text) continue;
        const [, vy] = vpPrev.convertToViewportPoint(
          rawItem.transform[4],
          rawItem.transform[5]
        );
        if (/ketidakhadiran/i.test(text)) {
          ketidakhadiranY = Math.min(ketidakhadiranY, vy);
        } else if (/tanggapan\s+orang\s+tua/i.test(text)) {
          tanggapanY = Math.min(tanggapanY, vy);
        }
      }

      if (Number.isFinite(ketidakhadiranY)) {
        // Potong ~7mm di atas baseline teks "Ketidakhadiran" agar garis bingkai atas kotak ikut terbawa rapi
        hints.ketidakhadiranTopMm = Math.max(
          45,
          Math.round((ptToMm(ketidakhadiranY) - 7.0) * 2) / 2
        );
      }

      if (Number.isFinite(tanggapanY)) {
        // Potong ~6.5mm di atas baseline teks "Tanggapan Orang Tua" agar bingkai atas kotak ikut terbawa
        hints.tanggapanTopMm = Math.max(
          45,
          Math.round((ptToMm(tanggapanY) - 6.5) * 2) / 2
        );
      }

      if (hints.tanggapanTopMm !== undefined) {
        hints.rebalanceCutFromTopMm = hints.tanggapanTopMm;
      } else if (hints.ketidakhadiranTopMm !== undefined) {
        hints.rebalanceCutFromTopMm = hints.ketidakhadiranTopMm;
      }
    }

    // 5. Deteksi garis pemisah internal blok tanda tangan pada Halaman Terakhir
    //    (ruang kosong antara Wali Kelas/Orang Tua dan Nama, serta batas atas blok Kepala Sekolah)
    const lastPage = await doc.getPage(doc.numPages);
    const vpLast = lastPage.getViewport({ scale: 1 });
    const tcLast = await lastPage.getTextContent();
    const minSigSearchY = hints.headerBottomMm ? (hints.headerBottomMm + 3) * (72 / 25.4) : vpLast.height * 0.16;
    const maxSigSearchY = vpLast.height * 0.9;

    let row1LabelBottomY = -Infinity;
    let kepsekLabelY = Infinity;

    const lastItems: { text: string; vx: number; vy: number }[] = [];
    for (const rawItem of tcLast.items) {
      if (!('str' in rawItem) || !rawItem.str) continue;
      const text = rawItem.str.trim();
      if (!text) continue;
      const [vx, vy] = vpLast.convertToViewportPoint(rawItem.transform[4], rawItem.transform[5]);
      if (vy < minSigSearchY || vy > maxSigSearchY) continue;
      lastItems.push({ text, vx, vy });

      if (/^wali\s*kelas\b/i.test(text) || (/orang\s*tua/i.test(text) && !/tanggapan/i.test(text))) {
        row1LabelBottomY = Math.max(row1LabelBottomY, vy);
      } else if (/kepala\s*sekolah/i.test(text)) {
        kepsekLabelY = Math.min(kepsekLabelY, vy);
      }
    }

    if (Number.isFinite(row1LabelBottomY)) {
      const upperLimitForRow1Names = Number.isFinite(kepsekLabelY)
        ? kepsekLabelY - 6
        : row1LabelBottomY + 130;

      let row1NameTopY = Infinity;
      let row1NipBottomY = -Infinity;

      for (const item of lastItems) {
        if (item.vy > row1LabelBottomY + 14 && item.vy < upperLimitForRow1Names) {
          // Abaikan teks "Mengetahui," tepat di atas Kepala Sekolah
          if (/^mengetahui/i.test(item.text)) continue;
          row1NameTopY = Math.min(row1NameTopY, item.vy);
          row1NipBottomY = Math.max(row1NipBottomY, item.vy);
        }
      }

      if (Number.isFinite(row1NameTopY)) {
        const midPt = (row1LabelBottomY + row1NameTopY) / 2;
        hints.sigRow1SplitMm = Math.max(30, Math.round(ptToMm(midPt) * 2) / 2);
      } else {
        hints.sigRow1SplitMm = Math.max(30, Math.round((ptToMm(row1LabelBottomY) + 10) * 2) / 2);
      }

      if (Number.isFinite(row1NipBottomY)) {
        const rawKepsekSplitMm = ptToMm(row1NipBottomY) + 1.5;
        const maxSafeKepsekMm = Number.isFinite(kepsekLabelY)
          ? ptToMm(kepsekLabelY) - 2
          : rawKepsekSplitMm;
        hints.sigPrincipalSplitMm = Math.max(
          (hints.sigRow1SplitMm ?? 80) + 6,
          Math.round(Math.min(rawKepsekSplitMm, maxSafeKepsekMm) * 2) / 2
        );
      } else if (Number.isFinite(kepsekLabelY)) {
        hints.sigPrincipalSplitMm = Math.max(
          (hints.sigRow1SplitMm ?? 80) + 6,
          Math.round((ptToMm(kepsekLabelY) - 6) * 2) / 2
        );
      }

      // Deteksi ruang kosong di antara tulisan "Kepala Sekolah" dan Nama Kepala Sekolah di bawahnya
      if (Number.isFinite(kepsekLabelY)) {
        let kepsekNameTopY = Infinity;
        for (const item of lastItems) {
          if (item.vy > kepsekLabelY + 12 && item.vy < maxSigSearchY) {
            // Abaikan teks footer bila masuk dalam jangkauan
            if (/\bhalaman\b/i.test(item.text) || item.text.includes('|')) continue;
            kepsekNameTopY = Math.min(kepsekNameTopY, item.vy);
          }
        }
        const minSignSplit = (hints.sigPrincipalSplitMm ?? 95) + 5;
        if (Number.isFinite(kepsekNameTopY)) {
          const midKepsekPt = (kepsekLabelY + kepsekNameTopY) / 2;
          hints.sigPrincipalSignSplitMm = Math.max(
            minSignSplit,
            Math.round(ptToMm(midKepsekPt) * 2) / 2
          );
        } else {
          hints.sigPrincipalSignSplitMm = Math.max(
            minSignSplit,
            Math.round((ptToMm(kepsekLabelY) + 9) * 2) / 2
          );
        }
      }
    }
  } catch {
    // Kembalikan hint parsial jika ada yang berhasil terdeteksi
  }

  return hints;
}

export interface RenderPageOptions {
  doc: PDFDocumentProxy;
  pageNumber: number; // 1-indexed
  canvas: HTMLCanvasElement;
  cssScale: number;
}

export interface RenderedPageMetrics {
  cssWidth: number;
  cssHeight: number;
  pdfWidthPt: number;
  pdfHeightPt: number;
}

/**
 * Merender satu halaman PDF ke elemen `<canvas>` dengan dukungan HiDPI (Retina).
 */
export function startRenderPageToCanvas(
  options: RenderPageOptions
): {
  promise: Promise<RenderedPageMetrics>;
  cancel: () => void;
} {
  let activeRenderTask: RenderTask | null = null;
  let cancelled = false;

  const promise = (async (): Promise<RenderedPageMetrics> => {
    const safePage = Math.max(1, Math.min(options.pageNumber, options.doc.numPages));
    const page = await options.doc.getPage(safePage);

    if (cancelled) {
      throw new Error('RENDER_CANCELLED');
    }

    const baseViewport = page.getViewport({ scale: 1 });
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const displayViewport = page.getViewport({ scale: options.cssScale });
    const pixelViewport = page.getViewport({ scale: options.cssScale * dpr });

    const canvas = options.canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Tidak dapat menginisialisasi konteks Canvas 2D.');
    }

    canvas.width = Math.max(1, Math.floor(pixelViewport.width));
    canvas.height = Math.max(1, Math.floor(pixelViewport.height));
    canvas.style.width = `${Math.floor(displayViewport.width)}px`;
    canvas.style.height = `${Math.floor(displayViewport.height)}px`;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    activeRenderTask = page.render({
      canvasContext: ctx,
      viewport: pixelViewport,
      canvas,
    });

    await activeRenderTask.promise;

    return {
      cssWidth: Math.floor(displayViewport.width),
      cssHeight: Math.floor(displayViewport.height),
      pdfWidthPt: baseViewport.width,
      pdfHeightPt: baseViewport.height,
    };
  })();

  return {
    promise,
    cancel: () => {
      cancelled = true;
      if (activeRenderTask) {
        try {
          activeRenderTask.cancel();
        } catch {
          // Abaikan error pembatalan
        }
      }
    },
  };
}
