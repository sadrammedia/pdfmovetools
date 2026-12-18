# RaporLayout Fixer

Aplikasi web **100% lokal (client-side)** untuk merapikan tata letak PDF e-Rapor secara **lossless vektor** sebelum dicetak — tanpa mengunggah data siswa ke server mana pun.

## Fitur Utama
- **100% Lossless Vektor**: Seluruh teks, font, dan garis tabel tetap tajam tanpa diubah menjadi gambar.
- **Kertas A4 / F4 (Folio)**, skala halaman, offset X/Y, koreksi titik dua kiri, kolom *Kelas–Tahun Ajaran*, serta posisi & panjang garis footer.
- **Penanganan Halaman Terakhir**:
  - *Gabung Halaman (Smart Stitch)* untuk menggabungkan tanda tangan ke halaman sebelumnya.
  - *Pindah Blok (Rebalance)* dengan patokan otomatis *Ketidakhadiran / Tanggapan Orang Tua*.
  - *Pindah Baris Nyangkut Hal. 1 → Hal. 2* (mis. judul *Mata Pelajaran Kejuruan*).
  - Pengaturan jarak internal blok tanda tangan (*Orang Tua/Wali Kelas*, *Kepala Sekolah*, dan *Ruang TTD Kepala Sekolah*).
- **Sisipkan Tanda Tangan & Stempel Digital** (PNG transparan / JPG) langsung secara native.
- **Antrean Banyak Siswa (Batch Merge)**: Unggah banyak PDF sekaligus dan gabungkan menjadi 1 file cetak kelas.
- **Preset Lokal**: Simpan, panggil, ekspor, dan impor pengaturan JSON langsung di browser.

## Cara Publikasi ke GitHub Pages
1. Push seluruh kode repository ini ke branch `main` (atau `master`) di GitHub.
2. Buka tab **Settings → Pages** pada repository GitHub Anda.
3. Pada bagian **Build and deployment → Source**, pilih **GitHub Actions**.
4. Tunggu proses workflow **Deploy RaporLayout Fixer to GitHub Pages** selesai (~1 menit), lalu buka URL `https://<username>.github.io/<nama-repo>/`.

## Menjalankan Secara Lokal
```bash
npm install
npm run dev
```
