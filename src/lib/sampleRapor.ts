/**
 * Generator PDF Contoh e-Rapor (100% Vektor via pdf-lib)
 *
 * Digunakan agar pengguna dapat langsung menguji semua fitur RaporLayout Fixer
 * tanpa harus mencari file PDF dulu. File contoh ini secara sengaja mereplikasi
 * 2 masalah nyata e-Rapor:
 * 1. Margin atas terlalu lebar & teks identitas kanan ("Kelas : XII PRODUKSI FILM 1")
 *    sedikit melewati tepi margin kanan.
 * 2. Halaman terakhir (Hal. 3) mengulang header identitas siswa dan hanya berisi
 *    kotak "Tanggapan Orang Tua/Wali Murid" serta blok tanda tangan + stempel transparan.
 */

import { PDFDocument, StandardFonts, rgb, PDFPage, PDFFont } from 'pdf-lib';
import { mmToPt } from './pdfEngine';

const A4_W = mmToPt(210);
const A4_H = mmToPt(297);

function drawRepeatedHeader(
  page: PDFPage,
  fontRegular: PDFFont,
  fontBold: PDFFont,
  topMarginMm: number
) {
  const leftX = mmToPt(18);
  const rightColX = mmToPt(126);
  // Sengaja menempatkan margin atas berlebih (~36mm kosong di atas)
  let y = A4_H - mmToPt(topMarginMm);
  const lineGap = 14.5;

  const leftRows = [
    ['Nama Peserta Didik', ':  DIMAS PRATAMA NUGROHO'],
    ['NISN / NIS', ':  0078412953 / 232410084'],
    ['Nama Sekolah', ':  SMK NEGERI 1 NUSANTARA'],
    ['Alamat Sekolah', ':  Jl. Pendidikan Raya No. 45, Kota Bandung'],
  ];

  const rightRows = [
    ['Kelas', ':  XII PRODUKSI FILM 1'],
    ['Fase', ':  F'],
    ['Semester', ':  5 (Ganjil)'],
    ['Tahun Pelajaran', ':  2025 / 2026'],
  ];

  const ink = rgb(0.08, 0.1, 0.14);

  leftRows.forEach(([label, val], idx) => {
    const rowY = y - idx * lineGap;
    page.drawText(label, { x: leftX, y: rowY, size: 9.2, font: fontRegular, color: ink });
    page.drawText(val, {
      x: leftX + mmToPt(33),
      y: rowY,
      size: 9.2,
      font: idx === 0 ? fontBold : fontRegular,
      color: ink,
    });
  });

  // Sengaja membuat kolom kanan agak mepet / sedikit melewati garis tepi kanan (195mm)
  rightRows.forEach(([label, val], idx) => {
    const rowY = y - idx * lineGap;
    page.drawText(label, { x: rightColX, y: rowY, size: 9.2, font: fontRegular, color: ink });
    page.drawText(val, {
      x: rightColX + mmToPt(27),
      y: rowY,
      size: 9.2,
      font: idx === 0 ? fontBold : fontRegular,
      color: ink,
    });
  });

  // Garis pemisah header bawah (sekitar ~66mm dari tepi atas kertas)
  const dividerY = y - 4 * lineGap - 6;
  page.drawLine({
    start: { x: leftX, y: dividerY },
    end: { x: A4_W - mmToPt(14), y: dividerY },
    thickness: 1.1,
    color: rgb(0.15, 0.18, 0.24),
  });
  page.drawLine({
    start: { x: leftX, y: dividerY - 2.2 },
    end: { x: A4_W - mmToPt(14), y: dividerY - 2.2 },
    thickness: 0.5,
    color: rgb(0.35, 0.38, 0.44),
  });

  return dividerY - 18;
}

export async function generateSampleERaporPdf(): Promise<{
  bytes: Uint8Array;
  fileName: string;
}> {
  const doc = await PDFDocument.create();
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontItalic = await doc.embedFont(StandardFonts.HelveticaOblique);

  const ink = rgb(0.08, 0.1, 0.14);
  const muted = rgb(0.32, 0.36, 0.42);
  const border = rgb(0.25, 0.28, 0.34);
  const headerFill = rgb(0.93, 0.95, 0.97);

  // =========================================================================
  // HALAMAN 1: Capaian Hasil Belajar (Kelompok Umum & Kejuruan)
  // =========================================================================
  const p1 = doc.addPage([A4_W, A4_H]);
  let cursorY = drawRepeatedHeader(p1, fontRegular, fontBold, 38);

  p1.drawText('LAPORAN HASIL BELAJAR (RAPOR)', {
    x: mmToPt(66),
    y: cursorY,
    size: 11,
    font: fontBold,
    color: ink,
  });
  cursorY -= 20;

  const leftX = mmToPt(18);
  const tableW = mmToPt(178);
  const colNo = mmToPt(10);
  const colMapel = mmToPt(56);
  const colNilai = mmToPt(18);
  const colCapaian = tableW - colNo - colMapel - colNilai;

  // Header tabel
  const headerH = 24;
  p1.drawRectangle({
    x: leftX,
    y: cursorY - headerH,
    width: tableW,
    height: headerH,
    color: headerFill,
    borderColor: border,
    borderWidth: 0.7,
  });
  p1.drawText('No', { x: leftX + 6, y: cursorY - 15, size: 8.5, font: fontBold, color: ink });
  p1.drawText('Mata Pelajaran', {
    x: leftX + colNo + 8,
    y: cursorY - 15,
    size: 8.5,
    font: fontBold,
    color: ink,
  });
  p1.drawText('Nilai', {
    x: leftX + colNo + colMapel + 11,
    y: cursorY - 15,
    size: 8.5,
    font: fontBold,
    color: ink,
  });
  p1.drawText('Capaian Kompetensi', {
    x: leftX + colNo + colMapel + colNilai + 8,
    y: cursorY - 15,
    size: 8.5,
    font: fontBold,
    color: ink,
  });

  // Garis vertikal header
  [colNo, colNo + colMapel, colNo + colMapel + colNilai].forEach((dx) => {
    p1.drawLine({
      start: { x: leftX + dx, y: cursorY },
      end: { x: leftX + dx, y: cursorY - headerH },
      thickness: 0.7,
      color: border,
    });
  });

  cursorY -= headerH;

  const subjects = [
    [
      '1',
      'Pendidikan Agama & Budi Pekerti',
      '91',
      'Menunjukkan pemahaman mendalam terhadap etika bermasyarakat dan penerapan nilai kejujuran dalam karya kreatif.',
    ],
    [
      '2',
      'Pendidikan Pancasila',
      '88',
      'Mampu menganalisis hak dan kewajiban warga negara serta berkolaborasi secara demokratis di lingkungan proyek.',
    ],
    [
      '3',
      'Bahasa Indonesia',
      '90',
      'Terampil menyusun naskah skenario, proposal produksi, dan teks eksposisi dengan struktur kebahasaan baku.',
    ],
    [
      '4',
      'Matematika',
      '84',
      'Memahami penerapan peluang, statistika deskriptif, dan kalkulasi anggaran produksi secara runtut.',
    ],
    [
      '5',
      'Bahasa Inggris',
      '92',
      'Sangat baik dalam menyusun treatment film berbahasa Inggris dan mempresentasikan ide cerita secara lisan.',
    ],
    [
      '6',
      'Tata Kamera & Pencahayaan',
      '94',
      'Menguasai komposisi visual, eksposur manual, dan penataan tata cahaya tiga titik untuk adegan dramatik.',
    ],
    [
      '7',
      'Penyutradaraan & Produksi Film',
      '93',
      'Mampu mengarahkan kru lintas departemen, menyusun shot list, dan menjaga kontinuitas adegan selama syuting.',
    ],
    [
      '8',
      'Penyuntingan Gambar & Suara',
      '91',
      'Terampil melakukan color grading dasar, sinkronisasi audio multi-track, serta menjaga ritme penceritaan.',
    ],
  ];

  const rowH = 54;
  subjects.forEach(([no, mapel, nilai, desc]) => {
    p1.drawRectangle({
      x: leftX,
      y: cursorY - rowH,
      width: tableW,
      height: rowH,
      borderColor: border,
      borderWidth: 0.6,
    });
    [colNo, colNo + colMapel, colNo + colMapel + colNilai].forEach((dx) => {
      p1.drawLine({
        start: { x: leftX + dx, y: cursorY },
        end: { x: leftX + dx, y: cursorY - rowH },
        thickness: 0.6,
        color: border,
      });
    });

    p1.drawText(no, { x: leftX + 9, y: cursorY - 22, size: 8.5, font: fontRegular, color: ink });
    p1.drawText(mapel, {
      x: leftX + colNo + 6,
      y: cursorY - 22,
      size: 8.3,
      font: fontBold,
      color: ink,
      maxWidth: colMapel - 12,
      lineHeight: 11,
    });
    p1.drawText(nilai, {
      x: leftX + colNo + colMapel + 16,
      y: cursorY - 22,
      size: 9.5,
      font: fontBold,
      color: ink,
    });
    p1.drawText(desc, {
      x: leftX + colNo + colMapel + colNilai + 6,
      y: cursorY - 14,
      size: 7.8,
      font: fontRegular,
      color: muted,
      maxWidth: colCapaian - 12,
      lineHeight: 10.5,
    });

    cursorY -= rowH;
  });

  // =========================================================================
  // HALAMAN 2: Ekstrakurikuler, Ketidakhadiran & Catatan Wali Kelas
  // (Menyisakan ruang kosong di bagian bawah agar cocok ditempel halaman 3!)
  // =========================================================================
  const p2 = doc.addPage([A4_W, A4_H]);
  let y2 = drawRepeatedHeader(p2, fontRegular, fontBold, 38);

  // Bagian A: Ekstrakurikuler
  p2.drawText('A. Kegiatan Ekstrakurikuler', { x: leftX, y: y2, size: 9.5, font: fontBold, color: ink });
  y2 -= 10;

  const ekskulRows = [
    ['No', 'Kegiatan Ekstrakurikuler', 'Predikat', 'Keterangan'],
    ['1', 'Sinematografi & Klub Film Sekolah', 'Sangat Baik', 'Aktif memimpin produksi film pendek dokumenter tingkat provinsi.'],
    ['2', 'Fotografi Jurnalistik', 'Baik', 'Konsisten mendokumentasikan kegiatan sekolah dengan komposisi rapi.'],
  ];

  ekskulRows.forEach((row, rIdx) => {
    const h = rIdx === 0 ? 22 : 30;
    p2.drawRectangle({
      x: leftX,
      y: y2 - h,
      width: tableW,
      height: h,
      color: rIdx === 0 ? headerFill : undefined,
      borderColor: border,
      borderWidth: 0.6,
    });
    const cols = [mmToPt(10), mmToPt(54), mmToPt(24)];
    let cx = leftX;
    cols.forEach((w) => {
      cx += w;
      p2.drawLine({
        start: { x: cx, y: y2 },
        end: { x: cx, y: y2 - h },
        thickness: 0.6,
        color: border,
      });
    });

    const f = rIdx === 0 ? fontBold : fontRegular;
    p2.drawText(row[0], { x: leftX + 7, y: y2 - 14, size: 8.3, font: f, color: ink });
    p2.drawText(row[1], { x: leftX + cols[0] + 6, y: y2 - 14, size: 8.3, font: f, color: ink });
    p2.drawText(row[2], { x: leftX + cols[0] + cols[1] + 6, y: y2 - 14, size: 8.3, font: f, color: ink });
    p2.drawText(row[3], {
      x: leftX + cols[0] + cols[1] + cols[2] + 6,
      y: y2 - 12,
      size: 7.9,
      font: f,
      color: rIdx === 0 ? ink : muted,
      maxWidth: tableW - cols[0] - cols[1] - cols[2] - 10,
      lineHeight: 10,
    });

    y2 -= h;
  });

  y2 -= 22;

  // Bagian B: Ketidakhadiran
  p2.drawText('B. Ketidakhadiran', { x: leftX, y: y2, size: 9.5, font: fontBold, color: ink });
  y2 -= 10;

  const absenW = mmToPt(82);
  const absenRows = [
    ['Sakit', ':  1 hari'],
    ['Izin', ':  0 hari'],
    ['Tanpa Keterangan', ':  0 hari'],
  ];
  absenRows.forEach(([lbl, val]) => {
    const h = 21;
    p2.drawRectangle({
      x: leftX,
      y: y2 - h,
      width: absenW,
      height: h,
      borderColor: border,
      borderWidth: 0.6,
    });
    p2.drawLine({
      start: { x: leftX + mmToPt(46), y: y2 },
      end: { x: leftX + mmToPt(46), y: y2 - h },
      thickness: 0.6,
      color: border,
    });
    p2.drawText(lbl, { x: leftX + 7, y: y2 - 14, size: 8.5, font: fontRegular, color: ink });
    p2.drawText(val, { x: leftX + mmToPt(48), y: y2 - 14, size: 8.5, font: fontRegular, color: ink });
    y2 -= h;
  });

  y2 -= 22;

  // Bagian C: Catatan Wali Kelas
  p2.drawText('C. Catatan Wali Kelas', { x: leftX, y: y2, size: 9.5, font: fontBold, color: ink });
  y2 -= 10;
  const noteH = 54;
  p2.drawRectangle({
    x: leftX,
    y: y2 - noteH,
    width: tableW,
    height: noteH,
    borderColor: border,
    borderWidth: 0.6,
  });
  p2.drawText(
    'Pertahankan kedisiplinan, inisiatif kepemimpinan, serta ketelitian teknis selama produksi karya tugas akhir. Persiapkan portofolio terbaik menjelang Uji Kompetensi Keahlian semester genap.',
    {
      x: leftX + 8,
      y: y2 - 16,
      size: 8.4,
      font: fontItalic,
      color: ink,
      maxWidth: tableW - 16,
      lineHeight: 12.5,
    }
  );

  // =========================================================================
  // HALAMAN 3 ("Nanggung" / Orphan Signature Page)
  // Mengulang header identitas siswa, lalu hanya berisi Tanggapan Orang Tua & Tanda Tangan
  // =========================================================================
  const p3 = doc.addPage([A4_W, A4_H]);
  let y3 = drawRepeatedHeader(p3, fontRegular, fontBold, 38);

  // Kotak Tanggapan Orang Tua/Wali Murid
  p3.drawText('D. Tanggapan Orang Tua / Wali Murid', {
    x: leftX,
    y: y3,
    size: 9.5,
    font: fontBold,
    color: ink,
  });
  y3 -= 10;
  const tanggapanH = 44;
  p3.drawRectangle({
    x: leftX,
    y: y3 - tanggapanH,
    width: tableW,
    height: tanggapanH,
    borderColor: border,
    borderWidth: 0.6,
  });
  y3 -= tanggapanH + 26;

  // Blok Tanda Tangan: Orang Tua (kiri) & Wali Kelas (kanan)
  const rightSignX = leftX + mmToPt(118);
  p3.drawText('Mengetahui,', { x: leftX, y: y3, size: 8.8, font: fontRegular, color: ink });
  p3.drawText('Bandung, 19 Desember 2025', {
    x: rightSignX,
    y: y3,
    size: 8.8,
    font: fontRegular,
    color: ink,
  });

  y3 -= 13;
  p3.drawText('Orang Tua / Wali,', { x: leftX, y: y3, size: 8.8, font: fontRegular, color: ink });
  p3.drawText('Wali Kelas,', { x: rightSignX, y: y3, size: 8.8, font: fontRegular, color: ink });

  y3 -= 46;
  p3.drawText('( .......................................... )', {
    x: leftX,
    y: y3,
    size: 8.8,
    font: fontRegular,
    color: ink,
  });
  p3.drawText('Rina Kusumawardani, S.Sn., M.Pd.', {
    x: rightSignX,
    y: y3,
    size: 8.8,
    font: fontBold,
    color: ink,
  });
  p3.drawLine({
    start: { x: rightSignX, y: y3 - 2 },
    end: { x: rightSignX + mmToPt(52), y: y3 - 2 },
    thickness: 0.6,
    color: ink,
  });
  p3.drawText('NIP. 19840512 201001 2 018', {
    x: rightSignX,
    y: y3 - 12,
    size: 8.2,
    font: fontRegular,
    color: muted,
  });

  // Blok Kepala Sekolah + Stempel Vektor Semi-Transparan (tengah bawah)
  y3 -= 34;
  const ksX = leftX + mmToPt(58);
  p3.drawText('Mengetahui,', { x: ksX + 18, y: y3, size: 8.8, font: fontRegular, color: ink });
  p3.drawText('Kepala SMK Negeri 1 Nusantara', {
    x: ksX - 10,
    y: y3 - 13,
    size: 8.8,
    font: fontRegular,
    color: ink,
  });

  // Stempel vektor melingkar semi-transparan di atas tanda tangan Kepala Sekolah
  // (Membuktikan bahwa transparansi vektor tetap tajam 100% tanpa rasterisasi!)
  const stampCx = ksX + 12;
  const stampCy = y3 - 40;
  const stampColor = rgb(0.32, 0.16, 0.66);

  p3.drawCircle({
    x: stampCx,
    y: stampCy,
    size: 25,
    borderColor: stampColor,
    borderWidth: 1.6,
    borderOpacity: 0.52,
  });
  p3.drawCircle({
    x: stampCx,
    y: stampCy,
    size: 20.5,
    borderColor: stampColor,
    borderWidth: 0.7,
    borderOpacity: 0.45,
  });
  p3.drawLine({
    start: { x: stampCx - 19, y: stampCy + 5 },
    end: { x: stampCx + 19, y: stampCy + 5 },
    thickness: 0.6,
    color: stampColor,
    opacity: 0.45,
  });
  p3.drawLine({
    start: { x: stampCx - 19, y: stampCy - 5 },
    end: { x: stampCx + 19, y: stampCy - 5 },
    thickness: 0.6,
    color: stampColor,
    opacity: 0.45,
  });
  p3.drawText('SMKN 1', {
    x: stampCx - 13,
    y: stampCy - 2.5,
    size: 6.5,
    font: fontBold,
    color: stampColor,
    opacity: 0.58,
  });
  p3.drawText('NUSANTARA', {
    x: stampCx - 15,
    y: stampCy + 9,
    size: 4.8,
    font: fontBold,
    color: stampColor,
    opacity: 0.52,
  });
  p3.drawText('BANDUNG', {
    x: stampCx - 12,
    y: stampCy - 12.5,
    size: 4.8,
    font: fontBold,
    color: stampColor,
    opacity: 0.52,
  });

  // Nama & NIP Kepala Sekolah
  y3 -= 62;
  p3.drawText('Drs. H. Hendra Wijaya, M.M.', {
    x: ksX - 4,
    y: y3,
    size: 8.8,
    font: fontBold,
    color: ink,
  });
  p3.drawLine({
    start: { x: ksX - 4, y: y3 - 2 },
    end: { x: ksX + mmToPt(44), y: y3 - 2 },
    thickness: 0.6,
    color: ink,
  });
  p3.drawText('NIP. 19691103 199512 1 004', {
    x: ksX - 4,
    y: y3 - 12,
    size: 8.2,
    font: fontRegular,
    color: muted,
  });

  const bytes = await doc.save();
  return {
    bytes,
    fileName: 'eRapor_XII_ProduksiFilm1_DimasPratama.pdf',
  };
}
