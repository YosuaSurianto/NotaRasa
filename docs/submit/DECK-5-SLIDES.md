# Pitch Deck 5 Menit NotaRasa (Tepat 5 Slide + Speaker Notes)

> **Catatan aturan SCRUM-30:** Presentasi utama berdurasi **5 menit**, terdiri dari **tepat 5 slide**, dengan porsi **live demo sekitar 2,5 menit**. File PowerPoint siap pakai tersedia di [NotaRasa-Pitch-5-Menit.pptx](NotaRasa-Pitch-5-Menit.pptx) dan QR Code di [qr-notarasa-live.png](qr-notarasa-live.png). Deck 10 slide sebelumnya dapat disimpan sebagai cadangan materi panjang (*backup* 7 menit).

---

## Slide 1 (`0:00 – 0:45`) — Masalah UMKM Katering & Solusi NotaRasa

### Isi Slide
- **Judul:** Chat WA Penuh Revisi. Hitungan HPP Terpecah. Margin Tergerus.
- **Subjudul:** **NotaRasa** — Asisten Administrasi Pesanan Kustom & HPP Dinamis untuk UMKM Katering Yogyakarta (`Tim Astrabara`)
- **3 Masalah Nyata Harian:**
  1. **Revisi berantai campur bahasa Jawa** (*"30 box -> 60 box -> sidane 50 box mawon, dus kraft, tambah lalapan, sambal dipisah"*) rawan terlewat saat disalin manual ke dapur & faktur.
  2. **Salah hitung satuan & harga acuan** (kg, ons, gram, liter, ml, paket tetap vs per box) membuat modal bahan membengkak tanpa disadari.
  3. **Pencatatan terpecah** antara Faktur DP pelanggan, SPK Dapur, dan Daftar Belanja pasar memicu kesalahan kirim & kebocoran harga ke dapur.
- **Kartu Alur Solusi (kanan):** `1. Input Multimodal` -> `2. Periksa & Margin (0 ms)` -> `3. 3 Dokumen Sinkron`
- **Footer:** `[Nama Pitcher] · Tim Astrabara · Jogja AI Innovation Sprint 2026` *(isi nama Pitcher sebelum presentasi)*

### Speaker Notes (`0:00 – 0:45`, ~45 detik)
> "Selamat pagi/siang Dewan Juri. Saya [Nama Pitcher] dari Tim Astrabara, memperkenalkan **NotaRasa** — asisten administrasi pesanan kustom dan hitung modal bahan harian untuk UMKM katering rumahan di Yogyakarta.
>
> Di lapangan, satu pesanan katering jarang datang rapi dalam satu form. Pelanggan memesan lewat chat WhatsApp penuh revisi campur bahasa Jawa: dari 30 box, jadi 60 box, lalu balik ke 50 box, ganti dus kraft, tambah lalapan, sambal dipisah.
>
> Jika pemilik menyalin ulang satu per satu ke faktur, catatan dapur, dan daftar belanja, revisi mudah terlewat, konversi gram-kilogram rawan keliru, dan margin bisa diam-diam turun di bawah target. NotaRasa menyelesaikan alur ini dalam **tiga langkah terpadu** dari satu sumber kebenaran."

---

## Slide 2 (`0:45 – 1:30`) — Arsitektur: *AI Reads, Code Calculates, Human Approves*

### Isi Slide
- **Judul:** AI Membaca, Kode Menghitung, Pemilik Menyetujui
- **3 Pilar Pemisahan Tugas:**
  1. **AI Hanya Membaca (`Gemini Cascade`):** Mengekstrak teks chat WA, screenshot, foto nota, & voice note menjadi JSON terstruktur beserta **kutipan sumber (*Quote Grounding*)** dan penanda kuning jika ragu. **AI dilarang menghitung uang.**
  2. **Kode TypeScript Menghitung (`0 ms` di browser):** Mengonversi satuan (`kg/ons/g/L/ml`), menghitung **HPP 3 Lapis** (*Lapis 1 Portal Resmi Beringharjo/Prawirotaman & PIHPS BI -> Lapis 2 Nota UMKM -> Lapis 3 Estimasi kuning*), margin 1 desimal, saran harga kelipatan Rp500, dan DP 50%.
  3. **Gerbang Manusia (*Human-in-the-Loop*):** Penerbitan terkunci sampai semua item kuning dicek pemilik; sekali klik terbit **Faktur DP**, **SPK Dapur (0 bocor harga)**, dan **Daftar Belanja per Lapak**.
- **Angka Kunci Demo (Kasus 50 Box Ayam Bakar):**
  - Sebelum Revisi: **Rp410.050** (Margin **54,4% · Aman**)
  - Sesudah Revisi: **Rp485.050** (Margin **46,1% · Peringatan Merah**)
  - Saran Harga Otomatis: **Rp19.500/box** (Margin kembali **50,3% · Aman**)

### Speaker Notes (`0:45 – 1:30`, ~45 detik)
> "Prinsip inti NotaRasa adalah memisahkan tegas tugas AI dan kode deterministik.
>
> Pertama, AI hanya bertugas membaca chat campur bahasa Jawa, foto nota, atau voice note, lalu menautkan setiap angka ke kutipan sumber aslinya. AI dilarang menghitung rupiah maupun menebak harga pasar.
>
> Kedua, seluruh hitungan dikerjakan 100% oleh kode TypeScript secara deterministik dengan harga 3 lapis — mulai dari snapshot Pasar Beringharjo, Prawirotaman, dan PIHPS BI per 2 Desember 2026, nota UMKM yang dikonfirmasi, sampai estimasi bertanda kuning.
>
> Ketiga, tombol penerbitan dikunci oleh gerbang manusia sampai pemilik memeriksa item kuning. Mari kita lihat langsung alurnya di aplikasi produksi kami."

---

## Slide 3 (`1:30 – 4:00`) — **LIVE DEMO** (2 Menit 30 Detik) + QR Live Web

### Isi Slide
- **Judul:** Live Demo: Dari Chat WA Penuh Revisi ke 3 Dokumen & Rekap Harian
- **Panel Kiri - 4 Tahap Demo Langsung (Dipandu Operator):**
  - **01 · Input di `/pesan` (`0:25`)** - Masuk dari Landing Page `/` -> klik **Mulai catat pesanan** -> pilih Contoh 1 Ayam Bakar 50 box (`<200 ms`, 0 kuota) atau chat/foto nota/VN langsung -> klik **Hitung Modal Bahan**.
  - **02 · Periksa & Margin (`0:45`)** - Diff revisi batal merah->hijau, klik **Pakai Rp19.500/box** (`50,3%`), centang *Beras di rumah* (`Uang Belanja Rp415.050`, HPP tetap `Rp485.050`).
  - **03 · Gerbang & 3 Dokumen (`0:40`)** - Centang item kuning -> terbitkan serentak **Faktur DP**, **SPK Dapur (tanpa harga)**, & **Daftar Belanja per Lapak**.
  - **04 · Operasional Harian (`0:40`)** - `/resep` (CRUD 4+ resep + **Pindai Resep AI `/api/parse-recipe`**), `/belanja` (gabung pesanan tanggal sama), `/harga-pasar` (simulasi lonjakan `+10% / +25%`).
- **Panel Kanan — QR Live Web:**
  - Gambar QR Code [qr-notarasa-live.png](qr-notarasa-live.png)
  - URL: **`https://notarasa.vercel.app/`**
  - Keterangan: *Scan untuk mencoba langsung — tanpa login, langsung terbuka di mode Incognito.*

### Speaker Notes (`1:30 – 4:00`, ~2 menit 30 detik — Cue Sheet Pitcher & Demo Operator)
> *(Pitcher memberi isyarat ke Demo Operator; slide ini tetap tampil di belakang atau layar berpindah ke browser Incognito `https://notarasa.vercel.app/`)*
>
> - **[1:30-1:55 | Langkah 1 - Input]** "Silakan juri juga bisa scan QR di kanan untuk mencoba langsung tanpa login. Dari landing page Tugu Jogja, operator klik **Mulai catat pesanan** ke `/pesan`, memilih contoh chat penuh revisi 50 box Ayam Bakar dan menekan **Hitung Modal Bahan**. Hasil ekstraksi langsung muncul dalam milidetik."
> - **[1:55–2:35 | Langkah 2 — Periksa & Margin]** "Terlihat jelas revisi batal `30 box` dan `60 box` dicoret merah, dan yang aktif `50 box` dengan kutipan sumbernya. Akibat pindah ke dus kraft dan tambah lalapan, modal bahan naik dari **Rp410.050** ke **Rp485.050**, membuat margin turun ke **46,1% merah**. Pemilik cukup klik **Pakai Rp19.500/box**, margin langsung kembali aman ke **50,3%** dalam 0 milidetik. Dan jika **Beras Rp70.000** sudah ada di rumah dan dicentang, uang belanja pasar turun ke **Rp415.050**, sementara HPP usaha tetap akurat di **Rp485.050**."
> - **[2:35–3:20 | Langkah 3 — 3 Dokumen Sinkron]** "Selama item kuning belum dikonfirmasi, tombol terbit terkunci. Begitu pemilik centang semua item perlu dicek dan terbitkan, langsung lahir **3 dokumen dari satu sumber angka**: **Faktur DP** untuk pelanggan, **SPK Dapur** dengan kotak merah revisi & jam antar serta **nol angka harga/margin**, dan **Daftar Belanja** terkelompok per lapak pasar siap unduh PNG atau kirim WhatsApp."
> - **[3:20-4:00 | Operasional Harian `/resep`, `/belanja`, `/harga-pasar`]** "Di menu **Resep**, pemilik dapat menambah atau mengedit takaran resep langsung, atau memindai kalimat/foto catatan resep otomatis lewat AI (`/api/parse-recipe`) untuk dijadikan draf tabel. Di menu **Belanja**, dua pesanan pada tanggal kirim sama digabung setelah normalisasi satuan `gram/kg` dan `ml/liter` menjadi satu daftar per lapak tanpa duplikat. Dan di **Harga Pasar**, pemilik bisa mengedit harga nota hari ini atau membuka simulasi lonjakan ayam & cabai **+10% / +25%** untuk melihat dampak instan ke HPP dan margin."

---

## Slide 4 (`4:00 – 4:35`) — Kelengkapan Modul & Ketahanan Produksi

### Isi Slide
- **Judul:** Siap Produksi: 5 Halaman Utuh, 8/8 Fitur PRD Aktif, & Lulus Guardrail
- **4 Kartu Fakta Teknis (Sesuai Implementasi Kode):**
  1. **5 Rute Publik Terpadu:** `/` (Landing Page 3D scrollytelling), `/pesan` (Pesanan 3 langkah), `/resep` (CRUD 4 resep master Jogja + **AI Recipe Onboarding `/api/parse-recipe`**), `/belanja` (Rekap gabungan lintas pesanan tanggal sama), `/harga-pasar` (Acuan Jogja 2 Des 2026 + simulasi `+10% / +25%`).
  2. **Ketahanan Kuota Gemini & Kecepatan:** Mode produksi `AI_MODE=lite` memakai `gemini-3.5-flash-lite` (**500 RPD, 15 RPM** sesuai dashboard AI Studio) + fallback `gemini-3.6-flash` + Mode Isi Manual; ditambah Preset Cache (`<200 ms`), SHA-256 Client Cache (`sessionStorage`), dan kompresi foto `<200 KB`.
  3. **10/10 Lulus Audit Guardrail & 493 Unit Test:** Tanpa login/DB cloud (`localStorage`), tanpa bot WA live/webhook, tanpa kebocoran harga di SPK Dapur, tanpa model usang/hardcoded key.
  4. **Mobile-First 360px & Ekspor Tajam:** 0 horizontal scroll pada 360px, sticky summary bar di HP, serta ekspor PNG (`pixelRatio 2`, palet HEX aman Safari/iOS) dan cetak PDF A4.

### Speaker Notes (`4:00 – 4:35`, ~35 detik)
> "Dari sisi kesiapan produksi, seluruh 5 halaman publik (`/`, `/pesan`, `/resep`, `/belanja`, `/harga-pasar`) dan seluruh 8 fitur P0-P1 sudah live di Vercel dan lulus uji 360px mobile dengan nol horizontal scroll.
>
> Untuk ketahanan kuota demo, kami memakai model utama `gemini-3.5-flash-lite` berjatah 500 request per hari dengan fallback ke `gemini-3.6-flash` dan Mode Isi Manual, ditambah cache dua lapis dan kompresi gambar di bawah 200 KB agar aman dari batas payload Vercel Hobby."

---

## Slide 5 (`4:35 – 5:00`) — Dampak UMKM, Rencana Adopsi, & Penutup

### Isi Slide
- **Judul:** Dari Chat Berantakan Menjadi Keputusan Bisnis yang Menguntungkan
- **Panel Kiri — Nilai & Langkah Lanjut:**
  - **Hambatan Masuk Nol:** Langsung dibuka di browser HP tanpa instalasi, tanpa login, dan mendukung chat bahasa Indonesia–Jawa.
  - **Melindungi Margin Pemilik Katering:** Setiap revisi pesanan dan lonjakan bahan pokok langsung terlihat dampaknya sebelum kesepakatan DP.
  - **Langkah Berikutnya:** Seluruh fitur P0 & P1 (termasuk Pindai Resep AI `/api/parse-recipe`) sudah aktif di produksi; tahap berikutnya uji pemakaian langsung bersama komunitas UMKM katering Yogyakarta & integrasi ekosistem Telkom AI Connect.
- **Panel Kanan — QR & Kontak:**
  - QR Code [qr-notarasa-live.png](qr-notarasa-live.png)
  - **`https://notarasa.vercel.app/`**
  - **Terima Kasih · Siap Tanya Jawab (5 Menit)**
  - `Tim Astrabara · Jogja AI Innovation Sprint 2026`

### Speaker Notes (`4:35 – 5:00`, ~25 detik)
> "Singkatnya, NotaRasa menjaga agar pemilik katering rumahan tidak lagi kehilangan margin hanya karena revisi chat WA yang terlewat atau lupa memperbarui harga pasar. Aplikasi dapat langsung dipakai sekarang tanpa akun dan tanpa instalasi melalui QR di layar.
>
> Terima kasih Dewan Juri, kami siap melanjutkan ke sesi tanya jawab."
