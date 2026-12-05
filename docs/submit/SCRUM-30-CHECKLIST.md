# Checklist Aset Submit & Dukungan Demo (SCRUM-30)

> Mengacu pada **Audit fix (U-02)**: penulisan `README.md` dimiliki oleh **Dev 1**, video backup (maks. 2 menit) dimiliki oleh **Pitcher**, dan kartu ini menjadi **checklist aset submit + dukungan deck 5 menit & demo operator** oleh **Dev 2**.

## 1. Checklist Aset Submit (Wajib Lolos Uji Incognito)

| No | Aset Submit | Pemilik | Syarat & Kriteria Lulus | Status Cek |
| :-: | :--- | :---: | :--- | :---: |
| 1 | **Link Repositori GitHub** | Tim / Lead | Visibility **Public** atau akses akun panitia/juri dibuka **sebelum code freeze**. Bisa dibuka & dikloning dari jendela **Incognito**. | [ ] |
| 2 | **Link Live Demo** | Dev 1 / Dev 2 | URL produksi: `https://notarasa.vercel.app/` (memakai **Demo API Key** dari Google Cloud Project terpisah & `AI_MODE=lite`). Terbuka langsung di **Incognito** tanpa login wall, 0 console error, 0 horizontal scroll 360px. | [ ] |
| 3 | **Video Backup (maks. 2 menit)** | **Pitcher** | Rekaman layar alur final **setelah code freeze** (durasi `<= 02:00`), audio jelas, resolusi terbaca, link drive/YouTube **Public / Anyone with the link** dan **lolos Incognito**. | [ ] |
| 4 | **Pitch Deck Versi 5 Menit** | **Dev 2** & Pitcher | File [NotaRasa-Pitch-5-Menit.pptx](NotaRasa-Pitch-5-Menit.pptx) (**tepat 5 slide**, bukan 7 menit), ada **speaker notes** di setiap slide, slot **live demo ~2,5 menit**, serta **QR Code** ke `https://notarasa.vercel.app/`. Bila diunggah ke Google Slides/Drive, pastikan link **lolos Incognito**. | [ ] |
| 5 | **README.md Lengkap** | **Dev 1** (dibantu Dev 2) | Memuat arsitektur, **1 diagram AI vs kode**, **batas AI vs kode**, **etika data**, cara run lokal, kuota RPD aktual AI Studio, dan SOP ganti Demo Key — dapat diikuti mentor tanpa pertanyaan lanjutan. | [x] |

---

## 2. Checklist Pra-Submit & Uji Incognito

Jalankan semua pemeriksaan berikut di jendela **Chrome / Edge Incognito** (dan 1 kali di browser HP fisik):

- [ ] Buka link repo GitHub di Incognito -> halaman kode & `README.md` terbuka penuh, diagram Mermaid ter-render.
- [ ] Buka `https://notarasa.vercel.app/` di Incognito -> Landing Page 3D terbuka mulus tanpa login, lalu klik **Mulai catat pesanan** untuk masuk ke `/pesan`.
- [ ] Di `/pesan`, klik **Reset Demo** (ikon panah melingkar di kanan atas) agar `localStorage` & `sessionStorage` bersih sebelum demo dimulai.
- [ ] Uji 5 rute (`/`, `/pesan`, `/resep`, `/belanja`, `/harga-pasar`) di Incognito -> HTTP 200, 0 error console.
- [ ] Scan QR Code [qr-notarasa-live.png](qr-notarasa-live.png) menggunakan kamera HP -> mengarah tepat ke `https://notarasa.vercel.app/`.
- [ ] Buka link video backup Pitcher di Incognito -> video dapat diputar sampai selesai, durasi `<= 02:00`.
- [ ] Buka link deck (jika pakai link cloud) di Incognito -> tepat **5 slide**, speaker notes ada, tidak ada `[NAMA PITCHER]` yang belum diisi.

---

## 3. Protokol Latihan (2× Rehearsal 5 Menit + 5 Menit Q&A)

### A. Pembagian Waktu Pitch 5 Menit (Strict Timebox)
| Segmen | Waktu | Slide | Fokus Utama |
| :--- | :---: | :---: | :--- |
| Pembuka & Masalah UMKM | `0:00 – 0:45` (45 dtk) | Slide 1 | Masalah revisi chat WA terpecah & margin tergerus pada katering rumahan Jogja. |
| Solusi & Batas AI vs Kode | `0:45 – 1:30` (45 dtk) | Slide 2 | Prinsip *AI Reads, Code Calculates, Human Approves* + HPP 3 Lapis. |
| **LIVE DEMO** | **`1:30 – 4:00` (2 mnt 30 dtk)** | **Slide 3** | **Operator menjalankan aplikasi live (`https://notarasa.vercel.app/`)** + juri scan QR. |
| Fitur Operasional & Kelayakan | `4:00 – 4:35` (35 dtk) | Slide 4 | `/resep` (CRUD 4+ resep), `/belanja` (gabung belanja), `/harga-pasar` (lonjakan +10%/+25%), ketahanan kuota. |
| Dampak & Penutup | `4:35 – 5:00` (25 dtk) | Slide 5 | Ringkasan nilai, kesiapan adopsi lokal, QR Live Web, undangan Q&A. |

### B. Cue Sheet Demo Operator (2 Menit 30 Detik)
1. **Persiapan sebelum naik panggung:** Buka tab Incognito `https://notarasa.vercel.app/` (tampilkan Hero Landing Page 3D sekilas, lalu klik **Mulai catat pesanan** ke `/pesan`), klik **Reset Demo**, pastikan tab `/resep`, `/belanja`, & `/harga-pasar` bersih. Siapkan tab cadangan video backup di desktop (hanya jika internet venue putus total).
2. **`1:30 - 1:55` (Langkah 1 - Input di `/pesan`):** Klik **Contoh 1: Ayam Bakar 50 box** -> tunjukkan teks chat penuh revisi Jawa (`30 -> 60 -> 50 box`, `dus kraft`, `lalapan`, `sambal dipisah`) dan 2 opsi Foto Nota (galeri & kamera langsung) -> klik **Hitung Modal Bahan** (`<200ms` dari Preset Cache, 0 kuota API).
3. **`1:55 - 2:35` (Langkah 2 - Periksa, Revisi & Margin):**
   - Tunjukkan **Jejak Revisi Chat** (Merah coret `30 box`, `60 box` -> Hijau `50 box`) + **Kutipan WA** di tiap field.
   - Tunjukkan **Sebelum Revisi `Rp410.050` (54,4% Aman)** vs **Sesudah Revisi `Rp485.050` (46,1% Merah)**.
   - Klik tombol **Pakai Rp19.500/box** -> margin langsung kembali **50,3% (Aman)** dalam `0 ms`.
   - Centang **Sudah Ada di Rumah** pada **Beras (`Rp70.000`)** -> **Uang Belanja Pasar turun jadi `Rp415.050`**, sedangkan **Modal Bahan (HPP) tetap `Rp485.050`**.
4. **`2:35 - 3:20` (Gerbang Manusia & Langkah 3 - 3 Dokumen Sinkron):**
   - Tunjukkan tombol terbit **masih terkunci** karena ada item kuning (`Tanggal kirim`, `Box kraft premium`, `Paket bumbu dan gas`, `Lalapan`).
   - Centang semua item kuning -> tombol terbuka -> klik **Terbitkan 3 Dokumen**.
   - Klik cepat 3 tab: **Faktur DP** (`Rp900.000` / `Rp975.000`, DP 50%), **SPK Dapur** (perhatikan **0 angka harga/margin**, ada kotak merah revisi & jam antar), **Daftar Belanja** (dikelompokkan per lapak pasar).
5. **`3:20 - 4:00` (Tur Singkat `/resep`, `/belanja`, `/harga-pasar`):**
   - Buka **`/resep`**: tunjukkan 4 resep master, tombol edit langsung, dan panel **Pindai Catatan / Foto Resep (AI)** (`/api/parse-recipe`).
   - Buka **`/belanja`**: klik **Muat 2 Contoh Pesanan Tanggal Sama** (atau pilih 2 pesanan) -> tunjukkan bahan seperti **Beras** tergabung jadi 1 baris per lapak tanpa duplikat.
   - Buka **`/harga-pasar`**: buka panel opsional **Simulasi Lonjakan Harga**, klik **+25%** pada Ayam -> tunjukkan HPP dan margin langsung berubah instan tanpa mengubah data asli.

### C. Catatan Rehearsal & Simulasi Q&A 5 Menit
- [ ] **Rehearsal #1 (5 menit):** timer berjalan ketat, evaluasi waktu demo apakah tepat ~2:30.
- [ ] **Rehearsal #2 (5 menit):** perbaikan transisi Pitcher ↔ Operator tanpa jeda canggung.
- [ ] **Simulasi Q&A (5 menit):** latih jawaban singkat (<30 dtk) untuk pertanyaan juri:
  1. *"Apa bedanya dengan ChatGPT / kasir POS biasa?"* -> AI hanya mengekstrak fakta + kutipan sumber; semua hitungan HPP/konversi satuan/margin 100% kode TypeScript deterministik, wajib disetujui pemilik, dan menghasilkan 3 dokumen operasional sekaligus (tanpa harga bocor ke dapur).
  2. *"Bagaimana kalau AI salah baca atau kuota API habis saat ramai?"* -> Ada *quote grounding* + flag kuning wajib centang (`canPublishDocuments`), Preset Cache + SHA-256 Client Cache, rantai fallback model (`gemini-3.5-flash-lite` 500 RPD -> `gemini-3.6-flash`), dan Mode Isi Manual agar usaha tetap jalan 100%.
  3. *"Dari mana angka harga pasarnya? Real-time?"* -> Snapshot bertanggal (2 Des 2026) dari `hargapangan.jogjakota.go.id` (Beringharjo/Prawirotaman) & PIHPS BI (Lapis 1), Nota UMKM (Lapis 2), dan Estimasi bertanda kuning (Lapis 3), plus edit langsung harga nota hari ini & simulasi lonjakan tanpa scraping melanggar aturan portal.
  4. *"Apakah aman datanya?"* -> Tanpa login & tanpa DB cloud; data tersimpan lokal di browser (`localStorage`), foto dikompresi `<200 KB` (hapus EXIF), dan log server tidak menyimpan isi chat atau data pelanggan.
