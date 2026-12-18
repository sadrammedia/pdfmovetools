import React, { useRef, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  FileDown,
  FileUp,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { LayoutPreset } from '../lib/presetStore';

interface PresetManagerProps {
  presets: LayoutPreset[];
  activePresetId: string | null;
  keepSettingsOnNextPdf: boolean;
  onToggleKeepSettings: (keep: boolean) => void;
  hasImages: boolean;
  onSavePreset: (name: string, includeImages: boolean) => void;
  onApplyPreset: (preset: LayoutPreset) => void;
  onUpdatePreset: (id: string, includeImages: boolean) => void;
  onDeletePreset: (id: string) => void;
  onExportPreset: (preset: LayoutPreset) => void;
  onImportPresetFile: (file: File) => void;
}

export const PresetManager: React.FC<PresetManagerProps> = ({
  presets,
  activePresetId,
  keepSettingsOnNextPdf,
  onToggleKeepSettings,
  hasImages,
  onSavePreset,
  onApplyPreset,
  onUpdatePreset,
  onDeletePreset,
  onExportPreset,
  onImportPresetFile,
}) => {
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [presetName, setPresetName] = useState('');
  const [includeImages, setIncludeImages] = useState(true);

  const handleSubmitSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = presetName.trim();
    if (!trimmed) return;
    onSavePreset(trimmed, hasImages && includeImages);
    setPresetName('');
  };

  const handleImportChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onImportPresetFile(file);
    }
    e.target.value = '';
  };

  return (
    <section aria-label="Preset dan Simpan Pengaturan" className="space-y-4">
      <input
        ref={importInputRef}
        type="file"
        accept="application/json,.json"
        onChange={handleImportChange}
        className="hidden"
      />

      {/* Header & Impor JSON */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Preset Pengaturan</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Simpan tata letak untuk dipakai ulang di banyak rapor siswa.
          </p>
        </div>
        <button
          type="button"
          onClick={() => importInputRef.current?.click()}
          title="Impor file preset (.json) dari komputer lain"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-blue-700 hover:bg-blue-50 transition-colors whitespace-nowrap shrink-0"
        >
          <FileUp className="w-3.5 h-3.5" />
          <span>Impor JSON</span>
        </button>
      </div>

      {/* Switch Pertahankan Pengaturan Saat Ganti PDF */}
      <div className="flex items-start justify-between gap-3 py-2.5 border-y border-slate-100">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-900">
            Pertahankan pengaturan saat ganti PDF
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 leading-snug">
            Otomatis terapkan semua slider &amp; TTD ke file siswa berikutnya.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={keepSettingsOnNextPdf}
          aria-label="Pertahankan pengaturan saat ganti PDF"
          onClick={() => onToggleKeepSettings(!keepSettingsOnNextPdf)}
          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors mt-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
            keepSettingsOnNextPdf ? 'bg-blue-700' : 'bg-slate-300'
          }`}
        >
          <span
            className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
              keepSettingsOnNextPdf ? 'translate-x-4' : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      {/* Form Simpan Preset Baru */}
      <form onSubmit={handleSubmitSave} className="space-y-2">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            placeholder="Nama preset (mis. XII Produksi Film 1)"
            maxLength={60}
            className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/25 focus:border-blue-600 transition-colors"
          />
          <button
            type="submit"
            disabled={!presetName.trim()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
          >
            <BookmarkPlus className="w-3.5 h-3.5" />
            <span>Simpan</span>
          </button>
        </div>

        {hasImages && (
          <label className="inline-flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeImages}
              onChange={(e) => setIncludeImages(e.target.checked)}
              className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            <span>Sertakan gambar TTD / stempel yang terpasang di preset ini</span>
          </label>
        )}
      </form>

      {/* Daftar Preset Tersimpan */}
      {presets.length > 0 ? (
        <div className="divide-y divide-slate-100 border-t border-slate-100">
          {presets.map((preset) => {
            const isActive = preset.id === activePresetId;
            const imgCount = preset.includeImages && preset.images ? preset.images.length : 0;
            const modeLabel =
              preset.settings.lastPageMode === 'stitch'
                ? 'Gabung'
                : preset.settings.lastPageMode === 'rebalance'
                  ? preset.settings.rebalanceAutoAnchor === 'ketidakhadiran'
                    ? 'Pindah (Auto Ketidakhadiran)'
                    : preset.settings.rebalanceAutoAnchor === 'tanggapan'
                      ? 'Pindah (Auto Tanggapan)'
                      : 'Pindah Blok'
                  : 'Asli';

            return (
              <div
                key={preset.id}
                className={`flex items-center gap-2 py-2.5 px-2 -mx-2 rounded-lg transition-colors ${
                  isActive ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onApplyPreset(preset)}
                  className="min-w-0 flex-1 text-left focus:outline-none"
                  title="Klik untuk menerapkan preset ini"
                >
                  <div className="flex items-center gap-1.5">
                    {isActive && <Check className="w-3.5 h-3.5 text-blue-700 shrink-0" />}
                    <span
                      className={`text-xs truncate ${
                        isActive ? 'font-semibold text-blue-900' : 'font-medium text-slate-800'
                      }`}
                    >
                      {preset.name}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500 truncate">
                    {preset.settings.paperSize} · {preset.settings.scalePercent}% · {modeLabel}
                    {imgCount > 0 ? ` · ${imgCount} TTD` : ''}
                  </p>
                </button>

                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onUpdatePreset(preset.id, hasImages && includeImages)}
                    title="Perbarui preset ini dengan pengaturan saat ini"
                    aria-label={`Perbarui preset ${preset.name}`}
                    className="p-1.5 rounded-md text-slate-500 hover:text-blue-700 hover:bg-blue-50 transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onExportPreset(preset)}
                    title="Ekspor preset ke file JSON"
                    aria-label={`Ekspor preset ${preset.name}`}
                    className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeletePreset(preset.id)}
                    title="Hapus preset"
                    aria-label={`Hapus preset ${preset.name}`}
                    className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-[11px] text-slate-500 leading-relaxed">
          Belum ada preset tersimpan. Rapikan 1 rapor sampai pas, beri nama, lalu klik{' '}
          <strong className="font-medium text-slate-700">Simpan</strong> agar bisa dipanggil kapan
          saja.
        </p>
      )}
    </section>
  );
};
