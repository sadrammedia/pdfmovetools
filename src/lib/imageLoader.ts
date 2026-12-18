/**
 * Utilitas pembaca file gambar (PNG/JPG/WebP) untuk penyisipan tanda tangan
 * atau stempel digital secara lokal ke dalam PDF.
 * Memeriksa magic bytes asli agar `pdf-lib` (`embedPng`/`embedJpg`) tidak pernah gagal
 * meskipun ekstensi file berbeda dari isi aslinya.
 */

import type { ImageOverlay, PaperSpec } from './pdfEngine';

function isPngBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  );
}

function isJpgBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function loadImageDimensions(url: string): Promise<{ width: number; height: number; img: HTMLImageElement }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth <= 0 || img.naturalHeight <= 0) {
        reject(new Error('Dimensi gambar tidak valid.'));
        return;
      }
      resolve({ width: img.naturalWidth, height: img.naturalHeight, img });
    };
    img.onerror = () => reject(new Error('Gagal memuat gambar. Pastikan file PNG/JPG tidak rusak.'));
    img.src = url;
  });
}

async function convertImageElementToPngBytes(img: HTMLImageElement): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Tidak dapat memproses konversi gambar.');
  }
  ctx.drawImage(img, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) {
    throw new Error('Gagal mengonversi gambar ke format PNG.');
  }
  const buf = await blob.arrayBuffer();
  return new Uint8Array(buf);
}

/**
 * Membaca file gambar yang diunggah dan mengembalikan objek `ImageOverlay`
 * yang siap disisipkan ke halaman PDF target.
 */
export async function createImageOverlayFromFile(
  file: File,
  defaultPageTarget: number,
  paperSpec: PaperSpec,
  existingCount: number
): Promise<ImageOverlay> {
  const rawBuffer = await file.arrayBuffer();
  let bytes: Uint8Array = new Uint8Array(rawBuffer);
  const previewUrl = URL.createObjectURL(file);

  try {
    const { width, height, img } = await loadImageDimensions(previewUrl);
    const aspectRatio = width / height;

    let format: 'png' | 'jpg';
    if (isPngBytes(bytes)) {
      format = 'png';
    } else if (isJpgBytes(bytes)) {
      format = 'jpg';
    } else {
      // Jika format lain (mis. WebP), konversi hanya gambar TTD ini ke PNG transparan lossless
      bytes = await convertImageElementToPngBytes(img);
      format = 'png';
    }

    // Tempatkan default di area tanda tangan bagian bawah kanan/tengah halaman agar langsung mudah digeser
    const defaultWidthMm = 42;
    const defaultHeightMm = defaultWidthMm / Math.max(0.2, aspectRatio);
    const staggerOffset = (existingCount % 3) * 14;
    const defaultXMm = Math.min(
      Math.max(15, Math.round((paperSpec.widthMm - defaultWidthMm - 28 - staggerOffset) * 2) / 2),
      paperSpec.widthMm - defaultWidthMm - 8
    );
    const defaultYMm = Math.min(
      Math.max(20, Math.round((paperSpec.heightMm - defaultHeightMm - 42) * 2) / 2),
      paperSpec.heightMm - defaultHeightMm - 10
    );

    const id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `img_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    return {
      id,
      name: file.name,
      format,
      bytes,
      previewUrl,
      aspectRatio,
      pageTarget: Math.max(1, defaultPageTarget),
      xMm: defaultXMm,
      yMm: defaultYMm,
      widthMm: defaultWidthMm,
      opacity: 1,
    };
  } catch (err) {
    URL.revokeObjectURL(previewUrl);
    throw err;
  }
}
