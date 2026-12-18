/**
 * Helper Cetak Langsung (Direct Print) untuk RaporLayout Fixer
 *
 * Strategi 2-tahap agar tombol "Cetak Langsung" berfungsi andal di berbagai lingkungan:
 * 1. Pada tab browser mandiri (Chromium), mencoba cetak langsung PDF vektor asli
 *    melalui iframe berukuran penuh di luar layar (off-screen, bukan 1px/opacity:0)
 *    agar plugin PDFium terinisialisasi sempurna.
 * 2. Pada lingkungan pratinjau dalam iframe atau browser yang membatasi cetak PDF
 *    di dalam iframe (Firefox/Safari/sandbox), otomatis memakai lembar cetak `@media print`
 *    resolusi tinggi (252 DPI) berukuran kertas fisik tepat (A4 / F4) melalui `window.print()`.
 */

import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { PaperSpec } from './pdfEngine';

export interface DirectPrintResult {
  opened: boolean;
  mode: 'vector-iframe' | 'print-sheet' | 'blocked';
  message: string;
}

const PRINT_SHEET_ID = 'rapor-direct-print-sheet';
const PRINT_PAGE_STYLE_ID = 'rapor-dynamic-page-style';

function isInsideIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function isChromiumDesktop(): boolean {
  const ua = navigator.userAgent || '';
  const isChromium = /Chrome|Chromium|Edg\//.test(ua) && !/OPR\/|SamsungBrowser/.test(ua);
  const isMobile = /Android|iPhone|iPad|iPod/i.test(ua);
  return isChromium && !isMobile;
}

function removeExistingPrintSheet(): void {
  const existing = document.getElementById(PRINT_SHEET_ID);
  if (existing) {
    existing.querySelectorAll('canvas').forEach((canvas) => {
      canvas.width = 0;
      canvas.height = 0;
    });
    existing.remove();
  }
}

function applyDynamicPageSizeStyle(paperSpec: PaperSpec): void {
  let styleEl = document.getElementById(PRINT_PAGE_STYLE_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = PRINT_PAGE_STYLE_ID;
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = `@page { size: ${paperSpec.widthMm}mm ${paperSpec.heightMm}mm; margin: 0; }`;
}

/**
 * Mencoba cetak 100% vektor asli melalui iframe off-screen berukuran halaman penuh.
 */
function tryVectorIframePrint(outputBytes: Uint8Array): Promise<boolean> {
  return new Promise((resolve) => {
    const blob = new Blob([outputBytes.slice().buffer], { type: 'application/pdf' });
    const blobUrl = URL.createObjectURL(blob);

    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.setAttribute('title', 'Cetak PDF Vektor Rapor');
    // Ukuran nyata di luar viewport (bukan 1px/opacity:0 agar viewer PDF browser mau dimuat)
    iframe.style.position = 'fixed';
    iframe.style.left = '-10000px';
    iframe.style.top = '0';
    iframe.style.width = '794px';
    iframe.style.height = '1123px';
    iframe.style.border = '0';
    iframe.style.pointerEvents = 'none';

    let settled = false;

    const cleanupIframe = (delayMs: number) => {
      window.setTimeout(() => {
        if (iframe.parentNode) {
          iframe.parentNode.removeChild(iframe);
        }
        URL.revokeObjectURL(blobUrl);
      }, delayMs);
    };

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      // Tunda pembersihan jika dialog cetak terbuka agar spooler printer sempat membaca blob
      cleanupIframe(ok ? 60000 : 100);
      resolve(ok);
    };

    const timeoutId = window.setTimeout(() => {
      finish(false);
    }, 1800);

    iframe.onload = () => {
      window.setTimeout(() => {
        try {
          const win = iframe.contentWindow;
          if (!win) {
            finish(false);
            return;
          }
          win.focus();
          win.print();
          finish(true);
        } catch {
          finish(false);
        }
      }, 350);
    };

    iframe.onerror = () => finish(false);
    document.body.appendChild(iframe);
    iframe.src = blobUrl;
  });
}

/**
 * Mencetak setiap halaman hasil olahan melalui `@media print` + `window.print()`
 * pada resolusi cetak tinggi (~252 DPI) dengan ukuran kertas A4/F4 presisi 1:1.
 */
async function tryPrintSheetPrint(
  outputDoc: PDFDocumentProxy,
  paperSpec: PaperSpec
): Promise<DirectPrintResult> {
  removeExistingPrintSheet();
  applyDynamicPageSizeStyle(paperSpec);

  const container = document.createElement('div');
  container.id = PRINT_SHEET_ID;
  container.className = 'print-sheet-container';
  container.setAttribute('aria-hidden', 'true');
  document.body.appendChild(container);

  // Skala 3.5x (~252 DPI) memberikan teks & garis tabel sangat tajam saat dicetak tanpa membebani memori
  const printScale = 3.5;
  const pageCount = outputDoc.numPages;

  for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
    const page = await outputDoc.getPage(pageNum);
    const viewport = page.getViewport({ scale: printScale });

    const pageWrap = document.createElement('div');
    pageWrap.className = 'print-sheet-page';
    pageWrap.style.width = `${paperSpec.widthMm}mm`;
    pageWrap.style.height = `${paperSpec.heightMm}mm`;

    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    canvas.style.width = `${paperSpec.widthMm}mm`;
    canvas.style.height = `${paperSpec.heightMm}mm`;
    canvas.style.display = 'block';

    const ctx = canvas.getContext('2d', { alpha: false });
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({
        canvasContext: ctx,
        canvas,
        viewport,
      }).promise;
    }

    pageWrap.appendChild(canvas);
    container.appendChild(pageWrap);
  }

  // Pastikan seluruh canvas sudah ter-commit sebelum dialog cetak dipanggil
  await new Promise<void>((resolve) => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => resolve());
    });
  });

  let printDialogOpened = false;
  const onBeforePrint = () => {
    printDialogOpened = true;
  };
  const onAfterPrint = () => {
    removeExistingPrintSheet();
  };

  window.addEventListener('beforeprint', onBeforePrint, { once: true });
  window.addEventListener('afterprint', onAfterPrint, { once: true });

  try {
    window.print();
  } catch {
    window.removeEventListener('beforeprint', onBeforePrint);
    window.removeEventListener('afterprint', onAfterPrint);
    removeExistingPrintSheet();
    return {
      opened: false,
      mode: 'blocked',
      message:
        'Browser membatasi cetak otomatis dari pratinjau. Klik "Unduh PDF Siap Cetak" lalu cetak dari file PDF-nya.',
    };
  }

  window.removeEventListener('beforeprint', onBeforePrint);

  // Jaga agar pembersihan tetap terjadi bila event afterprint tidak dipicu
  window.setTimeout(() => {
    window.removeEventListener('afterprint', onAfterPrint);
    removeExistingPrintSheet();
  }, 60000);

  if (!printDialogOpened) {
    removeExistingPrintSheet();
    return {
      opened: false,
      mode: 'blocked',
      message:
        'Mode pratinjau ini membatasi dialog cetak langsung. Silakan klik "Unduh PDF Siap Cetak" lalu cetak file PDF vektornya.',
    };
  }

  return {
    opened: true,
    mode: 'print-sheet',
    message:
      'Dialog cetak telah dibuka (pastikan skala cetak = 100% / Ukuran Asli). Untuk vektor PDF 100% asli, gunakan Unduh PDF.',
  };
}

/**
 * Menjalankan cetak langsung secara adaptif sesuai kemampuan browser & lingkungan hosting.
 */
export async function printProcessedRapor(
  outputBytes: Uint8Array,
  outputDoc: PDFDocumentProxy | null,
  paperSpec: PaperSpec
): Promise<DirectPrintResult> {
  const inIframe = isInsideIframe();
  const canTryNativePdfIframe =
    !inIframe &&
    isChromiumDesktop() &&
    typeof navigator !== 'undefined' &&
    navigator.pdfViewerEnabled !== false;

  if (canTryNativePdfIframe) {
    const vectorOk = await tryVectorIframePrint(outputBytes);
    if (vectorOk) {
      return {
        opened: true,
        mode: 'vector-iframe',
        message: 'Dialog cetak PDF vektor asli telah dibuka.',
      };
    }
  }

  if (outputDoc) {
    return tryPrintSheetPrint(outputDoc, paperSpec);
  }

  return {
    opened: false,
    mode: 'blocked',
    message:
      'Dokumen pratinjau belum siap dicetak. Silakan tunggu sebentar atau klik "Unduh PDF Siap Cetak".',
  };
}
