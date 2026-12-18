/**
 * RaporLayout Fixer — Penyimpanan Preset Lokal (100% Client-Side)
 *
 * Menyimpan & memanggil ulang kombinasi pengaturan tata letak (dan opsional
 * gambar tanda tangan PNG/JPG) di `localStorage` browser serta mendukung
 * ekspor/impor file `.json` agar pengaturan bisa dipakai berulang untuk banyak
 * siswa atau dibagikan ke komputer lain tanpa server.
 */

import {
  DEFAULT_LAYOUT_SETTINGS,
  type ImageOverlay,
  type LayoutSettings,
} from './pdfEngine';

const PRESETS_STORAGE_KEY = 'raporlayout_fixer_presets_v1';
const KEEP_SETTINGS_KEY = 'raporlayout_fixer_keep_on_next_v1';
const ACTIVE_PRESET_ID_KEY = 'raporlayout_fixer_active_preset_v1';

export interface SavedImageOverlayData {
  id: string;
  name: string;
  format: 'png' | 'jpg';
  base64: string;
  aspectRatio: number;
  pageTarget: number | 'all';
  xMm: number;
  yMm: number;
  widthMm: number;
  opacity: number;
}

export interface LayoutPreset {
  id: string;
  name: string;
  savedAt: string;
  settings: LayoutSettings;
  includeImages: boolean;
  images?: SavedImageOverlayData[];
}

/** Konversi aman Uint8Array → Base64 secara bertahap agar tidak terkena call-stack overflow */
export function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

/** Konversi Base64 → Uint8Array */
export function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function serializeOverlays(overlays: ImageOverlay[]): SavedImageOverlayData[] {
  return overlays.map((ov) => ({
    id: ov.id,
    name: ov.name,
    format: ov.format,
    base64: uint8ToBase64(ov.bytes),
    aspectRatio: ov.aspectRatio,
    pageTarget: ov.pageTarget,
    xMm: ov.xMm,
    yMm: ov.yMm,
    widthMm: ov.widthMm,
    opacity: ov.opacity,
  }));
}

export function deserializeOverlays(saved: SavedImageOverlayData[]): ImageOverlay[] {
  return saved.map((item) => {
    const bytes = base64ToUint8(item.base64);
    const mime = item.format === 'png' ? 'image/png' : 'image/jpeg';
    const blob = new Blob([bytes.slice().buffer], { type: mime });
    const previewUrl = URL.createObjectURL(blob);
    return {
      id: item.id,
      name: item.name,
      format: item.format,
      bytes,
      previewUrl,
      aspectRatio: item.aspectRatio,
      pageTarget: item.pageTarget,
      xMm: item.xMm,
      yMm: item.yMm,
      widthMm: item.widthMm,
      opacity: item.opacity,
    };
  });
}

export function loadPresetsFromStorage(): LayoutPreset[] {
  try {
    const raw = window.localStorage.getItem(PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is LayoutPreset => Boolean(item && item.id && item.name && item.settings))
      .map((item) => ({
        ...item,
        settings: { ...DEFAULT_LAYOUT_SETTINGS, ...item.settings },
      }));
  } catch {
    return [];
  }
}

export function savePresetsToStorage(presets: LayoutPreset[]): { ok: boolean; error?: string } {
  try {
    window.localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(presets));
    return { ok: true };
  } catch {
    return {
      ok: false,
      error:
        'Penyimpanan browser penuh. Coba simpan preset tanpa menyertakan gambar TTD berukuran besar, atau gunakan Ekspor JSON.',
    };
  }
}

export function loadKeepSettingsPref(): boolean {
  try {
    const raw = window.localStorage.getItem(KEEP_SETTINGS_KEY);
    // Default aktif (true) agar memproses banyak PDF siswa berurutan langsung siap pakai
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function saveKeepSettingsPref(keep: boolean): void {
  try {
    window.localStorage.setItem(KEEP_SETTINGS_KEY, keep ? 'true' : 'false');
  } catch {
    // Abaikan jika storage tidak tersedia
  }
}

export function loadActivePresetId(): string | null {
  try {
    return window.localStorage.getItem(ACTIVE_PRESET_ID_KEY);
  } catch {
    return null;
  }
}

export function saveActivePresetId(id: string | null): void {
  try {
    if (id) {
      window.localStorage.setItem(ACTIVE_PRESET_ID_KEY, id);
    } else {
      window.localStorage.removeItem(ACTIVE_PRESET_ID_KEY);
    }
  } catch {
    // Abaikan
  }
}

export function createPresetId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `preset_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

/** Mengunduh 1 preset sebagai file `.json` agar dapat dicadangkan atau dibagikan */
export function downloadPresetJson(preset: LayoutPreset): void {
  const safeName = preset.name
    .trim()
    .replace(/[^a-zA-Z0-9_\-\s]/g, '')
    .replace(/\s+/g, '_') || 'Preset_Rapor';

  const payload = {
    app: 'RaporLayoutFixer',
    version: 1,
    preset,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${safeName}.raporpreset.json`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Membaca dan memvalidasi file `.json` preset yang diimpor pengguna */
export function parseImportedPresetJson(jsonText: string): LayoutPreset {
  const parsed = JSON.parse(jsonText);
  const candidate = parsed?.preset ?? parsed;

  if (!candidate || typeof candidate !== 'object' || !candidate.settings) {
    throw new Error('Format file preset JSON tidak dikenali.');
  }

  const mergedSettings: LayoutSettings = {
    ...DEFAULT_LAYOUT_SETTINGS,
    ...candidate.settings,
  };

  return {
    id: createPresetId(),
    name:
      typeof candidate.name === 'string' && candidate.name.trim()
        ? candidate.name.trim()
        : 'Preset Impor',
    savedAt: new Date().toISOString(),
    settings: mergedSettings,
    includeImages: Boolean(candidate.includeImages && Array.isArray(candidate.images)),
    images: Array.isArray(candidate.images) ? candidate.images : undefined,
  };
}
